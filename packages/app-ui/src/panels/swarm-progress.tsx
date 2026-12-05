import { memo, useMemo, useState } from 'react'
import { Columns2, Maximize2 } from 'lucide-react'
import type { SwarmEvent, SwarmSnapshot } from '@pi-meme/contracts/swarm'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Slider } from '@pi-meme/ui/components/ui/slider'
import { SwarmTextButton } from './swarm-controls'
import { buildSwarmGraph, memberGraphStatus, taskGraphStatus } from './swarm-graph-data'
import { SwarmGraphPreview } from './swarm-graph-scene'
import {
  liveGraphState,
  projectReplayFrame,
  replayTime,
  type ReplayTimeline,
  type SwarmGraphState,
} from './swarm-replay'

function frameCaption(event: Exclude<SwarmEvent, { type: 'delivery_updated' }>, state: SwarmGraphState) {
  switch (event.type) {
    case 'team_updated':
      return event.team.status === 'closed' ? '团队已结束' : event.team.goal
    case 'thread_updated':
      return `任务主题 · ${event.thread.title}`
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

const ProgressFrame = memo(({ label, state }: { label: string; state: SwarmGraphState }) => {
  const scene = useMemo(
    () => buildSwarmGraph(state, { view: 'hive', hideInactive: false, expandBroadcast: false }).scene,
    [state],
  )
  const done = state.tasks.filter((task) => task.status === 'completed').length
  return (
    <figure aria-label={label} className="min-w-0">
      <div className="swarm-frame-canvas relative">
        <span className="absolute top-2 left-2 rounded-md border border-border bg-card px-1.5 py-0.5 text-[10px] font-medium">
          {label}
        </span>
        <SwarmGraphPreview scene={scene} />
      </div>
      <figcaption className="mt-1.5 flex flex-wrap gap-x-2 text-[11px] text-muted-foreground tabular-nums">
        <span>
          {done}/{state.tasks.length} 项任务完成
        </span>
        <span>{state.members.length} 位成员</span>
        <span>{state.posts.length} 条消息</span>
      </figcaption>
    </figure>
  )
})

export function SwarmProgress({
  snapshot,
  timeline,
  loading,
  onOpenReplay,
}: {
  snapshot: SwarmSnapshot
  timeline: ReplayTimeline
  loading: boolean
  onOpenReplay: (seq?: number) => void
}) {
  const [selectedSeq, setSelectedSeq] = useState<number>()
  const [comparing, setComparing] = useState(false)
  const { frames } = timeline
  const lastIndex = frames.length - 1
  const isCurrent = selectedSeq === undefined
  const index = isCurrent ? lastIndex : frames.findIndex(({ event }) => event.seq === selectedSeq)
  const frame = frames[index]
  const current = useMemo(() => liveGraphState(snapshot), [snapshot])
  const selected = useMemo(
    () => (isCurrent ? current : (projectReplayFrame(timeline, index) ?? current)),
    [isCurrent, current, timeline, index],
  )
  const complete = timeline.throughSeq >= snapshot.latestSeq
  const event = isCurrent && !complete ? undefined : frame?.event
  const time = replayTime(event?.createdAt)
  const caption = event ? frameCaption(event, selected) : undefined
  const compare = comparing && !isCurrent
  function selectFrame(next: number) {
    const seq = next === lastIndex && complete ? undefined : frames[next]?.event.seq
    setSelectedSeq(seq)
    if (seq === undefined) setComparing(false)
  }
  return (
    <section aria-label="进度回放" className="swarm-card space-y-2.5 p-3.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 className="swarm-caption">进度</h3>
        {time && (
          <time dateTime={event?.createdAt} className="text-[11px] text-muted-foreground tabular-nums">
            {time}
          </time>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Button
            size="xs"
            variant={compare ? 'secondary' : 'ghost'}
            aria-pressed={compare}
            disabled={frames.length < 2}
            onClick={() => {
              if (isCurrent) selectFrame(complete ? lastIndex - 1 : lastIndex)
              setComparing(!compare)
            }}
          >
            <Columns2 /> 与当前对比
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="打开完整回放"
            title="打开完整回放"
            onClick={() => onOpenReplay(selectedSeq)}
          >
            <Maximize2 />
          </Button>
        </div>
      </div>
      <div className="swarm-frame-grid" data-compare={compare}>
        <ProgressFrame label={isCurrent ? '当前' : '所选时刻'} state={selected} />
        {compare && <ProgressFrame label="当前" state={current} />}
      </div>
      {caption && (
        <p className="line-clamp-2 text-[13px] font-medium leading-relaxed [overflow-wrap:anywhere]" title={caption}>
          {caption}
        </p>
      )}
      {loading && (
        <p role="status" className="ui-loading-delayed text-xs text-muted-foreground">
          正在同步进度记录…
        </p>
      )}
      {frames.length > 0 && (
        <div>
          <Slider
            aria-label="拖动查看团队进度"
            aria-valuetext={`${isCurrent ? '当前' : '历史'} ${time}`}
            className="w-full"
            min={0}
            max={Math.max(0, lastIndex)}
            value={Math.max(index, 0)}
            disabled={frames.length < 2}
            onChange={(e) => selectFrame(Number(e.target.value))}
          />
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>起点</span>
            {isCurrent ? (
              <span>当前</span>
            ) : (
              <SwarmTextButton
                className="text-[11px]"
                onClick={() => {
                  setSelectedSeq(undefined)
                  setComparing(false)
                }}
              >
                回到当前
              </SwarmTextButton>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
