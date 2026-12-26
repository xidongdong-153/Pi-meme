import { useState, useSyncExternalStore } from 'react'
import { formatMessageTime, formatMessageTimeTitle } from '../model/message-time'

const listeners = new Set<() => void>()
let now = Date.now()
let timer: ReturnType<typeof setInterval> | undefined

function readMessageClock(): number {
  return now
}

function subscribeMessageClock(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1) {
    now = Date.now()
    timer = setInterval(() => {
      now = Date.now()
      for (const item of listeners) item()
    }, 30_000)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && timer !== undefined) {
      clearInterval(timer)
      timer = undefined
    }
  }
}

export function MessageTime({ timestamp }: { timestamp?: number }) {
  const [showFull, setShowFull] = useState(false)
  const current = useSyncExternalStore(subscribeMessageClock, readMessageClock, readMessageClock)
  if (typeof timestamp !== 'number') return null
  const label = formatMessageTime(timestamp, current)
  const fullLabel = formatMessageTimeTitle(timestamp)
  if (!label || !fullLabel) return null
  const dateTime = new Date(timestamp).toISOString()
  return (
    <button
      type="button"
      aria-label={`显示完整的消息时间：${fullLabel}`}
      aria-pressed={showFull}
      className="shrink-0 whitespace-nowrap cursor-pointer rounded text-left text-xs tabular-nums text-muted-foreground/70 underline decoration-dotted underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => setShowFull((value) => !value)}
    >
      <time dateTime={dateTime}>{showFull ? fullLabel : label}</time>
    </button>
  )
}
