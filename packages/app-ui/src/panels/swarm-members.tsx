import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronRight, Ellipsis, MessageSquareText, UserRoundPlus } from 'lucide-react'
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
import { SwarmInlineDetails, SwarmSearch, SwarmTextButton } from './swarm-controls'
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
  const model =
    member.model &&
    [
      member.model.name || member.model.id,
      member.model.provider,
      member.thinkingLevel && THINKING_LEVEL_LABELS[member.thinkingLevel],
    ]
      .filter(Boolean)
      .join(' · ')
  return (
    <li
      id={id}
      tabIndex={-1}
      className={cn(
        'flex min-w-0 items-start gap-2.5 rounded-lg px-2 py-2.5 hover:bg-secondary/45 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
        coordinator && 'swarm-card',
        focused && 'bg-primary/8',
      )}
    >
      <AgentAvatar
        seed={member.memberId}
        name={member.name}
        avatar={member.avatar}
        className="size-9 shrink-0 rounded-lg bg-secondary p-1"
      />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          {canOpen ? (
            <SwarmTextButton
              aria-label={`查看 ${member.name} 的对话`}
              title="查看成员对话"
              className="min-w-0 text-[13px] font-semibold text-foreground hover:text-primary"
              onClick={() => onOpenConversation(member)}
            >
              <span className="truncate">@{member.name}</span>
              <MessageSquareText aria-hidden="true" className="size-3 shrink-0 text-muted-foreground" />
            </SwarmTextButton>
          ) : (
            <span className="min-w-0 truncate font-semibold">@{member.name}</span>
          )}
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <i
              aria-hidden="true"
              className="size-1.5 rounded-full"
              style={{ backgroundColor: `var(--swarm-graph-${memberGraphStatus[member.status].tone})` }}
            />
            {memberStatuses[member.status]}
          </span>
          {model && (
            <span
              className="swarm-member-model min-w-0 truncate font-mono text-[10px] text-muted-foreground"
              title={model}
            >
              {model}
            </span>
          )}
        </div>
        {member.duty && <p className="text-xs leading-relaxed [overflow-wrap:anywhere]">{member.duty}</p>}
        {lastPost && (
          <SwarmTextButton
            className="w-full min-w-0 items-baseline gap-1.5 text-left font-normal text-muted-foreground hover:text-foreground"
            aria-label={`查看 ${member.name} 最后发的帖子 #${lastPost.seq}`}
            onClick={() => onOpenPost(lastPost.seq)}
          >
            <span className="shrink-0 font-mono text-[11px]">#{lastPost.seq}</span>
            <span className="truncate">{lastPost.text}</span>
          </SwarmTextButton>
        )}
        <div className="flex flex-wrap items-baseline gap-x-2 text-[11px] text-muted-foreground">
          {member.cwd ? (
            <SwarmInlineDetails title={workspaceLabels[member.workspace]}>
              <p className="font-mono select-text [overflow-wrap:anywhere]">{member.cwd}</p>
            </SwarmInlineDetails>
          ) : (
            <span>{workspaceLabels[member.workspace]}</span>
          )}
          {group && <span className="min-w-0 [overflow-wrap:anywhere]">{group}</span>}
        </div>
        {member.workspaceNotice && (
          <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{member.workspaceNotice}</p>
        )}
      </div>
      {canManage && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`管理 ${member.name}`}>
              <Ellipsis />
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
      if (post.author.kind === 'member') {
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
  }, [id, visible, memberRequest, snapshot.members])

  return (
    <div ref={scroll} className="min-h-0 flex-1 overflow-auto overscroll-contain">
      <div className="swarm-column space-y-4 py-3 text-[13px]">
        <div className="flex flex-wrap items-center gap-2">
          <SwarmSearch
            label="搜索 Swarm 成员"
            className="min-w-28 flex-1"
            value={searchText}
            placeholder="搜索成员"
            onChange={(value) => setSearch({ value, revision })}
          />
          <Button size="xs" className="ml-auto" variant="outline" disabled={Boolean(disabledReason)} onClick={onAdd}>
            <UserRoundPlus /> 添加成员
          </Button>
          {disabledReason && <p className="w-full text-muted-foreground">{disabledReason}</p>}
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
            <section key={key} aria-label={title} className="space-y-1.5">
              <h3 className="swarm-caption">
                {title}
                {key === 'members' && ` · ${entries.length}`}
              </h3>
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
