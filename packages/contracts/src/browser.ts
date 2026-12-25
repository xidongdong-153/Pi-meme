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
export const defaultBrowserProfileId = 'default'
export const defaultBrowserProfilePartition = 'persist:pi-meme-browser-v1'
export function browserProfilePartition(profileId: string): string {
  return profileId === defaultBrowserProfileId
    ? defaultBrowserProfilePartition
    : `persist:pi-meme-browser-profile-${profileId}`
}
export const browserSupportedPermissions = [
  'media',
  'geolocation',
  'clipboard-read',
  'notifications',
  'fullscreen',
] as const
export type BrowserSupportedPermission = (typeof browserSupportedPermissions)[number]
export type BrowserProfile = {
  id: string
  name: string
  color?: string
  partition: string
  createdAt: string
}
export type BrowserBookmark = {
  id: string
  title: string
  url: string
  favicon?: string
  folder?: string
  pinned?: boolean
  createdAt: string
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
  openedBy?: 'user' | 'agent'
  originTabId?: string
  profileId?: string
  audible?: boolean
  muted?: boolean
}
export type BrowserTabAgentPhase = 'idle' | 'active' | 'thinking' | 'handoff' | 'user-takeover'
export type BrowserTabAgentState = {
  phase: BrowserTabAgentPhase
  label?: string
  reason?: string
  actionHint?: string
  resumeHint?: string
  handoffId?: string
  seq: number
}
export type BrowserWorkspaceSummaryItem = {
  tabId: string
  title: string
  url: string
  openedBy: 'user' | 'agent'
  ownership: BrowserTabAgentPhase
  active: boolean
  originTabId?: string
}
export type BrowserCleanupResult = {
  closedTabIds: string[]
  keptTabIds: string[]
  workspaceSummary: BrowserWorkspaceSummaryItem[]
}
export type BrowserClearOriginPart =
  'cookies' | 'localstorage' | 'indexdb' | 'cachestorage' | 'serviceworkers' | 'filesystem'
export type BrowserOriginSummary = {
  origin: string
  hasCookies: boolean
  cookieCount: number
  hasHistory: boolean
  hasPermissions: boolean
  activeTabCount: number
  hasWildcardParentCookie: boolean
}
export type BrowserHandoffState = {
  handoffId?: string
  reason: string
  actionHint?: string
  resumeHint?: string
  source?: 'handoff' | 'takeover'
}
export type BrowserTakeoverState = {
  handoffId: string
  startedAt: number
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
export type BrowserProfileBucket = {
  permissions: BrowserPermission[]
  history: BrowserHistory[]
  searchQueries: BrowserSearchQuery[]
  downloads: BrowserDownload[]
  bookmarks: BrowserBookmark[]
}
export type BrowserSnapshot = {
  settings: BrowserSettings
  profiles: BrowserProfile[]
  activeProfileId: string
  bookmarks: BrowserBookmark[]
  permissions: BrowserPermission[]
  history: BrowserHistory[]
  searchQueries?: BrowserSearchQuery[]
  downloads: BrowserDownload[]
  profileData?: Record<string, BrowserProfileBucket>
}
export type BrowserAgentTargetVisual = {
  x: number
  y: number
  rect?: BrowserRect
  from?: { x: number; y: number }
}
export type BrowserAgentVisualPhase = 'active' | 'thinking' | 'handoff' | 'user-takeover'
export type BrowserAgentGesture = 'move' | 'click' | 'dblclick' | 'hover' | 'drag' | 'input' | 'scroll'
export type BrowserAgentActivity = {
  active: boolean
  phase?: BrowserAgentVisualPhase
  operation?: string
  label?: string
  reason?: string
  actionHint?: string
  resumeHint?: string
  handoffId?: string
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
  | {
      type: 'quote-to-chat'
      owner: string
      tabId: string
      text: string
      title: string
      url: string
    }
  | ({ type: 'agent-activity'; owner: string; tabId: string } & BrowserAgentActivity)
  | { type: 'agent-abort-task'; owner: string; tabId: string }
  | {
      type: 'agent-handoff'
      owner: string
      tabId: string
      reason: string
      actionHint?: string
      resumeHint?: string
      handoffId?: string
      seq?: number
    }
  | { type: 'agent-handoff-clear'; owner: string; tabId: string; handoffId?: string; seq?: number }
  | { type: 'agent-takeover'; owner: string; tabId: string; handoffId: string; seq: number }
  | {
      type: 'agent-handoff-resume'
      owner: string
      handoffId: string
      tabId: string
      activeTabId: string
      url: string
      title: string
      resumeHint?: string
      source: 'handoff' | 'takeover'
      seq: number
    }
export type BrowserCommand =
  | { type: 'navigate'; url: string }
  | { type: 'go-to-index'; index: number }
  | { type: 'back' | 'forward' | 'reload' | 'stop' | 'external' | 'focus' }
  | { type: 'zoom'; value: number }
  | { type: 'find'; text: string; forward?: boolean; next?: boolean; matchCase?: boolean }
  | { type: 'find-open' }
  | { type: 'annotate'; enabled: boolean; region?: boolean }
  | { type: 'view-mode'; mode: BrowserViewMode }
  | { type: 'markers'; annotations: BrowserAnnotation[] }
  | { type: 'restore-editor'; annotation: BrowserAnnotation }
  | { type: 'annotation-state' }
  | { type: 'screenshot' }
  | { type: 'keep-alive'; enabled: boolean }
  | { type: 'mute'; muted: boolean }
  | { type: 'devtools'; x?: number; y?: number }
  | { type: 'agent-meta'; owner: string; taskTitle?: string; running?: boolean; reducedMotion?: boolean }
export type BrowserPasswordSummary = {
  id: string
  origin: string
  username: string
  updatedAt: string
  lastUsedAt?: string
}
export type BrowserPasswordPromptState = {
  promptId: string
  origin: string
  username: string
  mode: 'save' | 'update'
}
export type BrowserPasswordAutofillState = {
  requestId: string
  origin: string
  rect: BrowserRect
  candidates: BrowserPasswordSummary[]
}
export interface BrowserPlatform {
  agent?: (owner: string, operation: string, args: unknown[], deadline?: number) => Promise<unknown>
  agentInteraction?: true
  snapshot: () => Promise<BrowserSnapshot>
  settings: (patch: Partial<BrowserSettings>) => Promise<BrowserSnapshot>
  permission: (value: BrowserPermission, profileId?: string) => Promise<BrowserSnapshot>
  profileCreate?: (input: { name: string; color?: string }) => Promise<BrowserSnapshot>
  profileUpdate?: (id: string, patch: { name?: string; color?: string }) => Promise<BrowserSnapshot>
  profileSelect?: (id: string) => Promise<BrowserSnapshot>
  profileDelete?: (id: string) => Promise<BrowserSnapshot>
  bookmarkSave?: (
    input: { id?: string; title: string; url: string; favicon?: string; folder?: string; pinned?: boolean },
    profileId?: string,
  ) => Promise<BrowserSnapshot>
  bookmarkRemove?: (id: string, profileId?: string) => Promise<BrowserSnapshot>
  profileData?: (profileId?: string) => Promise<BrowserProfileBucket & { profileId: string }>
  workspace: (owner: string) => Promise<BrowserWorkspace>
  saveWorkspace: (owner: string, value: BrowserWorkspace) => Promise<void>
  rebind: (from: string, to: string) => Promise<void>
  create: (owner: string, id: string, url?: string, profileId?: string) => Promise<BrowserTab>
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
  download: (id: string, action: 'cancel' | 'open' | 'reveal' | 'remove') => Promise<void>
  chooseDownloadDirectory: () => Promise<string | null>
  clear: (parts: Array<'history' | 'storage' | 'cache' | 'downloads'>, profileId?: string) => Promise<void>
  listOrigins?: (profileId?: string) => Promise<BrowserOriginSummary[]>
  clearOrigin?: (origin: string, parts?: BrowserClearOriginPart[], profileId?: string) => Promise<void>
  cleanupAgentTabs?: (owner: string, keepTabIds?: string[]) => Promise<BrowserCleanupResult>
  openLink: (url: string, owner: string) => Promise<void>
  stopAgent?: (owner: string, tabId: string) => Promise<void>
  resolveHandOff?: (owner: string, tabId: string, handoffId?: string, resumeControl?: boolean) => Promise<void>
  agentMeta?: (owner: string, meta: { taskTitle?: string; running?: boolean; reducedMotion?: boolean }) => Promise<void>
  agentState?: (
    owner: string,
    tabId: string,
  ) => Promise<{
    activity: BrowserAgentActivity | null
    handoff: BrowserHandoffState | null
    takeover?: BrowserTakeoverState | null
    seq?: number
  }>
  passwordStatus?: () => Promise<{ available: boolean }>
  passwordList?: (profileId?: string) => Promise<{ entries: BrowserPasswordSummary[]; ignoredOrigins: string[] }>
  passwordReveal?: (id: string, profileId?: string) => Promise<{ password: string }>
  passwordDelete?: (id: string, profileId?: string) => Promise<void>
  passwordRemoveIgnored?: (origin: string, profileId?: string) => Promise<void>
  onEvent: (listener: (event: BrowserEvent) => void) => () => void
}
export type BrowserFindState = {
  open: boolean
  text: string
  active: number
  matches: number
  matchCase: boolean
  focusSeq: number
  searching?: boolean
}
export type BrowserOverlayState = {
  kind: 'editor' | 'toolbar' | 'agent' | 'handoff' | 'password-prompt' | 'password-autofill' | 'find'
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
  handoff?: BrowserHandoffState
  takeover?: BrowserTakeoverState
  passwordPrompt?: BrowserPasswordPromptState
  passwordAutofill?: BrowserPasswordAutofillState
  find?: BrowserFindState
  error?: string
}
export type BrowserOverlayAction =
  | { type: 'ready' | 'cancel' | 'exit' | 'submit' | 'screenshot' | 'discard' | 'open-chat' }
  | {
      type:
        | 'agent-takeover'
        | 'agent-abort-task'
        | 'agent-handoff-resolve'
        | 'agent-handoff-dismiss'
        | 'agent-takeover-resume'
        | 'agent-takeover-keep'
    }
  | { type: 'password-prompt-save'; promptId?: string }
  | { type: 'password-prompt-dismiss'; promptId?: string }
  | { type: 'password-prompt-never'; promptId?: string }
  | { type: 'password-autofill-select'; requestId: string; id: string }
  | { type: 'password-autofill-dismiss'; requestId?: string }
  | { type: 'find-query'; text: string; matchCase?: boolean }
  | { type: 'find-step'; forward: boolean }
  | { type: 'find-close' }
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
