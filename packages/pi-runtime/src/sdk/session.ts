import {
  validateVisualizationState,
  validateVisualizationContext,
  type VisualizationDocument,
  type VisualizationRef,
} from '@pi-meme/contracts/visualize'
import type { SessionWindow } from '@pi-meme/contracts/sessions'
import { isTaskContinuation, readTaskProgress } from '@pi-meme/contracts/task-progress'
import { mcpReferences, mcpSettingsHint, type McpReference } from '@pi-meme/contracts/mcp'
import type { ContextRuntimeCapture } from '@pi-meme/contracts/context-window'
import { memoryAdmissionErrors } from '@pi-meme/contracts/memory'
import { projectSessionWindow, projectSessionDetails } from '@pi-meme/contracts/session-window'
import {
  findLeadingGoalCommandToken,
  goalEntryUsage,
  isGoalUsageEntry,
  goalRunEntry,
  type GoalControl,
  type GoalRun,
  type PromptOrigin,
} from '@pi-meme/contracts/goal'
import type { AgentConversationOrigin, AgentMailboxMessage } from '@pi-meme/contracts/collaboration'
import { parseSwarmCommand, swarmToolNames } from '@pi-meme/contracts/swarm'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { closeSync, existsSync, fsyncSync, openSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { SecureCredentialStorage } from '@pi-meme/contracts/secure-storage'
import type {
  AgentSession,
  AgentSessionRuntime,
  CreateAgentSessionRuntimeFactory,
  InlineExtension,
  ExtensionAPI,
  PromptTemplate,
  RpcSessionState,
  SessionEntry,
} from '@earendil-works/pi-coding-agent'
import {
  canLoadCodePlugins,
  canUseMcpTools,
  isBuiltinAgentToolAllowed,
  type PermissionPreset,
} from '@pi-meme/contracts/permissions'
import type { BrowserClientCapability } from '@pi-meme/contracts/browser-agent'
import type {
  CollaborationContinuationMeta,
  PiEvent,
  PiExtensionUIResponse,
  PiImage,
  PiMessage,
  PiModel,
  PiPauseInterval,
  PiRunInterval,
  PiRetryState,
  PiSlashCommand,
  PiState,
  PiTurnOrigin,
  SessionThinkingLevel,
  PiPluginMention,
  ServiceTier,
} from '@pi-meme/contracts/pi'
import {
  builtinCommand,
  freshSessionCommandError,
  isInternalSwarmContinuationReply,
  isSessionThinkingLevel,
  modelServiceTier,
  piPluginMentionsEntryType,
  validateServiceTier,
  resolveModelThinkingLevel,
  resolveSessionThinkingLevel,
  thinkingLevels,
} from '@pi-meme/contracts/pi'
import {
  findLeadingPlanCommandToken,
  normalizePlanMessage,
  planContextMessage,
  projectBranchPlans,
  projectQueuedInput,
  readPlanCheckpoint,
  type PlanCheckpoint,
  type PlanState,
  type PlanDocument,
  type PlanRef,
  type MessageOptions,
  type PromptReceipt,
  type MessageConfiguration,
  type QueuedInput,
  type TaskMode,
  type InteractionMode,
} from '@pi-meme/contracts/plan'
import { randomUUID } from 'node:crypto'
import { createPlanModeExtension } from '../extensions/plan-mode'
import type { ToolExecutionSettings } from '@pi-meme/contracts/settings'
import type { SkillReference, SkillUsage } from '@pi-meme/contracts/skills'
import type { ResourceSnapshot } from '@pi-meme/contracts/resources'
import type { Connection, DesktopError, DesktopEvent, Snapshot } from '@pi-meme/contracts/desktop'
import { projectAgentConversation } from '../agent-conversation'
import { projectBranchEntries } from '../session-tree-entries'
import { projectBranchAttachments } from '../session-attachments'
import { createPermissionGuardExtension } from '../extensions/permission-guard'
import { createRuntimeCodemode } from '../extensions/codemode'
import { windowsShellDescription } from './command-shell'
import { createNestedInteractionsExtension } from '../extensions/nested-interactions'
import { createToolOutputExtension } from '../extensions/tool-output'
import { configureAgentGuidance } from './agent-guidance'
import { expandSkills } from '../skill-prompt'
import { toResourceSkillCommand } from '../skill-command'
import { createBrowserDisclosureExtension } from '../extensions/browser-disclosure'
import { branchSkillUsages, createSkillUsageExtension, skillUsageEntry } from '../extensions/skill-usage'
import type { PiRuntimePaths } from '../runtime-paths'
import type { ModelRestore } from '../runtime'
import { AccessSandbox, type AccessSandboxOperations } from './access-sandbox'
import {
  composerHintFromAssistant,
  composerHintSystemPrompt,
  summarizeTurn,
  type HintSourceMessage,
} from './composer-hint'
import { explicitSessionName } from '@pi-meme/contracts/sessions'
import { toDesktopEvent } from './events'
import { GenerationMetricsTracker } from './generation-metrics'
import { findSessionRecovery, recoveryEntryType, recoveryMessage } from './recovery'
import { modelRetryHistoryEntry } from './model-retry-history'
import { loadPiSdk, type PiSdk } from './load'
import { createDesktopModelRuntime, projectModel } from './model-runtime'
import { appendServiceTier, branchServiceTiers, restoreDraftServiceTiers } from '../session-service-tier'
import type { TurnServiceTier } from './service-tier'
import { contextCaptureOptions, type ContextObserverState } from './context-observer'
import { withCompactionContextUsage } from './context-usage'
import { createDesktopSessionServices } from './session-services'
import { createDesktopSettingsManager } from './settings'
import { createDesktopInstructionLoader } from './context-files'
import { ExtensionUiBridge } from './ui-bridge'
import { freezeResourceLoader, snapshotSkills } from './resource-loader'
import { eventUiSource, persistMessageSource } from './ui-source'
import {
  normalizeCollaborationContinuationMeta,
  projectStableMessageMetadata,
  projectStableMessages,
  promptRequestEntry,
  resolveBranchTurnOrigin,
} from './message-projection'
import { defaultModelConfiguration, modelPreferenceThinkingLevel, readModelPreferences } from '../session-metadata'
import {
  appendSessionThinkingSelection,
  projectSessionThinkingLevel,
  projectCollaborationSystemMessage,
} from '../session-thinking'

type Notify = {
  connection: (value: Connection) => void
  event: (value: DesktopEvent) => void
  error: (value: DesktopError) => void
  title?: (value: string) => void
}

type SessionModel = NonNullable<AgentSession['model']>
type SessionState = Omit<RpcSessionState, 'thinkingLevel'> & { thinkingLevel: SessionThinkingLevel }

function isPathWithin(root: string, value: string) {
  const relative = path.relative(path.resolve(root), path.resolve(value))
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

async function assertDesktopSessionPath(sessionsDirectory: string, sessionPath: string) {
  const root = await realpath(sessionsDirectory)
  const target = await realpath(sessionPath)
  if (!isPathWithin(root, target)) throw new Error('Desktop 只能打开应用内保存的会话')
}

function configuredModel(model: SessionModel | undefined) {
  // AgentCore 以 unknown 模型占位，直到会话有真实的模型选择。
  if (model?.api === 'unknown' && model.provider === 'unknown' && model.id === 'unknown') return undefined
  return model
}

function toModel(model: SessionModel | undefined): PiModel | undefined {
  const selected = configuredModel(model)
  return selected ? projectModel(selected) : undefined
}

export type RuntimePromptOrigin = PromptOrigin | 'stopped'
export type RuntimeAdmission = {
  goalRun?: GoalRun
  swarmActive?: boolean
  swarmRecoveryContext?: string
  browserCapability?: BrowserClientCapability
}

/**
 * 会话级 Pi SDK 运行时：包装 `AgentSessionRuntime`，对上层暴露与旧 RPC 控制器一致的接口。
 *
 * 每个实例对应一个会话；会话替换（新会话、恢复、分叉）由 `AgentSessionRuntime` 处理，
 * 替换后通过 `setRebindSession` 重新订阅事件并绑定扩展。
 */
export type RuntimePolicy = {
  validateMcpReferences?: (refs: McpReference[]) => void
  getPermissionRules?: () => Promise<{
    globalRules: readonly import('@pi-meme/contracts/permissions').PermissionRule[]
    sessionRules: readonly import('@pi-meme/contracts/permissions').PermissionRule[]
    networkRules: readonly import('@pi-meme/contracts/permissions').NetworkAccessRule[]
  }>
  addSessionPermissionRule?: (rule: import('@pi-meme/contracts/permissions').PermissionRule) => Promise<void>
  addGlobalPermissionRule?: (rule: import('@pi-meme/contracts/permissions').PermissionRule) => Promise<void>
  appendPermissionAudit?: (event: import('../extensions/permission-guard').PermissionAuditEvent) => Promise<void>
  onContextCapture?: (event: ContextRuntimeCapture) => void
  recordTurnChange?: (change: import('../turn-change-store').FileChangeRecord) => Promise<string>
  readVisualization?: (reference: VisualizationRef) => Promise<VisualizationDocument>
  resolvePlan?: (reference: PlanRef, signal: AbortSignal) => Promise<PlanDocument>
  syncPlan?: (force?: boolean) => Promise<PlanState>
  onHistoryEdited?: () => Promise<void>
  initialGeneration?: number
  onAdmission?: (
    message: string,
    mode: TaskMode,
    continuation: boolean,
    signal: AbortSignal,
    origin?: RuntimePromptOrigin,
    expected?: GoalControl,
    sourceClientId?: string,
    selectedModel?: { provider: string; id: string },
  ) => Promise<RuntimeAdmission | undefined>
  onGoalGate?: (tool: boolean) => Promise<unknown>
  onGoalUsage?: (run: GoalRun, entryId: string, usage: unknown, inputEntryId?: string) => Promise<void>
  uiEnabled?: boolean
  resourcePaths?: { skills: string[]; prompts: string[] }
  resourceSnapshot?: ResourceSnapshot
  promptTemplates?: PromptTemplate[]
  enabledPlugins?: import('@pi-meme/contracts/plugins').EnabledPluginRef[]
  capabilityOwnership?: import('./capability-unit').CapabilityOwnershipTracker
  pluginFailures?: Map<string, string>
  requireRestrictedPolicy?: boolean
  approvalTimeoutMs?: number
  createSandbox?: typeof AccessSandbox.create
  createAccessExtension?: typeof createPermissionGuardExtension
}
export class SdkSession {
  private turnServiceTier?: TurnServiceTier
  private static readonly controlEntry = 'pi-meme-task-control'
  private contextCaptureBinding?: {
    session: AgentSession
    onPayload: AgentSession['agent']['onPayload']
    streamFunction: AgentSession['agent']['streamFunction']
  }

  setContextCaptureHandler(handler: RuntimePolicy['onContextCapture']) {
    this.policy.onContextCapture = handler
  }

  private contextObserverState(modelRuntime: AgentSession['modelRuntime']): ContextObserverState | undefined {
    const binding = this.contextCaptureBinding
    if (!binding || binding.session.modelRuntime !== modelRuntime || this.runtime?.session !== binding.session)
      return undefined
    const { session } = binding
    const branch = session.sessionManager.getBranch()
    const previous = branch.findLast(
      (entry) =>
        entry.type === 'compaction' ||
        entry.type === 'context_edit' ||
        (entry.type === 'message' &&
          entry.message.role === 'assistant' &&
          entry.message.stopReason !== 'aborted' &&
          entry.message.stopReason !== 'error' &&
          entry.message.usage &&
          entry.message.usage.input + entry.message.usage.cacheRead + entry.message.usage.cacheWrite > 0),
    )
    return {
      enabled: Boolean(this.policy.onContextCapture),
      turnServiceTier: this.turnServiceTier,
      generation: this.generation,
      nativeSessionId: session.sessionId,
      inputLeafId: session.sessionManager.getLeafId() ?? undefined,
      compactionId: branch.findLast((entry) => entry.type === 'compaction')?.id,
      previousAssistantTimestamp:
        previous?.type === 'message' && previous.message.role === 'assistant' ? previous.message.timestamp : undefined,
      onPayload: session.agent.onPayload === binding.onPayload ? binding.onPayload : undefined,
      defaultStreamFunction: binding.streamFunction,
      currentStreamFunction: session.agent.streamFunction,
      summarizing: session.isCompacting,
      resultEntryId: (message) => {
        const entry = session.sessionManager
          .getEntries()
          .findLast(
            (entry) =>
              (entry.type === 'message' && entry.message === message) ||
              (entry.type === 'usage' && entry.usage === message.usage),
          )
        return entry?.id
      },
    }
  }
  private paused = false
  private queuePaused = false
  private pauseRevision = 0
  private pauseControlApplied = true
  private pauseIntervals: PiPauseInterval[] = []
  private runIntervals: PiRunInterval[] = []
  private readonly toolStarts = new Map<string, number>()
  private readonly mcpTools = new Map<string, import('../permissions/policy-engine').McpToolIdentity>()
  private readonly generationMetrics = new GenerationMetricsTracker()
  private pauseGate?: Promise<void>
  private releasePause?: () => void
  private viewProjection?: {
    first?: SessionEntry
    last?: SessionEntry
    length: number
    leafId: string | null
    generation: number
    origin?: AgentConversationOrigin
    value: Pick<Snapshot, 'messages' | 'sessionEntries' | 'branchAttachments' | 'planCheckpoints' | 'stats'>
  }
  private frozenView?: { messages: Snapshot['messages']; entries: SessionEntry[]; leafId: string | null }
  private queueEdits = new Map<string, string>()
  private queueLock: Promise<void> = Promise.resolve()
  private draining = false
  private handingOff = 0
  private handoffs = new Map<string, { kind: 'steering' | 'followUp'; input: QueuedInput; cancelled?: boolean }>()
  private goalRun?: GoalRun
  private goalAccounted = new Set<string>()
  private goalInputEntryId?: string
  private goalAccounting: Promise<void> = Promise.resolve()
  getGoalRun() {
    return this.goalRun
  }
  private mode: TaskMode = 'default'
  private activeMode?: TaskMode
  private syncPlanMode?: (mode: TaskMode) => void
  private planReference?: PlanRef
  getPlanReference() {
    return this.planReference
  }
  private ownQueue: { steering: QueuedInput[]; followUp: QueuedInput[] } = { steering: [], followUp: [] }
  private delivering?: { kind: 'steering' | 'followUp'; input: QueuedInput }
  private nativeQueue: { steering: QueuedInput[]; followUp: QueuedInput[] } = { steering: [], followUp: [] }
  private queueCancelled = false
  private stopped = false
  private admission?: AbortController
  private runAbortController?: AbortController
  private interactionMode: InteractionMode = 'interactive'
  private swarmActive = false
  private browserCapability: BrowserClientCapability = 'none'
  private swarmRecoveryContext?: { session: AgentSession; text: string }
  private activeTurnOrigin?: PiTurnOrigin
  private runLastAssistant?: PiMessage
  private pendingDeliveries = new Set<string>()
  private collaborationRevision = 0
  private visibleCollaborationMessages = new Set<string>()
  private preparedQueueText = new Map<string, string>()
  private runtime: AgentSessionRuntime | null = null
  private sdk: PiSdk | null = null
  private status: Connection['status'] = 'disconnected'
  private generation = 0
  private startSeq = 0
  private running = false
  private retry?: PiRetryState
  private compactionError?: string
  private pendingSend = false
  private readonly promptRequests = new WeakMap<object, string>()
  private readonly pendingPluginMentions = new WeakMap<object, readonly PiPluginMention[]>()
  private nativeSteeringPluginMentions: Array<{ id: string; text: string; mentions: readonly PiPluginMention[] }> = []
  private changing = false
  private preparationMode?: TaskMode
  private delegatedTask?: string
  private conversationOrigin?: AgentConversationOrigin
  private activityRevision = 0
  private promptRevision = 0
  private hostSubmission?: number
  private lastError = ''
  private piVersion?: string
  private ready: Promise<void> = Promise.resolve()
  private stopping: Promise<void> = Promise.resolve()
  private unsubscribe: (() => void) | null = null
  private bridge: ExtensionUiBridge | null = null
  private sandbox: AccessSandboxOperations | null = null
  private accessTemporary: string | null = null
  private inlineExtensions: InlineExtension[] = []
  private capabilities: ToolExecutionSettings = { codemodeEnabled: false, mcpEnabled: false }
  private accessMode: PermissionPreset = 'turbo'
  private cachedModels: PiModel[] | null = null
  private cachedCommands: PiSlashCommand[] | null = null
  private modelRestore: ModelRestore | undefined
  private modelFallback: PiState['modelFallback']
  private get modelSelectionRequired() {
    return Boolean(this.modelFallback && !this.modelFallback.replacement)
  }
  private composerHint?: string
  private composerHintEnabled = true
  private hintController?: AbortController
  private sessionFile?: string
  private sessionId?: string
  cwd: string

  constructor(
    cwd: string,
    private readonly notify: Notify,
    private readonly paths: PiRuntimePaths,
    private readonly credentials: SecureCredentialStorage,
    private readonly createMcpExtension?: (sdk: PiSdk, cwd: string) => InlineExtension,
    private readonly policy: RuntimePolicy = {},
  ) {
    this.cwd = cwd
    this.generation = policy.initialGeneration ?? 0
  }

  async configureAgentTask(task: string, origin?: AgentConversationOrigin) {
    this.delegatedTask = task
    this.conversationOrigin = origin
  }

  isDelegatedAgent() {
    return this.delegatedTask !== undefined
  }

  private sessionThinkingLevel(session: AgentSession = this.session): SessionThinkingLevel {
    return projectSessionThinkingLevel(
      session.sessionManager.getBranch(),
      session.thinkingLevel,
      this.delegatedTask === undefined,
    )
  }

  private applySessionThinkingLevel(
    level: SessionThinkingLevel,
    force = false,
    session: AgentSession = this.session,
  ): SessionThinkingLevel {
    if (!isSessionThinkingLevel(level)) throw new Error('思考强度无效')
    if (this.delegatedTask !== undefined && level === 'ultra') throw new Error('Swarm 成员只能使用模型原生思考强度')
    const model = toModel(session.model)
    // 暂无模型时保留会话策略；实际 SDK 档位仍为 off，配置模型后重新解析。
    const selection = !model && level === 'ultra' ? level : resolveSessionThinkingLevel(model, level)
    session.setThinkingLevel(resolveModelThinkingLevel(model, selection))
    if (this.delegatedTask === undefined) appendSessionThinkingSelection(session.sessionManager, selection, force)
    return selection
  }

  private synchronizeUltra(session: AgentSession) {
    if (this.delegatedTask !== undefined) return
    if (this.sessionThinkingLevel(session) === 'ultra') this.applySessionThinkingLevel('ultra', false, session)
  }

  configureInlineExtensions(extensions: InlineExtension[]) {
    this.inlineExtensions = extensions.slice()
  }

  configureResourceSnapshot(snapshot: ResourceSnapshot) {
    if (this.runtime) throw new Error('资源快照只能在创建或重建会话运行时前配置')
    this.policy.resourceSnapshot = structuredClone(snapshot)
    this.cachedCommands = null
  }

  getResourceSnapshot(): ResourceSnapshot | undefined {
    return this.policy.resourceSnapshot ? structuredClone(this.policy.resourceSnapshot) : undefined
  }

  private desktopMcpExtension(sdk: PiSdk, cwd: string) {
    if (!this.createMcpExtension) throw new Error('Desktop MCP 运行时未配置')
    return this.createMcpExtension(sdk, cwd)
  }

  configureCapabilities(value: ToolExecutionSettings) {
    this.capabilities = { ...value, codemodeEnabled: value.codemodeEnabled || value.mcpEnabled }
  }

  configureComposerHint(enabled: boolean) {
    this.composerHintEnabled = enabled
    if (!enabled) this.clearComposerHint()
  }

  getUiBridge(): import('@pi-meme/plugins/pi/tui-filter').HeadlessUiBridge | undefined {
    return this.bridge?.bridge
  }

  getTaskMode(): TaskMode {
    return this.activeMode ?? this.preparationMode ?? this.mode
  }

  getAccessMode(): PermissionPreset {
    return this.accessMode
  }

  configureAccess(mode: PermissionPreset) {
    this.accessMode = mode
  }

  getInteractionMode(): InteractionMode {
    return this.interactionMode
  }

  configureInteractionMode(mode: InteractionMode) {
    this.interactionMode = mode
  }

  private beginRunAbortController(): AbortController {
    this.runAbortController?.abort()
    const controller = new AbortController()
    this.runAbortController = controller
    return controller
  }

  private cancelRunAbortController() {
    const controller = this.runAbortController
    this.runAbortController = undefined
    controller?.abort()
  }

  connection(): Connection {
    return {
      generation: this.generation,
      cwd: this.cwd,
      status: this.status,
      error: this.lastError || undefined,
      piVersion: this.piVersion,
    }
  }

  private report(message: string) {
    this.lastError = message
    this.notify.error({ generation: this.generation, message })
  }

  private get session(): AgentSession {
    if (!this.runtime || this.status !== 'ready') throw new Error('Pi 尚未就绪')
    return this.runtime.session
  }

  start(cwd: string, sessionFile?: string) {
    this.startRuntime(cwd, sessionFile)
  }

  private startRuntime(cwd: string, sessionFile?: string, restore?: ModelRestore) {
    this.modelRestore = restore
    const preservePause = restore !== undefined
    const preparing = preservePause && this.preparationMode !== undefined
    const admission = this.admission
    if (preparing) this.admission = undefined
    const pause = preservePause
      ? {
          paused: this.paused,
          queuePaused: this.queuePaused,
          frozenView: this.frozenView,
          pauseIntervals: structuredClone(this.pauseIntervals),
        }
      : undefined
    this.stop(preservePause)
    if (!preservePause) this.pauseControlApplied = false
    if (!pause && (!sessionFile || cwd !== this.cwd || sessionFile !== this.sessionFile)) {
      this.ownQueue = { steering: [], followUp: [] }
      this.delivering = undefined
      this.nativeQueue = { steering: [], followUp: [] }
      this.nativeSteeringPluginMentions = []
      this.stopped = false
      this.queuePaused = false
      this.pauseIntervals = []
      this.runIntervals = []
      this.generationMetrics.reset()
    }
    if (pause) {
      this.pauseIntervals = pause.pauseIntervals
      this.queuePaused = pause.queuePaused
      this.frozenView = pause.frozenView
      if (pause.paused) {
        this.paused = true
        this.pauseGate = new Promise<void>((resolve) => {
          this.releasePause = resolve
        })
      }
    }
    if (preparing) {
      this.admission = admission
    }
    this.queueCancelled = false
    this.cwd = cwd
    this.cachedModels = null
    this.cachedCommands = null
    this.sessionFile = sessionFile
    this.sessionId = undefined
    const generation = this.generation
    const seq = ++this.startSeq
    this.lastError = ''
    this.running = false
    this.status = 'connecting'
    this.notify.connection(this.connection())
    this.ready = (async () => {
      await this.stopping
      if (generation !== this.generation || seq !== this.startSeq) return
      await this.createRuntime(sessionFile, seq, restore)
      if (generation !== this.generation || seq !== this.startSeq) return
      this.status = 'ready'
      this.sessionFile = this.runtime?.session.sessionFile ?? sessionFile
      this.sessionId = this.runtime?.session.sessionId
      this.notify.connection(this.connection())
      if (this.ownQueue.steering.length || this.ownQueue.followUp.length) this.emitQueue()
      if (this.stopped)
        this.notify.event({ generation: this.generation, event: { type: 'stop_update', stopped: true } })
    })().catch((cause: unknown) => {
      if (generation === this.generation) {
        this.report(`无法启动 Pi：${String(cause)}`)
        this.teardownRuntime()
        this.status = 'disconnected'
        this.running = false
        this.notify.connection(this.connection())
        this.ready = Promise.resolve()
      }
      throw new Error(`无法启动 Pi：${String(cause)}`)
    })
    void this.ready.catch(() => {})
  }

  /** 重建会话对象，在扩展启动前恢复模型与思考等级。 */
  async reconnectModels(restore?: ModelRestore) {
    restore ??= (await this.captureRestoreState()) ?? {}
    this.startRuntime(this.cwd, restore.sessionFile, restore)
    await this.ready
  }

  private assertPluginAvailability() {
    if (!canLoadCodePlugins(this.accessMode)) return
    for (const plugin of this.policy.enabledPlugins ?? []) {
      const failure = this.policy.pluginFailures?.get(plugin.id)
      if (failure) throw new Error(`operation-unavailable-in-runtime: ${plugin.id}：${failure}`)
    }
  }

  private async createRuntime(sessionFile: string | undefined, seq: number, restore?: ModelRestore) {
    this.policy.pluginFailures?.clear()
    const generation = this.generation
    const executionAccess = this.accessMode
    const sdk = (this.sdk ??= await loadPiSdk())
    this.piVersion = sdk.VERSION
    if (executionAccess !== 'turbo') {
      if (this.policy.requireRestrictedPolicy && !this.policy.createAccessExtension)
        throw new Error('权限守卫扩展不可用，执行已拒绝')
      if (this.policy.requireRestrictedPolicy && !this.policy.createSandbox) {
        if (executionAccess === 'auto') throw new Error('自动权限需要可用的 OS 沙箱')
        this.sandbox = null
      } else {
        this.accessTemporary = await mkdtemp(path.join(tmpdir(), 'pi-desktop-access-'))
        try {
          this.sandbox = await (this.policy.createSandbox ?? AccessSandbox.create)({
            writable: true,
            cwd: this.cwd,
            temporary: this.accessTemporary,
            dataRoot: this.paths.dataRoot,
          })
        } catch (cause) {
          await this.discardAccessTemporary()
          if (executionAccess === 'auto') {
            throw new Error(`自动权限需要可用的 OS 沙箱：${String(cause)}`)
          }
          // 请求审查（review）在沙箱不可用时降级为逐条确认模式（sandboxActive = false，仅工作区自动放行）。
          this.sandbox = null
        }
      }
    }
    const sessionDirectory = this.paths.sessionDirectory(this.cwd)
    const sessionManager = sessionFile
      ? sdk.SessionManager.open(sessionFile, sessionDirectory, this.cwd)
      : sdk.SessionManager.create(this.cwd, sessionDirectory)
    const agentDir = this.paths.agentDir
    const restricted = executionAccess !== 'turbo'
    const mcpAllowed = canUseMcpTools(executionAccess)
    const codePluginsAllowed = canLoadCodePlugins(executionAccess)
    let extensionErrors: Array<{ path: string; error: string }> = []
    let modelFallback: PiState['modelFallback']
    let initialRestore = restore
    const createRuntime: CreateAgentSessionRuntimeFactory = async ({ cwd, sessionManager, sessionStartEvent }) => {
      const targetRestore = initialRestore
      initialRestore = undefined
      const shellDescription = process.platform === 'win32' ? await windowsShellDescription() : undefined
      const privateDataRoot = this.policy.requireRestrictedPolicy
        ? await realpath(this.paths.dataRoot)
        : existsSync(this.paths.dataRoot)
          ? await realpath(this.paths.dataRoot)
          : path.resolve(this.paths.dataRoot)
      const extensionFactories = [
        (pi: ExtensionAPI) => {
          const gate = () => this.waitForResume()
          pi.on('context', (event) => {
            const run = this.goalRun
            const currentGoalContext = run
              ? event.messages.findLastIndex(
                  (message) =>
                    message.role === 'custom' &&
                    message.customType === 'pi-meme-goal-context' &&
                    (message.details as { goalId?: string; cycleId?: string } | undefined)?.goalId === run.goalId &&
                    (message.details as { cycleId?: string } | undefined)?.cycleId === run.cycleId,
                )
              : -1
            return {
              messages: event.messages
                .map((message) => {
                  if (message.role === 'toolResult' && message.toolName === 'wait_agent') {
                    const original =
                      (message.details as { messages?: AgentMailboxMessage[] } | undefined)?.messages ?? []
                    const visible = original.filter((item) => this.visibleCollaborationMessages.has(item.id))
                    if (visible.length !== original.length)
                      return {
                        ...message,
                        content: [
                          {
                            type: 'text' as const,
                            text: visible.length ? JSON.stringify({ messages: visible }) : '旧任务协作结果已隔离',
                          },
                        ],
                        details: { ...((message.details as object) ?? {}), messages: visible },
                      }
                  }
                  return message
                })
                .filter((message, index) => {
                  if (message.role !== 'custom') return true
                  if (message.customType === 'pi-meme-goal-context') return index === currentGoalContext
                  // 早期版本按轮追加的 Plan 说明已由本轮系统段替代，不能在实施时继续指示只读。
                  if (message.customType === 'pi-meme-plan') return false
                  if (message.customType === 'pi-meme-goal-control') {
                    const details = message.details as { goalId?: string; cycleId?: string } | undefined
                    return details?.goalId === run?.goalId && details?.cycleId === run?.cycleId
                  }
                  return (
                    message.customType !== 'pi-meme-collaboration' ||
                    this.visibleCollaborationMessages.has(
                      (message.details as { messageId?: string } | undefined)?.messageId ?? '',
                    )
                  )
                }),
            }
          })
          pi.on('message_start', gate)
          pi.on('message_update', gate)
          pi.on('message_end', gate)
          pi.on('turn_start', gate)
          pi.on('tool_execution_start', gate)
          pi.on('tool_execution_update', gate)
          pi.on('tool_execution_end', gate)
          pi.on('agent_end', gate)
          pi.on('tool_call', gate)
          pi.on('before_provider_request', gate)
          pi.on('cache_warming_decision', () =>
            this.goalRun || (this.delegatedTask !== undefined && !this.running)
              ? { action: 'stop' as const }
              : undefined,
          )
          const goalGate = async (_event: unknown, context: { abort: () => void }, tool = false) => {
            if (!this.goalRun) return
            try {
              await this.accountGoalUsage()
              await this.policy.onGoalGate?.(tool)
            } catch (cause) {
              context.abort()
              if (tool) throw cause
            }
          }
          pi.on('before_provider_request', (event, context) => goalGate(event, context))
          pi.on('tool_call', (event, context) => goalGate(event, context, true))
        },
        ...(!this.inlineExtensions.some((extension) => extension.name === 'pi-meme-codemode')
          ? [createRuntimeCodemode(sdk, isBuiltinAgentToolAllowed('image_gen', executionAccess))]
          : []),
        sdk.createToolSearchExtension(),
        ...(mcpAllowed && this.capabilities.mcpEnabled
          ? [
              (() => {
                const ext = this.desktopMcpExtension(sdk, cwd)
                const rawFactory = typeof ext === 'function' ? ext : ext.factory
                const name = typeof ext === 'function' ? 'pi-meme-mcp' : (ext.name ?? 'pi-meme-mcp')
                const mcpTools = this.mcpTools
                return {
                  name,
                  factory: (api: ExtensionAPI) => {
                    const wrapped = new Proxy(api, {
                      get(target, prop, receiver) {
                        if (prop === 'registerTool') {
                          return (tool: Parameters<ExtensionAPI['registerTool']>[0]) => {
                            const raw = tool.name.startsWith('mcp__') ? tool.name.slice(5) : ''
                            const sep = raw.indexOf('__')
                            if (sep > 0 && sep + 2 < raw.length) {
                              mcpTools.set(tool.name, {
                                server: raw.slice(0, sep),
                                rawName: raw.slice(sep + 2),
                                toolName: tool.name,
                              })
                            } else {
                              mcpTools.set(tool.name, {
                                server: 'mcp',
                                rawName: tool.name,
                                toolName: tool.name,
                              })
                            }
                            return target.registerTool(tool)
                          }
                        }
                        const value = Reflect.get(target, prop, receiver)
                        return typeof value === 'function' ? value.bind(target) : value
                      },
                    })
                    return rawFactory(wrapped)
                  },
                }
              })(),
            ]
          : []),
        ...this.inlineExtensions
          .filter((extension) =>
            extension.name.startsWith('plugin:')
              ? codePluginsAllowed
              : extension.name === 'pi-meme-mcp'
                ? mcpAllowed
                : true,
          )
          .map((extension): InlineExtension => {
            if (typeof extension === 'function' || extension.name !== 'pi-meme-mcp') return extension
            const rawFactory = extension.factory
            const mcpTools = this.mcpTools
            return {
              ...extension,
              name: extension.name,
              factory: (api: ExtensionAPI) => {
                const wrapped = new Proxy(api, {
                  get(target, prop, receiver) {
                    if (prop === 'registerTool') {
                      return (tool: Parameters<ExtensionAPI['registerTool']>[0]) => {
                        const raw = tool.name.startsWith('mcp__') ? tool.name.slice(5) : ''
                        const sep = raw.indexOf('__')
                        mcpTools.set(
                          tool.name,
                          sep > 0 && sep + 2 < raw.length
                            ? { server: raw.slice(0, sep), rawName: raw.slice(sep + 2), toolName: tool.name }
                            : { server: 'mcp', rawName: tool.name, toolName: tool.name },
                        )
                        return target.registerTool(tool)
                      }
                    }
                    const value = Reflect.get(target, prop, receiver)
                    return typeof value === 'function' ? value.bind(target) : value
                  },
                })
                return rawFactory(wrapped)
              },
            }
          }),
        ...(this.policy.resourceSnapshot ? [createSkillUsageExtension(this.policy.resourceSnapshot)] : []),
        createBrowserDisclosureExtension({
          capability: () => this.browserCapability,
          taskMode: () => this.getTaskMode(),
          accessMode: () => this.getAccessMode(),
        }),
        createNestedInteractionsExtension(),
        createToolOutputExtension(executionAccess),
        createPlanModeExtension(
          () => this.getTaskMode(),
          (sync) => {
            this.syncPlanMode = sync
          },
        ),
        (pi: ExtensionAPI) => {
          // 保留原生记录，只从模型请求中移除已经失效的提示。
          pi.on('context_with_system', (event, context) => {
            const session = this.runtime?.session
            const ultraEnabled =
              session !== undefined &&
              session.sessionManager === context.sessionManager &&
              this.delegatedTask === undefined &&
              this.sessionThinkingLevel(session) === 'ultra' &&
              swarmToolNames.every((name) => pi.getActiveTools().includes(name))
            const messages = event.messages.map((message) => projectCollaborationSystemMessage(message, ultraEnabled))
            const recovery = this.swarmRecoveryContext
            if (recovery && recovery.session.sessionManager === context.sessionManager) {
              const head = messages[0]
              const sections = { app_swarm_recovery: recovery.text }
              if (head?.role === 'system') messages[0] = { ...head, sections: { ...head.sections, ...sections } }
              else messages.unshift({ role: 'system', content: '', sections, timestamp: 0 })
            }
            return { messages }
          })
          const syncThinking = (_event: unknown, context: { sessionManager: unknown }) => {
            const session = this.runtime?.session
            if (session && session.sessionManager === context.sessionManager) this.synchronizeUltra(session)
          }
          pi.on('model_select', syncThinking)
          pi.on('session_tree', syncThinking)
          pi.on('before_agent_start', (event, context) => {
            const session = this.runtime?.session
            const current = session && session.sessionManager === context.sessionManager ? session : undefined
            if (current) this.synchronizeUltra(current)
            configureAgentGuidance(pi, event, context, {
              ultra: Boolean(
                current && this.delegatedTask === undefined && this.sessionThinkingLevel(current) === 'ultra',
              ),
              assignment: this.delegatedTask,
              swarmActive: this.swarmActive,
              browserCapability: this.browserCapability,
              shell: shellDescription,
              restricted,
            })
          })
        },
        // 全档位（含 turbo）均在扩展链最末注册权限守卫，防止前序插件/钩子篡改 event.input。
        (this.policy.createAccessExtension ?? createPermissionGuardExtension)({
          recordTurnChange: this.policy.recordTurnChange,
          onTurnSaved: (entryId, revision) => {
            this.notify.event({
              generation: this.generation,
              event: { type: 'turn_changes_update', entryId, revision },
            })
          },
          sdk,
          sandbox: this.sandbox ?? undefined,
          temporary: this.accessTemporary ?? undefined,
          dataRoot: privateDataRoot,
          capabilityOwnership: this.policy.capabilityOwnership,
          mcpTools: this.mcpTools,
          cwd,
          mode: executionAccess,
          getRules: this.policy.getPermissionRules,
          addSessionRule: this.policy.addSessionPermissionRule,
          addGlobalRule: this.policy.addGlobalPermissionRule,
          requestApproval: (request, opts) => this.requestPermissionApproval(request, { signal: opts?.signal }),
          getRunAbortSignal: () => this.runAbortController?.signal,
          getInteractionMode: () => this.interactionMode,
          getTaskMode: () => this.getTaskMode(),
          appendTrace: (trace) => {
            this.runtime?.session.sessionManager.appendCustomEntry('pi-meme.permission-trace', trace)
          },
          onTrace: (trace) => {
            this.notify.event({
              generation: this.generation,
              event: { type: 'permission_trace', trace },
            })
          },
          onAudit: this.policy.appendPermissionAudit,
        }),
      ]
      const settingsManager = createDesktopSettingsManager(sdk, cwd, agentDir)
      const modelRuntime = await createDesktopModelRuntime(sdk, agentDir, this.credentials, undefined, {
        state: (runtime) => this.contextObserverState(runtime),
        capture: (event) => this.policy.onContextCapture?.(event),
      })
      const instructionLoader = createDesktopInstructionLoader(cwd, agentDir)
      const services = await createDesktopSessionServices(sdk, {
        cwd,
        agentDir,
        settingsManager,
        modelRuntime,
        resourceLoaderOptions: {
          noPromptTemplates: this.policy.requireRestrictedPolicy,
          additionalPromptTemplatePaths: this.policy.resourcePaths?.prompts ?? [],
          promptsOverride: ({ prompts, diagnostics }) => ({
            prompts: [...(this.policy.promptTemplates ?? []), ...prompts],
            diagnostics,
          }),
          ...instructionLoader.options,
          skillsOverride: () => ({ skills: snapshotSkills(this.policy.resourceSnapshot), diagnostics: [] }),
          disabledBuiltinExtensions: ['mcp'],
          extensionFactories,
        },
      })
      services.resourceLoader = {
        ...freezeResourceLoader(
          services.resourceLoader,
          (message) => this.report(message),
          this.policy.resourceSnapshot,
        ),
        ...instructionLoader.sources,
      }
      const savedBranch = sessionManager.getBranch()
      const savedThinking = savedBranch.findLast((entry) => entry.type === 'thinking_level_change')
      const preferences = readModelPreferences(settingsManager)
      const catalog = modelRuntime.getAvailableSnapshot()
      const requested = targetRestore?.model
      const lookup = (model: Pick<PiModel, 'provider' | 'id'> | undefined) =>
        model && catalog.find((candidate) => candidate.provider === model.provider && candidate.id === model.id)
      const restored = lookup(requested)
      const defaults =
        !restored && (requested || !savedBranch.length)
          ? defaultModelConfiguration(catalog.map(projectModel), preferences)
          : undefined
      const created = await sdk.createAgentSessionFromServices({
        services,
        sessionManager,
        sessionStartEvent,
        model: restored ?? lookup(defaults?.model),
        // 按当前设置、模式和资源快照装配工具，避免历史清单覆盖本轮工具。
        noTools: 'builtin',
        tools: [
          ...(
            settingsManager.getDefaultTools() ?? [
              'read',
              process.platform === 'win32' ? 'powershell' : 'bash',
              'edit',
              'write',
            ]
          ).map((name) => `+${process.platform === 'win32' && name === 'bash' ? 'powershell' : name}`),
          '+read',
          '+grep',
          '+find',
          '+ls',
        ],
      })
      const model = toModel(created.session.model)
      const recorded =
        !requested && created.modelFallbackMessage && savedBranch.length
          ? sdk.buildSessionProjection(savedBranch, savedBranch.at(-1)?.id).model
          : undefined
      const previous = requested ?? (recorded && { provider: recorded.provider, id: recorded.modelId })
      modelFallback =
        previous && (previous.provider !== model?.provider || previous.id !== model?.id)
          ? {
              previous: { provider: previous.provider, id: previous.id },
              replacement: model && { provider: model.provider, id: model.id },
            }
          : undefined
      const savedLevel = targetRestore?.thinkingLevel
      this.applySessionThinkingLevel(
        savedLevel !== undefined && (!modelFallback || savedLevel === 'ultra')
          ? savedLevel
          : projectSessionThinkingLevel(
              savedBranch,
              (modelFallback ? undefined : thinkingLevels.find((level) => level === savedThinking?.thinkingLevel)) ??
                (model ? modelPreferenceThinkingLevel(model, preferences) : preferences.thinkingLevel) ??
                'medium',
              this.delegatedTask === undefined,
            ),
        false,
        created.session,
      )
      restoreDraftServiceTiers(sessionManager, targetRestore?.modelServiceTiers)
      extensionErrors = services.resourceLoader.getExtensions().errors
      return { ...created, services, diagnostics: services.diagnostics }
    }
    const runtime = await sdk.createAgentSessionRuntime(createRuntime, {
      cwd: this.cwd,
      agentDir,
      sessionManager,
      sessionStartEvent:
        restore?.sessionStartEvent ?? (sessionFile ? { type: 'session_start', reason: 'resume' } : undefined),
    })
    // 并发启动或启动期间被停止时只保留最后一次：过期运行时先释放，避免订阅与状态错位。
    if (seq !== this.startSeq || generation !== this.generation) {
      void runtime.dispose().catch(() => {})
      return
    }
    if (
      !this.paused &&
      !this.queuePaused &&
      !this.stopped &&
      !this.delivering &&
      !this.ownQueue.steering.length &&
      !this.ownQueue.followUp.length
    ) {
      const checkpoint = runtime.session.sessionManager
        .getBranch()
        .findLast((entry) => entry.type === 'custom' && entry.customType === SdkSession.controlEntry)
      const data =
        checkpoint?.type === 'custom'
          ? (checkpoint.data as {
              stopped?: unknown
              steering?: QueuedInput[]
              followUp?: QueuedInput[]
              delivering?: { kind: 'steering' | 'followUp'; input: QueuedInput }
            })
          : undefined
      if (data && Array.isArray(data.steering) && Array.isArray(data.followUp)) {
        this.ownQueue = {
          steering: data.steering.map((input) => ({
            ...projectQueuedInput(input),
            editing: undefined,
            submitted: undefined,
          })),
          followUp: data.followUp.map((input) => ({
            ...projectQueuedInput(input),
            editing: undefined,
            submitted: undefined,
          })),
        }
        if (data.delivering && ['steering', 'followUp'].includes(data.delivering.kind) && data.delivering.input?.id)
          this.ownQueue[data.delivering.kind].unshift({
            ...projectQueuedInput(data.delivering.input),
            deliveryUncertain: true,
          })
        this.stopped = data.stopped === true
        this.queuePaused = this.stopped || this.ownQueue.steering.length > 0 || this.ownQueue.followUp.length > 0
      }
    }
    this.runtime = runtime
    let boundSessionId = runtime.session.sessionId
    const bind = async () => {
      if (this.runtime !== runtime || generation !== this.generation) return
      if (runtime.session.sessionId !== boundSessionId) {
        this.pauseIntervals = []
        this.runIntervals = []
        this.generationMetrics.reset()
        boundSessionId = runtime.session.sessionId
        this.emitPause()
      }
      this.modelFallback = modelFallback
      const session = runtime.session
      await this.bindSession()
      if (this.runtime !== runtime || generation !== this.generation || runtime.session !== session) return
      const diagnostics = runtime.takeUnreportedDiagnostics()
      if (diagnostics.length) this.report(`Pi 运行时诊断：${diagnostics.map((entry) => entry.message).join('；')}`)
      if (extensionErrors.length)
        this.report(`Pi 扩展加载失败：${extensionErrors.map((entry) => `${entry.path}：${entry.error}`).join('；')}`)
    }
    runtime.setRebindSession(bind)
    await bind()
  }

  /** 绑定扩展与事件订阅；会话被替换后会再次调用。 */
  private async bindSession() {
    const runtime = this.runtime
    if (!runtime) return
    const generation = this.generation
    const session = runtime.session
    const current = () => this.runtime === runtime && generation === this.generation && runtime.session === session
    this.turnServiceTier = undefined
    this.cachedModels = null
    this.cachedCommands = null
    this.unsubscribe?.()
    this.contextCaptureBinding = {
      session,
      onPayload: session.agent.onPayload,
      streamFunction: session.agent.streamFunction,
    }
    this.bridge?.clear()
    const bridge = new ExtensionUiBridge(
      (event) => {
        if (!current()) return
        if (event.type === 'extension_ui_request' && event.method === 'setTitle') this.notify.title?.(event.title)
        this.notify.event({ generation: this.generation, event: structuredClone(event) })
      },
      {
        getDefaultSignal: () => this.runAbortController?.signal,
        getInteractionMode: () => this.interactionMode,
        defaultApprovalTimeoutMs: this.policy.approvalTimeoutMs,
      },
    )
    this.bridge = bridge
    const bindExtensions = () =>
      session.bindExtensions({
        uiContext: !this.policy.requireRestrictedPolicy || this.policy.uiEnabled ? bridge.ui : undefined,
        mode: 'rpc',
        commandContextActions: {
          waitForIdle: () => session.waitForIdle(),
          newSession: (options) => runtime.newSession(options),
          fork: async (entryId, forkOptions) => {
            const result = await runtime.fork(entryId, forkOptions)
            return { cancelled: result.cancelled }
          },
          navigateTree: async (targetId, options) => {
            const result = await session.navigateTree(targetId, {
              summarize: options?.summarize,
              customInstructions: options?.customInstructions,
              replaceInstructions: options?.replaceInstructions,
              label: options?.label,
            })
            if (!result.cancelled) this.synchronizeUltra(session)
            return { cancelled: result.cancelled }
          },
          switchSession: async (sessionPath, options) => {
            await assertDesktopSessionPath(this.paths.sessionsDirectory, sessionPath)
            return runtime.switchSession(sessionPath, options)
          },
          reload: async () => {
            await session.reload()
          },
        },
        onError: ({ extensionPath, event, error }) => {
          if (!current()) return
          const rejection = Object.values(memoryAdmissionErrors).find(
            (entry) => entry.path === extensionPath && entry.event === event && entry.code === error,
          )
          this.notify.error({
            generation: this.generation,
            message: `Pi 扩展异常：${extensionPath}\n事件：${event}\n${rejection?.reason ?? error}`,
            extension: rejection ?? { path: extensionPath, event },
          })
        },
      })
    const publishedEntries = new Set(session.sessionManager.getEntries().map((entry) => entry.id))
    const customEntries = new WeakMap<object, string>()
    let savedFile: string | undefined
    const publishSavedFile = () => {
      const sessionFile = session.sessionManager.getSessionFile()
      // SDK 在第一条真实消息落盘前就分配路径，也会在此期间追加内存条目。
      if (!sessionFile || (sessionFile !== savedFile && !existsSync(sessionFile))) return
      savedFile = sessionFile
      this.notify.event({ generation, event: { type: 'session_saved', sessionFile } })
    }
    const syncCommittedPlan = (entry: SessionEntry) => {
      if (readPlanCheckpoint(entry))
        void this.syncPlan()?.catch((cause: unknown) => this.report(`无法确认已提交的计划：${String(cause)}`))
    }
    const commitMessage = (entryId: string) => {
      if (!current() || publishedEntries.has(entryId)) return
      const manager = session.sessionManager
      const entry = manager.getEntry(entryId)
      // SDK 在 message_end 回调之后追加顶层工具结果。
      if (entry?.type === 'message') syncCommittedPlan(entry)
      if (entry?.type === 'message' && entry.message.role === 'user') {
        const requestId = this.promptRequests.get(entry.message)
        if (requestId) {
          manager.appendCustomEntry(promptRequestEntry, { entryId, requestId })
          this.promptRequests.delete(entry.message)
        }
        let mentions = this.pendingPluginMentions.get(entry.message)
        if (mentions) this.pendingPluginMentions.delete(entry.message)
        else if (this.nativeSteeringPluginMentions.length) {
          const content = entry.message.content
          const messageText =
            typeof content === 'string'
              ? content
              : Array.isArray(content)
                ? content
                    .filter((part) => part.type === 'text')
                    .map((part) => part.text)
                    .join('')
                : ''
          const index = this.nativeSteeringPluginMentions.findIndex((item) => item.text === messageText)
          if (index >= 0) mentions = this.nativeSteeringPluginMentions.splice(index, 1)[0]!.mentions
        }
        if (mentions?.length) manager.appendCustomEntry(piPluginMentionsEntryType, { entryId, mentions })
      }
      const message = projectStableMessageMetadata(
        manager.getEntries(),
        manager.buildSessionProjection(),
        manager.getLeafId(),
      ).find((item) => item.sourceEntry?.id === entryId)
      if (!message) return
      if (
        (entry?.type === 'message' && entry.message.role === 'user') ||
        (entry?.type === 'custom_message' &&
          [
            'pi-meme-collaboration-control',
            'pi-meme-goal-control',
            'pi-meme-recovery-control',
            'pi-meme-stopped-control',
          ].includes(entry.customType))
      ) {
        this.activeTurnOrigin =
          resolveBranchTurnOrigin(manager.getEntries(), manager.getLeafId()) ?? this.activeTurnOrigin
      } else if (message.role === 'assistant' && this.running) {
        this.runLastAssistant = message
      }
      publishedEntries.add(entryId)
      publishSavedFile()
      const committed: PiEvent = { type: 'message_end', message }
      const interval = this.runIntervals.at(-1)
      if (interval && interval.endedAt === undefined) {
        let userEntryId = message.role === 'user' ? entryId : readTaskProgress(message)?.userEntryId
        if (isTaskContinuation(message)) {
          const branch = manager.getBranch(entryId)
          userEntryId = branch.findLast((item) => item.type === 'message' && item.message.role === 'user')?.id
        }
        if (userEntryId && userEntryId !== interval.userEntryId) {
          interval.userEntryId = userEntryId
          committed.runIntervals = structuredClone(this.runIntervals)
        }
      }
      const source = eventUiSource(committed, this.policy.capabilityOwnership)
      this.handleEvent(
        source
          ? {
              ...committed,
              source,
              message: {
                ...message,
                source,
                ...(message.role === 'custom' && source.customType ? { customType: source.customType } : {}),
              },
            }
          : committed,
      )
    }
    this.unsubscribe = session.subscribe((event) => {
      if (!current()) return
      if (
        event.type === 'entry_appended' &&
        (event.entry.type === 'message' || event.entry.type === 'custom_message')
      ) {
        const entryId = event.entry.id
        queueMicrotask(() => commitMessage(entryId))
      }
      if (
        event.type === 'entry_appended' &&
        event.entry.type === 'custom' &&
        event.entry.customType === skillUsageEntry
      )
        this.notify.event({
          generation: this.generation,
          event: { type: 'skill_usage_update', usages: this.getSkillUsages(session) },
        })
      if (event.type === 'entry_appended') {
        // 嵌套保存可在外层脚本返回前确认，后续保存才能继续取得新修订。
        if (event.entry.type === 'custom') syncCommittedPlan(event.entry)
        queueMicrotask(() => {
          if (current()) publishSavedFile()
        })
      }
      if (event.type === 'entry_appended' && this.goalRun)
        void this.accountGoalUsage().catch((cause: unknown) => this.report(String(cause)))
      const desktopEvent = toDesktopEvent(event)
      if (desktopEvent?.type === 'auto_retry_start') {
        const manager = session.sessionManager
        const failure = manager
          .getBranch()
          .findLast((entry) => entry.type === 'message' && entry.message.role === 'assistant')
        if (
          failure?.type === 'message' &&
          failure.message.role === 'assistant' &&
          failure.message.stopReason === 'error'
        ) {
          const previousLeaf = manager.getLeafId()
          // Pi 在广播重试后同步省略失败消息。用原生编辑 ID 确认这次省略归属于自动重试。
          queueMicrotask(() => {
            if (!current()) return
            const branch = manager.getBranch()
            const boundary = branch.findIndex((entry) => entry.id === previousLeaf)
            if (boundary < 0) return
            const omission = branch
              .slice(boundary + 1)
              .find(
                (entry) => entry.type === 'context_edit' && entry.targetId === failure.id && entry.replacement === null,
              )
            if (!omission) return
            try {
              manager.appendCustomEntry(modelRetryHistoryEntry, { entryId: failure.id, omissionId: omission.id })
            } catch (cause) {
              this.report(String(cause))
            }
          })
        }
      }
      if (desktopEvent?.type === 'message_start' && desktopEvent.message.role === 'custom') {
        // sendMessage 的非运行路径先追加再广播；在开始边界捕获刚追加的原生条目。
        const leaf = session.sessionManager.getLeafEntry()
        if (
          leaf?.type === 'custom_message' &&
          !publishedEntries.has(leaf.id) &&
          leaf.customType === desktopEvent.message.customType &&
          leaf.content === desktopEvent.message.content &&
          leaf.details === desktopEvent.message.details
        )
          customEntries.set(desktopEvent.message, leaf.id)
      }
      if (
        desktopEvent?.type === 'message_end' &&
        ['user', 'assistant', 'toolResult', 'custom'].includes(desktopEvent.message.role)
      ) {
        const message = desktopEvent.message
        const before = new Set(session.sessionManager.getEntries().map((entry) => entry.id))
        const captured = customEntries.get(message)
        const source = eventUiSource(desktopEvent, this.policy.capabilityOwnership)
        queueMicrotask(() => {
          if (!current()) return
          if (source) persistMessageSource(session, desktopEvent, source)
          const entries = session.sessionManager.getEntries()
          const original = entries.find((entry) => entry.type === 'message' && entry.message === message)
          if (original) commitMessage(original.id)
          else if (captured) commitMessage(captured)
          else if (message.role === 'custom') {
            const appended = entries.filter(
              (entry) =>
                !before.has(entry.id) &&
                entry.type === 'custom_message' &&
                entry.customType === message.customType &&
                entry.content === message.content &&
                entry.details === message.details,
            )
            if (appended.length === 1) commitMessage(appended[0]!.id)
            else this.report('消息已保存但原生来源无法唯一确认，请刷新会话快照')
          }
        })
        return
      }
      if (event.type === 'queue_update') {
        for (const key of ['steering', 'followUp'] as const) {
          const source = this.nativeQueue[key].slice()
          this.nativeQueue[key] = event[key].map((text) => {
            const index = source.findIndex(
              (input) => input.text === text || this.preparedQueueText.get(input.id) === text,
            )
            if (index < 0 && source.length) return source.shift()!
            return index < 0 ? { id: randomUUID(), text, mode: 'default' } : source.splice(index, 1)[0]!
          })
        }
        this.emitQueue()
      } else if (desktopEvent) {
        const turnOrigin =
          'message' in desktopEvent &&
          (desktopEvent.message.role === 'assistant' || desktopEvent.message.role === 'toolResult')
            ? (resolveBranchTurnOrigin(session.sessionManager.getEntries(), session.sessionManager.getLeafId()) ??
              this.activeTurnOrigin)
            : undefined
        const source = eventUiSource(desktopEvent, this.policy.capabilityOwnership)
        if (source || turnOrigin) {
          if (source) {
            queueMicrotask(() => {
              if (current()) persistMessageSource(session, desktopEvent, source)
            })
          }
          this.handleEvent({
            ...desktopEvent,
            ...(source ? { source } : {}),
            ...('message' in desktopEvent
              ? {
                  message: {
                    ...desktopEvent.message,
                    ...(source ? { source } : {}),
                    ...(turnOrigin ? { turnOrigin } : {}),
                    ...(source && desktopEvent.message.role === 'custom' && source.customType
                      ? { customType: source.customType }
                      : {}),
                  },
                }
              : {}),
          } as PiEvent)
        } else this.handleEvent(desktopEvent)
      }
    })
    await bindExtensions()
    if (!current()) return
    this.synchronizeUltra(session)
    if (!session.getActiveToolNames().includes('codemode')) {
      if (!session.getAllTools().some((tool) => tool.name === 'codemode')) throw new Error('codemode 内置扩展未加载')
      session.setActiveToolsByName([...new Set([...session.getActiveToolNames(), 'codemode'])])
    }
  }

  private accountGoalUsage() {
    const run = this.goalRun
    if (!run || !this.runtime) return this.goalAccounting
    let belongs = false
    for (const entry of this.session.sessionManager.getEntries()) {
      if (entry.type === 'custom' && entry.customType === goalRunEntry) {
        const data = entry.data as Partial<GoalRun> | undefined
        belongs = data?.goalId === run.goalId && data?.cycleId === run.cycleId
      }
      if (!belongs) continue
      if (entry.type === 'message' && entry.message.role === 'user') this.goalInputEntryId ??= entry.id
      const usage = goalEntryUsage(entry)
      if (isGoalUsageEntry(entry) && !this.goalAccounted.has(entry.id)) {
        this.goalAccounted.add(entry.id)
        const inputEntryId = this.goalInputEntryId
        this.goalAccounting = this.goalAccounting.then(() =>
          this.policy.onGoalUsage?.(run, entry.id, usage, inputEntryId),
        )
      }
    }
    return this.goalAccounting
  }

  private handleEvent(event: PiEvent, forceSettled = false, accounted = false) {
    if (event.type === 'agent_settled' && this.goalRun && !accounted) {
      const generation = this.generation
      const revision = this.promptRevision
      void this.accountGoalUsage()
        .catch((cause: unknown) => this.report(String(cause)))
        .finally(() => {
          if (generation === this.generation && revision === this.promptRevision)
            this.handleEvent(event, forceSettled, true)
        })
      return
    }
    const emittedAt = event.emittedAt ?? Date.now()
    event = { ...event, emittedAt }
    if (
      event.type === 'tool_execution_start' ||
      event.type === 'tool_execution_update' ||
      event.type === 'tool_execution_end'
    ) {
      const startedAt =
        event.startedAt ??
        this.toolStarts.get(event.toolCallId) ??
        (event.type === 'tool_execution_start' ? emittedAt : undefined)
      if (startedAt !== undefined) {
        event = { ...event, startedAt }
        if (event.type !== 'tool_execution_end') this.toolStarts.set(event.toolCallId, startedAt)
      }
      if (event.type === 'tool_execution_end') this.toolStarts.delete(event.toolCallId)
    }
    if (event.type === 'auto_retry_start' || event.type === 'summarization_retry_scheduled') {
      this.retry = {
        kind: event.type === 'auto_retry_start' ? 'model' : 'summary',
        attempt: event.attempt,
        maxAttempts: event.maxAttempts,
        delayMs: event.delayMs,
        errorMessage: event.errorMessage,
      }
      this.running = true
      this.activityRevision += 1
    }
    if (
      (event.type === 'auto_retry_end' && this.retry?.kind === 'model') ||
      (event.type === 'summarization_retry_finished' && this.retry?.kind === 'summary')
    ) {
      this.retry = undefined
      this.activityRevision += 1
    }
    if (event.type === 'compaction_end') {
      this.compactionError = event.aborted ? undefined : event.errorMessage
      if (this.retry?.kind === 'summary') this.retry = undefined
    }
    if (event.type === 'message_end' && event.message.role === 'assistant')
      event = { ...event, message: { ...event.message, completedAt: Date.now() } }
    if (event.type === 'agent_start' || event.type === 'compaction_start') {
      if (event.type === 'agent_start') {
        if (!this.runAbortController || this.runAbortController.signal.aborted) this.beginRunAbortController()
        this.runLastAssistant = undefined
        if (this.activeTurnOrigin?.kind === 'swarm_continuation') {
          this.hintController?.abort()
          this.hintController = undefined
        } else {
          this.cancelComposerHint()
        }
        this.toolStarts.clear()
      }
      this.compactionError = undefined
      this.pendingSend = false
      this.activityRevision += 1
      this.running = true
      const interval = this.runIntervals.at(-1)
      if (event.type === 'agent_start' && (!interval || interval.endedAt !== undefined))
        this.runIntervals.push({ startedAt: Date.now(), userEntryId: null })
      if (event.type === 'agent_start') event = { ...event, runIntervals: structuredClone(this.runIntervals) }
    }
    if (event.type === 'agent_settled') {
      const aborted = Boolean(event.aborted)
      this.swarmRecoveryContext = undefined
      this.retry = undefined
      this.pendingSend = false
      if (!this.running && !forceSettled) return
      this.cancelRunAbortController()
      this.running = false
      this.toolStarts.clear()
      // 正常结束且没有待处理输入时，清除停止任务留下的空队列暂停标记。
      if (
        !aborted &&
        !this.paused &&
        this.queuePaused &&
        !this.delivering &&
        !this.handingOff &&
        !this.ownQueue.steering.length &&
        !this.ownQueue.followUp.length &&
        !this.nativeQueue.steering.length &&
        !this.nativeQueue.followUp.length
      ) {
        this.queuePaused = false
        this.emitPause()
      }
      const interval = this.runIntervals.at(-1)
      if (interval && interval.endedAt === undefined) interval.endedAt = Date.now()
      const pause = this.pauseIntervals.at(-1)
      if (pause && pause.endedAt === undefined) {
        pause.endedAt = interval?.endedAt ?? Date.now()
        this.emitPause()
      }
      const branchOrigin = this.runtime
        ? resolveBranchTurnOrigin(
            this.runtime.session.sessionManager.getEntries(),
            this.runtime.session.sessionManager.getLeafId(),
          )
        : undefined
      const turnOrigin = branchOrigin ?? this.activeTurnOrigin
      let lastAssistant: PiMessage | undefined
      if (turnOrigin?.kind === 'swarm_continuation' && this.runtime) {
        const manager = this.runtime.session.sessionManager
        const projected = projectStableMessageMetadata(
          manager.getEntries(),
          manager.buildSessionProjection(),
          manager.getLeafId(),
        )
        lastAssistant = projected.findLast(
          (item) =>
            item.role === 'assistant' &&
            item.turnOrigin?.kind === 'swarm_continuation' &&
            (!turnOrigin.triggerEntryId || item.turnOrigin.triggerEntryId === turnOrigin.triggerEntryId),
        )
      }
      lastAssistant ??= this.runLastAssistant
      const silent = Boolean(
        !aborted &&
        turnOrigin?.kind === 'swarm_continuation' &&
        (!lastAssistant || isInternalSwarmContinuationReply(lastAssistant)),
      )
      this.activeTurnOrigin = undefined
      this.runLastAssistant = undefined
      const candidate = this.findRecovery()
      if (!aborted && candidate && this.activeMode)
        this.session.sessionManager.appendCustomEntry(recoveryEntryType, {
          entryId: candidate.entryId,
          mode: this.activeMode,
        })
      event = {
        ...event,
        runIntervals: structuredClone(this.runIntervals),
        recovery: aborted ? undefined : this.recoveryState(),
        ...(turnOrigin ? { turnOrigin } : {}),
        ...(silent ? { silent: true } : {}),
      }
      this.activityRevision += 1
      this.activeMode = undefined
      if (aborted) this.clearComposerHint()
      if (!this.queueCancelled)
        queueMicrotask(() => {
          void this.advanceQueue()
            .catch((cause: unknown) => this.report(String(cause)))
            .finally(() => {
              if (!forceSettled && !aborted && !silent && !this.goalRun) void this.refreshComposerHint()
            })
        })
    }
    if (
      event.type === 'message_end' &&
      event.message.role === 'custom' &&
      event.message.customType === 'pi-meme-collaboration'
    ) {
      const id = (event.message.details as { messageId?: string } | undefined)?.messageId
      if (id) this.pendingDeliveries.delete(id)
    }
    if (
      event.type === 'message_end' &&
      event.message.role === 'toolResult' &&
      event.message.toolName === 'wait_agent'
    ) {
      const messages = (event.message.details as { messages?: AgentMailboxMessage[] } | undefined)?.messages ?? []
      for (const message of messages) this.visibleCollaborationMessages.add(message.id)
    }
    this.generationMetrics.handle(event)
    this.notify.event({
      generation: this.generation,
      event: { ...event, generationMetrics: this.generationMetrics.snapshot(), hostSubmission: this.hostSubmission },
    })
  }

  private teardownRuntime() {
    this.cancelRunAbortController()
    this.toolStarts.clear()
    this.swarmRecoveryContext = undefined
    this.activeTurnOrigin = undefined
    this.runLastAssistant = undefined
    this.viewProjection = undefined
    this.retry = undefined
    this.compactionError = undefined
    this.pendingDeliveries.clear()
    this.unsubscribe?.()
    this.unsubscribe = null
    this.bridge?.clear()
    this.bridge = null
    const runtime = this.runtime
    this.runtime = null
    const sandbox = this.sandbox
    this.sandbox = null
    void this.discardAccessTemporary()
    if (runtime || sandbox) {
      this.stopping = Promise.all([this.stopping, runtime?.dispose().catch(() => {}), sandbox?.stopAll()]).then(
        () => {},
      )
    }
  }

  private async discardAccessTemporary() {
    const temporary = this.accessTemporary
    this.accessTemporary = null
    if (temporary) await rm(temporary, { recursive: true, force: true }).catch(() => {})
  }

  stop(preserveTiming = false) {
    this.cancelComposerHint()
    this.cancelPause(!preserveTiming)
    if (!preserveTiming) {
      const interval = this.runIntervals.at(-1)
      if (interval && interval.endedAt === undefined) interval.endedAt = Date.now()
      this.emitPause()
    }
    this.queueCancelled = true
    this.admission?.abort()
    this.cancelRunAbortController()
    this.generation += 1
    this.status = 'disconnected'
    this.running = false
    this.pendingSend = false
    this.modelFallback = undefined
    this.teardownRuntime()
  }

  async stopAndWait() {
    this.stop()
    await this.stopping
  }

  private async call<T>(operation: () => Promise<T> | T): Promise<T> {
    const generation = this.generation
    await this.ready
    if (generation !== this.generation || this.status !== 'ready') throw new Error('Pi 尚未连接')
    let result: T
    try {
      result = await operation()
    } catch (cause) {
      throw new Error(`Pi 操作失败：${String(cause)}`)
    }
    if (generation !== this.generation) throw new Error('Pi 连接已更换，请重新读取状态')
    return result
  }

  getState(): SessionState {
    const session = this.session
    return {
      model: configuredModel(session.model),
      thinkingLevel: this.sessionThinkingLevel(session),
      isStreaming: session.isStreaming,
      isCompacting: session.isCompacting,
      steeringMode: session.steeringMode,
      followUpMode: session.followUpMode,
      sessionFile: session.sessionFile,
      sessionId: session.sessionId,
      sessionName: session.sessionName,
      autoCompactionEnabled: session.autoCompactionEnabled,
      messageCount: session.messages.length,
      pendingMessageCount: session.pendingMessageCount,
    }
  }

  getEntries(): Promise<{ entries: SessionEntry[]; leafId: string | null }> {
    return this.call(() => {
      const manager = this.session.sessionManager
      return { entries: manager.getEntries(), leafId: manager.getLeafId() }
    })
  }

  getPlanCheckpoints(): Promise<PlanCheckpoint[]> {
    return this.call(() => {
      const manager = this.session.sessionManager
      return projectBranchPlans(manager.getEntries(), manager.getLeafId())
    })
  }

  private syncPlan(force = false) {
    return this.policy.syncPlan?.(force)
  }

  getActiveSession() {
    return { sessionFile: this.runtime?.session.sessionFile ?? this.sessionFile, sessionId: this.sessionId }
  }

  async snapshot(window?: SessionWindow): Promise<Snapshot> {
    const revision = this.activityRevision
    const generation = this.generation
    const [state, entries, models, thinkingLevels] = await this.call(() =>
      Promise.all([
        Promise.resolve(this.getState()),
        Promise.resolve({
          entries: this.frozenView?.entries ?? this.session.sessionManager.getEntries(),
          leafId: this.frozenView ? this.frozenView.leafId : this.session.sessionManager.getLeafId(),
        }),
        this.cachedModels
          ? Promise.resolve(this.cachedModels)
          : this.getAvailableModels().then((models) => {
              if (generation === this.generation) this.cachedModels = models
              return models
            }),
        Promise.resolve(this.session.getAvailableThinkingLevels()).catch(() => undefined),
      ]),
    )
    if (generation !== this.generation) throw new Error('Pi 连接已更换')
    this.sessionFile = state.sessionFile
    this.sessionId = state.sessionId
    // agent_settled 还需等待用量回执，不能用底层流的瞬时空闲清掉运行状态。
    if (revision === this.activityRevision)
      this.running =
        this.running || this.pendingSend || state.isStreaming || Boolean(state.isCompacting) || Boolean(this.retry)
    let cached = this.viewProjection
    if (
      !cached ||
      cached.first !== entries.entries[0] ||
      cached.last !== entries.entries.at(-1) ||
      cached.length !== entries.entries.length ||
      cached.leafId !== entries.leafId ||
      cached.generation !== generation ||
      cached.origin !== this.conversationOrigin
    ) {
      const own = this.conversationOrigin
        ? projectAgentConversation(entries.entries, entries.leafId, this.conversationOrigin)
        : undefined
      const messages = own?.messages ?? (await projectStableMessages(entries.entries, entries.leafId))
      cached = {
        first: entries.entries[0],
        last: entries.entries.at(-1),
        length: entries.entries.length,
        leafId: entries.leafId,
        generation,
        origin: this.conversationOrigin,
        value: {
          messages,
          sessionEntries: own?.sessionEntries ?? {
            entries: projectBranchEntries(entries.entries, entries.leafId),
            leafId: entries.leafId,
          },
          branchAttachments: projectBranchAttachments(entries.entries, entries.leafId),
          planCheckpoints: projectBranchPlans(entries.entries, entries.leafId),
          stats: this.currentSessionStats(),
        },
      }
      this.viewProjection = cached
    }
    const projected = cached.value.messages
    if (generation !== this.generation) throw new Error('Pi 连接已更换')
    const streaming = this.frozenView ? undefined : this.session.state.streamingMessage
    const streamingOrigin =
      streaming?.role === 'assistant'
        ? (resolveBranchTurnOrigin(entries.entries, entries.leafId) ?? this.activeTurnOrigin)
        : undefined
    const uncommitted =
      streaming?.role === 'assistant' &&
      !entries.entries.some((entry) => entry.type === 'message' && entry.message === streaming)
        ? ({ ...streaming, ...(streamingOrigin ? { turnOrigin: streamingOrigin } : {}) } as PiMessage)
        : undefined
    return projectSessionDetails(
      projectSessionWindow(
        {
          connection: this.connection(),
          state: this.toState({
            ...state,
            isStreaming: this.running && !this.pendingSend,
            isCompacting: this.running && state.isCompacting,
          }),
          totalMessages: projected.length + (uncommitted ? 1 : 0),
          historyRevision: `${generation}:${entries.entries.length}:${entries.leafId ?? ''}`,
          historyDetails: 'complete',
          models,
          thinkingLevels,
          ...cached.value,
          messages: uncommitted ? [...projected, uncommitted] : projected,
          planCheckpoints: cached.value.planCheckpoints,
        },
        window,
      ),
      window,
    )
  }

  private toState(state: SessionState): PiState {
    return {
      model: this.modelSelectionRequired ? this.modelFallback?.previous : toModel(state.model),
      modelSelectionRequired: this.modelSelectionRequired,
      modelFallback: this.modelFallback,
      modelServiceTiers: branchServiceTiers(this.session.sessionManager.getBranch()),
      thinkingLevel: state.thinkingLevel,
      isStreaming: state.isStreaming,
      isCompacting: state.isCompacting,
      sessionName: state.sessionName,
      steeringMode: state.steeringMode,
      followUpMode: state.followUpMode,
      pendingMessageCount: state.pendingMessageCount + this.ownQueue.steering.length + this.ownQueue.followUp.length,
      isPaused: this.paused,
      queuePaused: this.queuePaused,
      stopped: this.stopped,
      pauseRevision: this.pauseRevision,
      pauseIntervals: structuredClone(this.pauseIntervals),
      runIntervals: structuredClone(this.runIntervals),
      generationMetrics: this.generationMetrics.snapshot(),
      retry: this.retry ? { ...this.retry } : undefined,
      recovery: this.recoveryState(),
      compactionError: this.compactionError,
      mode: this.mode,
      activeMode: this.activeMode,
      skillUsages: this.getSkillUsages(),
      composerHint: this.composerHint,
    }
  }

  private findRecovery() {
    if (!this.runtime) return undefined
    const manager = this.session.sessionManager
    return findSessionRecovery(manager.getEntries(), manager.getLeafId())
  }

  private recoveryState(): PiState['recovery'] {
    if (this.running || this.changing || this.paused || this.queuePaused || this.retry) return undefined
    const recovery = this.findRecovery()
    return recovery ? { entryId: recovery.entryId, mode: recovery.mode } : undefined
  }

  async recover(failureEntryId: string, hostSubmission?: number) {
    if (this.paused || this.queuePaused) throw new Error('会话已暂停，请先继续当前任务')
    if (this.running || this.changing || this.pendingSend) throw new Error('Pi 正在运行或切换，请等待完成后恢复')
    const recovery = this.findRecovery()
    if (!recovery || recovery.entryId !== failureEntryId) throw new Error('恢复入口已失效，请刷新当前会话')
    if (!this.session.isIdle) throw new Error('Pi 正在运行，请等待完成后恢复')
    return this.prompt(
      recoveryMessage,
      undefined,
      [],
      { mode: recovery.mode },
      'recovery',
      true,
      undefined,
      failureEntryId,
      hostSubmission,
    )
  }

  private prepareRecovery(failureEntryId: string) {
    const recovery = this.findRecovery()
    if (!recovery || recovery.entryId !== failureEntryId) throw new Error('恢复入口已失效，请刷新当前会话')
    const session = this.session
    const manager = session.sessionManager
    const failureIds = new Set(recovery.failures.map((entry) => entry.id))
    const originals = manager.buildSessionProjection().entries.flatMap(({ sourceEntry, messages }) => {
      const message = messages.find((entry) => entry.role === 'assistant')
      return failureIds.has(sourceEntry.id) && message?.role === 'assistant'
        ? [{ entryId: sourceEntry.id, content: message.content }]
        : []
    })
    const omitted: typeof originals = []
    const restore = () => {
      for (const entry of omitted) manager.appendContextEdit(entry.entryId, { content: entry.content })
      session.refreshContext()
    }
    try {
      for (const entry of originals) {
        manager.appendContextEdit(entry.entryId, null)
        omitted.push(entry)
      }
      session.refreshContext()
    } catch (cause) {
      restore()
      throw cause
    }
    return {
      started: () => {
        try {
          manager.appendCustomEntry(modelRetryHistoryEntry, {
            clearedEntryIds: recovery.failures.map((entry) => entry.id),
          })
        } catch (cause) {
          this.report(String(cause))
        }
        this.notify.event({
          generation: this.generation,
          event: {
            type: 'recovery_start',
            removedMessageTimestamps: recovery.failures.map((entry) => entry.message.timestamp),
          },
        })
      },
      restore,
    }
  }

  private getSkillUsages(session = this.session) {
    return branchSkillUsages(session.sessionManager.getBranch(), this.conversationOrigin?.inheritedEntryIds)
  }

  private async getAvailableModels(): Promise<PiModel[]> {
    return this.call(() => this.session.modelRuntime.getAvailableSnapshot().map(projectModel))
  }

  async assertResourceIdle() {
    if (this.changing || this.draining || this.handingOff || this.pendingSend || this.pendingDeliveries.size)
      throw new Error('会话仍在准备排队输入或交付消息，请等待完成')
    await this.assertIdle()
  }

  async assertIdle(allowDisconnected = false) {
    if (this.running) throw new Error('Pi 正在运行，请先停止当前任务')
    if (!allowDisconnected || this.status === 'ready') {
      const state = this.getState()
      if (!this.session.isIdle || state.isStreaming || state.isCompacting || state.pendingMessageCount)
        throw new Error('Pi 正在运行，请先停止当前任务')
    }
  }

  async idle<T>(action: () => Promise<T>, allowDisconnected = false): Promise<T> {
    if (this.changing || this.running) throw new Error('Pi 正在运行或切换，请等待完成后重试')
    this.changing = true
    try {
      await this.assertIdle(allowDisconnected)
      return await action()
    } finally {
      this.changing = false
    }
  }

  async prompt(
    message: string,
    images?: PiImage[],
    skills: SkillReference[] = [],
    options?: MessageOptions,
    continuation: boolean | 'goal' | 'recovery' | 'stopped' = false,
    preserveMode = false,
    expectedGoal?: GoalControl,
    failureEntryId?: string,
    hostSubmission?: number,
    collaborationMeta?: CollaborationContinuationMeta,
  ) {
    if (options?.visualization) {
      validateVisualizationContext(options.visualization)
      if (!this.policy.readVisualization) throw new Error('当前运行时不支持可视化上下文')
      const document = await this.policy.readVisualization(options.visualization.reference)
      validateVisualizationState(options.visualization.state, document)
    }
    const stoppedBeforePrompt = this.stopped
    const normalized = options?.plan
      ? { text: message, mode: options.mode ?? this.mode, commandOnly: false }
      : normalizePlanMessage(message, options?.mode ?? this.mode)
    if (!normalized.commandOnly && (this.changing || this.running))
      throw new Error('Pi 正在运行或切换，请等待完成后重试')
    if (normalized.commandOnly) {
      await this.setSessionMode(normalized.mode)
      return
    }
    const hadPlanPrefix = !options?.plan && Boolean(findLeadingPlanCommandToken(message))
    message = hadPlanPrefix ? `/plan ${normalized.text}` : normalized.text
    this.queueCancelled = false
    const command = options?.plan ? undefined : builtinCommand(message)
    if (command && (images?.length || skills.length)) throw new Error('内置命令不能附带图片或技能，请移除后重试')
    if (command && this.session.messages.length === 0) throw new Error(freshSessionCommandError(command.name))
    if (command?.name === 'name' && !command.args) throw new Error('请输入会话名称：/name <会话名称>')
    if (this.modelSelectionRequired && !options?.model && command?.name !== 'name')
      throw new Error('当前模型已不可用，请先重新选择模型')
    if (this.changing || this.running) throw new Error('Pi 正在运行或切换，请等待完成后重试')
    this.assertPluginAvailability()
    this.hostSubmission = hostSubmission
    const revision = ++this.promptRevision
    this.changing = true
    if (!continuation) {
      this.collaborationRevision += 1
      this.visibleCollaborationMessages.clear()
    }
    this.preparationMode = normalized.mode
    if (options?.interactionMode !== undefined) this.interactionMode = options.interactionMode
    else if (!continuation) this.interactionMode = 'interactive'
    this.admission = new AbortController()
    this.beginRunAbortController()
    let recovery: ReturnType<SdkSession['prepareRecovery']> | undefined
    let swarmRecoveryContext: string | undefined
    let planDocument: PlanDocument | undefined
    try {
      if (!continuation) this.planReference = undefined
      if (options?.plan) {
        if (continuation || !this.policy.resolvePlan) throw new Error('当前入口不支持计划操作')
        const { intent, reference } = options.plan
        if (normalized.mode !== (intent === 'execute' ? 'default' : 'plan')) throw new Error('计划操作模式不匹配')
        const document = await this.policy.resolvePlan(reference, this.admission.signal)
        planDocument = document
        const instruction = intent === 'execute' ? '请实施此计划。' : '请根据以下要求调整当前计划并保存。'
        const body = message.trim()
        message = [instruction, body !== instruction ? body : '', `引用计划「${document.title}」`]
          .filter(Boolean)
          .join('\n\n')
        if (intent === 'revise') this.planReference = reference
      }
      if (!preserveMode && !continuation) {
        this.mode = normalized.mode
        this.syncPlanMode?.(normalized.mode)
      }
      const generation = this.generation
      const state = this.getState()
      this.assertPluginAvailability()
      if (state.isStreaming || state.isCompacting) {
        this.running = true
        throw new Error('Pi 正在运行，请先停止当前任务')
      }
      this.validateMcpMessage(message)
      message = await this.prepareSkills(message, skills)
      this.running = true
      this.pendingSend = true
      this.stopped = false
      if (stoppedBeforePrompt)
        this.notify.event({ generation: this.generation, event: { type: 'stop_update', stopped: false } })
      this.activeMode = normalized.mode
      if (!command) {
        if (options?.serviceTier !== undefined && options.serviceTier !== 'inherit') this.queueConfiguration(options)
        const selectedModel = options?.model ?? this.getState().model
        const admission = await this.policy.onAdmission?.(
          message,
          normalized.mode,
          Boolean(continuation) && continuation !== 'stopped',
          this.admission.signal,
          typeof continuation === 'string' ? continuation : continuation ? 'collaboration' : 'user',
          expectedGoal,
          options?.sourceClientId,
          selectedModel ? { provider: selectedModel.provider, id: selectedModel.id } : undefined,
        )
        swarmRecoveryContext = admission?.swarmRecoveryContext
        this.swarmActive = Boolean(admission?.swarmActive || swarmRecoveryContext)
        this.browserCapability = admission?.browserCapability ?? 'none'
        if (generation !== this.generation || this.queueCancelled) throw new Error('消息发送已取消')
        if (options?.model || options?.thinkingLevel !== undefined) {
          const model = options.model
          if (model) {
            const selected = this.session.modelRuntime
              .getAvailableSnapshot()
              .find((entry) => entry.provider === model.provider && entry.id === model.id)
            if (!selected) throw new Error('模型已不可用，请重新选择模型')
            await this.session.setModel(selected)
            this.modelFallback = undefined
          }
          if (options.thinkingLevel !== undefined) this.applySessionThinkingLevel(options.thinkingLevel)
          else this.synchronizeUltra(this.session)
        }
        if (failureEntryId !== undefined) recovery = this.prepareRecovery(failureEntryId)
        const model = toModel(this.session.model)
        if (model && this.delegatedTask === undefined) {
          const manager = this.session.sessionManager
          const saved = modelServiceTier(model, branchServiceTiers(manager.getBranch()))
          const tier = options?.serviceTier ?? saved
          validateServiceTier(model, tier)
          if (tier !== saved) {
            const modelServiceTiers = appendServiceTier(manager, model, tier)
            this.notify.event({ generation, event: { type: 'service_tier_update', modelServiceTiers } })
          }
          this.turnServiceTier = model.supportsFastMode ? { provider: model.provider, id: model.id, tier } : undefined
        } else this.turnServiceTier = undefined
        this.goalRun = admission?.goalRun
        this.goalInputEntryId = undefined
        this.goalAccounted.clear()
        this.goalAccounting = Promise.resolve()
        // 原生 entry ID 在分支复制时保持稳定，用于恢复核对和去重。
        const lastGoal = this.session.sessionManager
          .getEntries()
          .findLast((entry) => entry.type === 'custom' && entry.customType === goalRunEntry)
        if (this.goalRun || (lastGoal?.type === 'custom' && (lastGoal.data as Partial<GoalRun> | undefined)?.goalId))
          this.session.sessionManager.appendCustomEntry(goalRunEntry, this.goalRun ?? { goalId: null })
        if (this.goalRun) this.clearComposerHint()
      }
      if (generation !== this.generation || this.queueCancelled) throw new Error('消息发送已取消')
      if (normalized.mode === 'plan' && !options?.plan) {
        const manager = this.session.sessionManager
        const checkpoint = projectBranchPlans(manager.getEntries(), manager.getLeafId()).at(-1)
        if (checkpoint) {
          planDocument = checkpoint.document
          if (this.policy.syncPlan) planDocument = (await this.syncPlan())?.document
          if (planDocument) this.planReference = { id: planDocument.id, revision: planDocument.revision }
        }
      }
      if (options?.visualization) {
        this.session.sessionManager.appendCustomMessageEntry(
          'pi-meme-visualization-context',
          `当前可视化引用与预览状态：${JSON.stringify(options.visualization)}。使用 read_visualization 读取此版本后调整。`,
          false,
          structuredClone(options.visualization),
        )
      }
      if (planDocument) {
        this.session.sessionManager.appendCustomMessageEntry(
          'pi-meme-plan-context',
          planContextMessage(planDocument),
          false,
          { id: planDocument.id, revision: planDocument.revision },
        )
        this.session.refreshContext()
      }
      this.activityRevision += 1
    } catch (cause) {
      try {
        recovery?.restore()
      } finally {
        this.running = false
        this.pendingSend = false
        if (stoppedBeforePrompt) {
          this.stopped = true
          this.notify.event({ generation: this.generation, event: { type: 'stop_update', stopped: true } })
        }
        this.activeMode = undefined
        this.activityRevision += 1
      }
      throw cause
    } finally {
      this.admission = undefined
      this.preparationMode = undefined
      this.changing = false
    }
    const dispatchActivity = this.activityRevision
    const receipt: (PromptReceipt & { requestId: string }) | undefined =
      options?.promptRequestId && !continuation && !command && !options.plan
        ? { requestId: options.promptRequestId, entryId: null }
        : undefined
    const pluginMentions = !continuation && !command ? options?.pluginMentions : undefined
    try {
      let handled = false
      if (command?.name === 'compact') {
        try {
          await this.call(() => this.session.compact(command.args))
        } catch (cause) {
          const text = String(cause)
          if (text.includes('Nothing to compact') || text.includes('session too small'))
            throw new Error('当前对话太短，还不需要压缩')
          if (text.includes('Already compacted')) throw new Error('刚刚压缩过，没有新内容需要再压缩')
          throw cause
        }
      } else if (command?.name === 'name') await this.call(() => this.session.setSessionName(command.args!))
      else
        handled =
          (await this.sendPrompt(
            message,
            images,
            continuation,
            recovery?.started,
            receipt,
            swarmRecoveryContext,
            pluginMentions,
            collaborationMeta,
          )) === 'handled'
      recovery = undefined
      if (revision === this.promptRevision) {
        const state = this.getState()
        if (!state.isStreaming && !state.isCompacting && (this.running || command || handled))
          this.handleEvent({ type: 'agent_settled' }, Boolean(command || handled))
      }
      if (receipt) return { entryId: receipt.entryId }
    } catch (cause) {
      if (revision !== this.promptRevision) throw cause
      const failedBeforeStart = !command && this.activityRevision === dispatchActivity && this.runtime?.session.isIdle
      if (recovery) this.changing = true
      try {
        recovery?.restore()
      } finally {
        if (recovery || failedBeforeStart) {
          this.cancelRunAbortController()
          this.running = false
          this.activeMode = undefined
          this.activeTurnOrigin = undefined
          this.runLastAssistant = undefined
          this.changing = false
          this.activityRevision += 1
          if (stoppedBeforePrompt) {
            this.stopped = true
            this.notify.event({ generation: this.generation, event: { type: 'stop_update', stopped: true } })
          }
        }
        this.pendingSend = false
      }
      if (command) this.handleEvent({ type: 'agent_settled' }, true)
      void this.snapshot().catch(() => {})
      throw cause
    }
  }

  /** 预检完成即返回，整轮运行通过事件推送，与 RPC 模式一致。 */
  continueGoalTask(
    message: string,
    expected: GoalControl,
    configuration?: import('@pi-meme/contracts/plan').MessageConfiguration,
    hostSubmission?: number,
  ) {
    return this.prompt(
      message,
      undefined,
      [],
      { mode: 'default', ...configuration },
      'goal',
      true,
      expected,
      undefined,
      hostSubmission,
    )
  }

  continueCollaborationTask(message: string, mode: TaskMode, meta?: CollaborationContinuationMeta) {
    return this.prompt(message, undefined, [], { mode }, true, false, undefined, undefined, undefined, meta)
  }

  private async sendPrompt(
    message: string,
    images?: PiImage[],
    continuation: boolean | 'goal' | 'recovery' | 'stopped' = false,
    onStarted?: () => void,
    receipt?: PromptReceipt & { requestId: string },
    swarmRecoveryContext?: string,
    pluginMentions?: readonly PiPluginMention[],
    collaborationMeta?: CollaborationContinuationMeta,
  ) {
    const generation = this.generation
    await this.ready
    await this.waitForResume()
    if (generation !== this.generation || this.status !== 'ready' || this.queueCancelled)
      throw new Error('Pi 尚未连接或消息发送已取消')
    const session = this.session
    if (continuation) {
      const normalizedMeta =
        continuation === true ? normalizeCollaborationContinuationMeta(collaborationMeta) : undefined
      const customType =
        continuation === 'goal'
          ? 'pi-meme-goal-control'
          : continuation === 'recovery'
            ? 'pi-meme-recovery-control'
            : continuation === 'stopped'
              ? 'pi-meme-stopped-control'
              : 'pi-meme-collaboration-control'
      this.activeTurnOrigin =
        continuation === 'goal'
          ? { kind: 'goal_continuation', triggerCustomType: customType }
          : continuation === 'recovery' || continuation === 'stopped'
            ? { kind: 'recovery', triggerCustomType: customType }
            : { kind: 'swarm_continuation', triggerCustomType: customType, ...(normalizedMeta ?? {}) }
      return new Promise<'started'>((resolve, reject) => {
        let started = false
        const unsubscribe = session.subscribe((event) => {
          if (event.type !== 'agent_start') return
          started = true
          unsubscribe()
          if (swarmRecoveryContext && this.delegatedTask === undefined && this.runtime?.session === session)
            this.swarmRecoveryContext = { session, text: swarmRecoveryContext }
          onStarted?.()
          resolve('started')
        })
        void session
          .sendCustomMessage(
            {
              customType,
              content: message,
              display: false,
              details: {
                kind: 'continuation',
                ...(this.goalRun ? { goalId: this.goalRun.goalId, cycleId: this.goalRun.cycleId } : {}),
                ...(normalizedMeta ?? {}),
              },
            },
            { triggerTurn: true },
          )
          .catch((cause: unknown) => {
            unsubscribe()
            if (!started) reject(new Error(`Pi 操作失败：${String(cause)}`))
          })
      })
    }
    this.activeTurnOrigin = { kind: 'user' }
    return new Promise<'handled' | 'queued' | 'started'>((resolve, reject) => {
      let started = false
      let dispatched = false
      const waitReceipt = Boolean(receipt)
      const trackMentions = Boolean(pluginMentions?.length)
      const unsubscribe =
        waitReceipt || trackMentions
          ? session.subscribe((event) => {
              // 发送前扩展也能触发独立消息。只认本次预检真正启动后的首条用户输入。
              if ((receipt || (!waitReceipt && trackMentions)) && !dispatched) return
              if (event.type === 'agent_settled') {
                unsubscribe?.()
                if (!started && waitReceipt) reject(new Error('本次发送未生成用户消息'))
                return
              }
              if (event.type !== 'message_end' || event.message.role !== 'user') return
              if (pluginMentions?.length) this.pendingPluginMentions.set(event.message, pluginMentions)
              if (!waitReceipt) {
                dispatched = false
                unsubscribe?.()
                return
              }
              if (receipt) {
                dispatched = false
                this.promptRequests.set(event.message, receipt.requestId)
              }
              // SDK 在公开 message_end 之后同步追加节点，回执和实时投影共同使用该原生 ID。
              queueMicrotask(() => {
                const entry = session.sessionManager
                  .getBranch()
                  .findLast((entry) => entry.type === 'message' && entry.message === event.message)
                if (!entry) {
                  if (receipt) {
                    unsubscribe?.()
                    reject(new Error('发送的用户消息未保存'))
                  }
                  return
                }
                if (receipt) receipt.entryId = entry.id
                started = true
                unsubscribe?.()
                resolve('started')
              })
            })
          : undefined
      void session
        .prompt(message, {
          images,
          source: 'rpc',
          expandPromptTemplates:
            !parseSwarmCommand(message) &&
            !findLeadingPlanCommandToken(message) &&
            !findLeadingGoalCommandToken(message),
          preflightResult: (disposition) => {
            this.pendingSend = false
            if (waitReceipt && disposition === 'started') {
              dispatched = true
              return
            }
            if (trackMentions && disposition === 'started') {
              dispatched = true
              started = true
              resolve(disposition)
              return
            }
            started = true
            unsubscribe?.()
            resolve(disposition)
          },
        })
        .catch((cause: unknown) => {
          unsubscribe?.()
          if (!started) reject(new Error(`Pi 操作失败：${String(cause)}`))
        })
    })
  }

  private validateMcpMessage(message: string) {
    if (/^\/mcp(?:\s|$)/.test(message.trimStart())) throw new Error(mcpSettingsHint)
    const refs = mcpReferences(message)
    if (!refs.length) return
    if (!canUseMcpTools(this.accessMode)) throw new Error('当前权限不允许使用 MCP 引用，请移除引用或调整权限')
    if (!this.policy.validateMcpReferences) throw new Error('此会话尚未加载 MCP，请重新连接后发送')
    this.policy.validateMcpReferences(refs)
  }

  private async prepareSkills(message: string, skills: SkillReference[]) {
    if (!skills.length) return message
    const generation = this.generation
    const expanded = await expandSkills(message, skills, await this.getCommands())
    if (generation !== this.generation) throw new Error('Pi 已切换，请重新选择技能')
    return expanded
  }

  private emitQueue() {
    this.persistTaskControl()
    this.notify.event({
      generation: this.generation,
      event: {
        type: 'queue_update',
        steering: structuredClone([
          ...this.nativeQueue.steering.map((input) => ({ ...input, submitted: true })),
          ...this.ownQueue.steering,
        ]),
        followUp: structuredClone([
          ...this.nativeQueue.followUp.map((input) => ({ ...input, submitted: true })),
          ...this.ownQueue.followUp,
        ]),
      },
    })
  }

  private queueConfiguration(options?: MessageConfiguration): MessageConfiguration {
    const requested = options?.model
    const native = requested
      ? this.session.modelRuntime
          .getAvailableSnapshot()
          .find((model) => model.provider === requested.provider && model.id === requested.id)
      : this.session.model
    if (requested && !native) throw new Error('模型已不可用，请重新选择模型')
    const model = toModel(native)
    const tier =
      options?.serviceTier ?? modelServiceTier(model, branchServiceTiers(this.session.sessionManager.getBranch()))
    if (model) validateServiceTier(model, tier)
    return {
      model,
      thinkingLevel: options?.thinkingLevel ?? this.sessionThinkingLevel(),
      serviceTier: model?.supportsFastMode || tier !== 'inherit' ? tier : undefined,
    }
  }

  private differentTurnConfiguration(configuration?: MessageConfiguration) {
    const current = this.session.model
    return Boolean(
      configuration &&
      ((configuration.model &&
        (configuration.model.provider !== current?.provider || configuration.model.id !== current?.id)) ||
        (configuration.thinkingLevel !== undefined && configuration.thinkingLevel !== this.sessionThinkingLevel()) ||
        (configuration.serviceTier !== undefined &&
          configuration.serviceTier !== (this.turnServiceTier?.tier ?? 'inherit'))),
    )
  }

  private async enqueue(
    kind: 'steering' | 'followUp',
    message: string,
    images?: PiImage[],
    skills: SkillReference[] = [],
    options?: MessageOptions,
  ) {
    if (options?.visualization) {
      validateVisualizationContext(options.visualization)
      if (!this.policy.readVisualization) throw new Error('当前运行时不支持可视化上下文')
      validateVisualizationState(
        options.visualization.state,
        await this.policy.readVisualization(options.visualization.reference),
      )
    }
    if (options?.plan) throw new Error('计划操作不能插话或排队，请等待当前任务完成')
    const normalized = normalizePlanMessage(message, options?.mode ?? this.mode)
    if (normalized.commandOnly) {
      await this.setSessionMode(normalized.mode)
      return
    }
    const persistedText = findLeadingPlanCommandToken(message) ? `/plan ${normalized.text}` : normalized.text
    if (builtinCommand(persistedText)) throw new Error('内置命令不能插话或排队，请等待当前任务完成后执行')
    this.validateMcpMessage(normalized.text)
    const input: QueuedInput = {
      sourceClientId: options?.sourceClientId,
      id: randomUUID(),
      text: persistedText,
      mode: normalized.mode,
      configuration: this.queueConfiguration(options),
      images,
      skills,
      pluginMentions: options?.pluginMentions,
      visualization: options?.visualization ? structuredClone(options.visualization) : undefined,
    }
    if (
      options?.visualization ||
      kind === 'followUp' ||
      this.differentTurnConfiguration(input.configuration) ||
      normalized.mode === 'plan' ||
      normalized.mode !== this.activeMode ||
      !this.running
    ) {
      await this.withQueueLock(() => {
        this.ownQueue[kind].push(input)
        this.emitQueue()
      })
      if (!this.running) await this.advanceQueue()
      return
    }
    const prepared = await this.prepareSkills(input.text, skills)
    this.preparedQueueText.set(input.id, prepared)
    this.nativeQueue[kind].push(input)
    if (input.pluginMentions?.length)
      this.nativeSteeringPluginMentions.push({ id: input.id, text: prepared, mentions: input.pluginMentions })
    await this.call(() =>
      kind === 'steering'
        ? this.session.steer(prepared, images, { source: 'rpc' })
        : this.session.followUp(prepared, images, { source: 'rpc' }),
    )
  }

  private async withQueueLock<T>(operation: () => T | Promise<T>): Promise<T> {
    const previous = this.queueLock
    let release!: () => void
    this.queueLock = new Promise<void>((resolve) => {
      release = resolve
    })
    await previous
    try {
      return await operation()
    } finally {
      release()
    }
  }

  private emitPause() {
    this.persistTaskControl()
    this.notify.event({
      generation: this.generation,
      event: {
        type: 'pause_update',
        isPaused: this.paused,
        queuePaused: this.queuePaused,
        revision: this.pauseRevision,
        pauseIntervals: structuredClone(this.pauseIntervals),
      },
    })
  }

  private scheduleQueue() {
    queueMicrotask(() => {
      void this.advanceQueue().catch((cause: unknown) => this.report(String(cause)))
    })
  }

  private async waitForResume() {
    const generation = this.generation
    while (generation === this.generation && this.paused && this.pauseGate) await this.pauseGate
  }

  private cancelPause(closeInterval = true) {
    const interval = this.pauseIntervals.at(-1)
    if (closeInterval && interval && interval.endedAt === undefined) interval.endedAt = Date.now()
    this.paused = false
    this.frozenView = undefined
    this.releasePause?.()
    this.releasePause = undefined
    this.pauseGate = undefined
  }

  async setPaused(paused: boolean, revision: number) {
    if (revision < this.pauseRevision || (revision === this.pauseRevision && this.pauseControlApplied)) return
    this.pauseRevision = revision
    this.pauseControlApplied = true
    if (paused && !this.paused) {
      if (this.status === 'ready')
        this.frozenView = structuredClone({
          messages: this.session.messages.filter((message) => message.role !== 'system'),
          entries: this.session.sessionManager.getEntries(),
          leafId: this.session.sessionManager.getLeafId(),
        })
      this.pauseIntervals.push({ startedAt: Date.now() })
      this.paused = true
      this.queuePaused = true
      this.pauseGate = new Promise<void>((resolve) => {
        this.releasePause = resolve
      })
    } else if (!paused) {
      this.cancelPause()
      this.queuePaused = false
    }
    this.emitPause()
    if (!paused) this.scheduleQueue()
  }

  pause() {
    return this.setPaused(true, this.pauseRevision + 1)
  }
  resume() {
    return this.setPaused(false, this.pauseRevision + 1)
  }

  private queueItem(id: string) {
    for (const kind of ['steering', 'followUp'] as const) {
      const index = this.ownQueue[kind].findIndex((input) => input.id === id)
      if (index >= 0) return { kind, index, input: this.ownQueue[kind][index]! }
    }
    throw new Error('排队输入不存在或已发送')
  }

  beginQueueEdit(id: string, clientId: string) {
    return this.withQueueLock(() => {
      const { input } = this.queueItem(id)
      if (input.editing) throw new Error('排队输入正在编辑')
      input.editing = true
      this.queueEdits.set(id, clientId)
      this.emitQueue()
      return structuredClone(input)
    })
  }

  updateQueueInput(
    id: string,
    message: string,
    images?: PiImage[],
    skills: SkillReference[] = [],
    options?: MessageOptions,
    clientId?: string,
  ) {
    return this.withQueueLock(() => {
      const { input } = this.queueItem(id)
      if (!input.editing || this.queueEdits.get(id) !== clientId) throw new Error('此客户端未持有排队输入编辑权')
      const normalized = normalizePlanMessage(message, options?.mode ?? input.mode)
      if (normalized.mode !== (this.activeMode ?? this.mode))
        throw new Error('排队输入必须使用当前任务模式；请先清空队列再手动切换模式')
      const persistedText = findLeadingPlanCommandToken(message) ? `/plan ${normalized.text}` : normalized.text
      if (normalized.commandOnly || builtinCommand(persistedText)) throw new Error('排队输入必须包含任务正文')
      this.validateMcpMessage(normalized.text)
      Object.assign(input, {
        text: persistedText,
        mode: normalized.mode,
        configuration: this.queueConfiguration({ ...input.configuration, ...options }),
        images,
        skills,
        pluginMentions: options?.pluginMentions,
        visualization: options?.visualization ? structuredClone(options.visualization) : undefined,
        editing: undefined,
        deliveryUncertain: undefined,
      })
      this.queueEdits.delete(id)
      this.emitQueue()
    }).then(() => this.scheduleQueue())
  }

  cancelQueueEdit(id: string, clientId: string) {
    return this.withQueueLock(() => {
      const { input } = this.queueItem(id)
      if (!input.editing || this.queueEdits.get(id) !== clientId) throw new Error('此客户端未持有排队输入编辑权')
      delete input.editing
      this.queueEdits.delete(id)
      this.emitQueue()
    }).then(() => this.scheduleQueue())
  }

  releaseQueueEdits(clientId: string) {
    return this.withQueueLock(() => {
      let changed = false
      for (const [id, owner] of this.queueEdits) {
        if (owner !== clientId) continue
        const { input } = this.queueItem(id)
        delete input.editing
        this.queueEdits.delete(id)
        changed = true
      }
      if (changed) this.emitQueue()
    }).then(() => this.scheduleQueue())
  }

  deleteQueueInput(id: string) {
    return this.withQueueLock(() => {
      const { kind, index, input } = this.queueItem(id)
      if (input.editing) throw new Error('排队输入正在编辑')
      this.ownQueue[kind].splice(index, 1)
      this.emitQueue()
    }).then(() => this.scheduleQueue())
  }

  async steerQueueInput(id: string) {
    const selected = await this.withQueueLock(() => {
      if (this.nativeQueue.steering.some((input) => input.id === id)) return undefined
      const selected = this.queueItem(id)
      if (selected.input.editing) throw new Error('排队输入正在编辑')
      if (this.running && this.differentTurnConfiguration(selected.input.configuration))
        throw new Error('模型、思考强度或速度与当前任务不同，请保留排队')
      this.ownQueue[selected.kind].splice(selected.index, 1)
      if (!this.running) {
        this.ownQueue.steering.unshift(selected.input)
        this.emitQueue()
        return undefined
      }
      this.handingOff += 1
      this.emitQueue()
      const handoff = {
        ...selected,
        nextId: this.ownQueue[selected.kind][selected.index]?.id,
        generation: this.generation,
        activity: this.activityRevision,
        cancelled: false,
      }
      this.handoffs.set(id, handoff)
      return handoff
    })
    if (!selected) {
      this.scheduleQueue()
      return
    }
    try {
      this.validateMcpMessage(selected.input.text)
      const prepared = await this.prepareSkills(selected.input.text, selected.input.skills ?? [])
      await this.withQueueLock(() => {
        if (
          selected.cancelled ||
          selected.generation !== this.generation ||
          selected.activity !== this.activityRevision ||
          !this.running ||
          this.queueCancelled
        )
          throw new Error('当前任务已结束或取消，排队输入未引导')
        this.preparedQueueText.set(id, prepared)
        this.nativeQueue.steering.push(selected.input)
        if (selected.input.pluginMentions?.length)
          this.nativeSteeringPluginMentions.push({
            id,
            text: prepared,
            mentions: selected.input.pluginMentions,
          })
      })
      await this.call(() => {
        if (
          selected.cancelled ||
          selected.generation !== this.generation ||
          selected.activity !== this.activityRevision ||
          !this.running ||
          this.queueCancelled
        )
          throw new Error('当前任务已结束或取消，排队输入未引导')
        return this.session.steer(prepared, selected.input.images, { source: 'rpc' })
      })
      this.emitQueue()
    } catch (cause) {
      await this.withQueueLock(() => {
        this.nativeQueue.steering = this.nativeQueue.steering.filter((value) => value.id !== id)
        this.nativeSteeringPluginMentions = this.nativeSteeringPluginMentions.filter((value) => value.id !== id)
        this.preparedQueueText.delete(id)
        if (!selected.cancelled) {
          const next = this.ownQueue[selected.kind].findIndex((input) => input.id === selected.nextId)
          this.ownQueue[selected.kind].splice(
            next < 0 ? Math.min(selected.index, this.ownQueue[selected.kind].length) : next,
            0,
            selected.input,
          )
          this.queuePaused = true
        }
        this.emitQueue()
        this.emitPause()
      })
      throw cause
    } finally {
      this.handoffs.delete(id)
      this.handingOff -= 1
      this.scheduleQueue()
    }
  }

  private cancelComposerHint() {
    this.hintController?.abort()
    this.hintController = undefined
    this.composerHint = undefined
  }

  private clearComposerHint() {
    const hadHint = this.composerHint !== undefined
    this.cancelComposerHint()
    if (hadHint) this.notify.event({ generation: this.generation, event: { type: 'composer_hint' } })
  }

  /** 队列确认不会接下一轮之后，再问模型要不要给一句下一步。失败或超时就当不显示。 */
  private async refreshComposerHint() {
    if (
      !this.composerHintEnabled ||
      this.delegatedTask !== undefined ||
      this.running ||
      this.paused ||
      this.queuePaused ||
      this.changing ||
      this.draining ||
      this.queueCancelled ||
      this.ownQueue.steering.length > 0 ||
      this.ownQueue.followUp.length > 0 ||
      this.status !== 'ready'
    )
      return
    const generation = this.generation
    const revision = this.activityRevision
    let summary: string | null
    let model: NonNullable<AgentSession['model']> | undefined
    let runtime: AgentSession['modelRuntime']
    try {
      runtime = this.session.modelRuntime
      model = this.session.model ?? undefined
      summary = summarizeTurn(this.session.messages as HintSourceMessage[])
    } catch {
      return
    }
    if (!model || !summary) return
    const controller = new AbortController()
    this.hintController?.abort()
    this.hintController = controller
    const timer = setTimeout(() => controller.abort(), 8000)
    try {
      const result = await runtime.completeSimple(
        model,
        {
          systemPrompt: composerHintSystemPrompt,
          messages: [{ role: 'user', content: summary, timestamp: Date.now() }],
        },
        contextCaptureOptions(
          { maxTokens: 80, temperature: 0, reasoning: 'minimal' as const, signal: controller.signal },
          'hint',
        ),
      )
      if (
        this.hintController !== controller ||
        controller.signal.aborted ||
        generation !== this.generation ||
        revision !== this.activityRevision ||
        this.running
      )
        return
      const hint = composerHintFromAssistant(result) ?? undefined
      if (this.composerHint === hint) return
      this.composerHint = hint
      this.notify.event({ generation: this.generation, event: { type: 'composer_hint', text: hint } })
    } catch {
      if (
        this.hintController === controller &&
        !controller.signal.aborted &&
        generation === this.generation &&
        revision === this.activityRevision &&
        !this.running
      )
        this.clearComposerHint()
    } finally {
      clearTimeout(timer)
      if (this.hintController === controller) this.hintController = undefined
    }
  }

  private async advanceQueue() {
    if (
      this.running ||
      this.changing ||
      this.queueCancelled ||
      this.paused ||
      this.queuePaused ||
      this.draining ||
      this.handingOff
    )
      return
    this.draining = true
    let selected: { kind: 'steering' | 'followUp'; input: QueuedInput } | undefined
    try {
      selected = await this.withQueueLock(() => {
        if (this.running || this.changing || this.queueCancelled || this.paused || this.queuePaused) return
        const kind = this.ownQueue.steering.length ? 'steering' : 'followUp'
        const input = this.ownQueue[kind][0]
        if (!input || input.editing || input.deliveryUncertain) return
        this.delivering = { kind, input }
        this.ownQueue[kind].shift()
        this.emitQueue()
        return { kind, input }
      })
      if (!selected) return
      await this.prompt(
        selected.input.text,
        selected.input.images,
        selected.input.skills,
        {
          sourceClientId: selected.input.sourceClientId,
          mode: this.mode,
          ...selected.input.configuration,
          pluginMentions: selected.input.pluginMentions,
          visualization: selected.input.visualization,
        },
        false,
        true,
      )
      this.delivering = undefined
      this.emitQueue()
    } catch (cause) {
      if (selected)
        await this.withQueueLock(() => {
          this.delivering = undefined
          this.ownQueue[selected!.kind].unshift(selected!.input)
          this.queuePaused = true
          this.emitQueue()
          this.emitPause()
        })
      throw cause
    } finally {
      this.draining = false
      if (
        !this.running &&
        !this.queuePaused &&
        !this.paused &&
        !this.queueCancelled &&
        (this.ownQueue.steering[0] ?? this.ownQueue.followUp[0]) &&
        !(this.ownQueue.steering[0] ?? this.ownQueue.followUp[0])?.editing &&
        !(this.ownQueue.steering[0] ?? this.ownQueue.followUp[0])?.deliveryUncertain
      )
        this.scheduleQueue()
    }
  }

  steer(message: string, images?: PiImage[], skills: SkillReference[] = [], options?: MessageOptions) {
    return this.enqueue('steering', message, images, skills, options)
  }

  followUp(message: string, images?: PiImage[], skills: SkillReference[] = [], options?: MessageOptions) {
    return this.enqueue('followUp', message, images, skills, options)
  }

  async clearQueue() {
    return this.withQueueLock(async () => {
      const cleared = {
        steering: [...this.nativeQueue.steering, ...this.ownQueue.steering],
        followUp: [...this.nativeQueue.followUp, ...this.ownQueue.followUp],
      }
      for (const handoff of this.handoffs.values()) {
        if (!cleared[handoff.kind].some((input) => input.id === handoff.input.id))
          cleared[handoff.kind].push(handoff.input)
        handoff.cancelled = true
      }
      if (this.status === 'ready') await this.call(() => this.session.clearQueue())
      this.queueEdits.clear()
      this.preparedQueueText.clear()
      this.nativeQueue = { steering: [], followUp: [] }
      this.nativeSteeringPluginMentions = []
      this.ownQueue = { steering: [], followUp: [] }
      this.emitQueue()
      return cleared
    })
  }

  async setSessionMode(mode: TaskMode) {
    if (mode === this.mode) return
    this.mode = mode
    this.syncPlanMode?.(mode)
  }

  deliverCollaborationMessage(message: AgentMailboxMessage) {
    const revision = this.collaborationRevision
    return this.call(async () => {
      if (revision !== this.collaborationRevision) return { persisted: false }
      const persisted = () =>
        this.session.sessionManager
          .getEntries()
          .some(
            (entry) =>
              (entry.type === 'custom_message' &&
                entry.customType === 'pi-meme-collaboration' &&
                (entry.details as { messageId?: string } | undefined)?.messageId === message.id) ||
              (entry.type === 'message' &&
                entry.message.role === 'toolResult' &&
                entry.message.toolName === 'wait_agent' &&
                !entry.message.isError &&
                (entry.message.details as { messages?: AgentMailboxMessage[] } | undefined)?.messages?.some(
                  (saved) => saved.id === message.id,
                )),
          )
      if (persisted()) {
        this.visibleCollaborationMessages.add(message.id)
        return { persisted: true }
      }
      if (this.pendingDeliveries.has(message.id)) return { persisted: false }
      this.pendingDeliveries.add(message.id)
      this.visibleCollaborationMessages.add(message.id)
      try {
        await this.session.sendCustomMessage(
          {
            customType: 'pi-meme-collaboration',
            content: `[From ${message.fromAgentId}] ${message.text}`,
            display: message.kind !== 'result',
            details: {
              name: message.name,
              avatar: message.avatar,
              status: message.status,
              startedAt: message.startedAt,
              completedAt: message.completedAt,
              messageId: message.id,
              fromAgentId: message.fromAgentId,
              runId: message.runId,
              toRunId: message.toRunId,
              rootTaskId: message.rootTaskId,
              epoch: message.epoch,
              kind: message.kind,
            },
          },
          { deliverAs: 'steer' },
        )
        return { persisted: persisted() }
      } catch (cause) {
        this.pendingDeliveries.delete(message.id)
        throw cause
      }
    })
  }

  async setSteeringMode(mode: 'all' | 'one-at-a-time') {
    await this.call(() => this.session.setSteeringMode(mode))
    return this.toState(this.getState())
  }

  async setFollowUpMode(mode: 'all' | 'one-at-a-time') {
    await this.call(() => this.session.setFollowUpMode(mode))
    return this.toState(this.getState())
  }

  async getCommands(): Promise<PiSlashCommand[]> {
    if (this.cachedCommands) return this.cachedCommands
    const commands = await this.call(() => {
      const session = this.session
      const list: PiSlashCommand[] = []
      for (const command of session.extensionRunner.getRegisteredCommands())
        list.push({
          name: command.invocationName,
          description: command.description,
          source: 'extension',
          sourceInfo: command.sourceInfo,
        })
      for (const template of session.promptTemplates)
        list.push({
          name: template.name,
          description: template.description,
          source: 'prompt',
          sourceInfo: template.sourceInfo,
        })
      for (const skill of this.policy.resourceSnapshot?.skills ?? [])
        if (skill.enabled && !skill.shadowedBy) list.push(toResourceSkillCommand(skill))
      return list
    })
    this.cachedCommands = commands
    return commands
  }

  requestUserInput(questions: import('@pi-meme/contracts/user-input').UserInputQuestion[], signal?: AbortSignal) {
    if (!this.bridge || (this.policy.requireRestrictedPolicy && !this.policy.uiEnabled))
      throw new Error('当前客户端无法回答交互问题')
    return this.bridge.requestUserInput(questions, signal)
  }

  requestConfirm(title: string, message: string, options?: { id?: string; signal?: AbortSignal; timeout?: number }) {
    if (!this.bridge || (this.policy.requireRestrictedPolicy && !this.policy.uiEnabled))
      throw new Error('当前客户端无法回答确认弹窗')
    return this.bridge.requestConfirm(title, message, options)
  }

  requestPermissionApproval(
    request: Omit<
      import('@pi-meme/contracts/permission-approval').PiPermissionApprovalRequest,
      'type' | 'id' | 'method' | 'timeout'
    >,
    options?: { id?: string; signal?: AbortSignal; timeout?: number },
  ) {
    if (!this.bridge || (this.policy.requireRestrictedPolicy && !this.policy.uiEnabled))
      throw new Error('当前客户端无法回答权限审批')
    return this.bridge.requestPermissionApproval(request, options)
  }

  cancelExtensionUI(id: string) {
    this.bridge?.cancelDialog(id)
  }

  respondExtensionUI(id: string, response: PiExtensionUIResponse) {
    if (!this.bridge) throw new Error('扩展交互已结束')
    this.bridge.respond(id, response)
  }

  abort() {
    this.cancelPause()
    this.emitPause()
    this.queueCancelled = true
    this.admission?.abort()
    this.cancelRunAbortController()
    return this.call(() => this.session.abort())
  }

  async stopTask() {
    if (this.stopped) return
    this.cancelRunAbortController()
    await this.withQueueLock(async () => {
      this.queuePaused = true
      this.ownQueue.steering.unshift(...this.nativeQueue.steering)
      this.ownQueue.followUp.unshift(...this.nativeQueue.followUp)
      this.nativeQueue = { steering: [], followUp: [] }
      this.nativeSteeringPluginMentions = []
      await this.call(() => this.session.clearQueue())
      this.emitQueue()
      this.emitPause()
    })
    await this.abort()
    this.stopped = true
    this.persistTaskControl()
    this.notify.event({ generation: this.generation, event: { type: 'stop_update', stopped: true } })
  }

  private persistTaskControl() {
    if (this.status !== 'ready' || !this.runtime) return
    const data = {
      stopped: this.stopped,
      steering: this.ownQueue.steering,
      followUp: this.ownQueue.followUp,
      delivering: this.delivering,
    }
    const checkpoint = this.session.sessionManager
      .getBranch()
      .findLast((entry) => entry.type === 'custom' && entry.customType === SdkSession.controlEntry)
    const previous = checkpoint?.type === 'custom' ? checkpoint.data : { stopped: false, steering: [], followUp: [] }
    if (JSON.stringify(data) === JSON.stringify(previous)) return
    this.session.sessionManager.appendCustomEntry(SdkSession.controlEntry, structuredClone(data))
  }

  continueStopped(options?: import('@pi-meme/contracts/plan').MessageConfiguration, hostSubmission?: number) {
    if (!this.stopped) throw new Error('当前没有可恢复的停止任务')
    return this.prompt(
      '继续未完成的任务。核对已有结果，避免重复执行已完成的操作。',
      undefined,
      [],
      { mode: this.mode, ...options },
      'stopped',
      false,
      undefined,
      undefined,
      hostSubmission,
    )
  }

  setModel(model: PiModel): Promise<PiModel> {
    return this.idle(async () => {
      const selected = await this.call(() => {
        const found = this.session.modelRuntime
          .getAvailableSnapshot()
          .find((entry) => entry.provider === model.provider && entry.id === model.id)
        if (!found) throw new Error(`模型不可用：${model.provider}/${model.id}`)
        return found
      })
      await this.call(() => this.session.setModel(selected))
      this.synchronizeUltra(this.session)
      this.modelFallback = undefined
      return projectModel(selected)
    })
  }

  getSessionTitleContext() {
    return this.call(() => {
      const { model, sessionName } = this.session
      return { model: model && { provider: model.provider, id: model.id }, name: sessionName }
    })
  }

  setSessionName(name: string, automaticPreview?: string) {
    return this.call(() => {
      const saved = this.session.sessionName
      if (saved && automaticPreview !== undefined && explicitSessionName(saved, automaticPreview)) return saved
      const trimmed = name.trim()
      if (!trimmed) throw new Error('会话名称不能为空')
      if (saved !== trimmed) this.session.setSessionName(trimmed)
      return trimmed
    })
  }

  setServiceTier(model: PiModel, tier: ServiceTier) {
    return this.idle(() =>
      this.call(() => {
        const selected = toModel(this.session.model)
        if (!selected || model.provider !== selected.provider || model.id !== selected.id)
          throw new Error('当前模型已更换，请重新选择速度')
        validateServiceTier(selected, tier)
        appendServiceTier(this.session.sessionManager, selected, tier)
      }),
    )
  }

  setThinkingLevel(level: SessionThinkingLevel) {
    return this.idle(() =>
      this.call(() => {
        this.applySessionThinkingLevel(level)
      }),
    )
  }

  getAvailableThinkingLevels() {
    return this.call(() => this.session.getAvailableThinkingLevels())
  }

  private currentSessionStats() {
    return withCompactionContextUsage(
      this.session.getSessionStats(),
      this.session.sessionManager.getBranch(),
      this.sdk!,
    )
  }

  getSessionStats() {
    return this.call(() => this.currentSessionStats())
  }

  /** 撤销目标用户消息及之后的对话历史，原子写回 JSONL 并刷新运行态。 */
  async rewindBeforeUserMessage(entryId: string): Promise<{ removedUserEntryIds: string[]; sessionFile: string }> {
    return this.call(async () => {
      if (this.changing || this.running || this.pendingSend || !this.session.isIdle)
        throw new Error('Pi 正在运行或切换，请等待完成后重试')
      const session = this.session
      const manager = session.sessionManager
      const sessionFile = manager.getSessionFile()
      const branch = manager.getBranch()
      let index = branch.findIndex(
        (entry) => entry.type === 'message' && entry.message.role === 'user' && entry.id === entryId,
      )
      if (index === -1) throw new Error('找不到这条用户消息，请刷新会话后重试')
      if (!sessionFile) throw new Error('会话尚未保存，无法撤销消息')
      const removedUserEntryIds = branch
        .slice(index)
        .filter((entry) => entry.type === 'message' && entry.message.role === 'user')
        .map((entry) => entry.id)
      const target = branch[index]!
      const timestamp = target.type === 'message' ? target.message.timestamp : undefined
      // 显式技能引用与附着上下文在用户消息落盘前写入，撤销时一并移除该消息自己的附加条目。
      while (index > 0) {
        const entry = branch[index - 1]!
        if (
          entry.type === 'custom_message' &&
          (entry.customType === 'pi-meme-plan-context' || entry.customType === 'pi-meme-visualization-context')
        ) {
          index -= 1
          continue
        }
        if (entry.type !== 'custom' || entry.customType !== skillUsageEntry) break
        const usage = entry.data as Partial<SkillUsage> | undefined
        if (usage?.source !== 'explicit' || usage.messageTimestamp !== timestamp) break
        index -= 1
      }
      const parentId = branch[index]!.parentId
      const previousLeaf = manager.getLeafId()
      this.changing = true
      try {
        try {
          if (parentId) manager.branch(parentId)
          else manager.resetLeaf()
          session.refreshContext()
        } catch (cause) {
          if (previousLeaf) manager.branch(previousLeaf)
          else manager.resetLeaf()
          session.refreshContext()
          throw cause
        }
        const retained = manager.getBranch()
        const info = manager.getEntries().findLast((entry) => entry.type === 'session_info')
        if (info && !retained.some((entry) => entry.id === info.id))
          retained.push({ ...info, parentId: retained.at(-1)?.id ?? null })
        const content = `${[manager.getHeader(), ...retained].map((entry) => JSON.stringify(entry)).join('\n')}\n`
        const temporary = `${sessionFile}.${randomUUID()}.tmp`
        try {
          const fd = openSync(temporary, 'wx', 0o600)
          try {
            writeFileSync(fd, content)
            fsyncSync(fd)
          } finally {
            closeSync(fd)
          }
          renameSync(temporary, sessionFile)
        } finally {
          rmSync(temporary, { force: true })
        }
        manager.setSessionFile(sessionFile)
        session.refreshContext()
        this.cancelPause(false)
        this.queuePaused = false
        this.stopped = false
        this.queueCancelled = false
        this.viewProjection = undefined
        this.toolStarts.clear()
        this.runIntervals = []
        this.pauseIntervals = []
        this.retry = undefined
        this.compactionError = undefined
        this.planReference = undefined
        this.goalRun = undefined
        this.goalInputEntryId = undefined
        this.goalAccounted.clear()
        this.swarmActive = false
        this.browserCapability = 'none'
        this.swarmRecoveryContext = undefined
        this.visibleCollaborationMessages.clear()
        this.clearComposerHint()
        const rewoundBranch = manager.getBranch()
        const projection = this.sdk!.buildSessionProjection(rewoundBranch, manager.getLeafId())
        if (projection.model) {
          const catalog = session.modelRuntime.getAvailableSnapshot()
          const matched = catalog.find(
            (candidate) =>
              candidate.provider === projection.model!.provider && candidate.id === projection.model!.modelId,
          )
          if (matched) {
            session.agent.state.model = matched
            this.modelFallback = undefined
          } else {
            const currentModel = toModel(session.model)
            this.modelFallback = {
              previous: { provider: projection.model.provider, id: projection.model.modelId },
              replacement: currentModel ? { provider: currentModel.provider, id: currentModel.id } : undefined,
            }
          }
        } else {
          this.modelFallback = undefined
        }
        const activeModel = toModel(session.model)
        const savedThinking = rewoundBranch.findLast((entry) => entry.type === 'thinking_level_change')
        const projectedThinking = projectSessionThinkingLevel(
          rewoundBranch,
          thinkingLevels.find((level) => level === savedThinking?.thinkingLevel) ?? session.thinkingLevel,
          this.delegatedTask === undefined,
        )
        const resolvedSelection =
          !activeModel && projectedThinking === 'ultra'
            ? projectedThinking
            : resolveSessionThinkingLevel(activeModel, projectedThinking)
        session.agent.state.thinkingLevel = resolveModelThinkingLevel(activeModel, resolvedSelection)
        this.activityRevision += 1
        this.emitPause()
        this.notify.event({ generation: this.generation, event: { type: 'stop_update', stopped: false } })
        this.notify.event({
          generation: this.generation,
          event: { type: 'skill_usage_update', usages: this.getSkillUsages(session) },
        })
        this.notify.event({
          generation: this.generation,
          event: { type: 'service_tier_update', modelServiceTiers: branchServiceTiers(rewoundBranch) },
        })
        await this.policy.onHistoryEdited?.()
        await this.syncPlan(true)
        return { removedUserEntryIds, sessionFile }
      } finally {
        this.changing = false
      }
    })
  }

  async forkAtEntry(entryId: string): Promise<{ cancelled: true } | { cancelled: false; sessionFile: string }> {
    return this.call(async () => {
      const session = this.session
      const source = session.sessionFile
      if (!source || !session.sessionManager.getEntry(entryId)) throw new Error('找不到要分叉的会话条目')
      const result = await session.extensionRunner.emit({ type: 'session_before_fork', entryId, position: 'at' })
      if (result?.cancel) return { cancelled: true }
      const sdk = await loadPiSdk()
      // 用独立管理器写出分支，原会话继续持有同一个 Agent 和扩展上下文。
      const manager = sdk.SessionManager.open(
        source,
        session.sessionManager.getSessionDir(),
        session.sessionManager.getCwd(),
      )
      const sessionFile = manager.createBranchedSession(entryId)
      if (!sessionFile || sessionFile === source) throw new Error('Pi 没有创建新的会话文件')
      return { cancelled: false, sessionFile }
    })
  }

  async captureRestoreState(): Promise<ModelRestore | undefined> {
    if (this.status !== 'ready') return this.modelRestore
    const state = await this.call(() => this.getState())
    return {
      sessionFile: state.sessionFile,
      model: this.modelFallback?.previous ?? toModel(state.model),
      thinkingLevel: state.thinkingLevel,
      modelServiceTiers: branchServiceTiers(this.session.sessionManager.getBranch()),
    }
  }
}
