import type { SessionEntry, SessionProjection } from '@earendil-works/pi-coding-agent'
import {
  modelServiceTier,
  updateModelServiceTier,
  type ModelServiceTiers,
  type PiMessage,
  type PiModel,
} from '@pi-meme/contracts/pi'
import { isMcpSelection, type McpSelection } from '@pi-meme/contracts/mcp'
import { minimalModeEntry } from '@pi-meme/contracts/sessions'
import { readServiceTierEntry } from '../session-service-tier'
import { createHash } from 'node:crypto'
import { projectMessageSources } from './ui-source'
import { loadPiSdk, type PiSdk } from './load'
import { withModelRetryFailures } from './model-retry-history'

export const promptRequestEntry = 'pi-meme.prompt-request'

export function readPromptRequest(entry: SessionEntry) {
  if (entry.type !== 'custom' || entry.customType !== promptRequestEntry) return
  const data = entry.data as { entryId?: unknown; requestId?: unknown; mcp?: unknown } | undefined
  if (typeof data?.entryId !== 'string') return
  const requestId = typeof data.requestId === 'string' ? data.requestId : undefined
  const mcp = Array.isArray(data.mcp) && data.mcp.every(isMcpSelection) ? data.mcp : undefined
  if (requestId || mcp?.length) return { entryId: data.entryId, requestId, mcp }
}

const revisions = new WeakMap<SessionEntry, { original: string; edited: Map<string, string> }>()
function contentHash(message: object) {
  const content = 'content' in message ? message.content : undefined
  const details = 'details' in message ? message.details : undefined
  return createHash('sha256')
    .update(JSON.stringify([content ?? [], details ?? null]))
    .digest('hex')
}

/** 未编辑条目不扫描正文；真正改写时才计算并缓存有效内容的 ETag。 */
export function stableMessageRevision(entry: SessionEntry, message: PiMessage, editId?: string): string {
  if (!editId) return entry.id
  let cached = revisions.get(entry)
  if (!cached) {
    const original =
      entry.type === 'custom_message'
        ? { content: entry.content, details: entry.details }
        : entry.type === 'message'
          ? entry.message
          : {}
    cached = { original: contentHash(original), edited: new Map() }
    revisions.set(entry, cached)
  }
  const previous = cached.edited.get(editId)
  if (previous) return previous
  const hash = contentHash(message)
  const revision = hash === cached.original ? entry.id : `${entry.id}:${hash}`
  cached.edited.set(editId, revision)
  while (cached.edited.size > 4) cached.edited.delete(cached.edited.keys().next().value!)
  return revision
}

/** 界面历史沿完整分支展示；压缩只缩短模型上下文，不删除此前的对话。 */
export function projectConversationEntries(
  entries: readonly SessionEntry[],
  sdk: Pick<PiSdk, 'sessionEntryToContextMessages'>,
  leafId?: string | null,
): Pick<SessionProjection, 'entries'> {
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  const branch: SessionEntry[] = []
  const seen = new Set<string>()
  let current = leafId === null ? undefined : ((leafId ? byId.get(leafId) : undefined) ?? entries.at(-1))
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    branch.push(current)
    current = current.parentId ? byId.get(current.parentId) : undefined
  }
  branch.reverse()
  const edits = new Map<string, Extract<SessionEntry, { type: 'context_edit' }>>()
  for (const entry of branch) if (entry.type === 'context_edit') edits.set(entry.targetId, entry)
  return {
    entries: branch.map((sourceEntry) => {
      const replacement = edits.get(sourceEntry.id)?.replacement
      const messages = replacement === null ? [] : sdk.sessionEntryToContextMessages(sourceEntry)
      return {
        sourceEntry,
        // 与 SDK projectContextEntry 一致：仅替换正文，保留原角色、工具来源和其他元数据。
        messages: replacement
          ? messages.map((message) => {
              if (!['user', 'assistant', 'toolResult', 'custom'].includes(message.role)) return message
              const content =
                (message.role === 'assistant' || message.role === 'toolResult') &&
                typeof replacement.content === 'string'
                  ? [{ type: 'text' as const, text: replacement.content }]
                  : replacement.content
              return { ...message, content } as typeof message
            })
          : messages,
      }
    }),
  }
}

/** 使用原生投影的来源条目，不以时间戳或展示顺序猜测消息身份。 */
export function projectStableMessageMetadata(
  entries: readonly SessionEntry[],
  projection: Pick<SessionProjection, 'entries'>,
  leafId: string | null = entries.at(-1)?.id ?? null,
  initialModel?: Pick<PiModel, 'provider' | 'id'>,
): PiMessage[] {
  const edits = new Map<string, string>()
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  let cursor = leafId ? byId.get(leafId) : undefined
  let minimal = false
  const seen = new Set<string>()
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id)
    if (cursor.type === 'custom' && cursor.customType === minimalModeEntry) minimal = true
    if (cursor.type === 'context_edit' && !edits.has(cursor.targetId)) edits.set(cursor.targetId, cursor.id)
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined
  }
  // Resolve the original user input on its native branch, including model switches and explicit resets.
  const speeds = new Map<string, NonNullable<PiMessage['sourceEntry']>['speed']>()
  const promptRequests = new Map<string, { requestId?: string; mcp?: McpSelection[] }>()
  let model = initialModel
  let selections: ModelServiceTiers | undefined
  const branch = [...seen].reverse().map((id) => byId.get(id)!)
  for (const entry of branch) {
    const id = entry.id
    if (entry.type === 'model_change') model = { provider: entry.provider, id: entry.modelId }
    else if (entry.type === 'custom') {
      const receipt = readPromptRequest(entry)
      if (receipt) promptRequests.set(receipt.entryId, receipt)
      const data = readServiceTierEntry(entry)
      if (data) selections = updateModelServiceTier(data, data.tier, selections)
    } else if (model && entry.type === 'message' && entry.message.role === 'user')
      speeds.set(id, { ...model, tier: modelServiceTier(model, selections) })
  }
  const messages: PiMessage[] = projection.entries.flatMap(({ sourceEntry, messages }) => {
    const stable =
      sourceEntry.type === 'custom_message' ||
      (sourceEntry.type === 'message' && ['user', 'assistant', 'toolResult'].includes(sourceEntry.message.role))
    const receipt = promptRequests.get(sourceEntry.id)
    return messages.map((message) =>
      stable
        ? {
            ...message,
            ...(message.role === 'user' && minimal ? { mcp: receipt?.mcp ?? [] } : {}),
            sourceEntry: {
              id: sourceEntry.id,
              type: sourceEntry.type as 'message' | 'custom_message',
              ...(speeds.has(sourceEntry.id) ? { speed: speeds.get(sourceEntry.id) } : {}),
              ...(receipt?.requestId ? { promptRequestId: receipt.requestId } : {}),
              revision: stableMessageRevision(sourceEntry, message, edits.get(sourceEntry.id)),
            },
          }
        : message,
    )
  })
  return withModelRetryFailures(projectMessageSources(entries, messages, leafId), branch)
}

export async function projectStableMessages(
  entries: SessionEntry[],
  leafId: string | null = entries.at(-1)?.id ?? null,
): Promise<PiMessage[]> {
  const sdk = await loadPiSdk()
  return projectStableMessageMetadata(entries, projectConversationEntries(entries, sdk, leafId), leafId)
}
