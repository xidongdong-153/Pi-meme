import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile, readdir, rename, rm } from 'node:fs/promises'
import path from 'node:path'
import type {
  AgentMailboxMessage,
  AgentRunRef,
  AgentSummary,
  CollaborationResults,
  PendingInteraction,
} from '@pi-meme/contracts/collaboration'
import { isPlanDocument, type PlanDocument, type PlanState, type TaskMode } from '@pi-meme/contracts/plan'

export type PersistedAgentRecord = {
  summary: AgentSummary
  sourceEntryId?: string
  importedAgentId?: string
  delegation?: AgentRunRef[]
  mailbox: AgentMailboxMessage[]
  consumed: string[]
  queued: Array<{
    message: string
    rootTaskId: string
    epoch: number
    policy: Pick<AgentSummary, 'mode' | 'accessMode' | 'model' | 'thinkingLevel'>
    runId: string
    delegation?: AgentRunRef[]
  }>
  interactions: PendingInteraction[]
  sequence: number
  settled?: boolean
  completion?: { report: string }
  feedbackSent?: boolean
  nextMode?: TaskMode
  replies?: Array<{ id: string; result: CollaborationResults[keyof CollaborationResults] }>
}

export type CollaborationRootPartition = {
  version: 1 | 2
  rootAgentId: string
  rootSessionKey: string
  records: PersistedAgentRecord[]
  updatedAt: string
}

export type CollaborationPlansIndex = {
  version: 1 | 2
  plans: PlanDocument[]
  states?: PlanState[]
}

const safeIdPattern = /^[\w-]+$/

export function assertSafeId(id: string, name = 'ID'): void {
  if (!id || typeof id !== 'string' || !safeIdPattern.test(id)) {
    throw new TypeError(`非法安全 ${name}：${id}`)
  }
}

async function atomicWrite(file: string, content: string) {
  await mkdir(path.dirname(file), { recursive: true })
  const temporary = `${file}.${randomUUID()}.tmp`
  try {
    const handle = await open(temporary, 'wx', 0o600)
    try {
      await handle.writeFile(content)
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(temporary, file)
    if (process.platform !== 'win32') {
      const parent = await open(path.dirname(file), 'r')
      try {
        await parent.sync()
      } finally {
        await parent.close()
      }
    }
  } finally {
    await rm(temporary, { force: true })
  }
}

export function validateCollaborationPlansIndex(data: unknown): asserts data is CollaborationPlansIndex {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('协作计划索引必须是对象')
  const index = data as Partial<CollaborationPlansIndex>
  if (
    ![1, 2].includes(index.version ?? 0) ||
    !Array.isArray(index.plans) ||
    (index.version === 2 && !Array.isArray(index.states))
  ) {
    throw new Error('协作计划索引损坏或版本不受支持')
  }
}

export function validateCollaborationRootPartition(
  data: unknown,
  expectedRootId?: string,
): asserts data is CollaborationRootPartition {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('协作根分片必须是对象')
  const partition = data as Partial<CollaborationRootPartition>
  if (
    ![1, 2].includes(partition.version ?? 0) ||
    typeof partition.rootAgentId !== 'string' ||
    !Array.isArray(partition.records)
  ) {
    throw new Error('协作根分片损坏或版本不支持')
  }
  if (expectedRootId !== undefined && partition.rootAgentId !== expectedRootId) {
    throw new Error(`协作根分片 ID 不一致：期望为 ${expectedRootId}，记录内部为 ${partition.rootAgentId}`)
  }
}

/** 索引或根分片结构损坏时中止加载，避免后续保存用空状态覆盖原数据。 */
export async function loadCollaborationPartitions(
  rootsDirectory: string,
  plansFile: string,
): Promise<{ roots: Map<string, CollaborationRootPartition>; plans: PlanDocument[]; states: PlanState[] }> {
  const roots = new Map<string, CollaborationRootPartition>()
  let plans: PlanDocument[] = []
  let states: PlanState[] = []

  try {
    const plansContent = await readFile(plansFile, 'utf8')
    const parsed = JSON.parse(plansContent) as unknown
    validateCollaborationPlansIndex(parsed)
    plans = parsed.plans.filter(isPlanDocument)
    states = (parsed.states ?? []).filter(
      (state) =>
        state &&
        typeof state.sessionId === 'string' &&
        /^[\w-]+$/.test(state.sessionId) &&
        Number.isSafeInteger(state.revision) &&
        state.revision >= 0 &&
        (!state.document || (isPlanDocument(state.document) && state.document.sessionId === state.sessionId)) &&
        (!state.sourceEntryId || typeof state.sourceEntryId === 'string') &&
        (state.rootToolCallId === undefined || typeof state.rootToolCallId === 'string'),
    )
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause
  }

  try {
    const entries = await readdir(rootsDirectory, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      const baseName = entry.name.slice(0, -5)
      assertSafeId(baseName, '分片文件名')

      const filePath = path.join(rootsDirectory, entry.name)
      const content = await readFile(filePath, 'utf8')
      const partition = JSON.parse(content) as unknown
      validateCollaborationRootPartition(partition, baseName)
      roots.set(
        partition.rootAgentId,
        partition.version === 1
          ? {
              ...partition,
              version: 2,
              records: partition.records.map((record) => ({
                ...record,
                mailbox: record.mailbox.map((message) =>
                  message.toRunId ? message : { ...message, historyOnly: true },
                ),
              })),
            }
          : partition,
      )
    }
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause
  }

  return { roots, plans, states }
}

/** 单个根分片原子持久化（支持传入已冻结的 payload 字符串） */
export async function saveCollaborationRoot(
  rootsDirectory: string,
  rootAgentId: string,
  partitionOrPayload: CollaborationRootPartition | string,
): Promise<void> {
  assertSafeId(rootAgentId, 'rootAgentId')
  const file = path.join(rootsDirectory, `${rootAgentId}.json`)
  const content =
    typeof partitionOrPayload === 'string' ? partitionOrPayload : `${JSON.stringify(partitionOrPayload, null, 2)}\n`
  await atomicWrite(file, content)
}

export async function deleteCollaborationRoot(rootsDirectory: string, rootAgentId: string): Promise<void> {
  assertSafeId(rootAgentId, 'rootAgentId')
  const file = path.join(rootsDirectory, `${rootAgentId}.json`)
  await rm(file, { force: true })
}

export async function saveCollaborationPlans(
  plansFile: string,
  plans: PlanDocument[],
  states: PlanState[] = [],
): Promise<void> {
  const payload: CollaborationPlansIndex = {
    version: 2,
    plans,
    states,
  }
  await atomicWrite(plansFile, `${JSON.stringify(payload, null, 2)}\n`)
}
