import { useEffect, useState, type RefObject } from 'react'
import type { Goal, GoalEdit } from '@pi-meme/contracts/goal'
import { Popover, PopoverAnchor, PopoverContent } from '@pi-meme/ui/components/ui/popover'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Textarea } from '@pi-meme/ui/components/ui/textarea'
import { cn } from '@pi-meme/ui/lib/utils'

const labels: Record<Goal['status'], string> = {
  active: '执行中',
  paused: '已暂停',
  blocked: '受阻',
  usage_limited: '用量受限',
  complete: '已完成',
}

function GoalTime({ elapsedMs, running }: { elapsedMs: number; running: boolean }) {
  const [started] = useState(Date.now)
  const [now, setNow] = useState(started)
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [running])
  const value = elapsedMs + (running ? Math.max(0, now - started) : 0)
  return <>{value < 60000 ? `${Math.floor(value / 1000)} 秒` : `${Math.floor(value / 60000)} 分钟`}</>
}

export type GoalPopoverAnchor = {
  getBoundingClientRect: () => DOMRect
}

export type GoalPopoverProps = {
  goal: Goal
  open: boolean
  onOpenChange: (open: boolean) => void
  anchorRef: RefObject<GoalPopoverAnchor>
  editing: boolean
  running: boolean
  mobile?: boolean
  onAction: (action: 'pause' | 'resume' | 'edit' | 'clear') => Promise<void>
  onSave: (input: GoalEdit) => Promise<void>
  onError: (message: string) => void
}

export function GoalPopover({
  goal,
  open,
  onOpenChange,
  anchorRef,
  editing,
  running,
  mobile = false,
  onAction,
  onSave,
  onError,
}: GoalPopoverProps) {
  const [pending, setPending] = useState<string>()
  const apply = async (name: string, action: () => Promise<void>) => {
    if (pending) return
    setPending(name)
    try {
      await action()
    } catch (cause) {
      onError(String(cause))
    } finally {
      setPending(undefined)
    }
  }
  const edit = () =>
    apply('edit', async () => {
      await onAction('edit')
    })

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverAnchor virtualRef={anchorRef} />
      <PopoverContent
        side="top"
        align="start"
        collisionPadding={12}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        className="w-80 max-w-[calc(100vw-2rem)] space-y-2 rounded-xl p-2"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[length:var(--text-chrome-base)] font-medium">目标 · {labels[goal.status]}</span>
        </div>
        {editing ? (
          <GoalEditor
            key={`${goal.goalId}:${goal.revision}`}
            goal={goal}
            disabled={!!pending || running}
            mobile={mobile}
            onSave={(input) => apply('save', () => onSave(input))}
          />
        ) : (
          <p className="max-h-60 overflow-auto whitespace-pre-wrap break-words text-[length:var(--text-chrome-sm)]">
            {goal.objective}
          </p>
        )}
        <p className="text-[length:var(--text-chrome-xs)] text-muted-foreground tabular-nums">
          已用 {goal.tokensUsed.toLocaleString()} Token · 累计执行{' '}
          <GoalTime
            key={`${goal.goalId}:${goal.elapsedMs}:${running}`}
            elapsedMs={goal.elapsedMs}
            running={running && goal.status === 'active'}
          />
          {goal.usageIncomplete ? ' · 用量统计不完整' : ''}
        </p>
        {goal.progress ? (
          <p className="whitespace-pre-wrap break-words text-[length:var(--text-chrome-xs)]">
            最近进展：{goal.progress}
          </p>
        ) : null}
        {goal.reason ? (
          <p role="status" className="break-words text-[length:var(--text-chrome-xs)] text-muted-foreground">
            {goal.reason}
          </p>
        ) : null}
        {goal.evidence.length ? (
          <ul className="max-h-40 list-disc space-y-1 overflow-auto pl-4 text-[length:var(--text-chrome-xs)]">
            {goal.evidence.map((evidence, index) => (
              <li key={index}>{evidence}</li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {goal.status === 'active' ? (
            <Button
              size="sm"
              variant="outline"
              className={cn(mobile && 'min-h-9')}
              disabled={!!pending}
              onClick={() => void apply('pause', () => onAction('pause'))}
            >
              暂停
            </Button>
          ) : goal.status !== 'complete' ? (
            <Button
              size="sm"
              className={cn(mobile && 'min-h-9')}
              disabled={!!pending || running || editing}
              onClick={() => void apply('resume', () => onAction('resume'))}
            >
              恢复
            </Button>
          ) : null}
          {goal.status !== 'complete' && !editing ? (
            <Button
              size="sm"
              variant="outline"
              className={cn(mobile && 'min-h-9')}
              disabled={!!pending}
              onClick={() => void edit()}
            >
              编辑
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            className={cn(mobile && 'min-h-9')}
            disabled={!!pending}
            onClick={() => void apply('clear', () => onAction('clear'))}
          >
            清除目标
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function GoalEditor({
  goal,
  disabled,
  mobile,
  onSave,
}: {
  goal: Goal
  disabled: boolean
  mobile: boolean
  onSave: (input: GoalEdit) => Promise<void>
}) {
  const [objective, setObjective] = useState(goal.objective)
  return (
    <>
      <Textarea
        aria-label="目标正文"
        value={objective}
        onChange={(event) => setObjective(event.target.value)}
        className={cn('max-h-72 min-h-28', mobile && 'text-base')}
      />
      <Button
        className={cn(mobile && 'min-h-9')}
        disabled={disabled}
        onClick={() =>
          void onSave({
            goalId: goal.goalId,
            revision: goal.revision,
            objective,
          })
        }
      >
        保存目标
      </Button>
    </>
  )
}
