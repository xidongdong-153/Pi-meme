import type { ReactNode } from 'react'
import { formatSessionTitle } from './session-title'
import type { SidebarEntry } from './sidebar-model'
import { SidebarSection, SidebarSortableList } from './sidebar-controls'
import { ProjectItem, type ProjectItemProps } from './project-item'
import { SessionItem } from './session-item'

export function PinnedSection({
  entries,
  collapsed,
  onToggle,
  actions,
  persistentActions,
  projectProps,
  expandedProjects,
  expandedProjectItemLimits,
  toggleProject,
  toggleProjectItems,
  sortable,
  reorderEnabled,
  onReorder,
  onReorderSessions,
}: {
  entries: SidebarEntry[]
  collapsed: boolean
  onToggle: () => void
  actions?: ReactNode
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
  sortable: boolean
  reorderEnabled: boolean
  onReorder: (keys: string[]) => void
  onReorderSessions: (listKey: string, keys: string[]) => void
}) {
  if (!entries.length) return null
  const keys = entries.map((entry) => entry.key)
  return (
    <SidebarSection
      id="pinned"
      title="已置顶"
      collapsed={collapsed}
      onToggle={onToggle}
      actions={actions}
      persistentActions={persistentActions}
    >
      <SidebarSortableList
        entries={entries}
        getKey={(entry) => entry.key}
        allKeys={keys}
        enabled={reorderEnabled}
        getLabel={(entry) => (entry.kind === 'project' ? entry.project.name : formatSessionTitle(entry.session))}
        onReorder={onReorder}
        renderItem={(entry, dragProps) =>
          entry.kind === 'project' ? (
            <ProjectItem
              dragProps={dragProps}
              {...projectProps}
              project={entry.project}
              isExpanded={expandedProjects.has(entry.project.cwd)}
              isPinned
              isItemsExpandedAll={expandedProjectItemLimits.has(entry.project.cwd)}
              onToggle={() => toggleProject(entry.project.cwd)}
              onToggleItems={() => toggleProjectItems(entry.project.cwd)}
              sortable={{
                serviceId: entry.serviceId,
                enabled: sortable,
                onReorder: (keys) => onReorderSessions(`project:${entry.key}`, keys),
              }}
            />
          ) : (
            <SessionItem
              dragProps={dragProps}
              session={entry.session}
              projectName={entry.projectName}
              variant="pinned"
              isActive={
                entry.session.path === projectProps.activeSessionPath ||
                entry.session.id === projectProps.activeSessionId
              }
              onSwitchSession={projectProps.onSwitchSession}
              onTogglePin={projectProps.onTogglePin}
              onMarkUnread={
                projectProps.onMarkUnread ? () => projectProps.onMarkUnread?.(entry.session.path) : undefined
              }
              onPrefetchSession={projectProps.onPrefetchSession}
            />
          )
        }
      />
    </SidebarSection>
  )
}
