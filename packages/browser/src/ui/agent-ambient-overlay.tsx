import { useEffect, useRef, useState } from 'react'
import type { BrowserAgentGesture, BrowserAgentVisualPhase } from '@pi-meme/contracts/browser'

export type AgentAmbientOverlayProps = {
  active: boolean
  tabKey: string
  phase?: BrowserAgentVisualPhase
  seq: number
  gesture?: BrowserAgentGesture
  targetX: number
  targetY: number
  isLight: boolean
  reducedMotion: boolean
}

type DotRippleItem = {
  key: number
  x: number | string
  y: number | string
  size: number
}

const SWEEP_DURATION_MS = 880
const RIPPLE_CLEANUP_MS = 720
const MAX_ACTIVE_RIPPLES = 2
const EASE_OUT_CURVE = 'cubic-bezier(0.22, 1, 0.36, 1)'

function isRippleGesture(gesture?: BrowserAgentGesture): boolean {
  return gesture === 'click' || gesture === 'dblclick' || gesture === 'input' || gesture === 'scroll'
}

export function AgentAmbientOverlay({
  active,
  tabKey,
  phase,
  seq,
  gesture,
  targetX,
  targetY,
  isLight,
  reducedMotion,
}: AgentAmbientOverlayProps) {
  const [pageHidden, setPageHidden] = useState(() => (typeof document === 'undefined' ? false : document.hidden))
  const [sweepKey, setSweepKey] = useState<number | null>(null)
  const [ripples, setRipples] = useState<DotRippleItem[]>([])

  const prevActiveRef = useRef(false)
  const prevTabKeyRef = useRef(tabKey)
  const prevSeqRef = useRef<number>(seq)
  const effectKeyRef = useRef(0)
  const sweepTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const rippleTimersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map())

  useEffect(() => {
    if (typeof document === 'undefined') return
    const onVisibilityChange = () => setPageHidden(document.hidden)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [])

  useEffect(() => {
    const timers = rippleTimersRef.current
    return () => {
      clearTimeout(sweepTimerRef.current)
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
    }
  }, [])

  useEffect(() => {
    if (!reducedMotion && active) return
    clearTimeout(sweepTimerRef.current)
    sweepTimerRef.current = undefined
    for (const timer of rippleTimersRef.current.values()) clearTimeout(timer)
    rippleTimersRef.current.clear()
    setSweepKey(null)
    setRipples([])
  }, [reducedMotion, active])

  useEffect(() => {
    const wasActive = prevActiveRef.current
    const prevTabKey = prevTabKeyRef.current
    const prevSeq = prevSeqRef.current
    prevActiveRef.current = active
    prevTabKeyRef.current = tabKey
    prevSeqRef.current = seq

    if (reducedMotion || !active) return

    const spawnRipple = (x: number | string, y: number | string, size: number) => {
      const key = ++effectKeyRef.current
      setRipples((current) => {
        const next = [...current, { key, x, y, size }]
        if (next.length > MAX_ACTIVE_RIPPLES) {
          const removed = next.splice(0, next.length - MAX_ACTIVE_RIPPLES)
          for (const item of removed) {
            const staleTimer = rippleTimersRef.current.get(item.key)
            if (staleTimer !== undefined) {
              clearTimeout(staleTimer)
              rippleTimersRef.current.delete(item.key)
            }
          }
        }
        return next
      })
      const timer = setTimeout(() => {
        rippleTimersRef.current.delete(key)
        setRipples((current) => current.filter((item) => item.key !== key))
      }, RIPPLE_CLEANUP_MS)
      rippleTimersRef.current.set(key, timer)
    }

    const becameActive = !wasActive || prevTabKey !== tabKey
    if (becameActive) {
      const nextSweepKey = ++effectKeyRef.current
      setSweepKey(nextSweepKey)
      clearTimeout(sweepTimerRef.current)
      sweepTimerRef.current = setTimeout(() => {
        sweepTimerRef.current = undefined
        setSweepKey((current) => (current === nextSweepKey ? null : current))
      }, SWEEP_DURATION_MS)
      spawnRipple('50%', '78%', 340)
      return
    }

    if (seq !== prevSeq && isRippleGesture(gesture)) {
      spawnRipple(targetX, targetY, 210)
    }
  }, [active, tabKey, seq, gesture, targetX, targetY, reducedMotion])

  const isThinking = phase === 'thinking'
  const animationPlayState = pageHidden ? 'paused' : 'running'
  const dotColor = isLight ? 'rgba(37, 99, 235, 0.44)' : 'rgba(96, 165, 250, 0.56)'
  const rippleDotColor = isLight ? 'rgba(37, 99, 235, 0.68)' : 'rgba(125, 211, 252, 0.82)'
  const edgeMask = 'radial-gradient(ellipse 72% 68% at 50% 48%, transparent 56%, black 100%)'
  const rippleMask = 'radial-gradient(circle, transparent 42%, black 58%, black 70%, transparent 78%)'

  const baseRimStyle = isLight
    ? {
        boxShadow:
          'inset 0 0 0 1.5px rgba(37, 99, 235, 0.48), inset 0 0 22px rgba(37, 99, 235, 0.20), inset 0 0 64px rgba(59, 130, 246, 0.12)',
        background: [
          'radial-gradient(ellipse 38% 34% at 0% 0%, rgba(59, 130, 246, 0.20), transparent 72%)',
          'radial-gradient(ellipse 38% 34% at 100% 0%, rgba(59, 130, 246, 0.20), transparent 72%)',
          'radial-gradient(ellipse 40% 36% at 0% 100%, rgba(37, 99, 235, 0.22), transparent 72%)',
          'radial-gradient(ellipse 40% 36% at 100% 100%, rgba(37, 99, 235, 0.22), transparent 72%)',
          'linear-gradient(to bottom, rgba(59, 130, 246, 0.15), transparent 56px)',
          'linear-gradient(to top, rgba(37, 99, 235, 0.16), transparent 64px)',
          'linear-gradient(to right, rgba(59, 130, 246, 0.14), transparent 52px)',
          'linear-gradient(to left, rgba(59, 130, 246, 0.14), transparent 52px)',
        ].join(','),
      }
    : {
        boxShadow:
          'inset 0 0 0 1.5px rgba(59, 130, 246, 0.72), inset 0 0 26px rgba(37, 99, 235, 0.40), inset 0 0 76px rgba(56, 189, 248, 0.16)',
        background: [
          'radial-gradient(ellipse 40% 36% at 0% 0%, rgba(59, 130, 246, 0.40), transparent 72%)',
          'radial-gradient(ellipse 40% 36% at 100% 0%, rgba(59, 130, 246, 0.40), transparent 72%)',
          'radial-gradient(ellipse 42% 38% at 0% 100%, rgba(37, 99, 235, 0.44), transparent 72%)',
          'radial-gradient(ellipse 42% 38% at 100% 100%, rgba(37, 99, 235, 0.44), transparent 72%)',
          'linear-gradient(to bottom, rgba(59, 130, 246, 0.30), transparent 64px)',
          'linear-gradient(to top, rgba(37, 99, 235, 0.34), transparent 72px)',
          'linear-gradient(to right, rgba(59, 130, 246, 0.28), transparent 58px)',
          'linear-gradient(to left, rgba(59, 130, 246, 0.28), transparent 58px)',
        ].join(','),
      }

  const breatheRimStyle = isLight
    ? {
        boxShadow: 'inset 0 0 0 1.5px rgba(59, 130, 246, 0.68), inset 0 0 38px rgba(56, 189, 248, 0.28)',
      }
    : {
        boxShadow: 'inset 0 0 0 2px rgba(96, 165, 250, 0.85), inset 0 0 46px rgba(56, 189, 248, 0.36)',
      }

  const vignetteStyle = isLight
    ? {
        background: [
          'radial-gradient(ellipse 68% 92% at 50% 112%, rgba(30, 58, 138, 0.14), rgba(59, 130, 246, 0.05) 48%, transparent 78%)',
          'linear-gradient(to top, rgba(15, 23, 42, 0.11), rgba(15, 23, 42, 0.03) 48%, transparent 100%)',
        ].join(','),
      }
    : {
        background: [
          'radial-gradient(ellipse 70% 96% at 50% 114%, rgba(15, 23, 42, 0.52), rgba(15, 23, 42, 0.24) 50%, transparent 80%)',
          'linear-gradient(to top, rgba(2, 6, 23, 0.44), rgba(2, 6, 23, 0.16) 52%, transparent 100%)',
        ].join(','),
      }

  const sweepBandStyle = isLight
    ? {
        background:
          'linear-gradient(100deg, transparent 0%, rgba(59, 130, 246, 0.08) 36%, rgba(147, 197, 253, 0.38) 50%, rgba(255, 255, 255, 0.34) 54%, rgba(59, 130, 246, 0.06) 68%, transparent 100%)',
      }
    : {
        background:
          'linear-gradient(100deg, transparent 0%, rgba(56, 189, 248, 0.06) 36%, rgba(125, 211, 252, 0.34) 50%, rgba(224, 242, 254, 0.28) 54%, rgba(59, 130, 246, 0.06) 68%, transparent 100%)',
      }

  const rimFlashStyle = isLight
    ? {
        boxShadow: 'inset 0 0 0 2px rgba(59, 130, 246, 0.82), inset 0 0 42px rgba(96, 165, 250, 0.40)',
      }
    : {
        boxShadow: 'inset 0 0 0 2.5px rgba(125, 211, 252, 0.92), inset 0 0 54px rgba(56, 189, 248, 0.48)',
      }

  return (
    <div
      className="pointer-events-none fixed inset-0 overflow-hidden"
      aria-hidden="true"
      style={{
        opacity: isThinking ? 0.78 : 1,
        transition: reducedMotion ? 'none' : `opacity 280ms ${EASE_OUT_CURVE}`,
      }}
    >
      <style>{`
        @keyframes pi-ego-rim-breathe {
          0%, 100% { opacity: 0.45; }
          50% { opacity: 1; }
        }
        @keyframes pi-ego-dots-breathe {
          0%, 100% { opacity: 0.28; }
          50% { opacity: 0.68; }
        }
        @keyframes pi-ego-light-sweep {
          0% { transform: translate3d(-120%, -18%, 0) rotate(-18deg); opacity: 0; }
          18% { opacity: 0.92; }
          82% { opacity: 0.62; }
          100% { transform: translate3d(135%, 18%, 0) rotate(-18deg); opacity: 0; }
        }
        @keyframes pi-ego-rim-flash {
          0% { opacity: 0; }
          24% { opacity: 0.9; }
          100% { opacity: 0; }
        }
        @keyframes pi-ego-dot-ripple {
          0% { transform: translate3d(-50%, -50%, 0) scale(0.22); opacity: 0; }
          18% { opacity: 0.85; }
          100% { transform: translate3d(-50%, -50%, 0) scale(1.65); opacity: 0; }
        }
      `}</style>

      {/* 1. 外框蓝光（Task Border Glow） */}
      <div className="pointer-events-none fixed inset-0" style={baseRimStyle} />
      {!reducedMotion ? (
        <div
          className="pointer-events-none fixed inset-0"
          style={{
            ...breatheRimStyle,
            animation: 'pi-ego-rim-breathe 3.6s ease-in-out infinite',
            animationPlayState,
            willChange: 'opacity',
          }}
        />
      ) : null}

      {/* 2. 底部静态暗角（Static Vignette / Bottom Gradient Scrim） */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 h-36" style={vignetteStyle} />

      {/* 3. 边缘点阵微场（Ambient Edge Dot Field，挖空中央阅读区） */}
      {!reducedMotion ? (
        <div
          className="pointer-events-none fixed inset-0"
          style={{
            backgroundImage: `radial-gradient(circle, ${dotColor} 1px, transparent 1.15px)`,
            backgroundSize: '14px 14px',
            maskImage: edgeMask,
            WebkitMaskImage: edgeMask,
            animation: 'pi-ego-dots-breathe 4.4s ease-in-out infinite',
            animationPlayState,
            willChange: 'opacity',
          }}
        />
      ) : null}

      {/* 4. 点阵涟漪（Dot-Matrix Ripples） */}
      {!reducedMotion
        ? ripples.map((item) => (
            <div
              key={item.key}
              className="pointer-events-none fixed left-0 top-0"
              style={{
                left: item.x,
                top: item.y,
                width: item.size,
                height: item.size,
                backgroundImage: `radial-gradient(circle, ${rippleDotColor} 1.35px, transparent 1.45px)`,
                backgroundSize: '12px 12px',
                maskImage: rippleMask,
                WebkitMaskImage: rippleMask,
                animation: `pi-ego-dot-ripple 680ms ${EASE_OUT_CURVE} forwards`,
                willChange: 'transform, opacity',
              }}
            />
          ))
        : null}

      {/* 5. 接管瞬间单次扫光（One-Shot Light Sweep） */}
      {!reducedMotion && sweepKey !== null ? (
        <>
          <div
            key={`sweep-${sweepKey}`}
            className="pointer-events-none fixed -inset-y-1/2 left-0 w-1/2"
            style={{
              ...sweepBandStyle,
              animation: `pi-ego-light-sweep 820ms ${EASE_OUT_CURVE} forwards`,
              willChange: 'transform, opacity',
            }}
          />
          <div
            key={`flash-${sweepKey}`}
            className="pointer-events-none fixed inset-0"
            style={{
              ...rimFlashStyle,
              animation: `pi-ego-rim-flash 660ms ${EASE_OUT_CURVE} forwards`,
              willChange: 'opacity',
            }}
          />
        </>
      ) : null}
    </div>
  )
}
