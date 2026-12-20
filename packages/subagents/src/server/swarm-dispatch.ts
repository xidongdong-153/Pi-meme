import { createHash, randomUUID } from 'node:crypto'
import { agentAccessRank, effectiveAgentAccess } from '@pi-meme/contracts/agent-access'
import type { SessionRef } from '@pi-meme/contracts/app-host'
import {
  activeAgentStatuses,
  agentAvatarScenes,
  type AgentMailboxMessage,
  type AgentRunRef,
  type AgentSummary,
} from '@pi-meme/contracts/collaboration'
import { swarmSilentReplyMarker, type CollaborationContinuationMeta } from '@pi-meme/contracts/pi'
import {
  parseSwarmCommand,
  swarmGoalLimit,
  type SwarmActor,
  type SwarmAddInput,
  type SwarmBoardInput,
  type SwarmBoardPage,
  type SwarmChange,
  type SwarmCreateInput,
  type SwarmDelivery,
  type SwarmEventInput,
  type SwarmGroupInput,
  type SwarmManageInput,
  type SwarmMember,
  type SwarmModelSelection,
  type SwarmPost,
  type SwarmPostInput,
  type SwarmRequest,
  type SwarmResults,
  type SwarmRetryInput,
  type SwarmSnapshot,
  type SwarmTask,
  type SwarmTaskInput,
  type SwarmTeam,
  type SwarmWaitInput,
  type SwarmWaitResult,
} from '@pi-meme/contracts/swarm'
import { SwarmLedger, type SwarmDispatch as DispatchEntry, type SwarmLedgerTransaction } from './swarm-ledger'
import { SwarmWorkspaceManager } from './swarm-workspace'
import type { SwarmExecutionRequest, SwarmRunPolicy, SwarmScope } from './swarm-execution'

export type SwarmUserOperation = { clientId: string; idempotencyKey: string }

type AgentState = {
  summary: AgentSummary
  settled: boolean
  parked: boolean
  cleanupPending: boolean
}
type RootState = AgentState & { bound: boolean; paused: boolean; temporary: boolean; scope: SwarmScope }
type Runtime = {
  root: (rootId: string) => RootState | undefined
  agents: (rootId: string) => AgentState[]
  resolveRef: (key: string) => Promise<SessionRef>
  resolvePolicy: (
    rootId: string,
    parentId: string,
    selection: SwarmModelSelection,
    scope: SwarmScope,
    prepareForExecution?: boolean,
  ) => Promise<SwarmRunPolicy>
  models: (rootId: string, agentId: string) => Promise<SwarmResults['swarm']>
  start: (rootId: string, request: SwarmExecutionRequest) => Promise<void>
  stop: (rootId: string, agentId: string) => Promise<void>
  park: (rootId: string, agentId: string, parked: boolean) => void
  change: (ref: SessionRef, notice: SwarmChange) => void
}
type Operation = {
  actor: SwarmActor
  agentId: string
  key: string
  guard: () => void
}
type Waiter = {
  run: AgentRunRef
  memberId: string
  afterSeq: number
  mentionsOnly: boolean
  hasDeadline: boolean
  timeout: boolean
  sequence: number
  finish: (result: SwarmWaitResult) => void
}
type Wake = { waiter: string; sequence: number; result: SwarmWaitResult; stallKey?: string }
type Launch = {
  entry: DispatchEntry
  entries: DispatchEntry[]
  member: SwarmMember
  parent?: SwarmMember
  posts: SwarmPost[]
  deliveryIds: string[]
  task?: SwarmTask
}

const activeSubMemberStatuses = new Set([
  'queued',
  'starting',
  'running',
  'waiting_children',
  'waiting_input',
  'waiting',
])

const depthLimit = 3
function scopeFields({ rootTaskId, epoch, mode, accessMode, accessRevision }: SwarmScope) {
  return { rootTaskId, epoch, mode, accessMode, accessRevision }
}

function liveMember(member: SwarmMember) {
  return member.status !== 'removed'
}

function parentBlocksDispatch(parent: SwarmMember) {
  return parent.role !== 'coordinator' && ['stopped', 'interrupted', 'failed', 'removed'].includes(parent.status)
}

function latestPost(snapshot: SwarmSnapshot) {
  return snapshot.posts.at(-1)?.seq ?? 0
}

function time() {
  return new Date().toISOString()
}

function scoped(entry: DispatchEntry, root: RootState) {
  return (
    entry.rootTaskId === root.scope.rootTaskId &&
    entry.epoch === root.scope.epoch &&
    entry.accessRevision === root.scope.accessRevision &&
    agentAccessRank(entry.accessMode) <= agentAccessRank(root.scope.accessMode) &&
    (root.scope.mode !== 'plan' || entry.mode === 'plan')
  )
}

function permitsWake(entry: DispatchEntry, target: Pick<AgentSummary, 'mode' | 'accessMode'>) {
  return (
    (entry.mode !== 'plan' || target.mode === 'plan') &&
    agentAccessRank(entry.accessMode) >= agentAccessRank(effectiveAgentAccess(target.accessMode, target.mode))
  )
}

function boardPage(snapshot: SwarmSnapshot, input: SwarmBoardInput): SwarmBoardPage {
  const afterSeq = input.afterSeq ?? 0
  const limit = input.limit ?? 50
  if (!Number.isSafeInteger(afterSeq) || afterSeq < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100)
    throw new Error('Swarm 帖子游标或读取条数无效')
  if (
    input.seqs &&
    (!Array.isArray(input.seqs) ||
      input.seqs.length > 100 ||
      input.seqs.some((seq) => !Number.isSafeInteger(seq) || seq < 1))
  )
    throw new Error('Swarm 帖号无效')
  const selected = input.seqs ? new Set(input.seqs) : undefined
  const posts = snapshot.posts.filter((post) => (selected ? selected.has(post.seq) : post.seq > afterSeq))
  return { posts: posts.slice(0, limit), latestSeq: latestPost(snapshot), hasMore: posts.length > limit }
}

function requireBoard(tx: SwarmLedgerTransaction, teamId?: string) {
  const board = tx.snapshot
  if (!board || (teamId !== undefined && board.team.teamId !== teamId)) throw new Error('Swarm 不存在')
  return board
}

function memberOf(board: SwarmSnapshot, memberId: string) {
  const member = board.members.find((entry) => entry.memberId === memberId)
  if (!member) throw new Error('Swarm 成员不存在')
  return member
}

function taskOf(board: SwarmSnapshot, taskId: string) {
  const task = board.tasks.find((item) => item.taskId === taskId)
  if (!task) throw new Error('Swarm 任务不存在')
  return task
}

function taskGroupId(board: SwarmSnapshot, task?: SwarmTask) {
  return task && (task.groupId ?? board.threads.find((thread) => thread.threadId === task.threadId)?.groupId)
}

function claimedMemberRun(tx: SwarmLedgerTransaction, actor: SwarmActor) {
  if (actor.kind !== 'member' || !actor.run) return
  const { memberId, run } = actor
  return tx.dispatches.find(
    (entry) => entry.runId === run.runId && entry.memberId === memberId && entry.status === 'claimed',
  )
}

function requiredText(value: string, name: string, limit: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit)
    throw new Error(`${name}必须为 1–${limit} 字符`)
  return value.trim()
}

function updateGroup(tx: SwarmLedgerTransaction, board: SwarmSnapshot, input: SwarmGroupInput) {
  const current = board.groups.find((group) => group.groupId === input.groupId)
  if (input.groupId !== undefined && !current) throw new Error('工作组不存在')
  const { memberIds = [], taskIds = [] } = input
  if (!Array.isArray(memberIds) || !Array.isArray(taskIds)) throw new Error('memberIds 和 taskIds 必须是 ID 数组')
  const selectedMemberIds = new Set(memberIds)
  const selectedTaskIds = new Set(taskIds)
  const members = board.members.filter((member) => selectedMemberIds.has(member.memberId))
  const tasks = board.tasks.filter((task) => selectedTaskIds.has(task.taskId))
  if (members.length !== selectedMemberIds.size) throw new Error('Swarm 成员不存在')
  if (selectedMemberIds.has(board.team.coordinatorMemberId)) throw new Error('协调者不能加入工作组')
  if (members.some((member) => !liveMember(member))) throw new Error('成员已移除')
  if (tasks.length !== selectedTaskIds.size) throw new Error('Swarm 任务不存在')

  const groupId = current?.groupId ?? randomUUID()
  if (!current || input.name !== undefined) {
    const name = requiredText(input.name ?? '', '工作组名称', 80)
    const normalized = name.toLowerCase()
    if (
      board.groups.some((group) => group !== current && group.name.toLowerCase() === normalized) ||
      board.members.some((member) => member.name.toLowerCase() === normalized) ||
      normalized === 'all'
    )
      throw new Error('工作组名称与已有名称冲突')
    tx.append({ type: 'group_updated', group: { groupId, name, createdAt: current?.createdAt ?? time() } })
  }
  for (const member of members) {
    if (member.groupId !== groupId) tx.append({ type: 'member_updated', member: { ...member, groupId } })
  }
  for (const task of tasks) {
    if (task.groupId !== groupId) tx.append({ type: 'task_updated', task: { ...task, groupId } })
  }
}

function fingerprint(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

function delegationGoal(prompt: string | undefined, brief: string) {
  const parsed = prompt ? parseSwarmCommand(prompt) : undefined
  return (parsed ? parsed.goal : prompt?.trim()) || brief
}

function canReopenTeam(team: SwarmTeam, root: RootState, operation: Operation) {
  const run = operation.actor.kind === 'member' ? operation.actor.run : undefined
  if (!run || run.agentId !== root.summary.agentId || run.rootTaskId !== root.scope.rootTaskId) return false
  if (team.closedRootTaskId !== undefined) return team.closedRootTaskId !== run.rootTaskId
  // Boards closed before the root task was recorded still have the closing time.
  return root.summary.runStartedAt !== undefined && root.summary.runStartedAt > team.updatedAt
}

export class SwarmDispatch {
  private readonly ledger: SwarmLedger
  private readonly workspaces: SwarmWorkspaceManager
  private readonly waiters = new Map<string, Map<string, Waiter>>()
  private readonly lastStall = new Map<string, string>()
  private readonly launching = new Map<string, Map<string, string>>()
  private readonly launchBatches = new Map<string, Set<string>>()
  private readonly turning = new Set<string>()
  private readonly scheduled = new Set<string>()
  private readonly changedAgents = new Map<string, Set<string>>()
  private readonly stoppingMembers = new Set<string>()
  private readonly activeDrains = new Map<string, Promise<void>>()
  private readonly rootRefs = new Map<string, SessionRef>()
  private readonly pendingWork = new Set<Promise<void>>()
  private readonly formalRoots = new Map<string, string>()
  private readonly cancelledRuns = new Set<string>()
  private waitSequence = 0
  private shutdown = false

  constructor(
    dataRoot: string,
    private readonly runtime: Runtime,
  ) {
    this.ledger = new SwarmLedger(dataRoot)
    this.workspaces = new SwarmWorkspaceManager(dataRoot)
    this.ledger.subscribe((rootKey, events) => {
      const rootId = this.formalRoots.get(rootKey) ?? rootKey
      const last = events.at(-1)
      if (!last) return
      const teamEvent = events.findLast((event) => event.type === 'team_updated')
      if (teamEvent?.type === 'team_updated') this.attach(rootId, teamEvent.team.root)
      const ref = this.rootRefs.get(rootId)
      if (ref) this.runtime.change(ref, { teamId: last.teamId, latestSeq: last.seq })
      this.schedule(rootId)
    })
  }

  private key(rootId: string) {
    return this.rootRefs.get(rootId)?.sessionId ?? rootId
  }

  readBySessionId(sessionId: string) {
    return this.ledger.read(sessionId)
  }

  read(rootId: string, teamId?: string) {
    return this.ledger.read(this.key(rootId)).then((board) => {
      if (teamId !== undefined && board?.team.teamId !== teamId) throw new Error('Swarm 不存在')
      return board
    })
  }

  readWorkState(rootId: string, recovering: boolean) {
    return this.ledger.readWorkState(this.key(rootId), recovering)
  }

  async events(rootId: string, input: SwarmEventInput) {
    const result = await this.ledger.readEvents(this.key(rootId), input)
    if (!result || result.teamId !== input.teamId) throw new Error('Swarm 不存在')
    return result
  }

  private root(rootId: string) {
    const root = this.runtime.root(rootId)
    if (!root?.bound) throw new Error('Swarm 根会话尚未绑定')
    return root
  }

  private user(rootId: string, input: SwarmUserOperation): Operation {
    if (!input.clientId || !input.idempotencyKey || input.idempotencyKey.length > 256)
      throw new Error('Swarm 操作缺少有效请求身份')
    return {
      actor: { kind: 'user' },
      agentId: rootId,
      key: fingerprint([input.clientId, input.idempotencyKey]),
      guard: () => {
        if (this.shutdown || this.turning.has(rootId)) throw new Error('Swarm 当前正在切换运行轮次')
      },
    }
  }

  private mutate<T>(
    rootId: string,
    operation: Operation,
    command: unknown,
    callback: (tx: SwarmLedgerTransaction) => T,
  ) {
    return this.ledger.transact(
      this.key(rootId),
      {
        temporary: this.root(rootId).temporary,
        idempotencyKey: operation.key,
        actor: `${operation.actor.kind}:${operation.agentId}`,
        fingerprint: command,
      },
      (tx) => {
        operation.guard()
        return callback(tx)
      },
    )
  }

  private system<T>(rootId: string, callback: (tx: SwarmLedgerTransaction) => T) {
    return this.ledger.transact(this.key(rootId), { temporary: this.runtime.root(rootId)?.temporary }, callback)
  }

  ensure(rootId: string, ref: SessionRef, input: SwarmCreateInput, operation: SwarmUserOperation) {
    return this.ensureTeam(rootId, ref, input, this.user(rootId, operation))
  }

  private ensureTeam(rootId: string, ref: SessionRef, input: SwarmCreateInput, operation: Operation) {
    const goal = requiredText(input.goal, 'Swarm 目标', swarmGoalLimit)
    const title = input.title === undefined ? undefined : requiredText(input.title, 'Swarm 名称', 120)
    this.attach(rootId, ref)
    return this.mutate(rootId, operation, ['create', ref, goal, title], (tx) => {
      const root = this.root(rootId)
      const current = tx.snapshot
      const now = time()
      if (current) {
        if (operation.actor.kind === 'member') {
          if (current.team.status === 'active') return current
          if (!canReopenTeam(current.team, root, operation)) throw new Error('Swarm 已在当前轮次关闭')
        }
        tx.append({
          type: 'team_updated',
          team: {
            ...current.team,
            root: ref,
            goal,
            title: title ?? current.team.title,
            status: 'active',
            updatedAt: now,
            closedRootTaskId: undefined,
          },
        })
        return requireBoard(tx)
      }
      const coordinatorMemberId = randomUUID()
      tx.append({
        type: 'team_updated',
        team: {
          teamId: randomUUID(),
          root: ref,
          goal,
          title,
          coordinatorMemberId,
          status: 'active',
          createdAt: now,
          updatedAt: now,
        },
      })
      const { summary } = root
      tx.append({
        type: 'member_updated',
        member: {
          memberId: coordinatorMemberId,
          agentId: rootId,
          name: 'coordinator',
          role: 'coordinator',
          status: summary.status,
          workspace: 'inherit',
          cwd: summary.cwd,
          model: summary.model,
          thinkingLevel: summary.thinkingLevel,
          run: this.ref(summary),
          createdAt: now,
          updatedAt: now,
        },
      })
      return requireBoard(tx)
    })
  }

  async bind(rootId: string) {
    const root = this.root(rootId)
    if (!this.rootRefs.has(rootId)) return
    const board = await this.read(rootId)
    if (!board) return
    if (!root.temporary) await this.ledger.promote(this.key(rootId))
    this.changed(rootId, rootId)
  }

  private actorMember(board: SwarmSnapshot, operation: Operation) {
    return memberOf(
      board,
      operation.actor.kind === 'member' ? operation.actor.memberId : board.team.coordinatorMemberId,
    )
  }

  private ref(summary: AgentSummary): AgentRunRef | undefined {
    const { agentId, rootTaskId, epoch, runId } = summary
    return runId ? { agentId, rootTaskId, epoch, runId } : undefined
  }

  private scope(rootId: string, operation: Operation): SwarmScope {
    const { scope } = this.root(rootId)
    if (operation.agentId === rootId) return scope
    const sender = this.runtime.agents(rootId).find((entry) => entry.summary.agentId === operation.agentId)?.summary
    if (!sender) throw new Error('Swarm 发送者已离开')
    const mode = scope.mode === 'plan' || sender.mode === 'plan' ? 'plan' : 'default'
    return { ...scope, mode, accessMode: effectiveAgentAccess(sender.accessMode, mode, scope.accessMode) }
  }

  private rootAvailable(root: RootState) {
    return root.bound && !root.cleanupPending && !['failed', 'interrupted', 'stopped'].includes(root.summary.status)
  }

  postUser(rootId: string, teamId: string, input: SwarmPostInput, operation: SwarmUserOperation) {
    return this.post(rootId, teamId, input, this.user(rootId, operation))
  }

  private post(rootId: string, teamId: string, input: SwarmPostInput, operation: Operation) {
    const text = requiredText(input.text, '消息', 32_000)
    const postInput = { ...input, text }
    return this.mutate(rootId, operation, ['post', teamId, postInput], (tx) => {
      const board = requireBoard(tx, teamId)
      if (board.team.status !== 'active') throw new Error('Swarm 已关闭')
      if (!liveMember(this.actorMember(board, operation))) throw new Error('Swarm 成员已移除')
      const post = tx.post(operation.actor, postInput)
      this.route(tx, rootId, post, operation.agentId, this.scope(rootId, operation))
      return post
    })
  }

  private route(
    tx: SwarmLedgerTransaction,
    rootId: string,
    post: SwarmPost,
    actorAgentId: string,
    scope: SwarmScope,
    except?: string,
  ) {
    const board = requireBoard(tx)
    const root = this.root(rootId)
    for (const memberId of post.recipientMemberIds) {
      if (memberId === except) continue
      const member = memberOf(board, memberId)
      const available =
        this.rootAvailable(root) &&
        liveMember(member) &&
        !['stopped', 'failed', 'interrupted'].includes(member.status) &&
        (member.role !== 'coordinator' || Boolean(root.summary.runId))
      if (!available) {
        this.updateDelivery(tx, post.postId, memberId, 'blocked', undefined, '成员或根运行已停止，等待明确派发')
        continue
      }
      tx.setDispatch({
        runId: randomUUID(),
        memberId,
        postId: post.postId,
        agentId: member.agentId,
        actorAgentId,
        ...scopeFields(scope),
        status: 'pending',
      })
      const executing = tx.dispatches.find(
        (entry) => entry.memberId === memberId && entry.status === 'claimed' && entry.completion,
      )
      if (
        executing &&
        scoped(executing, root) &&
        agentAccessRank(scope.accessMode) >= agentAccessRank(executing.accessMode)
      )
        tx.setDispatch({ ...executing, completion: undefined })
    }
  }

  private updateDelivery(
    tx: SwarmLedgerTransaction,
    postId: string,
    memberId: string,
    state: SwarmDelivery['state'],
    run?: AgentRunRef,
    error?: string,
  ) {
    const delivery = requireBoard(tx).deliveries.find((value) => value.postId === postId && value.memberId === memberId)
    if (!delivery || delivery.state === 'delivered') return
    tx.append({
      type: 'delivery_updated',
      delivery: {
        ...delivery,
        state,
        run,
        error,
        updatedAt: time(),
        deliveredAt: state === 'delivered' ? time() : undefined,
      },
    })
  }

  manageUser(rootId: string, teamId: string, input: SwarmManageInput, operation: SwarmUserOperation) {
    return this.manage(rootId, teamId, input, this.user(rootId, operation))
  }

  private owns(board: SwarmSnapshot, owner: SwarmMember, member: SwarmMember) {
    for (let current = member.parentMemberId; current;) {
      if (current === owner.memberId) return true
      current = memberOf(board, current).parentMemberId
    }
    return owner.role === 'coordinator' && member.role !== 'coordinator'
  }

  private canManage(board: SwarmSnapshot, owner: SwarmMember, member?: SwarmMember) {
    if (member ? !this.owns(board, owner, member) : owner.role !== 'coordinator')
      throw new Error('此操作需要协调者或该成员的上级')
  }

  private async manage(rootId: string, teamId: string, input: SwarmManageInput, operation: Operation) {
    const initial = await this.read(rootId, teamId)
    if (!initial) throw new Error('Swarm 不存在')
    let validatedPolicy: SwarmRunPolicy | undefined
    if (input.action === 'add' || input.action === 'model') {
      const actor = this.actorMember(initial, operation)
      const target = input.action === 'model' ? memberOf(initial, input.memberId) : undefined
      if (target) this.canManage(initial, actor, target)
      const parent = target?.parentMemberId ? memberOf(initial, target.parentMemberId) : actor
      if (input.model || input.thinkingLevel) {
        validatedPolicy = await this.runtime.resolvePolicy(
          rootId,
          parent.agentId ?? rootId,
          input,
          this.scope(rootId, operation),
          false,
        )
      }
    }
    const result = await this.mutate(rootId, operation, ['manage', teamId, input], (tx) => {
      const board = requireBoard(tx, teamId)
      const actor = this.actorMember(board, operation)
      if (!liveMember(actor)) throw new Error('Swarm 成员已移除')
      if (board.team.status === 'closed' && input.action !== 'remove' && input.action !== 'close') {
        const root = this.root(rootId)
        if (input.action !== 'add' || !canReopenTeam(board.team, root, operation)) throw new Error('Swarm 已关闭')
        tx.append({
          type: 'team_updated',
          team: {
            ...board.team,
            goal: requiredText(delegationGoal(root.summary.task, input.brief), 'Swarm 目标', swarmGoalLimit),
            status: 'active',
            updatedAt: time(),
            closedRootTaskId: undefined,
          },
        })
      }
      switch (input.action) {
        case 'title':
          this.canManage(board, actor)
          tx.append({
            type: 'team_updated',
            team: { ...board.team, title: requiredText(input.title, 'Swarm 名称', 120), updatedAt: time() },
          })
          break
        case 'add':
          this.add(tx, rootId, input, operation, actor, validatedPolicy)
          break
        case 'model': {
          const target = memberOf(board, input.memberId)
          this.canManage(board, actor, target)
          if (!liveMember(target)) throw new Error('成员已移除')
          if (tx.dispatches.some((entry) => entry.memberId === target.memberId && entry.status === 'claimed'))
            throw new Error('请先结束此成员当前运行，再切换模型')
          tx.append({
            type: 'member_updated',
            member: {
              ...target,
              modelSelection: { model: input.model, thinkingLevel: input.thinkingLevel },
              model: validatedPolicy?.model,
              thinkingLevel: validatedPolicy?.thinkingLevel,
              updatedAt: time(),
            },
          })
          break
        }
        case 'stop':
        case 'remove': {
          const member = memberOf(board, input.memberId)
          this.canManage(board, actor, member)
          this.endMembers(
            tx,
            board.members.filter((entry) => entry === member || this.owns(board, member, entry)),
            input.action,
          )
          break
        }
        case 'group':
          this.canManage(board, actor)
          updateGroup(tx, board, input)
          break
        case 'task':
          this.upsertTask(tx, rootId, input, operation, actor)
          break
        case 'retry':
          this.retryTask(tx, rootId, input, operation, actor)
          break
        case 'finishTask':
          this.finishTask(tx, input.taskId, input.report, operation, actor)
          break
        case 'close': {
          this.canManage(board, actor)
          const closedRootTaskId = this.root(rootId).scope.rootTaskId
          if (board.team.status === 'closed' && board.team.closedRootTaskId === closedRootTaskId) break
          tx.append({
            type: 'team_updated',
            team: { ...board.team, status: 'closed', updatedAt: time(), closedRootTaskId },
          })
          if (board.team.status === 'closed') break
          this.endMembers(
            tx,
            board.members.filter((member) => member.role === 'member'),
            'stop',
          )
          this.blockEntries(tx, (entry) => entry.memberId === board.team.coordinatorMemberId, 'Swarm 已关闭')
          break
        }
        default:
          throw new Error('Swarm 操作无效')
      }
      return requireBoard(tx)
    })
    if (input.action === 'stop' || input.action === 'remove' || input.action === 'close') {
      const current = await this.read(rootId, teamId)
      if (!current) return result
      const target = input.action === 'close' ? undefined : memberOf(current, input.memberId)
      const status = input.action === 'remove' ? 'removed' : 'stopped'
      const members = current.members.filter(
        (member) =>
          member.role === 'member' &&
          member.status === status &&
          (!target || member.memberId === target.memberId || this.owns(current, target, member)),
      )
      await this.stopMembers(rootId, current.team.teamId, members, input.action === 'remove')
      return (await this.read(rootId, teamId)) ?? result
    }
    return result
  }

  private add(
    tx: SwarmLedgerTransaction,
    rootId: string,
    input: SwarmAddInput,
    operation: Operation,
    actor: SwarmMember,
    policy?: SwarmRunPolicy,
  ) {
    const board = requireBoard(tx)
    const name = input.name
    if (
      typeof name !== 'string' ||
      !/^[a-z][a-z0-9_-]{0,63}$/.test(name) ||
      ['all', 'root', 'coordinator'].includes(name)
    )
      throw new Error('成员名称须以小写字母开头，由小写字母、数字、连字符或下划线组成')
    const brief = requiredText(input.brief, '成员分工', 32_000)
    if (input.avatar !== undefined && !agentAvatarScenes.includes(input.avatar)) throw new Error('Swarm 成员头像无效')
    if (input.fork && input.fork !== 'all' && input.fork !== 'none') throw new Error('Swarm 上下文复制方式无效')
    if (
      board.members.some((member) => liveMember(member) && member.name === name) ||
      board.groups.some((group) => group.name.toLowerCase() === name)
    )
      throw new Error('Swarm 名称已被占用')
    let depth = 0
    for (let current = actor.parentMemberId; current; current = memberOf(board, current).parentMemberId) depth += 1
    if (depth >= depthLimit) throw new Error(`Swarm 成员嵌套不能超过 ${depthLimit} 层`)
    const workspace = input.workspace ?? 'inherit'
    const scope = this.scope(rootId, operation)
    if (workspace !== 'inherit' && workspace !== 'share' && workspace !== 'branch')
      throw new Error('成员工作区类型无效')
    if (workspace !== 'inherit' && (scope.accessMode === 'read-only' || this.root(rootId).temporary))
      throw new Error('独立工作副本需要持久会话和工作区写入权限')
    const previous = input.taskId ? taskOf(board, input.taskId) : undefined
    if (previous?.memberId) this.canManage(board, actor, memberOf(board, previous.memberId))
    if (previous && ['completed', 'running', 'waiting', 'queued'].includes(previous.status))
      throw new Error('该任务已有派发或已完成')
    let groupId = input.groupId ?? taskGroupId(board, previous)
    if (groupId === undefined) {
      const activeTaskId = claimedMemberRun(tx, operation.actor)?.taskId
      const activeTask = activeTaskId ? taskOf(board, activeTaskId) : undefined
      groupId = taskGroupId(board, activeTask) ?? actor.groupId
    }
    if (groupId !== undefined && !board.groups.some((group) => group.groupId === groupId))
      throw new Error('工作组不存在')
    const now = time()
    const memberId = randomUUID()
    const member: SwarmMember = {
      memberId,
      agentId: randomUUID(),
      name,
      role: 'member',
      parentMemberId: actor.memberId,
      duty: input.duty?.trim() || undefined,
      groupId,
      avatar: input.avatar,
      status: 'queued',
      workspace,
      modelSelection: { model: input.model, thinkingLevel: input.thinkingLevel },
      model: policy?.model,
      thinkingLevel: policy?.thinkingLevel,
      readThroughSeq: latestPost(board),
      createdAt: now,
      updatedAt: now,
    }
    const threadId = previous?.threadId ?? randomUUID()
    tx.append({ type: 'member_updated', member })
    if (!previous)
      tx.append({ type: 'thread_updated', thread: { threadId, title: member.duty ?? name, groupId, createdAt: now } })
    const task: SwarmTask = {
      taskId: previous?.taskId ?? randomUUID(),
      threadId,
      groupId,
      memberId,
      title: previous?.title ?? member.duty ?? name,
      description: previous?.description ?? brief,
      status: 'queued',
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
    }
    this.queueTask(tx, rootId, task, member, operation, brief, input.fork)
  }

  private upsertTask(
    tx: SwarmLedgerTransaction,
    rootId: string,
    input: SwarmTaskInput,
    operation: Operation,
    actor: SwarmMember,
  ) {
    const board = requireBoard(tx)
    const existing = input.taskId ? taskOf(board, input.taskId) : undefined
    const memberId = input.memberId === null ? undefined : (input.memberId ?? existing?.memberId)
    const member = memberId ? memberOf(board, memberId) : undefined
    if (existing?.memberId) this.canManage(board, actor, memberOf(board, existing.memberId))
    this.canManage(board, actor, member)
    if (member && !liveMember(member)) throw new Error('成员已移除')
    if (input.status && !['pending', 'in_review', 'cancelled'].includes(input.status)) throw new Error('任务状态无效')
    if (existing?.status === 'completed') throw new Error('已完成任务不能重新派发，请建立新任务')
    if (existing?.status === 'running' || existing?.status === 'waiting') throw new Error('请先结束此任务当前运行')
    const title = requiredText(input.title ?? existing?.title ?? '', '任务名称', 160)
    const description =
      input.description === undefined ? existing?.description : requiredText(input.description, '任务描述', 32_000)
    const groupId = input.groupId === null ? undefined : (input.groupId ?? existing?.groupId ?? member?.groupId)
    if (groupId && !board.groups.some((group) => group.groupId === groupId)) throw new Error('工作组不存在')
    const now = time()
    const threadId = input.threadId ?? existing?.threadId ?? randomUUID()
    if (input.threadId && !board.threads.some((thread) => thread.threadId === threadId))
      throw new Error('任务线程不存在')
    if (!existing && !input.threadId)
      tx.append({ type: 'thread_updated', thread: { threadId, title, groupId, createdAt: now } })
    const task: SwarmTask = {
      taskId: existing?.taskId ?? randomUUID(),
      threadId,
      groupId,
      memberId,
      title,
      description,
      status: input.status ?? existing?.status ?? 'pending',
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    const reassign = Boolean(member && (input.memberId !== undefined || input.status === 'pending'))
    if (reassign || input.status === 'cancelled' || input.status === 'in_review' || input.memberId === null)
      this.blockEntries(tx, (entry) => entry.taskId === task.taskId, '原派发已由新的任务操作取代')
    if (member && (reassign || !existing) && input.status !== 'in_review' && input.status !== 'cancelled')
      this.queueTask(tx, rootId, task, member, operation, description ?? title)
    else {
      tx.append({
        type: 'task_updated',
        task: {
          ...task,
          run: existing?.run,
          report: existing?.report,
          error: existing?.error,
          status: member ? task.status : (input.status ?? 'pending'),
        },
      })
      if (input.status === 'cancelled') this.settleCoordinatorThreadPending(tx, task.threadId)
    }
  }

  private retryTask(
    tx: SwarmLedgerTransaction,
    rootId: string,
    input: SwarmRetryInput,
    operation: Operation,
    actor: SwarmMember,
  ) {
    const board = requireBoard(tx)
    const task = taskOf(board, requiredText(input.taskId, '任务 ID', 128))
    if (task.status !== 'interrupted') throw new Error('只有已中断的任务可以重试')
    const member = board.members.find((entry) => entry.memberId === task.memberId)
    if (!member?.agentId || member.role !== 'member' || !liveMember(member))
      throw new Error('任务没有可重试的原负责人，请调整任务负责人')
    this.canManage(board, actor, member)
    const root = this.root(rootId)
    if (root.cleanupPending) throw new Error('主会话的子树清理尚未完成，完成后再重试')
    if (!this.rootAvailable(root)) throw new Error('请先继续或恢复主会话，再重试 Swarm 任务')
    if (member.parentMemberId && parentBlocksDispatch(memberOf(board, member.parentMemberId)))
      throw new Error('原负责人的上级成员已停用，请先处理上级成员或调整任务负责人')

    const description =
      input.description === undefined ? task.description : requiredText(input.description, '任务描述', 32_000)
    const retry = { ...task, description, run: undefined, report: undefined, completedAt: undefined, updatedAt: time() }
    this.blockEntries(tx, (entry) => entry.taskId === task.taskId, '原派发已由重试取代')
    this.queueTask(tx, rootId, retry, member, operation, description ?? task.title)
  }

  private queueTask(
    tx: SwarmLedgerTransaction,
    rootId: string,
    task: SwarmTask,
    member: SwarmMember,
    operation: Operation,
    brief: string,
    fork?: 'all' | 'none',
  ) {
    const root = this.root(rootId)
    const scope = this.scope(rootId, operation)
    const post = tx.post(
      operation.actor,
      { text: brief, mentions: [member.memberId], threadId: task.threadId },
      { literalMentions: true },
    )
    const enabled = this.rootAvailable(root)
    const taskStatus = enabled ? 'queued' : 'interrupted'
    const reason = enabled ? undefined : '根运行已停止，等待重新派发'
    tx.append({ type: 'task_updated', task: { ...task, status: taskStatus, error: reason } })
    if (!tx.dispatches.some((entry) => entry.memberId === member.memberId && entry.status === 'claimed')) {
      tx.append({
        type: 'member_updated',
        member: { ...member, status: enabled ? 'queued' : 'interrupted', updatedAt: time() },
      })
    }
    tx.setDispatch({
      runId: randomUUID(),
      memberId: member.memberId,
      taskId: task.taskId,
      postId: post.postId,
      agentId: member.agentId,
      actorAgentId: operation.agentId,
      ...scopeFields(scope),
      fork,
      status: enabled ? 'pending' : 'blocked',
      reason,
    })
    if (reason) this.updateDelivery(tx, post.postId, member.memberId, 'blocked', undefined, reason)
    this.route(tx, rootId, post, operation.agentId, scope, member.memberId)
  }

  private finishTask(
    tx: SwarmLedgerTransaction,
    taskId: string,
    report: string | undefined,
    operation: Operation,
    actor: SwarmMember,
  ) {
    const board = requireBoard(tx)
    const task = taskOf(board, taskId)
    const text = report === undefined ? task.report : requiredText(report, '完成报告', 32_000)
    if (operation.actor.kind === 'member' && task.memberId === actor.memberId && actor.role !== 'coordinator') {
      if (!text) throw new Error('完成时需要提供报告')
      this.finishMember(tx, actor, operation, text, taskId, true)
      return
    }
    this.canManage(board, actor, task.memberId ? memberOf(board, task.memberId) : undefined)
    if (task.status === 'completed') return
    if (['running', 'waiting', 'queued', 'cancelled'].includes(task.status)) throw new Error('该任务当前不能确认完成')
    const now = time()
    tx.append({
      type: 'task_updated',
      task: { ...task, status: 'completed', report: text, error: undefined, updatedAt: now, completedAt: now },
    })
    this.settleCoordinatorThreadPending(tx, task.threadId)
  }

  private settleCoordinatorThreadPending(tx: SwarmLedgerTransaction, threadId: string, exceptRunId?: string) {
    const board = requireBoard(tx)
    const coordinatorId = board.team.coordinatorMemberId
    const postsById = new Map(board.posts.map((post) => [post.postId, post]))
    for (const entry of tx.dispatches) {
      if (entry.status !== 'pending' || entry.taskId || entry.memberId !== coordinatorId || !entry.postId) continue
      const post = postsById.get(entry.postId)
      if (!post || post.threadId !== threadId || post.author.kind === 'user') continue
      if (exceptRunId && post.author.kind === 'member' && post.author.run?.runId === exceptRunId) continue
      tx.setDispatch({ ...entry, status: 'settled' })
      this.updateDelivery(tx, post.postId, coordinatorId, 'history_only')
    }
  }

  private finishMember(
    tx: SwarmLedgerTransaction,
    actor: SwarmMember,
    operation: Operation,
    report: string,
    taskId?: string,
    completeTask = false,
  ) {
    const entry = claimedMemberRun(tx, operation.actor)
    if (actor.role === 'coordinator' && !taskId) return { accepted: true } as const
    if (!entry) throw new Error('当前成员没有可结束的 Swarm 运行')
    const board = requireBoard(tx)
    if (taskId && entry.taskId !== taskId) {
      const task = taskOf(board, taskId)
      if (entry.taskId || task.memberId !== actor.memberId || task.status !== 'in_review')
        throw new Error('只能结束自己当前执行或待复核的任务')
    }
    if (
      tx.dispatches.some(
        (candidate) =>
          ['pending', 'claimed'].includes(candidate.status) &&
          this.owns(board, actor, memberOf(board, candidate.memberId)),
      )
    )
      throw new Error('请先等待下级成员结算')
    tx.setDispatch({ ...entry, completion: { taskId: taskId ?? entry.taskId, report, completeTask } })
    return { accepted: true } as const
  }

  private blockEntries(tx: SwarmLedgerTransaction, matches: (entry: DispatchEntry) => boolean, reason: string) {
    for (const entry of tx.dispatches) {
      if (!['claimed', 'pending'].includes(entry.status) || !matches(entry)) continue
      if (entry.status === 'claimed') this.launchBatches.delete(entry.runId)
      tx.setDispatch({ ...entry, status: entry.status === 'claimed' ? 'interrupted' : 'blocked', reason })
      if (entry.postId) this.updateDelivery(tx, entry.postId, entry.memberId, 'blocked', undefined, reason)
      if (entry.taskId) {
        const task = taskOf(requireBoard(tx), entry.taskId)
        if (task.status !== 'completed')
          tx.append({
            type: 'task_updated',
            task: { ...task, status: 'interrupted', error: reason, updatedAt: time() },
          })
      }
    }
  }

  private endMembers(tx: SwarmLedgerTransaction, members: SwarmMember[], action: 'stop' | 'remove') {
    const ids = new Set(members.map(({ memberId }) => memberId))
    this.blockEntries(tx, (entry) => ids.has(entry.memberId), action === 'remove' ? '成员已移除' : '成员已停止')
    for (const member of members) {
      if (!liveMember(member)) continue
      const now = time()
      tx.append({
        type: 'member_updated',
        member: {
          ...member,
          status: action === 'remove' ? 'removed' : 'stopped',
          removedAt: action === 'remove' ? now : undefined,
          updatedAt: now,
        },
      })
    }
  }

  private async stopMembers(rootId: string, teamId: string, members: SwarmMember[], remove: boolean) {
    for (const member of [...members].reverse()) {
      const agentId = member.agentId
      if (!agentId || this.stoppingMembers.has(agentId)) continue
      this.stoppingMembers.add(agentId)
      const runId = this.launching.get(rootId)?.get(agentId)
      if (runId) this.cancelledRuns.add(runId)
      try {
        const actual = this.runtime.agents(rootId).find(({ summary }) => summary.agentId === agentId)
        if (actual) await this.runtime.stop(rootId, agentId)
        this.finishWait(rootId, agentId, 'stopped')
        if (remove && member.workspace !== 'inherit') {
          const settled = this.runtime.agents(rootId).find(({ summary }) => summary.agentId === agentId)
          const cleanup = settled?.cleanupPending
            ? { state: 'retained' as const, reason: '执行清理尚未完成', cwd: member.cwd }
            : await this.workspaces.release({ swarmId: teamId, memberId: member.memberId })
          await this.system(rootId, (tx) => {
            const current = memberOf(requireBoard(tx, teamId), member.memberId)
            tx.append({
              type: 'member_updated',
              member: {
                ...current,
                workspaceNotice:
                  cleanup.state === 'retained' ? [cleanup.reason, cleanup.cwd].filter(Boolean).join(' · ') : undefined,
                updatedAt: time(),
              },
            })
          })
        }
      } finally {
        this.stoppingMembers.delete(agentId)
        this.schedule(rootId)
      }
    }
  }

  async peek(rootId: string, request: SwarmRequest) {
    const board = await this.read(rootId)
    if (request.method === 'swarm' && request.params.action === 'status') {
      if (request.params.teamId && request.params.teamId !== board?.team.teamId) throw new Error('Swarm 不存在')
      return board
    }
    if (request.method === 'read_board')
      return board ? boardPage(board, request.params) : { posts: [], latestSeq: 0, hasMore: false }
    throw new Error('当前入口仅支持读取 Swarm')
  }

  async invoke(
    rootId: string,
    run: AgentRunRef,
    request: SwarmRequest,
    signal: AbortSignal,
    guard: () => void,
  ): Promise<SwarmResults[keyof SwarmResults]> {
    if (
      !request.id ||
      request.id.length > 256 ||
      (request.toolCallId !== undefined && (!request.toolCallId || request.toolCallId.length > 256))
    )
      throw new Error('Swarm 工具请求身份无效')
    const key = fingerprint([run.runId, request.toolCallId ?? request.id])
    if (request.method === 'swarm' && request.params.action === 'models')
      return this.runtime.models(rootId, run.agentId)
    let board = await this.read(rootId)
    if (request.method === 'swarm' && request.params.action === 'status') {
      guard()
      if (request.params.teamId && request.params.teamId !== board?.team.teamId) throw new Error('Swarm 不存在')
      return board
    }
    const operation: Operation = {
      actor: {
        kind: 'member',
        memberId: board?.members.find((member) => member.agentId === run.agentId)?.memberId ?? run.agentId,
        run,
      },
      key,
      agentId: run.agentId,
      guard: () => {
        guard()
        if (this.turning.has(rootId)) throw new Error('Swarm 当前正在切换运行轮次')
      },
    }
    if (request.method === 'swarm' && request.params.action === 'create') {
      if (run.agentId !== rootId) throw new Error('只有协调者可以创建 Swarm')
      const root = this.root(rootId)
      return this.ensureTeam(rootId, await this.runtime.resolveRef(root.summary.sessionKey), request.params, operation)
    }
    if (!board && request.method === 'swarm' && request.params.action === 'add' && run.agentId === rootId) {
      const root = this.root(rootId)
      const goal = delegationGoal(root.summary.task, request.params.brief)
      board = await this.ensureTeam(
        rootId,
        await this.runtime.resolveRef(root.summary.sessionKey),
        { goal },
        { ...operation, key: `${key}:team` },
      )
      operation.actor = { kind: 'member', memberId: board.team.coordinatorMemberId, run }
    }
    if (!board) {
      if (request.method === 'read_board') return { posts: [], latestSeq: 0, hasMore: false }
      throw new Error('当前会话尚未开启 Swarm')
    }
    const member = this.actorMember(board, operation)
    if (!liveMember(member)) throw new Error('Swarm 成员已移除')
    const teamId = board.team.teamId
    switch (request.method) {
      case 'post_message':
        return this.post(rootId, teamId, request.params, operation)
      case 'read_board':
        return this.mutate(rootId, operation, ['board', request.params], (tx) => {
          const current = requireBoard(tx, teamId)
          return boardPage(current, request.params)
        })
      case 'swarm_wait':
        return this.wait(rootId, board, member, run, request.params, signal, guard)
      case 'swarm': {
        const input = request.params
        if (input.action === 'status' || input.action === 'models' || input.action === 'create')
          throw new Error('Swarm 操作无效')
        if (input.action === 'finish')
          return this.mutate(rootId, operation, ['finish', input], (tx) => {
            return this.finishMember(
              tx,
              this.actorMember(requireBoard(tx, teamId), operation),
              operation,
              requiredText(input.report, '运行报告', 32_000),
              input.taskId,
              Boolean(input.taskId),
            )
          })
        return this.manage(rootId, teamId, input, operation)
      }
    }
  }

  private async wait(
    rootId: string,
    board: SwarmSnapshot,
    member: SwarmMember,
    run: AgentRunRef,
    input: SwarmWaitInput,
    signal: AbortSignal,
    guard: () => void,
  ) {
    const afterSeq = input.afterSeq ?? member.readThroughSeq ?? latestPost(board)
    const timeout = input.timeoutMs
    if (
      !Number.isSafeInteger(afterSeq) ||
      afterSeq < 0 ||
      afterSeq > latestPost(board) ||
      (timeout !== undefined && (!Number.isSafeInteger(timeout) || timeout < 0 || timeout > 2_147_483_647))
    )
      throw new Error('Swarm 等待游标或超时无效')
    if (board.team.status !== 'active') return { ...boardPage(board, { afterSeq }), reason: 'stopped' as const }
    guard()
    const explicitAfterSeq = input.afterSeq !== undefined
    if (explicitAfterSeq || afterSeq > 0) {
      await this.system(rootId, (tx) => {
        const current = tx.snapshot
        const currentMember = current?.members.find((value) => value.memberId === member.memberId)
        if (!current || current.team.status !== 'active' || !currentMember || !liveMember(currentMember)) return
        const watermark = explicitAfterSeq
          ? Math.min(afterSeq, latestPost(current))
          : (currentMember.readThroughSeq ?? 0)
        if (explicitAfterSeq && watermark > (currentMember.readThroughSeq ?? 0)) {
          tx.markRead(currentMember.memberId, watermark)
        }
        if (watermark <= 0) return
        const postsById = new Map(current.posts.map((post) => [post.postId, post]))
        for (const entry of tx.dispatches) {
          if (entry.status !== 'pending' || entry.taskId || entry.memberId !== currentMember.memberId || !entry.postId)
            continue
          const post = postsById.get(entry.postId)
          if (!post || post.seq > watermark) continue
          tx.setDispatch({ ...entry, status: 'settled' })
          this.updateDelivery(tx, post.postId, currentMember.memberId, 'history_only')
        }
      })
      guard()
    }
    let waiters = this.waiters.get(rootId)
    if (!waiters) this.waiters.set(rootId, (waiters = new Map()))
    if (waiters.has(run.agentId)) throw new Error('该成员已经在等待消息')
    return new Promise<SwarmWaitResult>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const abort = () => this.finishWait(rootId, run.agentId, 'stopped')
      const waiter: Waiter = {
        run,
        memberId: member.memberId,
        afterSeq,
        mentionsOnly: input.mentionsOnly ?? true,
        hasDeadline: timeout !== undefined,
        timeout: false,
        sequence: ++this.waitSequence,
        finish: (result) => {
          clearTimeout(timer)
          signal.removeEventListener('abort', abort)
          resolve(result)
        },
      }
      waiters.set(run.agentId, waiter)
      signal.addEventListener('abort', abort, { once: true })
      if (signal.aborted) {
        abort()
        return
      }
      if (timeout !== undefined)
        timer = setTimeout(() => {
          waiter.timeout = true
          this.schedule(rootId)
        }, timeout)
      this.runtime.park(rootId, run.agentId, true)
      this.schedule(rootId)
    })
  }

  private finishWait(rootId: string, agentId: string, result: SwarmWaitResult | 'stopped' | 'user_steering') {
    const waiters = this.waiters.get(rootId)
    const waiter = waiters?.get(agentId)
    if (!waiter) return
    waiters?.delete(agentId)
    if (!waiters?.size) this.waiters.delete(rootId)
    this.runtime.park(rootId, agentId, false)
    waiter.finish(
      typeof result === 'string' ? { reason: result, posts: [], latestSeq: waiter.afterSeq, hasMore: false } : result,
    )
  }

  userSteering(rootId: string, agentId: string) {
    if (agentId === rootId) this.finishWait(rootId, agentId, 'user_steering')
  }

  changed(rootId: string, agentId: string) {
    if (!this.rootRefs.has(rootId)) return
    let agents = this.changedAgents.get(rootId)
    if (!agents) this.changedAgents.set(rootId, (agents = new Set()))
    agents.add(agentId)
    this.schedule(rootId)
  }

  private schedule(rootId: string) {
    if (this.shutdown || this.scheduled.has(rootId)) return
    this.scheduled.add(rootId)
    if (this.activeDrains.has(rootId)) return
    const work = Promise.resolve()
      .then(async () => {
        while (this.scheduled.delete(rootId) && !this.shutdown) await this.drain(rootId)
      })
      .catch((cause: unknown) => {
        console.error('Swarm 调度失败', cause)
      })
      .finally(() => {
        this.activeDrains.delete(rootId)
        if (this.scheduled.delete(rootId)) this.schedule(rootId)
      })
    this.activeDrains.set(rootId, work)
  }

  private active(agent: AgentState | undefined) {
    return Boolean(agent && !agent.settled && activeAgentStatuses.has(agent.summary.status))
  }

  private async drain(rootId: string) {
    const changed = this.changedAgents.get(rootId)
    this.changedAgents.delete(rootId)
    if (changed?.size) await this.sync(rootId, changed)
    while (!this.shutdown && !this.turning.has(rootId)) {
      const root = this.runtime.root(rootId)
      if (!root || root.paused || !this.rootAvailable(root)) return
      const outcome = await this.system(rootId, (tx) => this.next(rootId, tx))
      if (!outcome) return
      if ('waiter' in outcome) {
        if (this.waiters.get(rootId)?.get(outcome.waiter)?.sequence !== outcome.sequence) continue
        if (outcome.stallKey) this.lastStall.set(rootId, outcome.stallKey)
        this.finishWait(rootId, outcome.waiter, outcome.result)
        continue
      }
      this.launch(rootId, outcome)
    }
  }

  private isTeamConverged(
    rootId: string,
    board: SwarmSnapshot,
    agents: AgentState[],
    dispatches: readonly DispatchEntry[],
  ) {
    if (board.team.status !== 'active' || board.tasks.length === 0) return false
    if (board.tasks.some((task) => task.status !== 'completed' && task.status !== 'cancelled')) return false
    const coordinatorId = board.team.coordinatorMemberId
    if (
      board.members.some(
        (member) => member.role === 'member' && liveMember(member) && activeSubMemberStatuses.has(member.status),
      )
    )
      return false
    if (agents.some((agent) => agent.summary.agentId !== rootId && (this.active(agent) || agent.cleanupPending)))
      return false
    const launching = this.launching.get(rootId)
    if (launching && [...launching.keys()].some((agentId) => agentId !== rootId)) return false
    if (
      dispatches.some(
        (entry) =>
          (entry.status === 'pending' || entry.status === 'claimed') &&
          (Boolean(entry.taskId) || entry.memberId !== coordinatorId),
      )
    )
      return false
    return true
  }

  private maxCoordinatorReadSeq(board: SwarmSnapshot, coordinator: SwarmMember) {
    let maxSeq = coordinator.readThroughSeq ?? 0
    for (const delivery of board.deliveries) {
      if (delivery.memberId === coordinator.memberId && delivery.readAt && delivery.postSeq > maxSeq) {
        maxSeq = delivery.postSeq
      }
    }
    return maxSeq
  }

  private isHistoricalConvergedPost(
    board: SwarmSnapshot,
    coordinator: SwarmMember,
    post: SwarmPost,
    dispatches: readonly DispatchEntry[],
  ) {
    if (post.author.kind === 'user') return false
    if (post.seq <= this.maxCoordinatorReadSeq(board, coordinator)) return true
    const author = post.author
    if (author.kind !== 'member' || !author.run?.runId) return false
    const runId = author.run.runId
    const dispatchForRun = dispatches.find((entry) => entry.runId === runId && entry.memberId === author.memberId)
    const taskForRun = dispatchForRun?.taskId
      ? board.tasks.find((task) => task.taskId === dispatchForRun.taskId)
      : post.threadId
        ? board.tasks.find((task) => task.threadId === post.threadId && task.run?.runId === runId)
        : undefined
    // 非任务派发（如任务收敛后的延续运行）产生的新帖不属于历史任务残留，必须继续唤醒协调者。
    if (!dispatchForRun?.taskId && !taskForRun) return false
    if (!taskForRun) return true
    if (taskForRun.status === 'cancelled') return true
    if (taskForRun.status !== 'completed') return false
    if (taskForRun.run?.runId !== runId) return true
    const alreadyReadRunPost = board.posts.some((candidate) => {
      if (
        candidate.postId === post.postId ||
        candidate.author.kind !== 'member' ||
        candidate.author.memberId !== author.memberId ||
        candidate.author.run?.runId !== runId
      )
        return false
      const delivery = board.deliveries.find(
        (item) => item.postId === candidate.postId && item.memberId === coordinator.memberId,
      )
      return Boolean(delivery?.readAt)
    })
    return alreadyReadRunPost
  }

  private next(rootId: string, tx: SwarmLedgerTransaction): Launch | Wake | undefined {
    const board = tx.snapshot
    const root = this.runtime.root(rootId)
    if (
      !board ||
      board.team.status !== 'active' ||
      !root ||
      root.paused ||
      !this.rootAvailable(root) ||
      this.turning.has(rootId)
    )
      return
    const agents = this.runtime.agents(rootId)
    const waiters = this.waiters.get(rootId)
    const pending = tx.dispatches.filter((entry) => entry.status === 'pending').sort((a, b) => a.order - b.order)
    const postsById = new Map(board.posts.map((post) => [post.postId, post]))
    const deliveriesByKey = new Map(
      board.deliveries.map((delivery) => [`${delivery.postId}:${delivery.memberId}`, delivery]),
    )
    const settledIds = new Set<string>()
    const converged = this.isTeamConverged(rootId, board, agents, tx.dispatches)
    const shouldSkipIdlePost = (member: SwarmMember, post: SwarmPost | undefined) => {
      if (!post) return true
      const delivery = deliveriesByKey.get(`${post.postId}:${member.memberId}`)
      if (post.seq <= (member.readThroughSeq ?? 0) || delivery?.readAt !== undefined) return true
      if (
        member.role === 'coordinator' &&
        converged &&
        this.isHistoricalConvergedPost(board, member, post, tx.dispatches)
      )
        return true
      return false
    }
    const settleSkipped = (entry: DispatchEntry, member: SwarmMember, post: SwarmPost | undefined) => {
      tx.setDispatch({ ...entry, status: 'settled' })
      settledIds.add(entry.runId)
      if (!post) return
      const delivery = deliveriesByKey.get(`${post.postId}:${member.memberId}`)
      if (delivery?.state === 'pending') this.updateDelivery(tx, post.postId, member.memberId, 'history_only')
    }
    for (const entry of pending) {
      if (settledIds.has(entry.runId)) continue
      const member = memberOf(board, entry.memberId)
      const agentId = member.agentId
      if (!agentId || !liveMember(member) || !scoped(entry, root)) {
        this.blockEntries(tx, (value) => value.runId === entry.runId, '所属根轮次或权限已变化，等待重新派发')
        continue
      }
      if (this.stoppingMembers.has(agentId) || this.launching.get(rootId)?.has(agentId)) continue
      const parent = member.parentMemberId ? memberOf(board, member.parentMemberId) : undefined
      if (parent && parentBlocksDispatch(parent)) {
        this.blockEntries(tx, (value) => value.runId === entry.runId, '上级成员已停用，等待重新派发')
        continue
      }
      const actual = agents.find((value) => value.summary.agentId === agentId)
      if (actual?.cleanupPending) continue
      const wait = waiters?.get(agentId)
      if (wait && entry.postId) {
        const post = postsById.get(entry.postId)
        if (!entry.taskId && post) {
          const delivery = deliveriesByKey.get(`${post.postId}:${member.memberId}`)
          if (post.seq <= (member.readThroughSeq ?? 0) || delivery?.readAt !== undefined) {
            settleSkipped(entry, member, post)
            continue
          }
        }
        if (!post || post.seq <= wait.afterSeq || !actual || !permitsWake(entry, actual.summary)) continue
        const result = this.takeWaitPosts(rootId, tx, board, wait, pending)
        if (result) return { waiter: agentId, sequence: wait.sequence, result }
      }
      if (this.active(actual) || wait) continue
      if (agentId === rootId && !permitsWake(entry, root.scope)) {
        this.blockEntries(tx, (value) => value.runId === entry.runId, '消息权限低于当前根会话，请从板上读取')
        continue
      }
      const post = entry.postId ? postsById.get(entry.postId) : undefined
      const task = entry.taskId ? taskOf(board, entry.taskId) : undefined
      if (task) {
        const run = { agentId, rootTaskId: entry.rootTaskId, epoch: entry.epoch, runId: entry.runId }
        const claim = tx.setDispatch({ ...entry, agentId, status: 'claimed' })
        tx.append({
          type: 'task_updated',
          task: { ...task, run, status: 'running', error: undefined, updatedAt: time() },
        })
        tx.append({ type: 'member_updated', member: { ...member, run, status: 'starting', updatedAt: time() } })
        if (post) this.updateDelivery(tx, post.postId, member.memberId, 'pending', run)
        return {
          entry: claim,
          entries: [claim],
          member,
          task,
          parent,
          posts: post ? [post] : [],
          deliveryIds: post ? [post.postId] : [],
        }
      }
      if (shouldSkipIdlePost(member, post)) {
        settleSkipped(entry, member, post)
        continue
      }
      const batchEntries: DispatchEntry[] = []
      const batchPosts: SwarmPost[] = []
      const seenPostIds = new Set<string>()
      for (const candidate of pending) {
        if (settledIds.has(candidate.runId) || candidate.taskId || candidate.memberId !== entry.memberId) continue
        if (
          candidate.rootTaskId !== entry.rootTaskId ||
          candidate.epoch !== entry.epoch ||
          candidate.mode !== entry.mode ||
          candidate.accessMode !== entry.accessMode ||
          candidate.accessRevision !== entry.accessRevision ||
          !scoped(candidate, root) ||
          (agentId === rootId && !permitsWake(candidate, root.scope))
        )
          continue
        const candidatePost = candidate.postId ? postsById.get(candidate.postId) : undefined
        if (shouldSkipIdlePost(member, candidatePost)) {
          settleSkipped(candidate, member, candidatePost)
          continue
        }
        batchEntries.push(candidate)
        if (candidatePost && !seenPostIds.has(candidatePost.postId)) {
          seenPostIds.add(candidatePost.postId)
          batchPosts.push(candidatePost)
        }
      }
      if (!batchEntries.length) continue
      batchPosts.sort((a, b) => a.seq - b.seq)
      const primary = batchEntries[0]!
      const run = { agentId, rootTaskId: primary.rootTaskId, epoch: primary.epoch, runId: primary.runId }
      const claimed = batchEntries.map((item) => tx.setDispatch({ ...item, agentId, status: 'claimed' }))
      tx.append({ type: 'member_updated', member: { ...member, run, status: 'starting', updatedAt: time() } })
      for (const itemPost of batchPosts) this.updateDelivery(tx, itemPost.postId, member.memberId, 'pending', run)
      return {
        entry: claimed[0]!,
        entries: claimed,
        member,
        parent,
        posts: batchPosts,
        deliveryIds: batchPosts.map((itemPost) => itemPost.postId),
      }
    }
    if (!waiters) return
    for (const [agentId, wait] of [...waiters].sort((a, b) => a[1].sequence - b[1].sequence)) {
      if (!wait.mentionsOnly && latestPost(board) > wait.afterSeq) {
        const result = this.takeWaitPosts(rootId, tx, board, wait, pending)
        if (result) return { waiter: agentId, sequence: wait.sequence, result }
      }
      if (wait.timeout)
        return {
          waiter: agentId,
          sequence: wait.sequence,
          result: { reason: 'timeout', posts: [], latestSeq: latestPost(board), hasMore: false },
        }
    }
    return this.stalledCoordinator(rootId, board, agents, waiters)
  }

  private stalledCoordinator(
    rootId: string,
    board: SwarmSnapshot,
    agents: AgentState[],
    waiters: Map<string, Waiter>,
  ): Wake | undefined {
    const coordinator = waiters.get(rootId)
    if (
      !coordinator ||
      this.launching.get(rootId)?.size ||
      agents.some(
        (agent) =>
          agent.cleanupPending || (this.active(agent) && (!agent.parked || agent.summary.status === 'waiting_input')),
      ) ||
      [...waiters.values()].some((wait) => wait.hasDeadline)
    )
      return
    const unsettled = board.tasks.filter(
      (task) =>
        task.status !== 'completed' &&
        task.status !== 'cancelled' &&
        (!task.run || (task.run.rootTaskId === coordinator.run.rootTaskId && task.run.epoch === coordinator.run.epoch)),
    )
    if (!unsettled.length) return
    const latestSeq = latestPost(board)
    const key = fingerprint([
      coordinator.run.runId,
      latestSeq,
      unsettled.map((task) => [task.taskId, task.memberId, task.status]),
    ])
    if (this.lastStall.get(rootId) === key) return
    return {
      waiter: rootId,
      sequence: coordinator.sequence,
      stallKey: key,
      result: {
        reason: 'stalled',
        posts: [],
        latestSeq,
        hasMore: false,
        taskIds: unsettled.map((task) => task.taskId),
      },
    }
  }

  private takeWaitPosts(
    rootId: string,
    tx: SwarmLedgerTransaction,
    board: SwarmSnapshot,
    wait: Waiter,
    pending: DispatchEntry[],
  ): SwarmWaitResult | undefined {
    const page = boardPage(board, { afterSeq: wait.afterSeq, limit: 100 })
    if (!page.posts.length) return
    const ids = new Set(page.posts.map((post) => post.postId))
    const actual = this.runtime.agents(rootId).find(({ summary }) => summary.agentId === wait.run.agentId)
    const root = this.root(rootId)
    let queuedTaskId: string | undefined
    for (const entry of pending) {
      if (entry.memberId !== wait.memberId || !entry.postId || !ids.has(entry.postId) || !scoped(entry, root)) continue
      if (actual && !permitsWake(entry, actual.summary)) continue
      if (entry.taskId) {
        // The assignment starts in its own run after this one settles.
        queuedTaskId ??= entry.taskId
        continue
      }
      tx.setDispatch({ ...entry, status: 'claimed' })
      this.updateDelivery(tx, entry.postId, wait.memberId, 'pending', wait.run)
    }
    return queuedTaskId ? { ...page, reason: 'task_queued', taskId: queuedTaskId } : { ...page, reason: 'message' }
  }

  private launch(rootId: string, launch: Launch) {
    const agentId = launch.member.agentId!
    let active = this.launching.get(rootId)
    if (!active) this.launching.set(rootId, (active = new Map()))
    active.set(agentId, launch.entry.runId)
    if (launch.entries.length > 1) {
      this.launchBatches.set(launch.entry.runId, new Set(launch.entries.map((item) => item.runId)))
    }
    const work = this.execute(rootId, launch)
      .catch((cause: unknown) => {
        console.error('Swarm 运行状态写入失败', cause)
      })
      .finally(() => {
        active.delete(agentId)
        this.cancelledRuns.delete(launch.entry.runId)
        if (!active.size) this.launching.delete(rootId)
        this.pendingWork.delete(work)
        this.changed(rootId, agentId)
        this.schedule(rootId)
      })
    this.pendingWork.add(work)
  }

  private async execute(rootId: string, launch: Launch) {
    const { entry, member, parent, posts, task } = launch
    const agentId = member.agentId!
    const run = { agentId, rootTaskId: entry.rootTaskId, epoch: entry.epoch, runId: entry.runId }
    const assertCurrent = () => {
      const root = this.runtime.root(rootId)
      if (
        this.shutdown ||
        this.turning.has(rootId) ||
        this.stoppingMembers.has(agentId) ||
        this.cancelledRuns.has(entry.runId) ||
        !root ||
        !this.rootAvailable(root) ||
        !scoped(entry, root)
      )
        throw new Error('Swarm 运行已失去当前轮次或权限授权')
    }
    try {
      assertCurrent()
      const root = this.root(rootId)
      const parentId = parent?.agentId ?? rootId
      const policy: SwarmRunPolicy =
        agentId === rootId
          ? {
              mode: entry.mode,
              accessMode: entry.accessMode,
              model: root.summary.model,
              thinkingLevel: root.summary.thinkingLevel,
            }
          : await this.runtime.resolvePolicy(rootId, parentId, member.modelSelection ?? {}, entry)
      assertCurrent()
      const base =
        member.workspace === 'inherit'
          ? (this.runtime.agents(rootId).find((agent) => agent.summary.agentId === parentId)?.summary.cwd ??
            root.summary.cwd)
          : root.summary.cwd
      const board = await this.read(rootId)
      if (!board || board.team.status !== 'active') throw new Error('Swarm 已关闭')
      const workspace = await this.workspaces.prepare({
        swarmId: board.team.teamId,
        memberId: member.memberId,
        sourceCwd: base,
        mode: member.workspace,
        accessMode: policy.accessMode,
      })
      assertCurrent()
      const actualStates = this.runtime.agents(rootId)
      const delegation: AgentRunRef[] = []
      for (
        let owner = parent;
        owner;
        owner = owner.parentMemberId ? memberOf(board, owner.parentMemberId) : undefined
      ) {
        const summary = actualStates.find((state) => state.summary.agentId === owner.agentId)?.summary
        const ref = summary && this.ref(summary)
        if (ref) delegation.push(ref)
      }
      const continuation = !task
      const source = posts[0]
      const postSeqs = posts.map((post) => post.seq)
      const assigned = task && taskOf(board, task.taskId)
      const groupId = taskGroupId(board, assigned)
      const group = groupId && board.groups.find((item) => item.groupId === groupId)
      const postRefText =
        postSeqs.length > 1
          ? `原帖 ${postSeqs.map((seq) => `#${seq}`).join('、')}（共 ${postSeqs.length} 条已合并）。`
          : source
            ? `原帖 #${source.seq}。`
            : undefined
      const context = [
        `Swarm 成员 @${member.name}。`,
        assigned ? `当前任务 ${assigned.title}（${assigned.taskId}）。` : '消息板有新的点名。',
        group && `交付组 ${group.name}（${group.groupId}）。`,
        postRefText,
      ]
        .filter(Boolean)
        .join(' ')
      const messages: AgentMailboxMessage[] = continuation
        ? posts.map((post) => ({
            id: `swarm:${post.postId}:${member.memberId}`,
            fromAgentId:
              post.author.kind === 'member'
                ? (board.members.find((target) => target.memberId === post.authorMemberId)?.agentId ?? rootId)
                : post.author.kind,
            toAgentId: agentId,
            rootTaskId: entry.rootTaskId,
            epoch: entry.epoch,
            toRunId: entry.runId,
            runId: post.author.kind === 'member' ? post.author.run?.runId : undefined,
            kind: 'message',
            text: `Swarm #${post.seq}\n${post.text}`,
            createdAt: post.createdAt,
          }))
        : []
      const hasUserPost = posts.some((post) => post.author.kind === 'user')
      const continuationMeta: CollaborationContinuationMeta | undefined = continuation
        ? {
            teamId: board.team.teamId,
            postSeqs: postSeqs.length ? postSeqs : undefined,
            reason: hasUserPost ? 'user_mention' : 'board_mention',
          }
        : undefined
      const continuationMessage = (() => {
        if (member.role === 'coordinator') {
          const hasOpenTasks = board.tasks.some((item) => item.status !== 'completed' && item.status !== 'cancelled')
          return [
            context,
            '上述 Swarm 帖子已随本轮一起送达，请先区分哪些是有待推进的新交接/用户点名，哪些是已被此前交付覆盖的迟到或重复通知。',
            hasOpenTasks
              ? '如有待推进的任务、需要回复成员或需要向用户汇报的新进展，请直接处理；若所有任务已确认完成且不再需要团队协作，请先调用 swarm（action: close）收口后再向用户汇报最终结果。'
              : '当前所有 Swarm 任务均已处于终态；除非存在需要向用户汇报的新结论或用户显式要求，否则不要向用户输出“已读 #N”“无需重复处理”等确认文本。',
            `如果这些消息已被之前的交付覆盖或无需向用户汇报，请不要向用户输出“已读 #N 无需处理”等说明，只回复 ${swarmSilentReplyMarker} 即可静默结束。`,
          ].join('\n')
        }
        return posts.length > 1
          ? `${context}\n上述多条 Swarm 帖子已合并送达，请结合上下文处理这次交接；如重复或已被先前处理覆盖，直接调用 finish 收口。`
          : `${context}\n请读取消息板并处理这次交接。`
      })()
      await this.runtime.start(rootId, {
        run,
        agentId,
        parentAgentId: parent?.agentId,
        name: member.name,
        avatar: member.avatar,
        message: continuation
          ? continuationMessage
          : `${context}\n\n${source?.text ?? task?.description ?? task?.title ?? ''}`,
        scope: entry,
        policy,
        workspace,
        fork: entry.fork === 'all',
        messages,
        continuation,
        continuationMeta,
        delegation,
        assertCurrent,
      })
      await this.system(rootId, (tx) => {
        if (tx.dispatches.find((value) => value.runId === entry.runId)?.status !== 'claimed') return
        if (workspace.notice) {
          const current = memberOf(requireBoard(tx), member.memberId)
          tx.append({
            type: 'member_updated',
            member: { ...current, workspaceNotice: workspace.notice, updatedAt: time() },
          })
        }
        for (const postId of launch.deliveryIds) this.updateDelivery(tx, postId, member.memberId, 'delivered', run)
      })
    } catch (cause) {
      await this.system(rootId, (tx) => {
        const batchIds = new Set(launch.entries.map((item) => item.runId))
        const activeEntries = tx.dispatches.filter((value) => batchIds.has(value.runId) && value.status === 'claimed')
        if (!activeEntries.length) return
        const reason = cause instanceof Error ? cause.message : String(cause)
        for (const active of activeEntries) tx.setDispatch({ ...active, status: 'interrupted', reason })
        this.launchBatches.delete(entry.runId)
        const board = requireBoard(tx)
        const current = memberOf(board, member.memberId)
        if (liveMember(current))
          tx.append({ type: 'member_updated', member: { ...current, status: 'failed', updatedAt: time() } })
        if (task)
          tx.append({
            type: 'task_updated',
            task: { ...taskOf(board, task.taskId), status: 'failed', error: reason, updatedAt: time() },
          })
        for (const postId of launch.deliveryIds) this.updateDelivery(tx, postId, member.memberId, 'failed', run, reason)
      })
    }
  }

  private async sync(rootId: string, changed: Set<string>) {
    const root = this.runtime.root(rootId)
    if (!root) return
    const states = this.runtime.agents(rootId).filter(({ summary }) => changed.has(summary.agentId))
    await this.system(rootId, (tx) => {
      if (!tx.snapshot) return
      for (const state of states) {
        const { summary } = state
        const member = tx.snapshot.members.find((entry) => entry.agentId === summary.agentId)
        if (!member || !liveMember(member) || (member.status === 'stopped' && summary.agentId !== rootId)) continue
        const actualRun = this.ref(summary)
        const batchRunIds = actualRun ? this.launchBatches.get(actualRun.runId) : undefined
        if (actualRun && !this.active(state)) {
          const undelivered = new Set(
            tx.snapshot.deliveries
              .filter(
                (delivery) =>
                  delivery.memberId === member.memberId &&
                  delivery.state === 'pending' &&
                  delivery.run?.runId === actualRun.runId,
              )
              .map((delivery) => delivery.postId),
          )
          this.blockEntries(
            tx,
            (value) =>
              value.memberId === member.memberId &&
              value.runId !== actualRun.runId &&
              !batchRunIds?.has(value.runId) &&
              value.status === 'claimed' &&
              Boolean(value.postId && undelivered.has(value.postId)),
            '运行已结束，Pi 尚未确认收到等待结果',
          )
        }
        const entry = tx.dispatches.find(
          (value) =>
            value.runId === actualRun?.runId && value.memberId === member.memberId && value.status === 'claimed',
        )
        const pending = tx.dispatches.some((value) => value.memberId === member.memberId && value.status === 'pending')
        if (!entry && !this.active(state) && pending && member.status === 'queued') continue
        if (this.launching.get(rootId)?.has(summary.agentId) && !entry) continue
        const status = state.parked ? 'waiting' : summary.status
        if (
          member.status !== status ||
          member.run?.runId !== actualRun?.runId ||
          member.cwd !== summary.cwd ||
          member.model?.id !== summary.model?.id ||
          member.model?.provider !== summary.model?.provider ||
          member.thinkingLevel !== summary.thinkingLevel
        ) {
          tx.append({
            type: 'member_updated',
            member: {
              ...member,
              status,
              run: actualRun,
              cwd: summary.cwd,
              model: summary.model,
              thinkingLevel: summary.thinkingLevel,
              updatedAt: time(),
            },
          })
        }
        const deliveredForRun = actualRun
          ? new Set(
              tx.snapshot.deliveries
                .filter(
                  (delivery) =>
                    delivery.memberId === member.memberId &&
                    delivery.state === 'delivered' &&
                    delivery.run?.runId === actualRun.runId,
                )
                .map((delivery) => delivery.postId),
            )
          : new Set<string>()
        const mergedEntries = actualRun
          ? tx.dispatches.filter(
              (value) =>
                value.status === 'claimed' &&
                !value.taskId &&
                value.memberId === member.memberId &&
                value.runId !== actualRun.runId &&
                (batchRunIds?.has(value.runId) || Boolean(value.postId && deliveredForRun.has(value.postId))),
            )
          : []
        if ((!entry && !mergedEntries.length) || !actualRun) continue
        const taskId = entry ? (entry.taskId ?? entry.completion?.taskId) : undefined
        const task = taskId ? taskOf(requireBoard(tx), taskId) : undefined
        if (this.active(state)) {
          if (task && task.status !== (state.parked ? 'waiting' : 'running'))
            tx.append({
              type: 'task_updated',
              task: { ...task, status: state.parked ? 'waiting' : 'running', updatedAt: time() },
            })
          continue
        }
        if (!state.settled && summary.status !== 'interrupted' && summary.status !== 'stopped') continue
        const completed =
          summary.status === 'completed' ||
          (summary.depth === 0 && summary.status === 'waiting_children' && state.settled)
        const failed = summary.status === 'failed'
        const now = time()
        const reason = completed ? undefined : (summary.error ?? 'Swarm 运行已中断')
        const report = entry?.completion?.report ?? summary.report
        if (entry) tx.setDispatch({ ...entry, status: completed ? 'settled' : 'interrupted', reason })
        for (const merged of mergedEntries) {
          tx.setDispatch({ ...merged, status: completed ? 'settled' : 'interrupted', reason })
          if (merged.postId && reason)
            this.updateDelivery(tx, merged.postId, member.memberId, failed ? 'failed' : 'blocked', actualRun, reason)
          if (merged.postId && completed)
            this.updateDelivery(tx, merged.postId, member.memberId, 'delivered', actualRun)
        }
        this.launchBatches.delete(actualRun.runId)
        const taskAlreadyCompleted = task?.status === 'completed'
        if (task && !taskAlreadyCompleted) {
          const status = completed
            ? entry?.completion?.completeTask
              ? 'completed'
              : 'in_review'
            : failed
              ? 'failed'
              : 'interrupted'
          tx.append({
            type: 'task_updated',
            task: {
              ...task,
              run: actualRun,
              status,
              updatedAt: now,
              completedAt: status === 'completed' ? now : undefined,
              report,
              error: reason,
            },
          })
          if (status === 'completed') this.settleCoordinatorThreadPending(tx, task.threadId, actualRun.runId)
        }
        if (entry?.postId && reason)
          this.updateDelivery(tx, entry.postId, member.memberId, failed ? 'failed' : 'blocked', actualRun, reason)
        if (entry?.postId && completed) this.updateDelivery(tx, entry.postId, member.memberId, 'delivered', actualRun)
        if (completed) {
          const currentBoard = requireBoard(tx)
          const currentMember = memberOf(currentBoard, member.memberId)
          const deliveredPostIds = new Set(
            currentBoard.deliveries
              .filter(
                (delivery) =>
                  delivery.memberId === member.memberId &&
                  delivery.state === 'delivered' &&
                  delivery.run?.runId === actualRun.runId &&
                  !delivery.readAt,
              )
              .map((delivery) => delivery.postId),
          )
          if (deliveredPostIds.size > 0) {
            let cursor = currentMember.readThroughSeq ?? 0
            for (const item of currentBoard.posts.slice(cursor)) {
              if (!deliveredPostIds.has(item.postId)) break
              cursor = item.seq
            }
            const observed = currentBoard.posts
              .filter((item) => deliveredPostIds.has(item.postId))
              .map((item) => item.seq)
            if (observed.length > 0) tx.markRead(member.memberId, cursor, observed)
          }
        }
        if (entry && task && (report || reason) && tx.snapshot.team.status === 'active' && scoped(entry, root)) {
          const recipient = member.parentMemberId ?? tx.snapshot.team.coordinatorMemberId
          const recipientMember = memberOf(tx.snapshot, recipient)
          const source = tx.snapshot.posts.find((item) => item.postId === entry.postId)
          const priorPost = completed
            ? tx.snapshot.posts.findLast(
                (item) =>
                  item.threadId === task.threadId &&
                  item.author.kind === 'member' &&
                  item.author.memberId === member.memberId &&
                  item.author.run?.runId === actualRun.runId &&
                  item.recipientMemberIds.includes(recipient),
              )
            : undefined
          const skipDuplicatePost = (() => {
            if (completed && taskAlreadyCompleted) return true
            if (!priorPost) return false
            const recipientReplied = tx.snapshot.posts.some(
              (item) =>
                item.seq > priorPost.seq &&
                item.threadId === task.threadId &&
                item.author.kind === 'member' &&
                item.author.memberId === recipient,
            )
            if (recipientReplied) return false
            const recipientWait = recipientMember.agentId
              ? this.waiters.get(rootId)?.get(recipientMember.agentId)
              : undefined
            if (recipientWait && recipientWait.afterSeq >= priorPost.seq) return false
            const priorPending = tx.dispatches.some(
              (value) =>
                value.status === 'pending' &&
                !value.taskId &&
                value.memberId === recipient &&
                value.postId === priorPost.postId,
            )
            if (priorPending) return true
            const priorDelivery = tx.snapshot.deliveries.find(
              (item) => item.postId === priorPost.postId && item.memberId === recipient,
            )
            return priorDelivery !== undefined && priorDelivery.state !== 'failed' && priorDelivery.state !== 'blocked'
          })()
          if (!skipDuplicatePost) {
            const post = tx.post(
              { kind: 'member', memberId: member.memberId, run: actualRun },
              {
                text: `${task.title}\n\n${(report ?? reason)!.slice(0, 30_000)}`,
                mentions: [recipient],
                references: source ? [source.seq] : undefined,
                threadId: task.threadId,
              },
              { literalMentions: true },
            )
            this.route(tx, rootId, post, summary.agentId, entry)
          }
        }
      }
    })
  }

  attach(rootId: string, ref: SessionRef) {
    this.rootRefs.set(rootId, ref)
    this.formalRoots.set(ref.sessionId, rootId)
  }

  async recover(rootId: string) {
    if (!this.rootRefs.has(rootId)) return
    await this.system(rootId, (tx) => {
      if (!tx.snapshot) return
      const reason = 'Host 已重启，运行和待执行派发需要明确恢复'
      this.blockEntries(tx, () => true, reason)
      for (const member of tx.snapshot.members) {
        if (
          !liveMember(member) ||
          !['queued', 'starting', 'running', 'waiting_children', 'waiting_input', 'waiting'].includes(member.status)
        )
          continue
        tx.append({ type: 'member_updated', member: { ...member, status: 'interrupted', updatedAt: time() } })
      }
    })
  }

  async fence(rootId: string, reason: string) {
    this.turning.add(rootId)
    this.lastStall.delete(rootId)
    try {
      if (this.rootRefs.has(rootId))
        await this.system(rootId, (tx) => {
          if (!tx.snapshot) return
          this.blockEntries(tx, () => true, reason)
          for (const member of tx.snapshot.members) {
            if (!liveMember(member) || member.status !== 'queued') continue
            tx.append({ type: 'member_updated', member: { ...member, status: 'interrupted', updatedAt: time() } })
          }
        })
    } catch (cause) {
      this.turning.delete(rootId)
      throw cause
    }
  }

  releaseFence(rootId: string) {
    for (const agentId of this.waiters.get(rootId)?.keys() ?? []) this.finishWait(rootId, agentId, 'stopped')
    this.turning.delete(rootId)
    this.schedule(rootId)
  }

  async hasPending(rootId: string, includeUnread = false) {
    if (!this.rootRefs.has(rootId)) return false
    const entries = await this.ledger.readDispatches(this.key(rootId))
    if (entries.some((entry) => entry.status === 'pending' || (entry.status === 'claimed' && entry.agentId !== rootId)))
      return true
    if (!includeUnread) return false
    const board = await this.read(rootId)
    return Boolean(
      board?.deliveries.some(
        (delivery) =>
          delivery.memberId === board.team.coordinatorMemberId &&
          delivery.state === 'delivered' &&
          !delivery.readAt &&
          delivery.run?.rootTaskId === this.runtime.root(rootId)?.scope.rootTaskId,
      ),
    )
  }

  acknowledge(rootId: string, run: AgentRunRef, returnedPosts: unknown[], wait: boolean) {
    if (!this.rootRefs.has(rootId) || !returnedPosts.length) return
    const ids = new Set(
      returnedPosts.flatMap((post) =>
        post && typeof post === 'object' && 'postId' in post && typeof post.postId === 'string' ? [post.postId] : [],
      ),
    )
    const work = this.system(rootId, (tx) => {
      const board = tx.snapshot
      const member = board?.members.find((value) => value.agentId === run.agentId)
      if (!board || !member || !liveMember(member)) return
      for (const delivery of board.deliveries) {
        if (delivery.memberId !== member.memberId || !ids.has(delivery.postId)) continue
        const receipts = tx.dispatches.filter(
          (entry) =>
            entry.memberId === member.memberId &&
            entry.postId === delivery.postId &&
            !entry.taskId &&
            ((entry.status === 'claimed' && entry.runId !== run.runId && delivery.run?.runId === run.runId) ||
              (!wait && entry.status === 'pending')),
        )
        for (const receipt of receipts) {
          tx.setDispatch({ ...receipt, status: 'settled' })
          this.updateDelivery(tx, delivery.postId, member.memberId, 'delivered', run)
        }
      }
      let cursor = member.readThroughSeq ?? 0
      for (const post of board.posts.slice(cursor)) {
        if (!ids.has(post.postId)) break
        cursor = post.seq
      }
      const observed = board.posts.filter((post) => ids.has(post.postId)).map((post) => post.seq)
      if (observed.length > 0) tx.markRead(member.memberId, cursor, observed)
    })
      .catch((cause: unknown) => console.error('Swarm 消息回执写入失败', cause))
      .finally(() => this.pendingWork.delete(work))
    this.pendingWork.add(work)
  }

  canChangePolicy(rootId: string) {
    return !this.turning.has(rootId) && !this.launching.get(rootId)?.size
  }

  async stopAgent(rootId: string, agentId: string) {
    const board = await this.read(rootId)
    const member = board?.members.find((value) => value.agentId === agentId && value.role === 'member')
    if (!board || !member) return false
    const members = board.members.filter((entry) => entry === member || this.owns(board, member, entry))
    await this.system(rootId, (tx) => this.endMembers(tx, members, 'stop'))
    await this.stopMembers(rootId, board.team.teamId, members, false)
    return true
  }

  async remove(rootId: string) {
    const board = await this.read(rootId)
    if (board)
      await this.stopMembers(
        rootId,
        board.team.teamId,
        board.members.filter((entry) => entry.role === 'member'),
        true,
      )
    await this.ledger.remove(this.key(rootId))
    const ref = this.rootRefs.get(rootId)
    if (ref) this.formalRoots.delete(ref.sessionId)
    this.rootRefs.delete(rootId)
    this.lastStall.delete(rootId)
    this.changedAgents.delete(rootId)
    this.scheduled.delete(rootId)
  }

  async stop() {
    this.shutdown = true
    for (const [rootId, waiters] of this.waiters)
      for (const agentId of waiters.keys()) this.finishWait(rootId, agentId, 'stopped')
    await Promise.allSettled([...this.activeDrains.values(), ...this.pendingWork])
  }
}
