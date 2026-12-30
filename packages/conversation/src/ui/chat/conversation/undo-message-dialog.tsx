import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Check, Loader2 } from 'lucide-react'
import type { PiMessage } from '@pi-meme/contracts/pi'
import type { UndoMessageOptions, UndoMessagePreview } from '@pi-meme/contracts/plan'
import { Button } from '@pi-meme/ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pi-meme/ui/components/ui/dialog'
import { cn } from '@pi-meme/ui/lib/utils'
import { ChangeCounts, ChangePath } from './turn-changes'

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

export function UndoMessageDialog({
  open,
  sessionKey,
  message,
  running = false,
  previewUndoMessage,
  onConfirm,
  onAfterConfirm,
  onOpenChange,
}: {
  open: boolean
  sessionKey: string
  message: Extract<PiMessage, { role: 'user' }> | null
  running?: boolean
  previewUndoMessage: (entryId: string) => Promise<UndoMessagePreview>
  onConfirm: (message: Extract<PiMessage, { role: 'user' }>, options: UndoMessageOptions) => Promise<void>
  onAfterConfirm?: () => void
  onOpenChange: (open: boolean) => void
}) {
  const entryId = message?.sourceEntry?.id ?? null
  const [preview, setPreview] = useState<UndoMessagePreview | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [revertFiles, setRevertFiles] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const requestIdRef = useRef(0)
  const confirmedRef = useRef(false)
  const contentRef = useRef<HTMLDivElement>(null)
  const unavailableId = useId()
  const checkboxId = useId()

  const loadPreview = useCallback(() => {
    if (!open || !entryId) return
    const id = ++requestIdRef.current
    setPreview(null)
    setPreviewError(null)
    setPreviewLoading(true)
    setSubmitError(null)
    setRevertFiles(true)
    void previewUndoMessage(entryId)
      .then((result) => {
        if (requestIdRef.current !== id) return
        setPreview(result)
        setRevertFiles(result.hasFileChanges ? result.canRevertFiles : true)
        setPreviewLoading(false)
      })
      .catch((error) => {
        if (requestIdRef.current !== id) return
        setPreviewError(errorMessage(error, '无法检查受影响的文件更改'))
        setPreviewLoading(false)
      })
  }, [entryId, open, previewUndoMessage])

  useEffect(() => {
    if (!open || !entryId) {
      requestIdRef.current += 1
      setPreview(null)
      setPreviewLoading(false)
      setPreviewError(null)
      setSubmitting(false)
      setSubmitError(null)
      setRevertFiles(true)
      return
    }
    confirmedRef.current = false
    loadPreview()
  }, [entryId, loadPreview, open, sessionKey])

  const revertUnavailable = Boolean(preview?.hasFileChanges && !preview.canRevertFiles)
  const effectiveRevertFiles = revertUnavailable ? false : revertFiles
  const canConfirm = Boolean(open && message && entryId && preview && !previewLoading && !previewError && !submitting)

  const handleConfirm = useCallback(async () => {
    if (!canConfirm || !message) return
    setSubmitting(true)
    setSubmitError(null)
    try {
      await onConfirm(message, { revertFiles: effectiveRevertFiles })
      confirmedRef.current = true
      onOpenChange(false)
    } catch (error) {
      setSubmitError(errorMessage(error, '撤销失败，请重试'))
    } finally {
      setSubmitting(false)
    }
  }, [canConfirm, effectiveRevertFiles, message, onConfirm, onOpenChange])

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen && submitting) return
      onOpenChange(nextOpen)
    },
    [onOpenChange, submitting],
  )

  return (
    <Dialog open={open && Boolean(message)} onOpenChange={handleOpenChange}>
      <DialogContent
        ref={contentRef}
        tabIndex={-1}
        className="max-w-md gap-4 p-6 focus:outline-none"
        closeButtonProps={{ disabled: submitting }}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          contentRef.current?.focus({ preventScroll: true })
        }}
        onEscapeKeyDown={(event) => {
          if (submitting) event.preventDefault()
        }}
        onPointerDownOutside={(event) => {
          if (submitting) event.preventDefault()
        }}
        onInteractOutside={(event) => {
          if (submitting) event.preventDefault()
        }}
        onCloseAutoFocus={(event) => {
          if (!confirmedRef.current) return
          event.preventDefault()
          confirmedRef.current = false
          requestAnimationFrame(() => onAfterConfirm?.())
        }}
        onKeyDown={(event) => {
          if (
            event.key !== 'Enter' ||
            event.shiftKey ||
            event.metaKey ||
            event.ctrlKey ||
            event.altKey ||
            event.nativeEvent.isComposing
          ) {
            return
          }
          const target = event.target instanceof HTMLElement ? event.target : null
          if (target?.closest('button, a, [data-undo-cancel="true"]')) return
          event.preventDefault()
          if (!canConfirm) return
          void handleConfirm()
        }}
      >
        <DialogHeader className="flex flex-col gap-1 text-left">
          <DialogTitle className="text-base font-semibold">确认撤销</DialogTitle>
          <DialogDescription className="sr-only">确认撤销此消息及后续对话，并决定是否回退文件更改</DialogDescription>
        </DialogHeader>

        <div className="flex min-h-24 min-w-0 flex-col gap-3">
          {previewLoading ? (
            <div
              className="ui-loading-delayed flex items-center gap-2 py-2 text-sm text-muted-foreground"
              role="status"
            >
              <Loader2 className="size-4 shrink-0 animate-spin" />
              <span>正在检查受影响的文件更改…</span>
            </div>
          ) : previewError ? (
            <div
              role="alert"
              className="flex items-start justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <span className="min-w-0 break-words leading-relaxed">{previewError}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 shrink-0 px-2 text-xs"
                onClick={loadPreview}
              >
                重试
              </Button>
            </div>
          ) : preview ? (
            <>
              {!preview.hasFileChanges ? (
                <p className="text-sm leading-relaxed text-muted-foreground">此撤销不会更改任何代码或文件。</p>
              ) : effectiveRevertFiles ? (
                <div className="flex min-w-0 flex-col gap-2">
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    将撤销此后对话，并回退以下 {preview.files.length} 个文件的更改：
                  </p>
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-border/70 bg-muted/25 divide-y divide-border/50">
                    {preview.files.map((file) => (
                      <div key={file.path} className="flex items-center gap-2 px-3 py-2 text-xs min-w-0">
                        <span
                          className={cn(
                            'w-3.5 shrink-0 text-center font-mono text-[11px] font-semibold',
                            file.status === 'A'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400',
                          )}
                          aria-label={file.status === 'A' ? '新增文件' : '修改文件'}
                        >
                          {file.status}
                        </span>
                        <ChangePath path={file.path} />
                        <ChangeCounts insertions={file.insertions} deletions={file.deletions} />
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-sm leading-relaxed text-muted-foreground">
                  仅撤销对话内容，保留工作区中的文件更改。
                </p>
              )}

              {revertUnavailable && preview.revertUnavailableReason ? (
                <p
                  id={unavailableId}
                  className="rounded-md border border-border/70 bg-muted/40 px-3 py-2 text-xs leading-relaxed text-muted-foreground"
                >
                  {preview.revertUnavailableReason}
                </p>
              ) : null}

              {running ? (
                <p className="text-xs leading-relaxed text-muted-foreground">当前任务正在运行，确认后将先停止任务。</p>
              ) : null}

              <label
                htmlFor={checkboxId}
                className={cn(
                  'inline-flex items-center gap-2 select-none text-sm text-foreground',
                  submitting || revertUnavailable ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
                )}
              >
                <span className="relative inline-flex size-4 shrink-0 items-center justify-center">
                  <input
                    id={checkboxId}
                    type="checkbox"
                    className="peer sr-only"
                    checked={effectiveRevertFiles}
                    disabled={submitting || revertUnavailable}
                    aria-describedby={revertUnavailable && preview.revertUnavailableReason ? unavailableId : undefined}
                    onChange={(event) => {
                      setRevertFiles(event.target.checked)
                      setSubmitError(null)
                    }}
                  />
                  <span
                    aria-hidden="true"
                    className={cn(
                      'inline-flex size-4 items-center justify-center rounded-[4px] border transition-colors',
                      'border-border bg-background peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-1 peer-focus-visible:ring-offset-card',
                      'peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground',
                    )}
                  >
                    {effectiveRevertFiles ? <Check className="size-3 stroke-[2.75]" /> : null}
                  </span>
                </span>
                <span>回退文件更改</span>
              </label>

              {submitError ? (
                <div
                  role="alert"
                  className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive break-words"
                >
                  {submitError}
                </div>
              ) : null}
            </>
          ) : null}
        </div>

        <DialogFooter className="flex-row justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-undo-cancel="true"
            disabled={submitting}
            onClick={() => handleOpenChange(false)}
          >
            取消
          </Button>
          <Button
            type="button"
            variant="default"
            size="sm"
            className="min-w-24"
            disabled={!canConfirm}
            onClick={() => void handleConfirm()}
          >
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                <span>正在撤销…</span>
              </>
            ) : (
              <>
                <span>确认</span>
                <span aria-hidden="true" className="ml-1 text-[11px] opacity-75">
                  ↵
                </span>
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
