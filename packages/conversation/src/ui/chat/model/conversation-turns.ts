import { readTaskProgress } from '@pi-meme/contracts/task-progress'
import { messageText } from './message-text'
import { nestedTools, toolTreeIndex } from './nested-tools'
import { retainTurns, sameItems } from './stable-turns'
import { piPermissionTraceEntryType } from '@pi-meme/contracts/permission-approval'
import type { PiImage, PiMessage, PiRunInterval, PiTurnOrigin } from '@pi-meme/contracts/pi'
import type { ActivityItem, AgentStatusEvent, ChatState, TurnActivity, TurnChunk } from './types'

type RawTurnItem =
  | { kind: 'activity'; item: TurnActivity }
  | { kind: 'text'; id: string; text: string; message?: PiMessage }
  | { kind: 'agent_status'; item: AgentStatusEvent }
type GroupBoundary = { last: boolean; timestamp?: number; assigned: ReadonlySet<string> }
const emptyCompleted: Record<number, boolean> = {}
const emptyIntervals: readonly PiRunInterval[] = []
const emptyStatuses: Array<Extract<TurnChunk, { type: 'agent_status' }>> = []
const emptyChanges: Array<Extract<TurnChunk, { type: 'model_change' }>> = []

function sameOrigin(left?: PiTurnOrigin, right?: PiTurnOrigin) {
  if (left === right) return true
  if (!left || !right) return false
  return (
    left.kind === right.kind &&
    left.triggerEntryId === right.triggerEntryId &&
    left.triggerCustomType === right.triggerCustomType &&
    left.teamId === right.teamId &&
    left.reason === right.reason &&
    sameItems(left.postSeqs ?? [], right.postSeqs ?? [])
  )
}

function crossesOriginBoundary(current: PiTurnOrigin | undefined, next: PiTurnOrigin | undefined) {
  if (!next) return false
  if (next.kind === 'swarm_continuation') {
    if (current?.kind !== 'swarm_continuation') return true
    if (next.triggerEntryId || current.triggerEntryId) return next.triggerEntryId !== current.triggerEntryId
    return !sameOrigin(current, next)
  }
  return current?.kind === 'swarm_continuation'
}

/** 按交互轮次（Turn）聚合整个对话流中的所有思考、工具调用与最终文本 */
export function groupConversationTurns(
  messages: PiMessage[],
  liveMessage: PiMessage | null,
  toolsMap: ChatState['tools'],
  isAgentRunning: boolean,
  completed: Record<number, boolean> = {},
  agentStatuses: Array<Extract<TurnChunk, { type: 'agent_status' }>> = [],
  runIntervals: readonly PiRunInterval[] = [],
  modelChanges: Array<Extract<TurnChunk, { type: 'model_change' }>> = [],
  modelRetry?: ChatState['retry'],
  messageOffset = 0,
  boundary?: GroupBoundary,
): TurnChunk[] {
  // Pi 的 get_messages 会把 compactionSummary 与 branchSummary 强制放在数组首位作为模型上下文。
  // 但其真实 timestamp 记录了压缩发生的真实时刻。按 timestamp 稳定排序，
  // 确保压缩卡片精准呈现在发生压缩的时序位置（即最后一条 Pi 消息下方、输入框上方），而非会话最顶部。
  // 没有 timestamp 的消息沿用前一条的排序键，保持原有相对位置，避免被排到会话最前。
  const baseMessages: PiMessage[] = liveMessage ? [...messages, liveMessage] : [...messages]
  let sortKey = 0
  const allMessages = baseMessages
    .map((message) => {
      if (typeof message.timestamp === 'number') sortKey = message.timestamp
      return { message, sortKey }
    })
    .sort((a, b) => a.sortKey - b.sortKey)
    .map((entry) => entry.message)
  const chunks: TurnChunk[] = []

  const assignedToolIds = boundary?.assigned ?? assignedTools(allMessages)
  const unassignedTools: ActivityItem[] = (boundary?.last === false ? [] : toolTreeIndex(toolsMap).values)
    .filter((t) => !t.parentToolCallId && !assignedToolIds.has(t.id))
    .map((t) => ({
      id: t.id,
      type: 'tool' as const,
      name: t.name,
      source: t.source,
      sourceEntry: t.sourceEntry,
      args: t.args,
      result: t.result,
      startedAt: t.startedAt,
      durationMs: t.durationMs,
      ...(t.permissionTrace ? { permissionTrace: t.permissionTrace } : {}),
      status: t.status,
      children: nestedTools(t.id, toolsMap),
    }))

  let turnItems: RawTurnItem[] = []
  let liveStartIndex: number | undefined
  let sourceMessages: PiMessage[] = []
  let turnImages: Array<PiImage & { id?: string }> = []
  let turnErrorMessage: string | undefined
  let turnStartTimestamp: number | undefined
  let turnEndTimestamp: number | undefined
  let turnKey = ''
  let turnOrigin: PiTurnOrigin | undefined
  // 压缩、模型变更和可见自定义消息仍切开展示段；分叉始终保留打开这轮的用户消息。
  let userMessageTimestamp: number | undefined
  let userEntryId: string | undefined

  const flushTurn = (isLastTurn: boolean, boundary?: number) => {
    if (isLastTurn && isAgentRunning && modelRetry?.kind === 'model') {
      const message = modelRetry.errorMessage.trim()
      const lastRequest = sourceMessages.findLast((source) => source !== liveMessage)
      const failure = turnItems.findLast(
        (entry) =>
          entry.kind === 'activity' &&
          entry.item.type === 'model_request_failure' &&
          (modelRetry.failedRequestTimestamp === undefined
            ? (entry.item.timestamp ?? 0) >= (lastRequest?.timestamp ?? 0) && entry.item.message === message
            : entry.item.timestamp === modelRetry.failedRequestTimestamp),
      )
      if (failure?.kind === 'activity' && failure.item.type === 'model_request_failure') {
        failure.item.retry = modelRetry
      } else if (message) {
        // 重连快照可能已省略被重试的消息。把该次失败放在当前请求的流式内容之前。
        turnItems.splice(liveStartIndex ?? turnItems.length, 0, {
          kind: 'activity',
          item: { id: `model-retry-${modelRetry.attempt}`, type: 'model_request_failure', message, retry: modelRetry },
        })
      }
    }
    if (isLastTurn && unassignedTools.length > 0) {
      for (const toolItem of unassignedTools) {
        turnItems.push({ kind: 'activity', item: toolItem })
      }
    }

    const isLive = isLastTurn && (isAgentRunning || Boolean(liveMessage))
    const lastItemIndex = turnItems.findLastIndex((entry) => entry.kind !== 'agent_status')
    const lastItem = turnItems[lastItemIndex]
    const precedingItem = turnItems[lastItemIndex - 1]
    // 终止失败之前已生成的正文仍可复制和分叉，失败原因紧接该段正文。
    if (
      !isLive &&
      lastItem?.kind === 'activity' &&
      lastItem.item.type === 'model_request_failure' &&
      precedingItem?.kind === 'text' &&
      precedingItem.message === sourceMessages.at(-1)
    ) {
      lastItem.item.afterFinalText = true
    }
    const lastWorkIdx = turnItems.findLastIndex(
      (entry) =>
        entry.kind === 'activity' && !(entry.item.type === 'model_request_failure' && entry.item.afterFinalText),
    )

    const activities: TurnActivity[] = []
    const finalTextParts: string[] = []
    let finalTextId: string | undefined
    const inlineStatuses: AgentStatusEvent[] = []
    const textBoundaries = new Map<AgentStatusEvent, number>()
    let finalTextLength = 0
    for (let i = 0; i < turnItems.length; i++) {
      const item = turnItems[i]!
      if (item.kind === 'activity') {
        activities.push(item.item)
      } else if (item.kind === 'agent_status') {
        const status: AgentStatusEvent = { ...item.item }
        // 锚点来自本轮原始时序，不能让迟到状态把最后的正文变成工作项。
        if (finalTextParts.length) textBoundaries.set(status, finalTextLength)
        else if (activities.length) status.afterActivityId = activities.at(-1)!.id
        inlineStatuses.push(status)
      } else if (i <= lastWorkIdx) {
        if (item.text.trim()) activities.push({ id: item.id, type: 'narration', text: item.text.trim() })
      } else if (item.text) {
        if (!finalTextId && item.text.trim()) finalTextId = item.id
        if (finalTextParts.length) finalTextLength += 2
        finalTextParts.push(item.text)
        finalTextLength += item.text.length
      }
    }

    const untrimmedFinalText = finalTextParts.join('\n\n')
    const finalText = untrimmedFinalText.trim()
    const trimmedStart = untrimmedFinalText.length - untrimmedFinalText.trimStart().length
    for (const [status, offset] of textBoundaries)
      status.afterFinalTextLength = Math.max(0, Math.min(finalText.length, offset - trimmedStart))
    const finalReplyMessages = [
      ...new Set(
        turnItems
          .slice(lastWorkIdx + 1)
          .flatMap((item) => (item.kind === 'text' && item.message ? [item.message] : [])),
      ),
    ]
    const hasWorkOrText = activities.length > 0 || inlineStatuses.length > 0 || Boolean(finalText)

    if (hasWorkOrText || isLive) {
      const run = runIntervals.findLast(
        (interval) =>
          turnStartTimestamp !== undefined &&
          interval.startedAt < (boundary ?? Infinity) &&
          (interval.endedAt ?? Infinity) > turnStartTimestamp,
      )
      const hasPendingTools = activities.some(
        (item) => (item.type === 'tool' || item.type === undefined) && item.status === 'running',
      )
      const finishedAt =
        run?.endedAt !== undefined
          ? Math.min(run.endedAt, boundary ?? Infinity)
          : hasPendingTools
            ? undefined
            : turnEndTimestamp
      const durationMs =
        turnStartTimestamp !== undefined && finishedAt !== undefined
          ? Math.max(0, finishedAt - turnStartTimestamp)
          : undefined
      const replyMessage = finalReplyMessages.at(-1)
      const repliedAt = replyMessage?.completedAt ?? replyMessage?.timestamp ?? turnEndTimestamp

      const attachUserOrigin = turnOrigin?.kind !== 'swarm_continuation'
      chunks.push({
        type: 'assistant_turn',
        activities,
        ...(inlineStatuses.length ? { agentStatuses: inlineStatuses } : {}),
        finalText,
        ...(finalTextId ? { finalTextId } : {}),
        sourceMessages,
        finalReplyMessages,
        images: turnImages,
        errorMessage: turnErrorMessage,
        durationMs,
        startedAt: turnStartTimestamp,
        ...(attachUserOrigin && typeof userMessageTimestamp === 'number'
          ? { userTimestamp: userMessageTimestamp }
          : {}),
        ...(attachUserOrigin && userEntryId ? { userEntryId } : {}),
        ...(repliedAt !== undefined ? { repliedAt } : {}),
        ...(turnOrigin ? { origin: turnOrigin } : {}),
        isLive,
        key: turnKey || `turn-assistant-${chunks.length}`,
      })
    }

    turnItems = []
    liveStartIndex = undefined
    sourceMessages = []
    turnImages = []
    turnErrorMessage = undefined
    turnStartTimestamp = undefined
    turnEndTimestamp = undefined
    turnKey = ''
    turnOrigin = undefined
  }

  const retryFailures = allMessages.flatMap((message) => message.retryFailures ?? [])
  const receivedEntryIds = new Set<string>()
  if (retryFailures.length) {
    for (const message of allMessages)
      if (message.role === 'assistant' && message.sourceEntry) receivedEntryIds.add(message.sourceEntry.id)
  }
  let timelineKey = 0
  const timeline = [
    ...allMessages.map((message) => {
      if (typeof message.timestamp === 'number') timelineKey = message.timestamp
      return { type: 'message' as const, message, timestamp: timelineKey }
    }),
    ...retryFailures.flatMap((failure) =>
      receivedEntryIds.has(failure.entryId)
        ? []
        : [{ type: 'model_request_failure' as const, failure, timestamp: failure.timestamp }],
    ),
    ...agentStatuses.map((status) => ({ type: 'status' as const, status, timestamp: status.timestamp })),
    ...modelChanges.map((change) => ({ type: 'model_change' as const, change, timestamp: change.timestamp })),
  ].sort((a, b) => a.timestamp - b.timestamp)
  for (let i = 0; i < timeline.length; i++) {
    const item = timeline[i]!
    if (item.type === 'status') {
      // 没有可归属的用户轮次或助手内容时保留独立历史事件；正常状态融入这一轮过程。
      if (!turnKey && !turnItems.length && userMessageTimestamp === undefined) chunks.push(item.status)
      else turnItems.push({ kind: 'agent_status', item: item.status })
      continue
    }
    if (item.type === 'model_change') {
      flushTurn(false, item.timestamp)
      chunks.push(item.change)
      continue
    }
    if (item.type === 'model_request_failure') {
      const { entryId, timestamp, errorMessage } = item.failure
      turnKey ||= `turn-init-${timestamp}`
      turnStartTimestamp ??= timestamp
      turnEndTimestamp = Math.max(turnEndTimestamp ?? 0, timestamp)
      turnItems.push({
        kind: 'activity',
        item: { id: `model-request-${entryId}`, type: 'model_request_failure', timestamp, message: errorMessage },
      })
      continue
    }
    const msg = item.message
    if (!msg || msg.role === 'system') continue
    if (msg.role === 'custom' && (!msg.display || msg.customType === piPermissionTraceEntryType)) continue

    if (msg.role === 'user') {
      flushTurn(false, msg.timestamp)
      chunks.push({
        type: 'user',
        message: msg,
        key: msg.sourceEntry?.promptRequestId ?? `user-${msg.timestamp ?? i}-${i + messageOffset}`,
      })
      turnKey = `turn-${msg.timestamp ?? i}-${i + messageOffset}`
      turnStartTimestamp = msg.timestamp
      userMessageTimestamp = typeof msg.timestamp === 'number' ? msg.timestamp : undefined
      userEntryId = msg.sourceEntry?.id
      continue
    }

    if (msg.role === 'compactionSummary' || msg.role === 'branchSummary') {
      flushTurn(false, msg.timestamp)
      chunks.push({
        type: 'compaction',
        kind: msg.role === 'compactionSummary' ? 'compaction' : 'branch_summary',
        summary: msg.summary,
        tokensBefore: 'tokensBefore' in msg ? msg.tokensBefore : undefined,
        timestamp: msg.timestamp,
        key: `${msg.role}-${msg.timestamp ?? i}-${i}`,
      })
      turnKey = `turn-${msg.timestamp ?? i}-${i}`
      turnStartTimestamp = msg.timestamp
      continue
    }

    if (msg.role === 'custom') {
      flushTurn(false, msg.timestamp)
      chunks.push({ type: 'custom', message: msg, key: `custom-${msg.timestamp ?? i}-${i}` })
      continue
    }

    if (msg.role === 'toolResult') {
      // Older snapshots may lack source metadata on the user message. The committed tool result carries its native ID.
      if (turnOrigin?.kind !== 'swarm_continuation' && msg.turnOrigin?.kind !== 'swarm_continuation') {
        userEntryId ??= readTaskProgress(msg)?.userEntryId
      }
      if (msg.timestamp) {
        turnEndTimestamp = Math.max(turnEndTimestamp || 0, msg.timestamp)
      }
      continue
    }

    if (crossesOriginBoundary(turnOrigin, msg.turnOrigin)) {
      if (turnItems.length > 0 || sourceMessages.length > 0) flushTurn(false, msg.timestamp)
      else {
        turnKey = ''
        turnStartTimestamp = undefined
        turnEndTimestamp = undefined
      }
    }
    if (msg.turnOrigin && !turnOrigin) {
      turnOrigin = msg.turnOrigin
      if (msg.turnOrigin.kind === 'swarm_continuation') {
        turnKey = msg.turnOrigin.triggerEntryId
          ? `turn-swarm-${msg.turnOrigin.triggerEntryId}`
          : `turn-swarm-${msg.timestamp ?? i}-${i + messageOffset}`
      }
    }

    if (!turnKey) {
      turnKey = `turn-init-${msg.timestamp ?? i}`
    }

    if (msg.timestamp) {
      if (!turnStartTimestamp) turnStartTimestamp = msg.timestamp
      turnEndTimestamp = Math.max(turnEndTimestamp || 0, msg.completedAt ?? msg.timestamp)
    }

    if (msg === liveMessage) liveStartIndex = turnItems.length

    if (msg.role === 'bashExecution') {
      turnItems.push({
        kind: 'activity',
        item: {
          id: String(msg.timestamp ?? `bash-${i}`),
          type: 'tool',
          name: 'bash',
          command: msg.command,
          output: messageText(msg),
          status: !msg.cancelled && typeof msg.exitCode === 'number' && msg.exitCode !== 0 ? 'error' : 'success',
        },
      })
      continue
    }

    if (msg.role === 'assistant') {
      const assistantIndex = sourceMessages.length
      sourceMessages.push(msg)
      turnErrorMessage =
        msg.stopReason === 'aborted'
          ? undefined
          : msg.errorMessage?.trim() || (msg.stopReason === 'error' ? '未知错误' : undefined)
      if (Array.isArray(msg.content)) {
        for (let pIdx = 0; pIdx < msg.content.length; pIdx++) {
          const part = msg.content[pIdx]!
          if (part.type === 'toolCall' && part.id) {
            const toolRun = toolsMap[part.id]
            const argsStreaming = msg === liveMessage && isAgentRunning && !completed[pIdx] && !toolRun
            turnItems.push({
              kind: 'activity',
              item: {
                id: part.id,
                type: 'tool',
                name: part.name,
                source: toolRun?.source,
                sourceEntry: toolRun?.sourceEntry,
                args: part.arguments,
                result: toolRun?.result,
                startedAt: toolRun?.startedAt,
                durationMs: toolRun?.durationMs,
                ...(argsStreaming ? { argsStreaming: true } : {}),
                ...(toolRun?.permissionTrace ? { permissionTrace: toolRun.permissionTrace } : {}),
                children: nestedTools(part.id, toolsMap),
                status: toolRun?.status || (isAgentRunning ? 'running' : 'success'),
              },
            })
          } else if (part.type === 'thinking') {
            if (part.thinking?.trim()) {
              turnItems.push({
                kind: 'activity',
                item: {
                  id: `thinking-${msg.timestamp ?? i}-${pIdx}`,
                  type: 'thinking',
                  thinking: part.thinking,
                  startedAt: msg.thinkingTimings?.[pIdx]?.startedAt,
                  durationMs: msg.thinkingTimings?.[pIdx]?.durationMs,
                  status: msg === liveMessage && isAgentRunning && !completed[pIdx] ? 'running' : 'success',
                },
              })
            }
          } else if (part.type === 'text') {
            if (part.text) {
              turnItems.push({
                kind: 'text',
                id: `text-${msg.timestamp ?? 'm'}-${assistantIndex}-${pIdx}`,
                text: part.text,
                message: msg,
              })
            }
          }
        }
      } else if (typeof msg.content === 'string') {
        if (msg.content) {
          turnItems.push({
            kind: 'text',
            id: `text-${msg.timestamp ?? 'm'}-${assistantIndex}-0`,
            text: msg.content,
            message: msg,
          })
        }
      }
      if (turnErrorMessage) {
        turnItems.push({
          kind: 'activity',
          item: {
            id: `model-request-${msg.sourceEntry?.id ?? `${msg.timestamp}-${assistantIndex}`}`,
            type: 'model_request_failure',
            timestamp: msg.timestamp,
            message: turnErrorMessage,
          },
        })
      }
    }
  }

  flushTurn(boundary?.last ?? true, boundary?.timestamp)
  const grouped: TurnChunk[] = []
  for (const chunk of chunks) {
    const previous = grouped.at(-1)
    if (
      chunk.type === 'agent_status' &&
      chunk.phase === 'finished' &&
      chunk.status === '已完成' &&
      previous?.type === 'agent_status' &&
      previous.phase === 'finished' &&
      previous.status === '已完成' &&
      !chunk.agents.some((agent) => previous.agents.some((entry) => entry.agentId === agent.agentId))
    ) {
      grouped[grouped.length - 1] = { ...previous, agents: [...previous.agents, ...chunk.agents] }
    } else grouped.push(chunk)
  }
  return grouped
}

function assignedTools(messages: readonly PiMessage[]) {
  const assigned = new Set<string>()
  for (const message of messages) {
    if (!('content' in message) || !Array.isArray(message.content)) continue
    for (const part of message.content) if (part.type === 'toolCall' && part.id) assigned.add(part.id)
  }
  return assigned
}

type TurnPartition = {
  messages: PiMessage[]
  live: PiMessage | null
  dependencies: unknown[]
  running: boolean
  completed: Record<number, boolean>
  intervals: readonly PiRunInterval[]
  modelRetry?: ChatState['retry']
  boundary?: number
  offset: number
  last: boolean
  turns: TurnChunk[]
}

/** 单条工具的迟到结果也能失效历史片段；关系依赖按原枚举顺序包含全部后代。 */
function toolDependencies(
  ids: Iterable<string>,
  tools: ChatState['tools'],
  unassigned: boolean,
  assigned: Set<string>,
) {
  const index = toolTreeIndex(tools)
  const dependencies: unknown[] = []
  const visit = (id: string, ancestors: Set<string>) => {
    if (ancestors.has(id)) return
    ancestors.add(id)
    for (const child of index.children.get(id) ?? []) {
      if (ancestors.has(child.id)) continue
      dependencies.push(child)
      visit(child.id, ancestors)
    }
    ancestors.delete(id)
  }
  for (const id of ids) {
    dependencies.push(tools[id])
    visit(id, new Set())
  }
  if (unassigned) {
    for (const tool of index.values) {
      if (tool.parentToolCallId || assigned.has(tool.id)) continue
      dependencies.push(tool)
      visit(tool.id, new Set())
    }
  }
  return dependencies
}

/** 只有实时消息的末块在增长时，沿用已经确定位置的工作和正文。块切换、工具结果、重试等仍按完整时序分组。 */
function updateLiveTail(turns: TurnChunk[], before: PiMessage | null, live: PiMessage | null) {
  const turn = turns.at(-1)
  if (
    before?.role !== 'assistant' ||
    live?.role !== 'assistant' ||
    turn?.type !== 'assistant_turn' ||
    !turn.isLive ||
    turn.sourceMessages?.at(-1) !== before ||
    before.timestamp !== live.timestamp ||
    before.completedAt !== live.completedAt ||
    before.thinkingTimings !== live.thinkingTimings ||
    before.retryFailures !== live.retryFailures ||
    before.sourceEntry !== live.sourceEntry ||
    !sameOrigin(before.turnOrigin, live.turnOrigin) ||
    before.stopReason !== live.stopReason ||
    before.errorMessage !== live.errorMessage ||
    before.content.length !== live.content.length
  )
    return
  const index = live.content.length - 1
  for (let i = 0; i < index; i++) if (before.content[i] !== live.content[i]) return
  const prior = before.content[index]
  const next = live.content[index]
  const last = turn.activities.at(-1)
  let patch: Partial<typeof turn>
  if (prior?.type === 'text' && next?.type === 'text') {
    if (
      !prior.text.trim() ||
      !next.text.startsWith(prior.text) ||
      turn.finalReplyMessages?.at(-1) !== before ||
      turn.agentStatuses?.some((status) => status.afterFinalTextLength !== undefined)
    )
      return
    // finalText 在整段拼接后才 trim，后续增量可能使原来的尾部空白成为正文。
    const prefix = turn.finalText.slice(0, -prior.text.trimEnd().length)
    patch = { finalText: (prefix + next.text).trim(), finalReplyMessages: turn.finalReplyMessages.with(-1, live) }
  } else if (prior?.type === 'thinking' && next?.type === 'thinking' && last?.type === 'thinking') {
    if (!prior.thinking.trim() || last.thinking !== prior.thinking || !next.thinking.startsWith(prior.thinking)) return
    patch = { activities: turn.activities.with(-1, { ...last, thinking: next.thinking }) }
  } else if (prior?.type === 'toolCall' && next?.type === 'toolCall' && last?.type === 'tool') {
    if (!prior.id || prior.id !== next.id || prior.id !== last.id || prior.name !== next.name) return
    patch = { activities: turn.activities.with(-1, { ...last, args: next.arguments }) }
  } else return
  return turns.with(-1, { ...turn, ...patch, sourceMessages: turn.sourceMessages.with(-1, live) })
}

/** 有序消息按用户轮次失效；复杂时间线保留原分组并共享未变化的展示对象。 */
export function createConversationTurnProjector() {
  let partitions = new Map<number, TurnPartition>()
  let previous: TurnChunk[] = []
  let previousInputs: readonly unknown[] = []
  let previousLive: PiMessage | null = null
  return (...args: Parameters<typeof groupConversationTurns>): TurnChunk[] => {
    const [
      messages,
      live,
      tools,
      running,
      completed = emptyCompleted,
      statuses = emptyStatuses,
      intervals = emptyIntervals,
      changes = emptyChanges,
      modelRetry,
      messageOffset = 0,
      groupBoundary,
    ] = args
    const inputs = [
      messages,
      tools,
      running,
      completed,
      statuses,
      intervals,
      changes,
      modelRetry,
      messageOffset,
      groupBoundary,
    ]
    if (sameItems(previousInputs, inputs)) {
      if (previousLive === live) return previous
      const updated = updateLiveTail(previous, previousLive, live)
      if (updated) {
        previousLive = live
        previous = updated
        return updated
      }
    }
    previousLive = live
    const input = live ? [...messages, live] : messages
    let timestamp = -Infinity
    const compatible =
      !statuses.length &&
      !changes.length &&
      !groupBoundary &&
      (!live || !messages.includes(live)) &&
      input.every((message) => {
        if (
          !['user', 'assistant', 'toolResult', 'bashExecution'].includes(message.role) ||
          typeof message.timestamp !== 'number' ||
          !Number.isFinite(message.timestamp) ||
          message.timestamp < timestamp
        )
          return false
        timestamp = message.timestamp
        return true
      })
    if (!compatible) {
      partitions.clear()
      previous = retainTurns(previous, groupConversationTurns(...args))
      previousInputs = inputs
      return previous
    }

    const assigned = assignedTools(input)
    const starts = [0]
    for (let index = 1; index < input.length; index++) if (input[index]!.role === 'user') starts.push(index)
    const nextPartitions = new Map<number, TurnPartition>()
    const turns: TurnChunk[] = []
    for (let index = 0; index < starts.length; index++) {
      const from = starts[index]!
      const end = starts[index + 1] ?? input.length
      const last = index === starts.length - 1
      const boundary = last ? undefined : input[end]!.timestamp
      const slice = messages.slice(from, Math.min(end, messages.length))
      const active = last ? live : null
      const retry = last ? modelRetry : undefined
      const source = active ? [...slice, active] : slice
      const dependencies = toolDependencies(assignedTools(source), tools, last, assigned)
      const old = partitions.get(from)
      const completion = active ? completed : emptyCompleted
      const unchanged =
        old &&
        old.live === active &&
        old.running === running &&
        old.completed === completion &&
        old.intervals === intervals &&
        old.modelRetry === retry &&
        old.boundary === boundary &&
        old.offset === from + messageOffset &&
        old.last === last &&
        sameItems(old.messages, slice) &&
        sameItems(old.dependencies, dependencies)
      const grouped = unchanged
        ? old.turns
        : groupConversationTurns(
            slice,
            active,
            tools,
            running,
            completion,
            emptyStatuses,
            intervals,
            emptyChanges,
            retry,
            from + messageOffset,
            { last, timestamp: boundary, assigned },
          )
      const partition = unchanged
        ? old
        : {
            messages: slice,
            live: active,
            dependencies,
            running,
            completed: completion,
            intervals,
            modelRetry: retry,
            boundary,
            offset: from + messageOffset,
            last,
            turns: grouped,
          }
      nextPartitions.set(from, partition)
      turns.push(...partition.turns)
    }
    partitions = nextPartitions
    previous = retainTurns(previous, turns)
    const stable = new Map(previous.map((turn) => [turn.key, turn]))
    for (const partition of partitions.values()) {
      partition.turns = partition.turns.map((turn) => stable.get(turn.key) ?? turn)
    }
    previousInputs = inputs
    return previous
  }
}
