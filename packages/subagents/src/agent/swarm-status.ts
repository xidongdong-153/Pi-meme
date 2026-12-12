import type { SwarmSnapshot } from '@pi-meme/contracts/swarm'

export type SwarmStatusOptions = { task_id?: string | null; full?: boolean | null }

function preview(text?: string) {
  return text?.replace(/^(.{240}).+$/su, '$1…')
}

/** 消息板有单独的分页和已读回执。保留原生详情，只精简发给模型的团队快照。 */
export function swarmStatus(snapshot: SwarmSnapshot, options?: SwarmStatusOptions) {
  const { team, members, groups, threads, tasks, posts } = snapshot
  const latestPostSeq = posts.at(-1)?.seq ?? 0
  const details = { team, members, groups, threads, tasks, latestPostSeq }
  if (options?.task_id) {
    const task = tasks.find((item) => item.taskId === options.task_id)
    if (!task) throw new Error('Swarm 任务不存在，请用 status 核对 task_id')
    return { details, text: JSON.stringify({ teamId: team.teamId, task, latestPostSeq }) }
  }
  if (options?.full) return { details, text: JSON.stringify(details) }

  const summary = {
    team: {
      teamId: team.teamId,
      coordinatorMemberId: team.coordinatorMemberId,
      title: team.title,
      goal: preview(team.goal),
      status: team.status,
    },
    members: members.map((member) => ({
      memberId: member.memberId,
      parentMemberId: member.parentMemberId,
      name: member.name,
      role: member.role,
      duty: preview(member.duty),
      groupId: member.groupId,
      status: member.status,
      workspace: member.workspace,
      cwd: member.cwd,
      workspaceNotice: member.workspaceNotice,
      model: member.model && { provider: member.model.provider, id: member.model.id },
      thinkingLevel: member.thinkingLevel,
      readThroughSeq: member.readThroughSeq,
      lastPostSeq: member.lastPostSeq,
    })),
    groups: groups.map(({ groupId, name }) => ({ groupId, name })),
    tasks: tasks.map((task) => ({
      taskId: task.taskId,
      threadId: task.threadId,
      groupId: task.groupId,
      memberId: task.memberId,
      title: preview(task.title),
      status: task.status,
      error: preview(task.error),
      report: preview(task.report),
    })),
    latestPostSeq,
    summary:
      'Briefs omitted, previews limited to 240 characters. Use status with task_id for one complete task or full=true for all details.',
  }
  return { details, text: JSON.stringify(summary) }
}
