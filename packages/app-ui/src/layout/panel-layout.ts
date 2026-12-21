import type { UiPanel, UiTarget } from '@pi-meme/plugin-sdk/ui'
import type { AppSession } from '@pi-meme/contracts/app-host'
import type { Snapshot } from '@pi-meme/contracts/desktop'

export function historyPanelsAvailable(
  chat: Pick<Snapshot, 'messages' | 'sessionEntries' | 'totalMessages' | 'historyAvailability'>,
  detailsDeferred: boolean,
  sourceCount: number,
) {
  const hasHistory =
    (chat.totalMessages ?? 0) > 0 ||
    chat.messages.length > 0 ||
    Boolean(
      chat.sessionEntries?.entries.some((entry) =>
        ['message', 'custom_message', 'compaction', 'branch_summary'].includes(entry.type),
      ),
    )
  return {
    tree: Boolean(
      chat.historyAvailability?.tree || (hasHistory && (detailsDeferred || chat.sessionEntries?.entries.length)),
    ),
    sources: sourceCount > 0 || chat.historyAvailability?.sources === true,
  }
}

export function sessionUiTarget(hostId: string, session?: AppSession): UiTarget {
  return {
    hostId,
    project: session?.project,
    session: session ? { hostId: session.hostId, sessionId: session.sessionId } : undefined,
  }
}

export const chatTabId = 'chat'
export const toolsTabId = 'builtin:tools'
export const sideChatTabId = 'builtin:side-chat'
export const panelsRetiredEvent = 'pi-meme:panels-retired'
export type PanelsRetiredDetail = {
  hostId: string
  panels: Array<{ id: string; generation?: number }>
}

const retiredPanelIds = new Set(['builtin:session-tree'])

export function isPersistentPanelTab(id: string) {
  return id !== chatTabId && id !== sideChatTabId && !retiredPanelIds.has(id)
}

export function sanitizePanelLayout(layout: PanelLayoutState): PanelLayoutState {
  const tabs = layout.tabs.filter(isPersistentPanelTab)
  const active = tabs.includes(layout.active) ? layout.active : (tabs[0] ?? '')
  return { ...layout, tabs, active }
}

export type PanelLayoutState = {
  version: 2
  tabs: string[]
  active: string
  open: boolean
  width: number
  toolActive?: boolean
}

export function defaultPanelLayout(): PanelLayoutState {
  return { version: 2, tabs: [], active: '', open: false, width: 480 }
}

export function panelAvailable(panel: UiPanel, target: UiTarget) {
  return (
    panel.location === 'right' &&
    (panel.scope === 'app' || (panel.scope === 'project' ? Boolean(target.project) : Boolean(target.session)))
  )
}

export function panelStorageKey(hostId: string, session: string) {
  return `pi-meme:panels:v2:${JSON.stringify([hostId, session])}`
}

export function openPanel(layout: PanelLayoutState, id: string): PanelLayoutState {
  if (id === chatTabId) return layout
  const tabs = layout.tabs.includes(id)
    ? layout.tabs
    : layout.tabs.includes(toolsTabId) && layout.active === toolsTabId && id !== toolsTabId
      ? layout.tabs.map((tab) => (tab === toolsTabId ? id : tab))
      : [...layout.tabs, id]
  return { ...layout, tabs, active: id, open: true }
}

/**
 * Reorder a sortable tab by its visible index while preserving any hidden/unloaded
 * plugin tabs in their relative positions inside `layout.tabs`.
 */
export function reorderPanelTabs(
  layout: PanelLayoutState,
  sourceId: string,
  targetVisibleIndex: number,
  visibleTabIds: readonly string[],
): PanelLayoutState {
  if (sourceId === chatTabId) return layout
  const cleanVisible = visibleTabIds.filter((id) => id !== chatTabId)
  if (cleanVisible.length <= 1) return layout
  const fromVisibleIndex = cleanVisible.indexOf(sourceId)
  if (fromVisibleIndex < 0 || !layout.tabs.includes(sourceId)) return layout

  const clampedTarget = Math.max(0, Math.min(cleanVisible.length - 1, Math.trunc(targetVisibleIndex)))
  if (clampedTarget === fromVisibleIndex) return layout

  const remainingVisible = cleanVisible.filter((id) => id !== sourceId)
  const tabsWithoutSource = layout.tabs.filter((id) => id !== sourceId)

  let insertIndex: number
  if (clampedTarget >= remainingVisible.length) {
    const lastVisibleId = remainingVisible[remainingVisible.length - 1]
    const lastVisiblePos = lastVisibleId === undefined ? -1 : tabsWithoutSource.indexOf(lastVisibleId)
    insertIndex = lastVisiblePos >= 0 ? lastVisiblePos + 1 : tabsWithoutSource.length
  } else {
    const anchorId = remainingVisible[clampedTarget]
    const anchorPos = anchorId === undefined ? -1 : tabsWithoutSource.indexOf(anchorId)
    insertIndex = anchorPos >= 0 ? anchorPos : tabsWithoutSource.length
  }

  const nextTabs = [...tabsWithoutSource]
  nextTabs.splice(insertIndex, 0, sourceId)
  if (nextTabs.length === layout.tabs.length && nextTabs.every((id, index) => id === layout.tabs[index])) {
    return layout
  }
  return { ...layout, tabs: nextTabs }
}

export function closePanel(layout: PanelLayoutState, id: string): PanelLayoutState {
  const index = layout.tabs.indexOf(id)
  const tabs = layout.tabs.filter((tab) => tab !== id)
  if (!tabs.length) return { ...layout, tabs: [], active: '', open: false }
  return { ...layout, tabs, active: layout.active === id ? tabs[Math.min(index, tabs.length - 1)] : layout.active }
}

export function readPanelLayout(raw: string | null): PanelLayoutState {
  const initial = defaultPanelLayout()
  if (!raw) return initial
  try {
    const value = JSON.parse(raw) as Partial<PanelLayoutState>
    if (value.version !== 2) return initial
    let droppedRetiredTab = false
    if (Array.isArray(value.tabs)) {
      const migrated = value.tabs
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
        .map(migratePanelId)
      droppedRetiredTab = migrated.some((id) => retiredPanelIds.has(id))
      const tabs = [...new Set(migrated.filter(isPersistentPanelTab))].slice(0, 32)
      initial.tabs = tabs
    }
    initial.active =
      typeof value.active === 'string' && initial.tabs.includes(migratePanelId(value.active))
        ? migratePanelId(value.active)
        : (initial.tabs[0] ?? '')
    if (typeof value.toolActive === 'boolean') initial.toolActive = value.toolActive
    if (typeof value.open === 'boolean') initial.open = value.open
    if (droppedRetiredTab && initial.tabs.length === 0) {
      initial.open = false
      initial.toolActive = false
    }
    if (typeof value.width === 'number' && Number.isFinite(value.width))
      initial.width = Math.max(280, Math.min(1200, value.width))
    return initial
  } catch {
    return initial
  }
}

function migratePanelId(id: string) {
  if (['@pi-meme/file-directory:directory', '@pi-meme/file-directory:preview'].includes(id)) return 'builtin:files'
  if (id === '@pi-meme/terminal:terminal') return 'builtin:terminal'
  if (id === 'builtin:subagents') return 'builtin:swarm'
  return id
}
