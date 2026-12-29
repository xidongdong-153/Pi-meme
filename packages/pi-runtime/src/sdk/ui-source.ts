import type { AgentSession, SessionEntry } from '@earendil-works/pi-coding-agent'
import type { PiEvent, PiMessage, PiNestedInteraction, PiUiSource, ToolPermissionTrace } from '@pi-meme/contracts/pi'
import { piPermissionTraceEntryType } from '@pi-meme/contracts/permission-approval'
import { nestedInteractionEntry, readNestedInteractionEntry } from '../extensions/nested-interactions'
import type { CapabilityOwnershipTracker } from './capability-unit'

export const uiSourceEntry = 'pi-meme.ui-source'

export function eventUiSource(event: PiEvent, tracker?: CapabilityOwnershipTracker): PiUiSource | undefined {
  if (!tracker) return undefined
  const toolName =
    'toolName' in event
      ? event.toolName
      : 'message' in event && event.message.role === 'toolResult'
        ? event.message.toolName
        : undefined
  if (toolName) {
    const owner = tracker.tools.get(toolName)
    return owner ? { ownerId: owner.ownerId, source: owner.source, toolName } : undefined
  }
  if (!('message' in event) || event.message.role !== 'custom') return undefined
  const customType = event.message.customType
  const owner = tracker.customMessages.get(customType)
  return owner
    ? {
        ownerId: owner.ownerId,
        source: owner.source,
        customType: customType.startsWith(`${owner.ownerId}:`)
          ? customType.slice(owner.ownerId.length + 1)
          : customType,
      }
    : undefined
}

function messageKey(message: PiMessage) {
  if (message.role === 'toolResult') return `tool:${message.toolCallId}`
  if (message.role === 'custom') return `custom:${message.customType}:${message.timestamp}`
  return undefined
}

export function projectMessageSources(
  entries: readonly SessionEntry[],
  messages: readonly PiMessage[],
  leafId = entries.at(-1)?.id ?? null,
): PiMessage[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  const branch: SessionEntry[] = []
  const seen = new Set<string>()
  let entry = leafId ? byId.get(leafId) : undefined
  while (entry && !seen.has(entry.id)) {
    seen.add(entry.id)
    branch.push(entry)
    entry = entry.parentId ? byId.get(entry.parentId) : undefined
  }
  const sources = new Map<string, PiUiSource>()
  const sourcesByEntry = new Map<string, PiUiSource>()
  const completions = new Map<number, number>()
  const nestedInteractions = new Map<string, Map<string, PiNestedInteraction>>()
  const permissionTraces = new Map<string, ToolPermissionTrace>()
  for (const entry of branch.reverse()) {
    if (entry.type === 'custom' && entry.customType === piPermissionTraceEntryType) {
      const data = entry.data as Partial<ToolPermissionTrace> | undefined
      if (
        data &&
        typeof data.toolCallId === 'string' &&
        typeof data.outcome === 'string' &&
        typeof data.sandboxed === 'boolean'
      ) {
        permissionTraces.set(data.toolCallId, data as ToolPermissionTrace)
      }
    }
    if (entry.type === 'custom' && entry.customType === nestedInteractionEntry) {
      const data = readNestedInteractionEntry(entry.data)
      if (data) {
        let interactions = nestedInteractions.get(data.rootToolCallId)
        if (!interactions) {
          interactions = new Map()
          nestedInteractions.set(data.rootToolCallId, interactions)
        }
        interactions.set(data.interaction.id, data.interaction)
      }
    }
    if (entry.type === 'message' && entry.message.role === 'assistant') {
      const completedAt = Date.parse(entry.timestamp)
      if (Number.isFinite(completedAt) && completedAt >= entry.message.timestamp)
        completions.set(entry.message.timestamp, completedAt)
    }
    if (entry.type !== 'custom' || entry.customType !== uiSourceEntry) continue
    const data = entry.data as { key?: unknown; entryId?: string; source?: Partial<PiUiSource> } | undefined
    if (typeof data?.key === 'string' && typeof data.source?.ownerId === 'string') {
      const normalized: PiUiSource = {
        ownerId: data.source.ownerId,
        ...(data.source.source ? { source: data.source.source } : {}),
        ...(data.source.toolName ? { toolName: data.source.toolName } : {}),
        ...(data.source.customType ? { customType: data.source.customType } : {}),
      }
      sources.set(data.key, normalized)
      if (data.entryId) sourcesByEntry.set(data.entryId, normalized)
      const original = data.entryId ? byId.get(data.entryId) : undefined
      if (original?.type === 'custom_message')
        sources.set(`custom:${original.customType}:${new Date(original.timestamp).getTime()}`, normalized)
    }
  }
  return messages.map((message) => {
    const key = messageKey(message)
    const source =
      (message.sourceEntry ? sourcesByEntry.get(message.sourceEntry.id) : undefined) ??
      (key ? sources.get(key) : undefined)
    const completedAt = message.role === 'assistant' ? completions.get(message.timestamp) : undefined
    const interactions = message.role === 'toolResult' ? nestedInteractions.get(message.toolCallId) : undefined
    const permissionTrace = message.role === 'toolResult' ? permissionTraces.get(message.toolCallId) : undefined
    return source || completedAt !== undefined || interactions?.size || permissionTrace
      ? {
          ...message,
          ...(source
            ? { source, ...(message.role === 'custom' && source.customType ? { customType: source.customType } : {}) }
            : {}),
          ...(completedAt !== undefined ? { completedAt } : {}),
          ...(interactions?.size ? { nestedInteractions: [...interactions.values()] } : {}),
          ...(permissionTrace ? { permissionTrace } : {}),
        }
      : message
  })
}

export function persistMessageSource(session: AgentSession, event: PiEvent, source: PiUiSource) {
  if (event.type !== 'message_end') return
  const key = messageKey(event.message)
  if (!key) return
  const original = session.sessionManager.getBranch().findLast((entry) => {
    if (event.message.role === 'toolResult')
      return (
        entry.type === 'message' &&
        entry.message.role === 'toolResult' &&
        entry.message.toolCallId === event.message.toolCallId
      )
    return (
      entry.type === 'custom_message' &&
      event.message.role === 'custom' &&
      entry.customType === event.message.customType
    )
  })
  session.sessionManager.appendCustomEntry(uiSourceEntry, { key, entryId: original?.id, source })
}
