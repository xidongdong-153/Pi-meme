import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronRight, Ellipsis, UserRoundPlus } from 'lucide-react'
import type {
  SwarmMember,
  SwarmMemberStatus,
  SwarmPost,
  SwarmSnapshot,
  SwarmWorkspaceMode,
} from '@pi-meme/contracts/swarm'
import { THINKING_LEVEL_LABELS } from '@pi-meme/models/ui/thinking-config'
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
        'swarm-member-row relative flex min-w-0 items-start gap-2.5 rounded-lg px-1.5 py-2.5 hover:bg-secondary/35 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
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
        {!needsAttention && <span className="sr-only">{status}</span>}
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="swarm-member-heading">
          <div className="swarm-member-identity flex min-w-0 items-baseline gap-x-2 gap-y-0.5">
            {canOpen ? (
              <SwarmTextButton
                aria-label={`查看 ${member.name} 的对话`}
                title="查看成员对话"
                className="min-w-0 text-[13px] font-semibold text-foreground hover:text-primary"
                onClick={() => onOpenConversation(member)}
              >
                <span className="truncate">@{member.name}</span>
              </SwarmTextButton>
            ) : (
              <span className="min-w-0 truncate font-semibold" title={member.name}>
                @{member.name}
              </span>
            )}
            {roleOrDuty && (
              <span className="min-w-0 truncate text-xs text-muted-foreground" title={roleOrDuty}>
                {roleOrDuty}
              </span>
            )}
            {needsAttention && (
              <span className="shrink-0 text-[11px]" style={{ color: statusColor }}>
                {status}
              </span>
            )}
          </div>
          {(model || lastPost) && (
            <div className="swarm-member-meta flex min-w-0 items-baseline gap-1.5 font-mono text-[11px] text-muted-foreground">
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
                  className="shrink-0 font-mono text-[11px] text-muted-foreground hover:text-primary"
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
          <p className="truncate text-[11px] text-muted-foreground" title={group}>
            {group}
          </p>
        )}
        {workspaceNotice && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{workspaceNotice}</p>}
        {lastPost && (
          <p
            className={cn(
              'text-[13px] leading-relaxed text-muted-foreground select-text',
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
  const [search, setSearch] = useState({ value: '', revision: memberRequest?.revision })
  const searchText = search.revision === memberRequest?.revision ? search.value : ''
  const query = searchText.trim().replace(/^@/, '').toLocaleLowerCase()
  const revision = memberRequest?.revision
  const [retiredChoice, setRetiredChoice] = useState<{ query: string; revision?: number; open: boolean }>()
  const retiredOpen =
    retiredChoice && retiredChoice.query === query && retiredChoice.revision === revision
      ? retiredChoice.open
      : Boolean(
          query ||
          snapshot.members.some((member) => member.status === 'removed' && member.memberId === memberRequest?.memberId),
        )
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

  const matching = snapshot.members
    .filter((member) =>
      [member.name, member.duty, groups.get(member.groupId ?? '')].some((value) =>
        value?.toLocaleLowerCase().includes(query),
      ),
    )
    .sort((a, b) => (lastPostByMember.get(b.memberId)?.seq ?? 0) - (lastPostByMember.get(a.memberId)?.seq ?? 0))
  const teamSize = snapshot.members.filter((member) => member.role === 'member' && member.status !== 'removed').length
  const sections = [
    { key: 'coordinator', title: '协调者', entries: matching.filter((member) => member.role === 'coordinator') },
    {
      key: 'members',
      title: '团队成员',
      entries: matching.filter((member) => member.role === 'member' && member.status !== 'removed'),
    },
    {
      key: 'retired',
      title: '已移除成员',
      entries: matching.filter((member) => member.role === 'member' && member.status === 'removed'),
    },
  ]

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

  return (
    <div
      ref={scroll}
      role="region"
      aria-label="Swarm 成员列表"
      className="min-h-0 flex-1 overflow-auto overscroll-contain"
    >
      <div className="swarm-column space-y-2.5 py-3 text-[13px]">
        <div className="flex flex-wrap items-center gap-2">
          <SwarmSearch
            label="搜索 Swarm 成员"
            className="min-w-28 flex-1"
            value={searchText}
            placeholder="搜索成员"
            onChange={(value) => setSearch({ value, revision })}
          />
          {snapshot.team.status !== 'closed' && (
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
        {sections.map(({ key, title, entries }) => {
          if (!entries.length && (query || key === 'retired')) return null
          const rows = (
            <ul className="space-y-0.5">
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
          if (key === 'retired')
            return (
              <Collapsible
                key={key}
                open={retiredOpen}
                onOpenChange={(open) => setRetiredChoice({ query, revision, open })}
              >
                <CollapsibleTrigger asChild>
                  <Button
                    size="xs"
                    variant="ghost"
                    className="group w-full justify-start text-muted-foreground [&_svg]:size-3.5"
                  >
                    <ChevronRight
                      aria-hidden="true"
                      className="transition-transform group-data-[state=open]:rotate-90 motion-reduce:transition-none"
                    />
                    {title} · {entries.length}
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent>{rows}</CollapsibleContent>
              </Collapsible>
            )
          return (
            <section
              key={key}
              aria-label={title}
              className={cn('space-y-1', key === 'coordinator' && 'border-b border-border pb-2')}
            >
              {key === 'members' && (
                <h3 className="swarm-caption flex items-baseline gap-1.5 px-1.5">
                  {title} <span className="font-mono tabular-nums">{teamSize}</span>
                </h3>
              )}
              {entries.length ? (
                rows
              ) : (
                <p className="text-xs text-muted-foreground">
                  {key === 'members' ? '还没有其他成员。' : '协调者尚未就绪。'}
                </p>
              )}
            </section>
          )
        })}
        {!query && history}
      </div>
    </div>
  )
}
