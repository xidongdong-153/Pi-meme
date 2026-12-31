import * as React from 'react'
import type { PiPauseInterval } from '@pi-meme/contracts/pi'
import { activeDuration } from '../model/active-duration'
import type { ActivityItem } from '../model/types'
import { isCommandExecution, isToolPendingDisplay } from '../model/tool-details'
import { cn } from '@pi-meme/ui/lib/utils'
import { BookOpen, ChevronDown, Images, Pencil, Search, Sparkles, SquareTerminal, Wrench } from 'lucide-react'
import {
  currentActivity,
  groupActivitiesByFocus,
  groupAdjacentActivities,
  summarizeActivities,
  formatDurationChinese,
} from '../model/activity-summary'
import { MarkdownContent } from '../content/markdown-content'
import { ThinkingActivityRow } from './thinking-activity-row'
import { ToolActivityRow } from './tool-activity-row'
import { DisclosureDetails, RetainedDisclosure } from './retained-disclosure'
import { ActivityDuration } from './activity-duration'

const activityIcons = {
  command: SquareTerminal,
  read: BookOpen,
  write: Pencil,
  edit: Pencil,
  image: Images,
  'image-generation': Images,
  search: Search,
  generic: Wrench,
  thinking: Sparkles,
}

const ActivityDisclosure = React.memo(ActivityDisclosureContent)
const FocusPhaseSection = React.memo(FocusPhaseSectionContent)
const ActivityRow = React.memo(ActivityRowContent)
export const ActivityGroup = React.memo(ActivityGroupContent)

function ActivityGroupContent({
  items,
  isLive = false,
  isPaused = false,
  pauseIntervals,
  durationMs,
  startedAt,
  showElapsedTime = true,
  onToggle,
  className,
}: {
  items: ActivityItem[]
  isLive?: boolean
  isPaused?: boolean
  pauseIntervals?: PiPauseInterval[]
  durationMs?: number
  startedAt?: number
  showElapsedTime?: boolean
  onToggle?: () => void
  className?: string
}) {
  const segments = React.useMemo(() => groupAdjacentActivities(items), [items])

  return (
    <div className={cn('flex w-full min-w-0 flex-col gap-2', className)}>
      {showElapsedTime && (
        <div className="conversation-event text-muted-foreground">
          <ActivityElapsedTime
            isLive={isLive}
            isPaused={isPaused}
            startedAt={startedAt}
            durationMs={durationMs}
            pauseIntervals={pauseIntervals}
          />
        </div>
      )}
      {segments.map((segment, index) =>
        segment.type === 'text' ? (
          <MarkdownContent
            key={segment.id ?? index}
            isStreaming={isLive && index === segments.length - 1}
            imagePresentation="activity"
          >
            {segment.text}
          </MarkdownContent>
        ) : (
          <ActivityDisclosure
            key={segment.items[0]!.id}
            items={segment.items}
            isLive={isLive && index === segments.length - 1}
            isPaused={isPaused}
            onToggle={onToggle}
          />
        ),
      )}
    </div>
  )
}

function ActivityDisclosureContent({
  items,
  isLive,
  isPaused,
  onToggle,
}: {
  items: ActivityItem[]
  isLive: boolean
  isPaused: boolean
  onToggle?: () => void
}) {
  const [open, setOpen] = React.useState(false)
  const [phaseOpenMap, setPhaseOpenMap] = React.useState<Record<string, boolean>>({})
  const [childOpenMap, setChildOpenMap] = React.useState<Record<string, boolean>>({})
  const detailsId = React.useId()

  const meta = React.useMemo(() => summarizeActivities(items, isLive, isPaused), [items, isLive, isPaused])
  const focusResult = React.useMemo(() => groupActivitiesByFocus(items), [items])
  const visibleGroups = React.useMemo(
    () =>
      focusResult.groups
        .map((group) => ({
          id: group.id,
          focus: group.focus,
          items: group.items.filter(
            (item): item is Exclude<ActivityItem, { type: 'narration' }> =>
              item.type !== 'narration' && !isToolPendingDisplay(item),
          ),
        }))
        .filter((group) => group.items.length > 0),
    [focusResult],
  )
  const totalFocusGroups = React.useMemo(
    () => visibleGroups.filter((group) => Boolean(group.focus)).length,
    [visibleGroups],
  )
  const hasVisibleItems = visibleGroups.length > 0
  const timedItem = React.useMemo(
    () => (isLive ? currentActivity(items) : items.length === 1 ? items[0] : undefined),
    [items, isLive],
  )
  const waitingForInput = meta.status === 'waiting'
  const IconComponent = activityIcons[meta.kind]
  // 工具交接期间保持扫光连续，避免每次收到结果都停止并重启动画。
  const isWorking = isLive && !isPaused && (meta.status === 'running' || meta.status === 'complete')
  const showCommandDuration = Boolean(
    !open && timedItem && timedItem.type !== 'narration' && isCommandExecution(timedItem),
  )

  const toggle = () => {
    onToggle?.()
    setOpen(!open)
  }
  const togglePhase = React.useCallback(
    (id: string, currentOpen: boolean) => {
      onToggle?.()
      setPhaseOpenMap((prev) => ({ ...prev, [id]: !currentOpen }))
    },
    [onToggle],
  )
  const toggleChild = React.useCallback(
    (id: string) => setChildOpenMap((previous) => ({ ...previous, [id]: !previous[id] })),
    [],
  )

  if (!hasVisibleItems) {
    if (!isLive) return null
    return (
      <div className="conversation-event flex min-h-6 w-full min-w-0 items-center gap-2 pr-1 text-muted-foreground">
        <span aria-hidden="true" className="inline-flex size-[1.4em] shrink-0 items-center justify-center">
          <IconComponent className="size-[1.15em]" />
        </span>
        <span
          role={waitingForInput ? 'status' : undefined}
          className={cn('min-w-0 flex-1 truncate', isWorking && 'thought-shimmer')}
        >
          {meta.summary}
        </span>
      </div>
    )
  }

  return (
    <div className="min-w-0">
      <div className="flex min-w-0 items-center gap-1">
        <button
          type="button"
          aria-label={`活动详情：${meta.summary}`}
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={toggle}
          className="conversation-activity-toggle group/activity-toggle flex min-h-6 w-fit max-w-full min-w-0 items-center gap-2 rounded-sm pr-1 text-left text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
        >
          <span aria-hidden="true" className="inline-flex size-[1.4em] shrink-0 items-center justify-center">
            <IconComponent className="size-[1.15em]" />
          </span>
          <span
            role={waitingForInput ? 'status' : undefined}
            className={cn('min-w-0 truncate', isWorking && 'thought-shimmer')}
          >
            {meta.summary}
          </span>
          {showCommandDuration && timedItem && timedItem.type !== 'narration' && (
            <ActivityDuration
              startedAt={timedItem.startedAt}
              durationMs={timedItem.durationMs}
              isRunning={isLive && timedItem.status === 'running'}
              isPaused={isPaused}
              label="命令用时"
            />
          )}
          <span
            aria-hidden="true"
            className={cn(
              'inline-flex size-[1.4em] shrink-0 items-center justify-center text-xs text-muted-foreground/60 transition-[color,opacity,rotate] duration-200 ease-out motion-reduce:transition-none group-hover/activity-toggle:opacity-100 group-hover/activity-toggle:text-foreground group-focus-visible/activity-toggle:opacity-100 group-focus-visible/activity-toggle:text-foreground',
              !open && '-rotate-90 opacity-0',
            )}
          >
            <ChevronDown className="size-3.5" />
          </span>
        </button>
      </div>
      <RetainedDisclosure
        open={open}
        id={detailsId}
        aria-hidden={!open}
        inert={!open}
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
          open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
        )}
      >
        <DisclosureDetails>
          {() => (
            <div
              role="group"
              aria-label="活动详情列表"
              className="mt-1 ml-[0.7em] space-y-1 border-l border-border/60 py-1 pl-3 [&_pre]:whitespace-pre-wrap [&_pre]:[overflow-wrap:anywhere]"
            >
              {focusResult.grouped
                ? visibleGroups.map((group, index) => {
                    if (!group.focus) {
                      return (
                        <div key={group.id} className="space-y-1 pt-1.5 first:pt-0">
                          {group.items.map((item) => (
                            <ActivityRow
                              key={item.id}
                              item={item}
                              open={Boolean(childOpenMap[item.id])}
                              onToggle={toggleChild}
                              isPaused={isPaused}
                              isLive={isLive}
                            />
                          ))}
                        </div>
                      )
                    }
                    const hasError = group.items.some((item) => item.type !== 'thinking' && item.status === 'error')
                    const isLastGroup = index === visibleGroups.length - 1
                    const defaultOpen = hasError || totalFocusGroups === 1 || (isLive && isLastGroup)
                    const phaseOpen = phaseOpenMap[group.id] ?? defaultOpen
                    return (
                      <FocusPhaseSection
                        key={group.id}
                        id={group.id}
                        focus={group.focus}
                        items={group.items}
                        open={phaseOpen}
                        onToggle={togglePhase}
                        childOpenMap={childOpenMap}
                        onToggleChild={toggleChild}
                        isPaused={isPaused}
                        isLive={isLive}
                      />
                    )
                  })
                : visibleGroups.flatMap((group) =>
                    group.items.map((item) => (
                      <ActivityRow
                        key={item.id}
                        item={item}
                        open={Boolean(childOpenMap[item.id])}
                        onToggle={toggleChild}
                        isPaused={isPaused}
                        isLive={isLive}
                      />
                    )),
                  )}
            </div>
          )}
        </DisclosureDetails>
      </RetainedDisclosure>
    </div>
  )
}

function FocusPhaseSectionContent({
  id,
  focus,
  items,
  open,
  onToggle,
  childOpenMap,
  onToggleChild,
  isPaused,
  isLive,
}: {
  id: string
  focus: string
  items: Exclude<ActivityItem, { type: 'narration' }>[]
  open: boolean
  onToggle: (id: string, currentOpen: boolean) => void
  childOpenMap: Record<string, boolean>
  onToggleChild: (id: string) => void
  isPaused: boolean
  isLive: boolean
}) {
  const panelId = React.useId()

  return (
    <div className="min-w-0 pt-1.5 first:pt-0">
      <button
        type="button"
        aria-label={`阶段：${focus}`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => onToggle(id, open)}
        className="group/phase-toggle flex min-h-6 w-fit max-w-full min-w-0 items-center gap-1.5 rounded-sm pr-1 text-left text-xs font-medium text-muted-foreground/85 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
      >
        <span className="min-w-0 truncate">{focus}</span>
        <span
          aria-hidden="true"
          className={cn(
            'inline-flex size-[1.25em] shrink-0 items-center justify-center text-muted-foreground/60 transition-[color,rotate] duration-200 ease-out motion-reduce:transition-none group-hover/phase-toggle:text-foreground group-focus-visible/phase-toggle:text-foreground',
            !open && '-rotate-90',
          )}
        >
          <ChevronDown className="size-3.5" />
        </span>
      </button>
      <RetainedDisclosure
        open={open}
        id={panelId}
        aria-hidden={!open}
        inert={!open}
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
          open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
        )}
      >
        <DisclosureDetails>
          {() => (
            <div
              role="region"
              aria-label={`阶段详情：${focus}`}
              className="mt-1 ml-[0.45em] space-y-1 border-l border-border/50 py-0.5 pl-3"
            >
              {items.map((item) => (
                <ActivityRow
                  key={item.id}
                  item={item}
                  open={Boolean(childOpenMap[item.id])}
                  onToggle={onToggleChild}
                  isPaused={isPaused}
                  isLive={isLive}
                />
              ))}
            </div>
          )}
        </DisclosureDetails>
      </RetainedDisclosure>
    </div>
  )
}

function ActivityRowContent({
  item,
  open,
  onToggle,
  isPaused,
  isLive,
}: {
  item: Exclude<ActivityItem, { type: 'narration' }>
  open: boolean
  onToggle: (id: string) => void
  isPaused: boolean
  isLive: boolean
}) {
  const toggle = React.useCallback(() => onToggle(item.id), [onToggle, item.id])
  return item.type === 'thinking' ? (
    <ThinkingActivityRow item={item} open={open} onToggle={toggle} isPaused={isPaused} isLive={isLive} />
  ) : (
    <ToolActivityRow item={item} open={open} onToggle={toggle} isPaused={isPaused} isLive={isLive} actions={null} />
  )
}

export function ActivityElapsedTime({
  isLive,
  isPaused,
  startedAt,
  durationMs,
  pauseIntervals,
}: {
  isLive: boolean
  isPaused: boolean
  startedAt?: number
  durationMs?: number
  pauseIntervals?: PiPauseInterval[]
}) {
  const [mountedAt] = React.useState(Date.now)
  const [now, setNow] = React.useState(Date.now)
  const start = startedAt ?? mountedAt

  React.useEffect(() => {
    if (!isLive || isPaused) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [isLive, isPaused])

  const elapsedMs = activeDuration(
    start,
    isLive ? Math.max(now, Date.now()) : start + (durationMs ?? 0),
    pauseIntervals,
  )
  const duration = formatDurationChinese(elapsedMs)
  if (duration) return <>用时 {duration}</>
  if (isLive) return <>{isPaused ? '已暂停' : '处理中'}</>
  return <>{durationMs === undefined ? '已结束' : '用时不足1秒'}</>
}

/** 兼容旧名称 ActionGroup */
export const ActionGroup = ActivityGroup
