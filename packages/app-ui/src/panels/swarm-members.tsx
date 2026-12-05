import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Ellipsis, MessageSquareText, Search, UserRoundPlus } from 'lucide-react'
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pi-meme/ui/components/ui/dropdown-menu'
import { Input } from '@pi-meme/ui/components/ui/input'
import { cn } from '@pi-meme/ui/lib/utils'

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
const memberGroups = [
  { role: 'coordinator', title: '协调者' },
  { role: 'member', title: '成员' },
] as const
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
  const query = searchText.trim().toLocaleLowerCase()
  const matchingMembers = snapshot.members.filter((member) => member.name.toLocaleLowerCase().includes(query))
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
    <div ref={scroll} className="min-h-0 flex-1 space-y-4 overflow-auto px-3 py-4 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-28 flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label="搜索 Swarm 成员"
            className="h-8 pl-7 text-xs"
            type="search"
            value={searchText}
            placeholder="搜索成员"
            onChange={(event) => setSearch({ value: event.target.value, revision: memberRequest?.revision })}
          />
        </div>
        <Button size="xs" className="ml-auto" variant="outline" disabled={Boolean(disabledReason)} onClick={onAdd}>
          <UserRoundPlus /> 添加成员
        </Button>
        {disabledReason && <p className="w-full text-muted-foreground">{disabledReason}</p>}
      </div>
      {query && matchingMembers.length === 0 && (
        <p role="status" className="text-muted-foreground">
          没有匹配的成员。
        </p>
      )}
      {memberGroups.map(({ role, title }) => {
        const members = matchingMembers.filter((member) => member.role === role)
        if (query && members.length === 0) {
          return null
        }
        return (
          <section key={role} aria-label={title} className="space-y-2">
            <h3 className="text-xs font-medium text-muted-foreground">
              {title}
              {role === 'member' && ` · ${members.length}`}
            </h3>
            {members.length ? (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {members.map((member) => {
                  const focused = member.memberId === memberRequest?.memberId
                  const lastPost = lastPostByMember.get(member.memberId)
                  const group = member.groupId ? groups.get(member.groupId) : undefined
                  const removed = member.status === 'removed'
                  const canManage = !disabledReason && role === 'member' && !removed
                  // 首次排队时已分配 agentId，实际成员会话登记后才同步 cwd。
                  const canOpenConversation = role === 'member' && member.agentId && member.cwd
                  const model = member.model
                    ? `${member.model.name || member.model.id} · ${member.model.provider}`
                    : undefined
                  return (
                    <li
                      id={`${id}-${member.memberId}`}
                      key={member.memberId}
                      tabIndex={-1}
                      className={cn(
                        'flex min-w-0 gap-2 px-2.5 py-2.5 focus-visible:outline-2 focus-visible:outline-ring',
                        focused && 'bg-primary/8',
                      )}
                    >
                      <AgentAvatar
                        seed={member.memberId}
                        name={member.name}
                        avatar={member.avatar}
                        className="mt-0.5 size-6 shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                          <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{member.name}</span>
                          <span
                            className={cn('text-muted-foreground', member.status === 'failed' && 'text-destructive')}
                          >
                            {memberStatuses[member.status]}
                          </span>
                        </div>
                        {member.duty && (
                          <p className="whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere]">{member.duty}</p>
                        )}
                        {(model || group) && (
                          <p className="flex flex-wrap gap-x-2 gap-y-0.5 text-muted-foreground">
                            {model && (
                              <span className="[overflow-wrap:anywhere]">
                                {model}
                                {member.thinkingLevel ? ` · ${THINKING_LEVEL_LABELS[member.thinkingLevel]}` : ''}
                              </span>
                            )}
                            {group && <span className="[overflow-wrap:anywhere]">{group}</span>}
                          </p>
                        )}
                        {member.cwd ? (
                          <details className="text-muted-foreground">
                            <summary className="w-fit cursor-pointer rounded-sm focus-visible:ring-2 focus-visible:ring-ring">
                              {workspaceLabels[member.workspace]}
                            </summary>
                            <p className="mt-1 font-mono select-text [overflow-wrap:anywhere]">{member.cwd}</p>
                          </details>
                        ) : (
                          <p className="text-muted-foreground">{workspaceLabels[member.workspace]}</p>
                        )}
                        {member.workspaceNotice && (
                          <p className="text-muted-foreground [overflow-wrap:anywhere]">{member.workspaceNotice}</p>
                        )}
                        {lastPost && (
                          <button
                            type="button"
                            className="flex min-h-7 max-w-full items-center gap-1.5 rounded-sm text-left text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                            aria-label={`查看 ${member.name} 最后发的帖子 #${lastPost.seq}`}
                            onClick={() => onOpenPost(lastPost.seq)}
                          >
                            <span className="shrink-0 font-mono">#{lastPost.seq}</span>
                            <span className="truncate">{lastPost.text}</span>
                          </button>
                        )}
                        {canOpenConversation && (
                          <Button
                            variant="ghost"
                            size="xs"
                            aria-label={`查看 ${member.name} 的对话`}
                            onClick={() => onOpenConversation(member)}
                          >
                            <MessageSquareText /> 对话
                          </Button>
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
                })}
              </ul>
            ) : (
              <p className="text-muted-foreground">{role === 'member' ? '还没有其他成员。' : '协调者尚未就绪。'}</p>
            )}
          </section>
        )
      })}
      {!query && history}
    </div>
  )
}
