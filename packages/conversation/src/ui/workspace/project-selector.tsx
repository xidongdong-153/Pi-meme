import { useRef, useState } from 'react'
import { Check, Folder, Plus, Search, X } from 'lucide-react'
import type { DesktopProject, SelectWorkspace, WorkspaceKind } from '@pi-meme/contracts/sessions'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { Input } from '@pi-meme/ui/components/ui/input'
import { useDelayedFlag } from '@pi-meme/ui/lib/use-delayed-flag'
import { cn } from '@pi-meme/ui/lib/utils'

export function ProjectSelector({
  mobile = false,
  cwd,
  kind,
  open,
  onOpenChange,
  disabledReason,
  loadProjects,
  onSelect,
  onAdd,
  onError,
  returnFocus,
}: {
  cwd: string
  kind?: WorkspaceKind
  open: boolean
  onOpenChange: (open: boolean) => void
  disabledReason?: string
  loadProjects: () => Promise<DesktopProject[]>
  onSelect: (input: SelectWorkspace) => Promise<boolean>
  onAdd: () => Promise<boolean>
  onError: (message: string) => void
  notice?: string
  returnFocus?: HTMLElement | null
  mobile?: boolean
}) {
  const [projects, setProjects] = useState<DesktopProject[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const request = useRef(0)
  const searchRef = useRef<HTMLInputElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const switching = useRef(false)
  const focusEditor = useRef(false)
  const blocked = Boolean(disabledReason) || choosing
  const showDisabled = useDelayedFlag(blocked)
  const standalone = kind === 'standalone'
  const name = standalone ? '不在项目中工作' : cwd.split(/[\\/]/).filter(Boolean).at(-1) || '选择项目'
  const search = query.trim().toLocaleLowerCase()
  const filtered = projects
    .filter((project) => [project.name, project.cwd].some((value) => value.toLocaleLowerCase().includes(search)))
    .sort((a, b) => (!search ? Number(b.cwd === cwd) - Number(a.cwd === cwd) : 0))
  const showCurrentPath = Boolean(cwd && !standalone && (loadError || !projects.some((project) => project.cwd === cwd)))

  function changeOpen(next: boolean) {
    if (next && disabledReason) return
    if (!next) request.current += 1
    onOpenChange(next)
  }

  async function readProjects() {
    const id = ++request.current
    setQuery('')
    setActiveIndex(0)
    setLoading(true)
    setLoadError('')
    try {
      const result = await loadProjects()
      if (id === request.current) setProjects(result)
    } catch (cause) {
      if (id === request.current) setLoadError(`无法读取项目：${String(cause)}`)
    } finally {
      if (id === request.current) setLoading(false)
    }
  }

  async function choose(index: number) {
    if (disabledReason || switching.current) return
    switching.current = true
    setChoosing(true)
    try {
      const changed =
        index === filtered.length
          ? await onAdd()
          : await onSelect(
              index === filtered.length + 1 ? { kind: 'standalone' } : { kind: 'project', cwd: filtered[index].cwd },
            )
      if (changed) {
        focusEditor.current = true
        changeOpen(false)
      }
    } catch (cause) {
      onError(String(cause))
    } finally {
      switching.current = false
      setChoosing(false)
    }
  }

  const [activeAnchor, setActiveAnchor] = useState<{ element: HTMLElement; isHeader: boolean } | null>(null)
  const anchorRect = useRef<DOMRect | null>(null)
  const virtualAnchorRef = useRef<{ current: { getBoundingClientRect: () => DOMRect } | null }>({ current: null })

  if (open) {
    const nextAnchor = returnFocus ?? null
    if ((activeAnchor?.element ?? null) !== nextAnchor) {
      if (nextAnchor?.isConnected) anchorRect.current = nextAnchor.getBoundingClientRect()
      setActiveAnchor(nextAnchor ? { element: nextAnchor, isHeader: Boolean(nextAnchor.closest('header')) } : null)
    }
  }

  virtualAnchorRef.current.current = activeAnchor
    ? {
        getBoundingClientRect: () => {
          if (open && activeAnchor.element.isConnected)
            anchorRect.current = activeAnchor.element.getBoundingClientRect()
          return anchorRect.current ?? new DOMRect()
        },
      }
    : null
  const isHeader = activeAnchor?.isHeader ?? false

  return (
    <div className={cn('flex min-w-0 shrink items-center', mobile ? 'max-w-full flex-1' : 'max-w-[min(60%,260px)]')}>
      <Popover open={open} onOpenChange={(next) => void changeOpen(next)}>
        {activeAnchor && <PopoverAnchor virtualRef={virtualAnchorRef.current} />}
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="选择当前项目"
            disabled={blocked}
            className={cn(
              'flex min-w-0 max-w-full items-center gap-1 text-foreground/85 transition-colors enabled:hover:bg-secondary/60 enabled:hover:text-foreground data-[state=open]:bg-secondary/60 data-[state=open]:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset enabled:cursor-pointer disabled:opacity-100',
              showDisabled && 'cursor-not-allowed opacity-50 disabled:cursor-not-allowed disabled:opacity-50',
              mobile
                ? 'h-8 rounded-lg px-2 text-xs font-medium'
                : 'h-6 rounded-md px-2 text-[length:var(--text-chrome-sm)]',
            )}
          >
            <Folder className={mobile ? 'size-4 shrink-0' : 'size-3.5 shrink-0'} />
            <span className="truncate">{name}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          ref={contentRef}
          aria-label="项目选择"
          side={isHeader ? 'bottom' : 'top'}
          align={mobile || (activeAnchor && !isHeader) ? 'center' : 'start'}
          className={cn(
            'flex max-w-[calc(100vw-24px)] flex-col rounded-xl p-1 select-none',
            mobile ? 'w-[min(calc(100vw-32px),340px)] shadow-xl' : 'w-[264px]',
          )}
          style={{ maxHeight: 'min(360px, var(--radix-popover-content-available-height))' }}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            if (!mobile) searchRef.current?.focus()
            void readProjects()
          }}
          onCloseAutoFocus={(event) => {
            if (!focusEditor.current) {
              if (returnFocus?.isConnected) {
                event.preventDefault()
                returnFocus.focus({ preventScroll: true })
              }
              return
            }
            event.preventDefault()
            focusEditor.current = false
            document
              .querySelector<HTMLElement>('[data-active-service] [contenteditable=true][aria-label="消息"]')
              ?.focus({ preventScroll: true })
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              const count = filtered.length + 2
              const next = (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + count) % count
              setActiveIndex(next)
              contentRef.current
                ?.querySelector<HTMLElement>(`[data-project-index="${next}"]`)
                ?.scrollIntoView({ block: 'nearest' })
            } else if (event.key === 'Enter') {
              event.preventDefault()
              if (!loading && (!loadError || activeIndex >= filtered.length))
                void choose(Math.min(activeIndex, filtered.length + 1))
            }
          }}
        >
          <div className="flex shrink-0 items-center gap-1 border-b border-border/40 px-2 pb-1">
            <Search className="size-3.5 shrink-0 text-muted-foreground/70" />
            <Input
              ref={searchRef}
              aria-label="搜索项目"
              placeholder="搜索项目"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setActiveIndex(0)
              }}
              className={cn(
                'border-0 bg-transparent px-1 shadow-none focus-visible:ring-0',
                mobile ? 'h-9 text-base' : 'h-7 text-[length:var(--text-chrome-sm)]',
              )}
            />
          </div>
          <div className="min-h-[88px] max-h-60 overflow-y-auto">
            {(standalone || showCurrentPath) && (
              <p
                title={standalone ? '独立会话目录' : cwd}
                className="truncate whitespace-nowrap px-2 pt-1 text-[length:var(--text-chrome-xs)] text-muted-foreground"
              >
                {standalone ? '独立会话目录' : cwd}
              </p>
            )}
            <div role="listbox" aria-label="项目列表" aria-busy={loading} className="flex flex-col gap-1 py-1">
              {loadError || !filtered.length ? (
                <p
                  className="px-2 py-2 text-[length:var(--text-chrome-xs)] text-muted-foreground"
                  role={loadError ? 'alert' : 'status'}
                >
                  {loading ? '正在读取项目' : loadError || '未找到项目'}
                </p>
              ) : (
                filtered.map((project, index) => (
                  <button
                    key={project.cwd}
                    type="button"
                    role="option"
                    aria-selected={!standalone && cwd === project.cwd}
                    data-project-index={index}
                    disabled={blocked}
                    title={project.cwd}
                    onClick={() => void choose(index)}
                    onMouseEnter={() => setActiveIndex(index)}
                    className={cn(
                      'flex min-h-11 w-full items-center gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-secondary/60 disabled:opacity-50 cursor-pointer',
                      mobile ? 'text-sm' : 'text-[length:var(--text-chrome-sm)]',
                      activeIndex === index && 'bg-secondary/70 text-foreground',
                    )}
                  >
                    <Folder className="size-3.5 shrink-0 text-muted-foreground/80" />
                    <span className="flex min-w-0 flex-1 flex-col leading-snug">
                      <span className="truncate whitespace-nowrap text-[length:var(--text-chrome-sm)] text-foreground">
                        {project.name}
                      </span>
                      <span className="truncate whitespace-nowrap text-[length:var(--text-chrome-xs)] text-muted-foreground">
                        {project.unavailable ? '目录不可用 · ' : ''}
                        {project.cwd}
                      </span>
                    </span>
                    {!standalone && cwd === project.cwd && <Check className="ml-1 size-3.5 shrink-0 text-foreground" />}
                  </button>
                ))
              )}
            </div>
          </div>
          <div className="flex shrink-0 flex-col gap-1 border-t border-border/40 pt-1">
            {!mobile && (
              <button
                type="button"
                data-project-index={filtered.length}
                disabled={blocked}
                onClick={() => void choose(filtered.length)}
                className={cn(
                  'flex h-7 w-full items-center gap-2 rounded-lg px-2 py-1 text-[length:var(--text-chrome-sm)] hover:bg-secondary/60 disabled:opacity-50 cursor-pointer transition-colors',
                  activeIndex === filtered.length && 'bg-secondary/70 text-foreground',
                )}
              >
                <Plus className="size-3.5 shrink-0" />
                新建项目
              </button>
            )}
            <button
              type="button"
              data-project-index={filtered.length + 1}
              disabled={blocked}
              onClick={() => void choose(filtered.length + 1)}
              className={cn(
                'flex w-full items-center gap-2 rounded-lg px-2 py-1 hover:bg-secondary/60 disabled:opacity-50 cursor-pointer transition-colors',
                mobile ? 'min-h-11 text-sm' : 'h-7 text-[length:var(--text-chrome-sm)]',
                activeIndex === filtered.length + 1 && 'bg-secondary/70 text-foreground',
              )}
            >
              <X className="size-3.5 shrink-0" />
              不在项目中工作{standalone && <Check className="ml-auto size-3.5 shrink-0" />}
            </button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}
