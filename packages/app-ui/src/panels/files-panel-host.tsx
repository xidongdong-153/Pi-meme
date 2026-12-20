import { useEffect, useMemo, useRef } from 'react'
import type { SessionExecutionPhase } from '@pi-meme/contracts/pi'
import type { WorkspaceRef } from '@pi-meme/contracts/app-host'
import { FilesPanel, type FilesPanelProps } from '@pi-meme/file-directory/ui/files-panel'

export type FilesPanelHostProps = FilesPanelProps & {
  executionPhase?: SessionExecutionPhase
}

const FOCUS_REFRESH_DEDUP_MS = 250

export function FilesPanelHost({ store, target, visible = true, executionPhase, ...rest }: FilesPanelHostProps) {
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
    () => () => {
      if (!root) return
      const now = Date.now()
      if (now - lastRefreshAt.current < FOCUS_REFRESH_DEDUP_MS) return
      lastRefreshAt.current = now
      void store.refreshActiveIfChanged(root)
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
      triggerRefresh()
    }
  }, [rootKey, executionPhase, visible, root, triggerRefresh])

  return <FilesPanel store={store} target={target} visible={visible} {...rest} />
}
