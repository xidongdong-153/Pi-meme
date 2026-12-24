export type GroupId = 'left' | 'right'

export const MIN_SPLIT_RATIO = 0.2
export const MAX_SPLIT_RATIO = 0.8
export const DEFAULT_SPLIT_RATIO = 0.5

export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return DEFAULT_SPLIT_RATIO
  return Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, ratio))
}

export type PersistedGroupTabMode = GroupViewMode | 'split'

export type PersistedGroupTabLike = {
  path: string
  instanceId: string
  viewMode?: PersistedGroupTabMode
  scrollTop: number
}

export type PersistedEditorGroupLike = {
  tabs: PersistedGroupTabLike[]
  activePath: string
}

/** 组内单文件的视图模式；不包含 Markdown 单文件内部的 'split'（并排），避免两组叠加成四列。 */
export type GroupViewMode = 'preview' | 'edit'

export type GroupNavHistoryEntry = {
  path: string
  hash?: string
}

export type GroupTabRef = {
  /** 标签视图实例唯一标识：创建时生成，Move 跨组与右组提升时保持不变；Copy 时生成新值。 */
  readonly instanceId: string
  readonly path: string
  /** 本组对该文件的视图覆盖（未指定时回退文档默认模式）。 */
  readonly viewMode?: GroupViewMode
  readonly scrollTop: number
  /** 单调递增导航序号：让相同 line/hash 值再次跳转也能触发编辑器 effect。 */
  readonly navSeq: number
  readonly pendingLine?: number
  readonly pendingEndLine?: number
  readonly pendingColumn?: number
  readonly pendingHash?: string
}

export type EditorGroupState = {
  readonly id: GroupId
  readonly tabs: readonly GroupTabRef[]
  readonly activePath: string
  readonly navHistory: readonly GroupNavHistoryEntry[]
  readonly navIndex: number
}

export type GroupCollections = {
  readonly groups: readonly EditorGroupState[]
  readonly activeGroupId: GroupId
}

const MAX_GROUP_NAV_HISTORY = 50

export function createInstanceId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch {
    // Non-secure context or restricted environment.
  }
  return `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`
}

export function createGroupTabRef(
  path: string,
  init?: Partial<Omit<GroupTabRef, 'path'>> & { instanceId?: string },
): GroupTabRef {
  return {
    instanceId: init?.instanceId ?? createInstanceId(),
    path,
    ...(init?.viewMode ? { viewMode: init.viewMode } : {}),
    scrollTop:
      init?.scrollTop && Number.isFinite(init.scrollTop) && init.scrollTop > 0 ? Math.round(init.scrollTop) : 0,
    navSeq: init?.navSeq ?? 0,
    ...(init?.pendingLine !== undefined ? { pendingLine: init.pendingLine } : {}),
    ...(init?.pendingEndLine !== undefined ? { pendingEndLine: init.pendingEndLine } : {}),
    ...(init?.pendingColumn !== undefined ? { pendingColumn: init.pendingColumn } : {}),
    ...(init?.pendingHash !== undefined ? { pendingHash: init.pendingHash } : {}),
  }
}

export function createEmptyGroup(id: GroupId): EditorGroupState {
  return { id, tabs: [], activePath: '', navHistory: [], navIndex: -1 }
}

export function createSingleGroupCollections(init?: {
  tabs?: readonly GroupTabRef[]
  activePath?: string
  activeGroupId?: GroupId
  splitRatio?: number
}): GroupCollections & { splitRatio: number } {
  const tabs = init?.tabs ?? []
  const activePath =
    init?.activePath && tabs.some((tab) => tab.path === init.activePath) ? init.activePath : (tabs[0]?.path ?? '')
  const left: EditorGroupState = {
    id: 'left',
    tabs,
    activePath,
    navHistory: activePath ? [{ path: activePath }] : [],
    navIndex: activePath ? 0 : -1,
  }
  return {
    groups: [left],
    activeGroupId: 'left',
    splitRatio: init?.splitRatio !== undefined ? clampSplitRatio(init.splitRatio) : DEFAULT_SPLIT_RATIO,
  }
}

export function groupById(groups: readonly EditorGroupState[], id: GroupId): EditorGroupState | undefined {
  return groups.find((group) => group.id === id)
}

export function activeGroupOf(state: GroupCollections): EditorGroupState {
  return groupById(state.groups, state.activeGroupId) ?? state.groups[0]
}

export function otherGroupOf(state: GroupCollections, id: GroupId = state.activeGroupId): EditorGroupState | undefined {
  return state.groups.find((group) => group.id !== id)
}

export function otherGroupId(id: GroupId): GroupId {
  return id === 'left' ? 'right' : 'left'
}

/** 两组当前激活显示的文件路径集合（LRU、上限淘汰与外部变更刷新都必须豁免/覆盖这些路径）。 */
export function activePathsOf(state: { readonly groups: readonly EditorGroupState[] }): Set<string> {
  const set = new Set<string>()
  for (const group of state.groups) {
    if (group.activePath) set.add(group.activePath)
  }
  return set
}

export function allOpenPathsOf(state: { readonly groups: readonly EditorGroupState[] }): Set<string> {
  const set = new Set<string>()
  for (const group of state.groups) {
    for (const tab of group.tabs) set.add(tab.path)
  }
  return set
}

export function instanceIdsForPath(groups: readonly EditorGroupState[], path: string): string[] {
  const ids: string[] = []
  for (const group of groups) {
    for (const tab of group.tabs) {
      if (tab.path === path) ids.push(tab.instanceId)
    }
  }
  return ids
}

export function allInstanceIdsOf(groups: readonly EditorGroupState[]): string[] {
  const ids: string[] = []
  for (const group of groups) {
    for (const tab of group.tabs) ids.push(tab.instanceId)
  }
  return ids
}

export function instanceEditorCacheKey(rootId: string, instanceId: string): string {
  return `${rootId}:${instanceId}`
}

export function instanceEditorCacheKeys(
  rootId: string,
  groups: readonly EditorGroupState[],
  instanceIds?: readonly string[],
): string[] {
  const ids = instanceIds ?? allInstanceIdsOf(groups)
  return ids.map((id) => instanceEditorCacheKey(rootId, id))
}

export function pushGroupNavHistory(
  history: readonly GroupNavHistoryEntry[],
  navIndex: number,
  path: string,
  hash?: string,
): { navHistory: GroupNavHistoryEntry[]; navIndex: number } {
  if (!path) return { navHistory: [...history], navIndex }
  const current = history[navIndex]
  if (current && current.path === path && current.hash === hash) {
    return { navHistory: [...history], navIndex }
  }
  const base = navIndex >= 0 ? history.slice(0, navIndex + 1) : []
  const next = [...base, { path, ...(hash ? { hash } : {}) }].slice(-MAX_GROUP_NAV_HISTORY)
  return { navHistory: next, navIndex: next.length - 1 }
}

/** 源组激活标签被移除后：右邻优先、其次左邻（与原有 closeTabs 行为一致）。 */
export function fallbackGroupActivePath(
  tabs: readonly GroupTabRef[],
  removedIndex: number,
  currentActive: string,
  removed: boolean,
): string {
  if (!removed) return tabs.some((tab) => tab.path === currentActive) ? currentActive : (tabs[0]?.path ?? '')
  if (!tabs.length) return ''
  const idx = Math.min(Math.max(removedIndex, 0), tabs.length - 1)
  return tabs[idx].path
}

/**
 * 将右组标签无损合并进左组：
 * - 左组已有同 path 的标签保留原对象（instanceId 不变）与原位置；右组重复项被丢弃，其 instanceId 记入 removedInstanceIds 供精确 evict。
 * - 右组独有标签原对象（含 instanceId）按序并入左组末尾，Move 语义不丢 undo/滚动。
 */
export function mergeRightGroupIntoLeft(
  left: EditorGroupState,
  right: EditorGroupState,
): {
  left: EditorGroupState
  removedInstanceIds: string[]
} {
  const mergedTabs: GroupTabRef[] = [...left.tabs]
  const knownPaths = new Set(mergedTabs.map((tab) => tab.path))
  const removedInstanceIds: string[] = []
  for (const tab of right.tabs) {
    if (knownPaths.has(tab.path)) {
      removedInstanceIds.push(tab.instanceId)
      continue
    }
    knownPaths.add(tab.path)
    mergedTabs.push(tab)
  }

  const nextActive =
    right.activePath && knownPaths.has(right.activePath)
      ? right.activePath
      : left.activePath && knownPaths.has(left.activePath)
        ? left.activePath
        : (mergedTabs[0]?.path ?? '')
  const nav = nextActive
    ? pushGroupNavHistory(left.navHistory, left.navIndex, nextActive)
    : { navHistory: [...left.navHistory], navIndex: left.navIndex }

  return {
    left: {
      id: 'left',
      tabs: mergedTabs,
      activePath: nextActive,
      navHistory: nav.navHistory,
      navIndex: nav.navIndex,
    },
    removedInstanceIds,
  }
}

export function groupsToPersisted(
  groups: readonly EditorGroupState[],
  docModes?: ReadonlyMap<string, PersistedGroupTabMode>,
): {
  left: PersistedEditorGroupLike
  right?: PersistedEditorGroupLike
} {
  const left = groupById(groups, 'left') ?? groups[0]
  const right = groupById(groups, 'right')
  const isSingleGroup = !right
  const convert = (group: EditorGroupState): PersistedEditorGroupLike => ({
    tabs: group.tabs.map((tab) => {
      const persistedViewMode: PersistedGroupTabMode | undefined =
        tab.viewMode ?? (isSingleGroup && docModes?.get(tab.path) === 'split' ? 'split' : undefined)
      return {
        path: tab.path,
        instanceId: tab.instanceId,
        ...(persistedViewMode ? { viewMode: persistedViewMode } : {}),
        scrollTop: tab.scrollTop,
      }
    }),
    activePath: group.activePath,
  })
  return {
    left: convert(left),
    ...(right ? { right: convert(right) } : {}),
  }
}
