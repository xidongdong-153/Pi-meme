import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { ChevronDown, History, Loader2, Pin, PinOff, Plus, RotateCcw, X } from 'lucide-react'
import type { BrowserBookmark, BrowserTab } from '@pi-meme/contracts/browser'
import { Button } from '@pi-meme/ui/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@pi-meme/ui/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pi-meme/ui/components/ui/dropdown-menu'
import { cn } from '@pi-meme/ui/lib/utils'
import { BrowserFavicon } from './browser-omnibox'

type TabActions = {
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onPin: (id: string) => void
}

export function WorkbenchTabs({
  tabs,
  selectedId,
  closed,
  onSelect,
  onClose,
  onPin,
  onRestore,
  onHistory,
  onClearClosed,
  children,
}: TabActions & {
  tabs: BrowserTab[]
  selectedId: string
  closed: BrowserBookmark[]
  onRestore: (url: string) => void
  onHistory: () => void
  onClearClosed: () => void
  children: ReactNode
}) {
  const list = useRef<HTMLDivElement>(null)
  const pinned = tabs.find((tab) => tab.id === selectedId)?.pinned
  useLayoutEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selectedId, pinned])

  return (
    <>
      <div
        ref={list}
        className="no-drag flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]"
        role="tablist"
        aria-label="工作台标签页"
        onWheel={(event) => {
          if (event.deltaY && !event.deltaX) event.currentTarget.scrollLeft += event.deltaY
        }}
        onKeyDown={(event) => {
          if (!(event.target instanceof Element) || event.target.getAttribute('role') !== 'tab') return
          const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')]
          const index = items.indexOf(event.target as HTMLElement)
          const next =
            event.key === 'ArrowRight'
              ? index + 1
              : event.key === 'ArrowLeft'
                ? index - 1
                : event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? items.length - 1
                    : undefined
          if (next === undefined) return
          event.preventDefault()
          const item = items[(next + items.length) % items.length]
          item.focus()
          item.click()
        }}
      >
        {tabs.map((tab) => {
          const selected = tab.id === selectedId
          const title = tab.title || tab.url
          const pinLabel = tab.pinned ? '取消固定标签页' : '固定标签页'
          const PinIcon = tab.pinned ? PinOff : Pin
          return (
            <ContextMenu key={tab.id}>
              <ContextMenuTrigger asChild>
                <div
                  className={cn(
                    'group/tab flex h-8 shrink-0 items-center rounded-lg border px-1 text-xs transition-colors',
                    tab.pinned ? 'max-w-36' : 'w-[clamp(8.5rem,15vw,12rem)]',
                    selected
                      ? 'border-border/70 bg-card text-foreground shadow-xs'
                      : 'border-transparent text-muted-foreground hover:bg-secondary hover:text-foreground',
                  )}
                  onAuxClick={(event) => {
                    if (event.button === 1) onClose(tab.id)
                  }}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    title={`${title}\n${tab.url}`}
                    className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md pl-1.5 text-left focus-visible:outline-1 focus-visible:outline-ring"
                    onClick={() => onSelect(tab.id)}
                  >
                    {tab.loading ? (
                      <Loader2 className="size-3.5 shrink-0 animate-spin" />
                    ) : (
                      <BrowserFavicon src={tab.favicon} className="size-3.5" />
                    )}
                    <span className="truncate">{title}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`${pinLabel} ${title}`}
                    title={pinLabel}
                    className={cn(
                      'ml-1 grid size-5 shrink-0 cursor-pointer place-items-center rounded-md hover:bg-foreground/10 focus-visible:opacity-100 group-hover/tab:opacity-100',
                      tab.pinned ? 'text-primary' : !selected && 'opacity-0',
                    )}
                    onClick={() => onPin(tab.id)}
                  >
                    <Pin className={cn('size-3', tab.pinned && 'fill-current')} />
                  </button>
                  {!tab.pinned ? (
                    <button
                      type="button"
                      aria-label={`关闭标签页 ${title}`}
                      title="关闭标签页"
                      className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-md hover:bg-foreground/10"
                      onClick={() => onClose(tab.id)}
                    >
                      <X className="size-3.5" />
                    </button>
                  ) : null}
                </div>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem onSelect={() => onPin(tab.id)}>
                  <PinIcon />
                  {pinLabel}
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => onClose(tab.id)}>
                  <X />
                  关闭标签页
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem disabled={!closed.length} onSelect={() => onRestore(closed[0].url)}>
                  <RotateCcw />
                  重新打开关闭的标签页
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          )
        })}
        {!selectedId ? (
          <button
            type="button"
            role="tab"
            aria-selected="true"
            onClick={() => onSelect('')}
            className="flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-border/70 bg-card px-3 text-xs font-medium shadow-xs"
          >
            <Plus className="size-3.5" />
            新标签页
          </button>
        ) : null}
      </div>
      {selectedId ? (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="新标签页"
          title="新标签页"
          className="no-drag shrink-0"
          onClick={() => onSelect('')}
        >
          <Plus />
        </Button>
      ) : null}
      <div className="min-w-5 flex-1" />
      <div className="no-drag flex shrink-0 items-center gap-0.5 text-muted-foreground">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" title="标签页与最近关闭" aria-label="标签页与最近关闭">
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            <DropdownMenuItem onSelect={onHistory}>
              <History />
              历史记录
            </DropdownMenuItem>
            {closed.length ? (
              <>
                <DropdownMenuSeparator />
                <div className="flex items-center justify-between px-2.5 py-1 text-[11px] text-muted-foreground">
                  最近关闭
                </div>
                {closed.map((item) => (
                  <DropdownMenuItem key={item.url} title={item.url} onSelect={() => onRestore(item.url)}>
                    <RotateCcw />
                    <span className="truncate">{item.title || item.url}</span>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem className="text-muted-foreground" onSelect={onClearClosed}>
                  清空最近关闭记录
                </DropdownMenuItem>
              </>
            ) : null}
            {tabs.length ? (
              <>
                <DropdownMenuSeparator />
                <div className="px-2.5 py-1.5 text-[11px] text-muted-foreground">已打开 · {tabs.length}</div>
                {tabs.map((tab) => (
                  <DropdownMenuItem
                    key={tab.id}
                    title={tab.url}
                    onSelect={() => onSelect(tab.id)}
                    className={cn(tab.id === selectedId && 'text-primary')}
                  >
                    <BrowserFavicon src={tab.favicon} className="size-3.5" />
                    <span className="truncate">{tab.title || tab.url}</span>
                  </DropdownMenuItem>
                ))}
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
        {children}
      </div>
    </>
  )
}
