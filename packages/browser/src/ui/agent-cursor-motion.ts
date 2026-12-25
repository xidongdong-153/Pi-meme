import type { BrowserAgentGesture } from '@pi-meme/contracts/browser'

export type Pt = { x: number; y: number }
export type Rect = [number, number, number, number]

export const DT_MS = 1000 / 120
export const REST_HEADING = Math.PI / 4
export const POINTER_ANCHOR_OFFSET = 14
export const RIPPLE_SECS = 0.48
export const DBLCLICK_SECOND_DELAY = 0.11
export const CLICK_FX_SECS = RIPPLE_SECS + DBLCLICK_SECOND_DELAY
export const SQUISH = 0.13

const TIP_ANGLE = -0.75 * Math.PI
const DEFAULT_TARGET_PT = 24
const ARRIVAL_TOLERANCE_PT = 1.5
const FLOAT_SECS = 4
const TRAIL_SECS = 0.16
const TRAIL_FADE_LEN = 56
const TRAIL_STEPS = 22
const TRAIL_TAIL_WIDTH = 1.5
const TRAIL_HEAD_WIDTH = 9.5
const TRAIL_ALPHA = 0.36
const TRAIL_MIN_DIST = 28

export const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi)
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
export const dist = (a: Pt, b: Pt): number => Math.hypot(b.x - a.x, b.y - a.y)

const TAU = 2 * Math.PI

export function wrapAngle(a: number): number {
  let r = a % TAU
  if (r > Math.PI) r -= TAU
  if (r < -Math.PI) r += TAU
  return r
}

export function anchorForPointer(x: number, y: number, heading: number): [number, number] {
  return [x + Math.cos(heading) * POINTER_ANCHOR_OFFSET, y + Math.sin(heading) * POINTER_ANCHOR_OFFSET]
}

const lerpPt = (a: Pt, b: Pt, t: number): Pt => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) })

function naturalSide(a: Pt, b: Pt): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const d = Math.hypot(dx, dy) || 1
  return dx / d >= 0 ? -1 : 1
}

class ArcPath {
  private readonly pts: Pt[]
  private readonly lengths: Float64Array
  readonly length: number

  constructor(sampleFn: (u: number) => Pt, steps: number) {
    this.pts = []
    this.lengths = new Float64Array(steps + 1)
    let acc = 0
    for (let i = 0; i <= steps; i++) {
      const p = sampleFn(i / steps)
      this.pts.push(p)
      if (i > 0) acc += dist(this.pts[i - 1]!, p)
      this.lengths[i] = acc
    }
    this.length = acc
  }

  atFraction(f: number): Pt {
    const clamped = clamp(f, 0, 1)
    if (this.length <= 0) return this.pts[this.pts.length - 1] ?? { x: 0, y: 0 }
    const target = clamped * this.length
    let lo = 0
    let hi = this.lengths.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (this.lengths[mid]! < target) lo = mid
      else hi = mid
    }
    const segLen = Math.max(this.lengths[hi]! - this.lengths[lo]!, 1e-9)
    const t = (target - this.lengths[lo]!) / segLen
    return lerpPt(this.pts[lo]!, this.pts[hi]!, t)
  }
}

export type ArcShape = {
  startHandle: number
  endHandle: number
  arcSize: number
  arcFlow: number
}

function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt): (u: number) => Pt {
  return (u: number) => {
    const v = 1 - u
    const vv = v * v
    const uu = u * u
    return {
      x: vv * v * p0.x + 3 * vv * u * p1.x + 3 * v * uu * p2.x + uu * u * p3.x,
      y: vv * v * p0.y + 3 * vv * u * p1.y + 3 * v * uu * p2.y + uu * u * p3.y,
    }
  }
}

export function cuaPath(a: Pt, b: Pt, shape: ArcShape): ArcPath {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.max(Math.hypot(dx, dy), 1)
  const px = -dy / len
  const py = dx / len
  const deflection = len * shape.arcSize
  const flow = (shape.arcFlow + 1) / 2
  const c1d = deflection * (1 - 0.5 * flow)
  const c2d = deflection * (1 - 0.5 * (1 - flow))
  const c1 = { x: a.x + dx * shape.startHandle + px * c1d, y: a.y + dy * shape.startHandle + py * c1d }
  const c2 = { x: b.x - dx * shape.endHandle + px * c2d, y: b.y - dy * shape.endHandle + py * c2d }
  return new ArcPath(cubic(a, c1, c2, b), 256)
}

export function straightPath(a: Pt, b: Pt): ArcPath {
  return new ArcPath((u) => lerpPt(a, b, u), 8)
}

export const minJerk = (t: number): number => t * t * t * (10 - 15 * t + 6 * t * t)

export function bumpProfile(base: (t: number) => number, over: number, overAt: number): (tau: number) => number {
  const a = Math.max(overAt * 10, 1.5)
  const b = Math.max((1 - overAt) * 10, 1.5)
  const peak = (a / (a + b)) ** a * (b / (a + b)) ** b
  return (tau: number) => base(tau) + over * ((tau ** a * (1 - tau) ** b) / peak)
}

export type CursorSample = {
  t: number
  x: number
  y: number
  heading: number
}

export class CursorTrajectory {
  constructor(
    readonly samples: CursorSample[],
    readonly arrivalT: number,
    readonly hasTrail: boolean,
  ) {}

  duration(): number {
    return this.samples.length ? this.samples[this.samples.length - 1]!.t : 0
  }

  end(): CursorSample {
    return this.samples[this.samples.length - 1]!
  }

  sampleAt(t: number): CursorSample {
    const first = this.samples[0]!
    if (t <= first.t) return first
    const last = this.end()
    if (t >= last.t) return last
    let lo = 0
    let hi = this.samples.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.samples[mid]!.t <= t) lo = mid + 1
      else hi = mid
    }
    const a = this.samples[lo - 1]!
    const b = this.samples[lo]!
    const f = (t - a.t) / Math.max(b.t - a.t, 1e-9)
    return {
      t,
      x: lerp(a.x, b.x, f),
      y: lerp(a.y, b.y, f),
      heading: a.heading + wrapAngle(b.heading - a.heading) * f,
    }
  }

  velocityAt(t: number): [number, number] {
    const h = 0.008
    if (t > this.duration() + h) return [0, 0]
    const a = this.sampleAt(t - h)
    const b = this.sampleAt(t + h)
    return [(b.x - a.x) / (2 * h), (b.y - a.y) / (2 * h)]
  }
}

export type CursorMoveRequest = {
  from: Pt
  to: Pt
  fromHeading?: number
  targetRect?: Rect | null
  gesture?: BrowserAgentGesture
  reducedMotion?: boolean
}

type RawSample = { t: number; x: number; y: number }

function sampleTimed(pos: (tau: number) => Pt, ms: number): RawSample[] {
  const c = Math.ceil(ms / DT_MS)
  const n = Math.max(Number.isFinite(c) && c > 0 ? c : 0, 2)
  const out: RawSample[] = []
  for (let i = 0; i <= n; i++) {
    const tau = i / n
    const p = pos(tau)
    out.push({ t: tau * ms, x: p.x, y: p.y })
  }
  return out
}

function pinEnds(samples: RawSample[], from: Pt, to: Pt): RawSample[] {
  if (samples.length) {
    samples[0]!.x = from.x
    samples[0]!.y = from.y
    samples[samples.length - 1]!.x = to.x
    samples[samples.length - 1]!.y = to.y
  }
  return samples
}

export function planCursorMove(req: CursorMoveRequest): CursorTrajectory {
  const { from, to, gesture, targetRect, reducedMotion } = req
  const fromHeading = req.fromHeading ?? REST_HEADING
  const distance = dist(from, to)

  if (reducedMotion || distance < 0.5) {
    return new CursorTrajectory([{ t: 0, x: to.x, y: to.y, heading: REST_HEADING }], 0, false)
  }

  const validRect =
    targetRect && targetRect.every((v) => Number.isFinite(v)) && targetRect[2] > 0 && targetRect[3] > 0
      ? targetRect
      : null
  const targetWidth = validRect ? Math.max(Math.min(validRect[2], validRect[3]), 4) : DEFAULT_TARGET_PT
  const durationMs = clamp(150 + 80 * Math.log2(distance / targetWidth + 1), 170, 460)
  const isDrag = gesture === 'drag'
  const isShort = distance < 20
  const side = naturalSide(from, to)

  const path = isShort
    ? straightPath(from, to)
    : cuaPath(from, to, {
        startHandle: 0.25,
        endHandle: 0.25,
        arcSize: (isDrag ? 0.05 : 0.16) * side,
        arcFlow: isDrag ? 0 : 0.15,
      })

  const profile = isDrag || isShort ? minJerk : bumpProfile(minJerk, Math.min(0.018, 6 / Math.max(distance, 1)), 0.82)
  const raw = pinEnds(
    sampleTimed((tau) => path.atFraction(profile(tau)), durationMs),
    from,
    to,
  )

  let rot = wrapAngle(fromHeading - REST_HEADING)
  const samples: CursorSample[] = []
  for (let i = 0; i < raw.length; i++) {
    const a = raw[Math.max(i - 2, 0)]!
    const b = raw[Math.min(i + 2, raw.length - 1)]!
    const dt = Math.max((b.t - a.t) / 1000, 1e-3)
    const vx = (b.x - a.x) / dt
    const vy = (b.y - a.y) / dt
    const speed = Math.hypot(vx, vy)
    const w = clamp((speed - 40) / 260, 0, 1)
    const want = wrapAngle(Math.atan2(vy, vx) - TIP_ANGLE) * w
    const step = i > 0 ? (raw[i]!.t - raw[i - 1]!.t) / 1000 : 0
    const k = 1 - Math.exp(-step * 22)
    rot += wrapAngle(want - rot) * k
    samples.push({ t: raw[i]!.t / 1000, x: raw[i]!.x, y: raw[i]!.y, heading: REST_HEADING + rot })
  }

  const end = samples[samples.length - 1]!
  let t = end.t
  const dt = DT_MS / 1000
  for (let i = 0; i < 36; i++) {
    if (Math.abs(rot) < 0.002) break
    t += dt
    rot -= rot * (1 - Math.exp(-dt * 22))
    samples.push({ ...end, t, heading: REST_HEADING + rot })
  }
  samples[samples.length - 1] = { ...samples[samples.length - 1]!, heading: REST_HEADING }

  const hit = samples.find((s) => Math.hypot(s.x - to.x, s.y - to.y) <= ARRIVAL_TOLERANCE_PT)
  const arrivalT = hit ? hit.t : samples[samples.length - 1]!.t

  return new CursorTrajectory(samples, arrivalT, distance >= TRAIL_MIN_DIST)
}

export type TrailSeg = {
  a: [number, number]
  b: [number, number]
  width: number
  alpha: number
}

export type GlowEffect = {
  x: number
  y: number
  r: number
  alpha: number
}

export type RippleEffect = {
  x: number
  y: number
  r: number
  width: number
  alpha: number
}

export function computeTrail(traj: CursorTrajectory, t: number): TrailSeg[] {
  if (!traj.hasTrail) return []
  const pts: [number, number][] = []
  for (let i = 0; i <= TRAIL_STEPS; i++) {
    const s = traj.sampleAt(t - TRAIL_SECS + TRAIL_SECS * (i / TRAIL_STEPS))
    pts.push(anchorForPointer(s.x, s.y, s.heading))
  }
  let length = 0
  for (let i = 1; i <= TRAIL_STEPS; i++) {
    length += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1])
  }
  const fade = Math.min(length / TRAIL_FADE_LEN, 1)
  if (fade <= 0.01) return []
  const out: TrailSeg[] = []
  for (let i = 1; i <= TRAIL_STEPS; i++) {
    const a = pts[i - 1]!
    const b = pts[i]!
    const k = i / TRAIL_STEPS
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.3) {
      out.push({
        a,
        b,
        width: TRAIL_TAIL_WIDTH + (TRAIL_HEAD_WIDTH - TRAIL_TAIL_WIDTH) * k,
        alpha: TRAIL_ALPHA * k * k * fade,
      })
    }
  }
  return out
}

export function computeGlow(traj: CursorTrajectory, t: number, anchor: [number, number]): GlowEffect | null {
  if (t >= traj.duration()) return null
  const [vx, vy] = traj.velocityAt(t)
  const speed = Math.hypot(vx, vy)
  const alpha = Math.min(speed * 0.00014, 0.38)
  if (alpha <= 0.02) return null
  const off = Math.min(speed * 0.009, 16)
  return {
    x: anchor[0] - (vx / speed) * off,
    y: anchor[1] - (vy / speed) * off,
    r: 28 * (1 + Math.min(speed * 0.00024, 0.4)),
    alpha,
  }
}

export function computeSquish(age: number): number {
  const press = 0.07
  if (age < 0) return 0
  if (age < press) return SQUISH * Math.min(age / 0.045, 1)
  const after = age - press
  return SQUISH * Math.max(Math.cos(Math.min(after / 0.22, 1) * Math.PI * 1.5), 0) * Math.max(1 - after / 0.22, 0)
}

export function computeRipple(age: number, point: [number, number]): RippleEffect | null {
  if (age < 0 || age >= RIPPLE_SECS) return null
  const k = age / RIPPLE_SECS
  const easeOut = 1 - (1 - k) ** 3
  return {
    x: point[0],
    y: point[1],
    r: 7 + 37 * easeOut,
    width: 3.2 * (1 - k) + 0.8,
    alpha: 0.72 * (1 - k),
  }
}

export function computeFloat(idleT: number): { fx: number; fy: number; fr: number } {
  const a = ((idleT % FLOAT_SECS) / FLOAT_SECS) * TAU
  return {
    fx: Math.sin(a) * 3.5,
    fy: 4.2 * Math.cos(a) - 3.5,
    fr: ((2.0 * Math.PI) / 180) * Math.cos(a),
  }
}
