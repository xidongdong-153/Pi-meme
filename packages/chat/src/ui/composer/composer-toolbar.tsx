import { useState, type ReactNode } from 'react'
import {
  ArrowUp,
  CornerDownLeft,
  Feather,
  Lightbulb,
  LoaderCircle,
  Play,
  Plus,
  RotateCcw,
  Square,
  X,
} from 'lucide-react'
import type { TaskMode } from '@pi-meme/contracts/plan'
import type { PiState } from '@pi-meme/contracts/pi'
import { Popover, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { Tooltip, TooltipContent, TooltipHint, TooltipTrigger } from '@pi-meme/ui/components/ui/tooltip'
import { cn } from '@pi-meme/ui/lib/utils'

export type ComposerToolbarProps = {
  mobile?: boolean
  renderMobilePlusMenu?: (actions: { onAddFiles: () => void; close: () => void }) => ReactNode
  minimalMode?: { enabled: boolean; locked: boolean; toggle: () => void }
  goalControl?: ReactNode
  compact?: boolean
  mode?: TaskMode
  onMode?: (mode: TaskMode) => void
  paused?: boolean
  stopped?: boolean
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
  minimalMode,
  goalControl,
  compact,
  mode,
  onMode,
  running,
  paused,
  stopped,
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
  const plan =
    mode === 'plan' && onMode ? (
      <Tooltip delayDuration={300}>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label="关闭计划模式"
            disabled={disabled}
            onClick={() => onMode('default')}
            className="group inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-secondary p-1.5 @min-[500px]:px-2 text-xs text-foreground transition-colors hover:bg-secondary/70 cursor-pointer select-none disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Lightbulb className="size-4 group-hover:hidden group-focus-visible:hidden" />
            <span className="hidden size-4 items-center justify-center rounded-full bg-muted-foreground/20 group-hover:flex group-focus-visible:flex">
              <X className="size-3" />
            </span>
            <span className="hidden @min-[500px]:inline">计划</span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="top">关闭计划模式</TooltipContent>
      </Tooltip>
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
              className="w-[min(calc(100vw-28px),320px)] max-h-[min(60dvh,420px)] overflow-y-auto overscroll-contain rounded-2xl border-border/80 bg-popover p-1.5 shadow-xl"
            >
              {renderMobilePlusMenu({
                onAddFiles: () => {
                  setPlusMenuOpen(false)
                  onAddFiles?.()
                },
                close: () => setPlusMenuOpen(false),
              })}
            </PopoverContent>
          </Popover>
        ) : (
          <Tooltip delayDuration={300}>
            <TooltipTrigger asChild>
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
                <Plus className={mobile ? 'size-5' : 'size-4'} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">添加图片或附件</TooltipContent>
          </Tooltip>
        )}
        {minimalMode && (
          <TooltipHint
            content={
              minimalMode.locked
                ? '会话模式已固定，可在新聊天中切换'
                : minimalMode.enabled
                  ? '关闭极简模式'
                  : '开启极简模式'
            }
          >
            <button
              type="button"
              aria-label="极简模式"
              aria-pressed={minimalMode.enabled}
              aria-disabled={minimalMode.locked || disabled}
              onClick={() => {
                if (!disabled && !minimalMode.locked) minimalMode.toggle()
              }}
              className={cn(
                'inline-flex shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-ring',
                mobile ? 'size-9' : 'size-7',
                minimalMode.enabled ? 'bg-primary/10 text-primary' : 'text-muted-foreground',
                minimalMode.locked || disabled ? 'cursor-default' : 'cursor-pointer hover:bg-secondary',
              )}
            >
              <Feather aria-hidden="true" className={cn('size-4', minimalMode.enabled && 'fill-primary/35')} />
            </button>
          </TooltipHint>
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
      <div className="composer-controls ml-auto flex min-w-0 shrink-0 items-center justify-end gap-1.5">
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
        <TooltipHint
          content={
            stopping
              ? undefined
              : canRecover || showRecovering
                ? '恢复当前任务'
                : editingQueue
                  ? '保存排队消息'
                  : canSend
                    ? mobile
                      ? '发送消息'
                      : '发送 (Enter)'
                    : paused
                      ? (resumeLabel ?? '继续当前任务')
                      : running
                        ? '停止当前任务'
                        : mobile
                          ? '发送消息'
                          : '发送 (Enter)'
          }
        >
          <button
            type={canSend || editingQueue ? 'submit' : 'button'}
            disabled={buttonDisabled}
            onClick={
              canRecover
                ? onRecover
                : !canSend && !editingQueue
                  ? paused
                    ? onResume
                    : running
                      ? onStop
                      : undefined
                  : undefined
            }
            aria-label={
              stopping
                ? '正在停止当前任务'
                : canRecover || showRecovering
                  ? '恢复当前任务'
                  : editingQueue
                    ? '保存排队消息'
                    : canSend
                      ? editing
                        ? '重新发送消息'
                        : running || (paused && !stopped)
                          ? '加入队列'
                          : '发送消息'
                      : paused
                        ? (resumeLabel ?? '继续当前任务')
                        : running
                          ? '停止当前任务'
                          : '发送消息'
            }

            className={cn(
              'inline-flex shrink-0 items-center justify-center rounded-full bg-[#2f6bca] text-white transition-all shadow-xs cursor-pointer hover:bg-[#3675d8] active:scale-95',
              mobile ? 'size-9' : 'size-8',
              compact && !mobile && 'size-7',
              buttonDisabled && 'opacity-40 cursor-not-allowed hover:bg-[#2f6bca] active:scale-100',
            )}
          >
            {stopping ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : showRecovering ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : canRecover ? (
              <RotateCcw className="size-4" />
            ) : !canSend && paused && !editingQueue ? (
              <Play className="size-3.5 fill-current" />
            ) : !canSend && running && !editingQueue ? (
              <Square className="size-3.5 fill-current" />
            ) : (running || (paused && !stopped)) && !editingQueue ? (
              <CornerDownLeft className="size-4" />
            ) : (
              <ArrowUp className="size-4 stroke-[2.5]" />
            )}
          </button>
        </TooltipHint>
      </div>
    </div>
  )
}
