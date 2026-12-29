import type { GoalEvent } from '@pi-meme/contracts/goal'
import { isTaskContinuation } from '@pi-meme/contracts/task-progress'
import type { CollaborationEvent } from '@pi-meme/contracts/collaboration'
import type { PlanEvent } from '@pi-meme/contracts/plan'
import type { PermissionEvent } from '@pi-meme/contracts/permissions'
import { piPermissionTraceEntryType, type ToolPermissionTrace } from '@pi-meme/contracts/permission-approval'
import {
  sessionExecutionPhase,
  type PiEvent,
  type PiImage,
  type PiMessage,
  type PiRunInterval,
} from '@pi-meme/contracts/pi'
import type { ChatBranchAttachment } from '@pi-meme/contracts/chat-attachments'
import { messageAttachmentParts } from '@pi-meme/contracts/chat-attachments'
import type { Snapshot, DesktopEvent } from '@pi-meme/contracts/desktop'
import type { ChatState, ToolRun } from './types'
import { sameMessage } from './message-text'
import { completeThinkingTimings, updateLiveMessage } from './live-message'

function isToolPermissionTrace(value: unknown): value is ToolPermissionTrace {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Partial<ToolPermissionTrace>
  return (
    typeof record.toolCallId === 'string' &&
    record.toolCallId.length > 0 &&
    typeof record.outcome === 'string' &&
    typeof record.sandboxed === 'boolean'
  )
}

function readMessagePermissionTrace(message: PiMessage): ToolPermissionTrace | undefined {
  if (message.role === 'toolResult') {
    const candidate = (message as PiMessage & { permissionTrace?: unknown }).permissionTrace
    if (isToolPermissionTrace(candidate)) return candidate
    return undefined
  }
  if (message.role === 'custom' && message.customType === piPermissionTraceEntryType) {
    if (isToolPermissionTrace(message.details)) return message.details
  }
  return undefined
}

function withPermissionTrace(
  traces: Record<string, ToolPermissionTrace> | undefined,
  trace: ToolPermissionTrace,
): Record<string, ToolPermissionTrace> {
  return { ...traces, [trace.toolCallId]: trace }
}

export const emptyChat: ChatState = {
  messages: [],
  live: null,
  stream: { arguments: {}, completed: {} },
  tools: {},
  running: false,
  turnStarted: false,
  compacting: null,
  steering: [],
  followUp: [],
}

function marksTurnStarted(message: PiMessage) {
  return message.role === 'user' || message.role === 'assistant' || isTaskContinuation(message)
}

function snapshotTurnStarted(snapshot: Snapshot) {
  if (snapshot.state.retry?.kind === 'model') return true
  if (!snapshot.state.isStreaming) return false
  const last = snapshot.messages.findLast(marksTurnStarted)
  if (!last) return false
  if (last.role === 'user') return true
  // 当前运行写入的续跑或助手消息可以确认归属，避免把新一轮的运行状态套到历史回复上。
  const run = snapshot.state.runIntervals?.at(-1)
  if (run) return run.endedAt === undefined && last.timestamp >= run.startedAt
  // 较早的快照没有运行区间，末条未完成的助手消息仍属于当前工作过程。
  return last.role === 'assistant' && (last.stopReason === 'toolUse' || last.stopReason === undefined)
}

export function fromSnapshot(snapshot: Snapshot): ChatState {
  const isCompacting = Boolean(snapshot.state.isCompacting)
  const state: ChatState = {
    ...emptyChat,
    messages: snapshot.messages,
    totalMessages: snapshot.totalMessages,
    historyRevision: snapshot.historyRevision,
    historyAvailability: snapshot.historyAvailability,
    messagePage: snapshot.messagePage,
    goal: snapshot.goal,
    goalsSupported: snapshot.goalsSupported,
    legacyPlanDocument: snapshot.planState ? undefined : snapshot.planDocuments?.at(-1),
    planState: snapshot.planState,
    planCheckpoints: snapshot.planCheckpoints ?? [],
    agents: snapshot.agents ?? [],
    agentMessages: snapshot.agentMessages ?? [],
    sessionEntries: snapshot.sessionEntries,
    branchAttachments: snapshot.branchAttachments ?? [],
    skillUsages: snapshot.state.skillUsages,
    executionPhase: snapshot.state.executionPhase,
    running: sessionExecutionPhase(snapshot.state) !== 'idle',
    turnStarted: snapshotTurnStarted(snapshot),
    paused: snapshot.state.isPaused ?? false,
    queuePaused: snapshot.state.queuePaused ?? false,
    stopped: snapshot.state.stopped ?? false,
    pauseRevision: snapshot.state.pauseRevision ?? 0,
    pauseIntervals: snapshot.state.pauseIntervals ?? [],
    runIntervals: snapshot.state.runIntervals ?? [],
    generationMetrics: snapshot.state.generationMetrics
      ? { ...snapshot.state.generationMetrics, receivedAt: performance.now() }
      : undefined,
    activeMode: snapshot.state.activeMode,
    compacting: isCompacting ? { active: true } : null,
    retry: snapshot.state.retry,
    recovery: snapshot.state.recovery,
    compactionError: snapshot.state.compactionError,
    composerHint: snapshot.state.composerHint,
    tools: {},
    permissionTraces: undefined,
  }
  let traces: Record<string, ToolPermissionTrace> | undefined
  for (const message of snapshot.messages) {
    const trace = readMessagePermissionTrace(message)
    if (trace) traces = withPermissionTrace(traces, trace)
    if (message.role === 'assistant') {
      for (const part of message.content) {
        if (part.type === 'toolCall') {
          state.tools[part.id] = {
            id: part.id,
            name: part.name,
            args: part.arguments,
            ...(traces?.[part.id] ? { permissionTrace: traces[part.id] } : {}),
            status: 'running',
          }
        }
      }
    }
    if (message.role === 'toolResult') {
      const toolTrace = trace ?? state.tools[message.toolCallId]?.permissionTrace ?? traces?.[message.toolCallId]
      state.tools[message.toolCallId] = {
        ...state.tools[message.toolCallId],
        id: message.toolCallId,
        name: message.toolName,
        source: message.source,
        sourceEntry: message.sourceEntry,
        result: { content: message.content, details: message.details },
        durationMs: message.durationMs,
        ...(toolTrace ? { permissionTrace: toolTrace } : {}),
        status: message.isError ? 'error' : 'success',
      }
    }
  }
  if (traces) {
    state.permissionTraces = traces
    for (const [toolCallId, trace] of Object.entries(traces)) {
      const existing = state.tools[toolCallId]
      if (existing && !existing.permissionTrace) existing.permissionTrace = trace
    }
  }
  for (const message of snapshot.messages) {
    if (message.role === 'toolResult') restoreNestedTools(state, message)
  }
  return state
}

function extractMessageAttachments(message: PiMessage): ChatBranchAttachment[] {
  if (message.role !== 'user') return []
  const entryId = message.sourceEntry?.id ?? String(message.timestamp)
  let text = ''
  const images: PiImage[] = []
  if (typeof message.content === 'string') {
    text = message.content
  } else if (Array.isArray(message.content)) {
    for (const part of message.content) {
      if (part && typeof part === 'object' && 'type' in part) {
        if (part.type === 'text' && 'text' in part && typeof part.text === 'string') text += part.text
        else if (part.type === 'image' && 'data' in part && 'mimeType' in part) images.push(part)
      }
    }
  }
  const { attachments: files } = messageAttachmentParts(text)
  const result: ChatBranchAttachment[] = []
  for (let i = 0; i < files.length; i++) {
    result.push({
      id: `${entryId}:file:${i}`,
      entryId,
      name: files[i].name,
      path: files[i].path,
    })
  }
  for (let i = 0; i < images.length; i++) {
    result.push({
      id: `${entryId}:image:${i}`,
      entryId,
      name: '图片',
      image: images[i],
    })
  }
  return result
}

function restoreNestedTools(
  state: ChatState,
  message: Extract<import('@pi-meme/contracts/pi').PiMessage, { role: 'toolResult' }>,
) {
  const interactions = new Map(message.nestedInteractions?.map((interaction) => [interaction.id, interaction]))
  const calls = new Map<string, ToolRun>(
    (message.nestedCalls?.calls ?? []).map((call) => [
      call.id,
      {
        id: call.id,
        name: call.name,
        args: call.arguments,
        durationMs: call.durationMs,
        result:
          call.status !== 'ok' ? { content: [{ type: 'text', text: call.error ?? '内部调用未完成' }] } : undefined,
        status: call.status === 'ok' ? 'success' : 'error',
      },
    ]),
  )
  for (const interaction of interactions.values())
    calls.set(interaction.id, { ...calls.get(interaction.id), ...interaction })
  for (const call of calls.values()) {
    const previous = state.tools[call.id]
    const saved = interactions.get(call.id)
    const knownParent = (id: string | undefined) =>
      id !== undefined && id !== call.id && (id === message.toolCallId || calls.has(id) || Boolean(state.tools[id]))
    const recordedParent = saved?.parentToolCallId ?? previous?.parentToolCallId
    let parentToolCallId = knownParent(recordedParent) ? recordedParent : undefined
    // SDK 达到嵌套记录上限时可能省略中间调用，仍将交互挂到最近的可见祖先。
    let ancestor = call.id
    while (!parentToolCallId && ancestor.includes('/')) {
      ancestor = ancestor.slice(0, ancestor.lastIndexOf('/'))
      if (knownParent(ancestor)) parentToolCallId = ancestor
    }
    const permissionTrace = previous?.permissionTrace ?? state.permissionTraces?.[call.id]
    state.tools[call.id] = {
      ...previous,
      ...call,
      parentToolCallId: parentToolCallId ?? message.toolCallId,
      args: saved?.args ?? previous?.args ?? call.args,
      result: saved?.result ?? previous?.result ?? call.result,
      durationMs: previous?.durationMs ?? call.durationMs,
      ...(permissionTrace ? { permissionTrace } : {}),
    }
  }
}

function mergeRunIntervals(current: PiRunInterval[] | undefined, incoming: PiRunInterval[] | undefined) {
  if (!incoming) return current
  const intervals = new Map(current?.map((interval) => [interval.startedAt, interval]))
  for (const interval of incoming) {
    const previous = intervals.get(interval.startedAt)
    intervals.set(interval.startedAt, { ...interval, endedAt: previous?.endedAt ?? interval.endedAt })
  }
  return [...intervals.values()].sort((a, b) => a.startedAt - b.startedAt)
}

export function applyEvent(
  state: ChatState,
  event: PiEvent | PermissionEvent | PlanEvent | CollaborationEvent | GoalEvent,
): ChatState {
  if ('generationMetrics' in event)
    state = {
      ...state,
      generationMetrics: event.generationMetrics
        ? { ...event.generationMetrics, receivedAt: performance.now() }
        : undefined,
    }
  switch (event.type) {
    case 'execution_phase':
      return {
        ...state,
        executionPhase: event.phase,
        running: event.phase !== 'idle',
        turnStarted: event.phase === 'submitting' ? false : state.turnStarted,
      }
    case 'agents_update': {
      const root = event.agents.find((agent) => agent.depth === 0 && agent.agentId === agent.rootAgentId)
      const active = root && ['starting', 'running', 'waiting_children', 'waiting_input'].includes(root.status)
      return {
        ...state,
        agents: event.agents,
        agentMessages: event.agentMessages ?? state.agentMessages,
        activeMode: active ? root.mode : undefined,
      }
    }
    case 'agent_mailbox':
      return state.agentMessages?.some((message) => message.id === event.message.id)
        ? state
        : { ...state, agentMessages: [...(state.agentMessages ?? []), event.message] }
    case 'turn_changes_update':
    case 'history_rewound':
    case 'session_saved':
    case 'session_info_changed':
    case 'service_tier_update':
    case 'access_mode_changed':
    case 'task_mode_changed':
    case 'session_permission_rules_changed':
      return state
    case 'permission_trace': {
      if (!isToolPermissionTrace(event.trace)) return state
      const { trace } = event
      const existing = state.tools[trace.toolCallId]
      return {
        ...state,
        permissionTraces: withPermissionTrace(state.permissionTraces, trace),
        ...(existing ? { tools: { ...state.tools, [trace.toolCallId]: { ...existing, permissionTrace: trace } } } : {}),
      }
    }
    case 'goal_updated':
      return { ...state, goal: event.goal, composerHint: undefined }
    case 'goal_cleared':
      return state.goal?.goalId === event.goalId ? { ...state, goal: undefined } : state
    case 'plan_state_changed': {
      if (state.planState && state.planState.revision >= event.state.revision) return state
      return {
        ...state,
        planState: event.state,
        legacyPlanDocument: undefined,
        planCheckpoints:
          event.state.document && event.state.sourceEntryId
            ? [
                ...(state.planCheckpoints ?? []).filter((item) => item.sourceEntryId !== event.state.sourceEntryId),
                {
                  document: event.state.document,
                  sourceEntryId: event.state.sourceEntryId,
                  rootToolCallId: event.state.rootToolCallId,
                },
              ]
            : state.planCheckpoints,
      }
    }
    case 'plan_saved': {
      if (state.planState) return state
      const current = state.legacyPlanDocument
      if (current?.id === event.document.id && current.revision >= event.document.revision) return state
      return { ...state, legacyPlanDocument: event.document }
    }
    case 'recovery_start': {
      const removed = new Set(event.removedMessageTimestamps)
      const failed = new Set(
        state.messages.flatMap((message) =>
          message.role === 'assistant' && message.stopReason === 'error' && removed.has(message.timestamp)
            ? [message.timestamp]
            : [],
        ),
      )
      return {
        ...state,
        messages: state.messages.flatMap((message) => {
          if (message.role === 'assistant' && message.stopReason === 'error' && failed.has(message.timestamp)) return []
          if (!message.retryFailures?.some((failure) => removed.has(failure.timestamp))) return [message]
          return [
            { ...message, retryFailures: message.retryFailures.filter((failure) => !removed.has(failure.timestamp)) },
          ]
        }),
        sessionEntries: state.sessionEntries
          ? {
              ...state.sessionEntries,
              entries: state.sessionEntries.entries.map((entry) =>
                entry.role === 'assistant' && entry.messageTimestamp !== undefined && failed.has(entry.messageTimestamp)
                  ? { ...entry, display: false }
                  : entry,
              ),
            }
          : undefined,
        live: null,
        stream: emptyChat.stream,
        retry: undefined,
        recovery: undefined,
      }
    }
    case 'agent_start':
      return {
        ...state,
        running: state.executionPhase === undefined || state.running,
        recovery: undefined,
        compactionError: undefined,
        composerHint: undefined,
        runIntervals: mergeRunIntervals(state.runIntervals, event.runIntervals),
      }
    case 'composer_hint':
      return { ...state, composerHint: event.text || undefined }
    case 'agent_end':
    case 'turn_start':
      return state
    case 'compaction_start':
      return {
        ...state,
        running: state.executionPhase === undefined || state.running,
        compacting: { active: true },
        compactionError: undefined,
      }
    case 'compaction_end':
      return {
        ...state,
        compacting: null,
        compactionError: event.aborted ? undefined : event.errorMessage,
        retry: state.retry?.kind === 'summary' ? undefined : state.retry,
      }
    case 'auto_retry_start':
    case 'summarization_retry_scheduled': {
      const failedRequest =
        event.type === 'auto_retry_start'
          ? (state.live ?? state.messages.findLast((message) => message.role === 'assistant'))
          : undefined
      return {
        ...state,
        running: state.executionPhase === undefined || state.running,
        turnStarted: state.turnStarted || event.type === 'auto_retry_start',
        compactionError: event.type === 'summarization_retry_scheduled' ? undefined : state.compactionError,
        retry: {
          kind: event.type === 'auto_retry_start' ? 'model' : 'summary',
          attempt: event.attempt,
          maxAttempts: event.maxAttempts,
          delayMs: event.delayMs,
          errorMessage: event.errorMessage,
          ...(failedRequest?.role === 'assistant' &&
          failedRequest.stopReason === 'error' &&
          (!failedRequest.errorMessage || failedRequest.errorMessage === event.errorMessage)
            ? { failedRequestTimestamp: failedRequest.timestamp }
            : {}),
        },
      }
    }
    case 'auto_retry_end':
      return { ...state, retry: state.retry?.kind === 'model' ? undefined : state.retry }
    case 'summarization_retry_finished':
      return { ...state, retry: state.retry?.kind === 'summary' ? undefined : state.retry }
    case 'summarization_retry_attempt_start':
      return state
    case 'agent_settled':
      return {
        ...state,
        runIntervals: mergeRunIntervals(state.runIntervals, event.runIntervals),
        running: state.executionPhase !== undefined && state.running,
        turnStarted: false,
        activeMode: undefined,
        compacting: null,
        retry: undefined,
        recovery: event.recovery,
        live: null,
        stream: emptyChat.stream,
      }
    case 'pause_update':
      if (event.revision < (state.pauseRevision ?? 0)) return state
      return {
        ...state,
        paused: event.isPaused,
        queuePaused: event.queuePaused,
        pauseRevision: event.revision,
        pauseIntervals: event.pauseIntervals ?? state.pauseIntervals,
      }
    case 'skill_usage_update':
      return { ...state, skillUsages: event.usages }
    case 'queue_update':
      return { ...state, steering: event.steering, followUp: event.followUp }
    case 'stop_update':
      return { ...state, stopped: event.stopped }
    case 'message_start':
      if (event.message.role !== 'assistant') return state
      if (state.messages.some((message) => sameMessage(message, event.message)))
        return state.running && !state.turnStarted ? { ...state, turnStarted: true } : state
      return { ...state, live: event.message, turnStarted: state.running, stream: { arguments: {}, completed: {} } }
    case 'message_update':
      return state.live ? { ...state, ...updateLiveMessage(state.live, state.stream, event) } : state
    case 'message_end': {
      let message: PiMessage = event.source ? { ...event.message, source: event.source } : event.message
      const index = state.messages.findIndex((message) => sameMessage(message, event.message))
      if (message.role === 'assistant') {
        const liveTimings = state.live && sameMessage(state.live, message) ? state.live.thinkingTimings : undefined
        const thinkingTimings = completeThinkingTimings(
          message.thinkingTimings ?? liveTimings ?? state.messages[index]?.thinkingTimings,
          event.emittedAt ?? message.completedAt ?? Date.now(),
        )
        if (thinkingTimings) message = { ...message, thinkingTimings }
      }
      const messages = [...state.messages]
      if (index === -1) messages.push(message)
      else {
        message = {
          ...message,
          sourceEntry: message.sourceEntry ?? messages[index]?.sourceEntry,
          source: message.source ?? messages[index]?.source,
          completedAt: message.completedAt ?? messages[index]?.completedAt,
          retryFailures: message.retryFailures ?? messages[index]?.retryFailures,
        }
        messages[index] = message
      }
      const next: ChatState = {
        ...state,
        messages,
        runIntervals: mergeRunIntervals(state.runIntervals, event.runIntervals),
        turnStarted: state.turnStarted || (state.running && index === -1 && marksTurnStarted(message)),
        live: event.message.role === 'assistant' ? null : state.live,
        stream: event.message.role === 'assistant' ? emptyChat.stream : state.stream,
      }
      if (message.role === 'custom' && message.customType === piPermissionTraceEntryType) {
        const trace = readMessagePermissionTrace(message)
        if (trace) {
          next.permissionTraces = withPermissionTrace(state.permissionTraces, trace)
          const existing = state.tools[trace.toolCallId]
          if (existing) next.tools = { ...state.tools, [trace.toolCallId]: { ...existing, permissionTrace: trace } }
        }
      }
      if (message.role === 'toolResult') {
        const trace =
          readMessagePermissionTrace(message) ??
          state.tools[message.toolCallId]?.permissionTrace ??
          state.permissionTraces?.[message.toolCallId]
        if (trace) next.permissionTraces = withPermissionTrace(state.permissionTraces, trace)
        next.tools = {
          ...state.tools,
          [message.toolCallId]: {
            ...state.tools[message.toolCallId],
            id: message.toolCallId,
            name: message.toolName,
            source: message.source,
            sourceEntry: message.sourceEntry,
            result: { content: message.content, details: message.details },
            durationMs: message.durationMs ?? state.tools[message.toolCallId]?.durationMs,
            ...(trace ? { permissionTrace: trace } : {}),
            status: message.isError ? 'error' : 'success',
          },
        }
      }
      if (message.role === 'toolResult') restoreNestedTools(next, message)
      if (message.role === 'user') {
        const added = extractMessageAttachments(message)
        if (added.length) {
          const existingIds = new Set((state.branchAttachments ?? []).map((a) => a.id))
          const newItems = added.filter((a) => !existingIds.has(a.id))
          if (newItems.length) {
            next.branchAttachments = [...(state.branchAttachments ?? []), ...newItems]
          }
        }
      }
      return next
    }
    case 'tool_execution_start':
    case 'tool_execution_update':
    case 'tool_execution_end': {
      const id = event.toolCallId
      const previous = state.tools[id]
      if (previous && previous.status !== 'running' && event.type !== 'tool_execution_end') return state
      return {
        ...state,
        turnStarted: state.turnStarted || (state.running && event.type !== 'tool_execution_end'),
        tools: {
          ...state.tools,
          [id]: {
            ...previous,
            id,
            name: event.toolName,
            source: event.source ?? previous?.source,
            parentToolCallId: event.parentToolCallId ?? previous?.parentToolCallId,
            startedAt:
              event.startedAt ??
              previous?.startedAt ??
              (event.type === 'tool_execution_start' ? (event.emittedAt ?? Date.now()) : undefined),
            durationMs:
              event.type === 'tool_execution_end' ? (event.durationMs ?? previous?.durationMs) : previous?.durationMs,
            ...(previous?.permissionTrace || state.permissionTraces?.[id]
              ? { permissionTrace: previous?.permissionTrace ?? state.permissionTraces?.[id] }
              : {}),
            args: event.type === 'tool_execution_end' ? previous?.args : event.args,
            result:
              event.type === 'tool_execution_end'
                ? event.result
                : event.type === 'tool_execution_update'
                  ? event.partialResult
                  : previous?.result,
            status: event.type === 'tool_execution_end' ? (event.isError ? 'error' : 'success') : 'running',
          },
        },
      }
    }
  }
}

export function restoreSnapshot(snapshot: Snapshot, buffered: DesktopEvent[] | null): ChatState {
  let next = fromSnapshot(snapshot)
  const events = [
    ...(snapshot.events ?? []),
    ...(buffered ?? []).filter(
      (record) =>
        record.sequence === undefined ||
        snapshot.eventSequence === undefined ||
        record.sequence > snapshot.eventSequence,
    ),
  ]
  const sequences = new Set<number>()
  for (const record of events) {
    if (record.generation !== snapshot.connection.generation) continue
    if (
      snapshot.agent &&
      record.executionGeneration !== undefined &&
      record.executionGeneration !== snapshot.agent.executionGeneration
    )
      continue
    if (record.sessionKey && record.sessionKey !== snapshot.connection.sessionKey) continue
    if (record.sequence !== undefined) {
      if (sequences.has(record.sequence)) continue
      sequences.add(record.sequence)
    }
    if (
      record.generation === snapshot.connection.generation &&
      record.event.type !== 'extension_ui_request' &&
      record.event.type !== 'extension_ui_timeout' &&
      record.event.type !== 'extension_ui_closed'
    ) {
      next = applyEvent(next, record.event)
    }
  }
  return next
}
