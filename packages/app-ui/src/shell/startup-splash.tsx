import { useEffect, useRef, useState } from 'react'
import { BrandMark } from '@pi-meme/ui/components/brand-mark'
import { FadeContent } from '@pi-meme/ui/components/fade-content'
import { Button } from '@pi-meme/ui/components/ui/button'
import { cn } from '@pi-meme/ui/lib/utils'
import { isReducedMotionActive } from './startup-reveal'

/** 快启动在 120ms 内就绪时跳过 Splash，直入四段淡入。 */
export const STARTUP_SPLASH_SHOW_DELAY_MS = 120
/** Splash 一旦显现，至少停留 180ms 避免闪烁。 */
export const STARTUP_SPLASH_MIN_VISIBLE_MS = 180
/** 与 global.css 中 .startup-splash.is-exiting 动画时长精确一致。 */
export const STARTUP_SPLASH_EXIT_MS = 220
/** Splash 开始退场 80ms 后启动主界面四段淡入，形成交叉溶解。 */
export const STARTUP_SPLASH_REVEAL_OVERLAP_MS = 80
/** 超过 4s 仍未就绪触发慢启动兜底（对齐 Alma frRevealBootGrace）。 */
export const STARTUP_SPLASH_STALL_MS = 4000

export type StartupSplashPhase = 'pending' | 'visible' | 'exiting' | 'done'

export function startupSplashSchedule(elapsedVisibleMs: number, reduceMotion: boolean) {
  if (reduceMotion) return { waitMs: 0, overlapMs: 0, exitMs: 0 }
  return {
    waitMs: Math.max(0, STARTUP_SPLASH_MIN_VISIBLE_MS - elapsedVisibleMs),
    overlapMs: STARTUP_SPLASH_REVEAL_OVERLAP_MS,
    exitMs: STARTUP_SPLASH_EXIT_MS,
  }
}

/**
 * 首屏启动遮罩控制器：
 * - `bootComplete` 在会话快照可读、或连接失败需要交还界面时为真。
 * - `connected` 在已连接 Host 时为真；超过 4s 若已连接则自动兜底放行，否则标记 `stalled` 展示重试。
 */
export function useStartupSplash(bootComplete: boolean, connected = false) {
  const [phase, setPhase] = useState<StartupSplashPhase>('pending')
  const [revealReady, setRevealReady] = useState(false)
  const [stalled, setStalled] = useState(false)
  const shownAtRef = useRef<number | null>(null)
  const phaseRef = useRef<StartupSplashPhase>('pending')
  const finishedRef = useRef(false)
  const connectedRef = useRef(connected)
  const startedExitRef = useRef(false)
  const bootCompleteRef = useRef(bootComplete)

  phaseRef.current = phase
  connectedRef.current = connected
  bootCompleteRef.current = bootComplete

  useEffect(() => {
    const showTimer = window.setTimeout(() => {
      if (finishedRef.current || startedExitRef.current || bootCompleteRef.current) return
      if (phaseRef.current === 'pending') {
        shownAtRef.current = performance.now()
        phaseRef.current = 'visible'
        setPhase('visible')
      }
    }, STARTUP_SPLASH_SHOW_DELAY_MS)
    return () => window.clearTimeout(showTimer)
  }, [])

  const beginExit = useRef<(() => void) | null>(null)
  const timersRef = useRef<number[]>([])

  const clearExitTimers = () => {
    for (const timer of timersRef.current) window.clearTimeout(timer)
    timersRef.current = []
  }

  useEffect(() => {
    return () => {
      clearExitTimers()
    }
  }, [])

  beginExit.current = () => {
    if (finishedRef.current || startedExitRef.current) return
    startedExitRef.current = true
    setStalled(false)

    const reduceMotion = isReducedMotionActive()
    const currentPhase = phaseRef.current

    if (currentPhase === 'pending' || reduceMotion) {
      finishedRef.current = true
      phaseRef.current = 'done'
      setRevealReady(true)
      setPhase('done')
      return
    }

    const elapsedVisible =
      shownAtRef.current === null ? STARTUP_SPLASH_MIN_VISIBLE_MS : performance.now() - shownAtRef.current
    const { waitMs, overlapMs, exitMs } = startupSplashSchedule(elapsedVisible, reduceMotion)

    const startTimer = window.setTimeout(() => {
      if (finishedRef.current) return
      if (isReducedMotionActive() || exitMs === 0) {
        finishedRef.current = true
        phaseRef.current = 'done'
        setRevealReady(true)
        setPhase('done')
        return
      }
      phaseRef.current = 'exiting'
      setPhase('exiting')
      const overlapTimer = window.setTimeout(() => {
        if (!finishedRef.current) setRevealReady(true)
      }, overlapMs)
      const endTimer = window.setTimeout(() => {
        if (!finishedRef.current) {
          finishedRef.current = true
          phaseRef.current = 'done'
          setRevealReady(true)
          setPhase('done')
        }
      }, exitMs)
      timersRef.current.push(overlapTimer, endTimer)
    }, waitMs)
    timersRef.current.push(startTimer)
  }

  useEffect(() => {
    if (bootComplete) beginExit.current?.()
  }, [bootComplete])

  useEffect(() => {
    if (bootComplete || finishedRef.current || startedExitRef.current) return
    const stallTimer = window.setTimeout(() => {
      if (finishedRef.current || startedExitRef.current || bootCompleteRef.current) return
      if (connectedRef.current) {
        beginExit.current?.()
      } else {
        setStalled(true)
      }
    }, STARTUP_SPLASH_STALL_MS)
    return () => window.clearTimeout(stallTimer)
  }, [bootComplete])

  useEffect(() => {
    if (stalled && connected) {
      beginExit.current?.()
    }
  }, [stalled, connected])

  return { phase, revealReady, stalled }
}

const SPINNER_SPOKES = Array.from({ length: 12 }, (_, index) => ({
  angle: -30 * index,
  opacity: Math.max(1 - 0.08 * index, 0.2).toFixed(2),
}))

/** 进入应用后的整窗画面，仅在慢启动时显现，就绪后与四段 Reveal 交叉淡出。 */
export function StartupSplash({
  exiting = false,
  stalled = false,
  onRetry,
}: {
  exiting?: boolean
  stalled?: boolean
  onRetry?: () => void
}) {
  return (
    <div
      className={cn('startup-splash window-drag', exiting && 'is-exiting')}
      role="status"
      aria-live="polite"
      aria-busy={!exiting}
      data-testid="startup-splash"
    >
      <FadeContent className="startup-splash-card no-drag">
        <BrandMark size={64} />
        <div className="startup-splash-name">Pi meme</div>
        <svg className="startup-splash-spinner" viewBox="0 0 24 24" aria-hidden="true">
          <g transform="translate(12 12)">
            {SPINNER_SPOKES.map((spoke) => (
              <line key={spoke.angle} y1="-5.5" y2="-10" opacity={spoke.opacity} transform={`rotate(${spoke.angle})`} />
            ))}
          </g>
        </svg>
        {stalled ? (
          <div className="startup-splash-status">
            <span>正在等待服务响应…</span>
            {onRetry && (
              <Button variant="outline" size="sm" onClick={onRetry} className="cursor-pointer">
                重试连接
              </Button>
            )}
          </div>
        ) : (
          <span className="sr-only">正在启动 Pi meme…</span>
        )}
      </FadeContent>
    </div>
  )
}
