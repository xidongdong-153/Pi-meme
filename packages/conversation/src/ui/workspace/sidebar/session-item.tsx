import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Clock, GitFork, Globe, Loader2, MessageCircle, Pin, PinOff } from 'lucide-react'
import { cn } from '@pi-meme/ui/lib/utils'
import { sessionActivityPhase, type PiSessionSummary } from '@pi-meme/contracts/sessions'
import { formatSessionTitle } from './session-title'
import { SidebarTitle } from './sidebar-title'
import type { SidebarDragProps } from './sidebar-controls'
import type { SidebarSource } from './sidebar-source'
import { SidebarMoreMenu, SidebarRowMenu, type MenuTarget } from './sidebar-menus'
import { SessionPreviewCard } from './session-preview-card'
import { SessionUnreadDot } from './session-unread-dot'

function formatCompactRelativeTime(value: string): string {
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return ''
  const diffMinutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60000))
  if (diffMinutes < 60) return `${Math.max(1, diffMinutes)}m`
  if (diffMinutes < 1440) return `${Math.floor(diffMinutes / 60)}h`
  if (diffMinutes < 43200) return `${Math.floor(diffMinutes / 1440)}d`
  if (diffMinutes < 525600) return `${Math.floor(diffMinutes / 43200)}mo`
  return `${Math.floor(diffMinutes / 525600)}y`
}

function SyncedSpinner() {
  const ref = useRef<HTMLSpanElement>(null)
  const sync = () => {
    const animations = ref.current?.getAnimations?.()
    if (!animations?.length) return
    for (const animation of animations) {
      if ('animationName' in animation && animation.animationName === 'sidebar-spin') animation.startTime = 0
    }
  }
  useLayoutEffect(sync, [])
  return (
    <span
      ref={ref}
      onAnimationStart={sync}
      className="inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground sidebar-spin"
    >
      <Loader2 aria-label="会话运行中" className="size-3.5" />
    </span>
  )
}

/** 分叉会话的简短标识；父会话路径在会话详情中查看。 */
function ForkBadge({ session }: { session: PiSessionSummary }) {
  if (!session.parentSessionPath) return null
  const date = new Date(session.created)
  const time = Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5 text-[0.625rem] text-primary/70">
      <GitFork aria-label="分叉自其他会话" className="size-3 text-primary/80" />
      {time && <span className="tabular-nums">{time}</span>}
    </span>
  )
}

export type SessionItemProps = {
  session: PiSessionSummary
  projectName?: string
  projectCwd?: string
  variant: 'pinned' | 'project' | 'recent'
  isActive: boolean
  isPinned?: boolean
  dragProps?: SidebarDragProps
  source?: SidebarSource
  onSwitchSession: (path: string) => void
  onTogglePin?: (path: string) => void
  onMarkUnread?: () => void
  onPrefetchSession?: (path: string) => void
}

export function SessionItem({
  session,
  projectName,
  projectCwd,
  variant,
  isActive,
  isPinned = false,
  dragProps,
  source,
  onSwitchSession,
  onTogglePin,
  onMarkUnread,
  onPrefetchSession,
}: SessionItemProps) {
  const rowRef = useRef<HTMLDivElement>(null)
  const prefetchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const previewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)

  const cancelPrefetch = () => {
    if (prefetchTimer.current !== undefined) clearTimeout(prefetchTimer.current)
    prefetchTimer.current = undefined
  }
  const cancelPreviewTimer = () => {
    if (previewTimer.current !== undefined) clearTimeout(previewTimer.current)
    previewTimer.current = undefined
  }
  const closePreview = () => {
    cancelPreviewTimer()
    setPreviewOpen(false)
  }

  useEffect(() => {
    return () => {
      cancelPrefetch()
      cancelPreviewTimer()
    }
  }, [session.path, isActive])

  const handleMenuOpenChange = (open: boolean) => {
    setMenuOpen(open)
    if (open) closePreview()
  }

  const handleMouseEnter = () => {
    cancelPrefetch()
    if (!isActive) prefetchTimer.current = setTimeout(() => onPrefetchSession?.(session.path), 120)
    cancelPreviewTimer()
    if (!menuOpen) {
      previewTimer.current = setTimeout(setPreviewOpen, 300, true)
    }
  }

  const handleMouseLeave = () => {
    cancelPrefetch()
    closePreview()
  }

  const handleFocus = () => {
    cancelPrefetch()
    if (!isActive) prefetchTimer.current = setTimeout(() => onPrefetchSession?.(session.path), 120)
  }

  const hasInputUnread = Boolean(session.inputUnread ?? session.needsInput)
  const needsInput = hasInputUnread && (!source || source.connected)
  const unread = Boolean(!hasInputUnread && session.unread)
  const phase = sessionActivityPhase(session)
  const isRunning = (phase === 'running' || phase === 'submitting') && (!source || source.connected)
  const relativeTime = formatCompactRelativeTime(session.completedAt ?? session.modified ?? session.created)
  const hasRightMeta = Boolean(
    needsInput || unread || isRunning || session.scheduledTask || (source && variant !== 'project') || relativeTime,
  )
  const title = formatSessionTitle(session)
  const target: MenuTarget = { kind: 'session', session, source, projectName, projectCwd, onMarkUnread }
  const pinned = variant === 'pinned' || isPinned

  return (
    <SidebarRowMenu target={target} onOpenChange={handleMenuOpenChange}>
      <div
        ref={rowRef}
        {...dragProps}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onPointerDown={(event) => {
          closePreview()
          dragProps?.onPointerDown?.(event)
        }}
        className={cn(
          'group sidebar-row-fade relative flex w-full min-w-0 items-center rounded-lg px-2 py-1.5 text-xs transition-colors duration-150 ease-out motion-reduce:transition-none cursor-pointer',
          isActive
            ? 'bg-secondary/60 font-medium text-foreground'
            : variant === 'project'
              ? 'text-foreground/85 hover:bg-secondary/45 hover:text-foreground'
              : 'text-foreground/85 hover:bg-secondary/45 hover:text-foreground',
          'data-[state=open]:bg-secondary/45 data-[state=open]:text-foreground has-[[data-state=open]]:bg-secondary/45 has-[[data-state=open]]:text-foreground',
          source && !source.connected && 'opacity-65',
          dragProps?.['data-list-sortable'] === 'true' && 'cursor-grab active:cursor-grabbing',
        )}
        data-session-path={session.path}
      >
        <button
          type="button"
          aria-current={isActive ? 'true' : undefined}
          onClick={() => {
            closePreview()
            onSwitchSession(session.path)
          }}
          onFocus={handleFocus}
          onBlur={cancelPrefetch}
          className="sidebar-title-fade flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden text-left rounded cursor-[inherit] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          {variant === 'pinned' && (
            <MessageCircle aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <SidebarTitle>{title}</SidebarTitle>
          <ForkBadge session={session} />
        </button>

        {hasRightMeta && (
          <div className="ml-2 flex max-w-36 shrink-0 items-center justify-end gap-1.5 overflow-hidden pointer-events-none transition-[max-width,opacity,margin] duration-150 ease-out motion-reduce:transition-none group-hover:ml-0 group-hover:max-w-0 group-hover:opacity-0 group-has-[:focus-visible]:ml-0 group-has-[:focus-visible]:max-w-0 group-has-[:focus-visible]:opacity-0 group-data-[state=open]:ml-0 group-data-[state=open]:max-w-0 group-data-[state=open]:opacity-0 group-has-[[data-state=open]]:ml-0 group-has-[[data-state=open]]:max-w-0 group-has-[[data-state=open]]:opacity-0">
            {needsInput ? (
              <span role="status" className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] text-primary">
                需要用户输入
              </span>
            ) : unread ? (
              <SessionUnreadDot label="会话有未读回复" />
            ) : null}
            {isRunning && <SyncedSpinner />}
            {session.scheduledTask && (
              <span
                role="img"
                aria-label={`定时任务：${session.scheduledTask.name}`}
                className="inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground"
              >
                <Clock aria-hidden="true" className="size-3.5" />
              </span>
            )}
            {source && variant !== 'project' && (
              <span
                role="img"
                aria-label={`远程：${source.label}`}
                className={cn(
                  'inline-flex size-4 shrink-0 items-center justify-center',
                  source.connected ? 'text-primary' : 'text-muted-foreground/70',
                )}
              >
                <Globe aria-hidden="true" className="size-3.5" />
              </span>
            )}
            {!needsInput && !unread && !isRunning && relativeTime && (
              <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground/75">{relativeTime}</span>
            )}
          </div>
        )}

        <div
          data-sidebar-drag-ignore
          draggable={false}
          className={cn(
            'absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5',
            'opacity-0 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 group-data-[state=open]:opacity-100 group-has-[[data-state=open]]:opacity-100',
            'pointer-events-none group-hover:pointer-events-auto group-has-[:focus-visible]:pointer-events-auto group-data-[state=open]:pointer-events-auto group-has-[[data-state=open]]:pointer-events-auto',
            'transition-opacity duration-150 ease-out motion-reduce:transition-none',
          )}
        >
          {onTogglePin && (
            <button
              type="button"
              disabled={Boolean(source?.disabledReason)}
              aria-label={`${pinned ? '取消置顶会话' : '置顶会话'}：${title}`}
              onClick={(event) => {
                event.stopPropagation()
                closePreview()
                onTogglePin(session.path)
              }}
              className={cn(
                'inline-flex size-6 items-center justify-center rounded-full hover:bg-secondary/80 hover:text-foreground cursor-pointer transition-colors duration-150 ease-out motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                pinned ? 'text-primary' : 'text-muted-foreground',
              )}
            >
              {pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
            </button>
          )}
          <SidebarMoreMenu target={target} onOpenChange={handleMenuOpenChange} className="opacity-100" />
        </div>

        <SessionPreviewCard
          open={previewOpen && !menuOpen}
          anchorRef={rowRef}
          session={session}
          projectName={projectName}
          unread={unread}
        />
      </div>
    </SidebarRowMenu>
  )
}
