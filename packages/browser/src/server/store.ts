import { mkdir, open, readFile, readdir, rename, writeFile, rm } from 'node:fs/promises'
import { constants } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import type {
  BrowserAnnotation,
  BrowserDownload,
  BrowserPermission,
  BrowserSettings,
  BrowserSnapshot,
  BrowserTab,
  BrowserWorkspace,
  BrowserWorkspaceMetadata,
} from '@pi-meme/contracts/browser'
import { personalBrowserProfileId, personalTabLimit } from '@pi-meme/contracts/browser-profiles'
import { validAnnotation } from '../shared/annotations'
import { personalWorkspaceFields, workspaceTab } from './workspace'

const collaborationTabLimit = 32
const validTabId = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9-]{1,128}$/.test(id)

function validateTab(owner: string, tab: BrowserTab) {
  if (
    tab?.owner !== owner ||
    !validTabId(tab.id) ||
    typeof tab.url !== 'string' ||
    (tab.url !== 'about:blank' && !/^https?:\/\//.test(tab.url))
  )
    throw new Error('网页标签目标无效')
}

const defaults: BrowserSettings = {
  links: 'external',
  localLinks: 'internal',
  search: 'bing',
  searchSuggestions: true,
  fullUrl: false,
  screenshots: 'element',
  restore: true,
  downloadDirectory: '',
  askDownload: true,
}
function empty(): BrowserSnapshot {
  return {
    settings: { ...defaults },
    permissions: [],
    history: [],
    searchQueries: [],
    downloads: [],
  }
}
const digest = (text: string) => createHash('sha256').update(text).digest('hex')
type SavedAnnotation = Omit<BrowserAnnotation, 'image'> & { asset?: string }
type SavedWorkspace = Omit<BrowserWorkspace, 'annotations' | 'editor'> & {
  annotations: SavedAnnotation[]
  editor?: SavedAnnotation
}

export async function writeJson(target: string, value: unknown) {
  const temporary = `${target}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, JSON.stringify(value), { mode: 0o600 })
    await rename(temporary, target)
  } finally {
    await rm(temporary, { force: true })
  }
}

export class BrowserStore {
  private state = empty()
  private pending: Promise<unknown> = Promise.resolve()
  constructor(
    private readonly directory: string,
    private readonly personalOwner?: string,
  ) {}
  async initialize() {
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    try {
      const saved = JSON.parse(await readFile(path.join(this.directory, 'state.json'), 'utf8')) as BrowserSnapshot
      if (
        !saved ||
        !Array.isArray(saved.permissions) ||
        !Array.isArray(saved.history) ||
        !Array.isArray(saved.downloads)
      )
        throw new Error('浏览器存档结构无效')
      const savedSettings =
        saved.settings && typeof saved.settings === 'object' ? (saved.settings as Record<string, unknown>) : {}
      const restoredSettings: Record<string, unknown> = { ...defaults }
      for (const key of Object.keys(defaults)) {
        if (Object.hasOwn(savedSettings, key)) restoredSettings[key] = savedSettings[key]
      }
      this.state = {
        ...saved,
        settings: restoredSettings as BrowserSettings,
        searchQueries: Array.isArray(saved.searchQueries) ? saved.searchQueries : [],
        downloads: saved.downloads.map((item) =>
          item.state === 'progressing' ? { ...item, state: 'interrupted' } : item,
        ),
      }
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause
    }
  }
  snapshot() {
    return structuredClone(this.state)
  }
  private serialize<T>(action: () => Promise<T>) {
    const result = this.pending.then(action)
    this.pending = result.catch(() => {})
    return result
  }
  private write(file: string, value: unknown) {
    return writeJson(path.join(this.directory, file), value)
  }
  private change(action: (state: BrowserSnapshot) => void) {
    return this.serialize(async () => {
      const next = this.snapshot()
      action(next)
      await this.write('state.json', next)
      this.state = next
      return this.snapshot()
    })
  }
  settings(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('浏览器设置无效')
    const patch = value as Partial<BrowserSettings>
    for (const [key, item] of Object.entries(patch)) {
      if (!Object.hasOwn(defaults, key)) throw new Error('未知浏览器设置')
      const choices: Record<string, string[]> = {
        links: ['internal', 'external'],
        localLinks: ['internal', 'external'],
        search: ['bing', 'google', 'duckduckgo'],
        screenshots: ['element', 'viewport', 'none'],
      }
      if (
        choices[key]
          ? !choices[key].includes(String(item))
          : key === 'downloadDirectory'
            ? typeof item !== 'string' || (item !== '' && !path.isAbsolute(item))
            : typeof item !== 'boolean'
      )
        throw new Error('浏览器设置值无效')
    }
    return this.change((state) => {
      Object.assign(state.settings, patch)
    })
  }
  permission(value: unknown) {
    const item = value as BrowserPermission
    if (
      !item ||
      new URL(item.origin).origin !== item.origin ||
      !['http:', 'https:'].includes(new URL(item.origin).protocol) ||
      ![
        'media',
        'geolocation',
        'clipboard-read',
        'notifications',
        'display-capture',
        'midi',
        'pointerLock',
        'fullscreen',
      ].includes(item.permission) ||
      !['ask', 'allow', 'deny'].includes(item.value)
    )
      throw new Error('网站权限无效')
    return this.change((state) => {
      state.permissions = state.permissions.filter((p) => p.origin !== item.origin || p.permission !== item.permission)
      if (item.value !== 'ask') state.permissions.push(item)
    })
  }
  history(value?: unknown) {
    return this.change((state) => {
      if (typeof value === 'string') state.history = state.history.filter((item) => item.id !== value)
      else if (value && typeof value === 'object') {
        if ('faviconOf' in value) {
          // A late icon must not recreate a cleared visit or replace a newer visit to the same URL.
          const visit = state.history.find((item) => item.id === value.faviconOf)
          if (visit && 'favicon' in value && typeof value.favicon === 'string') visit.favicon = value.favicon
          return
        }
        const item = value as NonNullable<BrowserSnapshot['history']>[number]
        if (!item.id || !/^https?:\/\//.test(item.url) || typeof item.title !== 'string')
          throw new Error('浏览记录无效')
        const existing = state.history.find((previous) => previous.url === item.url)
        const sameVisit = existing && existing.visitedAt === item.visitedAt
        const nextItem = {
          ...item,
          favicon: item.favicon || existing?.favicon,
          visitCount: sameVisit ? (existing.visitCount ?? 1) : (existing?.visitCount ?? 0) + 1,
        }
        state.history = [nextItem, ...state.history.filter((previous) => previous.url !== item.url)].slice(0, 2000)
      } else {
        state.history = []
        state.searchQueries = []
      }
    })
  }
  searchQuery(value?: unknown) {
    return this.change((state) => {
      const queries = state.searchQueries ?? []
      if (value === undefined) {
        state.searchQueries = []
        return
      }
      if (typeof value === 'object' && value !== null && 'remove' in value) {
        const target = String((value as { remove?: unknown }).remove ?? '')
          .trim()
          .toLocaleLowerCase()
        state.searchQueries = queries.filter((item) => item.query.toLocaleLowerCase() !== target)
        return
      }
      if (typeof value === 'string') {
        const text = value.trim()
        if (!text || text.length > 200) return
        const lower = text.toLocaleLowerCase()
        const existing = queries.find((item) => item.query.toLocaleLowerCase() === lower)
        const next = {
          query: text,
          usedAt: new Date().toISOString(),
          count: (existing?.count ?? 0) + 1,
        }
        state.searchQueries = [next, ...queries.filter((item) => item.query.toLocaleLowerCase() !== lower)].slice(
          0,
          200,
        )
      }
    })
  }
  download(value: BrowserDownload | string) {
    return this.change((state) => {
      state.downloads =
        typeof value === 'string'
          ? state.downloads.filter((item) => item.id !== value)
          : [value, ...state.downloads.filter((item) => item.id !== value.id)].slice(0, 500)
    })
  }
  clearDownloads() {
    return this.change((state) => {
      state.downloads = state.downloads.filter((item) => item.state === 'progressing')
    })
  }
  private workspaceFile(owner: string) {
    if (!owner || owner.length > 2048) throw new Error('浏览器草稿目标无效')
    if (this.personalOwner ? this.personalOwner !== owner : personalBrowserProfileId(owner) !== undefined)
      throw new Error('浏览器工作区不属于当前档案')
    return `workspace-${digest(owner)}.json`
  }
  private async saveAnnotation(value: BrowserAnnotation): Promise<SavedAnnotation> {
    if (!validAnnotation(value)) throw new Error('网页批注无效或内容过大')
    const { image, ...record } = value
    if (!image) return record
    const bytes = Buffer.from(image.data, 'base64')
    if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
      throw new Error('批注截图必须是 PNG')
    const asset = digest(image.data)
    await writeFile(path.join(this.directory, `${asset}.png`), bytes, { mode: 0o600, flag: 'wx' }).catch((cause) => {
      if ((cause as NodeJS.ErrnoException).code !== 'EEXIST') throw cause
    })
    return { ...record, asset }
  }
  private async loadAnnotation({ asset, ...value }: SavedAnnotation): Promise<BrowserAnnotation> {
    if (!asset) return value
    if (!/^[a-f0-9]{64}$/.test(asset)) throw new Error('批注图片引用无效')
    const handle = await open(path.join(this.directory, `${asset}.png`), constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const info = await handle.stat()
      if (!info.isFile() || info.size < 8 || info.size > 8 * 1024 * 1024) throw new Error('批注截图文件无效或过大')
      const bytes = Buffer.alloc(info.size)
      let offset = 0
      while (offset < bytes.length) {
        const result = await handle.read(bytes, offset, bytes.length - offset, offset)
        if (!result.bytesRead) throw new Error('批注截图在读取期间发生变化')
        offset += result.bytesRead
      }
      if ((await handle.stat()).size !== info.size) throw new Error('批注截图在读取期间发生变化')
      const data = bytes.toString('base64')
      if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) || digest(data) !== asset)
        throw new Error('批注截图内容与引用不匹配')
      return { ...value, image: { type: 'image', mimeType: 'image/png', data } }
    } finally {
      await handle.close()
    }
  }
  private async readSavedWorkspace(owner: string, reset = false): Promise<SavedWorkspace> {
    if (reset) {
      return this.serialize(async () => {
        const empty: SavedWorkspace = { tabs: [], annotations: [] }
        if (this.personalOwner) {
          const { bookmarks } = await this.readWorkspaceFile(owner)
          empty.bookmarks = personalWorkspaceFields({ bookmarks, tabs: [] }).bookmarks
        }
        await this.write(this.workspaceFile(owner), empty)
        await this.collectAssets()
        return empty
      })
    }
    await this.pending
    return this.readWorkspaceFile(owner)
  }
  private async readWorkspaceFile(owner: string): Promise<SavedWorkspace> {
    try {
      return JSON.parse(await readFile(path.join(this.directory, this.workspaceFile(owner)), 'utf8')) as SavedWorkspace
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause
      return { tabs: [], annotations: [] }
    }
  }
  /** Pure archive query: never restores tabs, resets a workspace, or loads screenshot files. */
  async peekWorkspace(owner: string): Promise<BrowserWorkspaceMetadata> {
    const saved = await this.readSavedWorkspace(owner)
    const metadata = ({ asset, ...item }: SavedAnnotation) => ({ ...item, hasImage: Boolean(asset) })
    return {
      tabs: saved.tabs
        .filter((tab) => tab.owner === owner)
        .map((tab) => ({ ...workspaceTab(tab, false), loading: false, canGoBack: false, canGoForward: false })),
      annotations: saved.annotations.map(metadata),
      ...(saved.editor ? { editor: metadata(saved.editor) } : {}),
    }
  }
  async annotationImage(owner: string, id: string) {
    const saved = await this.readSavedWorkspace(owner)
    const item = saved.annotations.find((item) => item.id === id)
    if (!item) throw new Error('当前会话中不存在此批注')
    const annotation = await this.loadAnnotation(item)
    if (!annotation.image) throw new Error('此批注没有截图')
    return annotation.image
  }
  async workspace(owner: string, reset = false): Promise<BrowserWorkspace> {
    const saved = await this.readSavedWorkspace(owner, reset)
    const tabs = saved.tabs
      .filter((tab) => tab.owner === owner)
      .map((tab) => ({
        ...workspaceTab(tab, Boolean(this.personalOwner)),
        loading: false,
        canGoBack: false,
        canGoForward: false,
      }))
    return {
      tabs,
      ...(this.personalOwner ? personalWorkspaceFields({ ...saved, tabs }) : {}),
      annotations: await Promise.all(saved.annotations.map((item) => this.loadAnnotation(item))),
      ...(saved.editor ? { editor: await this.loadAnnotation(saved.editor) } : {}),
    }
  }
  agentTabs(owner: string, change: unknown) {
    if (this.personalOwner || !change || typeof change !== 'object' || Array.isArray(change))
      throw new Error('协作标签操作无效')
    const { append, removeIds = [] } = change as { append?: BrowserTab; removeIds?: string[] }
    if (!Array.isArray(removeIds) || !removeIds.every(validTabId) || (!append && !removeIds.length))
      throw new Error('协作标签操作无效')
    if (append !== undefined) validateTab(owner, append)
    return this.serialize(async () => {
      const file = this.workspaceFile(owner)
      const saved = await this.readWorkspaceFile(owner)
      const removed = new Set(removeIds)
      const tabs = saved.tabs.filter((tab) => !removed.has(tab.id))
      if (append && !tabs.some((tab) => tab.id === append.id)) {
        if (tabs.length >= collaborationTabLimit) throw new Error('当前聊天的网页标签已达上限')
        tabs.push(workspaceTab(append, false))
      }
      await this.write(file, { ...saved, tabs })
    })
  }
  saveWorkspace(owner: string, value: BrowserWorkspace) {
    return this.serialize(async () => {
      const file = this.workspaceFile(owner)
      if (
        !value ||
        !Array.isArray(value.tabs) ||
        !Array.isArray(value.annotations) ||
        value.tabs.length > (this.personalOwner ? personalTabLimit : collaborationTabLimit) ||
        value.annotations.length > 100
      )
        throw new Error('浏览器工作区无效或超出数量限制')
      for (const tab of value.tabs) validateTab(owner, tab)
      const saved: SavedWorkspace = {
        tabs: value.tabs.map((tab) => workspaceTab(tab, Boolean(this.personalOwner))),
        ...(this.personalOwner ? personalWorkspaceFields(value) : {}),
        annotations: await Promise.all(value.annotations.map((item) => this.saveAnnotation(item))),
        ...(value.editor ? { editor: await this.saveAnnotation(value.editor) } : {}),
      }
      await this.write(file, saved)
      await this.collectAssets()
    })
  }
  private async collectAssets() {
    const files = await readdir(this.directory)
    const used = new Set<string>()
    for (const file of files.filter((name) => /^workspace-[a-f0-9]{64}\.json$/.test(name))) {
      const value = JSON.parse(await readFile(path.join(this.directory, file), 'utf8')) as SavedWorkspace
      for (const annotation of [...value.annotations, ...(value.editor ? [value.editor] : [])])
        if (annotation.asset) used.add(annotation.asset)
    }
    for (const file of files)
      if (/^[a-f0-9]{64}\.png$/.test(file) && !used.has(file.slice(0, -4))) await rm(path.join(this.directory, file))
  }
  async rebind(from: string, to: string) {
    if (personalBrowserProfileId(from) !== undefined || personalBrowserProfileId(to) !== undefined)
      throw new Error('个人档案不能绑定到聊天')
    if (from === to) return
    const previous = await this.workspace(from)
    const current = await this.workspace(to)
    await this.saveWorkspace(to, {
      tabs: [...current.tabs, ...previous.tabs.map((tab) => ({ ...tab, owner: to }))].filter(
        (tab, index, all) => all.findIndex((item) => item.id === tab.id) === index,
      ),
      annotations: [...current.annotations, ...previous.annotations].filter(
        (item, index, all) => all.findIndex((other) => other.id === item.id) === index,
      ),
      editor: current.editor ?? previous.editor,
    })
    await this.serialize(() => rm(path.join(this.directory, this.workspaceFile(from)), { force: true }))
  }
}
