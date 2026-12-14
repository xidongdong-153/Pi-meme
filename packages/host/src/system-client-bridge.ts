import { setTimeout, clearTimeout } from 'node:timers'
import {
  browserAgentOperations,
  browserOperationsWithWait,
  browserWriteOperations,
} from '@pi-meme/contracts/browser-agent'
import { computerOperations } from '@pi-meme/contracts/computer-use'
import { randomUUID } from 'node:crypto'
import type { SessionRef } from '@pi-meme/contracts/app-host'
import type {
  SystemClientIdentity,
  SystemClientRegistration,
  SystemClientReply,
  SystemClientRequest,
} from '@pi-meme/contracts/system-tools'
import { clientReadDefinitions } from '@pi-meme/contracts/system-client-reads'
import { visualizationClientOperationDefinitions } from '@pi-meme/contracts/visualize'
import {
  readRecord,
  SystemReadError,
  type ReadErrorCode,
  type SystemReadErrorDetails,
} from '@pi-meme/contracts/system-read'

const readErrorCodes = new Set<ReadErrorCode>([
  'invalid-input',
  'not-found',
  'not-supported',
  'not-loaded',
  'disabled',
  'disconnected',
  'permission-denied',
  'stale-cursor',
  'cancelled',
  'timeout',
  'internal-error',
])

const viewportMeasurementKeys = ['x', 'y', 'scrollX', 'scrollY', 'width', 'height', 'scale']
const blockingElementKeys = ['tag', 'elementId', 'role', 'name', 'selector', 'position']

function isViewportMeasurement(value: unknown) {
  const fields = readRecord(value, viewportMeasurementKeys, '视口测量')
  return viewportMeasurementKeys.every((key) => Number.isFinite(fields[key]))
}

const allowed = new Set([
  ...browserAgentOperations.map((op) => op.name),
  ...computerOperations.map((op) => op.name),
  ...clientReadDefinitions.map((definition) => definition.name),
  ...visualizationClientOperationDefinitions.map((definition) => definition.name),
  'appearance.get',
  'appearance.save',
  'browser.list',
  'browser.screenshot',
  'browser.open',
  'browser.navigate',
  'browser.close',
])
function validIdentity(value: unknown): value is SystemClientIdentity {
  if (!value || typeof value !== 'object') return false
  const identity = value as SystemClientIdentity
  return (
    [identity.connectionId, identity.registrationId].every(
      (id) => typeof id === 'string' && /^[a-zA-Z0-9-]{1,128}$/.test(id),
    ) &&
    Number.isSafeInteger(identity.documentGeneration) &&
    identity.documentGeneration >= 1
  )
}
function same(a: SystemClientIdentity, b: SystemClientIdentity) {
  return (
    a.connectionId === b.connectionId &&
    a.registrationId === b.registrationId &&
    a.documentGeneration === b.documentGeneration
  )
}
type ClientExecution = {
  sessionKey: string
  runId: string
  executionId: string
  agentName: string
}

type ClientRun = {
  runId: string
  executionId: string
  clientId: string
  identity: SystemClientIdentity
  session: SessionRef
  notifications: Set<'computer.end' | 'browser.end'>
}

export class SystemClientBridge {
  private readonly clients = new Map<string, SystemClientRegistration>()
  private readonly runs = new Map<string, ClientRun>()
  private readonly pending = new Map<
    string,
    {
      clientId: string
      identity: SystemClientIdentity
      executionId?: string
      finish: (
        result?: unknown,
        error?: string,
        errorCode?: ReadErrorCode,
        errorDetails?: SystemReadErrorDetails,
      ) => void
    }
  >()
  constructor(private readonly publish: (clientId: string, request: SystemClientRequest) => boolean) {}
  identity(clientId: string | undefined): SystemClientIdentity | undefined {
    const client = clientId ? this.clients.get(clientId) : undefined
    return client
      ? {
          connectionId: client.connectionId,
          registrationId: client.registrationId,
          documentGeneration: client.documentGeneration,
        }
      : undefined
  }
  matches(clientId: string | undefined, identity: SystemClientIdentity | undefined) {
    const current = this.identity(clientId)
    return Boolean(current && identity && same(current, identity))
  }
  register(clientId: string, value: unknown) {
    if (!validIdentity(value)) throw new Error('客户端注册身份无效')
    const registration = value as SystemClientRegistration
    if (
      !Array.isArray(registration.operations) ||
      registration.operations.length > allowed.size ||
      registration.operations.some((name) => typeof name !== 'string' || !allowed.has(name))
    )
      throw new Error('客户端能力目录无效')
    const proof = registration.reconnect
    if (
      proof !== undefined &&
      (!proof ||
        typeof proof.key !== 'string' ||
        !/^[a-f0-9-]{36}$/.test(proof.key) ||
        !Number.isSafeInteger(proof.sequence) ||
        proof.sequence < 1)
    )
      throw new Error('客户端重连凭据无效')
    const previous = this.clients.get(clientId)
    const replacing = previous && previous.connectionId !== registration.connectionId
    if (
      previous &&
      (replacing || previous.reconnect) &&
      (!previous.reconnect ||
        !proof ||
        proof.key !== previous.reconnect.key ||
        registration.documentGeneration !== previous.documentGeneration ||
        (replacing ? proof.sequence <= previous.reconnect.sequence : proof.sequence !== previous.reconnect.sequence))
    )
      throw new Error('此客户端已有其他连接注册，不能接管其操作')
    if (previous && !same(previous, registration)) this.disconnect(clientId, previous.connectionId)
    this.clients.set(clientId, { ...registration, operations: [...new Set(registration.operations)] })
    return replacing ? previous.connectionId : undefined
  }
  unregister(clientId: string, identity: unknown) {
    if (!validIdentity(identity)) throw new Error('客户端注销身份无效')
    if (this.matches(clientId, identity)) this.disconnect(clientId, identity.connectionId)
  }
  supports(clientId: string | undefined, operation: string) {
    const operations = clientId ? this.clients.get(clientId)?.operations : undefined
    // 旧版客户端不能按执行身份释放网页，也无法保证人工接管期间停止输入。
    return Boolean(
      operations?.includes(operation) &&
      (!browserWriteOperations.has(operation) || operations.includes('browser.taskStatus')),
    )
  }
  reply(clientId: string, reply: SystemClientReply) {
    if (!validIdentity(reply) || typeof reply.id !== 'string') throw new Error('客户端结果参数无效')
    const pending = this.pending.get(reply.id)
    if (!pending) return
    if (pending.clientId !== clientId || !same(pending.identity, reply) || !this.matches(clientId, reply))
      throw new Error('客户端结果来源或注册代次不匹配')
    if (reply.error !== undefined && typeof reply.error !== 'string') throw new Error('客户端错误结果无效')
    const code = (reply as SystemClientReply & { errorCode?: unknown }).errorCode
    if (code !== undefined && (typeof code !== 'string' || !readErrorCodes.has(code as ReadErrorCode)))
      throw new Error('客户端读取错误码无效')
    if (reply.errorDetails !== undefined) {
      const details = readRecord(
        reply.errorDetails,
        ['nativeCode', 'phase', 'reason', 'delivery', 'retry', 'recovery', 'elapsedMs', 'viewportChange', 'blocker'],
        '客户端错误详情',
      )
      const { elapsedMs, viewportChange, blocker, ...text } = details
      const measured = readRecord(viewportChange, ['before', 'after'], '视口变化')
      const { positionedAncestor, ...blockedBy } = readRecord(
        blocker,
        [...blockingElementKeys, 'positionedAncestor', 'overlayId'],
        '遮挡元素',
      )
      const ancestor = readRecord(positionedAncestor, blockingElementKeys, '固定或粘性祖先')
      if (
        !code ||
        !reply.error ||
        Object.values(text).some((value) => typeof value !== 'string' || value.length > 500) ||
        (elapsedMs !== undefined && (!Number.isSafeInteger(elapsedMs) || Number(elapsedMs) < 0)) ||
        (blocker !== undefined &&
          (!blockedBy.tag ||
            (positionedAncestor !== undefined &&
              (!ancestor.tag || (ancestor.position !== 'fixed' && ancestor.position !== 'sticky'))) ||
            [...Object.values(blockedBy), ...Object.values(ancestor)].some(
              (value) => typeof value !== 'string' || value.length > 300,
            ))) ||
        (viewportChange !== undefined &&
          (!isViewportMeasurement(measured.before) || !isViewportMeasurement(measured.after)))
      )
        throw new Error('客户端错误详情无效')
    }
    pending.finish(reply.result, reply.error, code as ReadErrorCode | undefined, reply.errorDetails)
  }
  get hasRuns() {
    return this.runs.size > 0
  }
  endRun(sessionKey: string, runId?: string, preserveTabs = true) {
    const run = this.runs.get(sessionKey)
    if (!run || (runId && run.runId !== runId)) return
    this.runs.delete(sessionKey)
    const { clientId, identity, session, executionId } = run
    for (const pending of this.pending.values()) {
      if (pending.executionId === executionId && pending.clientId === clientId && same(pending.identity, identity))
        pending.finish(undefined, '本轮客户端操作已结束', 'cancelled')
    }
    if (!this.matches(clientId, identity)) return
    for (const operation of run.notifications)
      this.publish(clientId, {
        ...identity,
        id: randomUUID(),
        operation,
        args: [],
        session,
        executionId,
        ...(operation === 'browser.end' ? { preserveTabs } : {}),
        deadline: Date.now() + 30_000,
      })
  }
  isPending(clientId: string, id: string, identity: SystemClientIdentity) {
    const pending = this.pending.get(id)
    return Boolean(
      pending && pending.clientId === clientId && same(pending.identity, identity) && this.matches(clientId, identity),
    )
  }
  request(
    clientId: string | undefined,
    session: SessionRef,
    operation: string,
    args: unknown[],
    signal: AbortSignal,
    execution?: ClientExecution,
  ) {
    signal.throwIfAborted()
    const identity = this.identity(clientId)
    if (!clientId || !identity) throw new SystemReadError('disconnected', '发起客户端未连接')
    if (!this.supports(clientId, operation)) throw new SystemReadError('not-supported', '发起客户端不支持此操作')
    const computer = operation.startsWith('computer.')
    const browser = operation.startsWith('browser.')
    const executionId = execution?.executionId
    if (execution && (computer || (browser && this.supports(clientId, 'browser.taskStatus')))) {
      const { sessionKey, runId, executionId } = execution
      let run = this.runs.get(sessionKey)
      if (run?.executionId !== executionId) {
        this.endRun(sessionKey)
        run = { clientId, identity, session, runId, executionId, notifications: new Set() }
        this.runs.set(sessionKey, run)
      }
      run.notifications.add(computer ? 'computer.end' : 'browser.end')
    }
    const timeout = computer
      ? 90_000
      : operation === 'browser.handOff'
        ? 15 * 60_000
        : browserOperationsWithWait.has(operation)
          ? 60_000
          : 30_000
    const id = randomUUID()
    return new Promise<unknown>((resolve, reject) => {
      let settled = false
      let timer: ReturnType<typeof setTimeout>
      const finish = (
        result?: unknown,
        error?: string,
        errorCode?: ReadErrorCode,
        errorDetails?: SystemReadErrorDetails,
      ) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        this.pending.delete(id)
        if (browser && execution && (signal.aborted || (operation === 'browser.handOff' && errorCode === 'timeout')))
          this.endRun(execution.sessionKey, execution.runId)
        if (error) reject(errorCode ? new SystemReadError(errorCode, error, errorDetails) : new Error(error))
        else resolve(result)
      }
      function abort() {
        finish(undefined, '客户端操作已取消；已发送的操作可能已经执行，请先查询状态', 'cancelled')
      }
      timer = setTimeout(
        finish,
        timeout,
        undefined,
        '客户端操作超时，结果不确定；请先查询状态，不要直接重试写操作',
        'timeout',
      )
      this.pending.set(id, { clientId, identity, executionId, finish })
      signal.addEventListener('abort', abort, { once: true })
      if (
        !this.publish(clientId, {
          id,
          operation,
          args,
          session,
          ...identity,
          executionId,
          ...(browser && execution ? { agentName: execution.agentName } : {}),
          deadline: Date.now() + timeout,
        })
      )
        finish(undefined, '发起客户端已离线', 'disconnected')
    })
  }
  disconnect(clientId: string, connectionId?: string) {
    const client = this.clients.get(clientId)
    if (client && (!connectionId || client.connectionId === connectionId)) this.clients.delete(clientId)
    for (const [key, run] of this.runs)
      if (run.clientId === clientId && (!connectionId || run.identity.connectionId === connectionId))
        this.runs.delete(key)
    for (const pending of this.pending.values())
      if (pending.clientId === clientId && (!connectionId || pending.identity.connectionId === connectionId))
        pending.finish(undefined, '客户端断线或注册已失效，操作结果不确定', 'disconnected')
  }
}
