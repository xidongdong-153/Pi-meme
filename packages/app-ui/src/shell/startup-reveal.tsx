import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/** 四段顺序淡入总时长（最晚阶段 340ms + 320ms = 660ms，留 40ms 余量）。 */
export const STARTUP_REVEAL_TOTAL_MS = 700

/** 兜底宽限时长：对齐 Alma frRevealBootGrace，避免主界面永久保持透明。 */
export const STARTUP_REVEAL_GRACE_MS = 4000

export type StartupRevealPhase = 'hidden' | 'revealing' | 'done'

export function isReducedMotionActive() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false
  const preference = document.documentElement.dataset.reducedMotion
  if (preference === 'true') return true
  if (preference === 'false') return false
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * 一次性冷启动四段仪式感淡入控制器：sidebar → buttons → content → input。
 * 生命周期内只触发一次，切会话、切菜单或刷新局部不会重播。
 */
export function useStartupReveal(ready: boolean, enabled = true): StartupRevealPhase {
  const [phase, setPhase] = useState<StartupRevealPhase>(() => {
    if (!enabled || isReducedMotionActive()) return 'done'
    return 'hidden'
  })
  const startedRef = useRef(phase !== 'hidden')
  const doneRef = useRef(phase === 'done')

  useLayoutEffect(() => {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    if (phase === 'done') delete root.dataset.startupReveal
    else root.dataset.startupReveal = phase
    return () => {
      delete root.dataset.startupReveal
    }
  }, [phase])

  useEffect(() => {
    if (!enabled || doneRef.current || typeof window === 'undefined') return
    const media = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
    const finishIfReduced = () => {
      if (!isReducedMotionActive()) return
      doneRef.current = true
      startedRef.current = true
      setPhase('done')
    }
    finishIfReduced()
    media?.addEventListener('change', finishIfReduced)
    const observer = new MutationObserver(finishIfReduced)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduced-motion'] })
    return () => {
      media?.removeEventListener('change', finishIfReduced)
      observer.disconnect()
    }
  }, [enabled])

  useEffect(() => {
    if (!enabled || doneRef.current || startedRef.current || phase !== 'hidden') return
    if (ready) {
      let cancelled = false
      const frame = requestAnimationFrame(() => {
        if (cancelled || doneRef.current || startedRef.current) return
        if (isReducedMotionActive()) {
          doneRef.current = true
          startedRef.current = true
          setPhase('done')
          return
        }
        startedRef.current = true
        setPhase('revealing')
      })
      return () => {
        cancelled = true
        cancelAnimationFrame(frame)
      }
    }
    const graceTimer = window.setTimeout(() => {
      if (doneRef.current || startedRef.current) return
      if (isReducedMotionActive()) {
        doneRef.current = true
        startedRef.current = true
        setPhase('done')
        return
      }
      startedRef.current = true
      setPhase('revealing')
    }, STARTUP_REVEAL_GRACE_MS)
    return () => window.clearTimeout(graceTimer)
  }, [enabled, phase, ready])

  useEffect(() => {
    if (phase !== 'revealing' || doneRef.current) return
    const doneTimer = window.setTimeout(() => {
      doneRef.current = true
      setPhase('done')
    }, STARTUP_REVEAL_TOTAL_MS)
    return () => window.clearTimeout(doneTimer)
  }, [phase])

  return phase
}
