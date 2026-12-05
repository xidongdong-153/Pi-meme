import type { SessionEntry, SessionManager } from '@earendil-works/pi-coding-agent'
import type { SystemMessage } from '@earendil-works/pi-ai'
import { collaborationLimits } from '@pi-meme/contracts/collaboration'
import { thinkingLevels, type SessionThinkingLevel, type ThinkingLevel } from '@pi-meme/contracts/pi'

export const sessionThinkingEntry = 'pi-meme-session-thinking'
export const ultraPromptSection = 'app_ultra'

/** 策略独立于模型原生档位；只读取当前分支的最后一个检查点。 */
export function projectSessionThinkingLevel(
  branch: readonly SessionEntry[],
  nativeLevel: unknown,
  allowUltra = true,
): SessionThinkingLevel {
  const checkpoint = branch.findLast((entry) => entry.type === 'custom' && entry.customType === sessionThinkingEntry)
  const data = checkpoint?.type === 'custom' ? checkpoint.data : undefined
  if (
    allowUltra &&
    data &&
    typeof data === 'object' &&
    'version' in data &&
    data.version === 1 &&
    'ultra' in data &&
    data.ultra === true
  )
    return 'ultra'
  return typeof nativeLevel === 'string' && (thinkingLevels as readonly string[]).includes(nativeLevel)
    ? (nativeLevel as ThinkingLevel)
    : 'off'
}

export function appendSessionThinkingSelection(
  manager: Pick<SessionManager, 'getBranch' | 'appendCustomEntry'>,
  level: SessionThinkingLevel,
  force = false,
) {
  const branch = manager.getBranch()
  const previous = projectSessionThinkingLevel(branch, 'off') === 'ultra'
  const ultra = level === 'ultra'
  if (!force && previous === ultra) return
  manager.appendCustomEntry(sessionThinkingEntry, { version: 1, ultra })
}

const legacyCollaborationHints: Readonly<Record<string, string>> = {
  app_collaboration: 'Use send_message for progress, review requests',
  app_delegation: 'Submit completed work through finish_agent',
  [ultraPromptSection]: 'inspect list_agents and respect its current capacity',
}

export function stripUltraSystemMessage<T extends { role: string }>(message: T): T {
  if (message.role !== 'system') return message
  const system = message as T & SystemMessage
  if (!system.sections || !(ultraPromptSection in system.sections)) return message
  const { [ultraPromptSection]: _ultra, ...sections } = system.sections
  return { ...message, sections }
}

/** 历史提示保留在原生记录里，从当前模型请求移除已退役的协作指导。 */
export function projectCollaborationSystemMessage<T extends { role: string }>(message: T, ultraEnabled: boolean): T {
  const projected = ultraEnabled ? message : stripUltraSystemMessage(message)
  if (projected.role !== 'system') return projected
  const system = projected as T & SystemMessage
  const sections = system.sections
  if (!sections) return projected
  const retained = Object.entries(sections).filter(([section, text]) => {
    const legacyHint = legacyCollaborationHints[section]
    return !legacyHint || !text?.includes(legacyHint)
  })
  if (retained.length === Object.keys(sections).length) return projected
  return { ...projected, sections: Object.fromEntries(retained) }
}

export const ultraDelegationPrompt = [
  'Ultra is a root-session strategy for this run, not a model or a provider effort level.',
  'For substantial work, look early for genuinely independent tasks and start a Swarm when parallel work improves the outcome. Handle simple, tightly coupled, or low-overhead tasks yourself.',
  'Use Swarm tools declared or discoverable in the current run. Inspect swarm with action status before delegating or reusing a member. The Host reports member and task state.',
  `The coordinator manages the team and members manage their own descendants. The Host enforces the limit of ${collaborationLimits.identities} member identities. Use swarm_wait to park while another member acts.`,
  'Give members bounded responsibilities, context, clear ownership, and completion or review criteria. Avoid conflicting concurrent writes. Coordinate progress and feedback with post_message and address the next member by name. Use the swarm task action for a new assignment and wait for reports with swarm_wait.',
  'Members inherit effective permissions and task mode. Apply read-only, Plan, user approval, and workspace restrictions to delegated work.',
  'Honor the user’s explicit model and thinking-level choices. Omit overrides or pass null to use configured member defaults. Call swarm with action models before applying requested overrides.',
  'Review delegated results, resolve outstanding work and feedback, and integrate the evidence yourself before presenting the final outcome. Parallelism does not replace correctness or independent acceptance when the project requires it.',
].join('\n')
