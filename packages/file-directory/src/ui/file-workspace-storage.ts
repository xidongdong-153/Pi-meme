import type { WorkspaceRef } from '@pi-meme/contracts/app-host'
import { clampSplitRatio, DEFAULT_SPLIT_RATIO, type GroupId } from './file-groups'

export type PersistedTabMode = 'preview' | 'edit' | 'split'

export type PersistedTab = {
  path: string
  pinned: boolean
  mode: PersistedTabMode
  scrollTop: number
}

export type PersistedGroupTab = {
  path: string
  instanceId: string
  viewMode?: PersistedTabMode
  scrollTop: number
}

export type PersistedEditorGroup = {
  tabs: PersistedGroupTab[]
  activePath: string
}

export type PersistedGroups = {
  left: PersistedEditorGroup
  right?: PersistedEditorGroup
}

export type PersistedWorkspaceState = {
  tabs: PersistedTab[]
  activePath: string
  /** @deprecated 隐式预览槽已移除，仅保留可选类型以兼容旧调用方。 */
  previewPath?: string
  recentPaths: string[]
  expanded: string[]
  treeWidth: number
  treeHidden: boolean
  /** 左右编辑组布局（可选，旧客户端忽略该字段并继续使用顶层 tabs/activePath）。 */
  version?: 3
  activeGroupId?: GroupId
  splitRatio?: number
  groups?: PersistedGroups
}

export const MAX_TABS = 24
export const MAX_RECENT_PATHS = 8
export const MIN_TREE_WIDTH = 140
export const MAX_TREE_WIDTH = 420
export const DEFAULT_TREE_WIDTH = 220

const STORAGE_PREFIX = 'pi-meme:file-workspace:'

export function clampTreeWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_TREE_WIDTH
  return Math.round(Math.min(MAX_TREE_WIDTH, Math.max(MIN_TREE_WIDTH, width)))
}

export function workspaceStorageKey(root: WorkspaceRef): string {
  if ('sessionId' in root) {
    return `${STORAGE_PREFIX}${JSON.stringify([root.hostId, root.sessionId])}`
  }
  return `${STORAGE_PREFIX}project:${JSON.stringify([root.hostId, root.projectId])}`
}

export function sessionStorageKey(hostId: string, sessionId: string): string {
  return `${STORAGE_PREFIX}${JSON.stringify([hostId, sessionId])}`
}

function getStorage(): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function sanitizeGroupTabs(raw: unknown, groupId: GroupId, allowSplit: boolean): PersistedGroupTab[] | null {
  if (!Array.isArray(raw)) return null
  const seenPaths = new Set<string>()
  const tabs: PersistedGroupTab[] = []
  for (let i = 0; i < raw.length && tabs.length < MAX_TABS; i += 1) {
    const item = raw[i]
    if (!item || typeof item !== 'object') continue
    const entry = item as Record<string, unknown>
    if (!isNonEmptyString(entry.path) || seenPaths.has(entry.path)) continue
    seenPaths.add(entry.path)
    const rawMode = entry.viewMode !== undefined ? entry.viewMode : entry.mode
    const viewMode: PersistedTabMode | undefined =
      rawMode === 'edit' || rawMode === 'preview'
        ? rawMode
        : rawMode === 'split'
          ? allowSplit
            ? 'split'
            : 'preview'
          : undefined
    tabs.push({
      path: entry.path,
      instanceId: isNonEmptyString(entry.instanceId) ? entry.instanceId : `restored-${groupId}-${i}-${entry.path}`,
      ...(viewMode ? { viewMode } : {}),
      scrollTop: isFiniteNonNegative(entry.scrollTop) ? entry.scrollTop : 0,
    })
  }
  return tabs
}

function sanitizeEditorGroup(raw: unknown, groupId: GroupId, allowSplit: boolean): PersistedEditorGroup | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const tabs = sanitizeGroupTabs(record.tabs, groupId, allowSplit)
  if (!tabs) return null
  const paths = new Set(tabs.map((tab) => tab.path))
  const activePath =
    isNonEmptyString(record.activePath) && paths.has(record.activePath) ? record.activePath : (tabs[0]?.path ?? '')
  return { tabs, activePath }
}

function sanitizePersistedGroups(raw: unknown): PersistedGroups | null {
  if (raw === undefined) return null
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const hasRight = record.right !== undefined
  const left = sanitizeEditorGroup(record.left, 'left', !hasRight)
  if (!left) return null
  const right = hasRight ? sanitizeEditorGroup(record.right, 'right', false) : undefined
  if (hasRight && !right) return null
  return { left, ...(right ? { right } : {}) }
}

function sanitizePersistedState(raw: unknown): PersistedWorkspaceState | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>

  const groups = sanitizePersistedGroups(record.groups)

  const seenTabs = new Set<string>()
  const tabs: PersistedTab[] = []
  if (Array.isArray(record.tabs)) {
    for (const item of record.tabs) {
      if (tabs.length >= MAX_TABS) break
      if (!item || typeof item !== 'object') continue
      const entry = item as Record<string, unknown>
      if (!isNonEmptyString(entry.path) || seenTabs.has(entry.path)) continue
      seenTabs.add(entry.path)
      tabs.push({
        path: entry.path,
        // 向后兼容旧数据：隐式预览槽已移除，所有旧 pinned: false 归一化为普通标签。
        pinned: true,
        mode: entry.mode === 'edit' || entry.mode === 'split' ? entry.mode : 'preview',
        scrollTop: isFiniteNonNegative(entry.scrollTop) ? entry.scrollTop : 0,
      })
    }
  }

  let legacyActivePath: string | undefined =
    typeof record.activePath === 'string' && (record.activePath === '' || seenTabs.has(record.activePath))
      ? record.activePath
      : undefined
  if (legacyActivePath === undefined) legacyActivePath = tabs[0]?.path ?? ''

  const recentPaths: string[] = []
  const seenRecent = new Set<string>()
  if (Array.isArray(record.recentPaths)) {
    for (const item of record.recentPaths) {
      if (recentPaths.length >= MAX_RECENT_PATHS) break
      if (!isNonEmptyString(item) || seenRecent.has(item)) continue
      seenRecent.add(item)
      recentPaths.push(item)
    }
  }

  const expanded: string[] = []
  const seenExpanded = new Set<string>()
  if (Array.isArray(record.expanded)) {
    for (const item of record.expanded) {
      if (!isNonEmptyString(item) || seenExpanded.has(item)) continue
      seenExpanded.add(item)
      expanded.push(item)
    }
  }

  const treeWidth = typeof record.treeWidth === 'number' ? clampTreeWidth(record.treeWidth) : DEFAULT_TREE_WIDTH
  const treeHidden = Boolean(record.treeHidden)

  if (groups) {
    const legacyModeByPath = new Map<string, PersistedTabMode>()
    if (!groups.right) {
      for (const tab of tabs) legacyModeByPath.set(tab.path, tab.mode)
    }
    const leftModeByPath = new Map<string, PersistedTab>()
    const combinedTabs: PersistedTab[] = []
    for (const group of [groups.left, groups.right].filter((g): g is PersistedEditorGroup => Boolean(g))) {
      for (const tab of group.tabs) {
        if (!groups.right && tab.viewMode === undefined && legacyModeByPath.get(tab.path) === 'split') {
          tab.viewMode = 'split'
        }
        if (!leftModeByPath.has(tab.path) && combinedTabs.length < MAX_TABS) {
          const item: PersistedTab = {
            path: tab.path,
            pinned: true,
            mode: tab.viewMode ?? 'preview',
            scrollTop: tab.scrollTop,
          }
          leftModeByPath.set(tab.path, item)
          combinedTabs.push(item)
        }
      }
    }
    const activeGroupId: GroupId = groups.right ? (record.activeGroupId === 'right' ? 'right' : 'left') : 'left'
    const activeGroup = activeGroupId === 'right' && groups.right ? groups.right : groups.left
    const mirroredTabs = combinedTabs.length
      ? combinedTabs
      : groups.left.tabs.map((tab) => ({
          path: tab.path,
          pinned: true,
          mode: (tab.viewMode ?? 'preview') as PersistedTabMode,
          scrollTop: tab.scrollTop,
        }))
    const knownPaths = new Set(mirroredTabs.map((tab) => tab.path))
    const activePath =
      activeGroup.activePath && knownPaths.has(activeGroup.activePath) ? activeGroup.activePath : legacyActivePath
    return {
      tabs: mirroredTabs,
      activePath,
      recentPaths,
      expanded,
      treeWidth,
      treeHidden,
      version: 3,
      activeGroupId,
      splitRatio: typeof record.splitRatio === 'number' ? clampSplitRatio(record.splitRatio) : DEFAULT_SPLIT_RATIO,
      groups,
    }
  }

  return {
    tabs,
    activePath: legacyActivePath,
    recentPaths,
    expanded,
    treeWidth,
    treeHidden,
  }
}

export function loadWorkspaceState(root: WorkspaceRef): PersistedWorkspaceState | null {
  const storage = getStorage()
  if (!storage) return null
  try {
    const raw = storage.getItem(workspaceStorageKey(root))
    if (!raw) return null
    return sanitizePersistedState(JSON.parse(raw))
  } catch {
    return null
  }
}

export function saveWorkspaceState(root: WorkspaceRef, state: PersistedWorkspaceState): void {
  const storage = getStorage()
  if (!storage) return
  try {
    storage.setItem(workspaceStorageKey(root), JSON.stringify(state))
  } catch {
    // Ignore storage quota or privacy mode errors.
  }
}

export function removeSessionWorkspaceState(hostId: string, sessionId: string): void {
  const storage = getStorage()
  if (!storage) return
  try {
    storage.removeItem(sessionStorageKey(hostId, sessionId))
  } catch {
    // Ignore storage errors.
  }
}

export function migrateSessionWorkspaceState(hostId: string, fromSessionId: string, toSessionId: string): void {
  if (fromSessionId === toSessionId) return
  const storage = getStorage()
  if (!storage) return
  try {
    const fromKey = sessionStorageKey(hostId, fromSessionId)
    const toKey = sessionStorageKey(hostId, toSessionId)
    const raw = storage.getItem(fromKey)
    if (raw !== null) {
      storage.setItem(toKey, raw)
      storage.removeItem(fromKey)
    }
  } catch {
    // Ignore storage errors.
  }
}
