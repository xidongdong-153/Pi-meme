import type { Goal } from '@pi-meme/contracts/goal'
import type { ToolPermissionTrace } from '@pi-meme/contracts/permission-approval'
import type { AgentMailboxMessage, AgentSummary } from '@pi-meme/contracts/collaboration'
import type { BranchSkillUsage } from '@pi-meme/contracts/skills'
import type { QueuedInput, PlanDocument, PlanState, PlanCheckpoint } from '@pi-meme/contracts/plan'
import type { ChatBranchAttachment } from '@pi-meme/contracts/chat-attachments'
import type { SessionMessagePage } from '@pi-meme/contracts/sessions'
import type {
  PiImage,
  PiGenerationMetrics,
  PiMessage,
  PiModel,
  PiPauseInterval,
  PiRunInterval,
  PiRetryState,
  PiState,
  PiSessionEntries,
  PiTurnOrigin,
  PiUiSource,
} from '@pi-meme/contracts/pi'

export type ToolRun = {
  id: string
  name: string
  parentToolCallId?: string
  source?: PiUiSource
  sourceEntry?: PiMessage['sourceEntry']
  children?: ToolRun[]
  args?: unknown
  result?: unknown
  startedAt?: number
  durationMs?: number
  permissionTrace?: ToolPermissionTrace
  status: 'running' | 'success' | 'error'
}
export type ChatCompactionState = {
  active: boolean
}

export type ChatState = {
  goal?: Goal
  goalsSupported?: boolean
  agents?: AgentSummary[]
  agentMessages?: AgentMailboxMessage[]
  legacyPlanDocument?: PlanDocument
  planState?: PlanState
  planCheckpoints?: PlanCheckpoint[]
  skillUsages?: BranchSkillUsage[]
  messages: PiMessage[]
  /** 当前历史投影的总量；分页未加载或未知不等于没有记录。 */
  totalMessages?: number
  historyRevision?: string
  historyAvailability?: { tree: boolean; sources: boolean }
  messagePage?: SessionMessagePage
  sessionEntries?: PiSessionEntries
  branchAttachments?: ChatBranchAttachment[]
  live: Extract<PiMessage, { role: 'assistant' }> | null
  stream: LiveStream
  tools: Record<string, ToolRun>
  permissionTraces?: Record<string, ToolPermissionTrace>
  paused?: boolean
  queuePaused?: boolean
  stopped?: boolean
  pauseRevision?: number
  pauseIntervals?: PiPauseInterval[]
  runIntervals?: PiRunInterval[]
  generationMetrics?: PiGenerationMetrics & { receivedAt: number }
  activeMode?: import('@pi-meme/contracts/plan').TaskMode
  executionPhase?: PiState['executionPhase']
  running: boolean
  /** 本次运行已收到对话消息或工具活动，用于把运行状态归到实际轮次。 */
  turnStarted: boolean
  compacting: ChatCompactionState | null
  retry?: PiRetryState & { failedRequestTimestamp?: number }
  recovery?: PiState['recovery']
  compactionError?: string
  steering: readonly QueuedInput[]
  followUp: readonly QueuedInput[]
  /** 模型给出的下一步提示。空草稿时显示为占位，不进入消息列表。 */
  composerHint?: string
}

export type LiveStream = { arguments: Record<number, string>; completed: Record<number, boolean> }
export type ActivityItem =
  | {
      id: string
      type: 'thinking'
      thinking: string
      startedAt?: number
      durationMs?: number
      status?: 'running' | 'success'
    }
  | {
      id: string
      type: 'narration'
      text: string
      status?: 'success'
    }
  | {
      id: string
      type?: 'tool'
      source?: PiUiSource
      sourceEntry?: PiMessage['sourceEntry']
      name?: string
      children?: ToolRun[]
      command?: string
      output?: string
      args?: unknown
      result?: unknown
      startedAt?: number
      durationMs?: number
      argsStreaming?: boolean
      permissionTrace?: ToolPermissionTrace
      status?: 'running' | 'success' | 'error'
    }

export type ModelRequestFailure = {
  id: string
  type: 'model_request_failure'
  message: string
  timestamp?: number
  retry?: PiRetryState
  afterFinalText?: true
}

export type TurnActivity = ActivityItem | ModelRequestFailure

export type ActionItemData = ActivityItem

export type RenderSegment = { type: 'text'; id?: string; text: string } | { type: 'activity'; items: ActivityItem[] }

export type AgentCollaborationStatus = {
  id: string
  afterActivityId?: string
  kind: 'wait' | 'feedback'
  status: 'running' | 'success' | 'inactive' | 'error'
  text: string
  /** 文案生成时绑定稳定身份；普通文字（含主代理与未知身份）不带点击目标。 */
  textParts?: Array<string | { agentId: string; text: string }>
}

export type AgentStatusEvent = {
  type: 'agent_status'
  phase: 'started' | 'finished'
  agents: Array<Pick<AgentSummary, 'agentId' | 'name' | 'avatar'>>
  status: '开始工作' | '已完成' | '失败' | '已中断' | '已停止' | '已结束'
  timestamp: number
  key: string
  /** 位于对应工作项之后；没有锚点时位于这一段过程的开头。 */
  afterActivityId?: string
  /** 位于最终正文的消息边界；晚到的状态可以位于整段正文之后。 */
  afterFinalTextLength?: number
}

export type TurnChunk =
  | { type: 'custom'; message: Extract<PiMessage, { role: 'custom' }>; key: string }
  | {
      type: 'model_change'
      from?: Pick<PiModel, 'provider' | 'id'>
      to: Pick<PiModel, 'provider' | 'id'>
      timestamp: number
      key: string
    }
  | AgentStatusEvent
  | {
      type: 'user'
      message: PiMessage
      key: string
    }
  | {
      type: 'assistant_turn'
      activities: TurnActivity[]
      collaboration?: AgentCollaborationStatus[]
      agentStatuses?: AgentStatusEvent[]
      finalText: string
      finalTextId?: string
      sourceMessages?: PiMessage[]
      finalReplyMessages?: PiMessage[]
      images: Array<PiImage & { id?: string }>
      errorMessage?: string
      durationMs?: number
      /** 展示段起点，用于计算这一段的用时，不是分叉位置。 */
      startedAt?: number
      /** 打开这轮的用户消息时间。压缩和可见自定义消息只切展示段，分叉仍用它定位整轮。 */
      userTimestamp?: number
      userEntryId?: string
      /** 最终回复落定的本地时间。优先用完成时间，没有则用消息时间。 */
      repliedAt?: number
      /** 子代理详情把协作工具当成黑盒，只保留协作状态。 */
      hideAgentOperations?: boolean
      /** 轮次触发来源，区分用户输入与 Swarm 等后台续跑。 */
      origin?: PiTurnOrigin
      isLive: boolean
      key: string
    }
  | {
      type: 'compaction'
      kind: 'compaction' | 'branch_summary'
      summary: string
      tokensBefore?: number
      timestamp?: number
      key: string
    }

export type ConversationOutlineEntry = {
  key: string
  turnIndex: number
  title: string
}
