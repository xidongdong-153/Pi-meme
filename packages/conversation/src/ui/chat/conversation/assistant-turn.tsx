import { VisualizationRenderer } from '@pi-meme/ui/components/visualization-renderer'
import { MarkdownHiddenImagesContext, MarkdownHiddenVisualizationsContext } from '../content/markdown-components'
import { createTurnSegmentProjector } from '../model/turn-visualizations'
import * as React from 'react'
import { ChevronDown, Hexagon } from 'lucide-react'
import { isSwarmSilentReply, type PiPauseInterval } from '@pi-meme/contracts/pi'
import type { AgentSummary } from '@pi-meme/contracts/collaboration'
import { ErrorLine } from '@pi-meme/ui/components/error-line'
import type { ActivityItem, TurnChunk } from '../model/types'
import { AttachmentPreview } from '../content/attachment-preview'
import { MarkdownContent } from '../content/markdown-content'
import { ActivityElapsedTime, ActivityGroup } from './activity-group'
import { groupAgentActivities } from '../model/agent-collaboration'
import { isUpdateFocusTool } from '../model/tool-details'
import { hasTurnSwarmActivity, isSwarmSilentReplyPrefix } from '../model/swarm-turns'
import { AgentCollaborationRow } from './agent-collaboration-row'
import { AgentStatusRow } from './agent-status-row'
import { AgentOperationRow } from './agent-operation-row'
import { QuestionAnswerRow } from './question-answer-row'
import { ToolActivityRow } from './tool-activity-row'
import { cn } from '@pi-meme/ui/lib/utils'
import { MessageActions } from './message-actions'
import { MessageTime } from './message-time'
import { collectImageGenerations, type TurnImageGeneration } from '../model/turn-image-generations'
import { TurnImageGallery } from './turn-image-gallery'
import { RetainedDisclosure } from './retained-disclosure'
import { deferOffscreenLayout } from './offscreen-layout'
import { TaskProgressCard } from './task-progress-card'
import type { TaskProgressView } from '@pi-meme/contracts/task-progress'

const emptyAgents: readonly AgentSummary[] = []
// 流式正文可以跨多个请求延续。只让正文位置订阅文本，其他过程块复用同一组节点。
const ReplyTextContext = React.createContext('')

function ReplyMarkdown({ isStreaming, isSwarmOrigin }: { isStreaming: boolean; isSwarmOrigin?: boolean }) {
  const text = React.useContext(ReplyTextContext)
  if (isSwarmSilentReply(text)) {
    return <p className="text-xs text-muted-foreground">已静默确认，无需向用户重复汇报</p>
  }
  if (isSwarmOrigin && isStreaming && isSwarmSilentReplyPrefix(text)) {
    return <p className="text-xs text-muted-foreground">正在静默确认…</p>
  }
  return <MarkdownContent isStreaming={isStreaming}>{text}</MarkdownContent>
}

export const AssistantTurnView = React.memo(AssistantTurnContent)

const InlineImageActivity = React.memo(InlineImageActivityContent)

function InlineImageActivityContent({
  item,
  isLive,
  isPaused,
  onToggle,
}: {
  item: Exclude<ActivityItem, { type: 'thinking' | 'narration' }>
  isLive: boolean
  isPaused: boolean
  onToggle?: () => void
}) {
  const [open, setOpen] = React.useState(true)
  return (
    <ToolActivityRow
      item={item}
      open={open}
      onToggle={() => {
        onToggle?.()
        setOpen((value) => !value)
      }}
      isLive={isLive}
      isPaused={isPaused}
    />
  )
}

function AssistantTurnContent({
  mobile = false,
  turn,
  isFinalReply = !turn.isLive,
  hideAgentOperations = turn.hideAgentOperations,
  hideSwarmOperations = hideAgentOperations,
  className,
  isPaused = false,
  pauseIntervals,
  canFork,
  forkUnavailable,
  onFork,
  onCopyError,
  onOpenAgent,
  onOpenSwarmPanel,
  agents = emptyAgents,
  caller,
  onActivityToggle,
  reply,
  changes,
  imageGenerations,
  taskProgress,
}: {
  mobile?: boolean
  turn: Extract<TurnChunk, { type: 'assistant_turn' }>
  isFinalReply?: boolean
  hideAgentOperations?: boolean
  hideSwarmOperations?: boolean
  className?: string
  isPaused?: boolean
  pauseIntervals?: PiPauseInterval[]
  canFork?: boolean
  forkUnavailable?: string
  onFork?: (timestamp: number) => void
  onCopyError?: (message: string) => void
  onOpenAgent?: (agentId: string) => void
  onOpenSwarmPanel?: () => void
  agents?: readonly AgentSummary[]
  caller?: AgentSummary
  onActivityToggle?: () => void
  reply?: React.ReactNode
  changes?: React.ReactNode
  imageGenerations?: readonly TurnImageGeneration[]
  taskProgress?: readonly TaskProgressView[]
}) {
  const generated = React.useMemo(
    () => imageGenerations ?? collectImageGenerations(turn.activities),
    [imageGenerations, turn.activities],
  )
  const hiddenImagePaths = React.useMemo(
    () => new Set(generated.flatMap((item) => (item.image && item.path ? [item.path] : []))),
    [generated],
  )
  const hasCopyableText = Boolean(turn.finalText.trim()) && !isSwarmSilentReply(turn.finalText)
  const hasReplyContent = !reply && isFinalReply && !turn.isLive && (hasCopyableText || turn.images.length > 0)
  const projectSegments = React.useMemo(createTurnSegmentProjector, [])
  const hasFinalText = Boolean(turn.finalText)
  const segments = React.useMemo(() => {
    const base = projectSegments(
      groupAgentActivities(
        turn.activities.filter(
          (item) =>
            item.type === 'thinking' ||
            item.type === 'narration' ||
            item.type === 'model_request_failure' ||
            item.name !== 'update_plan' ||
            item.status === 'error',
        ),
        hasFinalText,
        turn.collaboration,
        hideAgentOperations,
        turn.agentStatuses,
        turn.finalTextId,
        hideSwarmOperations,
      ),
    )
    if (!taskProgress?.length) return base
    // 运行中保持任务进度固定在轮次底部，避免“边说边调工具”时跨段移位与动画重启；结案后再落位到最终回复前。
    const index = turn.isLive ? -1 : base.findIndex((item) => item.type === 'reply')
    const insertion = index < 0 ? base.length : index
    const cards = taskProgress.map((progress) => ({ type: 'task_progress' as const, progress }))
    return [...base.slice(0, insertion), ...cards, ...base.slice(insertion)]
  }, [
    projectSegments,
    turn.activities,
    hasFinalText,
    turn.finalTextId,
    turn.collaboration,
    hideAgentOperations,
    hideSwarmOperations,
    turn.agentStatuses,
    turn.isLive,
    taskProgress,
  ])
  const visualizationKeys = React.useMemo(
    () =>
      new Set(
        segments.flatMap((segment) =>
          segment.type === 'visualization' ? [`${segment.reference.id}:${segment.reference.revision}`] : [],
        ),
      ),
    [segments],
  )
  const processId = React.useId()
  const { isLive, images } = turn
  const initiallyOpen = isLive || Boolean(turn.errorMessage)
  const [manual, setManual] = React.useState<{ initiallyOpen: boolean; open: boolean }>()
  const member = Boolean(caller)
  // 成员对话只有历史快照时也能手动展开，后续工具事件和完成信号不能覆盖用户的选择。
  if (!member && manual && manual.initiallyOpen !== initiallyOpen) setManual(undefined)
  const processOpen = manual?.open ?? initiallyOpen
  const handleActivityToggle = React.useCallback(() => {
    if (member && processOpen) setManual((current) => current ?? { initiallyOpen, open: true })
    onActivityToggle?.()
  }, [member, processOpen, initiallyOpen, onActivityToggle])
  const { blocks, processIds, firstReplyIndex, hasOpenProcessBeforeEnd, hasVisibleBeforeEnd } = React.useMemo(() => {
    const firstReplyIndex = segments.findIndex((segment) => segment.type === 'reply')
    const lastTextIndex = segments.findLastIndex(
      (segment) => segment.type === 'reply' || segment.type === 'text' || segment.type === 'model_request_failure',
    )
    const lastActivityIndex = segments.findLastIndex(
      (segment) => segment.type === 'activity' || segment.type === 'model_request_failure',
    )
    const isOnlyHiddenFocus = (segment: (typeof segments)[number]) =>
      !isLive &&
      segment.type === 'activity' &&
      segment.items.every((item) => isUpdateFocusTool(item) && item.status !== 'error')
    const hasHeader =
      segments.some(
        (segment) =>
          segment.type !== 'task_progress' &&
          segment.type !== 'visualization' &&
          segment.type !== 'reply' &&
          segment.type !== 'question' &&
          !isOnlyHiddenFocus(segment),
      ) ||
      turn.isLive ||
      (turn.durationMs ?? 0) > 0
    const processIds: string[] = []
    let hasPrecedingVisible = hasHeader
    let hasOpenProcessBlock = false
    const blocks = segments.map((segment, index) => {
      if (isOnlyHiddenFocus(segment)) return null
      if (segment.type === 'task_progress') {
        const marginClass = hasPrecedingVisible ? 'mt-4' : undefined
        hasPrecedingVisible = true
        hasOpenProcessBlock = true
        return (
          <TaskProgressCard
            key={segment.progress.taskId}
            progress={segment.progress}
            className={marginClass}
            onToggle={handleActivityToggle}
          />
        )
      }
      if (segment.type === 'visualization') {
        const marginClass = hasPrecedingVisible ? 'mt-4' : undefined
        hasPrecedingVisible = true
        return (
          <div
            key={`visualization-${segment.reference.id}:${segment.reference.revision}`}
            className={marginClass}
            aria-label="生成的可视化"
          >
            <VisualizationRenderer reference={segment.reference} />
          </div>
        )
      }
      const finalReply = segment.type === 'reply'
      if (!finalReply && segment.type !== 'question') processIds.push(`${processId}-${index}`)
      const open = finalReply || segment.type === 'question' || processOpen
      const marginClass = !open
        ? undefined
        : !hasPrecedingVisible
          ? undefined
          : finalReply
            ? hasOpenProcessBlock
              ? 'mt-4'
              : 'mt-2'
            : 'mt-2'
      if (open) {
        hasPrecedingVisible = true
        if (!finalReply) hasOpenProcessBlock = true
      }
      const stable = !isLive || (index < lastActivityIndex && index !== lastTextIndex)
      const key =
        segment.type === 'activity'
          ? `activity-${segment.items[0]!.id}`
          : segment.type === 'collaboration'
            ? `collaboration-${segment.item.id}`
            : segment.type === 'agent_status'
              ? segment.item.key
              : segment.type === 'agent_operation' || segment.type === 'question' || segment.type === 'image_activity'
                ? `${segment.type}-${segment.item.id}`
                : (segment.id ?? `text-${index}`)
      return (
        <RetainedDisclosure
          open={open}
          key={key}
          id={`${processId}-${index}`}
          aria-hidden={!open}
          inert={!open}
          className={cn(
            'grid transition-[grid-template-rows,opacity] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
            open ? cn('grid-rows-[1fr] opacity-100', marginClass) : 'grid-rows-[0fr] opacity-0',
          )}
        >
          <div className="min-h-0 overflow-hidden" ref={open && stable ? deferOffscreenLayout : undefined}>
            {index === firstReplyIndex && images.length > 0 && <AttachmentPreview images={images} />}
            {segment.type === 'agent_operation' ? (
              <AgentOperationRow
                item={segment.item}
                agents={agents}
                caller={caller}
                onToggle={handleActivityToggle}
                isLive={isLive}
                isPaused={isPaused}
                onOpenAgent={onOpenAgent}
              />
            ) : segment.type === 'model_request_failure' ? (
              <ErrorLine
                className="conversation-event"
                message={segment.message}
                summary="模型请求失败"
                suffix={segment.retry ? `重试中（${segment.retry.attempt}/${segment.retry.maxAttempts}）` : undefined}
                defaultOpen
                onOpenChange={onActivityToggle}
              />
            ) : segment.type === 'question' ? (
              <QuestionAnswerRow item={segment.item} isLive={isLive} isPaused={isPaused} />
            ) : segment.type === 'image_activity' ? (
              <InlineImageActivity
                item={segment.item}
                isLive={isLive}
                isPaused={isPaused}
                onToggle={handleActivityToggle}
              />
            ) : segment.type === 'collaboration' ? (
              <AgentCollaborationRow item={segment.item} onOpenAgent={onOpenAgent} />
            ) : segment.type === 'agent_status' ? (
              <AgentStatusRow agents={segment.item.agents} status={segment.item.status} onOpenAgent={onOpenAgent} />
            ) : segment.type === 'reply' ? (
              reply || (
                <ReplyMarkdown
                  isStreaming={isLive && index === lastTextIndex}
                  isSwarmOrigin={turn.origin?.kind === 'swarm_continuation'}
                />
              )
            ) : segment.type === 'text' ? (
              <MarkdownContent isStreaming={isLive && index === lastTextIndex} imagePresentation="activity">
                {segment.text}
              </MarkdownContent>
            ) : (
              <ActivityGroup
                items={segment.items}
                isLive={isLive && index === lastActivityIndex}
                isPaused={isPaused}
                showElapsedTime={false}
                onToggle={handleActivityToggle}
              />
            )}
          </div>
        </RetainedDisclosure>
      )
    })
    return {
      blocks,
      processIds: processIds.join(' '),
      firstReplyIndex,
      hasOpenProcessBeforeEnd: hasOpenProcessBlock,
      hasVisibleBeforeEnd: hasPrecedingVisible,
    }
  }, [
    segments,
    processId,
    processOpen,
    images,
    agents,
    caller,
    isLive,
    isPaused,
    turn.durationMs,
    turn.isLive,
    turn.origin?.kind,
    onOpenAgent,
    onActivityToggle,
    handleActivityToggle,
    reply,
  ])
  const showSwarmEntry = Boolean(onOpenSwarmPanel) && hasTurnSwarmActivity(turn)
  const elapsedTime = (
    <ActivityElapsedTime
      isLive={turn.isLive}
      durationMs={turn.durationMs}
      startedAt={turn.startedAt}
      isPaused={isPaused}
      pauseIntervals={pauseIntervals}
    />
  )

  const content = (
    <article
      data-message-role="assistant"
      className={cn('group relative flex w-full flex-col items-start text-sm select-text', className)}
    >
      <div className="flex flex-col min-w-0 w-full items-start">
        <div className="flex w-full flex-col bg-transparent p-0 text-foreground">
          {(processIds.length > 0 || turn.isLive || (turn.durationMs ?? 0) > 0) && (
            <div className="text-[inherit] leading-[var(--conversation-line-height)] text-muted-foreground">
              {processIds.length > 0 ? (
                <button
                  type="button"
                  aria-label="工作过程"
                  aria-expanded={processOpen}
                  aria-controls={processIds}
                  onClick={() => {
                    onActivityToggle?.()
                    setManual({ initiallyOpen, open: !processOpen })
                  }}
                  className="group/process-toggle inline-flex min-h-6 items-center gap-1 rounded-sm text-left hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                >
                  <span>工作过程 · {elapsedTime}</span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'inline-flex size-3.5 shrink-0 transition-transform duration-200 ease-out motion-reduce:transition-none',
                      !processOpen && '-rotate-90',
                    )}
                  >
                    <ChevronDown className="size-3.5" />
                  </span>
                </button>
              ) : (
                elapsedTime
              )}
            </div>
          )}
          <ReplyTextContext value={turn.finalText}>{blocks}</ReplyTextContext>
          {firstReplyIndex === -1 && reply && (
            <div className={!hasVisibleBeforeEnd ? undefined : hasOpenProcessBeforeEnd ? 'mt-4' : 'mt-2'}>{reply}</div>
          )}
          {firstReplyIndex === -1 && turn.images.length > 0 && (
            <div className={hasVisibleBeforeEnd || Boolean(reply) ? 'mt-4' : undefined}>
              <AttachmentPreview images={turn.images} />
            </div>
          )}
          {generated.length > 0 && <TurnImageGallery generations={generated} isLive={isLive} isPaused={isPaused} />}
        </div>
        {changes}
        {showSwarmEntry && (
          <div className="mt-2">
            <button
              type="button"
              onClick={onOpenSwarmPanel}
              className="inline-flex min-h-6 cursor-pointer items-center gap-1 rounded-sm text-xs font-medium text-primary transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <Hexagon className="size-3.5 shrink-0" aria-hidden="true" />
              <span>打开 Swarm UI</span>
            </button>
          </div>
        )}
      </div>
      {hasReplyContent && (
        <div
          className={cn(
            'flex items-center gap-1',
            mobile
              ? 'mt-1 max-w-full min-w-0 min-h-9'
              : 'pointer-events-none absolute left-0 top-full z-10 w-max max-w-full opacity-0 transition-opacity focus-within:pointer-events-auto focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100',
          )}
        >
          <div
            className={cn(
              'flex min-w-0 items-center gap-1',
              !mobile && 'min-h-7 rounded-md bg-background/95 backdrop-blur-xs',
            )}
          >
            <MessageActions
              mobile={mobile}
              onCopy={() => navigator.clipboard.writeText(turn.finalText)}
              onCopyError={onCopyError}
              canCopy={hasCopyableText}
              onFork={onFork && typeof turn.userTimestamp === 'number' ? () => onFork(turn.userTimestamp!) : undefined}
              canFork={Boolean(canFork && !turn.isLive && typeof turn.userTimestamp === 'number')}
              unavailableReason={forkUnavailable}
            />
            <MessageTime timestamp={turn.repliedAt} />
          </div>
        </div>
      )}
    </article>
  )
  return (
    <MarkdownHiddenVisualizationsContext.Provider value={visualizationKeys}>
      <MarkdownHiddenImagesContext value={hiddenImagePaths}>{content}</MarkdownHiddenImagesContext>
    </MarkdownHiddenVisualizationsContext.Provider>
  )
}
