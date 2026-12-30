import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Ellipsis,
  Folder,
  Info,
  LayoutGrid,
  Loader2,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react'
import type { AppearanceMode } from '@pi-meme/contracts/settings'
import type { PiProjectGroup, PiSessionSummary } from '@pi-meme/contracts/sessions'
import type { UsageStatsSnapshot } from '@pi-meme/contracts/usage'
import { BrandMark } from '@pi-meme/ui/components/brand-mark'
import { Button } from '@pi-meme/ui/components/ui/button'
import { CrossfadeText } from '@pi-meme/ui/components/crossfade-text'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pi-meme/ui/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pi-meme/ui/components/ui/dropdown-menu'
import { Input } from '@pi-meme/ui/components/ui/input'
import { cn } from '@pi-meme/ui/lib/utils'
import type {
  buildSidebarModel,
  SidebarEntry,
  SidebarProjectEntry,
} from '@pi-meme/conversation/ui/workspace/sidebar/sidebar-model'
import { formatSessionTitle } from '@pi-meme/conversation/ui/workspace/sidebar/session-title'
import { SessionUnreadDot } from '@pi-meme/conversation/ui/workspace/sidebar/session-unread-dot'
import { ProjectDetails } from '@pi-meme/conversation/ui/workspace/sidebar/project-details'
import { SettingsDirectory, type SettingsSection } from '../settings/settings-page'
import type { UserProfile } from '../settings/user-profile'

export type MobileDrawerModel = ReturnType<typeof buildSidebarModel>
export type MobilePrimaryNav = 'chat' | 'schedules' | 'customization'

type DrawerDialogState =
  | { kind: 'rename-session'; serviceId: string; session: PiSessionSummary }
  | { kind: 'rename-project'; serviceId: string; project: PiProjectGroup }
  | { kind: 'delete-session'; serviceId: string; session: PiSessionSummary }
  | { kind: 'session-details'; session: PiSessionSummary; projectName?: string; offline: boolean }
  | { kind: 'project-details'; project: PiProjectGroup; offline: boolean }

export function MobileSessionDrawer({
  open,
  onClose,
  model,
  sessionsLoading = false,
  activeServiceId,
  activeSessionId,
  activeSessionPath,
  activeProjectCwd,
  disconnectedServiceIds,
  pinnedKeys = [],
  multiServiceActions = false,
  onNewSession,
  onNewSessionInProject,
  onSwitchSession,
  onSearch,
  onTogglePin,
  onRenameSession,
  onDeleteSession,
  onRenameProject,
  activeNav = 'chat',
  schedulesUnread = false,
  onNavigatePrimary,
  settingsOpen = false,
  settingsSection = 'general',
  settingsSaving = false,
  showBrowserSettings = false,
  onOpenSettings,
  onGoHome,
}: {
  open: boolean
  onClose: () => void
  model: MobileDrawerModel
  sessionsLoading?: boolean
  activeServiceId: string
  activeSessionId?: string
  activeSessionPath?: string
  activeProjectCwd?: string
  disconnectedServiceIds?: ReadonlySet<string>
  connectionStatus?: string
  connected?: boolean
  profile?: UserProfile
  profileLoading?: boolean
  appearanceMode?: AppearanceMode
  onChangeAppearanceMode?: (mode: AppearanceMode) => void
  pinnedKeys?: readonly string[]
  multiServiceActions?: boolean
  onNewSession: () => void
  onNewSessionInProject?: (serviceId: string, cwd: string) => void
  onSwitchSession: (serviceId: string, sessionPath: string) => void
  onSearch?: () => void
  onTogglePin?: (serviceId: string, path: string) => void
  onRenameSession?: (serviceId: string, sessionPath: string, name: string) => Promise<void>
  onDeleteSession?: (serviceId: string, sessionPath: string) => Promise<void>
  onRenameProject?: (serviceId: string, cwd: string, name: string) => Promise<void>
  loadUsageStats?: () => Promise<UsageStatsSnapshot>
  activeNav?: MobilePrimaryNav
  schedulesUnread?: boolean
  onNavigatePrimary?: (nav: MobilePrimaryNav) => void
  settingsOpen?: boolean
  settingsSection?: SettingsSection
  settingsSaving?: boolean
  showBrowserSettings?: boolean
  onOpenSettings?: (section: SettingsSection) => void
  onGoHome?: () => void
}) {
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const rowMenuPrefix = useId()
  const detailsReturnFocus = useRef<HTMLElement>(null)
  const [expandedProjects, setExpandedProjects] = useState<Set<string>>(() => new Set())
  const [expandedLimits, setExpandedLimits] = useState<Set<string>>(() => new Set())
  const [showAllProjects, setShowAllProjects] = useState(false)
  const [recentsLimit, setRecentsLimit] = useState(12)
  const [dialog, setDialog] = useState<DrawerDialogState | null>(null)
  const [dialogInput, setDialogInput] = useState('')
  const [dialogBusy, setDialogBusy] = useState(false)
  const [dialogError, setDialogError] = useState('')

  const pinnedSet = useMemo(() => new Set(pinnedKeys), [pinnedKeys])
  const isPinned = (serviceId: string, targetPath: string) =>
    pinnedSet.has(`${serviceId}:${targetPath}`) || (serviceId === activeServiceId && pinnedSet.has(targetPath))

  // 自动展开当前会话所属项目
  const activeProjectKey = useMemo(() => {
    if (!activeProjectCwd) return undefined
    const matched = [...model.pinned, ...model.projects].find(
      (entry): entry is SidebarProjectEntry =>
        entry.kind === 'project' && entry.serviceId === activeServiceId && entry.project.cwd === activeProjectCwd,
    )
    return matched?.key
  }, [model.pinned, model.projects, activeServiceId, activeProjectCwd])

  useEffect(() => {
    if (!activeProjectKey) return
    setExpandedProjects((previous) =>
      previous.has(activeProjectKey) ? previous : new Set(previous).add(activeProjectKey),
    )
  }, [activeProjectKey])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !dialog) {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose, dialog])

  useEffect(() => {
    if (!open) return
    closeButtonRef.current?.focus({ preventScroll: true })
  }, [open])

  const openRenameSession = (serviceId: string, session: PiSessionSummary) => {
    setDialogInput(formatSessionTitle(session))
    setDialogError('')
    setDialog({ kind: 'rename-session', serviceId, session })
  }

  const openRenameProject = (serviceId: string, project: PiProjectGroup) => {
    setDialogInput(project.name)
    setDialogError('')
    setDialog({ kind: 'rename-project', serviceId, project })
  }

  const openDeleteSession = (serviceId: string, session: PiSessionSummary) => {
    setDialogError('')
    setDialog({ kind: 'delete-session', serviceId, session })
  }

  const submitDialog = async () => {
    if (!dialog || dialogBusy || dialog.kind === 'session-details' || dialog.kind === 'project-details') return
    setDialogBusy(true)
    setDialogError('')
    try {
      if (dialog.kind === 'rename-session') {
        const next = dialogInput.replace(/[\r\n]+/g, ' ').trim()
        if (!next) throw new Error('名称不能为空')
        await onRenameSession?.(dialog.serviceId, dialog.session.path, next)
      } else if (dialog.kind === 'rename-project') {
        const next = dialogInput.replace(/[\r\n]+/g, ' ').trim()
        if (!next) throw new Error('项目名称不能为空')
        await onRenameProject?.(dialog.serviceId, dialog.project.cwd, next)
      } else if (dialog.kind === 'delete-session') {
        await onDeleteSession?.(dialog.serviceId, dialog.session.path)
      }
      setDialog(null)
    } catch (cause) {
      setDialogError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setDialogBusy(false)
    }
  }

  const isSessionActive = (serviceId: string, session: PiSessionSummary) =>
    serviceId === activeServiceId &&
    (activeSessionPath ? activeSessionPath === session.path : activeSessionId === session.id)

  const toggleProject = (key: string) => {
    setExpandedProjects((previous) => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const toggleProjectLimit = (key: string) => {
    setExpandedLimits((previous) => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const renderSessionRow = (serviceId: string, session: PiSessionSummary, indented = false, projectName?: string) => {
    const offline = Boolean(disconnectedServiceIds?.has(serviceId))
    const active = isSessionActive(serviceId, session)
    const hasInputUnread = Boolean(session.inputUnread ?? session.needsInput)
    const needsInput = hasInputUnread && !offline
    const unread = Boolean(!hasInputUnread && session.unread)
    const running = Boolean(session.running && !session.isPaused && !session.needsInput && !offline)
    const title = formatSessionTitle(session)
    const canOperate = (multiServiceActions || serviceId === activeServiceId) && !offline
    const pinned = isPinned(serviceId, session.path)
    const menuId = `${rowMenuPrefix}-session-${indented ? 'project' : 'list'}-${encodeURIComponent(`${serviceId}:${session.path}`)}`

    return (
      <div
        key={`${serviceId}:${session.path}`}
        id={menuId}
        className={cn(
          'flex min-h-[44px] w-full items-center rounded-xl transition-colors',
          indented && 'pl-6',
          active ? 'bg-secondary text-foreground' : 'text-foreground/85 hover:bg-secondary/50',
          offline && 'opacity-45',
        )}
      >
        <button
          type="button"
          disabled={offline}
          aria-current={active ? 'page' : undefined}
          onClick={() => {
            onClose()
            onSwitchSession(serviceId, session.path)
          }}
          className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 py-2 pl-3 pr-2 text-left text-[14px] active:opacity-75 disabled:cursor-not-allowed"
        >
          <span className="min-w-0 flex-1 truncate">{title}</span>
          {needsInput ? (
            <span aria-label="等待回复" className="size-2 shrink-0 rounded-full bg-primary" />
          ) : unread ? (
            <SessionUnreadDot size="sm" label="会话有未读回复" />
          ) : null}
          {running && <Loader2 aria-label="运行中" className="size-3.5 shrink-0 animate-spin text-muted-foreground" />}
        </button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`会话操作：${title}`}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground/70 transition-colors active:bg-secondary active:text-foreground"
            >
              <Ellipsis className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="bottom"
            align="end"
            sideOffset={4}
            className="w-44 rounded-xl p-1"
            onCloseAutoFocus={(event) => {
              if (detailsReturnFocus.current) event.preventDefault()
            }}
          >
            {canOperate && onTogglePin && (
              <DropdownMenuItem
                onSelect={() => onTogglePin(serviceId, session.path)}
                className="min-h-[40px] gap-2 rounded-lg text-sm"
              >
                {pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
                <span>{pinned ? '取消置顶' : '置顶会话'}</span>
              </DropdownMenuItem>
            )}
            {canOperate && onRenameSession && (
              <DropdownMenuItem
                onSelect={() => openRenameSession(serviceId, session)}
                className="min-h-[40px] gap-2 rounded-lg text-sm"
              >
                <Pencil className="size-4" />
                <span>重命名</span>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onSelect={() => {
                detailsReturnFocus.current =
                  document.getElementById(menuId)?.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]') ??
                  null
                setDialog({ kind: 'session-details', session, projectName, offline })
              }}
              className="min-h-[40px] gap-2 rounded-lg text-sm"
            >
              <Info className="size-4" />
              <span>会话详情</span>
            </DropdownMenuItem>
            {canOperate && onDeleteSession && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() => openDeleteSession(serviceId, session)}
                  className="min-h-[40px] gap-2 rounded-lg text-sm text-destructive focus:text-destructive"
                >
                  <Trash2 className="size-4" />
                  <span>删除会话</span>
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    )
  }

  const renderProjectGroup = (entry: SidebarProjectEntry) => {
    const { key, serviceId, project } = entry
    const expanded = expandedProjects.has(key)
    const expandedAll = expandedLimits.has(key)
    const sessions = expandedAll ? project.sessions : project.sessions.slice(0, 6)
    const offline = Boolean(disconnectedServiceIds?.has(serviceId))
    const hasPending = !offline && project.sessions.some((item) => item.inputUnread ?? item.needsInput)
    const canOperate = (multiServiceActions || serviceId === activeServiceId) && !offline
    const pinned = isPinned(serviceId, project.cwd)
    const menuId = `${rowMenuPrefix}-project-${encodeURIComponent(key)}`

    return (
      <div key={key} id={menuId} className="flex flex-col gap-0">
        <div
          className={cn(
            'flex min-h-[44px] w-full items-center rounded-xl text-foreground/90 transition-colors hover:bg-secondary/50',
            offline && 'opacity-50',
          )}
        >
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => toggleProject(key)}
            className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 py-2 pl-3 pr-1 text-left text-[14px] active:opacity-75"
          >
            {expanded ? (
              <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            )}
            <Folder className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate font-medium">{project.name}</span>
            {offline ? (
              <span className="shrink-0 text-[11px] text-muted-foreground">离线</span>
            ) : hasPending && !expanded ? (
              <span aria-label="包含待处理会话" className="size-2 shrink-0 rounded-full bg-primary" />
            ) : project.sessions.length > 0 ? (
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{project.sessions.length}</span>
            ) : null}
          </button>

          <div className="flex shrink-0 items-center">
            {canOperate && onNewSessionInProject && (
              <button
                type="button"
                aria-label={`在 ${project.name} 中新聊天`}
                onClick={() => {
                  onClose()
                  onNewSessionInProject(serviceId, project.cwd)
                }}
                className="inline-flex size-9 items-center justify-center rounded-xl text-muted-foreground/75 transition-colors active:bg-secondary active:text-foreground"
              >
                <SquarePen className="size-4" />
              </button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={`${project.name} 的操作`}
                  className="inline-flex size-9 items-center justify-center rounded-xl text-muted-foreground/70 transition-colors active:bg-secondary active:text-foreground"
                >
                  <Ellipsis className="size-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="bottom"
                align="end"
                sideOffset={4}
                className="w-44 rounded-xl p-1"
                onCloseAutoFocus={(event) => {
                  if (detailsReturnFocus.current) event.preventDefault()
                }}
              >
                <DropdownMenuItem
                  onSelect={() => {
                    detailsReturnFocus.current =
                      document
                        .getElementById(menuId)
                        ?.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]') ?? null
                    setDialog({ kind: 'project-details', project, offline })
                  }}
                  className="min-h-[40px] gap-2 rounded-lg text-sm"
                >
                  <Info className="size-4" />
                  <span>项目详情</span>
                </DropdownMenuItem>
                {canOperate && onTogglePin && (
                  <DropdownMenuItem
                    onSelect={() => onTogglePin(serviceId, project.cwd)}
                    className="min-h-[40px] gap-2 rounded-lg text-sm"
                  >
                    {pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
                    <span>{pinned ? '取消置顶项目' : '置顶项目'}</span>
                  </DropdownMenuItem>
                )}
                {canOperate && onRenameProject && (
                  <DropdownMenuItem
                    onSelect={() => openRenameProject(serviceId, project)}
                    className="min-h-[40px] gap-2 rounded-lg text-sm"
                  >
                    <Pencil className="size-4" />
                    <span>重命名项目</span>
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {expanded && (
          <div className="flex flex-col gap-0">
            {sessions.length > 0 ? (
              <>
                {sessions.map((session) => renderSessionRow(serviceId, session, true, project.name))}
                {project.sessions.length > 6 && (
                  <button
                    type="button"
                    onClick={() => toggleProjectLimit(key)}
                    className="flex min-h-[38px] w-full items-center pl-8 pr-3 text-xs text-muted-foreground active:text-foreground"
                  >
                    {expandedAll ? '收起' : `展开其余 ${project.sessions.length - 6} 条`}
                  </button>
                )}
              </>
            ) : (
              <p className="py-2 pl-8 pr-3 text-xs text-muted-foreground">暂无会话</p>
            )}
          </div>
        )}
      </div>
    )
  }

  const renderEntry = (entry: SidebarEntry) =>
    entry.kind === 'project'
      ? renderProjectGroup(entry)
      : renderSessionRow(entry.serviceId, entry.session, false, entry.projectName)

  const visibleProjects = showAllProjects
    ? model.projects
    : model.projects.filter(
        (entry, index) =>
          index < 6 ||
          entry.key === activeProjectKey ||
          entry.project.sessions.some((session) => session.running || session.inputUnread || session.needsInput),
      )

  const visibleRecents = model.recents.filter(
    (entry, index) =>
      index < recentsLimit ||
      entry.session.running ||
      entry.session.inputUnread ||
      entry.session.needsInput ||
      isSessionActive(entry.serviceId, entry.session),
  )

  return (
    <>
      <div
        aria-hidden={!open}
        inert={!open}
        className={cn(
          'fixed inset-0 z-50 flex transition-opacity duration-200 motion-reduce:transition-none',
          open ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0',
        )}
      >
        {/* 遮罩层 */}
        <div aria-hidden="true" onClick={onClose} className="absolute inset-0 bg-black/50 backdrop-blur-[1px]" />

        {/* 单栏抽屉（对齐桌面端单一常驻左侧栏） */}
        <aside
          role="dialog"
          aria-modal="true"
          aria-label={settingsOpen ? '设置导航' : '应用导航与会话列表'}
          className={cn(
            'relative z-10 flex h-full w-[min(85vw,320px)] max-w-full flex-col border-r border-border/70 bg-popover text-popover-foreground shadow-2xl transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
            open ? 'translate-x-0' : '-translate-x-full',
          )}
        >
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {settingsOpen && onOpenSettings ? (
              <>
                <div className="flex shrink-0 items-center justify-between px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
                  <div className="flex items-center gap-1">
                    {onGoHome && (
                      <button
                        type="button"
                        aria-label="返回会话列表"
                        onClick={onGoHome}
                        className="inline-flex size-9 items-center justify-center rounded-xl text-muted-foreground transition-colors active:bg-secondary active:text-foreground"
                      >
                        <ChevronLeft className="size-[18px]" />
                      </button>
                    )}
                    <h2 className="pl-1 text-base font-semibold tracking-tight text-foreground">设置</h2>
                  </div>
                  <button
                    ref={closeButtonRef}
                    type="button"
                    aria-label="关闭侧边栏"
                    onClick={onClose}
                    className="inline-flex size-9 items-center justify-center rounded-xl text-muted-foreground transition-colors active:bg-secondary active:text-foreground"
                  >
                    <X className="size-[18px]" />
                  </button>
                </div>
                <SettingsDirectory
                  mobile
                  showBrowser={showBrowserSettings}
                  sectionId={settingsSection}
                  saving={settingsSaving}
                  onNavigate={(section) => {
                    onClose()
                    onOpenSettings(section)
                  }}
                />
              </>
            ) : (
              <>
                {/* 抽屉顶栏 */}
                <div className="flex shrink-0 items-center justify-between px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
                  <div className="flex items-center gap-2 pl-1">
                    <BrandMark size={18} />
                    <span className="text-[15px] font-semibold tracking-tight">Pi meme</span>
                  </div>
                  <div className="flex items-center gap-1">
                    {onSearch && (
                      <button
                        type="button"
                        aria-label="搜索会话"
                        onClick={() => {
                          onClose()
                          onSearch()
                        }}
                        className="inline-flex size-9 items-center justify-center rounded-xl text-muted-foreground transition-colors active:bg-secondary active:text-foreground"
                      >
                        <Search className="size-[18px]" />
                      </button>
                    )}
                    <button
                      ref={closeButtonRef}
                      type="button"
                      aria-label="关闭侧边栏"
                      onClick={onClose}
                      className="inline-flex size-9 items-center justify-center rounded-xl text-muted-foreground transition-colors active:bg-secondary active:text-foreground"
                    >
                      <X className="size-[18px]" />
                    </button>
                  </div>
                </div>

                {/* 顶部主导航 */}
                <div className="flex shrink-0 flex-col gap-1 px-3 pt-1 pb-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose()
                      onNewSession()
                    }}
                    className="flex min-h-[42px] w-full items-center gap-2 rounded-xl border border-border/50 bg-secondary/75 px-3 text-[15px] font-medium text-foreground transition-colors hover:bg-secondary active:bg-secondary"
                  >
                    <Plus className="size-[18px] shrink-0 text-foreground/85" />
                    <span>新聊天</span>
                  </button>
                  {onNavigatePrimary && (
                    <>
                      <button
                        type="button"
                        aria-current={activeNav === 'schedules' ? 'page' : undefined}
                        onClick={() => {
                          onClose()
                          onNavigatePrimary('schedules')
                        }}
                        className={cn(
                          'flex min-h-[42px] w-full items-center gap-2 rounded-xl px-3 text-left text-[15px] transition-colors',
                          activeNav === 'schedules'
                            ? 'bg-secondary text-foreground'
                            : 'text-muted-foreground active:bg-secondary/70 active:text-foreground',
                        )}
                      >
                        <Clock className="size-[18px] shrink-0" />
                        <span className="min-w-0 flex-1 truncate">定时任务</span>
                        {schedulesUnread && (
                          <span aria-label="有未读结果" className="size-2 shrink-0 rounded-full bg-blue-500" />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-current={activeNav === 'customization' ? 'page' : undefined}
                        onClick={() => {
                          onClose()
                          onNavigatePrimary('customization')
                        }}
                        className={cn(
                          'flex min-h-[42px] w-full items-center gap-2 rounded-xl px-3 text-left text-[15px] transition-colors',
                          activeNav === 'customization'
                            ? 'bg-secondary text-foreground'
                            : 'text-muted-foreground active:bg-secondary/70 active:text-foreground',
                        )}
                      >
                        <LayoutGrid className="size-[18px] shrink-0" />
                        <span className="min-w-0 flex-1 truncate">插件</span>
                      </button>
                    </>
                  )}
                </div>

                {/* 会话与项目滚动区 */}
                <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-y-contain px-3 pt-2 pb-4">
                  {model.pinned.length > 0 && (
                    <section aria-label="置顶" className="flex flex-col gap-1">
                      <h2 className="px-3 text-xs font-medium text-muted-foreground">置顶</h2>
                      <div className="flex flex-col gap-0">{model.pinned.map(renderEntry)}</div>
                    </section>
                  )}

                  {model.projects.length > 0 && (
                    <section aria-label="项目" className="flex flex-col gap-1">
                      <h2 className="px-3 text-xs font-medium text-muted-foreground">项目</h2>
                      <div className="flex flex-col gap-0">
                        {visibleProjects.map(renderProjectGroup)}
                        {model.projects.length > 6 && (
                          <button
                            type="button"
                            onClick={() => setShowAllProjects((value) => !value)}
                            className="flex min-h-[38px] w-full items-center px-3 text-xs text-muted-foreground active:text-foreground"
                          >
                            {showAllProjects ? '收起项目' : `展开全部 ${model.projects.length} 个项目`}
                          </button>
                        )}
                      </div>
                    </section>
                  )}

                  <section aria-label="最近" className="flex flex-col gap-1">
                    <h2 className="px-3 text-xs font-medium text-muted-foreground">最近</h2>
                    {sessionsLoading && visibleRecents.length === 0 ? (
                      <div aria-busy="true" aria-label="正在加载会话列表" className="flex flex-col gap-2 px-2 py-1">
                        {['w-3/4', 'w-3/5', 'w-4/5', 'w-2/3'].map((width, index) => (
                          <div key={index} className={cn('h-9 animate-pulse rounded-xl bg-secondary/55', width)} />
                        ))}
                      </div>
                    ) : visibleRecents.length > 0 ? (
                      <div className="flex flex-col gap-0">
                        {visibleRecents.map((entry) =>
                          renderSessionRow(entry.serviceId, entry.session, false, entry.projectName),
                        )}
                        {model.recents.length > recentsLimit && (
                          <button
                            type="button"
                            onClick={() => setRecentsLimit((limit) => limit + 12)}
                            className="flex min-h-[38px] w-full items-center px-3 text-xs text-muted-foreground active:text-foreground"
                          >
                            查看更多
                          </button>
                        )}
                      </div>
                    ) : (
                      <p className="px-3 py-2 text-xs text-muted-foreground">暂无最近会话</p>
                    )}
                  </section>
                </div>

                {/* 底部固定设置入口 */}
                {onOpenSettings && (
                  <div className="shrink-0 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                    <button
                      type="button"
                      onClick={() => {
                        onClose()
                        onOpenSettings('general')
                      }}
                      className="flex min-h-[42px] w-full items-center gap-2 rounded-xl px-3 text-left text-[15px] text-muted-foreground transition-colors active:bg-secondary active:text-foreground"
                    >
                      <Settings className="size-[18px] shrink-0" />
                      <span>设置</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </aside>
      </div>

      {/* 移动端会话/项目轻操作弹窗（重命名、删除确认、详情） */}
      <Dialog
        open={dialog !== null}
        onOpenChange={(next) => {
          if (!next && !dialogBusy) setDialog(null)
        }}
      >
        <DialogContent
          className={cn(
            'w-[min(calc(100vw-32px),360px)] rounded-2xl p-4',
            (dialog?.kind === 'project-details' || dialog?.kind === 'session-details') && 'overflow-y-auto',
          )}
          onOpenAutoFocus={(event) => {
            if (
              (dialog?.kind === 'project-details' || dialog?.kind === 'session-details') &&
              event.target instanceof HTMLElement
            ) {
              event.preventDefault()
              event.target.focus({ preventScroll: true })
            }
          }}
          onCloseAutoFocus={(event) => {
            const trigger = detailsReturnFocus.current
            detailsReturnFocus.current = null
            if (trigger?.isConnected) {
              event.preventDefault()
              trigger.focus()
            }
          }}
        >
          {dialog?.kind === 'rename-session' || dialog?.kind === 'rename-project' ? (
            <form
              onSubmit={(event) => {
                event.preventDefault()
                void submitDialog()
              }}
              className="space-y-4"
            >
              <DialogHeader>
                <DialogTitle>{dialog.kind === 'rename-project' ? '重命名项目' : '重命名会话'}</DialogTitle>
              </DialogHeader>
              <Input
                aria-label={dialog.kind === 'rename-project' ? '项目名称' : '会话名称'}
                value={dialogInput}
                onChange={(event) => setDialogInput(event.target.value)}
                disabled={dialogBusy}
                className="h-10 text-base"
              />
              {dialogError && (
                <p role="alert" className="text-xs text-destructive">
                  {dialogError}
                </p>
              )}
              <DialogFooter className="flex-row justify-end gap-2">
                <Button type="button" variant="outline" disabled={dialogBusy} onClick={() => setDialog(null)}>
                  取消
                </Button>
                <Button type="submit" disabled={dialogBusy || !dialogInput.trim()}>
                  <CrossfadeText reserve={['保存中…', '保存']}>{dialogBusy ? '保存中…' : '保存'}</CrossfadeText>
                </Button>
              </DialogFooter>
            </form>
          ) : dialog?.kind === 'delete-session' ? (
            <div className="space-y-4">
              <DialogHeader>
                <DialogTitle>删除会话？</DialogTitle>
                <DialogDescription>
                  将永久删除会话「{formatSessionTitle(dialog.session)}」，删除后无法恢复。
                </DialogDescription>
              </DialogHeader>
              {dialogError && (
                <p role="alert" className="text-xs text-destructive">
                  {dialogError}
                </p>
              )}
              <DialogFooter className="flex-row justify-end gap-2">
                <Button type="button" variant="outline" disabled={dialogBusy} onClick={() => setDialog(null)}>
                  取消
                </Button>
                <Button type="button" variant="destructive" disabled={dialogBusy} onClick={() => void submitDialog()}>
                  <CrossfadeText reserve={['删除中…', '确认删除']}>{dialogBusy ? '删除中…' : '确认删除'}</CrossfadeText>
                </Button>
              </DialogFooter>
            </div>
          ) : dialog?.kind === 'project-details' ? (
            <div className="space-y-3">
              <DialogHeader>
                <DialogTitle>项目详情</DialogTitle>
                <DialogDescription className="[overflow-wrap:anywhere]">{dialog.project.name}</DialogDescription>
              </DialogHeader>
              <ProjectDetails project={dialog.project} />
              {dialog.offline && <p className="text-xs text-muted-foreground">远程未连接，列表来自上次同步。</p>}
              <DialogFooter className="flex-row justify-end">
                <Button type="button" variant="outline" onClick={() => setDialog(null)}>
                  关闭
                </Button>
              </DialogFooter>
            </div>
          ) : dialog?.kind === 'session-details' ? (
            <div className="space-y-3">
              <DialogHeader>
                <DialogTitle>会话详情</DialogTitle>
                <DialogDescription className="[overflow-wrap:anywhere]">
                  {formatSessionTitle(dialog.session, { full: true })}
                </DialogDescription>
              </DialogHeader>
              <dl className="space-y-2 text-xs">
                {dialog.projectName && (
                  <div>
                    <dt className="text-muted-foreground">所属项目</dt>
                    <dd className="mt-1 text-foreground [overflow-wrap:anywhere]">{dialog.projectName}</dd>
                  </div>
                )}
                <div>
                  <dt className="text-muted-foreground">工作路径</dt>
                  <dd className="mt-1 select-text [overflow-wrap:anywhere]">{dialog.session.cwd}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">消息数</dt>
                  <dd className="mt-1 tabular-nums text-foreground">{dialog.session.messageCount}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">会话文件</dt>
                  <dd className="mt-1 font-mono text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
                    {dialog.session.path}
                  </dd>
                </div>
              </dl>
              {dialog.offline && <p className="text-xs text-muted-foreground">远程未连接，列表来自上次同步。</p>}
              <DialogFooter className="flex-row justify-end">
                <Button type="button" variant="outline" onClick={() => setDialog(null)}>
                  关闭
                </Button>
              </DialogFooter>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  )
}
