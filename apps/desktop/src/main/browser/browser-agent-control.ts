import { AsyncLocalStorage } from 'node:async_hooks'
import { SystemReadError } from '@pi-meme/contracts/system-read'

type Handoff = { reason: string; actionHint?: string }
export type ControlChange = 'activity' | 'handoff' | 'resumed' | 'released' | 'cursor'

function interrupted() {
  return new SystemReadError('cancelled', '网页控制权已变更，本次操作已取消。请先确认任务状态，不要重放操作', {
    reason: 'control-changed',
    retry: 'unsafe',
  })
}

// Capture the original authority before queuing CDP work. A later handback must never
// make an old promise, a queued callback or the rest of a batch eligible again.
const actions = new AsyncLocalStorage<{ signal: AbortSignal; page: BrowserTabControl; scale: number }>()

export function currentBrowserAction() {
  const action = actions.getStore()
  action?.signal.throwIfAborted()
  return action
}

export class BrowserAgentTask {
  readonly pages = new Map<string, BrowserTabControl>()
  private turn = new AbortController()
  stopped = false

  constructor(
    readonly executionId: string,
    readonly owner: string,
    readonly agentName?: string,
  ) {}

  get signal() {
    return this.turn.signal
  }

  get paused() {
    return this.turn.signal.aborted && !this.stopped
  }

  status() {
    const pages = [...this.pages.values()]
    return {
      status: this.stopped ? 'stopped' : this.paused ? 'handoff' : pages.length ? 'active' : 'idle',
      tabIds: pages.map((page) => page.id),
      temporaryTabIds: pages.filter((page) => page.temporary).map((page) => page.id),
    }
  }

  assertActive() {
    if (this.stopped) throw new SystemReadError('cancelled', '本轮网页任务已停止，无法重新取得控制')
    if (this.paused)
      throw new SystemReadError('permission-denied', '请等待用户交还网页。可通过 browser.handOff 等待，勿重试原操作', {
        reason: 'user-control',
      })
  }

  pause() {
    this.turn.abort(interrupted())
  }

  resume() {
    if (this.paused && ![...this.pages.values()].some((page) => page.handoff)) this.turn = new AbortController()
  }

  stop() {
    this.stopped = true
    this.turn.abort(interrupted())
    for (const page of this.pages.values()) page.release()
  }
}

export class BrowserTabControl {
  private access = new AbortController()
  private waiting?: (error?: SystemReadError) => void
  task?: BrowserAgentTask
  handoff?: Handoff
  temporary = false
  label = ''
  cursor?: { x: number; y: number }

  constructor(
    readonly id: string,
    private readonly changed: (change: ControlChange, task: BrowserAgentTask) => void,
  ) {}

  get controlled() {
    return Boolean(this.task && !this.handoff)
  }

  get state() {
    const agent = { executionId: this.task?.executionId, agentName: this.task?.agentName }
    return {
      activity: this.controlled ? { active: true, label: this.label, ...agent } : null,
      handoff: this.handoff ? { ...this.handoff, ...agent } : null,
    }
  }

  canAccess(executionId?: string) {
    return !this.task || (this.task.executionId === executionId && !this.task.paused)
  }

  assertAccess(executionId?: string) {
    if (!this.canAccess(executionId))
      throw new SystemReadError('permission-denied', '此网页已由用户或另一项任务接管', { reason: 'page-in-use' })
  }

  private invalidate() {
    this.access.abort(interrupted())
    this.access = new AbortController()
  }

  claim(task: BrowserAgentTask, label: string, temporary = false) {
    task.assertActive()
    this.assertAccess(task.executionId)
    if (!this.task) {
      this.invalidate()
      this.task = task
      this.temporary = temporary
    }
    // Insertion order identifies the last result, including an explicitly activated tab.
    task.pages.delete(this.id)
    task.pages.set(this.id, this)
    this.cursor = undefined
    this.label = label
    this.changed('activity', task)
  }

  async run<T>(turn: AbortSignal, operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
    turn.throwIfAborted()
    const signal = AbortSignal.any([turn, this.access.signal])
    return actions.run({ signal, page: this, scale: 1 }, async () => {
      try {
        return await operation(signal)
      } finally {
        // This also suppresses observations collected while the user took over.
        signal.throwIfAborted()
      }
    })
  }

  point(x: number, y: number) {
    if (!this.task || !this.controlled || !Number.isFinite(x) || !Number.isFinite(y)) return
    if (this.cursor?.x === x && this.cursor.y === y) return
    this.cursor = { x, y }
    this.changed('cursor', this.task)
  }

  takeOver(reason: Handoff) {
    if (!this.task || this.handoff) return
    this.temporary = false
    this.handoff = reason
    this.cursor = undefined
    this.task.pause()
    this.changed('handoff', this.task)
  }

  async waitForUser(reason: Handoff, deadline: number) {
    if (!this.task || this.waiting) throw new SystemReadError('disabled', '网页已关闭或正在等待用户交还')
    this.takeOver(reason)
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => {
          this.waiting?.(new SystemReadError('timeout', '等待用户交还网页超时，本轮网页任务已停止'))
          this.task?.stop()
        },
        Math.max(0, deadline - Date.now()),
      )
      this.waiting = (error) => {
        clearTimeout(timer)
        this.waiting = undefined
        if (error) reject(error)
        else resolve()
      }
    })
    if (!this.controlled) throw interrupted()
    return { handedOff: true, tabId: this.id, resumed: true }
  }

  handBack() {
    if (!this.task || !this.handoff) return
    this.handoff = undefined
    this.task.resume()
    this.label = '已交还，等待下一步操作'
    this.changed('resumed', this.task)
    this.waiting?.()
  }

  release() {
    this.invalidate()
    const task = this.task
    if (!task) return
    task.pages.delete(this.id)
    this.task = undefined
    this.temporary = false
    this.cursor = undefined
    const manual = Boolean(this.handoff)
    this.handoff = undefined
    this.waiting?.(interrupted())
    this.changed('released', task)
    if (manual && !task.stopped) task.stop()
  }
}
