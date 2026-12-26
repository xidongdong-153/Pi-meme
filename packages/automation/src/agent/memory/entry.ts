import { createHash } from 'node:crypto'
import type { ContextWithSystemEvent, ExtensionContext, InlineExtension } from '@earendil-works/pi-coding-agent'
import {
  memoryAdmissionErrors,
  memoryAdmissionHook,
  memoryExtensionName,
  type MemoryRuntimeBridge,
  type MemorySnapshot,
  type MemorySnapshotEntry,
} from '@pi-meme/contracts/memory'

type Context = { requestMemory: MemoryRuntimeBridge }
type Admission = { epoch: number; entries: MemorySnapshotEntry[]; hasMemory: boolean }
type LockedSnapshot = { anchor: string; admission: Admission; body?: string }
const maxAdmissionHistory = 64
const memoryBlockPrefix = '<app_memory>\n'
const memoryBlockSuffix = '\n</app_memory>'

function snapshotEntry(value: unknown): value is MemorySnapshotEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const item = value as Partial<MemorySnapshotEntry>
  return (
    typeof item.id === 'string' &&
    item.id.length > 0 &&
    typeof item.revision === 'number' &&
    Number.isSafeInteger(item.revision) &&
    item.revision >= 1
  )
}

function snapshot(value: unknown): value is MemorySnapshot {
  if (!value || typeof value !== 'object') return false
  const item = value as Partial<MemorySnapshot>
  return (
    typeof item.enabled === 'boolean' &&
    Number.isSafeInteger(item.epoch) &&
    Number(item.epoch) >= 0 &&
    typeof item.content === 'string' &&
    Buffer.byteLength(item.content) <= 8192 &&
    Array.isArray(item.entries) &&
    item.entries.every(snapshotEntry)
  )
}

function windowAnchor(messages: ContextWithSystemEvent['messages'], ctx: ExtensionContext): string {
  const sessionId = ctx.sessionManager.getSessionId()
  const summaryIndex = messages.findLastIndex((message) => message.role === 'compactionSummary')
  if (summaryIndex < 0) return `${sessionId}:`
  const branch = typeof ctx.sessionManager.getBranch === 'function' ? ctx.sessionManager.getBranch() : []
  const compaction = branch.findLast((entry) => entry.type === 'compaction')
  if (compaction?.id) return `${sessionId}:${compaction.id}`
  const summary = messages[summaryIndex]!
  return `${sessionId}:summary:${createHash('sha256').update(JSON.stringify(summary)).digest('hex')}`
}

function bodyKey(sessionId: string, body: string): string {
  return createHash('sha256')
    .update(JSON.stringify([sessionId, body]))
    .digest('hex')
}

function requestSignal(signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(5000)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

/** Request-only context; neither the transcript nor the SDK session manager is mutated. */
export function create({ requestMemory }: Context): InlineExtension[] {
  const admit = async (admission: Admission, signal: AbortSignal) => {
    const result = await requestMemory({ kind: 'admit', ...admission }, signal)
    if (!('allowed' in result) || typeof result.allowed !== 'boolean') throw new Error('记忆准入结果无效')
    return result.allowed
  }
  return [
    {
      name: memoryExtensionName,
      factory: (pi) => {
        // Lock one compact snapshot per session/compaction window and track admission by body hash.
        const admissions = new Map<string, Admission>()
        let current: Admission | undefined
        let locked: LockedSnapshot | undefined
        const reset = () => {
          admissions.clear()
          current = undefined
          locked = undefined
        }
        pi.on('session_start', reset)
        pi.on('session_compact', reset)
        pi.on('cache_warming_decision', async (event, ctx) => {
          // Warming replays the previous context without rebuilding its memory block.
          if (event.action !== 'warm' || !locked?.admission.hasMemory) return
          try {
            if (await admit(locked.admission, requestSignal(ctx.signal))) return
          } catch {
            // An optional replay must not proceed when we cannot validate its snapshot.
          }
          return { action: 'stop' as const }
        })
        pi.on('context_with_system', async (event, ctx) => {
          const messages = event.messages.filter(
            (message) => message.role !== 'custom' || message.customType !== memoryExtensionName,
          )
          current = undefined
          try {
            const anchor = windowAnchor(messages, ctx)
            // Refresh stale memory while the context can still be rebuilt, before provider serialization.
            if (locked?.anchor === anchor && locked.admission.hasMemory) {
              if (!(await admit(locked.admission, requestSignal(ctx.signal)))) reset()
            }
            if (!locked || locked.anchor !== anchor) {
              const value = await requestMemory({ kind: 'snapshot' }, requestSignal(ctx.signal))
              if (!snapshot(value)) throw new Error('记忆快照格式无效')
              const hasMemory = value.enabled && Boolean(value.content.trim()) && value.entries.length > 0
              const admission: Admission = {
                epoch: value.epoch,
                entries: hasMemory ? value.entries : [],
                hasMemory,
              }
              locked = hasMemory
                ? { anchor, admission, body: `${memoryBlockPrefix}${value.content}${memoryBlockSuffix}` }
                : { anchor, admission }
              if (!hasMemory) admissions.clear()
            }
            current = locked.admission
            if (!locked.admission.hasMemory || !locked.body) return { messages }
            const key = bodyKey(ctx.sessionManager.getSessionId(), locked.body)
            admissions.delete(key)
            admissions.set(key, locked.admission)
            if (admissions.size > maxAdmissionHistory) admissions.delete(admissions.keys().next().value!)
            const summaryIndex = messages.findLastIndex((message) => message.role === 'compactionSummary')
            const memoryIndex =
              summaryIndex >= 0 ? summaryIndex + 1 : messages.findIndex((message) => message.role !== 'system')
            messages.splice(memoryIndex < 0 ? messages.length : memoryIndex, 0, {
              role: 'custom',
              customType: memoryExtensionName,
              display: false,
              content: locked.body,
              details: { epoch: locked.admission.epoch, entries: locked.admission.entries },
              timestamp: 0,
            })
          } catch {
            // SDK catches handler failures and continues; returning the clean baseline is essential.
            reset()
          }
          return { messages }
        })
        pi.on(memoryAdmissionHook.event, async (event, ctx) => {
          try {
            const sessionId = ctx.sessionManager.getSessionId()
            const keys = new Set<string>()
            // Inspect actual text blocks wrapped in <app_memory>, not prose mentions.
            // Serialization still rejects cyclic payloads.
            JSON.stringify(event.payload, (_key, value: unknown) => {
              if (
                typeof value === 'string' &&
                value.startsWith(memoryBlockPrefix) &&
                value.endsWith(memoryBlockSuffix)
              ) {
                keys.add(bodyKey(sessionId, value))
              }
              return value
            })
            const checks: Admission[] = []
            if (keys.size) {
              for (const key of keys) {
                const admission = admissions.get(key)
                if (!admission) {
                  reset()
                  throw new Error(memoryAdmissionErrors.invalid.code)
                }
                checks.push(admission)
              }
            } else if (current) {
              // This provider payload contains no injected memory, including summary calls.
              checks.push({ epoch: current.epoch, entries: [], hasMemory: false })
            }
            for (const admission of checks) {
              const runSignal = ctx.signal
              const admissionSignal = requestSignal(runSignal)
              try {
                // Recheck the actual payload even if the snapshot was valid during context assembly.
                if (await admit(admission, admissionSignal)) continue
              } catch (cause) {
                if (runSignal?.aborted && admissionSignal.reason === runSignal.reason) return
                reset()
                throw cause
              }
              reset()
              throw new Error(memoryAdmissionErrors.changed.code)
            }
          } catch (cause) {
            // Throw alone would be swallowed by ExtensionRunner, allowing a stale payload through.
            ctx.abort()
            throw cause
          }
        })
      },
    },
  ]
}
