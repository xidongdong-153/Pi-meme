import type { SessionEntry, SessionManager } from '@earendil-works/pi-coding-agent'
import type { SystemMessage } from '@earendil-works/pi-ai'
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
  const ultra = sections[ultraPromptSection]
  const updatedUltra = ultra?.replace('The Host allows up to 16 member identities. ', '') ?? ultra
  if (retained.length === Object.keys(sections).length && updatedUltra === ultra) return projected
  const retainedSections = Object.fromEntries(retained)
  if (ultraPromptSection in retainedSections) retainedSections[ultraPromptSection] = updatedUltra
  return { ...projected, sections: retainedSections }
}

export const ultraDelegationPrompt = [
  'Ultra is the root session’s delegation strategy. Look early for independent deliverables on substantial work. For an ordinary request, handle simple or tightly coupled work locally unless requested coordination or independent acceptance calls for a member. An explicit /swarm always calls for at least one task member.',
  'Use the Swarm tools available on this run. Group delegated work and its review by outcome. Check status for a suitable idle member before adding another, and start the work that unblocks other slices first.',
  'Follow the effective mode, permissions and workspace of each assignment. Honor explicit model and thinking-level requests and otherwise keep the configured defaults.',
  'Integrate usable checkpoints while other work proceeds. Verify the combined result against the user’s goal and resolve outstanding review findings before reporting completion.',
].join('\n')
