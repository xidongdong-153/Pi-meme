import type { SessionEntry, SessionProjection } from '@earendil-works/pi-coding-agent'
import {
  modelServiceTier,
  piPluginMentionsEntryType,
  updateModelServiceTier,
  type CollaborationContinuationMeta,
  type ModelServiceTiers,
  type PiMessage,
  type PiModel,
  type PiPluginMention,
  type PiTurnOrigin,
} from '@pi-meme/contracts/pi'
import { toolOutputReceipt } from '../extensions/tool-output'
import { readServiceTierEntry } from '../session-service-tier'
import { createHash } from 'node:crypto'
import { projectMessageSources } from './ui-source'
import { loadPiSdk, type PiSdk } from './load'
import { withModelRetryFailures } from './model-retry-history'

export const promptRequestEntry = 'pi-meme.prompt-request'

export function normalizePostSeqs(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined
  const seqs = [
    ...new Set(
      value.filter((item): item is number => typeof item === 'number' && Number.isSafeInteger(item) && item > 0),
    ),
  ].sort((a, b) => a - b)
  return seqs.length ? seqs : undefined
}

export function normalizeCollaborationContinuationMeta(value: unknown): CollaborationContinuationMeta | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const raw = value as Partial<CollaborationContinuationMeta>
  const teamId = typeof raw.teamId === 'string' && raw.teamId.trim() ? raw.teamId.trim() : undefined
  const postSeqs = normalizePostSeqs(raw.postSeqs)
  const reason = typeof raw.reason === 'string' && raw.reason.trim() ? raw.reason.trim() : undefined
  if (!teamId && !postSeqs?.length && !reason) return undefined
  return {
    ...(teamId ? { teamId } : {}),
    ...(postSeqs?.length ? { postSeqs } : {}),
    ...(reason ? { reason } : {}),
  }
}

function extractSwarmPostSeqsFromContent(content: unknown): number[] {
  const text =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content
            .filter(
              (part): part is { type: 'text'; text: string } =>
                Boolean(part) &&
                typeof part === 'object' &&
                (part as { type?: unknown }).type === 'text' &&
                typeof (part as { text?: unknown }).text === 'string',
            )
            .map((part) => part.text)
            .join('\n')
        : ''
  if (!text) return []
  const seqs: number[] = []
  for (const match of text.matchAll(/Swarm #(\d+)/g)) {
    const seq = Number(match[1])
    if (Number.isSafeInteger(seq) && seq > 0) seqs.push(seq)
  }
  return seqs
}

export function readPromptRequest(entry: SessionEntry) {
  if (entry.type !== 'custom' || entry.customType !== promptRequestEntry) return
  const data = entry.data as { entryId?: unknown; requestId?: unknown } | undefined
  if (typeof data?.entryId === 'string' && typeof data.requestId === 'string')
    return { entryId: data.entryId, requestId: data.requestId }
}

export function readPluginMentions(entry: SessionEntry) {
  if (entry.type !== 'custom' || entry.customType !== piPluginMentionsEntryType) return
  const data = entry.data as { entryId?: unknown; mentions?: unknown } | undefined
  if (typeof data?.entryId !== 'string' || !Array.isArray(data.mentions)) return
  const mentions: PiPluginMention[] = []
  for (const item of data.mentions) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const { id, name, offset } = item as Partial<PiPluginMention>
    if (typeof id !== 'string' || !id || typeof name !== 'string' || !name) continue
    mentions.push({
      id,
      name,
      ...(typeof offset === 'number' && Number.isSafeInteger(offset) && offset >= 0 ? { offset } : {}),
    })
  }
  if (mentions.length) return { entryId: data.entryId, mentions }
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

/** UI 保留工具原文，其他上下文编辑仍按当前分支最后一次生效。 */
export function conversationEdits(branch: readonly SessionEntry[]) {
  const edits = new Map<string, Extract<SessionEntry, { type: 'context_edit' }>>()
  for (const [index, entry] of branch.entries()) {
    if (entry.type === 'context_edit' && !toolOutputReceipt(branch[index - 1], entry)) edits.set(entry.targetId, entry)
  }
  return edits
}

/** 界面历史沿完整分支展示；压缩只缩短模型上下文，不删除此前的对话。 */
export function projectConversationEntries(
  entries: readonly SessionEntry[],
  sdk: Pick<PiSdk, 'sessionEntryToContextMessages'>,
  leafId?: string | null,
): Pick<SessionProjection, 'entries'> & { edits: ReturnType<typeof conversationEdits> } {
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
  const edits = conversationEdits(branch)
  return {
    edits,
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

function stepTurnOrigin(
  entry: SessionEntry,
  state: { current?: PiTurnOrigin; pendingSwarmSeqs: number[]; pendingSwarmTeamId?: string },
): PiTurnOrigin | undefined {
  if (entry.type === 'custom_message') {
    if (entry.customType === 'pi-meme-collaboration') {
      const meta = normalizeCollaborationContinuationMeta(entry.details)
      if (meta?.teamId) state.pendingSwarmTeamId = meta.teamId
      const seqs = meta?.postSeqs?.length ? meta.postSeqs : extractSwarmPostSeqsFromContent(entry.content)
      if (seqs.length) state.pendingSwarmSeqs.push(...seqs)
    } else if (entry.customType === 'pi-meme-collaboration-control') {
      const meta = normalizeCollaborationContinuationMeta(entry.details)
      const postSeqs = meta?.postSeqs?.length ? meta.postSeqs : normalizePostSeqs(state.pendingSwarmSeqs)
      const teamId = meta?.teamId ?? state.pendingSwarmTeamId
      const reason = meta?.reason
      state.current = {
        kind: 'swarm_continuation',
        triggerEntryId: entry.id,
        triggerCustomType: entry.customType,
        ...(teamId ? { teamId } : {}),
        ...(postSeqs?.length ? { postSeqs } : {}),
        ...(reason ? { reason } : {}),
      }
      state.pendingSwarmSeqs = []
      state.pendingSwarmTeamId = undefined
    } else if (entry.customType === 'pi-meme-goal-control') {
      state.current = {
        kind: 'goal_continuation',
        triggerEntryId: entry.id,
        triggerCustomType: entry.customType,
      }
      state.pendingSwarmSeqs = []
      state.pendingSwarmTeamId = undefined
    } else if (entry.customType === 'pi-meme-recovery-control' || entry.customType === 'pi-meme-stopped-control') {
      state.current = {
        kind: 'recovery',
        triggerEntryId: entry.id,
        triggerCustomType: entry.customType,
      }
      state.pendingSwarmSeqs = []
      state.pendingSwarmTeamId = undefined
    }
    return undefined
  }
  if (entry.type === 'message') {
    if (entry.message.role === 'user') {
      state.current = { kind: 'user', triggerEntryId: entry.id }
      state.pendingSwarmSeqs = []
      state.pendingSwarmTeamId = undefined
      return undefined
    }
    if (entry.message.role === 'assistant' || entry.message.role === 'toolResult') {
      const assigned = state.current
      if (entry.message.role === 'assistant') {
        state.pendingSwarmSeqs = []
        state.pendingSwarmTeamId = undefined
      }
      return assigned
    }
  }
  return undefined
}

/** 计算指定叶节点所在分支当前的有效回合来源（用于实时流与快照同步打标）。 */
export function resolveBranchTurnOrigin(
  entries: readonly SessionEntry[],
  leafId: string | null = entries.at(-1)?.id ?? null,
): PiTurnOrigin | undefined {
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  let cursor = leafId ? byId.get(leafId) : undefined
  const seen = new Set<string>()
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id)
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined
  }
  const state: { current?: PiTurnOrigin; pendingSwarmSeqs: number[]; pendingSwarmTeamId?: string } = {
    pendingSwarmSeqs: [],
  }
  for (const id of [...seen].reverse()) {
    stepTurnOrigin(byId.get(id)!, state)
  }
  return state.current
}

/** 使用原生投影的来源条目，不以时间戳或展示顺序猜测消息身份。 */
export function projectStableMessageMetadata(
  entries: readonly SessionEntry[],
  projection: Pick<SessionProjection, 'entries'> & { edits?: ReturnType<typeof conversationEdits> },
  leafId: string | null = entries.at(-1)?.id ?? null,
  initialModel?: Pick<PiModel, 'provider' | 'id'>,
  initialTurnOrigin?: PiTurnOrigin,
): PiMessage[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  let cursor = leafId ? byId.get(leafId) : undefined
  const seen = new Set<string>()
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id)
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined
  }
  // Resolve the original user input on its native branch, including model switches and explicit resets.
  const speeds = new Map<string, NonNullable<PiMessage['sourceEntry']>['speed']>()
  const promptRequests = new Map<string, string>()
  const pluginMentionsByEntry = new Map<string, PiPluginMention[]>()
  const turnOrigins = new Map<string, PiTurnOrigin>()
  const turnOriginState: { current?: PiTurnOrigin; pendingSwarmSeqs: number[]; pendingSwarmTeamId?: string } = {
    current: initialTurnOrigin,
    pendingSwarmSeqs: [],
  }
  let model = initialModel
  let selections: ModelServiceTiers | undefined
  const branch = [...seen].reverse().map((id) => byId.get(id)!)
  const edits = projection.edits ?? conversationEdits(branch)
  for (const entry of branch) {
    const id = entry.id
    if (entry.type === 'model_change') model = { provider: entry.provider, id: entry.modelId }
    else if (entry.type === 'custom') {
      const receipt = readPromptRequest(entry)
      if (receipt) promptRequests.set(receipt.entryId, receipt.requestId)
      const mentions = readPluginMentions(entry)
      if (mentions) pluginMentionsByEntry.set(mentions.entryId, mentions.mentions)
      const data = readServiceTierEntry(entry)
      if (data) selections = updateModelServiceTier(data, data.tier, selections)
    } else {
      if (model && entry.type === 'message' && entry.message.role === 'user')
        speeds.set(id, { ...model, tier: modelServiceTier(model, selections) })
      const assigned = stepTurnOrigin(entry, turnOriginState)
      if (assigned) turnOrigins.set(id, assigned)
    }
  }
  const messages: PiMessage[] = projection.entries.flatMap(({ sourceEntry, messages }) => {
    const edit = edits.get(sourceEntry.id)
    const original = !edit && sourceEntry.type === 'message' && sourceEntry.message.role === 'toolResult'
    const stable =
      sourceEntry.type === 'custom_message' ||
      (sourceEntry.type === 'message' && ['user', 'assistant', 'toolResult'].includes(sourceEntry.message.role))
    const pluginMentions =
      sourceEntry.type === 'message' && sourceEntry.message.role === 'user'
        ? pluginMentionsByEntry.get(sourceEntry.id)
        : undefined
    const turnOrigin =
      sourceEntry.type === 'message' &&
      (sourceEntry.message.role === 'assistant' || sourceEntry.message.role === 'toolResult')
        ? turnOrigins.get(sourceEntry.id)
        : undefined
    return messages.map((message) =>
      stable
        ? {
            ...(original ? sourceEntry.message : message),
            ...(turnOrigin ? { turnOrigin } : {}),
            ...(pluginMentions?.length ? { pluginMentions } : {}),
            sourceEntry: {
              id: sourceEntry.id,
              type: sourceEntry.type as 'message' | 'custom_message',
              ...(speeds.has(sourceEntry.id) ? { speed: speeds.get(sourceEntry.id) } : {}),
              ...(promptRequests.has(sourceEntry.id) ? { promptRequestId: promptRequests.get(sourceEntry.id) } : {}),
              revision: stableMessageRevision(sourceEntry, message, edit?.id),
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
