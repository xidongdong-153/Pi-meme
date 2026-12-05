import { useMemo, useState } from 'react'
import { ChevronRight, Copy, FolderPlus, ListPlus, Pencil, UsersRound } from 'lucide-react'
import type { SwarmSnapshot, SwarmTask } from '@pi-meme/contracts/swarm'
import { Button } from '@pi-meme/ui/components/ui/button'
import { cn } from '@pi-meme/ui/lib/utils'

const taskStatuses: Record<SwarmTask['status'], string> = {
  pending: '待分派',
  queued: '排队中',
  running: '进行中',
  waiting: '等待中',
  in_review: '待复核',
  completed: '已完成',
  failed: '失败',
  interrupted: '已中断',
  cancelled: '已取消',
}

type SwarmOverviewProps = {
  snapshot: SwarmSnapshot
  disabledReason?: string
  onOpenMember: (memberId: string) => void
  onAddMember: () => void
  onAddGroup: () => void
  onAddTask: () => void
  onEditTask: (task: SwarmTask) => void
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

export function SwarmOverview({
  snapshot,
  disabledReason,
  onOpenMember,
  onAddMember,
  onAddGroup,
  onAddTask,
  onEditTask,
}: SwarmOverviewProps) {
  const { team, tasks, groups, members, threads } = snapshot
  const memberById = useMemo(() => new Map(members.map((member) => [member.memberId, member])), [members])
  const threadById = useMemo(() => new Map(threads.map((thread) => [thread.threadId, thread])), [threads])
  const groupById = useMemo(() => new Map(groups.map((group) => [group.groupId, group])), [groups])
  const grouped = new Map<string | undefined, SwarmTask[]>(groups.map((group) => [group.groupId, []]))
  let completed = 0
  for (const task of tasks) {
    const group = groupById.get(task.groupId ?? threadById.get(task.threadId)?.groupId ?? '')?.groupId
    const entries = grouped.get(group)
    if (entries) {
      entries.push(task)
    } else {
      grouped.set(group, [task])
    }
    if (task.status === 'completed') {
      completed++
    }
  }
  const activeTasks = tasks.filter((task) => task.status === 'queued' || task.status === 'running').length
  const waitingReview = tasks.filter((task) => task.status === 'in_review').length
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-auto px-3 py-4 text-xs">
      <section aria-label="蜂群目标" className="space-y-2">
        <h3 className="flex flex-wrap items-baseline gap-2 text-sm font-semibold [overflow-wrap:anywhere]">
          {team.title || '目标'}
          {team.status === 'closed' && <span className="text-xs font-normal text-muted-foreground">已结束</span>}
        </h3>
        <p className="whitespace-pre-wrap text-foreground leading-relaxed select-text [overflow-wrap:anywhere]">
          {team.goal}
        </p>
      </section>
      <section aria-label="任务进度" className="space-y-2 rounded-lg border border-border bg-secondary/20 p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-medium">任务进度</h3>
          <span className="font-medium tabular-nums">
            {completed} / {tasks.length} 已完成
          </span>
        </div>
        <progress
          aria-label="已完成任务"
          value={completed}
          max={Math.max(tasks.length, 1)}
          className="block h-1.5 w-full accent-primary"
        />
        {(activeTasks > 0 || waitingReview > 0) && (
          <p className="flex flex-wrap gap-x-3 text-muted-foreground">
            {activeTasks > 0 && <span>{activeTasks} 运行或排队</span>}
            {waitingReview > 0 && <span>{waitingReview} 待复核</span>}
          </p>
        )}
      </section>
      <section aria-label="工作组与任务" className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="mr-auto text-sm font-semibold">工作组与任务</h3>
          <Button size="xs" variant="outline" disabled={Boolean(disabledReason)} onClick={onAddGroup}>
            <FolderPlus /> 新建工作组
          </Button>
          <Button size="xs" variant="outline" disabled={Boolean(disabledReason)} onClick={onAddTask}>
            <ListPlus /> 新建任务
          </Button>
          <Button size="xs" variant="outline" disabled={Boolean(disabledReason)} onClick={onAddMember}>
            <UsersRound /> 添加成员
          </Button>
        </div>
        {disabledReason && <p className="text-muted-foreground">{disabledReason}</p>}
        {grouped.size ? (
          [...grouped].map(([groupId, entries]) => (
            <details key={groupId ?? 'ungrouped'} open className="group/swarm rounded-lg border border-border">
              <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2.5 font-medium focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                <ChevronRight
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-muted-foreground group-open/swarm:rotate-90"
                />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  {groupId ? groupById.get(groupId)?.name : '未分组'}
                </span>
                <span
                  className="shrink-0 font-normal text-muted-foreground tabular-nums"
                  aria-label={`已完成 ${entries.filter((task) => task.status === 'completed').length} 项，共 ${entries.length} 项`}
                >
                  {entries.filter((task) => task.status === 'completed').length}/{entries.length}
                </span>
              </summary>
              {entries.length ? (
                <ul className="divide-y divide-border border-t border-border">
                  {entries.map((task) => {
                    const member = task.memberId ? memberById.get(task.memberId) : undefined
                    const thread = threadById.get(task.threadId)
                    return (
                      <li key={task.taskId} className="space-y-1.5 px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{task.title}</span>
                          <span
                            className={cn(
                              'shrink-0 text-muted-foreground',
                              task.status === 'failed' && 'text-destructive',
                            )}
                          >
                            {taskStatuses[task.status]}
                          </span>
                          {!disabledReason &&
                            !['completed', 'cancelled', 'running', 'waiting'].includes(task.status) && (
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label={`管理任务 ${task.title}`}
                                onClick={() => onEditTask(task)}
                              >
                                <Pencil />
                              </Button>
                            )}
                        </div>
                        {(member || (thread && thread.title !== task.title)) && (
                          <div className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
                            {member && (
                              <button
                                type="button"
                                className="rounded-sm hover:text-primary focus-visible:ring-2 focus-visible:ring-ring [overflow-wrap:anywhere]"
                                onClick={() => onOpenMember(member.memberId)}
                              >
                                {member.name}
                              </button>
                            )}
                            {thread && thread.title !== task.title && (
                              <span className="[overflow-wrap:anywhere]">{thread.title}</span>
                            )}
                          </div>
                        )}
                        {task.description && (
                          <p className="whitespace-pre-wrap leading-relaxed text-muted-foreground select-text [overflow-wrap:anywhere]">
                            {task.description}
                          </p>
                        )}
                        {task.report && (
                          <details className="rounded-md bg-secondary/40 p-2">
                            <summary className="cursor-pointer rounded-sm font-medium focus-visible:ring-2 focus-visible:ring-ring">
                              任务结果
                            </summary>
                            <p className="pt-2 whitespace-pre-wrap leading-relaxed select-text [overflow-wrap:anywhere]">
                              {task.report}
                            </p>
                          </details>
                        )}
                        {task.error && (
                          <p className="whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]">{task.error}</p>
                        )}
                        {snapshot.team.status === 'active' &&
                          task.status === 'interrupted' &&
                          member?.role === 'member' &&
                          member.status !== 'removed' && (
                            <RedispatchPrompt key={member.memberId} taskId={task.taskId} memberId={member.memberId} />
                          )}
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="border-t border-border px-3 py-2.5 text-muted-foreground">该组暂无任务。</p>
              )}
            </details>
          ))
        ) : (
          <p className="text-muted-foreground">暂无任务。</p>
        )}
      </section>
    </div>
  )
}
