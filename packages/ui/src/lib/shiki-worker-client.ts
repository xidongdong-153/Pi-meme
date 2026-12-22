import type { CodeThemeId } from '@pi-meme/contracts/settings'
import type { ShikiTokenStyle, ShikiWorkerRequest, ShikiWorkerResponse } from './shiki-worker'

export type { ShikiTokenStyle }

export type ShikiChunkResult = {
  jobId: number
  docKey: string
  revision: number
  lang: string
  themeId: CodeThemeId
  startLine: number
  endLine: number
  optimistic: boolean
  palette: ShikiTokenStyle[]
  /** 扁平三元组 [colStart, colEnd, styleId, ...]（UTF-16 行内偏移）。 */
  data: Int32Array
  /** 每一行包含的三元组数量，长度等于 endLine - startLine。 */
  lineTokenCounts: Int32Array
}

export type ShikiTokenizeRequest = {
  docKey: string
  revision: number
  lang: string
  themeId: CodeThemeId
  lines: string[]
  startLine: number
  endLine: number
  fullFromStart?: boolean
  priorityStart?: number
  priorityEnd?: number
  dirtyLine?: number
}

export type ShikiTokenizeCallbacks = {
  onChunk: (chunk: ShikiChunkResult) => void
  onDone?: () => void
  onError?: (error: Error) => void
}

export type ShikiJobHandle = {
  jobId: number
  cancel: () => void
}

type ActiveJob = {
  callbacks: ShikiTokenizeCallbacks
  timer: ReturnType<typeof setTimeout>
}

const JOB_TIMEOUT_MS = 15_000

export class ShikiWorkerClient {
  private worker: Worker | null = null
  private nextJobId = 1
  private activeJobs = new Map<number, ActiveJob>()
  private evictListeners = new Set<(docKey: string) => void>()

  private ensureWorker(): Worker | null {
    if (this.worker) return this.worker
    if (typeof Worker === 'undefined') return null
    try {
      const worker = new Worker(new URL('./shiki-worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (event: MessageEvent<ShikiWorkerResponse>) => {
        this.handleMessage(event.data)
      }
      worker.onerror = (event: ErrorEvent) => {
        const error = new Error(event.message || 'Shiki worker crashed')
        this.resetWithError(error)
      }
      this.worker = worker
      return worker
    } catch {
      return null
    }
  }

  private scheduleWatchdog(jobId: number): ReturnType<typeof setTimeout> {
    return setTimeout(() => {
      if (!this.activeJobs.has(jobId)) return
      this.resetWithError(new Error(`Shiki worker job ${jobId} timed out`))
    }, JOB_TIMEOUT_MS)
  }

  private refreshWatchdog(jobId: number): void {
    const job = this.activeJobs.get(jobId)
    if (!job) return
    clearTimeout(job.timer)
    job.timer = this.scheduleWatchdog(jobId)
  }

  private finishJob(jobId: number): ActiveJob | undefined {
    const job = this.activeJobs.get(jobId)
    if (!job) return undefined
    clearTimeout(job.timer)
    this.activeJobs.delete(jobId)
    return job
  }

  private handleMessage(msg: ShikiWorkerResponse): void {
    if (!msg) return
    if (msg.type === 'evicted') {
      for (const listener of this.evictListeners) {
        listener(msg.docKey)
      }
      return
    }
    if (msg.type === 'chunk') {
      const job = this.activeJobs.get(msg.jobId)
      if (!job) return
      this.refreshWatchdog(msg.jobId)
      job.callbacks.onChunk({
        jobId: msg.jobId,
        docKey: msg.docKey,
        revision: msg.revision,
        lang: msg.lang,
        themeId: msg.themeId,
        startLine: msg.startLine,
        endLine: msg.endLine,
        optimistic: msg.optimistic,
        palette: msg.palette,
        data: msg.data,
        lineTokenCounts: msg.lineTokenCounts,
      })
      return
    }
    if (msg.type === 'done') {
      const job = this.finishJob(msg.jobId)
      job?.callbacks.onDone?.()
      return
    }
    if (msg.type === 'error') {
      const job = this.finishJob(msg.jobId)
      job?.callbacks.onError?.(new Error(msg.error))
    }
  }

  private resetWithError(error: Error): void {
    if (this.worker) {
      this.worker.terminate()
      this.worker = null
    }
    const jobs = [...this.activeJobs.values()]
    this.activeJobs.clear()
    for (const job of jobs) {
      clearTimeout(job.timer)
      job.callbacks.onError?.(error)
    }
  }

  tokenize(request: ShikiTokenizeRequest, callbacks: ShikiTokenizeCallbacks): ShikiJobHandle {
    const jobId = this.nextJobId++
    const worker = this.ensureWorker()
    if (!worker) {
      queueMicrotask(() => {
        callbacks.onError?.(new Error('Shiki worker is unavailable in this environment'))
      })
      return {
        jobId,
        cancel: () => {},
      }
    }

    const job: ActiveJob = {
      callbacks,
      timer: this.scheduleWatchdog(jobId),
    }
    this.activeJobs.set(jobId, job)

    const message: ShikiWorkerRequest = {
      type: 'tokenize',
      jobId,
      ...request,
    }
    worker.postMessage(message)

    return {
      jobId,
      cancel: () => {
        this.cancel(jobId)
      },
    }
  }

  cancel(jobId: number): void {
    const job = this.finishJob(jobId)
    if (!job || !this.worker) return
    const message: ShikiWorkerRequest = { type: 'cancel', jobId }
    this.worker.postMessage(message)
  }

  evict(docKey: string): void {
    if (this.worker) {
      const message: ShikiWorkerRequest = { type: 'evict', docKey }
      this.worker.postMessage(message)
    }
    for (const listener of this.evictListeners) {
      listener(docKey)
    }
  }

  subscribeEvict(listener: (docKey: string) => void): () => void {
    this.evictListeners.add(listener)
    return () => {
      this.evictListeners.delete(listener)
    }
  }

  reset(): void {
    this.resetWithError(new Error('Shiki worker was reset'))
  }
}

let singletonClient: ShikiWorkerClient | null = null

/** 获取主线程单例 Shiki Web Worker 客户端。 */
export function getShikiWorkerClient(): ShikiWorkerClient {
  if (!singletonClient) {
    singletonClient = new ShikiWorkerClient()
  }
  return singletonClient
}
