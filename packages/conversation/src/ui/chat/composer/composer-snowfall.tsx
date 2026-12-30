import * as React from 'react'
import { useReducedMotion } from '@pi-meme/ui/lib/use-reduced-motion'

const FALL_BAND_HEIGHT = 76
const BIN_WIDTH = 3
const TARGET_HEIGHT = 3.6
const HARD_CAP_HEIGHT = 4.8
const FRAME_INTERVAL_MS = 1000 / 30
const MAX_DT = 0.05
const FROST_FADE_DURATION_MS = 25_000
const FROST_FADE_STEP_MS = 250

const DEPOSITION_KERNEL = [0.04, 0.11, 0.21, 0.28, 0.21, 0.11, 0.04] as const
const DEPOSITION_HALF = 3

type Flake = {
  x: number
  y: number
  radius: number
  speed: number
  swayAmp: number
  swayFreq: number
  phase: number
  tier: 0 | 1 | 2
}

type ParentMetrics = {
  width: number
  radiusLeft: number
  radiusRight: number
  borderTop: number
  borderLeft: number
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

function isLightAppearance(): boolean {
  if (typeof document === 'undefined') return false
  return document.documentElement.dataset.appearance === 'light'
}

function useLightAppearanceRef(onChange?: (light: boolean) => void): React.RefObject<boolean> {
  const lightRef = React.useRef<boolean>(isLightAppearance())
  const onChangeRef = React.useRef(onChange)
  onChangeRef.current = onChange

  React.useEffect(() => {
    const sync = () => {
      const next = isLightAppearance()
      if (next !== lightRef.current) {
        lightRef.current = next
        onChangeRef.current?.(next)
      }
    }
    sync()
    if (typeof MutationObserver === 'undefined') return
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-appearance'],
    })
    return () => observer.disconnect()
  }, [])

  return lightRef
}

function readParentMetrics(parent: HTMLElement): ParentMetrics {
  const rect = parent.getBoundingClientRect()
  const style = window.getComputedStyle(parent)
  const width = Math.max(0, Math.round(rect.width))
  const borderTop = Number.parseFloat(style.borderTopWidth) || 0
  const borderLeft = Number.parseFloat(style.borderLeftWidth) || 0
  const radiusLeft = clamp(Number.parseFloat(style.borderTopLeftRadius) || 0, 0, width / 2)
  const radiusRight = clamp(Number.parseFloat(style.borderTopRightRadius) || 0, 0, width / 2)
  return { width, radiusLeft, radiusRight, borderTop, borderLeft }
}

function createFlake(width: number, tier: 0 | 1 | 2, initialY?: number): Flake {
  const tierRadiusMin = tier === 0 ? 0.7 : tier === 1 ? 1.0 : 1.45
  const tierRadiusSpan = tier === 0 ? 0.3 : tier === 1 ? 0.45 : 0.45
  const tierSpeedMin = tier === 0 ? 14 : tier === 1 ? 19 : 25
  const tierSpeedSpan = tier === 0 ? 5 : tier === 1 ? 6 : 7
  const tierSwayMin = tier === 0 ? 4 : tier === 1 ? 6 : 7
  const tierSwaySpan = tier === 0 ? 2 : tier === 1 ? 2 : 3
  const tierFreqMin = tier === 0 ? 0.5 : tier === 1 ? 0.7 : 0.85
  const tierFreqSpan = tier === 0 ? 0.25 : tier === 1 ? 0.2 : 0.25

  return {
    x: Math.random() * Math.max(1, width),
    y: initialY ?? -(2 + Math.random() * 16),
    radius: tierRadiusMin + Math.random() * tierRadiusSpan,
    speed: tierSpeedMin + Math.random() * tierSpeedSpan,
    swayAmp: tierSwayMin + Math.random() * tierSwaySpan,
    swayFreq: tierFreqMin + Math.random() * tierFreqSpan,
    phase: Math.random() * Math.PI * 2,
    tier,
  }
}

function resetFlake(flake: Flake, width: number): void {
  const margin = Math.min(4, width * 0.1)
  flake.x = margin + Math.random() * Math.max(1, width - margin * 2)
  flake.y = -(2 + Math.random() * 16)
  flake.phase = Math.random() * Math.PI * 2
}

function computeFlakeCount(width: number): number {
  return clamp(Math.round(width / 28), 14, 32)
}

function resampleHeightfield(prev: Float32Array, nextLength: number): Float32Array<ArrayBuffer> {
  const next = new Float32Array(nextLength)
  if (prev.length === 0 || nextLength === 0) return next
  if (prev.length === 1) {
    next.fill(prev[0] ?? 0)
    return next
  }
  const scale = (prev.length - 1) / Math.max(1, nextLength - 1)
  for (let i = 0; i < nextLength; i++) {
    const pos = i * scale
    const low = Math.floor(pos)
    const high = Math.min(prev.length - 1, low + 1)
    const frac = pos - low
    next[i] = (prev[low] ?? 0) * (1 - frac) + (prev[high] ?? 0) * frac
  }
  return next
}

function computeGeometry(
  width: number,
  radiusLeft: number,
  radiusRight: number,
  binCount: number,
): { binX: Float32Array<ArrayBuffer>; baseY: Float32Array<ArrayBuffer>; taper: Float32Array<ArrayBuffer> } {
  const binX = new Float32Array(binCount)
  const baseY = new Float32Array(binCount)
  const taper = new Float32Array(binCount)
  const rL = clamp(radiusLeft, 0, width / 2)
  const rR = clamp(radiusRight, 0, width / 2)
  const denom = Math.max(1, binCount - 1)

  for (let i = 0; i < binCount; i++) {
    const x = (i / denom) * width
    binX[i] = x
    if (rL > 0.5 && x < rL) {
      const dx = x
      const dy = rL - Math.sqrt(Math.max(0, rL * rL - (rL - dx) * (rL - dx)))
      baseY[i] = FALL_BAND_HEIGHT + dy
      taper[i] = smoothstep(0.18 * rL, 0.95 * rL, dx)
    } else if (rR > 0.5 && x > width - rR) {
      const dx = width - x
      const dy = rR - Math.sqrt(Math.max(0, rR * rR - (rR - dx) * (rR - dx)))
      baseY[i] = FALL_BAND_HEIGHT + dy
      taper[i] = smoothstep(0.18 * rR, 0.95 * rR, dx)
    } else {
      baseY[i] = FALL_BAND_HEIGHT
      taper[i] = 1
    }
  }

  return { binX, baseY, taper }
}

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

type FrostMetrics = {
  width: number
  height: number
  radiusTopRight: number
  radiusBottomLeft: number
}

function readFrostMetrics(parent: HTMLElement): FrostMetrics {
  const rect = parent.getBoundingClientRect()
  const style = window.getComputedStyle(parent)
  const borderLeft = Number.parseFloat(style.borderLeftWidth) || 0
  const borderRight = Number.parseFloat(style.borderRightWidth) || 0
  const borderTop = Number.parseFloat(style.borderTopWidth) || 0
  const borderBottom = Number.parseFloat(style.borderBottomWidth) || 0
  const width = Math.max(0, Math.round(rect.width - borderLeft - borderRight))
  const height = Math.max(0, Math.round(rect.height - borderTop - borderBottom))
  const maxR = Math.min(width, height) / 2
  const rawTR = Number.parseFloat(style.borderTopRightRadius) || 0
  const rawBL = Number.parseFloat(style.borderBottomLeftRadius) || 0
  return {
    width,
    height,
    radiusTopRight: clamp(Math.max(0, rawTR - Math.max(borderTop, borderRight)), 0, maxR),
    radiusBottomLeft: clamp(Math.max(0, rawBL - Math.max(borderBottom, borderLeft)), 0, maxR),
  }
}

type FrostPalette = {
  mistRgb: string
  mistCoreRgb: string
  crystalRgb: string
  crystalHighlightRgb: string
  speckleDimRgb: string
  speckleBrightRgb: string
  rimRgb: string
}

function getFrostPalette(light: boolean): FrostPalette {
  if (light) {
    return {
      mistRgb: '132, 168, 212',
      mistCoreRgb: '154, 188, 226',
      crystalRgb: '104, 146, 196',
      crystalHighlightRgb: '255, 255, 255',
      speckleDimRgb: '112, 152, 200',
      speckleBrightRgb: '255, 255, 255',
      rimRgb: '138, 174, 218',
    }
  }
  return {
    mistRgb: '186, 200, 222',
    mistCoreRgb: '208, 220, 238',
    crystalRgb: '214, 226, 244',
    crystalHighlightRgb: '238, 245, 255',
    speckleDimRgb: '198, 210, 228',
    speckleBrightRgb: '236, 244, 255',
    rimRgb: '214, 226, 244',
  }
}

function strokeFadedSegment(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgb: string,
  alpha0: number,
  alpha1: number,
  lineWidth: number,
): void {
  if (alpha0 <= 0.008 && alpha1 <= 0.008) return
  const grad = ctx.createLinearGradient(x0, y0, x1, y1)
  grad.addColorStop(0, `rgba(${rgb}, ${clamp(alpha0, 0, 1).toFixed(3)})`)
  grad.addColorStop(1, `rgba(${rgb}, ${clamp(alpha1, 0, 1).toFixed(3)})`)
  ctx.strokeStyle = grad
  ctx.lineWidth = lineWidth
  ctx.beginPath()
  ctx.moveTo(x0, y0)
  ctx.lineTo(x1, y1)
  ctx.stroke()
}

type CrystalOptions = {
  x: number
  y: number
  angle: number
  length: number
  alpha: number
  width: number
  depth: number
  curvature?: number
  halo?: number
}

function drawFrostCrystal(
  ctx: CanvasRenderingContext2D,
  palette: FrostPalette,
  light: boolean,
  rand: () => number,
  options: CrystalOptions,
): void {
  const { x, y, angle, length, alpha, width, depth, curvature = 0, halo = 0 } = options
  if (length < 2.4 || alpha < 0.015) return

  const segments = length > 28 ? 4 : length > 14 ? 3 : 2
  const segLen = length / segments
  let cx = x
  let cy = y
  let curAngle = angle

  const points: Array<{ x: number; y: number; angle: number; t: number }> = [{ x: cx, y: cy, angle: curAngle, t: 0 }]

  for (let s = 1; s <= segments; s++) {
    // Crisp crystalline axis with subtle organic drift.
    const jitter = (rand() - 0.5) * 0.036
    curAngle += curvature / segments + jitter
    cx += Math.cos(curAngle) * segLen
    cy += Math.sin(curAngle) * segLen
    points.push({ x: cx, y: cy, angle: curAngle, t: s / segments })
  }

  // Subtle icy scatter behind primary corner spines only.
  if (halo > 0.004) {
    for (let s = 0; s < segments; s++) {
      const p0 = points[s]!
      const p1 = points[s + 1]!
      const a0 = halo * (1 - p0.t * 0.88)
      const a1 = halo * (1 - p1.t * 0.92)
      strokeFadedSegment(ctx, p0.x, p0.y, p1.x, p1.y, palette.mistCoreRgb, a0, a1, width * 2.5)
    }
  }

  // Crisp needle spine with root-to-tip opacity and width taper.
  for (let s = 0; s < segments; s++) {
    const p0 = points[s]!
    const p1 = points[s + 1]!
    const a0 = alpha * (1 - p0.t * 0.82)
    const a1 = alpha * (1 - p1.t * 0.92)
    const segWidth = Math.max(0.32, width * (1 - p0.t * 0.36))
    strokeFadedSegment(ctx, p0.x, p0.y, p1.x, p1.y, palette.crystalRgb, a0, a1, segWidth)

    if (light && s < 2) {
      strokeFadedSegment(
        ctx,
        p0.x - 0.35,
        p0.y + 0.35,
        p1.x - 0.35,
        p1.y + 0.35,
        palette.crystalHighlightRgb,
        a0 * 0.72,
        a1 * 0.72,
        Math.max(0.28, segWidth * 0.68),
      )
    }
  }

  if (depth <= 0) return

  // Clean feathered ice barbs (sparse and sharp like natural window frost).
  const barbCount = depth >= 2 ? (length > 32 ? 4 : 3) : length > 16 ? 3 : 2
  for (let i = 0; i < barbCount; i++) {
    const baseT = 0.2 + ((i + 0.3) / barbCount) * 0.66
    for (const side of [-1, 1] as const) {
      if (depth === 1 && rand() < 0.32) continue
      const t = clamp(baseT + (rand() - 0.5) * 0.06, 0.15, 0.88)
      const segFloat = t * segments
      const segIdx = Math.min(segments - 1, Math.floor(segFloat))
      const localT = segFloat - segIdx
      const p0 = points[segIdx]!
      const p1 = points[segIdx + 1]!
      const bx = p0.x + (p1.x - p0.x) * localT
      const by = p0.y + (p1.y - p0.y) * localT
      const spineAngle = p1.angle

      const spread = 0.66 + rand() * 0.28 // ~38deg - 54deg crisp frost barb angle
      const envelope = Math.sin(clamp((t - 0.06) / 0.92, 0.06, 0.94) * Math.PI)
      const subLen = length * (0.17 + 0.19 * envelope) * (0.76 + rand() * 0.44)
      if (subLen < 2.4) continue

      const subAlpha = alpha * (1 - t * 0.56) * (0.62 + rand() * 0.28)
      const subWidth = Math.max(0.32, width * (0.68 + rand() * 0.12))
      // Keep secondary sub-barbs sparse so the lattice stays airy and transparent.
      const nextDepth = depth >= 2 && subLen > 7.5 && rand() < 0.5 ? 1 : 0
      drawFrostCrystal(ctx, palette, light, rand, {
        x: bx,
        y: by,
        angle: spineAngle + side * spread,
        length: subLen,
        alpha: subAlpha,
        width: subWidth,
        depth: nextDepth,
        curvature: side * (0.02 + rand() * 0.04),
      })
    }
  }
}

function drawTopRightMist(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rTR: number,
  spanX: number,
  spanY: number,
  palette: FrostPalette,
  light: boolean,
): void {
  const boost = light ? 1.28 : 1

  // 1. Very restrained broad cool frost wash so the dark background stays deep and transparent.
  ctx.save()
  const originX = width - rTR * 0.26
  const originY = rTR * 0.26
  const scaleY = spanY / Math.max(1, spanX)
  ctx.translate(originX, originY)
  ctx.scale(1, scaleY)
  const broad = ctx.createRadialGradient(0, 0, 2, 0, 0, spanX * 0.98)
  broad.addColorStop(0, `rgba(${palette.mistCoreRgb}, ${(0.075 * boost).toFixed(3)})`)
  broad.addColorStop(0.3, `rgba(${palette.mistRgb}, ${(0.048 * boost).toFixed(3)})`)
  broad.addColorStop(0.65, `rgba(${palette.mistRgb}, ${(0.02 * boost).toFixed(3)})`)
  broad.addColorStop(1, `rgba(${palette.mistRgb}, 0)`)
  ctx.fillStyle = broad
  ctx.fillRect(-spanX, -spanX, spanX * 2, spanX * 2)
  ctx.restore()

  // 2. Subtle frosted sheen right behind the top-right corner arc (no opaque white blob).
  const arcX = width - rTR * 0.36
  const arcY = rTR * 0.36
  const coreRadius = clamp(Math.min(spanX * 0.21, spanY * 0.48), 26, 50)
  const core = ctx.createRadialGradient(arcX, arcY, 1, arcX, arcY, coreRadius)
  core.addColorStop(0, `rgba(${palette.mistCoreRgb}, ${(0.072 * boost).toFixed(3)})`)
  core.addColorStop(0.5, `rgba(${palette.mistRgb}, ${(0.026 * boost).toFixed(3)})`)
  core.addColorStop(1, `rgba(${palette.mistRgb}, 0)`)
  ctx.fillStyle = core
  ctx.fillRect(Math.max(0, width - coreRadius * 1.3), 0, coreRadius * 1.4, Math.min(height, coreRadius * 1.3))

  // 3. Thin delicate frost film clinging along top and right edges.
  const topDepth = Math.min(height * 0.3, 24)
  const topBandStart = Math.max(0, width - spanX * 0.84)
  const topGrad = ctx.createLinearGradient(0, 0, 0, topDepth)
  topGrad.addColorStop(0, `rgba(${palette.mistRgb}, ${(0.042 * boost).toFixed(3)})`)
  topGrad.addColorStop(0.55, `rgba(${palette.mistRgb}, ${(0.012 * boost).toFixed(3)})`)
  topGrad.addColorStop(1, `rgba(${palette.mistRgb}, 0)`)

  ctx.save()
  ctx.beginPath()
  ctx.rect(topBandStart, 0, width - topBandStart, topDepth)
  ctx.clip()
  const steps = 16
  const bandW = width - topBandStart
  const sliceW = bandW / steps
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps
    ctx.globalAlpha = smoothstep(0, 0.9, t) ** 1.35
    ctx.fillStyle = topGrad
    ctx.fillRect(topBandStart + i * sliceW, 0, sliceW + 0.8, topDepth)
  }
  ctx.restore()

  const rightDepth = Math.min(width * 0.12, 28)
  const rightBandHeight = Math.min(height, spanY)
  const rightGrad = ctx.createLinearGradient(width, 0, width - rightDepth, 0)
  rightGrad.addColorStop(0, `rgba(${palette.mistRgb}, ${(0.045 * boost).toFixed(3)})`)
  rightGrad.addColorStop(0.55, `rgba(${palette.mistRgb}, ${(0.014 * boost).toFixed(3)})`)
  rightGrad.addColorStop(1, `rgba(${palette.mistRgb}, 0)`)

  ctx.save()
  ctx.beginPath()
  ctx.rect(width - rightDepth, 0, rightDepth, rightBandHeight)
  ctx.clip()
  const vSteps = 12
  const sliceH = rightBandHeight / vSteps
  for (let i = 0; i < vSteps; i++) {
    const t = 1 - (i + 0.5) / vSteps
    ctx.globalAlpha = 0.32 + 0.68 * smoothstep(0, 1, t) ** 1.15
    ctx.fillStyle = rightGrad
    ctx.fillRect(width - rightDepth, i * sliceH, rightDepth, sliceH + 0.8)
  }
  ctx.restore()
}

function drawBottomLeftMist(
  ctx: CanvasRenderingContext2D,
  height: number,
  rBL: number,
  spanX: number,
  spanY: number,
  palette: FrostPalette,
  light: boolean,
): void {
  const boost = light ? 1.28 : 1

  ctx.save()
  const originX = rBL * 0.28
  const originY = height - rBL * 0.28
  const scaleY = spanY / Math.max(1, spanX)
  ctx.translate(originX, originY)
  ctx.scale(1, scaleY)
  const broad = ctx.createRadialGradient(0, 0, 1, 0, 0, spanX * 0.72)
  broad.addColorStop(0, `rgba(${palette.mistCoreRgb}, ${(0.068 * boost).toFixed(3)})`)
  broad.addColorStop(0.32, `rgba(${palette.mistRgb}, ${(0.032 * boost).toFixed(3)})`)
  broad.addColorStop(0.68, `rgba(${palette.mistRgb}, ${(0.01 * boost).toFixed(3)})`)
  broad.addColorStop(1, `rgba(${palette.mistRgb}, 0)`)
  ctx.fillStyle = broad
  ctx.fillRect(-spanX, -spanX, spanX * 2, spanX * 2)
  ctx.restore()
}

function drawCornerRimFrost(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rTR: number,
  rBL: number,
  palette: FrostPalette,
  light: boolean,
): void {
  const rimAlpha = light ? 0.24 : 0.19
  ctx.save()
  ctx.lineCap = 'round'

  const trTopExt = Math.min(width * 0.22, 68)
  const trRightExt = Math.min(height * 0.5, 52)
  const trArcCenterX = width - rTR
  const trArcCenterY = rTR
  const trGrad = ctx.createRadialGradient(
    width - rTR * 0.3,
    rTR * 0.3,
    1,
    width - rTR * 0.3,
    rTR * 0.3,
    Math.max(trTopExt, trRightExt) + rTR,
  )
  trGrad.addColorStop(0, `rgba(${palette.rimRgb}, ${rimAlpha.toFixed(3)})`)
  trGrad.addColorStop(0.45, `rgba(${palette.rimRgb}, ${(rimAlpha * 0.38).toFixed(3)})`)
  trGrad.addColorStop(1, `rgba(${palette.rimRgb}, 0)`)

  ctx.strokeStyle = trGrad
  ctx.lineWidth = 0.9
  ctx.beginPath()
  ctx.moveTo(Math.max(0, width - rTR - trTopExt), 0.5)
  if (rTR > 0.5) {
    ctx.lineTo(trArcCenterX, 0.5)
    ctx.arc(trArcCenterX, trArcCenterY, Math.max(0.5, rTR - 0.5), -Math.PI / 2, 0)
  } else {
    ctx.lineTo(width - 0.5, 0.5)
  }
  ctx.lineTo(width - 0.5, Math.min(height, rTR + trRightExt))
  ctx.stroke()

  const blRightExt = Math.min(width * 0.12, 38)
  const blTopExt = Math.min(height * 0.38, 34)
  const blArcCenterX = rBL
  const blArcCenterY = height - rBL
  const blGrad = ctx.createRadialGradient(
    rBL * 0.3,
    height - rBL * 0.3,
    1,
    rBL * 0.3,
    height - rBL * 0.3,
    Math.max(blRightExt, blTopExt) + rBL,
  )
  blGrad.addColorStop(0, `rgba(${palette.rimRgb}, ${(rimAlpha * 0.95).toFixed(3)})`)
  blGrad.addColorStop(0.5, `rgba(${palette.rimRgb}, ${(rimAlpha * 0.32).toFixed(3)})`)
  blGrad.addColorStop(1, `rgba(${palette.rimRgb}, 0)`)

  ctx.strokeStyle = blGrad
  ctx.lineWidth = 0.9
  ctx.beginPath()
  ctx.moveTo(0.5, Math.max(0, height - rBL - blTopExt))
  if (rBL > 0.5) {
    ctx.lineTo(0.5, blArcCenterY)
    ctx.arc(blArcCenterX, blArcCenterY, Math.max(0.5, rBL - 0.5), Math.PI, Math.PI / 2, true)
  } else {
    ctx.lineTo(0.5, height - 0.5)
  }
  ctx.lineTo(Math.min(width, rBL + blRightExt), height - 0.5)
  ctx.stroke()

  ctx.restore()
}

function drawTopRightCrystals(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rTR: number,
  spanX: number,
  spanY: number,
  palette: FrostPalette,
  light: boolean,
): void {
  const rand = createSeededRandom(20261223)
  const alphaBoost = light ? 1.18 : 1
  const sizeScale = clamp(Math.min(width / 220, height / 100), 0.72, 1.05)

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  // 1. Airy, sharp crosshatched crystal lattice anchored along the top-right corner arc.
  const arcCenterX = width - rTR
  const arcCenterY = rTR
  const arcSpecs = [
    { frac: 0.08, angleOffset: 0.28, len: 38, alpha: 0.39, w: 0.7, depth: 2, halo: 0.02 },
    { frac: 0.24, angleOffset: -0.22, len: 47, alpha: 0.44, w: 0.76, depth: 2, halo: 0.024 },
    { frac: 0.43, angleOffset: 0.14, len: 44, alpha: 0.45, w: 0.76, depth: 2, halo: 0.025 },
    { frac: 0.6, angleOffset: -0.28, len: 41, alpha: 0.42, w: 0.72, depth: 2, halo: 0.022 },
    { frac: 0.78, angleOffset: 0.22, len: 35, alpha: 0.39, w: 0.68, depth: 2, halo: 0.018 },
    { frac: 0.93, angleOffset: -0.18, len: 28, alpha: 0.34, w: 0.62, depth: 1, halo: 0.015 },
  ] as const

  for (const spec of arcSpecs) {
    const theta = -Math.PI / 2 + spec.frac * (Math.PI / 2)
    const ax = rTR > 0.5 ? arcCenterX + Math.cos(theta) * (rTR - 0.5) : width - 0.5
    const ay = rTR > 0.5 ? arcCenterY + Math.sin(theta) * (rTR - 0.5) : 0.5
    const inward = theta + Math.PI
    drawFrostCrystal(ctx, palette, light, rand, {
      x: ax,
      y: ay,
      angle: inward + spec.angleOffset + (rand() - 0.5) * 0.07,
      length: spec.len * sizeScale * (0.92 + rand() * 0.16),
      alpha: spec.alpha * alphaBoost,
      width: spec.w,
      depth: spec.depth,
      curvature: (rand() - 0.5) * 0.07,
      halo: spec.halo,
    })
  }

  // Crisp intersecting short needles inside the arc to create the fine crystal web.
  for (let i = 0; i < 4; i++) {
    const theta = -Math.PI / 2 + (0.16 + (i / 3) * 0.68) * (Math.PI / 2)
    const ax = rTR > 0.5 ? arcCenterX + Math.cos(theta) * (rTR - 0.5) : width - 0.5
    const ay = rTR > 0.5 ? arcCenterY + Math.sin(theta) * (rTR - 0.5) : 0.5
    const crossDir = i % 2 === 0 ? 1 : -1
    drawFrostCrystal(ctx, palette, light, rand, {
      x: ax,
      y: ay,
      angle: theta + Math.PI + crossDir * (0.52 + rand() * 0.22),
      length: (17 + rand() * 13) * sizeScale,
      alpha: (0.31 + rand() * 0.13) * alphaBoost,
      width: 0.54,
      depth: 1,
      curvature: crossDir * 0.04,
    })
  }

  // 2. Delicate frost ferns descending along the top edge (right-to-left fadeout).
  const topMaxDx = Math.min(width - 28, spanX * 0.86)
  let dx = Math.max(rTR + 10, 20)
  while (dx < topMaxDx) {
    const progress = clamp((dx - rTR) / Math.max(1, topMaxDx - rTR), 0, 1)
    const fade = (1 - smoothstep(0.04, 1, progress)) ** 1.05
    const length = (14 + 22 * fade) * sizeScale * (0.84 + rand() * 0.34)
    const baseAngle = rand() < 0.8 ? Math.PI / 2 + 0.14 + rand() * 0.3 : Math.PI / 2 - 0.08 - rand() * 0.18
    const alpha = (0.15 + 0.3 * fade) * (0.86 + rand() * 0.24) * alphaBoost
    const w = 0.5 + 0.24 * fade
    drawFrostCrystal(ctx, palette, light, rand, {
      x: width - dx,
      y: 0.4,
      angle: baseAngle,
      length,
      alpha,
      width: w,
      depth: progress < 0.35 ? 2 : 1,
      curvature: (rand() - 0.5) * 0.05,
    })

    if (progress < 0.55 && rand() < 0.45) {
      drawFrostCrystal(ctx, palette, light, rand, {
        x: width - dx + (rand() - 0.5) * 8,
        y: 0.4,
        angle: Math.PI / 2 + (rand() - 0.5) * 0.72,
        length: (8 + 10 * fade) * sizeScale * (0.8 + rand() * 0.35),
        alpha: alpha * 0.62,
        width: 0.42,
        depth: 1,
      })
    }

    dx += 19 + progress * 16 + rand() * 12
  }

  // 3. Crisp frost ferns growing inward along the right edge down past the action button.
  const rightMaxDy = Math.min(height - 8, spanY * 0.94)
  let dy = Math.max(rTR + 9, 18)
  while (dy < rightMaxDy) {
    const progress = clamp((dy - rTR) / Math.max(1, rightMaxDy - rTR), 0, 1)
    const fade = (1 - smoothstep(0.05, 1.08, progress)) ** 0.85
    const length = (14 + 18 * fade) * sizeScale * (0.84 + rand() * 0.32)
    const baseAngle = Math.PI + (rand() - 0.42) * 0.46
    const alpha = (0.19 + 0.24 * fade) * (0.86 + rand() * 0.24) * alphaBoost
    const w = 0.48 + 0.22 * fade
    drawFrostCrystal(ctx, palette, light, rand, {
      x: width - 0.4,
      y: dy,
      angle: baseAngle,
      length,
      alpha,
      width: w,
      depth: 1,
      curvature: (rand() - 0.5) * 0.05,
    })

    dy += 15 + progress * 9 + rand() * 9
  }

  ctx.restore()
}

function drawBottomLeftCrystals(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rBL: number,
  spanX: number,
  spanY: number,
  palette: FrostPalette,
  light: boolean,
): void {
  const rand = createSeededRandom(20261224)
  const alphaBoost = light ? 1.18 : 1
  const sizeScale = clamp(Math.min(width / 220, height / 100), 0.72, 1.05)

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const arcCenterX = rBL
  const arcCenterY = height - rBL

  // Airy, sharp crosshatched crystal corner matching reference image 2.
  const arcSpecs = [
    { frac: 0.14, angleOffset: -0.24, len: 25, alpha: 0.38, w: 0.66, depth: 1, halo: 0.018 },
    { frac: 0.36, angleOffset: 0.22, len: 33, alpha: 0.45, w: 0.72, depth: 2, halo: 0.022 },
    { frac: 0.56, angleOffset: -0.2, len: 31, alpha: 0.44, w: 0.7, depth: 2, halo: 0.02 },
    { frac: 0.82, angleOffset: 0.24, len: 23, alpha: 0.37, w: 0.62, depth: 1, halo: 0.016 },
  ] as const

  for (const spec of arcSpecs) {
    const theta = Math.PI / 2 + spec.frac * (Math.PI / 2)
    const ax = rBL > 0.5 ? arcCenterX + Math.cos(theta) * (rBL - 0.5) : 0.5
    const ay = rBL > 0.5 ? arcCenterY + Math.sin(theta) * (rBL - 0.5) : height - 0.5
    const inward = theta - Math.PI
    drawFrostCrystal(ctx, palette, light, rand, {
      x: ax,
      y: ay,
      angle: inward + spec.angleOffset + (rand() - 0.5) * 0.07,
      length: spec.len * sizeScale * (0.9 + rand() * 0.18),
      alpha: spec.alpha * alphaBoost,
      width: spec.w,
      depth: spec.depth,
      curvature: (rand() - 0.5) * 0.06,
      halo: spec.halo,
    })
  }

  // Tight crisp crossing strands right inside the bottom-left arc.
  for (let i = 0; i < 3; i++) {
    const theta = Math.PI / 2 + (0.2 + (i / 2) * 0.6) * (Math.PI / 2)
    const ax = rBL > 0.5 ? arcCenterX + Math.cos(theta) * (rBL - 0.5) : 0.5
    const ay = rBL > 0.5 ? arcCenterY + Math.sin(theta) * (rBL - 0.5) : height - 0.5
    const crossDir = i % 2 === 0 ? 1 : -1
    drawFrostCrystal(ctx, palette, light, rand, {
      x: ax,
      y: ay,
      angle: theta - Math.PI + crossDir * (0.48 + rand() * 0.18),
      length: (13 + rand() * 10) * sizeScale,
      alpha: (0.3 + rand() * 0.13) * alphaBoost,
      width: 0.52,
      depth: 1,
    })
  }

  // Short crisp frost needles along bottom edge near the corner.
  const bottomMaxX = Math.min(width * 0.18, rBL + spanX * 0.3)
  let bx = Math.max(rBL + 7, 16)
  while (bx < bottomMaxX) {
    const progress = clamp((bx - rBL) / Math.max(1, bottomMaxX - rBL), 0, 1)
    const fade = 1 - smoothstep(0, 1, progress)
    drawFrostCrystal(ctx, palette, light, rand, {
      x: bx,
      y: height - 0.4,
      angle: -Math.PI / 2 + (rand() - 0.35) * 0.5,
      length: (9 + 10 * fade) * sizeScale * (0.85 + rand() * 0.3),
      alpha: (0.15 + 0.19 * fade) * alphaBoost,
      width: 0.46,
      depth: 1,
    })
    bx += 14 + rand() * 10
  }

  // Short crisp frost needles along left edge near the corner.
  const leftMaxDy = Math.min(height * 0.44, rBL + spanY * 0.34)
  let ldy = Math.max(rBL + 7, 16)
  while (ldy < leftMaxDy) {
    const progress = clamp((ldy - rBL) / Math.max(1, leftMaxDy - rBL), 0, 1)
    const fade = 1 - smoothstep(0, 1, progress)
    drawFrostCrystal(ctx, palette, light, rand, {
      x: 0.4,
      y: height - ldy,
      angle: (rand() - 0.65) * 0.5,
      length: (8 + 10 * fade) * sizeScale * (0.85 + rand() * 0.3),
      alpha: (0.14 + 0.18 * fade) * alphaBoost,
      width: 0.45,
      depth: 1,
    })
    ldy += 13 + rand() * 9
  }

  ctx.restore()
}

function drawSpeckleGrain(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  roll: number,
  density: number,
  palette: FrostPalette,
  light: boolean,
  rand: () => number,
): void {
  // Keep individual outer sparkles legible while density controls how sparse they are.
  const vis = clamp(density ** 0.44, 0, 1)
  const boost = light ? 1.05 : 1

  if (roll < 0.56) {
    // Crisp micro ice dust (0.75 - 1.15px).
    const size = 0.75 + rand() * 0.42
    const alpha = (0.16 + rand() * 0.25) * vis * boost
    if (alpha <= 0.025) return
    ctx.fillStyle = `rgba(${palette.speckleDimRgb}, ${clamp(alpha, 0, 0.85).toFixed(3)})`
    ctx.fillRect(x, y, size, size)
  } else if (roll < 0.88) {
    // Sharp crystalline ice grains (1.0 - 1.55px) matching reference pixel-like frost dust.
    const size = 1.0 + rand() * 0.56
    const isGlint = rand() < 0.36
    const baseAlpha = isGlint ? 0.42 + rand() * 0.36 : 0.24 + rand() * 0.28
    const alpha = baseAlpha * vis * boost
    if (alpha <= 0.03) return
    const rgb = isGlint ? palette.speckleBrightRgb : palette.crystalRgb
    ctx.fillStyle = `rgba(${rgb}, ${clamp(alpha, 0, 0.92).toFixed(3)})`
    ctx.fillRect(x, y, size, size)
  } else if (roll < 0.96) {
    // Occasional slightly larger sparkling crystal speck (1.35 - 1.85px).
    const size = 1.35 + rand() * 0.5
    const alpha = (0.28 + rand() * 0.32) * density ** 0.62 * boost
    if (alpha <= 0.03) return
    const rgb = light ? palette.crystalRgb : palette.speckleBrightRgb
    ctx.fillStyle = `rgba(${rgb}, ${clamp(alpha, 0, 0.88).toFixed(3)})`
    ctx.fillRect(x, y, size, size)
  } else {
    // Subtle tiny powdery dot for texture cohesion in denser zones.
    const radius = 0.85 + rand() * 0.7
    const alpha = (0.055 + rand() * 0.085) * density * boost
    if (alpha <= 0.015) return
    ctx.fillStyle = `rgba(${palette.mistCoreRgb}, ${clamp(alpha, 0, 0.35).toFixed(3)})`
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fill()
  }
}

function drawTopRightSpeckles(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  spanX: number,
  spanY: number,
  palette: FrostPalette,
  light: boolean,
): void {
  const rand = createSeededRandom(20261225)
  const areaScale = clamp((spanX * spanY) / (300 * 118), 0.45, 1.35)

  // 1. Dense crystalline frost sand clustered near the top-right arc & adjacent borders.
  const cornerCount = Math.round(270 * areaScale)
  for (let i = 0; i < cornerCount; i++) {
    const dx = rand() ** 2.15 * Math.min(spanX * 0.48, 125)
    const dy = rand() ** 1.95 * Math.min(spanY * 0.76, 92)
    const x = width - dx
    const y = dy
    if (x < 0 || x > width || y < 0 || y > height) continue
    const dist = Math.hypot(dx / 112, dy / 86)
    if (dist > 1.15) continue
    const density = (1 - smoothstep(0.06, 1.12, dist)) * (0.76 + 0.24 * Math.sin(x * 0.14 + y * 0.11))
    drawSpeckleGrain(ctx, x, y, rand(), density, palette, light, rand)
  }

  // 2. Broad starry frost dust field stretching across top edge, right edge, and lower-right fadeout.
  const fieldCount = Math.round(1220 * areaScale)
  for (let i = 0; i < fieldCount; i++) {
    const mode = rand()
    let dx: number
    let dy: number
    if (mode < 0.32) {
      dx = rand() ** 1.3 * spanX
      dy = rand() ** 1.75 * spanY
    } else if (mode < 0.66) {
      dx = rand() ** 1.55 * spanX * 0.92
      dy = rand() ** 0.96 * spanY
    } else {
      dx = rand() ** 1.08 * spanX
      dy = rand() ** 0.94 * spanY
    }

    const x = width - dx
    const y = dy
    if (x < 0 || x > width || y < 0 || y > height) continue

    const u = dx / Math.max(1, spanX)
    const v = dy / Math.max(1, spanY)
    // Smooth diagonal envelope matching reference 1: clean upper-left, rich starry right & lower-right.
    const cornerTerm = Math.max(0, 1 - Math.hypot(u * 1.04, v * 0.78))
    const topTerm = (1 - smoothstep(0.06, 1.02, u)) * (1 - smoothstep(0.0, 0.82, v)) * 0.78
    const rightTerm = (1 - smoothstep(0.0, 0.74, u)) * (1 - smoothstep(0.2, 1.24, v)) * 0.86
    const rawDensity = Math.max(cornerTerm, topTerm, rightTerm)
    const clump = 0.76 + 0.24 * Math.sin(dx * 0.09 + dy * 0.06) * Math.cos(dx * 0.045 - dy * 0.085)
    const density = clamp(rawDensity ** 1.12 * clump, 0, 1)
    if (density < 0.04) continue

    if (rand() > Math.min(1, density * 1.55)) continue

    drawSpeckleGrain(ctx, x, y, rand(), density, palette, light, rand)
  }
}

function drawBottomLeftSpeckles(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  spanX: number,
  spanY: number,
  palette: FrostPalette,
  light: boolean,
): void {
  const rand = createSeededRandom(20261226)
  const areaScale = clamp((spanX * spanY) / (155 * 90), 0.55, 1.25)
  const totalCount = Math.round(340 * areaScale)

  for (let i = 0; i < totalCount; i++) {
    const isCore = i < totalCount * 0.42
    const dx = isCore ? rand() ** 2.0 * spanX * 0.48 : rand() ** 1.38 * spanX
    const dy = isCore ? rand() ** 1.9 * spanY * 0.54 : rand() ** 1.32 * spanY
    const x = dx
    const y = height - dy
    if (x < 0 || x > width || y < 0 || y > height) continue

    const u = dx / Math.max(1, spanX)
    const v = dy / Math.max(1, spanY)
    const cornerDist = Math.hypot(u * 1.14, v * 1.08)
    const bottomEdge = (1 - smoothstep(0.04, 0.9, u)) * (1 - smoothstep(0, 0.45, v)) * 0.76
    const leftEdge = (1 - smoothstep(0, 0.4, u)) * (1 - smoothstep(0.04, 0.88, v)) * 0.74
    const rawDensity = Math.max(Math.max(0, 1 - cornerDist), bottomEdge, leftEdge)
    const clump = 0.78 + 0.22 * Math.sin(dx * 0.13 - dy * 0.09)
    const density = clamp(rawDensity ** 1.2 * clump, 0, 1)
    if (density < 0.04) continue
    if (rand() > Math.min(1, density * 1.6)) continue

    drawSpeckleGrain(ctx, x, y, rand(), density, palette, light, rand)
  }
}

function renderComposerFrost(canvas: HTMLCanvasElement, metrics: FrostMetrics, light: boolean): void {
  const { width, height, radiusTopRight, radiusBottomLeft } = metrics
  if (width <= 0 || height <= 0) return

  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const backingWidth = Math.round(width * dpr)
  const backingHeight = Math.round(height * dpr)
  if (canvas.width !== backingWidth || canvas.height !== backingHeight) {
    canvas.width = backingWidth
    canvas.height = backingHeight
  }
  canvas.style.width = `${width}px`
  canvas.style.height = `${height}px`

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)

  const palette = getFrostPalette(light)
  const trSpanX = clamp(width * 0.56, Math.min(width * 0.72, 175), 340)
  const trSpanY = clamp(height * 0.98, Math.min(height, 88), 152)
  const blSpanX = clamp(width * 0.28, Math.min(width * 0.44, 96), 165)
  const blSpanY = clamp(height * 0.86, Math.min(height, 68), 104)

  // Layer 1: Soft multi-zone frost mist.
  drawTopRightMist(ctx, width, height, radiusTopRight, trSpanX, trSpanY, palette, light)
  drawBottomLeftMist(ctx, height, radiusBottomLeft, blSpanX, blSpanY, palette, light)

  // Layer 2: Crisp inner frost rim hugging the actual rounded corners.
  drawCornerRimFrost(ctx, width, height, radiusTopRight, radiusBottomLeft, palette, light)

  // Layer 3: Organic feathered frost crystals & crosshatched corner lattices.
  drawTopRightCrystals(ctx, width, height, radiusTopRight, trSpanX, trSpanY, palette, light)
  drawBottomLeftCrystals(ctx, width, height, radiusBottomLeft, blSpanX, blSpanY, palette, light)

  // Layer 4: Multi-tier crystalline frost speckles / ice dust.
  drawTopRightSpeckles(ctx, width, height, trSpanX, trSpanY, palette, light)
  drawBottomLeftSpeckles(ctx, width, height, blSpanX, blSpanY, palette, light)
}

export function ComposerSnowfallCap() {
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const lightRef = useLightAppearanceRef()
  const reducedMotion = useReducedMotion()

  React.useEffect(() => {
    const canvas = canvasRef.current
    const parent = canvas?.parentElement
    if (!canvas || !parent) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    if (reducedMotion) {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      canvas.width = 0
      canvas.height = 0
      return
    }

    let width = 0
    let canvasHeight = FALL_BAND_HEIGHT + 16
    let dpr = Math.min(window.devicePixelRatio || 1, 2)
    let binCount = 32
    let binX = new Float32Array(binCount)
    let baseY = new Float32Array(binCount)
    let taper = new Float32Array(binCount)
    let heights = new Float32Array(binCount)
    let scratch = new Float32Array(binCount)
    let topY = new Float32Array(binCount)

    const flakes: Flake[] = Array.from({ length: 32 }, (_, index) => {
      const tier = (index % 3) as 0 | 1 | 2
      return createFlake(400, tier, -14 + Math.random() * (FALL_BAND_HEIGHT * 0.92))
    })
    let activeFlakeCount = 20

    let elapsed = 0
    let rafId = 0
    let lastDrawTime = 0
    let lastSimTime = 0
    let isIntersecting = true
    let disposed = false

    const applyMetrics = (metrics: ParentMetrics, isInitial: boolean) => {
      const prevWidth = width
      const nextWidth = metrics.width
      const maxRadius = Math.max(metrics.radiusLeft, metrics.radiusRight)
      const nextHeight = FALL_BAND_HEIGHT + Math.ceil(maxRadius) + 2
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2)

      canvas.style.left = `${-metrics.borderLeft}px`
      canvas.style.top = `${-(FALL_BAND_HEIGHT + metrics.borderTop)}px`
      canvas.style.width = `${nextWidth}px`
      canvas.style.height = `${nextHeight}px`

      if (nextWidth <= 0) {
        width = 0
        return
      }

      const nextBinCount = Math.max(32, Math.ceil(nextWidth / BIN_WIDTH))
      const geom = computeGeometry(nextWidth, metrics.radiusLeft, metrics.radiusRight, nextBinCount)

      if (isInitial || prevWidth <= 0) {
        heights = new Float32Array(nextBinCount)
        scratch = new Float32Array(nextBinCount)
        for (let i = 0; i < flakes.length; i++) {
          flakes[i]!.x = Math.random() * nextWidth
        }
      } else {
        if (nextBinCount !== binCount) {
          heights = resampleHeightfield(heights, nextBinCount)
          scratch = new Float32Array(nextBinCount)
        }
        if (nextWidth !== prevWidth) {
          const ratio = nextWidth / prevWidth
          for (let i = 0; i < flakes.length; i++) {
            flakes[i]!.x = clamp(flakes[i]!.x * ratio, 0, nextWidth)
          }
        }
      }

      binCount = nextBinCount
      binX = geom.binX
      baseY = geom.baseY
      taper = geom.taper
      if (topY.length !== nextBinCount) {
        topY = new Float32Array(nextBinCount)
      }
      width = nextWidth
      canvasHeight = nextHeight
      dpr = nextDpr
      activeFlakeCount = computeFlakeCount(nextWidth)

      const backingWidth = Math.round(nextWidth * dpr)
      const backingHeight = Math.round(nextHeight * dpr)
      if (canvas.width !== backingWidth || canvas.height !== backingHeight) {
        canvas.width = backingWidth
        canvas.height = backingHeight
      }
    }

    const computeAverageInteriorHeight = (): number => {
      let sum = 0
      let count = 0
      for (let i = 0; i < binCount; i++) {
        if (taper[i]! > 0.8) {
          sum += heights[i]!
          count++
        }
      }
      return count > 0 ? sum / count : 0
    }

    const stepSimulation = (dt: number) => {
      if (width <= 0) return
      elapsed += dt

      const avgH = computeAverageInteriorHeight()
      const heightProgress = clamp((avgH - 1.8) / (TARGET_HEIGHT - 1.8), 0, 1)
      const timeProgress = smoothstep(28, 60, elapsed)
      const settleProgress = Math.max(heightProgress, timeProgress * 0.85)
      const depositStrength = 4.2 * (1 - 0.62 * settleProgress)

      // Advance falling flakes and deposit on impact.
      const binScale = (binCount - 1) / Math.max(1, width)
      for (let i = 0; i < activeFlakeCount; i++) {
        const flake = flakes[i]!
        flake.y += flake.speed * dt
        flake.x += Math.sin(elapsed * flake.swayFreq + flake.phase) * flake.swayAmp * dt
        if (flake.x < 0) flake.x += width
        else if (flake.x > width) flake.x -= width

        const bin = clamp(Math.round(flake.x * binScale), 0, binCount - 1)
        const surfaceY = baseY[bin]! - heights[bin]! * taper[bin]!
        if (flake.y >= surfaceY) {
          const tierBoost = flake.tier === 2 ? 1.15 : flake.tier === 1 ? 1.0 : 0.82
          const amount = depositStrength * tierBoost
          for (let offset = -DEPOSITION_HALF; offset <= DEPOSITION_HALF; offset++) {
            const idx = bin + offset
            if (idx < 0 || idx >= binCount) continue
            const current = heights[idx]!
            const headroom = Math.max(0, 1 - current / HARD_CAP_HEIGHT)
            const weight = DEPOSITION_KERNEL[offset + DEPOSITION_HALF]!
            heights[idx] = Math.min(HARD_CAP_HEIGHT, current + amount * weight * headroom)
          }
          resetFlake(flake, width)
        }
      }

      // Laplacian diffusion + compaction toward thin settled snow ribbon.
      const kDiff = 0.6 + (3.2 - 0.6) * settleProgress
      const diffFactor = Math.min(0.45, kDiff * dt)
      const compactRate = 0.22 * settleProgress * dt

      scratch[0] = heights[0]! * (1 - diffFactor * 0.5) + heights[1]! * (diffFactor * 0.5)
      scratch[binCount - 1] =
        heights[binCount - 1]! * (1 - diffFactor * 0.5) + heights[binCount - 2]! * (diffFactor * 0.5)

      for (let i = 1; i < binCount - 1; i++) {
        let h = heights[i]! + diffFactor * (0.5 * (heights[i - 1]! + heights[i + 1]!) - heights[i]!)
        if (h > TARGET_HEIGHT && compactRate > 0) {
          h -= (h - TARGET_HEIGHT) * compactRate
        }
        scratch[i] = clamp(h, 0, HARD_CAP_HEIGHT)
      }

      const prev = heights
      heights = scratch
      scratch = prev
    }

    const drawFrame = () => {
      if (width <= 0) return
      const light = lightRef.current
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, width, canvasHeight)

      // 1. Draw falling flakes batched by depth tier (with smoothstep top fade-in).
      const tierAlphas = light ? ([0.4, 0.56, 0.72] as const) : ([0.3, 0.56, 0.86] as const)
      const tierColors = light ? (['143, 177, 217', '158, 190, 224', '172, 200, 232'] as const) : null

      for (let tier = 0; tier < 3; tier++) {
        const baseAlpha = tierAlphas[tier]!
        const rgb = tierColors ? tierColors[tier]! : '237, 245, 255'

        // Full-opacity flakes (y >= 28) batched in a single path.
        ctx.fillStyle = `rgba(${rgb}, ${baseAlpha})`
        ctx.beginPath()
        for (let i = 0; i < activeFlakeCount; i++) {
          const flake = flakes[i]!
          if (flake.tier !== tier || flake.y < 28) continue
          ctx.moveTo(flake.x + flake.radius, flake.y)
          ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2)
        }
        ctx.fill()

        // Top fade-in zone (0 < y < 28).
        for (let i = 0; i < activeFlakeCount; i++) {
          const flake = flakes[i]!
          if (flake.tier !== tier || flake.y <= 0 || flake.y >= 28) continue
          const fade = smoothstep(0, 28, flake.y)
          if (fade <= 0.01) continue
          ctx.fillStyle = `rgba(${rgb}, ${(baseAlpha * fade).toFixed(3)})`
          ctx.beginPath()
          ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2)
          ctx.fill()
        }

        // Crisp white core on foreground flakes in light theme.
        if (light && tier === 2) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.75)'
          ctx.beginPath()
          for (let i = 0; i < activeFlakeCount; i++) {
            const flake = flakes[i]!
            if (flake.tier !== 2 || flake.y < 14) continue
            const coreR = flake.radius * 0.48
            ctx.moveTo(flake.x + coreR, flake.y)
            ctx.arc(flake.x, flake.y, coreR, 0, Math.PI * 2)
          }
          ctx.fill()
        }
      }

      // 2. Draw top-edge snow cap if any snow has accumulated.
      let maxThickness = 0
      for (let i = 0; i < binCount; i++) {
        const h = heights[i]!
        const x = binX[i]!
        const rippleScale = clamp(h / 2, 0, 1)
        const ripple = (0.18 * Math.sin(x * 0.095 + 0.7) + 0.1 * Math.sin(x * 0.21 + 2.3)) * rippleScale
        const thickness = clamp((h + ripple) * taper[i]!, 0, HARD_CAP_HEIGHT)
        if (thickness > maxThickness) maxThickness = thickness
        topY[i] = baseY[i]! - thickness
      }

      if (maxThickness < 0.06) return

      ctx.beginPath()
      ctx.moveTo(binX[0]!, Math.min(canvasHeight, baseY[0]! + 1))
      ctx.lineTo(binX[0]!, topY[0]!)
      for (let i = 1; i < binCount - 1; i++) {
        const midX = (binX[i]! + binX[i + 1]!) * 0.5
        const midY = (topY[i]! + topY[i + 1]!) * 0.5
        ctx.quadraticCurveTo(binX[i]!, topY[i]!, midX, midY)
      }
      ctx.lineTo(binX[binCount - 1]!, topY[binCount - 1]!)
      for (let i = binCount - 1; i >= 0; i--) {
        ctx.lineTo(binX[i]!, Math.min(canvasHeight, baseY[i]! + 1))
      }
      ctx.closePath()

      const gradient = ctx.createLinearGradient(0, FALL_BAND_HEIGHT - HARD_CAP_HEIGHT, 0, FALL_BAND_HEIGHT + 2)
      if (light) {
        gradient.addColorStop(0, 'rgba(255, 255, 255, 0.98)')
        gradient.addColorStop(0.55, 'rgba(228, 240, 252, 0.95)')
        gradient.addColorStop(1, 'rgba(196, 218, 242, 0.92)')
      } else {
        gradient.addColorStop(0, 'rgba(242, 247, 255, 0.95)')
        gradient.addColorStop(0.55, 'rgba(220, 234, 250, 0.92)')
        gradient.addColorStop(1, 'rgba(191, 214, 242, 0.85)')
      }
      ctx.fillStyle = gradient
      ctx.fill()

      if (light) {
        // Subtle top contour stroke for crispness on bright light themes.
        ctx.beginPath()
        ctx.moveTo(binX[0]!, topY[0]!)
        for (let i = 1; i < binCount - 1; i++) {
          const midX = (binX[i]! + binX[i + 1]!) * 0.5
          const midY = (topY[i]! + topY[i + 1]!) * 0.5
          ctx.quadraticCurveTo(binX[i]!, topY[i]!, midX, midY)
        }
        ctx.lineTo(binX[binCount - 1]!, topY[binCount - 1]!)
        ctx.strokeStyle = 'rgba(140, 172, 210, 0.55)'
        ctx.lineWidth = 0.75
        ctx.stroke()

        // Subtle 1px base contact tint.
        ctx.beginPath()
        ctx.moveTo(binX[0]!, Math.min(canvasHeight, baseY[0]! + 0.5))
        for (let i = 1; i < binCount; i++) {
          ctx.lineTo(binX[i]!, Math.min(canvasHeight, baseY[i]! + 0.5))
        }
        ctx.strokeStyle = 'rgba(130, 162, 198, 0.28)'
        ctx.lineWidth = 1
        ctx.stroke()
      }
    }

    const shouldRun = () => !disposed && !document.hidden && isIntersecting

    const tick = (now: number) => {
      rafId = 0
      if (!shouldRun()) return

      if (lastDrawTime === 0 || now - lastDrawTime >= FRAME_INTERVAL_MS - 1) {
        const dt = lastSimTime === 0 ? FRAME_INTERVAL_MS / 1000 : Math.min((now - lastSimTime) / 1000, MAX_DT)
        lastSimTime = now
        lastDrawTime = now
        stepSimulation(dt)
        drawFrame()
      }

      rafId = window.requestAnimationFrame(tick)
    }

    const startLoop = () => {
      if (rafId !== 0 || !shouldRun()) return
      lastDrawTime = 0
      lastSimTime = 0
      rafId = window.requestAnimationFrame(tick)
    }

    const stopLoop = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
    }

    applyMetrics(readParentMetrics(parent), true)

    let resizeObserver: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        if (disposed) return
        applyMetrics(readParentMetrics(parent), false)
        if (shouldRun()) drawFrame()
      })
      resizeObserver.observe(parent)
    }

    let intersectionObserver: IntersectionObserver | null = null
    if (typeof IntersectionObserver !== 'undefined') {
      intersectionObserver = new IntersectionObserver((entries) => {
        const entry = entries[entries.length - 1]
        if (!entry) return
        isIntersecting = entry.isIntersecting
        if (isIntersecting) startLoop()
        else stopLoop()
      })
      intersectionObserver.observe(parent)
    }

    const onVisibilityChange = () => {
      if (document.hidden) stopLoop()
      else startLoop()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    startLoop()

    return () => {
      disposed = true
      stopLoop()
      resizeObserver?.disconnect()
      intersectionObserver?.disconnect()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      canvas.width = 0
      canvas.height = 0
    }
  }, [lightRef, reducedMotion])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="composer-snowfall-cap"
      className="pointer-events-none absolute z-[5] select-none"
    />
  )
}

export function ComposerSnowfallFrost() {
  const containerRef = React.useRef<HTMLDivElement>(null)
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const lastKeyRef = React.useRef('')

  const redraw = React.useCallback((light: boolean, force = false) => {
    const container = containerRef.current
    const canvas = canvasRef.current
    const parent = container?.parentElement
    if (!container || !canvas || !parent) return
    const metrics = readFrostMetrics(parent)
    if (metrics.width <= 0 || metrics.height <= 0) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const key = `${metrics.width}:${metrics.height}:${metrics.radiusTopRight.toFixed(1)}:${metrics.radiusBottomLeft.toFixed(1)}:${dpr}:${light ? 1 : 0}`
    if (!force && key === lastKeyRef.current) return
    lastKeyRef.current = key
    renderComposerFrost(canvas, metrics, light)
  }, [])

  const lightRef = useLightAppearanceRef((light) => redraw(light, true))
  const reducedMotion = useReducedMotion()

  React.useEffect(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    const parent = container?.parentElement
    if (!container || !canvas || !parent) return

    redraw(lightRef.current, true)

    let resizeObserver: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        redraw(lightRef.current, false)
      })
      resizeObserver.observe(parent)
    }

    if (reducedMotion) {
      container.style.opacity = '1'
      return () => {
        resizeObserver?.disconnect()
        lastKeyRef.current = ''
        canvas.width = 0
        canvas.height = 0
      }
    }

    const startedAt = performance.now()
    container.style.opacity = '0'

    const timerId = window.setInterval(() => {
      const progress = clamp((performance.now() - startedAt) / FROST_FADE_DURATION_MS, 0, 1)
      container.style.opacity = progress.toFixed(3)
      if (progress >= 1) {
        window.clearInterval(timerId)
      }
    }, FROST_FADE_STEP_MS)

    return () => {
      window.clearInterval(timerId)
      resizeObserver?.disconnect()
      lastKeyRef.current = ''
      canvas.width = 0
      canvas.height = 0
    }
  }, [lightRef, redraw, reducedMotion])

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      data-testid="composer-snowfall-frost"
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit] select-none"
    >
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 select-none" />
    </div>
  )
}
