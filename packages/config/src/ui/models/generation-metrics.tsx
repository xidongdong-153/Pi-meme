import { useEffect, useState, useSyncExternalStore } from 'react'
import type { PiGenerationMetrics } from '@pi-meme/contracts/pi'
import { metricLabels } from './metric-labels'

export type GenerationMetricsSource = {
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => (PiGenerationMetrics & { receivedAt: number }) | undefined
}

const phaseLabels: Record<PiGenerationMetrics['phase'], string> = {
  waiting: '等待响应',
  generating: '正在生成',
  tools: '工具执行中',
  complete: '已结束',
  aborted: '已中断',
}

export function formatMetricDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0.0s'

  if (ms < 60_000) {
    const sec = (ms / 1000).toFixed(1)
    if (sec === '60.0') return '1m 00s'
    return `${sec}s`
  }

  const totalSeconds = Math.floor(ms / 1000)
  const seconds = totalSeconds % 60
  const totalMinutes = Math.floor(totalSeconds / 60)
  const minutes = totalMinutes % 60
  const hours = Math.floor(totalMinutes / 60)

  const pad = (n: number) => n.toString().padStart(2, '0')

  if (hours === 0) {
    return `${minutes}m ${pad(seconds)}s`
  }

  return `${hours}h ${pad(minutes)}m ${pad(seconds)}s`
}

export function GenerationMetrics({ source }: { source: GenerationMetricsSource }) {
  const metrics = useSyncExternalStore(source.subscribe, source.getSnapshot)
  const [now, setNow] = useState(() => performance.now())
  const running = metrics?.running ?? false
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(performance.now()), 250)
    return () => clearInterval(timer)
  }, [running])

  const delta = metrics && running ? Math.max(0, now - metrics.receivedAt) : 0
  const elapsedMs = (metrics?.elapsedMs ?? 0) + delta
  const generationMs = (metrics?.generationMs ?? 0) + (metrics?.generationActive ? delta : 0)
  const tps =
    metrics && metrics.outputTokens > 0 && generationMs > 0 ? (metrics.outputTokens * 1000) / generationMs : undefined
  const approximate = metrics?.estimated ? '≈ ' : ''

  return (
    <section aria-label="模型生成指标" className="flex flex-col gap-1 border-t border-[var(--surface-hairline)] pt-2">
      <div className="flex items-center justify-between text-[length:var(--text-chrome-xs)] text-muted-foreground">
        <span>{running ? '本次生成' : '上次生成'}</span>
        <span>{metrics ? phaseLabels[metrics.phase] : '暂无记录'}</span>
      </div>
      <div className="flex items-baseline gap-2 tabular-nums">
        <span className="text-[length:var(--text-chrome-xs)] text-muted-foreground">{metricLabels.tps}</span>
        <span className="text-[length:var(--text-chrome-base)] font-medium leading-none text-foreground tabular-nums">
          {tps === undefined ? '—' : `${approximate}${tps.toFixed(1)}`}
        </span>
        <span className="text-[length:var(--text-chrome-xs)] text-muted-foreground">tok/s</span>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[length:var(--text-chrome-xs)] tabular-nums">
        <div className="flex items-center justify-between gap-1">
          <dt className="whitespace-nowrap text-muted-foreground">{metricLabels.ttft}</dt>
          <dd className="text-foreground shrink-0 whitespace-nowrap">
            {metrics?.ttftMs === undefined ? '—' : formatMetricDuration(metrics.ttftMs)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-1">
          <dt className="whitespace-nowrap text-muted-foreground">{metricLabels.elapsed}</dt>
          <dd className="text-foreground shrink-0 whitespace-nowrap">
            {metrics ? formatMetricDuration(elapsedMs) : '—'}
          </dd>
        </div>
      </dl>
    </section>
  )
}
