import { useEffect, useRef } from 'react'
import type { FindRulerPositions } from './file-search-engine'

export type FindOverviewRulerProps = {
  positions?: FindRulerPositions
  visible: boolean
}

/**
 * Lightweight scrollbar-adjacent tick overlay showing match distribution across the file.
 * Aggregates matches into 2px vertical pixel buckets so even 9,999+ matches draw in <1ms.
 */
export function FindOverviewRuler({ positions, visible }: FindOverviewRulerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const draw = () => {
      const rect = canvas.getBoundingClientRect()
      const width = Math.max(1, Math.round(rect.width))
      const height = Math.max(1, Math.round(rect.height))
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1

      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr)
        canvas.height = Math.round(height * dpr)
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, width, height)

      if (!visible || !positions || positions.ratios.length === 0) return

      const padY = 4
      const usableHeight = Math.max(1, height - padY * 2)
      const bucketSize = 2
      const bucketCount = Math.ceil(usableHeight / bucketSize) + 1
      const occupied = new Uint8Array(bucketCount)

      const { ratios, activeRatio } = positions
      for (let i = 0; i < ratios.length; i += 1) {
        const ratio = Math.max(0, Math.min(1, ratios[i]!))
        const bucket = Math.floor((ratio * usableHeight) / bucketSize)
        if (bucket >= 0 && bucket < bucketCount) {
          occupied[bucket] = 1
        }
      }

      ctx.fillStyle = 'rgba(234, 179, 8, 0.58)'
      for (let b = 0; b < bucketCount; b += 1) {
        if (!occupied[b]) continue
        const y = padY + b * bucketSize
        ctx.fillRect(1, y, Math.max(2, width - 2), 2)
      }

      if (activeRatio >= 0 && activeRatio <= 1) {
        const activeY = padY + Math.round(activeRatio * usableHeight)
        ctx.fillStyle = 'rgba(245, 158, 11, 0.98)'
        ctx.fillRect(0, Math.max(1, activeY - 1), width, 3)
      }
    }

    draw()

    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [positions, visible])

  if (!visible || !positions || positions.ratios.length === 0) return null

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 right-0 z-[12] h-full w-1.5"
    />
  )
}
