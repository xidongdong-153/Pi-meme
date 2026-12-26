import { useId, useState } from 'react'
import { ChevronDown, FileDiff, Undo2 } from 'lucide-react'
import type { TurnChangeSummary } from '@pi-meme/contracts/turn-changes'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { cn } from '@pi-meme/ui/lib/utils'

export function ChangeCounts({ insertions, deletions }: Pick<TurnChangeSummary, 'insertions' | 'deletions'>) {
  return (
    <span className="inline-flex shrink-0 gap-1.5 font-mono tabular-nums">
      <span className="text-emerald-600 dark:text-emerald-400">+{insertions}</span>
      <span className="text-rose-600 dark:text-rose-400">−{deletions}</span>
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

function ChangeFiles({
  changes,
  compact = false,
  expanded = true,
  onView,
}: {
  changes: TurnChangeSummary
  compact?: boolean
  expanded?: boolean
  onView: (entryId: string, path?: string) => void
}) {
  return (
    <ul className={cn('min-w-0', compact ? 'py-0.5' : 'py-1')}>
      {(expanded ? changes.files : changes.files.slice(0, 3)).map((file) => (
        <li key={file.path}>
          <button
            type="button"
            onClick={() => onView(changes.entryId, file.path)}
            aria-label={compact ? `${file.path} +${file.insertions} −${file.deletions}` : undefined}
            className={cn(
              'flex w-full min-w-0 items-center text-left text-xs hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              compact ? 'min-h-6 gap-2 px-2.5 py-1' : 'gap-3 px-3 py-2',
            )}
          >
            {compact ? (
              <ChangePath path={file.path} />
            ) : (
              <span className="min-w-0 flex-1 font-mono text-muted-foreground [overflow-wrap:anywhere]">
                {file.path}
              </span>
            )}
            <ChangeCounts {...file} />
          </button>
        </li>
      ))}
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
            className="inline-flex items-center gap-2 rounded-full border border-border/70 bg-secondary/80 px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>{changes.files.length} 个文件已更改</span>
            <ChangeCounts {...changes} />
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="center"
          aria-label="本轮文件变更"
          className="max-h-[min(18rem,var(--radix-popover-content-available-height))] w-96 max-w-[calc(100vw-2rem)] overflow-y-auto p-1"
        >
          <ChangeFiles
            changes={changes}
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
  const [expanded, setExpanded] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const [error, setError] = useState('')
  const undoUnavailableId = useId()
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
      className="@container my-2 w-full overflow-hidden rounded-lg border border-border/60 bg-card/50 text-xs [--text-xs:max(var(--text-small),calc(var(--text-ui)_-_1px))]"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1 pr-0.5 pl-2.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <FileDiff aria-hidden="true" className="hidden size-3.5 text-muted-foreground @md:block" />
          <span className="whitespace-nowrap font-medium">
            {changes.undone ? '已撤销' : <span className="@max-xs:sr-only">已编辑</span>} {changes.files.length} 个文件
          </span>
          <ChangeCounts {...changes} />
        </div>
        <div className="ml-auto flex items-center gap-1">
          {!changes.undone && (
            <Button
              size="xs"
              variant="ghost"
              title={undoLabel}
              aria-disabled={undoDisabled || undefined}
              aria-describedby={undoUnavailable ? undoUnavailableId : undefined}
              className="gap-1 text-muted-foreground aria-disabled:cursor-not-allowed aria-disabled:opacity-50 @max-md:size-7 @max-md:p-0 [&_svg]:size-3.5"
              onClick={() => void undo()}
            >
              <Undo2 />
              <span className="@max-md:sr-only">{undoLabel}</span>
            </Button>
          )}
          <Button
            size="xs"
            variant="ghost"
            title="查看变更"
            className="@max-sm:size-7 @max-sm:p-0"
            onClick={() => onView(changes.entryId)}
          >
            <FileDiff className="@sm:hidden" />
            <span className="@max-sm:sr-only">查看变更</span>
          </Button>
        </div>
      </div>
      {undoUnavailable && (
        <p id={undoUnavailableId} className="px-2.5 pb-2 text-muted-foreground [overflow-wrap:anywhere]">
          {undoUnavailable}
        </p>
      )}
      {error && (
        <p role="alert" className="px-2.5 pb-2 text-destructive [overflow-wrap:anywhere]">
          {error}
        </p>
      )}
      <div className="border-t border-border/50">
        <ChangeFiles changes={changes} compact expanded={expanded} onView={onView} />
      </div>
      {changes.files.length > 3 && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="flex min-h-7 w-full items-center gap-1 px-2.5 py-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {expanded ? '收起文件列表' : `再显示 ${changes.files.length - 3} 个文件`}
          <ChevronDown
            className={`size-3.5 transition-[rotate] duration-200 ease-out motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`}
          />
        </button>
      )}
    </section>
  )
}
