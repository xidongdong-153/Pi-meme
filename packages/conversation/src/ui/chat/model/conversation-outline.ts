import type { PiMessage } from '@pi-meme/contracts/pi'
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

const titles = new WeakMap<PiMessage, string>()

function outlineTitle(message: PiMessage) {
  const cached = titles.get(message)
  if (cached) return cached
  const text = messageText(message).replace(/\s+/g, ' ').trim()
  const hasImage =
    'content' in message && Array.isArray(message.content) && message.content.some((part) => part.type === 'image')
  const title = truncate(text || (hasImage ? '图片消息' : '用户消息'), 100)
  titles.set(message, title)
  return title
}

export function conversationOutline(turns: readonly TurnChunk[]): ConversationOutlineEntry[] {
  const entries: ConversationOutlineEntry[] = []
  for (let turnIndex = 0; turnIndex < turns.length; turnIndex++) {
    const turn = turns[turnIndex]!
    if (turn.type !== 'user') continue

    entries.push({ key: turn.key, turnIndex, title: outlineTitle(turn.message) })
  }
  return entries
}
