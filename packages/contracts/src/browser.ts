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
export type BrowserWorkspace = {
  tabs: BrowserTab[]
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
export type BrowserAgentTargetVisual = {
  x: number
  y: number
  rect?: BrowserRect
  from?: { x: number; y: number }
}
export type BrowserAgentVisualPhase = 'active' | 'thinking' | 'handoff'
export type BrowserAgentGesture = 'move' | 'click' | 'dblclick' | 'hover' | 'drag' | 'input' | 'scroll'
export type BrowserAgentActivity = {
  active: boolean
  phase?: BrowserAgentVisualPhase
  operation?: string
  label?: string
  target?: BrowserAgentTargetVisual
  gesture?: BrowserAgentGesture
  seq?: number
  taskTitle?: string
}
export type BrowserEvent =
  | { type: 'tab-closed'; owner: string; id: string }
  | { type: 'tab'; tab: BrowserTab }
  | { type: 'target-url'; tabId: string; url: string }
  | { type: 'find-result'; tabId: string; text: string; active: number; matches: number }
  | { type: 'browser-shortcut'; tabId: string; action: 'find' | 'address' | 'close-find' }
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
  | ({ type: 'agent-activity'; owner: string; tabId: string } & BrowserAgentActivity)
  | { type: 'agent-abort-task'; owner: string; tabId: string }
  | { type: 'agent-handoff'; owner: string; tabId: string; reason: string; actionHint?: string }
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
  | { type: 'agent-meta'; owner: string; taskTitle?: string; running?: boolean; reducedMotion?: boolean }
export interface BrowserPlatform {
  agent?: (owner: string, operation: string, args: unknown[], deadline?: number) => Promise<unknown>
  agentInteraction?: true
  snapshot: () => Promise<BrowserSnapshot>
  settings: (patch: Partial<BrowserSettings>) => Promise<BrowserSnapshot>
  permission: (value: BrowserPermission) => Promise<BrowserSnapshot>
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
  history: (id?: string) => Promise<BrowserSnapshot>
  suggest: (query: string) => Promise<BrowserSuggestion[]>
  searchQuery: (value?: string | { remove: string }) => Promise<BrowserSnapshot>
  navigationHistory: (id: string) => Promise<{ index: number; entries: BrowserNavigationEntry[] }>
  download: (id: string, action: 'cancel' | 'open' | 'reveal' | 'remove') => Promise<void>
  chooseDownloadDirectory: () => Promise<string | null>
  clear: (parts: Array<'history' | 'storage' | 'cache' | 'downloads'>) => Promise<void>
  openLink: (url: string, owner: string) => Promise<void>
  stopAgent?: (owner: string, tabId: string) => Promise<void>
  resolveHandOff?: (owner: string, tabId: string) => Promise<void>
  agentState?: (
    owner: string,
    tabId: string,
  ) => Promise<{
    activity: BrowserAgentActivity | null
    handoff: { reason: string; actionHint?: string } | null
  }>
  onEvent: (listener: (event: BrowserEvent) => void) => () => void
}
export type BrowserOverlayState = {
  kind: 'editor' | 'toolbar' | 'agent' | 'handoff'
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
  viewportHeight?: number
  theme: 'dark' | 'light'
  colors?: ThemeColors
  reducedMotion?: boolean
  agent?: BrowserAgentActivity
  handoff?: { reason: string; actionHint?: string }
  error?: string
}
export type BrowserOverlayAction =
  | { type: 'ready' | 'cancel' | 'exit' | 'submit' | 'screenshot' | 'discard' | 'open-chat' }
  | { type: 'agent-takeover' | 'agent-abort-task' | 'agent-handoff-resolve' }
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
