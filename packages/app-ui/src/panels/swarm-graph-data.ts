import type { SwarmMember, SwarmMemberStatus, SwarmPost, SwarmTask, SwarmTaskStatus } from '@pi-meme/contracts/swarm'
import { resolveAgentAvatar } from '@pi-meme/ui/components/agent-avatar'
import {
  layoutHive,
  layoutMentions,
  type GraphColor,
  type GraphScene,
  type HiveActivity,
  type HiveCell,
  type HiveGroup,
  type HiveLink,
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

type StatusStyle = { label: string; tone: GraphColor; activity: HiveActivity }

export const memberGraphStatus: Record<SwarmMemberStatus, StatusStyle> = {
  idle: { label: '空闲', tone: 'muted', activity: 'idle' },
  starting: { label: '启动中', tone: 'accent', activity: 'working' },
  queued: { label: '排队中', tone: 'warning', activity: 'waiting' },
  running: { label: '执行中', tone: 'accent', activity: 'working' },
  waiting: { label: '等待消息', tone: 'warning', activity: 'waiting' },
  waiting_children: { label: '等待成员', tone: 'warning', activity: 'waiting' },
  waiting_input: { label: '等待输入', tone: 'warning', activity: 'waiting' },
  completed: { label: '已完成本轮', tone: 'success', activity: 'ended' },
  failed: { label: '失败', tone: 'danger', activity: 'ended' },
  interrupted: { label: '已中断', tone: 'danger', activity: 'ended' },
  stopped: { label: '已停止', tone: 'muted', activity: 'ended' },
  removed: { label: '已移除', tone: 'muted', activity: 'ended' },
}

export const taskGraphStatus: Record<SwarmTaskStatus, StatusStyle> = {
  pending: { label: '待分派', tone: 'muted', activity: 'waiting' },
  queued: { label: '排队中', tone: 'warning', activity: 'waiting' },
  running: { label: '执行中', tone: 'accent', activity: 'working' },
  waiting: { label: '等待中', tone: 'warning', activity: 'waiting' },
  in_review: { label: '待复核', tone: 'warning', activity: 'waiting' },
  completed: { label: '已完成', tone: 'success', activity: 'ended' },
  failed: { label: '失败', tone: 'danger', activity: 'ended' },
  interrupted: { label: '已中断', tone: 'danger', activity: 'ended' },
  cancelled: { label: '已取消', tone: 'muted', activity: 'ended' },
}

export type HiveGraphGroup = { target: HiveGroup['target']; name: string; members: SwarmMember[]; tasks: SwarmTask[] }
type MentionGraphEdge = { id: string; from: string; to: string; broadcast: boolean; posts: SwarmPost[] }

export type SwarmGraphModel =
  | { view: 'hive'; scene: GraphScene; groups: HiveGraphGroup[] }
  | {
      view: 'mentions'
      scene: GraphScene
      nodes: Map<string, MentionNode>
      edges: MentionGraphEdge[]
      broadcasts: Map<string, SwarmPost[]>
    }

function isInactive(status: SwarmMemberStatus) {
  const { activity } = memberGraphStatus[status]
  return activity === 'idle' || activity === 'ended'
}

const memberNameOrder = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })

function memberCell(member: SwarmMember, highlightedMember: string | undefined): HiveCell {
  const status = memberGraphStatus[member.status]
  return {
    target: { kind: 'member', id: member.memberId },
    name: member.name,
    duty: member.duty,
    avatar: resolveAgentAvatar(member.memberId, member.name, member.avatar).src,
    status: status.label,
    tone: status.tone,
    recent: highlightedMember === member.memberId,
  }
}

function hiveLinks(state: SwarmGraphState, members: ReadonlyMap<string, SwarmMember>): HiveLink[] {
  const links: HiveLink[] = []
  for (const member of state.members) {
    const parent = member.parentMemberId && members.get(member.parentMemberId)
    if (parent && parent.status === 'waiting_children' && !isInactive(member.status)) {
      links.push({ from: parent.memberId, to: member.memberId, kind: 'waiting' })
    }
  }
  const post = state.highlightedPost
  if (post?.author.kind === 'member') {
    const from = post.author.memberId
    for (const to of post.recipientMemberIds) links.push({ from, to, kind: 'message' })
  }
  return links
}

function hiveGroup(target: HiveGroup['target'], name: string): HiveGraphGroup {
  return { target, name, members: [], tasks: [] }
}

function activityGroups(workers: SwarmMember[], tasks: readonly SwarmTask[]) {
  const groups = {
    working: hiveGroup({ kind: 'activity', id: 'working' }, '进行中'),
    waiting: hiveGroup({ kind: 'activity', id: 'waiting' }, '等待'),
    idle: hiveGroup({ kind: 'activity', id: 'idle' }, '空闲'),
    ended: hiveGroup({ kind: 'activity', id: 'ended' }, '已结束'),
  }
  const groupByMember = new Map<string, HiveGraphGroup>()
  for (const member of workers) {
    const group = groups[memberGraphStatus[member.status].activity]
    group.members.push(member)
    groupByMember.set(member.memberId, group)
  }
  for (const task of tasks) {
    const group = groupByMember.get(task.memberId ?? '') ?? groups[taskGraphStatus[task.status].activity]
    group.tasks.push(task)
  }
  return Object.values(groups).filter((group) => group.members.length || group.tasks.length)
}

function workPriority(task: SwarmTask, member: SwarmMember) {
  if (task.status === 'running' || task.status === 'waiting') {
    return task.run && task.run.runId === member.run?.runId ? 4 : 3
  }
  if (task.status === 'queued' || task.status === 'pending') return 2
  return task.status === 'in_review' ? 1 : 0
}

function hiveGroups(state: SwarmGraphState, members: ReadonlyMap<string, SwarmMember>) {
  const workers = state.members.filter((member) => member.role === 'member' && member.status !== 'removed')
  const groups = new Map(
    state.groups
      .filter((group) => group.name.trim())
      .map((group) => [group.groupId, hiveGroup({ kind: 'group', id: group.groupId }, group.name)]),
  )
  if (!groups.size) return activityGroups(workers, state.tasks)

  const ungrouped = hiveGroup({ kind: 'group', id: null }, '未分组')
  const threadGroups = new Map(state.threads.map((thread) => [thread.threadId, thread.groupId]))
  for (const task of state.tasks) {
    const group = groups.get(task.groupId ?? threadGroups.get(task.threadId) ?? '') ?? ungrouped
    group.tasks.push(task)
  }

  const orderedGroups = [...groups.values(), ungrouped]
  const workByMember = new Map<string, { group: HiveGraphGroup; priority: number }>()
  for (const group of orderedGroups) {
    for (const task of group.tasks) {
      const member = members.get(task.memberId ?? '')
      if (!member) continue
      const priority = workPriority(task, member)
      if (priority === 0 && group === ungrouped) continue
      const previous = workByMember.get(member.memberId)
      if (!previous || priority > previous.priority) workByMember.set(member.memberId, { group, priority })
    }
  }
  for (const member of workers) {
    const group = workByMember.get(member.memberId)?.group ?? groups.get(member.groupId ?? '') ?? ungrouped
    group.members.push(member)
  }
  return orderedGroups.filter((group) => group !== ungrouped || group.members.length || group.tasks.length)
}

function buildHive(state: SwarmGraphState): SwarmGraphModel {
  const coordinatorId = state.team?.coordinatorMemberId
  const members = new Map(state.members.map((member) => [member.memberId, member]))
  const coordinator = coordinatorId && members.get(coordinatorId)
  const highlightedAuthor = state.highlightedPost?.author
  const highlightedMember = highlightedAuthor?.kind === 'member' ? highlightedAuthor.memberId : undefined
  const displayGroups = hiveGroups(state, members)
  const layouts: HiveGroup[] = displayGroups.map((group) => ({
    target: group.target,
    name: group.name,
    done: group.tasks.filter((task) => task.status === 'completed').length,
    total: group.tasks.length,
    cells: group.members
      .toSorted(
        (a, b) =>
          Number(isInactive(a.status)) - Number(isInactive(b.status)) || memberNameOrder.compare(a.name, b.name),
      )
      .map((member) => memberCell(member, highlightedMember)),
    tasks: group.tasks.map((task) => ({
      target: { kind: 'task', id: task.taskId },
      label: `任务 ${task.title} · ${taskGraphStatus[task.status].label}`,
    })),
  }))
  return {
    view: 'hive',
    scene: layoutHive(
      coordinator ? memberCell(coordinator, highlightedMember) : undefined,
      layouts,
      hiveLinks(state, members),
    ),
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

function directRecipients(post: SwarmPost) {
  return new Set(
    post.mentions.flatMap((mention) => {
      if (mention.kind === 'member') return [mention.memberId]
      return mention.kind === 'group' ? mention.memberIds : []
    }),
  )
}

function buildMentions(state: SwarmGraphState, options: SwarmGraphOptions): SwarmGraphModel {
  const nodes = new Map<string, MentionNode>()
  const edges = new Map<string, MentionGraphEdge>()
  const broadcasts = new Map<string, SwarmPost[]>()
  const participants = new Set<string>()
  const endedMembers = new Set<string>()
  const coordinatorId = state.team?.coordinatorMemberId
  const highlighted = state.highlightedPost && authorNodeId(state.highlightedPost)
  for (const member of state.members) {
    const id = memberNodeId(member.memberId)
    const status = memberGraphStatus[member.status]
    if (member.status === 'stopped' || member.status === 'removed') endedMembers.add(id)
    nodes.set(id, {
      id,
      name: member.name,
      duty: member.duty,
      avatar: resolveAgentAvatar(member.memberId, member.name, member.avatar).src,
      target: { kind: 'member', id: member.memberId },
      status: status.label,
      tone: status.tone,
      coordinator: member.memberId === coordinatorId || member.role === 'coordinator',
      active: !isInactive(member.status),
      recent: id === highlighted,
    })
  }
  const ensureMember = (memberId: string) => {
    const id = memberNodeId(memberId)
    const existing = nodes.get(id)
    if (existing) return existing
    const coordinator = memberId === coordinatorId
    const name = coordinator ? 'coordinator' : memberId
    const node: MentionNode = {
      id,
      name,
      target: { kind: 'member', id: memberId },
      tone: 'muted',
      coordinator,
      avatar: coordinator ? resolveAgentAvatar(memberId, name).src : undefined,
    }
    nodes.set(id, node)
    return node
  }
  if (coordinatorId) ensureMember(coordinatorId)
  for (const post of state.posts) {
    const from = authorNodeId(post)
    participants.add(from)
    const actor = post.author
    const node: MentionNode =
      nodes.get(from) ??
      (actor.kind === 'member'
        ? ensureMember(actor.memberId)
        : {
            id: from,
            name: authorLabels[actor.kind],
            target: { kind: 'author', id: actor.kind },
            tone: 'muted',
            recent: from === highlighted,
            active: true,
          })
    nodes.set(from, node)
    const broadcast = post.mentions.find((mention) => mention.kind === 'all')
    if (broadcast) {
      const posts = broadcasts.get(from)
      if (posts) posts.push(post)
      else broadcasts.set(from, [post])
      if (!options.expandBroadcast) node.broadcasts = (node.broadcasts ?? 0) + 1
    } else if (!post.recipientMemberIds.length) {
      node.unaddressed = true
    }

    const direct = broadcast && directRecipients(post)
    const broadcastRecipients = broadcast && new Set(broadcast.memberIds)
    for (const recipient of post.recipientMemberIds) {
      const viaBroadcast = Boolean(broadcastRecipients?.has(recipient) && !direct?.has(recipient))
      if (viaBroadcast && !options.expandBroadcast) continue
      const recipientNode = ensureMember(recipient)
      if (broadcast && post.postId === state.highlightedPost?.postId) recipientNode.recent = true
      const to = recipientNode.id
      if (!viaBroadcast) participants.add(to)
      const id = JSON.stringify([from, to, viaBroadcast])
      const edge = edges.get(id)
      if (edge) edge.posts.push(post)
      else edges.set(id, { id, from, to, broadcast: viaBroadcast, posts: [post] })
    }
  }
  const links: MentionLink[] = [...edges.values()].map((edge) => ({
    id: edge.id,
    from: edge.from,
    to: edge.to,
    count: edge.posts.length,
    broadcast: edge.broadcast,
    recent: edge.posts.at(-1)?.postId === state.highlightedPost?.postId,
  }))
  const drawNodes = [...nodes.values()]
    .filter(
      (node) => !options.hideInactive || node.coordinator || (participants.has(node.id) && !endedMembers.has(node.id)),
    )
    .sort(
      (a, b) =>
        Number(Boolean(b.coordinator)) - Number(Boolean(a.coordinator)) || memberNameOrder.compare(a.name, b.name),
    )
  return { view: 'mentions', scene: layoutMentions(drawNodes, links), nodes, edges: [...edges.values()], broadcasts }
}

export function buildSwarmGraph(state: SwarmGraphState, options: SwarmGraphOptions): SwarmGraphModel {
  return options.view === 'hive' ? buildHive(state) : buildMentions(state, options)
}
