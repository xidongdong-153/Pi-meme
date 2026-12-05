import type { SwarmMember, SwarmMemberStatus, SwarmPost, SwarmTask, SwarmTaskStatus } from '@pi-meme/contracts/swarm'
import {
  layoutHive,
  layoutMentions,
  type GraphColor,
  type GraphScene,
  type HiveCell,
  type HiveGroup,
  type MentionLink,
  type MentionNode,
} from './swarm-graph-layout'
import type { SwarmGraphState } from './swarm-replay'

export type SwarmGraphView = 'hive' | 'mentions'
export type SwarmGraphOptions = {
  view: SwarmGraphView
  hideInactive: boolean
  expandBroadcast: boolean
}

type StatusStyle = { label: string; tone: GraphColor; waiting?: boolean }

export const memberGraphStatus: Record<SwarmMemberStatus, StatusStyle> = {
  idle: { label: '空闲', tone: 'muted' },
  starting: { label: '启动中', tone: 'teal' },
  queued: { label: '排队中', tone: 'amber', waiting: true },
  running: { label: '执行中', tone: 'teal' },
  waiting: { label: '等待消息', tone: 'amber', waiting: true },
  waiting_children: { label: '等待成员', tone: 'amber', waiting: true },
  waiting_input: { label: '等待输入', tone: 'amber', waiting: true },
  completed: { label: '已完成本轮', tone: 'green' },
  failed: { label: '失败', tone: 'red' },
  interrupted: { label: '已中断', tone: 'red' },
  stopped: { label: '已停止', tone: 'muted' },
  removed: { label: '已移除', tone: 'muted' },
}

export const taskGraphStatus: Record<SwarmTaskStatus, StatusStyle> = {
  pending: { label: '待分派', tone: 'muted' },
  queued: { label: '排队中', tone: 'amber', waiting: true },
  running: { label: '执行中', tone: 'teal' },
  waiting: { label: '等待中', tone: 'amber', waiting: true },
  in_review: { label: '待复核', tone: 'amber', waiting: true },
  completed: { label: '已完成', tone: 'green' },
  failed: { label: '失败', tone: 'red' },
  interrupted: { label: '已中断', tone: 'red' },
  cancelled: { label: '已取消', tone: 'muted' },
}

export type HiveGraphGroup = { id: string | null; name: string; members: SwarmMember[]; tasks: SwarmTask[] }
export type MentionGraphEdge = { id: string; from: string; to: string | null; posts: SwarmPost[] }

export type SwarmGraphModel =
  | { view: 'hive'; scene: GraphScene; groups: HiveGraphGroup[] }
  | { view: 'mentions'; scene: GraphScene; nodes: Map<string | null, MentionNode>; edges: MentionGraphEdge[] }

function memberCell(member: SwarmMember, highlightedMember: string | undefined): HiveCell {
  const status = memberGraphStatus[member.status]
  return {
    target: { kind: 'member', id: member.memberId },
    name: member.name,
    status: status.label,
    tone: status.tone,
    waiting: status.waiting,
    recent: highlightedMember === member.memberId,
  }
}

function taskCell(task: SwarmTask): HiveCell {
  const status = taskGraphStatus[task.status]
  return {
    target: { kind: 'task', id: task.taskId },
    name: task.title,
    status: status.label,
    tone: status.tone,
    waiting: status.waiting,
    done: task.status === 'completed',
  }
}

function buildHive(state: SwarmGraphState): SwarmGraphModel {
  const coordinatorId = state.team?.coordinatorMemberId
  const coordinator = state.members.find((member) => member.memberId === coordinatorId)
  const highlightedAuthor = state.highlightedPost?.author
  const highlightedMember = highlightedAuthor?.kind === 'member' ? highlightedAuthor.memberId : undefined
  const groups = new Map<string | null, HiveGraphGroup>(
    state.groups.map((group) => [group.groupId, { id: group.groupId, name: group.name, members: [], tasks: [] }]),
  )
  const getGroup = (id: string | undefined) => {
    const key = id ?? null
    const existing = groups.get(key)
    if (existing) return existing
    const group: HiveGraphGroup = { id: key, name: id ?? '未分组', members: [], tasks: [] }
    groups.set(key, group)
    return group
  }
  for (const member of state.members) {
    if (member.memberId !== coordinatorId && member.status !== 'removed') getGroup(member.groupId).members.push(member)
  }
  const threads = new Map(state.threads.map((thread) => [thread.threadId, thread]))
  for (const task of state.tasks) getGroup(task.groupId ?? threads.get(task.threadId)?.groupId).tasks.push(task)
  const displayGroups = [...groups.values()]
  const layouts: HiveGroup[] = displayGroups.map((group) => ({
    id: group.id,
    name: group.name,
    done: group.tasks.filter((task) => task.status === 'completed').length,
    total: group.tasks.length,
    cells: [...group.members.map((member) => memberCell(member, highlightedMember)), ...group.tasks.map(taskCell)],
  }))
  return {
    view: 'hive',
    scene: layoutHive(coordinator ? memberCell(coordinator, highlightedMember) : undefined, layouts),
    groups: displayGroups,
  }
}

function memberNodeId(memberId: string) {
  return `member:${memberId}`
}

export const authorLabels = { user: '用户', system: '系统' } as const

function authorNodeId(post: SwarmPost) {
  return post.author.kind === 'member' ? memberNodeId(post.author.memberId) : `author:${post.author.kind}`
}

function mentionTargets(post: SwarmPost, expandBroadcast: boolean): Set<string | null> {
  if (expandBroadcast || !post.mentions.some((mention) => mention.kind === 'all')) {
    return new Set(post.recipientMemberIds.map(memberNodeId))
  }
  const targets = new Set<string | null>([null])
  for (const mention of post.mentions) {
    if (mention.kind === 'member') targets.add(memberNodeId(mention.memberId))
    if (mention.kind === 'group') {
      for (const id of mention.memberIds) targets.add(memberNodeId(id))
    }
  }
  return targets
}

function buildMentions(state: SwarmGraphState, options: SwarmGraphOptions): SwarmGraphModel {
  const nodes = new Map<string | null, MentionNode>()
  const edges = new Map<string, MentionGraphEdge>()
  const active = new Set<string | null>()
  const highlighted = state.highlightedPost && authorNodeId(state.highlightedPost)
  for (const member of state.members) {
    const id = memberNodeId(member.memberId)
    const status = memberGraphStatus[member.status]
    nodes.set(id, {
      id,
      name: member.name,
      target: { kind: 'member', id: member.memberId },
      status: status.label,
      tone: member.role === 'coordinator' ? 'amber' : status.tone,
      recent: id === highlighted,
    })
  }
  const addMember = (id: string) => {
    if (nodes.has(id)) return
    const memberId = id.slice('member:'.length)
    nodes.set(id, { id, name: memberId, target: { kind: 'member', id: memberId }, tone: 'muted' })
  }
  for (const post of state.posts) {
    const targets = mentionTargets(post, options.expandBroadcast)
    if (!targets.size) continue
    const from = authorNodeId(post)
    const actor = post.author
    if (actor.kind === 'member') addMember(from)
    else if (!nodes.has(from)) {
      nodes.set(from, {
        id: from,
        name: authorLabels[actor.kind],
        target: { kind: 'author', id: actor.kind },
        tone: 'muted',
        recent: from === highlighted,
      })
    }
    active.add(from)
    for (const to of targets) {
      if (to === null) {
        if (!nodes.has(null)) nodes.set(null, { id: null, name: '@all', target: { kind: 'broadcast' }, tone: 'amber' })
      } else addMember(to)
      active.add(to)
      const id = JSON.stringify([from, to])
      const edge = edges.get(id)
      if (edge) edge.posts.push(post)
      else edges.set(id, { id, from, to, posts: [post] })
    }
  }
  const links: MentionLink[] = [...edges.values()].map((edge) => ({
    id: edge.id,
    from: edge.from,
    to: edge.to,
    count: edge.posts.length,
    recent: edge.posts.at(-1)?.postId === state.highlightedPost?.postId,
  }))
  const drawNodes = [...nodes.values()].filter((node) => !options.hideInactive || active.has(node.id))
  return { view: 'mentions', scene: layoutMentions(drawNodes, links), nodes, edges: [...edges.values()] }
}

export function buildSwarmGraph(state: SwarmGraphState, options: SwarmGraphOptions): SwarmGraphModel {
  return options.view === 'hive' ? buildHive(state) : buildMentions(state, options)
}
