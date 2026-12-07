import { app, Menu, nativeImage, powerMonitor, shell, systemPreferences, Tray, type BrowserWindow } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import {
  computerOperations,
  type ComputerSnapshotOptions,
  type ComputerState,
  type ComputerReply,
} from '@pi-meme/contracts/computer-use'
import { validateReadArguments, SystemReadError } from '@pi-meme/contracts/system-read'
import type { SystemClientRequest } from '@pi-meme/contracts/system-tools'
import {
  acquireDriver,
  computerPlatformName,
  endRunSession,
  isComputerUseSupportedPlatform,
  releaseDriver,
  setSessionAgentCursor,
  startRunSession,
} from './driver'
import { AgentCursorOverlay } from './agent-cursor-overlay'
import { operate, resolveApp, type ComputerTargets, type TargetApp } from './native'

type Settings = Pick<ComputerState, 'enabled' | 'agentCursor'>
type Run = {
  hostId: string
  sessionId: string
  executionId: string
  registration: string
  sessionName: string
  sessionStarted: boolean
  nativeCursorAvailable: boolean
  controller: AbortController
  targets: ComputerTargets
}

function createTrayIcon(platform: 'darwin' | 'win32') {
  if (platform === 'darwin') return nativeImage.createEmpty()
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'dock', 'pi-dev-dark-512x512.png')
    : path.resolve(app.getAppPath(), '../../packages/assets/files/desktop/dock/pi-dev-dark-512x512.png')
  if (!existsSync(iconPath)) return nativeImage.createEmpty()
  const image = nativeImage.createFromPath(iconPath)
  if (image.isEmpty()) return nativeImage.createEmpty()
  return image.resize({ width: 16, height: 16 })
}

function needsScreenRecording(request: SystemClientRequest): boolean {
  if (request.operation === 'computer.screenshot') return true
  if (request.operation === 'computer.snapshot') {
    const second = request.args[1] as string | ComputerSnapshotOptions | undefined
    return typeof second === 'object' && second !== null && second.includeScreenshot === true
  }
  if (request.operation === 'computer.verify') {
    const fourth = request.args[3] as { includeScreenshot?: boolean } | undefined
    return fourth?.includeScreenshot === true
  }
  return false
}

export function registerComputerUse(
  handle: (channel: string, fn: (...args: unknown[]) => unknown) => void,
  getWindow: () => BrowserWindow | null,
) {
  if (!isComputerUseSupportedPlatform()) return
  const platform = computerPlatformName()
  const file = path.join(app.getPath('userData'), 'computer-use.json')
  let run: Run | undefined
  let busy = false
  let locked = false
  let tray: Tray | undefined
  const cursorOverlay = new AgentCursorOverlay()
  const stopped = new Map<string, string>()
  const notify = () => {
    const window = getWindow()
    if (window && !window.isDestroyed() && !window.webContents.isDestroyed())
      window.webContents.send('computer:changed')
  }
  function settings(): Settings {
    try {
      const value = JSON.parse(readFileSync(file, 'utf8')) as Partial<Settings> | null
      if (!value || typeof value !== 'object' || typeof value.enabled !== 'boolean') {
        throw new Error('电脑操控设置无效')
      }
      if (value.agentCursor !== undefined && typeof value.agentCursor !== 'boolean') {
        throw new Error('电脑操控设置无效')
      }
      return {
        enabled: value.enabled,
        agentCursor: value.agentCursor ?? true,
      }
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === 'ENOENT') {
        return { enabled: true, agentCursor: true }
      }
      throw cause
    }
  }
  function save(value: Settings) {
    writeFileSync(`${file}.tmp`, JSON.stringify(value), { mode: 0o600 })
    renameSync(`${file}.tmp`, file)
    notify()
  }
  function end(id?: string) {
    if (!run || (id && run.executionId !== id)) return
    const previous = run
    run = undefined
    previous.controller.abort()
    tray?.destroy()
    tray = undefined
    cursorOverlay.hide()
    if (previous.sessionStarted) void endRunSession(previous.sessionName)
    notify()
  }
  function stop(id: string) {
    if (run?.executionId !== id) return
    stopped.set(id, run.registration)
    end(id)
  }
  powerMonitor.on('lock-screen', () => {
    locked = true
    if (run) stop(run.executionId)
  })
  powerMonitor.on('unlock-screen', () => {
    locked = false
  })
  app.on('will-quit', () => {
    end()
    cursorOverlay.dispose()
    void releaseDriver()
  })
  app.on('web-contents-created', (_event, contents) => {
    const reset = () => {
      if (run && contents === getWindow()?.webContents) stop(run.executionId)
    }
    contents.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) reset()
    })
    contents.on('render-process-gone', reset)
    contents.on('destroyed', reset)
  })
  const state = (): ComputerState => ({
    ...settings(),
    platform,
    accessibility: platform === 'darwin' ? systemPreferences.isTrustedAccessibilityClient(false) : true,
    screenRecording: platform === 'darwin' ? systemPreferences.getMediaAccessStatus('screen') : 'granted',
  })
  function check(request: SystemClientRequest) {
    if (
      !request?.executionId ||
      !/^[a-f0-9]{64}$/.test(request.executionId) ||
      !request.session?.hostId ||
      !request.session.sessionId ||
      !request.registrationId
    )
      throw new SystemReadError('invalid-input', '电脑操控缺少有效的发起会话')
    if (!settings().enabled) throw new SystemReadError('disabled', '电脑操控已关闭，可在设置 → 电脑操控开启')
    if (locked || powerMonitor.getSystemIdleState(1) === 'locked')
      throw new SystemReadError('cancelled', '设备已锁定，电脑操作已停止')
    if (stopped.has(request.executionId)) throw new SystemReadError('cancelled', '用户已停止本轮电脑操作')
    if (!Number.isFinite(request.deadline) || Date.now() >= request.deadline)
      throw new SystemReadError('timeout', '电脑操作已过期')
    const op = computerOperations.find((item) => item.name === request.operation)
    if (!op || !Array.isArray(request.args)) throw new SystemReadError('not-supported', '不支持的电脑操作')
    validateReadArguments(op.inputSchema, request.args)
  }
  async function execute(request: SystemClientRequest) {
    check(request)
    if (busy || (run && run.executionId !== request.executionId))
      throw new SystemReadError('not-loaded', '电脑正在执行另一个操作，请稍后再试')
    busy = true
    try {
      const createdRun = !run
      if (!run) {
        const currentId = request.executionId!
        run = {
          hostId: request.session.hostId,
          sessionId: request.session.sessionId,
          executionId: currentId,
          registration: request.registrationId,
          sessionName: `pi-meme-${currentId.slice(0, 12)}`,
          sessionStarted: false,
          nativeCursorAvailable: false,
          controller: new AbortController(),
          targets: { windows: new Map(), tokens: new Map(), snapshots: new Map() },
        }
        try {
          tray = new Tray(createTrayIcon(platform))
          if (platform === 'darwin') tray.setTitle('电脑')
          tray.setToolTip('Pi meme 正在操控电脑')
          tray.setContextMenu(Menu.buildFromTemplate([{ label: '停止电脑操作', click: () => stop(currentId) }]))
        } catch {
          tray = undefined
        }
      }
      const current = run
      let driver: Awaited<ReturnType<typeof acquireDriver>>
      let target: TargetApp | undefined
      try {
        if (
          current.registration !== request.registrationId ||
          current.hostId !== request.session.hostId ||
          current.sessionId !== request.session.sessionId
        )
          throw new SystemReadError('permission-denied', '电脑操作来自其他客户端')
        if (platform === 'darwin') {
          if (request.operation !== 'computer.apps' && !systemPreferences.isTrustedAccessibilityClient(false))
            throw new SystemReadError('permission-denied', '请在设置 → 电脑操控开启 macOS 辅助功能')
          if (needsScreenRecording(request) && systemPreferences.getMediaAccessStatus('screen') !== 'granted')
            throw new SystemReadError('permission-denied', '请在设置 → 电脑操控开启 macOS 屏幕录制')
        }
        driver = await acquireDriver()
        if (request.operation !== 'computer.apps') {
          target = await resolveApp(driver, request.args[0], current.controller.signal)
        }
        current.controller.signal.throwIfAborted()
        if (!current.sessionStarted) {
          const started = await startRunSession(
            current.sessionName,
            { agentCursor: settings().agentCursor },
            current.controller.signal,
          )
          if (current.controller.signal.aborted || run !== current) {
            void endRunSession(current.sessionName)
            current.controller.signal.throwIfAborted()
          }
          current.sessionStarted = true
          current.nativeCursorAvailable = started.nativeCursorAvailable
        }
      } catch (cause) {
        if (createdRun && run === current && !current.sessionStarted) {
          end(current.executionId)
        }
        throw cause
      }
      const result = await operate(
        driver,
        current.sessionName,
        request.operation,
        request.args,
        target,
        current.targets,
        current.controller.signal,
        request.deadline,
        (event) => {
          if (settings().agentCursor && !current.nativeCursorAvailable) {
            cursorOverlay.animateTo(event)
          }
        },
      )
      current.controller.signal.throwIfAborted()
      return result
    } finally {
      busy = false
    }
  }
  async function reply(work: Promise<unknown>): Promise<ComputerReply> {
    try {
      return { ok: true, result: await work }
    } catch (cause) {
      if (cause instanceof SystemReadError)
        return { ok: false, code: cause.code, message: cause.message, details: cause.details }
      if (cause instanceof Error && cause.name === 'AbortError')
        return { ok: false, code: 'cancelled', message: '电脑操作已停止' }
      console.error('[computer-use] 本机执行异常:', cause)
      return { ok: false, code: 'internal-error', message: '本机执行失败，请检查电脑操控设置后重试' }
    }
  }
  handle('computer:state', state)
  handle('computer:execute', (r) => reply(execute(r as SystemClientRequest)))
  handle('computer:release', (registration, id) => {
    if (run && run.registration === registration && (!id || id === run.executionId)) end(run.executionId)
    if (typeof id === 'string') {
      if (stopped.get(id) === registration) stopped.delete(id)
    } else {
      for (const [key, owner] of stopped) if (owner === registration) stopped.delete(key)
    }
  })
  handle('computer:enable', (enabled) => {
    if (typeof enabled !== 'boolean') throw new Error('开关值无效')
    save({ ...settings(), enabled })
    if (!enabled && run) stop(run.executionId)
  })
  handle('computer:agent-cursor', async (enabled) => {
    if (typeof enabled !== 'boolean') throw new Error('开关值无效')
    save({ ...settings(), agentCursor: enabled })
    if (!enabled) cursorOverlay.hide()
    const activeRun = run
    if (activeRun?.sessionStarted) {
      const nativeAvailable = await setSessionAgentCursor(activeRun.sessionName, enabled)
      if (run === activeRun && activeRun.sessionStarted) {
        activeRun.nativeCursorAvailable = nativeAvailable
      }
    }
  })
  handle('computer:permission', async (kind) => {
    if (platform !== 'darwin') return
    if (kind === 'accessibility') systemPreferences.isTrustedAccessibilityClient(true)
    else if (kind !== 'screen') throw new Error('未知系统权限')
    await shell.openExternal(
      `x-apple.systempreferences:com.apple.preference.security?${
        kind === 'screen' ? 'Privacy_ScreenCapture' : 'Privacy_Accessibility'
      }`,
    )
  })
}
