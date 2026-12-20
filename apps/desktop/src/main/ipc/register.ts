import { app, dialog, ipcMain, shell, type BrowserWindow } from 'electron'
import { readFile, writeFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import type { HostConnection, HostConnectionError, PlatformAdapter, SavedHostConnection } from '@pi-meme/contracts/host'
import { isTrustedPlatformSource } from './platform-source'
import type { DesktopStorageAdapter } from '@pi-meme/contracts/storage'
import type { AppUpdateService } from '@pi-meme/host/app-update'
import { getProjectApps, openProjectInApp } from '../project-apps'
import { executeWindowCommand, updateTitleBar } from '../window/desktop-window'
import { replyWindowPreparation } from '../window/prepare-window'

export function registerPlatformIpc(
  getWindow: () => BrowserWindow | null,
  getConnection: () => Promise<HostConnection>,
  getTrustedOrigin: () => string,
  setConnection: (value: { url: string; token: string } | null) => Promise<void>,
  retryConnection: () => Promise<void>,
  savedConnections: {
    list: () => Promise<SavedHostConnection[]>
    remove: (url: string) => Promise<void>
    error: () => HostConnectionError | null
  },
  desktopUpdates: Pick<AppUpdateService, 'getInfo' | 'check'>,
  storage: DesktopStorageAdapter | undefined,
  preferences: {
    shortcuts: NonNullable<PlatformAdapter['shortcuts']>
    workspaceView: NonNullable<PlatformAdapter['workspaceView']>
  },
) {
  const handle = (channel: string, action: (...args: unknown[]) => unknown) =>
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      const window = getWindow()
      if (
        !window ||
        event.sender !== window.webContents ||
        event.senderFrame !== event.sender.mainFrame ||
        !isTrustedPlatformSource(event.senderFrame.url, getTrustedOrigin(), channel, args)
      )
        throw new Error('不允许此页面调用本机平台接口')
      return action(...args)
    })
  handle('platform:desktop-update-info', () => desktopUpdates.getInfo())
  handle('platform:desktop-update-check', (force) => {
    if (force !== undefined && typeof force !== 'boolean') throw new Error('检查更新参数无效')
    return desktopUpdates.check(force)
  })
  const local = async () => {
    if (!(await getConnection()).local) throw new Error('远程服务不能调用本机文件操作')
    const window = getWindow()
    if (!window) throw new Error('桌面窗口已关闭')
    return window
  }
  const openPath = async (value: unknown) => {
    await local()
    if (typeof value !== 'string' || !path.isAbsolute(value)) throw new Error('本机路径必须是绝对路径')
    const target = await realpath(value)
    const error = await shell.openPath(target)
    if (error) throw new Error(`无法打开本机路径：${error}`)
  }
  if (storage) {
    handle('platform:storage-info', (id) => storage.getInfo(id as string))
    handle('platform:storage-choose', (id) => storage.chooseTarget(id as string))
    handle('platform:storage-migrate', (input) => {
      if (
        !input ||
        typeof input !== 'object' ||
        !('expectedHostId' in input) ||
        !('selectionId' in input) ||
        typeof input.expectedHostId !== 'string' ||
        typeof input.selectionId !== 'string'
      )
        throw new Error('存储迁移参数无效')
      return storage.migrate({ expectedHostId: input.expectedHostId, selectionId: input.selectionId })
    })
    handle('platform:storage-cache', (id) => storage.clearCache(id as string))
    handle('platform:storage-open', (input) => {
      if (
        !input ||
        typeof input !== 'object' ||
        !('expectedHostId' in input) ||
        !('path' in input) ||
        typeof input.expectedHostId !== 'string' ||
        typeof input.path !== 'string'
      )
        throw new Error('存储目录参数无效')
      return storage.openDirectory({ expectedHostId: input.expectedHostId, path: input.path })
    })
  }
  handle('platform:lifecycle-reply', (value) => replyWindowPreparation(getWindow()!, value))
  handle('platform:connection', getConnection)
  handle('platform:title-bar-update', (value) => updateTitleBar(getWindow()!, value))
  handle('platform:window-command', (command) => executeWindowCommand(getWindow()!, command))
  handle('platform:saved-connections', savedConnections.list)
  handle('platform:connection-error', savedConnections.error)
  handle('platform:workspace-view-read', preferences.workspaceView.read)
  handle('platform:workspace-view-save', (unified) => {
    if (typeof unified !== 'boolean') throw new Error('完整视图开关必须是布尔值')
    return preferences.workspaceView.save(unified)
  })
  handle('platform:shortcuts-read', preferences.shortcuts.read)
  handle('platform:shortcuts-save', (value) =>
    preferences.shortcuts.save(value as Parameters<typeof preferences.shortcuts.save>[0]),
  )
  handle('platform:remove-connection', async (url) => {
    if (typeof url !== 'string') throw new Error('服务地址无效')
    await savedConnections.remove(url)
  })
  handle('platform:retry-connection', retryConnection)
  handle('platform:set-connection', async (input) => {
    if (input === null) return setConnection(null)
    if (
      !input ||
      typeof input !== 'object' ||
      !('url' in input) ||
      typeof input.url !== 'string' ||
      !('token' in input) ||
      typeof input.token !== 'string'
    )
      throw new Error('服务连接参数无效')
    const url = new URL(input.url)
    if (url.protocol !== 'https:' || url.username || url.password)
      throw new Error('远程服务必须使用 HTTPS，地址不能包含凭据')
    return setConnection({ url: url.origin, token: input.token })
  })
  handle('platform:directory', async () => {
    const result = await dialog.showOpenDialog(await local(), { properties: ['openDirectory'] })
    return result.canceled ? null : result.filePaths[0]
  })
  handle('platform:project-apps', async () => {
    await local()
    return getProjectApps()
  })
  handle('platform:open-path', openPath)
  handle('platform:open-file', async (input) => {
    await local()
    if (
      !input ||
      typeof input !== 'object' ||
      !('cwd' in input) ||
      !('relativePath' in input) ||
      typeof input.cwd !== 'string' ||
      typeof input.relativePath !== 'string'
    )
      throw new Error('打开文件参数无效')
    const { cwd, relativePath } = input
    if (!cwd || !path.isAbsolute(cwd) || cwd.includes('\0')) throw new Error('工作目录必须是有效的绝对路径')
    if (
      !relativePath ||
      path.isAbsolute(relativePath) ||
      /[\\:\0]/.test(relativePath) ||
      relativePath.split('/').some((segment) => !segment || segment === '.' || segment === '..')
    )
      throw new Error('文件路径必须是工作目录内的相对路径')
    const root = await realpath(cwd)
    const rootInfo = await stat(root)
    if (!rootInfo.isDirectory()) throw new Error('工作目录不存在或不是目录')
    const target = await realpath(path.resolve(root, relativePath))
    if (target === root || !target.startsWith(`${root}${path.sep}`)) throw new Error('文件路径越出工作目录')
    const targetInfo = await stat(target)
    if (!targetInfo.isFile()) throw new Error('只能用外部应用打开普通文件')
    const error = await shell.openPath(target)
    if (error) throw new Error(`无法用外部应用打开文件：${error}`)
  })
  handle('platform:open-project', async (id, input) => {
    await local()
    if (typeof input !== 'string' || !path.isAbsolute(input)) throw new Error('本机项目路径无效')
    const cwd = await realpath(input)
    const info = await stat(cwd)
    if (!info.isDirectory() && !info.isFile()) throw new Error('所选路径不是普通文件或文件夹')
    if (id === 'finder') return openPath(cwd)
    await openProjectInApp(id, cwd)
  })
  handle('platform:import-theme', async () => {
    const result = await dialog.showOpenDialog(await local(), {
      properties: ['openFile'],
      filters: [{ name: 'JSON 主题', extensions: ['json'] }],
    })
    return result.canceled ? null : (JSON.parse(await readFile(result.filePaths[0], 'utf8')) as unknown)
  })
  handle('platform:export-theme', async (value) => {
    if (!value || typeof value !== 'object') throw new Error('主题文件内容无效')
    const theme = value
    const result = await dialog.showSaveDialog(await local(), {
      defaultPath: 'theme.json',
      filters: [{ name: 'JSON 主题', extensions: ['json'] }],
    })
    if (!result.canceled && result.filePath) await writeFile(result.filePath, `${JSON.stringify(theme, null, 2)}\n`)
  })
  app.on('will-quit', () => {
    for (const channel of [
      'connection',
      'lifecycle-reply',
      'title-bar-update',
      'window-command',
      'retry-connection',
      'saved-connections',
      'connection-error',
      'remove-connection',
      'set-connection',
      'directory',
      'project-apps',
      'open-path',
      'open-file',
      'open-project',
      'import-theme',
      'export-theme',
      'workspace-view-read',
      'workspace-view-save',
      'shortcuts-read',
      'shortcuts-save',
      'desktop-update-info',
      'desktop-update-check',
      'storage-info',
      'storage-choose',
      'storage-migrate',
      'storage-cache',
      'storage-open',
    ])
      ipcMain.removeHandler(`platform:${channel}`)
  })
}
