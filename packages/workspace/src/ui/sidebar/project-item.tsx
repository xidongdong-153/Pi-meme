import { SidebarMoreMenu, SidebarRowMenu, type MenuTarget } from './sidebar-menus'
import { Folder, FolderOpen, Globe, Plus } from 'lucide-react'
import type { SidebarSource } from './sidebar-source'
import { cn } from '@pi-meme/ui/lib/utils'
import type { PiProjectGroup } from '@pi-meme/contracts/sessions'
import { SessionItem } from './session-item'
import { SidebarTitle } from './sidebar-title'
import { SidebarSortable, type SidebarDragProps } from './sidebar-controls'
import { sidebarItemKey } from './sidebar-model'

export type ProjectItemProps = {
  project: PiProjectGroup
  serviceId?: string
  source?: SidebarSource
  cwd: string
  isExpanded: boolean
  isPinned: boolean
  isItemsExpandedAll: boolean
  pinnedSet?: Set<string>
  activeSessionId?: string
  activeSessionPath?: string
  onSelectProject?: (cwd: string) => void
  dragProps?: SidebarDragProps
  sortable?: { serviceId: string; enabled: boolean; onReorder: (keys: string[]) => void }
  onToggle: () => void
  onToggleItems: () => void
  onNewSessionInProject: (cwd: string) => void
  onTogglePin: (path: string) => void
  onMarkUnread?: (sessionPath: string) => void
  onSwitchSession: (path: string) => void
  onPrefetchSession: (path: string) => void
}

export function ProjectItem({
  project,
  serviceId: explicitServiceId,
  source,
  cwd,
  isExpanded,
  isPinned: _isPinned,
  isItemsExpandedAll,
  pinnedSet,
  activeSessionId,
  activeSessionPath,
  onToggle,
  onSelectProject,
  dragProps,
  sortable,
  onToggleItems,
  onNewSessionInProject,
  onTogglePin,
  onMarkUnread,
  onSwitchSession,
  onPrefetchSession,
}: ProjectItemProps) {
  const target: MenuTarget = { kind: 'project', project }
  const isCurrentCwd = project.cwd === cwd
  const sessionThreshold = 5
  const visibleSessions = isItemsExpandedAll
    ? project.sessions
    : project.sessions.filter(
        (session, index) =>
          index < sessionThreshold ||
          session.running ||
          session.path === activeSessionPath ||
          session.id === activeSessionId,
      )
  const hiddenSessionsCount = project.sessions.length - visibleSessions.length
  const showExpandToggle = isItemsExpandedAll ? project.sessions.length > sessionThreshold : hiddenSessionsCount > 0
  const isContentVisible = !onSelectProject && isExpanded && project.sessions.length > 0
  const serviceId = explicitServiceId ?? sortable?.serviceId ?? 'local'
  const sessionKeys = project.sessions.map((session) => sidebarItemKey(serviceId, 'session', session.path))

  return (
    <div key={project.cwd} className="space-y-0.5">
      <SidebarRowMenu target={target}>
        <div
          {...dragProps}
          className={cn(
            'group sidebar-row-fade relative flex w-full min-w-0 items-center rounded-lg px-2 py-1.5 text-xs transition-colors duration-150 ease-out motion-reduce:transition-none cursor-pointer',
            isCurrentCwd
              ? 'bg-secondary/50 font-semibold text-foreground'
              : 'text-foreground/90 hover:bg-secondary/45 hover:text-foreground',
            'has-[[data-state=open]]:bg-secondary/45 has-[[data-state=open]]:text-foreground',
            source && !source.connected && 'opacity-65',
            dragProps?.draggable && 'cursor-grab active:cursor-grabbing',
          )}
          data-project-cwd={project.cwd}
        >
          <button
            type="button"
            onClick={() => (onSelectProject ? onSelectProject(project.cwd) : onToggle())}
            aria-expanded={onSelectProject ? undefined : isExpanded}
            className="sidebar-title-fade flex min-w-0 flex-1 items-center gap-2 overflow-hidden text-left rounded cursor-[inherit] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            {!onSelectProject && isExpanded ? (
              <FolderOpen
                data-project-folder-icon
                aria-hidden="true"
                className="size-3.5 shrink-0 text-muted-foreground"
              />
            ) : (
              <Folder data-project-folder-icon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <SidebarTitle className="font-semibold">{project.name}</SidebarTitle>
          </button>

          {source && (
            <span
              data-project-source-label
              className="ml-1.5 inline-flex max-w-[96px] shrink-0 items-center justify-end gap-1 overflow-hidden text-[0.625rem] font-normal text-muted-foreground pointer-events-none transition-[max-width,opacity,margin] duration-150 ease-out motion-reduce:transition-none group-hover:ml-0 group-hover:max-w-0 group-hover:opacity-0 group-has-[:focus-visible]:ml-0 group-has-[:focus-visible]:max-w-0 group-has-[:focus-visible]:opacity-0 group-has-[[data-state=open]]:ml-0 group-has-[[data-state=open]]:max-w-0 group-has-[[data-state=open]]:opacity-0"
            >
              <span className="truncate">{source.label}</span>
              <span
                role="img"
                aria-label={`远程：${source.label}`}
                className={cn(
                  'inline-flex size-4 shrink-0 items-center justify-center',
                  source.connected ? 'text-primary' : 'text-muted-foreground/70',
                )}
              >
                <Globe aria-hidden="true" className="size-3.5" />
              </span>
            </span>
          )}

          {/* 悬浮操作按钮组：hover/focus-visible/open 时浮现，顺序为 ⋮ 与 + */}
          <div
            data-sidebar-drag-ignore
            draggable={false}
            className={cn(
              'absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5',
              'opacity-0 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 group-has-[[data-state=open]]:opacity-100',
              'pointer-events-none group-hover:pointer-events-auto group-has-[:focus-visible]:pointer-events-auto group-has-[[data-state=open]]:pointer-events-auto',
              'transition-opacity duration-150 ease-out motion-reduce:transition-none',
            )}
          >
            <SidebarMoreMenu target={target} className="opacity-100" />
            <button
              type="button"
              disabled={Boolean(source?.disabledReason)}
              aria-label={`在项目中新建会话：${project.name}`}
              onClick={(event) => {
                event.stopPropagation()
                onNewSessionInProject(project.cwd)
              }}
              className="inline-flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary/80 hover:text-foreground cursor-pointer transition-colors duration-150 ease-out motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <Plus className="size-3.5" />
            </button>
          </div>
        </div>
      </SidebarRowMenu>

      {/* 展开的会话列表：无左侧竖线，缩进对齐项目名，默认展示前 5 项 */}
      {!onSelectProject && (
        <div
          aria-hidden={!isContentVisible}
          inert={!isContentVisible}
          className={cn(
            'grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
            isContentVisible ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
          )}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="space-y-0.5 pl-5 py-0.5">
              {visibleSessions.map((session) => (
                <SidebarSortable
                  key={session.path}
                  itemKey={sidebarItemKey(serviceId, 'session', session.path)}
                  listKey={`project:${sidebarItemKey(serviceId, 'project', project.cwd)}`}
                  keys={sessionKeys}
                  enabled={sortable?.enabled ?? false}
                  onReorder={(keys) => sortable?.onReorder(keys)}
                >
                  {(sessionDragProps) => (
                    <SessionItem
                      dragProps={sessionDragProps}
                      session={session}
                      variant="project"
                      projectName={project.name}
                      projectCwd={project.cwd}
                      source={source}
                      isActive={activeSessionId === session.id || activeSessionPath === session.path}
                      isPinned={pinnedSet?.has(session.path) ?? false}
                      onSwitchSession={onSwitchSession}
                      onTogglePin={onTogglePin}
                      onMarkUnread={onMarkUnread ? () => onMarkUnread(session.path) : undefined}
                      onPrefetchSession={onPrefetchSession}
                    />
                  )}
                </SidebarSortable>
              ))}

              {/* 项目内部展开/收起更多会话 */}
              {showExpandToggle && (
                <button
                  type="button"
                  onClick={() => onToggleItems()}
                  className="flex items-center gap-1.5 rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer transition-colors duration-150 ease-out motion-reduce:transition-none w-full text-left"
                >
                  <span>{isItemsExpandedAll ? '收起' : `再显示 ${hiddenSessionsCount} 项`}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
