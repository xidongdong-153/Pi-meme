import { useRef, useState, type ReactNode } from 'react'
import { ArrowUp, Check, ListEnd, LoaderCircle, Play, Plus, RotateCcw, Square } from 'lucide-react'
import type { TaskControl } from './task-control'
import { Popover, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { useDelayedFlag } from '@pi-meme/ui/lib/use-delayed-flag'
import { cn } from '@pi-meme/ui/lib/utils'

export type ComposerToolbarProps = {
  mobile?: boolean
  renderMobilePlusMenu?: (actions: { onAddFiles: () => void; close: (onClosed?: () => void) => void }) => ReactNode
  compact?: boolean
  taskControl?: TaskControl
  submission: 'send' | 'queue' | 'save'
  disabled: boolean
  canSubmit: boolean
  canVisuallySubmit?: boolean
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
  compact,
}: Pick<ComposerToolbarProps, 'taskControl' | 'disabled' | 'mobile' | 'compact'>) {
  const isBlocked = disabled || Boolean(taskControl?.pending)
  const showBlocked = useDelayedFlag(isBlocked)
  if (!taskControl) return null
  const action = taskActions[taskControl.action]
  const label = taskControl.pending ? action.pending : action.label
  const Icon = taskControl.pending ? LoaderCircle : action.icon
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={isBlocked}
      onClick={taskControl.run}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full bg-secondary text-foreground transition-colors hover:bg-foreground/15 active:scale-95',
        showBlocked && 'cursor-not-allowed opacity-45',
        mobile ? 'size-9' : compact ? 'size-6' : 'size-7',
      )}
    >
      <Icon
        aria-hidden="true"
        className={
          taskControl.pending
            ? cn('animate-spin', mobile ? 'size-4' : compact ? 'size-3' : 'size-3.5')
            : taskControl.action === 'recover'
              ? mobile
                ? 'size-4'
                : compact
                  ? 'size-3'
                  : 'size-3.5'
              : compact && !mobile
                ? 'size-3 fill-current'
                : 'size-3.5 fill-current'
        }
      />
    </button>
  )
}

export function ComposerToolbar({
  mobile = false,
  renderMobilePlusMenu,
  compact,
  taskControl,
  submission,
  disabled,
  canSubmit,
  canVisuallySubmit,
  onAddFiles,
  model,
  access,
  contextUsage,
}: ComposerToolbarProps) {
  const [plusMenuOpen, setPlusMenuOpen] = useState(false)
  const afterPlusMenuClose = useRef<(() => void) | undefined>(undefined)
  const showDisabled = useDelayedFlag(disabled)
  const visualCanSubmit = canVisuallySubmit ?? canSubmit
  const { label, icon: SubmitIcon } = submissions[submission]

  const replaceSubmitWithTask = Boolean(taskControl) && !visualCanSubmit
  return (
    <div
      className={cn(
        'composer-toolbar flex items-center justify-between',
        mobile
          ? 'mt-3 gap-4'
          : compact
            ? 'mt-0 min-h-7 gap-1 font-sans tracking-normal'
            : 'mt-1 min-h-7 flex-wrap gap-2 font-sans tracking-normal @max-[360px]:gap-1',
      )}
    >
      <div className="composer-leading flex min-w-0 flex-wrap items-center gap-1">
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
                  showDisabled && 'cursor-not-allowed opacity-45',
                )}
              >
                <Plus className={cn('size-5 transition-transform duration-150', plusMenuOpen && 'rotate-45')} />
              </button>
            </PopoverTrigger>
            <PopoverContent
              side="top"
              align="start"
              sideOffset={6}
              collisionPadding={14}
              onCloseAutoFocus={(event) => {
                const onClosed = afterPlusMenuClose.current
                afterPlusMenuClose.current = undefined
                if (!onClosed) return
                event.preventDefault()
                onClosed()
              }}
              className="w-[min(calc(100vw-28px),320px)] max-h-[min(60dvh,420px)] overflow-y-auto overscroll-contain rounded-xl border-border/80 bg-popover p-1 shadow-lg"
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
              'inline-flex shrink-0 items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition-colors select-none',
              mobile ? 'size-9 rounded-full text-foreground/90 active:bg-secondary' : 'size-6 rounded-md',
              compact && !mobile && 'rounded-full text-foreground',
              showDisabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer',
            )}
          >
            <Plus className={mobile ? 'size-5' : 'size-3.5'} aria-hidden="true" />
          </button>
        )}
        {!mobile && !compact && <div className="composer-model flex min-w-0 max-w-[220px] items-center">{model}</div>}
      </div>
      <div
        className={cn('composer-controls ml-auto flex min-w-0 items-center justify-end gap-1', !mobile && 'shrink-0')}
      >
        {!mobile && contextUsage ? <div className="composer-context">{contextUsage}</div> : null}
        {(mobile || compact) && (
          <div
            className={cn(
              'composer-model flex min-w-0 items-center',
              mobile ? 'max-w-[min(56vw,210px)]' : 'max-w-[220px]',
            )}
          >
            {model}
          </div>
        )}
        {!mobile && access}
        {replaceSubmitWithTask ? (
          <ComposerTaskButton taskControl={taskControl} disabled={disabled} mobile={mobile} compact={compact} />
        ) : (
          <>
            <ComposerTaskButton taskControl={taskControl} disabled={disabled} mobile={mobile} compact={compact} />
            <button
              type="submit"
              disabled={!canSubmit}
              aria-label={label}
              title={label}
              aria-keyshortcuts={!mobile && canSubmit ? 'Enter' : undefined}
              className={cn(
                'inline-flex shrink-0 items-center justify-center rounded-full transition-[color,background-color,border-color,opacity,transform] shadow-xs active:scale-95',
                visualCanSubmit ? 'cursor-pointer' : 'cursor-not-allowed',
                mobile
                  ? cn('size-9 bg-[#2f6bca] text-white hover:bg-[#3675d8]', !visualCanSubmit && 'opacity-40')
                  : cn(
                      compact ? 'size-6' : 'size-7',
                      visualCanSubmit
                        ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                        : 'bg-foreground/10 text-muted-foreground shadow-none',
                    ),
              )}
            >
              <SubmitIcon
                aria-hidden="true"
                className={mobile ? 'size-4 stroke-[2.5]' : cn(compact ? 'size-3' : 'size-3.5', 'stroke-[2.5]')}
              />
            </button>
          </>
        )}
      </div>
    </div>
  )
}
