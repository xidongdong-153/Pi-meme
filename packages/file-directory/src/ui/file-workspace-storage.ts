import type { WorkspaceRef } from '@pi-meme/contracts/app-host'

export type PersistedTabMode = 'preview' | 'edit' | 'split'

export type PersistedTab = {
  path: string
  pinned: boolean
  mode: PersistedTabMode
  scrollTop: number
}

export type PersistedWorkspaceState = {
  tabs: PersistedTab[]
  activePath: string
  previewPath?: string
  recentPaths: string[]
  expanded: string[]
  treeWidth: number
  treeHidden: boolean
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

function sanitizePersistedState(raw: unknown): PersistedWorkspaceState | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>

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
        pinned: Boolean(entry.pinned),
        mode: entry.mode === 'edit' || entry.mode === 'split' ? entry.mode : 'preview',
        scrollTop:
          typeof entry.scrollTop === 'number' && Number.isFinite(entry.scrollTop) && entry.scrollTop >= 0
            ? entry.scrollTop
            : 0,
      })
    }
  }

  const activePath =
    typeof record.activePath === 'string' && seenTabs.has(record.activePath) ? record.activePath : (tabs[0]?.path ?? '')

  const previewPath =
    isNonEmptyString(record.previewPath) &&
    seenTabs.has(record.previewPath) &&
    !tabs.find((tab) => tab.path === record.previewPath)?.pinned
      ? record.previewPath
      : undefined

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

  return {
    tabs,
    activePath,
    previewPath,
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
