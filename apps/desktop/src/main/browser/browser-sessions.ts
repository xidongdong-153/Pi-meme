import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, dialog, session, systemPreferences, type DownloadItem, type WebContents } from 'electron'
import type { BrowserDownload, BrowserPermission, BrowserSnapshot } from '@pi-meme/contracts/browser'
import { isBrowserProfileId } from '@pi-meme/contracts/browser-profiles'

type ProfileOptions = {
  rpc: <T>(method: string, args?: unknown[]) => Promise<T>
  getWindow: () => BrowserWindow | null
  isTab: (web: WebContents) => boolean
  onPermissionPrompt: (web: WebContents) => boolean
  changed: () => void
}

type Update = 'settings' | 'permission' | 'history' | 'search-query' | 'download' | 'clear-downloads'

function websiteOrigin(input: string) {
  const url = URL.parse(input)
  return url && (url.protocol === 'http:' || url.protocol === 'https:') ? url.origin : undefined
}

export function browserSessions(options: ProfileOptions) {
  const sessions = new Map<string | undefined, Promise<BrowserSession>>()
  // Different profiles can download into the same OS directory before either file exists.
  const destinations = new Set<string>()
  return (id?: unknown) => {
    if (id !== undefined && !isBrowserProfileId(id)) throw new Error('浏览器档案标识无效')
    const existing = sessions.get(id)
    if (existing) return existing
    // The local Host must confirm registration before Chromium creates any on-disk partition.
    const loading = options
      .rpc<BrowserSnapshot>('browser:snapshot', id === undefined ? [] : [id])
      .then((snapshot) => new BrowserSession(options, id, snapshot, destinations))
      .catch((cause) => {
        sessions.delete(id)
        throw cause
      })
    sessions.set(id, loading)
    return loading
  }
}

export class BrowserSession {
  readonly partition: string
  readonly guestSession: Electron.Session
  readonly activeDownloads = new Map<string, DownloadItem>()
  private pending: Promise<unknown> = Promise.resolve()
  private permissionPending = false

  constructor(
    private readonly options: ProfileOptions,
    readonly id: string | undefined,
    public snapshot: BrowserSnapshot,
    private readonly destinations: Set<string>,
  ) {
    this.partition = id ? `persist:pi-meme-browser-personal-${id}` : 'persist:pi-meme-browser-v1'
    this.guestSession = session.fromPartition(this.partition)
    this.registerPermissions()
    this.guestSession.on('will-download', (_event, item, web) => this.download(item, web))
  }

  private request(method: 'snapshot' | Update, args: unknown[]) {
    // Keep snapshot replacement in dispatch order, including delayed download and permission callbacks.
    const result = this.pending.then(async () => {
      if (this.id !== undefined) args.push(this.id)
      this.snapshot = await this.options.rpc<BrowserSnapshot>(`browser:${method}`, args)
      if (method !== 'snapshot') this.options.changed()
      return this.snapshot
    })
    this.pending = result.catch(() => {})
    return result
  }

  refresh() {
    return this.request('snapshot', [])
  }

  update(method: Update, ...args: unknown[]) {
    return this.request(method, args)
  }

  private registerPermissions() {
    const isGuest = (web: WebContents | null, origin: string) => {
      if (!web || web.isDestroyed() || web.session !== this.guestSession || web.mainFrame.origin !== origin)
        return false
      if (this.options.isTab(web)) return true
      const parent = BrowserWindow.fromWebContents(web)?.getParentWindow()
      return Boolean(parent && parent === this.options.getWindow())
    }
    const setting = (origin: string, permission: string) =>
      this.snapshot.permissions.find((item) => item.origin === origin && item.permission === permission)?.value ?? 'ask'
    this.guestSession.setPermissionCheckHandler((web, permission, requestingOrigin, details) => {
      // Chromium passes an origin URL (with a trailing slash). Settings store the serialized origin.
      const origin = websiteOrigin(requestingOrigin)
      if (!origin || !details.isMainFrame || !isGuest(web, origin)) return false
      if (details.embeddingOrigin && websiteOrigin(details.embeddingOrigin) !== origin) return false
      if (details.securityOrigin && websiteOrigin(details.securityOrigin) !== origin) return false
      return setting(origin, permission) === 'allow'
    })
    this.guestSession.setPermissionRequestHandler((web, permission, callback, details) => {
      void (async () => {
        const origin = websiteOrigin(details.requestingUrl)
        if (!origin || !details.isMainFrame || !isGuest(web, origin)) return false
        const value = setting(origin, permission)
        if (value === 'deny') return false
        const prompts: Record<string, string> = {
          media: '使用摄像头或麦克风',
          geolocation: '获取位置',
          'clipboard-read': '读取剪贴板',
          notifications: '发送通知',
          fullscreen: '进入全屏',
        }
        if (!Object.hasOwn(prompts, permission) || this.permissionPending) return false
        let grant = value === 'allow'
        if (!grant) {
          const window = this.options.getWindow()
          if (!window || !this.options.onPermissionPrompt(web)) return false
          this.permissionPending = true
          try {
            const result = await dialog.showMessageBox(window, {
              type: 'question',
              title: '网站权限',
              message: `${origin} 请求${prompts[permission]}`,
              buttons: ['拒绝', '仅本次允许', '始终允许', '始终拒绝'],
              defaultId: 0,
              cancelId: 0,
            })
            if (!isGuest(web, origin)) return false
            grant = result.response === 1 || result.response === 2
            if (result.response >= 2)
              await this.update('permission', {
                origin,
                permission,
                value: result.response === 2 ? 'allow' : 'deny',
              } satisfies BrowserPermission)
          } finally {
            this.permissionPending = false
          }
        }
        if (grant && permission === 'media' && process.platform === 'darwin') {
          const types = (details as { mediaTypes?: string[] }).mediaTypes ?? []
          for (const type of types)
            if (type === 'audio' || type === 'video')
              grant = (await systemPreferences.askForMediaAccess(type === 'audio' ? 'microphone' : 'camera')) && grant
        }
        return grant && isGuest(web, origin)
      })().then(callback, () => callback(false))
    })
  }

  private download(item: DownloadItem, web: WebContents) {
    if (!web || web.isDestroyed() || web.session !== this.guestSession || !this.options.isTab(web)) {
      item.cancel()
      return
    }
    const id = randomUUID()
    this.activeDownloads.set(id, item)
    const record: BrowserDownload = {
      id,
      url: item.getURL(),
      name: item.getFilename(),
      path: '',
      received: 0,
      total: item.getTotalBytes(),
      state: 'progressing',
      createdAt: new Date().toISOString(),
    }
    let lastWrite = 0
    const save = () => this.update('download', { ...record }).catch(console.error)
    item.on('updated', (_event, state) => {
      record.received = item.getReceivedBytes()
      record.total = item.getTotalBytes()
      record.path = item.getSavePath()
      if (state === 'interrupted') record.state = 'interrupted'
      if (Date.now() - lastWrite > 700) {
        lastWrite = Date.now()
        void save()
      }
    })
    const config = this.snapshot.settings
    const directory = config.downloadDirectory || app.getPath('downloads')
    const name = path.basename(item.getFilename())
    let destination = path.join(directory, name)
    if (config.askDownload) item.setSaveDialogOptions({ defaultPath: destination })
    else {
      const extension = path.extname(name)
      const stem = name.slice(0, name.length - extension.length)
      for (let index = 1; this.destinations.has(destination) || existsSync(destination); index++)
        destination = path.join(directory, `${stem} (${index})${extension}`)
      this.destinations.add(destination)
      item.setSavePath(destination)
    }
    item.once('done', (_event, state) => {
      if (!config.askDownload) this.destinations.delete(destination)
      this.activeDownloads.delete(id)
      record.state = state
      record.path = item.getSavePath()
      record.received = item.getReceivedBytes()
      void save()
    })
    void save()
  }
}
