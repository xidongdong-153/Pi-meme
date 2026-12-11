import type { SessionRef } from './app-host'

export const contextPartKinds = ['system', 'tools', 'skills', 'memory', 'files', 'results', 'chat'] as const
export type ContextPartKind = (typeof contextPartKinds)[number]
export type ContextPurpose = 'main' | 'summary' | 'cache_warm' | 'hint' | 'unknown'
export type ContextBodyState = 'memory' | 'archive' | 'off' | 'missing' | 'cut' | 'unread' | 'too-large' | 'pending'
export type ContextPiece = {
  role: 'system' | 'user' | 'assistant' | 'thinking' | 'call' | 'result' | 'tool' | 'image' | 'sealed' | ''
  name?: string
  text?: string
  src?: string
  size?: number
  characters?: number
}
export type ContextPromptItem = { id: string; name: string; tag?: string; n?: number; tokens: number }
export type ContextPromptPart = { kind: ContextPartKind; tokens: number; items: ContextPromptItem[] }
export type ContextPrompt = {
  tokens: number
  /** Original payload estimate before scaling the category and item counts. */
  payloadTokens?: number
  window?: number
  counted: boolean
  held?: boolean
  turns: number
  parts: ContextPromptPart[]
}
export type ContextTextItem = ContextPromptItem & { pieces: ContextPiece[] }
export type ContextUsage = { input: number; output: number; cacheRead: number; cacheWrite: number }

/** Internal observation only: no auth headers, credentials, or environment. Never persisted in Pi JSONL. */
export type ContextServiceTier = {
  selected: import('./pi').ServiceTier
  sent: 'omitted' | 'other' | ReportedServiceTier
  reported?: ReportedServiceTier
}
export type ReportedServiceTier = 'auto' | 'default' | 'priority' | 'fast' | 'flex' | 'scale' | 'ultrafast'

export type ContextRuntimeCapture = {
  id: string
  generation: number
  nativeSessionId: string
  time: string
  phase: 'payload' | 'complete' | 'failed' | 'aborted'
  /** Estimate anchored to a previous model response on this request's branch. */
  estimatedInputTokens?: number
  payloadRevision: number
  purpose: ContextPurpose
  api: string
  model: string
  window?: number
  inputLeafId?: string
  compactionId?: string
  resultEntryId?: string
  body?: string
  bodyState?: ContextBodyState
  usage?: ContextUsage
  cacheKnowledge: 'known' | 'unknown'
  reply?: ContextPiece[]
  replyCut?: boolean
  error?: string
  servedModel?: string
  serviceTier?: ContextServiceTier
}
export type ContextCapture = ContextRuntimeCapture & { prompt?: ContextPrompt }
export type ContextWindowAgent = { agentId: string; name: string }
export type ContextWindowTarget = SessionRef & { agentId?: string }
export type ContextRequest = {
  id: string
  agent?: ContextWindowAgent
  revision: number
  payloadRevision: number
  sequence: number
  time: string
  generation: number
  nativeSessionId: string
  purpose: ContextPurpose
  api: string
  model: string
  servedModel?: string
  serviceTier?: ContextServiceTier
  windowSource: 'catalog' | 'unknown'
  inputLeafId?: string
  compactionId?: string
  resultEntryId?: string
  phase: ContextRuntimeCapture['phase']
  done: boolean
  prompt?: ContextPrompt
  usage?: ContextUsage
  cacheKnowledge: 'known' | 'unknown'
  bodyState: ContextBodyState
  replyState: ContextBodyState
  replyCut?: boolean
  error?: string
  parserVersion: number
}
export type ContextRequestPage = {
  requests: ContextRequest[]
  total: number
  nextCursor?: string
  /** 主会话查询同时返回有主请求快照的子代理。旧 Host 不提供此字段。 */
  subagents?: ContextWindowAgent[]
}
export type ContextListQuery = { cursor?: string; limit?: number; includeAuxiliary?: boolean }
export type ContextItemQuery = {
  requestId: string
  payloadRevision?: number
  kind: ContextPartKind
  itemId?: string
  offset?: number
  limit?: number
}
export type ContextItemPage = {
  state: ContextBodyState
  from?: 'memory' | 'archive'
  kept: number
  items: ContextTextItem[]
  total: number
  nextOffset?: number
}
export type ContextReplyPage = {
  state: ContextBodyState
  from?: 'memory' | 'archive'
  pieces: ContextPiece[]
  cut?: boolean
}
export type ContextPieceQuery = {
  requestId: string
  payloadRevision?: number
  kind: ContextPartKind | 'reply'
  itemId?: string
  pieceIndex: number
  offset?: number
  limit?: number
}
export type ContextPiecePage = {
  state: ContextBodyState
  piece?: ContextPiece
  nextOffset?: number
  total: number
}
export type ContextImageQuery = Omit<ContextPieceQuery, 'offset' | 'limit'>
export type ContextWindowApi = {
  list: (target: ContextWindowTarget, query?: ContextListQuery) => Promise<ContextRequestPage>
  get: (target: ContextWindowTarget, requestId: string) => Promise<ContextRequest>
  item: (target: ContextWindowTarget, query: ContextItemQuery) => Promise<ContextItemPage>
  reply: (target: ContextWindowTarget, requestId: string) => Promise<ContextReplyPage>
  piece: (target: ContextWindowTarget, query: ContextPieceQuery) => Promise<ContextPiecePage>
  image: (target: ContextWindowTarget, query: ContextImageQuery) => Promise<{ state: ContextBodyState; src?: string }>
}

export const contextCaptureLimits = {
  bodyBytes: 32 * 1024 * 1024,
  retainedBytes: 64 * 1024 * 1024,
  retainedRequests: 10,
  archiveBytes: 1024 * 1024 * 1024,
  summaryBytes: 200 * 1024 * 1024,
  summaryRecordBytes: 256 * 1024,
  days: 30,
  textCharacters: 20_000,
} as const
