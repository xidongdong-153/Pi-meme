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

import {
  DEFAULT_SPLIT_RATIO,
  activeGroupOf,
  activePathsOf,
  allOpenPathsOf,
  clampSplitRatio,
  createEmptyGroup,
  createGroupTabRef,
  createInstanceId,
  fallbackGroupActivePath,
  groupById,
  groupsToPersisted,
  instanceEditorCacheKeys,
  instanceIdsForPath,
  mergeRightGroupIntoLeft,
  otherGroupId,
  pushGroupNavHistory,
  type EditorGroupState,
  type GroupCollections,
  type GroupId,
  type GroupTabRef,
  type GroupViewMode,
} from './file-groups'

export type FileTabMode = PersistedTabMode

export type OpenTargetGroup = 'active' | 'other' | GroupId

export function resolveTargetGroupId(state: GroupCollections, target?: OpenTargetGroup): GroupId {
  if (!target || target === 'active') return state.activeGroupId
  if (target === 'other') return otherGroupId(state.activeGroupId)
  return target
}

export type ExternalConflict = {
  preview: FilePreview
  detectedAt: number
}

export type FileTabState = {
  /** 文档池缓冲按 path 唯一，instanceId 表示当前承载该视图投影的标签实例 id（供 cacheKey 与逐出使用）。 */
  instanceId: string
  navSeq: number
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
  needsReload: boolean
  externalConflict?: ExternalConflict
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
  /** 目标编辑组（默认当前活动组；'other' 表示打开到另一组，未拆分时先幂等拆出右组）。 */
  targetGroup?: OpenTargetGroup
  /** 显式指定本组视图模式（覆盖默认模式推导）。 */
  viewMode?: GroupViewMode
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
  /** 按 path 唯一的共享文档缓冲池（存储共享 preview/draft/saved 等；视图字段镜像活动组投影）。 */
  tabs: FileTabState[]
  activePath: string
  groups: EditorGroupState[]
  activeGroupId: GroupId
  splitRatio: number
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

const MAX_CLEAN_LOADED_TEXT_BYTES = 12 * 1024 * 1024
const MAX_CLEAN_LOADED_IMAGES = 6
const MAX_MARKDOWN_IMAGE_CACHE = 32

class BoundedImageMap extends Map<string, string> {
  constructor(private readonly maxSize: number) {
    super()
  }

  override set(key: string, value: string): this {
    if (this.has(key)) this.delete(key)
    super.set(key, value)
    while (this.size > this.maxSize) {
      const oldest = this.keys().next().value
      if (oldest === undefined) break
      this.delete(oldest)
    }
    return this
  }
}

/**
 * 归一化 WorkspaceRef，避免传入含 project/cwd/status 等附加字段的完整 Session 对象时
 * 因 JSON 序列化差异产生多份并行的 FileState（不同内存桶却共用同一 localStorage 键）。
 */
export function normalizeWorkspaceRef(root: WorkspaceRef): WorkspaceRef {
  if ('sessionId' in root && typeof root.sessionId === 'string' && root.sessionId) {
    return { hostId: root.hostId, sessionId: root.sessionId }
  }
  if ('projectId' in root && typeof root.projectId === 'string' && root.projectId) {
    return { hostId: root.hostId, projectId: root.projectId }
  }
  return root
}

export const workspaceRootKey = (root: WorkspaceRef) => JSON.stringify(normalizeWorkspaceRef(root))

export const isMarkdownPath = (path: string) => /\.(?:md|markdown|mdx)$/i.test(path)

export function tabDirty(tab: FileTabState | undefined): boolean {
  return Boolean(tab && tab.preview?.kind === 'text' && tab.draft !== tab.saved)
}

export function activeTabOf(state: FileState): FileTabState | undefined {
  const path = state.activePath || activeGroupOf(state).activePath
  return path
    ? projectTabInGroup(state, state.groups.find((g) => g.id === state.activeGroupId) ?? state.groups[0], path)
    : undefined
}

/** 将文档缓冲与某组内某标签实例的视图状态合并，供渲染层直接传给现有 TabBar/Breadcrumb/Editor/Markdown。 */
export function projectTabInGroup(
  state: { tabs: readonly FileTabState[] },
  group: EditorGroupState | undefined,
  path: string,
): FileTabState | undefined {
  const doc = state.tabs.find((tab) => tab.path === path)
  if (!doc || !group) return doc
  const ref = group.tabs.find((tab) => tab.path === path)
  if (!ref) return doc
  const baseMode: FileTabMode = ref.viewMode ?? (doc.mode === 'split' ? 'split' : 'preview')
  return {
    ...doc,
    instanceId: ref.instanceId,
    navSeq: ref.navSeq,
    mode: baseMode,
    scrollTop: ref.scrollTop,
    pendingHash: ref.pendingHash,
    pendingLine: ref.pendingLine,
    pendingEndLine: ref.pendingEndLine,
    pendingColumn: ref.pendingColumn,
  }
}

/** 投影某组全部标签（供该组 FileTabBar / QuickOpen 展示），顺序与组内 GroupTabRef 一致。 */
export function projectGroupTabs(state: { tabs: readonly FileTabState[] }, group: EditorGroupState): FileTabState[] {
  const docs = new Map(state.tabs.map((tab) => [tab.path, tab]))
  const list: FileTabState[] = []
  for (const ref of group.tabs) {
    const doc = docs.get(ref.path)
    if (!doc) continue
    list.push(projectTabInGroup({ tabs: [doc] }, group, ref.path)!)
  }
  return list
}

export const fileDirty = (state: FileState): boolean => state.tabs.some(tabDirty)

function normalizeRelativePath(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^(?:\.\/|\/)+/, '')
}

export function isNotFoundError(cause: unknown): boolean {
  const message = cause instanceof Error ? cause.message : String(cause)
  return /\bENOENT\b|\b404\b|not found|no such file|不存在|找不到/i.test(message)
}

function isAlreadyExistsError(cause: unknown): boolean {
  const message = cause instanceof Error ? cause.message : String(cause)
  return /\bEEXIST\b|already exists|已存在/i.test(message)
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
  instanceId?: string,
): FileTabState {
  return {
    instanceId: instanceId ?? createInstanceId(),
    navSeq: 0,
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
    needsReload: false,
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
  private readonly markdownImages = new Map<string, Map<string, string>>()
  private lastAccessTs = 0
  private activationSeq = 0
  private navSeqCounter = 0
  private lastSplitRatio = DEFAULT_SPLIT_RATIO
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
      const activeGroup = activeGroupOf(current)
      const unionPaths: string[] = []
      const seenPaths = new Set<string>()
      for (const group of current.groups) {
        for (const ref of group.tabs) {
          if (!seenPaths.has(ref.path)) {
            seenPaths.add(ref.path)
            unionPaths.push(ref.path)
          }
        }
      }
      const isSingleGroup = current.groups.length === 1
      const docModes = new Map<string, FileTabMode>()
      for (const tab of current.tabs) docModes.set(tab.path, tab.mode)
      const legacyTabs = unionPaths.slice(0, MAX_TABS).flatMap((path) => {
        const doc = current.tabs.find((tab) => tab.path === path)
        if (!doc) return []
        const ref = activeGroup.tabs.find((item) => item.path === path)
        const mode: FileTabMode =
          ref?.viewMode ?? (doc.mode === 'split' ? (isSingleGroup ? 'split' : 'preview') : doc.mode)
        return [
          {
            path,
            pinned: true,
            mode,
            scrollTop: ref?.scrollTop ?? doc.scrollTop ?? 0,
          },
        ]
      })
      const savedGroups = groupsToPersisted(current.groups, docModes)
      saveWorkspaceState(root, {
        tabs: legacyTabs,
        activePath: activeGroup.activePath,
        recentPaths: current.recentPaths,
        expanded: current.expanded,
        treeWidth: current.treeWidth,
        treeHidden: current.treeHidden,
        version: 3,
        activeGroupId: current.activeGroupId,
        splitRatio: current.splitRatio,
        groups: savedGroups,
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
      const docByPath = new Map<string, FileTabState>()
      let groups: [EditorGroupState] | [EditorGroupState, EditorGroupState]
      let activeGroupId: GroupId = 'left'
      const splitRatio = persisted?.splitRatio ?? this.lastSplitRatio

      if (persisted?.groups) {
        const isSinglePersistedGroup = !persisted.groups.right
        const buildGroup = (
          groupId: GroupId,
          saved: {
            tabs: readonly { path: string; instanceId: string; viewMode?: PersistedTabMode; scrollTop: number }[]
            activePath: string
          },
        ): EditorGroupState => {
          const refs: GroupTabRef[] = []
          for (const item of saved.tabs) {
            const isSplit = isSinglePersistedGroup && item.viewMode === 'split'
            const groupViewMode: GroupViewMode | undefined = isSplit
              ? undefined
              : item.viewMode === 'edit'
                ? 'edit'
                : 'preview'
            if (!docByPath.has(item.path)) {
              const docMode: FileTabMode = isSplit ? 'split' : (groupViewMode ?? 'preview')
              docByPath.set(
                item.path,
                createEmptyTab(item.path, true, docMode, item.scrollTop, this.nextAccessTime(), item.instanceId),
              )
            }
            refs.push(
              createGroupTabRef(item.path, {
                instanceId: item.instanceId,
                ...(groupViewMode ? { viewMode: groupViewMode } : {}),
                scrollTop: item.scrollTop,
              }),
            )
          }
          const activePath =
            saved.activePath && refs.some((ref) => ref.path === saved.activePath)
              ? saved.activePath
              : (refs[0]?.path ?? '')
          return {
            id: groupId,
            tabs: refs,
            activePath,
            navHistory: activePath ? [{ path: activePath }] : [],
            navIndex: activePath ? 0 : -1,
          }
        }
        const left = buildGroup('left', persisted.groups.left)
        if (persisted.groups.right) {
          const right = buildGroup('right', persisted.groups.right)
          groups = [left, right]
          activeGroupId = persisted.activeGroupId === 'right' ? 'right' : 'left'
        } else {
          groups = [left]
        }
      } else {
        const legacyTabs = (persisted?.tabs ?? []).slice(0, MAX_TABS)
        const refs: GroupTabRef[] = []
        for (const item of legacyTabs) {
          const isSplit = item.mode === 'split'
          const doc = createEmptyTab(item.path, true, item.mode, item.scrollTop, this.nextAccessTime())
          docByPath.set(item.path, doc)
          refs.push(
            createGroupTabRef(item.path, {
              instanceId: doc.instanceId,
              ...(!isSplit ? { viewMode: item.mode === 'edit' ? 'edit' : 'preview' } : {}),
              scrollTop: item.scrollTop,
            }),
          )
        }
        const requestedActive = persisted?.activePath ?? ''
        const activePath =
          requestedActive && refs.some((ref) => ref.path === requestedActive) ? requestedActive : (refs[0]?.path ?? '')
        groups = [
          {
            id: 'left',
            tabs: refs,
            activePath,
            navHistory: activePath ? [{ path: activePath }] : [],
            navIndex: activePath ? 0 : -1,
          },
        ]
      }

      const activeGroup = groupById(groups, activeGroupId) ?? groups[0]
      const activePath = activeGroup.activePath
      value = {
        root,
        entries: {},
        expanded: persisted?.expanded ?? [],
        treeHidden: persisted?.treeHidden ?? false,
        treeWidth: persisted?.treeWidth ?? DEFAULT_TREE_WIDTH,
        tabs: [...docByPath.values()],
        activePath,
        groups,
        activeGroupId: activeGroup.id,
        splitRatio,
        recentPaths: persisted?.recentPaths ?? [],
        selected: activePath,
        navHistory: [...activeGroup.navHistory],
        navIndex: activeGroup.navIndex,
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
    let next: FileState = {
      ...prev,
      ...value,
      activePath: value.activePath !== undefined ? value.activePath : prev.activePath,
      selected: value.activePath !== undefined ? value.activePath : prev.selected,
    }
    // 若外部调用方直接改了顶层 activePath（兼容路径），同步到当前活动组。
    if (value.activePath !== undefined && (!value.groups || !value.activeGroupId)) {
      const group = groupById(next.groups, next.activeGroupId) ?? next.groups[0]
      if (group && group.activePath !== value.activePath) {
        const existsInGroup = group.tabs.some((tab) => tab.path === value.activePath)
        const nextGroup: EditorGroupState = existsInGroup
          ? {
              ...group,
              activePath: value.activePath,
              ...pushGroupNavHistory(group.navHistory, group.navIndex, value.activePath),
            }
          : { ...group, activePath: value.activePath }
        next = {
          ...next,
          groups: next.groups.map((g) => (g.id === group.id ? nextGroup : g)) as FileState['groups'],
          navHistory: [...nextGroup.navHistory],
          navIndex: nextGroup.navIndex,
        }
      }
    }
    this.states.set(workspaceRootKey(root), next)
    if (shouldPersist) this.persist(root)
    this.emit()
  }

  private nextNavSeq(): number {
    this.navSeqCounter += 1
    return this.navSeqCounter
  }

  /** 所有组结构变更的统一收口：同步活动组镜像、清理全局引用归零的文档、仅精确逐出不再被任何组引用的实例缓存。 */
  private commitGroups(
    root: WorkspaceRef,
    nextGroups: readonly EditorGroupState[],
    nextActiveGroupId: GroupId,
    extraPatch: Partial<FileState> = {},
    shouldPersist = true,
  ): void {
    const prev = this.state(root)
    const activeGroup = groupById(nextGroups, nextActiveGroupId) ?? nextGroups[0]
    const normalizedActiveGroupId: GroupId = activeGroup.id
    const groups = nextGroups as FileState['groups']

    const nextInstanceIds = new Set<string>()
    const openPaths = allOpenPathsOf({ groups })
    for (const group of nextGroups) {
      for (const tab of group.tabs) nextInstanceIds.add(tab.instanceId)
    }

    const removedInstanceIds: string[] = []
    for (const group of prev.groups) {
      for (const ref of group.tabs) {
        if (!nextInstanceIds.has(ref.instanceId) && !removedInstanceIds.includes(ref.instanceId)) {
          removedInstanceIds.push(ref.instanceId)
        }
      }
    }

    const sourceDocs = extraPatch.tabs ?? prev.tabs
    const nextDocs = sourceDocs.filter((doc) => openPaths.has(doc.path))
    const nextDocPaths = new Set(nextDocs.map((doc) => doc.path))
    const recentPaths = [...(extraPatch.recentPaths ?? prev.recentPaths)]
    for (const doc of sourceDocs) {
      if (!nextDocPaths.has(doc.path) && doc.deletedOnDisk) {
        const idx = recentPaths.indexOf(doc.path)
        if (idx >= 0) recentPaths.splice(idx, 1)
      }
    }

    this.lastSplitRatio = prev.splitRatio
    const activePath = activeGroup.activePath
    const merged: Partial<FileState> = {
      ...extraPatch,
      groups,
      activeGroupId: normalizedActiveGroupId,
      activePath,
      selected: activePath,
      navHistory: [...activeGroup.navHistory],
      navIndex: activeGroup.navIndex,
      recentPaths,
      tabs: nextDocs,
    }
    this.update(root, merged, shouldPersist)
    if (removedInstanceIds.length) {
      this.notifyEvict(instanceEditorCacheKeys(workspaceRootKey(root), [], removedInstanceIds))
    }
  }

  private ensureTargetGroup(root: WorkspaceRef, target: OpenTargetGroup | undefined): GroupId {
    const state = this.state(root)
    const targetId = resolveTargetGroupId(state, target)
    if (targetId === 'right' && !groupById(state.groups, 'right')) {
      const left = groupById(state.groups, 'left') ?? state.groups[0]
      this.commitGroups(root, [{ ...left, id: 'left' }, createEmptyGroup('right')], 'right')
    }
    return targetId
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

  getMarkdownImageCache(root: WorkspaceRef): Map<string, string> {
    const id = workspaceRootKey(root)
    let cache = this.markdownImages.get(id)
    if (!cache) {
      cache = new BoundedImageMap(MAX_MARKDOWN_IMAGE_CACHE)
      this.markdownImages.set(id, cache)
    }
    return cache
  }

  private enforceLru(root: WorkspaceRef) {
    const current = this.state(root)
    const keepPaths = activePathsOf(current)
    const cleanLoaded = current.tabs
      .filter((tab) => !keepPaths.has(tab.path) && !tabDirty(tab) && !tab.deletedOnDisk && tab.preview !== undefined)
      .sort((a, b) => b.lastAccessedAt - a.lastAccessedAt)

    const toEvict = new Set<string>()
    let keptImages = 0
    let keptTextBytes = 0
    for (const tab of cleanLoaded) {
      if (tab.preview?.kind === 'image') {
        if (keptImages < MAX_CLEAN_LOADED_IMAGES) {
          keptImages += 1
        } else {
          toEvict.add(tab.path)
        }
      } else {
        const size = tab.preview?.kind === 'text' ? tab.preview.content.length : 0
        if (keptTextBytes === 0 || keptTextBytes + size <= MAX_CLEAN_LOADED_TEXT_BYTES) {
          keptTextBytes += size
        } else {
          toEvict.add(tab.path)
        }
      }
    }

    if (!toEvict.size) return

    const evictedKeys: string[] = []
    const rootId = workspaceRootKey(root)
    const tabs = current.tabs.map((tab) => {
      if (!toEvict.has(tab.path)) return tab
      for (const key of instanceEditorCacheKeys(rootId, current.groups, instanceIdsForPath(current.groups, tab.path))) {
        evictedKeys.push(key)
      }
      return {
        ...tab,
        preview: undefined,
        draft: '',
        saved: '',
        evicted: true,
        needsReload: false,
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
    if (!tab || tab.preview?.kind !== 'text') return false
    if (tab.deletedOnDisk) {
      return tabDirty(tab) && this.canCreate()
    }
    return Boolean(tab.preview.revision && this.capabilities?.fileOperations?.includes('write'))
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

  canGoBack(state: FileState, groupId?: GroupId): boolean {
    if (groupId) {
      const group = groupById(state.groups, groupId)
      return Boolean(group && group.navIndex > 0)
    }
    return activeGroupOf(state).navIndex > 0
  }

  canGoForward(state: FileState, groupId?: GroupId): boolean {
    const group = groupId ? groupById(state.groups, groupId) : activeGroupOf(state)
    return Boolean(group && group.navIndex >= 0 && group.navIndex < group.navHistory.length - 1)
  }

  async goBack(root: WorkspaceRef, groupId?: GroupId): Promise<void> {
    const gid = groupId ?? this.state(root).activeGroupId
    while (true) {
      const current = this.state(root)
      const group = groupById(current.groups, gid)
      if (!group || group.navIndex <= 0) return
      const nextIndex = group.navIndex - 1
      const target = group.navHistory[nextIndex]
      if (!target) return
      const nextGroup = { ...group, navIndex: nextIndex }
      this.commitGroups(
        root,
        current.groups.map((g) => (g.id === gid ? nextGroup : g)),
        current.activeGroupId === gid ? gid : current.activeGroupId,
        {},
        false,
      )
      const opened = await this.openFileInternal(root, target.path, { hash: target.hash, targetGroup: gid }, false)
      if (opened) return
      const latest = this.state(root)
      const latestGroup = groupById(latest.groups, gid)
      if (latestGroup && latestGroup.navHistory[nextIndex]?.path === target.path) {
        const navHistory = latestGroup.navHistory.filter((_, idx) => idx !== nextIndex)
        const navIndex = Math.min(nextIndex, navHistory.length - 1)
        this.commitGroups(
          root,
          latest.groups.map((g) => (g.id === gid ? { ...g, navHistory, navIndex } : g)),
          latest.activeGroupId,
          {},
          false,
        )
      } else {
        return
      }
    }
  }

  async goForward(root: WorkspaceRef, groupId?: GroupId): Promise<void> {
    const gid = groupId ?? this.state(root).activeGroupId
    while (true) {
      const current = this.state(root)
      const group = groupById(current.groups, gid)
      if (!group || group.navIndex < 0 || group.navIndex >= group.navHistory.length - 1) return
      const nextIndex = group.navIndex + 1
      const target = group.navHistory[nextIndex]
      if (!target) return
      const nextGroup = { ...group, navIndex: nextIndex }
      this.commitGroups(
        root,
        current.groups.map((g) => (g.id === gid ? nextGroup : g)),
        current.activeGroupId === gid ? gid : current.activeGroupId,
        {},
        false,
      )
      const opened = await this.openFileInternal(root, target.path, { hash: target.hash, targetGroup: gid }, false)
      if (opened) return
      const latest = this.state(root)
      const latestGroup = groupById(latest.groups, gid)
      if (latestGroup && latestGroup.navHistory[nextIndex]?.path === target.path) {
        const navHistory = latestGroup.navHistory.filter((_, idx) => idx !== nextIndex)
        const navIndex = Math.max(-1, Math.min(nextIndex - 1, navHistory.length - 1))
        this.commitGroups(
          root,
          latest.groups.map((g) => (g.id === gid ? { ...g, navHistory, navIndex } : g)),
          latest.activeGroupId,
          {},
          false,
        )
      } else {
        return
      }
    }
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

  discardDirtyPaths(root: WorkspaceRef, paths: string[]): void {
    if (!paths.length) return
    const set = new Set(paths)
    const current = this.state(root)
    let changed = false
    const tabs = current.tabs.map((item) => {
      if (!set.has(item.path) || !tabDirty(item)) return item
      changed = true
      return { ...item, draft: item.saved }
    })
    if (changed) this.update(root, { tabs }, false)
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
      evictedKeys.push(...instanceEditorCacheKeys(rootId, current.groups, instanceIdsForPath(current.groups, tab.path)))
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

    const existingImages = this.markdownImages.get(fromKey)
    if (existingImages) {
      this.markdownImages.delete(fromKey)
      this.markdownImages.set(toKey, existingImages)
    }

    const existing = this.states.get(fromKey)
    if (existing) {
      const timer = this.persistTimers.get(fromKey)
      if (timer) {
        clearTimeout(timer)
        this.persistTimers.delete(fromKey)
      }
      const evictedKeys = existing.tabs.flatMap((tab) =>
        instanceEditorCacheKeys(fromKey, existing.groups, instanceIdsForPath(existing.groups, tab.path)),
      )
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

    this.markdownImages.delete(key)

    const existing = this.states.get(key)
    const evictedKeys = existing ? instanceEditorCacheKeys(key, existing.groups) : []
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
        if (opts?.silent && isNotFoundError(cause)) {
          const latest = this.states.get(rootId)
          if (latest && path) {
            const nextExpanded = latest.expanded.filter((dir) => dir !== path && !dir.startsWith(`${path}/`))
            const nextEntries = { ...latest.entries }
            delete nextEntries[path]
            if (nextExpanded.length !== latest.expanded.length || path in latest.entries) {
              this.update(root, { expanded: nextExpanded, entries: nextEntries }, true)
            }
          }
          return
        }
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
    await Promise.all(expanded.map((dir) => this.loadDirectory(root, dir, { silent: true })))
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
    const current = this.state(root)
    const tab = current.tabs.find((item) => item.path === path)
    if (tab?.deletedOnDisk) return
    const dirs = ancestorDirectories(path)
    if (!dirs.length) {
      await this.loadDirectory(root, '', { silent: true })
      return
    }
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

  async loadTab(root: WorkspaceRef, path: string, opts?: { forceReload?: boolean }): Promise<boolean> {
    const current = this.state(root)
    const tab = current.tabs.find((item) => item.path === path)
    if (!tab) return false
    const reqKey = `${workspaceRootKey(root)}:tab:${path}`
    const isCurrent = this.request(reqKey)

    this.updateTab(root, path, (item) => ({
      ...item,
      loading: true,
      error: '',
      ...(opts?.forceReload ? { externalConflict: undefined } : {}),
    }))

    try {
      const preview = await this.fetchPreview(root, path)
      if (!isCurrent()) return false
      const normalized = preview.kind === 'text' ? normalizeLineEndings(preview.content) : ''
      this.updateTab(root, path, (item) => ({
        ...item,
        preview,
        draft: normalized,
        saved: normalized,
        loading: false,
        error: '',
        deletedOnDisk: false,
        needsReload: false,
        externalConflict: undefined,
        evicted: false,
        loadId: item.loadId + 1,
        lastAccessedAt: this.nextAccessTime(),
      }))
      this.enforceLru(root)
      return true
    } catch (cause) {
      if (!isCurrent()) return false
      if (isNotFoundError(cause)) {
        const latest = this.state(root).tabs.find((item) => item.path === path)
        if (!latest) return false
        if (latest.preview === undefined) {
          this.closeTabs(root, [path], { recordRecent: false, purgeRecent: true })
          return false
        }
        this.updateTab(root, path, (item) => ({
          ...item,
          loading: false,
          deletedOnDisk: true,
          needsReload: false,
          externalConflict: undefined,
          error: '',
        }))
        return false
      }
      this.updateTab(root, path, (item) => ({
        ...item,
        loading: false,
        error: cause instanceof Error ? cause.message : String(cause),
      }))
      return false
    }
  }

  async ensureActiveLoaded(root: WorkspaceRef): Promise<void> {
    await this.ensureGroupActiveLoaded(root, this.state(root).activeGroupId)
  }

  async ensureGroupActiveLoaded(root: WorkspaceRef, groupId: GroupId): Promise<void> {
    const state = this.state(root)
    const group = groupById(state.groups, groupId)
    if (!group || !group.activePath) return
    const tab = state.tabs.find((item) => item.path === group.activePath)
    if (tab && tab.preview === undefined && !tab.loading && !tab.error && !tab.deletedOnDisk) {
      await this.loadTab(root, tab.path)
    }
  }

  async openFile(root: WorkspaceRef, rawPath: string, opts?: OpenFileOptions): Promise<boolean> {
    return this.openFileInternal(root, rawPath, opts, true)
  }

  async openFileInGroup(
    root: WorkspaceRef,
    groupId: GroupId,
    rawPath: string,
    opts?: OpenFileOptions,
  ): Promise<boolean> {
    return this.openFileInternal(root, rawPath, { ...opts, targetGroup: groupId }, true)
  }

  private async openFileInternal(
    root: WorkspaceRef,
    rawPath: string,
    opts: OpenFileOptions | undefined,
    recordHistory: boolean,
  ): Promise<boolean> {
    const path = normalizeRelativePath(rawPath)
    if (!path) return false

    const pre = this.state(root)
    // activate:false 的后台打开不强制拆出右组（目标右组不存在时落左组后台打开）
    const activate = opts?.activate !== false
    const requestedTarget = resolveTargetGroupId(pre, opts?.targetGroup)
    const targetGid =
      !activate && requestedTarget === 'right' && !groupById(pre.groups, 'right')
        ? 'left'
        : this.ensureTargetGroup(root, requestedTarget)
    const wantEditMode = Boolean(opts?.line)
    const explicitViewMode = opts?.viewMode

    const applyToExistingDoc = (): boolean => {
      const current = this.state(root)
      const group = groupById(current.groups, targetGid)
      if (!group) return false
      const doc = current.tabs.find((item) => item.path === path)
      if (!doc) return false
      const now = this.nextAccessTime()
      const refIndex = group.tabs.findIndex((tab) => tab.path === path)
      const existingRef = refIndex >= 0 ? group.tabs[refIndex] : undefined
      const nextViewMode: GroupViewMode | undefined =
        explicitViewMode ?? (wantEditMode ? 'edit' : (existingRef?.viewMode ?? 'preview'))

      const nextNav =
        activate && recordHistory
          ? pushGroupNavHistory(group.navHistory, group.navIndex, path, opts?.hash)
          : { navHistory: [...group.navHistory], navIndex: group.navIndex }

      const ref: GroupTabRef = existingRef
        ? {
            ...existingRef,
            ...(nextViewMode ? { viewMode: nextViewMode } : {}),
            ...(activate
              ? {
                  navSeq: this.nextNavSeq(),
                  pendingHash: opts?.hash ?? existingRef.pendingHash,
                  pendingLine: opts?.line ?? existingRef.pendingLine,
                  pendingEndLine: opts?.endLine ?? opts?.line ?? existingRef.pendingEndLine,
                  pendingColumn: opts?.column ?? existingRef.pendingColumn,
                }
              : {}),
          }
        : createGroupTabRef(path, {
            ...(nextViewMode ? { viewMode: nextViewMode } : {}),
            navSeq: activate ? this.nextNavSeq() : 0,
            ...(activate && opts?.hash !== undefined ? { pendingHash: opts.hash } : {}),
            ...(activate && opts?.line !== undefined ? { pendingLine: opts.line } : {}),
            ...(activate && (opts?.endLine ?? opts?.line) !== undefined
              ? { pendingEndLine: opts?.endLine ?? opts?.line }
              : {}),
            ...(activate && opts?.column !== undefined ? { pendingColumn: opts.column } : {}),
          })

      const nextGroupTabs =
        refIndex >= 0 ? group.tabs.map((item, idx) => (idx === refIndex ? ref : item)) : [...group.tabs, ref]
      const nextGroup: EditorGroupState = {
        ...group,
        tabs: nextGroupTabs,
        activePath: activate ? path : group.activePath,
        navHistory: nextNav.navHistory,
        navIndex: nextNav.navIndex,
      }

      const nextMode: FileTabMode = nextViewMode ?? (wantEditMode ? 'edit' : doc.mode)
      const shouldCheck = activate && doc.preview !== undefined && (!doc.deletedOnDisk || doc.needsReload)
      const forceCheck = doc.needsReload
      const tabs = current.tabs.map((item) =>
        item.path === path
          ? {
              ...item,
              pinned: true,
              mode: nextMode,
              lastAccessedAt: now,
              needsReload: shouldCheck ? false : item.needsReload,
            }
          : item,
      )

      if (activate) this.activationSeq += 1
      this.commitGroups(
        root,
        current.groups.map((g) => (g.id === targetGid ? nextGroup : g)),
        activate ? targetGid : current.activeGroupId,
        {
          tabs,
          recentPaths: addRecentPath(current.recentPaths, path),
        },
        true,
      )

      if (doc.preview === undefined && !doc.loading && !doc.deletedOnDisk) {
        void this.loadTab(root, path)
      } else if (shouldCheck) {
        void this.refreshActiveIfChanged(root, forceCheck ? { force: true } : undefined)
      }
      return true
    }

    if (applyToExistingDoc()) return true

    // 新路径：先探测文件存在再插入，避免 ENOENT 污染 activePath / groups / MAX_TABS。
    const rootId = workspaceRootKey(root)
    const activationToken = activate ? ++this.activationSeq : 0
    const reqKey = `${rootId}:tab:${path}`
    const isCurrent = this.request(reqKey)

    let fetchedPreview: FilePreview | undefined
    let fetchError = ''
    try {
      fetchedPreview = await this.fetchPreview(root, path)
    } catch (cause) {
      if (!isCurrent() || !this.states.has(rootId)) return false
      if (isNotFoundError(cause)) {
        const latest = this.states.get(rootId)
        if (latest && latest.recentPaths.includes(path)) {
          this.update(root, { recentPaths: latest.recentPaths.filter((item) => item !== path) }, true)
        }
        return false
      }
      fetchError = cause instanceof Error ? cause.message : String(cause)
    }

    if (!isCurrent() || !this.states.has(rootId)) return false

    // 探测期间可能已被并发调用打开（openFile 的同 path 并发合并到同一文档缓冲），再次走已有文档分支。
    const latestPre = this.state(root)
    if (latestPre.tabs.some((tab) => tab.path === path)) {
      return applyToExistingDoc()
    }

    // activate:false 时即便目标组右组不存在也不强制拆组：落到左组后台打开。
    const targetGroupForInsert = targetGid === 'right' && !groupById(latestPre.groups, 'right') ? 'left' : targetGid

    const latest = this.state(root)
    const targetGroup = groupById(latest.groups, targetGroupForInsert) ?? latest.groups[0]
    const shouldActivate = activate && this.activationSeq === activationToken

    const nextMode: FileTabMode = explicitViewMode ?? (wantEditMode ? 'edit' : 'preview')
    const scrollTop = 0
    const newTab = createEmptyTab(path, true, nextMode, scrollTop, this.nextAccessTime(), undefined)
    const ref = createGroupTabRef(path, {
      instanceId: newTab.instanceId,
      viewMode: nextMode === 'edit' ? 'edit' : 'preview',
      scrollTop,
      ...(shouldActivate ? { navSeq: this.nextNavSeq() } : {}),
      ...(opts?.hash !== undefined && shouldActivate ? { pendingHash: opts.hash } : {}),
      ...(opts?.line !== undefined && shouldActivate ? { pendingLine: opts.line } : {}),
      ...(shouldActivate && (opts?.endLine ?? opts?.line) !== undefined
        ? { pendingEndLine: opts?.endLine ?? opts?.line }
        : {}),
      ...(opts?.column !== undefined && shouldActivate ? { pendingColumn: opts.column } : {}),
    })

    if (fetchedPreview) {
      const normalized = fetchedPreview.kind === 'text' ? normalizeLineEndings(fetchedPreview.content) : ''
      newTab.preview = fetchedPreview
      newTab.draft = normalized
      newTab.saved = normalized
      newTab.loadId = 1
    } else {
      newTab.error = fetchError
    }

    const nextTabs = [...latest.tabs.filter((tab) => tab.path !== path), newTab]
    const protectedPaths = activePathsOf(latest)
    if (shouldActivate) protectedPaths.add(path)

    // 全局文档池最多 MAX_TABS 个不同 path，豁免两组激活 path、dirty 与刚打开的文件。
    const evictedInstanceIds: string[] = []
    const removedDocPaths = new Set<string>()
    while (nextTabs.filter((tab) => !removedDocPaths.has(tab.path)).length > MAX_TABS) {
      const findOldest = (allowDeleted: boolean) => {
        let oldestIdx = -1
        let oldestTime = Infinity
        for (let i = 0; i < nextTabs.length; i += 1) {
          const candidate = nextTabs[i]
          if (removedDocPaths.has(candidate.path)) continue
          if (protectedPaths.has(candidate.path) || tabDirty(candidate)) continue
          if (!allowDeleted && candidate.deletedOnDisk) continue
          if (candidate.lastAccessedAt < oldestTime) {
            oldestTime = candidate.lastAccessedAt
            oldestIdx = i
          }
        }
        return oldestIdx
      }
      const victimIdx = findOldest(false) >= 0 ? findOldest(false) : findOldest(true)
      if (victimIdx < 0) break
      const victim = nextTabs[victimIdx]
      removedDocPaths.add(victim.path)
      this.request(`${rootId}:tab:${victim.path}`)
      for (const id of instanceIdsForPath(latest.groups, victim.path)) {
        if (!evictedInstanceIds.includes(id)) evictedInstanceIds.push(id)
      }
    }

    const nextGroups = latest.groups.map((group) => {
      if (group.id !== targetGroup.id) {
        if (removedDocPaths.size === 0) return group
        return pruneGroupByRemovedDocs(group, removedDocPaths)
      }
      const groupTabs = nextGroupTabsWithoutRemoved(group.tabs, removedDocPaths)
      const hasPath = groupTabs.some((tab) => tab.path === path)
      const finalTabs = hasPath ? groupTabs : [...groupTabs, ref]
      const nextNav = shouldActivate
        ? pushGroupNavHistory(group.navHistory, group.navIndex, path, opts?.hash)
        : { navHistory: [...group.navHistory], navIndex: group.navIndex }
      return {
        ...group,
        tabs: finalTabs,
        activePath: shouldActivate ? path : group.activePath,
        navHistory: nextNav.navHistory,
        navIndex: nextNav.navIndex,
      }
    }) as EditorGroupState[]

    this.commitGroups(
      root,
      nextGroups,
      shouldActivate ? targetGroup.id : latest.activeGroupId,
      {
        tabs: nextTabs.filter((tab) => !removedDocPaths.has(tab.path)),
        recentPaths: addRecentPath(latest.recentPaths, path),
      },
      true,
    )

    // 被上限淘汰的其它文档实例缓存，在 commit 之后一并精确清理（commit 只自动清理它自己发现的 prev 实例差集）。
    if (evictedInstanceIds.length) {
      this.notifyEvict(instanceEditorCacheKeys(rootId, nextGroups, evictedInstanceIds))
    }
    if (fetchedPreview) this.enforceLru(root)
    return true
  }

  /** Backward-compatible alias for single-click selection. */
  async select(root: WorkspaceRef, path: string): Promise<void> {
    await this.openFile(root, path)
  }

  activateTab(root: WorkspaceRef, path: string, groupId?: GroupId): void {
    const current = this.state(root)
    const gid = groupId ?? current.activeGroupId
    const group = groupById(current.groups, gid)
    if (!group) return
    if (group.activePath === path) {
      // 已在当前组激活时也确保它是活动组
      if (current.activeGroupId !== gid) this.setActiveGroup(root, gid)
      return
    }
    const refIndex = group.tabs.findIndex((item) => item.path === path)
    const doc = current.tabs.find((item) => item.path === path)
    if (refIndex < 0 || !doc) return
    this.activationSeq += 1
    const shouldCheck = doc.preview !== undefined && (!doc.deletedOnDisk || doc.needsReload)
    const forceCheck = doc.needsReload
    const nextRef: GroupTabRef = { ...group.tabs[refIndex], navSeq: this.nextNavSeq() }
    const nextGroup: EditorGroupState = {
      ...group,
      tabs: group.tabs.map((item, idx) => (idx === refIndex ? nextRef : item)),
      activePath: path,
      ...pushGroupNavHistory(group.navHistory, group.navIndex, path),
    }
    const tabs = current.tabs.map((item) =>
      item.path === path
        ? { ...item, lastAccessedAt: this.nextAccessTime(), needsReload: shouldCheck ? false : item.needsReload }
        : item,
    )
    this.commitGroups(
      root,
      current.groups.map((g) => (g.id === gid ? nextGroup : g)),
      gid,
      { tabs },
      true,
    )
    if (doc.preview === undefined && !doc.loading && !doc.error && !doc.deletedOnDisk) {
      void this.loadTab(root, path)
    } else if (shouldCheck) {
      void this.refreshActiveIfChanged(root, forceCheck ? { force: true } : undefined)
    }
  }

  pinTab(root: WorkspaceRef, path: string): void {
    const current = this.state(root)
    const tab = current.tabs.find((item) => item.path === path)
    if (!tab || tab.pinned) return
    const tabs = current.tabs.map((item) => (item.path === path ? { ...item, pinned: true } : item))
    this.update(root, { tabs }, true)
  }

  reorderTab(root: WorkspaceRef, sourcePath: string, targetIndex: number, opts?: { groupId?: GroupId }): boolean {
    const current = this.state(root)
    const gid = opts?.groupId ?? current.activeGroupId
    const group = groupById(current.groups, gid)
    if (!group) return false
    const fromIndex = group.tabs.findIndex((tab) => tab.path === sourcePath)
    if (fromIndex < 0) return false
    const toIndex = Math.max(0, Math.min(Math.trunc(targetIndex), group.tabs.length - 1))
    if (fromIndex === toIndex) return false
    const nextTabs = [...group.tabs]
    const [moved] = nextTabs.splice(fromIndex, 1)
    nextTabs.splice(toIndex, 0, moved)
    this.commitGroups(
      root,
      current.groups.map((g) => (g.id === gid ? { ...g, tabs: nextTabs } : g)),
      current.activeGroupId,
      {},
      true,
    )
    return true
  }

  closeTabs(
    root: WorkspaceRef,
    paths: string[],
    opts?: { groupId?: GroupId; recordRecent?: boolean; purgeRecent?: boolean },
  ): void {
    const gid = opts?.groupId ?? this.state(root).activeGroupId
    this.closeTabsInGroup(root, gid, paths, opts)
  }

  closeTabsInGroup(
    root: WorkspaceRef,
    groupId: GroupId,
    paths: string[],
    opts?: { recordRecent?: boolean; purgeRecent?: boolean },
  ): void {
    if (!paths.length) return
    const current = this.state(root)
    const group = groupById(current.groups, groupId)
    if (!group) return
    const toClose = new Set(paths)
    const rootId = workspaceRootKey(root)
    for (const path of toClose) {
      // 只有被关闭的 path 后续全局不再打开时取消 in-flight 加载；这里保留保守取消，loadTab 结果由 doc 存在性判断安全落地。
      if (!otherGroupReferencesPath(current.groups, groupId, path)) {
        this.request(`${rootId}:tab:${path}`)
      }
    }

    const activeIdx = group.tabs.findIndex((tab) => tab.path === group.activePath)
    const removedActive = toClose.has(group.activePath)
    const remaining = group.tabs.filter((tab) => !toClose.has(tab.path))
    const nextActive = removedActive
      ? fallbackGroupActivePath(remaining, activeIdx, group.activePath, true)
      : group.activePath

    const nextGroup: EditorGroupState = {
      ...group,
      tabs: remaining,
      activePath: nextActive,
    }

    const recordRecent = opts?.recordRecent !== false
    const purgeRecent = Boolean(opts?.purgeRecent)
    const recentSet = new Set(current.recentPaths)
    if (purgeRecent) {
      for (const p of paths) recentSet.delete(p)
    } else if (recordRecent) {
      for (const p of paths) {
        const doc = current.tabs.find((tab) => tab.path === p)
        if (doc?.deletedOnDisk) recentSet.delete(p)
        else if (
          remaining.some((item) => item.path === p) === false &&
          !otherGroupReferencesPath(current.groups, groupId, p)
        ) {
          recentSet.add(p)
        }
      }
    }
    const recentPaths = [...recentSet]

    // 右组关闭最后一个 Tab → 自动收起右组回左组
    if (groupId === 'right' && remaining.length === 0 && current.groups.length === 2) {
      const left = groupById(current.groups, 'left')!
      this.commitGroups(root, [{ ...left, id: 'left' }], 'left', { recentPaths }, true)
      return
    }

    // 左组被关空但右组非空 → 右组提升为唯一左组（instanceId 不变，undo/滚动零丢失）
    if (groupId === 'left' && remaining.length === 0 && current.groups.length === 2) {
      const right = groupById(current.groups, 'right')!
      this.commitGroups(root, [{ ...right, id: 'left' }], 'left', { recentPaths }, true)
      return
    }

    this.commitGroups(
      root,
      current.groups.map((g) => (g.id === groupId ? nextGroup : g)),
      current.activeGroupId,
      { recentPaths },
      true,
    )

    if (nextActive) {
      const doc = current.tabs.find((tab) => tab.path === nextActive)
      if (doc && doc.preview === undefined && !doc.loading && !doc.error && !doc.deletedOnDisk) {
        void this.loadTab(root, nextActive)
      }
    }
  }

  closeTab(root: WorkspaceRef, path: string, groupId?: GroupId): void {
    this.closeTabsInGroup(root, groupId ?? this.state(root).activeGroupId, [path])
  }

  /**
   * 过滤一次关闭操作后需要弹未保存确认的文件路径：
   * 只有「关闭后该 path 在全局所有组都不再被引用」且「未保存 dirty」时才需要确认。
   */
  dirtyPathsRequiringConfirmation(root: WorkspaceRef, groupId: GroupId, paths: string[]): string[] {
    const state = this.state(root)
    const result: string[] = []
    for (const path of paths) {
      if (!otherGroupReferencesPath(state.groups, groupId, path)) {
        const doc = state.tabs.find((tab) => tab.path === path)
        if (doc && tabDirty(doc) && !result.includes(path)) result.push(path)
      }
    }
    return result
  }

  setActiveGroup(root: WorkspaceRef, groupId: GroupId): void {
    const current = this.state(root)
    const group = groupById(current.groups, groupId)
    if (!group || current.activeGroupId === groupId) return
    this.commitGroups(root, current.groups, groupId, {}, false)
  }

  splitRatioFor(root: WorkspaceRef): number {
    return this.state(root).splitRatio
  }

  setSplitRatio(root: WorkspaceRef, ratio: number): void {
    const clamped = clampSplitRatio(ratio)
    const current = this.state(root)
    if (Math.abs(current.splitRatio - clamped) < 0.0001) return
    this.lastSplitRatio = clamped
    this.update(root, { splitRatio: clamped }, true)
  }

  /** 幂等向右拆分：未拆分时创建右组并激活；带 initialPath 时将该文件在右组打开（左组保留原标签不动，方便直接对照）。 */
  splitRight(root: WorkspaceRef, opts?: { initialPath?: string }): boolean {
    const current = this.state(root)
    if (current.groups.length === 2) {
      if (opts?.initialPath) {
        void this.openFileInGroup(root, 'right', opts.initialPath, { targetGroup: 'right' })
      }
      return true
    }
    const left = groupById(current.groups, 'left') ?? current.groups[0]
    const right = createEmptyGroup('right')
    const nextActiveGroup: GroupId = opts?.initialPath ? 'right' : current.activeGroupId
    this.commitGroups(root, [{ ...left, id: 'left' }, right], nextActiveGroup, { splitRatio: current.splitRatio })
    if (opts?.initialPath) {
      void this.openFileInGroup(root, 'right', opts.initialPath, { targetGroup: 'right' })
    }
    return true
  }

  /** 合并右组到左组（无损，不触发未保存确认）。 */
  mergeRightIntoLeft(root: WorkspaceRef): void {
    const current = this.state(root)
    const left = groupById(current.groups, 'left')
    const right = groupById(current.groups, 'right')
    if (!left || !right) return
    const { left: mergedLeft } = mergeRightGroupIntoLeft(left, right)
    // 被合并去重丢弃的右组实例由 commitGroups 通过 instanceId 差集精确 evict（Move 进左组的 instanceId 保留不动）。
    this.commitGroups(root, [{ ...mergedLeft, id: 'left' }], 'left', {}, true)
  }

  /** 关闭右组全部标签并收起右组（需先经 dirtyPathsRequiringConfirmation 确认）；左组原 activePath 不变。 */
  closeRightGroup(root: WorkspaceRef): void {
    const current = this.state(root)
    if (current.groups.length !== 2) return
    const left = groupById(current.groups, 'left')!
    this.commitGroups(root, [{ ...left, id: 'left' }], 'left', {}, true)
    const nextActive = left.activePath
    if (nextActive) {
      const doc = current.tabs.find((tab) => tab.path === nextActive)
      if (doc && doc.preview === undefined && !doc.loading && !doc.error && !doc.deletedOnDisk) {
        void this.loadTab(root, nextActive)
      }
    }
  }

  closeGroup(root: WorkspaceRef, groupId: GroupId): void {
    if (groupId === 'left') {
      // 左组不可直接关闭：其标签走引用计数关闭，右组非空则提升为左组。
      const left = groupById(this.state(root).groups, 'left')
      if (left)
        this.closeTabsInGroup(
          root,
          'left',
          left.tabs.map((tab) => tab.path),
        )
      return
    }
    this.closeRightGroup(root)
  }

  /** 将标签从源组移至另一组（Move 语义：保留 instanceId / scrollTop / viewMode / undo；不触发 dirty guard）。 */
  moveTabToOtherGroup(root: WorkspaceRef, fromGroupId: GroupId, path: string, targetIndex?: number): void {
    const toGroupId = otherGroupId(fromGroupId)
    this.moveTabToGroup(root, fromGroupId, toGroupId, path, targetIndex)
  }

  moveTabToGroup(
    root: WorkspaceRef,
    fromGroupId: GroupId,
    toGroupId: GroupId,
    path: string,
    targetIndex?: number,
  ): void {
    const current = this.state(root)
    if (fromGroupId === toGroupId) return
    const source = groupById(current.groups, fromGroupId)
    if (!source) return
    const sourceRefIdx = source.tabs.findIndex((tab) => tab.path === path)
    if (sourceRefIdx < 0) return
    const sourceRef = source.tabs[sourceRefIdx]

    if (!groupById(current.groups, toGroupId)) {
      // 未拆分时先建目标组（Move 后左组若被移空：左组只剩这一个标签时不让左组消失——左组保底为空组即可，由 collapse 规则处理）
      const left = groupById(current.groups, 'left') ?? current.groups[0]
      this.commitGroups(root, [{ ...left, id: 'left' }, createEmptyGroup('right')], toGroupId, {}, false)
    }

    const after = this.state(root)
    const src = groupById(after.groups, fromGroupId)!
    const dst = groupById(after.groups, toGroupId)!

    // 源组移除（若是源组最后一个标签且源组为左组、右组非空 → 右组提升为左组；若源组为右组 → 自动收起右组，且此时目标即左组不应把右组删掉，因此特殊处理）
    const srcRemaining = src.tabs.filter((tab) => tab.path !== path)
    const srcNextActive =
      src.activePath === path
        ? fallbackGroupActivePath(srcRemaining, sourceRefIdx, src.activePath, true)
        : src.activePath
    const srcNav =
      src.activePath === path && srcNextActive
        ? pushGroupNavHistory(src.navHistory, src.navIndex, srcNextActive)
        : { navHistory: [...src.navHistory], navIndex: src.navIndex }
    const nextSource: EditorGroupState = {
      ...src,
      tabs: srcRemaining,
      activePath: srcNextActive,
      navHistory: srcNav.navHistory,
      navIndex: srcNav.navIndex,
    }

    const dstExistingIdx = dst.tabs.findIndex((tab) => tab.path === path)
    let nextDstTabs: GroupTabRef[]
    if (dstExistingIdx >= 0) {
      // 目标组已有同 path：合并，激活目标组已有实例；源实例因不再被引用而被 commitGroups 精确 evict。
      const dstRef = dst.tabs[dstExistingIdx]
      const reordered = dst.tabs.filter((tab) => tab.path !== path)
      const insertAt =
        targetIndex === undefined ? reordered.length : Math.min(Math.max(0, Math.trunc(targetIndex)), reordered.length)
      nextDstTabs = [...reordered.slice(0, insertAt), dstRef, ...reordered.slice(insertAt)]
    } else {
      const insertAt =
        targetIndex === undefined ? dst.tabs.length : Math.min(Math.max(0, Math.trunc(targetIndex)), dst.tabs.length)
      nextDstTabs = [...dst.tabs.slice(0, insertAt), sourceRef, ...dst.tabs.slice(insertAt)]
    }

    const nextDst: EditorGroupState = {
      ...dst,
      tabs: nextDstTabs,
      activePath: path,
      ...pushGroupNavHistory(dst.navHistory, dst.navIndex, path),
    }

    let nextGroups: EditorGroupState[]
    if (fromGroupId === 'left' && srcRemaining.length === 0 && dst.id === 'right') {
      // 左组最后一个标签移入右组 → 直接形成单左组（含原右组全部标签与刚移入标签）
      nextGroups = [{ ...nextDst, id: 'left' }]
    } else if (fromGroupId === 'right' && toGroupId === 'left' && nextSource.tabs.length === 0) {
      // 右组全部标签（最后一个）移入左组 → 收起右组
      nextGroups = [{ ...nextDst, id: 'left' }]
    } else {
      nextGroups = after.groups.map((g) => (g.id === fromGroupId ? nextSource : g.id === toGroupId ? nextDst : g))
    }

    this.commitGroups(root, nextGroups, nextGroups.length === 1 ? 'left' : toGroupId, {}, true)
    if (nextSource.activePath && nextSource.activePath !== src.activePath) {
      const doc = this.state(root).tabs.find((tab) => tab.path === nextSource.activePath)
      if (doc && doc.preview === undefined && !doc.loading && !doc.error && !doc.deletedOnDisk) {
        void this.loadTab(root, doc.path)
      }
    }
  }

  /** 在另一组打开副本（Copy 语义：新 instanceId、继承源滚动、共享文档草稿；目标组已有同 path 仅激活）。 */
  copyTabToOtherGroup(root: WorkspaceRef, fromGroupId: GroupId, path: string): void {
    void this.openFileInGroup(root, otherGroupId(fromGroupId), path, { targetGroup: otherGroupId(fromGroupId) })
  }

  setTabMode(root: WorkspaceRef, path: string, mode: FileTabMode, groupId?: GroupId): void {
    const current = this.state(root)
    const gid = groupId ?? current.activeGroupId
    const group = groupById(current.groups, gid)
    if (!group) return

    const isSingleDocSplit = mode === 'split' && current.groups.length === 1
    const nextRefMode: GroupViewMode = mode === 'edit' ? 'edit' : 'preview'
    // 组视图模式独立保存于本组的 GroupTabRef；只有单组内部「并排」('split') 才写入文档级 doc.mode。
    const docs = current.tabs.map((item) => {
      if (item.path !== path) return item
      if (isSingleDocSplit) return { ...item, mode: 'split' as FileTabMode }
      if (item.mode !== 'split') return item
      // 从单文件内部并排切到普通预览/编辑时退出文档并排模式
      return { ...item, mode: nextRefMode as FileTabMode }
    })

    const nextTabsRef = group.tabs.map((tab) => {
      if (tab.path !== path) return tab
      return { ...tab, viewMode: isSingleDocSplit ? ('preview' as GroupViewMode) : nextRefMode }
    })

    // 单组内部「并排」时该标签 ref.viewMode 留空，回退到文档级 mode='split'。
    const finalRefs = isSingleDocSplit
      ? group.tabs.map((tab) => {
          if (tab.path !== path) return tab
          const next = { ...tab }
          delete next.viewMode
          return next
        })
      : nextTabsRef

    this.commitGroups(
      root,
      current.groups.map((g) => (g.id === gid ? { ...g, tabs: finalRefs } : g)),
      current.activeGroupId,
      { tabs: docs },
      true,
    )
  }

  setGroupTabViewMode(root: WorkspaceRef, groupId: GroupId, path: string, mode: GroupViewMode): void {
    this.setTabMode(root, path, mode, groupId)
  }

  setTabScrollTop(root: WorkspaceRef, path: string, scrollTop: number, groupId?: GroupId): void {
    const current = this.states.get(workspaceRootKey(root))
    if (!current) return
    const gid = groupId ?? current.activeGroupId
    const group = groupById(current.groups, gid)
    if (!group) return
    const idx = group.tabs.findIndex((item) => item.path === path)
    if (idx < 0) return
    const nextScroll = Math.max(0, Math.round(scrollTop))
    if (group.tabs[idx].scrollTop === nextScroll) return
    // 原地修改并防抖持久化，避免滚动帧触发 React 全量重渲染。
    const nextTabsRef = group.tabs.slice()
    nextTabsRef[idx] = { ...nextTabsRef[idx], scrollTop: nextScroll }
    const nextGroups = current.groups.map((g) => (g.id === gid ? { ...g, tabs: nextTabsRef } : g))
    const nextActive = gid === current.activeGroupId
    const next: FileState = {
      ...current,
      groups: nextGroups,
      ...(nextActive ? { activePath: group.activePath } : {}),
    }
    this.states.set(workspaceRootKey(root), next)
    this.persist(root, false)
  }

  setGroupTabScrollTop(root: WorkspaceRef, groupId: GroupId, path: string, scrollTop: number): void {
    this.setTabScrollTop(root, path, scrollTop, groupId)
  }

  clearPendingNavigation(root: WorkspaceRef, path: string, groupId?: GroupId, navSeq?: number): void {
    const current = this.state(root)
    const gid = groupId ?? current.activeGroupId
    const group = groupById(current.groups, gid)
    if (!group) return
    const ref = group.tabs.find((item) => item.path === path)
    if (!ref || (!ref.pendingHash && !ref.pendingLine && !ref.pendingEndLine && !ref.pendingColumn)) return
    if (navSeq !== undefined && ref.navSeq !== navSeq) return
    const nextRefs = group.tabs.map((item) => {
      if (item.path !== path) return item
      const next = { ...item }
      delete next.pendingHash
      delete next.pendingLine
      delete next.pendingEndLine
      delete next.pendingColumn
      return next
    })
    // 原地写引用不触发 emit，避免跳转闪烁/刚恢复滚动时产生二次渲染循环；下次任意更新会自然带出新引用。
    this.states.set(workspaceRootKey(root), {
      ...current,
      groups: current.groups.map((g) => (g.id === gid ? { ...g, tabs: nextRefs } : g)),
    })
    this.persist(root, false)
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
    const recreateDeleted = async (): Promise<boolean> => {
      if (!this.canCreate()) {
        this.updateTab(root, path, (item) => ({
          ...item,
          saving: false,
          deletedOnDisk: true,
          externalConflict: undefined,
          needsReload: false,
          error: '',
        }))
        return false
      }
      const created = await this.host.files.create(
        root,
        { relativePath: input.relativePath, kind: 'file', content: input.content },
        { idempotencyKey: crypto.randomUUID() },
      )
      const current = this.states.get(rootId)
      if (!current) return false
      const latest = current.tabs.find((item) => item.path === path)
      const nextRelativePath = normalizeRelativePath(created.relativePath || input.relativePath)
      if (latest && latest.loadId === loadId) {
        this.updateTab(root, path, (item) => ({
          ...item,
          saved: input.content,
          saving: false,
          error: '',
          deletedOnDisk: false,
          needsReload: false,
          externalConflict: undefined,
          preview: {
            kind: 'text',
            relativePath: nextRelativePath,
            content: input.content,
            revision: created.revision ?? '',
          },
        }))
      }
      const parentDir = ancestorDirectories(nextRelativePath).at(-1) ?? ''
      void this.silentReloadDirectory(root, parentDir)
      return true
    }

    const handleAlreadyExistsOnCreate = async (): Promise<boolean> => {
      try {
        const latestPreview = await this.fetchPreview(root, path)
        const current = this.states.get(rootId)
        if (!current) return false
        const latest = current.tabs.find((item) => item.path === path)
        if (!latest || latest.loadId !== loadId) return false
        if (latestPreview.kind === 'text' && normalizeLineEndings(latestPreview.content) === input.content) {
          this.updateTab(root, path, (item) => ({
            ...item,
            saved: input.content,
            saving: false,
            error: '',
            deletedOnDisk: false,
            needsReload: false,
            externalConflict: undefined,
            preview: latestPreview,
          }))
          return true
        }
        this.updateTab(root, path, (item) => ({
          ...item,
          saving: false,
          error: '',
          deletedOnDisk: false,
          needsReload: false,
          externalConflict: { preview: latestPreview, detectedAt: Date.now() },
        }))
        return false
      } catch {
        this.updateTab(root, path, (item) => ({ ...item, saving: false }))
        return false
      }
    }

    try {
      if (tab.deletedOnDisk) {
        try {
          return await recreateDeleted()
        } catch (cause) {
          if (isAlreadyExistsError(cause)) {
            return await handleAlreadyExistsOnCreate()
          }
          throw cause
        }
      }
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
          deletedOnDisk: false,
          needsReload: false,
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
      if (isNotFoundError(cause)) {
        try {
          return await recreateDeleted()
        } catch (createCause) {
          if (isAlreadyExistsError(createCause)) {
            return await handleAlreadyExistsOnCreate()
          }
          const current = this.states.get(rootId)
          if (!current) return false
          this.updateTab(root, path, (item) => ({
            ...item,
            saving: false,
            error: createCause instanceof Error ? createCause.message : String(createCause),
          }))
          return false
        }
      }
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
    const current = this.state(root)
    const tab = current.tabs.find((item) => item.path === path)
    if (!tab) return
    if (tab.preview === undefined) {
      await this.loadTab(root, path, { forceReload: true })
      return
    }

    const rootId = workspaceRootKey(root)
    const reqKey = `${rootId}:tab:${path}`
    const isCurrent = this.request(reqKey)
    this.updateTab(root, path, (item) => ({ ...item, loading: true, error: '' }))

    try {
      const latestPreview = await this.fetchPreview(root, path)
      if (!isCurrent()) return
      const latestState = this.states.get(rootId)
      const latestTab = latestState?.tabs.find((item) => item.path === path)
      if (!latestTab) return

      if (tabDirty(latestTab)) {
        const normalized = latestPreview.kind === 'text' ? normalizeLineEndings(latestPreview.content) : ''
        const unchangedFromSaved =
          latestTab.preview?.kind === 'text' &&
          latestPreview.kind === 'text' &&
          ((latestTab.preview.revision && latestPreview.revision === latestTab.preview.revision) ||
            normalized === latestTab.saved)
        if (unchangedFromSaved) {
          this.updateTab(root, path, (item) => ({
            ...item,
            loading: false,
            deletedOnDisk: false,
            needsReload: false,
            externalConflict: undefined,
            error: '',
          }))
          return
        }
        if (latestPreview.kind === 'text' && normalized === latestTab.draft) {
          this.updateTab(root, path, (item) => ({
            ...item,
            preview: latestPreview,
            saved: normalized,
            loading: false,
            deletedOnDisk: false,
            needsReload: false,
            externalConflict: undefined,
            error: '',
          }))
          return
        }
        this.updateTab(root, path, (item) => ({
          ...item,
          loading: false,
          deletedOnDisk: false,
          needsReload: false,
          externalConflict: { preview: latestPreview, detectedAt: Date.now() },
          error: '',
        }))
        return
      }

      const normalized = latestPreview.kind === 'text' ? normalizeLineEndings(latestPreview.content) : ''
      this.updateTab(root, path, (item) => ({
        ...item,
        preview: latestPreview,
        draft: normalized,
        saved: normalized,
        loading: false,
        error: '',
        deletedOnDisk: false,
        needsReload: false,
        externalConflict: undefined,
        evicted: false,
        loadId: item.loadId + 1,
        lastAccessedAt: this.nextAccessTime(),
      }))
      this.enforceLru(root)
    } catch (cause) {
      if (!isCurrent()) return
      if (isNotFoundError(cause)) {
        this.updateTab(root, path, (item) => ({
          ...item,
          loading: false,
          deletedOnDisk: true,
          needsReload: false,
          externalConflict: undefined,
          error: '',
        }))
        return
      }
      this.updateTab(root, path, (item) => ({
        ...item,
        loading: false,
        error: cause instanceof Error ? cause.message : String(cause),
      }))
    }
  }

  resolveExternalConflict(root: WorkspaceRef, path: string, action: 'reload' | 'keep-local'): void {
    const tab = this.state(root).tabs.find((item) => item.path === path)
    if (!tab?.externalConflict) return
    const incoming = tab.externalConflict.preview

    if (action === 'reload') {
      const normalized = incoming.kind === 'text' ? normalizeLineEndings(incoming.content) : ''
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
        if (isNotFoundError(cause)) {
          this.updateTab(root, path, (item) => ({
            ...item,
            draft: previousDraft,
            saving: false,
            deletedOnDisk: true,
            needsReload: false,
            externalConflict: undefined,
            error: '',
          }))
          return false
        }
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

    // 2. Mark affected non-visible cached tabs for deferred revalidation on next activation (never wipe cache).
    const latest = this.states.get(workspaceRootKey(root))
    if (!latest) return
    const visiblePaths = activePathsOf(latest)
    let changedNonActive = false
    const tabs = latest.tabs.map((tab) => {
      if (visiblePaths.has(tab.path) || tab.preview === undefined) return tab
      if (!overflow && !pathSet.has(tab.path)) return tab
      if (tab.needsReload) return tab
      changedNonActive = true
      return {
        ...tab,
        needsReload: true,
      }
    })
    if (changedNonActive) {
      this.update(root, { tabs }, false)
    }

    // 3. 两组所有当前可见的激活文件均立即校验刷新（一次 fetch 同时更新共享文档缓冲）。
    await this.refreshActiveIfChanged(root, { force: true })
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
    } catch (cause) {
      if (isCurrent() && dirPath && isNotFoundError(cause)) {
        const current = this.states.get(rootId)
        if (!current) return
        const nextExpanded = current.expanded.filter((dir) => dir !== dirPath && !dir.startsWith(`${dirPath}/`))
        const nextEntries = { ...current.entries }
        delete nextEntries[dirPath]
        if (nextExpanded.length !== current.expanded.length || dirPath in current.entries) {
          this.update(root, { expanded: nextExpanded, entries: nextEntries }, true)
        }
      }
      // Ignore transient errors on background directory refresh.
    }
  }

  async refreshActiveIfChanged(root: WorkspaceRef, opts?: { force?: boolean }): Promise<void> {
    const state = this.states.get(workspaceRootKey(root))
    if (!state) return
    const paths = [...activePathsOf(state)]
    await Promise.all(paths.map((path) => this.refreshPathIfChanged(root, path, opts)))
  }

  private async refreshPathIfChanged(
    root: WorkspaceRef,
    checkedPath: string,
    opts?: { force?: boolean },
  ): Promise<void> {
    const rootId = workspaceRootKey(root)
    const state = this.states.get(rootId)
    if (!state) return
    const tab = state.tabs.find((item) => item.path === checkedPath)
    if (!tab || tab.loading || tab.saving || tab.preview === undefined) return
    if (tab.deletedOnDisk && !opts?.force && !tab.needsReload) return

    const reqKey = `${rootId}:check:${tab.path}`
    const now = Date.now()
    const prevCheck = this.lastRefreshCheckAt.get(reqKey) ?? 0
    if (!opts?.force && !tab.needsReload && now - prevCheck < 250) return
    this.lastRefreshCheckAt.set(reqKey, now)
    const isCurrent = this.request(reqKey)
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
          if (currentTab.deletedOnDisk || currentTab.needsReload) {
            this.updateTab(root, checkedPath, (item) => ({ ...item, deletedOnDisk: false, needsReload: false }))
          }
          return
        }
        const normalized = normalizeLineEndings(latestPreview.content)
        if (!currentTab.preview.revision && normalized === currentTab.saved) {
          if (currentTab.deletedOnDisk || currentTab.needsReload) {
            this.updateTab(root, checkedPath, (item) => ({ ...item, deletedOnDisk: false, needsReload: false }))
          }
          return
        }

        if (tabDirty(currentTab)) {
          if (normalized === currentTab.draft) {
            this.updateTab(root, checkedPath, (item) => ({
              ...item,
              preview: latestPreview,
              saved: normalized,
              deletedOnDisk: false,
              needsReload: false,
              externalConflict: undefined,
            }))
          } else {
            this.updateTab(root, checkedPath, (item) => ({
              ...item,
              deletedOnDisk: false,
              needsReload: false,
              externalConflict: { preview: latestPreview, detectedAt: Date.now() },
            }))
          }
        } else {
          // Clean tab: silently update content and keep scroll position (bump syncVersion, not loadId)
          this.updateTab(root, checkedPath, (item) => ({
            ...item,
            preview: latestPreview,
            draft: normalized,
            saved: normalized,
            deletedOnDisk: false,
            needsReload: false,
            externalConflict: undefined,
            syncVersion: item.syncVersion + 1,
          }))
        }
      } else if (
        currentTab.preview?.kind === 'image' &&
        latestPreview.kind === 'image' &&
        currentTab.preview.dataUrl === latestPreview.dataUrl
      ) {
        if (currentTab.deletedOnDisk || currentTab.needsReload) {
          this.updateTab(root, checkedPath, (item) => ({ ...item, deletedOnDisk: false, needsReload: false }))
        }
      } else if (!tabDirty(currentTab)) {
        const normalized = latestPreview.kind === 'text' ? normalizeLineEndings(latestPreview.content) : ''
        this.updateTab(root, checkedPath, (item) => ({
          ...item,
          preview: latestPreview,
          draft: normalized,
          saved: normalized,
          deletedOnDisk: false,
          needsReload: false,
          externalConflict: undefined,
          syncVersion: item.syncVersion + 1,
        }))
      }
    } catch (cause) {
      if (!isCurrent()) return
      if (!this.states.has(rootId)) return
      if (isNotFoundError(cause)) {
        this.updateTab(root, checkedPath, (item) => ({
          ...item,
          deletedOnDisk: true,
          needsReload: false,
          externalConflict: undefined,
          error: '',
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

    // 重写文档池路径；旧路径的实例 key 清理（重命名后语言模式需随新扩展名重建，故为被改路径分配新 instanceId）。
    const tabs = current.tabs.map((tab) => {
      const rewritten = rewrite(tab.path)
      if (rewritten === tab.path) return tab
      evictedKeys.push(...instanceEditorCacheKeys(rootId, current.groups, instanceIdsForPath(current.groups, tab.path)))
      const freshDocInstanceId = createInstanceId()
      return {
        ...tab,
        path: rewritten,
        instanceId: freshDocInstanceId,
        preview:
          tab.preview && 'relativePath' in tab.preview ? { ...tab.preview, relativePath: rewritten } : tab.preview,
      }
    })

    // 同步重写所有组的标签引用与导航栈，保持组内按 path 去重；被重命名的标签分配新 instanceId 以重载语言扩展。
    const nextGroups = current.groups.map((group) => {
      const refs: GroupTabRef[] = []
      for (const ref of group.tabs) {
        const rewritten = rewrite(ref.path)
        if (rewritten === ref.path) {
          if (!refs.some((r) => r.path === rewritten)) refs.push(ref)
        } else {
          if (refs.some((r) => r.path === rewritten)) continue
          refs.push({ ...ref, path: rewritten, instanceId: createInstanceId() })
        }
      }
      const nextActive = rewrite(group.activePath)
      const resolvedActive = nextActive && refs.some((r) => r.path === nextActive) ? nextActive : (refs[0]?.path ?? '')
      const navHistory = group.navHistory.map((entry) => ({ ...entry, path: rewrite(entry.path) }))
      return {
        ...group,
        tabs: refs,
        activePath: resolvedActive,
        navHistory,
        navIndex: refs.length ? Math.max(0, Math.min(group.navIndex, navHistory.length - 1)) : -1,
      }
    })

    const nextEntries = { ...current.entries }
    for (const key of Object.keys(nextEntries)) {
      if (matchesRenamed(key)) delete nextEntries[key]
    }
    const recentPaths = current.recentPaths.map(rewrite)
    const expanded = current.expanded.map(rewrite)

    this.commitGroups(
      root,
      nextGroups,
      current.activeGroupId,
      { tabs, recentPaths, expanded, entries: nextEntries },
      true,
    )
    if (evictedKeys.length) this.notifyEvict(evictedKeys)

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
    const uncachedMatchPaths: string[] = []
    const cachedMatchPaths = new Set<string>()
    for (const tab of current.tabs) {
      if (!matchesTarget(tab.path)) continue
      if (tab.preview === undefined) uncachedMatchPaths.push(tab.path)
      else cachedMatchPaths.add(tab.path)
    }

    // 未缓存的匹配标签从所有组中移除（全局引用归零后由 commitGroups 删除文档缓冲与实例缓存）。
    let baseGroups: EditorGroupState[] = current.groups
    if (uncachedMatchPaths.length) {
      const removeSet = new Set(uncachedMatchPaths)
      let nextGroups = current.groups.map((group) => {
        if (!group.tabs.some((tab) => removeSet.has(tab.path))) return group
        const activeIdx = group.tabs.findIndex((tab) => tab.path === group.activePath)
        const remaining = group.tabs.filter((tab) => !removeSet.has(tab.path))
        const removedActive = removeSet.has(group.activePath)
        const activePath = fallbackGroupActivePath(remaining, activeIdx, group.activePath, removedActive)
        return { ...group, tabs: remaining, activePath }
      })
      const rightEmpty = nextGroups.length === 2 && nextGroups.some((g) => g.id === 'right' && g.tabs.length === 0)
      const leftEmpty = nextGroups.some((g) => g.id === 'left' && g.tabs.length === 0)
      if (rightEmpty) {
        const left = nextGroups.find((g) => g.id === 'left')!
        nextGroups = [{ ...left, id: 'left' }]
      } else if (leftEmpty && nextGroups.length === 2) {
        const right = nextGroups.find((g) => g.id === 'right')!
        nextGroups = [{ ...right, id: 'left' }]
      }
      baseGroups = nextGroups
    }

    const nextActiveGroupId: GroupId = groupById(baseGroups, current.activeGroupId) ? current.activeGroupId : 'left'
    const tabs = cachedMatchPaths.size
      ? current.tabs.map((tab) =>
          cachedMatchPaths.has(tab.path)
            ? {
                ...tab,
                deletedOnDisk: true,
                needsReload: false,
                externalConflict: undefined,
                error: '',
              }
            : tab,
        )
      : current.tabs
    const recentPaths = current.recentPaths.filter((p) => !matchesTarget(p))
    const expanded = current.expanded.filter((p) => !matchesTarget(p))
    const groups = baseGroups.map((group) => {
      const prevNavHistory = group.navHistory
      const prevNavIndex = group.navIndex
      let removedAtOrBefore = 0
      const navHistory: NavHistoryEntry[] = []
      for (let i = 0; i < prevNavHistory.length; i += 1) {
        const entry = prevNavHistory[i]
        if (matchesTarget(entry.path) && !cachedMatchPaths.has(entry.path)) {
          if (i <= prevNavIndex) removedAtOrBefore += 1
        } else {
          navHistory.push(entry)
        }
      }
      const navIndex =
        navHistory.length === 0 ? -1 : Math.max(0, Math.min(prevNavIndex - removedAtOrBefore, navHistory.length - 1))
      return { ...group, navHistory, navIndex }
    })
    const nextEntries = { ...current.entries }
    for (const key of Object.keys(nextEntries)) {
      if (matchesTarget(key)) delete nextEntries[key]
    }

    this.commitGroups(root, groups, nextActiveGroupId, { tabs, recentPaths, expanded, entries: nextEntries }, true)

    const parentDir = ancestorDirectories(targetPath).at(-1) ?? ''
    await this.silentReloadDirectory(root, parentDir)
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
    this.markdownImages.clear()
    this.listeners.clear()
    this.evictListeners.clear()
  }
}

function otherGroupReferencesPath(groups: readonly EditorGroupState[], excludeGroupId: GroupId, path: string): boolean {
  return groups.some((group) => group.id !== excludeGroupId && group.tabs.some((tab) => tab.path === path))
}

function nextGroupTabsWithoutRemoved(tabs: readonly GroupTabRef[], removedPaths: Set<string>): GroupTabRef[] {
  if (!removedPaths.size) return [...tabs]
  return tabs.filter((tab) => !removedPaths.has(tab.path))
}

function pruneGroupByRemovedDocs(group: EditorGroupState, removedPaths: Set<string>): EditorGroupState {
  const remaining = group.tabs.filter((tab) => !removedPaths.has(tab.path))
  if (remaining.length === group.tabs.length) return group
  const activeIdx = group.tabs.findIndex((tab) => tab.path === group.activePath)
  const removedActive = removedPaths.has(group.activePath)
  const activePath = fallbackGroupActivePath(remaining, activeIdx, group.activePath, removedActive)
  return { ...group, tabs: remaining, activePath }
}
