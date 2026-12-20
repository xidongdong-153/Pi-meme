import type { PiMessage } from '@pi-meme/contracts/pi'
import { swarmEntryToolName, swarmToolNames } from '@pi-meme/contracts/swarm'
import type { AgentMailboxMessage, AgentSummary, CollaborationResults } from '@pi-meme/contracts/collaboration'
import type { ChatState, TurnChunk } from './types'

const swarmTools = new Set<string>([swarmEntryToolName, ...swarmToolNames])
const legacySubagentTools = new Set<string>([
  'spawn_agent',
  'send_message',
  'followup_task',
  'interrupt_agent',
  'list_agents',
  'wait_agent',
  'finish_agent',
])
const collaborationTools = new Set([...swarmTools, ...legacySubagentTools])
const terminalLabels = {
  completed: '已完成',
  failed: '失败',
  interrupted: '已中断',
  stopped: '已停止',
} as const
type AgentStatusTurn = Extract<TurnChunk, { type: 'agent_status' }>
const aliasedLiveViews = new WeakMap<PiMessage, ChatState['live']>()
const messageLists = new WeakMap<PiMessage[], PiMessage[]>()
const statusViews = new WeakMap<
  PiMessage[],
  {
    agents: ChatState['agents']
    messages: ChatState['agentMessages']
    swarmAgentIds?: ReadonlySet<string>
    statuses: AgentStatusTurn[]
  }
>()

function isPureSwarmSession(messages: readonly PiMessage[]): boolean {
  let hasSwarm = false
  for (const message of messages) {
    if (message.role === 'assistant') {
      if (message.turnOrigin?.kind === 'swarm_continuation') hasSwarm = true
      for (const part of message.content) {
        if (part.type !== 'toolCall') continue
        if (legacySubagentTools.has(part.name)) return false
        if (swarmTools.has(part.name)) hasSwarm = true
      }
    } else if (message.role === 'toolResult') {
      if (legacySubagentTools.has(message.toolName)) return false
      if (swarmTools.has(message.toolName)) hasSwarm = true
    }
  }
  return hasSwarm
}

export function mainMessage(message: PiMessage): PiMessage | undefined {
  if (
    message.role === 'custom' &&
    !message.retryFailures?.length &&
    (message.customType === 'pi-meme-collaboration' ||
      message.customType === 'pi-meme-collaboration-control' ||
      message.customType === 'pi-meme-goal-control' ||
      message.customType === 'pi-meme-goal-context' ||
      !message.display)
  )
    return
  if (message.role === 'toolResult' && collaborationTools.has(message.toolName)) return
  // 协作调用保留在聚合输入中以界定过程与最终回复，渲染阶段再隐藏调用详情。
  return message
}

/** 只改变主对话的显示内容，原消息、草稿和发送目标继续由会话状态保存。 */
export function projectMainConversation(
  chat: Pick<ChatState, 'messages' | 'live' | 'tools' | 'agents' | 'agentMessages'>,
  options?: { swarmAgentIds?: ReadonlySet<string> },
) {
  let messages = messageLists.get(chat.messages)
  if (!messages) {
    messages = chat.messages.flatMap((message) => {
      const projected = mainMessage(message)
      return projected ? [projected] : []
    })
    messageLists.set(chat.messages, messages)
  }
  let live = chat.live ? (mainMessage(chat.live) as ChatState['live']) : null
  // 原投影为历史和 live 分别构造助手对象；非常规共享输入也保留这种身份隔离。
  if (live && chat.live && chat.messages.includes(chat.live)) {
    let isolated = aliasedLiveViews.get(chat.live)
    if (!isolated) {
      isolated = { ...live }
      aliasedLiveViews.set(chat.live, isolated)
    }
    live = isolated
  }
  const swarmAgentIds = options?.swarmAgentIds
  let cached = statusViews.get(chat.messages)
  if (
    !cached ||
    cached.agents !== chat.agents ||
    cached.messages !== chat.agentMessages ||
    cached.swarmAgentIds !== swarmAgentIds
  ) {
    cached = {
      agents: chat.agents,
      messages: chat.agentMessages,
      swarmAgentIds,
      statuses: mainAgentStatuses(chat, swarmAgentIds),
    }
    statusViews.set(chat.messages, cached)
  }
  return { messages, live, tools: chat.tools, agentStatuses: cached.statuses }
}

function mainAgentStatuses(
  chat: Pick<ChatState, 'messages' | 'agents' | 'agentMessages'>,
  swarmAgentIds?: ReadonlySet<string>,
): AgentStatusTurn[] {
  // Swarm 成员运行状态统一在右侧 Swarm UI 面板展示，主会话只保留旧子代理状态行。
  if (isPureSwarmSession(chat.messages)) return []
  const byRun = new Map<string, AgentStatusTurn>()
  const agents = new Map(chat.agents?.map((agent) => [agent.agentId, agent]))
  const started = (agentId: string, name: string, startedAt?: string, avatar?: AgentSummary['avatar']) => {
    if (swarmAgentIds?.has(agentId)) return
    if (!startedAt) return
    const timestamp = Date.parse(startedAt)
    if (!Number.isFinite(timestamp)) return
    const key = `agent-start-${agentId}:${timestamp}`
    if (!byRun.has(key))
      byRun.set(key, {
        type: 'agent_status',
        phase: 'started',
        agents: [{ agentId, name, ...(avatar ? { avatar } : {}) }],
        key,
        status: '开始工作',
        timestamp,
      })
  }
  const agentStarted = (agent: AgentSummary) => {
    if (!agent.parentAgentId || !agent.runId || agent.status === 'idle' || agent.status === 'starting') return
    started(agent.agentId, agent.name, agent.runStartedAt, agent.avatar)
  }
  const visibleRuns = [...agents.values()].filter(
    (agent) => agent.runId && agent.runId !== agent.importedRunId && agent.runId !== agent.detachedRunId,
  )
  for (const agent of visibleRuns) agentStarted(agent)
  for (const message of chat.messages) {
    if (message.role !== 'toolResult' || message.isError || !message.details || typeof message.details !== 'object')
      continue
    if (message.toolName === 'spawn_agent') agentStarted(message.details as CollaborationResults['spawn_agent'])
    if (message.toolName === 'followup_task') {
      const details = message.details as CollaborationResults['followup_task']
      if (!details.queued && details.agent) agentStarted(details.agent)
    }
  }
  const nativeResults = chat.messages.flatMap((message) => {
    if (message.role !== 'custom' || message.customType !== 'pi-meme-collaboration') return []
    if (!message.details || typeof message.details !== 'object') return []
    const details = message.details as Partial<AgentMailboxMessage> & { messageId?: string }
    return details.fromAgentId && details.kind === 'result'
      ? [{ ...details, id: details.messageId, createdAt: new Date(message.timestamp).toISOString() }]
      : []
  })
  const currentResults = visibleRuns.flatMap((agent) =>
    agent.parentAgentId && agent.runId && agent.status in terminalLabels
      ? [
          {
            id: agent.runId,
            kind: 'result' as const,
            fromAgentId: agent.agentId,
            name: agent.name,
            avatar: agent.avatar,
            status: agent.status,
            runId: agent.runId,
            startedAt: agent.runStartedAt,
            completedAt: agent.runCompletedAt,
            createdAt: agent.updatedAt,
          },
        ]
      : [],
  )
  for (const message of [...(chat.agentMessages ?? []), ...nativeResults, ...currentResults]) {
    if (message.kind !== 'result' || !message.fromAgentId) continue
    if (swarmAgentIds?.has(message.fromAgentId)) continue
    const agent = agents.get(message.fromAgentId)
    if (agent?.detachedRunId && message.runId === agent.detachedRunId) continue
    const currentRun = agent && (!message.runId || message.runId === agent.runId)
    const runStatus = message.status ?? (currentRun ? agent.status : undefined)
    const status = terminalLabels[runStatus as keyof typeof terminalLabels]
    if (runStatus && !status) continue
    const name = message.name || agent?.name || 'Swarm 成员'
    const avatar = message.avatar ?? agent?.avatar
    started(message.fromAgentId, name, message.startedAt ?? (currentRun ? agent.runStartedAt : undefined), avatar)
    const timestamp = Date.parse(message.completedAt ?? message.createdAt)
    if (!Number.isFinite(timestamp)) continue
    const key = `agent-status-${message.fromAgentId}:${message.runId ?? message.id}`
    if (byRun.has(key)) continue
    byRun.set(key, {
      type: 'agent_status',
      phase: 'finished',
      agents: [{ agentId: message.fromAgentId, name, ...(avatar ? { avatar } : {}) }],
      key,
      status: status ?? '已结束',
      timestamp,
    })
  }
  return [...byRun.values()].sort(
    (a, b) => a.timestamp - b.timestamp || a.agents[0].agentId.localeCompare(b.agents[0].agentId),
  )
}
