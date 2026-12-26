import { formatDurationChinese } from '@pi-meme/conversation/ui/chat/model/activity-summary'
import { SwarmGifEncoder } from './swarm-gif-encoder'
import { buildSwarmGraph, type SwarmGraphOptions } from './swarm-graph-data'
import type { GraphColor, GraphMark, GraphScene } from './swarm-graph-layout'
import {
  projectReplayFrame,
  replayDelayMs,
  replayFrameTime,
  replayTime,
  type ReplayTimeline,
  type ReplayTiming,
} from './swarm-replay'

type GifPalette = Record<GraphColor, string> & { font: string }

type GifOptions = {
  palette: GifPalette
  timing: ReplayTiming
  signal: AbortSignal
  onProgress: (completed: number, total: number) => void
}

type GifFrame = { scene: GraphScene; title: string; caption: string; delay: number }
type GifAvatars = ReadonlyMap<string, HTMLImageElement | undefined>

const darkGraphColors: Record<GraphColor, string> = {
  paper: '#08080a',
  panel: '#15151b',
  ink: '#d4d7dc',
  muted: '#858b94',
  line: '#494e58',
  warning: '#d4ae62',
  accent: '#52a896',
  success: '#5fa87f',
  danger: '#d4727a',
}

const lightGraphColors: Record<GraphColor, string> = {
  paper: '#faf9f5',
  panel: '#f2f0e9',
  ink: '#1d201e',
  muted: '#535a55',
  line: '#b8b7ae',
  warning: '#8c641e',
  accent: '#1b6a58',
  success: '#23734d',
  danger: '#b9313d',
}
const maxSampledFrames = 200

function resolveSwarmCssColor(
  rootStyle: CSSStyleDeclaration,
  probe: HTMLElement,
  variableNames: readonly string[],
  fallback: string,
) {
  for (const name of variableNames) {
    if (!rootStyle.getPropertyValue(name).trim()) continue
    probe.style.backgroundColor = ''
    probe.style.backgroundColor = `var(${name})`
    const resolved = getComputedStyle(probe).backgroundColor.trim()
    if (resolved && resolved !== 'rgba(0, 0, 0, 0)' && resolved !== 'transparent') {
      return resolved
    }
  }
  return fallback
}

export function readSwarmGifPalette(root: HTMLElement): GifPalette {
  const style = getComputedStyle(root)
  const light = root.ownerDocument.documentElement.dataset.appearance === 'light'
  const fallbacks = light ? lightGraphColors : darkGraphColors
  const palette: GifPalette = { ...fallbacks, font: style.fontFamily || 'system-ui, sans-serif' }
  const probe = root.ownerDocument.createElement('span')
  probe.style.position = 'fixed'
  probe.style.visibility = 'hidden'
  probe.style.pointerEvents = 'none'
  root.appendChild(probe)
  try {
    for (const color of Object.keys(fallbacks) as GraphColor[]) {
      const candidates =
        color === 'paper' ? ['--swarm-graph-paper-solid', '--swarm-graph-paper'] : [`--swarm-graph-${color}`]
      palette[color] = resolveSwarmCssColor(style, probe, candidates, fallbacks[color])
    }
  } finally {
    probe.remove()
  }
  return palette
}

function drawMark(context: CanvasRenderingContext2D, mark: GraphMark, palette: GifPalette, avatars: GifAvatars) {
  switch (mark.shape) {
    case 'avatar': {
      const image = avatars.get(mark.src)
      if (image) {
        context.globalAlpha = 1
        context.drawImage(image, mark.at.x - mark.size / 2, mark.at.y - mark.size / 2, mark.size, mark.size)
      }
      break
    }
    case 'path': {
      const path = new Path2D(mark.d)
      context.globalAlpha = mark.opacity ?? 1
      if (mark.fill) {
        context.fillStyle = palette[mark.fill]
        context.fill(path)
      }
      if (mark.stroke) {
        context.strokeStyle = palette[mark.stroke]
        context.lineWidth = mark.width ?? 1
        context.setLineDash(mark.dash ?? [])
        context.stroke(path)
      }
      break
    }
    case 'dot':
      context.globalAlpha = 1
      context.beginPath()
      context.arc(mark.at.x, mark.at.y, mark.radius, 0, Math.PI * 2)
      context.fillStyle = palette[mark.fill]
      context.fill()
      if (mark.stroke) {
        context.lineWidth = 1.6
        context.strokeStyle = palette[mark.stroke]
        context.setLineDash([])
        context.stroke()
      }
      break
    case 'text': {
      context.globalAlpha = 1
      context.fillStyle = palette[mark.color]
      context.font = `${mark.weight ?? 500} ${mark.size}px ${palette.font}`
      context.textAlign = mark.align === 'middle' ? 'center' : (mark.align ?? 'start')
      const text = mark.maxWidth ? textToWidth(context, mark.text, mark.maxWidth) : mark.text
      if (mark.halo) {
        context.strokeStyle = palette[mark.halo]
        context.lineWidth = 3
        context.setLineDash([])
        context.strokeText(text, mark.at.x, mark.at.y)
      }
      context.fillText(text, mark.at.x, mark.at.y)
      break
    }
  }
}

function textToWidth(context: CanvasRenderingContext2D, value: string, maxWidth: number) {
  const text = value.replace(/\s+/g, ' ').trim()
  if (context.measureText(text).width <= maxWidth) return text
  let result = ''
  for (const character of text) {
    if (context.measureText(`${result}${character}…`).width > maxWidth) break
    result += character
  }
  return `${result}…`
}

function drawFrame(
  context: CanvasRenderingContext2D,
  frame: GifFrame,
  palette: GifPalette,
  scale: number,
  avatars: GifAvatars,
) {
  const { width, height } = context.canvas
  context.fillStyle = palette.paper
  context.fillRect(0, 0, width, height)
  context.fillStyle = palette.line
  context.globalAlpha = 0.32
  for (let y = 72; y < height; y += 16) {
    for (let x = 14; x < width; x += 16) context.fillRect(x, y, 1, 1)
  }
  context.globalAlpha = 1
  context.textAlign = 'left'
  context.fillStyle = palette.ink
  context.font = `650 19px ${palette.font}`
  context.fillText(textToWidth(context, frame.title, width - 44), 22, 31)
  context.fillStyle = palette.muted
  context.font = `500 13px ${palette.font}`
  context.fillText(frame.caption, 22, 54)
  if (frame.scene.empty) {
    context.textAlign = 'center'
    context.fillText(frame.scene.empty, width / 2, (height + 64) / 2)
    return
  }
  context.save()
  context.translate((width - frame.scene.width * scale) / 2, 68 + (height - 86 - frame.scene.height * scale) / 2)
  context.scale(scale, scale)
  context.lineCap = 'round'
  context.lineJoin = 'round'
  for (const item of frame.scene.items) {
    for (const mark of item.marks) drawMark(context, mark, palette, avatars)
  }
  context.restore()
}

function yieldToPage() {
  return new Promise<void>((resolve) => globalThis.setTimeout(resolve, 0))
}

function firstGifFrame({ frames }: ReplayTimeline) {
  const first = frames[0]?.event
  const second = frames[1]?.event
  // Team creation and the coordinator are recorded together at the start of the board.
  return first?.type === 'team_updated' &&
    second?.type === 'member_updated' &&
    second.member.memberId === first.team.coordinatorMemberId &&
    second.createdAt === first.createdAt
    ? 1
    : 0
}

function gifPostDelay(
  timing: ReplayTiming,
  samplingRatio: number,
  currentTime: string | undefined,
  nextTime: string | undefined,
) {
  if (timing.pace === 'recorded' && nextTime) {
    return replayDelayMs(timing, currentTime, nextTime, {
      minimum: samplingRatio > 1 ? 240 : 60,
      maximum: 1400,
      gap: 2000,
    })
  }
  const interval = replayDelayMs(timing, undefined, undefined)
  return Math.min(1400, Math.max(240, interval * samplingRatio))
}

export async function buildSwarmGif(timeline: ReplayTimeline, graph: SwarmGraphOptions, options: GifOptions) {
  const { frames, posts, postFrameIndexes } = timeline
  if (!frames.length) throw new Error('暂无可回放的事件')
  const firstIndex = firstGifFrame(timeline)
  const replayIndexes = posts.length ? postFrameIndexes : frames.map((_, index) => index).slice(firstIndex)
  const sampleCount = Math.min(replayIndexes.length, maxSampledFrames)
  const samplingRatio = replayIndexes.length / sampleCount
  const sampledIndexes = Array.from({ length: sampleCount }, (_, order) => {
    const sampleIndex = sampleCount === 1 ? 0 : Math.round((order * (replayIndexes.length - 1)) / (sampleCount - 1))
    return replayIndexes[sampleIndex]
  })
  const frameIndexes = posts.length ? [firstIndex, ...sampledIndexes] : sampledIndexes
  const total = frameIndexes.length + 1
  const elapsed = formatDurationChinese(
    Date.parse(posts.at(-1)?.createdAt ?? '') - Date.parse(posts[0]?.createdAt ?? ''),
  )
  const rendered: GifFrame[] = []
  const avatarSources = new Set<string>()
  const view = graph.view === 'hive' ? '蜂巢' : '提及图'
  let maxWidth = 0
  let maxHeight = 0
  options.onProgress(0, total)
  for (let order = 0; order < total; order++) {
    if (order % 8 === 0) await yieldToPage()
    options.signal.throwIfAborted()
    const overview = order === frameIndexes.length
    const index = overview ? frames.length - 1 : frameIndexes[order]
    const state = projectReplayFrame(timeline, index)
    if (!state) throw new Error('无法读取回放位置')
    const { scene } = buildSwarmGraph(overview ? { ...state, highlightedPost: undefined } : state, graph)
    for (const item of scene.items) {
      for (const mark of item.marks) {
        if (mark.shape === 'avatar') avatarSources.add(mark.src)
      }
    }
    const time = replayFrameTime(frames[index])
    const latestPost = state.posts.at(-1)
    const position = `${state.posts.length} / ${posts.length}`
    const caption = overview
      ? [view, '总览', `${posts.length} 条消息`, `${state.members.length} 名成员`, elapsed].filter(Boolean).join(' · ')
      : [view, position, latestPost ? `#${latestPost.seq}` : '尚无帖子', replayTime(time)].filter(Boolean).join(' · ')
    const delay = overview
      ? Math.max(900, 1800 / options.timing.speed)
      : order === 0
        ? Math.max(220, 600 / options.timing.speed)
        : gifPostDelay(options.timing, samplingRatio, time, replayFrameTime(frames[frameIndexes[order + 1]]))
    rendered.push({ scene, caption, delay, title: state.team?.title || state.team?.goal || 'Swarm' })
    maxWidth = Math.max(maxWidth, scene.width)
    maxHeight = Math.max(maxHeight, scene.height)
  }
  const avatars = new Map(
    await Promise.all(
      Array.from(avatarSources, async (src) => {
        const image = new Image()
        image.src = src
        const decoded = await image.decode().then(
          () => image,
          () => undefined,
        )
        return [src, decoded] as const
      }),
    ),
  )
  options.signal.throwIfAborted()

  const scale = Math.min(1, 740 / maxWidth, 650 / maxHeight)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(420, Math.ceil(maxWidth * scale) + 30)
  canvas.height = Math.max(200, Math.ceil(maxHeight * scale) + 88)
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  if (!context) throw new Error('当前浏览器无法绘制 GIF')
  const encoder = new SwarmGifEncoder(canvas.width, canvas.height)
  for (const [order, frame] of rendered.entries()) {
    options.signal.throwIfAborted()
    drawFrame(context, frame, options.palette, scale, avatars)
    encoder.addFrame(context.getImageData(0, 0, canvas.width, canvas.height).data, frame.delay)
    options.onProgress(order + 1, total)
    await yieldToPage()
  }
  options.signal.throwIfAborted()
  return { blob: encoder.finish(), frameCount: total, sampled: replayIndexes.length > sampleCount }
}
