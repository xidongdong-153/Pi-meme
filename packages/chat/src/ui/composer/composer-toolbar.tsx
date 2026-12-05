import { useRef, useState, type ReactNode } from 'react'
import { ArrowUp, Check, CornerDownLeft, LoaderCircle, Play, Plus, RotateCcw, Square, X } from 'lucide-react'
import type { TaskMode } from '@pi-meme/contracts/plan'
import type { PiState } from '@pi-meme/contracts/pi'
import { Popover, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { cn } from '@pi-meme/ui/lib/utils'

export type ComposerToolbarProps = {
  mobile?: boolean
  renderMobilePlusMenu?: (actions: { onAddFiles: () => void; close: (onClosed?: () => void) => void }) => ReactNode
  goalControl?: ReactNode
  compact?: boolean
  mode?: TaskMode
  onMode?: (mode: TaskMode) => void
  paused?: boolean
  stopped?: boolean
  queuePaused?: boolean
  stopping?: boolean
  editingQueue?: boolean
  resumeLabel?: string
  onResume?: () => void
  recovery?: PiState['recovery']
  recovering?: boolean
  onRecover?: () => void
  running: boolean
  disabled: boolean
  sendDisabled?: boolean
  draft: string
  hasAttachments: boolean
  queueMode: 'steering' | 'followUp'
  onQueueMode: (mode: 'steering' | 'followUp') => void
  steeringMode?: PiState['steeringMode']
  followUpMode?: PiState['followUpMode']
  onSteeringMode: (mode: PiState['steeringMode']) => void
  onFollowUpMode: (mode: PiState['followUpMode']) => void
  onStop: () => void
  onAddFiles?: () => void
  model: ReactNode
  access: ReactNode
  contextUsage: ReactNode
  editing: boolean
}

export function ComposerToolbar({
  mobile = false,
  renderMobilePlusMenu,
  goalControl,
  compact,
  mode,
  onMode,
  running,
  paused,
  stopped,
  queuePaused,
  stopping,
  editingQueue,
  onResume,
  resumeLabel,
  recovery,
  recovering,
  onRecover,
  disabled,
  sendDisabled,
  draft,
  hasAttachments,
  onStop,
  onAddFiles,
  model,
  access,
  contextUsage,
  editing,
}: ComposerToolbarProps) {
  const [plusMenuOpen, setPlusMenuOpen] = useState(false)
  const afterPlusMenuClose = useRef<(() => void) | undefined>(undefined)
  const hasInput = Boolean(draft.trim()) || hasAttachments
  const canSend = !disabled && hasInput
  const canRecover = !hasInput && !editing && !editingQueue && !running && !paused && Boolean(recovery && onRecover)
  const showRecovering = recovering && !hasInput && !editing && !editingQueue
  const buttonDisabled =
    disabled ||
    sendDisabled ||
    recovering ||
    stopping ||
    (editingQueue ? !canSend : !canSend && !running && !paused && !canRecover)
  const submitsInput = canSend || editingQueue
  const queuesInput = canSend && !editing && !stopped && (running || paused || queuePaused)
  const action = stopping
    ? { label: '正在停止当前任务', icon: <LoaderCircle className="size-4 animate-spin" /> }
    : showRecovering
      ? { label: '正在恢复当前任务', icon: <LoaderCircle className="size-4 animate-spin" /> }
      : canRecover
        ? { label: '恢复当前任务', text: '恢复', icon: <RotateCcw className="size-4" /> }
        : editingQueue
          ? { label: '保存排队消息', text: '保存', icon: <Check className="size-4" /> }
          : queuesInput
            ? { label: '排队发送消息', text: '排队', icon: <CornerDownLeft className="size-4" /> }
            : !canSend && paused
              ? {
                  label: resumeLabel ?? '继续当前任务',
                  text: resumeLabel ?? '继续',
                  icon: <Play className="size-3.5 fill-current" />,
                }
              : !canSend && running
                ? { label: '停止当前任务', icon: <Square className="size-3.5 fill-current" /> }
                : {
                    label: canSend && editing ? '重发消息' : '发送消息',
                    text: canSend && editing ? '重发' : undefined,
                    icon: <ArrowUp className="size-4 stroke-[2.5]" />,
                  }
  const plan =
    mode === 'plan' && onMode ? (
      <button
        type="button"
        aria-label="关闭计划模式"
        disabled={disabled}
        onClick={() => onMode('default')}
        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-secondary px-2 text-xs text-foreground transition-colors hover:bg-secondary/70 cursor-pointer select-none disabled:cursor-not-allowed disabled:opacity-40"
      >
        计划
        <X className="size-3 text-muted-foreground" aria-hidden="true" />
      </button>
    ) : null

  return (
    <div className={cn('composer-toolbar mt-2 flex items-center justify-between pt-1 gap-2', !mobile && 'flex-wrap')}>
      <div className="composer-leading flex min-w-0 flex-wrap items-center gap-1.5">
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
            className={cn(
              'inline-flex shrink-0 items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition-colors cursor-pointer select-none',
              mobile ? 'size-9 rounded-full text-foreground/90 active:bg-secondary' : 'size-7 rounded-lg',
              compact && !mobile && 'rounded-full text-foreground',
              disabled && 'cursor-not-allowed',
            )}
          >
            <Plus className={mobile ? 'size-5' : 'size-4'} aria-hidden="true" />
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
        className={cn('composer-controls ml-auto flex min-w-0 items-center justify-end gap-1.5', !mobile && 'shrink-0')}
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
        {running && hasInput && !editingQueue && (
          <button
            type="button"
            disabled={disabled || stopping}
            onClick={onStop}
            aria-label={stopping ? '正在停止当前任务' : '停止当前任务'}
            className={cn(
              'inline-flex shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-40',
              mobile ? 'size-9' : 'size-8',
            )}
          >
            {stopping ? <LoaderCircle className="size-4 animate-spin" /> : <Square className="size-3.5 fill-current" />}
          </button>
        )}
        <button
          type={submitsInput ? 'submit' : 'button'}
          disabled={buttonDisabled}
          onClick={canRecover ? onRecover : submitsInput ? undefined : paused ? onResume : running ? onStop : undefined}
          aria-label={action.label}
          aria-keyshortcuts={!mobile && submitsInput && !buttonDisabled ? 'Enter' : undefined}
          className={cn(
            'inline-flex shrink-0 items-center justify-center gap-1 rounded-full bg-[#2f6bca] text-white transition-all shadow-xs cursor-pointer hover:bg-[#3675d8] active:scale-95',
            mobile ? 'h-9 min-w-9' : compact ? 'h-7 min-w-7' : 'h-8 min-w-8',
            action.text && 'whitespace-nowrap px-2 text-xs font-medium',
            buttonDisabled && 'opacity-40 cursor-not-allowed hover:bg-[#2f6bca] active:scale-100',
          )}
        >
          {action.icon}
          {action.text}
        </button>
      </div>
    </div>
  )
}
