import path from 'node:path'
import { WebContentsView, type BrowserWindow, type WebContents } from 'electron'
import overlayHtml from '../../renderer/browser-control.html?raw'
import {
  browserControlChannel,
  type BrowserControlAction,
  type BrowserControlState,
} from '../../shared/browser-control'

// An opaque origin with no application router, Host credentials or remote assets.
const overlayUrl = `data:text/html;charset=utf-8;base64,${Buffer.from(overlayHtml).toString('base64')}`

type Target = {
  window: BrowserWindow
  page: WebContentsView
  executionId: string
  agentName?: string
  label: string
  theme: BrowserControlState['theme']
  /** Coordinates in the page's visual viewport, before the page's layout zoom. */
  cursor?: { x: number; y: number }
  onAction: (action: BrowserControlAction | 'error') => void
}

type Shield = {
  target: Target
  view: WebContentsView
  web: WebContents
  ready: boolean
  dispose: () => void
}

function update(shield: Shield) {
  const { web, view, target } = shield
  const { page, window, agentName, label, theme, cursor } = target
  const bounds = page.getBounds()
  view.setBounds(bounds)
  const parent = window.contentView
  if (parent.children.at(-1) !== view) parent.addChildView(view)
  if (!shield.ready) return

  // The panel and the page zoom independently. Anchor the tip to the same DIP
  // rectangle as the page, while keeping the controls sized like the app UI.
  const chromeZoom = window.webContents.getZoomFactor()
  if (web.getZoomFactor() !== chromeZoom) web.setZoomFactor(chromeZoom)
  const state: BrowserControlState = { agentName: agentName?.trim() || 'Agent', label, theme }
  if (cursor) {
    const zoom = page.webContents.getZoomFactor()
    const x = (cursor.x * zoom) / bounds.width
    const y = (cursor.y * zoom) / bounds.height
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) state.cursor = { x, y }
  }
  web.send(browserControlChannel, state)
}

/** One native input shield for the foreground page. A new owner gets a new IPC endpoint. */
export class BrowserControlOverlay {
  private current?: Shield

  show(target: Target) {
    const { window, page, executionId } = target
    const previous = this.current?.target
    if (previous && (previous.window !== window || previous.page !== page || previous.executionId !== executionId)) {
      this.hide()
    }
    try {
      if (window.isDestroyed() || !page.getVisible() || !window.contentView.children.includes(page)) {
        this.hide()
        return
      }
      if (!this.current) {
        this.mount(target)
        return
      }
      this.current.target = target
      update(this.current)
    } catch {
      this.hide()
      target.onAction('error')
    }
  }

  hide() {
    const shield = this.current
    if (!shield) return
    // Invalidate queued clicks and late load failures before touching native views.
    this.current = undefined
    shield.dispose()
    const { window } = shield.target
    if (!window.isDestroyed()) window.contentView.removeChildView(shield.view)
    if (!shield.web.isDestroyed()) shield.web.close()
  }

  private mount(target: Target) {
    const { window, page } = target
    const app = window.webContents
    const guest = page.webContents
    const view = new WebContentsView({
      webPreferences: {
        partition: 'pi-meme-browser-control',
        preload: path.join(__dirname, 'browser-control.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        navigateOnDragDrop: false,
      },
    })
    const web = view.webContents
    let keepAppFocus = app.isFocused()
    const rememberAppFocus = () => {
      keepAppFocus = true
    }
    const moveGuestFocus = () => {
      if (this.current?.web !== web || window.isDestroyed() || !window.isFocused()) return
      if (keepAppFocus) app.focus()
      else web.focus()
    }
    const fail = () => {
      if (this.current?.web !== web) return
      const { onAction } = this.current.target
      this.hide()
      onAction('error')
    }
    const timeout = setTimeout(fail, 5000)
    const shield: Shield = {
      target,
      view,
      web,
      ready: false,
      dispose: () => {
        clearTimeout(timeout)
        guest.off('focus', moveGuestFocus)
        app.off('focus', rememberAppFocus)
      },
    }
    this.current = shield
    view.setBackgroundColor('#00000000')
    web.setWindowOpenHandler(() => ({ action: 'deny' }))
    web.on('will-frame-navigate', (event) => event.preventDefault())
    web.on('will-redirect', (event) => event.preventDefault())
    web.once('preload-error', fail)
    web.once('render-process-gone', fail)
    web.once('unresponsive', fail)
    web.once('destroyed', fail)
    web.on('focus', () => {
      if (this.current !== shield || window.isDestroyed()) return
      if (keepAppFocus && !shield.ready && window.isFocused()) app.focus()
      else keepAppFocus = false
    })
    app.on('focus', rememberAppFocus)
    guest.on('focus', moveGuestFocus)
    web.ipc.on(browserControlChannel, (event, action: unknown) => {
      if (this.current !== shield || event.senderFrame !== web.mainFrame || web.getURL() !== overlayUrl) return
      if (action === 'ready') {
        clearTimeout(timeout)
        shield.ready = true
        this.show(shield.target)
      } else if (shield.ready && (action === 'takeOver' || action === 'stop')) {
        shield.target.onAction(action)
      }
    })

    // Mount synchronously, including while Chromium is creating the first frame.
    update(shield)
    if (guest.isFocused()) moveGuestFocus()
    void web.loadURL(overlayUrl).catch(fail)
  }
}
