import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DesktopBridge, Snapshot } from '@pi-meme/contracts/desktop'
import type { FileSelectionInput } from '@pi-meme/contracts/file-references'

export type SideChatEntry = {
  scopeKey: string
  open: boolean
  persisted: boolean
  sessionKey?: string
  sourceSessionKey?: string
  sourceSessionId?: string
  draft: string
  references: FileSelectionInput[]
  appendDraft?: { references: FileSelectionInput[]; seq: number }
  creationError: string
  closing: boolean
  closeError: string
}

function createSideChatEntry(scopeKey: string, sourceSessionKey?: string, persisted = false): SideChatEntry {
  return {
    scopeKey,
    open: false,
    persisted,
    sourceSessionKey,
    draft: '',
    references: [],
    creationError: '',
    closing: false,
    closeError: '',
  }
}

export function useSideChats({
  bridge,
  hostId,
  currentScopeKey,
  currentSourceSessionKey,
  currentScopePersisted,
  currentScopeSettled,
}: {
  bridge: DesktopBridge
  hostId?: string
  currentScopeKey: string
  currentSourceSessionKey?: string
  currentScopePersisted: boolean
  currentScopeSettled: boolean
}) {
  const [entries, setEntries] = useState<Record<string, SideChatEntry>>({})
  const entriesRef = useRef(entries)
  entriesRef.current = entries

  const currentScopeRef = useRef(currentScopeKey)
  currentScopeRef.current = currentScopeKey
  const currentSourceRef = useRef(currentSourceSessionKey)
  currentSourceRef.current = currentSourceSessionKey
  const currentPersistedRef = useRef(currentScopePersisted)
  currentPersistedRef.current = currentScopePersisted

  const bridgeRef = useRef(bridge)
  bridgeRef.current = bridge
  const bridgeEpoch = useRef(0)

  const openingByScope = useRef(new Map<string, Promise<Snapshot>>())
  const closingScopes = useRef(new Set<string>())
  const discardedScopes = useRef(new Set<string>())
  const revisionByScope = useRef(new Map<string, number>())
  const activeScopeHolders = useRef(new Set<{ current: string }>())
  const scopeTrackerRef = useRef<{ scopeKey: string; persisted: boolean }>({
    scopeKey: currentScopeKey,
    persisted: currentScopePersisted,
  })
  const appendSeq = useRef(0)
  const scopedBridges = useRef(new Map<string, DesktopBridge>())
  const scopedBridgeOwner = useRef(bridge)

  if (scopedBridgeOwner.current !== bridge) {
    scopedBridgeOwner.current = bridge
    scopedBridges.current.clear()
  }

  // 在同作用域内主会话一旦开始发送/持久化，立即同步记录，防止紧接着切会话时误判为未保存草稿。
  if (scopeTrackerRef.current.scopeKey === currentScopeKey && currentScopePersisted) {
    scopeTrackerRef.current.persisted = true
  }

  const getBridge = useCallback(
    (sessionKey: string): DesktopBridge | undefined => {
      if (!bridge.scopeSession) return undefined
      const cached = scopedBridges.current.get(sessionKey)
      if (cached) return cached
      const scoped = bridge.scopeSession(sessionKey)
      scopedBridges.current.set(sessionKey, scoped)
      return scoped
    },
    [bridge],
  )

  useEffect(() => {
    bridgeEpoch.current += 1
    const epoch = bridgeEpoch.current
    openingByScope.current.clear()
    closingScopes.current.clear()
    discardedScopes.current.clear()
    revisionByScope.current.clear()
    activeScopeHolders.current.clear()
    scopedBridges.current.clear()
    scopeTrackerRef.current = {
      scopeKey: currentScopeRef.current,
      persisted: currentPersistedRef.current,
    }
    setEntries({})

    let current = true
    const recover = async () => {
      if (bridge.listTemporarySessions) {
        const list = await bridge.listTemporarySessions()
        if (!current || epoch !== bridgeEpoch.current || !list.length) return
        setEntries((prev) => {
          let changed = false
          const next = { ...prev }
          for (const item of list) {
            const key = item.sessionKey || item.snapshot?.connection.sessionKey
            if (!key) continue
            const targetScope = item.sourceSessionId ?? item.sourceSessionKey
            if (!targetScope) continue
            if ((revisionByScope.current.get(targetScope) ?? 0) > 0) continue
            if (next[targetScope]?.open || next[targetScope]?.closing) continue
            const matchesCurrent =
              targetScope === currentScopeRef.current ||
              (Boolean(currentSourceRef.current) && item.sourceSessionKey === currentSourceRef.current)
            next[targetScope] = {
              scopeKey: targetScope,
              open: true,
              persisted: matchesCurrent ? currentPersistedRef.current : true,
              sessionKey: key,
              sourceSessionKey: item.sourceSessionKey,
              sourceSessionId: item.sourceSessionId,
              draft: '',
              references: [],
              creationError: '',
              closing: false,
              closeError: '',
            }
            changed = true
          }
          return changed ? next : prev
        })
        return
      }
      if (!bridge.getTemporarySession) return
      const snapshot = await bridge.getTemporarySession()
      if (!current || epoch !== bridgeEpoch.current || !snapshot?.connection.sessionKey) return
      const targetScope = currentScopeRef.current
      if (!targetScope || (revisionByScope.current.get(targetScope) ?? 0) > 0) return
      setEntries((prev) =>
        prev[targetScope]?.open || prev[targetScope]?.closing
          ? prev
          : {
              ...prev,
              [targetScope]: {
                scopeKey: targetScope,
                open: true,
                persisted: currentPersistedRef.current,
                sessionKey: snapshot.connection.sessionKey,
                sourceSessionKey: currentSourceRef.current,
                draft: '',
                references: [],
                creationError: '',
                closing: false,
                closeError: '',
              },
            },
      )
    }

    void recover().catch(() => {})
    return () => {
      current = false
    }
  }, [bridge])

  const clearScopes = useCallback((keys: readonly string[]) => {
    const keySet = new Set(keys.filter(Boolean))
    if (!keySet.size) return
    setEntries((prev) => {
      let changed = false
      const next = { ...prev }
      for (const [scopeKey, entry] of Object.entries(prev)) {
        if (
          keySet.has(scopeKey) ||
          (entry.sourceSessionKey && keySet.has(entry.sourceSessionKey)) ||
          (entry.sourceSessionId && keySet.has(entry.sourceSessionId))
        ) {
          delete next[scopeKey]
          if (entry.sessionKey) scopedBridges.current.delete(entry.sessionKey)
          openingByScope.current.delete(scopeKey)
          closingScopes.current.delete(scopeKey)
          revisionByScope.current.delete(scopeKey)
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [])

  useEffect(() => {
    const onWorkspaceBound = (event: Event) => {
      const detail = (event as CustomEvent<{ hostId: string; from: string; to: string }>).detail
      if (!detail?.hostId || !detail.from || !detail.to || detail.from === detail.to) return
      if (hostId && detail.hostId !== hostId) return
      const { from, to } = detail

      if (openingByScope.current.has(from) && !openingByScope.current.has(to)) {
        openingByScope.current.set(to, openingByScope.current.get(from)!)
        openingByScope.current.delete(from)
      }
      if (closingScopes.current.has(from)) {
        closingScopes.current.add(to)
        closingScopes.current.delete(from)
      }
      if (discardedScopes.current.has(from)) {
        discardedScopes.current.add(to)
        discardedScopes.current.delete(from)
      }
      if (revisionByScope.current.has(from)) {
        revisionByScope.current.set(
          to,
          Math.max(revisionByScope.current.get(from) ?? 0, revisionByScope.current.get(to) ?? 0),
        )
        revisionByScope.current.delete(from)
      }
      for (const holder of activeScopeHolders.current) {
        if (holder.current === from) holder.current = to
      }
      // 草稿转正/解析绑定时同步迁移作用域跟踪器，避免后续 render 误判为“离开未保存草稿”。
      if (scopeTrackerRef.current.scopeKey === from) {
        scopeTrackerRef.current = { ...scopeTrackerRef.current, scopeKey: to }
      }

      setEntries((prev) => {
        const sourceEntry = prev[from]
        if (!sourceEntry) return prev
        const next = { ...prev }
        delete next[from]
        const targetEntry = prev[to]
        next[to] = targetEntry
          ? {
              ...sourceEntry,
              ...targetEntry,
              scopeKey: to,
              open: targetEntry.open || sourceEntry.open,
              persisted: targetEntry.persisted || sourceEntry.persisted,
              sessionKey: targetEntry.sessionKey ?? sourceEntry.sessionKey,
              sourceSessionKey: targetEntry.sourceSessionKey ?? sourceEntry.sourceSessionKey,
              sourceSessionId: to,
              draft: targetEntry.draft || sourceEntry.draft,
              references:
                targetEntry.references.length || sourceEntry.references.length
                  ? [...sourceEntry.references, ...targetEntry.references]
                  : [],
              appendDraft: targetEntry.appendDraft ?? sourceEntry.appendDraft,
              closing: targetEntry.closing || sourceEntry.closing,
              closeError: targetEntry.closeError || sourceEntry.closeError,
              creationError: targetEntry.sessionKey ? '' : targetEntry.creationError || sourceEntry.creationError,
            }
          : {
              ...sourceEntry,
              scopeKey: to,
              sourceSessionId: to,
            }
        return next
      })
    }

    const onSessionsDeleted = (event: Event) => {
      const detail = (event as CustomEvent<{ hostId: string; sessionIds: string[] }>).detail
      if (!detail?.hostId || !Array.isArray(detail.sessionIds)) return
      if (hostId && detail.hostId !== hostId) return
      clearScopes(detail.sessionIds)
    }

    window.addEventListener('pi-meme:workspace-bound', onWorkspaceBound)
    window.addEventListener('pi-meme:sessions-deleted', onSessionsDeleted)
    return () => {
      window.removeEventListener('pi-meme:workspace-bound', onWorkspaceBound)
      window.removeEventListener('pi-meme:sessions-deleted', onSessionsDeleted)
    }
  }, [hostId, clearScopes])

  const resolveTargetScope = useCallback((scopeKey?: string) => {
    if (scopeKey) return scopeKey
    if (currentScopeRef.current in entriesRef.current) return currentScopeRef.current
    if (currentSourceRef.current) {
      const matched = Object.values(entriesRef.current).find(
        (entry) => entry.sourceSessionKey === currentSourceRef.current,
      )
      if (matched) return matched.scopeKey
    }
    return currentScopeRef.current
  }, [])

  const open = useCallback(
    (scopeKey?: string, sourceSessionKey?: string) => {
      const initialScope = resolveTargetScope(scopeKey)
      if (!initialScope) return
      const existing = entriesRef.current[initialScope]
      if (
        existing?.sessionKey ||
        openingByScope.current.has(initialScope) ||
        existing?.closing ||
        closingScopes.current.has(initialScope)
      ) {
        return
      }

      const holder = { current: initialScope }
      const revision = (revisionByScope.current.get(initialScope) ?? 0) + 1
      revisionByScope.current.set(initialScope, revision)
      const source = sourceSessionKey ?? currentSourceRef.current ?? existing?.sourceSessionKey
      const persisted = initialScope === currentScopeRef.current ? currentPersistedRef.current : true
      const activeBridge = bridgeRef.current

      setEntries((prev) => ({
        ...prev,
        [holder.current]: {
          ...(prev[holder.current] ?? createSideChatEntry(holder.current, source, persisted)),
          scopeKey: holder.current,
          open: true,
          persisted: prev[holder.current]?.persisted || persisted,
          sourceSessionKey: source ?? prev[holder.current]?.sourceSessionKey,
          creationError: '',
        },
      }))

      if (!source || !activeBridge.openTemporarySession || !activeBridge.scopeSession) {
        setEntries((prev) => {
          const entry = prev[holder.current]
          if (!entry) return prev
          return {
            ...prev,
            [holder.current]: { ...entry, creationError: '当前服务尚未准备好临时聊天，请稍后重试。' },
          }
        })
        return
      }

      const epoch = bridgeEpoch.current
      const pending = activeBridge.openTemporarySession(source)
      openingByScope.current.set(holder.current, pending)
      activeScopeHolders.current.add(holder)

      void pending
        .then(
          (snapshot) => {
            if (epoch !== bridgeEpoch.current) return
            const targetScope = holder.current
            if (revisionByScope.current.get(targetScope) !== revision || closingScopes.current.has(targetScope)) return
            if (!snapshot.connection.sessionKey) throw new Error('服务未返回临时会话标识')
            setEntries((prev) => {
              const entry = prev[targetScope]
              if (!entry?.open) return prev
              return {
                ...prev,
                [targetScope]: { ...entry, sessionKey: snapshot.connection.sessionKey, creationError: '' },
              }
            })
          },
          (cause: unknown) => {
            if (epoch !== bridgeEpoch.current) return
            const targetScope = holder.current
            if (revisionByScope.current.get(targetScope) !== revision || closingScopes.current.has(targetScope)) return
            setEntries((prev) => {
              const entry = prev[targetScope]
              if (!entry?.open) return prev
              return {
                ...prev,
                [targetScope]: { ...entry, creationError: `无法创建临时聊天：${String(cause)}` },
              }
            })
          },
        )
        .catch((cause: unknown) => {
          if (epoch !== bridgeEpoch.current) return
          const targetScope = holder.current
          if (revisionByScope.current.get(targetScope) !== revision || closingScopes.current.has(targetScope)) return
          setEntries((prev) => {
            const entry = prev[targetScope]
            if (!entry?.open) return prev
            return {
              ...prev,
              [targetScope]: { ...entry, creationError: String(cause) },
            }
          })
        })
        .finally(() => {
          activeScopeHolders.current.delete(holder)
          if (epoch !== bridgeEpoch.current) return
          if (openingByScope.current.get(holder.current) === pending) {
            openingByScope.current.delete(holder.current)
          }
        })
    },
    [resolveTargetScope],
  )

  const close = useCallback(
    async (scopeKey?: string, options?: { forceDiscard?: boolean }): Promise<boolean> => {
      const initialScope = resolveTargetScope(scopeKey)
      if (!initialScope) return true
      if (options?.forceDiscard) discardedScopes.current.add(initialScope)
      if (closingScopes.current.has(initialScope)) return false

      const holder = { current: initialScope }
      const revision = (revisionByScope.current.get(initialScope) ?? 0) + 1
      revisionByScope.current.set(initialScope, revision)
      closingScopes.current.add(initialScope)
      activeScopeHolders.current.add(holder)
      const epoch = bridgeEpoch.current
      const activeBridge = bridgeRef.current

      setEntries((prev) => {
        const entry = prev[holder.current]
        if (!entry) return prev
        return {
          ...prev,
          [holder.current]: { ...entry, closing: true, closeError: '' },
        }
      })

      try {
        const initialEntry = entriesRef.current[holder.current]
        let key = initialEntry?.sessionKey
        const opening = openingByScope.current.get(holder.current)
        if (opening) key = (await opening.catch(() => null))?.connection.sessionKey ?? key
        const latestEntry = entriesRef.current[holder.current]
        const source = latestEntry?.sourceSessionKey ?? initialEntry?.sourceSessionKey
        if (!key && source && activeBridge.getTemporarySession) {
          key = (await activeBridge.getTemporarySession(source).catch(() => null))?.connection.sessionKey
        }
        if (key) {
          if (!activeBridge.closeTemporarySession) throw new Error('当前服务不支持关闭临时聊天')
          await activeBridge.closeTemporarySession(key)
          scopedBridges.current.delete(key)
        }
        if (epoch === bridgeEpoch.current) {
          const targetScope = holder.current
          setEntries((prev) => {
            if (!(targetScope in prev)) return prev
            const next = { ...prev }
            delete next[targetScope]
            return next
          })
        }
        return true
      } catch (cause) {
        if (epoch === bridgeEpoch.current) {
          const targetScope = holder.current
          const shouldDiscard = Boolean(options?.forceDiscard || discardedScopes.current.has(targetScope))
          setEntries((prev) => {
            const entry = prev[targetScope]
            if (!entry) return prev
            if (shouldDiscard) {
              if (entry.sessionKey) scopedBridges.current.delete(entry.sessionKey)
              const next = { ...prev }
              delete next[targetScope]
              return next
            }
            return {
              ...prev,
              [targetScope]: { ...entry, closing: false, closeError: String(cause) },
            }
          })
        }
        return false
      } finally {
        activeScopeHolders.current.delete(holder)
        closingScopes.current.delete(holder.current)
        discardedScopes.current.delete(holder.current)
      }
    },
    [resolveTargetScope],
  )

  useEffect(() => {
    const previous = scopeTrackerRef.current
    if (previous.scopeKey === currentScopeKey) {
      if (currentScopePersisted || currentScopeSettled) {
        previous.persisted = currentScopePersisted
        const matched =
          currentScopeKey in entriesRef.current
            ? entriesRef.current[currentScopeKey]
            : currentSourceSessionKey
              ? Object.values(entriesRef.current).find((entry) => entry.sourceSessionKey === currentSourceSessionKey)
              : undefined
        const matchedScope = matched?.scopeKey
        if (matchedScope) {
          const existing = entriesRef.current[matchedScope]
          if (existing && existing.persisted !== currentScopePersisted) {
            setEntries((prev) => {
              const entry = prev[matchedScope]
              if (!entry || entry.persisted === currentScopePersisted) return prev
              return { ...prev, [matchedScope]: { ...entry, persisted: currentScopePersisted } }
            })
          }
        }
      }
      return
    }

    scopeTrackerRef.current = {
      scopeKey: currentScopeKey,
      persisted: currentScopePersisted,
    }

    const abandonedScope = previous.scopeKey
    const abandonedEntry = entriesRef.current[abandonedScope]
    const hasAbandonedSideChat = Boolean(abandonedEntry || openingByScope.current.has(abandonedScope))
    const wasPersisted = Boolean(previous.persisted || abandonedEntry?.persisted)

    if (abandonedScope && hasAbandonedSideChat && !wasPersisted) {
      if (hostId) {
        window.dispatchEvent(
          new CustomEvent('pi-meme:workspace-discarded', {
            detail: { hostId, sessionIds: [abandonedScope] },
          }),
        )
      }
      void close(abandonedScope, { forceDiscard: true })
    }
  }, [currentScopeKey, currentSourceSessionKey, currentScopePersisted, currentScopeSettled, hostId, close])

  const setDraft = useCallback(
    (draft: string, scopeKey?: string) => {
      const targetScope = resolveTargetScope(scopeKey)
      if (!targetScope) return
      setEntries((prev) => {
        const entry = prev[targetScope]
        if (!entry) return prev
        return { ...prev, [targetScope]: { ...entry, draft } }
      })
    },
    [resolveTargetScope],
  )

  const ask = useCallback(
    (references: FileSelectionInput[], scopeKey?: string, sourceSessionKey?: string) => {
      if (!references.length) return
      const targetScope = resolveTargetScope(scopeKey)
      if (!targetScope) return
      const source = sourceSessionKey ?? currentSourceRef.current
      const existing = entriesRef.current[targetScope]

      if (!existing || !existing.open) {
        const persisted = targetScope === currentScopeRef.current ? currentPersistedRef.current : true
        setEntries((prev) => {
          const current = prev[targetScope] ?? createSideChatEntry(targetScope, source, persisted)
          return {
            ...prev,
            [targetScope]: {
              ...current,
              scopeKey: targetScope,
              persisted: current.persisted || persisted,
              sourceSessionKey: current.sourceSessionKey ?? source,
              references: [...current.references, ...references],
            },
          }
        })
        open(targetScope, source)
        return
      }

      if (!existing.sessionKey) {
        setEntries((prev) => {
          const current = prev[targetScope]
          if (!current) return prev
          return {
            ...prev,
            [targetScope]: {
              ...current,
              references: [...current.references, ...references],
            },
          }
        })
        if (existing.creationError && !openingByScope.current.has(targetScope) && !existing.closing) {
          open(targetScope, source)
        }
        return
      }

      appendSeq.current += 1
      const seq = appendSeq.current
      setEntries((prev) => {
        const current = prev[targetScope]
        if (!current) return prev
        return {
          ...prev,
          [targetScope]: {
            ...current,
            appendDraft: { references, seq },
          },
        }
      })
    },
    [open, resolveTargetScope],
  )

  const currentEntry = useMemo(() => {
    const direct = entries[currentScopeKey]
    if (direct) return direct
    if (!currentSourceSessionKey) return undefined
    return Object.values(entries).find((entry) => entry.sourceSessionKey === currentSourceSessionKey)
  }, [entries, currentScopeKey, currentSourceSessionKey])

  const sessions = useMemo(() => Object.values(entries).filter((entry) => Boolean(entry.sessionKey)), [entries])

  return {
    entries,
    sessions,
    current: currentEntry,
    getBridge,
    open,
    close,
    setDraft,
    ask,
    clearScopes,
  }
}
