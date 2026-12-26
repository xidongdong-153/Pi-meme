import type { ChatState } from '../model/types'

// 停止任务会暂停旧队列，新输入仍然可以独立开始。
export function queuesMessage(chat: ChatState) {
  return !chat.stopped && Boolean(chat.running || chat.paused || chat.queuePaused)
}

export function canStartSwarm(chat: ChatState) {
  return !chat.running && !queuesMessage(chat) && !chat.compacting?.active && chat.goal?.status !== 'active'
}

export function taskAction(chat: ChatState) {
  if (chat.running && !chat.paused) return 'stop'
  if (chat.goal?.status === 'paused') return 'resumeGoal'
  if (chat.stopped) return 'continue'
  if (chat.paused) return 'resume'
  if (chat.recovery && !chat.queuePaused && (!chat.goal || chat.goal.status === 'complete')) return 'recover'
  return undefined
}

export type TaskAction = NonNullable<ReturnType<typeof taskAction>>
export type TaskControl = { action: TaskAction; pending: boolean; run: () => void }
