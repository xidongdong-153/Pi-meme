import { useCallback, useEffect, useRef, useState } from 'react'
import type { HostApi, MutationOptions, SessionRef } from '@pi-meme/contracts/app-host'
import type { Connection, DesktopBridge } from '@pi-meme/contracts/desktop'
import type { SwarmApi, SwarmEvent, SwarmPost, SwarmSnapshot } from '@pi-meme/contracts/swarm'

export function useSwarmConnection(bridge: DesktopBridge) {
  const [connection, setConnection] = useState<Connection>()
  useEffect(() => {
    let active = true
    let observed = false
    const off = bridge.onConnection((value) => {
      observed = true
      setConnection(value)
    })
    void bridge.getConnection().then(
      (value) => {
        if (active && !observed) {
          setConnection(value)
        }
      },
      () => {},
    )
    return () => {
      active = false
      off()
    }
  }, [bridge])
  return connection
}

export type SwarmFeed = {
  snapshot?: SwarmSnapshot
  resolved: boolean
  error: string
  refresh: () => void
  accept: (snapshot: SwarmSnapshot) => void
  acceptPost: (teamId: string, post: SwarmPost) => void
}

export function useSwarmFeed({
  api,
  events,
  session,
  connected,
  visible,
}: {
  api?: SwarmApi
  events?: HostApi['events']
  session?: SessionRef
  connected: boolean
  visible: boolean
}): SwarmFeed {
  const sessionKey = session ? `${session.hostId}:${session.sessionId}` : ''
  const [view, setView] = useState<{ sessionKey: string; snapshot?: SwarmSnapshot; resolved: boolean; error: string }>({
    sessionKey,
    resolved: false,
    error: '',
  })
  if (view.sessionKey !== sessionKey) {
    setView({ sessionKey, resolved: false, error: '' })
  }
  const activeView = view.sessionKey === sessionKey ? view : { sessionKey, resolved: false, error: '' }
  const request = useRef<() => void>(undefined)
  const refresh = useCallback(() => request.current?.(), [])
  const accept = useCallback(
    (snapshot: SwarmSnapshot) => {
      setView((current) => {
        if (current.sessionKey !== sessionKey) return { sessionKey, snapshot, resolved: true, error: '' }
        const previous = current.snapshot
        if (previous?.team.teamId !== snapshot.team.teamId) {
          return { sessionKey, snapshot, resolved: true, error: '' }
        }
        if (previous.latestSeq > snapshot.latestSeq) {
          return current
        }
        const latestPost = snapshot.posts.at(-1)?.seq ?? 0
        const confirmedPosts = previous.posts.filter((post) => post.seq > latestPost)
        return {
          sessionKey,
          snapshot: confirmedPosts.length ? { ...snapshot, posts: [...snapshot.posts, ...confirmedPosts] } : snapshot,
          resolved: true,
          error: '',
        }
      })
    },
    [sessionKey],
  )
  const acceptPost = useCallback(
    (teamId: string, post: SwarmPost) => {
      setView((current) => {
        if (current.sessionKey !== sessionKey) return current
        const snapshot = current.snapshot
        if (snapshot?.team.teamId !== teamId || snapshot.posts.some((entry) => entry.postId === post.postId)) {
          return current
        }
        return {
          ...current,
          snapshot: { ...snapshot, posts: [...snapshot.posts, post].sort((a, b) => a.seq - b.seq) },
        }
      })
    },
    [sessionKey],
  )

  useEffect(() => {
    if (!api || !session || !visible || !connected) {
      return
    }
    let active = true
    let subscribed = false
    let unsubscribe: (() => void) | undefined
    let reading = false
    let queued = false
    const sync = async () => {
      queued = true
      if (reading) {
        return
      }
      reading = true
      while (queued) {
        if (!active) {
          break
        }
        queued = false
        try {
          const snapshot = await api.get(session)
          if (active) {
            if (snapshot) {
              accept(snapshot)
            } else {
              setView({ sessionKey, resolved: true, error: '' })
            }
          }
        } catch (cause) {
          if (active) {
            setView((current) => ({ ...current, sessionKey, error: String(cause) }))
          }
        }
      }
      reading = false
    }

    request.current = () => void sync()
    void sync()
    void events
      ?.subscribe({ sessionId: session.sessionId }, (event) => {
        if (active && (event.type === 'swarm' || event.type === 'resync')) {
          void sync()
        }
      })
      .then(
        (off) => {
          if (!active) {
            off()
            return
          }
          unsubscribe = off
          subscribed = true
          void sync()
        },
        () => {},
      )
    const onFocus = () => void sync()
    window.addEventListener('focus', onFocus)
    const fallback = window.setInterval(() => {
      if (!subscribed) {
        void sync()
      }
    }, 10000)
    return () => {
      active = false
      request.current = undefined
      unsubscribe?.()
      window.removeEventListener('focus', onFocus)
      window.clearInterval(fallback)
    }
  }, [api, events, session, sessionKey, connected, visible, accept])

  return {
    snapshot: activeView.snapshot,
    resolved: activeView.resolved,
    error: activeView.error,
    refresh,
    accept,
    acceptPost,
  }
}

export function useSwarmHistory({
  api,
  session,
  teamId,
  latestSeq,
  enabled,
}: {
  api: SwarmApi
  session: SessionRef
  teamId: string
  latestSeq: number
  enabled: boolean
}) {
  const [history, setHistory] = useState<SwarmEvent[]>([])
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const observed = useRef(0)
  const wanted = useRef(latestSeq)
  const request = useRef<() => void>(undefined)

  useEffect(() => {
    wanted.current = latestSeq
    request.current?.()
  }, [latestSeq])

  useEffect(() => {
    if (!enabled) {
      return
    }
    let active = true
    let reading = false
    const sync = async () => {
      if (reading || observed.current >= wanted.current) {
        return
      }
      reading = true
      try {
        while (observed.current < wanted.current) {
          const afterSeq = observed.current
          const page = await api.read(session, { teamId, afterSeq, limit: 100 })
          if (!active) {
            return
          }
          const entries = page.events
          if (!entries.length || entries.some((entry, index) => entry.seq !== afterSeq + index + 1)) {
            throw new Error('团队历史有缺失，请重新读取。')
          }
          observed.current = entries[entries.length - 1].seq
          setHistory((current) => [...current, ...entries])
          setError('')
        }
      } catch (cause) {
        if (active) {
          setError(String(cause))
        }
      } finally {
        reading = false
      }
    }
    request.current = () => void sync()
    void sync()
    return () => {
      active = false
      request.current = undefined
    }
  }, [api, session, teamId, enabled, attempt])

  return {
    history,
    error,
    loading: enabled && !error && (history.at(-1)?.seq ?? 0) < latestSeq,
    retry: () => {
      setError('')
      setAttempt((revision) => revision + 1)
    },
  }
}

export function useSwarmMutation({ newKeyAfterRejection = false } = {}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(false)
  const previous = useRef<{ signature: string; options: MutationOptions }>(undefined)
  const run = async <T,>(input: unknown, action: (options: MutationOptions) => Promise<T>) => {
    if (active.current) {
      return
    }
    const signature = JSON.stringify(input)
    if (previous.current?.signature !== signature) {
      previous.current = { signature, options: { idempotencyKey: window.crypto.randomUUID() } }
    }
    active.current = true
    setBusy(true)
    setError('')
    try {
      const result = await action(previous.current.options)
      previous.current = undefined
      return result
    } catch (cause) {
      if (
        newKeyAfterRejection &&
        cause instanceof Error &&
        'code' in cause &&
        (cause.code === 'operation-failed' || cause.code === 'failed')
      ) {
        previous.current = undefined
      }
      setError(String(cause))
    } finally {
      active.current = false
      setBusy(false)
    }
  }
  return { busy, error, run }
}
