import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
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
import type { SwarmMember, SwarmPost, SwarmSnapshot, SwarmTask } from '@pi-meme/contracts/swarm'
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
import { taskGraphStatus } from './swarm-graph-data'
import type { SwarmRetryRequest } from './swarm-management'

type SwarmOverviewProps = {
  snapshot: SwarmSnapshot
  disabledReason?: string
  allTasksDone?: boolean
  children: ReactNode
  onOpenMember: (memberId: string) => void
  onOpenMembers: () => void
  onOpenPost: (seq: number) => void
  onAddMember: () => void
  onAddGroup: () => void
  onAddTask: () => void
  onEditTask: (task: SwarmTask) => void
  onRetryTask?: (request: SwarmRetryRequest) => void
  onStartSwarm?: () => void
  onCloseSwarm?: () => void
}

const taskPreviewLimit = 8
const memberPreviewLimit = 5
const memberNameOrder = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })

function TaskMark({ task }: { task: SwarmTask }) {
  const status = taskGraphStatus[task.status]
  const Icon = task.status === 'completed' ? Check : status.tone === 'muted' ? Circle : CircleDot
  return (
    <Icon aria-hidden="true" className="size-3.5 shrink-0" style={{ color: `var(--swarm-graph-${status.tone})` }} />
  )
}

function TaskAssignee({ member }: { member: SwarmMember }) {
  return (
    <span
      className="inline-flex min-w-0 max-w-36 items-center gap-1 rounded-full bg-secondary/60 px-2 py-0.5 text-xs text-muted-foreground"
      title={`@${member.name}`}
    >
      <AgentAvatar seed={member.memberId} name={member.name} avatar={member.avatar} className="size-4" />
      <span className="truncate">{member.name}</span>
    </span>
  )
}

function threadStatus(tasks: readonly SwarmTask[]) {
  const first = tasks[0]?.status
  if (!first) return undefined
  if (tasks.every((task) => task.status === first)) return taskGraphStatus[first]
  if (tasks.some((task) => task.status === 'running' || task.status === 'queued')) {
    return { label: '进行中', tone: 'accent' }
  }
  if (tasks.some((task) => task.status === 'failed' || task.status === 'interrupted')) {
    return { label: '待处理', tone: 'danger' }
  }
  return { label: '待完成', tone: 'muted' }
}

function RedispatchPrompt({ taskId, memberId }: { taskId: string; memberId: string }) {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const operation = JSON.stringify({ action: 'task', taskId, memberId, status: 'pending' })
  const prompt = `请使用 swarm 的 task 操作续派已有任务，沿用原任务与成员。操作参数为 ${operation}。请等成员报告后告诉我结果。`
  return (
    <div className="flex flex-col gap-1">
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
  onRetryTask,
  onOpenMember,
}: Pick<SwarmOverviewProps, 'onRetryTask' | 'onOpenMember'> & {
  id: string
  task: SwarmTask
  member?: SwarmMember
  group?: string
  canEdit: boolean
  active: boolean
  onEdit: (task: SwarmTask) => void
}) {
  const status = taskGraphStatus[task.status]
  const interruptedAssignee =
    active && task.status === 'interrupted' && member?.role === 'member' && member.status !== 'removed'
      ? member
      : undefined
  return (
    <li
      id={id}
      tabIndex={-1}
      className="flex flex-col gap-1 px-4 py-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
      <div className="flex min-w-0 items-center gap-2">
        <TaskMark task={task} />
        <span className="min-w-0 flex-1">
          <span className="block font-medium [overflow-wrap:anywhere]">{task.title}</span>
          <span
            className={cn('block text-xs text-muted-foreground', task.status === 'completed' && !group && 'sr-only')}
          >
            {[status.label, group].filter(Boolean).join(' · ')}
          </span>
        </span>
        {member && (
          <SwarmTextButton
            className="min-w-0 max-w-[37%] text-muted-foreground hover:text-foreground"
            aria-label={`查看成员 ${member.name}`}
            onClick={() => onOpenMember(member.memberId)}
          >
            <TaskAssignee member={member} />
          </SwarmTextButton>
        )}
        {canEdit && interruptedAssignee?.agentId && onRetryTask && (
          <Button
            size="xs"
            variant="outline"
            aria-label={`重试任务 ${task.title}`}
            onClick={(event) => {
              const button = event.currentTarget
              onRetryTask({
                kind: 'retry',
                task,
                member: interruptedAssignee,
                restoreFocus: () => {
                  const target = button.isConnected ? button : document.getElementById(id)
                  target?.focus({ preventScroll: true })
                },
              })
            }}
          >
            重试
          </Button>
        )}
        {canEdit && !['completed', 'cancelled', 'running', 'waiting'].includes(task.status) && (
          <Button size="icon-sm" variant="ghost" aria-label={`管理任务 ${task.title}`} onClick={() => onEdit(task)}>
            <Pencil />
          </Button>
        )}
      </div>
      {(task.report || (task.description && task.description !== task.title)) && (
        <SwarmInlineDetails title={task.report ? '任务结果' : '任务说明'}>
          {task.description && task.description !== task.title && (
            <p className="whitespace-pre-wrap leading-relaxed text-muted-foreground select-text [overflow-wrap:anywhere]">
              {task.description}
            </p>
          )}
          {task.report && (
            <p className="whitespace-pre-wrap leading-relaxed select-text [overflow-wrap:anywhere]">{task.report}</p>
          )}
        </SwarmInlineDetails>
      )}
      {task.error && <p className="whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]">{task.error}</p>}
      {interruptedAssignee && (
        <RedispatchPrompt
          key={interruptedAssignee.memberId}
          taskId={task.taskId}
          memberId={interruptedAssignee.memberId}
        />
      )}
    </li>
  )
}

export function SwarmOverview({
  snapshot,
  disabledReason,
  allTasksDone = false,
  children,
  onOpenMember,
  onOpenMembers,
  onOpenPost,
  onAddMember,
  onAddGroup,
  onAddTask,
  onEditTask,
  onRetryTask,
  onStartSwarm,
  onCloseSwarm,
}: SwarmOverviewProps) {
  const { team, tasks, groups, members, threads } = snapshot
  const id = useId()
  const [showGoal, setShowGoal] = useState(false)
  const [showAllTasks, setShowAllTasks] = useState(false)
  const firstRevealedTask = useRef<HTMLButtonElement>(null)
  const [memberFilter, setMemberFilter] = useState<string>()
  const [openThreads, setOpenThreads] = useState<ReadonlySet<string>>(() => new Set())
  const memberById = useMemo(() => new Map(members.map((member) => [member.memberId, member])), [members])
  const groupNames = useMemo(
    () => new Map(groups.filter((group) => group.name.trim()).map((group) => [group.groupId, group.name])),
    [groups],
  )
  const workers = useMemo(
    () =>
      members
        .filter((member) => member.role === 'member' && member.status !== 'removed')
        .sort((a, b) => memberNameOrder.compare(a.name, b.name)),
    [members],
  )
  const selectedMember = workers.find((member) => member.memberId === memberFilter)
  const visibleTasks = useMemo(
    () => (selectedMember ? tasks.filter((task) => task.memberId === selectedMember.memberId) : tasks),
    [selectedMember, tasks],
  )
  const recentTasks = useMemo(
    () => visibleTasks.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [visibleTasks],
  )
  const topics = useMemo(() => {
    const byThread = new Map(threads.map((thread) => [thread.threadId, { ...thread, tasks: [] as SwarmTask[] }]))
    for (const task of visibleTasks) {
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
      .filter((topic) => !selectedMember || topic.tasks.length > 0)
      .map((topic) => ({
        ...topic,
        groupIds: new Set(
          topic.tasks.length ? topic.tasks.map((task) => task.groupId ?? topic.groupId) : [topic.groupId],
        ),
      }))
  }, [threads, visibleTasks, selectedMember])
  const usedGroups = new Set(topics.flatMap((topic) => [...topic.groupIds]))
  const emptyGroups = selectedMember
    ? []
    : groups.filter((group) => group.name.trim() && !usedGroups.has(group.groupId))
  const done = visibleTasks.filter((task) => task.status === 'completed').length
  const postsByMember = useMemo(() => {
    const latest = new Map<string, SwarmPost>()
    for (const post of snapshot.posts) {
      if (post.author.kind === 'member' && post.seq > (latest.get(post.author.memberId)?.seq ?? 0)) {
        latest.set(post.author.memberId, post)
      }
    }
    return latest
  }, [snapshot.posts])
  const coordinator = memberById.get(team.coordinatorMemberId)
  const coordinatorPost = postsByMember.get(team.coordinatorMemberId)
  const goal = team.goal.trim()
  const [headline, ...lines] = goal.split('\n')
  const goalDescription = lines.join('\n').trim()
  const longGoal = goal.length > 180 || lines.length > 3
  function groupLabel(groupId?: string) {
    return groupNames.get(groupId ?? '') ?? (groupNames.size ? '未分组' : undefined)
  }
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
      <div className="swarm-column flex flex-col gap-4 py-4 text-chrome-base">
        <section aria-label="蜂群目标" className="swarm-card swarm-goal p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="swarm-caption">目标</h3>
            {onStartSwarm ? (
              <Button size="xs" variant="ghost" onClick={onStartSwarm}>
                <Plus /> 发起新目标
              </Button>
            ) : allTasksDone && onCloseSwarm && !disabledReason ? (
              <Button size="xs" variant="outline" onClick={onCloseSwarm}>
                结束 Swarm
              </Button>
            ) : null}
          </div>
          <div className={cn('select-text [overflow-wrap:anywhere]', longGoal && !showGoal && 'line-clamp-3')}>
            <p className="text-chrome-title font-semibold leading-relaxed">{headline}</p>
            {goalDescription && (
              <p className="mt-1 whitespace-pre-wrap leading-relaxed text-muted-foreground">{goalDescription}</p>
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
        {tasks.length > 0 && (
          <CollapsibleSection
            className="swarm-card"
            triggerClassName="px-4 py-2 text-chrome-base"
            contentClassName="gap-0 p-0"
            title={
              <span className="flex min-w-0 items-center gap-2">
                {visibleTasks.length > 0 && done === visibleTasks.length ? (
                  <Check className="size-5 rounded-full bg-[var(--color-success)]/15 p-0.5 text-[var(--color-success)]" />
                ) : (
                  <CircleDot className="size-4 text-primary" />
                )}
                <span className="min-w-0 flex-1 text-muted-foreground">
                  <strong className="font-semibold text-foreground tabular-nums">
                    {done} / {visibleTasks.length}
                  </strong>{' '}
                  项任务已完成
                </span>
                {visibleTasks.length > 0 && done !== visibleTasks.length && (
                  <span
                    aria-hidden="true"
                    className="swarm-topic-meter h-1 w-12 shrink-0 overflow-hidden rounded-full bg-secondary"
                  >
                    <span
                      className="block h-full rounded-full bg-[var(--color-success)]"
                      style={{ width: `${(done / visibleTasks.length) * 100}%` }}
                    />
                  </span>
                )}
              </span>
            }
          >
            {recentTasks.length === 0 && (
              <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">该成员暂无任务。</p>
            )}
            <ul className="divide-y divide-border/60 border-t border-border">
              {(showAllTasks ? recentTasks : recentTasks.slice(0, taskPreviewLimit)).map((task, index) => {
                const status = taskGraphStatus[task.status]
                const assignee = memberById.get(task.memberId ?? '')
                return (
                  <li key={task.taskId}>
                    <Button
                      ref={index === taskPreviewLimit ? firstRevealedTask : undefined}
                      variant="ghost"
                      size="sm"
                      aria-label={`查看任务 ${task.title}，${status.label}${assignee ? `，@${assignee.name}` : ''}`}
                      className="h-auto w-full justify-start rounded-none px-4 py-2 text-left font-normal focus-visible:ring-inset"
                      onClick={() => locateTask(task)}
                    >
                      <TaskMark task={task} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{task.title}</span>
                        {(task.error || task.report) && (
                          <span
                            className={cn(
                              'block truncate text-xs',
                              task.error ? 'text-destructive' : 'text-muted-foreground',
                            )}
                          >
                            {task.error || task.report}
                          </span>
                        )}
                      </span>
                      {task.status !== 'completed' && (
                        <span className="shrink-0 text-xs text-muted-foreground">{status.label}</span>
                      )}
                      {assignee && <TaskAssignee member={assignee} />}
                    </Button>
                  </li>
                )
              })}
            </ul>
            {!showAllTasks && recentTasks.length > taskPreviewLimit && (
              <Button
                size="xs"
                variant="ghost"
                className="m-2 self-start text-muted-foreground"
                onClick={() => {
                  setShowAllTasks(true)
                  window.requestAnimationFrame(() => firstRevealedTask.current?.focus({ preventScroll: true }))
                }}
              >
                再显示 {recentTasks.length - taskPreviewLimit} 项任务
              </Button>
            )}
          </CollapsibleSection>
        )}
        {children}
        <section aria-label="线程" className="flex flex-col gap-2 pt-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">线程</h3>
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
            const status = threadStatus(topic.tasks)
            const description =
              topic.tasks.find((task) => task.error)?.error ??
              topic.tasks.find((task) => task.description && task.description !== topic.title)?.description
            const workGroups = [...new Set([...topic.groupIds].map(groupLabel))]
            const summary = [workGroups.join('、'), description].filter(Boolean).join(' · ')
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
                    className="group/topic block h-auto w-full min-w-0 rounded-[inherit] px-4 py-3 text-left text-chrome-base focus-visible:ring-inset"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="size-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: `var(--swarm-graph-${status?.tone ?? 'muted'})` }}
                      />
                      <span className="min-w-0 truncate font-medium" title={topic.title}>
                        {topic.title}
                      </span>
                      {status && <span className="shrink-0 text-chrome-xs text-muted-foreground">{status.label}</span>}
                      <span className="ml-auto inline-flex shrink-0 items-center gap-1">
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
                          className="text-chrome-xs text-muted-foreground tabular-nums"
                        >
                          {completed}/{topic.tasks.length}
                        </span>
                      </span>
                      <ChevronRight
                        aria-hidden="true"
                        className="shrink-0 text-muted-foreground transition-transform group-data-[state=open]/topic:rotate-90 motion-reduce:transition-none"
                      />
                    </span>
                    {summary && (
                      <span className="mt-1 block truncate pl-4 text-xs font-normal text-muted-foreground">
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
                          group={workGroups.length > 1 ? groupLabel(task.groupId ?? topic.groupId) : undefined}
                          canEdit={!disabledReason}
                          active={team.status === 'active'}
                          onEdit={onEditTask}
                          onRetryTask={onRetryTask}
                          onOpenMember={onOpenMember}
                        />
                      ))}
                    </ul>
                  ) : (
                    <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">暂无任务。</p>
                  )}
                </CollapsibleContent>
              </Collapsible>
            )
          })}
          {emptyGroups.map((group) => (
            <p
              key={group.groupId}
              className="flex items-center gap-2 rounded-lg border border-border/80 px-4 py-3 text-xs text-muted-foreground"
            >
              <Folder className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{group.name}</span> 暂无任务
            </p>
          ))}
          {!topics.length && !emptyGroups.length && <p className="text-xs text-muted-foreground">暂无任务。</p>}
        </section>
        <section aria-label="团队成员" className="flex flex-col gap-2 pt-2 pb-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">团队成员</h3>
            <Button size="xs" variant="ghost" disabled={Boolean(disabledReason)} onClick={onAddMember}>
              <UserRoundPlus /> 添加成员
            </Button>
          </div>
          {coordinator && (
            <div className="flex items-start gap-2 rounded-lg bg-secondary/40 p-4">
              <AgentAvatar
                seed={coordinator.memberId}
                name={coordinator.name}
                avatar={coordinator.avatar}
                className="swarm-avatar size-8"
              />
              <div className="min-w-0 flex-1">
                <SwarmTextButton
                  className="text-foreground hover:text-primary"
                  title={`@${coordinator.name}`}
                  onClick={() => onOpenMember(coordinator.memberId)}
                >
                  协调者
                </SwarmTextButton>
                {coordinatorPost && (
                  <SwarmTextButton
                    className="mt-1 block w-full text-left font-normal text-muted-foreground hover:text-foreground"
                    aria-label={`查看协调者的帖子 #${coordinatorPost.seq}`}
                    onClick={() => onOpenPost(coordinatorPost.seq)}
                  >
                    <span className="line-clamp-3 leading-relaxed [overflow-wrap:anywhere]">
                      {coordinatorPost.text}
                    </span>
                  </SwarmTextButton>
                )}
              </div>
            </div>
          )}
          {workers.length > 0 && (
            <div role="group" aria-label="按成员筛选任务" className="flex flex-wrap gap-1">
              <Button
                size="xs"
                variant="outline"
                className="gap-1 rounded-full shadow-none aria-pressed:border-primary/45 aria-pressed:bg-primary/10"
                aria-pressed={!selectedMember}
                onClick={() => setMemberFilter(undefined)}
              >
                <span className="flex -space-x-1.5" aria-hidden="true">
                  {workers.slice(0, memberPreviewLimit).map((member) => (
                    <AgentAvatar
                      key={member.memberId}
                      seed={member.memberId}
                      name={member.name}
                      avatar={member.avatar}
                      className="size-4 rounded-full bg-secondary ring-1 ring-background"
                    />
                  ))}
                </span>
                全部
              </Button>
              {workers.slice(0, memberPreviewLimit).map((member) => {
                const preview = postsByMember.get(member.memberId)?.text.trim().replace(/\s+/g, ' ')
                const label = `@${member.name}`
                return (
                  <Button
                    key={member.memberId}
                    variant="outline"
                    size="xs"
                    title={
                      preview ? `${label} · ${preview.slice(0, 160)}${preview.length > 160 ? '…' : ''}` : member.duty
                    }
                    aria-label={label}
                    aria-pressed={selectedMember?.memberId === member.memberId}
                    className="max-w-full gap-1 rounded-full shadow-none aria-pressed:border-primary/45 aria-pressed:bg-primary/10"
                    onClick={() => setMemberFilter(member.memberId)}
                  >
                    <AgentAvatar seed={member.memberId} name={member.name} avatar={member.avatar} className="size-4" />
                    <span className="truncate">{label}</span>
                  </Button>
                )
              })}
              {workers.length > memberPreviewLimit && (
                <Button
                  size="xs"
                  variant="ghost"
                  aria-label={`查看其余 ${workers.length - memberPreviewLimit} 位成员`}
                  className="rounded-full text-muted-foreground"
                  onClick={onOpenMembers}
                >
                  +{workers.length - memberPreviewLimit}
                </Button>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
