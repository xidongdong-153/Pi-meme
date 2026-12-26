import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@pi-meme/ui/components/ui/button'

const navigationButtonClassName =
  'size-6 p-0 text-muted-foreground hover:text-foreground disabled:text-muted-foreground/30 disabled:opacity-30'

export function PageHeader({ children }: { children: ReactNode }) {
  return (
    <header
      data-reveal-stage="buttons"
      className="workspace-topbar window-drag relative z-30 flex h-10 shrink-0 select-none bg-transparent pr-2"
    >
      {children}
    </header>
  )
}

/** 顶栏侧栏区与下方固定侧栏对齐，折叠时保留导航和按钮的最小宽度。 */
export function PageHeaderSidebar({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div
      className="relative flex h-full min-w-max shrink-0 items-center justify-between bg-transparent pr-3"
      style={{ width: 'var(--workspace-sidebar-width)' }}
    >
      {children}
      {open && <div aria-hidden="true" className="hidden" />}
    </div>
  )
}

export function PageHeaderNavigation({
  nativeWindow,
  back,
  forward,
}: {
  nativeWindow: boolean
  back?: {
    label: string
    onClick: () => void
    disabled?: boolean
    autoFocus?: boolean
  }
  forward?: { label: string; onClick: () => void; disabled?: boolean }
}) {
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPod|iPad/i.test(navigator.userAgent)
  const backDisabled = !back || back.disabled

  return (
    <div className="flex h-full min-w-0 shrink-0 items-center gap-2 pl-3">
      {nativeWindow && isMac && <div className="w-[74px] shrink-0" aria-hidden="true" />}
      <div className="no-drag flex shrink-0 items-center gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={back?.label ?? '后退'}
          onClick={back?.onClick}
          disabled={backDisabled}
          autoFocus={back?.autoFocus}
          className={navigationButtonClassName}
        >
          <ChevronLeft className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={!forward || forward.disabled}
          onClick={forward?.onClick}
          aria-label={forward?.label ?? '前进'}
          className={navigationButtonClassName}
        >
          <ChevronRight className="size-3.5" />
        </Button>
      </div>
    </div>
  )
}
