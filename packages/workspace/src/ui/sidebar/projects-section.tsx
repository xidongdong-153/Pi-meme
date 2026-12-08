import { FolderPlus } from 'lucide-react'
import type { ReactNode } from 'react'
import type { SidebarProjectEntry } from './sidebar-model'
import { SidebarSection, SidebarSortable } from './sidebar-controls'
import { ProjectItem, type ProjectItemProps } from './project-item'

export function ProjectsSection({
  entries,
  collapsed,
  onToggle,
  showAllProjects,
  onToggleAllProjects,
  ready,
  onDirectory,
  menu,
  persistentActions,
  projectProps,
  expandedProjects,
  expandedProjectItemLimits,
  toggleProject,
  toggleProjectItems,
  onSelectProject,
  sortable,
  reorderEnabled,
  onReorder,
  onReorderSessions,
}: {
  entries: SidebarProjectEntry[]
  collapsed: boolean
  onToggle: () => void
  showAllProjects: boolean
  onToggleAllProjects: () => void
  ready: boolean
  onDirectory: () => void
  menu?: ReactNode
  persistentActions?: ReactNode
  projectProps: Pick<
    ProjectItemProps,
    | 'cwd'
    | 'pinnedSet'
    | 'activeSessionId'
    | 'activeSessionPath'
    | 'onNewSessionInProject'
    | 'onSwitchSession'
    | 'onTogglePin'
    | 'onMarkUnread'
    | 'onPrefetchSession'
  >
  expandedProjects: Set<string>
  expandedProjectItemLimits: Set<string>
  toggleProject: (cwd: string) => void
  toggleProjectItems: (cwd: string) => void
  onSelectProject?: (cwd: string) => void
  sortable: boolean
  reorderEnabled: boolean
  onReorder: (keys: string[]) => void
  onReorderSessions: (listKey: string, keys: string[]) => void
}) {
  const keys = entries.map((entry) => entry.key)
  const visibleProjects = showAllProjects
    ? entries
    : entries.filter(
        ({ project }, index) =>
          index < 5 ||
          project.cwd === projectProps.cwd ||
          project.sessions.some(
            (session) =>
              session.running ||
              session.path === projectProps.activeSessionPath ||
              session.id === projectProps.activeSessionId,
          ),
      )
  const hiddenProjectsCount = entries.length - visibleProjects.length
  const showExpandToggle = showAllProjects ? entries.length > 5 : hiddenProjectsCount > 0

  return (
    <SidebarSection
      id="projects"
      title="项目列表"
      collapsed={collapsed}
      onToggle={onToggle}
      actions={
        <>
          {menu}
          <button
            type="button"
            onClick={onDirectory}
            disabled={!ready}
            aria-label="添加项目"
            className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors duration-150 ease-out motion-reduce:transition-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <FolderPlus className="size-3.5" />
          </button>
        </>
      }
      persistentActions={persistentActions}
    >
      <div className="space-y-0.5">
        {visibleProjects.map(({ key, serviceId, project }) => (
          <SidebarSortable
            key={key}
            itemKey={key}
            listKey="projects"
            keys={keys}
            enabled={reorderEnabled}
            onReorder={onReorder}
          >
            {(dragProps) => (
              <ProjectItem
                {...projectProps}
                dragProps={dragProps}
                project={project}
                isExpanded={expandedProjects.has(project.cwd)}
                isPinned={false}
                isItemsExpandedAll={expandedProjectItemLimits.has(project.cwd)}
                onToggle={() => toggleProject(project.cwd)}
                onToggleItems={() => toggleProjectItems(project.cwd)}
                onSelectProject={onSelectProject}
                sortable={{
                  serviceId,
                  enabled: sortable,
                  onReorder: (keys) => onReorderSessions(`project:${key}`, keys),
                }}
              />
            )}
          </SidebarSortable>
        ))}
        {showExpandToggle && (
          <button
            type="button"
            onClick={onToggleAllProjects}
            className="flex items-center gap-1.5 rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer transition-colors duration-150 ease-out motion-reduce:transition-none w-full text-left"
          >
            <span>{showAllProjects ? '收起' : `再显示 ${hiddenProjectsCount} 项`}</span>
          </button>
        )}
      </div>
    </SidebarSection>
  )
}
