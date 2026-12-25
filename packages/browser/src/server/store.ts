import { mkdir, open, readFile, readdir, rename, writeFile, rm } from 'node:fs/promises'
import { constants } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import {
  browserProfilePartition,
  browserSupportedPermissions,
  defaultBrowserProfileId,
  defaultBrowserProfilePartition,
  type BrowserAnnotation,
  type BrowserBookmark,
  type BrowserDownload,
  type BrowserPermission,
  type BrowserProfile,
  type BrowserProfileBucket,
  type BrowserSettings,
  type BrowserSnapshot,
  type BrowserWorkspace,
  type BrowserWorkspaceMetadata,
} from '@pi-meme/contracts/browser'
import { validAnnotation } from '../shared/annotations'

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
const profileIdPattern = /^[\w-]{1,64}$/
const validColorPattern = /^[a-zA-Z0-9#(),.% -]{1,32}$/
const allowedPermissionSet = new Set<string>(browserSupportedPermissions)

type PersistedBrowserState = {
  settings: BrowserSettings
  profiles: BrowserProfile[]
  activeProfileId: string
  profileData: Record<string, BrowserProfileBucket>
}

function emptyBucket(): BrowserProfileBucket {
  return {
    permissions: [],
    history: [],
    searchQueries: [],
    downloads: [],
    bookmarks: [],
  }
}

function defaultProfile(createdAt = new Date().toISOString()): BrowserProfile {
  return {
    id: defaultBrowserProfileId,
    name: '默认',
    partition: defaultBrowserProfilePartition,
    createdAt,
  }
}

function empty(): PersistedBrowserState {
  return {
    settings: { ...defaults },
    profiles: [defaultProfile()],
    activeProfileId: defaultBrowserProfileId,
    profileData: { [defaultBrowserProfileId]: emptyBucket() },
  }
}

function normalizeBucket(value: unknown): BrowserProfileBucket {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const downloads = Array.isArray(raw.downloads)
    ? (raw.downloads as BrowserDownload[]).map((item) =>
        item.state === 'progressing' ? { ...item, state: 'interrupted' as const } : item,
      )
    : []
  return {
    permissions: Array.isArray(raw.permissions) ? (raw.permissions as BrowserPermission[]) : [],
    history: Array.isArray(raw.history) ? (raw.history as BrowserSnapshot['history']) : [],
    searchQueries: Array.isArray(raw.searchQueries)
      ? (raw.searchQueries as NonNullable<BrowserSnapshot['searchQueries']>)
      : [],
    downloads,
    bookmarks: Array.isArray(raw.bookmarks) ? (raw.bookmarks as BrowserBookmark[]) : [],
  }
}

function toSnapshot(state: PersistedBrowserState): BrowserSnapshot {
  const activeId = state.profileData[state.activeProfileId] ? state.activeProfileId : defaultBrowserProfileId
  const bucket = state.profileData[activeId] ?? emptyBucket()
  return {
    settings: state.settings,
    profiles: state.profiles,
    activeProfileId: activeId,
    bookmarks: bucket.bookmarks,
    permissions: bucket.permissions,
    history: bucket.history,
    searchQueries: bucket.searchQueries,
    downloads: bucket.downloads,
    profileData: state.profileData,
  }
}

function restoreSettings(raw: unknown): BrowserSettings {
  const savedSettings = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const restored: Record<string, unknown> = { ...defaults }
  for (const key of Object.keys(defaults)) {
    if (Object.hasOwn(savedSettings, key)) restored[key] = savedSettings[key]
  }
  return restored as BrowserSettings
}

const digest = (text: string) => createHash('sha256').update(text).digest('hex')
type SavedAnnotation = Omit<BrowserAnnotation, 'image'> & { asset?: string }
type SavedWorkspace = Omit<BrowserWorkspace, 'annotations' | 'editor'> & {
  annotations: SavedAnnotation[]
  editor?: SavedAnnotation
}

export class BrowserStore {
  private state: PersistedBrowserState = empty()
  private pending: Promise<unknown> = Promise.resolve()
  constructor(private readonly directory: string) {}
  async initialize() {
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    try {
      const saved = JSON.parse(await readFile(path.join(this.directory, 'state.json'), 'utf8')) as Record<
        string,
        unknown
      >
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('浏览器存档结构无效')
      const settings = restoreSettings(saved.settings)
      if (saved.profileData && typeof saved.profileData === 'object' && !Array.isArray(saved.profileData)) {
        const rawProfiles = Array.isArray(saved.profiles) ? (saved.profiles as BrowserProfile[]) : []
        const seen = new Set<string>()
        const profiles: BrowserProfile[] = []
        for (const item of rawProfiles) {
          if (
            !item ||
            typeof item.id !== 'string' ||
            !profileIdPattern.test(item.id) ||
            seen.has(item.id) ||
            typeof item.name !== 'string'
          )
            continue
          seen.add(item.id)
          profiles.push({
            id: item.id,
            name: item.name.trim() || (item.id === defaultBrowserProfileId ? '默认' : item.id),
            ...(typeof item.color === 'string' && item.color.trim() ? { color: item.color.trim() } : {}),
            partition: browserProfilePartition(item.id),
            createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
          })
        }
        if (!seen.has(defaultBrowserProfileId)) profiles.unshift(defaultProfile())
        const rawData = saved.profileData as Record<string, unknown>
        const profileData: Record<string, BrowserProfileBucket> = {}
        for (const profile of profiles) {
          profileData[profile.id] = normalizeBucket(rawData[profile.id])
        }
        const rawActive = typeof saved.activeProfileId === 'string' ? saved.activeProfileId : defaultBrowserProfileId
        const activeProfileId = profileData[rawActive] ? rawActive : defaultBrowserProfileId
        this.state = { settings, profiles, activeProfileId, profileData }
        return
      }
      if (!Array.isArray(saved.permissions) || !Array.isArray(saved.history) || !Array.isArray(saved.downloads))
        throw new Error('浏览器存档结构无效')
      this.state = {
        settings,
        profiles: [defaultProfile()],
        activeProfileId: defaultBrowserProfileId,
        profileData: {
          [defaultBrowserProfileId]: normalizeBucket(saved),
        },
      }
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause
    }
  }
  snapshot(): BrowserSnapshot {
    return structuredClone(toSnapshot(this.state))
  }
  private hasProfile(id: string) {
    return this.state.profiles.some((profile) => profile.id === id)
  }
  private resolveTabProfileId(profileId: unknown): string {
    return typeof profileId === 'string' && this.hasProfile(profileId) ? profileId : defaultBrowserProfileId
  }
  private targetProfileId(state: PersistedBrowserState, profileId?: string): string {
    if (profileId === undefined || profileId === null || profileId === '') return state.activeProfileId
    if (typeof profileId !== 'string' || !profileIdPattern.test(profileId) || !state.profileData[profileId])
      throw new Error('浏览器配置不存在')
    return profileId
  }
  private bucketFor(state: PersistedBrowserState, profileId?: string): BrowserProfileBucket {
    const id = this.targetProfileId(state, profileId)
    state.profileData[id] ??= emptyBucket()
    return state.profileData[id]
  }
  profileData(profileId?: string): BrowserProfileBucket & { profileId: string } {
    const id =
      typeof profileId === 'string' && this.state.profileData[profileId]
        ? profileId
        : this.state.profileData[this.state.activeProfileId]
          ? this.state.activeProfileId
          : defaultBrowserProfileId
    const bucket = this.state.profileData[id] ?? emptyBucket()
    return { profileId: id, ...structuredClone(bucket) }
  }
  private serialize<T>(action: () => Promise<T>) {
    const result = this.pending.then(action)
    this.pending = result.catch(() => {})
    return result
  }
  private async write(file: string, value: unknown) {
    const target = path.join(this.directory, file)
    const temporary = `${target}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, JSON.stringify(value), { mode: 0o600 })
      await rename(temporary, target)
    } finally {
      await rm(temporary, { force: true })
    }
  }
  private change(action: (state: PersistedBrowserState) => void) {
    return this.serialize(async () => {
      const next = structuredClone(this.state)
      action(next)
      await this.write('state.json', next)
      this.state = next
      return this.snapshot()
    })
  }
  profileCreate(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('浏览器配置参数无效')
    const input = value as { name?: unknown; color?: unknown }
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    if (!name || name.length > 40) throw new Error('配置名称须为 1 至 40 个字符')
    const color =
      input.color === undefined || input.color === ''
        ? undefined
        : typeof input.color === 'string' && validColorPattern.test(input.color.trim())
          ? input.color.trim()
          : undefined
    if (input.color !== undefined && input.color !== '' && !color) throw new Error('配置颜色格式无效')
    return this.change((state) => {
      if (state.profiles.length >= 20) throw new Error('浏览器配置数量已达上限')
      const id = randomUUID()
      state.profiles.push({
        id,
        name,
        ...(color ? { color } : {}),
        partition: browserProfilePartition(id),
        createdAt: new Date().toISOString(),
      })
      state.profileData[id] = emptyBucket()
    })
  }
  profileUpdate(id: string, value: unknown) {
    if (!profileIdPattern.test(id)) throw new Error('浏览器配置标识无效')
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('浏览器配置参数无效')
    const patch = value as { name?: unknown; color?: unknown }
    return this.change((state) => {
      const profile = state.profiles.find((item) => item.id === id)
      if (!profile) throw new Error('浏览器配置不存在')
      if (patch.name !== undefined) {
        const name = typeof patch.name === 'string' ? patch.name.trim() : ''
        if (!name || name.length > 40) throw new Error('配置名称须为 1 至 40 个字符')
        profile.name = name
      }
      if (patch.color !== undefined) {
        if (patch.color === '' || patch.color === null) delete profile.color
        else if (typeof patch.color === 'string' && validColorPattern.test(patch.color.trim()))
          profile.color = patch.color.trim()
        else throw new Error('配置颜色格式无效')
      }
    })
  }
  profileSelect(id: string) {
    if (!profileIdPattern.test(id)) throw new Error('浏览器配置标识无效')
    return this.change((state) => {
      if (!state.profiles.some((item) => item.id === id)) throw new Error('浏览器配置不存在')
      state.activeProfileId = id
      state.profileData[id] ??= emptyBucket()
    })
  }
  profileDelete(id: string) {
    if (!profileIdPattern.test(id)) throw new Error('浏览器配置标识无效')
    if (id === defaultBrowserProfileId) throw new Error('默认配置无法删除')
    return this.change((state) => {
      const index = state.profiles.findIndex((item) => item.id === id)
      if (index === -1) throw new Error('浏览器配置不存在')
      state.profiles.splice(index, 1)
      delete state.profileData[id]
      if (state.activeProfileId === id) state.activeProfileId = defaultBrowserProfileId
    })
  }
  bookmarkSave(value: unknown, profileId?: string) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('书签参数无效')
    const input = value as {
      id?: unknown
      title?: unknown
      url?: unknown
      favicon?: unknown
      folder?: unknown
      pinned?: unknown
    }
    const rawUrl = typeof input.url === 'string' ? input.url.trim() : ''
    let parsed: URL
    try {
      parsed = new URL(rawUrl)
    } catch {
      throw new Error('书签网址无效')
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password)
      throw new Error('书签须使用不含账号信息的 HTTP 或 HTTPS 网址')
    const title = (typeof input.title === 'string' ? input.title.trim() : '').slice(0, 300) || parsed.host
    const favicon =
      typeof input.favicon === 'string' &&
      input.favicon.length <= 700_000 &&
      /^https?:|^data:image\//.test(input.favicon)
        ? input.favicon
        : undefined
    const folder =
      typeof input.folder === 'string' && input.folder.trim() ? input.folder.trim().slice(0, 100) : undefined
    const pinned = typeof input.pinned === 'boolean' ? input.pinned : undefined
    const existingId = typeof input.id === 'string' && /^[\w-]{1,128}$/.test(input.id) ? input.id : undefined
    return this.change((state) => {
      const bucket = this.bucketFor(state, profileId)
      const previous = existingId ? bucket.bookmarks.find((item) => item.id === existingId) : undefined
      const bookmark: BrowserBookmark = {
        id: previous?.id ?? existingId ?? randomUUID(),
        title,
        url: parsed.href,
        ...(favicon !== undefined ? { favicon } : previous?.favicon ? { favicon: previous.favicon } : {}),
        ...(folder !== undefined ? { folder } : {}),
        ...(pinned !== undefined ? { pinned } : previous?.pinned ? { pinned: previous.pinned } : {}),
        createdAt: previous?.createdAt ?? new Date().toISOString(),
      }
      bucket.bookmarks = [bookmark, ...bucket.bookmarks.filter((item) => item.id !== bookmark.id)].slice(0, 2000)
    })
  }
  bookmarkRemove(id: string, profileId?: string) {
    if (typeof id !== 'string' || !id) throw new Error('书签标识无效')
    return this.change((state) => {
      const bucket = this.bucketFor(state, profileId)
      bucket.bookmarks = bucket.bookmarks.filter((item) => item.id !== id)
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
  permission(value: unknown, profileId?: string) {
    const item = value as BrowserPermission
    if (
      !item ||
      new URL(item.origin).origin !== item.origin ||
      !['http:', 'https:'].includes(new URL(item.origin).protocol) ||
      !allowedPermissionSet.has(item.permission) ||
      !['ask', 'allow', 'deny'].includes(item.value)
    )
      throw new Error('网站权限无效')
    return this.change((state) => {
      const bucket = this.bucketFor(state, profileId)
      bucket.permissions = bucket.permissions.filter(
        (p) => p.origin !== item.origin || p.permission !== item.permission,
      )
      if (item.value !== 'ask') bucket.permissions.push(item)
    })
  }
  history(value?: unknown, profileId?: string) {
    return this.change((state) => {
      const bucket = this.bucketFor(state, profileId)
      if (typeof value === 'string') bucket.history = bucket.history.filter((item) => item.id !== value)
      else if (value && typeof value === 'object') {
        const item = value as NonNullable<BrowserSnapshot['history']>[number]
        if (!item.id || !/^https?:\/\//.test(item.url) || typeof item.title !== 'string')
          throw new Error('浏览记录无效')
        const existing = bucket.history.find((previous) => previous.url === item.url)
        const sameVisit = existing && existing.visitedAt === item.visitedAt
        const nextItem = {
          ...item,
          favicon: item.favicon || existing?.favicon,
          visitCount: sameVisit ? (existing.visitCount ?? 1) : (existing?.visitCount ?? 0) + 1,
        }
        bucket.history = [nextItem, ...bucket.history.filter((previous) => previous.url !== item.url)].slice(0, 2000)
      } else {
        bucket.history = []
        bucket.searchQueries = []
      }
    })
  }
  searchQuery(value?: unknown, profileId?: string) {
    return this.change((state) => {
      const bucket = this.bucketFor(state, profileId)
      const queries = bucket.searchQueries ?? []
      if (value === undefined || value === null) {
        bucket.searchQueries = []
        return
      }
      if (typeof value === 'object' && 'remove' in value) {
        const target = String((value as { remove?: unknown }).remove ?? '')
          .trim()
          .toLocaleLowerCase()
        bucket.searchQueries = queries.filter((item) => item.query.toLocaleLowerCase() !== target)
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
        bucket.searchQueries = [next, ...queries.filter((item) => item.query.toLocaleLowerCase() !== lower)].slice(
          0,
          200,
        )
      }
    })
  }
  download(value: BrowserDownload | string, profileId?: string) {
    return this.change((state) => {
      const bucket = this.bucketFor(state, profileId)
      bucket.downloads =
        typeof value === 'string'
          ? bucket.downloads.filter((item) => item.id !== value)
          : [value, ...bucket.downloads.filter((item) => item.id !== value.id)].slice(0, 500)
    })
  }
  clearDownloads(profileId?: string) {
    return this.change((state) => {
      const bucket = this.bucketFor(state, profileId)
      bucket.downloads = bucket.downloads.filter((item) => item.state === 'progressing')
    })
  }
  private workspaceFile(owner: string) {
    if (!owner || owner.length > 2048) throw new Error('浏览器草稿目标无效')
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
  private async readSavedWorkspace(owner: string): Promise<SavedWorkspace> {
    await this.pending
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
        .map((tab) => ({
          ...tab,
          openedBy: tab.openedBy === 'agent' ? 'agent' : 'user',
          profileId: this.resolveTabProfileId(tab.profileId),
          loading: false,
          canGoBack: false,
          canGoForward: false,
        })),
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
  async workspace(owner: string): Promise<BrowserWorkspace> {
    const saved = await this.readSavedWorkspace(owner)
    return {
      tabs: saved.tabs
        .filter((tab) => tab.owner === owner)
        .map((tab) => ({
          ...tab,
          openedBy: tab.openedBy === 'agent' ? 'agent' : 'user',
          profileId: this.resolveTabProfileId(tab.profileId),
          loading: false,
          canGoBack: false,
          canGoForward: false,
        })),
      annotations: await Promise.all(saved.annotations.map((item) => this.loadAnnotation(item))),
      ...(saved.editor ? { editor: await this.loadAnnotation(saved.editor) } : {}),
    }
  }
  saveWorkspace(owner: string, value: BrowserWorkspace) {
    return this.serialize(async () => {
      const file = this.workspaceFile(owner)
      if (
        !value ||
        !Array.isArray(value.tabs) ||
        !Array.isArray(value.annotations) ||
        value.tabs.length > 32 ||
        value.annotations.length > 100
      )
        throw new Error('浏览器工作区无效或超出数量限制')
      for (const tab of value.tabs) {
        if (
          tab.owner !== owner ||
          !/^[a-zA-Z0-9-]{1,128}$/.test(tab.id) ||
          typeof tab.url !== 'string' ||
          (tab.url !== 'about:blank' && !/^https?:\/\//.test(tab.url)) ||
          (tab.openedBy !== undefined && tab.openedBy !== 'user' && tab.openedBy !== 'agent') ||
          (tab.originTabId !== undefined &&
            (typeof tab.originTabId !== 'string' || !/^[a-zA-Z0-9-]{1,128}$/.test(tab.originTabId))) ||
          (tab.profileId !== undefined && (typeof tab.profileId !== 'string' || !profileIdPattern.test(tab.profileId)))
        )
          throw new Error('网页标签目标无效')
      }
      const saved: SavedWorkspace = {
        tabs: value.tabs,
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
