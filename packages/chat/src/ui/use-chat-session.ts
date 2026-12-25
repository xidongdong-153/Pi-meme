import type { SessionExecutionPolicy } from '@pi-meme/contracts/agent-access'
import type { SessionRef, SubmissionInput, SubmissionReceipt } from '@pi-meme/contracts/app-host'
import { parseSwarmCommand, removeSwarmCommandTokens } from '@pi-meme/contracts/swarm'
import type { VisualizationMessageContext } from '@pi-meme/contracts/visualize'
import { parseGoalCommand, validateGoalInput, type GoalEdit } from '@pi-meme/contracts/goal'
import { visibleComposerHint } from './composer/composer-hint'
import { queuedDraft } from './composer/restore-queued-input'
import { restoreUserMessageDraft } from './composer/restore-user-message'
import { ChatStream } from './model/chat-stream'
import { PendingPrompts } from './model/pending-prompts'
import type { ChatState } from './model/types'
import { prepareComposerMessage } from './composer/plan-input'
import { SessionMode } from './composer/session-mode'
import { canStartSwarm, queuesMessage, taskAction, type TaskAction, type TaskControl } from './composer/task-control'
import {
  normalizePlanMessage,
  type TaskMode,
  type QueuedInput,
  type MessageConfiguration,
  sameMessageConfiguration,
  type PlanAction,
  type MessageOptions,
  type UndoMessageOptions,
} from '@pi-meme/contracts/plan'
import type { FileCodeReference } from '@pi-meme/contracts/file-references'
import { skillMarker } from '@pi-meme/contracts/skills'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ComposerDraftStore, type ComposerDraftState } from './composer/composer-state'
import { draftOffsetToLogicalOffset, logicalOffsetToDraftOffset } from './composer/editor-file-ref-tokens'
import { useComposerFiles } from './composer/use-composer-files'
import type { ComposerIntent, ComposerProcessingRecord } from '@pi-meme/plugin-sdk/composer'
import type { ChatBridge, DesktopEvent, Snapshot } from '@pi-meme/contracts/desktop'
import {
  builtinCommand,
  freshSessionCommandError,
  type PiMessage,
  type PiPluginMention,
  type PiSlashCommand,
} from '@pi-meme/contracts/pi'
import { applyEvent as reduceEvent, emptyChat, restoreSnapshot } from './model/state'
import { messageWithAttachments, type ComposerAttachment as Attachment } from './composer/image-attachment'

type TaskRequest = { key: string; generation: number; action: TaskAction }

const emptySkills: PiSlashCommand[] = []

function sameBashOutputDetails(before: unknown, after: unknown) {
  if (before === undefined || after === undefined) return before === after
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return false
  if (Array.isArray(before) || Array.isArray(after)) return false
  const keys = Object.keys(after)
  return (
    keys.length === Object.keys(before).length &&
    keys.every(
      (key) =>
        (key === 'truncation' || key === 'fullOutputPath' || key === 'fullOutputError') &&
        Object.hasOwn(before, key) &&
        Object.is(Reflect.get(before, key), Reflect.get(after, key)),
    )
  )
}

function isPlainToolOutput(state: ChatState, event: Parameters<typeof reduceEvent>[1]) {
  if (event.type !== 'tool_execution_update' || event.toolName !== 'bash' || event.source) return false
  const previous = state.tools[event.toolCallId]
  if (
    !previous ||
    previous.status !== 'running' ||
    previous.name !== event.toolName ||
    previous.source ||
    (event.parentToolCallId ?? previous.parentToolCallId) !== previous.parentToolCallId
  )
    return false
  // 只合并内置 Bash 的纯正文。参数、来源或结构化详情变化仍立即呈现。
  const before = previous.args
  const after = event.args
  if (before !== after) {
    if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return false
    const keys = Object.keys(before)
    if (
      keys.length !== Object.keys(after).length ||
      keys.some((key) => !Object.hasOwn(after, key) || !Object.is(Reflect.get(before, key), Reflect.get(after, key)))
    )
      return false
  }
  const result = event.partialResult
  return (
    result != null &&
    typeof result === 'object' &&
    sameBashOutputDetails(
      previous.result && typeof previous.result === 'object' ? Reflect.get(previous.result, 'details') : undefined,
      result.details,
    ) &&
    Array.isArray(result.content) &&
    result.content.every(
      (part: unknown) => part != null && typeof part === 'object' && 'type' in part && part.type === 'text',
    )
  )
}

export type QueueMode = 'steering' | 'followUp'

export type ComposerSnapshot = {
  selection?: { anchor: number; focus: number } | null
  planDraft?: string
  goalDraft?: true
  draft: string
  selectedSkills: PiSlashCommand[]
  pluginMentions?: string[]
  pluginAnchors?: Record<string, number>
  fileReferences?: FileCodeReference[]
  fileReferenceAnchors?: Record<string, number>
  attachments: Attachment[]
  queueMode: QueueMode
  recoveredInputs?: QueuedInput[]
  pendingConfiguration?: MessageConfiguration
}

export type ChatSessionOptions = {
  submitPlan?: (sessionKey: string, text: string, options: MessageOptions, idempotencyKey: string) => Promise<void>
  submitSwarm?: (sessionKey: string, input: SubmissionInput, idempotencyKey: string) => Promise<SubmissionReceipt>
  onSwarmStarted?: (session: SessionRef) => void
  swarmEnabled?: boolean
  bridge: ChatBridge
  configuration?: () => MessageConfiguration
  commands: PiSlashCommand[]
  resolvePluginName?: (id: string) => string | undefined
  refresh?: () => Promise<void>
  /** 连接就绪且没有互斥操作时返回 true */
  canSend: () => boolean
  /** 会话切换进行中时返回 true */
  isSwitching: () => boolean
  /** 存在后台会话切换时先等待其结束 */
  awaitPendingSwitch: () => Promise<void>
  currentGeneration: () => number
  sessionId?: string
  currentSessionKey: () => string | undefined
  taskMode?: TaskMode
  currentExecutionPolicy: () => Pick<SessionExecutionPolicy, 'taskMode' | 'accessRevision'> | undefined
  onPolicyConfirmed: (sessionKey: string, policy: SessionExecutionPolicy) => void
  onLegacyModeConfirmed: (sessionKey: string, generation: number, mode: TaskMode) => void
  onError: (message: string) => void
  /** 请求返回前保留待发送草稿；返回的函数在请求结束后释放保留记录。 */
  onSendStarted?: (sessionKey: string, composer: ComposerSnapshot) => (accepted?: boolean) => void
  /** 刷新当前会话或保存后台草稿；原位置已有新草稿时将失败的输入单独保留。 */
  onSendFailed?: (sessionKey: string | undefined, composer: ComposerSnapshot) => 'occupied' | void
}

/**
 * 聊天数据、草稿、附件与发送行为。连接、快照与事件订阅由 desktop 协调。
 */
export function useChatSession(options: ChatSessionOptions) {
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const [chat, setRenderedChat] = useState(emptyChat)
  const [chatStream] = useState(() => new ChatStream(emptyChat))
  const [outgoing] = useState(() => new PendingPrompts())
  const pendingPrompts = useSyncExternalStore(outgoing.subscribe, outgoing.getSnapshot, outgoing.getSnapshot)
  const promptReceiptsSupported = useRef(false)
  const [scrollRequest, setScrollRequest] = useState<{ sessionKey: string; version: number }>()
  const setChat = useCallback(
    (value: ChatState | ((state: ChatState) => ChatState)) => {
      chatStream.update(value)
      setRenderedChat(chatStream.getSnapshot())
    },
    [chatStream],
  )
  const [composerStore] = useState(() => new ComposerDraftStore())
  const composerState = useSyncExternalStore(
    composerStore.subscribe,
    composerStore.getSnapshot,
    composerStore.getSnapshot,
  )
  const {
    draft,
    selectedSkills,
    pluginMentions,
    pluginAnchors,
    fileReferences,
    fileReferenceAnchors,
    attachments,
    queueMode,
  } = composerState
  const {
    setDraft,
    setSelectedSkills,
    setPluginMentions,
    setFileReferences,
    addFileReferences,
    removeFileReference,
    setAttachments,
    setQueueMode,
  } = composerStore
  const submissionIntegration = useRef<{
    blocked: () => string | undefined
    isPreparedCurrent?: () => boolean
    prepare: (
      value: ComposerDraftState,
      intent: ComposerIntent,
      signal: AbortSignal,
    ) => Promise<{ composer: ComposerDraftState; records: readonly ComposerProcessingRecord[] } | null>
  } | null>(null)
  const preparingSubmission = useRef(false)
  const planSubmissions = useRef(new Map<string, { fingerprint: string; id: string; options: MessageOptions }>())
  const swarmSubmissions = useRef(new Map<string, { fingerprint: string; id: string; input: SubmissionInput }>())
  const [sendingAttachments, setSendingAttachments] = useState<Attachment[]>([])
  const [failedDrafts, setFailedDrafts] = useState<Array<{ sessionKey: string; composer: ComposerSnapshot }>>([])
  const [planDraft, setPlanDraft] = useState('')
  const [goalDraft, setGoalDraft] = useState<ComposerSnapshot['goalDraft']>()
  const [goalOpen, setGoalOpen] = useState(false)
  const [goalEditing, setGoalEditing] = useState(false)
  const [dismissedHint, setDismissedHint] = useState<string | undefined>(undefined)
  const hintSession = useRef<string | undefined>(undefined)
  const composerHintRef = useRef<string | undefined>(undefined)
  const [legacyMode, setLegacyMode] = useState<TaskMode>('default')
  const modeWrites = useRef<Promise<unknown>>(Promise.resolve())
  const pendingMode = useRef<{
    key: string
    generation: number
    mode: TaskMode
    promise: Promise<boolean>
  } | null>(null)
  const [modeChange, setModeChange] = useState<{ key: string; generation: number } | null>(null)
  const legacyModeRef = useRef<TaskMode>('default')
  const modes = useRef(new SessionMode())
  const [recoveredInputs, setRecoveredInputs] = useState<QueuedInput[]>([])
  const [pendingConfiguration, setPendingConfiguration] = useState<MessageConfiguration>()
  const configurationRef = useRef<MessageConfiguration | undefined>(undefined)
  const undoPending = useRef<{ key: string; generation: number } | null>(null)
  const [undoRequest, setUndoRequest] = useState<{ key: string; generation: number } | null>(null)
  const [editingQueue, setEditingQueue] = useState<string | null>(null)
  const queueEdit = useRef<{ id: string; key: string; restore: ComposerSnapshot; mode: TaskMode } | null>(null)
  const queueEditPending = useRef(false)
  const [savingQueue, setSavingQueue] = useState(false)
  const latestComposer = useRef<ComposerSnapshot>({ draft, selectedSkills, attachments, queueMode })
  latestComposer.current = {
    selection: composerStore.getSnapshot().selection,
    draft,
    planDraft,
    goalDraft,
    selectedSkills,
    attachments,
    queueMode,
    pendingConfiguration,
    ...(pluginMentions.length ? { pluginMentions, pluginAnchors } : {}),
    ...(fileReferences.length ? { fileReferences, fileReferenceAnchors } : {}),
  }
  const promptPending = useRef(false)
  const sendingPrompt = useRef<symbol | null>(null)
  const taskPending = useRef<TaskRequest | null>(null)
  const [taskRequest, setTaskRequest] = useState<TaskRequest | null>(null)
  const optionsRef = useRef(options)
  optionsRef.current = options
  const taskConfiguration = useCallback(() => {
    const saved = queueEdit.current?.restore
    return saved ? (saved.pendingConfiguration ?? optionsRef.current.configuration?.()) : configurationRef.current
  }, [])
  const restoreDraft = useCallback(
    (saved: ComposerSnapshot) => {
      composerStore.patch({
        draft: saved.draft,
        selectedSkills: saved.selectedSkills,
        pluginMentions: saved.pluginMentions ?? [],
        pluginAnchors: saved.pluginAnchors ?? {},
        fileReferences: saved.fileReferences ?? [],
        fileReferenceAnchors: saved.fileReferenceAnchors ?? {},
        attachments: saved.attachments,
        queueMode: saved.queueMode,
      })
      composerStore.setSelection(saved.selection ?? null)
      setPendingConfiguration(saved.pendingConfiguration)
      setPlanDraft(saved.planDraft ?? '')
      setGoalDraft(saved.goalDraft)
    },
    [composerStore],
  )
  const readMode = useCallback(() => optionsRef.current.currentExecutionPolicy()?.taskMode ?? legacyModeRef.current, [])
  composerHintRef.current = chat.composerHint
  const selectedConfiguration = pendingConfiguration ?? options.configuration?.() ?? {}
  configurationRef.current = selectedConfiguration
  const updateConfiguration = (update: MessageConfiguration) => {
    if (undoPending.current) return
    const next = { ...configurationRef.current, ...update }
    configurationRef.current = next
    setPendingConfiguration(next)
  }
  const actualConfiguration = options.configuration?.() ?? {}
  const configurationChanged = Boolean(
    pendingConfiguration && !sameMessageConfiguration(pendingConfiguration, actualConfiguration),
  )
  const undoing =
    undoRequest?.key === options.currentSessionKey() && undoRequest?.generation === options.currentGeneration()
  const composerFiles = useComposerFiles({
    contextKey: JSON.stringify([options.currentGeneration(), options.currentSessionKey(), editingQueue]),
    sessionKey: options.currentSessionKey(),
    disabled: !options.canSend(),
    uploadAttachment: options.bridge.uploadAttachment,
    onAdd: (images) => composerStore.setAttachments((value) => [...value, ...images]),
    onError: options.onError,
  })

  const dismissComposerHint = useCallback(() => {
    if (composerHintRef.current) setDismissedHint(composerHintRef.current)
  }, [])

  const acceptComposerHint = useCallback(() => {
    const hint = composerHintRef.current
    if (!hint) return
    setDraft(hint)
  }, [])

  const loadSnapshot = useCallback(
    (snapshot: Snapshot, buffered: DesktopEvent[] | null, readModeRevision = modes.current.revision) => {
      const next = restoreSnapshot(snapshot, buffered)
      const key = snapshot.connection.sessionKey
      promptReceiptsSupported.current = snapshot.promptReceiptsSupported === true
      const previousKey = hintSession.current
      if (previousKey !== key) {
        hintSession.current = key
        setDismissedHint(undefined)
      }
      // 结算后的快照可能早于提示返回。同一会话的迟到快照不要把已经显示的提示清掉。
      const kept =
        !next.composerHint && previousKey === key && !next.running ? chatStream.getSnapshot().composerHint : undefined
      const merged = kept ? { ...next, composerHint: kept } : next
      setChat(merged)
      outgoing.observe(key, merged.messages, snapshot.appSession?.sessionId)
      if (snapshot.connection.taskMode === undefined) {
        const nextMode = modes.current.snapshot(
          key,
          snapshot.connection.generation,
          snapshot.state.mode,
          readModeRevision,
        )
        legacyModeRef.current = nextMode
        setLegacyMode(nextMode)
      }
      return merged
    },
    [chatStream, setChat, outgoing],
  )

  const applyEvent = useCallback(
    (event: Parameters<typeof reduceEvent>[1]) => {
      const frame = isPlainToolOutput(chatStream.getSnapshot(), event)
      chatStream.update((value) => reduceEvent(value, event), frame ? 'frame' : 'immediate')
      // 已确认的纯输出由对话自己订阅；其他工具更新和语义事件仍同步控制区。
      if (event.type !== 'message_update' && !frame) setRenderedChat(chatStream.getSnapshot())
    },
    [chatStream],
  )

  const releaseQueueEdit = useCallback(() => {
    const current = queueEdit.current
    queueEdit.current = null
    queueEditPending.current = false
    setEditingQueue(null)
    setSavingQueue(false)
    if (current)
      void optionsRef.current.bridge.cancelQueueEdit(current.key, current.id).catch((cause) => {
        if (current.key === optionsRef.current.currentSessionKey()) optionsRef.current.onError(String(cause))
      })
  }, [])

  const clearComposer = useCallback(() => {
    releaseQueueEdit()
    setGoalDraft(undefined)
    setPlanDraft('')
    setGoalOpen(false)
    setGoalEditing(false)
    setDraft('')
    setSelectedSkills([])
    setPluginMentions([])
    setFileReferences([])
    setAttachments([])
    setRecoveredInputs([])
    setPendingConfiguration(undefined)
  }, [releaseQueueEdit])

  const reset = useCallback(() => {
    releaseQueueEdit()
    setChat(emptyChat)
    sendingPrompt.current = null
    setDraft('')
    setSelectedSkills([])
    setPluginMentions([])
    setFileReferences([])
    setAttachments([])
    setSendingAttachments([])
    promptPending.current = false
    setPendingConfiguration(undefined)
  }, [releaseQueueEdit])

  const clearPromptPending = useCallback(() => {
    sendingPrompt.current = null
    promptPending.current = false
  }, [])

  const changeMode = useCallback(
    (next: TaskMode) => {
      const {
        bridge,
        currentSessionKey,
        currentGeneration,
        currentExecutionPolicy,
        onPolicyConfirmed,
        onLegacyModeConfirmed,
      } = optionsRef.current
      const key = currentSessionKey()
      const generation = currentGeneration()
      const expectedRevision = currentExecutionPolicy()?.accessRevision
      if (!key) return Promise.resolve(false)
      const previous = pendingMode.current
      if (previous?.key === key && previous.generation === generation && previous.mode === next) return previous.promise
      const request = { key, generation }
      const owns = () =>
        mounted.current &&
        optionsRef.current.bridge === bridge &&
        key === optionsRef.current.currentSessionKey() &&
        generation === optionsRef.current.currentGeneration()
      const pausesGoal = next === 'plan' && chatStream.getSnapshot().goal?.status === 'active'
      const pending: Promise<boolean> = modeWrites.current
        .catch(() => {})
        .then(async () => {
          if (!owns()) return false
          const policy = await bridge.setSessionMode(key, next, expectedRevision)
          if (mounted.current && optionsRef.current.bridge === bridge) {
            if (policy) onPolicyConfirmed(key, policy)
            else {
              modes.current.confirm(key, generation, next)
              onLegacyModeConfirmed(key, generation, next)
            }
          }
          if (!owns()) return false
          if (!policy) {
            legacyModeRef.current = next
            setLegacyMode(next)
          }
          if (next === 'plan' && pendingMode.current?.promise === pending) setGoalDraft(undefined)
          if (pausesGoal) {
            const cleared = await bridge.clearQueue(key)
            if (owns()) setRecoveredInputs((current) => [...current, ...cleared.steering, ...cleared.followUp])
          }
          return true
        })
        .catch((cause) => {
          if (owns() && pendingMode.current?.promise === pending)
            optionsRef.current.onError(`无法保存计划模式：${String(cause)}`)
          return false
        })
        .finally(async () => {
          if (owns() && pendingMode.current?.promise === pending)
            await optionsRef.current.refresh?.().catch((cause) => {
              if (owns()) optionsRef.current.onError(String(cause))
            })
          if (pendingMode.current?.promise === pending) pendingMode.current = null
          if (mounted.current) setModeChange((current) => (current === request ? null : current))
        })
      modeWrites.current = pending
      pendingMode.current = { ...request, mode: next, promise: pending }
      setModeChange(request)
      return pending
    },
    [chatStream],
  )

  const goalAction = useCallback(
    async (action: 'pause' | 'resume' | 'edit' | 'clear') => {
      const { bridge, currentSessionKey, currentGeneration } = optionsRef.current
      const key = currentSessionKey()
      const generation = currentGeneration()
      const goal = chatStream.getSnapshot().goal
      if (!key || !goal) throw new Error('当前会话没有目标')
      const owns = () => {
        if (key !== currentSessionKey()) return false
        if (action !== 'clear') return generation === currentGeneration()
        const currentGoal = chatStream.getSnapshot().goal
        return !currentGoal || currentGoal.goalId === goal.goalId
      }
      const method = action === 'edit' ? 'pauseGoal' : (`${action}Goal` as 'pauseGoal' | 'resumeGoal' | 'clearGoal')
      const operation = bridge[method]
      if (!operation) throw new Error('当前服务不支持目标')
      const next = await operation(key, action === 'resume' ? { ...goal, configuration: taskConfiguration() } : goal)
      if (action === 'clear' && !owns()) return
      if (owns()) {
        setChat((state) => ({ ...state, goal: next || undefined }))
        setGoalEditing(action === 'edit')
        setGoalOpen(action !== 'clear')
      }
      if (action !== 'resume' && action !== 'pause' && bridge.clearQueue) {
        const cleared = await bridge.clearQueue(key)
        if (owns()) setRecoveredInputs((current) => [...current, ...cleared.steering, ...cleared.followUp])
      }
      if (owns()) {
        await optionsRef.current.refresh?.()
      }
    },
    [chatStream, setChat, taskConfiguration],
  )

  const saveGoal = useCallback(
    async (input: GoalEdit) => {
      const { bridge, currentSessionKey, currentGeneration } = optionsRef.current
      const key = currentSessionKey()
      const generation = currentGeneration()
      if (!key || !bridge.editGoal) throw new Error('当前服务不支持目标')
      const goal = await bridge.editGoal(key, input)
      if (key === currentSessionKey() && generation === currentGeneration()) {
        setChat((state) => ({ ...state, goal }))
        setGoalEditing(false)
      }
    },
    [setChat],
  )

  const activateGoal = useCallback(
    (value: string) => {
      const command = parseGoalCommand(value)
      if (!command) return
      if (editingQueue) {
        optionsRef.current.onError('请先结束消息编辑')
        return
      }
      const goal = chatStream.getSnapshot().goal
      if (command.action !== 'open' && command.action !== 'start') {
        void goalAction(command.action).catch((cause) => optionsRef.current.onError(String(cause)))
        return
      }
      setDraft((current) => command.objective || (current.trimStart().startsWith('/') ? '' : current))
      setGoalEditing(false)
      setGoalOpen(!!goal && goal.status !== 'complete')
      if (!goal || goal.status === 'complete') {
        changeMode('default')
        setGoalDraft(true)
      }
    },
    [chatStream, changeMode, goalAction, editingQueue],
  )

  const activateSwarm = useCallback(() => {
    const { draft, composing, selection, pluginAnchors, fileReferenceAnchors } = composerStore.getSnapshot()
    if (optionsRef.current.swarmEnabled === false || !optionsRef.current.submitSwarm || composing || queueEdit.current)
      return false
    const command = parseSwarmCommand(draft)
    const prefix = '/swarm '
    if (!command) {
      const logicalEnd = draft.length + Object.keys(pluginAnchors).length + Object.keys(fileReferenceAnchors).length
      const caret = selection ?? { anchor: logicalEnd, focus: logicalEnd }
      const logicalFrom = Math.min(caret.anchor, caret.focus)
      const logicalTo = Math.max(caret.anchor, caret.focus)
      const from = logicalOffsetToDraftOffset(draft.length, pluginAnchors, fileReferenceAnchors, logicalFrom)
      const to = logicalOffsetToDraftOffset(draft.length, pluginAnchors, fileReferenceAnchors, logicalTo)
      const needLeadingSpace = from > 0 && !/[\s\uFFFC]/u.test(draft[from - 1])
      const hasTrailingSpace = to < draft.length && (draft[to] === ' ' || draft[to] === '\t')
      const insertion = `${needLeadingSpace ? ' ' : ''}/swarm${hasTrailingSpace ? '' : ' '}`
      const nextDraft = draft.slice(0, from) + insertion + draft.slice(to)
      const delta = insertion.length - (to - from)
      const anchorsBeforeFrom =
        Object.values(pluginAnchors).filter((anchor) => anchor < from).length +
        Object.values(fileReferenceAnchors).filter((anchor) => anchor < from).length
      const shiftAnchors = (anchors: Readonly<Record<string, number>>) =>
        Object.fromEntries(
          Object.entries(anchors).map(([id, offset]) => {
            if (offset < from) return [id, offset]
            if (offset === from && from === to && logicalFrom > from + anchorsBeforeFrom) return [id, offset]
            if (offset >= to) return [id, offset + delta]
            return [id, from + insertion.length]
          }),
        )
      const nextAnchors = shiftAnchors(pluginAnchors)
      const nextFileRefAnchors = shiftAnchors(fileReferenceAnchors)
      const nextDraftCaret = from + insertion.length + (hasTrailingSpace ? 1 : 0)
      const nextLogicalCaret = draftOffsetToLogicalOffset(
        nextDraft.length,
        nextAnchors,
        nextFileRefAnchors,
        nextDraftCaret,
      )
      composerStore.applyEdit(
        {
          draft: nextDraft,
          pluginAnchors: nextAnchors,
          fileReferenceAnchors: nextFileRefAnchors,
        },
        { anchor: nextLogicalCaret, focus: nextLogicalCaret },
      )
    } else if (!command.goal && draft !== prefix) {
      composerStore.applyEdit({ draft: prefix }, { anchor: prefix.length, focus: prefix.length })
    }
    setGoalDraft(undefined)
    return true
  }, [composerStore])

  const activatePlan = useCallback(
    (value: string) => {
      const key = optionsRef.current.currentSessionKey()
      const generation = optionsRef.current.currentGeneration()
      setDraft(value)
      const revision = composerStore.getSnapshot().revision
      void changeMode('plan').then((saved) => {
        if (
          saved &&
          mounted.current &&
          key === optionsRef.current.currentSessionKey() &&
          generation === optionsRef.current.currentGeneration() &&
          revision === composerStore.getSnapshot().revision &&
          readMode() === 'plan'
        )
          setDraft(normalizePlanMessage(value, 'plan').text)
      })
    },
    [changeMode, composerStore, readMode],
  )

  const compactNow = useCallback(async () => {
    const {
      bridge,
      canSend,
      isSwitching,
      awaitPendingSwitch,
      currentGeneration,
      currentSessionKey,
      onError,
      onSendFailed,
    } = optionsRef.current
    await awaitPendingSwitch()
    const currentChat = chatStream.getSnapshot()
    if (!currentChat.messages.length && !currentChat.live) {
      onError(freshSessionCommandError('compact'))
      return
    }
    const sessionKey = currentSessionKey()
    const busy =
      !sessionKey ||
      isSwitching() ||
      promptPending.current ||
      currentChat.running ||
      Boolean(currentChat.compacting?.active) ||
      currentChat.paused ||
      currentChat.queuePaused ||
      undoPending.current !== null ||
      queueEdit.current !== null
    if (busy) {
      onError('Pi 正在运行或切换，请等待完成后重试')
      return
    }
    if (!canSend()) {
      onError('当前模型已不可用，请先重新选择模型')
      return
    }
    const generation = currentGeneration()
    onError('')
    const request = Symbol(sessionKey)
    sendingPrompt.current = request
    promptPending.current = true
    try {
      await bridge.prompt(sessionKey, '/compact', [], [], {
        mode: readMode(),
        accessRevision: optionsRef.current.currentExecutionPolicy()?.accessRevision,
      })
    } catch (cause) {
      const sameSession =
        sessionKey === optionsRef.current.currentSessionKey() && generation === optionsRef.current.currentGeneration()
      if (!sameSession) return
      if (sendingPrompt.current === request) promptPending.current = false
      onError(String(cause))
      onSendFailed?.(sessionKey, latestComposer.current)
    } finally {
      if (sendingPrompt.current === request) sendingPrompt.current = null
    }
  }, [chatStream, readMode])

  const dispatchComposer = useCallback(
    async (
      prepared?: ComposerDraftState,
      records: readonly ComposerProcessingRecord[] = [],
      submittedConfiguration: MessageConfiguration = { ...configurationRef.current },
      feedback = false,
      visualization?: VisualizationMessageContext,
      requireIdle = false,
    ) => {
      const source = composerStore.getSnapshot()
      const sourceRevision = source.revision
      const planAction = prepared?.plan
      const swarm =
        optionsRef.current.swarmEnabled !== false && !feedback && !planAction
          ? parseSwarmCommand(source.draft)
          : undefined
      const editing = queueEdit.current !== null
      const {
        draft,
        selectedSkills,
        pluginMentions,
        pluginAnchors,
        fileReferences,
        fileReferenceAnchors,
        attachments,
        queueMode,
      } = prepared ?? source
      const {
        bridge,
        canSend,
        isSwitching,
        awaitPendingSwitch,
        currentGeneration,
        currentExecutionPolicy,
        onError,
        onSendFailed,
        submitSwarm,
      } = optionsRef.current
      const selectedGeneration = currentGeneration()
      const selectedKey = optionsRef.current.currentSessionKey()
      const modePending = () =>
        pendingMode.current?.key === selectedKey && pendingMode.current?.generation === selectedGeneration
      let savedMode = true
      while (modePending()) {
        savedMode = await pendingMode.current!.promise
      }
      if (!savedMode) return false
      const selectedMode = readMode()
      let accessRevision = currentExecutionPolicy()?.accessRevision
      await awaitPendingSwitch()
      const goalCommand =
        !editing && !swarm && !planAction && !feedback && chatStream.getSnapshot().goalsSupported
          ? parseGoalCommand(draft)
          : undefined
      const controlOnly = goalCommand && goalCommand.action !== 'start'
      if (
        isSwitching() ||
        modePending() ||
        selectedMode !== readMode() ||
        accessRevision !== currentExecutionPolicy()?.accessRevision ||
        selectedKey !== optionsRef.current.currentSessionKey() ||
        (!controlOnly && submissionIntegration.current?.isPreparedCurrent?.() === false) ||
        sourceRevision !== composerStore.getSnapshot().revision ||
        composerStore.getSnapshot().composing ||
        composerFiles.isUploading() ||
        submissionIntegration.current?.blocked() ||
        selectedGeneration !== currentGeneration() ||
        undoPending.current !== null ||
        (taskPending.current?.key === selectedKey && taskPending.current?.generation === selectedGeneration)
      )
        return false
      if (controlOnly) {
        if (goalCommand.action === 'open') activateGoal(draft)
        else {
          setDraft('')
          try {
            await goalAction(goalCommand.action)
          } catch (cause) {
            setDraft((current) => current || draft)
            onError(String(cause))
          }
        }
        return false
      }
      const startingGoal =
        !editing && !swarm && !feedback && !planAction && (!!goalDraft || goalCommand?.action === 'start')
      const normalized = planAction
        ? {
            text: draft,
            mode: planAction.intent === 'execute' ? ('default' as const) : ('plan' as const),
            commandOnly: false,
          }
        : swarm
          ? { text: draft, mode: selectedMode, commandOnly: false }
          : prepareComposerMessage(
              goalCommand?.action === 'start' ? goalCommand.objective : draft,
              startingGoal ? 'default' : selectedMode,
            )
      const messageMode = normalized.mode
      if (!planAction && messageMode !== selectedMode) {
        if (!(await changeMode(messageMode))) return false
        if (
          isSwitching() ||
          modePending() ||
          selectedKey !== optionsRef.current.currentSessionKey() ||
          selectedGeneration !== currentGeneration() ||
          sourceRevision !== composerStore.getSnapshot().revision ||
          readMode() !== messageMode
        )
          return false
        accessRevision = currentExecutionPolicy()?.accessRevision
      }
      if (normalized.commandOnly) {
        setDraft(normalized.text)
        return false
      }
      if (
        optionsRef.current.swarmEnabled !== false &&
        !swarm &&
        !planAction &&
        !feedback &&
        parseSwarmCommand(normalized.text)
      ) {
        onError('请在输入框中确认 Swarm 目标后发送')
        return false
      }
      const slashCommand = planAction || swarm ? undefined : builtinCommand(normalized.text)
      if (slashCommand) {
        const currentChat = chatStream.getSnapshot()
        if (!currentChat.messages.length && !currentChat.live) {
          onError(freshSessionCommandError(slashCommand.name))
          return false
        }
        if (
          currentChat.running ||
          currentChat.paused ||
          currentChat.queuePaused ||
          currentChat.compacting?.active ||
          undoPending.current !== null ||
          queueEdit.current
        ) {
          onError('Pi 正在运行或切换，请等待完成后重试')
          return false
        }
      }
      // 插件只处理目标正文。新发和历史重发均保留显式标签，未改写正文时保留标签原位置。
      const text = swarm ? (draft === swarm.goal ? source.draft : `/swarm ${draft.trim()}`) : normalized.text
      const trimmedText = text.trim()
      const mentionIds = swarm ? source.pluginMentions : pluginMentions
      const mentionAnchors = swarm ? source.pluginAnchors : pluginAnchors
      const anchorBase = swarm ? (draft === swarm.goal ? source.draft : text) : draft
      const matchedStart = trimmedText ? anchorBase.indexOf(trimmedText) : -1
      const leadingShift = matchedStart >= 0 ? matchedStart : anchorBase.length - anchorBase.trimStart().length
      const submittedPluginMentions: PiPluginMention[] = mentionIds.map((id) => ({
        id,
        name: optionsRef.current.resolvePluginName?.(id) ?? id,
        offset: Math.max(0, Math.min(trimmedText.length, (mentionAnchors[id] ?? 0) - leadingShift)),
      }))
      const activeFileRefs = swarm ? source.fileReferences : fileReferences
      const activeFileRefAnchors = swarm ? source.fileReferenceAnchors : fileReferenceAnchors
      const submittedFileRefs: FileCodeReference[] = activeFileRefs.map((ref) => ({
        ...ref,
        offset: Math.max(0, Math.min(trimmedText.length, (activeFileRefAnchors[ref.id] ?? 0) - leadingShift)),
      }))
      const messageOptions = {
        mode: messageMode,
        ...(accessRevision === undefined ? {} : { accessRevision }),
        ...(records.length ? { clientProcessingAudit: records } : {}),
        ...(submittedPluginMentions.length ? { pluginMentions: submittedPluginMentions } : {}),
        ...(planAction ? { plan: planAction } : {}),
      }
      const { message, images } = messageWithAttachments(
        trimmedText,
        attachments,
        submittedFileRefs.length ? { items: submittedFileRefs } : undefined,
      )
      const skills = draft.includes(skillMarker)
        ? selectedSkills.map(({ name, resourceId, resourceRevision }) => ({
            name,
            id: resourceId ?? '',
            revision: resourceRevision ?? '',
          }))
        : []
      if (skills.some((skill) => !skill.id || !skill.revision)) {
        onError('技能引用已失效，请重新选择技能')
        return false
      }
      if ((!message && !images.length && !skills.length && !submittedFileRefs.length) || !canSend()) return false
      const currentChat = chatStream.getSnapshot()
      if (swarm) {
        if (!submitSwarm) {
          onError('当前服务不支持 Swarm')
          return false
        }
        if (!draft.replaceAll(skillMarker, '').trim()) {
          onError('请填写 Swarm 目标')
          return false
        }
        if (queueEdit.current) {
          onError('排队消息不能发起 Swarm，请移除 Swarm 标签')
          return false
        }
      }
      if (startingGoal) {
        try {
          validateGoalInput({
            objective: message,
          })
        } catch (cause) {
          onError(String(cause))
          return false
        }
        if (
          currentChat.running ||
          currentChat.paused ||
          currentChat.queuePaused ||
          promptPending.current ||
          undoPending.current !== null ||
          queueEdit.current
        ) {
          onError('请等待当前会话停止后再创建目标')
          return false
        }
      }
      const sessionKey = optionsRef.current.currentSessionKey()
      if (!sessionKey) return false

      const queuedEdit = queueEdit.current
      if (queuedEdit) {
        if (queueEditPending.current) return false
        queueEditPending.current = true
        setSavingQueue(true)
        onError('')
        try {
          await bridge.updateQueueInput(sessionKey, queuedEdit.id, message, images, skills, {
            ...messageOptions,
            ...submittedConfiguration,
            ...(visualization ? { visualization } : {}),
          })
          if (
            queueEdit.current === queuedEdit &&
            sessionKey === optionsRef.current.currentSessionKey() &&
            selectedGeneration === currentGeneration()
          ) {
            queueEdit.current = null
            setEditingQueue(null)
            restoreDraft(queuedEdit.restore)
            changeMode(queuedEdit.mode)
          }
          return true
        } catch (cause) {
          if (sessionKey === optionsRef.current.currentSessionKey() && selectedGeneration === currentGeneration()) {
            onError(String(cause))
            try {
              await optionsRef.current.refresh?.()
            } catch {
              /* 保留编辑草稿供重试。 */
            }
          }
          return false
        } finally {
          queueEditPending.current = false
          if (sessionKey === optionsRef.current.currentSessionKey() && selectedGeneration === currentGeneration())
            setSavingQueue(false)
        }
      }

      const running =
        Boolean(outgoing.forSession(sessionKey)) ||
        queuesMessage(currentChat) ||
        (!currentChat.stopped && promptPending.current)
      if (
        requireIdle &&
        (running ||
          currentChat.running ||
          currentChat.paused ||
          currentChat.queuePaused ||
          currentChat.compacting?.active ||
          promptPending.current ||
          undoPending.current !== null)
      )
        return false
      if (planAction && running) return false
      if (swarm && (running || sendingPrompt.current || !canStartSwarm(currentChat))) {
        onError('请等当前任务结束后再发起 Swarm')
        return false
      }
      const sendMode = running ? 'followUp' : 'prompt'
      const generation = currentGeneration()
      setScrollRequest((previous) => ({ sessionKey, version: (previous?.version ?? 0) + 1 }))
      const submittedDraft = swarm
        ? {
            draft: source.draft,
            selectedSkills: source.selectedSkills,
            pluginMentions: source.pluginMentions,
            pluginAnchors: source.pluginAnchors,
            fileReferences: source.fileReferences,
            fileReferenceAnchors: source.fileReferenceAnchors,
            attachments: source.attachments,
            queueMode: source.queueMode,
          }
        : {
            draft,
            selectedSkills,
            pluginMentions,
            pluginAnchors,
            fileReferences,
            fileReferenceAnchors,
            attachments,
            queueMode,
          }
      const finishSend =
        !feedback && !planAction ? optionsRef.current.onSendStarted?.(sessionKey, submittedDraft) : undefined
      const commandName = message.match(/^\/(\S+)/)?.[1]
      const extensionCommand =
        commandName &&
        optionsRef.current.commands.some((command) => command.source === 'extension' && command.name === commandName)
      const pending =
        !running &&
        !planAction &&
        !feedback &&
        !startingGoal &&
        !swarm &&
        !slashCommand &&
        !extensionCommand &&
        promptReceiptsSupported.current
          ? outgoing.start(
              sessionKey,
              optionsRef.current.sessionId,
              message,
              images,
              skills,
              submittedPluginMentions,
              submittedFileRefs,
            )
          : undefined
      if (attachments.length > 0) setSendingAttachments((current) => [...current, ...attachments])
      onError('')
      dismissComposerHint()
      if (!feedback && !planAction)
        composerStore.patch({
          draft: '',
          selectedSkills: [],
          pluginMentions: [],
          fileReferences: [],
          fileReferenceAnchors: {},
          attachments: [],
        })
      let accepted = false
      const clearedRevision = composerStore.getSnapshot().revision
      const request = running ? null : Symbol(sessionKey)
      if (request) {
        sendingPrompt.current = request
        promptPending.current = true
      }
      try {
        if (planAction && optionsRef.current.submitPlan) {
          const key = `${sessionKey}:${planAction.reference.id}:${planAction.intent}`
          const fingerprint = JSON.stringify([
            message,
            planAction,
            accessRevision,
            submittedConfiguration.model?.provider,
            submittedConfiguration.model?.id,
            submittedConfiguration.thinkingLevel,
            submittedConfiguration.serviceTier,
          ])
          let attempt = planSubmissions.current.get(key)
          if (attempt?.fingerprint !== fingerprint) {
            attempt = {
              fingerprint,
              id: crypto.randomUUID(),
              options: { ...messageOptions, ...submittedConfiguration },
            }
            planSubmissions.current.set(key, attempt)
          }
          await optionsRef.current.submitPlan(sessionKey, message, attempt.options, attempt.id)
          planSubmissions.current.delete(key)
        } else if (swarm && submitSwarm) {
          const fingerprint = JSON.stringify([
            message,
            attachments.map(({ id }) => id),
            skills,
            messageMode,
            accessRevision,
            submittedConfiguration.model?.provider,
            submittedConfiguration.model?.id,
            submittedConfiguration.thinkingLevel,
            submittedConfiguration.serviceTier,
          ])
          const attempts = swarmSubmissions.current
          let attempt = attempts.get(sessionKey)
          if (attempt?.fingerprint !== fingerprint) {
            attempt = {
              fingerprint,
              id: crypto.randomUUID(),
              input: { delivery: 'start', text: message, images, skills, ...messageOptions, ...submittedConfiguration },
            }
            attempts.delete(sessionKey)
            attempts.set(sessionKey, attempt)
            if (attempts.size > 20) attempts.delete(attempts.keys().next().value!)
          }
          const receipt = await submitSwarm(sessionKey, attempt.input, attempt.id)
          if (!receipt.outcomeUncertain) attempts.delete(sessionKey)
          if (receipt.status === 'failed' || receipt.status === 'cancelled' || receipt.status === 'interrupted')
            throw new Error(receipt.error ?? 'Swarm 提交失败')
          if (
            mounted.current &&
            sessionKey === optionsRef.current.currentSessionKey() &&
            generation === currentGeneration()
          ) {
            setGoalDraft((current) => (current === goalDraft ? undefined : current))
            optionsRef.current.onSwarmStarted?.(receipt.session)
          }
        } else if (startingGoal) {
          if (!bridge.startGoal) throw new Error('当前服务不支持目标')
          const result = await bridge.startGoal(sessionKey, {
            objective: message,
            images,
            skills,
          })
          if (sessionKey === optionsRef.current.currentSessionKey() && generation === currentGeneration()) {
            setGoalDraft((current) => (current === goalDraft ? undefined : current))
            setGoalOpen(false)
            setChat((state) => (state.goal?.goalId === result.goal.goalId ? state : { ...state, goal: result.goal }))
          }
        } else if (sendMode === 'followUp')
          await bridge.followUp(sessionKey, message, images, skills, {
            ...messageOptions,
            ...submittedConfiguration,
            ...(visualization ? { visualization } : {}),
          })
        else {
          const receipt = await bridge.prompt(
            sessionKey,
            message,
            images,
            skills,
            {
              ...messageOptions,
              ...submittedConfiguration,
              ...(pending ? { promptRequestId: pending.requestId } : {}),
              ...(visualization ? { visualization } : {}),
            },
            pending?.sessionId,
          )
          if (pending && outgoing.forSession(sessionKey) === pending) {
            if (receipt?.entryId) {
              pending.entryId = receipt.entryId
              if (sessionKey === optionsRef.current.currentSessionKey()) {
                outgoing.observe(sessionKey, chatStream.getSnapshot().messages)
                if (outgoing.forSession(sessionKey) === pending) void optionsRef.current.refresh?.()
              } else outgoing.remove(pending)
            } else outgoing.remove(pending)
          }
        }
        accepted = true
        if (sessionKey === optionsRef.current.currentSessionKey() && generation === currentGeneration())
          setPendingConfiguration((value) =>
            value && sameMessageConfiguration(value, submittedConfiguration) ? undefined : value,
          )
        if (
          planAction &&
          accessRevision === undefined &&
          sessionKey === optionsRef.current.currentSessionKey() &&
          generation === currentGeneration()
        )
          changeMode(messageMode)
        return true
      } catch (cause) {
        if (pending) {
          outgoing.remove(pending)
          if (pending.entryId) {
            accepted = true
            return true
          }
        }
        const currentKey = optionsRef.current.currentSessionKey()
        const sameSession =
          sessionKey === currentKey ||
          Boolean(currentKey && pending?.sessionId && pending.sessionId === optionsRef.current.sessionId)
        const draftKey = sameSession && currentKey ? currentKey : sessionKey
        if (!feedback && !planAction) {
          const background = onSendFailed?.(draftKey, submittedDraft)
          if (sameSession && composerStore.getSnapshot().revision === clearedRevision)
            composerStore.patch(submittedDraft)
          else if (sameSession || background === 'occupied')
            setFailedDrafts((values) => [...values, { sessionKey: draftKey, composer: submittedDraft }])
        }
        if (sameSession) {
          if (request && sendingPrompt.current === request) {
            promptPending.current = false
            if (planAction) await optionsRef.current.refresh?.().catch(() => {})
          }
          onError(String(cause))
        }
        return false
      } finally {
        if (sendingPrompt.current === request) sendingPrompt.current = null
        if (attachments.length > 0)
          setSendingAttachments((current) => current.filter((item) => !attachments.includes(item)))
        finishSend?.(accepted)
      }
    },
    [
      goalDraft,
      goalAction,
      activateGoal,
      chatStream,
      outgoing,
      composerStore,
      composerFiles.isUploading,
      changeMode,
      dismissComposerHint,
      readMode,
      restoreDraft,
    ],
  )

  const requestSubmit = useCallback(
    async (
      plan?: PlanAction,
      text?: string,
      feedback = false,
      visualization?: VisualizationMessageContext,
      requireIdle = false,
    ) => {
      if (feedback && queueEdit.current) return false
      if (requireIdle) {
        const snapshot = chatStream.getSnapshot()
        if (
          snapshot.running ||
          snapshot.paused ||
          snapshot.queuePaused ||
          snapshot.compacting?.active ||
          promptPending.current ||
          undoPending.current !== null ||
          queueEdit.current !== null
        )
          return false
      }
      if (preparingSubmission.current || undoPending.current || (plan && promptPending.current)) return false
      const original = composerStore.getSnapshot()
      const source: ComposerDraftState =
        plan || feedback
          ? {
              ...original,
              plan,
              draft: text ?? '请实施此计划。',
              selectedSkills: [],
              pluginMentions: [],
              pluginAnchors: {},
              fileReferences: [],
              fileReferenceAnchors: {},
              attachments: [],
            }
          : original
      if (plan && (chatStream.getSnapshot().running || queueEdit.current)) return false
      const submittedConfiguration = { ...configurationRef.current }
      const initialPolicyRevision = optionsRef.current.currentExecutionPolicy()?.accessRevision
      const integration = submissionIntegration.current
      if (source.composing || composerFiles.isUploading() || integration?.blocked()) return false
      const swarmCommand =
        optionsRef.current.swarmEnabled !== false && !plan && !feedback ? parseSwarmCommand(source.draft) : undefined
      if (swarmCommand && !optionsRef.current.submitSwarm) {
        optionsRef.current.onError('当前服务不支持 Swarm')
        return false
      }
      if (swarmCommand && queueEdit.current) {
        optionsRef.current.onError('排队消息不能发起 Swarm，请移除 Swarm 标签')
        return false
      }
      if (swarmCommand && !swarmCommand.goal) {
        activateSwarm()
        return false
      }
      const strippedSwarm = swarmCommand ? removeSwarmCommandTokens(source.draft) : undefined
      const leadingTrim = strippedSwarm ? strippedSwarm.text.length - strippedSwarm.text.trimStart().length : 0
      const composerInput = swarmCommand
        ? {
            ...source,
            draft: swarmCommand.goal,
            pluginAnchors: Object.fromEntries(
              Object.entries(source.pluginAnchors).map(([id, offset]) => {
                let adjusted = offset
                for (const range of strippedSwarm?.removed ?? []) {
                  if (offset >= range.end) adjusted -= range.end - range.start
                  else if (offset > range.start) adjusted -= offset - range.start
                }
                return [id, Math.max(0, adjusted - leadingTrim)]
              }),
            ),
            fileReferenceAnchors: Object.fromEntries(
              Object.entries(source.fileReferenceAnchors).map(([id, offset]) => {
                let adjusted = offset
                for (const range of strippedSwarm?.removed ?? []) {
                  if (offset >= range.end) adjusted -= range.end - range.start
                  else if (offset > range.start) adjusted -= offset - range.start
                }
                return [id, Math.max(0, adjusted - leadingTrim)]
              }),
            ),
          }
        : source
      const controller = new AbortController()
      const unsubscribe = composerStore.subscribe(() => {
        if (composerStore.getSnapshot().revision !== source.revision || composerStore.getSnapshot().composing)
          controller.abort(new Error('草稿已变化，尚未发送'))
      })
      preparingSubmission.current = true
      let ownsPreparation = true
      try {
        const goalCommand =
          !queueEdit.current && !swarmCommand && !plan && !feedback && chatStream.getSnapshot().goalsSupported
            ? parseGoalCommand(source.draft)
            : undefined
        const controlOnly = goalCommand && goalCommand.action !== 'start'
        const intent: ComposerIntent = queueEdit.current
          ? 'edit-queue'
          : !swarmCommand && !plan && !feedback && (goalDraft || goalCommand?.action === 'start')
            ? 'start-goal'
            : 'message'
        const prepared =
          integration && !controlOnly
            ? await integration.prepare(composerInput, intent, controller.signal)
            : { composer: composerInput, records: [] }
        if (!prepared || controller.signal.aborted || source.revision !== composerStore.getSnapshot().revision)
          return false
        if (initialPolicyRevision !== optionsRef.current.currentExecutionPolicy()?.accessRevision) {
          optionsRef.current.onError('会话权限或模式已变化，请重新确认后发送')
          return false
        }
        unsubscribe()
        preparingSubmission.current = false
        ownsPreparation = false
        return await dispatchComposer(
          prepared.composer,
          prepared.records,
          submittedConfiguration,
          feedback,
          visualization,
          requireIdle,
        )
      } finally {
        unsubscribe()
        if (ownsPreparation) preparingSubmission.current = false
      }
    },
    [composerStore, chatStream, goalDraft, dispatchComposer, activateSwarm],
  )

  const send = useCallback(async () => {
    await requestSubmit()
  }, [requestSubmit])

  const previewUndoMessage = useCallback(async (entryId: string) => {
    const { bridge, currentSessionKey } = optionsRef.current
    const sessionKey = currentSessionKey()
    if (!sessionKey) throw new Error('当前会话未就绪')
    return await bridge.previewUndoMessage(sessionKey, entryId)
  }, [])

  const undoMessage = useCallback(
    async (message: Extract<PiMessage, { role: 'user' }>, undoOptions: UndoMessageOptions) => {
      const entryId = message.sourceEntry?.id
      if (!entryId) throw new Error('找不到此消息的历史记录，无法撤销')
      if (undoPending.current || queueEdit.current || queueEditPending.current) {
        throw new Error('当前有正在进行的编辑或撤销操作')
      }
      const { bridge, currentSessionKey, currentGeneration } = optionsRef.current
      const sessionKey = currentSessionKey()
      if (!sessionKey) throw new Error('当前会话未就绪')
      const selectedGeneration = currentGeneration()
      const request = { key: sessionKey, generation: selectedGeneration }
      undoPending.current = request
      setUndoRequest(request)
      const owns = () =>
        mounted.current &&
        sessionKey === optionsRef.current.currentSessionKey() &&
        selectedGeneration === optionsRef.current.currentGeneration()
      optionsRef.current.onError('')
      dismissComposerHint()
      try {
        const result = await bridge.undoMessage(sessionKey, entryId, undoOptions)
        if (owns() && result.recoveredInputs.length) {
          setRecoveredInputs((values) => [...values, ...result.recoveredInputs])
        }
        if (result.error) throw new Error(result.error)
        if (owns()) {
          sendingPrompt.current = null
          promptPending.current = false
          setGoalDraft(undefined)
          const restored = restoreUserMessageDraft(message, optionsRef.current.commands)
          const caret = { anchor: restored.caretEnd, focus: restored.caretEnd }
          composerStore.patch({
            draft: restored.draft,
            selectedSkills: restored.selectedSkills,
            pluginMentions: restored.pluginMentions,
            pluginAnchors: restored.pluginAnchors,
            fileReferences: restored.fileReferences,
            fileReferenceAnchors: restored.fileReferenceAnchors,
            attachments: restored.attachments,
          })
          composerStore.setSelection(caret)
          requestAnimationFrame(() => {
            if (owns()) composerStore.editor?.focus(caret)
          })
          await optionsRef.current.refresh?.()
        }
      } catch (cause) {
        if (owns()) {
          await optionsRef.current.refresh?.().catch(() => {})
        }
        throw cause instanceof Error ? cause : new Error(String(cause))
      } finally {
        if (undoPending.current === request) undoPending.current = null
        if (mounted.current) setUndoRequest((current) => (current === request ? null : current))
      }
    },
    [composerStore, dismissComposerHint],
  )

  const cancelEdit = useCallback(async () => {
    if (undoPending.current) return
    const queued = queueEdit.current
    if (!queued || queueEditPending.current) return
    const { bridge, currentSessionKey, currentGeneration, onError } = optionsRef.current
    const generation = currentGeneration()
    queueEditPending.current = true
    setSavingQueue(true)
    onError('')
    try {
      await bridge.cancelQueueEdit(queued.key, queued.id)
      if (queueEdit.current !== queued || queued.key !== currentSessionKey() || generation !== currentGeneration())
        return
      queueEdit.current = null
      setEditingQueue(null)
      restoreDraft(queued.restore)
      changeMode(queued.mode)
    } catch (cause) {
      if (queueEdit.current === queued && queued.key === currentSessionKey() && generation === currentGeneration()) {
        onError(String(cause))
        try {
          await optionsRef.current.refresh?.()
        } catch {
          /* 保留编辑内容和原草稿供重试。 */
        }
      }
    } finally {
      queueEditPending.current = false
      if (queued.key === currentSessionKey() && generation === currentGeneration()) setSavingQueue(false)
    }
  }, [changeMode, restoreDraft])

  const runTaskAction = useCallback(
    async (action: TaskAction) => {
      const { bridge, canSend, isSwitching, currentSessionKey, currentGeneration, onError } = optionsRef.current
      const key = currentSessionKey()
      const generation = currentGeneration()
      const state = chatStream.getSnapshot()
      if (
        !key ||
        isSwitching() ||
        taskAction(state) !== action ||
        undoPending.current ||
        (taskPending.current?.key === key && taskPending.current.generation === generation) ||
        (action !== 'stop' && (sendingPrompt.current || preparingSubmission.current || queueEditPending.current)) ||
        (action === 'recover' && (!canSend() || !state.recovery || promptPending.current))
      )
        return
      const request = { key, generation, action }
      taskPending.current = request
      setTaskRequest(request)
      const owns = () =>
        key === optionsRef.current.currentSessionKey() && generation === optionsRef.current.currentGeneration()
      onError('')
      let failed = false
      try {
        if (action === 'stop') {
          if (state.goal?.status === 'active' && bridge.pauseGoal) await goalAction('pause')
          else await bridge.stopTask(key)
        } else if (action === 'resumeGoal') await goalAction('resume')
        else if (action === 'continue') await bridge.continueStopped(key, taskConfiguration())
        else if (action === 'resume') await bridge.resume(key)
        else if (action === 'recover' && state.recovery) await bridge.recover(key, state.recovery.entryId)
      } catch (cause) {
        failed = true
        if (owns()) onError(String(cause))
      } finally {
        try {
          if (owns() && (failed || action === 'stop' || action === 'recover')) await optionsRef.current.refresh?.()
        } catch (cause) {
          if (owns() && !failed) onError(`无法同步任务状态：${String(cause)}`)
        } finally {
          if (taskPending.current === request) {
            taskPending.current = null
            setTaskRequest(null)
          }
        }
      }
    },
    [chatStream, goalAction, taskConfiguration],
  )

  const queueAction = useCallback(
    async (action: 'resume' | 'steerQueueInput' | 'deleteQueueInput', id?: string) => {
      const { bridge, currentSessionKey, currentGeneration, onError } = optionsRef.current
      const key = currentSessionKey()
      const generation = currentGeneration()
      if (!key) return
      onError('')
      try {
        if (action === 'resume') await bridge.resume(key)
        else if (id) await bridge[action](key, id)
      } catch (cause) {
        if (key === currentSessionKey() && generation === currentGeneration()) {
          onError(String(cause))
          try {
            await optionsRef.current.refresh?.()
          } catch {
            /* 操作失败保留当前投影，后续事件或重连补读。 */
          }
        }
      }
    },
    [loadSnapshot],
  )

  const editQueueInput = useCallback(
    async (id: string) => {
      const { bridge, currentSessionKey, currentGeneration, onError } = optionsRef.current
      const key = currentSessionKey()
      const generation = currentGeneration()
      if (!key || queueEdit.current || queueEditPending.current || undoPending.current) return
      queueEditPending.current = true
      try {
        const input = await bridge.beginQueueEdit(key, id)
        if (key !== currentSessionKey() || generation !== currentGeneration()) {
          await bridge.cancelQueueEdit(key, id)
          return
        }
        const previousMode = readMode()
        const restored = queuedDraft(input, optionsRef.current.commands)
        queueEdit.current = { id, key, restore: latestComposer.current, mode: previousMode }
        setEditingQueue(id)
        composerStore.patch({
          draft: restored.draft,
          selectedSkills: restored.selectedSkills,
          pluginMentions: restored.pluginMentions,
          pluginAnchors: restored.pluginAnchors,
          fileReferences: restored.fileReferences,
          fileReferenceAnchors: restored.fileReferenceAnchors,
          attachments: restored.attachments,
        })
        setPendingConfiguration(input.configuration)
        changeMode(restored.mode)
      } catch (cause) {
        if (key === currentSessionKey() && generation === currentGeneration()) {
          onError(String(cause))
          await optionsRef.current.refresh?.()
        }
      } finally {
        queueEditPending.current = false
      }
    },
    [draft, selectedSkills, attachments, queueMode, changeMode, readMode],
  )

  const clearQueue = useCallback(async () => {
    const { bridge } = optionsRef.current
    const key = optionsRef.current.currentSessionKey()
    const generation = optionsRef.current.currentGeneration()
    if (!key) return
    const queued = await bridge.clearQueue(key)
    if (key !== optionsRef.current.currentSessionKey() || generation !== optionsRef.current.currentGeneration()) return
    setChat((value) => ({ ...value, steering: [], followUp: [] }))
    const inputs = [...queued.steering, ...queued.followUp]
    if (!inputs.length) return
    setRecoveredInputs((value) => [...value, ...inputs])
  }, [])

  const restoreQueuedInput = (input: QueuedInput) => {
    if (draft.trim() || selectedSkills.length || fileReferences.length || attachments.length) {
      optionsRef.current.onError('请先发送或清空当前草稿，再恢复排队消息。')
      return
    }
    const restored = queuedDraft(input, optionsRef.current.commands)
    composerStore.patch({
      draft: restored.draft,
      selectedSkills: restored.selectedSkills,
      pluginMentions: restored.pluginMentions,
      pluginAnchors: restored.pluginAnchors,
      fileReferences: restored.fileReferences,
      fileReferenceAnchors: restored.fileReferenceAnchors,
      attachments: restored.attachments,
    })
    changeMode(restored.mode)
    setPendingConfiguration(input.configuration)
    setRecoveredInputs((value) => value.filter((entry) => entry.id !== input.id))
  }

  const pendingTask =
    taskRequest?.key === options.currentSessionKey() && taskRequest?.generation === options.currentGeneration()
      ? taskRequest
      : null
  const action = pendingTask?.action ?? taskAction(chat)
  const taskControl: TaskControl | undefined = action
    ? {
        action,
        pending: Boolean(pendingTask),
        run: () => void runTaskAction(action),
      }
    : undefined

  return {
    chat,
    chatStream,
    pendingPrompts,
    observePrompt: (key: string | undefined, event: DesktopEvent['event']) => {
      if (event.type === 'message_end' && event.message.role === 'user') outgoing.observe(key, [event.message])
    },
    scrollToBottomVersion:
      scrollRequest && scrollRequest.sessionKey === options.currentSessionKey() ? scrollRequest.version : 0,
    composerStore,
    composerFiles,
    canSubmitComposer: () =>
      !pendingTask &&
      optionsRef.current.canSend() &&
      !composerFiles.isUploading() &&
      !composerStore.getSnapshot().composing &&
      !submissionIntegration.current?.blocked(),
    setSubmissionIntegration: (integration: typeof submissionIntegration.current) => {
      submissionIntegration.current = integration
    },
    dispatchPreparedComposer: dispatchComposer,
    failedDrafts: failedDrafts
      .filter((item) => item.sessionKey === options.currentSessionKey())
      .map((item) => item.composer),
    restoreFailedDraft: (index: number) => {
      const failed = failedDrafts.filter((item) => item.sessionKey === optionsRef.current.currentSessionKey())[index]
      const value = failed?.composer
      const current = composerStore.getSnapshot()
      if (
        !value ||
        current.draft.trim() ||
        current.attachments.length ||
        current.selectedSkills.length ||
        current.fileReferences.length ||
        current.pluginMentions.length
      )
        return
      composerStore.patch({
        draft: value.draft,
        selectedSkills: value.selectedSkills,
        pluginMentions: value.pluginMentions ?? [],
        pluginAnchors: value.pluginAnchors ?? {},
        fileReferences: value.fileReferences ?? [],
        fileReferenceAnchors: value.fileReferenceAnchors ?? {},
        attachments: value.attachments,
        queueMode: value.queueMode,
      })
      setFailedDrafts((values) => values.filter((item) => item !== failed))
    },
    captureChat: chatStream.getSnapshot,
    mode: options.taskMode ?? legacyMode,
    modeChanging:
      modeChange?.key === options.currentSessionKey() && modeChange?.generation === options.currentGeneration(),
    changeMode,
    activatePlan,
    activateGoal,
    activateSwarm,
    compactNow,
    goalDraft,
    setGoalDraft,
    goalOpen,
    setGoalOpen,
    goalEditing,
    goalAction,
    saveGoal,
    recoveredInputs,
    restoreQueuedInput,
    restoreChat: setChat,
    draft,
    composerHint: visibleComposerHint({
      hint: chat.composerHint,
      dismissed: dismissedHint,
      draft,
      skills: selectedSkills.length,
      attachments: attachments.length,
      fileReferences: fileReferences.length,
      running: chat.running || chat.goal?.status === 'active',
      paused: Boolean(chat.paused || chat.queuePaused),
      queued: chat.steering.length > 0 || chat.followUp.length > 0,
      editing: editingQueue !== null,
    }),
    acceptComposerHint,
    dismissComposerHint,
    setDraft,
    selectedSkills: draft.includes(skillMarker) ? selectedSkills : emptySkills,
    setSelectedSkills,
    pluginMentions,
    pluginAnchors,
    setPluginMentions,
    fileReferences,
    fileReferenceAnchors,
    setFileReferences,
    addFileReferences,
    removeFileReference,
    attachments,
    sendingAttachments,
    setAttachments,
    queueMode,
    setQueueMode,
    clearIdlePrompt: () => {
      if (!sendingPrompt.current) promptPending.current = false
    },
    loadSnapshot,
    captureModeRevision: () => modes.current.revision,
    applyEvent,
    clearPromptPending,
    clearComposer,
    planDraft,
    setPlanDraft,
    captureComposer: () =>
      queueEdit.current?.restore ?? {
        ...latestComposer.current,
        recoveredInputs,
      },
    restoreComposer: (value: ComposerSnapshot) => {
      releaseQueueEdit()
      restoreDraft(value)
      setGoalOpen(false)
      setGoalEditing(false)
      setRecoveredInputs(value.recoveredInputs ?? [])
    },
    reset,
    send,
    submitComposer: requestSubmit,
    submitVisualization: (text: string, context: VisualizationMessageContext) =>
      requestSubmit(undefined, text, true, structuredClone(context)),
    submitBrowserFeedback: (text: string) => requestSubmit(undefined, text, true, undefined, true),
    submitPlan: (plan: PlanAction, text?: string) => requestSubmit(plan, text),
    taskControl,
    canStartSwarm: options.swarmEnabled !== false && canStartSwarm(chat) && !editingQueue && !pendingTask && !undoing,
    queuesMessage: queuesMessage(chat),
    resumeQueue: () => queueAction('resume'),
    selectedConfiguration,
    clearSavedConfiguration: (saved: MessageConfiguration) =>
      setPendingConfiguration((value) => (value && sameMessageConfiguration(value, saved) ? undefined : value)),
    pendingConfiguration,
    updateConfiguration,
    configurationChanged,
    undoing,
    previewUndoMessage,
    undoMessage,
    steerQueueInput: (id: string) => queueAction('steerQueueInput', id),
    deleteQueueInput: (id: string) => queueAction('deleteQueueInput', id),
    editQueueInput,
    editingQueue,
    savingQueue,
    clearQueue,
    cancelEdit,
  }
}
