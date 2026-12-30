import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronRight, Ellipsis, UserRoundPlus } from 'lucide-react'
import type {
  SwarmMember,
  SwarmMemberStatus,
  SwarmPost,
  SwarmSnapshot,
  SwarmTeam,
  SwarmWorkspaceMode,
} from '@pi-meme/contracts/swarm'
import { THINKING_LEVEL_LABELS } from '@pi-meme/config/ui/models/thinking-config'
import { AgentAvatar } from '@pi-meme/ui/components/agent-avatar'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@pi-meme/ui/components/ui/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pi-meme/ui/components/ui/dropdown-menu'
import { cn } from '@pi-meme/ui/lib/utils'
import { SwarmSearch, SwarmTextButton } from './swarm-controls'
import { memberGraphStatus } from './swarm-graph-data'

export const memberStatuses: Record<SwarmMemberStatus, string> = {
  idle: '空闲',
  starting: '启动中',
  running: '运行中',
  waiting_children: '等待反馈',
  waiting_input: '等待回答',
  completed: '已完成',
  failed: '失败',
  interrupted: '已中断',
  stopped: '已停止',
  queued: '排队中',
  waiting: '等待唤醒',
  removed: '已移除',
}

export function isRetiredMemberStatus(status: SwarmMemberStatus): boolean {
  return status === 'stopped' || status === 'removed'
}

const memberNameOrder = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
const activeStatusTier: Record<SwarmMemberStatus, number> = {
  failed: 0,
  interrupted: 0,
  waiting_input: 0,
  running: 1,
  starting: 1,
  waiting_children: 1,
  waiting: 1,
  queued: 1,
  completed: 2,
  idle: 2,
  stopped: 3,
  removed: 3,
}
const retiredStatusTier: Record<SwarmMemberStatus, number> = {
  stopped: 0,
  removed: 1,
  failed: 2,
  interrupted: 2,
  waiting_input: 2,
  running: 2,
  starting: 2,
  waiting_children: 2,
  waiting: 2,
  queued: 2,
  completed: 2,
  idle: 2,
}

function normalizeSearchQuery(value: string) {
  return value.trim().replace(/^@/, '').toLocaleLowerCase()
}

export const workspaceLabels: Record<SwarmWorkspaceMode, string> = {
  inherit: '继承会话目录',
  share: '独立工作树',
  branch: '本地克隆',
}

const stoppable = new Set<SwarmMemberStatus>([
  'starting',
  'running',
  'waiting_children',
  'waiting_input',
  'queued',
  'waiting',
])
export type SwarmMemberRequest = { memberId: string; revision: number }
export type SwarmMemberAction = 'model' | 'stop' | 'remove' | 'assign'

type SwarmMembersProps = {
  snapshot: SwarmSnapshot
  visible: boolean
  memberRequest?: SwarmMemberRequest
  disabledReason?: string
  history?: ReactNode
  onAdd: () => void
  onAction: (action: SwarmMemberAction, member: SwarmMember) => void
  onOpenPost: (seq: number) => void
  onOpenConversation: (member: SwarmMember) => void
}

function MemberRow({
  id,
  member,
  lastPost,
  group,
  focused,
  disabledReason,
  onAction,
  onOpenPost,
  onOpenConversation,
}: Pick<SwarmMembersProps, 'disabledReason' | 'onAction' | 'onOpenPost' | 'onOpenConversation'> & {
  id: string
  member: SwarmMember
  lastPost?: SwarmPost
  group?: string
  focused: boolean
}) {
  const coordinator = member.role === 'coordinator'
  const canManage = !disabledReason && !coordinator && member.status !== 'removed'
  // 排队时已有 agentId，只有实际登记的成员会话才有 cwd。
  const canOpen = !coordinator && member.agentId && member.cwd
  const workspaceNotice =
    member.status === 'removed' && member.workspaceNotice ? '工作副本已保留' : member.workspaceNotice
  const status = memberStatuses[member.status]
  const statusColor = `var(--swarm-graph-${memberGraphStatus[member.status].tone})`
  const needsAttention =
    member.status === 'failed' || member.status === 'interrupted' || member.status === 'waiting_input'
  const showInlineLabel = coordinator
    ? needsAttention
    : member.status !== 'completed' && member.status !== 'idle' && member.status !== 'stopped'
  const roleOrDuty = coordinator ? '协调者' : member.duty?.trim()
  const model = member.model
    ? `${member.model.provider}/${member.model.id}${member.thinkingLevel ? `:${member.thinkingLevel}` : ''}`
    : undefined
  const modelTitle =
    model &&
    [
      model,
      member.model?.name !== member.model?.id && member.model?.name,
      member.thinkingLevel && THINKING_LEVEL_LABELS[member.thinkingLevel],
    ]
      .filter(Boolean)
      .join(' · ')

  return (
    <li
      id={id}
      tabIndex={-1}
      className={cn(
        'swarm-member-row relative flex min-w-0 items-start gap-2 rounded-lg px-2 py-2 hover:bg-secondary/35 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
        focused && 'bg-primary/8',
      )}
    >
      <div className="relative shrink-0" title={status}>
        <AgentAvatar
          seed={member.memberId}
          name={member.name}
          avatar={member.avatar}
          className="swarm-avatar size-10"
        />
        <span
          aria-hidden="true"
          className="absolute right-0 bottom-0 size-2.5 rounded-full border-2 border-background"
          style={{ backgroundColor: statusColor }}
        />
        {!showInlineLabel && <span className="sr-only">{status}</span>}
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="swarm-member-heading">
          <div className="swarm-member-identity flex min-w-0 items-baseline gap-x-2 gap-y-1">
            {canOpen ? (
              <SwarmTextButton
                aria-label={`查看 ${member.name} 的对话`}
                title="查看成员对话"
                className="min-w-0 text-chrome-base font-semibold text-foreground hover:text-primary"
                onClick={() => onOpenConversation(member)}
              >
                <span className="truncate">@{member.name}</span>
              </SwarmTextButton>
            ) : (
              <span className="min-w-0 truncate font-semibold" title={member.name}>
                @{member.name}
              </span>
            )}
            {showInlineLabel && (
              <span
                className={cn(
                  'swarm-member-status shrink-0 text-chrome-xs font-medium',
                  member.status === 'removed' && 'text-muted-foreground',
                )}
                style={member.status === 'removed' ? undefined : { color: statusColor }}
              >
                {status}
              </span>
            )}
            {roleOrDuty && (
              <span className="swarm-member-duty min-w-0 truncate text-xs text-muted-foreground" title={roleOrDuty}>
                {roleOrDuty}
              </span>
            )}
          </div>
          {(model || lastPost) && (
            <div className="swarm-member-meta flex min-w-0 items-baseline gap-1 font-mono text-chrome-xs text-muted-foreground">
              {model && (
                <span className="min-w-0 truncate" title={modelTitle}>
                  {model}
                </span>
              )}
              {model && lastPost && (
                <span aria-hidden="true" className="shrink-0">
                  ·
                </span>
              )}
              {lastPost && (
                <SwarmTextButton
                  className="shrink-0 font-mono text-chrome-xs text-muted-foreground hover:text-primary"
                  aria-label={`查看 ${member.name} 最后发的帖子 #${lastPost.seq}`}
                  onClick={() => onOpenPost(lastPost.seq)}
                >
                  #{lastPost.seq}
                </SwarmTextButton>
              )}
            </div>
          )}
        </div>
        {group && (
          <p className="truncate text-chrome-xs text-muted-foreground" title={group}>
            {group}
          </p>
        )}
        {workspaceNotice && (
          <p className="truncate text-chrome-xs leading-snug text-muted-foreground" title={workspaceNotice}>
            {workspaceNotice}
          </p>
        )}
        {lastPost && (
          <p
            className={cn(
              'text-chrome-base leading-relaxed text-muted-foreground select-text',
              coordinator ? 'line-clamp-2 [overflow-wrap:anywhere]' : 'truncate',
            )}
          >
            {lastPost.text.replace(/\s+/g, ' ').trim()}
          </p>
        )}
      </div>
      {canManage && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="swarm-member-menu size-6 shrink-0 text-muted-foreground [&_svg]:size-3.5"
              aria-label={`管理 ${member.name}`}
              title="管理成员"
            >
              <Ellipsis aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => onAction('assign', member)}>分派任务</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onAction('model', member)}>更改模型</DropdownMenuItem>
            <DropdownMenuSeparator />
            {stoppable.has(member.status) && (
              <DropdownMenuItem onSelect={() => onAction('stop', member)}>停止运行</DropdownMenuItem>
            )}
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onSelect={() => onAction('remove', member)}
            >
              移除成员
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  )
}

export function SwarmMembers({
  snapshot,
  visible,
  memberRequest,
  disabledReason,
  history,
  onAdd,
  onAction,
  onOpenPost,
  onOpenConversation,
}: SwarmMembersProps) {
  const id = useId()
  const scroll = useRef<HTMLDivElement>(null)
  const handled = useRef<number>(undefined)
  const revision = memberRequest?.revision
  const teamStatus = snapshot.team.status
  const [search, setSearch] = useState({ value: '', revision })
  const searchText = search.revision === revision ? search.value : ''
  const query = normalizeSearchQuery(searchText)
  const [retiredChoice, setRetiredChoice] = useState<{
    open: boolean
    revision?: number
    teamStatus: SwarmTeam['status']
  }>()
  const [searchRetiredChoice, setSearchRetiredChoice] = useState<{
    query: string
    revision?: number
    open: boolean
  }>()
  const groups = useMemo(() => new Map(snapshot.groups.map((group) => [group.groupId, group.name])), [snapshot.groups])
  const lastPostByMember = useMemo(() => {
    const latest = new Map<string, SwarmPost>()
    for (const post of snapshot.posts) {
      if (post.author.kind === 'member' && post.seq > (latest.get(post.author.memberId)?.seq ?? 0)) {
        latest.set(post.author.memberId, post)
      }
    }
    return latest
  }, [snapshot.posts])

  const compareByTier = (tiers: Record<SwarmMemberStatus, number>) => (a: SwarmMember, b: SwarmMember) =>
    tiers[a.status] - tiers[b.status] ||
    (lastPostByMember.get(b.memberId)?.seq ?? 0) - (lastPostByMember.get(a.memberId)?.seq ?? 0) ||
    memberNameOrder.compare(a.name, b.name)

  const matching = snapshot.members.filter((member) =>
    [member.name, member.duty, groups.get(member.groupId ?? '')].some((value) =>
      value?.toLocaleLowerCase().includes(query),
    ),
  )
  const coordinatorEntries = matching
    .filter((member) => member.role === 'coordinator')
    .toSorted(compareByTier(activeStatusTier))
  const activeEntries = matching
    .filter((member) => member.role === 'member' && !isRetiredMemberStatus(member.status))
    .toSorted(compareByTier(activeStatusTier))
  const retiredEntries = matching
    .filter((member) => member.role === 'member' && isRetiredMemberStatus(member.status))
    .toSorted(compareByTier(retiredStatusTier))
  const totalWorkerCount = snapshot.members.filter((member) => member.role === 'member').length
  const autoExpandForRequest = snapshot.members.some(
    (member) =>
      member.role === 'member' && isRetiredMemberStatus(member.status) && member.memberId === memberRequest?.memberId,
  )
  const retiredOpen = query
    ? searchRetiredChoice && searchRetiredChoice.query === query && searchRetiredChoice.revision === revision
      ? searchRetiredChoice.open
      : true
    : retiredChoice && retiredChoice.revision === revision && retiredChoice.teamStatus === teamStatus
      ? retiredChoice.open
      : autoExpandForRequest || teamStatus === 'closed' || activeEntries.length === 0
  const showCoordinatorSection = !query || coordinatorEntries.length > 0
  const showActiveSection = query ? activeEntries.length > 0 : activeEntries.length > 0 || teamStatus !== 'closed'
  const showRetiredSection = retiredEntries.length > 0
  const showClosedEmptyWorkers =
    !query && teamStatus === 'closed' && activeEntries.length === 0 && retiredEntries.length === 0

  useLayoutEffect(() => {
    if (!visible || !memberRequest || handled.current === memberRequest.revision || !scroll.current) {
      return
    }
    const member = document.getElementById(`${id}-${memberRequest.memberId}`)
    if (member && scroll.current.contains(member)) {
      handled.current = memberRequest.revision
      member.focus({ preventScroll: true })
      scroll.current.scrollTop += member.getBoundingClientRect().top - scroll.current.getBoundingClientRect().top - 8
    }
  }, [id, visible, memberRequest, snapshot.members, retiredOpen])

  const renderRows = (entries: SwarmMember[]) => (
    <ul className="flex flex-col gap-1">
      {entries.map((member) => (
        <MemberRow
          key={member.memberId}
          id={`${id}-${member.memberId}`}
          member={member}
          focused={member.memberId === memberRequest?.memberId}
          lastPost={lastPostByMember.get(member.memberId)}
          group={groups.get(member.groupId ?? '')}
          disabledReason={disabledReason}
          onAction={onAction}
          onOpenConversation={onOpenConversation}
          onOpenPost={onOpenPost}
        />
      ))}
    </ul>
  )

  return (
    <div
      ref={scroll}
      role="region"
      aria-label="Swarm 成员列表"
      className="min-h-0 flex-1 overflow-auto overscroll-contain"
    >
      <div className="swarm-column flex flex-col gap-3 py-3 text-chrome-base">
        <div className="flex flex-wrap items-center gap-2">
          <SwarmSearch
            label="搜索 Swarm 成员"
            className="min-w-28 flex-1"
            value={searchText}
            placeholder="搜索成员"
            onChange={(value) => {
              setSearch({ value, revision })
              if (normalizeSearchQuery(value) === '') {
                setSearchRetiredChoice(undefined)
              }
            }}
          />
          {teamStatus !== 'closed' && (
            <Button
              size="sm"
              variant="outline"
              disabled={Boolean(disabledReason)}
              title={disabledReason}
              onClick={onAdd}
            >
              <UserRoundPlus aria-hidden="true" /> 添加成员
            </Button>
          )}
        </div>
        {query && matching.length === 0 && (
          <p role="status" className="text-muted-foreground">
            没有匹配的成员。
          </p>
        )}
        {showCoordinatorSection && (
          <section aria-label="协调者" className="space-y-1 border-b border-border pb-2">
            {coordinatorEntries.length ? (
              renderRows(coordinatorEntries)
            ) : (
              <p className="text-xs text-muted-foreground">协调者尚未就绪。</p>
            )}
          </section>
        )}
        {showClosedEmptyWorkers && <p className="px-2 text-xs text-muted-foreground">没有其他成员。</p>}
        {showActiveSection && (
          <section aria-label="活跃" className="flex flex-col gap-1">
            <h3 className="swarm-caption flex items-baseline gap-1 px-2">
              活跃 <span className="font-mono font-normal tabular-nums">{activeEntries.length}</span>
            </h3>
            {activeEntries.length ? (
              renderRows(activeEntries)
            ) : (
              <p className="px-2 text-xs text-muted-foreground">
                {totalWorkerCount === 0 ? '还没有其他成员。' : '暂无活跃成员。'}
              </p>
            )}
          </section>
        )}
        {showRetiredSection && (
          <section aria-label="已停用" className={cn(showActiveSection && 'border-t border-border/70 pt-2')}>
            <Collapsible
              open={retiredOpen}
              onOpenChange={(open) =>
                query
                  ? setSearchRetiredChoice({ query, revision, open })
                  : setRetiredChoice({ open, revision, teamStatus })
              }
            >
              <CollapsibleTrigger asChild>
                <Button
                  size="xs"
                  variant="ghost"
                  className="group w-full justify-between px-2 text-muted-foreground [&_svg]:size-3.5"
                >
                  <span className="swarm-caption flex items-baseline gap-1">
                    已停用 <span className="font-mono font-normal tabular-nums">{retiredEntries.length}</span>
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    className="shrink-0 transition-transform group-data-[state=open]:rotate-90 motion-reduce:transition-none"
                  />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent>{renderRows(retiredEntries)}</CollapsibleContent>
            </Collapsible>
          </section>
        )}
        {!query && history}
      </div>
    </div>
  )
}
