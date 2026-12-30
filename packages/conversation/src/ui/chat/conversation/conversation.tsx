import type { Goal } from '@pi-meme/contracts/goal'
import { findLeadingGoalCommandToken } from '@pi-meme/contracts/goal'
import type { ChatStream } from '../model/chat-stream'
import { confirmsPrompt, type PendingPrompt } from '../model/pending-prompts'
import * as React from 'react'
import { ArrowDown } from 'lucide-react'
import type { ChatState, ConversationOutlineEntry, TurnChunk } from '../model/types'
import type { PiMessage, PiModel } from '@pi-meme/contracts/pi'
import type { PlanDocument } from '@pi-meme/contracts/plan'
import { indexPlanTools, projectVisiblePlan, visiblePlanToolId } from '../model/plan-view'
import { formatGoalTokenTitle, goalTokenStatusLabel } from '../composer/editor-plan-goal-tokens'
import type { GoalBubbleTokenAction } from '../content/file-reference'
import { ChatMessage } from './chat-message'
import type { UserMessagePluginInfo } from './user-message-content'
import { AssistantTurnView } from './assistant-turn'
import { createConversationTurnProjector } from '../model/conversation-turns'
import { mainMessage, projectMainConversation } from '../model/conversation-projection'
import { projectAgentConversation } from '../model/agent-collaboration'
import type { AgentSummary } from '@pi-meme/contracts/collaboration'
import { useConversationScroll } from './use-conversation-scroll'
import { Button } from '@pi-meme/ui/components/ui/button'
import { CompactionCard, CompactionProgressCard } from './compaction-card'
import { conversationOutline } from '../model/conversation-outline'
import { ConversationOutline } from './conversation-outline'
import { PluginConversationScope, PluginMessage } from '@pi-meme/ui/components/plugin-message'
import { messageText } from '../model/message-text'
import { AgentStatusRow } from './agent-status-row'
import { ErrorLine } from '@pi-meme/ui/components/error-line'
import { MessageImageLoaderContext, type MessageImageLoader } from '../content/message-image'
import { modelChangesForConversation } from '../model/model-changes'
import { ModelChangeRow } from './model-change-row'
import type { TurnChangeSummary } from '@pi-meme/contracts/turn-changes'
import { TurnChangesCard } from './turn-changes'
import { MarkdownFileSessionContext, MarkdownWorkingDirectoryContext } from '../content/markdown-link'
import type { SessionRef } from '@pi-meme/contracts/app-host'
import { groupTurnImageGenerations } from '../model/turn-image-generations'
import { classifyBackgroundSwarmTurns } from '../model/swarm-turns'
import { projectTaskProgress } from '@pi-meme/contracts/task-progress'

function noSubscription() {
  return () => {}
}

const INITIAL_VISIBLE_TURNS = 30
const TURN_INCREMENT = 30

// 按会话保留“加载更早记录”展开的窗口大小，切回时无需重新展开。
const visibleWindows = new Map<string, number>()

type AssistantConversationTurnProps = Omit<React.ComponentProps<typeof AssistantTurnView>, 'reply' | 'changes'> & {
  renderReply?: (turn: Extract<TurnChunk, { type: 'assistant_turn' }>) => React.ReactNode
  changes?: TurnChangeSummary
  onViewChanges?: (entryId: string, path?: string) => void
  onUndoChanges?: (entryId: string) => Promise<void>
  changesDisabled?: boolean
}

const AssistantConversationTurn = React.memo(
  ({
    renderReply,
    changes,
    onViewChanges,
    onUndoChanges,
    changesDisabled,
    ...props
  }: AssistantConversationTurnProps) => (
    <AssistantTurnView
      {...props}
      reply={renderReply?.(props.turn)}
      changes={
        changes && onViewChanges && onUndoChanges ? (
          <TurnChangesCard changes={changes} onView={onViewChanges} onUndo={onUndoChanges} disabled={changesDisabled} />
        ) : undefined
      }
    />
  ),
)

export const Conversation = React.memo(
  ({
    chat: initialChat,
    stream,
    pendingPrompt,
    canUndoMessages,
    canForkReplies = canUndoMessages,
    onUndoMessage,
    onForkReply,
    onCopyError,
    onOpenAgent,
    onOpenSwarmPanel,
    swarmAgentIds,
    sessionKey,
    scrollResetVersion,
    scrollToBottomVersion,
    loadImage,
    cwd,
    fileSession,
    readOnly = false,
    agentOnly = false,
    agent,
    models = [],
    plugins,
    renderPlan,
    goal,
    goalOpen = false,
    onToggleGoalPopover,
    renderGoalPopover,
    onLoadOlder,
    historyLoading = false,
    historyError,
    turnChanges,
    onViewChanges,
    onUndoChanges,
    changesDisabled,
    mobile = false,
  }: {
    chat: ChatState
    stream?: ChatStream
    pendingPrompt?: PendingPrompt
    canUndoMessages: boolean
    canForkReplies?: boolean
    onUndoMessage: (message: Extract<PiMessage, { role: 'user' }>) => void
    onForkReply: (timestamp: number) => void
    onCopyError: (message: string) => void
    onOpenAgent?: (agentId: string) => void
    onOpenSwarmPanel?: () => void
    swarmAgentIds?: ReadonlySet<string>
    plugins?: readonly UserMessagePluginInfo[]
    /** 当前会话标识，用于按会话恢复滚动位置。 */
    sessionKey?: string
    /** 会话选择变化时递增，让保留的面板切回后定位到最新消息。 */
    scrollResetVersion?: number
    /** 本窗口向当前会话发送消息时递增，恢复跟随最新输出。 */
    scrollToBottomVersion?: number
    loadImage?: MessageImageLoader
    cwd?: string
    fileSession?: SessionRef
    readOnly?: boolean
    agentOnly?: boolean
    agent?: AgentSummary
    models?: PiModel[]
    renderPlan?: (document: PlanDocument) => React.ReactNode
    goal?: Goal
    goalOpen?: boolean
    onToggleGoalPopover?: (open: boolean) => void
    renderGoalPopover?: (anchorRef: React.RefObject<{ getBoundingClientRect: () => DOMRect }>) => React.ReactNode
    onLoadOlder?: () => Promise<boolean>
    historyLoading?: boolean
    historyError?: string
    turnChanges?: readonly TurnChangeSummary[]
    onViewChanges?: (entryId: string, path?: string) => void
    onUndoChanges?: (entryId: string) => Promise<void>
    changesDisabled?: boolean
    mobile?: boolean
  }) => {
    const chat = React.useSyncExternalStore(
      stream?.subscribeView ?? noSubscription,
      stream?.getViewSnapshot ?? (() => initialChat),
      stream?.getViewSnapshot ?? (() => initialChat),
    )
    const undoUnavailable =
      !canUndoMessages && (chat.steering.some((input) => input.editing) || chat.followUp.some((input) => input.editing))
        ? '请先保存或取消排队消息的编辑'
        : undefined
    const forkUnavailable = chat.running ? '当前会话正在运行' : undefined
    const stableView = React.useMemo(
      () =>
        readOnly
          ? { messages: chat.messages, tools: chat.tools, agentStatuses: [] }
          : projectMainConversation(
              {
                messages: chat.messages,
                live: null,
                tools: chat.tools,
                agents: chat.agents,
                agentMessages: chat.agentMessages,
              },
              { swarmAgentIds },
            ),
      [chat.messages, chat.tools, chat.agents, chat.agentMessages, readOnly, swarmAgentIds],
    )
    const memberView = agentOnly && Boolean(agent)
    const modelChanges = React.useMemo(
      () => (memberView ? undefined : modelChangesForConversation(chat.sessionEntries, stableView.messages)),
      [memberView, chat.sessionEntries, stableView.messages],
    )
    const groupTurns = React.useMemo(() => createConversationTurnProjector(), [])
    // 按对话轮次（Turn）聚合消息流：将同一交互轮次内的思考、多次工具调用、Bash 与最终正文聚合成单一轮次卡片
    const { turns, finalReplyKeys, imageGenerations } = React.useMemo(() => {
      const live = readOnly ? chat.live : chat.live ? (mainMessage(chat.live) as ChatState['live']) : null
      const view = {
        ...stableView,
        // 主对话原来分别投影历史与实时消息；缓存不能让两者意外共享用于思考状态判断的身份。
        live: !readOnly && live && stableView.messages.includes(live) ? { ...live } : live,
      }
      const preview =
        !readOnly &&
        !agentOnly &&
        pendingPrompt &&
        pendingPrompt.sessionKey === sessionKey &&
        !view.messages.some((message) => confirmsPrompt(pendingPrompt, message))
          ? pendingPrompt
          : undefined
      const grouped =
        agentOnly && agent
          ? projectAgentConversation(chat, agent, groupTurns)
          : groupTurns(
              view.messages,
              view.live,
              view.tools,
              chat.running && chat.turnStarted && !preview,
              chat.stream.completed,
              'agentStatuses' in view ? view.agentStatuses : [],
              chat.runIntervals,
              modelChanges,
              chat.retry?.kind === 'model' ? chat.retry : undefined,
            )
      const backgroundTurnKeys = agentOnly ? new Set<string>() : classifyBackgroundSwarmTurns(grouped)
      const finalReplyKeys = new Set<string>()
      let canBeFinal = true
      // 压缩与模型变更等边界可能切分展示段，每条用户输入仅最后一个已完成的助手段保留消息操作。
      // 后台 Swarm 静默同步不在主会话渲染，也不抢占正式交付的操作与变更卡片；有实质正文的 Swarm 同步保留独立操作。
      for (let index = grouped.length - 1; index >= 0; index--) {
        const turn = grouped[index]!
        if (turn.type === 'user') canBeFinal = true
        else if (turn.type === 'assistant_turn') {
          if (backgroundTurnKeys.has(turn.key)) continue
          if (turn.origin?.kind === 'swarm_continuation') {
            if (!turn.isLive) finalReplyKeys.add(turn.key)
            continue
          }
          if (canBeFinal && !turn.isLive) finalReplyKeys.add(turn.key)
          canBeFinal = false
        }
      }
      const visibleGrouped = backgroundTurnKeys.size
        ? grouped.filter((turn) => !backgroundTurnKeys.has(turn.key))
        : grouped
      return {
        imageGenerations: groupTurnImageGenerations(visibleGrouped),
        turns: agentOnly
          ? visibleGrouped.filter(
              (turn) =>
                turn.type !== 'user' &&
                !(turn.type === 'custom' && turn.message.customType === 'pi-meme-collaboration'),
            )
          : preview
            ? [...visibleGrouped, { type: 'user' as const, key: preview.requestId, message: preview.message }]
            : visibleGrouped,
        finalReplyKeys,
      }
    }, [chat, readOnly, agentOnly, agent, stableView, modelChanges, groupTurns, pendingPrompt, sessionKey])
    const outline = React.useMemo(() => (agentOnly ? [] : conversationOutline(turns)), [turns, agentOnly])
    const progressByUser = React.useMemo(() => {
      const progress = projectTaskProgress(chat.messages, {
        executionPhase: chat.executionPhase,
        isStreaming: chat.running,
        isCompacting: Boolean(chat.compacting?.active),
        isPaused: chat.paused,
        stopped: chat.stopped,
        retry: chat.retry,
        runIntervals: chat.runIntervals,
      })
      const byUser = new Map<string, typeof progress>()
      for (const item of progress) {
        const group = byUser.get(item.userEntryId)
        if (group) group.push(item)
        else byUser.set(item.userEntryId, [item])
      }
      return byUser
    }, [
      chat.messages,
      chat.executionPhase,
      chat.running,
      chat.compacting,
      chat.paused,
      chat.stopped,
      chat.retry,
      chat.runIntervals,
    ])
    const progressTurns = React.useMemo(() => {
      const owners = new Map<string, string>()
      if (progressByUser.size)
        for (const turn of turns) {
          if (turn.type === 'assistant_turn' && turn.userEntryId && progressByUser.has(turn.userEntryId))
            owners.set(turn.userEntryId, turn.key)
        }
      return owners
    }, [turns, progressByUser])
    const { messages, planState, legacyPlanDocument, planCheckpoints } = chat
    const plansByTool = React.useMemo(() => indexPlanTools({ messages, planCheckpoints }), [messages, planCheckpoints])
    const plan = React.useMemo(
      () => projectVisiblePlan({ planState, legacyPlanDocument }),
      [planState, legacyPlanDocument],
    )
    const currentPlan = plan.document
    const sourceToolId = React.useMemo(
      () => visiblePlanToolId(plan, messages, plansByTool),
      [plan, messages, plansByTool],
    )
    const planReply = React.useCallback(
      (turn: Extract<TurnChunk, { type: 'assistant_turn' }>): React.ReactNode => {
        let hasEarlierPlan = false
        for (const message of turn.sourceMessages ?? []) {
          if (message.role !== 'assistant') continue
          for (const part of message.content) {
            if (part.type !== 'toolCall') continue
            if (part.id === sourceToolId && currentPlan) return renderPlan?.(currentPlan)
            if (plansByTool.has(part.id)) hasEarlierPlan = true
          }
        }
        return hasEarlierPlan && !turn.isLive ? <React.Fragment /> : undefined
      },
      [plansByTool, sourceToolId, currentPlan, renderPlan],
    )
    const changesByEntry = React.useMemo(() => {
      const changes = new Map<string, TurnChangeSummary>()
      for (const change of turnChanges ?? []) if (!changes.has(change.entryId)) changes.set(change.entryId, change)
      return changes
    }, [turnChanges])

    const [visible, setVisible] = React.useState({ key: sessionKey, count: INITIAL_VISIBLE_TURNS })
    if (visible.key !== sessionKey)
      setVisible({
        key: sessionKey,
        count: (sessionKey ? visibleWindows.get(sessionKey) : undefined) ?? INITIAL_VISIBLE_TURNS,
      })
    const visibleCount =
      visible.key === sessionKey
        ? visible.count
        : ((sessionKey ? visibleWindows.get(sessionKey) : undefined) ?? INITIAL_VISIBLE_TURNS)
    const setVisibleCount = React.useCallback(
      (next: number | ((previous: number) => number)) => {
        setVisible((value) => {
          const previous =
            value.key === sessionKey
              ? value.count
              : ((sessionKey ? visibleWindows.get(sessionKey) : undefined) ?? INITIAL_VISIBLE_TURNS)
          const count = typeof next === 'function' ? next(previous) : next
          if (sessionKey) {
            visibleWindows.delete(sessionKey)
            visibleWindows.set(sessionKey, count)
            if (visibleWindows.size > 200) visibleWindows.delete(visibleWindows.keys().next().value!)
          }
          return { key: sessionKey, count }
        })
      },
      [sessionKey],
    )
    const [pinnedStartKey, setPinnedStartKey] = React.useState<string>()
    const [activeKey, setActiveKey] = React.useState<string>()
    const [pendingKey, setPendingKey] = React.useState<string>()
    const userMessageRefs = React.useRef(new Map<string, HTMLDivElement>())
    const firstTurnKey = turns[0]?.key
    const prevFirstKeyRef = React.useRef(firstTurnKey)

    // 切换会话时清理锚点；展开的窗口大小已按会话保存，不再统一重置。
    React.useEffect(() => {
      if (prevFirstKeyRef.current !== firstTurnKey) {
        prevFirstKeyRef.current = firstTurnKey
        setPinnedStartKey(undefined)
        setPendingKey(undefined)
      }
    }, [firstTurnKey])

    const pinnedStart = pinnedStartKey ? turns.findIndex((turn) => turn.key === pinnedStartKey) : -1
    const windowStart = Math.min(Math.max(0, turns.length - visibleCount), pinnedStart >= 0 ? pinnedStart : Infinity)
    const hiddenCount = outline.findLast((entry) => entry.turnIndex <= windowStart)?.turnIndex ?? windowStart
    const hasHiddenTurns = hiddenCount > 0
    const visibleTurns = hasHiddenTurns ? turns.slice(hiddenCount) : turns
    const currentSession = React.useRef(sessionKey)
    currentSession.current = sessionKey

    const hasMore = hasHiddenTurns || Boolean(chat.messagePage && onLoadOlder)
    const loadOwner = React.useRef<object | undefined>(undefined)
    React.useLayoutEffect(
      () => () => {
        loadOwner.current = undefined
      },
      [sessionKey],
    )
    const handleLoadMore = React.useCallback(async () => {
      if (!hasMore || historyLoading || loadOwner.current) return false
      const owner = {}
      loadOwner.current = owner
      try {
        if (!hasHiddenTurns && chat.messagePage && onLoadOlder) {
          if (!(await onLoadOlder())) return false
        }
        if (loadOwner.current !== owner || currentSession.current !== sessionKey) return false
        setVisibleCount((prev) => Math.max(prev, turns.length - hiddenCount) + TURN_INCREMENT)
        return true
      } finally {
        if (loadOwner.current === owner) loadOwner.current = undefined
      }
    }, [
      hasMore,
      historyLoading,
      turns.length,
      hiddenCount,
      hasHiddenTurns,
      chat.messagePage,
      onLoadOlder,
      sessionKey,
      setVisibleCount,
    ])
    const {
      containerRef,
      showScrollTop,
      showScrollBottom,
      handleScroll,
      scrollToBottom,
      scrollToMessage,
      handleActivityToggle,
      loadHistory,
    } = useConversationScroll(
      fileSession ? JSON.stringify([fileSession.hostId, fileSession.sessionId]) : sessionKey,
      {
        hasMore,
        loading: historyLoading,
        load: handleLoadMore,
      },
      scrollResetVersion,
      scrollToBottomVersion,
    )

    const activeGoalTurnKey = React.useMemo(() => {
      if (!goal || agentOnly) return undefined
      if (goal.inputEntryId) {
        return turns.find((turn) => turn.type === 'user' && turn.message.sourceEntry?.id === goal.inputEntryId)?.key
      }
      for (let index = turns.length - 1; index >= 0; index--) {
        const turn = turns[index]!
        if (turn.type !== 'user') continue
        const text = messageText(turn.message)
        if (findLeadingGoalCommandToken(text)) return turn.key
      }
      return undefined
    }, [goal, agentOnly, turns])
    const goalAnchorElementRef = React.useRef<HTMLElement | null>(null)
    const goalAnchorRef = React.useRef<{ getBoundingClientRect: () => DOMRect }>({
      getBoundingClientRect: () => {
        if (goalAnchorElementRef.current?.isConnected) return goalAnchorElementRef.current.getBoundingClientRect()
        const activeToken = containerRef.current?.querySelector<HTMLElement>('[data-goal-message-token="active"]')
        if (activeToken) return activeToken.getBoundingClientRect()
        const box = containerRef.current?.getBoundingClientRect()
        if (box) return new DOMRect(box.left + 16, Math.max(box.top + 16, box.bottom - 120), 0, 0)
        return new DOMRect(16, window.innerHeight - 120, 0, 0)
      },
    })
    const goalTokenAction = React.useMemo<GoalBubbleTokenAction | undefined>(() => {
      if (!goal || agentOnly || !onToggleGoalPopover) return undefined
      return {
        open: goalOpen,
        ariaLabel: `目标详情：${goalTokenStatusLabel(goal.status)}`,
        title: formatGoalTokenTitle({ status: goal.status, objective: goal.objective }),
        onToggle: (anchor) => {
          goalAnchorElementRef.current = anchor
          onToggleGoalPopover(!goalOpen)
        },
      }
    }, [goal, agentOnly, goalOpen, onToggleGoalPopover])

    const handleSelectTurn = React.useCallback(
      (entry: ConversationOutlineEntry) => {
        setPinnedStartKey(turns[Math.min(hiddenCount, entry.turnIndex)]?.key)
        setPendingKey(entry.key)
      },
      [turns, hiddenCount],
    )

    React.useLayoutEffect(() => {
      if (!pendingKey) return
      const element = userMessageRefs.current.get(pendingKey)
      if (element) scrollToMessage(element)
      setPendingKey(undefined)
    }, [pendingKey, scrollToMessage])

    const updateActiveTurn = React.useCallback(() => {
      const container = containerRef.current
      if (!container) return
      const messages = container.querySelectorAll<HTMLElement>('[data-conversation-user]')
      if (!messages.length) {
        setActiveKey(undefined)
        return
      }
      if (container.scrollHeight - container.scrollTop - container.clientHeight <= 2) {
        setActiveKey(messages[messages.length - 1]?.dataset.conversationUser)
        return
      }
      const boundary = container.getBoundingClientRect().top + 80
      let current = messages[0]
      for (const message of messages) {
        if (message.getBoundingClientRect().top > boundary) break
        current = message
      }
      setActiveKey(current?.dataset.conversationUser)
    }, [containerRef])

    React.useEffect(() => {
      const container = containerRef.current
      if (!container || agentOnly) return
      let frame = 0
      const scheduleUpdate = () => {
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(updateActiveTurn)
      }
      const observer = new ResizeObserver(scheduleUpdate)
      observer.observe(container)
      if (container.firstElementChild) observer.observe(container.firstElementChild)
      container.addEventListener('scroll', scheduleUpdate, { passive: true })
      scheduleUpdate()
      return () => {
        observer.disconnect()
        container.removeEventListener('scroll', scheduleUpdate)
        cancelAnimationFrame(frame)
      }
    }, [containerRef, updateActiveTurn, firstTurnKey, agentOnly])

    const content = React.createElement(
      PluginConversationScope,
      { publicSession: !agentOnly },
      React.createElement(
        MessageImageLoaderContext.Provider,
        { value: loadImage },
        <div className="chat-surface relative flex flex-1 min-h-0 min-w-0">
          {!mobile && <ConversationOutline entries={outline} activeKey={activeKey} onSelect={handleSelectTurn} />}
          {(historyLoading || historyError) && (
            <div
              className="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center px-3"
              aria-busy={historyLoading}
            >
              <div className="pointer-events-auto flex min-h-7 items-center gap-2 rounded-xl border border-border/80 bg-popover/95 px-3 py-1 text-[length:var(--text-chrome-xs)] text-muted-foreground shadow-sm backdrop-blur-xs">
                <span role="status" className={historyLoading ? 'ui-loading-delayed' : undefined}>
                  {historyLoading ? '正在加载更早记录…' : historyError}
                </span>
                {historyError && !historyLoading && (
                  <Button type="button" variant="ghost" size="xs" onClick={loadHistory}>
                    重试
                  </Button>
                )}
              </div>
            </div>
          )}
          <div
            ref={containerRef}
            onScroll={handleScroll}
            data-overflow-top={showScrollTop}
            className={
              mobile
                ? `scroll-fade flex-1 min-h-0 min-w-0 overflow-x-hidden overflow-y-auto overscroll-y-contain ${agentOnly ? 'py-4' : 'pt-4 conversation-composer-buffer'} text-sm select-text [overflow-anchor:none]`
                : `scroll-fade flex-1 min-h-0 min-w-0 overflow-x-hidden overflow-y-auto ${agentOnly ? 'py-6' : 'pt-6 conversation-composer-buffer'} text-sm select-text [overflow-anchor:none] [scrollbar-gutter:stable_both-edges]`
            }
            aria-label="对话消息流"
            tabIndex={0}
          >
            <div className="flex flex-col gap-4 [overflow-wrap:anywhere] chat-content-column">
              {visibleTurns.map((turn, turnIndex) => {
                const renderTurn = () => {
                  if (turn.type === 'model_change')
                    return <ModelChangeRow key={turn.key} from={turn.from} to={turn.to} models={models} />
                  if (turn.type === 'agent_status')
                    return (
                      <AgentStatusRow
                        key={turn.key}
                        agents={turn.agents}
                        status={turn.status}
                        onOpenAgent={onOpenAgent}
                      />
                    )
                  if (turn.type === 'compaction') {
                    return (
                      <CompactionCard
                        key={turn.key}
                        kind={turn.kind}
                        summary={turn.summary}
                        tokensBefore={turn.tokensBefore}
                        timestamp={turn.timestamp}
                      />
                    )
                  }
                  if (turn.type === 'custom') {
                    return (
                      <div key={turn.key}>
                        <PluginMessage
                          message={turn.message}
                          {...turn.message.source}
                          customType={turn.message.customType}
                          fallback={<div className="whitespace-pre-wrap text-sm">{messageText(turn.message)}</div>}
                        />
                      </div>
                    )
                  }
                  if (turn.type === 'user') {
                    return (
                      <div
                        key={turn.key}
                        data-conversation-user={turn.key}
                        ref={(element) => {
                          if (element) userMessageRefs.current.set(turn.key, element)
                          else userMessageRefs.current.delete(turn.key)
                        }}
                      >
                        <ChatMessage
                          mobile={mobile}
                          message={turn.message}
                          pending={turn.message === pendingPrompt?.message}
                          plugins={plugins}
                          goalTokenAction={turn.key === activeGoalTurnKey ? goalTokenAction : undefined}
                          onUndo={readOnly ? undefined : onUndoMessage}
                          canUndo={canUndoMessages}
                          undoUnavailable={canUndoMessages ? undefined : undoUnavailable}
                          onCopyError={onCopyError}
                        />
                      </div>
                    )
                  }
                  return (
                    <AssistantConversationTurn
                      key={turn.key}
                      mobile={mobile}
                      turn={turn}
                      hideAgentOperations={!readOnly || agentOnly || turn.hideAgentOperations}
                      hideSwarmOperations={!agentOnly && !readOnly}
                      imageGenerations={imageGenerations.get(turn.key)}
                      taskProgress={
                        turn.userEntryId && progressTurns.get(turn.userEntryId) === turn.key
                          ? progressByUser.get(turn.userEntryId)
                          : undefined
                      }
                      isFinalReply={finalReplyKeys.has(turn.key)}
                      isPaused={Boolean(chat.paused && turn.isLive)}
                      pauseIntervals={chat.pauseIntervals}
                      canFork={canForkReplies}
                      forkUnavailable={canForkReplies ? undefined : forkUnavailable}
                      onFork={readOnly ? undefined : onForkReply}
                      onCopyError={onCopyError}
                      onOpenAgent={onOpenAgent}
                      onOpenSwarmPanel={agentOnly ? undefined : onOpenSwarmPanel}
                      agents={chat.agents}
                      caller={agent}
                      onActivityToggle={handleActivityToggle}
                      renderReply={
                        !agentOnly && renderPlan && (sourceToolId || plansByTool.size) ? planReply : undefined
                      }
                      changes={
                        finalReplyKeys.has(turn.key) && turn.userEntryId !== undefined
                          ? changesByEntry.get(turn.userEntryId)
                          : undefined
                      }
                      onViewChanges={onViewChanges}
                      onUndoChanges={onUndoChanges}
                      changesDisabled={changesDisabled}
                    />
                  )
                }
                return (
                  <div
                    key={turn.key}
                    data-conversation-turn={turn.key}
                    className={turnIndex > 0 && turn.type === 'user' ? 'mt-2' : undefined}
                  >
                    {renderTurn()}
                  </div>
                )
              })}

              {chat.retry?.kind === 'summary' ? (
                <ErrorLine
                  message={chat.retry.errorMessage}
                  suffix={`重试中（${chat.retry.attempt}/${chat.retry.maxAttempts}）`}
                />
              ) : chat.compactionError ? (
                <ErrorLine message={chat.compactionError} summary="上下文压缩失败" />
              ) : chat.compacting?.active ? (
                <CompactionProgressCard />
              ) : null}
            </div>
          </div>

          {/* 回到底部悬浮按钮 */}
          {showScrollBottom && (
            <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center">
              <Button
                size="icon"
                variant="outline"
                className="pointer-events-auto size-9 rounded-full shadow-md bg-card/95 backdrop-blur-xs border-border hover:bg-secondary transition-[background-color,transform] duration-200 ease-out active:scale-95"
                onClick={scrollToBottom}
                aria-label="滚动到底部"
              >
                <ArrowDown className="size-4" />
              </Button>
            </div>
          )}
          {!agentOnly && goal && renderGoalPopover?.(goalAnchorRef)}
        </div>,
      ),
    )
    return (
      <MarkdownFileSessionContext value={fileSession}>
        <MarkdownWorkingDirectoryContext value={agent?.cwd ?? cwd}>{content}</MarkdownWorkingDirectoryContext>
      </MarkdownFileSessionContext>
    )
  },
)
