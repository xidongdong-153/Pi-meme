import { useMemo, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { cn } from '@pi-meme/ui/lib/utils'
import type { TocHeading } from './markdown-utils'

function OutlineList({
  headings,
  activeId,
  onNavigate,
}: {
  headings: TocHeading[]
  activeId: string
  onNavigate: (id: string) => void
}) {
  const minLevel = useMemo(() => {
    let min = 6
    for (const h of headings) {
      if (h.level < min) min = h.level
    }
    return min
  }, [headings])

  return (
    <ul className="file-outline-list flex flex-col gap-1">
      {headings.map((heading) => {
        const active = heading.id === activeId
        const indent = Math.max(0, heading.level - minLevel) * 12
        return (
          <li key={heading.id}>
            <button
              type="button"
              onClick={() => onNavigate(heading.id)}
              style={{ paddingLeft: 8 + indent }}
              aria-current={active ? 'location' : undefined}
              className={cn(
                'file-outline-item relative block w-full truncate rounded-sm py-1 pr-2 text-left text-xs transition-colors duration-120 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                active
                  ? 'bg-primary/10 font-medium text-primary'
                  : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
              )}
              title={heading.text}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-1 left-0 w-[2px] rounded-full bg-primary"
                />
              )}
              {heading.text}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

export function FileOutlineSidebar({
  headings,
  activeId,
  onNavigate,
  onClose,
}: {
  headings: TocHeading[]
  activeId: string
  onNavigate: (id: string) => void
  onClose: () => void
}) {
  if (!headings.length) return null

  return (
    <aside
      aria-label="文档大纲"
      className="file-outline-sidebar flex w-52 shrink-0 flex-col border-l border-border/60 bg-background/60"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-border/50 px-3 py-2">
        <span className="text-[11px] font-medium text-muted-foreground">大纲</span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="收起大纲"
          onClick={onClose}
          className="size-5 text-muted-foreground hover:text-foreground"
        >
          <X className="size-3" />
        </Button>
      </div>
      <nav className="min-h-0 flex-1 overflow-y-auto p-2">
        <OutlineList headings={headings} activeId={activeId} onNavigate={onNavigate} />
      </nav>
    </aside>
  )
}

export function FileOutlinePopover({
  headings,
  activeId,
  onNavigate,
  trigger,
}: {
  headings: TocHeading[]
  activeId: string
  onNavigate: (id: string) => void
  trigger: ReactNode
}) {
  const [open, setOpen] = useState(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent side="bottom" align="end" className="w-64 p-2">
        <div className="mb-1 px-1 text-[11px] font-medium text-muted-foreground">文档大纲</div>
        <nav className="max-h-72 overflow-y-auto">
          <OutlineList
            headings={headings}
            activeId={activeId}
            onNavigate={(id) => {
              setOpen(false)
              onNavigate(id)
            }}
          />
        </nav>
      </PopoverContent>
    </Popover>
  )
}
