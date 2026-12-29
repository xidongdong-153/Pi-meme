import type { ImageContent, TextContent, ThinkingContent, ToolCall } from '@earendil-works/pi-ai'
import type { ResourceItem, ResourceOrigin, ResourceSnapshot } from './resources'
import type { QueuedInput, TaskMode } from './plan'
import type { BranchSkillUsage } from './skills'
import type { PiUserInputRequest, UserInputAnswer } from './user-input'
import {
  piPermissionTraceEntryType,
  type PiPermissionApprovalRequest,
  type PiPermissionApprovalResponse,
  type ToolPermissionTrace,
} from './permission-approval'
import type {
  AgentSession,
  JsonAgentSessionEvent,
  RpcExtensionUIRequest,
  RpcExtensionUIResponse,
  RpcSessionState,
  SessionEntry,
  SessionStats,
  SlashCommandInfo,
  SourceInfo,
} from '@earendil-works/pi-coding-agent'

export const thinkingLevels = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export type ThinkingLevel = (typeof thinkingLevels)[number]

/** Ultra 是会话策略，不是模型原生推理档位。 */
export const sessionThinkingLevels = [...thinkingLevels, 'ultra'] as const
export type SessionThinkingLevel = (typeof sessionThinkingLevels)[number]

export function isSessionThinkingLevel(value: unknown): value is SessionThinkingLevel {
  return typeof value === 'string' && (sessionThinkingLevels as readonly string[]).includes(value)
}

/** index 从 0 起，只计当前分支有效修订中的图片块。 */
export type SessionImageRef = { entryId: string; revision: string; index: number }
/** 仅 UI 历史窗口可用 previewRef 替代原图，此时 data 为空字符串。 */
export type PiImage = ImageContent & { previewRef?: SessionImageRef }
export type PiContent = TextContent | ThinkingContent | ImageContent | ToolCall
export type PiUiSource = {
  ownerId: string
  source?: 'builtin' | 'plugin' | 'pi-extension'
  toolName?: string
  customType?: string
}
export type PiNestedInteraction = {
  id: string
  parentToolCallId: string
  name: string
  args: unknown
  result: { content: Array<TextContent | ImageContent>; details?: unknown }
  status: 'success' | 'error'
}
export const piNestedInteractionEntryType = 'pi-meme.nested-interaction'
export const piNestedInteractionToolNames = [
  'request_user_input',
  'swarm',
  'post_message',
  'spawn_agent',
  'send_message',
  'followup_task',
  'interrupt_agent',
  'save_plan',
  'save_visualization',
] as const
export type PiNestedInteractionEntry = { rootToolCallId: string; interaction: PiNestedInteraction }

/** 只读取内置扩展补存的结构化嵌套结果；调用身份必须属于同一原生根调用。 */
export function readPiNestedInteractionEntry(value: unknown): PiNestedInteractionEntry | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  const { rootToolCallId, interaction } = value as Partial<PiNestedInteractionEntry>
  if (
    typeof rootToolCallId !== 'string' ||
    !rootToolCallId ||
    !interaction ||
    typeof interaction !== 'object' ||
    typeof interaction.id !== 'string' ||
    typeof interaction.parentToolCallId !== 'string' ||
    !interaction.parentToolCallId ||
    (interaction.parentToolCallId !== rootToolCallId &&
      !interaction.parentToolCallId.startsWith(`${rootToolCallId}/`)) ||
    !interaction.id.startsWith(`${interaction.parentToolCallId}/`) ||
    !interaction.id.startsWith(`${rootToolCallId}/`) ||
    !(piNestedInteractionToolNames as readonly string[]).includes(interaction.name) ||
    !['success', 'error'].includes(interaction.status) ||
    !interaction.result ||
    !Array.isArray(interaction.result.content)
  )
    return
  return { rootToolCallId, interaction }
}
export const piPluginMentionsEntryType = 'pi-meme.plugin-mentions'
export { piPermissionTraceEntryType }
export type { ToolPermissionTrace }
/** 允许写入/投影到历史记录中的 Pi meme 自定义条目类型白名单。 */
export const piHistoryCustomEntryTypes = [
  piNestedInteractionEntryType,
  piPluginMentionsEntryType,
  piPermissionTraceEntryType,
] as const
export type PiPluginMention = { id: string; name: string; offset?: number }
export type PiThinkingTiming = { startedAt: number; durationMs?: number }
export type PiModelRequestFailure = { entryId: string; timestamp: number; errorMessage: string }
export type PiTurnOriginKind = 'user' | 'swarm_continuation' | 'goal_continuation' | 'recovery'
export type PiTurnOrigin = {
  kind: PiTurnOriginKind
  triggerEntryId?: string
  triggerCustomType?: string
  teamId?: string
  postSeqs?: number[]
  reason?: string
}
export type CollaborationContinuationMeta = {
  teamId?: string
  postSeqs?: number[]
  reason?: string
}
/** 后台 Swarm 协调续跑在无需向用户汇报时使用的静默收口标记。 */
export const swarmSilentReplyMarker = '[SWARM_SILENT]'
export function isSwarmSilentReply(text: string): boolean {
  const normalized = text
    .trim()
    .replace(/^`+|`+$/g, '')
    .trim()
  return normalized === swarmSilentReplyMarker
}
function assistantVisibleText(message: PiMessage): string {
  if (message.role !== 'assistant' || !Array.isArray(message.content)) return ''
  return message.content
    .filter((part): part is TextContent => part.type === 'text')
    .map((part) => part.text)
    .join('')
    .trim()
}
function isLegacySwarmInternalAck(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed || trimmed.length > 240) return false
  if (/^(?:#{1,6}\s|```|\|)/m.test(trimmed)) return false
  if (trimmed.split('\n').filter((line) => line.trim()).length > 3) return false
  const compact = trimmed.replace(/\s+/g, ' ')
  if (
    /^(?:已读|收到|已确认|了解|已知悉)(?: ?Swarm)?(?: ?(?:消息板|帖子|通知|交接))? ?#\d+(?: ?[,，、\-–—~至到] ?#?\d+)*[。！!.]?$/i.test(
      compact,
    )
  )
    return true
  const startsWithAck = /^(?:已读|收到|已确认|了解|已知悉|忽略)/.test(compact)
  const mentionsNoAction =
    /(?:无需|不用|不必|不需要)(?:向用户)?(?:重复|额外|再次)?(?:处理|操作|行动|回复|汇报|展开|跟进)|已[被在由].{0,24}(?:覆盖|交付|处理|汇总|包含)|仅[做作]?内部(?:确认|同步|记录)/.test(
      compact,
    )
  return Boolean(mentionsNoAction && (startsWithAck || (/#\d+/.test(compact) && compact.length <= 140)))
}
/** 判断是否属于后台 Swarm 续跑产生的静默或纯内部确认回复（不含面向用户的实质交付）。 */
export function isInternalSwarmContinuationReply(message: PiMessage): boolean {
  if (
    message.role !== 'assistant' ||
    message.turnOrigin?.kind !== 'swarm_continuation' ||
    message.stopReason === 'toolUse' ||
    message.stopReason === 'error' ||
    message.stopReason === 'aborted'
  )
    return false
  const text = assistantVisibleText(message)
  return !text || isSwarmSilentReply(text) || isLegacySwarmInternalAck(text)
}
export type PiMessage = AgentSession['messages'][number] & {
  source?: PiUiSource
  /** 触发该助手/工具消息所属回合的来源（用户对话、Swarm 后台续跑、目标续跑或恢复）。 */
  turnOrigin?: PiTurnOrigin
  /** 客户端观测到的思考流区间；没有精确记录的历史消息不补造耗时。 */
  thinkingTimings?: Record<number, PiThinkingTiming>
  /** 自动重试从模型上下文省略的请求失败，供聊天按发生时间展示。 */
  retryFailures?: PiModelRequestFailure[]
  /** 按原生调用 ID 绑定的嵌套结果，用于恢复界面及工具产物引用，不加入模型上下文。 */
  nestedInteractions?: PiNestedInteraction[]
  /** 工具调用的权限审批与执行轨迹留痕（挂在 toolResult 上，按 toolCallId 对应，不加入模型上下文）。 */
  permissionTrace?: ToolPermissionTrace
  /** 本轮用户消息提及的 Agent 插件展示元数据，不加入模型上下文。 */
  pluginMentions?: PiPluginMention[]
  completedAt?: number
  /** 原生一对一消息条目；压缩和其他合成显示消息不设置此字段。 */
  sourceEntry?: {
    id: string
    type: 'message' | 'custom_message'
    revision: string
    promptRequestId?: string
    speed?: { provider: string; id: string; tier: ServiceTier }
  }
}
type WithMessageMetadata<Event> = Event extends { message: PiMessage }
  ? Omit<Event, 'message'> & { message: PiMessage }
  : Event
type WithExecutionStart<Event> = Event extends {
  type: 'tool_execution_start' | 'tool_execution_update' | 'tool_execution_end'
}
  ? Event & { startedAt?: number }
  : Event
export type PiSessionEntry = SessionEntry
export type PiBranchEntry = Pick<PiSessionEntry, 'id' | 'parentId' | 'timestamp' | 'type'> & {
  role?: PiMessage['role']
  model?: Pick<PiModel, 'provider' | 'id'>
  messageTimestamp?: number
  customType?: string
  display?: boolean
  toolName?: string
  /** 单行摘要：消息正文预览、工具调用摘要或条目标记，供 Session Tree 阅读与搜索。 */
  preview?: string
}
export type PiSessionEntries = { entries: PiBranchEntry[]; leafId: string | null }
export type PiSlashCommand = {
  name: string
  displayName?: string
  shortDescription?: string
  builtin?: boolean
  resourceId?: string
  resourceRevision?: string
  origin?: ResourceOrigin
  ancestorDepth?: number
  symlink?: ResourceItem['symlink']
  loadError?: string
  invocation?: 'automatic' | 'manual'
  description?: SlashCommandInfo['description']
  source: SlashCommandInfo['source'] | 'builtin'
  sourceInfo: SourceInfo
}
/** `clearQueue` 返回被撤回的插话与排队消息，供界面恢复成草稿。 */
export type PiQueuedMessages = { steering: QueuedInput[]; followUp: QueuedInput[] }

export const builtinCommands: PiSlashCommand[] = [
  {
    name: 'plan',
    description: '切换规划模式；可在命令后填写任务',
    source: 'builtin',
    sourceInfo: { path: '', source: 'desktop', scope: 'temporary', origin: 'top-level' },
  },
  {
    name: 'goal',
    displayName: '目标',
    description: '设置要持续推进的目标',
    source: 'builtin',
    sourceInfo: { path: '', source: 'desktop', scope: 'temporary', origin: 'top-level' },
  },
  {
    name: 'swarm',
    displayName: 'Swarm',
    description: '发起 Swarm 并输入协作目标',
    source: 'builtin',
    sourceInfo: { path: '', source: 'desktop', scope: 'temporary', origin: 'top-level' },
  },
  {
    name: 'compact',
    description: '立即压缩当前会话上下文',
    source: 'builtin',
    sourceInfo: { path: '', source: 'desktop', scope: 'temporary', origin: 'top-level' },
  },
  {
    name: 'name',
    description: '重命名当前会话',
    source: 'builtin',
    sourceInfo: { path: '', source: 'desktop', scope: 'temporary', origin: 'top-level' },
  },
]

export function builtinCommand(message: string) {
  const match = message.trim().match(/^\/(compact|name)(?:\s([\s\S]*))?$/)
  return match ? { name: match[1] as 'compact' | 'name', args: match[2]?.trim() || undefined } : null
}

/** 新会话还没有对话时，压缩和命名都不能执行。 */
export function freshSessionCommandError(name: 'compact' | 'name') {
  return name === 'compact' ? '当前还是新会话，开始对话后才能压缩' : '当前还是新会话，开始对话后才能重命名'
}
export type ServiceTier = 'inherit' | 'standard' | 'fast'
export type ModelServiceTiers = Record<string, Exclude<ServiceTier, 'inherit'>>

export function isServiceTier(value: unknown): value is ServiceTier {
  return value === 'inherit' || value === 'standard' || value === 'fast'
}

type ModelIdentity = { provider: string; id: string }

export function validateServiceTier(model: PiModel | undefined, tier: unknown): asserts tier is ServiceTier {
  if (!model || !isServiceTier(tier)) throw new Error('模型或速度选择无效')
  if (tier !== 'inherit' && !model.supportsFastMode)
    throw new Error('当前模型未提供速度切换，请选择「跟随默认」后重新发送')
}

export function modelServiceTier(model?: ModelIdentity, selections?: ModelServiceTiers): ServiceTier {
  return (model && selections?.[JSON.stringify([model.provider, model.id])]) ?? 'inherit'
}

export function updateModelServiceTier(model: ModelIdentity, tier: ServiceTier, selections?: ModelServiceTiers) {
  if (modelServiceTier(model, selections) === tier) return selections
  const next = { ...selections }
  const key = JSON.stringify([model.provider, model.id])
  if (tier === 'inherit') delete next[key]
  else next[key] = tier
  return Object.keys(next).length ? next : undefined
}

export type PiModel = {
  provider: string
  id: string
  name?: string
  reasoning?: boolean
  thinkingLevels?: ThinkingLevel[]
  supportsFastMode?: boolean
  defaultServiceTier?: 'fast' | 'standard'
  api?: string
  contextWindow?: number
  maxTokens?: number
  input?: ('text' | 'image')[]
}

/** 模型目录中的档位由 Pi SDK 计算；缺少能力数据时不开放扩展档位。 */
export function modelThinkingLevels(model?: PiModel): readonly ThinkingLevel[] {
  if (!model) return thinkingLevels
  if (model.thinkingLevels !== undefined) {
    const available = Array.isArray(model.thinkingLevels)
      ? thinkingLevels.filter((level) => model.thinkingLevels!.includes(level))
      : []
    return available.length ? available : ['off']
  }
  return model.reasoning ? thinkingLevels.filter((level) => level !== 'xhigh' && level !== 'max') : ['off']
}

/** 与 Pi 的 clampThinkingLevel 一致：先向上找可用档位，再向下找。 */
export function resolveThinkingLevel(model: PiModel | undefined, level: ThinkingLevel): ThinkingLevel {
  const available = modelThinkingLevels(model)
  if (available.includes(level)) return level
  const index = thinkingLevels.indexOf(level)
  if (index < 0) return 'off'
  return (
    thinkingLevels.slice(index).find((candidate) => available.includes(candidate)) ??
    thinkingLevels
      .slice(0, index)
      .reverse()
      .find((candidate) => available.includes(candidate)) ??
    'off'
  )
}
/** 仅对已知支持推理的模型开放会话级 Ultra，不扩展模型能力目录。 */
export function modelSessionThinkingLevels(model?: PiModel): readonly SessionThinkingLevel[] {
  const available = modelThinkingLevels(model)
  return model && available.some((level) => level !== 'off') ? [...available, 'ultra'] : available
}

export function resolveSessionThinkingLevel(
  model: PiModel | undefined,
  level: SessionThinkingLevel,
): SessionThinkingLevel {
  if (level === 'ultra') return modelSessionThinkingLevels(model).includes('ultra') ? 'ultra' : 'off'
  return resolveThinkingLevel(model, level)
}

/** 发给 Pi SDK 和模型的永远是原生档位；Ultra 使用当前模型的最高可用档位。 */
export function resolveModelThinkingLevel(model: PiModel | undefined, level: SessionThinkingLevel): ThinkingLevel {
  if (level !== 'ultra') return resolveThinkingLevel(model, level)
  if (!model) return 'off'
  const available = modelThinkingLevels(model)
  return thinkingLevels.findLast((candidate) => available.includes(candidate)) ?? 'off'
}

export type PiSessionStats = Omit<SessionStats, 'contextUsage'> & {
  contextUsage?: NonNullable<SessionStats['contextUsage']> & {
    /** 当前分支最近一次成功压缩；用于排除压缩前的请求快照。 */
    compactionId?: string
    /** 压缩后尚无有效模型用量，按当前保留上下文估算。 */
    estimated?: boolean
  }
}
/** 当前一次 Agent 运行的生成指标；不写入会话 JSONL。 */
export type PiGenerationMetrics = {
  running: boolean
  phase: 'waiting' | 'generating' | 'tools' | 'complete' | 'aborted'
  elapsedMs: number
  generationMs: number
  generationActive: boolean
  ttftMs?: number
  outputTokens: number
  /** 流式期间没有输出用量时，按内容字节数估算；结束后以模型用量校准。 */
  estimated: boolean
}
export type PiRunInterval = {
  startedAt: number
  endedAt?: number
  /** Worker 确认的原生用户轮次。null 表示本次运行尚未绑定，旧快照可能缺少此字段。 */
  userEntryId?: string | null
}
export type PiPauseInterval = { startedAt: number; endedAt?: number }
/** 最新失败轮次的恢复入口；由 Host 校验是否仍可执行。 */
export type PiRecoveryState = { entryId: string; mode: TaskMode }
export type PiRetryState = {
  kind: 'model' | 'summary'
  attempt: number
  maxAttempts: number
  delayMs: number
  errorMessage: string
}

/** Host 接纳发送后进入 submitting，Worker 开始执行后进入 running，结算后回到 idle。 */
export type SessionExecutionPhase = 'idle' | 'submitting' | 'running'

export function sessionExecutionPhase(
  state: Pick<PiState, 'executionPhase' | 'isStreaming' | 'isCompacting' | 'retry'>,
): SessionExecutionPhase {
  return state.executionPhase ?? (state.isStreaming || state.isCompacting || state.retry ? 'running' : 'idle')
}

export type PiState = Pick<
  RpcSessionState,
  'isStreaming' | 'isCompacting' | 'sessionName' | 'steeringMode' | 'followUpMode' | 'pendingMessageCount'
> & {
  executionPhase?: SessionExecutionPhase
  isPaused?: boolean
  queuePaused?: boolean
  stopped?: boolean
  pauseRevision?: number
  pauseIntervals?: PiPauseInterval[]
  runIntervals?: PiRunInterval[]
  generationMetrics?: PiGenerationMetrics
  retry?: PiRetryState
  recovery?: PiRecoveryState
  compactionError?: string
  mode: TaskMode
  activeMode?: TaskMode
  skillUsages?: BranchSkillUsage[]
  resourceSnapshot?: ResourceSnapshot
  /** 输入框下一步提示。不写入会话 JSONL，只随状态快照恢复。 */
  composerHint?: string
  /** 当前会话经「在此对话中始终允许」持久化的会话允许规则数量。 */
  sessionRuleCount?: number
  /** 当前有效权限档位的生效来源：host 全局默认 / project 项目覆写 / session 会话覆写。 */
  presetSource?: import('./permissions').PermissionPresetSource
  model?: PiModel
  modelSelectionRequired?: boolean
  modelFallback?: {
    previous: Pick<PiModel, 'provider' | 'id'>
    replacement?: Pick<PiModel, 'provider' | 'id'>
  }
  thinkingLevel?: SessionThinkingLevel
  modelServiceTiers?: ModelServiceTiers
}
type PiCoreEvent =
  | (WithMessageMetadata<
      WithExecutionStart<
        Extract<
          JsonAgentSessionEvent,
          {
            type:
              | 'agent_start'
              | 'agent_end'
              | 'turn_start'
              | 'message_start'
              | 'message_update'
              | 'message_end'
              | 'tool_execution_start'
              | 'tool_execution_update'
              | 'tool_execution_end'
              | 'compaction_start'
              | 'compaction_end'
              | 'auto_retry_start'
              | 'auto_retry_end'
              | 'summarization_retry_scheduled'
              | 'summarization_retry_attempt_start'
              | 'summarization_retry_finished'
          }
        >
      >
    > & { runIntervals?: PiRunInterval[]; source?: PiUiSource })
  | { type: 'execution_phase'; phase: SessionExecutionPhase }
  | {
      type: 'agent_settled'
      aborted?: boolean
      runIntervals?: PiRunInterval[]
      recovery?: PiRecoveryState
      turnOrigin?: PiTurnOrigin
      silent?: boolean
    }
  | { type: 'recovery_start'; removedMessageTimestamps: number[] }
  | {
      type: 'pause_update'
      isPaused: boolean
      queuePaused: boolean
      revision: number
      pauseIntervals?: PiPauseInterval[]
    }
  | { type: 'queue_update'; steering: QueuedInput[]; followUp: QueuedInput[] }
  | { type: 'stop_update'; stopped: boolean }
  | { type: 'skill_usage_update'; usages: BranchSkillUsage[] }
  | { type: 'turn_changes_update'; entryId: string; revision: string }
  | { type: 'permission_trace'; trace: ToolPermissionTrace }
  | { type: 'session_permission_rules_changed'; sessionRuleCount: number; revision: number }
  | { type: 'history_rewound' }
  | { type: 'session_saved'; sessionFile: string }
  | { type: 'session_info_changed'; name?: string }
  | { type: 'service_tier_update'; modelServiceTiers?: ModelServiceTiers }
  | { type: 'composer_hint'; text?: string }
export type PiEvent = PiCoreEvent & {
  /** Worker 回传触发本轮的 Host 提交序号；原生队列或旧 Worker 可省略。 */
  hostSubmission?: number
  generationMetrics?: PiGenerationMetrics
  /** Host 发布时刻，回放流式事件时保留原始计时边界。 */
  emittedAt?: number
}
export type PiExtensionDialogRequest =
  | Extract<RpcExtensionUIRequest, { method: 'select' | 'confirm' | 'input' | 'editor' }>
  | PiUserInputRequest
  | PiPermissionApprovalRequest
export type PiExtensionEvent =
  | RpcExtensionUIRequest
  | PiUserInputRequest
  | PiPermissionApprovalRequest
  | { type: 'extension_ui_timeout'; id: string }
  | { type: 'extension_ui_closed'; id: string; reason: 'answered' | 'cancelled' }
export type PiExtensionError = { type: 'extension_error'; extensionPath: string; event: string; error: string }
type ResponsePayload<T> = T extends unknown ? Omit<T, 'type' | 'id'> : never
export type PiExtensionUIResponse =
  ResponsePayload<RpcExtensionUIResponse> | { answers: UserInputAnswer[] } | PiPermissionApprovalResponse

/** 协作消息按消息 ID 关联，避免落盘时间与实时事件时间不同而重复显示。 */
export function sameMessage(a: PiMessage, b: PiMessage): boolean {
  if (a.sourceEntry && b.sourceEntry) return a.sourceEntry.id === b.sourceEntry.id
  if (a.role === 'toolResult' || b.role === 'toolResult')
    return a.role === 'toolResult' && b.role === 'toolResult' && a.toolCallId === b.toolCallId
  if (
    a.role === 'custom' &&
    b.role === 'custom' &&
    a.customType === 'pi-meme-collaboration' &&
    b.customType === 'pi-meme-collaboration'
  ) {
    const aId = (a.details as { messageId?: unknown } | undefined)?.messageId
    const bId = (b.details as { messageId?: unknown } | undefined)?.messageId
    if (typeof aId === 'string' && aId && typeof bId === 'string' && bId) return aId === bId
  }
  return a.role === b.role && a.timestamp === b.timestamp
}
