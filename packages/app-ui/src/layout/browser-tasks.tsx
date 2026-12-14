import { useEffect, useRef, useState } from 'react'
import { Bot, Hand, MousePointer2 } from 'lucide-react'
import type { BrowserPageControl, BrowserPlatform, BrowserTab } from '@pi-meme/contracts/browser'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pi-meme/ui/components/ui/dropdown-menu'

const empty = new Map<string, BrowserPageControl>()

/** Only the current chat's pages belong in its task menu. New events supersede any pending initial read. */
export function useBrowserTasks(platform: BrowserPlatform | undefined, owner: string, tabs: BrowserTab[]) {
  const [state, setState] = useState({ owner, pages: empty })
  const observed = useRef(new Map<string, symbol>())

  useEffect(() => {
    setState({ owner, pages: empty })
    if (!platform?.agentState) return
    const seen = observed.current
    const release = platform.onEvent((event) => {
      if (
        event.type !== 'agent-activity' &&
        event.type !== 'agent-handoff' &&
        event.type !== 'agent-handoff-clear' &&
        event.type !== 'tab-closed'
      )
        return
      if (event.owner !== owner) return
      const id = event.type === 'tab-closed' ? event.id : event.tabId
      if (event.type === 'tab-closed') seen.delete(id)
      else seen.set(id, Symbol('browser event'))
      setState((current) => {
        if (current.owner !== owner) return current
        const previous = current.pages.get(id)
        const next =
          event.type === 'agent-handoff' || (event.type === 'agent-activity' && event.active) ? event : undefined
        if (!next) {
          if (!previous) return current
          if (event.type === 'agent-handoff-clear' && 'active' in previous) return current
          if (event.type === 'agent-activity' && ('reason' in previous || previous.executionId !== event.executionId))
            return current
        }
        const pages = new Map(current.pages)
        if (next) pages.set(id, next)
        else pages.delete(id)
        return { owner, pages }
      })
    })
    return () => {
      release()
      seen.clear()
    }
  }, [platform, owner])

  useEffect(() => {
    if (!platform?.agentState) return
    const seen = observed.current
    for (const { id } of tabs) {
      if (seen.has(id)) continue
      const request = Symbol('read browser task')
      seen.set(id, request)
      void platform
        .agentState(owner, id)
        .then(({ activity, handoff }) => {
          const value = handoff ?? (activity?.active ? activity : null)
          if (value && seen.get(id) === request) {
            setState((current) =>
              current.owner === owner ? { owner, pages: new Map(current.pages).set(id, value) } : current,
            )
          }
        })
        .catch(() => {
          if (seen.get(id) === request) seen.delete(id)
        })
    }
  }, [platform, owner, tabs])
  return state.owner === owner ? state.pages : empty
}

export function BrowserTaskMenu({
  pages,
  tabs,
  onOpen,
  inHeader,
}: {
  inHeader: boolean
  pages: ReadonlyMap<string, BrowserPageControl>
  tabs: BrowserTab[]
  onOpen: (id: string) => void
}) {
  if (!pages.size) return null
  const groups = new Map<string, { tab: BrowserTab; control: BrowserPageControl }[]>()
  let handoff = false
  for (const tab of tabs) {
    const control = pages.get(tab.id)
    if (!control) continue
    const key = control.executionId ?? tab.id
    const group = groups.get(key) ?? []
    group.push({ tab, control })
    groups.set(key, group)
    if ('reason' in control) handoff = true
  }
  if (!groups.size) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="浏览器任务"
          aria-description={handoff ? '有网页等待人工处理' : `${groups.size} 个任务运行中`}
          className={`app-rail-entry relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-primary hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${inHeader ? '' : 'mb-3'}`}
        >
          {handoff ? <Hand className="size-4" /> : <Bot className="size-4" />}
          <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-primary" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={inHeader ? 'bottom' : 'right'} align="end" className="w-72">
        <div className="px-2 py-1.5 text-xs font-medium">当前聊天的浏览器任务</div>
        {Array.from(groups, ([key, items]) => (
          <div key={key}>
            <DropdownMenuSeparator />
            <div className="truncate px-2 py-1 text-xs text-muted-foreground">
              {items[0].control.agentName || 'Agent'}
            </div>
            {items.map(({ tab, control }) => (
              <DropdownMenuItem key={tab.id} onSelect={() => onOpen(tab.id)}>
                {'reason' in control ? <Hand /> : <MousePointer2 />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{tab.title || tab.url}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {'reason' in control ? control.reason : control.label || 'Agent 正在操作'}
                  </span>
                </span>
              </DropdownMenuItem>
            ))}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
