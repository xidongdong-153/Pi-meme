import { useRef, useState, type ReactNode } from 'react'
import { ArrowUp, Check, Lightbulb, ListEnd, LoaderCircle, Play, Plus, RotateCcw, Square, X } from 'lucide-react'
import type { TaskMode } from '@pi-meme/contracts/plan'
import type { TaskControl } from './task-control'
import { Popover, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { cn } from '@pi-meme/ui/lib/utils'

export type ComposerToolbarProps = {
  mobile?: boolean
  renderMobilePlusMenu?: (actions: { onAddFiles: () => void; close: (onClosed?: () => void) => void }) => ReactNode
  goalControl?: ReactNode
  compact?: boolean
  mode?: TaskMode
  onMode?: (mode: TaskMode) => void
  taskControl?: TaskControl
  submission: 'send' | 'queue' | 'save'
  disabled: boolean
  canSubmit: boolean
  onAddFiles?: () => void
  model: ReactNode
  access: ReactNode
  contextUsage: ReactNode
}

const taskActions = {
  stop: { label: '停止当前任务', pending: '正在停止当前任务', icon: Square },
  resume: { label: '继续当前任务', pending: '正在继续当前任务', icon: Play },
  continue: { label: '继续当前任务', pending: '正在继续当前任务', icon: Play },
  resumeGoal: { label: '继续目标', pending: '正在继续目标', icon: Play },
  recover: { label: '恢复当前任务', pending: '正在恢复当前任务', icon: RotateCcw },
}
const submissions = {
  send: { label: '发送消息', icon: ArrowUp },
  queue: { label: '排队发送消息', icon: ListEnd },
  save: { label: '保存排队消息', icon: Check },
}

export function ComposerTaskButton({
  taskControl,
  disabled,
  mobile,
}: Pick<ComposerToolbarProps, 'taskControl' | 'disabled' | 'mobile' | 'compact'>) {
  if (!taskControl) return null
  const action = taskActions[taskControl.action]
  const label = taskControl.pending ? action.pending : action.label
  const Icon = taskControl.pending ? LoaderCircle : action.icon
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled || taskControl.pending}
      onClick={taskControl.run}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full bg-secondary text-foreground transition-colors hover:bg-foreground/15 active:scale-95 disabled:cursor-not-allowed disabled:opacity-45',
        mobile ? 'size-9' : 'size-7',
      )}
    >
      <Icon
        aria-hidden="true"
        className={
          taskControl.pending
            ? cn('animate-spin', mobile ? 'size-4' : 'size-3.5')
            : taskControl.action === 'recover'
              ? mobile
                ? 'size-4'
                : 'size-3.5'
              : 'size-3.5 fill-current'
        }
      />
    </button>
  )
}

export function ComposerToolbar({
  mobile = false,
  renderMobilePlusMenu,
  goalControl,
  compact,
  mode,
  onMode,
  taskControl,
  submission,
  disabled,
  canSubmit,
  onAddFiles,
  model,
  access,
  contextUsage,
}: ComposerToolbarProps) {
  const [plusMenuOpen, setPlusMenuOpen] = useState(false)
  const afterPlusMenuClose = useRef<(() => void) | undefined>(undefined)
  const { label, icon: SubmitIcon } = submissions[submission]
  const plan =
    mode === 'plan' && onMode ? (
      <button
        type="button"
        aria-label="关闭计划模式"
        title="关闭计划模式"
        disabled={disabled}
        onClick={() => onMode('default')}
        className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-secondary/70 px-1.5 text-xs text-foreground transition-colors hover:bg-secondary cursor-pointer select-none disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Lightbulb className="size-3.5" aria-hidden="true" />
        <X className="size-3 text-muted-foreground" aria-hidden="true" />
      </button>
    ) : null

  return (
    <div
      className={cn(
        'composer-toolbar flex items-center justify-between',
        mobile ? 'mt-2 gap-2 pt-1' : 'mt-1.5 flex-wrap gap-1.5 font-sans tracking-normal @max-[360px]:gap-1',
      )}
    >
      <div
        className={cn('composer-leading flex min-w-0 flex-wrap items-center gap-1.5', !mobile && '@max-[360px]:gap-1')}
      >
        {mobile && renderMobilePlusMenu ? (
          <Popover open={plusMenuOpen} onOpenChange={setPlusMenuOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                disabled={disabled}
                aria-label="更多操作与附件"
                aria-expanded={plusMenuOpen}
                className={cn(
                  'inline-flex size-9 shrink-0 items-center justify-center rounded-full text-foreground/90 transition-colors active:bg-secondary cursor-pointer select-none',
                  plusMenuOpen && 'bg-secondary text-foreground',
                  disabled && 'cursor-not-allowed opacity-45',
                )}
              >
                <Plus className={cn('size-5 transition-transform duration-150', plusMenuOpen && 'rotate-45')} />
              </button>
            </PopoverTrigger>
            <PopoverContent
              side="top"
              align="start"
              sideOffset={10}
              collisionPadding={14}
              onCloseAutoFocus={(event) => {
                const onClosed = afterPlusMenuClose.current
                afterPlusMenuClose.current = undefined
                if (!onClosed) return
                event.preventDefault()
                onClosed()
              }}
              className="w-[min(calc(100vw-28px),320px)] max-h-[min(60dvh,420px)] overflow-y-auto overscroll-contain rounded-2xl border-border/80 bg-popover p-1.5 shadow-xl"
            >
              {renderMobilePlusMenu({
                onAddFiles: () => {
                  setPlusMenuOpen(false)
                  onAddFiles?.()
                },
                close: (onClosed) => {
                  afterPlusMenuClose.current = onClosed
                  setPlusMenuOpen(false)
                },
              })}
            </PopoverContent>
          </Popover>
        ) : (
          <button
            type="button"
            disabled={disabled}
            onClick={onAddFiles}
            aria-label="添加附件"
            title="添加附件"
            className={cn(
              'inline-flex shrink-0 items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition-colors cursor-pointer select-none',
              mobile ? 'size-9 rounded-full text-foreground/90 active:bg-secondary' : 'size-6 rounded-md',
              compact && !mobile && 'rounded-full text-foreground',
              disabled && 'cursor-not-allowed',
            )}
          >
            <Plus className={mobile ? 'size-5' : 'size-3.5'} aria-hidden="true" />
          </button>
        )}
        {!mobile && !compact && access}
        {!mobile && goalControl}
        {!mobile && !compact && plan && (
          <>
            <span aria-hidden="true" className="mx-0.5 h-3 w-px shrink-0 bg-border" />
            {plan}
          </>
        )}
      </div>
      <div
        className={cn(
          'composer-controls ml-auto flex min-w-0 items-center justify-end gap-1.5',
          !mobile && 'shrink-0 @max-[360px]:gap-1',
        )}
      >
        {!mobile && contextUsage ? <div className="composer-context">{contextUsage}</div> : null}
        <div
          className={cn(
            'composer-model flex min-w-0 items-center',
            mobile ? 'max-w-[min(56vw,210px)]' : 'max-w-[220px]',
          )}
        >
          {model}
        </div>
        {!mobile && compact && access}
        {!mobile && compact && plan}
        <ComposerTaskButton taskControl={taskControl} disabled={disabled} mobile={mobile} compact={compact} />
        <button
          type="submit"
          disabled={!canSubmit}
          aria-label={label}
          title={label}
          aria-keyshortcuts={!mobile && canSubmit ? 'Enter' : undefined}
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-full transition-all shadow-xs cursor-pointer active:scale-95 disabled:cursor-not-allowed',
            mobile
              ? 'size-9 bg-[#2f6bca] text-white hover:bg-[#3675d8] disabled:opacity-40'
              : 'size-7 bg-primary text-primary-foreground hover:bg-primary/90 disabled:bg-foreground/10 disabled:text-muted-foreground disabled:opacity-100 disabled:shadow-none',
          )}
        >
          <SubmitIcon aria-hidden="true" className={mobile ? 'size-4 stroke-[2.5]' : 'size-3.5 stroke-[2.5]'} />
        </button>
      </div>
    </div>
  )
}
