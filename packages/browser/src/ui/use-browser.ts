import { useCallback, useEffect, useRef, useState } from 'react'
import {
  defaultBrowserProfileId,
  type BrowserAgentActivity,
  type BrowserAnnotation,
  type BrowserBookmark,
  type BrowserCleanupResult,
  type BrowserEvent,
  type BrowserHandoffState,
  type BrowserPlatform,
  type BrowserProfile,
  type BrowserProfileBucket,
  type BrowserSnapshot,
  type BrowserTab,
  type BrowserTabAgentState,
  type BrowserTakeoverState,
  type BrowserWorkspace,
} from '@pi-meme/contracts/browser'

export type BrowserHandoffResumeEvent = Extract<BrowserEvent, { type: 'agent-handoff-resume' }>
export type BrowserHandoffClearEvent = Extract<BrowserEvent, { type: 'agent-handoff-clear' }>
export type BrowserQuoteToChatEvent = Extract<BrowserEvent, { type: 'quote-to-chat' }>

const emptyProfiles: BrowserProfile[] = []
const emptyBookmarks: BrowserBookmark[] = []
const emptyBucket: BrowserProfileBucket = {
  permissions: [],
  history: [],
  searchQueries: [],
  downloads: [],
  bookmarks: [],
}

function agentStateFromHydration(result: {
  activity: BrowserAgentActivity | null
  handoff: BrowserHandoffState | null
  takeover?: BrowserTakeoverState | null
  seq?: number
}): BrowserTabAgentState {
  const seq = Math.max(result.seq ?? 0, result.activity?.seq ?? 0)
  if (result.handoff) {
    return {
      phase: 'handoff',
      label: result.handoff.reason,
      reason: result.handoff.reason,
      actionHint: result.handoff.actionHint,
      resumeHint: result.handoff.resumeHint,
      handoffId: result.handoff.handoffId,
      seq,
    }
  }
  if (result.takeover) {
    return {
      phase: 'user-takeover',
      label: '已由你接管，可交还 Agent',
      handoffId: result.takeover.handoffId,
      seq,
    }
  }
  if (result.activity?.active) {
    return {
      phase: result.activity.phase === 'thinking' ? 'thinking' : 'active',
      label: result.activity.label,
      reason: result.activity.reason,
      actionHint: result.activity.actionHint,
      resumeHint: result.activity.resumeHint,
      handoffId: result.activity.handoffId,
      seq,
    }
  }
  return { phase: 'idle', seq }
}

function sameAgentState(a: BrowserTabAgentState, b: BrowserTabAgentState): boolean {
  return (
    a.phase === b.phase &&
    a.seq === b.seq &&
    a.label === b.label &&
    a.reason === b.reason &&
    a.actionHint === b.actionHint &&
    a.resumeHint === b.resumeHint &&
    a.handoffId === b.handoffId
  )
}

export function useBrowser({
  platform,
  owner,
  active,
  rebindFrom,
  onAnnotation,
  onAnnotationRemove,
  onDiscard,
  onFocusChat,
  onSubmit,
  onSettings,
  onOpen,
  onAbortTask,
  onHandoffResume,
  onHandoffClear,
  onQuoteToChat,
}: {
  platform?: BrowserPlatform
  rebindFrom?: string
  owner: string
  active: boolean
  onAnnotation: (annotation: BrowserAnnotation, added: boolean) => void
  onAnnotationRemove: (id: string) => void
  onDiscard: () => void
  onFocusChat?: () => void
  onSubmit: () => void
  onSettings: () => void
  onOpen: (id: string) => void
  onAbortTask?: (owner: string) => void
  onHandoffResume?: (event: BrowserHandoffResumeEvent) => void
  onHandoffClear?: (event: BrowserHandoffClearEvent) => void
  onQuoteToChat?: (event: BrowserQuoteToChatEvent) => void
}) {
  const [snapshot, setSnapshot] = useState<BrowserSnapshot>()
  const [state, setState] = useState<{ owner: string; workspace: BrowserWorkspace; ready: boolean }>({
    owner,
    workspace: { tabs: [], annotations: [] },
    ready: false,
  })
  const [agentStateMap, setAgentStateMap] = useState<{ owner: string; states: Record<string, BrowserTabAgentState> }>({
    owner,
    states: {},
  })
  const [error, setError] = useState('')
  const snapshotRef = useRef<BrowserSnapshot | undefined>(undefined)
  snapshotRef.current = snapshot
  const current = useRef({
    owner,
    active,
    onAnnotation,
    onAnnotationRemove,
    onDiscard,
    onFocusChat,
    onSubmit,
    onSettings,
    onOpen,
    onAbortTask,
    onHandoffResume,
    onHandoffClear,
    onQuoteToChat,
  })
  current.current = {
    owner,
    active,
    onAnnotation,
    onAnnotationRemove,
    onDiscard,
    onFocusChat,
    onSubmit,
    onSettings,
    onOpen,
    onAbortTask,
    onHandoffResume,
    onHandoffClear,
    onQuoteToChat,
  }
  const workspace = useRef<BrowserWorkspace>({ tabs: [], annotations: [] })
  const loaded = useRef('')
  const restorePending = useRef(new Set<string>())
  const pending = useRef<Promise<unknown>>(Promise.resolve())
  const savingRevision = useRef(0)
  const savedRevision = useRef(0)
  const mergeAgentState = useCallback((tabId: string, next: BrowserTabAgentState, targetOwner: string) => {
    if (targetOwner !== current.current.owner) return
    setAgentStateMap((previous) => {
      const base = previous.owner === targetOwner ? previous.states : {}
      const existing = base[tabId]
      if (existing && next.seq < existing.seq)
        return previous.owner === targetOwner ? previous : { owner: targetOwner, states: base }
      if (existing && sameAgentState(existing, next))
        return previous.owner === targetOwner ? previous : { owner: targetOwner, states: base }
      return { owner: targetOwner, states: { ...base, [tabId]: next } }
    })
  }, [])
  const removeAgentState = useCallback((tabId: string, targetOwner: string) => {
    if (targetOwner !== current.current.owner) return
    setAgentStateMap((previous) => {
      if (previous.owner !== targetOwner || !(tabId in previous.states)) return previous
      const next = { ...previous.states }
      delete next[tabId]
      return { owner: targetOwner, states: next }
    })
  }, [])
  const hydrateAgentState = useCallback(
    (targetOwner: string, tabId: string, isCancelled?: () => boolean) => {
      if (!platform?.agentState) return
      void platform
        .agentState(targetOwner, tabId)
        .then((result) => {
          if (isCancelled?.() || !result) return
          mergeAgentState(tabId, agentStateFromHydration(result), targetOwner)
        })
        .catch(() => {})
    },
    [platform, mergeAgentState],
  )
  const save = useCallback(
    (value: BrowserWorkspace, target: string) => {
      if (!platform) return
      const revision = ++savingRevision.current
      pending.current = pending.current
        .catch(() => {})
        .then(() => platform.saveWorkspace(target, value))
        .then(() => {
          savedRevision.current = revision
          setError('')
        })
        .catch((cause) => setError(`浏览器草稿尚未保存：${String(cause)}`))
    },
    [platform],
  )
  const update = useCallback(
    (change: (value: BrowserWorkspace) => BrowserWorkspace, persist = true) => {
      const value = change(workspace.current)
      workspace.current = value
      setState({ owner: current.current.owner, workspace: value, ready: true })
      if (persist) save(value, current.current.owner)
    },
    [save],
  )
  const refreshSnapshot = useCallback(async () => {
    if (!platform) return undefined
    try {
      const next = await platform.snapshot()
      setSnapshot(next)
      return next
    } catch {
      return undefined
    }
  }, [platform])
  useEffect(() => {
    if (!platform) {
      setSnapshot(undefined)
      return
    }
    let cancelled = false
    void platform
      .snapshot()
      .then((next) => {
        if (!cancelled) setSnapshot(next)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [platform])
  useEffect(() => {
    setAgentStateMap({ owner, states: {} })
  }, [owner])
  useEffect(() => {
    if (!platform) return
    const bind = (event: Event) => {
      const detail = (event as CustomEvent<{ hostId: string; from: string; to: string }>).detail
      const from = JSON.stringify([detail.hostId, detail.from])
      const to = JSON.stringify([detail.hostId, detail.to])
      if (from === to || from !== current.current.owner) return
      pending.current = pending.current.catch(() => {}).then(() => platform.rebind(from, to))
    }
    window.addEventListener('pi-meme:workspace-bound', bind)
    return () => window.removeEventListener('pi-meme:workspace-bound', bind)
  }, [platform])
  useEffect(() => {
    if (!platform) return
    let cancelled = false
    loaded.current = ''
    void pending.current
      .then(async () => {
        if (rebindFrom && rebindFrom !== owner) await platform.rebind(rebindFrom, owner)
        return platform.workspace(owner)
      })
      .then(async (value) => {
        if (cancelled) return
        const restored = value
        workspace.current = restored
        loaded.current = owner
        setState({ owner, workspace: restored, ready: true })
        if (platform.agentState && restored.tabs.length > 0) {
          for (const tab of restored.tabs) hydrateAgentState(owner, tab.id, () => cancelled)
        }
        for (const annotation of restored.annotations) {
          restorePending.current.add(annotation.id)
          current.current.onAnnotation(annotation, false)
        }
        restorePending.current.clear()
        for (const tab of restored.tabs) {
          if (!tab.keepAlive) continue
          void platform
            .create(owner, tab.id, tab.url, tab.profileId)
            .then(() => {
              if (!cancelled) return platform.command(tab.id, { type: 'keep-alive', enabled: true })
            })
            .catch(() => {})
        }
      })
      .catch((cause) => {
        if (!cancelled) setError(`无法恢复浏览器：${String(cause)}`)
      })
    return () => {
      cancelled = true
    }
  }, [platform, owner, rebindFrom, hydrateAgentState])
  useEffect(() => {
    if (!platform) return
    return platform.onEvent((event) => {
      const target = current.current
      if (event.type === 'settings') {
        if (target.active) target.onSettings()
        return
      }
      if (event.type === 'focus-chat') {
        if (event.owner === target.owner && target.active) target.onFocusChat?.()
        return
      }
      if (event.type === 'submit') {
        if (event.owner === target.owner && target.active) target.onSubmit()
        return
      }
      if (event.type === 'changed') {
        void refreshSnapshot()
        return
      }
      if (event.type === 'quote-to-chat') {
        if (event.owner === target.owner) target.onQuoteToChat?.(event)
        return
      }
      if (event.type === 'agent-activity') {
        if (event.owner !== target.owner) return
        setAgentStateMap((previous) => {
          const base = previous.owner === target.owner ? previous.states : {}
          const existing = base[event.tabId]
          const incomingSeq = event.seq
          if (incomingSeq !== undefined && existing && incomingSeq < existing.seq) {
            return previous.owner === target.owner ? previous : { owner: target.owner, states: base }
          }
          if (!event.active) {
            // 接管/待交接态只能由 agent-handoff-clear 清除，避免非活跃心跳覆盖。
            if (existing && (existing.phase === 'handoff' || existing.phase === 'user-takeover')) {
              return previous.owner === target.owner ? previous : { owner: target.owner, states: base }
            }
            const next: BrowserTabAgentState = { phase: 'idle', seq: Math.max(incomingSeq ?? 0, existing?.seq ?? 0) }
            if (existing && sameAgentState(existing, next)) return previous
            return { owner: target.owner, states: { ...base, [event.tabId]: next } }
          }
          const phase: BrowserTabAgentState['phase'] =
            event.phase === 'thinking'
              ? 'thinking'
              : event.phase === 'handoff'
                ? 'handoff'
                : event.phase === 'user-takeover'
                  ? 'user-takeover'
                  : 'active'
          const next: BrowserTabAgentState = {
            phase,
            label: event.label,
            reason: event.reason,
            actionHint: event.actionHint,
            resumeHint: event.resumeHint,
            handoffId: event.handoffId,
            seq: Math.max(incomingSeq ?? 0, existing?.seq ?? 0),
          }
          if (existing && sameAgentState(existing, next)) return previous
          return { owner: target.owner, states: { ...base, [event.tabId]: next } }
        })
        return
      }
      if (event.type === 'agent-handoff') {
        if (event.owner === target.owner) {
          setAgentStateMap((previous) => {
            const base = previous.owner === target.owner ? previous.states : {}
            const existing = base[event.tabId]
            const incomingSeq = event.seq ?? existing?.seq ?? 0
            if (event.seq !== undefined && existing && event.seq < existing.seq) {
              return previous.owner === target.owner ? previous : { owner: target.owner, states: base }
            }
            const next: BrowserTabAgentState = {
              phase: 'handoff',
              label: event.reason,
              reason: event.reason,
              actionHint: event.actionHint,
              resumeHint: event.resumeHint,
              handoffId: event.handoffId,
              seq: Math.max(incomingSeq, existing?.seq ?? 0),
            }
            if (existing && sameAgentState(existing, next)) return previous
            return { owner: target.owner, states: { ...base, [event.tabId]: next } }
          })
          target.onOpen(`builtin:browser:${event.tabId}`)
        }
        return
      }
      if (event.type === 'agent-takeover') {
        if (event.owner === target.owner) {
          mergeAgentState(
            event.tabId,
            {
              phase: 'user-takeover',
              label: '已由你接管，可交还 Agent',
              handoffId: event.handoffId,
              seq: event.seq,
            },
            target.owner,
          )
        }
        return
      }
      if (event.type === 'agent-handoff-clear') {
        if (event.owner === target.owner) {
          setAgentStateMap((previous) => {
            const base = previous.owner === target.owner ? previous.states : {}
            const existing = base[event.tabId]
            if (event.seq !== undefined && existing && event.seq < existing.seq) {
              return previous.owner === target.owner ? previous : { owner: target.owner, states: base }
            }
            if (existing?.handoffId && event.handoffId && existing.handoffId !== event.handoffId) {
              return previous.owner === target.owner ? previous : { owner: target.owner, states: base }
            }
            const next: BrowserTabAgentState = {
              phase: 'idle',
              seq: Math.max(event.seq ?? 0, existing?.seq ?? 0),
            }
            if (existing && sameAgentState(existing, next)) return previous
            return { owner: target.owner, states: { ...base, [event.tabId]: next } }
          })
          target.onHandoffClear?.(event)
        }
        return
      }
      if (event.type === 'agent-handoff-resume') {
        if (event.owner === target.owner) target.onHandoffResume?.(event)
        return
      }
      if (event.type === 'agent-abort-task') {
        if (event.owner === target.owner) target.onAbortTask?.(event.owner)
        return
      }
      if (event.type === 'tab-closed') {
        if (event.owner === target.owner && loaded.current === target.owner) {
          update((value) => ({ ...value, tabs: value.tabs.filter((tab) => tab.id !== event.id) }), false)
          removeAgentState(event.id, target.owner)
        }
        return
      }
      if (event.type === 'annotation-remove') {
        if (event.owner === target.owner && loaded.current === target.owner) {
          update((value) => ({ ...value, annotations: value.annotations.filter((item) => item.id !== event.id) }))
          target.onAnnotationRemove(event.id)
        }
        return
      }
      if (event.type === 'discard') {
        if (event.owner === target.owner) {
          update((value) => ({ ...value, annotations: [], editor: undefined }))
          target.onDiscard()
        }
        return
      }
      if (
        (event.type === 'tab' || event.type === 'open') &&
        event.tab.owner === target.owner &&
        loaded.current === target.owner
      ) {
        const tab = event.tab
        const existed = workspace.current.tabs.some((item) => item.id === tab.id)
        update((value) => ({
          ...value,
          tabs: value.tabs.some((item) => item.id === tab.id)
            ? value.tabs.map((item) => (item.id === tab.id ? tab : item))
            : [...value.tabs, tab],
        }))
        if (!existed) hydrateAgentState(target.owner, tab.id)
        if (event.type === 'open' && target.active) target.onOpen(`builtin:browser:${tab.id}`)
      }
      if (event.type === 'annotation' && event.owner === target.owner && loaded.current === target.owner) {
        if (event.annotation) {
          const annotation = event.annotation
          update((value) => ({
            ...value,
            annotations: value.annotations.some((item) => item.id === annotation.id)
              ? value.annotations.map((item) => (item.id === annotation.id ? annotation : item))
              : [...value.annotations, annotation],
            editor: undefined,
          }))
          target.onAnnotation(annotation, true)
        } else update((value) => ({ ...value, annotations: [], editor: undefined }))
      }
      if (event.type === 'editor' && event.owner === target.owner && loaded.current === target.owner)
        update((value) => ({ ...value, editor: event.annotation }))
    })
  }, [platform, update, mergeAgentState, removeAgentState, hydrateAgentState, refreshSnapshot])
  const create = async (url?: string, profileId?: string) => {
    if (!platform || loaded.current !== owner) return
    try {
      setError('')
      const id = crypto.randomUUID()
      const target = owner
      const resolvedProfileId = profileId ?? snapshotRef.current?.activeProfileId
      const tab = await platform.create(target, id, url, resolvedProfileId)
      if (current.current.owner !== target) {
        const saved = await platform.workspace(target)
        save({ ...saved, tabs: [...saved.tabs.filter((item) => item.id !== id), tab] }, target)
        return
      }
      update((value) => ({ ...value, tabs: [...value.tabs.filter((item) => item.id !== id), tab] }))
      current.current.onOpen(`builtin:browser:${id}`)
    } catch (cause) {
      setError(String(cause))
    }
  }
  const createProfile = useCallback(
    async (input: { name: string; color?: string }) => {
      if (!platform?.profileCreate) return undefined
      try {
        setError('')
        const next = await platform.profileCreate(input)
        setSnapshot(next)
        return next
      } catch (cause) {
        setError(String(cause))
        throw cause
      }
    },
    [platform],
  )
  const updateProfile = useCallback(
    async (id: string, patch: { name?: string; color?: string }) => {
      if (!platform?.profileUpdate) return undefined
      try {
        setError('')
        const next = await platform.profileUpdate(id, patch)
        setSnapshot(next)
        return next
      } catch (cause) {
        setError(String(cause))
        throw cause
      }
    },
    [platform],
  )
  const selectProfile = useCallback(
    async (id: string) => {
      if (!platform?.profileSelect) return undefined
      try {
        setError('')
        const next = await platform.profileSelect(id)
        setSnapshot(next)
        return next
      } catch (cause) {
        setError(String(cause))
        throw cause
      }
    },
    [platform],
  )
  const deleteProfile = useCallback(
    async (id: string) => {
      if (!platform?.profileDelete) return undefined
      try {
        setError('')
        const next = await platform.profileDelete(id)
        setSnapshot(next)
        return next
      } catch (cause) {
        setError(String(cause))
        throw cause
      }
    },
    [platform],
  )
  const saveBookmark = useCallback(
    async (
      input: { id?: string; title: string; url: string; favicon?: string; folder?: string; pinned?: boolean },
      profileId?: string,
    ) => {
      if (!platform?.bookmarkSave) return undefined
      try {
        setError('')
        const next = await platform.bookmarkSave(input, profileId)
        setSnapshot(next)
        return next
      } catch (cause) {
        setError(String(cause))
        throw cause
      }
    },
    [platform],
  )
  const removeBookmark = useCallback(
    async (id: string, profileId?: string) => {
      if (!platform?.bookmarkRemove) return undefined
      try {
        setError('')
        const next = await platform.bookmarkRemove(id, profileId)
        setSnapshot(next)
        return next
      } catch (cause) {
        setError(String(cause))
        throw cause
      }
    },
    [platform],
  )
  const loadProfileData = useCallback(
    async (profileId?: string): Promise<BrowserProfileBucket & { profileId: string }> => {
      const fallbackId = profileId ?? snapshotRef.current?.activeProfileId ?? defaultBrowserProfileId
      if (!platform?.profileData) {
        const currentSnap = snapshotRef.current
        if (currentSnap?.profileData?.[fallbackId]) {
          return { profileId: fallbackId, ...currentSnap.profileData[fallbackId] }
        }
        if (currentSnap && fallbackId === currentSnap.activeProfileId) {
          return {
            profileId: fallbackId,
            permissions: currentSnap.permissions,
            history: currentSnap.history,
            searchQueries: currentSnap.searchQueries ?? [],
            downloads: currentSnap.downloads,
            bookmarks: currentSnap.bookmarks,
          }
        }
        return { profileId: fallbackId, ...emptyBucket }
      }
      return platform.profileData(profileId)
    },
    [platform],
  )
  const toggleMute = useCallback(
    async (tabId: string) => {
      if (!platform) return
      const tab = workspace.current.tabs.find((item) => item.id === tabId)
      if (!tab) return
      try {
        setError('')
        await platform.command(tabId, { type: 'mute', muted: !tab.muted })
      } catch (cause) {
        setError(String(cause))
      }
    },
    [platform],
  )
  const openDevTools = useCallback(
    async (tabId: string) => {
      if (!platform) return
      try {
        setError('')
        await platform.command(tabId, { type: 'devtools' })
      } catch (cause) {
        setError(String(cause))
      }
    },
    [platform],
  )
  const close = async (id: string) => {
    if (!platform) return
    try {
      const target = owner
      await platform.close(id)
      if (current.current.owner !== target) {
        const saved = await platform.workspace(target)
        save({ ...saved, tabs: saved.tabs.filter((item) => item.id !== id) }, target)
        return
      }
      update((value) => ({ ...value, tabs: value.tabs.filter((item) => item.id !== id) }))
      removeAgentState(id, target)
    } catch (cause) {
      setError(String(cause))
    }
  }
  const resolveHandOff = useCallback(
    async (tabId: string, handoffId?: string, resumeControl?: boolean) => {
      if (!platform?.resolveHandOff) return
      try {
        await platform.resolveHandOff(current.current.owner, tabId, handoffId, resumeControl)
      } catch (cause) {
        setError(String(cause))
      }
    },
    [platform],
  )
  const cleanupAgentTabs = useCallback(
    async (keepTabIds?: string[]): Promise<BrowserCleanupResult | undefined> => {
      if (!platform?.cleanupAgentTabs) return undefined
      try {
        setError('')
        const target = current.current.owner
        const result = await platform.cleanupAgentTabs(target, keepTabIds)
        if (result.closedTabIds.length > 0 && current.current.owner === target) {
          const closed = new Set(result.closedTabIds)
          update((value) => ({ ...value, tabs: value.tabs.filter((tab) => !closed.has(tab.id)) }))
          setAgentStateMap((previous) => {
            if (previous.owner !== target) return previous
            const next = { ...previous.states }
            let changed = false
            for (const id of closed) {
              if (id in next) {
                delete next[id]
                changed = true
              }
            }
            return changed ? { owner: target, states: next } : previous
          })
        }
        return result
      } catch (cause) {
        setError(String(cause))
        return undefined
      }
    },
    [platform, update],
  )
  const syncAnnotations = useCallback(
    (annotations: BrowserAnnotation[]) => {
      if (loaded.current !== current.current.owner) return
      if (restorePending.current.size) return
      const previous = workspace.current.annotations
      if (JSON.stringify(previous) === JSON.stringify(annotations)) return
      update((value) => ({ ...value, annotations }))
    },
    [update],
  )
  return {
    retrySave: () => save(workspace.current, current.current.owner),
    hasUnstored: () => savingRevision.current !== savedRevision.current,
    snapshot,
    profiles: snapshot?.profiles ?? emptyProfiles,
    activeProfileId: snapshot?.activeProfileId ?? defaultBrowserProfileId,
    bookmarks: snapshot?.bookmarks ?? emptyBookmarks,
    tabs: state.owner === owner ? state.workspace.tabs : ([] as BrowserTab[]),
    agentStates: agentStateMap.owner === owner ? agentStateMap.states : ({} as Record<string, BrowserTabAgentState>),
    ready: state.owner === owner && state.ready,
    error,
    create,
    open: create,
    close,
    createProfile,
    updateProfile,
    selectProfile,
    deleteProfile,
    saveBookmark,
    removeBookmark,
    loadProfileData,
    toggleMute,
    openDevTools,
    resolveHandOff,
    cleanupAgentTabs,
    syncAnnotations,
    workspace: state.owner === owner ? state.workspace : undefined,
  }
}
