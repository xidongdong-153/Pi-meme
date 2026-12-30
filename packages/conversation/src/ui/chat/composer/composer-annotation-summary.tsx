import { useState } from 'react'
import {
  annotationEmptyComment,
  annotationSourceLabel,
  annotationTargetLabel,
  type BrowserAnnotation,
} from '@pi-meme/contracts/browser-annotations'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { MessageSquare, Pencil, Trash2, X } from 'lucide-react'

export function ComposerAnnotationSummary({
  annotations,
  disabled,
  onRemove,
  onChange,
}: {
  annotations: Array<{ id: string; value: BrowserAnnotation }>
  disabled?: boolean
  onRemove: (id: string) => void
  onChange?: (id: string, comment: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [comment, setComment] = useState('')
  return (
    <Popover open={open && annotations.length > 0} onOpenChange={setOpen}>
      {annotations.length > 0 ? (
        <div className="group mb-2 inline-flex h-7 w-fit max-w-full self-start items-center rounded-lg border border-border bg-secondary/50 text-xs">
          <PopoverTrigger asChild>
            <button
              type="button"
              className="flex h-full min-w-0 cursor-pointer items-center gap-1 px-3"
              aria-label={`查看 ${annotations.length} 条批注`}
            >
              <MessageSquare className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="whitespace-nowrap tabular-nums">{annotations.length} 条批注</span>
            </button>
          </PopoverTrigger>
          <Button
            size="icon-sm"
            variant="ghost"
            className="mr-1 size-6 rounded-full opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
            aria-label={`移除全部 ${annotations.length} 条浏览器批注`}
            disabled={disabled}
            onClick={() => {
              setOpen(false)
              for (const item of annotations) onRemove(item.id)
            }}
          >
            <X className="size-3" />
          </Button>
        </div>
      ) : null}
      <PopoverContent
        side="top"
        align="start"
        className="max-h-80 w-72 max-w-[calc(100vw-32px)] overflow-y-auto rounded-xl p-1"
      >
        <div className="divide-y divide-border/70">
          {annotations.map(({ id, value }, index) => (
            <div key={id} className="min-w-0 px-2 py-2">
              <div className="flex min-w-0 items-center gap-2">
                {value.image ? (
                  <img
                    src={`data:${value.image.mimeType};base64,${value.image.data}`}
                    alt="批注截图"
                    className="size-7 shrink-0 rounded-md object-cover"
                  />
                ) : (
                  <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-background">
                    <MessageSquare className="size-3.5" />
                  </div>
                )}
                <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-primary/15 px-1 text-[10px] font-medium tabular-nums text-primary">
                  {index + 1}
                </span>
                <span className="truncate whitespace-nowrap rounded-md border border-border px-1 py-0.5 font-mono text-[length:var(--text-chrome-xs)] text-muted-foreground">
                  {annotationTargetLabel(value)}
                </span>
                <span className="min-w-0 flex-1" />
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="size-6 shrink-0"
                  aria-label={`编辑第 ${index + 1} 条批注`}
                  disabled={disabled || !onChange}
                  onClick={() => {
                    setEditing(id)
                    setComment(value.comment)
                  }}
                >
                  <Pencil className="size-3.5" />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="size-6 shrink-0"
                  aria-label={`删除第 ${index + 1} 条批注`}
                  disabled={disabled}
                  onClick={() => {
                    if (annotations.length === 1) setOpen(false)
                    onRemove(id)
                  }}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
              <p className="mt-1 truncate whitespace-nowrap text-[length:var(--text-chrome-xs)] text-muted-foreground">
                {annotationSourceLabel(value)}
              </p>
              {editing === id ? (
                <div className="mt-2 flex flex-col gap-2">
                  <textarea
                    aria-label="编辑批注说明"
                    className="min-h-14 w-full resize-none rounded-md border border-border bg-background p-2 text-[length:var(--text-chrome-sm)] outline-none"
                    value={comment}
                    maxLength={16000}
                    placeholder="补充说明（选填）…"
                    onChange={(event) => setComment(event.target.value)}
                    onKeyDown={(event) => {
                      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) {
                        event.preventDefault()
                        onChange?.(id, comment)
                        setEditing(null)
                      }
                    }}
                  />
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                      取消
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        onChange?.(id, comment)
                        setEditing(null)
                      }}
                    >
                      保存
                    </Button>
                  </div>
                </div>
              ) : (
                <p
                  title={value.comment.trim() || annotationEmptyComment(value)}
                  className={`mt-1 truncate whitespace-nowrap text-[length:var(--text-chrome-sm)] ${value.comment.trim() ? 'text-foreground' : 'text-muted-foreground'}`}
                >
                  {value.comment.trim() || annotationEmptyComment(value)}
                </p>
              )}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
