import type { SwarmSnapshot } from '@pi-meme/contracts/swarm'

export type SwarmStatusSummary = {
  active: boolean
  closed: boolean
  totalTasks: number
  activeTasks: number
  completedTasks: number
  activeMembers: number
  allTasksDone: boolean
  runningCount: number
}

const activeTaskStatuses = new Set(['pending', 'queued', 'running', 'waiting', 'in_review'])
const terminalTaskStatuses = new Set(['completed', 'cancelled'])
const activeMemberStatuses = new Set(['starting', 'running', 'queued', 'waiting'])

export function summarizeSwarmStatus(snapshot?: SwarmSnapshot): SwarmStatusSummary {
  if (!snapshot) {
    return {
      active: false,
      closed: false,
      totalTasks: 0,
      activeTasks: 0,
      completedTasks: 0,
      activeMembers: 0,
      allTasksDone: false,
      runningCount: 0,
    }
  }
  const active = snapshot.team.status === 'active'
  const closed = snapshot.team.status === 'closed'
  const totalTasks = snapshot.tasks.length
  const activeTasks = snapshot.tasks.filter((task) => activeTaskStatuses.has(task.status)).length
  const completedTasks = snapshot.tasks.filter((task) => task.status === 'completed').length
  const activeMembers = snapshot.members.filter(
    (member) => member.role === 'member' && activeMemberStatuses.has(member.status),
  ).length
  const allTasksDone =
    active &&
    totalTasks > 0 &&
    snapshot.tasks.every((task) => terminalTaskStatuses.has(task.status)) &&
    activeMembers === 0
  const runningCount = active ? (activeTasks > 0 ? activeTasks : activeMembers) : 0

  return {
    active,
    closed,
    totalTasks,
    activeTasks,
    completedTasks,
    activeMembers,
    allTasksDone,
    runningCount,
  }
}

export function swarmSyncLabel(connected: boolean, error: string, snapshot?: SwarmSnapshot) {
  if (!connected) return '离线'
  if (error) return '同步失败'
  if (snapshot?.team.status === 'closed') return '已结束'
  if (summarizeSwarmStatus(snapshot).allTasksDone) return '任务已完成·待关闭'
  return '实时运行中'
}
