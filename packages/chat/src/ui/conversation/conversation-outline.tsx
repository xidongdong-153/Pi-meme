import { cn } from '@pi-meme/ui/lib/utils'
import type { ConversationOutlineEntry } from '../model/types'
import * as React from 'react'

export function ConversationOutline({
  entries,
  activeKey,
  onSelect,
}: {
  entries: readonly ConversationOutlineEntry[]
  activeKey?: string
  onSelect: (entry: ConversationOutlineEntry) => void
}) {
  const listRef = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    const list = listRef.current
    const active = list?.querySelector<HTMLElement>('[aria-current]')
    if (!list || !active) return
    const offset = active.getBoundingClientRect().top - list.getBoundingClientRect().top
    if (offset < 0) list.scrollTop += offset
    else if (offset + active.offsetHeight > list.clientHeight)
      list.scrollTop += offset + active.offsetHeight - list.clientHeight
  }, [activeKey])

  if (entries.length === 0) return null

  return (
    <nav aria-label="对话索引" className="absolute inset-y-6 left-1 z-20 flex w-8 flex-col justify-center sm:left-2">
      <div
        ref={listRef}
        className="overflow-y-auto overscroll-contain py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {entries.map((entry, index) => (
          <button
            key={entry.key}
            type="button"
            aria-label={`定位到第 ${index + 1} 条输入：${entry.title}`}
            aria-current={entry.key === activeKey ? 'location' : undefined}
            onClick={() => onSelect(entry)}
            className="group flex h-3 w-full cursor-pointer items-center rounded-sm px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span
              aria-hidden="true"
              className={cn(
                'h-0.5 w-1.5 rounded-full transition-[width,background-color] duration-150 ease-out group-hover:w-6 group-hover:bg-foreground group-focus-visible:w-6 group-focus-visible:bg-foreground motion-reduce:transition-none',
                entry.key === activeKey ? 'bg-foreground' : 'bg-muted-foreground/35',
              )}
            />
          </button>
        ))}
      </div>
    </nav>
  )
}
