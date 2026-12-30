import { SidebarMenus, type SidebarMenuBridge } from './sidebar-menus'
import type { SettingsBridge, WorkspaceBridge, WorkspaceDeletionResult } from '@pi-meme/contracts/desktop'
import { useMemo, useState, type ReactNode } from 'react'
import { Clock, LayoutGrid, Plus, Puzzle, Settings } from 'lucide-react'
import type { PiSessionsSnapshot } from '@pi-meme/contracts/sessions'
import { Button } from '@pi-meme/ui/components/ui/button'
import { cn } from '@pi-meme/ui/lib/utils'
import { buildSidebarModel, sidebarManualOrders } from './sidebar-model'
import { SidebarPreferencesMenu } from './sidebar-controls'
import { SessionSearchDialog } from './session-search-dialog'
import { useSidebarManualOrders, useSidebarPreferences } from './use-sidebar-preferences'
import { PinnedSection } from './pinned-section'
import { ProjectsSection } from './projects-section'
import { RecentsSection } from './recents-section'

export type SidebarProps = {
  canOpenProject: boolean
  serviceId?: string
  searchEnabled?: boolean
  searchOpen?: boolean
  onSearchOpenChange?: (open: boolean) => void
  searchShortcutLabel?: string
  searchHistory?: WorkspaceBridge['searchSessions']
  sidebarSettingsBridge?: Pick<SettingsBridge, 'getSettings' | 'saveSidebarPreferences'>
  onSelectProject: (cwd: string) => void
  menuBridge: SidebarMenuBridge
  onMenuChanged: () => Promise<void>
  onMenuDeleted: (result: WorkspaceDeletionResult) => Promise<void>
  projectName: string
  cwd: string
  ready: boolean
  status: string
  /** Desktop 内置 Pi 运行时版本 */
  piVersion?: string
  sessionsSnapshot: PiSessionsSnapshot | null
  sessionsLoading: boolean
  activeSessionId?: string
  activeSessionPath?: string
  /** 切换会话期间的乐观目标路径，用于立即高亮 */
  switchingToPath?: string | null
  onCollapse?: () => void
  onDirectory: () => void
  onNewSession: () => void
  onNewSessionInProject: (targetCwd: string) => void
  onSwitchSession: (sessionPath: string) => void
  onTogglePin: (targetPath: string) => void
  onMarkUnread?: (sessionPath: string) => void
  onPrefetchSession: (sessionPath: string) => void
  onSettings: () => void
  activeNav?: 'chat' | 'schedules' | 'customization' | 'plugin'
  activePluginId?: string
  schedulesUnread?: boolean
  onSchedules?: () => void
  onPlugins?: () => void
  pluginNavigation?: ReadonlyArray<{ pluginId: string; title: string; icon?: ReactNode }>
  onPlugin?: (pluginId: string) => void
}

export function Sidebar({
  canOpenProject,
  serviceId = 'local',
  searchEnabled: _searchEnabled = true,
  searchOpen: controlledSearchOpen,
  onSearchOpenChange,
  searchShortcutLabel,
  searchHistory: loadSessionMatches,
  sidebarSettingsBridge,
  menuBridge,
  onMenuChanged,
  onMenuDeleted,
  projectName: _projectName,
  cwd,
  ready,
  status,
  sessionsSnapshot,
  sessionsLoading,
  activeSessionId,
  activeSessionPath,
  switchingToPath,
  onCollapse: _onCollapse,
  onDirectory,
  onNewSession,
  onNewSessionInProject,
  onSwitchSession,
  onTogglePin,
  onMarkUnread,
  onPrefetchSession,
  onSettings,
  activeNav = 'chat',
  activePluginId,
  schedulesUnread = false,
  onSchedules,
  onPlugins,
  pluginNavigation = [],
  onPlugin,
}: SidebarProps) {
  // 切换中使用乐观路径，否则使用实际路径
  const effectiveActivePath = switchingToPath ?? activeSessionPath
  const [localSearchOpen, setLocalSearchOpen] = useState(false)
  const searchOpen = controlledSearchOpen ?? localSearchOpen
  const setSearchOpen = onSearchOpenChange ?? setLocalSearchOpen
  const searchHistory = useMemo(
    () =>
      loadSessionMatches
        ? (_serviceId: string, query: string, paths: string[]) => loadSessionMatches(query, paths)
        : undefined,
    [loadSessionMatches],
  )
  const { preferences, loaded, error, save } = useSidebarPreferences(
    sidebarSettingsBridge,
    Boolean(sidebarSettingsBridge),
  )
  const model = useMemo(
    () => buildSidebarModel(sessionsSnapshot ? [{ serviceId, snapshot: sessionsSnapshot }] : [], preferences),
    [sessionsSnapshot, serviceId, preferences],
  )
  useSidebarManualOrders(model, preferences, loaded, save)
  const [showAllProjects, setShowAllProjects] = useState(false)
  const [recentsLimit, setRecentsLimit] = useState(8)
  const [expandedProjects, setExpandedProjects] = useState<Set<string>>(() => new Set())
  const [expandedProjectItemLimits, setExpandedProjectItemLimits] = useState<Set<string>>(() => new Set())

  const toggleProject = (targetCwd: string) => {
    setExpandedProjects((prev) => {
      const next = new Set(prev)
      if (next.has(targetCwd)) {
        next.delete(targetCwd)
      } else {
        next.add(targetCwd)
      }
      return next
    })
  }

  const toggleProjectItems = (targetCwd: string) => {
    setExpandedProjectItemLimits((prev) => {
      const next = new Set(prev)
      if (next.has(targetCwd)) {
        next.delete(targetCwd)
      } else {
        next.add(targetCwd)
      }
      return next
    })
  }

  const pinnedSet = new Set(sessionsSnapshot?.pinnedPaths ?? [])
  const openNewSession = (targetCwd: string) => {
    setExpandedProjects((prev) => new Set(prev).add(targetCwd))
    onNewSessionInProject(targetCwd)
  }

  const projectProps = {
    cwd,
    pinnedSet,
    activeSessionId,
    activeSessionPath: effectiveActivePath,
    onNewSessionInProject: openNewSession,
    onSwitchSession,
    onTogglePin,
    onMarkUnread,
    onPrefetchSession,
  }
  const sortable = preferences.sortMode === 'manual'
  const onReorderSessions = (listKey: string, keys: string[]) => {
    void save({ orders: { [listKey]: keys } })
  }
  const preferencesMenu = (
    <SidebarPreferencesMenu
      preferences={preferences}
      disabled={!loaded}
      onChange={(patch) =>
        void save(
          patch.sortMode === 'manual' ? { ...patch, orders: sidebarManualOrders(model, preferences.orders) } : patch,
        )
      }
    />
  )

  const hasPinned = model.pinned.length > 0

  return (
    <SidebarMenus
      canOpenProject={canOpenProject}
      bridge={menuBridge}
      pinnedPaths={sessionsSnapshot?.pinnedPaths ?? []}
      onNewSession={openNewSession}
      onTogglePin={onTogglePin}
      onMarkUnread={onMarkUnread}
      onChanged={onMenuChanged}
      onDeleted={onMenuDeleted}
    >
      <aside className="flex h-full w-full flex-col bg-transparent select-none shrink-0" aria-label="侧边栏">
        {/* 顶部主导航（对齐 Antigravity 单侧栏风格） */}
        <div className="flex shrink-0 flex-col gap-1 px-3 pt-2 pb-2">
          <button
            type="button"
            onClick={onNewSession}
            className="flex min-h-8 w-full items-center gap-2 rounded-lg border border-border/50 bg-secondary/75 px-2 text-left text-chrome-base font-medium text-foreground transition-colors duration-150 ease-out hover:bg-secondary disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer group"
          >
            <Plus className="size-3.5 shrink-0 text-foreground/85 transition-colors group-hover:text-primary" />
            <span>新聊天</span>
          </button>
          {onSchedules && (
            <button
              type="button"
              aria-current={activeNav === 'schedules' ? 'page' : undefined}
              onClick={onSchedules}
              className={cn(
                'flex min-h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-chrome-base transition-colors duration-150 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                activeNav === 'schedules'
                  ? 'bg-secondary font-medium text-foreground'
                  : 'font-normal text-foreground/90 hover:bg-secondary/60 hover:text-foreground',
              )}
            >
              <Clock className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">定时任务</span>
              {schedulesUnread && (
                <span aria-label="有未读结果" className="size-1.5 shrink-0 rounded-full bg-blue-500" />
              )}
            </button>
          )}
          {onPlugins && (
            <button
              type="button"
              aria-current={activeNav === 'customization' ? 'page' : undefined}
              onClick={onPlugins}
              className={cn(
                'flex min-h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-chrome-base transition-colors duration-150 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                activeNav === 'customization'
                  ? 'bg-secondary font-medium text-foreground'
                  : 'font-normal text-foreground/90 hover:bg-secondary/60 hover:text-foreground',
              )}
            >
              <LayoutGrid className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">插件</span>
            </button>
          )}
          {pluginNavigation.map((entry) => {
            const current = activeNav === 'plugin' && activePluginId === entry.pluginId
            return (
              <button
                key={entry.pluginId}
                type="button"
                aria-current={current ? 'page' : undefined}
                onClick={() => onPlugin?.(entry.pluginId)}
                className={cn(
                  'flex min-h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-chrome-base transition-colors duration-150 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                  current
                    ? 'bg-secondary font-medium text-foreground'
                    : 'font-normal text-foreground/90 hover:bg-secondary/60 hover:text-foreground',
                )}
              >
                <span className="flex size-3.5 shrink-0 items-center justify-center [&>svg]:size-3.5">
                  {entry.icon ?? <Puzzle className="size-3.5" />}
                </span>
                <span className="min-w-0 flex-1 truncate">{entry.title}</span>
              </button>
            )
          })}
        </div>

        {/* 滚动区域：未连接占位 vs 置顶、项目与最近列表 */}
        <div className="flex-1 min-h-0 overflow-x-hidden overflow-y-auto pl-3 pr-2 [scrollbar-gutter:stable]">
          {!ready && !sessionsSnapshot ? (
            status === '连接中' ? (
              <div className="ui-loading-delayed flex flex-col gap-4 py-3 px-1 animate-pulse">
                <div className="flex flex-col gap-2">
                  <div className="h-3 w-10 bg-secondary/80 rounded" />
                  <div className="h-7 w-full bg-secondary/40 rounded-lg" />
                </div>
                <div className="flex flex-col gap-2 pt-2">
                  <div className="h-3 w-10 bg-secondary/80 rounded" />
                  <div className="h-7 w-full bg-secondary/40 rounded-lg" />
                  <div className="h-7 w-full bg-secondary/30 rounded-lg" />
                  <div className="h-7 w-full bg-secondary/20 rounded-lg" />
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center gap-3 py-16 px-2 text-center">
                <span className="text-chrome-sm text-muted-foreground/70">Pi 核心服务未连接</span>
                <Button
                  variant="outline"
                  size="xs"
                  onClick={onSettings}
                  className="border-border/80 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  检查设置
                </Button>
              </div>
            )
          ) : (
            <div className="flex flex-col py-2 w-full min-w-0 [&>section+section]:mt-[18px]">
              {error && (
                <div role="alert" className="mb-3 px-2 text-chrome-sm text-destructive">
                  {error}
                </div>
              )}
              <PinnedSection
                entries={model.pinned}
                collapsed={preferences.collapsed.pinned}
                onToggle={() => {
                  void save({ collapsed: { pinned: !preferences.collapsed.pinned } })
                }}
                persistentActions={preferencesMenu}
                projectProps={projectProps}
                expandedProjects={expandedProjects}
                expandedProjectItemLimits={expandedProjectItemLimits}
                toggleProject={toggleProject}
                toggleProjectItems={toggleProjectItems}
                sortable={sortable}
                reorderEnabled={loaded}
                onReorder={(keys) => onReorderSessions('pinned', keys)}
                onReorderSessions={onReorderSessions}
              />
              {preferences.groupMode === 'projects' && (
                <ProjectsSection
                  entries={model.projects}
                  collapsed={preferences.collapsed.projects}
                  onToggle={() => {
                    void save({ collapsed: { projects: !preferences.collapsed.projects } })
                  }}
                  showAllProjects={showAllProjects}
                  onToggleAllProjects={() => setShowAllProjects((value) => !value)}
                  ready={ready}
                  onDirectory={onDirectory}
                  persistentActions={!hasPinned ? preferencesMenu : undefined}
                  projectProps={projectProps}
                  expandedProjects={expandedProjects}
                  expandedProjectItemLimits={expandedProjectItemLimits}
                  toggleProject={toggleProject}
                  toggleProjectItems={toggleProjectItems}
                  sortable={sortable}
                  reorderEnabled={loaded}
                  onReorder={(keys) => onReorderSessions('projects', keys)}
                  onReorderSessions={onReorderSessions}
                />
              )}
              <RecentsSection
                entries={model.recents}
                collapsed={preferences.collapsed.recents}
                onToggle={() => {
                  void save({ collapsed: { recents: !preferences.collapsed.recents } })
                }}
                recentsLimit={recentsLimit}
                onChangeLimit={setRecentsLimit}
                activeSessionId={activeSessionId}
                activeSessionPath={effectiveActivePath}
                onSwitchSession={onSwitchSession}
                onTogglePin={onTogglePin}
                onMarkUnread={onMarkUnread}
                onPrefetchSession={onPrefetchSession}
                sessionsLoading={sessionsLoading}
                sortable={sortable}
                onReorder={(keys) => onReorderSessions('recents', keys)}
                persistentActions={
                  <>
                    {!hasPinned && preferences.groupMode === 'merged' && preferencesMenu}
                    <button
                      type="button"
                      aria-label="新建会话"
                      onClick={onNewSession}
                      className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground/80 hover:bg-secondary hover:text-foreground transition-colors duration-150 ease-out motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      <Plus className="size-3" />
                    </button>
                  </>
                }
              />
            </div>
          )}
        </div>

        {/* 底部固定设置入口 */}
        <div className="shrink-0 px-3 py-2">
          <button
            type="button"
            data-settings-trigger=""
            onClick={onSettings}
            className="flex min-h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-chrome-base font-normal text-foreground/90 transition-colors duration-150 ease-out hover:bg-secondary/60 hover:text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <Settings className="size-3.5 shrink-0" />
            <span>设置</span>
          </button>
        </div>
      </aside>
      <SessionSearchDialog
        shortcutLabel={searchShortcutLabel}
        searchHistory={searchHistory}
        open={searchOpen}
        onOpenChange={setSearchOpen}
        entries={model.sessions}
        onSelect={(entry) => onSwitchSession(entry.session.path)}
      />
    </SidebarMenus>
  )
}
