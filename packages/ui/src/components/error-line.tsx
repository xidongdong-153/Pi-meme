import type { ReactNode } from 'react'
import { CircleAlert, X } from 'lucide-react'
import { cn } from '../lib/utils'
import { CollapsibleSection } from './ui/collapsible'

function errorPreview(message: string) {
  let text = message.replace(/^(?:Error:\s*)+/, '')
  const json = text.match(/^(?:\d{3}:?\s*)?(\{[\s\S]*\})$/)?.[1]
  if (json) {
    try {
      const payload = JSON.parse(json) as { message?: unknown; error?: { message?: unknown } }
      const reason = payload.message ?? payload.error?.message
      if (typeof reason === 'string' && reason.trim()) text = reason.trim()
    } catch {
      /* 保留无法解析的原始摘要。 */
    }
  }
  return text.split(/\r?\n/)[0].replace(/\s+/g, ' ').trim()
}

export function ErrorLine({
  message,
  summary,
  suffix,
  defaultOpen,
  onOpenChange,
  actions,
  onDismiss,
  className,
}: {
  message: string
  summary?: string
  suffix?: string
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  actions?: ReactNode
  onDismiss?: () => void
  className?: string
}) {
  const detail = message.trim()
  if (!detail) return null
  const preview = summary ?? errorPreview(detail)

  return (
    <div data-error-line="" role="status" className={cn('min-w-0 text-sm leading-relaxed', className)}>
      <div className="flex min-w-0 items-start gap-2">
        <CollapsibleSection
          className="min-w-0 flex-1"
          variant="plain"
          triggerClassName="pr-1"
          contentClassName="pl-[calc(1.4em+0.5rem)]"
          defaultOpen={defaultOpen}
          onOpenChange={onOpenChange}
          title={
            <span className="flex min-w-0 items-center gap-2">
              <span aria-hidden="true" className="inline-flex size-[1.4em] shrink-0 items-center justify-center">
                <CircleAlert className="size-[1.15em]" />
              </span>
              <span className="min-w-0 truncate text-foreground">{preview}</span>
              {suffix && <span className="shrink-0 whitespace-nowrap text-muted-foreground">{suffix}</span>}
            </span>
          }
        >
          <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-mono text-xs leading-relaxed text-muted-foreground select-text">
            {detail}
          </pre>
        </CollapsibleSection>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        {onDismiss && (
          <button
            type="button"
            aria-label="关闭错误提示"
            onClick={onDismiss}
            className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X aria-hidden="true" className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  )
}
