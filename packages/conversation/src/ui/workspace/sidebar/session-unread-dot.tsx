import { cn } from '@pi-meme/ui/lib/utils'

export type SessionUnreadDotProps = {
  size?: 'sm' | 'md'
  label?: string
  className?: string
}

export function SessionUnreadDot({ size = 'md', label, className }: SessionUnreadDotProps) {
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-session-unread-dot=""
      className={cn(
        'session-unread-dot relative inline-flex shrink-0 items-center justify-center',
        size === 'sm' ? 'size-3.5' : 'size-4',
        className,
      )}
    >
      <span aria-hidden="true" className="session-unread-dot-halo absolute inset-0 rounded-full" />
      <span aria-hidden="true" className="session-unread-dot-core relative size-1.5 rounded-full bg-primary" />
    </span>
  )
}
