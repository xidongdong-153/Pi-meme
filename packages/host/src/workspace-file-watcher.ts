import { randomUUID } from 'node:crypto'
import { watch as fsWatch, type FSWatcher } from 'node:fs'
import { realpath } from 'node:fs/promises'
import path from 'node:path'
import type { WorkspaceRef } from '@pi-meme/contracts/app-host'
import { assertPublicHostPath } from '@pi-meme/pi-runtime/sdk/private-host-files'

const IGNORED_SEGMENTS = new Set(['.git', 'node_modules', 'dist', '.vite', 'out', '.vitest', '.next', '.turbo'])
const TEMP_FILE_PATTERN = /^\.pi-meme-[0-9a-f-]+\.tmp$/i

export type WatchTarget = {
  root: WorkspaceRef
  cwd: string
  sessionId?: string
  projectId?: string
}

export type WorkspaceFileBatch = {
  cwd: string
  targets: Array<{ root: WorkspaceRef; sessionId?: string; projectId?: string }>
  paths: string[]
  overflow: boolean
}

type SubscriptionEntry = {
  watchId: string
  clientId: string
  root: WorkspaceRef
  sessionId?: string
  projectId?: string
}

type WatchedDirectory = {
  cwd: string
  watcher: FSWatcher
  subscriptions: Map<string, SubscriptionEntry>
  pendingPaths: Set<string>
  pendingOverflow: boolean
  timer?: ReturnType<typeof setTimeout>
}

export type WorkspaceFileWatcherOptions = {
  hostRoot: string
  debounceMs?: number
  maxBatchPaths?: number
  onChange: (batch: WorkspaceFileBatch) => void
}

function normalizeWatchedFilename(filename: string | Buffer | null): string | null | 'ignored' {
  if (filename === null || filename === undefined) return null
  const raw = typeof filename === 'string' ? filename : filename.toString('utf8')
  const posix = raw.split(path.sep).join('/').replace(/^\/+/, '').replace(/^\.\//, '')
  if (!posix) return null
  const segments = posix.split('/').filter(Boolean)
  if (!segments.length) return null
  if (segments.some((segment) => segment === '..' || segment === '.' || IGNORED_SEGMENTS.has(segment))) {
    return 'ignored'
  }
  const base = segments[segments.length - 1]
  if (base && TEMP_FILE_PATTERN.test(base)) return 'ignored'
  return segments.join('/')
}

function targetKey(entry: Pick<SubscriptionEntry, 'root' | 'sessionId' | 'projectId'>) {
  return JSON.stringify([
    entry.root.hostId,
    'sessionId' in entry.root ? ['session', entry.root.sessionId] : ['project', entry.root.projectId],
    entry.sessionId ?? '',
    entry.projectId ?? '',
  ])
}

export function createWorkspaceFileWatcher(options: WorkspaceFileWatcherOptions) {
  const debounceMs = options.debounceMs ?? 200
  const maxBatchPaths = options.maxBatchPaths ?? 64
  const watchersByCwd = new Map<string, WatchedDirectory>()
  const subscriptionMeta = new Map<string, { cwd: string; clientId: string }>()
  const clientSubscriptions = new Map<string, Set<string>>()
  let disposed = false

  function flush(entry: WatchedDirectory) {
    if (entry.timer) {
      clearTimeout(entry.timer)
      entry.timer = undefined
    }
    if (disposed || entry.subscriptions.size === 0) {
      entry.pendingPaths.clear()
      entry.pendingOverflow = false
      return
    }
    const overflow = entry.pendingOverflow
    const paths = overflow ? [] : [...entry.pendingPaths].sort()
    entry.pendingPaths.clear()
    entry.pendingOverflow = false
    if (!overflow && paths.length === 0) return

    const uniqueTargets = new Map<string, { root: WorkspaceRef; sessionId?: string; projectId?: string }>()
    for (const sub of entry.subscriptions.values()) {
      const key = targetKey(sub)
      if (!uniqueTargets.has(key)) {
        uniqueTargets.set(key, {
          root: sub.root,
          ...(sub.sessionId ? { sessionId: sub.sessionId } : {}),
          ...(sub.projectId ? { projectId: sub.projectId } : {}),
        })
      }
    }
    if (uniqueTargets.size === 0) return
    options.onChange({
      cwd: entry.cwd,
      targets: [...uniqueTargets.values()],
      paths,
      overflow,
    })
  }

  function scheduleFlush(entry: WatchedDirectory) {
    if (entry.timer) clearTimeout(entry.timer)
    entry.timer = setTimeout(() => {
      entry.timer = undefined
      flush(entry)
    }, debounceMs)
    entry.timer.unref?.()
  }

  function closeDirectory(cwd: string, entry: WatchedDirectory) {
    if (entry.timer) {
      clearTimeout(entry.timer)
      entry.timer = undefined
    }
    entry.pendingPaths.clear()
    entry.pendingOverflow = false
    watchersByCwd.delete(cwd)
    try {
      entry.watcher.close()
    } catch {
      /* 忽略已关闭或目录被外部移除时的关闭异常。 */
    }
  }

  function createDirectoryWatcher(cwd: string): WatchedDirectory {
    const onFsEvent = (_eventType: string, filename: string | Buffer | null) => {
      const entry = watchersByCwd.get(cwd)
      if (!entry || disposed || entry.subscriptions.size === 0) return
      const normalized = normalizeWatchedFilename(filename)
      if (normalized === 'ignored') return
      if (normalized === null) {
        entry.pendingOverflow = true
        entry.pendingPaths.clear()
      } else if (!entry.pendingOverflow) {
        entry.pendingPaths.add(normalized)
        if (entry.pendingPaths.size > maxBatchPaths) {
          entry.pendingOverflow = true
          entry.pendingPaths.clear()
        }
      }
      scheduleFlush(entry)
    }

    let watcher: FSWatcher
    try {
      watcher = fsWatch(cwd, { recursive: true }, onFsEvent)
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException)?.code === 'ERR_FEATURE_UNAVAILABLE_ON_PLATFORM') {
        watcher = fsWatch(cwd, onFsEvent)
      } else {
        throw cause
      }
    }

    const entry: WatchedDirectory = {
      cwd,
      watcher,
      subscriptions: new Map(),
      pendingPaths: new Set(),
      pendingOverflow: false,
    }

    watcher.on('error', () => {
      const current = watchersByCwd.get(cwd)
      if (!current || current !== entry) return
      current.pendingOverflow = true
      current.pendingPaths.clear()
      flush(current)
      for (const [watchId, sub] of [...current.subscriptions.entries()]) {
        subscriptionMeta.delete(watchId)
        const set = clientSubscriptions.get(sub.clientId)
        if (set) {
          set.delete(watchId)
          if (set.size === 0) clientSubscriptions.delete(sub.clientId)
        }
      }
      current.subscriptions.clear()
      closeDirectory(cwd, current)
    })

    watchersByCwd.set(cwd, entry)
    return entry
  }

  async function watch(clientId: string, target: WatchTarget): Promise<{ watchId: string }> {
    if (disposed) throw new Error('文件监听服务已停止')
    const canonicalCwd = await realpath(target.cwd)
    assertPublicHostPath(options.hostRoot, canonicalCwd)
    if (disposed) throw new Error('文件监听服务已停止')

    const entry = watchersByCwd.get(canonicalCwd) ?? createDirectoryWatcher(canonicalCwd)
    const watchId = randomUUID()
    entry.subscriptions.set(watchId, {
      watchId,
      clientId,
      root: target.root,
      sessionId: target.sessionId,
      projectId: target.projectId,
    })
    subscriptionMeta.set(watchId, { cwd: canonicalCwd, clientId })
    let owned = clientSubscriptions.get(clientId)
    if (!owned) {
      owned = new Set()
      clientSubscriptions.set(clientId, owned)
    }
    owned.add(watchId)
    return { watchId }
  }

  function unwatch(clientId: string, watchId: string) {
    if (typeof watchId !== 'string' || !watchId) return
    const meta = subscriptionMeta.get(watchId)
    if (!meta) return
    if (meta.clientId !== clientId && clientId !== 'host-internal') {
      throw new Error('无权取消其他客户端的文件监听')
    }
    subscriptionMeta.delete(watchId)
    const owned = clientSubscriptions.get(meta.clientId)
    if (owned) {
      owned.delete(watchId)
      if (owned.size === 0) clientSubscriptions.delete(meta.clientId)
    }
    const entry = watchersByCwd.get(meta.cwd)
    if (!entry) return
    entry.subscriptions.delete(watchId)
    if (entry.subscriptions.size === 0) {
      closeDirectory(meta.cwd, entry)
    }
  }

  function releaseClient(clientId: string) {
    const owned = clientSubscriptions.get(clientId)
    if (!owned) return
    for (const watchId of [...owned]) {
      unwatch(clientId, watchId)
    }
  }

  function dispose() {
    disposed = true
    for (const [cwd, entry] of [...watchersByCwd.entries()]) {
      entry.subscriptions.clear()
      closeDirectory(cwd, entry)
    }
    subscriptionMeta.clear()
    clientSubscriptions.clear()
  }

  return {
    watch,
    unwatch,
    releaseClient,
    dispose,
  }
}
