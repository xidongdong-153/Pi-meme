import {
  browserBatchExtendedFeature,
  browserDailyChromeFeature,
  browserHandoffResumeFeature,
  browserInteractionFeature,
  browserOwnershipFeature,
  browserProfilesFeature,
  browserRunFeature,
} from '@pi-meme/contracts/browser-agent'
import { validateVisualizationState } from '@pi-meme/contracts/visualize'
import type { ContextWindowApi, ContextWindowTarget } from '@pi-meme/contracts/context-window'
import { readSessionOperation } from './session-read-operations'
import { auditHistoryBytes, readProjectAudit, type ProjectAuditInput } from './project-audit'
import { readPage, readString, SystemReadError, type ReadQuery } from '@pi-meme/contracts/system-read'
import { parseSwarmCommand, type SwarmChange, type SwarmCreateInput } from '@pi-meme/contracts/swarm'
import type { GoalService } from '@pi-meme/automation/server/goals/service'
import type { ActivityService } from '@pi-meme/automation/server/activities/service'
import { isLiveServiceActivity } from '@pi-meme/contracts/service-activity'
import {
  isPermissionPreset,
  narrowPermissionPreset,
  permissionPresetRank,
  type PermissionPreset,
} from '@pi-meme/contracts/permissions'
import {
  parseGoalCommand,
  stripLeadingGoalCommands,
  validateGoalControl,
  validateGoalInput,
  type GoalControl,
  type GoalInput,
  type GoalStartResult,
} from '@pi-meme/contracts/goal'
import { skillMessageText } from '@pi-meme/contracts/skills'
import { messageOptions } from '@pi-meme/contracts/ipc'
import {
  isSessionThinkingLevel,
  isServiceTier,
  modelServiceTier,
  validateServiceTier,
  type ModelServiceTiers,
} from '@pi-meme/contracts/pi'
import { randomUUID, createHash } from 'node:crypto'
import path from 'node:path'
import { realpath, stat } from 'node:fs/promises'
import { projectUiMessage } from '@pi-meme/contracts/session-messages'
import {
  hostControlMutations,
  projectConfigurationModel,
  projectSessionConfiguration,
  sessionConfigurationKeys,
  type AppProject,
  type AppSession,
  type HostApi,
  type HostControlRequest,
  type HostControlResponse,
  type SessionConfiguration,
  type SessionRef,
  type TerminalRef,
  type ProjectRef,
  type WorkspaceRef,
  type SubmissionInput,
  type SubmissionReceipt,
  type MutationOptions,
} from '@pi-meme/contracts/app-host'
import type { HostEvent } from '@pi-meme/contracts/host'
import type { SessionWindow } from '@pi-meme/contracts/sessions'
import type { PiSessionPool, ClientView } from '@pi-meme/pi-runtime/session-pool'
import type { ProjectStore } from '@pi-meme/conversation/server/workspace/project-store'
import type { SessionService } from '@pi-meme/conversation/server/workspace/session-service'
import {
  readSessionHistory,
  readSessionBranchMessage,
  readSessionBranchUserEntries,
  readSessionEntry,
} from '@pi-meme/pi-runtime/session-history'
import {
  readTurnChangeSummaries,
  readTurnChangeFile,
  readTurnChangePresence,
  undoTurnChanges,
} from '@pi-meme/pi-runtime/turn-change-store'
import {
  getGitDiff,
  getGitEnvironment,
  getGitSnapshot,
  getGitWorkspaceAvailability,
} from '@pi-meme/workbench-tools/server/git/git-service'
import type { GitAvailability, GitTurnAvailability } from '@pi-meme/contracts/git-availability'
import { getGitReview, getGitReviewFile, getGitReviewOptions } from '@pi-meme/workbench-tools/server/git/git-review'
import type { CollaborationBridge } from '@pi-meme/contracts/collaboration'
import type { HostCollaborationBridge } from './collaboration-bridge'
import { createHostStoragePaths, type HostStoragePaths } from './storage/paths'
import { ControlStore, ControlError } from './control-store'
import { readSessionImage } from './session-images'
import { createWorkspaceFileWatcher } from './workspace-file-watcher'

type Options = {
  memory?: import('@pi-meme/contracts/memory').MemoryApi
  memorySettled?: (session: AppSession, key: string, aborted: boolean) => Promise<void>
  contextWindow?: ContextWindowApi
  prepareContextSession?: (session: AppSession) => void
  visualizations?: (sessionKey: string) => import('@pi-meme/visualize/server/store').VisualizationStore
  models?: import('@pi-meme/contracts/model-config').ModelsReadonlyApi
  imageGeneration?: import('@pi-meme/contracts/image-generation').ImageGenerationApi
  schedules?: import('@pi-meme/automation/server/schedules/service').ScheduleService
  maxPreset?: () => PermissionPreset | undefined
  permissions?: {
    rules: () => Promise<import('@pi-meme/contracts/permissions').PermissionRulesDocument>
    addRule: (
      rule: import('@pi-meme/contracts/permissions').PermissionRule,
      options?: { expectedRevision?: number; idempotencyKey?: string },
    ) => Promise<import('@pi-meme/contracts/permissions').PermissionRulesDocument>
    removeRule: (
      id: string,
      options?: { expectedRevision?: number; idempotencyKey?: string },
    ) => Promise<import('@pi-meme/contracts/permissions').PermissionRulesDocument>
    addNetworkRule: (
      rule: import('@pi-meme/contracts/permissions').NetworkAccessRule,
      options?: { expectedRevision?: number; idempotencyKey?: string },
    ) => Promise<import('@pi-meme/contracts/permissions').PermissionRulesDocument>
    removeNetworkRule: (
      id: string,
      options?: { expectedRevision?: number; idempotencyKey?: string },
    ) => Promise<import('@pi-meme/contracts/permissions').PermissionRulesDocument>
    projectOverrides: () => Promise<import('@pi-meme/contracts/permissions').ProjectPermissionOverrideRecord[]>
    setProjectOverride: (
      cwd: string,
      preset: PermissionPreset | 'inherit',
      options?: { expectedRevision?: string; idempotencyKey?: string },
    ) => Promise<import('@pi-meme/contracts/permissions').ProjectPermissionOverrideRecord[]>
    sandboxCapability: () => Promise<import('@pi-meme/contracts/permissions').SandboxCapability>
  }
  goals: GoalService
  activities?: Pick<ActivityService, 'list' | 'logs' | 'stop'>
  hostId: string
  root: string
  controlPaths?: HostStoragePaths
  pi: PiSessionPool
  projects: ProjectStore
  sessions: SessionService
  swarmEnabled: () => boolean
  collaboration: CollaborationBridge &
    Pick<
      HostCollaborationBridge,
      | 'rootSessionKey'
      | 'ensureSwarm'
      | 'swarmSnapshot'
      | 'swarmEvents'
      | 'postSwarm'
      | 'manageSwarm'
      | 'swarmMemberHistory'
    > & {
      runningRootSessionKeys: () => Set<string>
      peekCollaboration?: (
        key?: string,
        file?: string,
      ) => Promise<
        Pick<import('@pi-meme/contracts/desktop').Snapshot, 'agents' | 'pendingInteractions' | 'agentMessages'>
      >
      peekAgentSnapshot?: (id: string) => Promise<import('@pi-meme/contracts/desktop').Snapshot>
      resolveSessionPlan?: (
        key: string,
        reference: import('@pi-meme/contracts/plan').PlanRef,
      ) => Promise<import('@pi-meme/contracts/plan').PlanDocument>
      goalReady: (key: string, completion?: boolean) => Promise<boolean>
      respondExtensionUI: (
        key: string,
        id: string,
        response: import('@pi-meme/contracts/pi').PiExtensionUIResponse,
      ) => Promise<unknown>
    }
  bindRoot: (key: string, ref: SessionRef) => Promise<unknown>
  validateAgentPlugins: (ids: string[], restore: boolean) => void
  configureAgentPlugins: (key: string, ids: string[], input?: { restore?: boolean }) => Promise<void>
  defaultAgentPlugins: HostApi['plugins']
  snapshot: () => Promise<import('@pi-meme/contracts/desktop').Snapshot>
  sessionAttention: {
    get: (session: AppSession) => Promise<import('@pi-meme/contracts/sessions').SessionAttention>
    markRead: (
      session: AppSession,
      observed: import('@pi-meme/contracts/sessions').SessionReadObservation,
    ) => Promise<import('@pi-meme/contracts/sessions').SessionAttention>
    markUnread: (session: AppSession) => Promise<import('@pi-meme/contracts/sessions').SessionAttention>
  }
  lifecycle: {
    renameProject: (cwd: string, name: string) => Promise<unknown>
    previewProject: (cwd: string) => Promise<{ paths: string[]; warnings: string[] }>
    deleteProject: (
      cwd: string,
      paths: string[],
    ) => Promise<import('@pi-meme/contracts/desktop').WorkspaceDeletionResult>
    renameSession: (target: string, name: string) => Promise<unknown>
    deleteSession: (target: string) => Promise<import('@pi-meme/contracts/desktop').WorkspaceDeletionResult>
    getPinnedPaths: () => string[]
    registerPinAliases: (paths: string[]) => void
    setPinned: (target: string, pinned: boolean, aliases?: string[], mirrors?: string[]) => Promise<unknown>
    changed: () => void
  }
  workspace: {
    files: Omit<HostApi['files'], 'watch' | 'unwatch'>
    terminal: HostApi['terminal']
    terminalSupported: boolean
  }
  withFileUndo?: (cwd: string, operation: () => Promise<void>) => Promise<void>
  isSessionClosing?: (session: AppSession) => boolean
  onError: (cause: unknown) => void
}
type ManagedSession = AppSession & {
  pinnedRuntimeKey?: string
  managedDraft?: boolean
  draftServiceTiers?: ModelServiceTiers
}

type Pending = {
  clientId?: string
  input: SubmissionInput
  receipt: SubmissionReceipt
  goal?: GoalControl
  stopped?: boolean
}
type Active = { receipts: SubmissionReceipt[]; error?: string; cancelled?: boolean; runId?: string }

const configurationModelKeys = ['provider', 'id', 'name', 'reasoning']

function memoryMutation(clientId: string, options: MutationOptions): MutationOptions {
  const key = options?.idempotencyKey
  if (typeof key !== 'string' || !key || key.length > 256) throw new Error('记忆操作需要有效的幂等键')
  return {
    idempotencyKey: createHash('sha256')
      .update(JSON.stringify([clientId, key]))
      .digest('hex'),
  }
}

export async function createAppControl(options: Options) {
  const { hostId, pi, projects, sessions, collaboration, goals } = options
  const paths = options.controlPaths ?? createHostStoragePaths(options.root)
  const store = new ControlStore(paths, hostId)
  await store.init()
  const configuredRoot = path.resolve(options.root) + path.sep
  const physicalRoot = (await realpath(options.root)) + path.sep
  const savedAliases = new Map<string, string>()
  // Records from a previous launch can use an earlier spelling of the data directory.
  for (const { sessionFile } of store.state.sessions) {
    if (sessionFile && !sessionFile.startsWith(configuredRoot) && !sessionFile.startsWith(physicalRoot)) {
      const physicalFile = await realpath(sessionFile).catch(() => undefined)
      if (physicalFile?.startsWith(physicalRoot)) savedAliases.set(sessionFile, physicalFile)
    }
  }
  function fileKey(file: string) {
    return file.startsWith(configuredRoot)
      ? physicalRoot + file.slice(configuredRoot.length)
      : (savedAliases.get(file) ?? file)
  }
  function sameFile(first?: string, second?: string) {
    return Boolean(first && second && (first === second || fileKey(first) === fileKey(second)))
  }
  for (const session of store.state.sessions) {
    const pinKey = (session as ManagedSession).pinnedRuntimeKey
    if (pinKey !== undefined && (typeof pinKey !== 'string' || !pinKey.startsWith('runtime:') || pinKey.length > 128))
      throw new Error('会话置顶运行标识无效，拒绝覆盖控制存储')
  }
  const runtime = new Map<string, ClientView>()
  const runtimeBindings = new Map<string, Promise<AppSession>>()
  const restores = new Map<string, Promise<ClientView>>()
  const queues = new Map<string, Pending[]>()
  const active = new Map<string, Active>()
  const locks = new Map<string, Promise<unknown>>()
  const paused = new Set<string>()
  const jobs = new Set<Promise<unknown>>()
  const goalTimers = new Map<string, ReturnType<typeof setTimeout>>()
  const goalNextConfiguration = new Map<string, import('@pi-meme/contracts/plan').MessageConfiguration>()
  const goalErrors = new Map<string, { source?: string; reason: string }>()
  const clientControlSubscribers = new Map<string, number>()
  const clientWatchReleaseTimers = new Map<string, ReturnType<typeof setTimeout>>()
  let closing = false
  const fileWatcher = createWorkspaceFileWatcher({
    hostRoot: options.root,
    onChange: ({ cwd, targets, paths, overflow }) => {
      if (closing) return
      for (const target of targets) {
        store.publishLive({
          type: 'files',
          sessionId: target.sessionId,
          projectId: target.projectId,
          value: {
            root: target.root,
            cwd,
            paths,
            ...(overflow ? { overflow: true } : {}),
          },
        })
      }
    },
  })
  const clearClientWatchReleaseTimer = (clientId: string) => {
    const timer = clientWatchReleaseTimers.get(clientId)
    if (!timer) return
    clearTimeout(timer)
    clientWatchReleaseTimers.delete(clientId)
  }
  const scheduleClientWatchRelease = (clientId: string) => {
    clearClientWatchReleaseTimer(clientId)
    if ((clientControlSubscribers.get(clientId) ?? 0) > 0) return
    const timer = setTimeout(() => {
      clientWatchReleaseTimers.delete(clientId)
      if ((clientControlSubscribers.get(clientId) ?? 0) === 0) {
        fileWatcher.releaseClient(clientId)
      }
    }, 5000)
    timer.unref?.()
    clientWatchReleaseTimers.set(clientId, timer)
  }
  function track(job: Promise<unknown>) {
    jobs.add(job)
    void job.catch(options.onError).finally(() => jobs.delete(job))
  }
  function serial<T>(id: string, action: () => Promise<T>): Promise<T> {
    const pending = (locks.get(id) ?? Promise.resolve()).catch(() => {}).then(action)
    locks.set(id, pending)
    void pending
      .finally(() => {
        if (locks.get(id) === pending) locks.delete(id)
      })
      .catch(() => {})
    return pending
  }
  const assertHost = (ref: { hostId: string }) => {
    if (!ref || ref.hostId !== hostId) throw new Error('目标服务身份不匹配')
  }
  const record = (value: unknown, keys: readonly string[], label: string): Record<string, unknown> => {
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      Object.keys(value).some((key) => !keys.includes(key))
    )
      throw new Error(`${label}无效或包含未知字段`)
    return value as Record<string, unknown>
  }
  const parseName = (value: unknown): string => {
    if (
      typeof value !== 'string' ||
      !value.trim() ||
      value.length > 500 ||
      Array.from(value).some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
    )
      throw new Error('名称必须是 1 到 500 字符的单行文本')
    return value.trim()
  }
  const validateConfiguration = (value: unknown): SessionConfiguration => {
    const config = record(value, sessionConfigurationKeys, '会话配置')
    if (config.serviceTier !== undefined && !isServiceTier(config.serviceTier)) throw new Error('模型速度无效')
    if (config.accessMode !== undefined && !isPermissionPreset(config.accessMode)) throw new Error('会话权限无效')
    if (config.mode !== undefined && config.mode !== 'default' && config.mode !== 'plan')
      throw new Error('会话模式无效')
    if (config.thinkingLevel !== undefined && !isSessionThinkingLevel(config.thinkingLevel))
      throw new Error('思考强度无效')
    if (
      config.agentPlugins !== undefined &&
      (!Array.isArray(config.agentPlugins) || config.agentPlugins.some((id) => typeof id !== 'string' || !id))
    )
      throw new Error('插件选择无效')
    if (config.model !== undefined) {
      const model = record(config.model, configurationModelKeys, '模型')
      if (
        typeof model.provider !== 'string' ||
        !model.provider ||
        typeof model.id !== 'string' ||
        !model.id ||
        (model.name !== undefined && typeof model.name !== 'string') ||
        (model.reasoning !== undefined && typeof model.reasoning !== 'boolean')
      )
        throw new Error('模型标识无效')
    }
    return config as SessionConfiguration
  }
  for (const session of store.state.sessions) {
    session.configuration = projectSessionConfiguration(session.configuration)
    const model = session.configuration.model
    if (model === undefined) continue
    // Earlier sync calls persisted PiModel capability fields alongside the AppModel contract.
    record(
      model,
      [...configurationModelKeys, 'thinkingLevels', 'api', 'contextWindow', 'maxTokens', 'input'],
      '已存储模型',
    )
    if (Object.keys(model).every((key) => configurationModelKeys.includes(key))) continue
    session.configuration = validateConfiguration({ ...session.configuration, model: projectConfigurationModel(model) })
    await store.saveSession(session)
  }
  const validateRef = (ref: unknown, kind: 'projectId' | 'sessionId') => {
    if (!ref || typeof ref !== 'object' || Array.isArray(ref)) throw new Error('目标无效')
    const value = ref as Record<string, unknown>
    if (typeof value[kind] !== 'string' || !value[kind]) throw new Error('目标标识无效')
    assertHost(value as { hostId: string })
  }
  const getProject = (ref: ProjectRef) => {
    validateRef(ref, 'projectId')
    const project = store.state.projects.find((item) => item.projectId === ref.projectId)
    if (!project) throw new SystemReadError('not-found', '项目不存在')
    return project
  }
  const getSession = (ref: SessionRef, callerClientId?: string, reader?: SessionRef) => {
    validateRef(ref, 'sessionId')
    const session = store.state.sessions.find((item) => item.sessionId === ref.sessionId)
    if (!session) throw new SystemReadError('not-found', '会话不存在')
    if (
      session.temporary &&
      session.ownerClientId &&
      callerClientId &&
      callerClientId !== 'host-internal' &&
      !(reader?.hostId === hostId && reader.sessionId === session.sessionId) &&
      session.ownerClientId !== callerClientId
    ) {
      throw new SystemReadError('permission-denied', '无权访问其他窗口的临时会话')
    }
    if (callerClientId !== 'host-internal' && options.isSessionClosing?.(session)) {
      throw new SystemReadError('not-loaded', '临时会话正在关闭，操作未执行')
    }
    return session
  }
  const prepareContextSession = (ref: ContextWindowTarget, callerClientId: string, reader?: SessionRef) => {
    // The Host binds this reader from the active execution; it is never supplied by a control request.
    const session = getSession(ref, callerClientId, reader)
    if (ref.agentId !== undefined) readString(ref.agentId, '子代理 ID', 256)
    options.prepareContextSession?.(session)
  }
  const assertActivityAccess = (ref: SessionRef, mode: unknown) => {
    if (!isPermissionPreset(mode)) throw new Error('会话权限无效')
    const activities = options.activities?.list(ref).activities ?? []
    if (
      activities.some(
        (activity) =>
          isLiveServiceActivity(activity) && permissionPresetRank(activity.accessMode) > permissionPresetRank(mode),
      )
    )
      throw new Error('仍有更高权限的项目服务运行，请先在活动面板停止，再降低权限')
  }
  const projectFor = async (cwd: string): Promise<AppProject | undefined> => {
    const source = projects.sourceProjectCwd(cwd) ?? cwd
    if (projects.kind(source) !== 'project') return
    let project = store.state.projects.find((item) => item.cwd === source)
    if (!project) {
      const registered = (await projects.get?.(source)) ?? (await projects.list([source]))[0]
      if (!registered) return
      project = store.state.projects.find((item) => item.cwd === source)
      if (project) return project
      project = {
        hostId,
        projectId: randomUUID(),
        cwd: source,
        name: registered.name,
        unavailable: registered.unavailable,
      }
      await store.saveProject(project)
    }
    return project
  }
  function catalogSession(key: string, file: string | undefined, create: () => Promise<AppSession>) {
    const find = () =>
      store.state.sessions.find(
        (item) => runtime.get(item.sessionId)?.sessionKey === key || sameFile(item.sessionFile, file),
      )
    const known = find()
    if (known) return Promise.resolve(known)
    return serial(`catalog:${file ? fileKey(file) : key}`, async () => {
      const existing = find()
      if (existing) return existing
      const next = await create()
      await store.saveSession(next)
      return next
    })
  }
  const sync = async (session: AppSession, view: ClientView, persist = true) => {
    options.lifecycle.registerPinAliases([
      view.sessionKey ?? '',
      (session as ManagedSession).pinnedRuntimeKey ?? '',
      session.sessionFile ?? '',
      `session:${session.sessionId}`,
    ])
    const context = pi.readSessionBinding(view.sessionKey!)
    const nextFile =
      context.historySaved && context.sessionFile && !sameFile(context.sessionFile, session.sessionFile)
        ? context.sessionFile
        : session.sessionFile
    const previousPinKey = (session as ManagedSession).pinnedRuntimeKey
    options.lifecycle.registerPinAliases([
      view.sessionKey!,
      previousPinKey ?? '',
      nextFile ?? '',
      `session:${session.sessionId}`,
    ])
    const pinPaths = options.lifecycle.getPinnedPaths()
    const stablePin = `session:${session.sessionId}`
    const pinTarget = nextFile ?? view.sessionKey!
    const pinned =
      pinPaths.includes(stablePin) ||
      pinPaths.includes(view.sessionKey!) ||
      Boolean(previousPinKey && pinPaths.includes(previousPinKey))
    const pinChanged =
      pinned &&
      (!pinPaths.includes(pinTarget) ||
        previousPinKey !== view.sessionKey! ||
        Boolean(nextFile && pinPaths.includes(view.sessionKey!)))
    if (pinChanged) {
      await options.lifecycle.setPinned(
        pinTarget,
        true,
        [view.sessionKey!, ...(previousPinKey ? [previousPinKey] : [])],
        [stablePin],
      )
      Object.assign(session, { pinnedRuntimeKey: view.sessionKey! })
      options.lifecycle.changed()
    }
    const draftTiers = nextFile ? undefined : context.state.modelServiceTiers
    const managed = session as ManagedSession
    const tier = modelServiceTier(context.state.model, context.state.modelServiceTiers)
    const nextConfig = {
      ...session.configuration,
      model: context.state.model && projectConfigurationModel(context.state.model),
      thinkingLevel: context.state.thinkingLevel,
      serviceTier: context.state.model?.supportsFastMode || tier !== 'inherit' ? tier : undefined,
      accessMode: context.accessMode,
      mode: context.state.mode,
    }
    const nextName = context.state.sessionName ?? session.name
    const changed =
      pinChanged ||
      JSON.stringify(managed.draftServiceTiers) !== JSON.stringify(draftTiers) ||
      session.configuration.serviceTier !== nextConfig.serviceTier ||
      session.sessionFile !== nextFile ||
      session.name !== nextName ||
      session.configuration.model?.provider !== nextConfig.model?.provider ||
      session.configuration.model?.id !== nextConfig.model?.id ||
      session.configuration.thinkingLevel !== nextConfig.thinkingLevel ||
      session.configuration.accessMode !== nextConfig.accessMode ||
      session.configuration.mode !== nextConfig.mode
    managed.draftServiceTiers = draftTiers
    session.sessionFile = nextFile
    session.configuration = nextConfig
    session.name = nextName
    if (persist && changed) await store.saveSession(session)
  }
  const busy = (key: string) => pi.hasSession(key) && pi.readSessionBinding(key).state.isStreaming
  const treeBusy = (key: string) => Boolean(pi.getRuntimeSessions().find((item) => item.id === key)?.running)
  const configure = async (session: AppSession, view: ClientView, config: SessionConfiguration, restore = false) => {
    validateConfiguration(config)
    if (config.mode !== undefined && config.mode !== 'default' && config.mode !== 'plan')
      throw new Error('会话模式无效')
    if (config.thinkingLevel !== undefined && !isSessionThinkingLevel(config.thinkingLevel))
      throw new Error('思考强度无效')
    if (
      config.model !== undefined &&
      (!config.model ||
        typeof config.model.provider !== 'string' ||
        !config.model.provider ||
        typeof config.model.id !== 'string' ||
        !config.model.id)
    )
      throw new Error('模型标识无效')
    const key = view.sessionKey!
    if (config.agentPlugins !== undefined) options.validateAgentPlugins(config.agentPlugins, restore)
    const previous = pi.readSessionBinding(key)
    if (!restore && (config.model || config.serviceTier !== undefined) && options.models) {
      const available = await options.models.list()
      const requested = config.model ?? previous.state.model
      if (requested) {
        const selected = available.find((model) => model.provider === requested.provider && model.id === requested.id)
        if (!selected) throw new Error('模型已不可用，请重新选择模型')
        if (config.serviceTier !== undefined) validateServiceTier(selected, config.serviceTier)
      }
    }
    const previousConfiguration = { ...session.configuration }
    let restoredRevision: number | undefined
    let committedRevision: number | undefined
    let previousPolicy = { accessMode: previous.accessMode, mode: previous.state.mode }
    try {
      if (restore) {
        const restored = await pi.restoreExecutionPolicy(key, { mode: config.mode, accessMode: config.accessMode })
        if (!restored) {
          await sync(session, view)
          return structuredClone(session)
        }
        restoredRevision = restored.revision
        previousPolicy = restored.previous
      }
      if (active.has(session.sessionId) || busy(key)) throw new Error('会话正在运行，不能修改配置')
      if (!restore && (config.mode !== undefined || config.accessMode !== undefined)) {
        const policy = await pi.setExecutionPolicy(
          key,
          { mode: config.mode, accessMode: config.accessMode },
          previous.modeRevision,
        )
        if (policy.accessRevision !== previous.modeRevision) committedRevision = policy.accessRevision
      }
      if (config.agentPlugins !== undefined) await options.configureAgentPlugins(key, config.agentPlugins, { restore })
      if (config.model !== undefined) await pi.setModel(key, config.model)
      if (config.thinkingLevel !== undefined) await pi.setThinkingLevel(key, config.thinkingLevel)
      if (config.serviceTier !== undefined && !restore) {
        const model = pi.readSessionBinding(key).state.model
        if (!model) throw new Error('请先选择模型再设置速度')
        await pi.setServiceTier(key, model, config.serviceTier)
      }
      session.configuration = { ...session.configuration, ...config }
      await sync(session, view)
      return structuredClone(session)
    } catch (cause) {
      session.configuration = previousConfiguration
      const current = pi.readSessionBinding(key)
      if (current.accessMode !== previousPolicy.accessMode || current.state.mode !== previousPolicy.mode) {
        if (restore) {
          if (restoredRevision !== undefined) await pi.restoreExecutionPolicy(key, previousPolicy, restoredRevision)
        } else if (current.modeRevision === committedRevision)
          await pi.setExecutionPolicy(key, previousPolicy, committedRevision)
      }
      throw cause
    }
  }
  const resolveSession = async (ref: SessionRef, restore = true): Promise<ClientView> => {
    const session = getSession(ref)
    const current = runtime.get(session.sessionId)
    if (current) {
      try {
        pi.getSessionContext(current.sessionKey!)
        return current
      } catch {
        runtime.delete(session.sessionId)
      }
    }
    if (restores.has(session.sessionId)) return restores.get(session.sessionId)!
    const savedConfiguration = structuredClone(session.configuration)
    const draftServiceTiers = (session as ManagedSession).draftServiceTiers
    const pending = (async () => {
      const view = pi.createClientView()
      view.clientId = `control:${session.sessionId}`
      try {
        await pi.withClientView(view, async () => {
          if (session.sessionFile) {
            const selected = await pi.switchSession(session.sessionFile)
            if (selected.cancelled) throw new Error('会话恢复已取消')
          } else {
            pi.initializeClient(session.cwd)
            if (restore)
              pi.restoreDraftConfiguration(view.sessionKey!, {
                model: savedConfiguration.model,
                thinkingLevel: savedConfiguration.thinkingLevel,
                modelServiceTiers: draftServiceTiers,
              })
          }
          runtime.set(session.sessionId, view)
          pi.retainSession(view.sessionKey!)
          if (!session.sessionFile && session.name)
            await options.lifecycle.renameSession(view.sessionKey!, session.name)
          await configure(session, view, savedConfiguration, restore)
        })
        return view
      } catch (cause) {
        if (!restore && view.sessionKey) {
          await options.lifecycle.deleteSession(view.sessionKey).catch(options.onError)
        }
        runtime.delete(session.sessionId)
        pi.releaseClientView(view)
        throw cause
      }
    })()
    restores.set(session.sessionId, pending)
    try {
      return await pending
    } finally {
      restores.delete(session.sessionId)
    }
  }
  const target = async <T>(
    ref: SessionRef,
    action: (key: string, session: AppSession, view: ClientView) => Promise<T>,
    callerClientId?: string,
  ): Promise<T> => {
    const session = getSession(ref, callerClientId)
    const view = await resolveSession(session)
    getSession(ref, callerClientId)
    return pi.withClientView(view, () => action(view.sessionKey!, session, view))
  }
  const readHistoryFor = async (session: AppSession) => {
    const key = runtime.get(session.sessionId)?.sessionKey
    const existing = key ? pi.peekSnapshot(key) : undefined
    const binding = key ? pi.readSessionBinding(key) : undefined
    const file = binding?.sessionFile ?? session.sessionFile
    if (file) {
      try {
        return await readSessionHistory(file)
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code !== 'ENOENT' || binding?.historySaved !== false) throw cause
      }
    }
    return {
      cwd: session.cwd,
      created: session.createdAt,
      messages: existing?.messages ?? [],
      sessionEntries: existing?.sessionEntries,
      skillUsages: existing?.state.skillUsages,
      branchAttachments: existing?.branchAttachments,
      stats: existing?.stats,
      model: existing?.state.model,
      thinkingLevel: existing?.state.thinkingLevel,
      modelServiceTiers: existing?.state.modelServiceTiers,
    } as import('@pi-meme/contracts/sessions').SessionHistoryData
  }
  const readTarget = async <T>(
    ref: SessionRef,
    action: (key: string, session: AppSession) => Promise<T>,
    callerClientId: string,
    reader?: SessionRef,
  ) => {
    const session = getSession(ref, callerClientId, reader)
    const result = await action(runtime.get(session.sessionId)?.sessionKey ?? session.sessionId, session)
    getSession(ref, callerClientId, reader)
    return structuredClone(result)
  }
  const readSnapshot = async (session: AppSession): Promise<import('@pi-meme/contracts/desktop').Snapshot> => {
    const key = runtime.get(session.sessionId)?.sessionKey
    const live = key ? pi.peekSnapshot(key) : undefined
    const history = await readHistoryFor(session)
    const agents = await collaboration.peekCollaboration?.(key, session.sessionFile)
    const checkpoints = history.planCheckpoints ?? []
    return {
      ...live,
      connection: live?.connection ?? {
        cwd: session.cwd,
        generation: 0,
        status: 'idle',
        sessionFile: session.sessionFile,
        accessMode: session.configuration.accessMode,
      },
      state: live?.state ?? {
        mode: session.configuration.mode ?? 'default',
        executionPhase: 'idle',
        stopped: history.taskControl?.stopped,
        model: history.model,
        thinkingLevel: history.thinkingLevel,
        modelServiceTiers: history.modelServiceTiers,
        isStreaming: false,
        isCompacting: false,
        steeringMode: 'all',
        followUpMode: 'one-at-a-time',
        pendingMessageCount: 0,
      },
      messages: history.messages,
      models: [],
      stats: live?.stats ?? history.stats,
      sessionEntries: history.sessionEntries,
      branchAttachments: history.branchAttachments,
      historyRevision: history.historyRevision,
      totalMessages: history.messages.length,
      planCheckpoints: checkpoints,
      planDocuments: checkpoints.length ? [checkpoints[checkpoints.length - 1].document] : [],
      ...agents,
      goal: goals.get(session),
      goalsSupported: true,
      appSession: sessionProjection(session),
    }
  }
  const resolveRoot = async (ref: WorkspaceRef, callerClientId?: string) => {
    assertHost(ref)
    return 'projectId' in ref ? getProject(ref).cwd : getSession(ref, callerClientId).cwd
  }
  const assertSessionAccess = (ref: WorkspaceRef, callerClientId?: string, reader?: SessionRef) => {
    if (ref && typeof ref === 'object' && 'sessionId' in ref) {
      getSession(ref as SessionRef, callerClientId, reader)
    }
  }
  type GitAvailabilityCacheEntry = {
    sessionId: string
    expires: number
    invalidated?: boolean
    pending?: Promise<GitAvailability>
    value?: GitAvailability
  }
  const gitAvailabilityCache = new Map<string, GitAvailabilityCacheEntry>()
  const invalidateGitAvailability = (sessionId: string) => {
    for (const [key, value] of gitAvailabilityCache) {
      if (value.sessionId !== sessionId) continue
      value.invalidated = true
      gitAvailabilityCache.delete(key)
    }
  }
  const sessionHistoryOwner = (session: AppSession) => {
    let file = session.sessionFile
    let historySaved: boolean | undefined
    const key = runtime.get(session.sessionId)?.sessionKey
    if (key) {
      try {
        const binding = pi.readSessionBinding(key)
        file = binding.sessionFile ?? file
        historySaved = binding.historySaved
      } catch {
        // 已关闭的 runtime 不影响磁盘会话的只读探测。
      }
    }
    return { file, historySaved, key: JSON.stringify([session.sessionId, session.cwd, file ?? null, historySaved]) }
  }
  const gitAvailability = async (
    ref: SessionRef,
    callerClientId: string,
    reader?: SessionRef,
  ): Promise<GitAvailability> => {
    const session = getSession(ref, callerClientId, reader)
    const owner = sessionHistoryOwner(session)
    let cached = gitAvailabilityCache.get(owner.key)
    if (!cached || (!cached.pending && cached.expires <= Date.now())) {
      const entry: GitAvailabilityCacheEntry = { sessionId: session.sessionId, expires: 0 }
      const readTurns = async (): Promise<{
        turns: GitTurnAvailability
        branchRevision?: string
        turnRevision?: string
      }> => {
        if (!owner.file) return { turns: { status: 'ready', hasChanges: false } }
        try {
          const branch = await readSessionBranchUserEntries(owner.file, paths.sessionHistoryCacheDirectory)
          const presence = await readTurnChangePresence(owner.file, branch.entryIds)
          return {
            turns: { status: 'ready', hasChanges: presence.hasChanges, entryId: presence.entryId },
            branchRevision: branch.revision,
            turnRevision: presence.revision,
          }
        } catch (cause) {
          // 首条消息前仅预分配路径；没有已保存历史时不存在轮次记录。
          if (owner.historySaved === false && (cause as NodeJS.ErrnoException).code === 'ENOENT')
            return { turns: { status: 'ready', hasChanges: false } }
          return { turns: { status: 'error', error: cause instanceof Error ? cause.message : '读取轮次变更失败' } }
        }
      }
      entry.pending = (async () => {
        const [workspace, turnResult] = await Promise.all([getGitWorkspaceAvailability(session.cwd), readTurns()])
        const { turns, branchRevision, turnRevision } = turnResult
        const suggestedOpen: GitAvailability['suggestedOpen'] =
          workspace.status === 'ready' && (workspace.hasUnstaged || workspace.hasUntracked)
            ? { scope: 'unstaged' }
            : workspace.status === 'ready' && workspace.hasStaged
              ? { scope: 'staged' }
              : turns.status === 'ready' && turns.hasChanges
                ? { scope: 'turn', entryId: turns.entryId }
                : undefined
        const value: GitAvailability = {
          sessionId: session.sessionId,
          revision: createHash('sha256')
            .update(JSON.stringify([owner.key, workspace, turns, branchRevision, turnRevision]))
            .digest('hex'),
          branchRevision,
          workspace,
          turns,
          suggestedOpen,
        }
        entry.value = value
        entry.expires = Date.now() + 1000
        return value
      })().finally(() => {
        entry.pending = undefined
      })
      gitAvailabilityCache.delete(owner.key)
      gitAvailabilityCache.set(owner.key, entry)
      while (gitAvailabilityCache.size > 128) {
        const oldest = [...gitAvailabilityCache].find(([, value]) => !value.pending)
        if (!oldest) break
        gitAvailabilityCache.delete(oldest[0])
      }
      cached = entry
    }
    const value = await (cached.pending ?? cached.value!)
    const current = getSession(ref, callerClientId, reader)
    if (cached.invalidated) throw new Error('会话变更数据已更新，请重新读取')
    if (sessionHistoryOwner(current).key !== owner.key) throw new Error('会话工作目录或历史已切换，请重新读取变更')
    return structuredClone(value)
  }
  const readVisualizationReferences = async (session: AppSession) => {
    const owner = sessionHistoryOwner(session)
    if (!owner.file) return []
    try {
      return (await readSessionHistory(owner.file)).visualizationReferences ?? []
    } catch (cause) {
      if (owner.historySaved === false && (cause as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw cause
    }
  }
  const terminalRoots = new Map<string, WorkspaceRef>()
  const assertTerminalAccess = (ref: TerminalRef, callerClientId?: string, reader?: SessionRef) => {
    const root = terminalRoots.get(ref.terminalId)
    if (!root) throw new Error('终端不存在或已关闭')
    assertSessionAccess(root, callerClientId, reader)
  }
  const refresh = async () => {
    const saved = await sessions.getSnapshot()
    const summaries = [
      ...new Map(
        [
          ...saved.projects.flatMap((group) => group.sessions),
          ...(saved.standaloneSessions ?? []),
          ...saved.recents,
          ...pi.getRuntimeSessions().filter((item) => !(item as { temporary?: boolean }).temporary),
        ].map((summary) => [fileKey(summary.path), summary]),
      ).values(),
    ].filter((summary) => !(summary as { temporary?: boolean }).temporary)
    for (const registered of await projects.list(summaries.map((item) => item.cwd))) {
      const project = await projectFor(registered.cwd)
      if (project && (project.name !== registered.name || project.unavailable !== registered.unavailable)) {
        Object.assign(project, { name: registered.name, unavailable: registered.unavailable })
        await store.saveProject(project)
      }
    }
    for (const summary of summaries) {
      const file = summary.path.startsWith('runtime:') ? undefined : summary.path
      const session = await catalogSession(summary.id, file, async () => {
        const project = await projectFor(summary.cwd)
        const agentPlugins = await options.defaultAgentPlugins.getDefaultAgentPlugins()
        return {
          hostId,
          sessionId: randomUUID(),
          project: project && { hostId, projectId: project.projectId },
          cwd: summary.cwd,
          createdAt: summary.created,
          name: summary.name,
          configuration: { agentPlugins },
          status: summary.running ? 'running' : 'idle',
          sessionFile: file,
        }
      })
      if (summary.name !== undefined && session.name !== summary.name) {
        session.name = summary.name
        await store.saveSession(session)
      }
      if (file && !sameFile(session.sessionFile, file)) {
        session.sessionFile = summary.path
        await store.saveSession(session)
      }
      if (!runtime.has(session.sessionId)) {
        try {
          pi.getSessionContext(summary.id)
          const view = pi.createClientView()
          view.clientId = `control:${session.sessionId}`
          view.sessionKey = summary.id
          runtime.set(session.sessionId, view)
        } catch {
          /* 历史会话按首次请求恢复。 */
        }
      }
      if (summary.running && session.status !== 'running') {
        session.status = 'running'
        await store.saveSession(session)
      }
    }
    for (const session of store.state.sessions) {
      const view = runtime.get(session.sessionId)
      if (!view || restores.has(session.sessionId)) continue
      if (session.temporary && options.isSessionClosing?.(session)) continue
      try {
        await sync(session, view, true)
      } catch {
        runtime.delete(session.sessionId)
        continue
      }
      const prevStatus = session.status
      if (treeBusy(view.sessionKey!)) session.status = 'running'
      else if (session.status === 'running' && !active.has(session.sessionId)) session.status = 'idle'
      if (session.status !== prevStatus) {
        await store.saveSession(session)
      }
    }
  }
  function publishReceipt(session: AppSession, receipt: SubmissionReceipt) {
    return store.publish(
      {
        type: 'submission',
        sessionId: session.sessionId,
        projectId: session.project?.projectId,
        value: receipt,
      },
      session,
    )
  }
  const publishSession = (session: AppSession) =>
    store.publish(
      {
        type: 'session',
        sessionId: session.sessionId,
        projectId: session.project?.projectId,
        value: sessionProjection(session),
      },
      session,
    )
  const dispatchInput = async (session: AppSession, view: ClientView, pending: Pending, run: Active) => {
    const { input, receipt } = pending
    receipt.status = 'running'
    receipt.dispatchStartedAt = new Date().toISOString()
    session.status = 'running'
    await publishReceipt(session, receipt)
    track(
      pi.withClientView({ ...view, clientId: pending.clientId ?? view.clientId }, async () => {
        try {
          const key = view.sessionKey!
          await options.bindRoot(key, { hostId, sessionId: session.sessionId })
          if (run.cancelled) return
          if (pending.goal) await pi.continueGoalTask(key, input.text, pending.goal)
          else if (input.delivery === 'steer')
            await pi.steer(key, input.text, input.images, input.skills, {
              mode: input.mode,
              accessRevision: input.accessRevision,
              interactionMode: input.interactionMode,
              model: input.model,
              thinkingLevel: input.thinkingLevel,
              serviceTier: input.serviceTier,
              pluginMentions: input.pluginMentions,
              visualization: input.visualization,
            })
          else
            await pi.prompt(
              key,
              input.text,
              input.images,
              input.skills,
              messageOptions({
                mode: input.mode,
                accessRevision: input.accessRevision,
                interactionMode: input.interactionMode,
                plan: input.plan,
                visualization: input.visualization,
                model: input.model,
                thinkingLevel: input.thinkingLevel,
                serviceTier: input.serviceTier,
                pluginMentions: input.pluginMentions,
                promptRequestId: input.promptRequestId,
              }),
            )
          await sync(session, view)
          // /plan 等只修改模式的命令不会产生 agent_settled。
          if (input.delivery !== 'steer' && !busy(key))
            await serial(session.sessionId, async () => {
              if (active.get(session.sessionId) === run) await finish(session, view, run)
            })
        } catch (cause) {
          await serial(session.sessionId, async () => {
            if (input.delivery === 'steer') {
              receipt.status = 'failed'
              receipt.error = cause instanceof Error ? cause.message : String(cause)
              await publishReceipt(session, receipt)
            } else if (active.get(session.sessionId) === run) {
              run.error = cause instanceof Error ? cause.message : String(cause)
              await finish(session, view, run)
            }
          })
        }
      }),
    )
  }
  const startNext = async (session: AppSession, view: ClientView) => {
    if (closing || paused.has(session.sessionId) || active.has(session.sessionId) || busy(view.sessionKey!)) return
    if (queues.get(session.sessionId)?.[0]?.stopped) return
    const pending = queues.get(session.sessionId)?.shift()
    if (!pending) return
    const run: Active = { receipts: [pending.receipt] }
    active.set(session.sessionId, run)
    await dispatchInput(session, view, pending, run)
  }
  async function finish(session: AppSession, view: ClientView, run: Active, aborted = false) {
    if (active.get(session.sessionId) !== run) return
    for (const receipt of run.receipts) {
      if (receipt.status !== 'running') continue
      receipt.status = run.cancelled || aborted ? 'interrupted' : run.error ? 'failed' : 'completed'
      if (run.error) receipt.error = run.error
      await publishReceipt(session, receipt)
    }
    active.delete(session.sessionId)
    session.status = run.cancelled || aborted ? 'interrupted' : 'idle'
    await sync(session, view)
    await publishSession(session)
    await startNext(session, view)
  }
  const assertSwarmSupported = (session: AppSession) => {
    if (session.temporary) throw new Error('临时会话不支持 Swarm')
  }
  const submitInput = async (
    session: AppSession,
    view: ClientView,
    input: SubmissionInput,
    operationId: string,
    submission: { goal?: GoalControl; clientId?: string; swarm?: SwarmCreateInput } = {},
  ): Promise<SubmissionReceipt> => {
    const { goal, clientId, swarm } = submission
    const key = view.sessionKey!
    if (typeof input?.text !== 'string' || !input.text.trim() || !['start', 'queue', 'steer'].includes(input.delivery))
      throw new Error('提交正文或投递方式无效')
    if (input.mode !== undefined && input.mode !== 'default' && input.mode !== 'plan') throw new Error('会话模式无效')
    pi.assertExecutionPolicyRevision(key, input.accessRevision)
    if (input.plan) {
      messageOptions({
        mode: input.mode,
        plan: input.plan,
        model: input.model,
        thinkingLevel: input.thinkingLevel,
        serviceTier: input.serviceTier,
      })
      if (input.delivery !== 'start') throw new Error('计划操作只能在空闲会话直接开始')
      await options.bindRoot(key, { hostId, sessionId: session.sessionId })
      if (!collaboration.resolveSessionPlan) throw new Error('当前服务不支持计划引用提交')
      await collaboration.resolveSessionPlan(key, input.plan.reference)
      if (input.plan.intent === 'execute' && pi.getSessionContext(key).accessMode === 'read-only')
        throw new Error('请先选择允许实施的访问权限')
    }
    if (input.visualization) {
      if (!options.visualizations) throw new Error('当前服务不支持可视化')
      const references = await readVisualizationReferences(session)
      const document = await options.visualizations(key).read(input.visualization.reference, references)
      validateVisualizationState(input.visualization.state, document)
      input = { ...input, visualization: structuredClone(input.visualization) }
    }
    if (input.serviceTier !== undefined && !isServiceTier(input.serviceTier)) throw new Error('模型速度无效')
    if (input.delivery === 'queue' || input.delivery === 'steer') {
      const { state } = pi.readSessionBinding(key)
      const model = input.model ?? state.model
      const tier = modelServiceTier(model, state.modelServiceTiers)
      input = {
        ...input,
        model,
        thinkingLevel: input.thinkingLevel ?? state.thinkingLevel,
        serviceTier: input.serviceTier ?? tier,
      }
      if (
        input.delivery === 'steer' &&
        (model?.provider !== state.model?.provider ||
          model?.id !== state.model?.id ||
          input.thinkingLevel !== state.thinkingLevel ||
          input.serviceTier !== modelServiceTier(state.model, state.modelServiceTiers))
      )
        throw new Error('模型、思考强度或速度与当前任务不同，请改为排队')
    }
    const running = active.has(session.sessionId) || busy(key)
    if (input.delivery === 'start' && running) throw new Error('会话正在运行，请使用 queue 或 steer')
    if (input.delivery === 'steer' && !running) throw new Error('会话未运行，不能 steer')
    pi.assertExecutionPolicyRevision(key, input.accessRevision)
    if (swarm) {
      assertSwarmSupported(session)
      if (!clientId) throw new Error('缺少 Swarm 发起客户端')
      if (!options.swarmEnabled()) throw new Error('请先在设置中启用 Swarm 工具')
      if (input.delivery !== 'start' || input.plan) throw new Error('Swarm 目标只能在空闲会话直接开始')
      if (!pi.isSessionIdle(key, true) || treeBusy(key)) throw new Error('请等待当前会话及 Swarm 成员结束后再发送目标')
      if (paused.has(session.sessionId) && !pi.getSessionContext(key).state.stopped)
        throw new Error('请恢复当前会话后再发送 Swarm 目标')
      if (input.promptRequestId !== undefined) messageOptions({ promptRequestId: input.promptRequestId })
      const root = { hostId, sessionId: session.sessionId }
      await options.bindRoot(key, root)
      await collaboration.ensureSwarm(key, root, swarm, {
        clientId,
        idempotencyKey: operationId,
      })
    }
    const receipt: SubmissionReceipt = {
      operationId,
      submissionId: randomUUID(),
      session: { hostId, sessionId: session.sessionId },
      delivery: input.delivery,
      status: input.delivery === 'queue' && running ? 'queued' : 'accepted',
    }
    store.state.receipts.push(receipt)
    await publishReceipt(session, receipt)
    if (input.delivery === 'steer') {
      let run = active.get(session.sessionId)
      if (!run) {
        run = { receipts: [] }
        active.set(session.sessionId, run)
      }
      run.receipts.push(receipt)
      receipt.runId = run.runId
      await dispatchInput(session, view, { input, receipt, clientId }, run)
    } else if (
      input.delivery === 'start' &&
      !running &&
      (pi.getSessionContext(key).state.stopped ||
        queues.get(session.sessionId)?.[0]?.stopped ||
        goals.get(session)?.status === 'paused')
    ) {
      // 停止后的新输入独立执行；旧队列继续等待用户明确恢复。
      const run: Active = { receipts: [receipt] }
      active.set(session.sessionId, run)
      await dispatchInput(session, view, { input, receipt, goal, clientId }, run)
    } else {
      const queue = queues.get(session.sessionId) ?? []
      queue.push({ input, receipt, goal, clientId })
      queues.set(session.sessionId, queue)
      await startNext(session, view)
      if (receipt.status === 'accepted') {
        receipt.status = 'queued'
        await publishReceipt(session, receipt)
      }
    }
    return receipt
  }
  const startSwarm = (
    session: AppSession,
    view: ClientView,
    input: Omit<SubmissionInput, 'text'> & { text?: string },
    rawSwarm: SwarmCreateInput,
    operationId: string,
    clientId: string,
  ) => {
    assertSwarmSupported(session)
    const fields = record(rawSwarm, ['goal', 'title'], 'Swarm 目标')
    if (typeof fields.goal !== 'string' || !fields.goal.trim()) throw new Error('请输入 Swarm 目标')
    const goal = fields.goal.trim()
    const title = fields.title === undefined ? undefined : readString(fields.title, 'Swarm 名称', 128).trim()
    return submitInput(session, view, { ...input, text: input.text ?? `/swarm ${goal}` }, operationId, {
      clientId,
      swarm: { goal, title },
    })
  }
  async function createGoalSubmission(
    key: string,
    session: AppSession,
    view: ClientView,
    input: GoalInput,
    operationId: string,
  ): Promise<GoalStartResult> {
    if (!pi.isSessionIdle(key) || active.has(session.sessionId) || queues.get(session.sessionId)?.length)
      throw new Error('请等待当前会话停止后再创建目标')
    let inputEntryId: string | undefined
    if (input?.sourceMessageTimestamp !== undefined) {
      if (!Number.isFinite(input.sourceMessageTimestamp)) throw new Error('来源消息时间戳无效')
      const snapshot = await options.snapshot()
      const source = snapshot.messages.find(
        (message) => message.role === 'user' && message.timestamp === input.sourceMessageTimestamp,
      )
      const entries = snapshot.sessionEntries?.entries ?? []
      const byId = new Map(entries.map((entry) => [entry.id, entry]))
      let entry = snapshot.sessionEntries?.leafId ? byId.get(snapshot.sessionEntries.leafId) : undefined
      const visited = new Set<string>()
      while (entry && !visited.has(entry.id)) {
        visited.add(entry.id)
        if (entry.role === 'user' && entry.messageTimestamp === input.sourceMessageTimestamp) {
          inputEntryId = entry.id
          break
        }
        entry = entry.parentId ? byId.get(entry.parentId) : undefined
      }
      if (!source || source.role !== 'user' || !inputEntryId) throw new Error('来源消息不在当前会话分支')
      const content = source.content
      input = {
        objective: skillMessageText(
          typeof content === 'string'
            ? content
            : content
                .filter((part) => part.type === 'text')
                .map((part) => part.text)
                .join('\n'),
        ),
        sourceMessageTimestamp: input.sourceMessageTimestamp,
      }
    }
    const cleanObjective = stripLeadingGoalCommands(input.objective).trim()
    validateGoalInput({ objective: cleanObjective })
    input = { ...input, objective: cleanObjective }
    await pi.setSessionMode(key, 'default')
    const goal = await goals.start(session, input, inputEntryId)
    goalErrors.delete(session.sessionId)
    paused.delete(session.sessionId)
    try {
      const receipt = await submitInput(
        session,
        view,
        {
          text: inputEntryId
            ? 'Treat the selected existing user message as the persistent goal. Check the current state and recorded progress, then continue execution and verify the original requirements.'
            : `/goal ${goal.objective}`,
          images: input.images,
          skills: input.skills,
          mode: 'default',
          delivery: 'start',
        },
        operationId,
        { goal: inputEntryId ? goal : undefined },
      )
      return { goal, receipt }
    } catch (cause) {
      await goals.stop(session, 'paused', `首轮启动失败：${String(cause)}`)
      throw cause
    }
  }
  const stop = (ref: SessionRef, callerClientId?: string) =>
    target(
      ref,
      (key, session, view) =>
        serial(session.sessionId, async () => {
          const run = active.get(session.sessionId)
          if (run) run.cancelled = true
          for (const pending of queues.get(session.sessionId) ?? []) {
            pending.receipt.status = 'cancelled'
            await publishReceipt(session, pending.receipt)
          }
          queues.delete(session.sessionId)
          const goal = goals.get(session)
          if (goal?.status === 'active') await goals.stop(session, 'paused', '用户停止了目标执行')
          await pi.abort(key)
          if (run) await finish(session, view, run, true)
          else {
            session.status = 'interrupted'
            await publishSession(session)
          }
        }),
      callerClientId,
    )
  const sessionTargetMethods = new Set([
    'sessions.markRead',
    'sessions.markUnread',
    'sessions.configure',
    'sessions.submit',
    'swarm.create',
    'swarm.post',
    'swarm.manage',
    'sessions.stop',
    'sessions.stopTask',
    'sessions.continueTask',
    'sessions.pause',
    'sessions.resume',
    'goals.start',
    'goals.edit',
    'goals.pause',
    'goals.resume',
    'goals.clear',
    'activities.stop',
    'interaction.respond',
    'files.write',
    'files.create',
    'files.rename',
    'files.delete',
    'terminal.open',
  ])

  const mutate = <T>(
    clientId: string,
    method: string,
    args: unknown[],
    opts: MutationOptions,
    action: (operationId: string) => Promise<T>,
    options?: { ephemeral?: boolean; sessionId?: string },
  ) => {
    if (closing) return Promise.reject<T>(new Error('服务正在退出，操作未接纳'))
    if (method.startsWith('swarm.')) getSession(args[0] as SessionRef, clientId)
    let targetSessionId = options?.sessionId
    if (!targetSessionId) {
      const ref = args[0]
      if (sessionTargetMethods.has(method)) {
        if (ref && typeof ref === 'object' && 'sessionId' in ref && typeof ref.sessionId === 'string')
          targetSessionId = ref.sessionId
      } else if (method === 'sessions.cancelSubmission' && typeof ref === 'string') {
        targetSessionId = store.state.receipts.find((r) => r.operationId === ref)?.session.sessionId
      } else if (
        method.startsWith('terminal.') &&
        ref &&
        typeof ref === 'object' &&
        'terminalId' in ref &&
        typeof ref.terminalId === 'string'
      ) {
        const root = terminalRoots.get(ref.terminalId)
        if (root && 'sessionId' in root) targetSessionId = root.sessionId
      }
    }

    const session = targetSessionId ? store.state.sessions.find((s) => s.sessionId === targetSessionId) : undefined
    const isEphemeral = Boolean(options?.ephemeral || session?.temporary)
    const lifecycleWrite =
      method.startsWith('projects.') ||
      ['sessions.create', 'sessions.rename', 'sessions.setPinned', 'sessions.delete'].includes(method)
    return store.mutate(
      clientId,
      opts?.idempotencyKey,
      method,
      args,
      (operationId) =>
        lifecycleWrite ? serial('workspace-management', () => action(operationId)) : action(operationId),
      {
        ephemeral: isEphemeral,
        sessionId: targetSessionId,
      },
    )
  }
  const projectProjection = (project: AppProject): AppProject => ({
    ...structuredClone(project),
    pinned: options.lifecycle.getPinnedPaths().includes(project.cwd),
  })
  function runtimeSummaryIndex() {
    return new Map(
      pi
        .getRuntimeSessions()
        .flatMap((summary) => [[summary.id, summary] as const, [fileKey(summary.path), summary] as const]),
    )
  }
  function projectSessions(sessions: AppSession[]) {
    const summaries = runtimeSummaryIndex()
    return sessions.map((session) => sessionProjection(session, summaries))
  }
  function sessionProjection(session: AppSession, summaries = runtimeSummaryIndex()): AppSession {
    const paths = options.lifecycle.getPinnedPaths()
    const key = runtime.get(session.sessionId)?.sessionKey
    const summary =
      summaries.get(key ?? '') ?? (session.sessionFile ? summaries.get(fileKey(session.sessionFile)) : undefined)
    const binding = key && pi.hasSession(key) ? pi.readSessionBinding(key) : undefined
    const sessionRuleCount = binding?.state.sessionRuleCount
    const presetSource = binding?.presetSource
    const projected: ManagedSession = structuredClone(session)
    delete projected.pinnedRuntimeKey
    delete projected.managedDraft
    delete projected.draftServiceTiers
    return {
      ...projected,
      ...(sessionRuleCount !== undefined ? { sessionRuleCount } : {}),
      ...(presetSource !== undefined ? { presetSource } : {}),
      phase: summary?.phase ?? 'idle',
      status: summary?.running ? 'running' : projected.status === 'interrupted' ? 'interrupted' : 'idle',
      pinned: Boolean(
        paths.includes(`session:${session.sessionId}`) ||
        (session.sessionFile && paths.includes(session.sessionFile)) ||
        (key && paths.includes(key)),
      ),
    }
  }
  const assertManagedSession = (session: AppSession) => {
    if (session.temporary) throw new Error('临时会话由所属客户端管理，不支持此操作')
  }
  const publishProject = async (project: AppProject, reason: string) => {
    await store.publish({ type: 'resync', projectId: project.projectId, value: { reason: `project-${reason}` } })
    options.lifecycle.changed()
  }
  const previewProject = async (project: AppProject) => options.lifecycle.previewProject(project.cwd)
  const deletionRevision = (project: AppProject, paths: string[]) =>
    createHash('sha256')
      .update(
        JSON.stringify([
          project.projectId,
          [...new Set(paths)].sort(),
          store.state.sessions
            .filter((item) => item.project?.projectId === project.projectId)
            .map((item) => item.sessionId)
            .sort(),
        ]),
      )
      .digest('hex')
  const registerProject = (
    clientId: string,
    method: string,
    input: { cwd: string; name?: string },
    opts: MutationOptions,
  ) =>
    mutate(clientId, method, [input], opts, async () => {
      record(input, ['cwd', 'name'], '项目参数')
      if (typeof input.cwd !== 'string' || !path.isAbsolute(input.cwd) || input.cwd.includes('\0'))
        throw new Error('项目目录必须是有效绝对路径')
      const name = input.name === undefined ? undefined : parseName(input.name)
      const cwd = await projects.validateDirectory(input.cwd)
      pi.assertWorkspaceAvailable(cwd)
      const registered = await projects.register(cwd)
      if (name) await options.lifecycle.renameProject(registered.cwd, name)
      const project = (await projectFor(registered.cwd))!
      project.name = name ?? registered.name
      await store.saveProject(project)
      await publishProject(project, 'updated')
      return projectProjection(project)
    })
  const requireSchedules = () => {
    if (!options.schedules) throw new Error('当前服务不支持定时任务')
    return options.schedules
  }
  const apiFor = (clientId: string, contextReader?: SessionRef): HostApi => ({
    imageGeneration: options.imageGeneration,
    models: options.models,
    memory: options.memory
      ? {
          status: () => options.memory!.status(),
          list: (query) => options.memory!.list(query),
          get: (id) => options.memory!.get(id),
          configure: (patch, revision, opts) =>
            options.memory!.configure(patch, revision, memoryMutation(clientId, opts)),
          create: (input, epoch, opts) => options.memory!.create(input, epoch, memoryMutation(clientId, opts)),
          update: (id, input, revision, opts) =>
            options.memory!.update(id, input, revision, memoryMutation(clientId, opts)),
          remove: (id, revision, opts) => options.memory!.remove(id, revision, memoryMutation(clientId, opts)),
          clear: (revision, opts) => options.memory!.clear(revision, memoryMutation(clientId, opts)),
          stop: (id, opts) => options.memory!.stop(id, memoryMutation(clientId, opts)),
          retry: (id, opts) => options.memory!.retry(id, memoryMutation(clientId, opts)),
        }
      : undefined,
    contextWindow: options.contextWindow
      ? {
          list: (ref, query) => {
            prepareContextSession(ref, clientId, contextReader)
            return options.contextWindow!.list(ref, query)
          },
          get: (ref, id) => {
            prepareContextSession(ref, clientId, contextReader)
            return options.contextWindow!.get(ref, id)
          },
          item: (ref, query) => {
            prepareContextSession(ref, clientId, contextReader)
            return options.contextWindow!.item(ref, query)
          },
          reply: (ref, id) => {
            prepareContextSession(ref, clientId, contextReader)
            return options.contextWindow!.reply(ref, id)
          },
          piece: (ref, query) => {
            prepareContextSession(ref, clientId, contextReader)
            return options.contextWindow!.piece(ref, query)
          },
          image: (ref, query) => {
            prepareContextSession(ref, clientId, contextReader)
            return options.contextWindow!.image(ref, query)
          },
        }
      : undefined,
    capabilities: async () => ({
      hostId,
      fileOperations: ['preview', 'search', 'write', 'create', 'rename', 'delete', 'watch'],
      features: [
        'system-tools',
        browserInteractionFeature,
        browserOwnershipFeature,
        browserHandoffResumeFeature,
        browserBatchExtendedFeature,
        browserRunFeature,
        browserProfilesFeature,
        browserDailyChromeFeature,
        ...(options.visualizations ? (['visualize', 'visualize-runtime'] as const) : []),
        ...(options.imageGeneration ? ['image-generation' as const] : []),
        ...(options.models ? ['models' as const] : []),
        ...(options.contextWindow ? ['context-window' as const] : []),
        ...(options.memory ? ['memory' as const] : []),
        ...(options.schedules ? ['schedules' as const] : []),
        'projects',
        'project-management',
        'sessions',
        'session-management',
        'session-attention',
        'messages',
        'files',
        'git',
        'git-availability',
        'git-branch-switch-in-place',
        'interaction',
        'permission-approval',
        'permission-rules',
        'swarm',
        'swarm-task-retry',
        'agents',
        'plans',
        'goals',
        ...(options.activities ? ['activities' as const] : []),
        ...(options.workspace.terminalSupported ? ['terminal' as const] : []),
        ...(options.workspace.terminal.list ? ['terminal-list' as const] : []),
      ],
    }),
    schedules: {
      list: () => requireSchedules().list(),
      get: (ref) => requireSchedules().get(ref),
      create: (input, opts) =>
        mutate(clientId, 'schedules.create', [input], opts, () => requireSchedules().create(input)),
      update: (ref, input, opts) =>
        mutate(clientId, 'schedules.update', [ref, input], opts, () => requireSchedules().update(ref, input)),
      pause: (ref, opts) => mutate(clientId, 'schedules.pause', [ref], opts, () => requireSchedules().pause(ref)),
      resume: (ref, opts) => mutate(clientId, 'schedules.resume', [ref], opts, () => requireSchedules().resume(ref)),
      delete: (ref, opts) => mutate(clientId, 'schedules.delete', [ref], opts, () => requireSchedules().delete(ref)),
      runNow: (ref, opts) => mutate(clientId, 'schedules.runNow', [ref], opts, () => requireSchedules().runNow(ref)),
      stopRun: (ref, opts) => mutate(clientId, 'schedules.stopRun', [ref], opts, () => requireSchedules().stopRun(ref)),
      runs: (ref, input) => requireSchedules().runs(ref, input),
      markRead: (ref, runId, opts) =>
        mutate(clientId, 'schedules.markRead', [ref, runId], opts, () => requireSchedules().markRead(ref, runId)),
      resetSession: (ref, opts) =>
        mutate(clientId, 'schedules.resetSession', [ref], opts, () => requireSchedules().resetSession(ref)),
      draftFromPrompt: (input) => requireSchedules().draftFromPrompt(input),
    },
    permissions: options.permissions
      ? {
          rules: () => options.permissions!.rules(),
          addRule: (rule, expectedRevision, opts) => {
            const revision = expectedRevision === null ? undefined : expectedRevision
            return mutate(clientId, 'permissions.addRule', [rule, revision], opts, () =>
              options.permissions!.addRule(rule, { expectedRevision: revision, idempotencyKey: opts.idempotencyKey }),
            )
          },
          removeRule: (id, expectedRevision, opts) => {
            const revision = expectedRevision === null ? undefined : expectedRevision
            return mutate(clientId, 'permissions.removeRule', [id, revision], opts, () =>
              options.permissions!.removeRule(id, { expectedRevision: revision, idempotencyKey: opts.idempotencyKey }),
            )
          },
          addNetworkRule: (rule, expectedRevision, opts) => {
            const revision = expectedRevision === null ? undefined : expectedRevision
            return mutate(clientId, 'permissions.addNetworkRule', [rule, revision], opts, () =>
              options.permissions!.addNetworkRule(rule, {
                expectedRevision: revision,
                idempotencyKey: opts.idempotencyKey,
              }),
            )
          },
          removeNetworkRule: (id, expectedRevision, opts) => {
            const revision = expectedRevision === null ? undefined : expectedRevision
            return mutate(clientId, 'permissions.removeNetworkRule', [id, revision], opts, () =>
              options.permissions!.removeNetworkRule(id, {
                expectedRevision: revision,
                idempotencyKey: opts.idempotencyKey,
              }),
            )
          },
          projectOverrides: () => options.permissions!.projectOverrides(),
          setProjectOverride: (cwd, preset, expectedRevision, opts) => {
            const revision = expectedRevision === null ? undefined : expectedRevision
            return mutate(clientId, 'permissions.setProjectOverride', [cwd, preset, revision], opts, () =>
              options.permissions!.setProjectOverride(cwd, preset, {
                expectedRevision: revision,
                idempotencyKey: opts.idempotencyKey,
              }),
            )
          },
          sandboxCapability: () => options.permissions!.sandboxCapability(),
        }
      : undefined,
    plugins: {
      getDefaultAgentPlugins: () => options.defaultAgentPlugins.getDefaultAgentPlugins(),
      setDefaultAgentPlugins: (ids, opts) =>
        mutate(clientId, 'plugins.setDefaultAgentPlugins', [ids], opts, () =>
          options.defaultAgentPlugins.setDefaultAgentPlugins(ids, opts),
        ),
    },
    projects: {
      list: async () => store.state.projects.map(projectProjection),
      get: async (ref) => projectProjection(getProject(ref)),
      register: (input, opts) => registerProject(clientId, 'projects.register', input, opts),
      create: (input, opts) => registerProject(clientId, 'projects.create', input, opts),
      rename: (ref, name, opts) =>
        mutate(clientId, 'projects.rename', [ref, name], opts, async () => {
          const project = getProject(ref)
          const next = parseName(name)
          await options.lifecycle.renameProject(project.cwd, next)
          project.name = next
          await store.saveProject(project)
          await publishProject(project, 'updated')
          return projectProjection(project)
        }),
      setPinned: (ref, pinned, opts) =>
        mutate(clientId, 'projects.setPinned', [ref, pinned], opts, async () => {
          const project = getProject(ref)
          if (typeof pinned !== 'boolean') throw new Error('置顶值必须是布尔值')
          await options.lifecycle.setPinned(project.cwd, pinned)
          await publishProject(project, 'updated')
          return projectProjection(project)
        }),
      deletePreview: async (ref) => {
        const project = getProject(ref)
        const preview = await previewProject(project)
        return {
          revision: deletionRevision(project, preview.paths),
          sessionCount: new Set([
            ...preview.paths,
            ...store.state.sessions
              .filter((item) => !item.temporary && item.project?.projectId === project.projectId)
              .map((item) => item.sessionFile ?? runtime.get(item.sessionId)?.sessionKey ?? `draft:${item.sessionId}`),
          ]).size,
          warnings: preview.warnings,
        }
      },
      delete: (ref, input, opts) =>
        mutate(clientId, 'projects.delete', [ref, input], opts, async () => {
          record(input, ['revision'], '删除修订')
          if (typeof input.revision !== 'string' || !input.revision) throw new Error('删除需要预览修订')
          const project = getProject(ref)
          const preview = await previewProject(project)
          if (deletionRevision(project, preview.paths) !== input.revision)
            throw new Error('项目会话清单已变化，请重新预览删除')
          const result = await options.lifecycle.deleteProject(project.cwd, preview.paths)
          if (!result.errors.length) {
            for (const session of [...store.state.sessions])
              if (!session.temporary && session.project?.projectId === project.projectId)
                await store.deleteSession(session.sessionId)
            await store.deleteProject(project.projectId)
            await publishProject(project, 'deleted')
          } else options.lifecycle.changed()
          return result
        }),
    },
    sessions: {
      create: (input, opts) =>
        mutate(clientId, 'sessions.create', [input], opts, async () => {
          record(input, ['project', 'configuration', 'name'], '新会话参数')
          const name = input.name === undefined ? undefined : parseName(input.name)
          const config = input.configuration === undefined ? {} : validateConfiguration(input.configuration)
          const hostMaxPreset = options.maxPreset?.()
          if (config.accessMode !== undefined && hostMaxPreset !== undefined) {
            config.accessMode = narrowPermissionPreset(config.accessMode, hostMaxPreset)
          }
          const defaultPlugins = await options.defaultAgentPlugins.getDefaultAgentPlugins()
          options.validateAgentPlugins(config.agentPlugins ?? defaultPlugins, false)
          if (
            config.model &&
            options.models &&
            !(await options.models.list()).some(
              (model) => model.provider === config.model!.provider && model.id === config.model!.id,
            )
          )
            throw new Error('模型已不可用，请重新选择模型')
          if (input.project !== undefined) getProject(input.project)
          const cwd =
            input.project !== undefined ? getProject(input.project).cwd : await projects.createStandaloneDirectory()
          pi.assertWorkspaceAvailable(cwd)
          const session: ManagedSession = {
            hostId,
            sessionId: randomUUID(),
            managedDraft: true,
            project: input.project && { hostId, projectId: input.project.projectId },
            cwd,
            createdAt: new Date().toISOString(),
            name,
            configuration: { agentPlugins: defaultPlugins, ...config },
            status: 'idle',
          }
          await store.saveSession(session)
          try {
            const view = await resolveSession(session, false)
            if (name) await options.lifecycle.renameSession(view.sessionKey!, name)
            await sync(session, view)
            await publishSession(session)
            options.lifecycle.changed()
            return sessionProjection(session)
          } catch (cause) {
            const view = runtime.get(session.sessionId)
            if (view) {
              await options.lifecycle.deleteSession(view.sessionKey!)
              runtime.delete(session.sessionId)
              pi.releaseClientView(view)
            }
            await store.deleteSession(session.sessionId)
            throw cause
          }
        }),
      list: async (input = {}) => {
        record(input, ['project'], '会话筛选')
        if (input?.project) getProject(input.project)
        return projectSessions(
          store.state.sessions.filter(
            (item) => !item.temporary && (!input?.project || item.project?.projectId === input.project.projectId),
          ),
        )
      },
      get: async (ref) => sessionProjection(getSession(ref, clientId, contextReader)),
      rename: (ref, name, opts) =>
        mutate(clientId, 'sessions.rename', [ref, name], opts, async () => {
          const session = getSession(ref, clientId)
          assertManagedSession(session)
          const next = parseName(name)
          const view = await resolveSession(session)
          const binding = pi.readSessionBinding(view.sessionKey!)
          const targetPath = binding.historySaved && binding.sessionFile ? binding.sessionFile : view.sessionKey!
          await options.lifecycle.renameSession(targetPath, next)
          session.name = next
          await store.saveSession(session)
          await publishSession(session)
          options.lifecycle.changed()
          return sessionProjection(session)
        }),
      setPinned: (ref, pinned, opts) =>
        mutate(clientId, 'sessions.setPinned', [ref, pinned], opts, async () => {
          const session = getSession(ref, clientId)
          assertManagedSession(session)
          if (typeof pinned !== 'boolean') throw new Error('置顶值必须是布尔值')
          const view = await resolveSession(session)
          const key = view.sessionKey!
          const targetPath = session.sessionFile ?? key
          const previousPinKey = (session as ManagedSession).pinnedRuntimeKey
          await options.lifecycle.setPinned(
            targetPath,
            pinned,
            [key, ...(previousPinKey ? [previousPinKey] : [])],
            [`session:${session.sessionId}`],
          )
          if (pinned) (session as ManagedSession).pinnedRuntimeKey = key
          else delete (session as ManagedSession).pinnedRuntimeKey
          await store.saveSession(session)
          await publishSession(session)
          options.lifecycle.changed()
          return sessionProjection(session)
        }),
      delete: (ref, opts) =>
        mutate(clientId, 'sessions.delete', [ref], opts, async () => {
          const session = getSession(ref, clientId)
          assertManagedSession(session)
          const view = await resolveSession(session)
          const binding = pi.readSessionBinding(view.sessionKey!)
          const targetPath = binding.historySaved && binding.sessionFile ? binding.sessionFile : view.sessionKey!
          const result = await options.lifecycle.deleteSession(targetPath)
          options.lifecycle.changed()
          return result
        }),
      attention: (ref) => options.sessionAttention.get(getSession(ref, clientId, contextReader)),
      markRead: (ref, observed, opts) =>
        mutate(clientId, 'sessions.markRead', [ref, observed], opts, () =>
          options.sessionAttention.markRead(getSession(ref, clientId), observed),
        ),
      markUnread: (ref, opts) =>
        mutate(clientId, 'sessions.markUnread', [ref], opts, () =>
          options.sessionAttention.markUnread(getSession(ref, clientId)),
        ),
      snapshot: (ref) =>
        readTarget(
          ref,
          async (_key, session) => ({ ...(await readSnapshot(session)), controlCursor: store.read().cursor }),
          clientId,
          contextReader,
        ),
      history: (ref, input) =>
        readTarget(
          ref,
          async (_key, session) => {
            const offset = input?.offset ?? 0
            const limit = input?.limit ?? 100
            if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 500)
              throw new Error('历史分页参数无效')
            const history = await readHistoryFor(session)
            const totalMessages = history.messages.length
            return {
              ...history,
              messages: history.messages.slice(offset, offset + limit),
              totalMessages,
              nextOffset: offset + limit < totalMessages ? offset + limit : undefined,
            }
          },
          clientId,
          contextReader,
        ),
      messages: (ref, input = {}) =>
        readTarget(
          ref,
          async (_key, session) => {
            const limit = input.limit ?? 100
            let offset = input.offset ?? 0
            if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500 || !Number.isSafeInteger(offset) || offset < 0)
              throw new ControlError('invalid-input', '消息分页参数无效')
            const history = await readHistoryFor(session)
            const leafId = 'sessionEntries' in history ? (history.sessionEntries?.leafId ?? null) : null
            const branchRevision = createHash('sha256')
              .update(
                JSON.stringify([
                  ref.sessionId,
                  leafId,
                  'sessionEntries' in history
                    ? history.sessionEntries?.entries.map((entry) => [entry.id, entry.parentId, entry.type])
                    : [],
                  history.messages.map((m) => m.sourceEntry),
                ]),
              )
              .digest('hex')
            if (input.cursor) {
              let cursor: { sessionId?: string; revision?: string; offset?: number }
              try {
                cursor = JSON.parse(Buffer.from(input.cursor, 'base64url').toString())
              } catch {
                throw new ControlError('stale-cursor', '消息游标无效')
              }
              if (
                cursor.sessionId !== ref.sessionId ||
                cursor.revision !== branchRevision ||
                !Number.isSafeInteger(cursor.offset) ||
                cursor.offset! < 0
              )
                throw new ControlError('stale-cursor', '消息分支已变化，请重新读取')
              offset = cursor.offset!
            }
            const messages = history.messages.flatMap((m) => {
              const projected = projectUiMessage(m, ref)
              return projected?.ref ? [projected] : []
            })
            const nextOffset = offset + limit < messages.length ? offset + limit : undefined
            return {
              messages: messages.slice(offset, offset + limit),
              totalMessages: messages.length,
              nextOffset,
              nextCursor:
                nextOffset === undefined
                  ? undefined
                  : Buffer.from(
                      JSON.stringify({ sessionId: ref.sessionId, revision: branchRevision, offset: nextOffset }),
                    ).toString('base64url'),
              branchRevision,
              leafId,
            }
          },
          clientId,
          contextReader,
        ),
      message: (ref, input) =>
        readTarget(
          ref,
          async (_key, session) => {
            const history = await readHistoryFor(session)
            const message = history.messages.find((m) => m.sourceEntry?.id === input.entryId)
            const projected = message && projectUiMessage(message, ref)
            if (!projected?.ref) throw new ControlError('message-not-found', '消息不存在于当前分支')
            return projected
          },
          clientId,
          contextReader,
        ),
      image: (ref, image, size) =>
        readTarget(
          ref,
          async (_key, session) =>
            readSessionImage(ref, image, size, async (entryId) => {
              const { file, historySaved } = sessionHistoryOwner(session)
              if (file && historySaved !== false)
                return readSessionBranchMessage(file, entryId, paths.sessionHistoryCacheDirectory)
              const history = await readHistoryFor(session)
              return history.messages.find((message) => message.sourceEntry?.id === entryId)
            }),
          clientId,
          contextReader,
        ),
      configure: (ref, config, opts) =>
        mutate(clientId, 'sessions.configure', [ref, config], opts, () =>
          target(
            ref,
            (key, session, view) =>
              serial(session.sessionId, async () => {
                validateConfiguration(config)
                const current = pi.readSessionBinding(key)
                const policyChanged =
                  (config?.accessMode !== undefined && config.accessMode !== current.accessMode) ||
                  (config?.mode !== undefined && config.mode !== current.state.mode)
                const otherChanged =
                  (config?.model !== undefined &&
                    (config.model?.provider !== current.state.model?.provider ||
                      config.model?.id !== current.state.model?.id)) ||
                  (config?.serviceTier !== undefined &&
                    config.serviceTier !== modelServiceTier(current.state.model, current.state.modelServiceTiers)) ||
                  (config?.thinkingLevel !== undefined && config.thinkingLevel !== current.state.thinkingLevel) ||
                  (config?.agentPlugins !== undefined &&
                    JSON.stringify(config.agentPlugins) !== JSON.stringify(session.configuration.agentPlugins ?? []))
                if (policyChanged && otherChanged) throw new Error('权限或任务模式请与模型、思考强度和插件选择分开保存')
                await configure(session, view, config)
                await publishSession(session)
                options.lifecycle.changed()
                return sessionProjection(session)
              }),
            clientId,
          ),
        ),
      resetPermissionPreset: (ref, opts) =>
        mutate(clientId, 'sessions.resetPermissionPreset', [ref], opts, () =>
          target(
            ref,
            (key, session, view) =>
              serial(session.sessionId, async () => {
                const policy = await pi.resetSessionPermissionPreset(key)
                await sync(session, view)
                await publishSession(session)
                options.lifecycle.changed()
                return policy
              }),
            clientId,
          ),
        ),
      clearSessionPermissionRules: (ref, opts) =>
        mutate(clientId, 'sessions.clearSessionPermissionRules', [ref], opts, () =>
          target(
            ref,
            (key, session) =>
              serial(session.sessionId, async () => {
                const result = await pi.clearSessionPermissionRules(key)
                await publishSession(session)
                options.lifecycle.changed()
                return result
              }),
            clientId,
          ),
        ),
      submit: (ref, input, opts) =>
        mutate(clientId, 'sessions.submit', [ref, input], opts, async (operationId) => {
          const command = !input?.plan && typeof input?.text === 'string' ? parseGoalCommand(input.text) : undefined
          if (command && command.action !== 'start') {
            const session = getSession(ref, clientId)
            if (input.accessRevision !== undefined) {
              const view = await resolveSession(session)
              getSession(ref, clientId)
              pi.assertExecutionPolicyRevision(view.sessionKey!, input.accessRevision)
            }
            if (command.action !== 'open') {
              const goal = goals.get(session)
              if (!goal) throw new Error('当前会话没有目标')
              const method = command.action === 'edit' ? 'pause' : command.action
              await apiFor(clientId).goals[method](ref, goal, { idempotencyKey: `${operationId}:goal-control` })
            }
            const receipt: SubmissionReceipt = {
              operationId,
              submissionId: randomUUID(),
              session: { hostId, sessionId: ref.sessionId },
              delivery: input.delivery,
              status: 'completed',
            }
            store.state.receipts.push(receipt)
            await publishReceipt(session, receipt)
            return receipt
          }
          return target(
            ref,
            (key, session, view) =>
              serial(session.sessionId, async () => {
                const command = input.plan ? undefined : parseGoalCommand(input.text)
                if (command) {
                  pi.assertExecutionPolicyRevision(key, input.accessRevision)
                  if (command.action !== 'start') throw new Error('纯目标命令请使用目标控制接口')
                  return (
                    await createGoalSubmission(
                      key,
                      session,
                      view,
                      {
                        objective: command.objective,
                        images: input.images,
                        skills: input.skills,
                      },
                      operationId,
                    )
                  ).receipt
                }
                const swarm = input.plan ? undefined : parseSwarmCommand(input.text)
                if (swarm) return startSwarm(session, view, input, swarm, operationId, clientId)
                return submitInput(session, view, input, operationId, { clientId })
              }),
            clientId,
          )
        }),
      stop: (ref, opts) => mutate(clientId, 'sessions.stop', [ref], opts, () => stop(ref, clientId)),
      stopTask: (ref, opts) =>
        mutate(clientId, 'sessions.stopTask', [ref], opts, () =>
          target(
            ref,
            (key, session, view) =>
              serial(session.sessionId, async () => {
                const run = active.get(session.sessionId)
                if (run) run.cancelled = true
                const goal = goals.get(session)
                if (goal?.status === 'active') await goals.stop(session, 'paused', '用户停止了目标执行')
                paused.add(session.sessionId)
                for (const pending of queues.get(session.sessionId) ?? []) pending.stopped = true
                await pi.stopTask(key)
                if (run) await finish(session, view, run, true)
                else {
                  session.status = 'interrupted'
                  await publishSession(session)
                }
              }),
            clientId,
          ),
        ),
      continueTask: (ref, configuration, opts) =>
        mutate(clientId, 'sessions.continueTask', [ref, configuration], opts, () =>
          target(
            ref,
            (key, session, view) =>
              serial(session.sessionId, async () => {
                if (goals.get(session)?.status === 'paused') throw new Error('目标已暂停，请使用目标恢复操作')
                if (!pi.isSessionIdle(key, true) || pi.getSessionContext(key).state.isPaused)
                  throw new Error('当前任务仍在执行或暂停中')
                await pi.continueStopped(key, configuration ?? undefined)
                session.status = 'running'
                await publishSession(session)
                await sync(session, view)
              }),
            clientId,
          ),
        ),
      pause: (ref, opts) =>
        mutate(clientId, 'sessions.pause', [ref], opts, () =>
          target(
            ref,
            async (key, session) => {
              paused.add(session.sessionId)
              await pi.pause(key)
            },
            clientId,
          ),
        ),
      resume: (ref, opts) =>
        mutate(clientId, 'sessions.resume', [ref], opts, () =>
          target(
            ref,
            (key, session, view) =>
              serial(session.sessionId, async () => {
                await pi.resume(key)
                for (const pending of queues.get(session.sessionId) ?? []) pending.stopped = false
                paused.delete(session.sessionId)
                await startNext(session, view)
              }),
            clientId,
          ),
        ),
      receipt: async (id) => {
        const receipt = store.state.receipts.find((item) => item.operationId === id)
        if (!receipt) throw new Error('提交回执不存在')
        getSession(receipt.session, clientId, contextReader)
        return structuredClone(receipt)
      },
      submissions: async (ref) => {
        getSession(ref, clientId, contextReader)
        return structuredClone(store.state.receipts.filter((item) => item.session.sessionId === ref.sessionId))
      },
      cancelSubmission: (id, opts) => {
        const receipt = store.state.receipts.find((item) => item.operationId === id)
        if (!receipt) throw new Error('提交回执不存在')
        const session = getSession(receipt.session, clientId)
        return mutate(
          clientId,
          'sessions.cancelSubmission',
          [id],
          opts,
          async () => {
            await serial(receipt.session.sessionId, async () => {
              if (receipt.status === 'cancelled') return
              if (receipt.status !== 'queued') throw new Error('只能撤销排队提交；已投递的任务请停止会话')
              queues.set(
                receipt.session.sessionId,
                (queues.get(receipt.session.sessionId) ?? []).filter((item) => item.receipt.operationId !== id),
              )
              receipt.status = 'cancelled'
              await publishReceipt(session, receipt)
            })
          },
          session.temporary ? { ephemeral: true } : undefined,
        )
      },
    },
    events: {
      read: async (input = {}) => {
        const page = store.read(input ?? {})
        return {
          ...page,
          events: page.events.filter((event) => {
            const sessionId = event.sessionId
            if (!sessionId) return true
            const session = store.state.sessions.find((s) => s.sessionId === sessionId)
            if (session?.temporary && session.ownerClientId) {
              return (
                clientId === 'host-internal' ||
                session.ownerClientId === clientId ||
                (contextReader?.hostId === hostId && contextReader.sessionId === session.sessionId)
              )
            }
            return true
          }),
        }
      },
      subscribe: async (input, callback) => {
        if (input.sessionId) {
          const session = store.state.sessions.find((s) => s.sessionId === input.sessionId)
          if (
            session?.temporary &&
            session.ownerClientId &&
            clientId !== 'host-internal' &&
            session.ownerClientId !== clientId
          ) {
            throw new Error('无权订阅其他窗口的临时会话')
          }
        }
        const unsubscribe = store.subscribe(input, callback, clientId)
        clearClientWatchReleaseTimer(clientId)
        clientControlSubscribers.set(clientId, (clientControlSubscribers.get(clientId) ?? 0) + 1)
        let activeSub = true
        return () => {
          if (!activeSub) return
          activeSub = false
          unsubscribe()
          const remaining = (clientControlSubscribers.get(clientId) ?? 1) - 1
          if (remaining <= 0) {
            clientControlSubscribers.delete(clientId)
            scheduleClientWatchRelease(clientId)
          } else {
            clientControlSubscribers.set(clientId, remaining)
          }
        }
      },
    },
    files: {
      ...options.workspace.files,
      list: (ref, rel) => {
        assertSessionAccess(ref, clientId, contextReader)
        return options.workspace.files.list(ref, rel)
      },
      read: (ref, rel) => {
        assertSessionAccess(ref, clientId, contextReader)
        return options.workspace.files.read(ref, rel)
      },
      preview: (ref, rel, size) => {
        assertSessionAccess(ref, clientId, contextReader)
        return options.workspace.files.preview(ref, rel, size)
      },
      search: (ref, input) => {
        assertSessionAccess(ref, clientId, contextReader)
        return options.workspace.files.search(ref, input)
      },
      write: (ref, input, opts) => {
        assertSessionAccess(ref, clientId, contextReader)
        return mutate(clientId, 'files.write', [ref, input], opts, () =>
          options.workspace.files.write(ref, input, opts),
        )
      },
      create: (ref, input, opts) => {
        assertSessionAccess(ref, clientId, contextReader)
        return mutate(clientId, 'files.create', [ref, input], opts, () =>
          options.workspace.files.create(ref, input, opts),
        )
      },
      rename: (ref, input, opts) => {
        assertSessionAccess(ref, clientId, contextReader)
        return mutate(clientId, 'files.rename', [ref, input], opts, () =>
          options.workspace.files.rename(ref, input, opts),
        )
      },
      delete: (ref, input, opts) => {
        assertSessionAccess(ref, clientId, contextReader)
        return mutate(clientId, 'files.delete', [ref, input], opts, () =>
          options.workspace.files.delete(ref, input, opts),
        )
      },
      watch: async (ref) => {
        assertHost(ref)
        assertSessionAccess(ref, clientId, contextReader)
        clearClientWatchReleaseTimer(clientId)
        if ('projectId' in ref) {
          const project = getProject(ref)
          return fileWatcher.watch(clientId, { root: ref, cwd: project.cwd, projectId: project.projectId })
        }
        const session = getSession(ref, clientId, contextReader)
        return fileWatcher.watch(clientId, {
          root: ref,
          cwd: session.cwd,
          sessionId: session.sessionId,
          projectId: session.project?.projectId,
        })
      },
      unwatch: async (watchId) => {
        fileWatcher.unwatch(clientId, watchId)
      },
    },
    terminal: {
      list: async (root) => {
        if (root) assertSessionAccess(root, clientId, contextReader)
        const entries = (await options.workspace.terminal.list?.(root)) ?? []
        return entries.filter((entry) => {
          try {
            assertSessionAccess(entry.root, clientId, contextReader)
            return true
          } catch {
            return false
          }
        })
      },
      open: (ref, input, opts) => {
        assertSessionAccess(ref, clientId, contextReader)
        return mutate(clientId, 'terminal.open', [ref, input], opts, async () => {
          const snapshot = await options.workspace.terminal.open(ref, input, opts)
          terminalRoots.set(snapshot.terminalId, ref)
          return snapshot
        })
      },
      attach: (ref) => {
        assertTerminalAccess(ref, clientId, contextReader)
        return options.workspace.terminal.attach(ref)
      },
      input: (ref, data, opts) => {
        assertTerminalAccess(ref, clientId, contextReader)
        return mutate(clientId, 'terminal.input', [ref, data], opts, () =>
          options.workspace.terminal.input(ref, data, opts),
        )
      },
      resize: (ref, size, opts) => {
        assertTerminalAccess(ref, clientId, contextReader)
        return mutate(clientId, 'terminal.resize', [ref, size], opts, () =>
          options.workspace.terminal.resize(ref, size, opts),
        )
      },
      close: (ref, opts) => {
        assertTerminalAccess(ref, clientId, contextReader)
        return mutate(clientId, 'terminal.close', [ref], opts, async () => {
          const result = await options.workspace.terminal.close(ref, opts)
          terminalRoots.delete(ref.terminalId)
          return result
        })
      },
    },
    git: {
      availability: (ref) => gitAvailability(ref, clientId, contextReader),
      turnChangeSummaries: (ref, entryIds) =>
        readTarget(
          ref,
          async (_key, session) => {
            if (!Array.isArray(entryIds) || entryIds.length > 200 || entryIds.some((id) => typeof id !== 'string'))
              throw new Error('变更轮次参数无效')
            const file = sessionHistoryOwner(session).file
            return file ? readTurnChangeSummaries(file, entryIds) : []
          },
          clientId,
          contextReader,
        ),
      turnFile: (ref, entryId, filePath) =>
        readTarget(
          ref,
          async (_key, session) => {
            const file = sessionHistoryOwner(session).file
            if (!file) throw new Error('本轮未保存历史内容')
            return readTurnChangeFile(file, entryId, filePath)
          },
          clientId,
          contextReader,
        ),
      undoTurn: (ref, entryId, opts) =>
        mutate(clientId, 'git.undoTurn', [ref, entryId], opts, () =>
          target(
            ref,
            (key, session) =>
              serial(session.sessionId, async () => {
                const context = pi.getSessionContext(key)
                if (context.accessMode === 'read-only') throw new Error('只读权限不允许撤销文件变更')
                if (!context.sessionFile) throw new Error('会话尚未保存变更记录')
                if (!options.withFileUndo) throw new Error('当前服务不支持撤销文件变更')
                await options.withFileUndo(context.cwd, async () => {
                  await undoTurnChanges(context.sessionFile!, entryId, context.cwd, context.accessMode === 'turbo')
                  invalidateGitAvailability(session.sessionId)
                })
              }),
            clientId,
          ),
        ),
      environment: async (ref) => getGitEnvironment(await resolveRoot(ref, clientId)),
      review: async (ref, query) => getGitReview(await resolveRoot(ref, clientId), query),
      reviewFile: async (ref, input) => getGitReviewFile(await resolveRoot(ref, clientId), input),
      reviewOptions: async (ref, input) => getGitReviewOptions(await resolveRoot(ref, clientId), input),
      snapshot: async (ref) => getGitSnapshot(await resolveRoot(ref, clientId)),
      diff: async (ref, input) =>
        getGitDiff(await resolveRoot(ref, clientId), input.path, input.kind ?? (input.staged ? 'staged' : 'unstaged')),
    },
    interaction: {
      respond: (ref, input, opts) =>
        mutate(clientId, 'interaction.respond', [ref, input], opts, () =>
          target(
            ref,
            async (key) => {
              if (input.agentId) {
                const agents = await collaboration.getAgents(key)
                const agent = agents.find((item) => item.agentId === input.agentId)
                if (!agent) throw new Error('Agent 不属于目标会话')
                await collaboration.respondExtensionUI(agent.sessionKey, input.requestId, input.response)
              } else await pi.respondExtensionUI(key, input.requestId, input.response)
            },
            clientId,
          ),
        ),
    },
    swarm: {
      get: (ref, teamId) =>
        readTarget(
          ref,
          (_key, session) => {
            assertSwarmSupported(session)
            return collaboration.swarmSnapshot(
              session.sessionId,
              teamId === undefined || teamId === null ? undefined : readString(teamId, '团队 ID', 128),
            )
          },
          clientId,
          contextReader,
        ),
      read: (ref, input) =>
        readTarget(
          ref,
          (_key, session) => {
            assertSwarmSupported(session)
            return collaboration.swarmEvents(session.sessionId, input)
          },
          clientId,
          contextReader,
        ),
      create: async (ref, input, opts) => {
        const result = await mutate(clientId, 'swarm.create', [ref, input], opts, (operationId) =>
          target(
            ref,
            (_key, session, view) =>
              serial(session.sessionId, async () => {
                const receipt = await startSwarm(session, view, { delivery: 'start' }, input, operationId, clientId)
                const snapshot = await collaboration.swarmSnapshot(session.sessionId)
                if (!snapshot) throw new Error('当前会话没有 Swarm 团队')
                return { receipt, snapshot }
              }),
            clientId,
          ),
        )
        // Host 在保存回执后中断时，重试只读取已提交的团队。
        const snapshot = result.snapshot ?? (await apiFor(clientId, contextReader).swarm?.get(ref))
        if (!snapshot) throw new Error('当前会话没有 Swarm 团队')
        return snapshot
      },
      post: (ref, teamId, input, opts) =>
        mutate(clientId, 'swarm.post', [ref, teamId, input], opts, (operationId) =>
          target(
            ref,
            async (key, session) => {
              assertSwarmSupported(session)
              await options.bindRoot(key, { hostId, sessionId: session.sessionId })
              return collaboration.postSwarm(key, readString(teamId, '团队 ID', 128), input, {
                clientId,
                idempotencyKey: operationId,
              })
            },
            clientId,
          ),
        ),
      manage: (ref, teamId, input, opts) =>
        mutate(clientId, 'swarm.manage', [ref, teamId, input], opts, (operationId) =>
          target(
            ref,
            async (key, session) => {
              assertSwarmSupported(session)
              await options.bindRoot(key, { hostId, sessionId: session.sessionId })
              return collaboration.manageSwarm(key, readString(teamId, '团队 ID', 128), input, {
                clientId,
                idempotencyKey: operationId,
              })
            },
            clientId,
          ),
        ),
      memberHistory: (ref, teamId, memberId) =>
        readTarget(
          ref,
          (_key, session) => {
            assertSwarmSupported(session)
            return collaboration.swarmMemberHistory(
              session.sessionId,
              readString(teamId, '团队 ID', 128),
              readString(memberId, '成员 ID', 128),
            )
          },
          clientId,
          contextReader,
        ),
    },
    agents: {
      list: (ref) =>
        readTarget(
          ref,
          async (_key, session) =>
            (await collaboration.peekCollaboration?.(runtime.get(session.sessionId)?.sessionKey, session.sessionFile))
              ?.agents ?? [],
          clientId,
          contextReader,
        ),
      get: async (id) => {
        const rootKey = collaboration.rootSessionKey(id)
        if (rootKey) {
          const rootSession = store.state.sessions.find((s) => runtime.get(s.sessionId)?.sessionKey === rootKey)
          if (rootSession) {
            getSession(rootSession, clientId, contextReader)
          } else if (collaboration.isTemporarySession?.(rootKey)) {
            throw new Error('会话不存在或已关闭')
          }
        }
        if (!collaboration.peekAgentSnapshot) throw new Error('当前服务不支持只读子代理快照')
        return collaboration.peekAgentSnapshot(id)
      },
      stop: async (id, opts) => {
        const rootKey = collaboration.rootSessionKey(id)
        let rootSession: AppSession | undefined
        if (rootKey) {
          rootSession = store.state.sessions.find((s) => runtime.get(s.sessionId)?.sessionKey === rootKey)
          if (rootSession) {
            getSession(rootSession, clientId, contextReader)
          } else if (collaboration.isTemporarySession?.(rootKey)) {
            throw new Error('会话不存在或已关闭')
          }
        }
        return mutate(clientId, 'agents.stop', [id], opts, () => collaboration.interruptAgent(id), {
          ephemeral: rootSession?.temporary,
          sessionId: rootSession?.sessionId,
        })
      },
    },
    activities: {
      list: async (ref) => {
        getSession(ref, clientId, contextReader)
        if (!options.activities) throw new Error('当前服务不支持活动服务')
        const cursor = store.read().cursor
        return { ...options.activities.list(ref), cursor }
      },
      logs: async (ref, id) => {
        getSession(ref, clientId, contextReader)
        if (!options.activities) throw new Error('当前服务不支持活动服务')
        return options.activities.logs(ref, id)
      },
      stop: (ref, id, opts) =>
        mutate(clientId, 'activities.stop', [ref, id], opts, async () => {
          getSession(ref, clientId, contextReader)
          if (!options.activities) throw new Error('当前服务不支持活动服务')
          return options.activities.stop(ref, id, '用户停止')
        }),
    },
    goals: {
      get: async (ref) => {
        getSession(ref, clientId, contextReader)
        return goals.get(ref)
      },
      start: (ref, input, opts) =>
        mutate(clientId, 'goals.start', [ref, input], opts, (operationId) =>
          target(
            ref,
            (key, session, view) =>
              serial(session.sessionId, () => createGoalSubmission(key, session, view, input, operationId)),
            clientId,
          ),
        ),
      edit: (ref, input, opts) =>
        mutate(clientId, 'goals.edit', [ref, input], opts, () =>
          target(
            ref,
            (key, session) =>
              serial(session.sessionId, async () => {
                if (!pi.isSessionIdle(key, true)) throw new Error('请等待目标完全停止后再编辑')
                return goals.edit(session, input)
              }),
            clientId,
          ),
        ),
      pause: (ref, input, opts) =>
        mutate(clientId, 'goals.pause', [ref, input], opts, async () => {
          getSession(ref, clientId)
          validateGoalControl(input)
          await goals.stop(ref, 'paused', '用户暂停了目标', input)
          await target(ref, (key) => pi.stopTask(key), clientId)
          return goals.get(ref)!
        }),
      resume: (ref, input, opts) =>
        mutate(clientId, 'goals.resume', [ref, input], opts, () =>
          target(
            ref,
            (key, session) =>
              serial(session.sessionId, async () => {
                if (
                  !pi.isSessionIdle(key, true) ||
                  pi.getSessionContext(key).state.isPaused ||
                  active.has(session.sessionId)
                )
                  throw new Error('请先结束当前执行和排队输入')
                const state = pi.getSessionContext(key).state
                if ((!state.model || state.modelSelectionRequired) && !input.configuration?.model)
                  throw new Error('请先选择可用模型')
                await pi.setSessionMode(key, 'default')
                paused.delete(session.sessionId)
                const goal = await goals.resume(session, input)
                if (input.configuration) goalNextConfiguration.set(session.sessionId, input.configuration)
                goalErrors.delete(session.sessionId)
                scheduleGoal(session)
                return goal
              }),
            clientId,
          ),
        ),
      clear: (ref, input, opts) =>
        mutate(clientId, 'goals.clear', [ref, input], opts, async () => {
          getSession(ref, clientId)
          const goal = goals.get(ref)
          if (!goal || goal.goalId !== input?.goalId || goal.revision !== input?.revision)
            throw new Error('目标已更新，请刷新后重试')
          if (goal.status === 'active') await goals.stop(ref, 'paused', '正在清除目标', input)
          await stop(ref, clientId)
          await goals.clear(ref, goals.get(ref)!)
        }),
    },
    visualizations: options.visualizations
      ? {
          list: (ref) =>
            readTarget(
              ref,
              async (key, session) => {
                const refs = await readVisualizationReferences(session)
                return Promise.all(
                  refs.map(async (reference) => {
                    const { html: _html, ...summary } = await options.visualizations!(key).read(reference, refs)
                    return summary
                  }),
                )
              },
              clientId,
              contextReader,
            ),
          get: (ref, reference) =>
            readTarget(
              ref,
              async (key, session) => {
                return options.visualizations!(key).read(reference, await readVisualizationReferences(session))
              },
              clientId,
              contextReader,
            ),
        }
      : undefined,
    plans: {
      list: (ref) =>
        readTarget(
          ref,
          async (_key, session) => (await readSnapshot(session)).planDocuments ?? [],
          clientId,
          contextReader,
        ),
    },
  })
  const api = apiFor('host-internal')
  const dispatch = async (request: HostControlRequest): Promise<HostControlResponse> => {
    try {
      if (closing) throw new Error('服务正在退出')
      if (
        !request ||
        typeof request.clientId !== 'string' ||
        !request.clientId ||
        request.clientId === 'host-internal' ||
        request.clientId.length > 128 ||
        typeof request.method !== 'string' ||
        !Array.isArray(request.args)
      )
        throw new Error('控制请求参数无效')
      if (request.hostId && request.hostId !== hostId) throw new Error('目标服务身份不匹配')
      const [group, name, ...extra] = request.method.split('.')
      const scoped = apiFor(request.clientId)
      let action: unknown
      if (request.method === 'capabilities') action = scoped.capabilities
      else if (!extra.length && Object.hasOwn(scoped, group)) {
        const domain = scoped[group as keyof HostApi]
        if (domain && typeof domain === 'object' && Object.hasOwn(domain, name))
          action = (domain as Record<string, unknown>)[name]
      }
      if (typeof action !== 'function' || (group === 'events' && name === 'subscribe'))
        throw new Error('控制接口不存在')
      const args = [...request.args]
      if (
        (['sessions.submit', 'swarm.create'].includes(request.method) && args.length !== 2) ||
        (['swarm.post', 'swarm.manage'].includes(request.method) && args.length !== 3)
      )
        throw new Error('控制请求参数数量无效')
      if (
        [
          'permissions.addRule',
          'permissions.removeRule',
          'permissions.addNetworkRule',
          'permissions.removeNetworkRule',
        ].includes(request.method) &&
        args.length === 1
      ) {
        args.push(null)
      } else if (request.method === 'permissions.setProjectOverride' && args.length === 2) {
        args.push(null)
      }
      if (Object.hasOwn(hostControlMutations, request.method)) args.push({ idempotencyKey: request.idempotencyKey })
      return { hostId, result: await (action as (...args: unknown[]) => Promise<unknown>)(...args) }
    } catch (cause) {
      return {
        hostId,
        error: {
          code: cause instanceof ControlError ? cause.code : 'operation-failed',
          message: cause instanceof Error ? cause.message : String(cause),
        },
      }
    }
  }
  function scheduleGoal(session: AppSession) {
    if (closing || goalTimers.has(session.sessionId) || goals.get(session)?.status !== 'active') return
    const timer = setTimeout(() => {
      goalTimers.delete(session.sessionId)
      track(
        target(session, (key, current, view) =>
          serial(current.sessionId, async () => {
            if (
              closing ||
              pi.getSessionContext(key).state.isPaused ||
              active.has(current.sessionId) ||
              !pi.isSessionIdle(key, true)
            )
              return
            const goal = goals.get(current)
            if (goal?.status !== 'active') return
            await options.bindRoot(key, { hostId, sessionId: current.sessionId })
            const previousRun = goals.currentRun(current)
            if (previousRun && !(await collaboration.goalReady(key))) return
            if (previousRun) await goals.settled(previousRun)
            const latest = goals.get(current)
            if (latest?.status !== 'active' || closing || !pi.isSessionIdle(key, true)) return
            try {
              const initial = goals.pendingInput(current)
              const configuration = goalNextConfiguration.get(current.sessionId)
              if (initial)
                await pi.prompt(key, initial.objective, initial.images, initial.skills, {
                  mode: 'default',
                  ...configuration,
                })
              else {
                await pi.continueGoalTask(
                  key,
                  'Continue the active persistent goal. Recheck current facts and latest progress, then take the next concrete step. Before completing the goal, provide evidence for every original requirement.',
                  latest,
                  configuration,
                )
              }
              goalNextConfiguration.delete(current.sessionId)
              current.status = 'running'
              await sync(current, view)
              await publishSession(current)
            } catch (cause) {
              await goals.stop(current, 'paused', `目标续跑失败：${String(cause)}`)
            }
          }),
        ),
      )
    }, 0)
    goalTimers.set(session.sessionId, timer)
  }
  function eventBinding(key: string | undefined) {
    if (!key || !pi.hasSession(key)) return
    for (const session of store.state.sessions) {
      const view = runtime.get(session.sessionId)
      if (view?.sessionKey === key) return { session, view, key }
    }
  }
  let catalogRefresh: Promise<void> | undefined
  const observe = (event: HostEvent) => {
    if (closing) return
    if (event.type === 'sessions-changed') {
      // Discovery belongs to the Host lifecycle, never to an Agent read.
      if (!catalogRefresh) {
        catalogRefresh = Promise.resolve()
          .then(refresh)
          .catch(options.onError)
          .finally(() => {
            catalogRefresh = undefined
          })
      }
      return
    }
    if (!event.value || !('sessionKey' in event.value)) return
    const eventKey = event.value.sessionKey
    if (!eventKey) return
    const memberRootId =
      event.type === 'event' && event.value.agentId !== event.value.rootAgentId ? event.value.rootAgentId : undefined
    const binding = eventBinding(memberRootId ? collaboration.rootSessionKey(memberRootId) : eventKey)
    if (!binding) return
    const { session, view, key } = binding
    const isRoot = key === eventKey
    const observedRun = isRoot ? active.get(session.sessionId) : undefined
    const value = event.value
    const piEvent = event.type === 'event' ? event.value.event : undefined
    if (
      isRoot &&
      (!piEvent || ['turn_changes_update', 'agent_settled', 'message_end', 'history_rewound'].includes(piEvent.type))
    )
      invalidateGitAvailability(session.sessionId)
    const live = piEvent && ['message_update', 'tool_execution_update'].includes(piEvent.type)
    if (live) {
      store.publishLive({
        type: 'runtime',
        sessionId: session.sessionId,
        projectId: session.project?.projectId,
        value: value as Record<string, unknown>,
      })
      return
    }
    const isDetached = () =>
      (session.temporary || !isRoot) &&
      (runtime.get(session.sessionId) !== view || view.sessionKey !== key || !pi.hasSession(key))
    track(
      serial(session.sessionId, async () => {
        if (isDetached()) return
        if (isRoot && piEvent?.type === 'agent_settled' && !piEvent.silent && options.memorySettled) {
          try {
            await sync(session, view)
            await options.memorySettled(session, eventKey, Boolean(piEvent.aborted))
          } catch (cause) {
            options.onError(cause)
          }
        }
        if (observedRun && active.get(session.sessionId) === observedRun) {
          if (event.type === 'error') observedRun.error = event.value.message
          if (
            piEvent?.type === 'message_end' &&
            piEvent.message.role === 'assistant' &&
            piEvent.message.stopReason === 'error'
          )
            observedRun.error = piEvent.message.errorMessage ?? '模型执行失败'
          if (piEvent?.type === 'agent_start' && event.type === 'event' && event.value.runId) {
            observedRun.runId = event.value.runId
            for (const receipt of observedRun.receipts) {
              receipt.runId = observedRun.runId
              await publishReceipt(session, receipt)
            }
          }
          if (piEvent?.type === 'agent_settled') await finish(session, view, observedRun, piEvent.aborted)
        } else if (isRoot && piEvent?.type === 'agent_settled' && !active.has(session.sessionId)) {
          session.status = piEvent.aborted ? 'interrupted' : 'idle'
          await sync(session, view)
          await startNext(session, view)
        }
        if (isRoot && piEvent?.type === 'history_rewound') {
          await sync(session, view)
        }
        // 运行时清除空队列暂停标记时，Host 中停止过的提交仍须等待显式恢复。
        if (isRoot && piEvent?.type === 'stop_update' && piEvent.stopped)
          for (const pending of queues.get(session.sessionId) ?? []) pending.stopped = true
        if (isRoot && piEvent?.type === 'pause_update') {
          if (piEvent.isPaused || piEvent.queuePaused) paused.add(session.sessionId)
          else {
            paused.delete(session.sessionId)
            await startNext(session, view)
          }
        }
        const goal = goals.get(session)
        if (goal?.status === 'complete' && isRoot && piEvent?.type === 'agent_settled') {
          const run = goals.currentRun(session)
          if (run) await goals.settled(run)
        }
        if (goal?.status === 'active') {
          if (
            (event.type === 'error' && isRoot) ||
            (piEvent?.type === 'message_end' &&
              piEvent.message.role === 'assistant' &&
              piEvent.message.stopReason === 'error')
          ) {
            const reason =
              event.type === 'error'
                ? event.value.message
                : piEvent?.type === 'message_end' && piEvent.message.role === 'assistant'
                  ? (piEvent.message.errorMessage ?? '模型执行失败')
                  : '执行失败'
            goalErrors.set(session.sessionId, { source: eventKey, reason })
          }
          if (
            (piEvent?.type === 'message_end' &&
              piEvent.message.role === 'assistant' &&
              !['error', 'aborted'].includes(piEvent.message.stopReason)) ||
            (piEvent?.type === 'auto_retry_end' && piEvent.success)
          ) {
            if (goalErrors.get(session.sessionId)?.source === eventKey) goalErrors.delete(session.sessionId)
          }
          const failure = goalErrors.get(session.sessionId)
          if (piEvent?.type === 'agent_settled' && failure && failure.source === eventKey) {
            goalErrors.delete(session.sessionId)
            const quota =
              /insufficient_quota|quota_exceeded|billing_hard_limit|credit balance is too low|exceeded your current quota/i.test(
                failure.reason,
              )
            await goals.stop(session, quota ? 'usage_limited' : 'paused', failure.reason)
          }
          const run = goals.currentRun(session)
          if (run && piEvent?.type === 'tool_execution_end' && !['get_goal', 'update_goal'].includes(piEvent.toolName))
            goals.activity(run)
          const agents = await collaboration.getAgents(key)
          if (isDetached()) return
          goals.setRunning(
            session,
            agents.some((agent) => ['running', 'starting'].includes(agent.status) && !agent.isPaused),
          )
          scheduleGoal(session)
        }
        if (isDetached()) return
        // 消息正文由 Pi JSONL 保存；控制日志只保留状态及关联信息。
        const fullStateEvents = new Set([
          'execution_phase',
          'agent_start',
          'agent_settled',
          'pause_update',
          'agents_update',
          'extension_ui_request',
          'extension_ui_closed',
          'extension_ui_timeout',
          'plan_saved',
          'plan_state_changed',
          'goal_updated',
          'goal_cleared',
          'composer_hint',
        ])
        const stored =
          event.type === 'event'
            ? {
                ...event.value,
                event:
                  event.value.event.type === 'agents_update'
                    ? {
                        ...event.value.event,
                        agents: event.value.event.agents.map(({ task: _task, report: _report, ...agent }) => agent),
                      }
                    : fullStateEvents.has(event.value.event.type)
                      ? event.value.event
                      : { type: event.value.event.type },
              }
            : (value as Record<string, unknown>)
        await store.publish({
          type: 'runtime',
          sessionId: session.sessionId,
          projectId: session.project?.projectId,
          value: stored,
        })
      }),
    )
  }
  await refresh()
  const peekSessionForRuntime = (key: string): AppSession => {
    const binding = pi.readSessionBinding(key)
    const session = store.state.sessions.find(
      (item) => runtime.get(item.sessionId)?.sessionKey === key || sameFile(item.sessionFile, binding.sessionFile),
    )
    if (!session) throw new SystemReadError('not-loaded', '执行会话尚未完成生命周期登记')
    return structuredClone(sessionProjection(session))
  }
  return {
    api,
    peekSessionForRuntime,
    refreshCatalog: refresh,
    async auditProject(reader: SessionRef, query: unknown, input: ProjectAuditInput) {
      const caller = `system-api:${reader.sessionId}`
      const scoped = apiFor(caller, reader)
      const current = await scoped.sessions.get(reader)
      const project = current.temporary ? undefined : current.project
      const checkedSession = (ref: SessionRef) => {
        const session = getSession(ref, caller, reader)
        const permitted = project
          ? !session.temporary &&
            session.project?.hostId === project.hostId &&
            session.project.projectId === project.projectId
          : session.sessionId === reader.sessionId
        if (!permitted) throw new SystemReadError('permission-denied', '会话不在本次审计范围内')
        return session
      }
      const owners = new Map<SessionRef, string>()
      let remainingBytes = auditHistoryBytes
      const report = await readProjectAudit(query, input, {
        reader: current,
        sessions: project ? await scoped.sessions.list({ project }) : [current],
        scheduled: await options.schedules?.sessionTasks(),
        history: async (ref) => {
          const session = checkedSession(ref)
          const owner = sessionHistoryOwner(session)
          owners.set(ref, owner.key)
          try {
            if (owner.file && owner.historySaved !== false) {
              const { size } = await stat(owner.file)
              if (size > remainingBytes) return 'over-budget'
              remainingBytes -= size
            }
            return await readHistoryFor(session)
          } catch {
            return 'history-unavailable'
          }
        },
      })
      checkedSession(reader)
      for (const [ref, key] of owners)
        if (sessionHistoryOwner(checkedSession(ref)).key !== key)
          throw new SystemReadError('stale-cursor', '会话历史已切换，请重新审计')
      return report
    },
    async systemRead(operation: string, args: unknown[], reader: SessionRef): Promise<unknown> {
      getSession(reader, undefined)
      const caller = `system-api:${reader.sessionId}`
      const scoped = apiFor(caller, reader)
      if (operation === 'terminal.list' || operation === 'terminal.read') {
        const terminals = (await scoped.terminal.list?.()) ?? []
        if (operation === 'terminal.list')
          return readPage(
            terminals.map(({ output: _output, ...item }) => item),
            (args[0] ?? {}) as ReadQuery,
            `${hostId}:terminals:${reader.sessionId}`,
          )
        const id = readString(args[0], '终端 ID', 128)
        if (!terminals.some((item) => item.terminalId === id))
          throw new SystemReadError('permission-denied', '终端不存在或无权读取')
        const terminal = options.workspace.terminal as HostApi['terminal'] & {
          read?: (ref: TerminalRef) => Promise<unknown>
        }
        if (!terminal.read) throw new SystemReadError('not-supported', '当前平台不支持终端文本读取')
        return terminal.read({ hostId, terminalId: id })
      }
      const accessed = new Map<string, SessionRef>()
      const result = await readSessionOperation(
        {
          hostId,
          reader,
          session: (ref) => {
            const target = getSession(ref, caller, reader)
            accessed.set(target.sessionId, target)
            return target
          },
          list: () =>
            projectSessions(
              store.state.sessions.filter((item) => !item.temporary || item.sessionId === reader.sessionId),
            ),
          history: readHistoryFor,
          snapshot: readSnapshot,
          entry: async (session, id) => {
            const file = sessionHistoryOwner(session).file
            if (file) return readSessionEntry(file, id)
            const history = await readHistoryFor(session)
            const message = history.messages.find((item) => item.sourceEntry?.id === id)
            if (!message) throw new SystemReadError('not-found', '运行时条目不存在')
            return message
          },
          agent: async (id) => {
            if (!collaboration.peekAgentSnapshot)
              throw new SystemReadError('not-supported', '当前服务不支持子代理只读快照')
            return collaboration.peekAgentSnapshot(id)
          },
          turns: async (session, ids) => {
            const file = sessionHistoryOwner(session).file
            return file ? readTurnChangeSummaries(file, ids) : []
          },
          turnFile: async (session, id, filePath) => {
            const file = sessionHistoryOwner(session).file
            if (!file) throw new SystemReadError('not-found', '会话尚无保存的轮次')
            return readTurnChangeFile(file, id, filePath)
          },
        },
        operation,
        args,
      )
      getSession(reader, undefined)
      for (const ref of accessed.values()) getSession(ref, caller, reader)
      return result
    },
    apiFor,
    publishContext: (session: SessionRef, value: { requestId: string; revision: number }) =>
      store.publish({ type: 'context-window', sessionId: session.sessionId, value }),
    assertActivityAccess,
    runningSessionCount() {
      const keys = pi.runningSessionKeys()
      for (const key of collaboration.runningRootSessionKeys()) keys.add(key)
      const addSession = (id: string) => keys.add(runtime.get(id)?.sessionKey ?? id)
      for (const id of active.keys()) addSession(id)
      for (const [id, queue] of queues) if (queue.some((entry) => !entry.stopped)) addSession(id)
      for (const goal of goals.list()) if (goal.status === 'active') addSession(goal.session.sessionId)
      return keys.size
    },
    assertPolicyQueueIdle: (key: string) => {
      for (const [id, view] of runtime)
        if (view.sessionKey === key && queues.get(id)?.length)
          throw new Error('会话仍有排队任务，请先执行或清空队列再切换权限或模式')
    },
    waitForSessionOperations: (sessionId: string) => store.waitForSessionOperations(sessionId),
    async restoreSessionSelection(ref: SessionRef, clientId: string, window?: SessionWindow) {
      const session = getSession(ref, clientId)
      if (session.temporary) throw new Error('请从原窗口恢复临时侧聊')
      const view = await resolveSession(session)
      getSession(ref, clientId)
      return pi.switchSession(view.sessionKey!, window)
    },
    goalRuntimeKey: (ref: SessionRef) => runtime.get(ref.sessionId)?.sessionKey,
    async admitGoal(key: string, origin: import('@pi-meme/contracts/goal').PromptOrigin, expected?: GoalControl) {
      const session = await this.sessionForRuntime(key)
      const goal = goals.get(session)
      if (
        origin === 'goal' &&
        (!goal || goal.status !== 'active' || goal.goalId !== expected?.goalId || goal.revision !== expected.revision)
      )
        throw new Error('目标已停止或发生变更')
      return goals.begin(session, origin === 'collaboration')
    },
    async goalForRuntime(key: string) {
      return goals.get(await this.sessionForRuntime(key))
    },
    async goalRunForRuntime(key: string) {
      return goals.currentRun(await this.sessionForRuntime(key))
    },
    async goalCanComplete(key: string) {
      const session = await this.sessionForRuntime(key)
      return (
        !queues.get(session.sessionId)?.length &&
        !pi.hasRunningGoalTools(key) &&
        !pi.hasPendingGoalInput(key) &&
        (await collaboration.goalReady(key, true))
      )
    },
    dispatch,
    observe,
    resolveRoot,
    async sessionForRuntime(key: string) {
      const existing = runtimeBindings.get(key)
      if (existing) return structuredClone(await existing)
      const pending = (async () => {
        const context = pi.readSessionBinding(key)
        const session = await catalogSession(key, context.historySaved ? context.sessionFile : undefined, async () => {
          const isTemporary = Boolean(
            (context as { temporary?: boolean }).temporary ||
            pi.getRuntimeHistory(key)?.temporary ||
            key.startsWith('temporary:'),
          )
          const project = await projectFor(context.cwd)
          const agentPlugins = await options.defaultAgentPlugins.getDefaultAgentPlugins()
          return {
            hostId,
            sessionId: randomUUID(),
            project: project && { hostId, projectId: project.projectId },
            cwd: context.cwd,
            createdAt: pi.getRuntimeHistory(key)?.created ?? new Date().toISOString(),
            sessionFile: context.historySaved ? context.sessionFile : undefined,
            configuration: { agentPlugins },
            status: treeBusy(key) ? 'running' : 'idle',
            temporary: isTemporary || undefined,
          }
        })
        let view = runtime.get(session.sessionId)
        if (!view || view.sessionKey !== key) {
          if (view) pi.releaseClientView(view)
          view = pi.createClientView()
          view.clientId = `control:${session.sessionId}`
          view.sessionKey = key
          runtime.set(session.sessionId, view)
        }
        await sync(session, view)
        const status = treeBusy(key)
          ? 'running'
          : session.status === 'running' && !active.has(session.sessionId)
            ? 'idle'
            : session.status
        if (session.status !== status) {
          session.status = status
          await store.saveSession(session)
        }
        return session
      })()
      runtimeBindings.set(key, pending)
      try {
        return structuredClone(await pending)
      } finally {
        if (runtimeBindings.get(key) === pending) runtimeBindings.delete(key)
      }
    },
    selectedAgentPlugins(key: string) {
      let session = store.state.sessions.find((item) => runtime.get(item.sessionId)?.sessionKey === key)
      // 分叉会先创建 Worker，再登记会话；此时还没有可读取的绑定。
      if (!session && pi.getRuntimeHistory(key)) {
        const sessionFile = pi.readSessionBinding(key).sessionFile
        if (sessionFile) session = store.state.sessions.find((item) => sameFile(item.sessionFile, sessionFile))
      }
      return session?.configuration.agentPlugins
    },
    publishSwarmChange(ref: SessionRef, value: SwarmChange) {
      if (closing || ref.hostId !== hostId) return
      const session = store.state.sessions.find((item) => item.sessionId === ref.sessionId)
      if (!session || session.temporary) return
      const notice = { type: 'swarm' as const, sessionId: ref.sessionId, projectId: session.project?.projectId, value }
      track(store.publish(notice).catch(options.onError))
    },
    publish: store.publish.bind(store),
    publishLive: store.publishLive.bind(store),
    subscribe: store.subscribe.bind(store),
    store,
    async restoreManagedDrafts() {
      const pinnedPaths = options.lifecycle.getPinnedPaths()
      const previouslyManaged = new Set(
        Object.values(store.state.operations).flatMap(({ status, result }) => {
          if (status !== 'completed' || !result || typeof result !== 'object') return []
          const session = result as Partial<AppSession>
          return session.hostId === hostId &&
            typeof session.sessionId === 'string' &&
            typeof session.createdAt === 'string' &&
            session.configuration
            ? [session.sessionId]
            : []
        }),
      )
      for (const session of [...store.state.sessions]) {
        if (session.temporary || session.sessionFile || runtime.has(session.sessionId)) continue
        const managed = session as ManagedSession
        // 旧客户端为尚未发送的输入框也登记过控制记录；没有历史文件不代表需要恢复的草稿。
        // 兼容旧版 API 操作日志、命名和置顶，不删除其余控制记录。
        if (
          managed.managedDraft !== true &&
          !managed.draftServiceTiers &&
          !previouslyManaged.has(session.sessionId) &&
          !session.name?.trim() &&
          !pinnedPaths.includes(`session:${session.sessionId}`) &&
          !(managed.pinnedRuntimeKey && pinnedPaths.includes(managed.pinnedRuntimeKey))
        )
          continue
        try {
          await resolveSession(session)
        } catch (cause) {
          options.onError(new Error(`无法恢复新聊天 ${session.sessionId}：${String(cause)}`))
        }
      }
    },
    async forgetProject(cwd: string) {
      const project = store.state.projects.find((item) => item.cwd === cwd)
      if (!project) return
      await store.deleteProject(project.projectId)
      await publishProject(project, 'deleted')
    },
    async lookupSessionIds(paths: string[], keys: string[]): Promise<Record<string, string>> {
      const result: Record<string, string> = {}
      const requested = new Map(paths.map((file) => [fileKey(file), file]))
      for (const session of store.state.sessions) {
        const file = session.sessionFile && requested.get(fileKey(session.sessionFile))
        if (file) result[file] = session.sessionId
        const runtimeView = runtime.get(session.sessionId)
        if (runtimeView?.sessionKey && keys.includes(runtimeView.sessionKey)) {
          result[runtimeView.sessionKey] = session.sessionId
        }
      }
      return result
    },
    async deleteSessions(result: {
      deletedPaths: string[]
      deletedKeys: string[]
      deletedSessionIds?: string[]
    }): Promise<{ deletedSessionIds: string[] }> {
      const deletedPaths = new Set(result.deletedPaths.map(fileKey))
      const deletedKeys = new Set(result.deletedKeys)
      const deletedSessionIdsInput = new Set(result.deletedSessionIds ?? [])
      const targetSessions = store.state.sessions.filter(
        (item) =>
          deletedSessionIdsInput.has(item.sessionId) ||
          (item.sessionFile && deletedPaths.has(fileKey(item.sessionFile))) ||
          (runtime.has(item.sessionId) && deletedKeys.has(runtime.get(item.sessionId)!.sessionKey!)),
      )

      const allSessionIds = new Set([...deletedSessionIdsInput, ...targetSessions.map((s) => s.sessionId)])

      for (const sid of allSessionIds) {
        await store.waitForSessionOperations(sid)
      }

      for (const sid of allSessionIds) {
        for (const [terminalId, root] of [...terminalRoots.entries()]) {
          if ('sessionId' in root && root.sessionId === sid) {
            await options.workspace.terminal.close({ hostId, terminalId }, { idempotencyKey: randomUUID() })
            terminalRoots.delete(terminalId)
          }
        }
      }

      const deletedSessionIds: string[] = []
      for (const session of targetSessions) {
        deletedSessionIds.push(session.sessionId)
        // 1. 终结排队提交，发布 cancelled 回执
        const queue = queues.get(session.sessionId)
        if (queue) {
          for (const pending of queue) {
            pending.receipt.status = 'cancelled'
            await publishReceipt(session, pending.receipt)
          }
          queues.delete(session.sessionId)
        }
        // 2. 终结活跃提交
        const run = active.get(session.sessionId)
        if (run) {
          run.cancelled = true
          for (const receipt of run.receipts) {
            if (['accepted', 'queued', 'running'].includes(receipt.status)) {
              receipt.status = 'cancelled'
              await publishReceipt(session, receipt)
            }
          }
          active.delete(session.sessionId)
        }
        // 3. 从 store 逻辑删除 session，追加 session_delete 日志并移出 sessions
        await options.lifecycle.setPinned(`session:${session.sessionId}`, false, [
          (session as ManagedSession).pinnedRuntimeKey ?? '',
        ])
        await store.deleteSession(session.sessionId)
        // 4. 释放 runtime view
        const view = runtime.get(session.sessionId)
        if (view) {
          runtime.delete(session.sessionId)
          pi.releaseClientView(view)
        }
      }

      for (const sid of deletedSessionIdsInput) {
        if (!deletedSessionIds.includes(sid)) {
          queues.delete(sid)
          active.delete(sid)
          await store.deleteSession(sid)
          const view = runtime.get(sid)
          if (view) {
            runtime.delete(sid)
            pi.releaseClientView(view)
          }
          deletedSessionIds.push(sid)
        }
      }

      return { deletedSessionIds }
    },
    registerTemporarySession: async (session: AppSession, runtimeKey?: string) => {
      session.temporary = true
      if (runtimeKey) {
        let view = runtime.get(session.sessionId)
        if (!view || view.sessionKey !== runtimeKey) {
          if (view) pi.releaseClientView(view)
          view = pi.createClientView()
          view.clientId = `control:${session.sessionId}`
          view.sessionKey = runtimeKey
          runtime.set(session.sessionId, view)
        }
      }
      await store.saveSession(session)
      await publishSession(session)
      return session
    },
    prepareMaintenance() {
      store.assertIdle()
      if (active.size || locks.size || jobs.size || restores.size || [...queues.values()].some((queue) => queue.length))
        throw new Error('仍有运行或排队的任务，请先处理后再维护存储')
      closing = true
    },
    releaseClientWatches(clientId: string) {
      clearClientWatchReleaseTimer(clientId)
      fileWatcher.releaseClient(clientId)
    },
    async beginShutdown() {
      closing = true
      for (const timer of clientWatchReleaseTimers.values()) clearTimeout(timer)
      clientWatchReleaseTimers.clear()
      fileWatcher.dispose()
      for (const timer of goalTimers.values()) clearTimeout(timer)
      goalTimers.clear()
      for (const goal of goals.list())
        if (goal.status === 'active') await goals.stop(goal.session, 'paused', '服务已关闭，请手动恢复目标')
      for (const run of active.values()) run.cancelled = true
      for (const receipt of store.state.receipts)
        if (['accepted', 'queued', 'running'].includes(receipt.status)) {
          receipt.status = 'interrupted'
          receipt.outcomeUncertain = Boolean(receipt.dispatchStartedAt)
          receipt.error = '服务已关闭，任务中断；不会重新执行'
          const session = getSession(receipt.session, 'host-internal')
          session.status = 'interrupted'
          await publishReceipt(session, receipt)
        }
    },
    async dispose() {
      closing = true
      for (const timer of clientWatchReleaseTimers.values()) clearTimeout(timer)
      clientWatchReleaseTimers.clear()
      fileWatcher.dispose()
      await Promise.allSettled(jobs)
      for (const view of runtime.values()) pi.releaseClientView(view)
      await store.flush()
      await goals.flush()
    },
  }
}
