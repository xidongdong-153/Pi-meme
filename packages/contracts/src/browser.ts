import type { BrowserProfileChange, BrowserProfiles } from './browser-profiles'
import type { ThemeColors } from './settings'

export type BrowserRect = { x: number; y: number; width: number; height: number }
export type BrowserImage = { type: 'image'; data: string; mimeType: string }
export type BrowserAnnotationMode = 'element' | 'region'
export type BrowserViewMode = 'unified' | 'split'
export type BrowserOverlayAnnotationItem = {
  id: string
  markerNumber: number
  tabId: string
  documentId: number
  url: string
  title: string
  kind: 'element' | 'region'
  tag?: string
  comment: string
  rect: BrowserRect
  isCurrentPage: boolean
  hasImage: boolean
}
export type BrowserAnnotation = {
  id: string
  tabId: string
  documentId: number
  url: string
  title: string
  capturedAt: string
  kind: 'element' | 'region'
  text: string
  frameSelectors?: string[]
  frameUrl?: string
  selector?: string
  tag?: string
  role?: string
  name?: string
  styles?: Record<string, string>
  rect: BrowserRect
  viewport: { width: number; height: number; scale: number; scrollX: number; scrollY: number }
  comment: string
  image?: BrowserImage
}
export type BrowserTab = {
  id: string
  owner: string
  url: string
  title: string
  documentId: number
  favicon?: string
  zoom?: number
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  error?: string
  keepAlive?: boolean
  pinned?: boolean
}
export type BrowserSettings = {
  links: 'internal' | 'external'
  localLinks: 'internal' | 'external'
  search: 'bing' | 'google' | 'duckduckgo'
  searchSuggestions: boolean
  fullUrl: boolean
  screenshots: 'element' | 'viewport' | 'none'
  restore: boolean
  downloadDirectory: string
  askDownload: boolean
}
export type BrowserPermission = { origin: string; permission: string; value: 'ask' | 'allow' | 'deny' }
export type BrowserHistory = {
  id: string
  url: string
  title: string
  visitedAt: string
  favicon?: string
  visitCount?: number
}
export type BrowserSearchQuery = { query: string; usedAt: string; count: number }
export type BrowserSuggestion = { text: string; description?: string }
export type BrowserNavigationEntry = { index: number; title: string; url: string }
export type BrowserDownload = {
  id: string
  url: string
  name: string
  path: string
  received: number
  total: number
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted'
  createdAt: string
}
export type BrowserBookmark = { url: string; title: string; folder?: string }
export type BrowserWorkspace = {
  tabs: BrowserTab[]
  bookmarks?: BrowserBookmark[]
  recentlyClosed?: BrowserBookmark[]
  selectedTabId?: string
  annotations: BrowserAnnotation[]
  editor?: BrowserAnnotation
}
export type BrowserAnnotationMetadata = Omit<BrowserAnnotation, 'image'> & { hasImage: boolean }
export type BrowserWorkspaceMetadata = {
  tabs: BrowserTab[]
  annotations: BrowserAnnotationMetadata[]
  editor?: BrowserAnnotationMetadata
}
export type BrowserSnapshot = {
  settings: BrowserSettings
  permissions: BrowserPermission[]
  history: BrowserHistory[]
  searchQueries?: BrowserSearchQuery[]
  downloads: BrowserDownload[]
}
type BrowserAgentIdentity = { executionId?: string; agentName?: string }
export type BrowserAgentActivity = BrowserAgentIdentity & { active: boolean; label?: string }
export type BrowserHandOff = BrowserAgentIdentity & { reason: string; actionHint?: string }
export type BrowserPageControl = BrowserAgentActivity | BrowserHandOff
export type BrowserEvent =
  | { type: 'tab-closed'; owner: string; id: string }
  | { type: 'tab'; tab: BrowserTab }
  | { type: 'target-url'; tabId: string; url: string }
  | { type: 'find-result'; tabId: string; text: string; active: number; matches: number }
  | { type: 'browser-shortcut'; tabId: string; action: 'find' | 'address' | 'close-find' }
  | { type: 'workbench-shortcut'; owner: string; tabId: string; action: 'new-tab' | 'restore-tab' | 'bookmark' }
  | { type: 'annotation-mode'; tabId: string; enabled: boolean; mode?: BrowserAnnotationMode }
  | { type: 'annotation'; owner: string; annotation: BrowserAnnotation }
  | { type: 'annotation-remove'; owner: string; id: string }
  | { type: 'editor'; owner: string; annotation?: BrowserAnnotation }
  | { type: 'open'; tab: BrowserTab }
  | { type: 'focus-chat'; owner: string }
  | { type: 'submit'; owner: string }
  | { type: 'discard'; owner: string }
  | { type: 'settings' }
  | { type: 'changed' }
  | ({ type: 'agent-activity'; owner: string; tabId: string; operation?: string } & BrowserAgentActivity)
  | ({ type: 'agent-handoff'; owner: string; tabId: string } & BrowserHandOff)
  | { type: 'agent-handoff-clear'; owner: string; tabId: string }
export type BrowserCommand =
  | { type: 'navigate'; url: string }
  | { type: 'go-to-index'; index: number }
  | { type: 'back' | 'forward' | 'reload' | 'stop' | 'external' | 'focus' }
  | { type: 'zoom'; value: number }
  | { type: 'find'; text: string; forward?: boolean; next?: boolean }
  | { type: 'annotate'; enabled: boolean; region?: boolean }
  | { type: 'view-mode'; mode: BrowserViewMode }
  | { type: 'markers'; annotations: BrowserAnnotation[] }
  | { type: 'restore-editor'; annotation: BrowserAnnotation }
  | { type: 'annotation-state' }
  | { type: 'screenshot' }
  | { type: 'keep-alive'; enabled: boolean }
export interface BrowserPlatform {
  agent?: (
    owner: string,
    operation: string,
    args: unknown[],
    deadline?: number,
    executionId?: string,
    agentName?: string,
  ) => Promise<unknown>
  endAgent?: (executionId: string, preserveTabs?: boolean) => Promise<void>
  agentInteraction?: true
  profiles: (change?: BrowserProfileChange) => Promise<BrowserProfiles>
  snapshot: (profileId?: string) => Promise<BrowserSnapshot>
  settings: (patch: Partial<BrowserSettings>, profileId?: string) => Promise<BrowserSnapshot>
  permission: (value: BrowserPermission, profileId?: string) => Promise<BrowserSnapshot>
  workspace: (owner: string) => Promise<BrowserWorkspace>
  saveWorkspace: (owner: string, value: BrowserWorkspace) => Promise<void>
  rebind: (from: string, to: string) => Promise<void>
  create: (owner: string, id: string, url?: string) => Promise<BrowserTab>
  close: (id: string) => Promise<void>
  present: (
    id: string,
    bounds: BrowserRect | null,
    theme?: 'dark' | 'light',
    colors?: ThemeColors,
    capturePreview?: boolean,
  ) => Promise<string | null>
  preview: (id: string) => Promise<string | null>
  command: (id: string, command: BrowserCommand) => Promise<void>
  history: (id?: string, profileId?: string) => Promise<BrowserSnapshot>
  suggest: (query: string, profileId?: string) => Promise<BrowserSuggestion[]>
  searchQuery: (value?: string | { remove: string }, profileId?: string) => Promise<BrowserSnapshot>
  navigationHistory: (id: string) => Promise<{ index: number; entries: BrowserNavigationEntry[] }>
  download: (id: string, action: 'cancel' | 'open' | 'reveal' | 'remove', profileId?: string) => Promise<void>
  chooseDownloadDirectory: () => Promise<string | null>
  clear: (parts: Array<'history' | 'storage' | 'cache' | 'downloads'>, profileId?: string) => Promise<void>
  openLink: (url: string, owner: string) => Promise<void>
  takeOver?: (owner: string, tabId: string, executionId?: string) => Promise<void>
  stopAgent?: (owner: string, tabId: string, executionId?: string) => Promise<void>
  resolveHandOff?: (owner: string, tabId: string, executionId?: string) => Promise<void>
  agentState?: (
    owner: string,
    tabId: string,
  ) => Promise<{
    activity: BrowserAgentActivity | null
    handoff: BrowserHandOff | null
  }>
  onEvent: (listener: (event: BrowserEvent) => void) => () => void
}
export type BrowserOverlayState = {
  kind: 'editor' | 'toolbar'
  tabId: string
  owner: string
  annotation?: BrowserAnnotation
  markerNumber?: number
  items: BrowserOverlayAnnotationItem[]
  mode: BrowserAnnotationMode
  viewMode: BrowserViewMode
  screenshot: BrowserSettings['screenshots']
  count: number
  enabled: boolean
  hidden: boolean
  original: boolean
  editing: boolean
  expanded: boolean
  toolbarOffset: { x: number; y: number }
  viewportWidth?: number
  theme: 'dark' | 'light'
  colors?: ThemeColors
  error?: string
}
export type BrowserOverlayAction =
  | { type: 'ready' | 'cancel' | 'exit' | 'submit' | 'screenshot' | 'discard' | 'open-chat' }
  | { type: 'mode'; mode: BrowserAnnotationMode }
  | { type: 'comment'; text: string }
  | { type: 'include'; screenshot: BrowserSettings['screenshots'] }
  | { type: 'add' }
  | { type: 'expand'; expanded: boolean }
  | { type: 'resize-editor'; height: number }
  | { type: 'remove'; id?: string }
  | { type: 'focus-marker'; id: string }
  | { type: 'move-toolbar'; x: number; y: number }
  | { type: 'resize-toolbar'; width: number; height: number }
  | { type: 'toolbar-menu'; open: boolean }
  | { type: 'hide'; hidden: boolean }
  | { type: 'original'; pressed: boolean }
export interface BrowserOverlayPlatform {
  state: () => Promise<BrowserOverlayState>
  action: (action: BrowserOverlayAction) => Promise<void>
  onState: (listener: (state: BrowserOverlayState) => void) => () => void
}
