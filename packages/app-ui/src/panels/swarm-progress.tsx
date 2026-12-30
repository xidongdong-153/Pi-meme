import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, Columns2, Maximize2 } from 'lucide-react'
import type { SwarmEvent, SwarmSnapshot } from '@pi-meme/contracts/swarm'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@pi-meme/ui/components/ui/dialog'
import { Slider } from '@pi-meme/ui/components/ui/slider'
import { cn } from '@pi-meme/ui/lib/utils'
import { SwarmTextButton } from './swarm-controls'
import { buildSwarmGraph, memberGraphStatus, taskGraphStatus } from './swarm-graph-data'
import type { GraphScene } from './swarm-graph-layout'
import { SwarmGraphPreview } from './swarm-graph-scene'
import {
  liveGraphState,
  projectReplayFrame,
  replayTime,
  type ReplayTimeline,
  type SwarmGraphState,
} from './swarm-replay'

const hiveOptions = { view: 'hive', hideInactive: false, expandBroadcast: false } as const
const thumbnailLimit = 9

function frameCaption(event: Exclude<SwarmEvent, { type: 'delivery_updated' }>, state: SwarmGraphState) {
  switch (event.type) {
    case 'team_updated':
      return event.team.status === 'closed' ? '团队已结束' : event.team.goal
    case 'thread_updated':
      return `线程 · ${event.thread.title}`
    case 'group_updated':
      return `工作组 · ${event.group.name}`
    case 'member_updated':
      return `@${event.member.name} · ${memberGraphStatus[event.member.status].label}`
    case 'task_updated':
      return `${event.task.title} · ${taskGraphStatus[event.task.status].label}`
    case 'post_added': {
      const { author, seq, text } = event.post
      const name =
        author.kind === 'member'
          ? (state.members.find((member) => member.memberId === author.memberId)?.name ?? author.memberId)
          : author.kind === 'user'
            ? '用户'
            : '系统'
      return `#${seq} ${name} · ${text}`
    }
  }
}

const ProgressThumbnail = memo(({ timeline, index }: { timeline: ReplayTimeline; index: number }) => {
  const scene = useMemo(() => {
    const state = projectReplayFrame(timeline, index)
    return state && buildSwarmGraph(state, hiveOptions).scene
  }, [timeline, index])
  return scene ? <SwarmGraphPreview scene={scene} /> : null
})

function ProgressScene({ scene }: { scene: GraphScene }) {
  return (
    <div className="swarm-frame-layer" aria-hidden="true">
      <SwarmGraphPreview scene={scene} />
    </div>
  )
}

function ProgressScrubber({
  index,
  count,
  valueText,
  onSelect,
}: {
  index: number
  count: number
  valueText: string
  onSelect: (index: number) => void
}) {
  return (
    <div className="relative flex">
      <Slider
        aria-label="拖动查看团队进度"
        aria-valuetext={valueText}
        className="swarm-timeline swarm-progress-scrubber w-full"
        min={0}
        max={count - 1}
        value={index}
        disabled={count < 2}
        onChange={(event) => onSelect(Number(event.currentTarget.value))}
      />
      {count > 1 && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-2 top-1/2 flex -translate-y-1/2 justify-between"
        >
          {Array.from({ length: Math.min(count, 16) }, (_, tick) => (
            <span key={tick} className="size-1 rounded-full bg-muted-foreground/65" />
          ))}
        </span>
      )}
    </div>
  )
}

export function SwarmProgress({
  snapshot,
  timeline,
  loading,
  visible,
  onOpenReplay,
}: {
  snapshot: SwarmSnapshot
  timeline: ReplayTimeline
  loading: boolean
  visible: boolean
  onOpenReplay: (seq?: number) => void
}) {
  const [selectedSeq, setSelectedSeq] = useState<number>()
  const [comparing, setComparing] = useState(false)
  const [comparison, setComparison] = useState(50)
  const [timelineOpen, setTimelineOpen] = useState(false)
  if (!visible && timelineOpen) setTimelineOpen(false)
  const activeThumbnail = useRef<HTMLButtonElement>(null)
  const replayAfterClose = useRef<{ seq?: number }>(undefined)
  const { frames } = timeline
  const complete = timeline.throughSeq >= snapshot.latestSeq
  const count = Math.max(1, frames.length + Number(!complete))
  const lastIndex = count - 1
  const historicalIndex = selectedSeq === undefined ? -1 : frames.findIndex(({ event }) => event.seq === selectedSeq)
  const index = historicalIndex < 0 ? lastIndex : historicalIndex
  const isCurrent = index === lastIndex
  const event = frames[index]?.event
  const current = useMemo(() => liveGraphState(snapshot), [snapshot])
  const selected = useMemo(
    () => (isCurrent ? current : (projectReplayFrame(timeline, index) ?? current)),
    [isCurrent, current, timeline, index],
  )
  const currentScene = useMemo(() => buildSwarmGraph(current, hiveOptions).scene, [current])
  const selectedScene = useMemo(
    () => (isCurrent ? currentScene : buildSwarmGraph(selected, hiveOptions).scene),
    [isCurrent, currentScene, selected],
  )
  const timestamp = event?.createdAt ?? snapshot.posts.at(-1)?.createdAt ?? snapshot.team.updatedAt
  const time = replayTime(timestamp)
  const caption = event ? frameCaption(event, selected) : undefined
  const compare = comparing && !isCurrent
  const position = `${index + 1} / ${count}`
  const frameLabel = isCurrent ? '当前' : position
  const completed = selected.tasks.filter((task) => task.status === 'completed').length
  const modalOpen = visible && timelineOpen
  const thumbStart = Math.max(0, Math.min(index - Math.floor(thumbnailLimit / 2), count - thumbnailLimit))
  const thumbCount = Math.min(count, thumbnailLimit)

  useEffect(() => {
    if (modalOpen) activeThumbnail.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [index, modalOpen])

  function selectFrame(next: number) {
    if (next < 0 || next > lastIndex) return
    setSelectedSeq(next === lastIndex ? undefined : frames[next]?.event.seq)
    if (next === lastIndex) setComparing(false)
  }

  const frameSummary = (
    <div className="flex flex-col gap-1">
      {caption && (
        <p
          className="line-clamp-2 text-chrome-base font-medium leading-relaxed [overflow-wrap:anywhere]"
          title={caption}
        >
          {caption}
        </p>
      )}
      <p className="text-xs text-muted-foreground tabular-nums">
        {completed} / {selected.tasks.length} 项任务已完成
      </p>
    </div>
  )

  return (
    <section aria-label="团队进度" className="swarm-card flex flex-col gap-2 p-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 className="swarm-caption">进度</h3>
        {time && (
          <time dateTime={timestamp} className="text-chrome-xs text-muted-foreground tabular-nums">
            {time}
          </time>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Button
            size="xs"
            variant={compare ? 'secondary' : 'ghost'}
            aria-pressed={compare}
            disabled={count < 2}
            onClick={() => {
              if (isCurrent) selectFrame(lastIndex - 1)
              setComparing(!compare)
            }}
          >
            <Columns2 aria-hidden="true" /> {compare ? '结束对比' : '与当前对比'}
          </Button>
        </div>
      </div>
      <Dialog open={modalOpen} onOpenChange={setTimelineOpen}>
        <div
          className="swarm-frame-canvas"
          data-comparing={compare || undefined}
          style={{ '--swarm-frame-split': `${comparison}%` } as CSSProperties}
        >
          <ProgressScene scene={compare ? currentScene : selectedScene} />
          {compare && (
            <>
              <div className="swarm-frame-history">
                <ProgressScene scene={selectedScene} />
              </div>
              <Slider
                aria-label="对比历史与当前"
                aria-valuetext={`历史 ${comparison}%，当前 ${100 - comparison}%`}
                className="swarm-frame-comparison"
                value={comparison}
                onChange={(event) => setComparison(Number(event.currentTarget.value))}
              />
              <span className="swarm-frame-label right-11">当前</span>
            </>
          )}
          <span className="swarm-frame-label left-2">{frameLabel}</span>
          <DialogTrigger asChild>
            <Button
              size="icon-sm"
              variant="outline"
              className="absolute top-2 right-2 z-[3] border-[var(--surface-hairline)] bg-card"
              aria-label="打开完整时间线"
              title="打开完整时间线"
            >
              <Maximize2 aria-hidden="true" />
            </Button>
          </DialogTrigger>
        </div>
        <DialogContent
          className="swarm-panel swarm-progress-dialog w-[calc(100%-1.5rem)] max-w-5xl gap-3 p-4"
          closeButtonProps={{ 'aria-label': '关闭时间线' }}
          onCloseAutoFocus={(event) => {
            const replay = replayAfterClose.current
            replayAfterClose.current = undefined
            if (!visible) event.preventDefault()
            else if (replay) {
              event.preventDefault()
              window.requestAnimationFrame(() => onOpenReplay(replay.seq))
            }
          }}
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pr-8">
            <DialogTitle>完整时间线</DialogTitle>
            <span className="text-xs text-muted-foreground tabular-nums">{position}</span>
            <time dateTime={timestamp} className="text-xs text-muted-foreground tabular-nums">
              {time}
            </time>
          </div>
          <DialogDescription className="sr-only">选择进度帧，查看当时的团队和任务完成情况。</DialogDescription>
          <div className="swarm-frame-canvas swarm-frame-canvas-large">
            <ProgressScene scene={selectedScene} />
            <Button
              type="button"
              size="icon-sm"
              variant="secondary"
              aria-label="上一帧"
              disabled={index === 0}
              className="absolute top-1/2 left-2 -translate-y-1/2"
              onClick={() => selectFrame(index - 1)}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="secondary"
              aria-label="下一帧"
              disabled={index === lastIndex}
              className="absolute top-1/2 right-2 -translate-y-1/2"
              onClick={() => selectFrame(index + 1)}
            >
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            {frameSummary}
            <ProgressScrubber index={index} count={count} valueText={`${frameLabel} ${time}`} onSelect={selectFrame} />
            <div role="group" aria-label="进度帧预览" className="flex gap-2 overflow-x-auto p-1">
              {Array.from({ length: thumbCount }, (_, offset) => {
                const frameIndex = offset + thumbStart
                const active = frameIndex === index
                const currentFrame = frameIndex === lastIndex
                const date = replayTime(frames[frameIndex]?.event.createdAt)
                return (
                  <button
                    key={currentFrame ? 'current' : frames[frameIndex].event.seq}
                    ref={active ? activeThumbnail : undefined}
                    type="button"
                    aria-label={currentFrame ? '当前进度' : `第 ${frameIndex + 1} 帧，${date}`}
                    aria-pressed={active}
                    title={currentFrame ? '当前进度' : date}
                    className={cn(
                      'swarm-frame-thumb relative h-14 w-20 shrink-0 overflow-hidden rounded-md border bg-[var(--swarm-graph-paper)] hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-ring',
                      active ? 'border-primary' : 'border-border',
                    )}
                    onClick={() => selectFrame(frameIndex)}
                  >
                    {currentFrame ? (
                      <SwarmGraphPreview scene={currentScene} />
                    ) : (
                      <ProgressThumbnail timeline={timeline} index={frameIndex} />
                    )}
                    <span className="absolute bottom-0.5 left-0.5 rounded bg-card/90 px-1 text-[10px] tabular-nums">
                      {currentFrame ? '当前' : frameIndex + 1}
                    </span>
                  </button>
                )
              })}
            </div>
            <div className="flex justify-end">
              <SwarmTextButton
                onClick={() => {
                  replayAfterClose.current = { seq: isCurrent ? undefined : selectedSeq }
                  setTimelineOpen(false)
                }}
              >
                查看关系图回放 <ArrowUpRight aria-hidden="true" />
              </SwarmTextButton>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      {frameSummary}
      {loading && (
        <p role="status" className="ui-loading-delayed text-xs text-muted-foreground">
          正在同步进度记录…
        </p>
      )}
      {count > 1 && (
        <div>
          <ProgressScrubber index={index} count={count} valueText={`${frameLabel} ${time}`} onSelect={selectFrame} />
          {!isCurrent && (
            <div className="flex justify-end">
              <SwarmTextButton
                className="text-chrome-xs text-muted-foreground hover:text-foreground"
                onClick={() => selectFrame(lastIndex)}
              >
                回到当前
              </SwarmTextButton>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
