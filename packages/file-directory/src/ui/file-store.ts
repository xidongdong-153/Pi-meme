import type { AppHostCapabilities, FileEntry, FilePreview, HostApi, WorkspaceRef } from '@pi-meme/contracts/app-host'
import {
  clampTreeWidth,
  DEFAULT_TREE_WIDTH,
  loadWorkspaceState,
  MAX_RECENT_PATHS,
  MAX_TABS,
  migrateSessionWorkspaceState,
  removeSessionWorkspaceState,
  saveWorkspaceState,
  type PersistedTabMode,
} from './file-workspace-storage'
import { toggleMarkdownTaskAtLine } from './markdown-utils'

export type FileTabMode = PersistedTabMode

export type ExternalConflict = {
  preview: FilePreview
  detectedAt: number
}

export type FileTabState = {
  path: string
  pinned: boolean
  mode: FileTabMode
  scrollTop: number
  preview?: FilePreview
  draft: string
  saved: string
  loading: boolean
  saving: boolean
  error: string
  loadId: number
  syncVersion: number
  deletedOnDisk: boolean
  externalConflict?: ExternalConflict
  lastAutoUpdatedAt?: number
  pendingHash?: string
  pendingLine?: number
  pendingEndLine?: number
  pendingColumn?: number
  lastAccessedAt: number
  evicted?: boolean
}

export type OpenFileOptions = {
  /** @deprecated 隐式预览槽已移除，所有标签均为独立普通标签。 */
  pinned?: boolean
  /** 是否同时激活目标标签（默认 `true`，设为 `false` 可后台打开）。 */
  activate?: boolean
  hash?: string
  line?: number
  endLine?: number
  column?: number
}

export type NavHistoryEntry = {
  path: string
  hash?: string
}

export type FileState = {
  root: WorkspaceRef
  entries: Record<string, FileEntry[]>
  expanded: string[]
  treeHidden: boolean
  treeWidth: number
  tabs: FileTabState[]
  activePath: string
  previewPath?: string
  recentPaths: string[]
  /** Mirrors `activePath` for backward compatibility. */
  selected: string
  navHistory: NavHistoryEntry[]
  navIndex: number
  query: string
  matches: FileEntry[]
  nextCursor?: string
  searching: boolean
  error: string
}

const MAX_CLEAN_LOADED_TABS = 8
const MAX_NAV_HISTORY = 50

export const workspaceRootKey = (root: WorkspaceRef) => JSON.stringify(root)

export const isMarkdownPath = (path: string) => /\.(?:md|markdown|mdx)$/i.test(path)

export function tabDirty(tab: FileTabState | undefined): boolean {
  return Boolean(tab && tab.preview?.kind === 'text' && tab.draft !== tab.saved)
}

export function activeTabOf(state: FileState): FileTabState | undefined {
  return state.activePath ? state.tabs.find((tab) => tab.path === state.activePath) : undefined
}

export const fileDirty = (state: FileState): boolean => state.tabs.some(tabDirty)

function normalizeRelativePath(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^(?:\.\/|\/)+/, '')
}

function isNotFoundError(cause: unknown): boolean {
  const message = cause instanceof Error ? cause.message : String(cause)
  return /\bENOENT\b|\b404\b|not found|no such file|不存在|找不到/i.test(message)
}

function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n/g, '\n')
}

function createEmptyTab(
  path: string,
  pinned: boolean,
  mode: FileTabMode = 'preview',
  scrollTop = 0,
  lastAccessedAt = Date.now(),
): FileTabState {
  return {
    path,
    pinned,
    mode,
    scrollTop,
    draft: '',
    saved: '',
    loading: false,
    saving: false,
    error: '',
    loadId: 0,
    syncVersion: 0,
    deletedOnDisk: false,
    lastAccessedAt,
  }
}

function addRecentPath(recentPaths: string[], path: string): string[] {
  if (!path) return recentPaths
  return [path, ...recentPaths.filter((item) => item !== path)].slice(0, MAX_RECENT_PATHS)
}

export function ancestorDirectories(path: string): string[] {
  const parts = path.split('/').filter(Boolean)
  const dirs: string[] = []
  for (let i = 0; i < parts.length - 1; i += 1) {
    dirs.push(parts.slice(0, i + 1).join('/'))
  }
  return dirs
}

export class FileStore {
  private readonly states = new Map<string, FileState>()
  private readonly listeners = new Set<() => void>()
  private readonly evictListeners = new Set<(keys: string[]) => void>()
  private readonly requests = new Map<string, number>()
  private readonly directories = new Map<string, Promise<void>>()
  private readonly persistTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly lastRefreshCheckAt = new Map<string, number>()
  private lastAccessTs = 0
  private disposed = false
  capabilities?: AppHostCapabilities
  private readonly ready: Promise<void>

  constructor(readonly host: HostApi) {
    this.ready = host
      .capabilities()
      .then((value) => {
        this.capabilities = value
        for (const state of this.states.values()) this.update(state.root, {}, false)
      })
      .catch(() => {})
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  subscribeEvict = (listener: (keys: string[]) => void) => {
    this.evictListeners.add(listener)
    return () => {
      this.evictListeners.delete(listener)
    }
  }

  private notifyEvict(keys: string[]) {
    if (!keys.length) return
    for (const listener of this.evictListeners) listener(keys)
  }

  private nextAccessTime(): number {
    const now = Date.now()
    this.lastAccessTs = Math.max(now, this.lastAccessTs + 1)
    return this.lastAccessTs
  }

  private emit() {
    for (const listener of this.listeners) listener()
  }

  private persist(root: WorkspaceRef, immediate = false) {
    const id = workspaceRootKey(root)
    const write = () => {
      this.persistTimers.delete(id)
      const current = this.states.get(id)
      if (!current) return
      saveWorkspaceState(root, {
        tabs: current.tabs.map((tab) => ({
          path: tab.path,
          pinned: true,
          mode: tab.mode,
          scrollTop: tab.scrollTop,
        })),
        activePath: current.activePath,
        recentPaths: current.recentPaths,
        expanded: current.expanded,
        treeWidth: current.treeWidth,
        treeHidden: current.treeHidden,
      })
    }
    const existing = this.persistTimers.get(id)
    if (existing) clearTimeout(existing)
    if (immediate) {
      write()
    } else {
      this.persistTimers.set(id, setTimeout(write, 200))
    }
  }

  state(root: WorkspaceRef): FileState {
    const id = workspaceRootKey(root)
    let value = this.states.get(id)
    if (!value) {
      const persisted = loadWorkspaceState(root)
      const tabs = (persisted?.tabs ?? []).map((item) =>
        createEmptyTab(item.path, true, item.mode, item.scrollTop, this.nextAccessTime()),
      )
      const activePath = persisted?.activePath ?? ''
      if (activePath) {
        const activeTab = tabs.find((tab) => tab.path === activePath)
        if (activeTab) activeTab.lastAccessedAt = this.nextAccessTime()
      }
      value = {
        root,
        entries: {},
        expanded: persisted?.expanded ?? [],
        treeHidden: persisted?.treeHidden ?? false,
        treeWidth: persisted?.treeWidth ?? DEFAULT_TREE_WIDTH,
        tabs,
        activePath,
        recentPaths: persisted?.recentPaths ?? [],
        selected: activePath,
        navHistory: activePath ? [{ path: activePath }] : [],
        navIndex: activePath ? 0 : -1,
        query: '',
        matches: [],
        searching: false,
        error: '',
      }
      this.states.set(id, value)
    }
    return value
  }

  update(root: WorkspaceRef, value: Partial<FileState>, shouldPersist = false) {
    if (this.disposed) return
    const prev = this.state(root)
    const nextActive = value.activePath !== undefined ? value.activePath : prev.activePath
    const next: FileState = {
      ...prev,
      ...value,
      activePath: nextActive,
      selected: nextActive,
    }
    this.states.set(workspaceRootKey(root), next)
    if (shouldPersist) this.persist(root)
    this.emit()
  }

  private updateTab(
    root: WorkspaceRef,
    path: string,
    updater: (tab: FileTabState) => FileTabState,
    shouldPersist = false,
  ): FileTabState | undefined {
    const current = this.state(root)
    const index = current.tabs.findIndex((tab) => tab.path === path)
    if (index < 0) return undefined
    const updated = updater(current.tabs[index])
    const tabs = [...current.tabs]
    tabs[index] = updated
    this.update(root, { tabs }, shouldPersist)
    return updated
  }

  private enforceLru(root: WorkspaceRef) {
    const current = this.state(root)
    const cleanLoaded = current.tabs
      .filter((tab) => tab.path !== current.activePath && !tabDirty(tab) && tab.preview !== undefined)
      .sort((a, b) => b.lastAccessedAt - a.lastAccessedAt)

    if (cleanLoaded.length <= MAX_CLEAN_LOADED_TABS) return

    const toEvict = new Set(cleanLoaded.slice(MAX_CLEAN_LOADED_TABS).map((tab) => tab.path))
    const evictedKeys: string[] = []
    const rootId = workspaceRootKey(root)
    const tabs = current.tabs.map((tab) => {
      if (!toEvict.has(tab.path)) return tab
      evictedKeys.push(`${rootId}:${tab.path}`)
      return {
        ...tab,
        preview: undefined,
        draft: '',
        saved: '',
        evicted: true,
        externalConflict: undefined,
      }
    })
    this.update(root, { tabs }, false)
    this.notifyEvict(evictedKeys)
  }

  private request(key: string) {
    const id = (this.requests.get(key) ?? 0) + 1
    this.requests.set(key, id)
    return () => !this.disposed && this.requests.get(key) === id
  }

  canWrite(state: FileState, path?: string): boolean {
    const tab = path ? state.tabs.find((item) => item.path === path) : activeTabOf(state)
    return Boolean(
      tab &&
      !tab.deletedOnDisk &&
      tab.preview?.kind === 'text' &&
      tab.preview.revision &&
      this.capabilities?.fileOperations?.includes('write'),
    )
  }

  canCreate(): boolean {
    return Boolean(this.capabilities?.fileOperations?.includes('create'))
  }

  canRename(): boolean {
    return Boolean(this.capabilities?.fileOperations?.includes('rename'))
  }

  canDelete(): boolean {
    return Boolean(this.capabilities?.fileOperations?.includes('delete'))
  }

  canGoBack(state: FileState): boolean {
    return state.navIndex > 0
  }

  canGoForward(state: FileState): boolean {
    return state.navIndex >= 0 && state.navIndex < state.navHistory.length - 1
  }

  private pushNavHistory(
    state: FileState,
    path: string,
    hash?: string,
  ): { navHistory: NavHistoryEntry[]; navIndex: number } {
    if (!path) return { navHistory: state.navHistory, navIndex: state.navIndex }
    const current = state.navHistory[state.navIndex]
    if (current && current.path === path && current.hash === hash) {
      return { navHistory: state.navHistory, navIndex: state.navIndex }
    }
    const base = state.navIndex >= 0 ? state.navHistory.slice(0, state.navIndex + 1) : []
    const next = [...base, { path, hash }].slice(-MAX_NAV_HISTORY)
    return { navHistory: next, navIndex: next.length - 1 }
  }

  async goBack(root: WorkspaceRef): Promise<void> {
    const current = this.state(root)
    if (!this.canGoBack(current)) return
    const nextIndex = current.navIndex - 1
    const target = current.navHistory[nextIndex]
    if (!target) return
    this.update(root, { navIndex: nextIndex }, false)
    await this.openFileInternal(root, target.path, { hash: target.hash }, false)
  }

  async goForward(root: WorkspaceRef): Promise<void> {
    const current = this.state(root)
    if (!this.canGoForward(current)) return
    const nextIndex = current.navIndex + 1
    const target = current.navHistory[nextIndex]
    if (!target) return
    this.update(root, { navIndex: nextIndex }, false)
    await this.openFileInternal(root, target.path, { hash: target.hash }, false)
  }

  hasDirty(root?: WorkspaceRef): boolean {
    if (root) {
      const state = this.states.get(workspaceRootKey(root))
      return state ? fileDirty(state) : false
    }
    return [...this.states.values()].some(fileDirty)
  }

  getDirtyTabs(root: WorkspaceRef): FileTabState[] {
    const state = this.states.get(workspaceRootKey(root))
    if (!state) return []
    return state.tabs.filter(tabDirty)
  }

  async saveAllDirty(root: WorkspaceRef): Promise<boolean> {
    const dirtyTabs = this.getDirtyTabs(root)
    if (!dirtyTabs.length) return true
    let allOk = true
    for (const tab of dirtyTabs) {
      const ok = await this.saveTab(root, tab.path)
      if (!ok) allOk = false
    }
    return allOk && !this.hasDirty(root)
  }

  discardDirty(root: WorkspaceRef): void {
    const current = this.states.get(workspaceRootKey(root))
    if (!current) return
    const evictedKeys: string[] = []
    const rootId = workspaceRootKey(root)
    const tabs = current.tabs.map((tab) => {
      if (!tabDirty(tab)) return tab
      evictedKeys.push(`${rootId}:${tab.path}`)
      return {
        ...tab,
        draft: tab.saved,
        externalConflict: undefined,
        error: '',
        loadId: tab.loadId + 1,
      }
    })
    this.update(root, { tabs }, true)
    this.notifyEvict(evictedKeys)
  }

  migrateSession(hostId: string, fromSessionId: string, toSessionId: string): void {
    if (fromSessionId === toSessionId) return
    const fromRoot: WorkspaceRef = { hostId, sessionId: fromSessionId }
    const toRoot: WorkspaceRef = { hostId, sessionId: toSessionId }
    const fromKey = workspaceRootKey(fromRoot)
    const toKey = workspaceRootKey(toRoot)

    migrateSessionWorkspaceState(hostId, fromSessionId, toSessionId)

    for (const reqKey of this.requests.keys()) {
      if (reqKey.startsWith(`${fromKey}:`)) this.request(reqKey)
    }
    for (const dirKey of this.directories.keys()) {
      if (dirKey.startsWith(`${fromKey}:`)) this.directories.delete(dirKey)
    }
    for (const checkKey of this.lastRefreshCheckAt.keys()) {
      if (checkKey.startsWith(`${fromKey}:`)) this.lastRefreshCheckAt.delete(checkKey)
    }

    const existing = this.states.get(fromKey)
    if (existing) {
      const timer = this.persistTimers.get(fromKey)
      if (timer) {
        clearTimeout(timer)
        this.persistTimers.delete(fromKey)
      }
      const evictedKeys = existing.tabs.map((tab) => `${fromKey}:${tab.path}`)
      this.states.delete(fromKey)
      this.states.set(toKey, { ...existing, root: toRoot })
      this.persist(toRoot, true)
      this.notifyEvict(evictedKeys)
      this.emit()
    }
  }

  clearSession(hostId: string, sessionId: string): void {
    const root: WorkspaceRef = { hostId, sessionId }
    const key = workspaceRootKey(root)

    const timer = this.persistTimers.get(key)
    if (timer) {
      clearTimeout(timer)
      this.persistTimers.delete(key)
    }

    for (const reqKey of this.requests.keys()) {
      if (reqKey.startsWith(`${key}:`)) this.request(reqKey)
    }
    for (const dirKey of this.directories.keys()) {
      if (dirKey.startsWith(`${key}:`)) this.directories.delete(dirKey)
    }
    for (const checkKey of this.lastRefreshCheckAt.keys()) {
      if (checkKey.startsWith(`${key}:`)) this.lastRefreshCheckAt.delete(checkKey)
    }

    const existing = this.states.get(key)
    const evictedKeys = existing ? existing.tabs.map((tab) => `${key}:${tab.path}`) : []
    this.states.delete(key)
    removeSessionWorkspaceState(hostId, sessionId)
    this.notifyEvict(evictedKeys)
    this.emit()
  }

  setTreeWidth(root: WorkspaceRef, width: number) {
    const clamped = clampTreeWidth(width)
    if (this.state(root).treeWidth === clamped) return
    this.update(root, { treeWidth: clamped }, true)
  }

  setTreeHidden(root: WorkspaceRef, hidden: boolean) {
    if (this.state(root).treeHidden === hidden) return
    this.update(root, { treeHidden: hidden }, true)
  }

  async loadDirectory(root: WorkspaceRef, path = '', opts?: { silent?: boolean }) {
    const rootId = workspaceRootKey(root)
    const key = `${rootId}:directory:${path}`
    if (this.state(root).entries[path]) return
    if (this.directories.has(key)) return this.directories.get(key)
    const current = this.request(key)
    const pending = this.host.files
      .list(root, path)
      .then((entries) => {
        if (!current()) return
        const latest = this.states.get(rootId)
        if (!latest) return
        this.update(root, { entries: { ...latest.entries, [path]: entries } })
      })
      .catch((cause) => {
        if (!current()) return
        if (opts?.silent && isNotFoundError(cause)) return
        if (opts?.silent) return
        if (!this.states.has(rootId)) return
        this.update(root, { error: String(cause) })
      })
      .finally(() => {
        if (this.directories.get(key) === pending) this.directories.delete(key)
      })
    this.directories.set(key, pending)
    return pending
  }

  async refresh(root: WorkspaceRef) {
    const prefix = `${workspaceRootKey(root)}:directory:`
    for (const key of this.requests.keys()) if (key.startsWith(prefix)) this.request(key)
    for (const key of this.directories.keys()) if (key.startsWith(prefix)) this.directories.delete(key)
    const expanded = [...this.state(root).expanded]
    this.update(root, { entries: {}, error: '' })
    await this.loadDirectory(root, '')
    await Promise.all(expanded.map((dir) => this.loadDirectory(root, dir)))
  }

  toggleDirectory(root: WorkspaceRef, path: string) {
    const expanded = this.state(root).expanded
    const nextExpanded = expanded.includes(path) ? expanded.filter((entry) => entry !== path) : [...expanded, path]
    this.update(root, { expanded: nextExpanded }, true)
  }

  collapseAllDirectories(root: WorkspaceRef): void {
    const current = this.state(root)
    if (!current.expanded.length) return
    this.update(root, { expanded: [] }, true)
  }

  async revealInTree(root: WorkspaceRef, path: string): Promise<void> {
    if (!path) return
    const dirs = ancestorDirectories(path)
    if (!dirs.length) {
      await this.loadDirectory(root, '', { silent: true })
      return
    }
    const current = this.state(root)
    const missing = dirs.filter((dir) => !current.expanded.includes(dir))
    if (missing.length) {
      this.update(root, { expanded: [...current.expanded, ...missing] }, true)
    }
    await Promise.all([
      this.loadDirectory(root, '', { silent: true }),
      ...dirs.map((dir) => this.loadDirectory(root, dir, { silent: true })),
    ])
  }

  private async fetchPreview(root: WorkspaceRef, path: string): Promise<FilePreview> {
    await this.ready
    return this.capabilities?.fileOperations?.includes('preview')
      ? await this.host.files.preview(root, path)
      : { ...(await this.host.files.read(root, path)), kind: 'text', revision: '' }
  }

  async loadTab(root: WorkspaceRef, path: string, opts?: { forceReload?: boolean }): Promise<void> {
    const current = this.state(root)
    const tab = current.tabs.find((item) => item.path === path)
    if (!tab) return
    const reqKey = `${workspaceRootKey(root)}:tab:${path}`
    const isCurrent = this.request(reqKey)

    this.updateTab(root, path, (item) => ({
      ...item,
      loading: true,
      error: '',
      deletedOnDisk: false,
      ...(opts?.forceReload ? { externalConflict: undefined } : {}),
    }))

    try {
      const preview = await this.fetchPreview(root, path)
      if (!isCurrent()) return
      const normalized = preview.kind === 'text' ? normalizeLineEndings(preview.content) : ''
      this.updateTab(root, path, (item) => ({
        ...item,
        preview,
        draft: normalized,
        saved: normalized,
        loading: false,
        error: '',
        deletedOnDisk: false,
        externalConflict: undefined,
        evicted: false,
        loadId: item.loadId + 1,
        lastAccessedAt: this.nextAccessTime(),
      }))
      this.enforceLru(root)
    } catch (cause) {
      if (!isCurrent()) return
      const deleted = isNotFoundError(cause)
      this.updateTab(root, path, (item) => ({
        ...item,
        loading: false,
        deletedOnDisk: deleted,
        error: deleted ? '' : cause instanceof Error ? cause.message : String(cause),
      }))
    }
  }

  async ensureActiveLoaded(root: WorkspaceRef): Promise<void> {
    const tab = activeTabOf(this.state(root))
    if (!tab) return
    if (tab.preview === undefined && !tab.loading && !tab.error && !tab.deletedOnDisk) {
      await this.loadTab(root, tab.path)
    }
  }

  async openFile(root: WorkspaceRef, rawPath: string, opts?: OpenFileOptions): Promise<void> {
    await this.openFileInternal(root, rawPath, opts, true)
  }

  private async openFileInternal(
    root: WorkspaceRef,
    rawPath: string,
    opts: OpenFileOptions | undefined,
    recordHistory: boolean,
  ): Promise<void> {
    const path = normalizeRelativePath(rawPath)
    if (!path) return

    const current = this.state(root)
    const now = this.nextAccessTime()
    const existing = current.tabs.find((tab) => tab.path === path)
    const activate = opts?.activate !== false
    const wantEditMode = Boolean(opts?.line)
    const navPatch = activate && recordHistory ? this.pushNavHistory(current, path, opts?.hash) : {}

    if (existing) {
      const nextMode: FileTabMode = wantEditMode ? 'edit' : existing.mode
      const tabs = current.tabs.map((tab) =>
        tab.path === path
          ? {
              ...tab,
              pinned: true,
              mode: nextMode,
              pendingHash: activate ? (opts?.hash ?? tab.pendingHash) : tab.pendingHash,
              pendingLine: activate ? (opts?.line ?? tab.pendingLine) : tab.pendingLine,
              pendingEndLine: activate ? (opts?.endLine ?? opts?.line ?? tab.pendingEndLine) : tab.pendingEndLine,
              pendingColumn: activate ? (opts?.column ?? tab.pendingColumn) : tab.pendingColumn,
              lastAccessedAt: now,
            }
          : tab,
      )
      this.update(
        root,
        {
          tabs,
          activePath: activate ? path : current.activePath,
          recentPaths: addRecentPath(current.recentPaths, path),
          ...navPatch,
        },
        true,
      )
      if (existing.preview === undefined && !existing.loading && !existing.deletedOnDisk) {
        await this.loadTab(root, path)
      } else if (activate && existing.preview !== undefined) {
        void this.refreshActiveIfChanged(root)
      }
      return
    }

    const newTab = createEmptyTab(path, true, wantEditMode ? 'edit' : 'preview', 0, now)
    newTab.pendingHash = opts?.hash
    newTab.pendingLine = opts?.line
    newTab.pendingEndLine = opts?.endLine ?? opts?.line
    newTab.pendingColumn = opts?.column

    const tabs = [...current.tabs, newTab]
    const evictedKeys: string[] = []
    const rootId = workspaceRootKey(root)

    // Enforce MAX_TABS by removing oldest clean non-active tabs if needed.
    while (tabs.length > MAX_TABS) {
      let oldestCleanIdx = -1
      let oldestTime = Infinity
      for (let i = 0; i < tabs.length; i += 1) {
        const candidate = tabs[i]
        if (candidate.path === path || candidate.path === current.activePath || tabDirty(candidate)) continue
        if (candidate.lastAccessedAt < oldestTime) {
          oldestTime = candidate.lastAccessedAt
          oldestCleanIdx = i
        }
      }
      if (oldestCleanIdx < 0) break
      const [removed] = tabs.splice(oldestCleanIdx, 1)
      this.request(`${rootId}:tab:${removed.path}`)
      evictedKeys.push(`${rootId}:${removed.path}`)
    }

    this.update(
      root,
      {
        tabs,
        activePath: activate ? path : current.activePath,
        recentPaths: addRecentPath(current.recentPaths, path),
        ...navPatch,
      },
      true,
    )
    this.notifyEvict(evictedKeys)
    await this.loadTab(root, path)
  }

  /** Backward-compatible alias for single-click selection. */
  async select(root: WorkspaceRef, path: string): Promise<void> {
    await this.openFile(root, path)
  }

  activateTab(root: WorkspaceRef, path: string): void {
    const current = this.state(root)
    const tab = current.tabs.find((item) => item.path === path)
    if (!tab) return
    const tabs = current.tabs.map((item) =>
      item.path === path ? { ...item, lastAccessedAt: this.nextAccessTime() } : item,
    )
    const navPatch = this.pushNavHistory(current, path)
    this.update(root, { tabs, activePath: path, ...navPatch }, true)
    if (tab.preview === undefined && !tab.loading && !tab.error && !tab.deletedOnDisk) {
      void this.loadTab(root, path)
    } else if (tab.preview !== undefined) {
      void this.refreshActiveIfChanged(root)
    }
  }

  pinTab(root: WorkspaceRef, path: string): void {
    const current = this.state(root)
    const tab = current.tabs.find((item) => item.path === path)
    if (!tab || tab.pinned) return
    const tabs = current.tabs.map((item) => (item.path === path ? { ...item, pinned: true } : item))
    this.update(root, { tabs }, true)
  }

  reorderTab(
    root: WorkspaceRef,
    sourcePath: string,
    targetIndex: number,
    opts?: { immediatePersist?: boolean },
  ): boolean {
    const current = this.state(root)
    const fromIndex = current.tabs.findIndex((tab) => tab.path === sourcePath)
    if (fromIndex < 0) return false
    const toIndex = Math.max(0, Math.min(Math.trunc(targetIndex), current.tabs.length - 1))
    if (fromIndex === toIndex) return false
    const nextTabs = [...current.tabs]
    const [moved] = nextTabs.splice(fromIndex, 1)
    nextTabs.splice(toIndex, 0, moved)
    this.update(root, { tabs: nextTabs }, false)
    this.persist(root, opts?.immediatePersist ?? true)
    return true
  }

  closeTabs(root: WorkspaceRef, paths: string[]): void {
    if (!paths.length) return
    const toClose = new Set(paths)
    const current = this.state(root)
    const rootId = workspaceRootKey(root)

    for (const path of toClose) {
      this.request(`${rootId}:tab:${path}`)
    }

    const activeIdx = current.tabs.findIndex((tab) => tab.path === current.activePath)
    const remaining = current.tabs.filter((tab) => !toClose.has(tab.path))

    let nextActive = current.activePath
    if (toClose.has(current.activePath)) {
      if (!remaining.length) {
        nextActive = ''
      } else {
        const nextIdx = Math.min(activeIdx, remaining.length - 1)
        nextActive = remaining[Math.max(0, nextIdx)].path
      }
    }

    let recentPaths = current.recentPaths
    for (const path of paths) {
      recentPaths = addRecentPath(recentPaths, path)
    }

    this.update(
      root,
      {
        tabs: remaining,
        activePath: nextActive,
        recentPaths,
      },
      true,
    )
    this.notifyEvict(paths.map((path) => `${rootId}:${path}`))

    if (nextActive) {
      const nextTab = remaining.find((tab) => tab.path === nextActive)
      if (nextTab && nextTab.preview === undefined && !nextTab.loading && !nextTab.error && !nextTab.deletedOnDisk) {
        void this.loadTab(root, nextActive)
      }
    }
  }

  closeTab(root: WorkspaceRef, path: string): void {
    this.closeTabs(root, [path])
  }

  setTabMode(root: WorkspaceRef, path: string, mode: FileTabMode): void {
    const tab = this.state(root).tabs.find((item) => item.path === path)
    if (!tab || tab.mode === mode) return
    this.updateTab(root, path, (item) => ({ ...item, mode }), true)
  }

  setTabScrollTop(root: WorkspaceRef, path: string, scrollTop: number): void {
    const current = this.states.get(workspaceRootKey(root))
    if (!current) return
    const tab = current.tabs.find((item) => item.path === path)
    if (!tab) return
    const nextScroll = Math.max(0, Math.round(scrollTop))
    if (tab.scrollTop === nextScroll) return
    // Mutate scrollTop in place and debounce persist to avoid triggering React re-renders on every scroll frame.
    tab.scrollTop = nextScroll
    this.persist(root, false)
  }

  clearPendingNavigation(root: WorkspaceRef, path: string): void {
    const tab = this.state(root).tabs.find((item) => item.path === path)
    if (!tab || (!tab.pendingHash && !tab.pendingLine && !tab.pendingEndLine && !tab.pendingColumn)) return
    this.updateTab(root, path, (item) => ({
      ...item,
      pendingHash: undefined,
      pendingLine: undefined,
      pendingEndLine: undefined,
      pendingColumn: undefined,
    }))
  }

  editTab(root: WorkspaceRef, path: string, draft: string): void {
    const current = this.state(root)
    const tab = current.tabs.find((item) => item.path === path)
    if (!tab || tab.draft === draft) return
    const tabs = current.tabs.map((item) =>
      item.path === path ? { ...item, draft, lastAccessedAt: this.nextAccessTime() } : item,
    )
    this.update(root, { tabs }, false)
  }

  edit(root: WorkspaceRef, draft: string): void {
    const active = this.state(root).activePath
    if (active) this.editTab(root, active, draft)
  }

  async saveTab(root: WorkspaceRef, path: string): Promise<boolean> {
    const state = this.state(root)
    const tab = state.tabs.find((item) => item.path === path)
    if (!tab || tab.saving || !this.canWrite(state, path) || tab.preview?.kind !== 'text') return false
    if (!tabDirty(tab)) return true

    const input = { relativePath: tab.path, content: tab.draft, revision: tab.preview.revision }
    const loadId = tab.loadId
    this.updateTab(root, path, (item) => ({ ...item, saving: true, error: '' }))

    const rootId = workspaceRootKey(root)
    try {
      const result = await this.host.files.write(root, input, { idempotencyKey: crypto.randomUUID() })
      const current = this.states.get(rootId)
      if (!current) return false
      const latest = current.tabs.find((item) => item.path === path)
      if (latest && latest.loadId === loadId) {
        this.updateTab(root, path, (item) => ({
          ...item,
          saved: input.content,
          saving: false,
          error: '',
          externalConflict: undefined,
          preview: {
            kind: 'text',
            relativePath: input.relativePath,
            content: input.content,
            revision: result.revision,
          },
        }))
      }
      return true
    } catch (cause) {
      const current = this.states.get(rootId)
      if (!current) return false
      this.updateTab(root, path, (item) => ({
        ...item,
        saving: false,
        error: cause instanceof Error ? cause.message : String(cause),
      }))
      return false
    }
  }

  async save(root: WorkspaceRef): Promise<boolean> {
    const active = this.state(root).activePath
    if (!active) return false
    return this.saveTab(root, active)
  }

  async reloadTab(root: WorkspaceRef, path: string): Promise<void> {
    const rootId = workspaceRootKey(root)
    this.notifyEvict([`${rootId}:${path}`])
    await this.loadTab(root, path, { forceReload: true })
  }

  resolveExternalConflict(root: WorkspaceRef, path: string, action: 'reload' | 'keep-local'): void {
    const tab = this.state(root).tabs.find((item) => item.path === path)
    if (!tab?.externalConflict) return
    const incoming = tab.externalConflict.preview
    const rootId = workspaceRootKey(root)

    if (action === 'reload') {
      const normalized = incoming.kind === 'text' ? normalizeLineEndings(incoming.content) : ''
      this.notifyEvict([`${rootId}:${path}`])
      this.updateTab(root, path, (item) => ({
        ...item,
        preview: incoming,
        draft: normalized,
        saved: normalized,
        externalConflict: undefined,
        deletedOnDisk: false,
        error: '',
        loadId: item.loadId + 1,
      }))
      return
    }

    // Keep local draft, adopt latest revision so subsequent save can succeed cleanly.
    this.updateTab(root, path, (item) => ({
      ...item,
      preview:
        item.preview?.kind === 'text' && incoming.kind === 'text'
          ? { ...item.preview, revision: incoming.revision }
          : item.preview,
      externalConflict: undefined,
      error: '',
    }))
  }

  async toggleMarkdownTask(root: WorkspaceRef, path: string, lineNumber: number, checked: boolean): Promise<boolean> {
    const state = this.state(root)
    const tab = state.tabs.find((item) => item.path === path)
    if (
      !tab ||
      tab.saving ||
      tab.deletedOnDisk ||
      tab.externalConflict ||
      !this.canWrite(state, path) ||
      tab.preview?.kind !== 'text'
    ) {
      return false
    }

    const updated = toggleMarkdownTaskAtLine(tab.draft, lineNumber, checked)
    if (updated === null || updated === tab.draft) return false

    // If tab already has unsaved local edits (e.g. split mode), update in-memory draft only.
    if (tabDirty(tab)) {
      this.editTab(root, path, updated)
      return true
    }

    // Clean tab: optimistically update and persist immediately with revision + idempotencyKey.
    const previousDraft = tab.draft
    const loadId = tab.loadId
    const input = { relativePath: tab.path, content: updated, revision: tab.preview.revision }
    this.updateTab(root, path, (item) => ({
      ...item,
      draft: updated,
      saving: true,
      error: '',
    }))

    const rootId = workspaceRootKey(root)
    try {
      const result = await this.host.files.write(root, input, { idempotencyKey: crypto.randomUUID() })
      const current = this.states.get(rootId)
      if (!current) return false
      const latest = current.tabs.find((item) => item.path === path)
      if (latest && latest.loadId === loadId) {
        this.updateTab(root, path, (item) => ({
          ...item,
          draft: updated,
          saved: updated,
          saving: false,
          error: '',
          preview: {
            kind: 'text',
            relativePath: input.relativePath,
            content: updated,
            revision: result.revision,
          },
        }))
      }
      return true
    } catch (cause) {
      const current = this.states.get(rootId)
      if (!current) return false
      const latest = current.tabs.find((item) => item.path === path)
      if (latest && latest.loadId === loadId) {
        this.updateTab(root, path, (item) => ({
          ...item,
          draft: previousDraft,
          saving: false,
          error: cause instanceof Error ? cause.message : String(cause),
        }))
      }
      return false
    }
  }

  async handleExternalFileChanges(root: WorkspaceRef, rawPaths: string[], overflow = false): Promise<void> {
    const state = this.states.get(workspaceRootKey(root))
    if (!state) return

    const normalizedPaths = rawPaths.map(normalizeRelativePath).filter(Boolean)
    const pathSet = new Set(normalizedPaths)

    // 1. Silently refresh affected loaded directories while keeping expanded state intact.
    const dirsToRefresh = new Set<string>()
    if (overflow) {
      if (state.entries[''] !== undefined) dirsToRefresh.add('')
      for (const dir of state.expanded) {
        if (state.entries[dir] !== undefined) dirsToRefresh.add(dir)
      }
    } else {
      for (const p of normalizedPaths) {
        const parent = ancestorDirectories(p).at(-1) ?? ''
        if (state.entries[parent] !== undefined) dirsToRefresh.add(parent)
        if (state.entries[p] !== undefined) dirsToRefresh.add(p)
      }
    }
    if (dirsToRefresh.size > 0) {
      await Promise.all([...dirsToRefresh].map((dir) => this.silentReloadDirectory(root, dir)))
    }

    // 2. Mark affected non-active clean tabs for lazy reload on next activation.
    const latest = this.states.get(workspaceRootKey(root))
    if (!latest) return
    const rootId = workspaceRootKey(root)
    const evictedKeys: string[] = []
    let changedNonActive = false
    const tabs = latest.tabs.map((tab) => {
      if (tab.path === latest.activePath || tabDirty(tab) || tab.preview === undefined) return tab
      if (!overflow && !pathSet.has(tab.path)) return tab
      changedNonActive = true
      evictedKeys.push(`${rootId}:${tab.path}`)
      return {
        ...tab,
        preview: undefined,
        draft: '',
        saved: '',
        evicted: true,
        externalConflict: undefined,
      }
    })
    if (changedNonActive) {
      this.update(root, { tabs }, false)
      this.notifyEvict(evictedKeys)
    }

    // 3. If active tab is affected (or overflow), verify revision immediately.
    const afterNonActive = this.states.get(rootId)
    if (!afterNonActive) return
    const activeTab = activeTabOf(afterNonActive)
    if (activeTab && (overflow || pathSet.has(activeTab.path))) {
      await this.refreshActiveIfChanged(root, { force: true, notifyUpdated: true })
    }
  }

  private async silentReloadDirectory(root: WorkspaceRef, dirPath: string): Promise<void> {
    const rootId = workspaceRootKey(root)
    const key = `${rootId}:directory:${dirPath}`
    const isCurrent = this.request(key)
    try {
      const entries = await this.host.files.list(root, dirPath)
      if (isCurrent()) {
        const current = this.states.get(rootId)
        if (!current) return
        this.update(root, { entries: { ...current.entries, [dirPath]: entries } })
      }
    } catch {
      // Ignore transient errors on background directory refresh.
    }
  }

  async refreshActiveIfChanged(root: WorkspaceRef, opts?: { force?: boolean; notifyUpdated?: boolean }): Promise<void> {
    const rootId = workspaceRootKey(root)
    const state = this.states.get(rootId)
    if (!state) return
    const tab = activeTabOf(state)
    if (!tab || tab.loading || tab.saving || tab.preview === undefined) return

    const reqKey = `${rootId}:check:${tab.path}`
    const now = Date.now()
    const prevCheck = this.lastRefreshCheckAt.get(reqKey) ?? 0
    if (!opts?.force && now - prevCheck < 250) return
    this.lastRefreshCheckAt.set(reqKey, now)
    const isCurrent = this.request(reqKey)
    const checkedPath = tab.path
    const checkedLoadId = tab.loadId

    try {
      const latestPreview = await this.fetchPreview(root, checkedPath)
      if (!isCurrent()) return
      const currentState = this.states.get(rootId)
      if (!currentState) return
      const currentTab = currentState.tabs.find((item) => item.path === checkedPath)
      if (!currentTab || currentTab.loadId !== checkedLoadId || currentTab.saving) return

      // Compare revisions for text files, or dataUrl/size for images
      if (currentTab.preview?.kind === 'text' && latestPreview.kind === 'text') {
        if (currentTab.preview.revision && latestPreview.revision === currentTab.preview.revision) {
          if (currentTab.deletedOnDisk) {
            this.updateTab(root, checkedPath, (item) => ({ ...item, deletedOnDisk: false }))
          }
          return
        }
        const normalized = normalizeLineEndings(latestPreview.content)
        if (!currentTab.preview.revision && normalized === currentTab.saved) return

        if (tabDirty(currentTab)) {
          this.updateTab(root, checkedPath, (item) => ({
            ...item,
            deletedOnDisk: false,
            externalConflict: { preview: latestPreview, detectedAt: Date.now() },
          }))
        } else {
          // Clean tab: silently update content and keep scroll position (bump syncVersion, not loadId)
          this.updateTab(root, checkedPath, (item) => ({
            ...item,
            preview: latestPreview,
            draft: normalized,
            saved: normalized,
            deletedOnDisk: false,
            externalConflict: undefined,
            syncVersion: item.syncVersion + 1,
            lastAutoUpdatedAt: Date.now(),
          }))
        }
      } else if (
        currentTab.preview?.kind === 'image' &&
        latestPreview.kind === 'image' &&
        currentTab.preview.dataUrl === latestPreview.dataUrl
      ) {
        // Image unchanged, nothing to update.
      } else if (!tabDirty(currentTab)) {
        const normalized = latestPreview.kind === 'text' ? normalizeLineEndings(latestPreview.content) : ''
        this.updateTab(root, checkedPath, (item) => ({
          ...item,
          preview: latestPreview,
          draft: normalized,
          saved: normalized,
          deletedOnDisk: false,
          externalConflict: undefined,
          syncVersion: item.syncVersion + 1,
          lastAutoUpdatedAt: Date.now(),
        }))
      }
    } catch (cause) {
      if (!isCurrent()) return
      if (!this.states.has(rootId)) return
      if (isNotFoundError(cause)) {
        this.updateTab(root, checkedPath, (item) => ({
          ...item,
          deletedOnDisk: true,
        }))
      }
      // Transient network/disconnect errors during background check are ignored so we don't clobber UI.
    }
  }

  private async reloadDirectory(root: WorkspaceRef, dirPath: string): Promise<void> {
    const key = `${workspaceRootKey(root)}:directory:${dirPath}`
    this.request(key)
    this.directories.delete(key)
    const current = this.state(root)
    const nextEntries = { ...current.entries }
    delete nextEntries[dirPath]
    this.update(root, { entries: nextEntries })
    await this.loadDirectory(root, dirPath)
  }

  async createEntry(
    root: WorkspaceRef,
    input: { relativePath: string; kind: 'file' | 'directory'; content?: string },
  ): Promise<string> {
    await this.ready
    const normalized = normalizeRelativePath(input.relativePath)
    if (!normalized) throw new Error('路径不能为空')
    const result = await this.host.files.create(
      root,
      { relativePath: normalized, kind: input.kind, content: input.content },
      { idempotencyKey: crypto.randomUUID() },
    )
    const createdPath = normalizeRelativePath(result.relativePath || normalized)
    const parentDirs = ancestorDirectories(createdPath)
    const parentDir = parentDirs.at(-1) ?? ''
    await this.reloadDirectory(root, parentDir)
    await this.revealInTree(root, createdPath)
    if (input.kind === 'file') {
      await this.openFile(root, createdPath, { pinned: true })
      this.setTabMode(root, createdPath, 'edit')
    } else {
      const current = this.state(root)
      if (!current.expanded.includes(createdPath)) {
        this.update(root, { expanded: [...current.expanded, createdPath] }, true)
      }
      await this.loadDirectory(root, createdPath)
    }
    return createdPath
  }

  async renameEntry(root: WorkspaceRef, rawFrom: string, rawTo: string): Promise<string> {
    await this.ready
    const fromPath = normalizeRelativePath(rawFrom)
    const toPath = normalizeRelativePath(rawTo)
    if (!fromPath || !toPath) throw new Error('路径不能为空')
    if (fromPath === toPath) return toPath

    const result = await this.host.files.rename(root, { fromPath, toPath }, { idempotencyKey: crypto.randomUUID() })
    const nextPath = normalizeRelativePath(result.toPath || toPath)
    const prefix = `${fromPath}/`
    const rewrite = (p: string) =>
      p === fromPath ? nextPath : p.startsWith(prefix) ? `${nextPath}/${p.slice(prefix.length)}` : p

    const current = this.state(root)
    const rootId = workspaceRootKey(root)
    const matchesRenamed = (p: string) => p === fromPath || p.startsWith(prefix)
    const evictedKeys: string[] = []
    const tabPrefix = `${rootId}:tab:`
    const checkPrefix = `${rootId}:check:`
    const dirPrefix = `${rootId}:directory:`
    for (const reqKey of this.requests.keys()) {
      if (reqKey.startsWith(tabPrefix) && matchesRenamed(reqKey.slice(tabPrefix.length))) {
        this.request(reqKey)
      } else if (reqKey.startsWith(checkPrefix) && matchesRenamed(reqKey.slice(checkPrefix.length))) {
        this.request(reqKey)
      } else if (reqKey.startsWith(dirPrefix) && matchesRenamed(reqKey.slice(dirPrefix.length))) {
        this.request(reqKey)
        this.directories.delete(reqKey)
      }
    }
    for (const checkKey of this.lastRefreshCheckAt.keys()) {
      if (checkKey.startsWith(checkPrefix) && matchesRenamed(checkKey.slice(checkPrefix.length))) {
        this.lastRefreshCheckAt.delete(checkKey)
      }
    }

    const tabs = current.tabs.map((tab) => {
      const rewritten = rewrite(tab.path)
      if (rewritten === tab.path) return tab
      evictedKeys.push(`${rootId}:${tab.path}`)
      return {
        ...tab,
        path: rewritten,
        preview:
          tab.preview && 'relativePath' in tab.preview ? { ...tab.preview, relativePath: rewritten } : tab.preview,
      }
    })

    const nextEntries = { ...current.entries }
    for (const key of Object.keys(nextEntries)) {
      if (matchesRenamed(key)) delete nextEntries[key]
    }

    const activePath = current.activePath ? rewrite(current.activePath) : ''
    const recentPaths = current.recentPaths.map(rewrite)
    const expanded = current.expanded.map(rewrite)
    const navHistory = current.navHistory.map((entry) => ({ ...entry, path: rewrite(entry.path) }))

    this.update(
      root,
      {
        tabs,
        activePath,
        recentPaths,
        expanded,
        navHistory,
        entries: nextEntries,
      },
      true,
    )
    this.notifyEvict(evictedKeys)

    const fromParent = ancestorDirectories(fromPath).at(-1) ?? ''
    const toParent = ancestorDirectories(nextPath).at(-1) ?? ''
    await this.reloadDirectory(root, fromParent)
    if (toParent !== fromParent) await this.reloadDirectory(root, toParent)
    return nextPath
  }

  async deleteEntry(root: WorkspaceRef, rawPath: string, recursive = true): Promise<void> {
    await this.ready
    const targetPath = normalizeRelativePath(rawPath)
    if (!targetPath) throw new Error('路径不能为空')

    await this.host.files.delete(root, { relativePath: targetPath, recursive }, { idempotencyKey: crypto.randomUUID() })

    const prefix = `${targetPath}/`
    const matchesTarget = (p: string) => p === targetPath || p.startsWith(prefix)
    const current = this.state(root)
    const matchingTabPaths = current.tabs.filter((tab) => matchesTarget(tab.path)).map((tab) => tab.path)
    if (matchingTabPaths.length) {
      this.closeTabs(root, matchingTabPaths)
    }

    const afterClose = this.state(root)
    const recentPaths = afterClose.recentPaths.filter((p) => !matchesTarget(p))
    const expanded = afterClose.expanded.filter((p) => !matchesTarget(p))
    const prevNavHistory = afterClose.navHistory
    const prevNavIndex = afterClose.navIndex
    let removedAtOrBefore = 0
    const navHistory: NavHistoryEntry[] = []
    for (let i = 0; i < prevNavHistory.length; i += 1) {
      const entry = prevNavHistory[i]
      if (matchesTarget(entry.path)) {
        if (i <= prevNavIndex) removedAtOrBefore += 1
      } else {
        navHistory.push(entry)
      }
    }
    const navIndex =
      navHistory.length === 0 ? -1 : Math.max(0, Math.min(prevNavIndex - removedAtOrBefore, navHistory.length - 1))
    const nextEntries = { ...afterClose.entries }
    for (const key of Object.keys(nextEntries)) {
      if (matchesTarget(key)) delete nextEntries[key]
    }

    this.update(root, { recentPaths, expanded, navHistory, navIndex, entries: nextEntries }, true)

    const parentDir = ancestorDirectories(targetPath).at(-1) ?? ''
    await this.reloadDirectory(root, parentDir)
  }

  async search(root: WorkspaceRef, query: string, more = false) {
    const current = this.request(`${workspaceRootKey(root)}:search`)
    const previous = this.state(root)
    this.update(root, {
      query,
      searching: Boolean(query.trim()),
      matches: more ? previous.matches : [],
      nextCursor: more ? previous.nextCursor : undefined,
      error: '',
    })
    if (!query.trim()) return
    try {
      await this.ready
      if (!this.capabilities?.fileOperations?.includes('search')) return
      const result = await this.host.files.search(root, { query, cursor: more ? previous.nextCursor : undefined })
      if (current())
        this.update(root, {
          matches: [...(more ? previous.matches : []), ...result.entries],
          nextCursor: result.nextCursor,
        })
    } catch (cause) {
      if (current()) this.update(root, { error: String(cause) })
    } finally {
      if (current()) this.update(root, { searching: false })
    }
  }

  dispose() {
    this.disposed = true
    for (const timer of this.persistTimers.values()) clearTimeout(timer)
    this.persistTimers.clear()
    this.listeners.clear()
    this.evictListeners.clear()
  }
}
