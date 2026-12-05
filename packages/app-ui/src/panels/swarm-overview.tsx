import { useId, useMemo, useState, type ReactNode } from 'react'
import {
  Check,
  ChevronRight,
  Circle,
  CircleDot,
  Copy,
  Folder,
  FolderPlus,
  ListPlus,
  Pencil,
  Plus,
  UserRoundPlus,
} from 'lucide-react'
import type { SwarmMember, SwarmSnapshot, SwarmTask } from '@pi-meme/contracts/swarm'
import { AgentAvatar } from '@pi-meme/ui/components/agent-avatar'
import { Button } from '@pi-meme/ui/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleSection,
  CollapsibleTrigger,
} from '@pi-meme/ui/components/ui/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@pi-meme/ui/components/ui/dropdown-menu'
import { cn } from '@pi-meme/ui/lib/utils'
import { SwarmInlineDetails, SwarmTextButton } from './swarm-controls'
import { memberGraphStatus, taskGraphStatus } from './swarm-graph-data'

type SwarmOverviewProps = {
  snapshot: SwarmSnapshot
  disabledReason?: string
  children: ReactNode
  onOpenMember: (memberId: string) => void
  onOpenPost: (seq: number) => void
  onAddMember: () => void
  onAddGroup: () => void
  onAddTask: () => void
  onEditTask: (task: SwarmTask) => void
  onStartSwarm?: () => void
}

function RedispatchPrompt({ taskId, memberId }: { taskId: string; memberId: string }) {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const operation = JSON.stringify({ action: 'task', taskId, memberId, status: 'pending' })
  const prompt = `请使用 swarm 的 task 操作续派已有任务，沿用原任务与成员。操作参数为 ${operation}。请等成员报告后告诉我结果。`
  return (
    <div className="space-y-1.5">
      <p className="text-muted-foreground">把续派指令发到本会话的聊天中。</p>
      <Button
        size="xs"
        variant="outline"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(prompt)
            setCopyStatus('copied')
          } catch {
            setCopyStatus('failed')
          }
        }}
      >
        <Copy /> 复制续派指令
      </Button>
      {copyStatus === 'copied' && (
        <p role="status" className="text-muted-foreground">
          已复制续派指令。
        </p>
      )}
      {copyStatus === 'failed' && (
        <div className="space-y-1">
          <p role="status" className="text-muted-foreground">
            剪贴板暂不可用，请手动复制下面的指令。
          </p>
          <p className="rounded-md bg-secondary/40 p-2 select-all [overflow-wrap:anywhere]">{prompt}</p>
        </div>
      )}
    </div>
  )
}

function TaskRow({
  id,
  task,
  member,
  group,
  canEdit,
  active,
  onEdit,
  onOpenMember,
}: {
  id: string
  task: SwarmTask
  member?: SwarmMember
  group?: string
  canEdit: boolean
  active: boolean
  onEdit: (task: SwarmTask) => void
  onOpenMember: (memberId: string) => void
}) {
  const status = taskGraphStatus[task.status]
  return (
    <li
      id={id}
      tabIndex={-1}
      className="space-y-1.5 px-3.5 py-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{task.title}</span>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          <i
            aria-hidden="true"
            className="size-1.5 rounded-full"
            style={{ backgroundColor: `var(--swarm-graph-${status.tone})` }}
          />
          {status.label}
        </span>
        {canEdit && !['completed', 'cancelled', 'running', 'waiting'].includes(task.status) && (
          <Button size="icon-sm" variant="ghost" aria-label={`管理任务 ${task.title}`} onClick={() => onEdit(task)}>
            <Pencil />
          </Button>
        )}
      </div>
      {(member || group) && (
        <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          {member && (
            <SwarmTextButton
              className="text-muted-foreground hover:text-foreground [overflow-wrap:anywhere]"
              onClick={() => onOpenMember(member.memberId)}
            >
              @{member.name}
            </SwarmTextButton>
          )}
          {group && <span>{group}</span>}
        </div>
      )}
      {task.description && task.description !== task.title && (
        <p className="whitespace-pre-wrap text-muted-foreground leading-relaxed select-text [overflow-wrap:anywhere]">
          {task.description}
        </p>
      )}
      {task.report && (
        <SwarmInlineDetails title="任务结果">
          <p className="whitespace-pre-wrap leading-relaxed select-text [overflow-wrap:anywhere]">{task.report}</p>
        </SwarmInlineDetails>
      )}
      {task.error && <p className="whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]">{task.error}</p>}
      {active && task.status === 'interrupted' && member?.role === 'member' && member.status !== 'removed' && (
        <RedispatchPrompt key={member.memberId} taskId={task.taskId} memberId={member.memberId} />
      )}
    </li>
  )
}

export function SwarmOverview({
  snapshot,
  disabledReason,
  children,
  onOpenMember,
  onOpenPost,
  onAddMember,
  onAddGroup,
  onAddTask,
  onEditTask,
  onStartSwarm,
}: SwarmOverviewProps) {
  const { team, tasks, groups, members, threads } = snapshot
  const id = useId()
  const [showAllMembers, setShowAllMembers] = useState(false)
  const [showGoal, setShowGoal] = useState(false)
  const [openThreads, setOpenThreads] = useState<ReadonlySet<string>>(() => new Set())
  const memberById = useMemo(() => new Map(members.map((member) => [member.memberId, member])), [members])
  const groupNames = useMemo(() => new Map(groups.map((group) => [group.groupId, group.name])), [groups])
  const topics = useMemo(() => {
    const byThread = new Map(threads.map((thread) => [thread.threadId, { ...thread, tasks: [] as SwarmTask[] }]))
    for (const task of tasks) {
      const topic = byThread.get(task.threadId)
      if (topic) topic.tasks.push(task)
      else
        byThread.set(task.threadId, {
          threadId: task.threadId,
          title: task.title,
          groupId: task.groupId,
          createdAt: task.createdAt,
          tasks: [task],
        })
    }
    return [...byThread.values()]
  }, [threads, tasks])
  const usedGroups = new Set([...topics.map((topic) => topic.groupId), ...tasks.map((task) => task.groupId)])
  const emptyGroups = groups.filter((group) => !usedGroups.has(group.groupId))
  const done = tasks.filter((task) => task.status === 'completed').length
  const running = tasks.filter((task) => task.status === 'queued' || task.status === 'running').length
  const review = tasks.filter((task) => task.status === 'in_review').length
  const coordinator = memberById.get(team.coordinatorMemberId)
  const coordinatorPost = snapshot.posts.findLast(
    (post) => post.author.kind === 'member' && post.author.memberId === team.coordinatorMemberId,
  )
  const workers = members.filter((member) => member.role === 'member')
  const goal = team.goal.trim()
  const [headline, ...lines] = goal.split('\n')
  const longGoal = goal.length > 180 || lines.length > 3
  function changeThread(threadId: string, open: boolean) {
    setOpenThreads((current) => {
      if (current.has(threadId) === open) return current
      const next = new Set(current)
      if (open) next.add(threadId)
      else next.delete(threadId)
      return next
    })
  }
  function locateTask(task: SwarmTask) {
    changeThread(task.threadId, true)
    requestAnimationFrame(() => {
      const row = document.getElementById(`${id}-task-${task.taskId}`)
      row?.focus({ preventScroll: true })
      row?.scrollIntoView({ block: 'nearest' })
    })
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
      <div className="swarm-column space-y-3 py-4 text-[13px]">
        <section aria-label="蜂群目标" className="swarm-card px-3.5 py-3">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <h3 className="swarm-caption">目标</h3>
            {onStartSwarm && (
              <Button size="xs" variant="ghost" onClick={onStartSwarm}>
                <Plus /> 发起新目标
              </Button>
            )}
          </div>
          <div className={cn('select-text [overflow-wrap:anywhere]', longGoal && !showGoal && 'line-clamp-3')}>
            <p className="text-[15px] font-semibold leading-relaxed">{headline}</p>
            {lines.length > 0 && (
              <p className="mt-1 whitespace-pre-wrap leading-relaxed text-muted-foreground">
                {lines.join('\n').trim()}
              </p>
            )}
          </div>
          {longGoal && (
            <Button
              size="xs"
              variant="link"
              className="mt-1 px-0"
              aria-expanded={showGoal}
              onClick={() => setShowGoal(!showGoal)}
            >
              {showGoal ? '收起目标' : '展开目标'}
            </Button>
          )}
        </section>
        {tasks.length ? (
          <CollapsibleSection
            className="swarm-card"
            triggerClassName="px-3.5 py-2 text-[13px]"
            contentClassName="gap-0 p-0"
            title={
              <span className="flex min-w-0 items-center gap-2.5">
                {done === tasks.length ? (
                  <Check className="size-5 rounded-full bg-[var(--color-success)]/15 p-0.5 text-[var(--color-success)]" />
                ) : (
                  <CircleDot className="size-4 text-primary" />
                )}
                <span className="min-w-0 flex-1 text-muted-foreground">
                  <strong className="font-semibold text-foreground tabular-nums">
                    {done} / {tasks.length}
                  </strong>{' '}
                  项任务已完成
                </span>
              </span>
            }
          >
            {(running > 0 || review > 0) && (
              <p className="flex flex-wrap gap-x-3 border-t border-border px-3.5 py-2 text-xs text-muted-foreground">
                {running > 0 && <span>{running} 项运行或排队</span>}
                {review > 0 && <span>{review} 项待复核</span>}
              </p>
            )}
            <ul className="divide-y divide-border/60 border-t border-border">
              {tasks.map((task) => {
                const status = taskGraphStatus[task.status]
                const assignee = memberById.get(task.memberId ?? '')
                const Icon = task.status === 'completed' ? Check : Circle
                return (
                  <li key={task.taskId}>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`查看任务 ${task.title}，${status.label}${assignee ? `，@${assignee.name}` : ''}`}
                      className="h-auto w-full justify-start rounded-none px-3.5 py-2 text-left font-normal focus-visible:ring-inset [&_svg]:size-3.5"
                      onClick={() => locateTask(task)}
                    >
                      <Icon
                        aria-hidden="true"
                        className="size-3.5 shrink-0"
                        style={{ color: `var(--swarm-graph-${status.tone})` }}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{task.title}</span>
                        {assignee && (
                          <span className="block truncate text-[11px] text-muted-foreground">@{assignee.name}</span>
                        )}
                      </span>
                      <span className="text-xs text-muted-foreground">{status.label}</span>
                    </Button>
                  </li>
                )
              })}
            </ul>
          </CollapsibleSection>
        ) : null}
        {children}
        <section aria-label="任务主题" className="space-y-2 pt-1.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">任务主题</h3>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="xs" variant="ghost" disabled={Boolean(disabledReason)}>
                  <Plus /> 新建
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={onAddTask}>
                  <ListPlus /> 新建任务
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={onAddGroup}>
                  <FolderPlus /> 新建工作组
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          {topics.map((topic) => {
            const completed = topic.tasks.filter((task) => task.status === 'completed').length
            const firstStatus = topic.tasks[0]?.status
            const status =
              firstStatus && topic.tasks.every((task) => task.status === firstStatus)
                ? taskGraphStatus[firstStatus]
                : undefined
            const description =
              topic.tasks.find((task) => task.error)?.error ??
              topic.tasks.find((task) => task.description && task.description !== topic.title)?.description
            const assignee = topic.tasks.length === 1 ? memberById.get(topic.tasks[0].memberId ?? '') : undefined
            const summary = [groupNames.get(topic.groupId ?? ''), assignee && `@${assignee.name}`, description]
              .filter(Boolean)
              .join(' · ')
            return (
              <Collapsible
                key={topic.threadId}
                open={openThreads.has(topic.threadId)}
                onOpenChange={(open) => changeThread(topic.threadId, open)}
                className="rounded-lg border border-border/80"
              >
                <CollapsibleTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="group/topic block h-auto w-full min-w-0 rounded-[inherit] px-3.5 py-2.5 text-left text-[13px] focus-visible:ring-inset"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="size-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: `var(--swarm-graph-${status?.tone ?? 'muted'})` }}
                      />
                      <span className="min-w-0 flex-1 truncate font-medium" title={topic.title}>
                        {topic.title}
                      </span>
                      {status && <span className="shrink-0 text-[11px] text-muted-foreground">{status.label}</span>}
                      {topic.tasks.length > 0 && (
                        <span
                          aria-hidden="true"
                          className="swarm-topic-meter h-1 w-6 shrink-0 overflow-hidden rounded-full bg-secondary"
                        >
                          <span
                            className="block h-full rounded-full bg-[var(--color-success)]"
                            style={{ width: `${(completed / topic.tasks.length) * 100}%` }}
                          />
                        </span>
                      )}
                      <span
                        aria-label={`已完成 ${completed} 项，共 ${topic.tasks.length} 项`}
                        className="shrink-0 text-[11px] text-muted-foreground tabular-nums"
                      >
                        {completed}/{topic.tasks.length}
                      </span>
                      <ChevronRight
                        aria-hidden="true"
                        className="shrink-0 text-muted-foreground transition-transform group-data-[state=open]/topic:rotate-90 motion-reduce:transition-none"
                      />
                    </span>
                    {summary && (
                      <span className="mt-1 block truncate pl-3.5 text-xs font-normal text-muted-foreground">
                        {summary}
                      </span>
                    )}
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent forceMount hidden={!openThreads.has(topic.threadId)}>
                  {topic.tasks.length ? (
                    <ul className="divide-y divide-border border-t border-border">
                      {topic.tasks.map((task) => (
                        <TaskRow
                          key={task.taskId}
                          id={`${id}-task-${task.taskId}`}
                          task={task}
                          member={memberById.get(task.memberId ?? '')}
                          group={task.groupId !== topic.groupId ? groupNames.get(task.groupId ?? '') : undefined}
                          canEdit={!disabledReason}
                          active={team.status === 'active'}
                          onEdit={onEditTask}
                          onOpenMember={onOpenMember}
                        />
                      ))}
                    </ul>
                  ) : (
                    <p className="border-t border-border px-3.5 py-2 text-xs text-muted-foreground">暂无任务。</p>
                  )}
                </CollapsibleContent>
              </Collapsible>
            )
          })}
          {emptyGroups.map((group) => (
            <p
              key={group.groupId}
              className="flex items-center gap-2 rounded-lg border border-border/80 px-3.5 py-2.5 text-xs text-muted-foreground"
            >
              <Folder className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{group.name}</span> 暂无任务
            </p>
          ))}
          {!topics.length && !emptyGroups.length && <p className="text-xs text-muted-foreground">暂无任务。</p>}
        </section>
        <section aria-label="团队成员" className="space-y-2 pt-1.5 pb-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">团队成员</h3>
            <Button size="xs" variant="ghost" disabled={Boolean(disabledReason)} onClick={onAddMember}>
              <UserRoundPlus /> 添加成员
            </Button>
          </div>
          {coordinator && (
            <div className="flex items-start gap-2.5">
              <AgentAvatar
                seed={coordinator.memberId}
                name={coordinator.name}
                avatar={coordinator.avatar}
                className="size-8 rounded-md bg-secondary p-1"
              />
              <div className="min-w-0 flex-1">
                <SwarmTextButton
                  className="text-foreground hover:text-primary"
                  onClick={() => onOpenMember(coordinator.memberId)}
                >
                  协调者 · @{coordinator.name}
                </SwarmTextButton>
                {coordinatorPost && (
                  <SwarmTextButton
                    className="mt-1 block w-full truncate text-left font-normal text-muted-foreground hover:text-foreground"
                    aria-label={`查看协调者的帖子 #${coordinatorPost.seq}`}
                    onClick={() => onOpenPost(coordinatorPost.seq)}
                  >
                    #{coordinatorPost.seq} {coordinatorPost.text}
                  </SwarmTextButton>
                )}
              </div>
            </div>
          )}
          {workers.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {(showAllMembers ? workers : workers.slice(0, 5)).map((member) => (
                <Button
                  key={member.memberId}
                  variant="outline"
                  size="xs"
                  title={member.duty}
                  aria-label={`查看成员 ${member.name}，${memberGraphStatus[member.status].label}`}
                  className="max-w-full gap-1 rounded-full shadow-none"
                  onClick={() => onOpenMember(member.memberId)}
                >
                  <AgentAvatar seed={member.memberId} name={member.name} avatar={member.avatar} className="size-4" />
                  <span className="truncate">@{member.name}</span>
                </Button>
              ))}
              {workers.length > 5 && (
                <Button
                  size="xs"
                  variant="ghost"
                  aria-expanded={showAllMembers}
                  onClick={() => setShowAllMembers(!showAllMembers)}
                >
                  {showAllMembers ? '收起成员' : `+${workers.length - 5} 位成员`}
                </Button>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
