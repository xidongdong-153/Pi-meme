import { app, BrowserWindow, dialog, type WebContents, type WebFrameMain } from 'electron'
import { randomUUID } from 'node:crypto'
import type { PlatformPrepareRequest } from '@pi-meme/contracts/host'
import { recoveryUrl } from './recovery-page'

type Reason = PlatformPrepareRequest['reason']
type Reply = Pick<PlatformPrepareRequest, 'requestId' | 'documentGeneration'> & {
  ok: boolean
  error?: string
}
type Pending = {
  request: PlatformPrepareRequest
  frame: WebFrameMain
  resolve: () => void
  reject: (cause: Error) => void
  timer: ReturnType<typeof setTimeout>
  acknowledged: boolean
}

class RendererUnavailableError extends Error {}

const rendererUnavailable = '界面进程不可用，保存尚未确认'
const preparationTimeout = 5_000
const coordinators = new WeakMap<BrowserWindow, WindowPreparation>()

/** Coordinates only renderer preparation; all business writes stay on HTTP. */
class WindowPreparation {
  private readonly contents: WebContents
  private documentGeneration = 0
  private pending?: Pending
  private running?: Promise<boolean>
  private runningReason?: Reason
  private allowingClose = false
  private rendererGone = false

  constructor(
    private window: BrowserWindow,
    private trustedOrigin: () => string,
    private launchUrl?: string,
  ) {
    const contents = (this.contents = window.webContents)
    window.on('close', (event) => {
      if (this.allowingClose) {
        this.allowingClose = false
        return
      }
      event.preventDefault()
      if (process.platform !== 'darwin' && BrowserWindow.getAllWindows().length === 1) {
        app.quit()
        return
      }
      void this.run('close', () => this.close()).catch((cause: unknown) => console.error(String(cause)))
    })
    contents.on('will-prevent-unload', () => this.cancel())
    contents.on('did-start-navigation', (details) => {
      if (!details.isMainFrame || details.isSameDocument) return
      this.cancel(new RendererUnavailableError('界面已开始导航，保存尚未确认'))
      this.documentGeneration += 1
    })
    contents.on('render-process-gone', () => {
      this.rendererGone = true
      this.cancel(new RendererUnavailableError('界面进程已退出，保存尚未确认'), false)
    })
    contents.on('dom-ready', () => {
      this.rendererGone = false
    })
    const closed = () => this.cancel(new RendererUnavailableError('窗口已关闭'), false)
    contents.once('destroyed', closed)
    window.once('closed', closed)
  }

  private rendererFrame() {
    const contents = this.contents
    if (this.window.isDestroyed() || contents.isDestroyed() || this.rendererGone || contents.isCrashed()) return
    const frame = contents.mainFrame
    if (frame && !frame.isDestroyed() && !frame.detached) return frame
  }

  private close() {
    this.allowingClose = true
    try {
      this.window.close()
    } catch (cause) {
      this.allowingClose = false
      throw cause
    }
  }

  cancel(cause?: Error, notify = true) {
    const pending = this.pending
    if (!pending) return
    this.pending = undefined
    clearTimeout(pending.timer)
    if (!pending.acknowledged) pending.reject(cause ?? new Error('已取消界面关闭准备'))
    if (!notify) return
    try {
      if (this.rendererFrame() === pending.frame) pending.frame.send('platform:lifecycle-cancel', pending.request)
    } catch (cause) {
      console.warn('发送界面关闭准备取消通知失败', cause)
    }
  }

  reply(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('界面准备回执无效')
    const reply = value as Reply
    if (
      typeof reply.requestId !== 'string' ||
      !Number.isSafeInteger(reply.documentGeneration) ||
      typeof reply.ok !== 'boolean' ||
      (reply.error !== undefined && (typeof reply.error !== 'string' || reply.error.length > 2_048))
    )
      throw new Error('界面准备回执无效')
    const pending = this.pending
    if (
      !pending ||
      pending.acknowledged ||
      reply.requestId !== pending.request.requestId ||
      reply.documentGeneration !== this.documentGeneration ||
      reply.documentGeneration !== pending.request.documentGeneration
    )
      return false
    if (reply.ok) {
      clearTimeout(pending.timer)
      pending.acknowledged = true
      pending.resolve()
    } else {
      this.cancel(new Error(reply.error || '外观保存尚未确认'))
    }
    return true
  }

  private async prepare(reason: Reason): Promise<void> {
    if (this.window.isDestroyed() || this.contents.isDestroyed()) throw new RendererUnavailableError('窗口已关闭')
    let frame: WebFrameMain | undefined
    let url: string | undefined
    try {
      frame = this.rendererFrame()
      url = frame?.url
    } catch (cause) {
      throw new RendererUnavailableError(rendererUnavailable, { cause })
    }
    if (!frame) throw new RendererUnavailableError(rendererUnavailable)
    if (!url || url === 'about:blank' || url === recoveryUrl || (this.launchUrl && url === this.launchUrl)) return
    if (new URL(url).origin !== this.trustedOrigin()) throw new Error('当前界面来源不可信，保存尚未确认')

    const request: PlatformPrepareRequest = {
      requestId: randomUUID(),
      documentGeneration: this.documentGeneration,
      reason,
    }
    const { promise, resolve, reject } = Promise.withResolvers<void>()
    const timer = setTimeout(() => this.cancel(new Error('等待外观保存确认超时，保存尚未确认')), preparationTimeout)
    this.pending = { request, frame, resolve, reject, timer, acknowledged: false }
    try {
      frame.send('platform:lifecycle-prepare', request)
    } catch (cause) {
      this.cancel(new RendererUnavailableError(rendererUnavailable, { cause }), false)
    }
    return promise
  }

  run(reason: Reason, action: () => void, confirm?: () => Promise<boolean>): Promise<boolean> {
    const closing = (value: Reason | undefined) => value === 'close' || value === 'quit'
    // Repeated close/quit gestures share one barrier, but must not join a reload or maintenance action.
    if (this.running) {
      return reason === this.runningReason || (closing(reason) && closing(this.runningReason))
        ? this.running
        : Promise.resolve(false)
    }
    if (this.pending) return Promise.resolve(false)
    this.runningReason = reason
    const task = (async () => {
      for (;;) {
        try {
          await this.prepare(reason)
          break
        } catch (cause) {
          this.cancel()
          if (reason === 'maintenance') throw cause
          if (this.window.isDestroyed()) return false
          if (!app.isPackaged && closing(reason) && cause instanceof RendererUnavailableError) {
            console.warn('Dev 关窗或退出前未能确认外观保存', cause)
            break
          }
          const result = await dialog.showMessageBox(this.window, {
            type: 'warning',
            message: '外观保存尚未确认',
            detail: `${cause instanceof Error ? cause.message : String(cause)}\n仍然继续可能丢失本次尚未确认的外观修改。`,
            buttons: ['重试保存', '取消', '仍然继续'],
            defaultId: 1,
            cancelId: 1,
            noLink: true,
          })
          if (result.response === 0) continue
          if (result.response !== 2 || this.window.isDestroyed()) return false
          break
        }
      }
      if (confirm && !(await confirm())) return false
      if (this.window.isDestroyed()) return false
      action()
      return true
    })()
    const settled: Promise<boolean> = task.finally(() => {
      if (this.running === settled) {
        this.running = undefined
        this.runningReason = undefined
      }
    })
    this.running = settled
    return settled
  }

  closePrepared(reason: 'close' | 'quit', confirm?: () => Promise<boolean>) {
    return this.run(reason, () => this.close(), confirm)
  }
}

export function attachWindowPreparation(window: BrowserWindow, trustedOrigin: () => string, launchUrl?: string) {
  coordinators.set(window, new WindowPreparation(window, trustedOrigin, launchUrl))
}

export function replyWindowPreparation(window: BrowserWindow, value: unknown) {
  return coordinators.get(window)?.reply(value) ?? false
}

export function cancelWindowPreparation(window: BrowserWindow | null) {
  if (window) coordinators.get(window)?.cancel()
}

export async function closePreparedWindow(
  window: BrowserWindow,
  reason: 'close' | 'quit',
  confirm?: () => Promise<boolean>,
) {
  const coordinator = coordinators.get(window)
  if (!coordinator) throw new Error('窗口关闭准备尚未初始化')
  if (window.isDestroyed()) return true
  const contents = window.webContents
  const result = Promise.withResolvers<boolean>()
  const closed = () => result.resolve(true)
  const prevented = () => result.resolve(false)
  window.once('closed', closed)
  contents?.once('will-prevent-unload', prevented)
  try {
    if (!(await coordinator.closePrepared(reason, confirm))) return window.isDestroyed()
    return await result.promise
  } finally {
    window.removeListener('closed', closed)
    contents?.removeListener('will-prevent-unload', prevented)
  }
}

export function reloadPreparedWindow(window: BrowserWindow, ignoreCache = false) {
  const coordinator = coordinators.get(window)
  if (!coordinator) throw new Error('窗口关闭准备尚未初始化')
  return coordinator.run(ignoreCache ? 'forceReload' : 'reload', () => {
    if (ignoreCache) window.webContents.reloadIgnoringCache()
    else window.webContents.reload()
  })
}

export async function prepareWindowMaintenance(window: BrowserWindow | null) {
  if (!window || window.isDestroyed()) throw new Error('界面不可用，不能确认保存并维护存储')
  const coordinator = coordinators.get(window)
  if (!coordinator || !(await coordinator.run('maintenance', () => {})))
    throw new Error('已有界面关闭准备正在进行，不能维护存储')
}
