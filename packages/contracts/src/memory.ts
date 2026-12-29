import type { MutationOptions, SessionRef } from './app-host'
import type { PermissionPreset } from './permissions'
import type { TaskMode } from './plan'

export type MemoryScope = { kind: 'global' } | { kind: 'project'; projectId: string }
export type MemoryModel = { provider: string; id: string }
export type MemoryPreferences = {
  enabled: boolean
  autoLearn: boolean
  model: MemoryModel | null
}
export type MemoryConfig = MemoryPreferences & { revision: number }

export const defaultMemoryPreferences: Readonly<MemoryPreferences> = {
  enabled: false,
  autoLearn: true,
  model: null,
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function parseMemoryPreferences(value: unknown): MemoryPreferences {
  if (!record(value) || Object.keys(value).some((key) => !Object.hasOwn(defaultMemoryPreferences, key)))
    throw new Error('记忆偏好必须是包含有效字段的对象')
  const { enabled, autoLearn, model } = { ...defaultMemoryPreferences, ...value }
  if (typeof enabled !== 'boolean' || typeof autoLearn !== 'boolean') throw new Error('记忆开关必须是布尔值')
  if (
    model !== null &&
    (!record(model) ||
      Object.keys(model).some((key) => key !== 'provider' && key !== 'id') ||
      [model.provider, model.id].some(
        (id) => typeof id !== 'string' || !id.trim() || id.length > 256 || id.includes('\0'),
      ))
  )
    throw new Error('记忆提炼模型无效')
  return { enabled, autoLearn, model: model && { provider: model.provider, id: model.id } }
}

export type MemoryPreferencesAccess = {
  read: () => MemoryPreferences | undefined
  update: (expected: MemoryPreferences, next: MemoryPreferences) => Promise<void>
  onReload: (listener: () => Promise<void>) => () => void
}
export type MemorySource = {
  id: string
  session: SessionRef
  entryId: string
  revision: string
  excerpt: string
}
export type MemoryEntry = {
  id: string
  title: string
  content: string
  scope: MemoryScope
  origin: 'manual' | 'auto'
  locked: boolean
  revision: number
  sources: MemorySource[]
  createdAt: string
  updatedAt: string
}
export type MemoryEntryInput = Pick<MemoryEntry, 'title' | 'content' | 'scope'>
export type MemoryQuery = { query?: string; scope?: MemoryScope; cursor?: string; limit?: number }
export type MemoryPage = { entries: MemoryEntry[]; nextCursor?: string; revision: number }
export type MemoryJobState =
  'waiting' | 'extracting' | 'consolidating' | 'completed' | 'failed' | 'cancelled' | 'interrupted'
export type MemoryJob = {
  id: string
  session: SessionRef
  projectId: string
  state: MemoryJobState
  createdAt: string
  updatedAt: string
  error?: string
  tokens: number
  unknownUsage: boolean
}
export type MemoryStatus = {
  config: MemoryConfig
  revision: number
  epoch: number
  totalEntries: number
  jobs: MemoryJob[]
  error?: string
}
export type MemoryApi = {
  status: () => Promise<MemoryStatus>
  configure: (
    patch: Partial<Omit<MemoryConfig, 'revision'>>,
    revision: number,
    options: MutationOptions,
  ) => Promise<MemoryStatus>
  list: (query?: MemoryQuery) => Promise<MemoryPage>
  get: (id: string) => Promise<MemoryEntry>
  create: (input: MemoryEntryInput, epoch: number, options: MutationOptions) => Promise<MemoryEntry>
  update: (id: string, input: MemoryEntryInput, revision: number, options: MutationOptions) => Promise<MemoryEntry>
  remove: (id: string, revision: number, options: MutationOptions) => Promise<void>
  clear: (revision: number, options: MutationOptions) => Promise<MemoryStatus>
  stop: (jobId: string, options: MutationOptions) => Promise<void>
  retry: (jobId: string, options: MutationOptions) => Promise<void>
}
export type MemorySnapshotEntry = {
  id: string
  revision: number
}
export type MemorySnapshot = {
  enabled: boolean
  epoch: number
  entries: MemorySnapshotEntry[]
  content: string
}

export const memoryExtensionName = 'pi-meme-memory'
export const memoryAdmissionHook = {
  path: `<inline:${memoryExtensionName}>`,
  event: 'before_provider_request',
} as const
export const memoryAdmissionErrors = {
  changed: { ...memoryAdmissionHook, code: 'memory-changed', reason: '记忆已变更，请继续对话' },
  invalid: { ...memoryAdmissionHook, code: 'memory-snapshot-invalid', reason: '记忆请求快照已失效' },
} as const
export type MemoryAdmissionError = (typeof memoryAdmissionErrors)[keyof typeof memoryAdmissionErrors]

export type MemoryRuntimeRequest =
  { kind: 'snapshot' } | { kind: 'admit'; epoch: number; entries: MemorySnapshotEntry[]; hasMemory: boolean }
export type MemoryRuntimeResult = MemorySnapshot | { allowed: boolean }
export type MemoryRuntimeBridge = (request: MemoryRuntimeRequest, signal?: AbortSignal) => Promise<MemoryRuntimeResult>

/** Only Host-issued tickets authorize learning; copied or imported history is not a new source. */
export type MemoryTurnTicket = {
  id: string
  epoch: number
  learningEpoch: number
  sequence: number
  session: SessionRef
  projectId: string
  model: MemoryModel
  startedAt: string
}
export type MemoryTurnInput = {
  session: SessionRef
  projectId: string
  model: MemoryModel
  mode: TaskMode
  accessMode: PermissionPreset
  eligible: boolean
}
export type MemoryLearningSource = {
  source: MemorySource
  role: 'user' | 'assistant'
  text: string
}
export type MemoryModelResult = {
  text: string
  usage?: { input: number; output: number; cacheRead?: number; cacheWrite?: number; totalTokens?: number }
  cost?: number
}
export type MemoryUsageRecord = {
  attemptId: string
  purpose: 'memory.extract' | 'memory.consolidate'
  model: MemoryModel
  timestamp: string
  outcome: 'completed' | 'failed' | 'unknown'
  tokens?: number
  cost?: number
}
export type MemoryServiceOptions = {
  directory: string
  preferences: MemoryPreferencesAccess
  hostId: string
  complete: (input: {
    model: MemoryModel
    system: string
    prompt: string
    maxTokens: number
    signal: AbortSignal
  }) => Promise<MemoryModelResult>
  recordUsage: (record: MemoryUsageRecord) => Promise<void>
  validateProject: (projectId: string) => boolean | Promise<boolean>
  validateSources?: (sources: MemorySource[]) => boolean | Promise<boolean>
  onChanged: () => void
  onError: (cause: unknown) => void
  now?: () => number
  idleMs?: number
  /** null means busy; a timestamp is the latest activity/end, and 0 means unknown historical activity. */
  sessionIdleSince?: (session: SessionRef) => number | null | Promise<number | null>
}
