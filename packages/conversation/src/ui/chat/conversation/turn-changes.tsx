import { useId, useState } from 'react'
import { ChevronDown, FileDiff, Undo2 } from 'lucide-react'
import type { TurnChangeSummary } from '@pi-meme/contracts/turn-changes'
import { FileIcon } from '@pi-meme/ui/components/file-icon'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { cn } from '@pi-meme/ui/lib/utils'
import { RetainedDisclosure } from './retained-disclosure'

export function ChangeCounts({ insertions, deletions }: Pick<TurnChangeSummary, 'insertions' | 'deletions'>) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 font-mono whitespace-nowrap tabular-nums">
      <span className="text-[var(--color-success)]">+{insertions}</span>
      <span className="text-destructive">−{deletions}</span>
    </span>
  )
}

const graphemes = new Intl.Segmenter()

export function ChangePath({ path }: { path: string }) {
  const middle = graphemes.segment(path).containing(Math.floor(path.length / 2))?.index ?? 0
  // 前段只取一行能放下的完整字符。后段从左侧省略，路径本身仍按原顺序显示。
  return (
    <span className="flex h-[1lh] min-w-0 flex-1 font-mono text-muted-foreground" title={path}>
      <span className="overflow-hidden break-all whitespace-break-spaces">{path.slice(0, middle)}</span>
      <span className="overflow-hidden text-ellipsis whitespace-pre" dir="rtl">
        <bdi dir="ltr">{path.slice(middle)}</bdi>
      </span>
    </span>
  )
}

function splitChangePath(path: string): { name: string; dir: string } {
  const normalized = path.length > 1 ? path.replace(/[\\/]+$/, '') : path
  const lastSlash = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'))
  if (lastSlash === -1) return { name: normalized || path, dir: '' }
  if (lastSlash === 0) {
    const name = normalized.slice(1)
    return name ? { name, dir: normalized.slice(0, 1) } : { name: normalized, dir: '' }
  }
  return { name: normalized.slice(lastSlash + 1) || normalized, dir: normalized.slice(0, lastSlash) }
}

function ChangeFiles({
  changes,
  compact = false,
  onView,
}: {
  changes: TurnChangeSummary
  compact?: boolean
  onView: (entryId: string, path?: string) => void
}) {
  return (
    <ul className={cn('min-w-0', !compact && 'max-h-72 overflow-y-auto overscroll-contain py-1')}>
      {changes.files.map((file) => {
        const { name, dir } = splitChangePath(file.path)
        return (
          <li key={file.path}>
            <button
              type="button"
              title={file.path}
              onClick={() => onView(changes.entryId, file.path)}
              aria-label={`${file.path} +${file.insertions} −${file.deletions}`}
              className={cn(
                'flex w-full min-w-0 cursor-pointer items-center justify-between text-left transition-colors duration-150 hover:bg-secondary/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                compact ? 'min-h-7 gap-2 rounded-lg px-2 py-1' : 'min-h-8 gap-3 px-4 py-1',
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <FileIcon path={name} className="size-3.5 shrink-0" />
                <span
                  className={cn(
                    'truncate text-chrome-sm font-medium',
                    changes.undone ? 'text-muted-foreground' : 'text-foreground',
                  )}
                >
                  {name}
                </span>
              </span>
              {dir && (
                <span
                  dir="rtl"
                  className="min-w-0 flex-1 overflow-hidden text-right font-mono text-chrome-xs text-ellipsis whitespace-nowrap text-muted-foreground"
                >
                  <bdi dir="ltr">{dir}</bdi>
                </span>
              )}
              <span className="inline-flex shrink-0 text-chrome-xs">
                <ChangeCounts insertions={file.insertions} deletions={file.deletions} />
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

export function LiveTurnChanges({
  changes,
  onView,
}: {
  changes: TurnChangeSummary
  onView: (entryId: string, path?: string) => void
}) {
  const [open, setOpen] = useState(false)
  if (!changes.files.length || changes.undone) return null
  return (
    <div className="flex justify-center pb-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`本轮 ${changes.files.length} 个文件已更改`}
            className="inline-flex min-h-7 cursor-pointer items-center gap-2 rounded-full border border-border/75 bg-card/85 px-3 py-1 text-chrome-sm text-muted-foreground transition-colors hover:border-border hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="font-medium tabular-nums">{changes.files.length} 个文件已更改</span>
            <span className="inline-flex text-chrome-xs">
              <ChangeCounts insertions={changes.insertions} deletions={changes.deletions} />
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="center"
          aria-label="本轮文件变更"
          className="max-h-[min(18rem,var(--radix-popover-content-available-height))] w-[28rem] max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain p-1"
        >
          <ChangeFiles
            changes={changes}
            compact
            onView={(entryId, path) => {
              setOpen(false)
              onView(entryId, path)
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}

export function TurnChangesCard({
  changes,
  onView,
  onUndo,
  disabled,
}: {
  changes: TurnChangeSummary
  onView: (entryId: string, path?: string) => void
  onUndo: (entryId: string) => Promise<void>
  disabled?: boolean
}) {
  const [expanded, setExpanded] = useState(true)
  const [undoing, setUndoing] = useState(false)
  const [error, setError] = useState('')
  const undoUnavailableId = useId()
  const listId = useId()
  if (!changes.files.length) return null
  const undoUnavailable = changes.undone ? undefined : changes.undoUnavailable
  const undoDisabled = Boolean(disabled || undoing || undoUnavailable)
  const undoLabel = undoing ? '正在撤销…' : '撤销'
  const undo = async () => {
    if (undoDisabled) return
    setUndoing(true)
    setError('')
    try {
      await onUndo(changes.entryId)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setUndoing(false)
    }
  }
  return (
    <section
      aria-label="本轮代码变更"
      className="@container mt-3 mb-2 w-full overflow-hidden rounded-xl border border-border/75 bg-card/60"
    >
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 px-4 py-2">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded((value) => !value)}
          className="group/toggle inline-flex min-w-0 cursor-pointer items-center gap-2 rounded-md text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="truncate text-chrome-sm font-medium text-foreground">
            {changes.undone ? '已撤销' : '已更改'} <span className="tabular-nums">{changes.files.length}</span> 个文件
          </span>
          <span className="inline-flex shrink-0 text-chrome-xs">
            <ChangeCounts insertions={changes.insertions} deletions={changes.deletions} />
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              'size-3 shrink-0 text-muted-foreground transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/toggle:text-foreground motion-reduce:transition-none',
              !expanded && '-rotate-90',
            )}
          />
        </button>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {!changes.undone && (
            <Button
              size="xs"
              variant="ghost"
              title={undoLabel}
              aria-disabled={undoDisabled || undefined}
              aria-describedby={undoUnavailable ? undoUnavailableId : undefined}
              className="rounded-md px-2 text-muted-foreground hover:text-foreground aria-disabled:cursor-not-allowed aria-disabled:opacity-50 @max-md:size-6 @max-md:p-0"
              onClick={() => void undo()}
            >
              <Undo2 />
              <span className="@max-md:sr-only">{undoLabel}</span>
            </Button>
          )}
          <Button
            size="xs"
            variant="outline"
            title="查看变更"
            className="rounded-md border-border/80 bg-background/50 px-2 text-foreground/90 shadow-none hover:bg-secondary hover:text-foreground @max-sm:size-6 @max-sm:p-0"
            onClick={() => onView(changes.entryId)}
          >
            <FileDiff />
            <span className="@max-sm:sr-only">查看变更</span>
          </Button>
        </div>
      </div>
      {undoUnavailable && (
        <p
          id={undoUnavailableId}
          className="border-t border-border/50 px-4 py-2 text-chrome-xs text-muted-foreground [overflow-wrap:anywhere]"
        >
          {undoUnavailable}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="border-t border-border/50 bg-destructive/5 px-4 py-2 text-chrome-xs text-destructive [overflow-wrap:anywhere]"
        >
          {error}
        </p>
      )}
      <RetainedDisclosure
        id={listId}
        open={expanded}
        inert={!expanded}
        aria-hidden={!expanded}
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
          expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="border-t border-border/60">
            <ChangeFiles changes={changes} onView={onView} />
          </div>
        </div>
      </RetainedDisclosure>
    </section>
  )
}
