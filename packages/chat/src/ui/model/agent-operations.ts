import { resolveAgentTarget, type AgentSummary } from '@pi-meme/contracts/collaboration'
import { swarmEntryToolName, swarmToolNames, type SwarmToolAction } from '@pi-meme/contracts/swarm'
import { formatAgentName } from '@pi-meme/ui/lib/agent-name'
import { formatSwarmSeqRange } from './swarm-turns'
import { formatDetailValue } from './tool-details'
import type { ActivityItem } from './types'

export type AgentOperationItem = Exclude<ActivityItem, { type: 'thinking' | 'narration' }> & {
  name: keyof typeof operationLabels
}
export type AgentOperationTarget = Pick<AgentSummary, 'name' | 'avatar'> & { agentId?: string }

const swarmOperations = new Set<string>([swarmEntryToolName, ...swarmToolNames])
const operationLabels = {
  spawn_agent: { action: '创建成员', running: '正在创建成员…', complete: '已创建 1 个成员' },
  send_message: { action: '发送消息', running: '正在向成员发送消息…', complete: '已向 1 个成员发送消息' },
  followup_task: { action: '继续成员任务', running: '正在恢复成员…', complete: '已恢复 1 个成员' },
  interrupt_agent: { action: '关闭成员', running: '正在关闭成员…', complete: '已关闭 1 个成员' },
  [swarmEntryToolName]: { action: '启用 Swarm 工具', running: '正在启用 Swarm 工具…', complete: '已启用 Swarm 工具' },
  swarm: { action: '更新 Swarm', running: '正在更新 Swarm…', complete: '已更新 Swarm' },
  post_message: { action: '发布消息', running: '正在发布消息…', complete: '已发布消息' },
  read_board: { action: '读取消息板', running: '正在读取消息板…', complete: '已读取消息板' },
  swarm_wait: { action: '等待 Swarm 消息', running: '正在等待 Swarm 消息…', complete: '等待已结束' },
} as const

const swarmActions = {
  create: '建立 Swarm',
  status: '查看 Swarm 状态',
  models: '读取成员模型',
  title: '更新 Swarm 名称',
  add: '添加成员',
  model: '更改成员模型',
  stop: '停止成员',
  remove: '移除成员',
  group: '更新工作组',
  task: '更新任务',
  retry: '重派任务',
  finishTask: '确认任务完成',
  finish: '提交成员报告',
  close: '结束 Swarm',
} satisfies Record<SwarmToolAction['action'], string>

export function isAgentInteraction(item: ActivityItem): item is AgentOperationItem {
  return item.type !== 'thinking' && item.type !== 'narration' && Object.hasOwn(operationLabels, item.name ?? '')
}

export function isSwarmOperation(item: ActivityItem): item is AgentOperationItem {
  return isAgentInteraction(item) && swarmOperations.has(item.name)
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function extractPostSeqs(args: Record<string, unknown>, details: Record<string, unknown>): number[] {
  const seqs = new Set<number>()
  if (typeof details.seq === 'number' && Number.isInteger(details.seq) && details.seq > 0) seqs.add(details.seq)
  if (Array.isArray(details.posts)) {
    for (const post of details.posts) {
      const seq = object(post).seq
      if (typeof seq === 'number' && Number.isInteger(seq) && seq > 0) seqs.add(seq)
    }
  }
  if (Array.isArray(details.postSeqs)) {
    for (const seq of details.postSeqs) {
      if (typeof seq === 'number' && Number.isInteger(seq) && seq > 0) seqs.add(seq)
    }
  }
  if (!seqs.size && Array.isArray(args.seqs)) {
    for (const seq of args.seqs) {
      if (typeof seq === 'number' && Number.isInteger(seq) && seq > 0) seqs.add(seq)
    }
  }
  return [...seqs].sort((a, b) => a - b)
}

export function agentOperation(
  item: AgentOperationItem,
  agents: readonly AgentSummary[],
  caller: AgentSummary | undefined,
  isLive: boolean,
  isPaused: boolean,
) {
  const args = object(item.args)
  const action =
    item.name === 'swarm' && typeof args.action === 'string' && Object.hasOwn(swarmActions, args.action)
      ? swarmActions[args.action as keyof typeof swarmActions]
      : undefined
  const labels = action ? { action, running: `正在${action}…`, complete: `已${action}` } : operationLabels[item.name]
  const result = object(item.result)
  const details = object(result.details ?? item.result)
  const swarmMember =
    item.name === 'swarm' && Array.isArray(details.members)
      ? details.members
          .map(object)
          .find((member) =>
            args.action === 'add'
              ? typeof args.name === 'string' && member.name === args.name
              : typeof args.member_id === 'string' && member.memberId === args.member_id,
          )
      : undefined
  const returned = swarmMember ?? object(item.name === 'spawn_agent' ? details : details.agent)
  const target =
    typeof returned.agentId === 'string'
      ? agents.find((agent) => agent.agentId === returned.agentId)
      : typeof args.target === 'string'
        ? resolveAgentTarget([...agents], caller ?? { taskPath: '/root' }, args.target)
        : undefined
  const identity = target ?? returned
  const isRoot = target && !target.parentAgentId
  const name = isRoot
    ? '协调者'
    : formatAgentName(
        typeof identity.name === 'string'
          ? identity.name
          : typeof args.task_name === 'string'
            ? args.task_name
            : '成员',
      )
  const newSwarmTool = swarmOperations.has(item.name)
  const recipient: AgentOperationTarget | undefined =
    !newSwarmTool || target || swarmMember
      ? {
          name,
          ...(target?.parentAgentId
            ? { agentId: target.agentId, avatar: target.avatar }
            : swarmMember?.role === 'member' && typeof swarmMember.agentId === 'string'
              ? { agentId: swarmMember.agentId }
              : {}),
        }
      : undefined
  const hasResult = item.result !== undefined && item.result !== null
  const running = isLive && item.status === 'running'
  const status =
    item.status === 'error'
      ? 'error'
      : running && !isPaused
        ? 'running'
        : running || (!hasResult && item.status !== 'success')
          ? 'inactive'
          : 'success'
  const queued = item.name === 'followup_task' && details.queued === true
  const historyOnly = item.name === 'send_message' && details.deliveryState === 'history_only'
  const postSeqs = newSwarmTool ? extractPostSeqs(args, details) : []
  const seqRange = formatSwarmSeqRange(postSeqs)
  const compactSeqRange = formatSwarmSeqRange(postSeqs, { showCount: false })
  let summary: string = labels.complete
  if (status === 'running') summary = labels.running
  else if (status === 'error') summary = `${labels.action}失败`
  else if (status === 'inactive') summary = `${labels.action}${running ? '已暂停' : '已中断'}`
  else if (!hasResult)
    summary =
      item.name === 'send_message'
        ? '消息操作已完成'
        : item.name === 'followup_task'
          ? '成员任务已提交'
          : item.name === 'interrupt_agent'
            ? '关闭操作已完成'
            : labels.complete
  else if (queued) summary = '已排队 1 个成员任务'
  else if (historyOnly) summary = '已保存发往 1 个成员的消息'
  else if (isRoot && item.name === 'send_message') summary = '已向协调者发送消息'
  else if (item.name === 'post_message' && typeof details.seq === 'number') summary = `已发布消息 #${details.seq}`
  else if (item.name === 'read_board') {
    const postsCount = Array.isArray(details.posts) ? details.posts.length : postSeqs.length
    if (postsCount > 0 && compactSeqRange) summary = `已读取 ${postsCount} 条消息（${compactSeqRange}）`
    else if (postsCount > 0) summary = `已读取 ${postsCount} 条消息`
    else if (Array.isArray(details.posts)) summary = '已读取消息板（无新消息）'
    else if (typeof args.after_seq === 'number') summary = `已读取 #${args.after_seq} 之后的消息`
    else summary = labels.complete
  } else if (item.name === 'swarm_wait' && details.reason === 'message') {
    summary = seqRange ? `已收到 Swarm 消息（${seqRange}）` : '已收到 Swarm 消息'
  }
  const note =
    status === 'inactive'
      ? running
        ? '操作已暂停'
        : '操作未返回结果'
      : !hasResult
        ? '此历史记录未保存执行详情'
        : queued
          ? '等待当前任务结束后继续'
          : historyOnly
            ? '消息仅保存到历史，未送入当前执行'
            : item.name === 'send_message' && details.delivered === false
              ? '消息已保存，等待接收'
              : undefined
  const operationText = item.name === 'post_message' ? args.text : args.message
  const message = typeof operationText === 'string' ? operationText : undefined
  return {
    summary,
    status,
    recipient,
    message,
    note,
    error: status === 'error' ? formatDetailValue(item.result) || '操作失败，未返回错误详情' : undefined,
  }
}
