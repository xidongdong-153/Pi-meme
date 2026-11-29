import type { PlanDocument } from '@pi-meme/contracts/plan'
import { activePathIds } from '@pi-meme/contracts/session-tree'
import type { ChatState } from './types'

export function projectVisiblePlan(
  chat: Pick<ChatState, 'planState' | 'legacyPlanDocument' | 'planCheckpoints' | 'sessionEntries'>,
  editingEntryId?: string | null,
) {
  const { planState, legacyPlanDocument, planCheckpoints, sessionEntries } = chat
  if (!editingEntryId) return { state: planState, document: planState ? planState.document : legacyPlanDocument }
  if (!planState) return {}

  const entries = sessionEntries?.entries ?? []
  const target = entries.find((entry) => entry.id === editingEntryId)
  const retained = activePathIds(entries, target?.parentId ?? null)
  const checkpoints = new Map(planCheckpoints?.map((item) => [item.sourceEntryId, item]))
  const checkpoint = [...retained].map((id) => checkpoints.get(id)).find((item) => item !== undefined)
  const document = checkpoint?.document
  const visible = document ? { ...document, id: planState.document?.id ?? document.id } : undefined
  return {
    state: {
      ...planState,
      document: visible,
      sourceEntryId: checkpoint?.sourceEntryId,
      rootToolCallId: checkpoint?.rootToolCallId,
    },
    document: visible,
  }
}

export function indexPlanTools({ messages, planCheckpoints }: Pick<ChatState, 'messages' | 'planCheckpoints'>) {
  const plans = new Map<string, PlanDocument>()
  for (const message of messages) {
    if (message.role !== 'toolResult' || message.toolName !== 'save_plan' || message.isError) continue
    const document = message.details as PlanDocument | undefined
    if (
      document &&
      typeof document.id === 'string' &&
      typeof document.markdown === 'string' &&
      typeof document.title === 'string'
    )
      plans.set(message.toolCallId, document)
  }
  for (const checkpoint of planCheckpoints ?? [])
    if (checkpoint.rootToolCallId) plans.set(checkpoint.rootToolCallId, checkpoint.document)
  return plans
}

export function visiblePlanToolId(
  { state, document }: ReturnType<typeof projectVisiblePlan>,
  messages: ChatState['messages'],
  plans: ReadonlyMap<string, PlanDocument>,
) {
  if (state?.rootToolCallId) return state.rootToolCallId
  if (state) {
    if (!state.sourceEntryId) return
    const message = messages.find((item) => item.role === 'toolResult' && item.sourceEntry?.id === state.sourceEntryId)
    return message?.role === 'toolResult' ? message.toolCallId : undefined
  }
  if (document)
    return [...plans].findLast(([, plan]) => plan.id === document.id && plan.revision === document.revision)?.[0]
}
