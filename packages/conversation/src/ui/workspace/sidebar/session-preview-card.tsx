import { useLayoutEffect, useRef, type RefObject } from 'react'
import { Clock, Folder } from 'lucide-react'
import type { PiSessionSummary } from '@pi-meme/contracts/sessions'
import { Popover, PopoverAnchor, PopoverContent } from '@pi-meme/ui/components/ui/popover'
import { formatSessionTitle } from './session-title'
import { SessionUnreadDot } from './session-unread-dot'

export type SessionPreviewCardProps = {
  open: boolean
  anchorRef: RefObject<HTMLElement | null>
  session: PiSessionSummary
  projectName?: string
  unread?: boolean
}

function formatPreviewUpdatedAt(value: string): string {
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return ''
  const date = new Date(timestamp)
  const now = new Date()
  const month = date.getMonth() + 1
  const day = date.getDate()
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const yearPrefix = date.getFullYear() === now.getFullYear() ? '' : `${date.getFullYear()}年`
  return `更新于 ${yearPrefix}${month}月${day}日, ${hours}:${minutes}`
}

export function SessionPreviewCard({ open, anchorRef, session, projectName, unread }: SessionPreviewCardProps) {
  const lastRectRef = useRef<DOMRect | null>(null)

  useLayoutEffect(() => {
    if (open && anchorRef.current) {
      lastRectRef.current = anchorRef.current.getBoundingClientRect()
    }
  }, [open, anchorRef])

  // 关闭动画期间保留虚拟 Anchor 坐标，避免 Popover 跳回视口左上角。
  const virtualRef = useRef({
    getBoundingClientRect: (): DOMRect => {
      const el = anchorRef.current
      if (el?.isConnected) {
        const rect = el.getBoundingClientRect()
        if (rect.width > 0 || rect.height > 0) {
          lastRectRef.current = rect
          return rect
        }
      }
      return lastRectRef.current ?? new DOMRect(0, 0, 0, 0)
    },
  })

  const fullTitle = formatSessionTitle(session, { full: true })
  const displayProjectName =
    session.workspaceKind === 'standalone' || !projectName || projectName === '无项目' ? undefined : projectName
  const updatedAt = formatPreviewUpdatedAt(session.completedAt ?? session.modified ?? session.created)
  const isUnread = unread ?? Boolean(!(session.inputUnread ?? session.needsInput) && session.unread)

  return (
    <Popover open={open} modal={false}>
      <PopoverAnchor virtualRef={virtualRef} />
      <PopoverContent
        side="right"
        align="center"
        sideOffset={10}
        collisionPadding={8}
        data-session-preview-card
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        className="pointer-events-none w-64 max-w-72 rounded-xl border border-border/80 bg-popover px-4 py-3 text-popover-foreground shadow-lg motion-reduce:animate-none"
      >
        <div className="flex flex-col gap-2">
          <p className="text-chrome-sm font-medium leading-relaxed text-popover-foreground break-words [overflow-wrap:anywhere]">
            {fullTitle}
          </p>
          {(displayProjectName || updatedAt || isUnread) && (
            <div className="flex flex-col gap-1 text-chrome-xs text-muted-foreground">
              {displayProjectName && (
                <div className="flex items-center gap-1 min-w-0">
                  <Folder aria-hidden="true" className="size-3 shrink-0 text-muted-foreground/80" />
                  <span className="truncate">{displayProjectName}</span>
                </div>
              )}
              {updatedAt && (
                <div className="flex items-center gap-1 min-w-0">
                  <Clock aria-hidden="true" className="size-3 shrink-0 text-muted-foreground/80" />
                  <span className="truncate tabular-nums">{updatedAt}</span>
                </div>
              )}
              {isUnread && (
                <div data-session-preview-unread="" className="flex items-center gap-1 min-w-0">
                  <SessionUnreadDot size="sm" />
                  <span>未读</span>
                </div>
              )}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
