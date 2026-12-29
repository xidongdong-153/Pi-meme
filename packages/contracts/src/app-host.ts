import type { ImageGenerationApi } from './image-generation'
import type { ModelsReadonlyApi } from './model-config'
import type { SchedulesApi } from './schedules'
import type { ServiceActivity, ServiceActivityList, ServiceActivityLogs } from './service-activity'
import type { Goal, GoalControl, GoalEdit, GoalInput, GoalResumeControl, GoalStartResult } from './goal'
import type {
  NetworkAccessRule,
  PermissionPreset,
  PermissionPresetSource,
  PermissionRule,
  PermissionRulesDocument,
  ProjectPermissionOverrideRecord,
  SandboxCapability,
  SessionExecutionPolicy,
} from './permissions'
import type { PiPermissionApprovalResponse } from './permission-approval'
import type { AgentSummary } from './collaboration'
import type { SwarmApi, SwarmChange } from './swarm'
import type { GitEnvironment, GitSnapshot, GitFileChange, Snapshot, WorkspaceDeletionResult } from './desktop'
import type { GitReviewQuery, GitReviewSnapshot, GitReviewFileContent, GitReviewOptions } from './git-review'
import type { PiImage, ServiceTier, SessionImageRef, SessionThinkingLevel } from './pi'
import type { MessageOptions, PlanDocument, TaskMode } from './plan'
import type { SessionActivityPhase, SessionHistoryData } from './sessions'
import type { SkillReference } from './skills'
import type { UiMessage, UiMessagePage, UiMessagePageInput } from './session-messages'

export type ProjectRef = { hostId: string; projectId: string }
export type SessionRef = { hostId: string; sessionId: string }
export type WorkspaceRef = ProjectRef | SessionRef
export type AppProject = ProjectRef & { cwd: string; name: string; unavailable?: boolean; pinned?: boolean }
export type ProjectDeletionPreview = { revision: string; sessionCount: number; warnings: string[] }
export type AppModel = { provider: string; id: string; name?: string; reasoning?: boolean }

/** 模型目录的能力字段只供选择和展示，会话配置只传模型标识和显示信息。 */
export function projectConfigurationModel({ provider, id, name, reasoning }: AppModel): AppModel {
  return { provider, id, name, reasoning }
}

export type AppImage = { type: 'image'; data: string; mimeType: string }
export type InteractionAnswer =
  | { value: string }
  | { confirmed: boolean }
  | { cancelled: true }
  | { answers: Array<{ id: string; value: string | null }> }
  | PiPermissionApprovalResponse
export type SessionConfiguration = {
  agentPlugins?: string[]
  model?: AppModel
  thinkingLevel?: SessionThinkingLevel
  serviceTier?: ServiceTier
  accessMode?: PermissionPreset
  mode?: TaskMode
}
export const sessionConfigurationKeys: readonly (keyof SessionConfiguration)[] = [
  'agentPlugins',
  'model',
  'thinkingLevel',
  'serviceTier',
  'accessMode',
  'mode',
]

/** 已存储的会话或任务配置只恢复当前支持的字段。 */
export function projectSessionConfiguration<T extends SessionConfiguration>(
  configuration: T,
): Pick<T, keyof SessionConfiguration> {
  return Object.fromEntries(
    sessionConfigurationKeys.filter((key) => Object.hasOwn(configuration, key)).map((key) => [key, configuration[key]]),
  ) as Pick<T, keyof SessionConfiguration>
}

export type AppSession = SessionRef & {
  project?: ProjectRef
  cwd: string
  createdAt: string
  name?: string
  sessionFile?: string
  configuration: SessionConfiguration
  status: 'idle' | 'running' | 'interrupted'
  phase?: SessionActivityPhase
  temporary?: boolean
  ownerClientId?: string
  pinned?: boolean
  sessionRuleCount?: number
  presetSource?: PermissionPresetSource
}
export type MutationOptions = { idempotencyKey: string }
export type SubmissionInput = MessageOptions & {
  delivery: 'start' | 'queue' | 'steer'
  text: string
  images?: AppImage[]
  skills?: SkillReference[]
}
export type SubmissionReceipt = {
  operationId: string
  submissionId: string
  session: SessionRef
  delivery: SubmissionInput['delivery']
  status: 'accepted' | 'queued' | 'running' | 'completed' | 'failed' | 'interrupted' | 'cancelled'
  runId?: string
  error?: string
  dispatchStartedAt?: string
  outcomeUncertain?: boolean
}
export type FileEntry = { name: string; relativePath: string; kind: 'file' | 'directory'; size: number }
export type FileContent = { relativePath: string; content: string }
export const maxImagePreviewBytes = 8 * 1024 * 1024
export type FilePreview =
  | (FileContent & { kind: 'text'; revision: string })
  | { kind: 'image'; relativePath: string; dataUrl: string; size: number }
  | { kind: 'unsupported'; relativePath: string; reason: 'binary' | 'too-large' | 'encoding' }
export type FileSearchResult = { entries: FileEntry[]; nextCursor?: string }
export type FileWriteInput = FileContent & { revision: string }
export type FileOperation = 'preview' | 'search' | 'write' | 'create' | 'rename' | 'delete' | 'watch'
export type FileChangeEvent = {
  root: WorkspaceRef
  cwd: string
  paths: string[]
  overflow?: boolean
}
export type FileCreateInput = { relativePath: string; kind: 'file' | 'directory'; content?: string }
export type FileCreateResult = { relativePath: string; kind: 'file' | 'directory'; revision?: string }
export type FileRenameInput = { fromPath: string; toPath: string }
export type FileRenameResult = { fromPath: string; toPath: string }
export type FileDeleteInput = { relativePath: string; recursive?: boolean }
export type FileDeleteResult = { relativePath: string }
export type TerminalRef = { hostId: string; terminalId: string }
export type TerminalSnapshot = TerminalRef & {
  cwd: string
  cols: number
  rows: number
  output: string
  outputSequence: number
  exited: boolean
  exitCode?: number
}
export type AppHostCapabilities = {
  hostId: string
  features: Array<
    | 'projects'
    | 'project-management'
    | 'sessions'
    | 'session-management'
    | 'session-attention'
    | 'messages'
    | 'files'
    | 'terminal'
    | 'terminal-list'
    | 'system-tools'
    | 'browser-interaction'
    | 'browser-ownership'
    | 'browser-handoff-resume'
    | 'browser-batch-extended'
    | 'browser-run'
    | 'browser-profiles'
    | 'browser-daily-chrome'
    | 'git'
    | 'git-availability'
    | 'git-branch-switch-in-place'
    | 'interaction'
    | 'agents'
    | 'swarm'
    | 'swarm-task-retry'
    | 'plans'
    | 'goals'
    | 'activities'
    | 'schedules'
    | 'visualize'
    | 'visualize-runtime'
    | 'image-generation'
    | 'models'
    | 'context-window'
    | 'memory'
    | 'permission-approval'
    | 'permission-rules'
  >
  fileOperations?: FileOperation[]
}
export type EventCursor = { journalEpoch: string; seq: number }
export type HostControlEvent = EventCursor & {
  stream?: 'live'
  eventId: string
  hostId: string
  timestamp: string
  projectId?: string
  sessionId?: string
  type:
    | 'session'
    | 'submission'
    | 'runtime'
    | 'terminal'
    | 'activity'
    | 'schedule'
    | 'context-window'
    | 'memory'
    | 'swarm'
    | 'files'
    | 'resync'
  value:
    | AppSession
    | SubmissionReceipt
    | Snapshot['connection']
    | { terminalId: string; data?: string; outputSequence?: number; exitCode?: number }
    | { reason: string }
    | Snapshot['messages'][number]
    | SwarmChange
    | FileChangeEvent
    | Record<string, unknown>
}
export type EventFilter = { projectId?: string; sessionId?: string; terminalId?: string }
export type EventPage = { events: HostControlEvent[]; cursor: EventCursor; resyncRequired: boolean }
export type EventSubscription = EventFilter & { after?: EventCursor }
export type HostApi = {
  visualizations?: {
    list: (session: SessionRef) => Promise<Omit<import('./visualize').VisualizationDocument, 'html'>[]>
    get: (
      session: SessionRef,
      reference: import('./visualize').VisualizationRef,
    ) => Promise<import('./visualize').VisualizationDocument>
  }
  imageGeneration?: ImageGenerationApi
  models?: ModelsReadonlyApi
  contextWindow?: import('./context-window').ContextWindowApi
  memory?: import('./memory').MemoryApi
  swarm?: SwarmApi
  schedules: SchedulesApi
  permissions?: {
    rules: () => Promise<PermissionRulesDocument>
    addRule: (
      rule: PermissionRule,
      expectedRevision: number | undefined,
      options: MutationOptions,
    ) => Promise<PermissionRulesDocument>
    removeRule: (
      id: string,
      expectedRevision: number | undefined,
      options: MutationOptions,
    ) => Promise<PermissionRulesDocument>
    addNetworkRule: (
      rule: NetworkAccessRule,
      expectedRevision: number | undefined,
      options: MutationOptions,
    ) => Promise<PermissionRulesDocument>
    removeNetworkRule: (
      id: string,
      expectedRevision: number | undefined,
      options: MutationOptions,
    ) => Promise<PermissionRulesDocument>
    projectOverrides: () => Promise<ProjectPermissionOverrideRecord[]>
    setProjectOverride: (
      cwd: string,
      preset: PermissionPreset | 'inherit',
      expectedRevision: string | undefined,
      options: MutationOptions,
    ) => Promise<ProjectPermissionOverrideRecord[]>
    sandboxCapability: () => Promise<SandboxCapability>
  }
  capabilities: () => Promise<AppHostCapabilities>
  plugins: {
    getDefaultAgentPlugins: () => Promise<string[]>
    setDefaultAgentPlugins: (ids: string[], options: MutationOptions) => Promise<string[]>
  }
  projects: {
    list: () => Promise<AppProject[]>
    register: (input: { cwd: string; name?: string }, options: MutationOptions) => Promise<AppProject>
    create: (input: { cwd: string; name?: string }, options: MutationOptions) => Promise<AppProject>
    get: (ref: ProjectRef) => Promise<AppProject>
    rename: (ref: ProjectRef, name: string, options: MutationOptions) => Promise<AppProject>
    setPinned: (ref: ProjectRef, pinned: boolean, options: MutationOptions) => Promise<AppProject>
    deletePreview: (ref: ProjectRef) => Promise<ProjectDeletionPreview>
    delete: (ref: ProjectRef, input: { revision: string }, options: MutationOptions) => Promise<WorkspaceDeletionResult>
  }
  sessions: {
    create: (
      input: { project?: ProjectRef; configuration?: SessionConfiguration; name?: string },
      options: MutationOptions,
    ) => Promise<AppSession>
    list: (input?: { project?: ProjectRef }) => Promise<AppSession[]>
    get: (ref: SessionRef) => Promise<AppSession>
    attention: (ref: SessionRef) => Promise<import('./sessions').SessionAttention>
    markRead: (
      ref: SessionRef,
      observed: import('./sessions').SessionReadObservation,
      options: MutationOptions,
    ) => Promise<import('./sessions').SessionAttention>
    markUnread: (ref: SessionRef, options: MutationOptions) => Promise<import('./sessions').SessionAttention>
    snapshot: (ref: SessionRef) => Promise<Snapshot & { controlCursor: EventCursor }>
    history: (
      ref: SessionRef,
      input?: { offset?: number; limit?: number },
    ) => Promise<SessionHistoryData & { totalMessages: number; nextOffset?: number }>
    messages: (ref: SessionRef, input?: UiMessagePageInput) => Promise<UiMessagePage>
    message: (ref: SessionRef, input: { entryId: string }) => Promise<UiMessage>
    image: (ref: SessionRef, image: SessionImageRef, size?: 'thumbnail') => Promise<PiImage>
    rename: (ref: SessionRef, name: string, options: MutationOptions) => Promise<AppSession>
    setPinned: (ref: SessionRef, pinned: boolean, options: MutationOptions) => Promise<AppSession>
    delete: (ref: SessionRef, options: MutationOptions) => Promise<WorkspaceDeletionResult>
    configure: (ref: SessionRef, configuration: SessionConfiguration, options: MutationOptions) => Promise<AppSession>
    resetPermissionPreset: (ref: SessionRef, options: MutationOptions) => Promise<SessionExecutionPolicy>
    clearSessionPermissionRules: (
      ref: SessionRef,
      options: MutationOptions,
    ) => Promise<{ sessionRuleCount: number; revision: number }>
    submit: (ref: SessionRef, input: SubmissionInput, options: MutationOptions) => Promise<SubmissionReceipt>
    stop: (ref: SessionRef, options: MutationOptions) => Promise<void>
    stopTask: (ref: SessionRef, options: MutationOptions) => Promise<void>
    continueTask: (
      ref: SessionRef,
      configuration: import('./plan').MessageConfiguration | undefined,
      options: MutationOptions,
    ) => Promise<void>
    pause: (ref: SessionRef, options: MutationOptions) => Promise<void>
    resume: (ref: SessionRef, options: MutationOptions) => Promise<void>
    receipt: (operationId: string) => Promise<SubmissionReceipt>
    submissions: (ref: SessionRef) => Promise<SubmissionReceipt[]>
    cancelSubmission: (operationId: string, options: MutationOptions) => Promise<void>
  }
  events: {
    read: (input?: EventSubscription) => Promise<EventPage>
    subscribe: (input: EventSubscription, listener: (event: HostControlEvent) => void) => Promise<() => void>
  }
  files: {
    list: (root: WorkspaceRef, relativePath?: string) => Promise<FileEntry[]>
    read: (root: WorkspaceRef, relativePath: string) => Promise<FileContent>
    preview: (root: WorkspaceRef, relativePath: string, size?: 'thumbnail') => Promise<FilePreview>
    search: (root: WorkspaceRef, input: { query: string; cursor?: string }) => Promise<FileSearchResult>
    write: (root: WorkspaceRef, input: FileWriteInput, options: MutationOptions) => Promise<{ revision: string }>
    create: (root: WorkspaceRef, input: FileCreateInput, options: MutationOptions) => Promise<FileCreateResult>
    rename: (root: WorkspaceRef, input: FileRenameInput, options: MutationOptions) => Promise<FileRenameResult>
    delete: (root: WorkspaceRef, input: FileDeleteInput, options: MutationOptions) => Promise<FileDeleteResult>
    watch: (root: WorkspaceRef) => Promise<{ watchId: string }>
    unwatch: (watchId: string) => Promise<void>
  }
  terminal: {
    list?: (root?: WorkspaceRef) => Promise<Array<TerminalSnapshot & { root: WorkspaceRef }>>
    open: (
      root: WorkspaceRef,
      input: { command?: string; cols?: number; rows?: number },
      options: MutationOptions,
    ) => Promise<TerminalSnapshot>
    attach: (ref: TerminalRef) => Promise<TerminalSnapshot>
    input: (ref: TerminalRef, data: string, options: MutationOptions) => Promise<void>
    resize: (ref: TerminalRef, size: { cols: number; rows: number }, options: MutationOptions) => Promise<void>
    close: (ref: TerminalRef, options: MutationOptions) => Promise<void>
  }
  git: {
    availability?: (ref: SessionRef) => Promise<import('./git-availability').GitAvailability>
    turnChangeSummaries: (ref: SessionRef, entryIds: string[]) => Promise<import('./turn-changes').TurnChangeSummary[]>
    turnFile: (ref: SessionRef, entryId: string, path: string) => Promise<GitReviewFileContent>
    undoTurn: (ref: SessionRef, entryId: string, options: MutationOptions) => Promise<void>
    environment: (root: WorkspaceRef) => Promise<GitEnvironment>
    review: (root: WorkspaceRef, query: GitReviewQuery) => Promise<GitReviewSnapshot>
    reviewFile: (root: WorkspaceRef, input: { query: GitReviewQuery; path: string }) => Promise<GitReviewFileContent>
    reviewOptions: (root: WorkspaceRef, input: { search?: string; offset?: number }) => Promise<GitReviewOptions>
    snapshot: (root: WorkspaceRef) => Promise<GitSnapshot>
    diff: (
      root: WorkspaceRef,
      input: { path: string; staged?: boolean; kind?: GitFileChange['kind'] },
    ) => Promise<string>
  }
  interaction: {
    respond: (
      ref: SessionRef,
      input: { requestId: string; response: InteractionAnswer; agentId?: string },
      options: MutationOptions,
    ) => Promise<void>
  }
  agents: {
    list: (ref: SessionRef) => Promise<AgentSummary[]>
    get: (agentId: string) => Promise<Snapshot>
    stop: (agentId: string, options: MutationOptions) => Promise<void>
  }
  goals: {
    get: (ref: SessionRef) => Promise<Goal | undefined>
    start: (ref: SessionRef, input: GoalInput, options: MutationOptions) => Promise<GoalStartResult>
    edit: (ref: SessionRef, input: GoalEdit, options: MutationOptions) => Promise<Goal>
    pause: (ref: SessionRef, input: GoalControl, options: MutationOptions) => Promise<Goal>
    resume: (ref: SessionRef, input: GoalResumeControl, options: MutationOptions) => Promise<Goal>
    clear: (ref: SessionRef, input: GoalControl, options: MutationOptions) => Promise<void>
  }
  activities: {
    list: (ref: SessionRef) => Promise<ServiceActivityList>
    logs: (ref: SessionRef, serviceId: string) => Promise<ServiceActivityLogs>
    stop: (ref: SessionRef, serviceId: string, options: MutationOptions) => Promise<ServiceActivity>
  }
  plans: { list: (ref: SessionRef) => Promise<PlanDocument[]> }
}

type ApiMethod<Name extends string, Fn> = Fn extends (...args: infer Params) => unknown
  ? { method: Name; params: Params }
  : never
type ApiDomain<Group extends string, Domain> =
  | ApiMethod<Group, Domain>
  | {
      [Name in keyof Domain & string]: ApiMethod<`${Group}.${Name}`, Domain[Name]>
    }[keyof Domain & string]
type JsonMethod = Exclude<
  { [Group in keyof HostApi]-?: ApiDomain<Group, NonNullable<HostApi[Group]>> }[keyof HostApi],
  { method: 'events.subscribe' }
>
export type HostControlMutationMethod = Extract<JsonMethod, { params: [...unknown[], MutationOptions] }>['method']
export type HostControlMethodWithoutKey = Exclude<JsonMethod['method'], HostControlMutationMethod>

export const hostControlMutations = {
  'memory.configure': true,
  'memory.create': true,
  'memory.update': true,
  'memory.remove': true,
  'memory.clear': true,
  'memory.stop': true,
  'memory.retry': true,
  'schedules.create': true,
  'schedules.update': true,
  'schedules.pause': true,
  'schedules.resume': true,
  'schedules.delete': true,
  'schedules.runNow': true,
  'schedules.stopRun': true,
  'schedules.markRead': true,
  'schedules.resetSession': true,
  'files.write': true,
  'files.create': true,
  'files.rename': true,
  'files.delete': true,
  'plugins.setDefaultAgentPlugins': true,
  'projects.register': true,
  'projects.create': true,
  'projects.rename': true,
  'projects.setPinned': true,
  'projects.delete': true,
  'sessions.create': true,
  'sessions.rename': true,
  'sessions.setPinned': true,
  'sessions.delete': true,
  'sessions.markRead': true,
  'sessions.markUnread': true,
  'sessions.configure': true,
  'sessions.resetPermissionPreset': true,
  'sessions.clearSessionPermissionRules': true,
  'permissions.addRule': true,
  'permissions.removeRule': true,
  'permissions.addNetworkRule': true,
  'permissions.removeNetworkRule': true,
  'permissions.setProjectOverride': true,
  'sessions.submit': true,
  'sessions.stop': true,
  'sessions.stopTask': true,
  'sessions.continueTask': true,
  'sessions.pause': true,
  'sessions.resume': true,
  'sessions.cancelSubmission': true,
  'swarm.create': true,
  'swarm.post': true,
  'swarm.manage': true,
  'terminal.open': true,
  'terminal.input': true,
  'terminal.resize': true,
  'terminal.close': true,
  'interaction.respond': true,
  'agents.stop': true,
  'activities.stop': true,
  'goals.start': true,
  'goals.edit': true,
  'goals.pause': true,
  'goals.resume': true,
  'goals.clear': true,
  'git.undoTurn': true,
} satisfies Record<HostControlMutationMethod, true>

export type HostControlRequest = {
  hostId?: string
  clientId: string
  connectionId?: string
  args: unknown[]
} & (
  | { method: HostControlMethodWithoutKey; idempotencyKey?: never }
  | ({ method: HostControlMutationMethod } & MutationOptions)
)
export type HostControlResponse = { hostId: string; result?: unknown; error?: { code: string; message: string } }
