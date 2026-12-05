import { SwarmGifEncoder } from './swarm-gif-encoder'
import { buildSwarmGraph, type SwarmGraphOptions } from './swarm-graph-data'
import type { GraphColor, GraphMark, GraphScene } from './swarm-graph-layout'
import { projectReplayFrame, replayIntervalMs, replayTime, type ReplayTimeline } from './swarm-replay'

type GifPalette = Record<GraphColor | 'paper', string> & { font: string }

type GifOptions = {
  palette: GifPalette
  speed: number
  signal: AbortSignal
  onProgress: (completed: number, total: number) => void
}

type GifFrame = { scene: GraphScene; title: string; caption: string }

const graphColors: Record<GraphColor | 'paper', string> = {
  paper: '#0e0f11',
  panel: '#141619',
  ink: '#d4d7dc',
  muted: '#858b94',
  line: '#494e58',
  amber: '#d4ae62',
  teal: '#6fcbbd',
  green: '#78b693',
  red: '#e88b91',
}
const maxFrames = 120

export function readSwarmGifPalette(root: HTMLElement): GifPalette {
  const style = getComputedStyle(root)
  const palette: GifPalette = { ...graphColors, font: style.fontFamily || 'system-ui, sans-serif' }
  for (const color of Object.keys(graphColors) as (GraphColor | 'paper')[]) {
    palette[color] = style.getPropertyValue(`--swarm-graph-${color}`).trim() || graphColors[color]
  }
  return palette
}

function drawMark(context: CanvasRenderingContext2D, mark: GraphMark, palette: GifPalette) {
  switch (mark.shape) {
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
    case 'text':
      context.globalAlpha = 1
      context.fillStyle = palette[mark.color]
      context.font = `${mark.weight ?? 500} ${mark.size}px ${palette.font}`
      context.textAlign = mark.align === 'middle' ? 'center' : (mark.align ?? 'start')
      context.fillText(mark.text, mark.at.x, mark.at.y)
      break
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

function drawFrame(context: CanvasRenderingContext2D, frame: GifFrame, palette: GifPalette, scale: number) {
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
    for (const mark of item.marks) drawMark(context, mark, palette)
  }
  context.restore()
}

function yieldToPage() {
  return new Promise<void>((resolve) => globalThis.setTimeout(resolve, 0))
}

export async function buildSwarmGif(timeline: ReplayTimeline, graph: SwarmGraphOptions, options: GifOptions) {
  const frameCount = timeline.frames.length
  if (!frameCount) throw new Error('暂无可回放的事件')
  const total = Math.min(frameCount, maxFrames)
  const rendered: GifFrame[] = []
  const view = graph.view === 'hive' ? '蜂巢' : '提及图'
  let maxWidth = 0
  let maxHeight = 0
  options.onProgress(0, total)
  for (let order = 0; order < total; order++) {
    if (order % 8 === 0) await yieldToPage()
    options.signal.throwIfAborted()
    const index = total === 1 ? 0 : Math.round((order * (frameCount - 1)) / (total - 1))
    const state = projectReplayFrame(timeline, index)
    if (!state) throw new Error('无法读取回放位置')
    const { scene } = buildSwarmGraph(state, graph)
    const latestPost = state.posts.at(-1)
    const caption = [
      view,
      replayTime(timeline.frames[index].event.createdAt),
      latestPost ? `#${latestPost.seq}` : '尚无帖子',
    ]
      .filter(Boolean)
      .join(' · ')
    rendered.push({ scene, caption, title: state.team?.title || state.team?.goal || 'Swarm' })
    maxWidth = Math.max(maxWidth, scene.width)
    maxHeight = Math.max(maxHeight, scene.height)
  }

  const scale = Math.min(1, 740 / maxWidth, 650 / maxHeight)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(420, Math.ceil(maxWidth * scale) + 30)
  canvas.height = Math.max(200, Math.ceil(maxHeight * scale) + 88)
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  if (!context) throw new Error('当前浏览器无法绘制 GIF')
  const encoder = new SwarmGifEncoder(canvas.width, canvas.height)
  const frameDelay = replayIntervalMs / options.speed
  for (const [order, frame] of rendered.entries()) {
    options.signal.throwIfAborted()
    drawFrame(context, frame, options.palette, scale)
    const delay = order === rendered.length - 1 ? Math.max(900, frameDelay) : frameDelay
    encoder.addFrame(context.getImageData(0, 0, canvas.width, canvas.height).data, delay)
    options.onProgress(order + 1, total)
    await yieldToPage()
  }
  options.signal.throwIfAborted()
  return { blob: encoder.finish(), sampled: frameCount > total }
}
