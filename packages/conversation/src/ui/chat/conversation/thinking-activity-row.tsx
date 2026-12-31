import * as React from 'react'
import type { ActivityItem } from '../model/types'
import { cn } from '@pi-meme/ui/lib/utils'
import { ChevronDown, Sparkles } from 'lucide-react'
import { getThinkingLabel } from '../model/thinking-labels'
import { ActivityDuration } from './activity-duration'
import { DisclosureDetails, RetainedDisclosure } from './retained-disclosure'
import { deferOffscreenLayout } from './offscreen-layout'

export function ThinkingActivityRow({
  item,
  open,
  onToggle,
  isPaused = false,
  isLive = false,
}: {
  item: Extract<ActivityItem, { type: 'thinking' }>
  open: boolean
  onToggle: () => void
  isPaused?: boolean
  isLive?: boolean
}) {
  const isRunning = isLive && item.status === 'running'
  const isWorking = isRunning && !isPaused
  const labelKey = item.id || item.thinking
  const runningLabel = React.useMemo(() => getThinkingLabel(labelKey), [labelKey])
  const label = isRunning ? runningLabel : '思考过程'
  const detailsId = React.useId()

  return (
    <div ref={isRunning ? undefined : deferOffscreenLayout} className="conversation-event min-w-0 select-none">
      <button
        type="button"
        aria-label="思考过程"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={onToggle}
        className={cn(
          'conversation-activity-toggle group/thinking-toggle flex min-h-6 w-fit max-w-full min-w-0 items-center gap-2 rounded pr-1 text-left cursor-pointer transition-colors',
          'text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        )}
      >
        <span aria-hidden="true" className="inline-flex size-[1.4em] shrink-0 items-center justify-center">
          <Sparkles
            className={cn(
              'size-[1.15em] transition-colors',
              isWorking
                ? 'text-primary animate-[thought-pulse_1.6s_ease-in-out_infinite] motion-reduce:animate-none'
                : 'text-muted-foreground group-hover/thinking-toggle:text-foreground',
            )}
          />
        </span>
        <span className={cn('min-w-0 truncate', isWorking && 'thought-shimmer')}>{label}</span>
        {(item.durationMs !== undefined || (isRunning && item.startedAt !== undefined)) && (
          <ActivityDuration
            startedAt={item.startedAt}
            durationMs={item.durationMs}
            isRunning={isRunning}
            isPaused={isPaused}
            label="思考用时"
          />
        )}
        <span
          aria-hidden="true"
          className={cn(
            'inline-flex size-[1.4em] shrink-0 items-center justify-center text-xs text-muted-foreground/60 transition-[color,rotate] duration-200 ease-out motion-reduce:transition-none group-hover/thinking-toggle:text-foreground group-focus-visible/thinking-toggle:text-foreground',
            !open && '-rotate-90',
          )}
        >
          <ChevronDown className="size-3.5" />
        </span>
      </button>

      <RetainedDisclosure
        open={open}
        id={detailsId}
        aria-hidden={!open}
        inert={!open}
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-[240ms] ease-out motion-reduce:transition-none',
          open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
        )}
      >
        <DisclosureDetails>
          {() => (
            <div className="max-h-[min(20rem,50vh)] overflow-auto overscroll-contain">
              <div className="mt-1 pb-1 select-text">
                <div className="py-0.5">
                  <pre className="pi-content whitespace-pre-wrap text-xs leading-[var(--conversation-line-height,1.72)] text-muted-foreground/75">
                    {item.thinking.trimEnd() || '正在梳理思路…'}
                  </pre>
                </div>
              </div>
            </div>
          )}
        </DisclosureDetails>
      </RetainedDisclosure>
    </div>
  )
}
