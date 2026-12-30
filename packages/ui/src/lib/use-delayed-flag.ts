import { useEffect, useState } from 'react'

/**
 * 延迟将瞬态布尔标记变为 true，用于防止短于 delayMs 的状态切换引发视觉闪烁。
 * active 变为 false 时立即清除定时器并恢复为 false。
 */
export function useDelayedFlag(active: boolean, delayMs = 600): boolean {
  const [delayed, setDelayed] = useState(false)

  useEffect(() => {
    if (!active) {
      setDelayed(false)
      return
    }
    const timer = window.setTimeout(setDelayed, delayMs, true)
    return () => window.clearTimeout(timer)
  }, [active, delayMs])

  return active && delayed
}
