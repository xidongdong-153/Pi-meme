import type { MessageConfiguration, PlanDocument, TaskMode } from '@pi-meme/contracts/plan'
import type { HostApi, SessionRef, SubmissionInput } from '@pi-meme/contracts/app-host'
import { projectVisiblePlan } from '@pi-meme/conversation/ui/chat/model/plan-view'
import type { AgentSummary } from '@pi-meme/contracts/collaboration'
import type { SelectWorkspace } from '@pi-meme/contracts/sessions'
import { transferDraft } from '@pi-meme/conversation/ui/chat/composer/transfer-draft'
import type { PermissionEvent, PermissionPreset, PermissionPresetSource } from '@pi-meme/contracts/permissions'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  DesktopBridge,
  Connection,
  Snapshot,
  SessionSelectionResult,
  WorkspaceDeletionResult,
  DesktopEvent,
  DesktopError,
  GitEnvironment,
} from '@pi-meme/contracts/desktop'
import type {
  PiModel,
  PiSessionStats,
  PiSlashCommand,
  PiState,
  SessionThinkingLevel,
  ThinkingLevel,
  ServiceTier,
} from '@pi-meme/contracts/pi'
import {
  modelServiceTier,
  updateModelServiceTier,
  resolveModelThinkingLevel,
  resolveSessionThinkingLevel,
} from '@pi-meme/contracts/pi'
import { applyEvent as reduceEvent, emptyChat, fromSnapshot } from '@pi-meme/conversation/ui/chat/model/state'
import type { ChatState } from '@pi-meme/conversation/ui/chat/model/types'
import { useChatSession, type ComposerSnapshot } from '@pi-meme/conversation/ui/chat/use-chat-session'
import { useExtensionUI } from '@pi-meme/conversation/ui/interaction/use-extension-ui'
import { useSessions } from '@pi-meme/conversation/ui/workspace/use-sessions'
import { useSessionAttention } from '@pi-meme/conversation/ui/workspace/use-session-attention'
import { SessionSelection, type SelectionTransaction } from './session-selection'
import { SessionStreamEvents } from './stream-events'
import { SnapshotSync } from './snapshot-sync'
import { ComposerDrafts, newChatDraftKey } from './composer-drafts'

type ExecutionPolicyProjection = Pick<Connection, 'accessMode' | 'taskMode' | 'accessRevision'> & {
  presetSource?: PermissionPresetSource
  downgradedFrom?: PermissionPreset
}

function eventPolicy(event: PermissionEvent): ExecutionPolicyProjection {
  return {
    accessMode: event.mode,
    presetSource: event.presetSource,
    downgradedFrom: event.downgradedFrom,
    taskMode: event.taskMode,
    accessRevision: event.revision,
  }
}

function projectPolicy(connection: Connection, policy: ExecutionPolicyProjection): Connection {
  const { accessMode, accessRevision } = policy
  const taskMode = policy.taskMode ?? connection.taskMode
  const downgradedFrom = Object.hasOwn(policy, 'downgradedFrom') ? policy.downgradedFrom : connection.downgradedFrom
  if ((accessRevision ?? -1) < (connection.accessRevision ?? -1)) return connection
  if (
    accessRevision === connection.accessRevision &&
    accessMode === connection.accessMode &&
    taskMode === connection.taskMode &&
    downgradedFrom === connection.downgradedFrom
  )
    return connection
  return { ...connection, accessMode, taskMode, accessRevision, downgradedFrom }
}

function retainNewerPolicy(next: Connection, current?: Connection): Connection {
  if (!next.sessionKey || next.sessionKey !== current?.sessionKey) return next
  return (current.accessRevision ?? -1) > (next.accessRevision ?? -1)
    ? projectPolicy(next, { ...current, downgradedFrom: current.downgradedFrom })
    : next
}

function modelIsAvailable(models: PiModel[], model?: PiModel) {
  return Boolean(model && models.some((entry) => entry.provider === model.provider && entry.id === model.id))
}

/** 主对话事件订阅；选择事务和快照读取分别隔离过期结果，Swarm 成员对话独立订阅。 */
export function useAppSession(
  bridge: DesktopBridge,
  {
    chatEnabled = true,
    workspaceEnabled = true,
    hostId = '',
    host,
    onPlanSaved,
    onSwarmStarted,
    swarmEnabled = true,
    persistDrafts = true,
    foreground = true,
    resolvePluginName,
  }: {
    chatEnabled?: boolean
    workspaceEnabled?: boolean
    hostId?: string
    host?: HostApi
    onPlanSaved?: (document: PlanDocument, sessionKey: string | undefined) => void
    onSwarmStarted?: (session: SessionRef) => void
    swarmEnabled?: boolean
    persistDrafts?: boolean
    foreground?: boolean
    resolvePluginName?: (id: string) => string | undefined
  } = {},
) {
  const foregroundRef = useRef(foreground)
  foregroundRef.current = foreground
  const onPlanSavedRef = useRef(onPlanSaved)
  onPlanSavedRef.current = onPlanSaved
  const [connection, setConnection] = useState<Connection>({ generation: 0, cwd: '', status: 'connecting' })
  const [hasConnected, setHasConnected] = useState(false)
  const [state, setState] = useState<PiState | null>(null)
  const [models, setModels] = useState<PiModel[]>([])
  const [defaultModel, setDefaultModel] = useState<PiModel | null>(null)
  const [defaultThinkingLevel, setDefaultThinkingLevel] = useState<ThinkingLevel | null>(null)
  const [thinkingLevels, setThinkingLevels] = useState<ThinkingLevel[]>([])
  const [sessionStats, setSessionStats] = useState<PiSessionStats | null>(null)
  const statsRequest = useRef(0)
  const [commands, setCommands] = useState<PiSlashCommand[]>([])
  const [swarmCapability, setSwarmCapability] = useState<{
    host: HostApi
    supported: boolean
    taskRetrySupported: boolean
  }>()
  const currentSwarmCapability =
    swarmEnabled && host?.swarm && swarmCapability?.host === host ? swarmCapability : undefined
  const swarmSupported = swarmEnabled && host?.swarm ? currentSwarmCapability?.supported : false
  const swarmTaskRetrySupported = swarmEnabled ? (currentSwarmCapability?.taskRetrySupported ?? false) : false
  const connected = connection.status === 'ready' || connection.status === 'idle'
  useEffect(() => {
    if (!swarmEnabled || !host?.swarm || !connected || !foreground) return
    let active = true
    void host.capabilities().then(
      (capabilities) => {
        if (active)
          setSwarmCapability({
            host,
            supported: capabilities.features.includes('swarm'),
            taskRetrySupported: capabilities.features.includes('swarm-task-retry'),
          })
      },
      () => {
        // 保留当前 Host 最后确认的能力，连接恢复时重新读取。
      },
    )
    return () => {
      active = false
    }
  }, [swarmEnabled, host, connected, foreground])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [workspaceNotice, setWorkspaceNotice] = useState('')
  const [extensionError, setExtensionError] = useState<DesktopError>()
  const dismissedExtensionError = useRef<DesktopError | undefined>(undefined)
  const [acting, setActing] = useState(false)
  const [accessUpdating, setAccessUpdating] = useState(false)
  const [modelSaving, setModelSaving] = useState(false)
  const [switching, setSwitching] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [appSession, setAppSession] = useState<Snapshot['appSession']>()
  const [sessionAttention, setSessionAttention] = useState<Snapshot['sessionAttention']>()
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [historyRevision, setHistoryRevision] = useState<string>()
  const historyRequest = useRef(0)
  const historyPending = useRef<number | undefined>(undefined)
  const commandRequest = useRef(0)
  const [failedSwitchPath, setFailedSwitchPath] = useState<string>()
  const detailsReads = useRef(new Map<string, Promise<void>>())
  const [switchingToPath, setSwitchingToPath] = useState<string>()
  const [forking, setForking] = useState(false)
  const [forkNotice, setForkNotice] = useState<{ sourcePath: string } | null>(null)
  const forkNoticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [refreshToken, setRefreshToken] = useState(0)
  const currentRootAgentId = useRef<string | undefined>(undefined)
  const currentAgentTree = useRef<AgentSummary[]>([])
  const syncAgentTree = useCallback((agents: AgentSummary[]) => {
    currentAgentTree.current = agents
  }, [])
  const current = useRef(connection)
  const displayed = useRef(connection)
  const mounted = useRef(false)
  const defaultsRequest = useRef(0)
  const refreshModelDefaults = useCallback(() => {
    if (!connected) return
    const request = ++defaultsRequest.current
    void Promise.all([
      bridge.getDefaultModel().catch(() => null),
      bridge.getDefaultThinkingLevel().catch(() => null),
    ]).then(([model, level]) => {
      if (!mounted.current || request !== defaultsRequest.current) return
      setDefaultModel(model)
      setDefaultThinkingLevel(level)
    })
  }, [bridge, connected])
  useEffect(() => {
    if (!connected || !foreground) return
    refreshModelDefaults()
  }, [connected, foreground, models.length, refreshModelDefaults])
  const actionLock = useRef(false)
  const modelSelection = useRef<Promise<boolean> | null>(null)
  const modelSaveError = useRef<unknown>(undefined)
  const thinkingSelection = useRef<Promise<void> | null>(null)
  const thinkingSaveError = useRef<unknown>(undefined)
  const speedSelection = useRef<Promise<void> | null>(null)
  const speedSaveError = useRef<unknown>(undefined)
  const thinkingRequest = useRef(0)
  const selection = useRef(new SessionSelection())
  const preview = useRef<{
    transaction: SelectionTransaction
    draftKey: string
    input?: SelectWorkspace
    restoreRef?: SessionRef
  } | null>(null)
  const restoreDisconnectedDraft = useRef<((connection: Connection) => Promise<boolean>) | undefined>(undefined)
  const pendingSwitch = useRef<{ target: string; promise: Promise<boolean> } | null>(null)
  const pendingCreations = useRef(
    new Map<string, { promise: Promise<boolean>; transaction: SelectionTransaction | null }>(),
  )
  const failedCreationDrafts = useRef(new Map<string, string>())
  const synchronization = useRef(new SnapshotSync())
  const streamEvents = useRef<SessionStreamEvents | null>(null)
  const views = useRef(new Map<string, { snapshot: Snapshot; chat: ChatState; sequence: number }>())
  const synced = useRef<{ generation: number; sessionKey?: string; status?: string } | undefined>(undefined)
  const drafts = useMemo(() => {
    if (persistDrafts) return new ComposerDrafts(hostId)
    return new ComposerDrafts(
      hostId,
      () => ({ getItem: () => null, setItem: () => {}, removeItem: () => {} }),
      'temporary',
    )
  }, [hostId, persistDrafts])
  const chatRef = useRef<ReturnType<typeof useChatSession> | null>(null)
  const newChat = useRef(false)
  const initializedDraft = useRef(false)
  const newChatVersion = useRef(0)
  const [savedNewChatView] = useState(() => drafts.readNewChatView())
  const restoreNewChat = useRef(savedNewChatView?.active ? savedNewChatView : undefined)
  const newChatView = useRef(savedNewChatView)
  const saveNewChatView = (active: boolean, target?: SelectWorkspace) => {
    const next = {
      active,
      target: target ?? newChatView.current?.target ?? { kind: 'standalone' as const },
      mode: active
        ? (chatRef.current?.mode ?? newChatView.current?.mode ?? 'default')
        : (newChatView.current?.mode ?? 'default'),
    }
    newChatView.current = next
    drafts.saveNewChatView(next)
  }
  const extensionsRef = useRef<ReturnType<typeof useExtensionUI> | null>(null)
  const { sessions, sessionsLoading, refreshSessions, setActiveSession, receiveAttention } = useSessions(
    bridge,
    workspaceEnabled,
    foreground,
    hostId,
  )
  const [readVisible, setReadVisible] = useState(false)
  const downgradedFromBySession = useRef(new Map<string, PermissionPreset | undefined>())
  const [downgradedFrom, setDowngradedFrom] = useState<PermissionPreset | undefined>(undefined)
  const receivePolicy = useCallback((key: string, policy: ExecutionPolicyProjection) => {
    const cached = views.current.get(key)
    const staleForCached =
      cached !== undefined && (policy.accessRevision ?? -1) < (cached.snapshot.connection.accessRevision ?? -1)
    if (cached) {
      const connection = projectPolicy(cached.snapshot.connection, policy)
      const nextPresetSource = policy.presetSource ?? cached.snapshot.state.presetSource
      if (connection !== cached.snapshot.connection || nextPresetSource !== cached.snapshot.state.presetSource) {
        const state = cached.snapshot.state
        cached.snapshot = {
          ...cached.snapshot,
          connection,
          state: { ...state, mode: connection.taskMode ?? state.mode, presetSource: nextPresetSource },
        }
      }
    }
    const staleForCurrent =
      current.current.sessionKey === key && (policy.accessRevision ?? -1) < (current.current.accessRevision ?? -1)
    if (Object.hasOwn(policy, 'downgradedFrom') && !staleForCached && !staleForCurrent) {
      if (policy.downgradedFrom) downgradedFromBySession.current.set(key, policy.downgradedFrom)
      else downgradedFromBySession.current.delete(key)
    }
    if (!mounted.current || current.current.sessionKey !== key) return
    current.current = projectPolicy(current.current, policy)
    if (selection.current.current || preview.current || displayed.current.sessionKey !== key) return
    if (Object.hasOwn(policy, 'downgradedFrom') && !staleForCurrent) {
      setDowngradedFrom(policy.downgradedFrom)
    }
    if (policy.presetSource !== undefined) {
      setState((previous) =>
        previous && previous.presetSource !== policy.presetSource
          ? { ...previous, presetSource: policy.presetSource }
          : previous,
      )
    }
    const next = projectPolicy(displayed.current, policy)
    if (next === displayed.current) return
    displayed.current = next
    setConnection((previous) => (previous.sessionKey === key ? projectPolicy(previous, policy) : previous))
  }, [])
  const snapshotWindow = useCallback((key?: string) => {
    const messages = key ? views.current.get(key)?.chat.messages : undefined
    return {
      limit: 60,
      from: messages?.[0]?.sourceEntry?.id,
      details: 'deferred' as const,
      images: 'deferred' as const,
    }
  }, [])

  const commitSnapshot = useCallback(
    (snapshot: Snapshot, events: DesktopEvent[] | null, modeRevision?: number) => {
      streamEvents.current?.flush()
      for (const record of events ?? []) {
        if (
          record.sessionKey === snapshot.connection.sessionKey &&
          record.generation === snapshot.connection.generation &&
          (record.sequence === undefined ||
            snapshot.eventSequence === undefined ||
            record.sequence > snapshot.eventSequence)
        ) {
          if (record.event.type === 'access_mode_changed') {
            snapshot = {
              ...snapshot,
              connection: projectPolicy(snapshot.connection, eventPolicy(record.event)),
              state:
                record.event.presetSource !== undefined
                  ? { ...snapshot.state, presetSource: record.event.presetSource }
                  : snapshot.state,
            }
          }
          if (record.event.type === 'task_mode_changed')
            snapshot = {
              ...snapshot,
              connection: { ...snapshot.connection, taskMode: record.event.mode },
              state: { ...snapshot.state, mode: record.event.mode },
            }
          if (record.event.type === 'session_info_changed')
            snapshot = { ...snapshot, state: { ...snapshot.state, sessionName: record.event.name } }
          if (record.event.type === 'session_permission_rules_changed')
            snapshot = {
              ...snapshot,
              state: { ...snapshot.state, sessionRuleCount: record.event.sessionRuleCount },
            }
        }
      }
      const retained = snapshot.connection.sessionKey ? views.current.get(snapshot.connection.sessionKey) : undefined
      const confirmedConnection = retainNewerPolicy(
        retainNewerPolicy(snapshot.connection, current.current),
        retained?.snapshot.connection,
      )
      if (confirmedConnection.sessionKey) {
        if (confirmedConnection.downgradedFrom) {
          downgradedFromBySession.current.set(confirmedConnection.sessionKey, confirmedConnection.downgradedFrom)
        } else {
          downgradedFromBySession.current.delete(confirmedConnection.sessionKey)
        }
      }
      snapshot = {
        ...snapshot,
        connection: confirmedConnection,
        state: { ...snapshot.state, mode: confirmedConnection.taskMode ?? snapshot.state.mode },
      }
      if (
        retained &&
        snapshot.historyDetails === 'deferred' &&
        retained.snapshot.historyDetails === 'complete' &&
        snapshot.historyRevision &&
        snapshot.historyRevision === retained.snapshot.historyRevision
      ) {
        snapshot = {
          ...snapshot,
          historyDetails: 'complete',
          sessionEntries: retained.snapshot.sessionEntries,
          branchAttachments: retained.snapshot.branchAttachments,
        }
      }
      setHistoryRevision(snapshot.historyRevision)
      const previousKey = displayed.current.sessionKey
      const previousGeneration = displayed.current.generation
      if (previousKey !== snapshot.connection.sessionKey) {
        modelSelection.current = null
        speedSelection.current = null
        speedSaveError.current = undefined
        thinkingSelection.current = null
        thinkingSaveError.current = undefined
      }
      currentRootAgentId.current = snapshot.agent?.rootAgentId ?? snapshot.agent?.agentId
      syncAgentTree(snapshot.agents ?? [])
      displayed.current = snapshot.connection
      current.current = snapshot.connection
      setConnection(snapshot.connection)
      setAppSession(snapshot.appSession)
      setSessionAttention((previous) => {
        const next = snapshot.sessionAttention
        return previous &&
          next &&
          previous.session.hostId === next.session.hostId &&
          previous.session.sessionId === next.session.sessionId &&
          previous.revision > next.revision
          ? previous
          : next
      })
      const diagnostic = snapshot.extensionError
      const dismissed = dismissedExtensionError.current
      if (
        !diagnostic ||
        diagnostic.sessionKey !== dismissed?.sessionKey ||
        diagnostic.generation !== dismissed?.generation ||
        diagnostic.message !== dismissed?.message
      )
        setExtensionError(diagnostic)
      const next = chatRef.current?.loadSnapshot(snapshot, events, modeRevision)
      // 权威快照空闲时清除发送挂起标记，避免下一条消息被当成插话/排队。
      if (next && !next.running) chatRef.current?.clearIdlePrompt()
      const key = snapshot.connection.sessionKey
      if (key && next) {
        views.current.delete(key)
        views.current.set(key, {
          snapshot,
          chat: next,
          sequence: Math.max(
            snapshot.eventSequence ?? 0,
            ...(events ?? []).filter((record) => record.sessionKey === key).map((record) => record.sequence ?? 0),
          ),
        })
        if (views.current.size > 20) views.current.delete(views.current.keys().next().value!)
      }
      if (previousKey !== key || previousGeneration !== snapshot.connection.generation) extensionsRef.current?.reset()
      extensionsRef.current?.restoreInteractions(snapshot.pendingInteractions ?? [])
      synced.current = {
        generation: snapshot.connection.generation,
        sessionKey: snapshot.connection.sessionKey,
        status: snapshot.connection.status,
      }
      setState(snapshot.state)
      setDowngradedFrom(key ? downgradedFromBySession.current.get(key) : undefined)
      setModels(snapshot.models)
      setThinkingLevels(snapshot.thinkingLevels ?? [])
      statsRequest.current++
      setSessionStats(snapshot.stats ?? null)
      if (!initializedDraft.current) {
        initializedDraft.current = true
        const fresh = snapshot.totalMessages === 0 && !snapshot.messages.length && !snapshot.state.isStreaming
        if (persistDrafts && fresh && !restoreNewChat.current) {
          newChat.current = true
          const saved = drafts.get(newChatDraftKey)
          if (saved) chatRef.current?.restoreComposer(saved)
        }
      }
      setHasConnected(true)
      setLoading(false)
      setActiveSession(snapshot.connection.sessionFile ?? key, key)
      for (const record of [
        ...(snapshot.events ?? []),
        ...(events ?? []).filter(
          (value) =>
            value.sequence === undefined ||
            snapshot.eventSequence === undefined ||
            value.sequence > snapshot.eventSequence,
        ),
      ]) {
        if (record.sessionKey !== key || record.generation !== snapshot.connection.generation) continue
        if (
          snapshot.agent &&
          record.executionGeneration !== undefined &&
          record.executionGeneration !== snapshot.agent.executionGeneration
        )
          continue
        if (
          record.event.type === 'extension_ui_request' ||
          record.event.type === 'extension_ui_timeout' ||
          record.event.type === 'extension_ui_closed'
        )
          extensionsRef.current?.handleEvent(record.event, {
            sessionKey: record.sessionKey ?? key ?? '',
            executionGeneration: record.executionGeneration ?? 0,
            source: {
              agentId: record.agentId ?? snapshot.agent?.agentId ?? '',
              name: snapshot.agent?.name ?? '当前 Agent',
              rootSessionKey: key ?? '',
            },
          })
      }
    },
    [setActiveSession],
  )

  const refreshCommands = useCallback(async () => {
    if (!chatEnabled || selection.current.current || preview.current) return
    const expected = current.current
    const request = ++commandRequest.current
    const owns = () =>
      mounted.current &&
      !selection.current.current &&
      !preview.current &&
      request === commandRequest.current &&
      expected.sessionKey === current.current.sessionKey &&
      expected.generation === current.current.generation &&
      expected.cwd === current.current.cwd
    try {
      const next = await bridge.getCommands()
      if (owns()) setCommands(next)
    } catch (cause) {
      if (owns()) setError(`无法读取会话命令：${String(cause)}`)
    }
  }, [bridge, chatEnabled])

  const refresh = useCallback(async () => {
    if (selection.current.current || preview.current) return
    const modeRevision = chatRef.current?.captureModeRevision()
    const read = synchronization.current.begin(current.current)
    const ownsRead = () => mounted.current && synchronization.current.owns(read, current.current)
    void refreshCommands()
    try {
      const snapshot = await bridge.getSnapshot(snapshotWindow(read.connection.sessionKey))
      if (
        !ownsRead() ||
        snapshot.connection.generation !== current.current.generation ||
        snapshot.connection.sessionKey !== current.current.sessionKey
      )
        return
      commitSnapshot(snapshot, read.events, modeRevision)
    } catch (cause) {
      // 读取失败时清掉已提交标记，下一次 ready/idle 连接事件可以重试。
      synced.current = undefined
      if (
        ownsRead() &&
        read.connection.status === 'disconnected' &&
        cause instanceof Error &&
        cause.message === '当前查看的会话已更换' &&
        (await restoreDisconnectedDraft.current?.(read.connection))
      )
        return
      if (ownsRead()) {
        setError(String(cause))
        setLoading(false)
      }
    } finally {
      synchronization.current.finish(read)
    }
  }, [bridge, commitSnapshot, refreshCommands, snapshotWindow])

  const loadOlderMessages = async () => {
    const expected = current.current
    const before = chatRef.current?.captureChat().messagePage?.before
    if (
      !expected.sessionKey ||
      !before ||
      historyPending.current !== undefined ||
      selection.current.current ||
      preview.current
    )
      return false
    const request = ++historyRequest.current
    historyPending.current = request
    setHistoryError('')
    setHistoryLoading(true)
    const owns = () =>
      mounted.current &&
      request === historyRequest.current &&
      expected.sessionKey === current.current.sessionKey &&
      expected.generation === current.current.generation &&
      !selection.current.current &&
      !preview.current
    try {
      const history = await bridge.readSessionHistory(expected.sessionKey, {
        limit: 60,
        before,
        details: 'deferred',
        images: 'deferred',
      })
      const cached = views.current.get(expected.sessionKey)
      const latest = chatRef.current?.captureChat()
      if (!owns() || !cached || !latest || latest.messagePage?.before !== before) return false
      const messages = [...history.messages, ...latest.messages]
      const snapshot = { ...cached.snapshot, messages, messagePage: history.messagePage }
      const restored = fromSnapshot(snapshot)
      const next = {
        ...latest,
        messages,
        messagePage: history.messagePage,
        tools: { ...restored.tools, ...latest.tools },
      }
      cached.snapshot = snapshot
      cached.chat = next
      chatRef.current?.restoreChat(next)
      return true
    } catch (cause) {
      if (owns()) setHistoryError(`无法加载更早记录：${cause instanceof Error ? cause.message : String(cause)}`)
      return false
    } finally {
      if (historyPending.current === request) historyPending.current = undefined
      if (mounted.current && request === historyRequest.current) setHistoryLoading(false)
    }
  }

  const chatBridge = useMemo(() => {
    function afterModelSelection<Args extends unknown[], Result>(send: (...args: Args) => Promise<Result>) {
      return async (...args: Args) => {
        const pending = modelSelection.current
        if (pending && !(await pending)) throw modelSaveError.current ?? new Error('模型切换失败，消息尚未发送')
        await Promise.all([thinkingSelection.current, speedSelection.current])
        if (speedSaveError.current) throw speedSaveError.current
        if (thinkingSaveError.current) throw thinkingSaveError.current
        return send.apply(bridge, args)
      }
    }
    return {
      ...bridge,
      prompt: afterModelSelection(bridge.prompt),
      followUp: afterModelSelection(bridge.followUp),
    }
  }, [bridge])
  const currentTier = modelServiceTier(state?.model, state?.modelServiceTiers)
  const activeConfiguration = {
    model: state?.model,
    thinkingLevel: state?.thinkingLevel,
    serviceTier: state?.model?.supportsFastMode || currentTier !== 'inherit' ? currentTier : undefined,
  }
  async function submitHostInput(sessionKey: string, input: SubmissionInput, idempotencyKey: string) {
    if (!host) throw new Error('当前没有连接的服务')
    const pending = modelSelection.current
    if (pending && !(await pending)) throw modelSaveError.current ?? new Error('模型切换失败，消息尚未发送')
    await Promise.all([thinkingSelection.current, speedSelection.current])
    if (speedSaveError.current) throw speedSaveError.current
    if (thinkingSaveError.current) throw thinkingSaveError.current
    const { hostId, sessionId } = await bridge.resolveAppSession(sessionKey)
    return host.sessions.submit({ hostId, sessionId }, input, { idempotencyKey })
  }
  const chat = useChatSession({
    submitPlan: host
      ? async (sessionKey, text, options, idempotencyKey) => {
          const receipt = await submitHostInput(sessionKey, { delivery: 'start', text, ...options }, idempotencyKey)
          if (receipt.status === 'failed' || receipt.status === 'cancelled')
            throw new Error(receipt.error ?? '计划提交失败')
        }
      : undefined,
    submitSwarm: swarmSupported ? submitHostInput : undefined,
    onSwarmStarted: swarmEnabled ? onSwarmStarted : undefined,
    swarmEnabled,
    bridge: chatBridge,
    configuration: () => activeConfiguration,
    refresh,
    commands,
    resolvePluginName,
    canSend: () =>
      !loading &&
      !acting &&
      !switching &&
      !preview.current &&
      !current.current.accessChanging &&
      (current.current.status === 'ready' || current.current.status === 'idle') &&
      (!state?.modelSelectionRequired || modelIsAvailable(models, chatRef.current?.pendingConfiguration?.model)),
    isSwitching: () => selection.current.current !== null,
    awaitPendingSwitch: async () => {
      await selection.current.pending
    },
    currentGeneration: () => current.current.generation,
    sessionId: appSession?.sessionId,
    currentSessionKey: () => (selection.current.current || preview.current ? undefined : current.current.sessionKey),
    taskMode: connection.taskMode,
    currentExecutionPolicy: () => {
      const { taskMode, accessRevision } = current.current
      return taskMode === undefined || accessRevision === undefined ? undefined : { taskMode, accessRevision }
    },
    onPolicyConfirmed: receivePolicy,
    onLegacyModeConfirmed: (key, generation, mode) => {
      const cached = views.current.get(key)
      if (cached?.snapshot.connection.generation === generation) {
        const state = cached.snapshot.state
        cached.snapshot = { ...cached.snapshot, state: { ...state, mode } }
      }
    },
    onError: setError,
    onSendStarted: (key, submitted) => {
      const composer = { ...chatRef.current?.captureComposer(), ...submitted }
      const finish = drafts.startSend(key, composer)
      if (!newChat.current) return finish
      const version = ++newChatVersion.current
      newChat.current = false
      saveNewChatView(false)
      const pending = drafts.startSend(newChatDraftKey, composer)
      drafts.set(newChatDraftKey, { draft: '', selectedSkills: [], attachments: [], queueMode: composer.queueMode })
      return (accepted?: boolean) => {
        const hasMessage = views.current.get(key)?.chat.messages.some((message) => message.role === 'user')
        if (!accepted && !hasMessage && newChatVersion.current === version) {
          drafts.set(newChatDraftKey, composer)
          if (current.current.sessionKey === key && !selection.current.current && !newChat.current) {
            newChat.current = true
            saveNewChatView(true)
          }
        }
        pending()
        finish()
      }
    },
    onSendFailed: (key, composer) => {
      if (!key || (key === current.current.sessionKey && !selection.current.current && !preview.current)) {
        void refresh()
        return
      }
      const saved = drafts.get(key)
      if (
        saved &&
        (saved.draft ||
          saved.planDraft ||
          saved.planModeDraft ||
          saved.goalDraft ||
          saved.pluginMentions?.length ||
          saved.fileReferences?.length ||
          saved.selectedSkills.length ||
          saved.attachments.length)
      )
        return 'occupied'
      drafts.set(key, composer)
    },
  })
  chatRef.current = chat
  const draftModel = chat.pendingConfiguration?.model
  useEffect(() => {
    const model = state?.model
    if (loading || switching || previewing || !model || !draftModel) return
    if (modelIsAvailable(models, model) && !modelIsAvailable(models, draftModel))
      chatRef.current?.updateConfiguration({ model, thinkingLevel: state?.thinkingLevel, serviceTier: currentTier })
  }, [
    loading,
    switching,
    previewing,
    state?.model,
    state?.thinkingLevel,
    models,
    draftModel,
    chat.undoing,
    currentTier,
  ])
  const bindDraftSession = useCallback(
    (key: string, sessionId: string) => {
      const saved = drafts.bind(key, sessionId)
      if (saved && !newChat.current && key === current.current.sessionKey && !selection.current.current)
        chatRef.current?.restoreComposer(saved)
    },
    [drafts],
  )
  useEffect(() => {
    const key = newChat.current ? newChatDraftKey : (preview.current?.draftKey ?? connection.sessionKey)
    if (initializedDraft.current && !restoreNewChat.current && key && (!switching || preview.current)) {
      drafts.set(key, chat.captureComposer())
      if (newChat.current)
        saveNewChatView(
          true,
          preview.current?.input ??
            (connection.workspaceKind === 'standalone'
              ? { kind: 'standalone' }
              : { kind: 'project', cwd: connection.cwd }),
        )
    }
  }, [
    drafts,
    connection.sessionKey,
    switching,
    chat.draft,
    chat.goalDraft,
    chat.planModeDraft,
    chat.planDraft,
    chat.selectedSkills,
    chat.pluginMentions,
    chat.pluginAnchors,
    chat.fileReferences,
    chat.fileReferenceAnchors,
    chat.attachments,
    chat.queueMode,
    chat.pendingConfiguration,
    chat.recoveredInputs,
    chat.editingQueue,
    chat.mode,
  ])
  const extensions = useExtensionUI(bridge, chat.setDraft, () => current.current.sessionKey)
  extensionsRef.current = extensions
  // App 仅呈现队首交互；后续排队问题必须真正展示后才能清除提醒。
  const visibleInteraction = extensions.extensionDialogs[0]
  const visibleInputIds = visibleInteraction
    ? [
        JSON.stringify([
          visibleInteraction.sessionKey,
          visibleInteraction.executionGeneration,
          visibleInteraction.requestId,
        ]),
      ]
    : []
  const attentionSessions = useSessionAttention(
    sessions,
    hostId,
    !switching && !previewing && !loading ? (connection.sessionFile ?? connection.sessionKey) : undefined,
    foreground && readVisible,
    chat.chat.running,
    {
      bridge,
      sessionId: appSession?.hostId === hostId ? appSession.sessionId : undefined,
      messages: chat.chat.messages,
      inputRequestIds: visibleInputIds,
      attention: sessionAttention,
      connected: connection.status === 'ready' || connection.status === 'idle',
      onAttention: receiveAttention,
    },
  )

  useEffect(() => {
    mounted.current = true
    const refreshStats = async () => {
      const connection = current.current
      const request = ++statsRequest.current
      const owns = () =>
        mounted.current &&
        !selection.current.current &&
        request === statsRequest.current &&
        connection.generation === current.current.generation &&
        connection.sessionKey === current.current.sessionKey
      try {
        const stats = await bridge.getSessionStats()
        if (owns()) setSessionStats(stats)
      } catch (cause) {
        if (owns()) setError(`无法读取上下文用量：${String(cause)}`)
      }
    }
    const updateConnection = (next: Connection) => {
      if (!mounted.current || next.generation < current.current.generation) return
      const previous = current.current
      next = retainNewerPolicy(next, previous)
      current.current = next
      if (selection.current.current || preview.current) return
      setConnection(next)
      setActiveSession(next.sessionFile ?? next.sessionKey, next.sessionKey)
      if (next.error) setError(next.error)
      else if (
        (next.status === 'ready' && previous.status !== 'ready') ||
        (next.status === 'idle' && (previous.status === 'disconnected' || previous.status === 'connecting'))
      )
        setError('')
      if (selection.current.current) return
      if (next.generation !== previous.generation || next.sessionKey !== previous.sessionKey) {
        synchronization.current.cancel()
        if (previous.sessionKey && chatRef.current)
          drafts.set(newChat.current ? newChatDraftKey : previous.sessionKey, chatRef.current.captureComposer())
        if (next.sessionKey !== previous.sessionKey) {
          if (initializedDraft.current) {
            newChat.current = false
            saveNewChatView(false)
          }
          currentRootAgentId.current = undefined
          syncAgentTree([])
          setForkNotice(null)
          const cached = next.sessionKey && views.current.get(next.sessionKey)
          if (cached) chatRef.current?.restoreChat(cached.chat)
          else chatRef.current?.reset()
          const draft = next.sessionKey && drafts.get(next.sessionKey)
          if (draft) chatRef.current?.restoreComposer(draft)
          else chatRef.current?.clearComposer()
        }
        // 会话或代次变化时旧 Worker 的扩展状态和命令都不再可信。
        extensionsRef.current?.reset()
        setCommands([])
        setExtensionError(undefined)
        dismissedExtensionError.current = undefined
        setError(next.error ?? '')
      }
      const syncedConnection = synced.current
      if (
        (next.status === 'ready' || next.status === 'idle') &&
        (previous.status !== next.status ||
          next.generation !== previous.generation ||
          next.sessionKey !== previous.sessionKey ||
          !syncedConnection ||
          syncedConnection.generation !== next.generation ||
          syncedConnection.sessionKey !== next.sessionKey)
      )
        void refresh()
    }
    const offConnection = bridge.onConnection(updateConnection)
    const offError = bridge.onError((value) => {
      if (
        mounted.current &&
        value.sessionKey === current.current.sessionKey &&
        value.generation >= current.current.generation
      ) {
        if (value.extension) setExtensionError(value)
        else setError(value.message)
      }
    })
    const receiveEvent = (record: DesktopEvent) => {
      if (!mounted.current) return
      const event = record.event
      const extension =
        event.type === 'extension_ui_request' ||
        event.type === 'extension_ui_timeout' ||
        event.type === 'extension_ui_closed'
      const cached = record.sessionKey && views.current.get(record.sessionKey)
      if (cached && record.sequence !== undefined && record.sequence <= cached.sequence) return
      if (event.type === 'access_mode_changed') {
        if (record.sessionKey) receivePolicy(record.sessionKey, eventPolicy(event))
        if (cached) cached.sequence = record.sequence ?? cached.sequence
        return
      }
      if (event.type === 'task_mode_changed') {
        if (cached) {
          cached.snapshot = {
            ...cached.snapshot,
            connection: { ...cached.snapshot.connection, taskMode: event.mode },
            state: { ...cached.snapshot.state, mode: event.mode },
          }
          cached.sequence = record.sequence ?? cached.sequence
        }
        if (
          mounted.current &&
          record.sessionKey === current.current.sessionKey &&
          record.generation === current.current.generation
        ) {
          if (current.current.taskMode !== event.mode) {
            current.current = { ...current.current, taskMode: event.mode }
          }
          if (!selection.current.current && !preview.current && displayed.current.sessionKey === record.sessionKey) {
            if (displayed.current.taskMode !== event.mode) {
              displayed.current = { ...displayed.current, taskMode: event.mode }
            }
            setConnection((value) =>
              value.sessionKey === record.sessionKey && value.taskMode !== event.mode
                ? { ...value, taskMode: event.mode }
                : value,
            )
            setState((value) => (value && value.mode !== event.mode ? { ...value, mode: event.mode } : value))
          }
        }
        return
      }
      const visible =
        record.sessionKey === current.current.sessionKey &&
        record.generation === current.current.generation &&
        !selection.current.current &&
        !preview.current
      if (event.type === 'service_tier_update') {
        if (cached) {
          cached.snapshot = {
            ...cached.snapshot,
            state: { ...cached.snapshot.state, modelServiceTiers: event.modelServiceTiers },
          }
          cached.sequence = record.sequence ?? cached.sequence
        }
        if (visible) setState((value) => value && { ...value, modelServiceTiers: event.modelServiceTiers })
        return
      }
      if (event.type === 'session_info_changed') {
        if (cached) {
          cached.snapshot = { ...cached.snapshot, state: { ...cached.snapshot.state, sessionName: event.name } }
          cached.sequence = record.sequence ?? cached.sequence
        }
        if (visible) setState((state) => state && { ...state, sessionName: event.name })
        return
      }
      if (event.type === 'session_permission_rules_changed') {
        if (cached) {
          cached.snapshot = {
            ...cached.snapshot,
            state: { ...cached.snapshot.state, sessionRuleCount: event.sessionRuleCount },
          }
          cached.sequence = record.sequence ?? cached.sequence
        }
        if (visible) setState((value) => value && { ...value, sessionRuleCount: event.sessionRuleCount })
        return
      }
      const applyCurrent = (event: Parameters<typeof reduceEvent>[1]) => {
        chatRef.current?.applyEvent(event)
        if (cached && chatRef.current) cached.chat = chatRef.current.captureChat()
      }
      if (cached && !extension && !visible) {
        cached.chat = reduceEvent(cached.chat, event)
      }
      if (cached) cached.sequence = record.sequence ?? cached.sequence
      if (!visible) chatRef.current?.observePrompt(record.sessionKey, event)
      if (selection.current.current || preview.current) return
      if (extension) {
        const source = record.agentId && currentAgentTree.current.find((agent) => agent.agentId === record.agentId)
        const dialogEvent =
          event.type !== 'extension_ui_request' ||
          ['select', 'confirm', 'input', 'editor', 'questions', 'permission_approval'].includes(event.method)
        const belongsToRoot = record.rootAgentId && record.rootAgentId === currentRootAgentId.current
        if (((source || belongsToRoot) && dialogEvent) || record.sessionKey === current.current.sessionKey) {
          extensionsRef.current?.handleEvent(event, {
            sessionKey: record.sessionKey ?? '',
            executionGeneration: record.executionGeneration ?? 0,
            source: source
              ? { agentId: source.agentId, name: source.name, rootSessionKey: source.rootSessionKey }
              : belongsToRoot && record.agentId && record.sessionKey !== current.current.sessionKey
                ? { agentId: record.agentId, name: 'Swarm 成员', rootSessionKey: current.current.sessionKey ?? '' }
                : undefined,
          })
        }
        return
      }
      if (event.type === 'agents_update') {
        if (
          event.agents.some((agent) => agent.rootSessionKey === current.current.sessionKey) ||
          record.sessionKey === current.current.sessionKey
        ) {
          const nextAgents = event.agents.filter((agent) => agent.rootSessionKey === current.current.sessionKey)
          syncAgentTree(nextAgents)
          applyCurrent({ ...event, agents: nextAgents })
        }
        return
      }
      if (event.type === 'agent_mailbox') {
        if (
          record.sessionKey === current.current.sessionKey ||
          currentAgentTree.current.some((agent) => agent.rootTaskId === event.message.rootTaskId)
        )
          applyCurrent(event)
        return
      }
      if (!visible) return
      if (event.type === 'plan_state_changed' || event.type === 'plan_saved') {
        const before = chatRef.current?.captureChat()
        applyCurrent(event)
        const after = chatRef.current?.captureChat()
        const document =
          event.type === 'plan_saved'
            ? after?.legacyPlanDocument !== before?.legacyPlanDocument
              ? after?.legacyPlanDocument
              : undefined
            : event.reason === 'saved' && after?.planState !== before?.planState
              ? after?.planState?.document
              : undefined
        if (document) onPlanSavedRef.current?.(document, record.sessionKey)
        return
      }
      if (event.type === 'agent_settled' || event.type === 'history_rewound') chatRef.current?.clearPromptPending()
      applyCurrent(event)
      chatRef.current?.observePrompt(record.sessionKey, event)
      if (event.type === 'message_end' && event.message.role === 'assistant') void refreshStats()
      if (event.type === 'agent_settled' || event.type === 'compaction_end' || event.type === 'history_rewound') {
        setRefreshToken((value) => value + 1)
        void refresh()
      }
    }
    const queue = new SessionStreamEvents(
      receiveEvent,
      (key) => foregroundRef.current && key === current.current.sessionKey,
      (key) => Boolean((key && views.current.has(key)) || selection.current.current),
    )
    streamEvents.current = queue
    const offEvent = bridge.onEvent((record) => {
      selection.current.current?.events.push(record)
      synchronization.current.receive(record)
      queue.push(record)
    })
    void bridge
      .getConnection()
      .then(updateConnection)
      .catch((cause) => {
        if (mounted.current) {
          setError(String(cause))
          setLoading(false)
        }
      })
    return () => {
      mounted.current = false
      if (forkNoticeTimer.current) clearTimeout(forkNoticeTimer.current)
      selection.current.cancel()
      synchronization.current.cancel()
      offConnection()
      offError()
      offEvent()
      queue.dispose()
      if (streamEvents.current === queue) streamEvents.current = null
    }
  }, [bridge, drafts, receivePolicy, refresh, setActiveSession])

  useEffect(() => {
    if (!sessions) return
    const visible = new Set(
      [...sessions.projects.flatMap((project) => project.sessions), ...(sessions.standaloneSessions ?? [])].map(
        (session) => session.id,
      ),
    )
    for (const [key, view] of views.current) {
      if (key !== current.current.sessionKey && !visible.has(key) && !view.chat.running && !view.chat.messages.length) {
        views.current.delete(key)
        drafts.delete(key)
      }
    }
  }, [drafts, sessions])

  const action = useCallback(async (work: (key: string, owns: () => boolean) => Promise<void>, blocking = true) => {
    const key = current.current.sessionKey
    const generation = current.current.generation
    const owns = () =>
      mounted.current && key === current.current.sessionKey && generation === current.current.generation
    if (!key || actionLock.current || selection.current.current || preview.current) return false
    actionLock.current = true
    synchronization.current.cancel()
    historyRequest.current++
    historyPending.current = undefined
    setHistoryLoading(false)
    setHistoryError('')
    commandRequest.current++
    if (blocking) setActing(true)
    setError('')
    try {
      await work(key, owns)
      return true
    } catch (cause) {
      if (owns()) setError(String(cause))
      return false
    } finally {
      actionLock.current = false
      if (blocking && mounted.current) setActing(false)
    }
  }, [])

  const changeGitBranch = async (work: (key: string) => Promise<GitEnvironment>) => {
    const { sessionKey: key, generation } = current.current
    if (
      !key ||
      actionLock.current ||
      selection.current.current ||
      preview.current ||
      current.current.accessChanging ||
      chatRef.current?.undoing
    )
      throw new Error('当前会话仍在处理操作，请稍后切换分支')
    const owns = () =>
      mounted.current && key === current.current.sessionKey && generation === current.current.generation
    actionLock.current = true
    try {
      const environment = await work(key)
      if (owns()) {
        setRefreshToken((value) => value + 1)
        void refreshCommands()
      }
      return environment
    } finally {
      actionLock.current = false
    }
  }

  const select = async (
    work: () => Promise<SessionSelectionResult>,
    target?: string,
    carryDraft = false,
    refreshCommands = true,
    replaceable = false,
    draftSelection?: { input: SelectWorkspace; restoreRef?: SessionRef },
  ) => {
    const previewInput = draftSelection?.input
    if (
      actionLock.current ||
      current.current.accessChanging ||
      chatRef.current?.undoing ||
      selection.current.current?.replaceable === false
    )
      return false
    let succeeded = false
    let transferredMode: TaskMode | undefined
    const replacing = selection.current.current !== null
    const transaction = selection.current.begin(target, replaceable)
    const modeRevision = chatRef.current?.captureModeRevision()
    const owns = () => mounted.current && selection.current.owns(transaction)
    const previousMode = chatRef.current?.mode
    const previous = displayed.current
    const previousPath = previous.sessionFile ?? previous.sessionKey
    const wasNewChat = newChat.current
    if (wasNewChat && chatRef.current) drafts.set(newChatDraftKey, chatRef.current.captureComposer())
    if (previewInput && !wasNewChat) newChatVersion.current++
    if (!previewInput) {
      newChat.current = false
      saveNewChatView(false)
    }
    const savedComposer = previous.sessionKey && drafts.get(previous.sessionKey)
    const sourcePreview = preview.current
    if (preview.current && chatRef.current) drafts.set(preview.current.draftKey, chatRef.current.captureComposer())
    const previousComposer =
      (replacing || preview.current) && savedComposer ? savedComposer : chatRef.current?.captureComposer()
    streamEvents.current?.flush()
    const previousView = previous.sessionKey && views.current.get(previous.sessionKey)
    if (previous.sessionKey && previousComposer) drafts.set(previous.sessionKey, previousComposer)
    if (!replacing && !preview.current && previousView && chatRef.current)
      previousView.chat = chatRef.current.captureChat()
    preview.current = null
    setPreviewing(false)
    synchronization.current.cancel()
    historyRequest.current++
    historyPending.current = undefined
    setHistoryLoading(false)
    setHistoryError('')
    commandRequest.current++
    setSwitching(true)
    setFailedSwitchPath(undefined)
    setSwitchingToPath(target)
    setLoading(false)
    setError('')
    if (target) setActiveSession(target)
    chatRef.current?.clearPromptPending()
    let previewDraftKey: string | undefined
    const showPreview = () => {
      const cached = target
        ? [...views.current.values()].find(
            (view) => view.snapshot.connection.sessionKey === target || view.snapshot.connection.sessionFile === target,
          )
        : undefined
      if (!cached && !previewInput) {
        const summary = [
          ...(sessions?.projects.flatMap((project) => project.sessions) ?? []),
          ...(sessions?.standaloneSessions ?? []),
          ...(sessions?.recents ?? []),
        ].find((session) => session.path === target || session.id === target)
        if (summary) {
          setConnection({
            ...previous,
            sessionKey: undefined,
            sessionFile: summary.path,
            cwd: summary.cwd,
            workspaceKind: summary.workspaceKind,
            sourceProjectCwd: summary.sourceProjectCwd,
          })
          setState((value) => value && { ...value, sessionName: summary.name })
          setAppSession(undefined)
        }
        return
      }
      const draftKey = previewInput
        ? newChatDraftKey
        : (cached?.snapshot.connection.sessionKey ?? `draft:${transaction.id}`)
      previewDraftKey = draftKey
      preview.current = { transaction, draftKey, input: previewInput, restoreRef: draftSelection?.restoreRef }
      const nextState: PiState = cached?.snapshot.state ?? {
        mode: newChatView.current?.mode ?? 'default',
        model: state?.model,
        isStreaming: false,
        isCompacting: false,
        steeringMode: 'one-at-a-time',
        followUpMode: 'all',
        pendingMessageCount: 0,
      }
      const next: Snapshot = cached?.snapshot ?? {
        connection: {
          ...previous,
          sessionKey: undefined,
          sessionFile: undefined,
          sourceProjectCwd: undefined,
          taskMode: undefined,
          accessRevision: undefined,
          cwd: previewInput?.kind === 'project' ? previewInput.cwd : '',
          workspaceKind: previewInput?.kind,
          status: 'idle',
          error: undefined,
        },
        state: nextState,
        messages: [],
        models,
        thinkingLevels,
      }
      setConnection(next.connection)
      setAppSession(next.appSession)
      setState(nextState)
      setSessionStats(next.stats ?? null)
      setCommands([])
      extensionsRef.current?.reset()
      chatRef.current?.loadSnapshot(next, null)
      chatRef.current?.restoreChat(cached?.chat ?? { ...emptyChat, goalsSupported: chat.chat.goalsSupported })
      const failedKey = previewInput && failedCreationDrafts.current.get(JSON.stringify(previewInput))
      if (previewInput) {
        newChat.current = true
      }
      const draft =
        previewInput && !carryDraft
          ? drafts.get(newChatDraftKey)
          : carryDraft
            ? sourcePreview
              ? drafts.get(sourcePreview.draftKey)
              : previousComposer
            : drafts.get(failedKey || draftKey)
      if (!previewInput || !wasNewChat) {
        if (draft) chatRef.current?.restoreComposer(draft)
        else chatRef.current?.clearComposer()
      }
      if (previewInput) {
        const mode = newChatView.current?.mode ?? previousMode ?? 'default'
        newChatView.current = { active: true, target: previewInput, mode }
        drafts.saveNewChatView(newChatView.current)
      }
      setPreviewing(true)
      if (!wasNewChat) extensionsRef.current?.focusDraft()
    }
    const pending = (async () => {
      try {
        showPreview()
        const result = await work()
        if (!owns()) return
        if (result.cancelled) {
          if (previewInput) {
            if (previewDraftKey) {
              if (chatRef.current) drafts.set(previewDraftKey, chatRef.current.captureComposer())
              failedCreationDrafts.current.set(JSON.stringify(previewInput), previewDraftKey)
            }
            setError('会话创建已取消，草稿已保留，请重试')
            return
          }
          const snapshot = await bridge.getSnapshot(snapshotWindow(current.current.sessionKey))
          if (!owns()) return
          preview.current = null
          commitSnapshot(snapshot, transaction.events, modeRevision)
          if (previousComposer) chatRef.current?.restoreComposer(previousComposer)
          setActiveSession(previousPath, previous.sessionKey)
          return
        }
        let transferred: ReturnType<typeof transferDraft> | undefined
        if ((carryDraft || previewInput) && previousComposer) {
          const nextCommands = result.commands ?? (await bridge.getCommands())
          if (!owns()) return
          transferred = transferDraft(
            previewInput ? (chatRef.current?.captureComposer() ?? previousComposer) : previousComposer,
            nextCommands,
          )
          setCommands(nextCommands)
        }
        const draft =
          transferred?.composer ??
          (previewInput && preview.current?.transaction === transaction
            ? chatRef.current?.captureComposer()
            : undefined) ??
          (result.snapshot.connection.sessionKey && drafts.get(result.snapshot.connection.sessionKey))
        if (previewInput && previewDraftKey && result.snapshot.connection.sessionKey) {
          window.dispatchEvent(
            new CustomEvent('pi-meme:workspace-bound', {
              detail: {
                hostId,
                from: previewDraftKey,
                to: result.snapshot.appSession?.sessionId ?? result.snapshot.connection.sessionKey,
              },
            }),
          )
        }
        preview.current = null
        commitSnapshot(result.snapshot, transaction.events, modeRevision)
        if (draft) chatRef.current?.restoreComposer(draft)
        else if (!draft) chatRef.current?.clearComposer()
        if (previewInput && newChatView.current) transferredMode = newChatView.current.mode
        if (previewInput && previewDraftKey) {
          const identity = JSON.stringify(previewInput)
          const failedKey = failedCreationDrafts.current.get(identity)
          if (failedKey && failedKey !== newChatDraftKey) drafts.delete(failedKey)
          failedCreationDrafts.current.delete(identity)
        }
        if (transferred && !previewInput) {
          transferredMode = previousMode
          if (sourcePreview) {
            if (sourcePreview.draftKey !== newChatDraftKey) drafts.delete(sourcePreview.draftKey)
            if (sourcePreview.input) failedCreationDrafts.current.delete(JSON.stringify(sourcePreview.input))
          } else if (previous.sessionKey) drafts.delete(previous.sessionKey)
          setWorkspaceNotice(
            [
              transferred.removedSkills ? '部分技能在当前项目不可用，已转为文字' : '',
              /(?:^|\s)@/u.test(transferred.composer.draft) ? '文件引用将按当前目录解析' : '',
            ]
              .filter(Boolean)
              .join('；'),
          )
        } else setWorkspaceNotice(transferred?.removedSkills ? '部分技能在当前项目不可用，已转为文字' : '')
        succeeded = true
        if (!previewInput && !wasNewChat) extensionsRef.current?.focusDraft()
        setRefreshToken((value) => value + 1)
        const generation = result.snapshot.connection.generation
        if (!carryDraft && refreshCommands)
          void bridge
            .getCommands()
            .then((nextCommands) => {
              if (
                mounted.current &&
                !selection.current.current &&
                generation === current.current.generation &&
                result.snapshot.connection.sessionKey === current.current.sessionKey
              )
                setCommands(nextCommands)
            })
            .catch(() => {})
      } catch (cause) {
        if (!owns()) return
        if (previewInput && preview.current?.transaction === transaction) {
          if (chatRef.current) drafts.set(preview.current.draftKey, chatRef.current.captureComposer())
          failedCreationDrafts.current.set(JSON.stringify(previewInput), preview.current.draftKey)
          setError(String(cause))
          return
        }
        const missing = /ENOENT|会话不存在|运行中的会话不存在|只能打开应用内保存的会话/.test(String(cause))
        if (missing && target) {
          for (const [key, value] of views.current) {
            if (value.snapshot.connection.sessionKey === target || value.snapshot.connection.sessionFile === target)
              views.current.delete(key)
          }
        }
        if (!missing && !previewInput && preview.current?.transaction === transaction && target) {
          setFailedSwitchPath(target)
          setError(`会话同步失败：${String(cause)}`)
          return
        }
        preview.current = null
        try {
          if (current.current.sessionKey !== previous.sessionKey && previousPath) {
            const restored = await bridge.switchSession(previousPath)
            if (!owns()) return
            if (!restored.cancelled) commitSnapshot(restored.snapshot, transaction.events, modeRevision)
          } else {
            const snapshot = await bridge.getSnapshot(snapshotWindow(current.current.sessionKey))
            if (!owns()) return
            commitSnapshot(snapshot, transaction.events, modeRevision)
          }
          if (previousComposer) chatRef.current?.restoreComposer(previousComposer)
          setActiveSession(previousPath, previous.sessionKey)
        } catch {
          if (!owns()) return
          try {
            if (previousView && !previousView.chat.messages.length && !previousView.chat.running)
              await bridge.chooseDirectory(previous.cwd)
            const snapshot = await bridge.getSnapshot(snapshotWindow(current.current.sessionKey))
            if (!owns()) return
            if (previousComposer && previousView && !previousView.chat.messages.length)
              chatRef.current?.restoreComposer(previousComposer)
            commitSnapshot(snapshot, transaction.events, modeRevision)
          } catch (restoreCause) {
            if (owns()) setError(`${String(cause)}；无法恢复会话：${String(restoreCause)}`)
            return
          }
        }
        if (owns()) setError(String(cause))
      } finally {
        if (owns()) {
          selection.current.finish(transaction)
          if (succeeded && transferredMode) void chatRef.current?.changeMode(transferredMode)
          setSwitching(false)
          setPreviewing(Boolean(preview.current))
          setSwitchingToPath(undefined)
          void refreshSessions()
        }
      }
    })()
    selection.current.pending = pending
    await pending
    return succeeded
  }

  const createSession = (
    input: SelectWorkspace,
    { refreshCommands = true, restoreRef }: { refreshCommands?: boolean; restoreRef?: SessionRef } = {},
  ) => {
    if (actionLock.current || current.current.accessChanging || chatRef.current?.undoing) return Promise.resolve(false)
    if (
      !restoreRef &&
      (current.current.status === 'idle' || current.current.status === 'ready') &&
      newChat.current &&
      !selection.current.current &&
      !preview.current &&
      !loading &&
      !error &&
      !chat.chat.running &&
      !chat.chat.messages.length &&
      ((input.kind === 'standalone' && current.current.workspaceKind === 'standalone') ||
        (input.kind === 'project' && input.cwd === current.current.cwd))
    )
      return Promise.resolve(true)
    const identity = JSON.stringify([input, refreshCommands, restoreRef])
    const existing = pendingCreations.current.get(identity)
    if (existing && selection.current.current === existing.transaction) return existing.promise
    const work = () => {
      if (restoreRef) return bridge.restoreSession(restoreRef, snapshotWindow())
      const sameWorkspace =
        (input.kind === 'project' && input.cwd === current.current.cwd) ||
        (input.kind === 'standalone' && current.current.workspaceKind === 'standalone')
      return sameWorkspace ? bridge.newSession(input) : bridge.selectWorkspace(input)
    }
    const pending = select(work, undefined, Boolean(restoreRef), refreshCommands, true, { input, restoreRef })
    const creation = { promise: pending, transaction: selection.current.current }
    pendingCreations.current.set(identity, creation)
    const release = () => {
      if (pendingCreations.current.get(identity) === creation) pendingCreations.current.delete(identity)
    }
    void pending.then(release, release)
    return pending
  }
  restoreDisconnectedDraft.current = async (expected) => {
    const saved = newChatView.current
    if (
      !foregroundRef.current ||
      !expected.sessionKey ||
      !newChat.current ||
      !saved?.active ||
      chat.undoing ||
      chat.chat.running ||
      chat.chat.messages.length ||
      chat.pendingPrompts.some((prompt) => prompt.sessionKey === expected.sessionKey)
    )
      return false
    const session = views.current.get(expected.sessionKey)?.snapshot.appSession
    if (session && (session.temporary || session.sessionFile || session.hostId !== hostId)) return false
    const restoreRef = session && { hostId: session.hostId, sessionId: session.sessionId }
    const restored = await createSession(saved.target, { restoreRef })
    return restored || Boolean(preview.current?.input)
  }
  const retryDraft = () => {
    const pending = preview.current
    return pending?.input ? createSession(pending.input, { restoreRef: pending.restoreRef }) : Promise.resolve(false)
  }
  useEffect(() => {
    if (loading || !initializedDraft.current || !restoreNewChat.current) return
    const saved = restoreNewChat.current
    restoreNewChat.current = undefined
    void createSession(saved.target).then((success) => {
      if (success && newChat.current && !selection.current.current) chatRef.current?.changeMode(saved.mode)
    })
  }, [loading])

  const switchSession = (sessionPath: string) => {
    if (selection.current.current?.target === sessionPath && pendingSwitch.current?.target === sessionPath)
      return pendingSwitch.current.promise
    if (
      !selection.current.current &&
      (sessionPath === current.current.sessionKey || sessionPath === current.current.sessionFile)
    )
      return Promise.resolve(true)
    const cached = [...views.current.values()].find(
      (view) =>
        view.snapshot.connection.sessionKey === sessionPath || view.snapshot.connection.sessionFile === sessionPath,
    )
    const promise = select(
      () => bridge.switchSession(sessionPath, snapshotWindow(cached?.snapshot.connection.sessionKey)),
      sessionPath,
      false,
      true,
      true,
    )
    pendingSwitch.current = { target: sessionPath, promise }
    const release = () => {
      if (pendingSwitch.current?.promise === promise) pendingSwitch.current = null
    }
    void promise.then(release, release)
    return promise
  }
  const selectWorkspace = (input: SelectWorkspace) => {
    if (chat.undoing || actionLock.current || current.current.accessChanging) return Promise.resolve(false)
    if (
      newChat.current &&
      !preview.current &&
      !selection.current.current &&
      ((input.kind === 'standalone' && current.current.workspaceKind === 'standalone') ||
        (input.kind === 'project' && input.cwd === current.current.cwd))
    )
      return Promise.resolve(true)
    return createSession(input)
  }
  const chooseDirectory = async () => {
    if (chat.undoing || actionLock.current || selection.current.current || current.current.accessChanging) return false
    try {
      const project = await bridge.addProjectDirectory()
      if (!project) return false
      return await selectWorkspace({ kind: 'project', cwd: project.cwd })
    } catch (cause) {
      setError(String(cause))
      return false
    }
  }
  const loadHistoryDetails = useCallback(async () => {
    if (selection.current.current || preview.current) return
    const key = current.current.sessionKey
    const cached = key && views.current.get(key)
    if (!key || !cached || cached.snapshot.historyDetails !== 'deferred') return
    const generation = current.current.generation
    const revision = cached.snapshot.historyRevision
    const isCurrent = () =>
      mounted.current &&
      !selection.current.current &&
      !preview.current &&
      current.current.sessionKey === key &&
      current.current.generation === generation &&
      views.current.get(key) === cached &&
      cached.snapshot.historyRevision === revision
    const requestId = `${key}:${generation}:${revision ?? ''}`
    const previous = detailsReads.current.get(requestId)
    if (previous) return previous
    const read = (async () => {
      try {
        const history = await bridge.getSnapshot()
        if (
          !isCurrent() ||
          history.connection.sessionKey !== key ||
          history.connection.generation !== generation ||
          (history.historyRevision && revision && history.historyRevision !== revision)
        )
          return
        cached.snapshot = {
          ...cached.snapshot,
          historyDetails: 'complete',
          sessionEntries: history.sessionEntries,
          branchAttachments: history.branchAttachments,
        }
        const next = {
          ...chatRef.current!.captureChat(),
          sessionEntries: history.sessionEntries,
          branchAttachments: history.branchAttachments ?? [],
        }
        cached.chat = next
        chatRef.current?.restoreChat(next)
      } catch (cause) {
        if (isCurrent()) setError(String(cause))
      }
    })().finally(() => {
      if (detailsReads.current.get(requestId) === read) detailsReads.current.delete(requestId)
    })
    detailsReads.current.set(requestId, read)
    return read
  }, [bridge, connection.sessionKey, connection.generation, switching, previewing, historyRevision])
  const inputDisabled =
    chat.undoing ||
    chat.modeChanging ||
    loading ||
    acting ||
    switching ||
    previewing ||
    (connection.status !== 'ready' && connection.status !== 'idle') ||
    Boolean(connection.accessChanging) ||
    (Boolean(state?.modelSelectionRequired) && !modelIsAvailable(models, draftModel))
  const modelPickerDisabled =
    chat.undoing ||
    loading ||
    acting ||
    switching ||
    previewing ||
    (connection.status !== 'ready' && connection.status !== 'idle') ||
    Boolean(connection.accessChanging)
  const supportedCommands = useMemo(
    () =>
      commands.filter((command) => {
        if (command.source !== 'builtin') return true
        if (command.name === 'goal') return chat.chat.goalsSupported
        if (command.name === 'swarm') return swarmSupported
        return true
      }),
    [commands, chat.chat.goalsSupported, swarmSupported],
  )

  const { document: visiblePlan } = projectVisiblePlan(chat.chat)
  const visiblePlanDocuments = visiblePlan ? [visiblePlan] : []
  const draftSettings = Boolean(chat.editingQueue || chat.chat.running || chat.chat.paused || chat.chat.queuePaused)

  // A draft selected during a turn can outlive it. An explicit idle selection now saves its model and settings together.
  function saveIdleDraft(update: MessageConfiguration) {
    if (!chat.pendingConfiguration) return
    const next = { ...chat.selectedConfiguration, ...update }
    const model = next.model
    if (!model || actionLock.current || selection.current.current || preview.current) return Promise.resolve(false)
    chat.updateConfiguration(update)
    setModelSaving(true)
    modelSaveError.current = undefined
    const previousWrites = [thinkingSelection.current, speedSelection.current]
    const pending = action(async (key, owns) => {
      try {
        await Promise.allSettled(previousWrites)
        if (model.provider !== state?.model?.provider || model.id !== state.model.id) await bridge.setModel(key, model)
        if (
          next.thinkingLevel !== undefined &&
          (next.thinkingLevel !== state?.thinkingLevel ||
            model.provider !== state?.model?.provider ||
            model.id !== state.model.id)
        )
          await bridge.setThinkingLevel(key, next.thinkingLevel)
        if (
          next.serviceTier !== undefined &&
          (model.supportsFastMode ||
            next.serviceTier !== 'inherit' ||
            modelServiceTier(model, state?.modelServiceTiers) !== 'inherit')
        )
          await bridge.setServiceTier(key, model, next.serviceTier)
        if (!owns()) return
        await refresh()
        if (owns()) chat.clearSavedConfiguration(next)
      } catch (cause) {
        modelSaveError.current = cause
        throw cause
      }
    }, false)
    modelSelection.current = pending
    void pending.then(() => {
      if (modelSelection.current === pending) modelSelection.current = null
      if (mounted.current) setModelSaving(false)
    })
    return pending
  }

  const selectModel = (model: PiModel) => {
    if (chat.undoing) return Promise.resolve(false)
    if (draftSettings) {
      chat.updateConfiguration({
        model,
        serviceTier: modelServiceTier(model, state?.modelServiceTiers),
        thinkingLevel: resolveSessionThinkingLevel(model, chat.selectedConfiguration.thinkingLevel ?? 'medium'),
      })
      return Promise.resolve(true)
    }
    const savedDraft = saveIdleDraft({
      model,
      serviceTier: modelServiceTier(model, state?.modelServiceTiers),
      thinkingLevel: resolveSessionThinkingLevel(model, chat.selectedConfiguration.thinkingLevel ?? 'medium'),
    })
    if (savedDraft) return savedDraft
    if (!current.current.sessionKey || actionLock.current || selection.current.current) return Promise.resolve(false)
    if (
      state?.model?.provider === model.provider &&
      state.model.id === model.id &&
      !state.modelSelectionRequired &&
      !state.modelFallback
    )
      return Promise.resolve(true)
    const previousModel = state?.model
    const previousRequired = state?.modelSelectionRequired
    setModelSaving(true)
    modelSaveError.current = undefined
    const pending = action(async (key, owns) => {
      setState((value) => value && { ...value, model, modelSelectionRequired: false })
      try {
        await Promise.allSettled([speedSelection.current, thinkingSelection.current])
        const selected = await bridge.setModel(key, model)
        if (!owns()) return
        setState((value) => value && { ...value, model: selected, modelSelectionRequired: false })
        await refresh()
        const levels = await bridge.getAvailableThinkingLevels().catch(() => [])
        if (!owns()) return
        setThinkingLevels(levels)
      } catch (cause) {
        modelSaveError.current = cause
        if (owns())
          setState((value) => value && { ...value, model: previousModel, modelSelectionRequired: previousRequired })
        throw cause
      }
    }, false)
    modelSelection.current = pending
    void pending.then(() => {
      if (modelSelection.current === pending) modelSelection.current = null
      if (mounted.current) setModelSaving(false)
    })
    return pending
  }

  const selectServiceTier = (tier: ServiceTier) => {
    if (chat.undoing) return
    if (draftSettings) {
      chat.updateConfiguration({ serviceTier: tier })
      return
    }
    if (saveIdleDraft({ serviceTier: tier })) return
    const model = state?.model
    const { sessionKey: key, generation } = current.current
    if (!model || !key || actionLock.current || selection.current.current || preview.current) return
    const owns = () =>
      mounted.current && current.current.sessionKey === key && current.current.generation === generation
    synchronization.current.cancel()
    setError('')
    setState(
      (value) => value && { ...value, modelServiceTiers: updateModelServiceTier(model, tier, value.modelServiceTiers) },
    )
    speedSaveError.current = undefined
    const modelPending = modelSelection.current
    const pending = Promise.resolve(speedSelection.current)
      .catch(() => {})
      .then(async () => {
        if (modelPending && !(await modelPending)) throw modelSaveError.current ?? new Error('模型切换失败')
        await bridge.setServiceTier(key, model, tier)
      })
    speedSelection.current = pending
    void pending.catch(async (cause) => {
      if (!owns() || speedSelection.current !== pending) return
      speedSaveError.current = cause
      setError(String(cause))
      const saved = await bridge
        .getSnapshot()
        .then((snapshot) => snapshot.state.modelServiceTiers)
        .catch(() => state?.modelServiceTiers)
      if (owns() && speedSelection.current === pending)
        setState((value) => value && { ...value, modelServiceTiers: saved })
    })
  }

  const selectThinkingLevel = (level: SessionThinkingLevel) => {
    if (chat.undoing) return
    if (draftSettings) {
      chat.updateConfiguration({ thinkingLevel: level })
      return
    }
    if (saveIdleDraft({ thinkingLevel: level })) return
    const key = current.current.sessionKey
    const generation = current.current.generation
    const owns = () =>
      mounted.current && key === current.current.sessionKey && generation === current.current.generation
    if (!key || actionLock.current || selection.current.current || preview.current) return
    const request = ++thinkingRequest.current
    const previousLevel = state?.thinkingLevel
    synchronization.current.cancel()
    setError('')
    setState((value) => value && { ...value, thinkingLevel: level })
    thinkingSaveError.current = undefined
    const modelPending = modelSelection.current
    const pending = Promise.resolve(thinkingSelection.current)
      .catch(() => {})
      .then(async () => {
        if (modelPending && !(await modelPending)) throw modelSaveError.current ?? new Error('模型切换失败')
        await bridge.setThinkingLevel(key, level)
        const snapshot = await bridge.getSnapshot()
        if (owns() && request === thinkingRequest.current) {
          setState((value) => value && { ...value, thinkingLevel: snapshot.state.thinkingLevel })
          setThinkingLevels(snapshot.thinkingLevels ?? [])
        }
      })
    thinkingSelection.current = pending
    void pending.catch(async (cause) => {
      if (owns() && request === thinkingRequest.current) {
        thinkingSaveError.current = cause
        setError(String(cause))
        const savedLevel = await bridge
          .getSnapshot()
          .then((snapshot) => snapshot.state.thinkingLevel)
          .catch(() => previousLevel)
        if (owns() && request === thinkingRequest.current)
          setState((value) => value && { ...value, thinkingLevel: savedLevel })
      }
    })
  }

  const resetModelDefaults = () => {
    if (chat.undoing) return
    const resolvedDefault = defaultModel
      ? models.find((m) => m.provider === defaultModel.provider && m.id === defaultModel.id)
      : undefined
    const targetModel = resolvedDefault ?? chat.selectedConfiguration.model ?? state?.model
    const targetThinking = resolveModelThinkingLevel(targetModel, defaultThinkingLevel ?? 'medium')
    if (draftSettings) {
      chat.updateConfiguration({
        ...(targetModel ? { model: targetModel } : {}),
        thinkingLevel: targetThinking,
        serviceTier: 'inherit',
      })
      return
    }
    if (
      saveIdleDraft({
        ...(targetModel ? { model: targetModel } : {}),
        thinkingLevel: targetThinking,
        serviceTier: 'inherit',
      })
    )
      return
    const needsModelChange = Boolean(
      resolvedDefault &&
      (state?.model?.provider !== resolvedDefault.provider ||
        state?.model?.id !== resolvedDefault.id ||
        state?.modelSelectionRequired ||
        state?.modelFallback),
    )
    const needsThinkingChange = state?.thinkingLevel !== targetThinking
    const needsServiceTierChange = Boolean(
      targetModel && modelServiceTier(targetModel, state?.modelServiceTiers) !== 'inherit',
    )
    if (!needsModelChange && !needsThinkingChange && !needsServiceTierChange) return
    if (!current.current.sessionKey || actionLock.current || selection.current.current || preview.current) return
    const previousModel = state?.model
    const previousRequired = state?.modelSelectionRequired
    const previousThinking = state?.thinkingLevel
    const previousTiers = state?.modelServiceTiers
    const previousWrites = [modelSelection.current, thinkingSelection.current, speedSelection.current]
    const request = ++thinkingRequest.current
    setModelSaving(true)
    modelSaveError.current = undefined
    thinkingSaveError.current = undefined
    speedSaveError.current = undefined
    const pending = action(async (key, owns) => {
      setState(
        (value) =>
          value && {
            ...value,
            ...(needsModelChange && resolvedDefault ? { model: resolvedDefault, modelSelectionRequired: false } : {}),
            ...(needsThinkingChange || needsModelChange ? { thinkingLevel: targetThinking } : {}),
            ...(needsServiceTierChange && targetModel
              ? { modelServiceTiers: updateModelServiceTier(targetModel, 'inherit', value.modelServiceTiers) }
              : {}),
          },
      )
      try {
        await Promise.allSettled(previousWrites)
        if (needsModelChange && resolvedDefault) {
          const selected = await bridge.setModel(key, resolvedDefault)
          if (!owns()) return
          setState((value) => value && { ...value, model: selected, modelSelectionRequired: false })
        }
        if (needsThinkingChange || needsModelChange) {
          await bridge.setThinkingLevel(key, targetThinking)
        }
        if (needsServiceTierChange && targetModel) {
          await bridge.setServiceTier(key, targetModel, 'inherit')
        }
        if (!owns()) return
        await refresh()
        const levels = await bridge.getAvailableThinkingLevels().catch(() => [])
        if (owns() && request === thinkingRequest.current) setThinkingLevels(levels)
      } catch (cause) {
        modelSaveError.current = cause
        if (owns()) {
          const saved = await bridge.getSnapshot().catch(() => null)
          if (owns()) {
            setState((value) =>
              value
                ? saved
                  ? saved.state
                  : {
                      ...value,
                      model: previousModel,
                      modelSelectionRequired: previousRequired,
                      thinkingLevel: previousThinking,
                      modelServiceTiers: previousTiers,
                    }
                : value,
            )
          }
        }
        throw cause
      }
    }, false)
    modelSelection.current = pending
    void pending.then(() => {
      if (modelSelection.current === pending) modelSelection.current = null
      if (mounted.current) setModelSaving(false)
    })
  }

  return {
    bindDraftSession,
    hasUnstoredDraft: drafts.hasUnstoredInput,
    hasDraftInput: drafts.hasInput,
    captureDraft: () => ({ composer: chat.captureComposer(), mode: chat.mode }),
    clearDraft: () => {
      chat.clearComposer()
      drafts.delete(newChat.current ? newChatDraftKey : (current.current.sessionKey ?? ''))
    },
    selectLocation: async (
      input: SelectWorkspace,
      incoming?: { composer: ComposerSnapshot; mode: import('@pi-meme/contracts/plan').TaskMode },
    ) => {
      const changed = await createSession(input, { refreshCommands: !incoming })
      if (changed && incoming) {
        const expected = { ...current.current }
        const commands = await bridge.getCommands().catch(() => [] as PiSlashCommand[])
        if (
          expected.sessionKey !== current.current.sessionKey ||
          expected.generation !== current.current.generation ||
          selection.current.current
        )
          return false
        const transferred = transferDraft(incoming.composer, commands)
        chat.restoreComposer(transferred.composer)
        chat.changeMode(incoming.mode)
        setCommands(commands)
        setWorkspaceNotice(transferred.removedSkills ? '部分技能在当前服务不可用，已转为文字' : '')
      }
      return changed
    },
    switchGitBranch: (branch: string) => changeGitBranch((key) => bridge.switchGitBranch(key, branch)),
    createGitBranch: (name: string, base: string) => changeGitBranch((key) => bridge.createGitBranch(key, name, base)),
    createGitWorktree: (base: string) =>
      select(
        async () => {
          const result = await bridge.createGitWorktree(current.current.sessionKey!, base)
          if (result.selectionError) throw new Error(`Worktree 已创建：${result.cwd}；${result.selectionError}`)
          return result.selection
        },
        undefined,
        true,
      ),
    planDocuments: visiblePlanDocuments,
    planDraft: chat.planDraft,
    setPlanDraft: (text: string) => {
      if (connection.sessionKey === current.current.sessionKey) chat.setPlanDraft(text)
      else if (connection.sessionKey) {
        const saved = drafts.get(connection.sessionKey)
        if (saved) drafts.set(connection.sessionKey, { ...saved, planDraft: text })
      }
    },
    chat: chat.chat,
    activeConfiguration,
    appSession,
    chatStream: chat.chatStream,
    pendingPrompt: chat.pendingPrompts.find((prompt) => prompt.sessionKey === connection.sessionKey),
    loadOlderMessages,
    historyLoading,
    historyError,
    connection,
    hasConnected,
    state,
    models,
    defaultModel,
    defaultThinkingLevel,
    refreshModelDefaults,
    resetModelDefaults,
    commands: supportedCommands,
    refreshSnapshot: refresh,
    refreshCommands,
    sessions: attentionSessions,
    setReadVisible,
    sessionsLoading,
    refreshMenu: async () => {
      await refreshSessions()
      await refresh()
    },
    applyMenuDeletion: async (result: WorkspaceDeletionResult) => {
      for (const key of result.deletedKeys) {
        drafts.delete(key)
        views.current.delete(key)
      }
      if (result.selection && !result.selection.cancelled) {
        const snapshot = result.selection.snapshot
        if (
          snapshot.connection.sessionKey === current.current.sessionKey &&
          snapshot.connection.generation === current.current.generation &&
          !selection.current.current
        ) {
          await refresh()
          setRefreshToken((value) => value + 1)
        }
      }
      await refreshSessions()
    },
    error,
    workspaceNotice,
    selectWorkspace,
    navigationDisabledReason:
      chat.undoing || acting || modelSaving || connection.accessChanging || loading
        ? '正在保存会话或更新配置，请完成后再切换'
        : switching && !selection.current.current?.replaceable
          ? '正在创建分支或切换 Git，请完成后再切换会话'
          : undefined,
    workspaceDisabledReason: chat.undoing
      ? '正在撤销消息，请稍后选择项目'
      : acting || (switching && !newChat.current) || loading
        ? '正在切换会话或更新配置，请稍后选择项目'
        : undefined,
    mode: chat.mode,
    changeMode: chat.changeMode,
    activatePlan: chat.activatePlan,
    activateGoal: chat.activateGoal,
    activateSwarm: chat.activateSwarm,
    canStartSwarm: swarmEnabled && chat.canStartSwarm,
    swarmSupported,
    swarmTaskRetrySupported,
    compactNow: chat.compactNow,
    goal: chat.chat.goal,
    goalsSupported: chat.chat.goalsSupported,
    planModeDraft: chat.planModeDraft,
    setPlanModeDraft: chat.setPlanModeDraft,
    goalDraft: chat.goalDraft,
    setGoalDraft: chat.setGoalDraft,
    goalOpen: chat.goalOpen,
    setGoalOpen: chat.setGoalOpen,
    goalEditing: chat.goalEditing,
    goalAction: chat.goalAction,
    saveGoal: chat.saveGoal,
    recoveredInputs: chat.recoveredInputs,
    restoreQueuedInput: chat.restoreQueuedInput,
    draft: chat.draft,
    composerHint: chat.composerHint,
    acceptComposerHint: chat.acceptComposerHint,
    dismissComposerHint: chat.dismissComposerHint,
    selectedSkills: chat.selectedSkills,
    setSelectedSkills: chat.setSelectedSkills,
    fileReferences: chat.fileReferences,
    fileReferenceAnchors: chat.fileReferenceAnchors,
    setFileReferences: chat.setFileReferences,
    addFileReferences: chat.addFileReferences,
    removeFileReference: chat.removeFileReference,
    pluginMentions: chat.pluginMentions,
    setPluginMentions: chat.setPluginMentions,
    attachments: chat.attachments,
    sendingAttachments: chat.sendingAttachments,
    scrollToBottomVersion: chat.scrollToBottomVersion,
    queueMode: chat.queueMode,
    ...extensions,
    extensionDialogs: switching ? [] : extensions.extensionDialogs,
    answerExtensionDialog: async (...args: Parameters<typeof extensions.answerExtensionDialog>) => {
      setError('')
      await extensions.answerExtensionDialog(...args)
    },
    presetSource: state?.presetSource,
    downgradedFrom,
    resetPermissionPreset: async () => {
      if (!host) throw new Error('当前没有连接的服务')
      const key = current.current.sessionKey
      if (!key) return
      const ref = await bridge.resolveAppSession(key)
      const policy = await host.sessions.resetPermissionPreset(ref, {
        idempotencyKey: window.crypto.randomUUID(),
      })
      receivePolicy(key, policy)
      await refresh()
    },
    sessionRuleCount: state?.sessionRuleCount ?? 0,
    clearSessionPermissionRules: async () => {
      if (!host) throw new Error('当前没有连接的服务')
      const key = current.current.sessionKey
      if (!key) return
      const ref = await bridge.resolveAppSession(key)
      const result = await host.sessions.clearSessionPermissionRules(ref, {
        idempotencyKey: window.crypto.randomUUID(),
      })
      const cached = views.current.get(key)
      if (cached) {
        cached.snapshot = {
          ...cached.snapshot,
          state: { ...cached.snapshot.state, sessionRuleCount: result.sessionRuleCount },
        }
      }
      if (mounted.current && current.current.sessionKey === key) {
        setState((value) => value && { ...value, sessionRuleCount: result.sessionRuleCount })
      }
    },
    accessBusy:
      loading ||
      acting ||
      accessUpdating ||
      chat.modeChanging ||
      switching ||
      previewing ||
      chat.chat.running ||
      connection.status === 'connecting' ||
      Boolean(connection.accessChanging),
    setAccessMode: (mode: PermissionPreset) =>
      action(async (key, owns) => {
        setAccessUpdating(true)
        try {
          const policy = await bridge.setAccessMode(key, mode, connection.accessRevision)
          if (policy) receivePolicy(key, policy)
        } finally {
          if (mounted.current) setAccessUpdating(false)
          if (owns()) await refresh()
        }
      }, false),
    busy: inputDisabled || chat.chat.running,
    modelPickerDisabled,
    modelSaving,
    loadHistoryDetails,
    historyDetailsDeferred: Boolean(
      connection.sessionKey && views.current.get(connection.sessionKey)?.snapshot.historyDetails === 'deferred',
    ),
    retryNewChat: newChat.current && preview.current?.input && !switching ? retryDraft : undefined,
    retrySwitch: failedSwitchPath ? () => switchSession(failedSwitchPath) : undefined,
    isNewChat: newChat.current,
    workspaceUiKey: preview.current?.draftKey ?? connection.sessionKey ?? 'new',
    cachedChat: (key: string) => views.current.get(key)?.chat,
    synchronizing: switching && previewing,
    navigationBusy: acting || switching,
    inputDisabled,
    canUndoMessages: !inputDisabled && !chat.undoing && chat.editingQueue === null && !chat.composerFiles.uploading,
    draftEditable: newChat.current || Boolean(preview.current?.input) || !inputDisabled,
    contentLoading: switching && !previewing,
    loading,
    switching,
    switchingToPath,
    refreshToken,
    setDraft: chat.setDraft,
    composerStore: chat.composerStore,
    composerFiles: chat.composerFiles,
    canSubmitComposer: chat.canSubmitComposer,
    dispatchPreparedComposer: chat.dispatchPreparedComposer,
    submitPlan: chat.submitPlan,
    submitVisualization: chat.submitVisualization,
    submitBrowserFeedback: chat.submitBrowserFeedback,
    failedDrafts: chat.failedDrafts,
    restoreFailedDraft: chat.restoreFailedDraft,
    setError,
    extensionError,
    dismissExtensionError: () => {
      dismissedExtensionError.current = extensionError
      setExtensionError(undefined)
    },
    setAttachments: chat.setAttachments,
    setQueueMode: chat.setQueueMode,
    undoing: chat.undoing,
    selectedConfiguration: chat.selectedConfiguration,
    configurationChanged: chat.configurationChanged,
    previewUndoMessage: chat.previewUndoMessage,
    undoMessage: async (...args: Parameters<typeof chat.undoMessage>) => {
      await chat.undoMessage(...args)
      extensions.focusDraft()
      setRefreshToken((value) => value + 1)
    },
    cancelEdit: chat.cancelEdit,
    chooseDirectory,
    newSession: () =>
      createSession(
        preview.current?.input ??
          (current.current.workspaceKind === 'standalone'
            ? { kind: 'standalone' }
            : { kind: 'project', cwd: current.current.cwd }),
      ),
    newSessionInProject: (cwd: string) => createSession({ kind: 'project', cwd }),
    switchSession,
    forkReply: (timestamp: number) => {
      const key = current.current.sessionKey
      const sourcePath = displayed.current.sessionFile ?? current.current.sessionFile
      if (!key) return Promise.resolve()
      setForkNotice(null)
      setForking(true)
      return select(() => bridge.forkReply(key, timestamp))
        .then(() => {
          // select 失败时会恢复原会话，这里用会话标识变化判断是否真的切到了新分支。
          if (current.current.sessionKey === key) return
          setForkNotice({ sourcePath: sourcePath ?? '' })
          if (forkNoticeTimer.current) clearTimeout(forkNoticeTimer.current)
          forkNoticeTimer.current = setTimeout(setForkNotice, 8000, null)
        })
        .finally(() => {
          if (mounted.current) setForking(false)
        })
    },
    forking,
    forkNotice,
    dismissForkNotice: () => setForkNotice(null),
    openForkSource: (sourcePath: string) => {
      setForkNotice(null)
      return switchSession(sourcePath)
    },
    togglePin: (path: string) =>
      action(async () => {
        await bridge.togglePin(path)
        await refreshSessions()
      }),
    refreshSessions,
    send: chat.send,
    submitComposer: chat.submitComposer,
    taskControl: chat.taskControl,
    queuesMessage: chat.queuesMessage,
    resumeQueue: chat.resumeQueue,
    steerQueueInput: chat.steerQueueInput,
    deleteQueueInput: chat.deleteQueueInput,
    editingQueue: chat.editingQueue,
    savingQueue: chat.savingQueue,
    editQueueInput: async (id: string) => {
      await chat.editQueueInput(id)
      extensions.focusDraft()
    },
    clearQueue: () => action(() => chat.clearQueue()),
    setSteeringMode: (mode: PiState['steeringMode']) =>
      action(async (key, owns) => {
        const next = await bridge.setSteeringMode(key, mode)
        if (owns()) setState(next)
      }),
    setFollowUpMode: (mode: PiState['followUpMode']) =>
      action(async (key, owns) => {
        const next = await bridge.setFollowUpMode(key, mode)
        if (owns()) setState(next)
      }),
    selectModel,
    selectServiceTier,
    selectThinkingLevel,
    thinkingLevels,
    sessionStats,
  }
}
