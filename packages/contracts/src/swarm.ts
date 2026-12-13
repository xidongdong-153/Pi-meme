import type { MutationOptions, SessionRef } from './app-host'
import type { AgentAvatarScene, AgentRunRef, AgentStatus } from './collaboration'
import type { Snapshot } from './desktop'
import type { PiModel, SessionThinkingLevel, ThinkingLevel } from './pi'

export type SwarmTeam = {
  teamId: string
  root: SessionRef
  goal: string
  title?: string
  coordinatorMemberId: string
  status: 'active' | 'closed'
  closedRootTaskId?: string
  createdAt: string
  updatedAt: string
}

export type SwarmWorkspaceMode = 'inherit' | 'share' | 'branch'
export type SwarmModelSelection = {
  model?: Pick<PiModel, 'provider' | 'id'> | null
  thinkingLevel?: ThinkingLevel | null
}

export type SwarmMemberStatus = AgentStatus | 'queued' | 'waiting' | 'removed'
export type SwarmMember = {
  memberId: string
  agentId?: string
  parentMemberId?: string
  name: string
  role: 'coordinator' | 'member'
  duty?: string
  avatar?: AgentAvatarScene
  groupId?: string
  status: SwarmMemberStatus
  workspace: SwarmWorkspaceMode
  cwd?: string
  workspaceNotice?: string
  modelSelection?: SwarmModelSelection
  model?: PiModel
  thinkingLevel?: SessionThinkingLevel
  run?: AgentRunRef
  lastPostSeq?: number
  readThroughSeq?: number
  createdAt: string
  updatedAt: string
  removedAt?: string
}

export type SwarmGroup = { groupId: string; name: string; createdAt: string }
export type SwarmThread = { threadId: string; title: string; groupId?: string; createdAt: string }
export type SwarmTaskStatus =
  'pending' | 'queued' | 'running' | 'waiting' | 'in_review' | 'completed' | 'failed' | 'interrupted' | 'cancelled'
export type SwarmTask = {
  taskId: string
  threadId: string
  groupId?: string
  memberId?: string
  title: string
  description?: string
  status: SwarmTaskStatus
  run?: AgentRunRef
  report?: string
  error?: string
  createdAt: string
  updatedAt: string
  completedAt?: string
}

export type SwarmActor = { kind: 'user' } | { kind: 'system' } | { kind: 'member'; memberId: string; run?: AgentRunRef }
export type SwarmMention =
  | { kind: 'member'; memberId: string }
  | { kind: 'group'; groupId: string; memberIds: string[] }
  | { kind: 'all'; memberIds: string[] }
export type SwarmPost = {
  postId: string
  /** 公开板的连续帖号，由 Host 分配。 */
  seq: number
  author: SwarmActor
  authorMemberId?: string
  text: string
  mentions: SwarmMention[]
  /** 发帖时展开并去重的收件成员。回放直接使用该集合。 */
  recipientMemberIds: string[]
  references: number[]
  threadId?: string
  createdAt: string
}

export type SwarmDelivery = {
  deliveryId: string
  postId: string
  postSeq: number
  memberId: string
  state: 'pending' | 'delivered' | 'history_only' | 'failed' | 'blocked'
  /** 本次派发实际认领的运行批次。 */
  run?: AgentRunRef
  error?: string
  createdAt: string
  updatedAt: string
  deliveredAt?: string
  wokeAt?: string
  readAt?: string
}

export type SwarmEventPayload =
  | { type: 'team_updated'; team: SwarmTeam }
  | { type: 'member_updated'; member: SwarmMember }
  | { type: 'group_updated'; group: SwarmGroup }
  | { type: 'thread_updated'; thread: SwarmThread }
  | { type: 'task_updated'; task: SwarmTask }
  | { type: 'post_added'; post: SwarmPost }
  | { type: 'delivery_updated'; delivery: SwarmDelivery }

export type SwarmEvent = SwarmEventPayload & {
  eventId: string
  teamId: string
  /** 团队事件游标，包含发帖与其他状态变化。 */
  seq: number
  createdAt: string
}

export type SwarmSnapshot = {
  team: SwarmTeam
  latestSeq: number
  members: SwarmMember[]
  groups: SwarmGroup[]
  threads: SwarmThread[]
  tasks: SwarmTask[]
  posts: SwarmPost[]
  deliveries: SwarmDelivery[]
}

export type SwarmChange = { teamId: string; latestSeq: number }
export type SwarmEventPage = SwarmChange & {
  /** 升序增量。分页续读从本页最后一条事件开始。 */
  events: SwarmEvent[]
  hasMore: boolean
}
export type SwarmEventInput = { teamId: string; afterSeq?: number; limit?: number }
export type SwarmCreateInput = { goal: string; title?: string }
export const swarmGoalLimit = 32_000

export type SwarmCommandMatch = {
  text: string
  start: number
  end: number
}

export function findSwarmCommandTokens(
  text: string,
  options?: { requireTrailingWhitespace?: boolean },
): SwarmCommandMatch[] {
  const pattern = options?.requireTrailingWhitespace
    ? /(?:^|[\s\uFFFC])(\/swarm)(?=[ \t\r\n])/gu
    : /(?:^|[\s\uFFFC])(\/swarm)(?=$|[\s\uFFFC])/gu
  return [...text.matchAll(pattern)].map((match) => {
    const start = match.index + match[0].length - match[1].length
    return {
      text: match[1],
      start,
      end: start + match[1].length,
    }
  })
}

export function removeSwarmCommandTokens(text: string): {
  text: string
  removed: Array<{ start: number; end: number }>
} {
  const tokens = findSwarmCommandTokens(text)
  if (!tokens.length) return { text, removed: [] }
  const removed: Array<{ start: number; end: number }> = []
  let output = ''
  let cursor = 0
  for (const token of tokens) {
    let start = token.start
    let end = token.end
    const hasLeadingInlineSpace = start > cursor && (text[start - 1] === ' ' || text[start - 1] === '\t')
    const hasTrailingInlineSpace = end < text.length && (text[end] === ' ' || text[end] === '\t')
    if (hasTrailingInlineSpace) end += 1
    else if (hasLeadingInlineSpace) start -= 1
    if (start > cursor) output += text.slice(cursor, start)
    removed.push({ start, end })
    cursor = end
  }
  if (cursor < text.length) output += text.slice(cursor)
  return { text: output, removed }
}

/** 裸命令用于打开目标草稿，附带目标时沿用同一次正式提交。 */
export function parseSwarmCommand(text: string): { goal: string } | undefined {
  const { text: stripped, removed } = removeSwarmCommandTokens(text)
  return removed.length ? { goal: stripped.trim() } : undefined
}

export type SwarmPostInput = {
  text: string
  /** Host 将名称、稳定身份、工作组或 all 解析为同队成员。 */
  mentions?: string[]
  references?: number[]
  threadId?: string
}

export type SwarmAddInput = SwarmModelSelection & {
  action: 'add'
  name: string
  brief: string
  avatar?: AgentAvatarScene
  duty?: string
  groupId?: string
  taskId?: string
  workspace?: SwarmWorkspaceMode
  fork?: 'all' | 'none'
}

export type SwarmGroupInput = {
  action: 'group'
  /** 显式移入本组的在列普通成员。 */
  memberIds?: string[]
  /** 可移入任意状态的任务，保留负责人及其运行记录。 */
  taskIds?: string[]
} & ({ name: string; groupId?: string } | { groupId: string; name?: string })

export type SwarmTaskInput = {
  action: 'task'
  description?: string
  groupId?: string | null
  threadId?: string
  memberId?: string | null
  status?: 'pending' | 'in_review' | 'cancelled'
} & ({ taskId?: never; title: string } | { taskId: string; title?: string })

export type SwarmRetryInput = { action: 'retry'; taskId: string; description?: string }

export type SwarmManageInput =
  | { action: 'title'; title: string }
  | SwarmAddInput
  | (SwarmModelSelection & { action: 'model'; memberId: string })
  | { action: 'stop' | 'remove'; memberId: string }
  | SwarmGroupInput
  | SwarmTaskInput
  | SwarmRetryInput
  | { action: 'finishTask'; taskId: string; report?: string }
  | { action: 'close' }

export type SwarmApi = {
  get: (ref: SessionRef, teamId?: string) => Promise<SwarmSnapshot | undefined>
  read: (ref: SessionRef, input: SwarmEventInput) => Promise<SwarmEventPage>
  create: (ref: SessionRef, input: SwarmCreateInput, options: MutationOptions) => Promise<SwarmSnapshot>
  post: (ref: SessionRef, teamId: string, input: SwarmPostInput, options: MutationOptions) => Promise<SwarmPost>
  manage: (ref: SessionRef, teamId: string, input: SwarmManageInput, options: MutationOptions) => Promise<SwarmSnapshot>
  memberHistory: (ref: SessionRef, teamId: string, memberId: string) => Promise<Snapshot>
}

export const swarmEntryToolName = 'enable_swarm'
export const swarmToolNames = ['swarm', 'post_message', 'read_board', 'swarm_wait'] as const

/** 仅在已装配 Swarm 的会话中切换入口和协作工具，保留其余工具的位置。 */
export function selectSwarmTools(active: readonly string[], enabled: boolean): string[] {
  const selected = new Set(active)
  if (!selected.has(swarmEntryToolName) && !swarmToolNames.every((name) => selected.has(name))) return [...active]
  if (enabled) {
    selected.delete(swarmEntryToolName)
    for (const name of swarmToolNames) selected.add(name)
  } else {
    for (const name of swarmToolNames) selected.delete(name)
    selected.add(swarmEntryToolName)
  }
  return [...selected]
}

export type SwarmToolAction =
  | ({ action: 'create' } & SwarmCreateInput)
  | { action: 'status'; teamId?: string }
  | { action: 'models' }
  | { action: 'finish'; report: string; taskId?: string }
  | SwarmManageInput

export type SwarmBoardInput = {
  /** 此处的游标是已观察到的公开帖号。 */
  afterSeq?: number
  seqs?: number[]
  limit?: number
}
export type SwarmBoardPage = {
  posts: SwarmPost[]
  /** 当前板尾帖号。分页续读使用实际读到的最后帖号。 */
  latestSeq: number
  hasMore: boolean
}
export type SwarmWaitInput = { afterSeq?: number; mentionsOnly?: boolean; timeoutMs?: number }
export type SwarmWaitResult = SwarmBoardPage &
  (
    | { reason: 'message' | 'stopped' | 'timeout' | 'user_steering' }
    | { reason: 'task_queued'; taskId: string }
    | { reason: 'stalled'; taskIds: string[] }
  )

export type SwarmRequests = {
  swarm: SwarmToolAction
  post_message: SwarmPostInput
  read_board: SwarmBoardInput
  swarm_wait: SwarmWaitInput
}
export type SwarmResults = {
  swarm:
    | SwarmSnapshot
    | {
        models: PiModel[]
        thinkingLevels: ThinkingLevel[]
        current: { model?: PiModel; thinkingLevel?: SessionThinkingLevel }
      }
    | { accepted: true }
    | undefined
  post_message: SwarmPost
  read_board: SwarmBoardPage
  swarm_wait: SwarmWaitResult
}
export type SwarmMethod = keyof SwarmRequests
/** 调用者由 Host 的 Worker 绑定决定。toolCallId 来自 Pi 的原生工具调用。 */
export type SwarmWorkerInvocation = {
  [K in SwarmMethod]: { method: K; params: SwarmRequests[K]; toolCallId?: string }
}[SwarmMethod]
export type SwarmRequest = SwarmWorkerInvocation & { id: string }
export type SwarmReply = { id: string; result?: SwarmResults[SwarmMethod]; error?: string }
