import {
  piNestedInteractionEntryType,
  readPiNestedInteractionEntry,
  type PiImage,
  type PiPluginMention,
  type PiSessionEntry,
  type PiModel,
  type ServiceTier,
  type SessionThinkingLevel,
} from './pi'
import type { SkillReference } from './skills'

export type TaskMode = 'default' | 'plan'
export type InteractionMode = 'interactive' | 'unattended'
export type PromptReceipt = { entryId: string | null }
export type MessageOptions = MessageConfiguration & {
  /** 发起窗口用于核对本次普通发送的 RPC 请求 ID。 */
  promptRequestId?: string
  /** 仅由 Host 从已认证的提交上下文写入。 */
  sourceClientId?: string
  /** 交互模式：无人值守任务（如定时任务）设为 unattended，命中需审批/确认动作立即 fail-closed。 */
  interactionMode?: InteractionMode
  visualization?: import('./visualize').VisualizationMessageContext
  /** 发送方确认过的会话权限和任务模式修订。 */
  accessRevision?: number
  mode?: TaskMode
  plan?: PlanAction
  pluginMentions?: readonly PiPluginMention[]
}
export type MessageConfiguration = { model?: PiModel; thinkingLevel?: SessionThinkingLevel; serviceTier?: ServiceTier }

export function sameMessageConfiguration(left: MessageConfiguration, right: MessageConfiguration) {
  return (
    left.model?.provider === right.model?.provider &&
    left.model?.id === right.model?.id &&
    left.thinkingLevel === right.thinkingLevel &&
    (left.serviceTier ?? 'inherit') === (right.serviceTier ?? 'inherit')
  )
}
export interface UndoFileChange {
  path: string
  status: 'A' | 'M'
  insertions: number
  deletions: number
}

export interface UndoMessagePreview {
  entryId: string
  removedTurnCount: number
  hasFileChanges: boolean
  files: UndoFileChange[]
  canRevertFiles: boolean
  revertUnavailableReason?: string
}

export interface UndoMessageOptions {
  revertFiles: boolean
}

export interface UndoMessageResult {
  recoveredInputs: QueuedInput[]
  revertedFiles: boolean
  error?: string
}
export type QueuedInput = {
  sourceClientId?: string
  visualization?: import('./visualize').VisualizationMessageContext
  id: string
  editing?: boolean
  submitted?: boolean
  deliveryUncertain?: boolean
  text: string
  mode: TaskMode
  configuration?: MessageConfiguration
  images?: PiImage[]
  skills?: SkillReference[]
  pluginMentions?: readonly PiPluginMention[]
}
const queuedInputKeys: readonly (keyof QueuedInput)[] = [
  'sourceClientId',
  'id',
  'text',
  'mode',
  'configuration',
  'images',
  'skills',
  'pluginMentions',
  'visualization',
  'editing',
  'submitted',
  'deliveryUncertain',
]

/** 从已保存的队列检查点恢复仍受支持的输入字段。 */
export function projectQueuedInput(input: QueuedInput): QueuedInput {
  return Object.fromEntries(
    queuedInputKeys.filter((key) => Object.hasOwn(input, key)).map((key) => [key, input[key]]),
  ) as QueuedInput
}

export type PlanDocument = {
  id: string
  sessionId: string
  runId: string
  revision: number
  title: string
  markdown: string
  updatedAt: string
}
export type PlanRef = { id: string; revision: number }
export type PlanCheckpoint = {
  document: PlanDocument
  /** 保存结果在原生分支中的条目。 */
  sourceEntryId: string
  /** 发起保存的最外层工具调用，用于在对话中定位卡片。 */
  rootToolCallId?: string
}
export type PlanState = Partial<PlanCheckpoint> & { sessionId: string; revision: number }
export type PlanAction = { intent: 'execute' | 'revise'; reference: PlanRef }
export type PlanEvent =
  | { type: 'plan_saved'; document: PlanDocument }
  | { type: 'plan_state_changed'; state: PlanState; reason: 'saved' | 'restored' }
  | { type: 'task_mode_changed'; mode: TaskMode }
export type SavePlanInput = { title: string; markdown: string; reference?: PlanRef }

export function planContextMessage(document: PlanDocument) {
  return `当前计划「${document.title}」\n\n${document.markdown}`
}

export function isPlanDocument(value: unknown): value is PlanDocument {
  if (!value || typeof value !== 'object') return false
  const document = value as Partial<PlanDocument>
  return (
    typeof document.id === 'string' &&
    /^[\w-]+$/.test(document.id) &&
    typeof document.sessionId === 'string' &&
    /^[\w-]+$/.test(document.sessionId) &&
    typeof document.runId === 'string' &&
    Number.isSafeInteger(document.revision) &&
    document.revision! > 0 &&
    typeof document.title === 'string' &&
    Boolean(document.title.trim()) &&
    typeof document.markdown === 'string' &&
    Boolean(document.markdown.trim()) &&
    typeof document.updatedAt === 'string'
  )
}

export function readPlanCheckpoint(entry: PiSessionEntry): PlanCheckpoint | undefined {
  if (entry.type === 'message') {
    const message = entry.message
    if (
      message.role === 'toolResult' &&
      message.toolName === 'save_plan' &&
      !message.isError &&
      isPlanDocument(message.details)
    )
      return { document: message.details, sourceEntryId: entry.id, rootToolCallId: message.toolCallId }
  }
  if (entry.type === 'custom' && entry.customType === piNestedInteractionEntryType) {
    const nested = readPiNestedInteractionEntry(entry.data)
    if (
      nested?.interaction.name === 'save_plan' &&
      nested.interaction.status === 'success' &&
      isPlanDocument(nested.interaction.result.details)
    )
      return {
        document: nested.interaction.result.details,
        sourceEntryId: entry.id,
        rootToolCallId: nested.rootToolCallId,
      }
  }
}

/** 从原始条目恢复方案；模型上下文压缩不影响这些保存检查点。 */
export function projectBranchPlans(entries: readonly PiSessionEntry[], leafId: string | null): PlanCheckpoint[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  const seen = new Set<string>()
  const checkpoints: PlanCheckpoint[] = []
  let entry = leafId ? byId.get(leafId) : undefined
  while (entry && !seen.has(entry.id)) {
    seen.add(entry.id)
    const checkpoint = readPlanCheckpoint(entry)
    if (checkpoint) checkpoints.push(checkpoint)
    entry = entry.parentId ? byId.get(entry.parentId) : undefined
  }
  return checkpoints.reverse()
}

export function isTaskMode(value: unknown): value is TaskMode {
  return value === 'default' || value === 'plan'
}

export type PlanCommandMatch = {
  text: string
  start: number
  end: number
}

/** 匹配消息开头的 `/plan`（或 `/计划`、`/计划模式`）命令令牌，供编辑器与气泡回显共用。 */
export function findLeadingPlanCommandToken(text: string): PlanCommandMatch | undefined {
  const match = text.match(/^\s*(\/(?:plan|计划模式|计划))(?=$|\s)/u)
  if (!match) return undefined
  const start = match[0].length - match[1].length
  return { text: match[1], start, end: start + match[1].length }
}

/** 剥离开头重复的计划命令前缀，避免重复拼接 `/plan /plan`。 */
export function stripLeadingPlanCommand(text: string): string {
  let current = text
  while (true) {
    const match = findLeadingPlanCommandToken(current)
    if (!match) return current
    current = current.slice(match.end).trimStart()
  }
}

/** Host 和界面使用同一命令规则；纯命令只切换模式。 */
export function normalizePlanMessage(
  text: string,
  mode: TaskMode,
): { text: string; mode: TaskMode; commandOnly: boolean } {
  if (!findLeadingPlanCommandToken(text)) return { text, mode, commandOnly: false }
  const body = stripLeadingPlanCommand(text)
  return { text: body, mode: 'plan', commandOnly: !body.trim() }
}
