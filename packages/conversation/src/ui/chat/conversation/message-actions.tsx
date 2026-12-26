import { Check, Copy, Ellipsis, GitFork, Undo2 } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@pi-meme/ui/components/ui/dropdown-menu'
import { cn } from '@pi-meme/ui/lib/utils'

const desktopActionClassName =
  'inline-flex h-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-secondary/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:cursor-not-allowed aria-disabled:opacity-40'
const mobileActionClassName =
  'inline-flex size-9 items-center justify-center rounded-xl transition-colors active:bg-secondary active:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40'

export function MessageActions({
  mobile = false,
  onCopy,
  onUndo,
  onFork,
  onCopyError,
  canCopy = true,
  canUndo = true,
  canFork = true,
  unavailableReason = '当前会话暂时无法执行此操作',
}: {
  mobile?: boolean
  onCopy: () => Promise<void>
  onUndo?: () => void
  onFork?: () => void
  onCopyError?: (message: string) => void
  canCopy?: boolean
  canUndo?: boolean
  canFork?: boolean
  unavailableReason?: string
}) {
  const [copied, setCopied] = useState(false)
  const unavailableId = useId()
  const undoTooltipId = useId()
  const forkUnavailable = Boolean(onFork && !canFork)
  const mobileUnavailable = Boolean((onUndo && !canUndo) || forkUnavailable)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(setCopied, 2000, false)
    return () => clearTimeout(timer)
  }, [copied])

  async function copy() {
    if (!canCopy) return
    try {
      await onCopy()
      setCopied(true)
    } catch {
      setCopied(false)
      onCopyError?.('复制失败，请重试')
    }
  }

  const copyButton = (
    <button
      type="button"
      disabled={!canCopy}
      onClick={() => void copy()}
      aria-label={copied ? '已复制' : '复制消息'}
      className={mobile ? mobileActionClassName : cn(desktopActionClassName, 'w-7')}
    >
      {copied ? <Check className={cn('size-4', mobile && 'text-primary')} /> : <Copy className="size-4" />}
    </button>
  )

  if (mobile) {
    return (
      <div className="flex items-center gap-0.5 text-muted-foreground/80">
        {copyButton}
        {(onFork || onUndo) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label="更多消息操作" className={mobileActionClassName}>
                <Ellipsis className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              side="top"
              align="start"
              sideOffset={6}
              aria-describedby={mobileUnavailable ? unavailableId : undefined}
              className="w-44 rounded-xl p-1"
            >
              {onUndo && (
                <DropdownMenuItem
                  disabled={!canUndo}
                  onSelect={onUndo}
                  className="min-h-[40px] gap-2.5 rounded-lg text-sm"
                >
                  <Undo2 className="size-4" />
                  <span>撤销到此处</span>
                </DropdownMenuItem>
              )}
              {onFork && (
                <DropdownMenuItem
                  disabled={!canFork}
                  onSelect={onFork}
                  className="min-h-[40px] gap-2.5 rounded-lg text-sm"
                >
                  <GitFork className="size-4" />
                  <span>从此处分叉</span>
                </DropdownMenuItem>
              )}
              {mobileUnavailable && (
                <p id={unavailableId} className="px-2.5 py-1.5 text-xs text-muted-foreground">
                  {unavailableReason}
                </p>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    )
  }

  return (
    <div className="flex min-w-0 items-center gap-1 text-muted-foreground/70">
      {copyButton}
      {onUndo && (
        <span className="relative inline-flex">
          <button
            type="button"
            aria-label="撤销到此处"
            aria-disabled={!canUndo || undefined}
            aria-describedby={undoTooltipId}
            onClick={canUndo ? onUndo : undefined}
            className={cn('peer', desktopActionClassName, 'w-7')}
          >
            <Undo2 className="size-4" />
          </button>
          <span
            id={undoTooltipId}
            role="tooltip"
            className={cn(
              'pointer-events-none absolute bottom-full z-30 mb-1.5 px-2.5 py-1 text-[11px] font-medium shadow-md',
              'bg-foreground text-background',
              'opacity-0 scale-95 transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none [[data-reduced-motion="true"]_&]:transition-none',
              'peer-hover:opacity-100 peer-hover:scale-100 peer-focus-visible:opacity-100 peer-focus-visible:scale-100',
              canUndo
                ? 'left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full leading-none'
                : 'right-0 max-w-56 rounded-lg text-center leading-snug whitespace-normal',
            )}
          >
            {canUndo ? '撤销到此处' : unavailableReason}
          </span>
        </span>
      )}
      {onFork && (
        <button
          type="button"
          aria-label="从这段回复分叉新建会话"
          aria-disabled={!canFork || undefined}
          aria-describedby={canFork ? undefined : unavailableId}
          onClick={canFork ? onFork : undefined}
          className={cn(desktopActionClassName, 'w-7')}
        >
          <GitFork className="size-4" />
        </button>
      )}
      {forkUnavailable && (
        <span
          id={unavailableId}
          aria-hidden="true"
          className="min-w-0 text-xs text-muted-foreground select-none [overflow-wrap:anywhere]"
        >
          {unavailableReason}
        </span>
      )}
    </div>
  )
}
