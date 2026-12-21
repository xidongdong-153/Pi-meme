import { useId, useState } from 'react'
import { Clock, FolderPlus, LayoutGrid, Plus, Puzzle, Settings } from 'lucide-react'
import type { ClientService } from '@pi-meme/contracts/host'
import type { SidebarPreferences, SidebarPreferencesPatch } from '@pi-meme/contracts/settings'
import { cn } from '@pi-meme/ui/lib/utils'
import { ProjectItem } from '@pi-meme/workspace/ui/sidebar/project-item'
import { SessionItem } from '@pi-meme/workspace/ui/sidebar/session-item'
import { formatSessionTitle } from '@pi-meme/workspace/ui/sidebar/session-title'
import { SidebarMenus } from '@pi-meme/workspace/ui/sidebar/sidebar-menus'
import {
  SidebarPreferencesMenu,
  SidebarSection,
  SidebarSortableList,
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
  onActivate,
  onSettings,
  onSchedules,
  onPlugins,
  onPlugin,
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
  onActivate: (id: string, work: (controller: ServiceController) => Promise<boolean>) => void
  onSettings: () => void
  onSchedules?: () => void
  onPlugins?: () => void
  onPlugin?: (pluginId: string) => void
}) {
  const pauseNoticeId = useId()
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [recentsLimit, setRecentsLimit] = useState(8)
  const [all, setAll] = useState<Set<string>>(() => new Set())
  const [showAllProjects, setShowAllProjects] = useState(false)
  const active = controllers.get(activeId)
  const activeNav = active?.activeNav ?? 'chat'
  const activePluginId = active?.activePluginId
  const schedulesUnread = active?.schedulesUnread ?? false
  const pluginNavigation = active?.pluginNavigation ?? []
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
    const rawBridge = registry.get(serviceId).bridge
    const guardedBridge = {
      ...rawBridge,
      deleteSession: async (sessionPath: string) => {
        if (controller?.confirmDeleteSessions && !(await controller.confirmDeleteSessions([sessionPath]))) {
          return { deletedPaths: [], deletedKeys: [], errors: [] }
        }
        return rawBridge.deleteSession(sessionPath)
      },
      removeProject: async (cwd: string, sessionPaths: string[]) => {
        if (controller?.confirmDeleteSessions && !(await controller.confirmDeleteSessions(sessionPaths))) {
          return { deletedPaths: [], deletedKeys: [], errors: [] }
        }
        return rawBridge.removeProject(cwd, sessionPaths)
      },
    }
    return (
      <SidebarMenus
        canOpenProject={service.local && registry.get(serviceId).nativePlatformAvailable}
        bridge={guardedBridge}
        pinnedPaths={snapshot?.pinnedPaths ?? []}
        disabledReason={source?.disabledReason}
        onNewSession={(cwd) =>
          onActivate(serviceId, async (chat) => {
            const ok = await chat.newSessionInProject(cwd)
            if (ok) chat.openChat?.()
            return ok
          })
        }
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
              activeNav === 'chat' &&
              activeId === serviceId &&
              (activePath ? activePath === session.path : snapshot?.activeSessionId === session.id)
            }
            isPinned={pinned}
            onSwitchSession={(path) =>
              onActivate(serviceId, async (chat) => {
                const ok = await chat.switchSession(path)
                if (ok) chat.openChat?.()
                return ok
              })
            }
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
      onActivate(serviceId, async (chat) => {
        const ok = await chat.newSessionInProject(cwd)
        if (ok) chat.openChat?.()
        return ok
      })
    }
    const rawProjectBridge = registry.get(serviceId).bridge
    const guardedProjectBridge = {
      ...rawProjectBridge,
      deleteSession: async (sessionPath: string) => {
        if (controller?.confirmDeleteSessions && !(await controller.confirmDeleteSessions([sessionPath]))) {
          return { deletedPaths: [], deletedKeys: [], errors: [] }
        }
        return rawProjectBridge.deleteSession(sessionPath)
      },
      removeProject: async (cwd: string, sessionPaths: string[]) => {
        if (controller?.confirmDeleteSessions && !(await controller.confirmDeleteSessions(sessionPaths))) {
          return { deletedPaths: [], deletedKeys: [], errors: [] }
        }
        return rawProjectBridge.removeProject(cwd, sessionPaths)
      },
    }
    return (
      <SidebarMenus
        canOpenProject={service.local && registry.get(serviceId).nativePlatformAvailable}
        remoteProjectDetails={
          !service.local ? <RemoteProjectDetails service={service} project={project} registry={registry} /> : undefined
        }
        bridge={guardedProjectBridge}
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
                ? (cwd) =>
                    onActivate(serviceId, async (chat) => {
                      const ok = await chat.selectLocation({ kind: 'project', cwd })
                      if (ok) chat.openChat?.()
                      return ok
                    })
                : undefined
            }
            sortable={{
              serviceId,
              enabled: manual,
              onReorder: (keys) => saveOrder(`project:${key}`, keys),
            }}
            onTogglePin={(path) => void controller?.togglePin(path)}
            onMarkUnread={(path) => markUnreadFor(serviceId, path)}
            onSwitchSession={(path) =>
              onActivate(serviceId, async (chat) => {
                const ok = await chat.switchSession(path)
                if (ok) chat.openChat?.()
                return ok
              })
            }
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
  const entryLabel = (entry: SidebarEntry) =>
    entry.kind === 'project' ? entry.project.name : formatSessionTitle(entry.session)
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
    <aside aria-label="侧边栏" className="flex h-full w-full flex-col bg-transparent select-none">
      <div className="shrink-0 space-y-1 px-3 pt-2 pb-1.5">
        <button
          type="button"
          onClick={() =>
            onActivate(activeId, async (chat) => {
              const ok = await chat.newSession()
              if (ok) chat.openChat?.()
              return ok
            })
          }
          disabled={activePaused}
          aria-describedby={activePaused ? pauseNoticeId : undefined}
          className="flex h-8 w-full items-center gap-2 rounded-lg border border-border/50 bg-secondary/75 px-2.5 text-left text-xs font-medium text-foreground transition-colors duration-150 ease-out hover:bg-secondary disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer group"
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
              'flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs transition-colors duration-150 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
              activeNav === 'schedules'
                ? 'bg-secondary font-medium text-foreground'
                : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
            )}
          >
            <Clock className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">定时任务</span>
            {schedulesUnread && <span aria-label="有未读结果" className="size-1.5 shrink-0 rounded-full bg-blue-500" />}
          </button>
        )}
        {onPlugins && (
          <button
            type="button"
            aria-current={activeNav === 'customization' ? 'page' : undefined}
            onClick={onPlugins}
            className={cn(
              'flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs transition-colors duration-150 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
              activeNav === 'customization'
                ? 'bg-secondary font-medium text-foreground'
                : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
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
                'flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs transition-colors duration-150 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                current
                  ? 'bg-secondary font-medium text-foreground'
                  : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
              )}
            >
              <span className="flex size-3.5 shrink-0 items-center justify-center [&>svg]:size-3.5">
                {entry.icon ?? <Puzzle className="size-3.5" />}
              </span>
              <span className="min-w-0 flex-1 truncate">{entry.title}</span>
            </button>
          )
        })}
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
                <SidebarSortableList
                  entries={model.pinned}
                  getKey={(entry) => entry.key}
                  allKeys={pinnedKeys}
                  enabled={preferencesLoaded}
                  getLabel={entryLabel}
                  onReorder={(next) => saveOrder('pinned', next)}
                  renderItem={(entry, dragProps) =>
                    entry.kind === 'project'
                      ? renderProject(entry, true, dragProps)
                      : renderSession(entry, true, dragProps)
                  }
                />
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
                <SidebarSortableList
                  entries={visibleProjects}
                  getKey={(entry) => entry.key}
                  allKeys={projectKeys}
                  enabled={preferencesLoaded}
                  getLabel={entryLabel}
                  onReorder={(next) => saveOrder('projects', next)}
                  renderItem={(entry, dragProps) => renderProject(entry, false, dragProps)}
                  footer={
                    showProjectsToggle && (
                      <button
                        type="button"
                        onClick={() => setShowAllProjects((value) => !value)}
                        className="flex items-center gap-1.5 rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer transition-colors duration-150 ease-out motion-reduce:transition-none w-full text-left"
                      >
                        <span>{showAllProjects ? '收起' : `再显示 ${hiddenProjectsCount} 项`}</span>
                      </button>
                    )
                  }
                />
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
                    onClick={() =>
                      onActivate(activeId, async (chat) => {
                        const ok = await chat.newSession()
                        if (ok) chat.openChat?.()
                        return ok
                      })
                    }
                    className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors duration-150 ease-out motion-reduce:transition-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <Plus className="size-3.5" />
                  </button>
                </>
              }
            >
              <SidebarSortableList
                entries={visibleRecents}
                getKey={(entry) => entry.key}
                allKeys={recentKeys}
                enabled={manual}
                getLabel={entryLabel}
                onReorder={(next) => saveOrder('recents', next)}
                renderItem={(entry, dragProps) => renderSession(entry, false, dragProps)}
                footer={
                  <>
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
                  </>
                }
              />
            </SidebarSection>
          </div>
        )}
      </div>
      <div className="shrink-0 px-3 py-2">
        <button
          type="button"
          data-settings-trigger=""
          onClick={onSettings}
          className="flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs text-muted-foreground transition-colors duration-150 ease-out hover:bg-secondary/60 hover:text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <Settings className="size-3.5 shrink-0" />
          <span>设置</span>
        </button>
      </div>
    </aside>
  )
}
