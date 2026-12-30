import { useEffect, useLayoutEffect, useRef } from 'react'
import type { BrowserAgentGesture, BrowserRect } from '@pi-meme/contracts/browser'
import {
  anchorForPointer,
  clamp,
  CLICK_FX_SECS,
  computeFloat,
  computeGlow,
  computeRipple,
  computeSquish,
  computeTrail,
  DBLCLICK_SECOND_DELAY,
  planCursorMove,
  REST_HEADING,
  type CursorTrajectory,
  type GlowEffect,
  type Pt,
  type Rect,
  type RippleEffect,
  type TrailSeg,
} from './agent-cursor-motion'

// 参考 trycua/cua CURSOR_PATH（128 单位画布，热点 (55, 30)）
const CURSOR_PATH =
  'M55 30 C48 28 42 33 43 41 C43 41 64 98 64 98 C67 106 73 106 77 99 C77 99 86 79 86 79 C88 75 91 72 95 70 C95 70 108 63 108 63 C115 59 114 53 107 50 C107 50 55 30 55 30 Z'
const CURSOR_HOTSPOT: Pt = { x: 55, y: 30 }
const CANVAS_SIZE = 128
const CURSOR_DISPLAY_SIZE = 38
const GLOW_LAYERS: ReadonlyArray<readonly [number, number]> = [
  [44, 0.02],
  [36, 0.024],
  [29, 0.03],
  [23, 0.038],
  [18, 0.048],
  [14, 0.06],
  [10, 0.075],
  [7, 0.095],
]
const DARK_FILL = '#5ec0e8'
const DARK_EFFECT_RGB: readonly [number, number, number] = [94, 192, 232]
const LIGHT_FILL = '#2563eb'
const LIGHT_EFFECT_RGB: readonly [number, number, number] = [37, 99, 235]
const BOTTOM_RESERVED = 82
const TRAIL_LINGER_SECS = 0.22

let cachedCursorPath: Path2D | null = null

function rgba(rgb: readonly [number, number, number], a: number) {
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${clamp(a, 0, 1)})`
}

function drawUnderEffects(
  g: CanvasRenderingContext2D,
  glow: GlowEffect | null,
  trail: TrailSeg[],
  rgb: readonly [number, number, number],
) {
  if (glow) {
    const grad = g.createRadialGradient(glow.x, glow.y, 0, glow.x, glow.y, glow.r)
    grad.addColorStop(0, rgba(rgb, glow.alpha))
    grad.addColorStop(1, rgba(rgb, 0))
    g.fillStyle = grad
    g.beginPath()
    g.arc(glow.x, glow.y, glow.r, 0, 2 * Math.PI)
    g.fill()
  }
  if (trail.length > 0) {
    g.lineCap = 'round'
    for (const seg of trail) {
      g.strokeStyle = rgba(rgb, seg.alpha)
      g.lineWidth = seg.width
      g.beginPath()
      g.moveTo(seg.a[0], seg.a[1])
      g.lineTo(seg.b[0], seg.b[1])
      g.stroke()
    }
  }
}

function drawCursorShape(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  heading: number,
  fill: string,
  squish: number,
  idleT: number | null,
) {
  if (typeof Path2D === 'undefined') return
  cachedCursorPath ??= new Path2D(CURSOR_PATH)
  const s = (CURSOR_DISPLAY_SIZE / CANVAS_SIZE) * (1 - squish)
  let fx = 0
  let fy = 0
  let fr = 0
  if (idleT !== null) {
    const floated = computeFloat(idleT)
    fx = floated.fx
    fy = floated.fy
    fr = floated.fr
  }
  g.save()
  g.translate(x + fx * s, y + fy * s)
  g.rotate(heading - REST_HEADING + fr)
  g.scale(s, s)
  g.translate(-CURSOR_HOTSPOT.x, -CURSOR_HOTSPOT.y)
  g.lineCap = 'round'
  g.lineJoin = 'round'
  for (const [width, opacity] of GLOW_LAYERS) {
    g.globalAlpha = opacity
    g.strokeStyle = fill
    g.lineWidth = width
    g.stroke(cachedCursorPath)
  }
  g.globalAlpha = 1
  g.fillStyle = fill
  g.fill(cachedCursorPath)
  g.strokeStyle = '#ffffff'
  g.lineWidth = 5
  g.stroke(cachedCursorPath)
  g.restore()
}

function drawRipples(g: CanvasRenderingContext2D, ripples: RippleEffect[], rgb: readonly [number, number, number]) {
  for (const item of ripples) {
    g.strokeStyle = rgba(rgb, item.alpha)
    g.lineWidth = item.width
    g.beginPath()
    g.arc(item.x, item.y, item.r, 0, 2 * Math.PI)
    g.stroke()
  }
}

type ClickState = {
  age: number
  point: [number, number]
  double: boolean
}

type EngineState = {
  pos: Pt
  captionPos: Pt
  heading: number
  trajectory: CursorTrajectory | null
  motionT: number
  idleT: number
  pendingClick: { double: boolean } | null
  click: ClickState | null
  lastTime: number
  lastTabKey: string
  lastSeq: number
  lastTargetKey: string
}

export type AgentCursorLayerProps = {
  active: boolean
  tabKey: string
  targetX: number
  targetY: number
  targetRect?: BrowserRect
  from?: { x: number; y: number }
  gesture?: BrowserAgentGesture
  seq: number
  label: string
  isLight: boolean
  reducedMotion: boolean
  viewportWidth: number
  viewportHeight: number
}

export function AgentCursorLayer({
  active,
  tabKey,
  targetX,
  targetY,
  targetRect,
  from,
  gesture,
  seq,
  label,
  isLight,
  reducedMotion,
  viewportWidth,
  viewportHeight,
}: AgentCursorLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const captionRef = useRef<HTMLDivElement>(null)
  const captionSizeRef = useRef({ width: 108, height: 28 })
  const rafRef = useRef(0)
  const propsRef = useRef({ isLight, reducedMotion, viewportWidth, viewportHeight, active })
  propsRef.current = { isLight, reducedMotion, viewportWidth, viewportHeight, active }

  const engineRef = useRef<EngineState>({
    pos: { x: targetX, y: targetY },
    captionPos: { x: targetX, y: targetY },
    heading: REST_HEADING,
    trajectory: null,
    motionT: 0,
    idleT: 0,
    pendingClick: null,
    click: null,
    lastTime: 0,
    lastTabKey: tabKey,
    lastSeq: -1,
    lastTargetKey: `${targetX},${targetY}`,
  })

  const updateCaptionDom = (cx: number, cy: number, vw: number, vh: number) => {
    const el = captionRef.current
    if (!el) return
    const { width, height } = captionSizeRef.current
    const preferRight = cx + 16 + width + 10 <= vw
    const captionX = preferRight ? cx + 14 : clamp(cx - width - 10, 10, Math.max(10, vw - width - 10))
    const preferBelow = cy + 18 + height <= vh - BOTTOM_RESERVED
    const captionY = preferBelow ? cy + 18 : clamp(cy - height - 10, 10, Math.max(10, vh - BOTTOM_RESERVED - height))
    el.style.transform = `translate3d(${Math.round(captionX)}px, ${Math.round(captionY)}px, 0)`
  }

  const paintFrame = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const g = canvas.getContext('2d')
    if (!g) return
    const { isLight: light, reducedMotion: reduced, viewportWidth: vw, viewportHeight: vh } = propsRef.current
    const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1
    const pw = Math.max(1, Math.round(vw * dpr))
    const ph = Math.max(1, Math.round(vh * dpr))
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw
      canvas.height = ph
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, vw, vh)

    const engine = engineRef.current
    const fill = light ? LIGHT_FILL : DARK_FILL
    const rgb = light ? LIGHT_EFFECT_RGB : DARK_EFFECT_RGB

    let glow: GlowEffect | null = null
    let trail: TrailSeg[] = []
    if (!reduced && engine.trajectory) {
      const anchor = anchorForPointer(engine.pos.x, engine.pos.y, engine.heading)
      glow = computeGlow(engine.trajectory, engine.motionT, anchor)
      trail = computeTrail(engine.trajectory, engine.motionT)
    }

    const squish = !reduced && engine.click ? computeSquish(engine.click.age) : 0
    const ripples: RippleEffect[] = []
    if (!reduced && engine.click) {
      const first = computeRipple(engine.click.age, engine.click.point)
      if (first) ripples.push(first)
      if (engine.click.double) {
        const second = computeRipple(engine.click.age - DBLCLICK_SECOND_DELAY, engine.click.point)
        if (second) ripples.push(second)
      }
    }

    drawUnderEffects(g, glow, trail, rgb)
    drawCursorShape(g, engine.pos.x, engine.pos.y, engine.heading, fill, squish, reduced ? null : engine.idleT)
    drawRipples(g, ripples, rgb)
    updateCaptionDom(engine.captionPos.x, engine.captionPos.y, vw, vh)
  }

  const paintFrameRef = useRef(paintFrame)
  paintFrameRef.current = paintFrame

  useLayoutEffect(() => {
    const el = captionRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) {
      captionSizeRef.current = { width: rect.width, height: rect.height }
    }
    const { viewportWidth: vw, viewportHeight: vh } = propsRef.current
    updateCaptionDom(engineRef.current.captionPos.x, engineRef.current.captionPos.y, vw, vh)
  }, [label, isLight, viewportWidth, viewportHeight])

  useEffect(() => {
    const engine = engineRef.current
    const targetKey = `${targetX},${targetY}`
    const tabChanged = engine.lastTabKey !== tabKey
    const seqChanged = engine.lastSeq !== seq
    const targetChanged = engine.lastTargetKey !== targetKey

    if (tabChanged) {
      engine.lastTabKey = tabKey
      engine.lastSeq = seq
      engine.lastTargetKey = targetKey
      engine.pos = { x: targetX, y: targetY }
      engine.captionPos = { x: targetX, y: targetY }
      engine.heading = REST_HEADING
      engine.trajectory = null
      engine.motionT = 0
      engine.idleT = 0
      engine.pendingClick = null
      engine.click = null
      paintFrameRef.current()
      return
    }

    if (!seqChanged && !targetChanged) {
      if (reducedMotion) paintFrameRef.current()
      return
    }

    const isClickGesture = gesture === 'click' || gesture === 'dblclick' || gesture === 'input'

    if (reducedMotion) {
      engine.lastSeq = seq
      engine.lastTargetKey = targetKey
      engine.pos = { x: targetX, y: targetY }
      engine.captionPos = { x: targetX, y: targetY }
      engine.heading = REST_HEADING
      engine.trajectory = null
      engine.motionT = 0
      engine.pendingClick = null
      engine.click = null
      paintFrameRef.current()
      return
    }

    const startPoint: Pt =
      gesture === 'drag' && from
        ? {
            x: clamp(from.x, 6, Math.max(6, viewportWidth - 6)),
            y: clamp(from.y, 6, Math.max(6, viewportHeight - 6)),
          }
        : engine.pos

    if (gesture === 'drag' && from) {
      engine.pos = startPoint
      engine.heading = REST_HEADING
    }

    const rectTuple: Rect | null = targetRect ? [targetRect.x, targetRect.y, targetRect.width, targetRect.height] : null

    const distToTarget = Math.hypot(targetX - startPoint.x, targetY - startPoint.y)

    if (distToTarget >= 0.5) {
      engine.trajectory = planCursorMove({
        from: startPoint,
        to: { x: targetX, y: targetY },
        fromHeading: engine.heading,
        targetRect: rectTuple,
        gesture,
        reducedMotion: false,
      })
      engine.motionT = 0
      engine.idleT = 0
      engine.pendingClick = active && seqChanged && isClickGesture ? { double: gesture === 'dblclick' } : null
    } else if (active && seqChanged && isClickGesture) {
      engine.pos = { x: targetX, y: targetY }
      engine.captionPos = { x: targetX, y: targetY }
      engine.pendingClick = null
      engine.click = {
        age: 0,
        point: [targetX, targetY],
        double: gesture === 'dblclick',
      }
    }

    engine.lastSeq = seq
    engine.lastTargetKey = targetKey
    paintFrameRef.current()
  }, [active, tabKey, targetX, targetY, targetRect, from, gesture, seq, reducedMotion, viewportWidth, viewportHeight])

  useEffect(() => {
    paintFrameRef.current()
    if (!active || reducedMotion) return

    const engine = engineRef.current
    engine.lastTime = 0

    const step = (now: number) => {
      if (document.hidden) {
        engine.lastTime = now
        rafRef.current = 0
        return
      }
      const dt = engine.lastTime ? Math.min((now - engine.lastTime) / 1000, 0.05) : 0
      engine.lastTime = now

      if (engine.trajectory) {
        engine.motionT += dt
        const sample = engine.trajectory.sampleAt(engine.motionT)
        engine.pos = { x: sample.x, y: sample.y }
        engine.heading = sample.heading
        if (engine.pendingClick && engine.motionT >= engine.trajectory.arrivalT) {
          engine.click = {
            age: 0,
            point: [engine.pos.x, engine.pos.y],
            double: engine.pendingClick.double,
          }
          engine.pendingClick = null
        }
        if (engine.motionT >= engine.trajectory.duration() + TRAIL_LINGER_SECS) {
          engine.trajectory = null
        }
      } else {
        engine.idleT += dt
      }

      if (engine.click) {
        engine.click.age += dt
        if (engine.click.age >= CLICK_FX_SECS) engine.click = null
      }

      const k = 1 - Math.exp(-dt * 18)
      engine.captionPos = {
        x: engine.captionPos.x + (engine.pos.x - engine.captionPos.x) * k,
        y: engine.captionPos.y + (engine.pos.y - engine.captionPos.y) * k,
      }

      paintFrameRef.current()
      rafRef.current = requestAnimationFrame(step)
    }

    const onVisibilityChange = () => {
      if (document.hidden) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = 0
      } else if (!rafRef.current) {
        engine.lastTime = 0
        rafRef.current = requestAnimationFrame(step)
      }
    }

    if (!document.hidden) {
      rafRef.current = requestAnimationFrame(step)
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [active, reducedMotion])

  return (
    <>
      <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none fixed inset-0 h-full w-full" />
      <div
        ref={captionRef}
        aria-hidden="true"
        className="pointer-events-none fixed left-0 top-0 max-w-52 truncate rounded-full px-3 py-1 text-chrome-sm font-medium leading-4 tracking-[0.01em]"
        style={{
          willChange: 'transform',
          background: isLight ? 'rgba(255, 255, 255, 0.80)' : 'rgba(20, 24, 32, 0.90)',
          color: isLight ? '#0f172a' : '#f1f5f9',
          border: isLight ? '1px solid rgba(15, 23, 42, 0.14)' : '1px solid rgba(255, 255, 255, 0.14)',
          boxShadow: isLight ? '0 4px 14px rgba(15, 23, 42, 0.12)' : '0 6px 18px rgba(0, 0, 0, 0.42)',
          ...(isLight
            ? { backdropFilter: 'blur(12px) saturate(1.4)', WebkitBackdropFilter: 'blur(12px) saturate(1.4)' }
            : {}),
        }}
      >
        {label}
      </div>
    </>
  )
}
