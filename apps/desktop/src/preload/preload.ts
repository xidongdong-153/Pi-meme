import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { BrowserPlatform } from '@pi-meme/contracts/browser'
import type { DesktopWindowCommand, PlatformAdapter, PlatformPrepareRequest } from '@pi-meme/contracts/host'

function browserCall<T>(method: string, ...args: unknown[]): Promise<T> {
  return ipcRenderer.invoke('browser:call', method, args)
}
const browser: BrowserPlatform = {
  snapshot: () => browserCall('snapshot'),
  settings: (value) => browserCall('settings', value),
  permission: (value, profileId) => browserCall('permission', value, profileId),
  profileCreate: (input) => browserCall('profileCreate', input),
  profileUpdate: (id, patch) => browserCall('profileUpdate', id, patch),
  profileSelect: (id) => browserCall('profileSelect', id),
  profileDelete: (id) => browserCall('profileDelete', id),
  bookmarkSave: (input, profileId) => browserCall('bookmarkSave', input, profileId),
  bookmarkRemove: (id, profileId) => browserCall('bookmarkRemove', id, profileId),
  profileData: (profileId) => browserCall('profileData', profileId),
  agent: (owner, operation, args, deadline) => browserCall('agent', owner, operation, args, deadline),
  agentInteraction: true,
  workspace: (owner) => browserCall('workspace', owner),
  saveWorkspace: (owner, value) => browserCall('saveWorkspace', owner, value),
  rebind: (from, to) => browserCall('rebind', from, to),
  create: (owner, id, url, profileId) => browserCall('create', owner, id, url, profileId),
  close: (id) => browserCall('close', id),
  present: (id, bounds, theme, colors, capturePreview) =>
    browserCall('present', id, bounds, theme, colors, capturePreview),
  preview: (id) => browserCall('preview', id),
  command: (id, command) => browserCall('command', id, command),
  history: (id, profileId) => browserCall('history', id, profileId),
  suggest: (query, profileId) => browserCall('suggest', query, profileId),
  searchQuery: (value, profileId) => browserCall('searchQuery', value, profileId),
  navigationHistory: (id) => browserCall('navigationHistory', id),
  download: (id, action) => browserCall('download', id, action),
  chooseDownloadDirectory: () => browserCall('chooseDownloadDirectory'),
  clear: (parts, profileId) => browserCall('clear', parts, profileId),
  listOrigins: (profileId) => browserCall('listOrigins', profileId),
  clearOrigin: (origin, parts, profileId) => browserCall('clearOrigin', origin, parts, profileId),
  cleanupAgentTabs: (owner, keepTabIds) => browserCall('cleanupAgentTabs', owner, keepTabIds),
  openLink: (url, owner) => browserCall('openLink', url, owner),
  stopAgent: (owner, tabId) => browserCall('stopAgent', owner, tabId),
  resolveHandOff: (owner, tabId, handoffId, resumeControl) =>
    browserCall('resolveHandOff', owner, tabId, handoffId, resumeControl),
  agentMeta: (owner, meta) => browserCall('agentMeta', owner, meta),
  agentState: (owner, tabId) => browserCall('agentState', owner, tabId),
  passwordStatus: () => browserCall('passwordStatus'),
  passwordList: (profileId) => browserCall('passwordList', profileId),
  passwordReveal: (id, profileId) => browserCall('passwordReveal', id, profileId),
  passwordDelete: (id, profileId) => browserCall('passwordDelete', id, profileId),
  passwordRemoveIgnored: (origin, profileId) => browserCall('passwordRemoveIgnored', origin, profileId),
  onEvent: (listener) => {
    const callback = (_event: Electron.IpcRendererEvent, value: Parameters<typeof listener>[0]) => listener(value)
    ipcRenderer.on('browser:event', callback)
    return () => ipcRenderer.removeListener('browser:event', callback)
  },
}

let prepareHandler: ((request: PlatformPrepareRequest) => Promise<void>) | undefined
let hadPrepareOwner = false
let pendingPreparation: PlatformPrepareRequest | undefined
const prepareCancellations = new Set<(request: PlatformPrepareRequest) => void>()
ipcRenderer.on('platform:lifecycle-prepare', (_event, request: PlatformPrepareRequest) => {
  pendingPreparation = request
  const handler = prepareHandler
  void Promise.resolve()
    .then(() => {
      if (!handler && hadPrepareOwner) throw new Error('外观保存界面不可用，保存尚未确认')
      return handler?.(request)
    })
    .then(
      () => ({ ...request, ok: true }),
      (cause: unknown) => ({ ...request, ok: false, error: String(cause).slice(0, 2_048) }),
    )
    .then((reply) => {
      if (
        pendingPreparation?.requestId !== request.requestId ||
        pendingPreparation.documentGeneration !== request.documentGeneration
      )
        return
      return ipcRenderer.invoke('platform:lifecycle-reply', reply)
    })
    .catch((cause: unknown) => console.error(`界面准备回执失败：${String(cause)}`))
})
ipcRenderer.on('platform:lifecycle-cancel', (_event, request: PlatformPrepareRequest) => {
  if (
    pendingPreparation?.requestId !== request.requestId ||
    pendingPreparation.documentGeneration !== request.documentGeneration
  )
    return
  pendingPreparation = undefined
  for (const listener of prepareCancellations) listener(request)
})
const platform: PlatformAdapter = {
  browser,
  lifecycle: {
    onPrepare: (handler) => {
      if (prepareHandler) throw new Error('当前窗口已注册界面准备处理器')
      hadPrepareOwner = true
      prepareHandler = handler
      return () => {
        if (prepareHandler === handler) prepareHandler = undefined
      }
    },
    onCancel: (listener) => {
      prepareCancellations.add(listener)
      return () => {
        prepareCancellations.delete(listener)
      }
    },
  },
  ...(process.platform === 'win32'
    ? {
        titleBar: {
          update: (value: { background: string; foreground: string }) =>
            ipcRenderer.invoke('platform:title-bar-update', value),
          execute: (command: DesktopWindowCommand) => ipcRenderer.invoke('platform:window-command', command),
        },
      }
    : {}),
  desktopUpdates: {
    getInfo: () => ipcRenderer.invoke('platform:desktop-update-info'),
    check: (force) => ipcRenderer.invoke('platform:desktop-update-check', force),
  },
  storage: {
    getInfo: (hostId) => ipcRenderer.invoke('platform:storage-info', hostId),
    chooseTarget: (hostId) => ipcRenderer.invoke('platform:storage-choose', hostId),
    migrate: (input) => ipcRenderer.invoke('platform:storage-migrate', input),
    clearCache: (hostId) => ipcRenderer.invoke('platform:storage-cache', hostId),
    openDirectory: (input) => ipcRenderer.invoke('platform:storage-open', input),
  },
  listSavedHostConnections: () => ipcRenderer.invoke('platform:saved-connections'),
  removeSavedHostConnection: (url) => ipcRenderer.invoke('platform:remove-connection', url),
  getHostConnectionError: () => ipcRenderer.invoke('platform:connection-error'),
  getHostConnection: () => ipcRenderer.invoke('platform:connection'),
  retryHostConnection: () => ipcRenderer.invoke('platform:retry-connection'),
  setHostConnection: (value) => ipcRenderer.invoke('platform:set-connection', value),
  chooseDirectory: () => ipcRenderer.invoke('platform:directory'),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  getProjectApps: () => ipcRenderer.invoke('platform:project-apps'),
  openProject: (app, cwd) => ipcRenderer.invoke('platform:open-project', app, cwd),
  importTheme: () => ipcRenderer.invoke('platform:import-theme'),
  exportTheme: (theme) => ipcRenderer.invoke('platform:export-theme', theme),
  openPath: (path) => ipcRenderer.invoke('platform:open-path', path),
  openFile: (target) => ipcRenderer.invoke('platform:open-file', target),
  workspaceView: {
    read: () => ipcRenderer.invoke('platform:workspace-view-read'),
    save: (unified) => ipcRenderer.invoke('platform:workspace-view-save', unified),
  },
  shortcuts: {
    read: () => ipcRenderer.invoke('platform:shortcuts-read'),
    save: (value) => ipcRenderer.invoke('platform:shortcuts-save', value),
  },
}
contextBridge.exposeInMainWorld('piPlatform', platform)
