import { useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, Copy, Ellipsis, FolderOpen, GitFork, Info, Pencil, Pin, PinOff, Search } from 'lucide-react'
import type { ProjectApp } from '@pi-meme/contracts/desktop'
import type { PiSessionSummary } from '@pi-meme/contracts/sessions'
import { useSidebarMenus } from '@pi-meme/conversation/ui/workspace/sidebar/sidebar-menus'
import { Button } from '@pi-meme/ui/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@pi-meme/ui/components/ui/dropdown-menu'
import { cn } from '@pi-meme/ui/lib/utils'
import { PageHeaderNavigation, PageHeaderSidebar } from './page-header'
import { SidebarToggle, type WorkspaceSidebarState } from './workspace-sidebar'

export function AppHeader({
  nativeWindow,
  canOpenProject,
  loadProjectApps,
  sidebar,
  busy,
  cwd,
  onDirectory,
  directoryDisabledReason,
  project,
  title,
  sessionName,
  session,
  canRenameSession,
  onOpenProject,
  preferredApp,
  onPreferredApp,
  forkedFrom,
  onOpenForkSource,
  workspaceTabs,
  back,
  forward,
  onSearch,
}: {
  workspaceTabs?: (menu: ReactNode) => ReactNode
  nativeWindow: boolean
  back?: { label: string; onClick: () => void; disabled?: boolean }
  forward?: { label: string; onClick: () => void; disabled?: boolean }
  onSearch?: () => void
  canOpenProject: boolean
  loadProjectApps: () => Promise<ProjectApp[]>
  sidebar: WorkspaceSidebarState
  busy: boolean
  cwd: string
  onDirectory: (trigger?: HTMLButtonElement) => void
  directoryDisabledReason?: string
  project: string
  title: string
  sessionName?: string
  session?: PiSessionSummary
  canRenameSession: boolean
  onOpenProject: (app: ProjectApp['id']) => void
  preferredApp: ProjectApp['id']
  onPreferredApp: (app: ProjectApp['id']) => void
  /** 当前会话的分叉来源，用于显示来源标识并支持返回。 */
  forkedFrom?: { path: string; title: string }
  onOpenForkSource?: (sourcePath: string) => void
}) {
  const menus = useSidebarMenus()
  const trigger = useRef<HTMLButtonElement>(null)
  const isPinned = Boolean(session && menus.pinnedPaths.includes(session.path))
  const [menuOpen, setMenuOpen] = useState(false)
  const [apps, setApps] = useState<ProjectApp[]>([])
  const [appsLoading, setAppsLoading] = useState(false)
  const [appsError, setAppsError] = useState('')
  const appsLock = useRef(false)
  const [copied, setCopied] = useState(false)
  const effectivePreferredApp = apps.some((app) => app.id === preferredApp) ? preferredApp : 'finder'

  async function loadApps(open: boolean) {
    setMenuOpen(open)
    if (open) menus.dialogTrigger.current = trigger.current
    if (!open || !canOpenProject || appsLock.current) return
    appsLock.current = true
    setAppsLoading(true)
    setAppsError('')
    try {
      setApps(await loadProjectApps())
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      const prefix = '无法识别本机应用：'
      setAppsError(message.includes(prefix) ? message.slice(message.indexOf(prefix)) : `${prefix}${message}`)
      setApps((previous) =>
        previous.some((app) => app.id === 'finder')
          ? previous
          : [{ id: 'finder', name: '系统文件管理器' }, ...previous],
      )
    } finally {
      appsLock.current = false
      setAppsLoading(false)
    }
  }

  function chooseApp(app: ProjectApp['id']) {
    setMenuOpen(false)
    onPreferredApp(app)
    onOpenProject(app)
  }

  async function copyPath() {
    await navigator.clipboard.writeText(cwd)
    setCopied(true)
    setTimeout(setCopied, 1200, false)
  }

  const sessionMenu = (
    <DropdownMenu open={menuOpen} onOpenChange={(open) => void loadApps(open)}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          ref={trigger}
          aria-label="会话菜单"
          className={cn(
            'shrink-0 text-muted-foreground hover:text-foreground data-[state=open]:bg-background/60 data-[state=open]:text-foreground',
            workspaceTabs ? 'mr-1 size-6 [&_svg]:size-3.5' : 'size-7',
          )}
        >
          <Ellipsis className={workspaceTabs ? 'size-3.5' : 'size-4'} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="bottom"
        align="end"
        sideOffset={6}
        className="w-52"
        onCloseAutoFocus={(event) => {
          if (menus.dialogOpening.current) {
            menus.dialogOpening.current = false
            event.preventDefault()
          }
        }}
      >
        {cwd && <p className="select-text px-2 py-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">{cwd}</p>}
        {directoryDisabledReason && (
          <p className="px-2 py-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">{directoryDisabledReason}</p>
        )}
        {workspaceTabs && (
          <DropdownMenuItem
            disabled={busy}
            onSelect={() => {
              // 项目弹窗接管焦点，菜单关闭时不再聚焦回省略号按钮。
              menus.dialogOpening.current = true
              onDirectory(trigger.current ?? undefined)
            }}
          >
            <FolderOpen />
            选择项目：{project}
          </DropdownMenuItem>
        )}
        {forkedFrom && (
          <DropdownMenuItem onSelect={() => onOpenForkSource?.(forkedFrom.path)}>
            <GitFork />
            <span className="min-w-0 [overflow-wrap:anywhere]">返回来源会话：{forkedFrom.title}</span>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          disabled={!session}
          onSelect={() => session && menus.details({ kind: 'session', session, projectName: project })}
        >
          <Info />
          会话详情
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={!session || !canRenameSession}
          onSelect={() => session && menus.rename({ kind: 'session', session })}
        >
          <Pencil />
          重命名
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!session || busy} onSelect={() => session && menus.onTogglePin(session.path)}>
          {isPinned ? <PinOff /> : <Pin />}
          {isPinned ? '取消置顶' : '置顶'}
        </DropdownMenuItem>
        {canOpenProject && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <ArrowUpRight />
                在…打开
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-52">
                {appsLoading && !apps.length && <DropdownMenuItem disabled>正在识别应用…</DropdownMenuItem>}
                {appsError && (
                  <div role="alert" className="px-2.5 py-2 text-xs text-destructive break-words">
                    {appsError}
                  </div>
                )}
                {apps.map((app) => (
                  <DropdownMenuItem key={app.id} onSelect={() => chooseApp(app.id)}>
                    <span className="flex-1">{app.name}</span>
                    {effectivePreferredApp === app.id && <span className="text-primary">默认</span>}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={(event) => {
                    event.preventDefault()
                    void copyPath()
                  }}
                >
                  <Copy />
                  {copied ? '已复制路径' : '复制项目路径'}
                </DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <div className="flex h-full min-w-0 w-full items-center justify-between window-drag select-none bg-transparent">
      {/* 分区 1：左顶栏（宽度 = var(--workspace-sidebar-width)，与下方常驻左侧栏精确对齐） */}
      <PageHeaderSidebar open={sidebar.open}>
        <PageHeaderNavigation nativeWindow={nativeWindow} back={back} forward={forward} />
        <div className="no-drag flex items-center gap-0.5">
          {onSearch && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="搜索聊天"
              onClick={onSearch}
              className="size-7 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <Search className="size-3.5" />
            </Button>
          )}
          <SidebarToggle sidebar={sidebar} />
        </div>
      </PageHeaderSidebar>

      {/* 分区 2：中间顶栏（flex-1，与下方主会话画布精确对齐） */}
      <div
        className={cn(
          'flex h-full items-center justify-between min-w-0 flex-1 pl-4 bg-transparent',
          workspaceTabs && 'pr-4',
        )}
      >
        {workspaceTabs ? (
          workspaceTabs(sessionMenu)
        ) : (
          <>
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                disabled={busy}
                aria-label="在顶栏选择项目"
                onClick={(event) => onDirectory(event.currentTarget)}
                className="flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs font-medium text-muted-foreground hover:bg-background/50 hover:text-foreground transition-colors max-w-[160px] truncate disabled:opacity-50 cursor-pointer"
              >
                <FolderOpen className="size-3.5 text-muted-foreground shrink-0" />
                <span className="truncate">{project}</span>
              </button>
              <span className="text-muted-foreground/30 text-xs select-none">/</span>
              <span className="max-w-[420px] truncate text-xs font-medium text-foreground/90">
                {sessionName || title}
              </span>
              {forkedFrom && (
                <button
                  type="button"
                  data-testid="fork-source"
                  onClick={() => onOpenForkSource?.(forkedFrom.path)}
                  aria-label={`返回来源会话：${forkedFrom.title}`}
                  className="flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[0.6875rem] text-primary transition-colors hover:bg-primary/20 max-w-[180px]"
                >
                  <GitFork className="size-3 shrink-0" />
                  <span className="truncate">返回</span>
                </button>
              )}
            </div>

            {sessionMenu}
          </>
        )}
      </div>
    </div>
  )
}
