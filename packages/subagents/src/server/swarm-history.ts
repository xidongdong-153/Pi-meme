import type {
  SwarmDelivery,
  SwarmEvent,
  SwarmGroup,
  SwarmMember,
  SwarmPost,
  SwarmSnapshot,
  SwarmTask,
  SwarmTeam,
  SwarmThread,
} from '@pi-meme/contracts/swarm'

export function assertSwarmSequence(value: number, minimum = 0): void {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new RangeError('Swarm 序号必须是有效整数')
  }
}

export class SwarmHistory {
  team?: SwarmTeam
  latestSeq = 0
  members = new Map<string, SwarmMember>()
  groups = new Map<string, SwarmGroup>()
  threads = new Map<string, SwarmThread>()
  tasks = new Map<string, SwarmTask>()
  posts: SwarmPost[] = []
  private postIds = new Set<string>()
  deliveries = new Map<string, SwarmDelivery>()

  fork(): SwarmHistory {
    const history = new SwarmHistory()
    history.team = this.team
    history.latestSeq = this.latestSeq
    history.members = new Map(this.members)
    history.groups = new Map(this.groups)
    history.threads = new Map(this.threads)
    history.tasks = new Map(this.tasks)
    history.posts = this.posts.slice()
    history.postIds = new Set(this.postIds)
    history.deliveries = new Map(this.deliveries)
    return history
  }

  snapshot(): SwarmSnapshot | undefined {
    if (!this.team) return undefined
    return structuredClone({
      team: this.team,
      latestSeq: this.latestSeq,
      members: [...this.members.values()],
      groups: [...this.groups.values()],
      threads: [...this.threads.values()],
      tasks: [...this.tasks.values()],
      posts: this.posts,
      deliveries: [...this.deliveries.values()],
    })
  }

  apply(event: SwarmEvent): void {
    if (
      event.seq !== this.latestSeq + 1 ||
      typeof event.eventId !== 'string' ||
      (this.team ? event.teamId !== this.team.teamId : event.type !== 'team_updated')
    ) {
      throw new Error('Swarm 团队事件身份或顺序无效')
    }

    switch (event.type) {
      case 'team_updated': {
        const { team } = event
        if (
          team.teamId !== event.teamId ||
          (this.team &&
            (team.root.hostId !== this.team.root.hostId ||
              team.root.sessionId !== this.team.root.sessionId ||
              team.coordinatorMemberId !== this.team.coordinatorMemberId))
        ) {
          throw new Error('Swarm 团队的根会话或协调者身份已变化')
        }
        this.team = team
        break
      }
      case 'member_updated': {
        const { member } = event
        const previous = this.members.get(member.memberId)
        const coordinator = member.memberId === this.team?.coordinatorMemberId
        if (
          coordinator !== (member.role === 'coordinator') ||
          (previous?.agentId && member.agentId !== previous.agentId) ||
          (member.run && member.run.agentId !== member.agentId)
        ) {
          throw new Error('Swarm 成员的稳定身份或执行批次不匹配')
        }
        if (member.readThroughSeq !== undefined) {
          assertSwarmSequence(member.readThroughSeq)
          if (member.readThroughSeq > this.posts.length) throw new Error('Swarm 已读位置超出板尾')
        }
        this.members.set(member.memberId, {
          ...member,
          lastPostSeq: previous?.lastPostSeq,
          readThroughSeq: Math.max(
            previous?.readThroughSeq ?? 0,
            member.readThroughSeq ?? previous?.readThroughSeq ?? this.posts.length,
          ),
        })
        break
      }
      case 'group_updated':
        this.groups.set(event.group.groupId, event.group)
        break
      case 'thread_updated':
        this.threads.set(event.thread.threadId, event.thread)
        break
      case 'task_updated': {
        const { task } = event
        if (!this.threads.has(task.threadId) || (task.memberId && !this.members.has(task.memberId))) {
          throw new Error('Swarm 任务的线程或负责人不存在')
        }
        const previous = this.tasks.get(task.taskId)
        this.tasks.set(
          task.taskId,
          task.status === 'completed' && previous?.status === 'completed'
            ? { ...task, completedAt: previous.completedAt }
            : task,
        )
        break
      }
      case 'post_added': {
        const { post } = event
        const author = post.author.kind === 'member' ? this.members.get(post.author.memberId) : undefined
        if (
          post.seq !== this.posts.length + 1 ||
          this.postIds.has(post.postId) ||
          (post.author.kind === 'member' && (!author || post.authorMemberId !== author.memberId)) ||
          post.references.some((seq) => !this.posts[seq - 1]) ||
          post.recipientMemberIds.some((id) => !this.members.has(id))
        ) {
          throw new Error('Swarm 帖子顺序、引用或收发身份无效')
        }
        this.posts.push(post)
        this.postIds.add(post.postId)
        if (author) this.members.set(author.memberId, { ...author, lastPostSeq: post.seq })
        break
      }
      case 'delivery_updated': {
        const { delivery } = event
        const post = this.posts[delivery.postSeq - 1]
        const previous = this.deliveries.get(delivery.deliveryId)
        if (
          !post ||
          post.postId !== delivery.postId ||
          !post.recipientMemberIds.includes(delivery.memberId) ||
          (previous && (previous.postId !== delivery.postId || previous.memberId !== delivery.memberId))
        ) {
          throw new Error('Swarm 投递与原帖或收件者不匹配')
        }
        this.deliveries.set(delivery.deliveryId, {
          ...delivery,
          readAt: previous?.readAt ?? delivery.readAt,
        })
        break
      }
      default:
        throw new Error('Swarm 日志包含未知事件')
    }
    this.latestSeq = event.seq
  }
}

export function projectSwarmHistory(events: readonly SwarmEvent[], atSeq: number): SwarmSnapshot | undefined {
  const history = new SwarmHistory()
  for (const event of events) {
    if (event.seq > atSeq) break
    history.apply(event)
  }
  return history.snapshot()
}
