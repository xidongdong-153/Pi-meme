import type { SessionWindow } from '@pi-meme/contracts/sessions'
import type {
  MessageOptions,
  PromptReceipt,
  QueuedInput,
  TaskMode,
  UndoMessageOptions,
  UndoMessagePreview,
  UndoMessageResult,
} from '@pi-meme/contracts/plan'
import type { PermissionPreset, PermissionPresetSource, SessionExecutionPolicy } from '@pi-meme/contracts/permissions'
import type { InlineExtension } from '@earendil-works/pi-coding-agent'
import type { Connection, SessionSelectionResult, Snapshot } from '@pi-meme/contracts/desktop'
import type {
  PiImage,
  PiModel,
  PiQueuedMessages,
  PiSlashCommand,
  PiState,
  ServiceTier,
  ModelServiceTiers,
  SessionThinkingLevel,
  ThinkingLevel,
} from '@pi-meme/contracts/pi'
import type { SkillReference } from '@pi-meme/contracts/skills'
import type { ToolExecutionSettings } from '@pi-meme/contracts/settings'

export type ModelRestore = {
  sessionFile?: string
  sessionStartEvent?: import('@earendil-works/pi-coding-agent').SessionStartEvent
  model?: PiModel
  thinkingLevel?: SessionThinkingLevel
  modelServiceTiers?: ModelServiceTiers
}

/** 桌面端对 Pi 运行时的完整需求面：进程内 SDK 会话池实现它，功能包只依赖这个接口。 */
export interface PiRuntime {
  configureCapabilities: (value: ToolExecutionSettings) => void
  configureInlineExtensions: (extensions: InlineExtension[]) => void
  validateDefaultAccessMode: (mode: PermissionPreset) => void
  configureDefaultAccessMode: (mode: PermissionPreset) => Promise<void>
  configureMaxPreset?: (maxPreset?: PermissionPreset) => void
  cwd: string
  connection: () => Connection
  /** Captured models and defaults only; never creates or refreshes a runtime. */
  peekModels: () => PiModel[]
  peekDefaults: () => Pick<PiState, 'model' | 'thinkingLevel' | 'steeringMode' | 'followUpMode'> | null
  getSessionContext: (sessionKey: string) => {
    accessMode: PermissionPreset
    presetSource?: PermissionPresetSource
    state: Pick<PiState, 'mode' | 'activeMode'>
  }
  snapshot: (window?: SessionWindow) => Promise<Snapshot>
  getActiveSession: () => { sessionFile?: string; sessionId?: string }
  newSession: () => Promise<SessionSelectionResult>
  switchSession: (path: string, window?: SessionWindow) => Promise<SessionSelectionResult>
  previewUndoMessage: (sessionKey: string, entryId: string) => Promise<UndoMessagePreview>
  undoMessage: (sessionKey: string, entryId: string, options: UndoMessageOptions) => Promise<UndoMessageResult>
  forkReply: (sessionKey: string, userTimestamp: number) => Promise<SessionSelectionResult>
  idle: <T>(action: () => Promise<T>, allowDisconnected?: boolean) => Promise<T>
  prompt: (
    sessionKey: string,
    message: string,
    images?: PiImage[],
    skills?: SkillReference[],
    options?: MessageOptions,
  ) => Promise<void | PromptReceipt>
  steer: (
    sessionKey: string,
    message: string,
    images?: PiImage[],
    skills?: SkillReference[],
    options?: MessageOptions,
  ) => Promise<void>
  followUp: (
    sessionKey: string,
    message: string,
    images?: PiImage[],
    skills?: SkillReference[],
    options?: MessageOptions,
  ) => Promise<void>
  setSessionMode: (sessionKey: string, mode: TaskMode, expectedRevision?: number) => Promise<SessionExecutionPolicy>
  abort: (sessionKey: string) => Promise<void>
  stopTask: (sessionKey: string) => Promise<void>
  continueStopped: (
    sessionKey: string,
    configuration?: import('@pi-meme/contracts/plan').MessageConfiguration,
  ) => Promise<void>
  pause: (sessionKey: string) => Promise<void>
  resume: (sessionKey: string) => Promise<void>
  recover: (sessionKey: string, failureEntryId: string) => Promise<void>
  steerQueueInput: (sessionKey: string, id: string) => Promise<void>
  deleteQueueInput: (sessionKey: string, id: string) => Promise<void>
  beginQueueEdit: (sessionKey: string, id: string) => Promise<QueuedInput>
  updateQueueInput: (
    sessionKey: string,
    id: string,
    message: string,
    images?: PiImage[],
    skills?: SkillReference[],
    options?: MessageOptions,
  ) => Promise<void>
  cancelQueueEdit: (sessionKey: string, id: string) => Promise<void>
  clearQueue: (sessionKey: string) => Promise<PiQueuedMessages>
  setSteeringMode: (sessionKey: string, mode: 'all' | 'one-at-a-time') => Promise<PiState>
  setFollowUpMode: (sessionKey: string, mode: 'all' | 'one-at-a-time') => Promise<PiState>
  setAccessMode: (
    sessionKey: string,
    mode: PermissionPreset,
    expectedRevision?: number,
  ) => Promise<SessionExecutionPolicy>
  resetSessionPermissionPreset: (sessionKey: string) => Promise<SessionExecutionPolicy>
  clearSessionPermissionRules: (sessionKey: string) => Promise<{ sessionRuleCount: number; revision: number }>
  getCommands: () => Promise<PiSlashCommand[]>
  setModel: (sessionKey: string, model: PiModel) => Promise<PiModel>
  setServiceTier: (sessionKey: string, model: PiModel, tier: ServiceTier) => Promise<void>
  setThinkingLevel: (sessionKey: string, level: SessionThinkingLevel) => Promise<void>
  getAvailableThinkingLevels: () => Promise<ThinkingLevel[]>
  getSessionStats: () => Promise<import('@pi-meme/contracts/pi').PiSessionStats>
  captureRestoreState: () => Promise<ModelRestore | undefined>
  reconnectModels: (restore?: ModelRestore) => Promise<void>
  respondExtensionUI: (
    sessionKey: string,
    id: string,
    response: import('@pi-meme/contracts/pi').PiExtensionUIResponse,
  ) => Promise<void>
}
