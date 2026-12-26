import type { DesktopBridge, DesktopEvent, Snapshot } from '@pi-meme/contracts/desktop'
import { activeAgentStatuses, type AgentSummary } from '@pi-meme/contracts/collaboration'
import { isTaskContinuation } from '@pi-meme/contracts/task-progress'
import { applyEvent, emptyChat, restoreSnapshot } from '@pi-meme/conversation/ui/chat/model/state'
import type { ChatState } from '@pi-meme/conversation/ui/chat/model/types'

type AgentView = { chat: ChatState; agent?: AgentSummary; loading: boolean; error: string }

function restoreMemberChat(snapshot: Snapshot) {
  const chat = restoreSnapshot(snapshot, null)
  const { agent } = snapshot
  // memberHistory 从磁盘读取，运行途中打开时也会返回 isStreaming=false。
  // 有执行阶段时以 Worker 为准，只有本次运行已有消息时才将末轮标为进行中。
  if (!agent || chat.executionPhase !== undefined || chat.running || !activeAgentStatuses.has(agent.status)) return chat
  const last =
    chat.live ??
    chat.messages.findLast(
      (message) => message.role === 'user' || message.role === 'assistant' || isTaskContinuation(message),
    )
  const startedAt = Date.parse(agent.runStartedAt ?? '')
  return { ...chat, running: true, turnStarted: Boolean(last && last.timestamp >= startedAt) }
}

export class AgentConversationStore {
  private value: AgentView = { chat: emptyChat, loading: true, error: '' }
  private readonly listeners = new Set<() => void>()
  private pending: DesktopEvent[] = []
  private sequence = 0
  private executionGeneration?: number
  private reading?: Promise<void>
  private closed = false
  private recoveryFingerprint?: string
  private offEvent?: () => void
  private offConnection?: () => void

  constructor(
    private readonly bridge: Pick<DesktopBridge, 'getAgentSnapshot' | 'onEvent' | 'onConnection'>,
    readonly agentId: string,
    private readonly readMemberHistory?: () => Promise<Snapshot>,
  ) {}

  getSnapshot = () => this.value
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  private publish(next: AgentView) {
    this.value = next
    for (const listener of this.listeners) listener()
  }
  start() {
    this.offEvent = this.bridge.onEvent((record) => this.receive(record))
    this.offConnection = this.bridge.onConnection((connection) => {
      if (connection.status === 'ready' || connection.status === 'idle') void this.refresh()
    })
    return this.refresh()
  }
  private accepts(record: DesktopEvent) {
    return record.agentId === this.agentId || (!!this.value.agent && record.sessionKey === this.value.agent.sessionKey)
  }
  private updateAgents(agents: AgentSummary[]) {
    const agent = agents.find((candidate) => candidate.agentId === this.agentId)
    if (!agent || (this.value.agent && agent.executionGeneration < this.value.agent.executionGeneration)) return
    const chat = { ...this.value.chat, agents }
    if (this.readMemberHistory && chat.executionPhase === undefined && !activeAgentStatuses.has(agent.status)) {
      chat.running = false
      chat.turnStarted = false
    }
    this.publish({ ...this.value, agent, chat })
    if (agent.executionGeneration !== this.executionGeneration) void this.refresh()
  }
  receive(record: DesktopEvent) {
    if (this.closed) return
    // 其他成员的名册可直接显示。本成员的名册也占用事件序号，跳过会让下个工具误触发补读。
    if (!this.accepts(record)) {
      if (record.event.type === 'agents_update') this.updateAgents(record.event.agents)
      return
    }
    const execution = this.executionGeneration
    if (execution !== undefined && record.executionGeneration !== undefined && record.executionGeneration < execution)
      return
    if (
      this.reading ||
      !this.value.agent ||
      (record.executionGeneration !== undefined && record.executionGeneration !== execution) ||
      (record.sequence !== undefined && record.sequence > this.sequence + 1)
    ) {
      this.pending.push(record)
      void this.refresh()
      return
    }
    this.apply(record)
  }
  private apply(record: DesktopEvent) {
    if (record.sequence !== undefined && record.sequence <= this.sequence) return
    if (record.sequence !== undefined) this.sequence = record.sequence
    const event = record.event
    if (event.type === 'agents_update') return this.updateAgents(event.agents)
    if (
      event.type === 'extension_ui_request' ||
      event.type === 'extension_ui_timeout' ||
      event.type === 'extension_ui_closed' ||
      event.type === 'access_mode_changed' ||
      event.type === 'agent_mailbox'
    )
      return
    this.publish({ ...this.value, chat: applyEvent(this.value.chat, event) })
  }
  refresh(): Promise<void> {
    if (this.reading) return this.reading
    const request = this.readMemberHistory ? this.readMemberHistory() : this.bridge.getAgentSnapshot(this.agentId)
    this.reading = request
      .then((snapshot: Snapshot) => {
        if (this.closed) return
        const generation = snapshot.agent?.executionGeneration
        const newer =
          (this.value.agent?.executionGeneration ?? 0) > (generation ?? 0) ||
          this.pending.some(
            (record) =>
              generation !== undefined &&
              record.executionGeneration !== undefined &&
              record.executionGeneration > generation,
          )
        const fingerprint = `${generation}:${snapshot.eventSequence ?? 0}`
        if (this.pending.length && this.recoveryFingerprint === fingerprint) {
          this.publish({ ...this.value, loading: false, error: '成员会话快照尚未包含缺失事件，请重新打开此对话。' })
          return
        }
        this.recoveryFingerprint = this.pending.length ? fingerprint : undefined
        if (newer) return
        this.executionGeneration = generation
        this.sequence = snapshot.eventSequence ?? 0
        const chat = this.readMemberHistory ? restoreMemberChat(snapshot) : restoreSnapshot(snapshot, null)
        this.publish({ chat, agent: snapshot.agent, loading: false, error: '' })
        const records = this.pending
        this.pending = []
        for (const record of records) {
          if (
            record.sessionKey !== snapshot.connection.sessionKey ||
            (record.executionGeneration !== undefined &&
              generation !== undefined &&
              record.executionGeneration !== generation)
          )
            continue
          if (record.sequence !== undefined && record.sequence > this.sequence + 1) this.pending.push(record)
          else this.apply(record)
        }
      })
      .catch((cause) => {
        if (!this.closed) this.publish({ ...this.value, loading: false, error: `无法读取成员对话：${String(cause)}` })
      })
      .finally(() => {
        this.reading = undefined
        if (!this.closed && this.pending.length && !this.value.error) void this.refresh()
      })
    return this.reading
  }
  close() {
    this.closed = true
    this.offEvent?.()
    this.offConnection?.()
    this.listeners.clear()
    this.pending = []
  }
}
