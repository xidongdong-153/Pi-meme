import { messageText } from './message-text'
import type { ConversationOutlineEntry, TurnChunk } from './types'

function truncate(text: string, limit: number): string {
  const characters = Array.from(text)
  return characters.length <= limit
    ? text
    : `${characters
        .slice(0, limit - 1)
        .join('')
        .trimEnd()}…`
}

export function conversationOutline(turns: readonly TurnChunk[]): ConversationOutlineEntry[] {
  const entries: ConversationOutlineEntry[] = []
  for (let turnIndex = 0; turnIndex < turns.length; turnIndex++) {
    const turn = turns[turnIndex]!
    if (turn.type !== 'user') continue

    const title = messageText(turn.message).replace(/\s+/g, ' ').trim()
    const hasUserImage =
      'content' in turn.message &&
      Array.isArray(turn.message.content) &&
      turn.message.content.some((part) => part.type === 'image')
    entries.push({
      key: turn.key,
      turnIndex,
      title: truncate(title || (hasUserImage ? '图片消息' : '用户消息'), 100),
    })
  }
  return entries
}
