import type { ReactNode } from 'react'
import { formatSessionTitle } from './session-title'
import type { SidebarSessionEntry } from './sidebar-model'
import { SidebarSection, SidebarSortableList } from './sidebar-controls'
import { SessionItem } from './session-item'
import type { SidebarProps } from './sidebar'

export function recentGroup(session: SidebarSessionEntry['session'], today: Date): string {
  const time = Date.parse(session.completedAt ?? session.created)
  if (time >= today.getTime()) return '今天'
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  if (time >= yesterday.getTime()) return '昨天'
  const week = new Date(today)
  week.setDate(week.getDate() - 6)
  return time >= week.getTime() ? '近 7 天' : '更早'
}

export function RecentsSection({
  recentsLimit,
  onChangeLimit,
  entries,
  activeSessionId,
  activeSessionPath,
  onSwitchSession,
  onTogglePin,
  onMarkUnread,
  onPrefetchSession,
  sessionsLoading,
  collapsed,
  onToggle,
  sortable,
  onReorder,
  actions,
  persistentActions,
}: Pick<
  SidebarProps,
  | 'activeSessionId'
  | 'activeSessionPath'
  | 'onSwitchSession'
  | 'onTogglePin'
  | 'onMarkUnread'
  | 'onPrefetchSession'
  | 'sessionsLoading'
> & {
  recentsLimit: number
  onChangeLimit: (limit: number) => void
  entries: SidebarSessionEntry[]
  collapsed: boolean
  onToggle: () => void
  sortable: boolean
  onReorder: (keys: string[]) => void
  actions?: ReactNode
  persistentActions?: ReactNode
}) {
  const keys = entries.map((entry) => entry.key)
  const visibleRecents = entries.filter(
    ({ session }, index) =>
      index < recentsLimit || session.running || session.path === activeSessionPath || session.id === activeSessionId,
  )
  const hiddenCount = entries.length - visibleRecents.length
  const showExpandToggle = recentsLimit > 8 || hiddenCount > 0

  return (
    <SidebarSection
      id="recents"
      title="会话列表"
      collapsed={collapsed}
      onToggle={onToggle}
      alwaysShowChevron
      actions={actions}
      persistentActions={persistentActions}
    >
      <SidebarSortableList
        entries={visibleRecents}
        getKey={(entry) => entry.key}
        allKeys={keys}
        enabled={sortable}
        getLabel={(entry) => formatSessionTitle(entry.session)}
        onReorder={onReorder}
        renderItem={(entry, dragProps) => (
          <SessionItem
            dragProps={dragProps}
            session={entry.session}
            projectName={entry.projectName}
            variant="recent"
            isActive={activeSessionId === entry.session.id || activeSessionPath === entry.session.path}
            onSwitchSession={onSwitchSession}
            onTogglePin={onTogglePin}
            onMarkUnread={onMarkUnread ? () => onMarkUnread(entry.session.path) : undefined}
            onPrefetchSession={onPrefetchSession}
          />
        )}
        footer={
          <>
            {showExpandToggle && (
              <button
                type="button"
                onClick={() => onChangeLimit(hiddenCount > 0 ? entries.length : 8)}
                className="flex items-center gap-1 rounded px-2 py-1 text-chrome-xs text-muted-foreground hover:text-foreground cursor-pointer transition-colors duration-150 ease-out motion-reduce:transition-none w-full text-left"
              >
                <span>{hiddenCount > 0 ? `再显示 ${hiddenCount} 项` : '收起'}</span>
              </button>
            )}
            {entries.length === 0 && !sessionsLoading && (
              <div className="px-2 py-2 text-chrome-xs text-muted-foreground/60">暂无历史会话</div>
            )}
          </>
        }
      />
    </SidebarSection>
  )
}
