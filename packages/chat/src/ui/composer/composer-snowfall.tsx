import * as React from 'react'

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

function drawDendriteBranch(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  angle: number,
  length: number,
  depth: number,
  lineWidth: number,
): void {
  if (length < 2.2 || depth < 0) return
  const x1 = x0 + Math.cos(angle) * length
  const y1 = y0 + Math.sin(angle) * length
  ctx.lineWidth = lineWidth
  ctx.beginPath()
  ctx.moveTo(x0, y0)
  ctx.lineTo(x1, y1)
  ctx.stroke()

  if (depth === 0) return

  const fractions = depth === 2 ? [0.34, 0.62, 0.84] : [0.45, 0.76]
  const branchAngle = Math.PI / 3
  for (const t of fractions) {
    const bx = x0 + (x1 - x0) * t
    const by = y0 + (y1 - y0) * t
    const subLen = length * (0.48 - t * 0.2)
    drawDendriteBranch(ctx, bx, by, angle + branchAngle, subLen, depth - 1, Math.max(0.45, lineWidth * 0.78))
    drawDendriteBranch(ctx, bx, by, angle - branchAngle, subLen, depth - 1, Math.max(0.45, lineWidth * 0.78))
  }
}

function renderCornerFrost(canvas: HTMLCanvasElement, corner: 'top-right' | 'bottom-left', light: boolean): void {
  const width = corner === 'top-right' ? 128 : 84
  const height = corner === 'top-right' ? 84 : 60
  const dpr = Math.min(window.devicePixelRatio || 1, 2)

  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)

  const opacityScale = corner === 'top-right' ? 1 : 0.55
  const originX = corner === 'top-right' ? width : 0
  const originY = corner === 'top-right' ? 0 : height
  const maxRadius = corner === 'top-right' ? 116 : 74

  // Soft radial frost mist anchored at the corner.
  const mist = ctx.createRadialGradient(originX, originY, 2, originX, originY, maxRadius)
  if (light) {
    mist.addColorStop(0, `rgba(130, 170, 218, ${(0.22 * opacityScale).toFixed(3)})`)
    mist.addColorStop(0.45, `rgba(155, 192, 232, ${(0.11 * opacityScale).toFixed(3)})`)
    mist.addColorStop(1, 'rgba(155, 192, 232, 0)')
  } else {
    mist.addColorStop(0, `rgba(210, 232, 255, ${(0.22 * opacityScale).toFixed(3)})`)
    mist.addColorStop(0.45, `rgba(210, 232, 255, ${(0.1 * opacityScale).toFixed(3)})`)
    mist.addColorStop(1, 'rgba(210, 232, 255, 0)')
  }
  ctx.fillStyle = mist
  ctx.fillRect(0, 0, width, height)

  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const needles =
    corner === 'top-right'
      ? [
          { x: width - 1, y: 1, angle: (Math.PI * 3) / 4 + 0.08, length: 48, depth: 2, alpha: 0.3, w: 0.78 },
          { x: width - 10, y: 1, angle: Math.PI - 0.24, length: 44, depth: 2, alpha: 0.25, w: 0.68 },
          { x: width - 1, y: 11, angle: Math.PI / 2 + 0.22, length: 38, depth: 2, alpha: 0.24, w: 0.68 },
          { x: width - 26, y: 1, angle: Math.PI - 0.42, length: 28, depth: 1, alpha: 0.19, w: 0.58 },
          { x: width - 1, y: 26, angle: Math.PI / 2 + 0.44, length: 24, depth: 1, alpha: 0.18, w: 0.55 },
        ]
      : [
          { x: 1, y: height - 1, angle: -Math.PI / 4 - 0.06, length: 30, depth: 2, alpha: 0.26, w: 0.68 },
          { x: 10, y: height - 1, angle: -0.26, length: 24, depth: 1, alpha: 0.2, w: 0.58 },
          { x: 1, y: height - 10, angle: -Math.PI / 2 + 0.26, length: 22, depth: 1, alpha: 0.19, w: 0.55 },
        ]

  for (const needle of needles) {
    const strokeAlpha = needle.alpha * opacityScale
    ctx.strokeStyle = light
      ? `rgba(130, 170, 218, ${strokeAlpha.toFixed(3)})`
      : `rgba(214, 235, 255, ${strokeAlpha.toFixed(3)})`
    drawDendriteBranch(ctx, needle.x, needle.y, needle.angle, needle.length, needle.depth, needle.w)

    // Subtle bright highlight along primary spine for crispness on light themes.
    if (light) {
      ctx.strokeStyle = `rgba(255, 255, 255, ${(strokeAlpha * 0.85).toFixed(3)})`
      drawDendriteBranch(ctx, needle.x - 0.4, needle.y + 0.4, needle.angle, needle.length * 0.72, 1, needle.w * 0.65)
    }
  }

  // Fine powdery stipples with radial falloff.
  const rand = createSeededRandom(corner === 'top-right' ? 20261221 : 20261222)
  const dotCount = corner === 'top-right' ? 68 : 34
  for (let i = 0; i < dotCount; i++) {
    const r = rand() ** 1.45 * maxRadius * 0.92
    const theta = corner === 'top-right' ? Math.PI / 2 + rand() * (Math.PI / 2) : -rand() * (Math.PI / 2)
    const x = originX + Math.cos(theta) * r
    const y = originY + Math.sin(theta) * r
    if (x < 0 || x > width || y < 0 || y > height) continue
    const falloff = 1 - smoothstep(maxRadius * 0.15, maxRadius * 0.92, r)
    if (falloff <= 0.03) continue
    const radius = 0.45 + rand() * 0.85
    const alpha = (0.14 + rand() * 0.18) * falloff * opacityScale
    ctx.fillStyle = light
      ? i % 3 === 0
        ? `rgba(255, 255, 255, ${(alpha * 1.15).toFixed(3)})`
        : `rgba(130, 170, 218, ${alpha.toFixed(3)})`
      : `rgba(220, 238, 255, ${alpha.toFixed(3)})`
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fill()
  }
}

export function ComposerSnowfallCap() {
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const lightRef = useLightAppearanceRef()

  React.useEffect(() => {
    const canvas = canvasRef.current
    const parent = canvas?.parentElement
    if (!canvas || !parent) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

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
  }, [lightRef])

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
  const topRightRef = React.useRef<HTMLCanvasElement>(null)
  const bottomLeftRef = React.useRef<HTMLCanvasElement>(null)

  const redraw = React.useCallback((light: boolean) => {
    if (topRightRef.current) renderCornerFrost(topRightRef.current, 'top-right', light)
    if (bottomLeftRef.current) renderCornerFrost(bottomLeftRef.current, 'bottom-left', light)
  }, [])

  const lightRef = useLightAppearanceRef(redraw)

  React.useEffect(() => {
    redraw(lightRef.current)
    const container = containerRef.current
    if (!container) return

    const startedAt = performance.now()
    container.style.opacity = '0'

    const timerId = window.setInterval(() => {
      const progress = clamp((performance.now() - startedAt) / FROST_FADE_DURATION_MS, 0, 1)
      container.style.opacity = progress.toFixed(3)
      if (progress >= 1) {
        window.clearInterval(timerId)
      }
    }, FROST_FADE_STEP_MS)

    const topRightCanvas = topRightRef.current
    const bottomLeftCanvas = bottomLeftRef.current

    return () => {
      window.clearInterval(timerId)
      if (topRightCanvas) {
        topRightCanvas.width = 0
        topRightCanvas.height = 0
      }
      if (bottomLeftCanvas) {
        bottomLeftCanvas.width = 0
        bottomLeftCanvas.height = 0
      }
    }
  }, [lightRef, redraw])

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      data-testid="composer-snowfall-frost"
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit] select-none"
    >
      <canvas ref={topRightRef} className="pointer-events-none absolute top-0 right-0 h-[84px] w-[128px] select-none" />
      <canvas
        ref={bottomLeftRef}
        className="pointer-events-none absolute bottom-0 left-0 h-[60px] w-[84px] select-none"
      />
    </div>
  )
}
