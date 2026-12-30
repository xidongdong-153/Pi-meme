import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Plug, Puzzle, Search, Sparkles, X } from 'lucide-react'
import { Input } from '@pi-meme/ui/components/ui/input'
import { RevealContent } from '@pi-meme/ui/components/reveal-content'
import { cn } from '@pi-meme/ui/lib/utils'

export type CustomizationSectionId = 'plugins' | 'skills' | 'mcp'

export function CustomizationPage({
  initialSection = 'plugins',
  pluginsCount,
  skillsCount,
  mcpCount,
  renderPlugins,
  renderSkillsAndRules,
  renderMcp,
}: {
  initialSection?: CustomizationSectionId
  pluginsCount?: number
  skillsCount?: number
  mcpCount?: number
  renderPlugins: (query: string) => ReactNode
  renderSkillsAndRules: (query: string) => ReactNode
  renderMcp: (query: string) => ReactNode
}) {
  const baseId = useId()
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<Record<CustomizationSectionId, boolean>>({
    plugins: true,
    skills: initialSection === 'skills',
    mcp: initialSection === 'mcp',
  })

  const sectionRefs = useRef<Record<CustomizationSectionId, HTMLElement | null>>({
    plugins: null,
    skills: null,
    mcp: null,
  })

  useEffect(() => {
    setExpanded((previous) => (previous[initialSection] ? previous : { ...previous, [initialSection]: true }))
    if (initialSection !== 'plugins') {
      sectionRefs.current[initialSection]?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    }
  }, [initialSection])

  const searching = query.trim().length > 0
  const toggle = (id: CustomizationSectionId) => setExpanded((previous) => ({ ...previous, [id]: !previous[id] }))

  const sections: Array<{
    id: CustomizationSectionId
    title: string
    count?: number
    icon: typeof Puzzle
    content: ReactNode
  }> = [
    {
      id: 'plugins',
      title: '插件',
      count: pluginsCount,
      icon: Puzzle,
      content: renderPlugins(query),
    },
    {
      id: 'skills',
      title: '技能与规则',
      count: skillsCount,
      icon: Sparkles,
      content: renderSkillsAndRules(query),
    },
    {
      id: 'mcp',
      title: 'MCP 服务',
      count: mcpCount,
      icon: Plug,
      content: renderMcp(query),
    },
  ]

  return (
    <div className="theme-workspace flex h-full min-h-0 flex-1 flex-col overflow-y-auto bg-background">
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-6 pt-8 pb-8">
        <header className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-chrome-page font-semibold tracking-tight">插件</h1>
              <p className="mt-1 text-chrome-sm text-muted-foreground">
                统一管理已安装插件、技能、用户与系统指令，以及 MCP 服务。
              </p>
            </div>
          </div>
          <div className="flex h-8 items-center gap-2 rounded-lg border border-border/60 bg-secondary/35 px-3 transition-colors focus-within:bg-secondary/50">
            <Search aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            <Input
              aria-label="搜索插件、技能与规则、MCP 服务"
              placeholder="搜索插件、技能与规则、MCP 服务…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="h-full min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 text-chrome-base shadow-none focus-visible:ring-0"
            />
            {query && (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={() => setQuery('')}
                className="shrink-0 rounded-md p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            )}
          </div>
        </header>

        <div className="flex flex-col gap-4">
          {sections.map(({ id, title, count, icon: Icon, content }) => {
            const open = searching || expanded[id]
            const panelId = `${baseId}-${id}`
            return (
              <section
                key={id}
                ref={(node) => {
                  sectionRefs.current[id] = node
                }}
                aria-labelledby={`${panelId}-heading`}
                className="overflow-hidden rounded-2xl border border-border/60 bg-card/30"
              >
                <button
                  type="button"
                  id={`${panelId}-heading`}
                  aria-expanded={open}
                  aria-controls={panelId}
                  onClick={() => toggle(id)}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-secondary/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    open && 'border-b border-border/50',
                  )}
                >
                  <span className="flex items-center gap-2">
                    <Icon aria-hidden="true" className="size-3.5 text-muted-foreground" />
                    <span className="text-chrome-title font-semibold">{title}</span>
                    {count !== undefined && (
                      <span className="rounded-full bg-secondary px-2 py-0.5 text-chrome-xs font-normal text-muted-foreground tabular-nums">
                        {count}
                      </span>
                    )}
                  </span>
                  {open ? (
                    <ChevronDown aria-hidden="true" className="size-3.5 text-muted-foreground" />
                  ) : (
                    <ChevronRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
                  )}
                </button>
                <RevealContent id={panelId} ready={open}>
                  <div className="p-4">{content}</div>
                </RevealContent>
              </section>
            )
          })}
        </div>
      </div>
    </div>
  )
}
