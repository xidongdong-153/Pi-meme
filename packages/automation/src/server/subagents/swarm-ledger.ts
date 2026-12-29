import { createHash, randomUUID } from 'node:crypto'
import type { PermissionPreset } from '@pi-meme/contracts/permissions'
import type { TaskMode } from '@pi-meme/contracts/plan'
import type {
  SwarmActor,
  SwarmEvent,
  SwarmEventPage,
  SwarmEventPayload,
  SwarmPost,
  SwarmPostInput,
  SwarmSnapshot,
} from '@pi-meme/contracts/swarm'
import { assertSwarmSequence, projectSwarmHistory, SwarmHistory } from './swarm-history'
import { newSwarmDelivery, newSwarmPost } from './swarm-ledger-post'
import { SwarmStore, type SwarmStorePosition } from './swarm-store'

export type SwarmDispatchInput = {
  runId: string
  memberId: string
  taskId?: string
  postId?: string
  agentId?: string
  actorAgentId?: string
  rootTaskId: string
  epoch: number
  mode: TaskMode
  accessMode: PermissionPreset
  accessRevision?: number
  fork?: 'all' | 'none'
  status: 'pending' | 'claimed' | 'settled' | 'blocked' | 'interrupted'
  reason?: string
  completion?: { taskId?: string; report: string; completeTask: boolean }
}

export type SwarmDispatch = SwarmDispatchInput & { order: number; claimedAt?: string }

export type SwarmLedgerTransaction = {
  readonly snapshot: SwarmSnapshot | undefined
  readonly dispatches: readonly SwarmDispatch[]
  append: (payload: SwarmEventPayload) => SwarmEvent
  post: (actor: SwarmActor | string, input: SwarmPostInput, options?: { literalMentions?: boolean }) => SwarmPost
  markRead: (memberId: string, throughSeq: number | undefined, observedSeqs?: readonly number[]) => void
  setDispatch: (input: SwarmDispatchInput) => SwarmDispatch
}

type TransactionOptions = {
  temporary?: boolean
  actor?: SwarmActor | string
  idempotencyKey?: string
  fingerprint?: unknown
}

type Receipt = { key: string; fingerprint: string; result?: unknown }

type StoredTransaction = {
  events: SwarmEvent[]
  dispatches: SwarmDispatch[]
  receipt?: Receipt
}

type SwarmRoot = {
  history: SwarmHistory
  events: SwarmEvent[]
  receipts: Map<string, Receipt>
  dispatches: Map<string, SwarmDispatch>
  position: SwarmStorePosition
  temporary?: StoredTransaction[]
}

const fixedDispatchFields = [
  'memberId',
  'taskId',
  'postId',
  'actorAgentId',
  'rootTaskId',
  'epoch',
  'mode',
  'accessMode',
  'accessRevision',
  'fork',
] as const satisfies readonly (keyof SwarmDispatchInput)[]
const dispatchStatuses = new Set<SwarmDispatch['status']>(['pending', 'claimed', 'settled', 'blocked', 'interrupted'])

function jsonValue<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T)
}

function fingerprint(value: unknown): string {
  const canonical = JSON.stringify(value, (_key, entry: unknown) => {
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const record = entry as Record<string, unknown>
      return Object.fromEntries(
        Object.keys(record)
          .sort()
          .map((key) => [key, record[key]]),
      )
    }
    return entry
  })
  return createHash('sha256')
    .update(canonical ?? '')
    .digest('hex')
}

function requestKey(actor: SwarmActor | string, idempotencyKey: string): string {
  if (typeof actor === 'string') {
    if (!actor) throw new Error('Swarm 请求缺少发起者')
    return JSON.stringify(['host', actor, idempotencyKey])
  }
  if (actor.kind === 'member') {
    if (!actor.memberId) throw new Error('Swarm 请求缺少成员身份')
    const { agentId, rootTaskId, epoch, runId } = actor.run ?? {}
    return JSON.stringify(['member', actor.memberId, agentId, rootTaskId, epoch, runId, idempotencyKey])
  }
  return JSON.stringify([actor.kind, idempotencyKey])
}

function applyDispatch(records: Map<string, SwarmDispatch>, dispatch: SwarmDispatch): void {
  const previous = records.get(dispatch.runId)
  if (
    !dispatch.runId ||
    !dispatch.memberId ||
    !dispatch.rootTaskId ||
    !dispatchStatuses.has(dispatch.status) ||
    dispatch.order !== (previous?.order ?? records.size + 1)
  ) {
    throw new Error('Swarm 派发身份、状态或顺序无效')
  }
  assertSwarmSequence(dispatch.epoch)
  if (previous) {
    if (
      fixedDispatchFields.some((key) => dispatch[key] !== previous[key]) ||
      (previous.agentId !== undefined && dispatch.agentId !== previous.agentId) ||
      (previous.claimedAt !== undefined && dispatch.claimedAt !== previous.claimedAt)
    ) {
      throw new Error('Swarm 派发批次的身份或执行策略已变化')
    }
    if (
      (['settled', 'interrupted'].includes(previous.status) && dispatch.status !== previous.status) ||
      (previous.claimedAt !== undefined &&
        (dispatch.status === 'pending' || (previous.status !== 'claimed' && dispatch.status === 'claimed')))
    ) {
      throw new Error('Swarm 批次已执行或中断，续派需要新的批次')
    }
  }
  records.set(dispatch.runId, dispatch)
}

function transactionFrom(value: unknown): StoredTransaction {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Swarm 日志事务格式无效')
  const transaction = value as Partial<StoredTransaction>
  if (
    !Array.isArray(transaction.events) ||
    !Array.isArray(transaction.dispatches) ||
    (transaction.receipt &&
      (typeof transaction.receipt.key !== 'string' || typeof transaction.receipt.fingerprint !== 'string'))
  ) {
    throw new Error('Swarm 日志事务格式无效')
  }
  return { events: transaction.events, dispatches: transaction.dispatches, receipt: transaction.receipt }
}

function applyTransaction(root: SwarmRoot, transaction: StoredTransaction): void {
  if (transaction.receipt && root.receipts.has(transaction.receipt.key)) throw new Error('Swarm 日志存在重复请求回执')
  for (const event of transaction.events) {
    root.history.apply(event)
    root.events.push(event)
  }
  for (const dispatch of transaction.dispatches) applyDispatch(root.dispatches, dispatch)
  if (transaction.receipt) root.receipts.set(transaction.receipt.key, transaction.receipt)
}

class Draft implements SwarmLedgerTransaction {
  readonly history: SwarmHistory
  readonly changes: StoredTransaction = { events: [], dispatches: [] }
  readonly dispatchIndex: Map<string, SwarmDispatch>
  private open = true

  constructor(root: SwarmRoot) {
    this.history = root.history.fork()
    this.dispatchIndex = new Map(root.dispatches)
  }

  close(): void {
    this.open = false
  }

  get snapshot(): SwarmSnapshot | undefined {
    return this.history.snapshot()
  }

  get dispatches(): readonly SwarmDispatch[] {
    return structuredClone([...this.dispatchIndex.values()])
  }

  private assertOpen(): void {
    if (!this.open) throw new Error('Swarm 事务已结束')
  }

  append(payload: SwarmEventPayload): SwarmEvent {
    this.assertOpen()
    const teamId = payload.type === 'team_updated' ? payload.team.teamId : this.history.team?.teamId
    if (!teamId) throw new Error('Swarm 团队不存在')
    const event = jsonValue({
      ...payload,
      teamId,
      eventId: randomUUID(),
      seq: this.history.latestSeq + 1,
      createdAt: new Date().toISOString(),
    })
    this.history.apply(event)
    this.changes.events.push(event)
    return structuredClone(event)
  }

  post(actor: SwarmActor | string, input: SwarmPostInput, options?: { literalMentions?: boolean }): SwarmPost {
    const author = typeof actor === 'string' ? { kind: 'member' as const, memberId: actor } : actor
    const post = newSwarmPost(this.history, author, input, new Date().toISOString(), !options?.literalMentions)
    this.append({ type: 'post_added', post })
    for (const memberId of post.recipientMemberIds) {
      this.append({ type: 'delivery_updated', delivery: newSwarmDelivery(post, memberId) })
    }
    return structuredClone(post)
  }

  markRead(memberId: string, throughSeq: number | undefined, observedSeqs: readonly number[] = []): void {
    this.assertOpen()
    const member = this.history.members.get(memberId)
    if (!member || member.status === 'removed') throw new Error('Swarm 成员不存在')
    const cursor = throughSeq ?? 0
    assertSwarmSequence(cursor)
    const observed = new Set(observedSeqs)
    for (const seq of observed) assertSwarmSequence(seq, 1)
    if (cursor > this.history.posts.length || observedSeqs.some((seq) => seq > this.history.posts.length)) {
      throw new Error('Swarm 已读位置超出板尾')
    }
    const now = new Date().toISOString()
    if (cursor > (member.readThroughSeq ?? 0)) {
      this.append({ type: 'member_updated', member: { ...member, readThroughSeq: cursor, updatedAt: now } })
    }
    for (const delivery of this.history.deliveries.values()) {
      if (
        delivery.memberId === memberId &&
        !delivery.readAt &&
        (delivery.postSeq <= cursor || observed.has(delivery.postSeq))
      ) {
        this.append({ type: 'delivery_updated', delivery: { ...delivery, readAt: now, updatedAt: now } })
      }
    }
  }

  setDispatch(input: SwarmDispatchInput): SwarmDispatch {
    this.assertOpen()
    if (!this.history.members.has(input.memberId)) throw new Error('Swarm 派发成员不存在')
    const previous = this.dispatchIndex.get(input.runId)
    const dispatch = jsonValue({
      ...input,
      agentId: input.agentId ?? previous?.agentId,
      order: previous?.order ?? this.dispatchIndex.size + 1,
      claimedAt: previous?.claimedAt ?? (input.status === 'claimed' ? new Date().toISOString() : undefined),
    })
    applyDispatch(this.dispatchIndex, dispatch)
    this.changes.dispatches.push(dispatch)
    return structuredClone(dispatch)
  }
}

/** Team writes share the Host data-root lock and a transaction queue per root. */
export class SwarmLedger {
  private readonly store: SwarmStore
  private readonly roots = new Map<string, SwarmRoot>()
  private readonly uncertainWrites = new Set<string>()
  private readonly queues = new Map<string, Promise<void>>()
  private readonly listeners = new Set<(rootKey: string, events: readonly SwarmEvent[]) => void>()

  constructor(dataRoot: string) {
    this.store = new SwarmStore(dataRoot)
  }

  private serial<T>(rootKey: string, action: () => Promise<T>): Promise<T> {
    if (typeof rootKey !== 'string' || !rootKey) throw new Error('Swarm 根会话身份不能为空')
    const request = (this.queues.get(rootKey) ?? Promise.resolve()).then(action)
    const barrier = request.then(
      () => {},
      () => {},
    )
    this.queues.set(rootKey, barrier)
    void barrier.then(() => {
      if (this.queues.get(rootKey) === barrier) this.queues.delete(rootKey)
    })
    return request
  }

  private async getRoot(rootKey: string): Promise<SwarmRoot> {
    const current = this.roots.get(rootKey)
    if (current) return current
    const { position, transactions } = await this.store.load(rootKey)
    const root: SwarmRoot = {
      position,
      history: new SwarmHistory(),
      events: [],
      receipts: new Map(),
      dispatches: new Map(),
    }
    for (const transaction of transactions) applyTransaction(root, transactionFrom(transaction))
    if (this.uncertainWrites.has(rootKey) && position.fileBytes !== undefined) {
      await this.store.sync(rootKey)
    }
    this.uncertainWrites.delete(rootKey)
    if (position.fileBytes !== undefined) this.roots.set(rootKey, root)
    return root
  }

  async read(rootKey: string, options: { atSeq?: number } = {}): Promise<SwarmSnapshot | undefined> {
    return this.serial(rootKey, async () => {
      const { history, events } = await this.getRoot(rootKey)
      const { atSeq } = options
      if (atSeq === undefined) return history.snapshot()
      assertSwarmSequence(atSeq)
      return atSeq >= history.latestSeq ? history.snapshot() : projectSwarmHistory(events, atSeq)
    })
  }

  /** 普通回合只看待办。恢复时再取中断任务与成员，始终不复制消息板和投递记录。 */
  readWorkState(rootKey: string, recovering: boolean) {
    return this.serial(rootKey, async () => {
      const { history } = await this.getRoot(rootKey)
      if (history.team?.status !== 'active') return
      let hasOpenTasks = false
      const interruptedTasks: Array<{ taskId: string; memberId?: string; title: string }> = []
      for (const { status, taskId, memberId, title } of history.tasks.values()) {
        if (recovering && status === 'interrupted') interruptedTasks.push({ taskId, memberId, title })
        if (['pending', 'queued', 'running', 'waiting', 'in_review'].includes(status)) {
          hasOpenTasks = true
          if (!recovering) break
        }
      }
      const members = recovering
        ? [...history.members.values()]
            .filter((member) => member.role === 'member')
            .map(({ memberId, name, status }) => ({ memberId, name, status }))
        : []
      return { root: { ...history.team.root }, hasOpenTasks, interruptedTasks, members }
    })
  }

  async readEvents(
    rootKey: string,
    options: { afterSeq?: number; limit?: number } = {},
  ): Promise<SwarmEventPage | undefined> {
    return this.serial(rootKey, async () => {
      const { history, events } = await this.getRoot(rootKey)
      if (!history.team) return undefined
      const { afterSeq = 0, limit = 200 } = options
      assertSwarmSequence(afterSeq)
      assertSwarmSequence(limit, 1)
      const end = afterSeq + Math.min(limit, 1000)
      return {
        teamId: history.team.teamId,
        events: structuredClone(events.slice(afterSeq, end)),
        latestSeq: history.latestSeq,
        hasMore: end < history.latestSeq,
      }
    })
  }

  async readDispatches(rootKey: string): Promise<SwarmDispatch[]> {
    return this.serial(rootKey, async () => structuredClone([...(await this.getRoot(rootKey)).dispatches.values()]))
  }

  async transact<T>(
    rootKey: string,
    options: TransactionOptions,
    operation: (transaction: SwarmLedgerTransaction) => T,
  ): Promise<T> {
    return this.serial(rootKey, async () => {
      const root = await this.getRoot(rootKey)
      const { idempotencyKey, actor = 'host' } = options
      if (idempotencyKey !== undefined && (typeof idempotencyKey !== 'string' || !idempotencyKey.trim())) {
        throw new Error('Swarm 幂等记录需要有效的请求标识')
      }
      const key = idempotencyKey === undefined ? undefined : requestKey(actor, idempotencyKey)
      const requestFingerprint = key === undefined ? undefined : fingerprint(options.fingerprint)
      const previous = key === undefined ? undefined : root.receipts.get(key)
      if (previous) {
        if (previous.fingerprint !== requestFingerprint) throw new Error('Swarm 幂等键已用于另一项请求')
        return structuredClone(previous.result) as T
      }

      const draft = new Draft(root)
      let result: T
      try {
        const value = operation(draft)
        if (value && typeof (value as { then?: unknown }).then === 'function') {
          throw new TypeError('Swarm 事务回调必须同步完成')
        }
        result = jsonValue(value)
      } finally {
        draft.close()
      }
      const changes = draft.changes
      if (key !== undefined && requestFingerprint !== undefined) {
        changes.receipt = { key, fingerprint: requestFingerprint, result }
      }
      if (!changes.events.length && !changes.dispatches.length && !changes.receipt) return result

      if (root.temporary || (options.temporary && root.position.committedBytes === 0)) {
        ;(root.temporary ??= []).push(changes)
      } else {
        try {
          root.position = await this.store.append(rootKey, root.position, [changes])
        } catch (cause) {
          // Reload and sync any surviving frame before acknowledging a retry.
          this.roots.delete(rootKey)
          this.uncertainWrites.add(rootKey)
          throw cause
        }
      }
      root.history = draft.history
      root.dispatches = draft.dispatchIndex
      for (const event of changes.events) root.events.push(event)
      if (changes.receipt) root.receipts.set(changes.receipt.key, changes.receipt)
      this.roots.set(rootKey, root)
      if (changes.events.length) {
        for (const listener of this.listeners) {
          void Promise.resolve()
            .then(() => listener(rootKey, structuredClone(changes.events)))
            .catch(() => {})
        }
      }
      return structuredClone(result)
    })
  }

  async promote(rootKey: string): Promise<void> {
    return this.serial(rootKey, async () => {
      const root = await this.getRoot(rootKey)
      if (!root.temporary) return
      const { position, transactions } = await this.store.load(rootKey)
      // A retry can find a complete prefix from an earlier promotion whose acknowledgement failed.
      if (fingerprint(transactions) !== fingerprint(root.temporary.slice(0, transactions.length))) {
        throw new Error('Swarm 临时团队与持久日志不一致')
      }
      const remaining = root.temporary.slice(transactions.length)
      if (remaining.length) {
        root.position = await this.store.append(rootKey, position, remaining)
      } else {
        await this.store.sync(rootKey)
        root.position = position
      }
      root.temporary = undefined
    })
  }

  async remove(rootKey: string): Promise<void> {
    return this.serial(rootKey, async () => {
      try {
        await this.store.remove(rootKey)
      } catch (cause) {
        if (!this.roots.get(rootKey)?.temporary) this.roots.delete(rootKey)
        throw cause
      }
      this.roots.delete(rootKey)
      this.uncertainWrites.delete(rootKey)
    })
  }

  subscribe(listener: (rootKey: string, events: readonly SwarmEvent[]) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
