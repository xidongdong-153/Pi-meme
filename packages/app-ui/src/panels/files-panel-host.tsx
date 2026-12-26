import { useEffect, useMemo, useRef } from 'react'
import type { SessionExecutionPhase } from '@pi-meme/contracts/pi'
import type { FileChangeEvent, HostApi, WorkspaceRef } from '@pi-meme/contracts/app-host'
import { FilesPanel, type FilesPanelProps } from '@pi-meme/workbench-tools/ui/file-directory/files-panel'

export type FilesPanelHostProps = FilesPanelProps & {
  host?: HostApi
  executionPhase?: SessionExecutionPhase
}

const FOCUS_REFRESH_DEDUP_MS = 250

function isFileChangeEvent(value: unknown): value is FileChangeEvent {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return Array.isArray(record.paths) && typeof record.root === 'object' && record.root !== null
}

function matchesWorkspaceRef(a: WorkspaceRef, b: WorkspaceRef): boolean {
  if (a.hostId !== b.hostId) return false
  if ('sessionId' in a && 'sessionId' in b) return a.sessionId === b.sessionId
  if ('projectId' in a && 'projectId' in b) return a.projectId === b.projectId
  return false
}

export function FilesPanelHost({ host, store, target, visible = true, executionPhase, ...rest }: FilesPanelHostProps) {
  const hostId = target.session?.hostId ?? target.project?.hostId ?? target.hostId
  const sessionId = target.session?.sessionId
  const projectId = target.project?.projectId
  const root: WorkspaceRef | undefined = useMemo(
    () => (sessionId ? { hostId, sessionId } : projectId ? { hostId, projectId } : undefined),
    [hostId, sessionId, projectId],
  )
  const rootKey = root ? JSON.stringify(root) : ''
  const lastRefreshAt = useRef(0)

  const triggerRefresh = useMemo(
    () => (opts?: { force?: boolean }) => {
      if (!root) return
      const now = Date.now()
      if (!opts?.force && now - lastRefreshAt.current < FOCUS_REFRESH_DEDUP_MS) return
      lastRefreshAt.current = now
      void store.refreshActiveIfChanged(root, opts)
    },
    [store, root],
  )

  // 时机 1：builtin:files Tab 切回可见时校验活动 Tab
  const prevVisibleRef = useRef(visible)
  useEffect(() => {
    const wasVisible = prevVisibleRef.current
    prevVisibleRef.current = visible
    if (visible && !wasVisible && root) {
      triggerRefresh()
    }
  }, [visible, root, triggerRefresh])

  // 时机 2：窗口重新聚焦或页面切回前台时校验活动 Tab
  useEffect(() => {
    if (!visible || !root) return
    const onFocus = () => {
      triggerRefresh()
    }
    const onVisibility = () => {
      if (!document.hidden) triggerRefresh()
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [visible, root, triggerRefresh])

  // 时机 3：当前会话 executionPhase 从 running 转为 idle 时校验活动 Tab
  const prevPhaseRef = useRef<{ rootKey: string; phase?: SessionExecutionPhase }>({
    rootKey,
    phase: executionPhase,
  })
  useEffect(() => {
    const prev = prevPhaseRef.current
    prevPhaseRef.current = { rootKey, phase: executionPhase }
    if (prev.rootKey !== rootKey) return
    if (prev.phase === 'running' && executionPhase === 'idle' && visible && root) {
      triggerRefresh({ force: true })
    }
  }, [rootKey, executionPhase, visible, root, triggerRefresh])

  // 时机 4（P3）：Host 支持 watch 能力时，在面板可见期间订阅实时文件变更事件并在隐藏/卸载/切换会话时释放监听
  useEffect(() => {
    if (!visible || !root || !host) return
    let disposed = false
    let watchId: string | undefined
    let unsubscribe: (() => void) | undefined

    const start = async () => {
      try {
        const capabilities = await host.capabilities()
        if (disposed || !capabilities.fileOperations?.includes('watch')) return
        if (typeof host.files.watch !== 'function' || typeof host.files.unwatch !== 'function') return

        const filter = sessionId ? { sessionId } : projectId ? { projectId } : {}
        const releaseEvents = await host.events.subscribe(filter, (event) => {
          if (disposed || event.type !== 'files' || !isFileChangeEvent(event.value)) return
          const change = event.value
          const matchedByRoot = matchesWorkspaceRef(change.root, root)
          const matchedByScope =
            (sessionId !== undefined && event.sessionId === sessionId) ||
            (sessionId === undefined && projectId !== undefined && event.projectId === projectId)
          if (!matchedByRoot && !matchedByScope) return
          void store.handleExternalFileChanges(root, change.paths, change.overflow)
        })
        if (disposed) {
          releaseEvents()
          return
        }
        unsubscribe = releaseEvents

        const watched = await host.files.watch(root)
        if (disposed) {
          void host.files.unwatch(watched.watchId).catch(() => {})
          return
        }
        watchId = watched.watchId
      } catch {
        // 旧 Host 或网络瞬断时静默降级，继续沿用聚焦/切回/idle 校验。
      }
    }

    void start()

    return () => {
      disposed = true
      const release = unsubscribe
      unsubscribe = undefined
      release?.()
      const activeWatchId = watchId
      watchId = undefined
      if (activeWatchId) {
        void host.files.unwatch(activeWatchId).catch(() => {})
      }
    }
  }, [host, store, visible, root, rootKey, sessionId, projectId])

  return <FilesPanel store={store} target={target} visible={visible} {...rest} />
}
