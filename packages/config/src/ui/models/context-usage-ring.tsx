import { useId, useState } from 'react'
import type { PiSessionStats } from '@pi-meme/contracts/pi'
import type { ContextRequest } from '@pi-meme/contracts/context-window'
import { Popover, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { describeCapacityUsage } from '@pi-meme/ui/lib/utils'
import { formatTokenCount } from './thinking-config'
import { GenerationMetrics, type GenerationMetricsSource } from './generation-metrics'
import { metricLabels } from './metric-labels'

const colors = {
  system: 'light-dark(#7c3aed, #c4b5fd)',
  tools: 'light-dark(#0284c7, #7dd3fc)',
  skills: 'var(--color-muted)',
  memory: 'light-dark(#b45309, #fcd34d)',
  files: 'var(--color-success)',
  results: 'light-dark(#c2410c, #fdba74)',
  chat: 'var(--color-accent)',
}
const labels = {
  system: '系统提示',
  tools: '工具',
  skills: '技能',
  memory: '记忆',
  files: '文件',
  results: '工具结果',
  chat: '对话',
}

const exactTokenCount = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 }).format
const circle = { cx: 9, cy: 9, r: 6.8, pathLength: 100 }

export function getContextUsageDisplay(stats: PiSessionStats | null | undefined, context?: ContextRequest) {
  const usage = stats?.contextUsage
  const request = !usage?.compactionId || context?.compactionId === usage.compactionId ? context : undefined
  const prompt = request?.prompt
  const tokens =
    prompt?.tokens ??
    (request
      ? request.usage
        ? request.usage.input + request.usage.cacheRead + request.usage.cacheWrite
        : undefined
      : usage?.tokens)
  if (typeof tokens !== 'number' || !Number.isFinite(tokens) || tokens <= 0) {
    return undefined
  }
  const window = prompt?.window ?? (request ? undefined : usage?.contextWindow)
  const counted = prompt ? prompt.counted === true : Boolean(request?.usage)
  return { tokens, counted, parts: prompt?.parts, ...describeCapacityUsage(tokens, window, !counted) }
}

export function ContextUsageRing({
  stats,
  generationMetrics,
  context,
  onOpenContext,
}: {
  stats?: PiSessionStats | null
  generationMetrics?: GenerationMetricsSource
  context?: ContextRequest
  onOpenContext?: () => void
}) {
  const [open, setOpen] = useState(false)
  const maskId = useId()
  const usage = getContextUsageDisplay(stats, context)
  if (!usage) {
    return null
  }
  const { tokens, capacity, counted, fill, estimateAtLimit, label } = usage
  const parts = usage.parts?.filter((part) => part.tokens > 0) ?? []
  const usedLabel = `${counted ? '' : capacity ? '~' : '估算 '}${exactTokenCount(tokens)}`
  const tokenLabel = capacity ? `${usedLabel} / ${exactTokenCount(capacity)}` : usedLabel
  const description = `上下文窗口占用，${label}，${tokenLabel} Token`
  const arc = `${Math.min(1, fill ?? 0) * 100} 100`

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={description}
          title={description}
          className="relative inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-secondary/60"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 18 18"
            fill="none"
            strokeWidth="2.2"
            className="-rotate-90"
            aria-hidden="true"
          >
            <circle
              {...circle}
              stroke="currentColor"
              strokeDasharray={estimateAtLimit ? '6 4' : undefined}
              className={estimateAtLimit ? 'text-muted-foreground' : 'text-muted-foreground/35'}
            />
            {fill !== undefined && !estimateAtLimit && (
              <>
                {!counted && (
                  <mask id={maskId}>
                    <circle {...circle} stroke="white" strokeWidth="4" strokeDasharray={arc} />
                  </mask>
                )}
                <circle
                  {...circle}
                  stroke="currentColor"
                  strokeDasharray={counted ? arc : '6 4'}
                  mask={counted ? undefined : `url(#${maskId})`}
                  className={fill > 0.85 ? 'text-destructive' : fill > 0.65 ? 'text-amber-500' : 'text-primary/70'}
                />
              </>
            )}
          </svg>
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="上下文与生成指标"
        side="top"
        align="end"
        sideOffset={8}
        collisionPadding={12}
        className="flex max-h-[var(--radix-popover-content-available-height)] max-w-[calc(100vw-2rem)] flex-col gap-2 overflow-y-auto overscroll-contain p-3 select-none"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs">
          <div>
            <span className="text-muted-foreground">{metricLabels.context} </span>
            <span className="font-semibold">{label}</span>
          </div>
          <div className="text-muted-foreground/80 font-mono text-[0.6875rem]">{tokenLabel}</div>
        </div>
        {parts.length > 0 && (
          <>
            <div className="text-xs text-muted-foreground">分项估算</div>
            <div className="flex h-1 w-full overflow-hidden rounded-full bg-secondary">
              {parts.map((part) => (
                <div
                  key={part.kind}
                  className="h-full"
                  style={{
                    background: colors[part.kind],
                    width: `${(part.tokens / Math.max(tokens, capacity ?? 0)) * 100}%`,
                  }}
                />
              ))}
            </div>
            <div className="flex flex-col gap-1 pt-1 text-xs">
              {parts.map((part) => (
                <div key={part.kind} className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="size-2 shrink-0 rounded-[2px]" style={{ background: colors[part.kind] }} />
                    {labels[part.kind]}
                  </div>
                  <span className="font-mono text-[0.6875rem] text-muted-foreground">
                    {formatTokenCount(part.tokens)}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
        {onOpenContext && (
          <button
            type="button"
            className="w-full rounded-md px-2 py-2 text-left text-xs hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => {
              setOpen(false)
              onOpenContext()
            }}
          >
            查看上下文窗口
          </button>
        )}
        {generationMetrics && <GenerationMetrics source={generationMetrics} />}
      </PopoverContent>
    </Popover>
  )
}
