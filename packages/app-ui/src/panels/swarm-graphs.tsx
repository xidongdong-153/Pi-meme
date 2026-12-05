import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Check, Clock3, Download, Hexagon, Network, Pause, Play, Send, SkipBack, SkipForward, X } from 'lucide-react'
import type { SwarmSnapshot } from '@pi-meme/contracts/swarm'
import { Button, buttonVariants } from '@pi-meme/ui/components/ui/button'
import { Slider } from '@pi-meme/ui/components/ui/slider'
import { Switch } from '@pi-meme/ui/components/ui/switch'
import { useReducedMotion } from '../layout/pane-motion'
import { SwarmSelect } from './swarm-controls'
import { buildSwarmGif, readSwarmGifPalette } from './swarm-gif'
import { buildSwarmGraph, type SwarmGraphOptions, type SwarmGraphView } from './swarm-graph-data'
import { SwarmGraphDetails } from './swarm-graph-details'
import { graphTargetKey, type GraphTarget } from './swarm-graph-layout'
import { SwarmGraphScene } from './swarm-graph-scene'
import {
  type ReplayTimeline,
  liveGraphState,
  projectReplayFrame,
  replayIntervalMs,
  replaySpeeds,
  replayTime,
} from './swarm-replay'
import './swarm-graphs.css'

export type SwarmReplayRequest = { seq?: number }

type SwarmGraphsProps = {
  snapshot: SwarmSnapshot
  timeline: ReplayTimeline
  replayRequest?: SwarmReplayRequest
  historyLoading?: boolean
  connected?: boolean
  visible?: boolean
  onOpenPost: (seq: number) => void
  onOpenMember?: (memberId: string) => void
}

type ReplayCursor = { mode: 'live' } | { mode: 'paused'; seq: number } | { mode: 'playing'; seq: number; end: number }
type GifExport =
  | { status: 'rendering'; progress: number; total: number }
  | { status: 'ready'; url: string; filename: string; label: string; sampled: boolean }
  | { status: 'error'; text: string }

const viewNames = { hive: '蜂巢', mentions: '提及图' } satisfies Record<SwarmGraphView, string>
const speedOptions = replaySpeeds.map((value) => ({ value: String(value), label: `${value}×` }))

export function SwarmGraphs(props: SwarmGraphsProps) {
  return <SwarmGraphsContent key={props.snapshot.team.teamId} {...props} />
}

function SwarmGraphsContent({
  snapshot,
  timeline,
  replayRequest,
  historyLoading = false,
  connected = true,
  visible = true,
  onOpenPost,
  onOpenMember,
}: SwarmGraphsProps) {
  const [options, setOptions] = useState<SwarmGraphOptions>({
    view: 'hive',
    hideInactive: false,
    expandBroadcast: false,
  })
  const [cursor, setCursor] = useState<ReplayCursor>({ mode: 'live' })
  const [speed, setSpeed] = useState(1)
  const [selection, setSelection] = useState<GraphTarget>()
  const [gif, setGif] = useState<GifExport>()
  const root = useRef<HTMLElement>(null)
  const locator = useRef<HTMLButtonElement>(null)
  const exportJob = useRef<AbortController>(null)
  const detailsId = useId()
  const reducedMotion = useReducedMotion()
  const [lastRequest, setLastRequest] = useState<SwarmReplayRequest>()
  if (replayRequest && replayRequest !== lastRequest) {
    setLastRequest(replayRequest)
    setOptions((current) => ({ ...current, view: 'hive' }))
    setSelection(undefined)
    setCursor(replayRequest.seq === undefined ? { mode: 'live' } : { mode: 'paused', seq: replayRequest.seq })
  }
  const frames = timeline.frames
  const lastFrame = frames.at(-1)
  const live = cursor.mode === 'live'
  const playing = cursor.mode === 'playing'
  const frameIndex =
    cursor.mode === 'live' ? frames.length - 1 : frames.findLastIndex(({ event }) => event.seq <= cursor.seq)
  const currentFrame = frames[frameIndex]
  const currentSeq = live ? snapshot.latestSeq : (currentFrame?.event.seq ?? 0)
  const nextFrameSeq = frames[frameIndex + 1]?.event.seq
  const state = useMemo(
    () => (live ? undefined : projectReplayFrame(timeline, frameIndex)) ?? liveGraphState(snapshot),
    [live, timeline, frameIndex, snapshot],
  )
  const model = useMemo(() => buildSwarmGraph(state, options), [state, options])
  const selectedKey = graphTargetKey(selection)
  const selected = model.scene.items.find((item) => item.target && graphTargetKey(item.target) === selectedKey)?.target
  const previousPost = frames.findLast(({ event }) => event.seq < currentSeq && event.type === 'post_added')
  const nextPost = frames.find(({ event }) => event.seq > currentSeq && event.type === 'post_added')
  const teamHistoryComplete = timeline.throughSeq >= snapshot.latestSeq
  const postSeq = state.posts.at(-1)?.seq
  const gifUrl = gif?.status === 'ready' ? gif.url : undefined

  useEffect(() => {
    if (cursor.mode !== 'playing') return
    if (!visible || reducedMotion || nextFrameSeq === undefined || nextFrameSeq > cursor.end) {
      setCursor((value) => (value === cursor ? { mode: 'paused', seq: cursor.seq } : value))
      return
    }
    const timer = window.setTimeout(() => {
      setCursor((value) => (value === cursor ? { ...cursor, seq: nextFrameSeq } : value))
    }, replayIntervalMs / speed)
    return () => window.clearTimeout(timer)
  }, [cursor, nextFrameSeq, reducedMotion, speed, visible])

  useEffect(() => () => exportJob.current?.abort(), [])
  useEffect(() => {
    if (gifUrl) return () => URL.revokeObjectURL(gifUrl)
  }, [gifUrl])

  function pauseAt(seq: number) {
    setCursor({ mode: 'paused', seq })
  }

  function pausePlayback() {
    if (cursor.mode === 'playing') pauseAt(cursor.seq)
  }

  function togglePlayback() {
    if (cursor.mode === 'playing') pauseAt(cursor.seq)
    else if (lastFrame && !reducedMotion) {
      const start = !live && frameIndex < frames.length - 1 ? (currentFrame ?? frames[0]) : frames[0]
      setCursor({ mode: 'playing', seq: start.event.seq, end: lastFrame.event.seq })
    }
  }

  function toggleLive() {
    if (!live) setCursor({ mode: 'live' })
    else if (lastFrame && teamHistoryComplete) pauseAt(lastFrame.event.seq)
  }

  function select(target: GraphTarget) {
    pausePlayback()
    setSelection(target)
    window.requestAnimationFrame(() => {
      document.getElementById(detailsId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
  }

  function openPost(seq: number) {
    pausePlayback()
    onOpenPost(seq)
  }

  async function exportGif() {
    if (exportJob.current || !root.current || !frames.length) return
    const controller = new AbortController()
    exportJob.current = controller
    setGif({ status: 'rendering', progress: 0, total: 0 })
    try {
      const name = viewNames[options.view]
      const { blob, sampled } = await buildSwarmGif(timeline, options, {
        speed,
        palette: readSwarmGifPalette(root.current),
        signal: controller.signal,
        onProgress: (progress, total) => setGif({ status: 'rendering', progress, total }),
      })
      if (controller.signal.aborted) return
      const title =
        (snapshot.team.title ?? 'swarm')
          .replace(/[\\/:*?"<>|]/g, '-')
          .trim()
          .slice(0, 48) || 'swarm'
      setGif({
        status: 'ready',
        url: URL.createObjectURL(blob),
        filename: `${title}-${options.view}.gif`,
        label: name,
        sampled,
      })
    } catch (error) {
      if (!controller.signal.aborted)
        setGif({ status: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      if (exportJob.current === controller) exportJob.current = null
    }
  }

  function cancelGif() {
    exportJob.current?.abort()
    exportJob.current = null
    setGif(undefined)
  }

  const currentEventTime = currentFrame?.event.createdAt
  const liveTime = useMemo(() => {
    const candidates = [
      currentEventTime,
      snapshot.posts.at(-1)?.createdAt,
      ...snapshot.members.map((member) => member.updatedAt),
      ...snapshot.tasks.map((task) => task.updatedAt),
    ]
    return candidates.reduce(
      (latest, time) => (time && (!latest || time > latest) ? time : latest),
      snapshot.team.updatedAt,
    )
  }, [currentEventTime, snapshot])
  const replayTimeLabel = replayTime(live ? liveTime : currentEventTime)
  const positionLabel = [replayTimeLabel, postSeq === undefined ? '尚无帖子' : `#${postSeq}`]
    .filter(Boolean)
    .join(' · ')
  const graphTargets = model.scene.items.flatMap((item) => {
    const value = graphTargetKey(item.target)
    return item.target && value ? [{ value, label: item.label ?? item.key, target: item.target }] : []
  })
  const openMember = onOpenMember
    ? (memberId: string) => {
        pausePlayback()
        onOpenMember(memberId)
      }
    : undefined

  return (
    <section ref={root} aria-label="Swarm 关系图" className="swarm-graphs flex min-w-0 flex-col gap-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="关系图视图" className="inline-flex gap-0.5 rounded-lg border border-border p-0.5">
          {(['hive', 'mentions'] as const).map((view) => {
            const Icon = view === 'hive' ? Hexagon : Network
            return (
              <Button
                key={view}
                type="button"
                size="sm"
                variant={options.view === view ? 'secondary' : 'ghost'}
                aria-pressed={options.view === view}
                onClick={() => setOptions((current) => ({ ...current, view }))}
              >
                <Icon aria-hidden="true" /> {viewNames[view]}
              </Button>
            )
          })}
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span role="status" className="inline-flex shrink-0 items-center gap-1.5">
            <span
              aria-hidden="true"
              className={`size-1.5 rounded-full ${live && connected ? 'bg-primary' : 'bg-muted-foreground'}`}
            />
            {playing ? '回放中' : live ? (connected ? '实时' : '离线') : '已暂停'}
          </span>
          <span>{state.posts.length} 条帖子</span>
        </div>
      </div>

      <div className="grid min-w-0 gap-1 rounded-lg border border-border px-2 py-1.5">
        <div className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            size="sm"
            variant={playing ? 'secondary' : 'ghost'}
            disabled={!frames.length || reducedMotion}
            onClick={togglePlayback}
          >
            {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />} {playing ? '暂停' : '播放'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="上一帖"
            disabled={!previousPost}
            onClick={() => previousPost && pauseAt(previousPost.event.seq)}
          >
            <SkipBack aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="下一帖"
            disabled={!nextPost}
            onClick={() => nextPost && pauseAt(nextPost.event.seq)}
          >
            <SkipForward aria-hidden="true" />
          </Button>
          <SwarmSelect
            compact
            label="回放速度"
            className="w-auto"
            value={String(speed)}
            options={speedOptions}
            onValueChange={(value) => setSpeed(Number(value))}
          />
          <Button
            type="button"
            size="sm"
            variant={live ? 'secondary' : 'outline'}
            aria-pressed={live}
            aria-label={live ? '暂停实时跟随' : '回到实时'}
            className="ml-auto"
            disabled={live && (!lastFrame || !teamHistoryComplete)}
            onClick={toggleLive}
          >
            {live ? '实时跟随' : '回到实时'}
          </Button>
        </div>
        <Slider
          className="w-full"
          min={0}
          max={Math.max(0, frames.length - 1)}
          value={Math.max(0, frameIndex)}
          disabled={frames.length < 2}
          aria-label="Swarm 回放时间轴"
          aria-valuetext={positionLabel}
          onChange={(event) => {
            const frame = frames[Number(event.target.value)]
            if (frame) pauseAt(frame.event.seq)
          }}
        />
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-2 text-xs text-muted-foreground">
          <span className="tabular-nums">{positionLabel}</span>
          {currentFrame ? (
            <span className="shrink-0 tabular-nums">
              {frameIndex + 1}/{frames.length}
            </span>
          ) : null}
        </div>
        {historyLoading ? (
          <p role="status" className="text-xs text-muted-foreground">
            正在同步回放记录…
          </p>
        ) : null}
        {!historyLoading && !frames.length ? (
          <p className="text-xs text-muted-foreground">暂无可回放的团队历史</p>
        ) : null}
        {!historyLoading && frames.length > 0 && !teamHistoryComplete ? (
          <p className="text-xs text-muted-foreground">回放使用已同步的历史</p>
        ) : null}
        {reducedMotion && frames.length > 0 ? (
          <p className="text-xs text-muted-foreground">已开启减少动态效果，可拖动时间轴或逐帖查看</p>
        ) : null}
      </div>

      {options.view === 'mentions' ? (
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs">
          <label className="inline-flex min-h-8 cursor-pointer items-center gap-2">
            隐藏非活跃
            <Switch
              label="隐藏非活跃"
              description="只保留当前图中发出或收到提及的节点"
              checked={options.hideInactive}
              onChange={(hideInactive) => setOptions((current) => ({ ...current, hideInactive }))}
            />
          </label>
          <label className="inline-flex min-h-8 cursor-pointer items-center gap-2">
            展开 @all
            <Switch
              label="展开 @all"
              checked={options.expandBroadcast}
              onChange={(expandBroadcast) => setOptions((current) => ({ ...current, expandBroadcast }))}
            />
          </label>
        </div>
      ) : null}

      <SwarmGraphScene scene={model.scene} title={viewNames[options.view]} selected={selected} onSelect={select} />
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 text-xs text-muted-foreground">
        {model.view === 'hive' ? (
          <ul className="flex flex-wrap gap-x-3 gap-y-1">
            <li className="inline-flex items-center gap-1">
              <Check className="swarm-graph-legend-done size-3.5" aria-hidden="true" />
              已完成任务
            </li>
            <li className="inline-flex items-center gap-1">
              <Send className="swarm-graph-legend-message size-3.5" aria-hidden="true" />
              {live ? '最新发帖' : '此时发帖'}
            </li>
            <li className="inline-flex items-center gap-1">
              <Clock3 className="swarm-graph-legend-waiting size-3.5" aria-hidden="true" />
              等待中
            </li>
          </ul>
        ) : (
          <p>{model.edges.length ? '箭头指向被提及者，线宽表示帖子数' : '此时没有定向提及'}</p>
        )}
        {graphTargets.length ? (
          <SwarmSelect
            compact
            ref={locator}
            label="定位图中节点或连线"
            className="max-w-52"
            value={graphTargetKey(selected) ?? ''}
            options={[{ value: '', label: '定位节点或连线' }, ...graphTargets]}
            onValueChange={(value) => {
              const item = graphTargets.find((entry) => entry.value === value)
              if (item) select(item.target)
              else setSelection(undefined)
            }}
          />
        ) : null}
      </div>

      {selected ? (
        <SwarmGraphDetails
          id={detailsId}
          state={state}
          model={model}
          selected={selected}
          onSelect={select}
          onClear={() => {
            setSelection(undefined)
            locator.current?.focus({ preventScroll: true })
          }}
          onOpenMember={openMember}
          onOpenPost={openPost}
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!frames.length || gif?.status === 'rendering'}
          onClick={() => void exportGif()}
        >
          <Download aria-hidden="true" /> 导出 GIF
        </Button>
        {gif?.status === 'rendering' ? (
          <>
            <span role="status" className="text-xs text-muted-foreground">
              {gif.total ? `正在生成 ${gif.progress}/${gif.total}` : '正在生成…'}
            </span>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="取消 GIF 导出" onClick={cancelGif}>
              <X aria-hidden="true" />
            </Button>
          </>
        ) : null}
        {gif?.status === 'ready' ? (
          <>
            <a href={gif.url} download={gif.filename} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              下载{gif.label} GIF
            </a>
            {gif.sampled ? <span className="text-xs text-muted-foreground">长回放已按时间轴抽帧</span> : null}
          </>
        ) : null}
        {gif?.status === 'error' ? (
          <p role="alert" className="text-xs text-destructive [overflow-wrap:anywhere]">
            GIF 导出失败。{gif.text}
          </p>
        ) : null}
      </div>
    </section>
  )
}
