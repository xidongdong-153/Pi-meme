import { isInternalSwarmContinuationReply, isSwarmSilentReply, swarmSilentReplyMarker } from '@pi-meme/contracts/pi'
import { swarmEntryToolName, swarmToolNames } from '@pi-meme/contracts/swarm'
import type { ToolRun, TurnActivity, TurnChunk } from './types'

export type AssistantTurnChunk = Extract<TurnChunk, { type: 'assistant_turn' }>

const allSwarmTools = new Set<string>([swarmEntryToolName, ...swarmToolNames])

const ackPrefixPattern =
  /^(?:已读|收到|已收到|已知悉|已确认|已查看|已同步|已了解|了解了|明白|好的|noted|ack(?:nowledged)?|read)\b/i
const ackRedundantPattern =
  /无需(?:重复|额外|再|继续|进一步)?处理|无需(?:向用户)?(?:重复|再次)?汇报|已在.*(?:交付|汇报|说明|总结|覆盖)|重复(?:处理|汇报|通知|消息)|已覆盖|已处理|无新(?:进展|变化|内容|事项|任务)|无新增|继续(?:等待|监听)|保持静默|no\s+(?:further\s+)?action|already\s+(?:covered|handled|reported)|nothing\s+new/i

function hasSwarmToolInRuns(runs?: readonly ToolRun[]): boolean {
  if (!runs?.length) return false
  return runs.some((run) => allSwarmTools.has(run.name) || hasSwarmToolInRuns(run.children))
}

function hasOnlySwarmToolsInRuns(runs?: readonly ToolRun[]): boolean {
  if (!runs?.length) return true
  return runs.every(
    (run) => run.status !== 'error' && allSwarmTools.has(run.name) && hasOnlySwarmToolsInRuns(run.children),
  )
}

function hasOnlySwarmTools(activities: readonly TurnActivity[]): boolean {
  for (const item of activities) {
    if (item.type === 'thinking' || item.type === 'narration') continue
    if (item.type === 'model_request_failure') return false
    if (item.status === 'error') return false
    if (!allSwarmTools.has(item.name ?? '')) return false
    if (!hasOnlySwarmToolsInRuns(item.children)) return false
  }
  return true
}

export function hasAnySwarmTool(activities: readonly TurnActivity[]): boolean {
  return activities.some(
    (item) =>
      item.type !== 'thinking' &&
      item.type !== 'narration' &&
      item.type !== 'model_request_failure' &&
      (allSwarmTools.has(item.name ?? '') || hasSwarmToolInRuns(item.children)),
  )
}

export function hasTurnSwarmActivity(turn: AssistantTurnChunk): boolean {
  return turn.origin?.kind === 'swarm_continuation' || hasAnySwarmTool(turn.activities)
}

function isRedundantSwarmAckText(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed || trimmed.length > 260) return false
  if (trimmed.includes('```') || /^#{1,6}\s/m.test(trimmed) || trimmed.includes('\n|')) return false
  const mentionsSeq = /#\d+/.test(trimmed)
  if (ackPrefixPattern.test(trimmed) && (mentionsSeq || ackRedundantPattern.test(trimmed))) return true
  if (mentionsSeq && ackRedundantPattern.test(trimmed)) return true
  return false
}

export function isSwarmSilentReplyPrefix(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  const stripped = trimmed.replace(/^`+/, '').trimStart()
  if (!stripped) return true
  if (stripped.includes('\n')) return false
  const normalized = stripped.replace(/`+$/, '').trimEnd()
  if (!normalized) return true
  return swarmSilentReplyMarker.startsWith(normalized)
}

export function isBackgroundSwarmTurn(turn: AssistantTurnChunk, previousAssistantHadReply: boolean): boolean {
  if (turn.origin?.kind !== 'swarm_continuation') return false
  if (turn.errorMessage || turn.images.length > 0) return false
  if (!hasOnlySwarmTools(turn.activities)) return false
  const trimmed = turn.finalText.trim()
  if (!trimmed) return true
  if (isSwarmSilentReply(trimmed)) return true
  if (turn.isLive) return isSwarmSilentReplyPrefix(trimmed)
  if (
    turn.finalReplyMessages?.length &&
    turn.finalReplyMessages.every((message) => isInternalSwarmContinuationReply(message))
  ) {
    return true
  }
  if (previousAssistantHadReply && isRedundantSwarmAckText(trimmed)) {
    return true
  }
  return false
}

export function formatSwarmSeqRange(seqs: readonly number[], options?: { showCount?: boolean }): string {
  if (!seqs.length) return ''
  const sorted = [...new Set(seqs)].sort((a, b) => a - b)
  if (sorted.length === 1) return `#${sorted[0]}`
  const contiguous = sorted.every((seq, index) => index === 0 || seq === sorted[index - 1]! + 1)
  if (contiguous) return `#${sorted[0]}–#${sorted.at(-1)}`
  if (sorted.length <= 3) return sorted.map((seq) => `#${seq}`).join('、')
  return options?.showCount === false
    ? `#${sorted[0]}–#${sorted.at(-1)}`
    : `#${sorted[0]}–#${sorted.at(-1)}，共 ${sorted.length} 条`
}

export function classifyBackgroundSwarmTurns(turns: readonly TurnChunk[]): Set<string> {
  const keys = new Set<string>()
  let previousAssistantHadReply = false
  for (const turn of turns) {
    if (turn.type === 'user') {
      previousAssistantHadReply = false
      continue
    }
    if (turn.type !== 'assistant_turn') continue
    if (isBackgroundSwarmTurn(turn, previousAssistantHadReply)) {
      keys.add(turn.key)
      continue
    }
    if (turn.finalText.trim() || turn.images.length > 0) previousAssistantHadReply = true
  }
  return keys
}
