import { useId, useState } from 'react'
import { FolderPlus, Plus, Search, SquarePen } from 'lucide-react'
import type { ClientService } from '@pi-meme/contracts/host'
import type { SidebarPreferences, SidebarPreferencesPatch } from '@pi-meme/contracts/settings'
import { BrandMark } from '@pi-meme/ui/components/brand-mark'
import { Button } from '@pi-meme/ui/components/ui/button'
import { ProjectItem } from '@pi-meme/workspace/ui/sidebar/project-item'
import { SessionItem } from '@pi-meme/workspace/ui/sidebar/session-item'
import { SidebarMenus } from '@pi-meme/workspace/ui/sidebar/sidebar-menus'
import {
  SidebarPreferencesMenu,
  SidebarSection,
  SidebarSortable,
  type SidebarDragProps,
} from '@pi-meme/workspace/ui/sidebar/sidebar-controls'
import type {
  buildSidebarModel,
  SidebarEntry,
  SidebarProjectEntry,
  SidebarSessionEntry,
} from '@pi-meme/workspace/ui/sidebar/sidebar-model'
import { serviceLabel, servicePaused, serviceStatus, type ServiceController, type ServiceRegistry } from './service-ui'
import { RemoteProjectDetails } from './remote-project-details'

export function MultiServiceSidebar({
  services,
  registry,
  controllers,
  activeId,
  model,
  preferences,
  preferencesLoaded = true,
  preferenceError,
  sessionsLoading = false,
  onPreferencesChange,
  onSearch,
  onActivate,
  onSettings: _onSettings,
}: {
  services: ClientService[]
  registry: ServiceRegistry
  controllers: Map<string, ServiceController>
  activeId: string
  model: ReturnType<typeof buildSidebarModel>
  preferences: SidebarPreferences
  preferencesLoaded?: boolean
  preferenceError: string
  sessionsLoading?: boolean
  onPreferencesChange: (patch: SidebarPreferencesPatch) => void
  onSearch: () => void
  onActivate: (id: string, work: (controller: ServiceController) => Promise<boolean>) => void
  onSettings: () => void
}) {
  const pauseNoticeId = useId()
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [recentsLimit, setRecentsLimit] = useState(8)
  const [all, setAll] = useState<Set<string>>(() => new Set())
  const [showAllProjects, setShowAllProjects] = useState(false)
  const active = controllers.get(activeId)
  const servicesById = new Map(services.map((service) => [service.id, service]))
  const manual = preferences.sortMode === 'manual'
  const activeService = servicesById.get(activeId)
  const activePaused = activeService ? servicePaused(activeService) : false
  const sourceFor = (service: ClientService, path: string) =>
    service.local
      ? undefined
      : {
          label: serviceLabel(service),
          description: `${serviceLabel(service)} · ${service.transport === 'ssh' ? 'SSH' : 'HTTPS'} · ${serviceStatus(service)}\n${path}`,
          connected: service.clientStatus === 'connected',
          disabledReason:
            service.clientStatus !== 'connected'
              ? servicePaused(service)
                ? '连接已暂停，请先恢复连接'
                : '远程未连接，请连接后操作'
              : undefined,
        }
  const toggle = (key: string, setter: typeof setExpanded) =>
    setter((previous) => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  const saveOrder = (listKey: string, keys: string[]) => onPreferencesChange({ orders: { [listKey]: keys } })
  const markUnreadFor = (serviceId: string, sessionPath: string) => {
    const service = servicesById.get(serviceId)
    if (!service || service.clientStatus !== 'connected') return
    const controller = controllers.get(serviceId)
    const snapshot = controller?.sessions ?? service.sessions
    const targetSession = snapshot
      ? [
          ...snapshot.recents,
          ...(snapshot.standaloneSessions ?? []),
          ...snapshot.projects.flatMap((project) => project.sessions),
        ].find((item) => item.path === sessionPath)
      : undefined
    const ref =
      targetSession?.attention?.session ??
      (service.hostId && targetSession?.id ? { hostId: service.hostId, sessionId: targetSession.id } : undefined)
    if (!ref) return
    const bridge = registry.get(serviceId).bridge
    void bridge
      .markSessionUnread(ref)
      .then(() => registry.refresh(serviceId))
      .catch(() => {})
  }

  const renderSession = (entry: SidebarSessionEntry, pinned: boolean, dragProps?: SidebarDragProps) => {
    const { serviceId, session } = entry
    const service = servicesById.get(serviceId)!
    const controller = controllers.get(serviceId)
    const snapshot = controller?.sessions ?? service.sessions
    const activePath = controller?.switchingToPath ?? snapshot?.activeSessionPath
    const source = sourceFor(service, session.sourceProjectCwd ?? session.cwd)
    const projectCwd =
      session.workspaceKind === 'standalone' ? undefined : (session.sourceProjectCwd ?? session.cwd) || undefined
    return (
      <SidebarMenus
        canOpenProject={service.local && registry.get(serviceId).nativePlatformAvailable}
        bridge={registry.get(serviceId).bridge}
        pinnedPaths={snapshot?.pinnedPaths ?? []}
        disabledReason={source?.disabledReason}
        onNewSession={(cwd) => onActivate(serviceId, (chat) => chat.newSessionInProject(cwd))}
        onTogglePin={(path) => void controller?.togglePin(path)}
        onMarkUnread={(path) => markUnreadFor(serviceId, path)}
        onChanged={async () => {
          await controller?.refreshMenu()
        }}
        onDeleted={async (result) => {
          await controller?.applyMenuDeletion(result)
        }}
      >
        <div data-service-id={serviceId}>
          <SessionItem
            source={source}
            dragProps={dragProps}
            session={session}
            projectName={entry.projectName}
            projectCwd={projectCwd}
            variant={pinned ? 'pinned' : 'recent'}
            isActive={
              activeId === serviceId &&
              (activePath ? activePath === session.path : snapshot?.activeSessionId === session.id)
            }
            isPinned={pinned}
            onSwitchSession={(path) => onActivate(serviceId, (chat) => chat.switchSession(path))}
            onTogglePin={(path) => void controller?.togglePin(path)}
            onMarkUnread={() => markUnreadFor(serviceId, session.path)}
            onPrefetchSession={(path) => {
              if (service.clientStatus === 'connected') {
                const bridge = registry.get(serviceId).bridge
                void bridge.prefetchSession(path).catch(() => {})
              }
            }}
          />
        </div>
      </SidebarMenus>
    )
  }
  const renderProject = (entry: SidebarProjectEntry, pinned: boolean, dragProps: SidebarDragProps) => {
    const { serviceId, project, key } = entry
    const service = servicesById.get(serviceId)!
    const controller = controllers.get(serviceId)
    const snapshot = controller?.sessions ?? service.sessions
    const selected = activeId === serviceId
    const source = sourceFor(service, project.cwd)
    const openNewSession = (cwd: string) => {
      setExpanded((previous) => new Set(previous).add(key))
      onActivate(serviceId, (chat) => chat.newSessionInProject(cwd))
    }
    return (
      <SidebarMenus
        canOpenProject={service.local && registry.get(serviceId).nativePlatformAvailable}
        remoteProjectDetails={
          !service.local ? <RemoteProjectDetails service={service} project={project} registry={registry} /> : undefined
        }
        bridge={registry.get(serviceId).bridge}
        pinnedPaths={snapshot?.pinnedPaths ?? []}
        disabledReason={source?.disabledReason}
        onNewSession={openNewSession}
        onTogglePin={(path) => void controller?.togglePin(path)}
        onMarkUnread={(path) => markUnreadFor(serviceId, path)}
        onChanged={async () => {
          await controller?.refreshMenu()
          await registry.refresh(serviceId)
        }}
        onDeleted={async (result) => {
          await controller?.applyMenuDeletion(result)
          await registry.refresh(serviceId)
        }}
      >
        <div className="min-w-0" data-service-id={serviceId}>
          <ProjectItem
            serviceId={serviceId}
            source={source}
            dragProps={dragProps}
            project={project}
            cwd={selected ? (controller?.connection.sourceProjectCwd ?? controller?.connection.cwd ?? '') : ''}
            isExpanded={expanded.has(key)}
            isPinned={pinned}
            isItemsExpandedAll={all.has(key)}
            pinnedSet={new Set(snapshot?.pinnedPaths ?? [])}
            activeSessionId={selected ? snapshot?.activeSessionId : undefined}
            activeSessionPath={selected ? (controller?.switchingToPath ?? snapshot?.activeSessionPath) : undefined}
            onToggle={() => toggle(key, setExpanded)}
            onToggleItems={() => toggle(key, setAll)}
            onNewSessionInProject={openNewSession}
            onSelectProject={
              preferences.groupMode === 'merged' && !pinned
                ? (cwd) => onActivate(serviceId, (chat) => chat.selectLocation({ kind: 'project', cwd }))
                : undefined
            }
            sortable={{
              serviceId,
              enabled: manual,
              onReorder: (keys) => saveOrder(`project:${key}`, keys),
            }}
            onTogglePin={(path) => void controller?.togglePin(path)}
            onMarkUnread={(path) => markUnreadFor(serviceId, path)}
            onSwitchSession={(path) => onActivate(serviceId, (chat) => chat.switchSession(path))}
            onPrefetchSession={(path) => {
              if (service.clientStatus === 'connected') {
                const bridge = registry.get(serviceId).bridge
                void bridge.prefetchSession(path).catch(() => {})
              }
            }}
          />
        </div>
      </SidebarMenus>
    )
  }
  const renderEntry = (entry: SidebarEntry, listKey: string, keys: string[], pinned = false) => (
    <SidebarSortable
      key={entry.key}
      itemKey={entry.key}
      listKey={listKey}
      keys={keys}
      enabled={listKey === 'recents' ? manual : preferencesLoaded}
      onReorder={(next) => saveOrder(listKey, next)}
    >
      {entry.kind === 'project'
        ? (dragProps) => renderProject(entry, pinned, dragProps)
        : (dragProps) => renderSession(entry, pinned, dragProps)}
    </SidebarSortable>
  )
  const visibleProjects = showAllProjects
    ? model.projects
    : model.projects.filter(
        ({ serviceId, project }, index) =>
          index < 5 ||
          (serviceId === activeId && project.cwd === (active?.connection.sourceProjectCwd ?? active?.connection.cwd)) ||
          project.sessions.some((session) => session.running),
      )
  const visibleRecents = model.recents.filter(
    ({ serviceId, session }, index) =>
      index < recentsLimit ||
      session.running ||
      (serviceId === activeId &&
        (session.id === active?.connection.sessionKey || session.path === active?.connection.sessionFile)),
  )
  const projectKeys = model.projects.map((entry) => entry.key)
  const pinnedKeys = model.pinned.map((entry) => entry.key)
  const recentKeys = model.recents.map((entry) => entry.key)
  const hiddenProjectsCount = model.projects.length - visibleProjects.length
  const showProjectsToggle = showAllProjects ? model.projects.length > 5 : hiddenProjectsCount > 0
  const hiddenRecentsCount = model.recents.length - visibleRecents.length
  const showRecentsToggle = recentsLimit > 8 || hiddenRecentsCount > 0
  const showInitialLoading = sessionsLoading && !model.pinned.length && !model.projects.length && !model.recents.length
  const toggleSection = (id: keyof SidebarPreferences['collapsed']) =>
    onPreferencesChange({ collapsed: { [id]: !preferences.collapsed[id] } })
  const hasPinned = model.pinned.length > 0
  const preferencesMenu = (
    <SidebarPreferencesMenu preferences={preferences} disabled={!preferencesLoaded} onChange={onPreferencesChange} />
  )

  return (
    <aside
      aria-label="侧边栏"
      className="appearance-sidebar flex h-full w-full flex-col border-r border-border bg-card/60 select-none"
    >
      <div className="flex h-10 shrink-0 items-center justify-between pl-5 pr-[calc(var(--scrollbar-size)+0.5rem)] text-xs font-semibold">
        <div className="flex items-center gap-2">
          <BrandMark size={20} />
          Pi meme
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="搜索聊天"
          onClick={onSearch}
          className="size-7 text-muted-foreground hover:text-foreground cursor-pointer"
        >
          <Search className="size-3.5" />
        </Button>
      </div>
      <div className="px-3 py-1.5">
        <button
          type="button"
          onClick={() => onActivate(activeId, (chat) => chat.newSession())}
          disabled={activePaused}
          aria-describedby={activePaused ? pauseNoticeId : undefined}
          className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-xs font-medium text-foreground transition-colors duration-200 ease-out hover:bg-secondary/70 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer text-left group"
        >
          <SquarePen className="size-4 text-foreground/80 shrink-0 group-hover:text-primary transition-colors" />
          <span>新聊天</span>
        </button>
        {activePaused && (
          <p id={pauseNoticeId} role="status" className="px-2 py-1 text-xs text-muted-foreground">
            连接已暂停，请在「设置 → 远程」中恢复。
          </p>
        )}
      </div>
      {preferenceError && (
        <p role="alert" className="px-3 text-xs text-destructive">
          {preferenceError}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto pl-3 pr-1.5 [scrollbar-gutter:stable]">
        {showInitialLoading ? (
          <div className="ui-loading-delayed space-y-4 py-3 px-1 animate-pulse">
            <div className="space-y-2">
              <div className="h-3 w-10 bg-secondary/80 rounded" />
              <div className="h-7 w-full bg-secondary/40 rounded-lg" />
            </div>
            <div className="space-y-2 pt-2">
              <div className="h-3 w-10 bg-secondary/80 rounded" />
              <div className="h-7 w-full bg-secondary/40 rounded-lg" />
              <div className="h-7 w-full bg-secondary/30 rounded-lg" />
              <div className="h-7 w-full bg-secondary/20 rounded-lg" />
            </div>
          </div>
        ) : (
          <div className="space-y-4 py-2 w-full min-w-0">
            {hasPinned && (
              <SidebarSection
                id="pinned"
                title="已置顶"
                collapsed={preferences.collapsed.pinned}
                onToggle={() => toggleSection('pinned')}
                persistentActions={preferencesMenu}
              >
                <div className="space-y-0.5">
                  {model.pinned.map((entry) => renderEntry(entry, 'pinned', pinnedKeys, true))}
                </div>
              </SidebarSection>
            )}
            {preferences.groupMode === 'projects' && (
              <SidebarSection
                id="projects"
                title="项目列表"
                collapsed={preferences.collapsed.projects}
                onToggle={() => toggleSection('projects')}
                actions={
                  <button
                    type="button"
                    aria-label="添加项目"
                    disabled={activePaused}
                    aria-describedby={activePaused ? pauseNoticeId : undefined}
                    onClick={() =>
                      void (active?.openProjectDialog ? active.openProjectDialog() : active?.chooseDirectory())
                    }
                    className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors duration-150 ease-out motion-reduce:transition-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <FolderPlus className="size-3.5" />
                  </button>
                }
                persistentActions={!hasPinned ? preferencesMenu : undefined}
              >
                <div className="space-y-0.5">
                  {visibleProjects.map((entry) => renderEntry(entry, 'projects', projectKeys))}
                  {showProjectsToggle && (
                    <button
                      type="button"
                      onClick={() => setShowAllProjects((value) => !value)}
                      className="flex items-center gap-1.5 rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer transition-colors duration-150 ease-out motion-reduce:transition-none w-full text-left"
                    >
                      <span>{showAllProjects ? '收起' : `再显示 ${hiddenProjectsCount} 项`}</span>
                    </button>
                  )}
                </div>
              </SidebarSection>
            )}
            <SidebarSection
              id="recents"
              title="会话列表"
              collapsed={preferences.collapsed.recents}
              onToggle={() => toggleSection('recents')}
              alwaysShowChevron
              persistentActions={
                <>
                  {!hasPinned && preferences.groupMode === 'merged' && preferencesMenu}
                  <button
                    type="button"
                    aria-label="新建会话"
                    disabled={activePaused}
                    aria-describedby={activePaused ? pauseNoticeId : undefined}
                    onClick={() => onActivate(activeId, (chat) => chat.newSession())}
                    className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors duration-150 ease-out motion-reduce:transition-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <Plus className="size-3.5" />
                  </button>
                </>
              }
            >
              <div className="space-y-0.5">
                {visibleRecents.map((entry) => renderEntry(entry, 'recents', recentKeys))}
                {showRecentsToggle && (
                  <button
                    type="button"
                    onClick={() => setRecentsLimit(hiddenRecentsCount > 0 ? model.recents.length : 8)}
                    className="flex items-center gap-1.5 rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer transition-colors duration-150 ease-out motion-reduce:transition-none w-full text-left"
                  >
                    <span>{hiddenRecentsCount > 0 ? `再显示 ${hiddenRecentsCount} 项` : '收起'}</span>
                  </button>
                )}
                {model.recents.length === 0 && !sessionsLoading && (
                  <div className="px-2 py-1.5 text-xs text-muted-foreground/60">暂无历史会话</div>
                )}
              </div>
            </SidebarSection>
          </div>
        )}
      </div>
    </aside>
  )
}
