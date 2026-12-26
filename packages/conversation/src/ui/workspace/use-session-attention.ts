import { useEffect, useRef } from 'react'
import type { WorkspaceBridge } from '@pi-meme/contracts/desktop'
import type { PiMessage } from '@pi-meme/contracts/pi'
import type { SessionAttention, PiSessionsSnapshot } from '@pi-meme/contracts/sessions'

const SUPPRESSED_UNREAD_STORAGE_KEY = 'pi-meme:manual-unread-suppressed'

function readSuppressedUnread(scope: string): string | undefined {
  try {
    const raw = window.sessionStorage.getItem(SUPPRESSED_UNREAD_STORAGE_KEY)
    if (!raw) return undefined
    const parsed = JSON.parse(raw) as { scope?: unknown; key?: unknown }
    return parsed.scope === scope && typeof parsed.key === 'string' ? parsed.key : undefined
  } catch {
    return undefined
  }
}

function writeSuppressedUnread(scope: string, key: string) {
  try {
    window.sessionStorage.setItem(SUPPRESSED_UNREAD_STORAGE_KEY, JSON.stringify({ scope, key }))
  } catch {
    // 忽略受限环境下的 sessionStorage 写入失败
  }
}

function clearSuppressedUnread(expectedScope?: string) {
  try {
    if (!expectedScope) {
      window.sessionStorage.removeItem(SUPPRESSED_UNREAD_STORAGE_KEY)
      return
    }
    const raw = window.sessionStorage.getItem(SUPPRESSED_UNREAD_STORAGE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw) as { scope?: unknown }
    if (parsed.scope === expectedScope) window.sessionStorage.removeItem(SUPPRESSED_UNREAD_STORAGE_KEY)
  } catch {
    // 忽略受限环境下的 sessionStorage 访问失败
  }
}

/** 仅确认当前正文已呈现的 Host 内容版本；未读状态始终取 Host 返回值。 */
export function useSessionAttention(
  snapshot: PiSessionsSnapshot | null,
  hostId: string,
  viewedPath: string | undefined,
  visible: boolean,
  running: boolean,
  {
    bridge,
    sessionId,
    messages,
    inputRequestIds,
    attention,
    connected,
    onAttention,
  }: {
    bridge: Pick<WorkspaceBridge, 'markSessionRead'>
    sessionId?: string
    messages: PiMessage[]
    inputRequestIds: string[]
    attention?: SessionAttention
    connected: boolean
    onAttention: (value: SessionAttention) => void
  },
) {
  const summary = viewedPath
    ? [
        ...(snapshot?.recents ?? []),
        ...(snapshot?.standaloneSessions ?? []),
        ...(snapshot?.projects.flatMap((project) => project.sessions) ?? []),
      ].find((entry) => entry.path === viewedPath)?.attention
    : undefined
  const matches = (value: SessionAttention | undefined) =>
    value?.session.hostId === hostId && value.session.sessionId === sessionId
  const current =
    matches(summary) && (!matches(attention) || summary!.revision >= attention!.revision)
      ? summary
      : matches(attention)
        ? attention
        : undefined
  const source = current?.completionSource
  const completionToken =
    !running &&
    current?.unread &&
    source &&
    messages.some(
      (message) => message.sourceEntry?.id === source.id && message.sourceEntry.revision === source.revision,
    )
      ? current.completionToken
      : undefined
  const clearManualUnread = Boolean(!running && current?.unread && !source && !current.completionToken)
  const observedInputs = current?.inputUnread
    ? [...new Set(inputRequestIds.filter((id) => current.inputRequestIds.includes(id)))].sort()
    : []
  const observation = JSON.stringify({ completionToken, inputRequestIds: observedInputs })
  const scope = JSON.stringify([hostId, sessionId])
  const currentUnread = current?.unread
  const unreadKey = current ? (current.completionToken ?? '__manual__') : undefined
  const attempts = useRef<{
    scope: string
    pending: Map<string, Promise<SessionAttention>>
    confirmed: Map<string, SessionAttention>
    lastUnread?: boolean
    lastToken?: string
    suppressedKey?: string
  }>({
    scope,
    pending: new Map(),
    confirmed: new Map(),
    suppressedKey: hostId && sessionId ? readSuppressedUnread(scope) : undefined,
  })

  useEffect(() => {
    if (attempts.current.scope !== scope) {
      attempts.current = {
        scope,
        pending: new Map(),
        confirmed: new Map(),
        suppressedKey: hostId && sessionId ? readSuppressedUnread(scope) : undefined,
      }
    }
    if (!visible || !viewedPath || !connected || !hostId || !sessionId) return
    // 切换到其他会话后清除原会话的抑制标记，确保切回原会话时恢复自动已读。
    if (!readSuppressedUnread(scope)) clearSuppressedUnread()
    const state = attempts.current
    if (unreadKey !== undefined) {
      if (state.lastUnread === false && currentUnread === true && state.lastToken === unreadKey) {
        state.suppressedKey = unreadKey
        writeSuppressedUnread(scope, unreadKey)
        state.confirmed.clear()
      } else if (currentUnread === false || (state.suppressedKey && state.suppressedKey !== unreadKey)) {
        state.suppressedKey = undefined
        clearSuppressedUnread(scope)
      }
      state.lastUnread = currentUnread
      state.lastToken = unreadKey
    }
    const suppressed = unreadKey !== undefined && state.suppressedKey === unreadKey
    const parsed = JSON.parse(observation) as { completionToken?: string; inputRequestIds: string[] }
    const observed = suppressed ? { inputRequestIds: parsed.inputRequestIds } : parsed
    const allowClearManual = !suppressed && clearManualUnread
    if (!observed.completionToken && !observed.inputRequestIds.length && !allowClearManual) return
    const requestKey = `${JSON.stringify(observed)}#${allowClearManual ? 'manual' : 'normal'}`
    let active = true
    let waiting = false
    let notified = false
    let failures = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let frame: number | undefined
    const mark = async () => {
      if (!active || waiting || notified || document.hidden || !document.hasFocus()) return
      waiting = true
      try {
        let result = state.confirmed.get(requestKey)
        if (!result) {
          let pending = state.pending.get(requestKey)
          if (!pending) {
            const request = bridge.markSessionRead({ hostId, sessionId }, observed).then((value) => {
              if (value.session.hostId !== hostId || value.session.sessionId !== sessionId)
                throw new Error('已读响应的会话身份不匹配')
              state.confirmed.set(requestKey, value)
              return value
            })
            pending = request.finally(() => {
              if (state.pending.get(requestKey) === pending) state.pending.delete(requestKey)
            })
            state.pending.set(requestKey, pending)
          }
          // effect 关闭不取消已发送业务；接替者等待同一请求，再接管成功通知或有限重试。
          result = await pending
        }
        if (active) {
          notified = true
          onAttention(result)
        }
      } catch {
        // 有限退避；失焦、切换或离开正文后取消，恢复焦点与重连可再次尝试。
        if (active && failures < 3 && !document.hidden && document.hasFocus()) {
          timer = setTimeout(() => void mark(), [1000, 3000, 10000][failures++])
        }
      } finally {
        waiting = false
      }
    }
    const resume = () => {
      if (timer) clearTimeout(timer)
      timer = undefined
      if (frame !== undefined) cancelAnimationFrame(frame)
      if (document.hidden || !document.hasFocus()) return
      failures = 0
      // 等待提交后的绘制机会，不能在正文尚未呈现时消费侧栏的新状态。
      frame = requestAnimationFrame(() => void mark())
    }
    resume()
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('focus', resume)
    window.addEventListener('blur', resume)
    return () => {
      active = false
      if (timer) clearTimeout(timer)
      if (frame !== undefined) cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('focus', resume)
      window.removeEventListener('blur', resume)
    }
  }, [
    bridge,
    clearManualUnread,
    connected,
    currentUnread,
    hostId,
    observation,
    onAttention,
    scope,
    sessionId,
    unreadKey,
    viewedPath,
    visible,
  ])

  return snapshot
}
