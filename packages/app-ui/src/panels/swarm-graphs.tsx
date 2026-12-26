import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Download, Pause, Play, SkipBack, X } from 'lucide-react'
import { formatDurationChinese } from '@pi-meme/conversation/ui/chat/model/activity-summary'
import type { SwarmPost, SwarmSnapshot } from '@pi-meme/contracts/swarm'
import { Button, buttonVariants } from '@pi-meme/ui/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@pi-meme/ui/components/ui/dialog'
import { Slider } from '@pi-meme/ui/components/ui/slider'
import { Switch } from '@pi-meme/ui/components/ui/switch'
import { useReducedMotion } from '../layout/pane-motion'
import { swarmPostAuthorName } from './swarm-board-post'
import { SwarmSelect } from './swarm-controls'
import { buildSwarmGif, readSwarmGifPalette } from './swarm-gif'
import { buildSwarmGraph, type SwarmGraphOptions, type SwarmGraphView } from './swarm-graph-data'
import { SwarmGraphDetails } from './swarm-graph-details'
import { graphTargetKey, type GraphTarget } from './swarm-graph-layout'
import { SwarmGraphScene } from './swarm-graph-scene'
import {
  type ReplayTimeline,
  type ReplayTiming,
  type SwarmGraphState,
  projectReplayFrame,
  replayDelayMs,
  replayFrameTime,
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
  onOpenConversation: (memberId: string) => boolean
}

type ReplayCursor =
  | { mode: 'live' }
  | { mode: 'paused'; seq: number }
  | { mode: 'playing'; seq: number; end: number; byPost: boolean; timing: ReplayTiming }
type GifExport =
  | { status: 'rendering'; progress: number; total: number }
  | { status: 'ready'; url: string; filename: string; label: string; frameCount: number; sampled: boolean }
  | { status: 'error'; text: string }

const viewNames = { hive: '蜂巢', mentions: '提及图' } satisfies Record<SwarmGraphView, string>
const paceOptions = [
  { value: 'uniform', label: '匀速回放' },
  { value: 'recorded', label: '真实时间间隔' },
] as const
const speedOptions = replaySpeeds.map((value) => ({ value: String(value), label: `${value}×` }))
const liveHighlightDurationMs = 4000
const legends = {
  hive: [
    { kind: 'done', label: '任务已完成' },
    { kind: 'message', label: '刚发出的消息' },
    { kind: 'waiting', label: '等待成员' },
  ],
  mentions: [
    { kind: 'direct', label: '线宽表示提及次数' },
    { kind: 'broadcast', label: '通过 @all' },
    { kind: 'note', label: '未提及他人的发帖' },
  ],
}

function ReplayPost({ state, onOpen }: { state: SwarmGraphState; onOpen: (seq: number) => void }) {
  const post = state.posts.at(-1)
  if (!post) return null
  const members = new Map(state.members.map((member) => [member.memberId, member]))
  const author = swarmPostAuthorName(post, members)
  const recipients = post.mentions.some((mention) => mention.kind === 'all')
    ? '@all'
    : post.recipientMemberIds.map((id) => `@${members.get(id)?.name ?? id}`).join('、')
  return (
    <article aria-label={`回放帖子 #${post.seq}`} className="min-w-0 rounded-lg bg-secondary/60 px-3 py-2">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
        <span className="font-semibold [overflow-wrap:anywhere]">{author}</span>
        {recipients && (
          <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground" title={recipients}>
            <ArrowRight className="size-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{recipients}</span>
          </span>
        )}
        <time dateTime={post.createdAt} className="ml-auto text-muted-foreground">
          {replayTime(post.createdAt)}
        </time>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          aria-label={`查看原帖 #${post.seq}`}
          onClick={() => onOpen(post.seq)}
        >
          #{post.seq} <ArrowUpRight aria-hidden="true" />
        </Button>
      </header>
      <p className="line-clamp-4 text-[13px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
        {post.text}
      </p>
    </article>
  )
}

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
  onOpenConversation,
}: SwarmGraphsProps) {
  const [options, setOptions] = useState<SwarmGraphOptions>({
    view: 'hive',
    hideInactive: false,
    expandBroadcast: false,
  })
  const [cursor, setCursor] = useState<ReplayCursor>({ mode: 'live' })
  const [timing, setTiming] = useState<ReplayTiming>({ pace: 'uniform', speed: 1 })
  const [selection, setSelection] = useState<GraphTarget>()
  const [gif, setGif] = useState<GifExport>()
  const [gifPreviewOpen, setGifPreviewOpen] = useState(false)
  const latestPost = snapshot.posts.at(-1)
  const [liveMessage, setLiveMessage] = useState<{ postId?: string; highlight?: SwarmPost }>({
    postId: latestPost?.postId,
  })
  const root = useRef<HTMLElement>(null)
  const locator = useRef<HTMLButtonElement>(null)
  const gifExportButton = useRef<HTMLButtonElement>(null)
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
  const postFrames = useMemo(() => timeline.postFrameIndexes.map((index) => timeline.frames[index]), [timeline])
  const lastPostFrame = postFrames.at(-1)
  const live = cursor.mode === 'live'
  if (liveMessage.postId !== latestPost?.postId) {
    setLiveMessage({
      postId: latestPost?.postId,
      highlight: live && visible && connected && snapshot.team.status === 'active' ? latestPost : undefined,
    })
  }
  const playing = cursor.mode === 'playing'
  const frameIndex =
    cursor.mode === 'live' ? frames.length - 1 : frames.findLastIndex(({ event }) => event.seq <= cursor.seq)
  const currentFrame = frames[frameIndex]
  const currentSeq = live ? snapshot.latestSeq : (currentFrame?.event.seq ?? 0)
  const currentEventTime = replayFrameTime(currentFrame)
  const nextPost = postFrames.find(({ event }) => event.seq > currentSeq)
  const nextPlaybackFrame = playing && cursor.byPost ? nextPost : frames[frameIndex + 1]
  const nextFrameSeq = nextPlaybackFrame?.event.seq
  const nextFrameTime = replayFrameTime(nextPlaybackFrame)
  const state = useMemo(
    () =>
      (live ? undefined : projectReplayFrame(timeline, frameIndex)) ?? {
        ...snapshot,
        highlightedPost: liveMessage.highlight,
      },
    [live, timeline, frameIndex, snapshot, liveMessage.highlight],
  )
  const model = useMemo(() => buildSwarmGraph(state, options), [state, options])
  const graphTargets = useMemo(
    () =>
      [...model.scene.items, ...(model.scene.overflow ?? [])].flatMap((item) => {
        const value = graphTargetKey(item.target)
        return value && item.target && item.label ? [{ value, label: item.label, target: item.target }] : []
      }),
    [model.scene],
  )
  const selectedKey = graphTargetKey(selection)
  const selected = graphTargets.find((item) => item.value === selectedKey)?.target
  const postSeq = state.posts.at(-1)?.seq
  const previousPost = state.posts.length
    ? (postFrames.findLast(({ postCount }) => postCount < state.posts.length) ?? frames[0])
    : undefined
  const teamHistoryComplete = timeline.throughSeq >= snapshot.latestSeq
  const gifUrl = gif?.status === 'ready' ? gif.url : undefined

  useEffect(() => {
    if (cursor.mode !== 'playing') return
    if (!visible || reducedMotion || nextFrameSeq === undefined || nextFrameSeq > cursor.end) {
      setCursor((value) => (value === cursor ? { mode: 'paused', seq: cursor.seq } : value))
      return
    }
    const timer = window.setTimeout(
      () => {
        setCursor((value) => (value === cursor ? { ...cursor, seq: nextFrameSeq } : value))
      },
      replayDelayMs(cursor.timing, currentEventTime, nextFrameTime),
    )
    return () => window.clearTimeout(timer)
  }, [cursor, currentEventTime, nextFrameSeq, nextFrameTime, reducedMotion, visible])

  useEffect(() => {
    const postId = liveMessage.highlight?.postId
    if (!postId) return
    const timer = window.setTimeout(
      () => setLiveMessage((message) => (message.highlight?.postId === postId ? { postId: message.postId } : message)),
      liveHighlightDurationMs,
    )
    return () => window.clearTimeout(timer)
  }, [liveMessage.highlight])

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
    if (playing) {
      pauseAt(cursor.seq)
      return
    }
    const end = lastPostFrame ?? lastFrame
    if (!end || reducedMotion) return
    const start = !live && currentSeq < end.event.seq ? (currentFrame ?? frames[0]) : frames[0]
    setCursor({ mode: 'playing', seq: start.event.seq, end: end.event.seq, byPost: Boolean(lastPostFrame), timing })
  }

  function select(target: GraphTarget) {
    pausePlayback()
    setSelection(target)
    window.requestAnimationFrame(() => {
      document.getElementById(detailsId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
  }

  function activateGraphItem(target: GraphTarget) {
    if (target.kind === 'member' && onOpenConversation(target.id)) {
      pausePlayback()
      setSelection(target)
    } else if (target.kind !== 'member' && selectedKey === graphTargetKey(target)) {
      setSelection(undefined)
    } else {
      select(target)
    }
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
      const { blob, frameCount, sampled } = await buildSwarmGif(timeline, options, {
        timing,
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
        frameCount,
        sampled,
      })
      setGifPreviewOpen(true)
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
  const messageSpan = formatDurationChinese(
    Date.parse(latestPost?.createdAt ?? '') - Date.parse(snapshot.posts[0]?.createdAt ?? ''),
  )
  const openMember = onOpenMember
    ? (memberId: string) => {
        pausePlayback()
        onOpenMember(memberId)
      }
    : undefined
  const gifDownload = gif?.status === 'ready' && (
    <a href={gif.url} download={gif.filename} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
      下载{gif.label} GIF
    </a>
  )

  return (
    <section ref={root} aria-label="Swarm 关系图" className="swarm-graphs flex min-w-0 flex-col gap-3 text-sm">
      <div className="min-w-0 space-y-1">
        <div role="group" aria-label="关系图回放" className="flex min-w-0 items-center gap-2">
          <div className="flex shrink-0 items-center">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="跳至回放开头"
              title="跳至回放开头"
              disabled={!frames.length || (!live && frameIndex === 0)}
              onClick={() => frames[0] && pauseAt(frames[0].event.seq)}
            >
              <SkipBack aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="上一帖"
              title="上一帖"
              disabled={!previousPost}
              onClick={() => previousPost && pauseAt(previousPost.event.seq)}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="secondary"
              aria-label={playing ? '暂停回放' : '播放回放'}
              title={playing ? '暂停回放' : '播放回放'}
              disabled={!frames.length || reducedMotion}
              onClick={togglePlayback}
            >
              {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="下一帖"
              title="下一帖"
              disabled={!nextPost}
              onClick={() => nextPost && pauseAt(nextPost.event.seq)}
            >
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
          <Slider
            className="swarm-timeline min-w-0 flex-1"
            min={0}
            max={Math.max(0, frames.length - 1)}
            value={Math.max(0, frameIndex)}
            disabled={frames.length < 2}
            aria-label="Swarm 回放时间轴"
            aria-valuetext={positionLabel}
            onPointerDown={pausePlayback}
            onChange={(event) => {
              const frame = frames[Number(event.currentTarget.value)]
              if (frame) pauseAt(frame.event.seq)
            }}
          />
          <Button
            type="button"
            size="xs"
            variant={live ? 'secondary' : 'ghost'}
            aria-pressed={live}
            aria-label={live ? '实时跟随' : '回到实时'}
            className="min-w-16 shrink-0 gap-1.5"
            onClick={() => {
              if (!live) setCursor({ mode: 'live' })
            }}
          >
            <span
              aria-hidden="true"
              className={`size-1.5 rounded-full ${live && connected ? 'bg-primary' : 'bg-muted-foreground'}`}
            />
            {live ? (connected ? '实时' : '最新') : '回到实时'}
          </Button>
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

      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-xs text-muted-foreground tabular-nums">
          {live ? (
            <>
              <span className="font-medium text-foreground">{state.posts.length} 条消息</span>
              {messageSpan && <span>历时 {messageSpan}</span>}
            </>
          ) : (
            <>
              <span className="font-medium text-foreground">
                {currentFrame?.postCount ?? 0} / {timeline.posts.length}
              </span>
              <span>{positionLabel}</span>
              <span className="sr-only" role="status">
                {playing ? '回放中' : '已暂停'}
              </span>
            </>
          )}
        </p>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          <div role="group" aria-label="关系图视图" className="inline-flex gap-0.5 rounded-lg bg-secondary/70 p-0.5">
            {(['hive', 'mentions'] as const).map((view) => (
              <Button
                key={view}
                type="button"
                size="xs"
                variant="ghost"
                className="aria-pressed:bg-background aria-pressed:text-primary"
                aria-pressed={options.view === view}
                onClick={() => setOptions((current) => ({ ...current, view }))}
              >
                {viewNames[view]}
              </Button>
            ))}
          </div>
          {options.view === 'mentions' && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <label className="inline-flex min-h-7 cursor-pointer items-center gap-2">
                <Switch
                  label="隐藏非活跃"
                  description="始终保留协调者。其余成员须截至当前时点发过帖或被点名，且尚未停止或移除"
                  checked={options.hideInactive}
                  onChange={(hideInactive) => setOptions((current) => ({ ...current, hideInactive }))}
                />
                隐藏非活跃
              </label>
              <label className="inline-flex min-h-7 cursor-pointer items-center gap-2">
                <Switch
                  label="展开 @all"
                  description="按发帖时的收件人绘制虚线"
                  checked={options.expandBroadcast}
                  onChange={(expandBroadcast) => setOptions((current) => ({ ...current, expandBroadcast }))}
                />
                展开 @all
              </label>
            </div>
          )}
          <SwarmSelect
            compact
            label="回放节奏"
            className="w-auto"
            value={timing.pace}
            options={paceOptions}
            onValueChange={(pace) => setTiming((current) => ({ ...current, pace }))}
          />
          <SwarmSelect
            compact
            label="回放倍速"
            className="w-auto"
            value={String(timing.speed)}
            options={speedOptions}
            onValueChange={(value) => setTiming((current) => ({ ...current, speed: Number(value) }))}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            ref={gifExportButton}
            disabled={!frames.length || gif?.status === 'rendering'}
            onClick={() => void exportGif()}
          >
            <Download aria-hidden="true" /> 导出 GIF
          </Button>
        </div>
      </div>

      {gif && (
        <div className="flex flex-wrap items-center gap-2">
          {gif.status === 'rendering' && (
            <>
              <span role="status" className="text-xs text-muted-foreground">
                {gif.total ? `正在生成 ${gif.progress}/${gif.total}` : '正在生成…'}
              </span>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="取消 GIF 导出" onClick={cancelGif}>
                <X aria-hidden="true" />
              </Button>
            </>
          )}
          {gif.status === 'ready' && (
            <>
              <Button type="button" variant="ghost" size="sm" onClick={() => setGifPreviewOpen(true)}>
                预览{gif.label} GIF
              </Button>
              {gifDownload}
              <Dialog open={visible && gifPreviewOpen} onOpenChange={setGifPreviewOpen}>
                <DialogContent
                  className="w-[calc(100%-2rem)] max-w-3xl gap-3 p-4"
                  closeButtonProps={{ 'aria-label': '关闭 GIF 预览' }}
                  onCloseAutoFocus={(event) => {
                    if (!visible || !gifExportButton.current) return
                    event.preventDefault()
                    gifExportButton.current.focus({ preventScroll: true })
                  }}
                >
                  <div className="min-w-0 space-y-1 pr-8">
                    <DialogTitle className="truncate">{gif.filename}</DialogTitle>
                    <DialogDescription>
                      {gif.frameCount} 帧{gif.sampled && ' · 长回放已抽帧'}
                    </DialogDescription>
                  </div>
                  <img
                    src={gif.url}
                    alt={`${gif.label} GIF 回放`}
                    className="block max-h-[calc(100dvh-13rem)] w-full rounded-lg border border-border object-contain"
                  />
                  <div className="flex justify-end">{gifDownload}</div>
                </DialogContent>
              </Dialog>
            </>
          )}
          {gif.status === 'error' && (
            <p role="alert" className="text-xs text-destructive [overflow-wrap:anywhere]">
              GIF 导出失败。{gif.text}
            </p>
          )}
        </div>
      )}

      <SwarmGraphScene
        scene={model.scene}
        title={viewNames[options.view]}
        selected={selected}
        onSelect={activateGraphItem}
      />
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 text-xs text-muted-foreground">
        <ul className="flex flex-wrap gap-x-3 gap-y-1">
          {legends[model.view].map(({ kind, label }) => (
            <li key={kind} className="inline-flex items-center gap-1.5">
              <span className="swarm-graph-legend-mark" data-kind={kind} aria-hidden="true" />
              {label}
            </li>
          ))}
          {model.view === 'mentions' && (
            <li className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="rounded-full border border-border px-1 font-mono text-[10px]">
                @all
              </span>
              广播次数
            </li>
          )}
        </ul>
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

      {!live && <ReplayPost state={state} onOpen={openPost} />}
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
    </section>
  )
}
