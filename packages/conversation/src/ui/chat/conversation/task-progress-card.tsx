import { memo, useEffect, useId, useState } from 'react'
import { ChevronDown, CircleAlert, CircleCheck, CircleDashed } from 'lucide-react'
import type { TaskProgressView, TaskStep, TaskStepStatus } from '@pi-meme/contracts/task-progress'
import { cn } from '@pi-meme/ui/lib/utils'
import { RetainedDisclosure } from './retained-disclosure'

const AUTO_COLLAPSE_DELAY_MS = 550

const statusLabels: Record<TaskStepStatus, string> = {
  pending: '待开始',
  in_progress: '进行中',
  completed: '已完成',
  skipped: '已跳过',
  failed: '失败',
  blocked: '受阻',
}

function ProgressRing({ completed, total, done }: { completed: number; total: number; done: boolean }) {
  const size = 15
  const strokeWidth = 1.75
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const ratio = total > 0 ? Math.min(1, Math.max(0, completed / total)) : 0
  const dashOffset = circumference * (1 - ratio)

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      className="size-[15px] shrink-0 -rotate-90"
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        strokeWidth={strokeWidth}
        className="stroke-border/80"
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        className={cn(
          'transition-[stroke-dashoffset,stroke] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
          done && total > 0 ? 'stroke-[var(--color-success)]' : 'stroke-foreground/65',
        )}
      />
    </svg>
  )
}

function InProgressDots({ activeWorking }: { activeWorking: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      className={cn('mt-0.5 size-4 shrink-0', activeWorking ? 'text-foreground' : 'text-muted-foreground/75')}
    >
      <circle
        cx="5.25"
        cy="5.25"
        r="1.5"
        fill="currentColor"
        className={activeWorking ? 'task-progress-dot task-progress-dot-1' : 'opacity-85'}
      />
      <circle
        cx="10.75"
        cy="5.25"
        r="1.5"
        fill="currentColor"
        className={activeWorking ? 'task-progress-dot task-progress-dot-2' : 'opacity-55'}
      />
      <circle
        cx="10.75"
        cy="10.75"
        r="1.5"
        fill="currentColor"
        className={activeWorking ? 'task-progress-dot task-progress-dot-3' : 'opacity-35'}
      />
      <circle
        cx="5.25"
        cy="10.75"
        r="1.5"
        fill="currentColor"
        className={activeWorking ? 'task-progress-dot task-progress-dot-4' : 'opacity-55'}
      />
    </svg>
  )
}

function StepIndicator({ step, activeWorking }: { step: TaskStep; activeWorking: boolean }) {
  if (step.status === 'completed') {
    return <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground/75" />
  }

  if (step.status === 'in_progress') {
    return <InProgressDots activeWorking={activeWorking} />
  }

  if (step.status === 'skipped') {
    return <CircleDashed aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground/55" />
  }

  if (step.status === 'failed' || step.status === 'blocked') {
    return <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
  }

  return (
    <span aria-hidden="true" className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center">
      <span className="size-3.5 rounded-full border-[1.5px] border-muted-foreground/45" />
    </span>
  )
}

function TaskProgressCardContent({
  progress,
  className,
  onToggle,
}: {
  progress: TaskProgressView
  className?: string
  onToggle?: () => void
}) {
  const listId = useId()
  const { completed, effectiveTotal, failed, skipped, blocked, phase } = progress
  const done = phase === 'completed'
  const canRun = phase === 'running'

  const [disclosure, setDisclosure] = useState(() => ({
    done,
    open: !done,
    pendingCollapse: false,
  }))
  if (disclosure.done !== done) {
    setDisclosure({
      done,
      open: done ? disclosure.open : true,
      pendingCollapse: done && disclosure.open,
    })
  }

  useEffect(() => {
    if (!disclosure.pendingCollapse) return
    const timer = window.setTimeout(() => {
      setDisclosure((current) =>
        current.pendingCollapse ? { ...current, open: false, pendingCollapse: false } : current,
      )
    }, AUTO_COLLAPSE_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [disclosure.pendingCollapse])

  return (
    <section className={cn('w-full', className)} aria-label="任务进度">
      <button
        type="button"
        aria-expanded={disclosure.open}
        aria-controls={listId}
        className="inline-flex min-h-6 max-w-full cursor-pointer items-center gap-1 rounded-md py-0 text-left text-xs text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => {
          onToggle?.()
          setDisclosure({ done, open: !disclosure.open, pendingCollapse: false })
        }}
      >
        <ProgressRing completed={completed} total={effectiveTotal} done={done} />
        <span className="inline-flex flex-wrap items-center gap-x-1 tabular-nums" aria-live="polite">
          <span>
            {completed}/{effectiveTotal} 步
          </span>
          {failed > 0 && (
            <>
              <span aria-hidden="true" className="text-muted-foreground/60">
                ·
              </span>
              <span className="text-destructive">{failed} 失败</span>
            </>
          )}
          {blocked > 0 && (
            <>
              <span aria-hidden="true" className="text-muted-foreground/60">
                ·
              </span>
              <span className="text-destructive">{blocked} 受阻</span>
            </>
          )}
          {skipped > 0 && (
            <>
              <span aria-hidden="true" className="text-muted-foreground/60">
                ·
              </span>
              <span>{skipped} 已跳过</span>
            </>
          )}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'size-3.5 shrink-0 text-muted-foreground/70 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
            !disclosure.open && '-rotate-90',
          )}
        />
      </button>

      <RetainedDisclosure
        id={listId}
        open={disclosure.open}
        inert={!disclosure.open}
        aria-hidden={!disclosure.open}
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
          disclosure.open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <ul className="mt-1 flex flex-col gap-1 rounded-xl border border-border/70 bg-card/55 px-3 py-2 text-sm">
            {progress.steps.map((step) => {
              const active = step.status === 'in_progress'
              const idle = active && !canRun
              const activeWorking = active && canRun
              const isCompleted = step.status === 'completed'
              const isSkipped = step.status === 'skipped'
              const isError = step.status === 'failed' || step.status === 'blocked'
              return (
                <li key={step.id} className="flex items-start gap-2 py-0">
                  <StepIndicator step={step} activeWorking={activeWorking} />
                  <div className="min-w-0 flex-1 break-words">
                    <span className="sr-only">{idle ? '上次进行到' : statusLabels[step.status]}，</span>
                    <span
                      className={cn(
                        active && 'font-medium text-foreground',
                        isError && 'text-foreground',
                        isCompleted && 'text-muted-foreground',
                        isSkipped && 'text-muted-foreground/60 line-through',
                        step.status === 'pending' && 'text-foreground/85',
                      )}
                    >
                      {step.title}
                    </span>
                    {step.reason && <p className="mt-1 text-xs text-destructive/85">{step.reason}</p>}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      </RetainedDisclosure>
    </section>
  )
}

export const TaskProgressCard = memo(TaskProgressCardContent)
