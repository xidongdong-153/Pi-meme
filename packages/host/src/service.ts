import { createSystemOperations } from './system-operations'
import { SystemReadResults } from './system-read-results'
import type { BrowserClientCapability } from '@pi-meme/contracts/browser-agent'
import { createSettingsReads, systemSettingsReadDefinitions } from './system-settings-reads'
import { createResourceReads, systemResourceReadDefinitions } from './system-resource-reads'
import { projectAuditOperation } from './project-audit'
import { systemSessionReadDefinitions } from './session-read-operations'
import { readInteger, readRecord, readString, SystemReadError } from '@pi-meme/contracts/system-read'
import type {
  SystemClientIdentity,
  SystemClientRegistration,
  SystemClientRegistrationPending,
} from '@pi-meme/contracts/system-tools'
import { MemoryCoordinator, memoryModelCompletion } from './memory-coordinator'
import { memorySystem } from './memory-system'
import type { MemoryService } from '@pi-meme/memory/server/service'
import { BackgroundUsageJournal } from '@pi-meme/usage/server/background-usage'
import { SystemClientBridge } from './system-client-bridge'
import { ContextWindowStore } from '@pi-meme/context-window/server/store'
import type { ContextWindowAgent } from '@pi-meme/contracts/context-window'
import type { SessionRef } from '@pi-meme/contracts/app-host'
import { projectBranchVisualizations } from '@pi-meme/contracts/visualize'
import { VisualizationStore } from '@pi-meme/visualize/server/store'
import { ImageConfigStore } from '@pi-meme/image-generation/server/config-store'
import { ImageGenerationService } from '@pi-meme/image-generation/server/service'
import { Readable } from 'node:stream'
import { GoalService } from '@pi-meme/goals/server/service'
import { ActivityService } from '@pi-meme/activities/server/service'
import { createActivityBridge } from './activity-bridge'
import { createPluginCallBridge } from './plugin-call-bridge'
import { PluginHttpBroker, type PluginCredentialValue } from './plugin-http-broker'
import { probePluginSandbox } from './plugin-sandbox-probe'
import type { PluginCallRequest, PluginCallContext } from '@pi-meme/plugin-sdk/rpc'
import type { PluginGrantUpdate } from '@pi-meme/plugin-sdk/permissions'
import { isLiveServiceActivity } from '@pi-meme/contracts/service-activity'
import { parseGoalCommand, type GoalRun } from '@pi-meme/contracts/goal'
import { messageOptions as parseMessageOptions } from '@pi-meme/contracts/ipc'
import type { PromptReceipt } from '@pi-meme/contracts/plan'
import { parseSwarmCommand } from '@pi-meme/contracts/swarm'
import { PluginManager, type PluginDescriptor } from '@pi-meme/plugin-runtime/manager'
import { fileURLToPath } from 'node:url'
import { createHostCollaborationBridge } from './collaboration-bridge'
import { createAppControl } from './app-control'
import { createWorkspaceFiles } from './workspace-files'
import { projectSessionImages } from './session-images'
import { storeChatAttachment } from './chat-attachments'
import { systemPlugins } from '@pi-meme/plugin-sdk/system-plugins'
import { TerminalService } from './terminal-service'
import { createBuiltinModules } from './builtin-modules'
import { readPiPrompts } from './prompt-templates'
import { assertExternalPluginId } from '@pi-meme/plugin-sdk/reserved'
import { assertPublicHostPath } from '@pi-meme/pi-runtime/sdk/private-host-files'
import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
import { validateExtensionUIResponse } from '@pi-meme/contracts/user-input'
import { isHostRpcRequest, type HostEvent, type HostRpcRequest } from '@pi-meme/contracts/host'
import type {
  DesktopEvent,
  Connection,
  DesktopError,
  WorkspaceDeletionResult,
  Snapshot,
} from '@pi-meme/contracts/desktop'
import {
  canUseExternalAgentTools,
  effectiveAgentAccess,
  isBuiltinAgentToolAllowed,
  type AgentAccessMode,
} from '@pi-meme/contracts/agent-access'
import type { PiModel, SessionThinkingLevel } from '@pi-meme/contracts/pi'
import {
  projectSessionActivity,
  type SelectWorkspace,
  type PiSessionsSnapshot,
  type PiSessionSummary,
  type SessionHistoryData,
  type SessionWindow,
} from '@pi-meme/contracts/sessions'
import { PiSessionPool, type ClientView, type RuntimeSdkSession } from '@pi-meme/pi-runtime/session-pool'
import { createDesktopModelRuntime } from '@pi-meme/pi-runtime/sdk/model-runtime'
import { loadPiSdk } from '@pi-meme/pi-runtime/sdk/load'
import { AgentAccessStore } from '@pi-meme/pi-runtime/access-store'
import {
  createPiRuntimePaths,
  createTemporaryRuntimePaths,
  type PiRuntimePaths,
} from '@pi-meme/pi-runtime/runtime-paths'
import { createWorkerSession } from '@pi-meme/pi-adapter/worker-session'
import type { SecureCredentialStorage } from '@pi-meme/contracts/secure-storage'
import { MemoryCredentialStorage } from '@pi-meme/pi-runtime/secure-store'
import { FileCredentialStore } from '@pi-meme/pi-adapter/file-credentials'
import {
  ModelConfigStore,
  readConfiguredModelDefaults,
  readConfiguredModelAuth,
} from '@pi-meme/models/server/config-store'
import { ModelService } from '@pi-meme/models/server/model-service'
import { SettingsStore } from '@pi-meme/settings/server/store'
import { InstructionsStore, parseSaveInstruction } from '@pi-meme/settings/server/instructions'
import { parseTheme } from '@pi-meme/settings/shared/themes'
import { loadPluginThemes } from '@pi-meme/settings/server/plugin-themes'
import { getGitEnvironment, resolveGitBase, runGit, switchGitBranch } from '@pi-meme/git/server/git-service'
import type { WorkspaceHandlerContext } from '@pi-meme/workspace/server/handlers'
import { ProjectStore } from '@pi-meme/workspace/server/project-store'
import { SessionService } from '@pi-meme/workspace/server/session-service'
import { SessionAttentionStore } from '@pi-meme/workspace/server/session-attention-store'
import { mergeRuntimeSessions } from '@pi-meme/workspace/server/session-groups'
import { SessionAttentionService } from './session-attention'
import { McpConfigStore } from '@pi-meme/mcp/server/config-store'
import { createMcpRefreshLocks } from '@pi-meme/mcp/server/runtime-config'
import { optionalRuntimeExtensions } from './runtime-extensions'
import { RequestRegistry } from './request-registry'
import { ConnectionCredentialStore } from './connection-credentials'
import { hostDataRoot, lockDataRoot } from './data-root'
import { createHostStoragePaths } from './storage/paths'
import { ensureHostIdentity } from './storage/host-identity'
import { cleanupTemporaryFiles } from './storage/cleanup-temporary-files'
import { SessionCleanupService } from './session-cleanup'
import { installBuiltinSkills } from '@pi-meme/resources/server/install-builtin-skills'
import { ResourceStore } from '@pi-meme/resources/server/resource-store'
import type { ResourceSnapshot } from '@pi-meme/contracts/resources'
import { storageLayoutRelativePaths } from '@pi-meme/contracts/storage-paths'

export type HostOptions = {
  appUpdate?: import('./app-update').AppUpdateService
  dataRoot?: string
  workerPath?: string
  restrictedNode?: string
  restrictedEntry?: string
  builtinSkillsSource?: string
  clientGraceMs?: number
  credentials?: SecureCredentialStorage & { flush?: () => Promise<void> }
  testCredentials?: boolean
}
type Action = (...args: unknown[]) => unknown
const sessionWrites = new Set([
  'pi:prompt',
  'pi:steer',
  'pi:follow-up',
  'pi:clear-queue',
  'pi:steering-mode',
  'pi:follow-up-mode',
  'pi:access-mode',
  'pi:session-mode',
  'pi:abort',
  'pi:pause',
  'pi:resume',
  'pi:recover',
  'pi:steer-queue-input',
  'pi:delete-queue-input',
  'pi:begin-queue-edit',
  'pi:update-queue-input',
  'pi:cancel-queue-edit',

  'pi:set-model',
  'pi:set-thinking-level',
  'pi:set-service-tier',
  'pi:extension-ui-response',
  'pi:undo-message',
  'pi:fork-reply',
  'git:switch-branch',
  'git:create-branch',
  'git:create-worktree',
])
const reads = new Set([
  'system:register',
  'system:unregister',
  'system:reply',
  'system:pending',
  'pi:connection',
  'host:session-ref',
  'host:ssh:capabilities',
  'host:ssh:list',
  'host:ssh:discover',
  'host:services:list',
  'host:connections:list',
  'pi:snapshot',
  'pi:preview-undo',
  'pi:prompt-result',
  'temporary-session:get',
  'temporary-session:list',
  'pi:agents',
  'pi:agent-snapshot',
  'pi:sessions',
  'pi:commands',
  'pi:thinking-levels',
  'pi:session-stats',
  'pi:history',
  'pi:prefetch',
  'workspace:projects',
  'project:delete-preview',
  'chat:project-files',
  'git:environment',
  'git:snapshot',
  'git:diff',
  'models:get',
  'models:builtins',
  'models:builtin-login-state',
  'models:default',
  'models:default-thinking',
  'settings:get',
  'settings:reload',
  'settings:instructions',
  'settings:fonts',
  'mcp:get',
  'mcp:catalog',
  'mcp:login-state',
  'host:directories',
  'host:storage-info',
  'plugins:list',
  'plugins:session',
  'plugins:diagnostics',
  'host:modules',
  'settings:theme-directories',
  'session:history',
  'session:search',
  'session:prefetch',
  'history:query',
  'history:export',
  'resources:catalog',
  'resources:detail',
  'resources:read-skill',
  'settings:usage-stats',
  'settings:subagents',
])
const selections = new Set([
  'pi:fork-reply',
  'pi:new-session',
  'pi:restore-session',
  'pi:switch-session',
  'workspace:select',
  'pi:directory',
  'git:create-worktree',
])

export async function createHost(options: HostOptions = {}) {
  const root = hostDataRoot(options.dataRoot)
  const storagePaths = createHostStoragePaths(root)
  const instanceId = randomUUID()
  const unlock = await lockDataRoot(root)
  let cleanup: (() => Promise<void>) | undefined
  try {
    const hostId = await ensureHostIdentity(root)
    const cleanupReport = await cleanupTemporaryFiles(storagePaths)
    const paths = createPiRuntimePaths(root)
    const goals = new GoalService({ file: storagePaths.goalsFile, sessionsDirectory: paths.sessionsDirectory })
    await goals.init()
    await installBuiltinSkills(
      options.builtinSkillsSource ?? fileURLToPath(new URL('../../../pi/skills', import.meta.url)),
      paths.builtinSkillsDirectory,
      root,
    )
    await mkdir(paths.sessionsDirectory, { recursive: true })
    await mkdir(storagePaths.attachmentsDirectory, { recursive: true, mode: 0o700 })
    await mkdir(storagePaths.logsDirectory, { recursive: true })
    const temporarySessionsRoot = storagePaths.temporarySessionsDirectory
    await mkdir(temporarySessionsRoot, { recursive: true, mode: 0o700 })
    const orphanEntries = await readdir(temporarySessionsRoot, { withFileTypes: true }).catch((cause: unknown) => {
      if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw new Error(`无法读取临时会话目录进行启动清扫：${String(cause)}`)
    })
    for (const entry of orphanEntries) {
      if (entry.isDirectory()) {
        try {
          await rm(path.join(temporarySessionsRoot, entry.name), { recursive: true, force: true })
        } catch (cause) {
          throw new Error(`无法清理上次运行残留的临时会话目录 ${entry.name}：${String(cause)}`)
        }
      }
    }
    const settings = new SettingsStore(root)
    const projects = new ProjectStore(root)
    await settings.load()
    await projects.load()
    const sessions = new SessionService(paths.sessionsDirectory, storagePaths.sessionsCacheFile)
    await sessions.init()
    const attentionStore = new SessionAttentionStore(storagePaths.sessionAttentionFile)
    let sessionAttention: SessionAttentionService
    if (options.testCredentials && !options.dataRoot) throw new Error('测试凭据必须同时配置临时数据目录')
    const credentials =
      options.credentials ??
      (options.testCredentials ? new MemoryCredentialStorage() : await FileCredentialStore.create(root))
    if (options.testCredentials) {
      const seed = await readFile(storagePaths.testCredentialsFile, 'utf8').catch(() => '{}')
      const values: unknown = JSON.parse(seed)
      if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('测试凭据文件格式无效')
      for (const [key, value] of Object.entries(values)) {
        if (typeof value !== 'string') throw new Error('测试凭据必须为字符串')
        credentials.set(key, value)
      }
    }
    const listeners = new Map<string, Set<(event: HostEvent) => void>>()
    const listenerConnections = new Map<(event: HostEvent) => void, { id: string; retire?: () => void }>()
    settings.setAppearanceObserver((revision) => {
      const event: HostEvent = { hostId, type: 'appearance-changed', value: { revision } }
      for (const subscribers of listeners.values())
        for (const subscriber of subscribers) {
          try {
            subscriber(event)
          } catch (cause) {
            console.error('外观已保存，但通知客户端失败', cause)
          }
        }
    })
    const views = new Map<string, ClientView>()
    const selectionEpochs = new Map<string, number>()
    const sessionQueues = new Map<string, Promise<unknown>>()
    const controls = new Set([
      'git:switch-branch',
      'git:create-branch',
      'git:create-worktree',
      'pi:abort',
      'pi:pause',
      'pi:resume',
      'pi:recover',
      'pi:steer-queue-input',
      'pi:delete-queue-input',
      'pi:begin-queue-edit',
      'pi:update-queue-input',
      'pi:cancel-queue-edit',

      'pi:interrupt-agent',
      'pi:extension-ui-response',
      'pi:steer',
      'pi:follow-up',
      'pi:clear-queue',
      'plugins:install-directory',
      'plugins:install-package',
      'plugins:reload',
      'plugins:enable',
      'plugins:disable',
      'plugins:remove',
      'resources:import',
      'resources:remove',
      'resources:save-skill',
      'resources:set-policy',
      'resources:refresh',
      'models:builtin-login',
      'models:builtin-login-respond',
      'models:builtin-login-cancel',
      'models:builtin-logout',
    ])
    const clientRequests = new Map<string, number>()
    const clientTimers = new Map<string, ReturnType<typeof setTimeout>>()
    const checkoutGates = new Set<string>()
    const withinCheckout = (cwd: string, checkoutRoot: string) => {
      const relative = path.relative(checkoutRoot, cwd)
      return !relative || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
    }
    const assertCheckoutAvailable = (cwd: string) => {
      if ([...checkoutGates].some((checkoutRoot) => withinCheckout(cwd, checkoutRoot)))
        throw new Error('此工作目录正在切换 Git 分支或撤销文件变更，请稍后操作')
    }
    const gitWrites = new Map<string, Promise<unknown>>()
    const serializeGit = async <T>(commonDirectory: string, operation: () => Promise<T>) => {
      const pending = (gitWrites.get(commonDirectory) ?? Promise.resolve()).catch(() => {}).then(operation)
      gitWrites.set(commonDirectory, pending)
      try {
        return await pending
      } finally {
        if (gitWrites.get(commonDirectory) === pending) gitWrites.delete(commonDirectory)
      }
    }
    const acquireMcpRefreshLock = createMcpRefreshLocks()
    const mcpCredentialListeners = new Set<(key: string, value?: string) => void>()
    const notifyMcpCredential = (key: string, value?: string) => {
      for (const listener of mcpCredentialListeners) listener(key, value)
    }
    let mcp: McpConfigStore
    let terminal: TerminalService
    let pi: PiSessionPool
    let models: ModelConfigStore
    let modelService: ModelService
    let appControl: Awaited<ReturnType<typeof createAppControl>> | undefined
    let memory: MemoryService | undefined
    let memorySourceChanges: Promise<void> = Promise.resolve()
    let systemWrites: Promise<unknown> = Promise.resolve()
    const readResults = new SystemReadResults()
    const executionClients = new Map<
      string,
      { clientId: string; rootTaskId: string; epoch: number; identity?: SystemClientIdentity }
    >()
    const systemClients = new SystemClientBridge((clientId, value) => {
      const subscribers = listeners.get(clientId)
      if (!subscribers?.size) return false
      const subscriber = [...subscribers].find((entry) => listenerConnections.get(entry)?.id === value.connectionId)
      if (!subscriber) return false
      subscriber({ hostId, type: 'system-request', value })
      return true
    })
    const initiatingClientFor = (caller: { rootSessionKey: string; rootTaskId: string; epoch: number }) => {
      const origin = executionClients.get(caller.rootSessionKey)
      return origin?.rootTaskId === caller.rootTaskId &&
        origin.epoch === caller.epoch &&
        systemClients.matches(origin.clientId, origin.identity)
        ? origin.clientId
        : undefined
    }
    const browserCapabilityFor = (clientId: string | undefined): BrowserClientCapability => {
      if (!clientId || !systemClients.supports(clientId, 'browser.read')) return 'none'
      return systemClients.supports(clientId, 'browser.click') ? 'interactive' : 'basic'
    }
    const systemChanged = () => {
      for (const subscribers of listeners.values())
        for (const subscriber of subscribers) subscriber({ hostId, type: 'system-changed' })
    }
    const instructions = new InstructionsStore(root)
    const revisionOf = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
    const agentSelections = new Map<string, string[]>()
    type TemporarySessionInfo = {
      clientId: string
      sessionKey: string
      sourceSessionKey?: string
      sourceSessionId?: string
      view: ClientView
      temporaryRoot: string
      runtimePaths: PiRuntimePaths
      ref?: import('@pi-meme/contracts/app-host').AppSession
    }
    const temporarySessions = new Map<string, TemporarySessionInfo>()
    const temporarySessionsByClient = new Map<string, Set<string>>()
    const temporarySessionOwners = new Map<string, string>()
    const temporaryChildRoot = new Map<string, string>()
    const temporaryPathsBySessionKey = new Map<string, PiRuntimePaths>()
    const temporaryClosing = new Set<string>()
    const inFlightClosing = new Map<string, Promise<void>>()
    const openingTemporarySessions = new Map<string, Promise<Snapshot>>()
    const temporaryUploads = new Map<string, Set<Promise<unknown>>>()
    const temporaryUploadControllers = new Map<string, Set<AbortController>>()
    const findClientTemporarySessionBySource = (
      clientId: string,
      sourceSessionKey?: string,
      sourceSessionId?: string,
    ): TemporarySessionInfo | undefined => {
      const keys = temporarySessionsByClient.get(clientId)
      if (!keys) return undefined
      for (const key of keys) {
        const info = temporarySessions.get(key)
        if (!info || temporaryClosing.has(info.sessionKey)) continue
        if (sourceSessionId && info.sourceSessionId === sourceSessionId) return info
        if (sourceSessionKey && info.sourceSessionKey === sourceSessionKey) return info
      }
      return undefined
    }
    const removeClientTemporaryIndex = (clientId: string, sessionKey: string) => {
      const keys = temporarySessionsByClient.get(clientId)
      if (!keys) return
      keys.delete(sessionKey)
      if (!keys.size) temporarySessionsByClient.delete(clientId)
    }
    const syncTemporarySourceSessionId = async (info: TemporarySessionInfo): Promise<string | undefined> => {
      if (info.sourceSessionKey && pi.hasSession(info.sourceSessionKey)) {
        const ref = await appControl?.sessionForRuntime(info.sourceSessionKey).catch(() => undefined)
        if (ref?.sessionId) {
          info.sourceSessionId = ref.sessionId
          return ref.sessionId
        }
      }
      return info.sourceSessionId
    }
    const hasPersistedSourceSession = (info: TemporarySessionInfo): boolean => {
      if (info.sourceSessionKey && pi.hasSession(info.sourceSessionKey)) {
        try {
          const binding = pi.readSessionBinding(info.sourceSessionKey)
          if (binding.historySaved) return true
        } catch {
          /* ignore */
        }
        if (pi.getRuntimeSessions().some((item) => item.id === info.sourceSessionKey)) return true
      }
      if (info.sourceSessionId) {
        const stored = appControl?.store.state.sessions.find((item) => item.sessionId === info.sourceSessionId)
        if (stored?.sessionFile) return true
      }
      return false
    }
    const isOrphanedUnsavedDraftTemporary = (clientId: string, info: TemporarySessionInfo): boolean => {
      if (info.sourceSessionKey && views.get(clientId)?.sessionKey === info.sourceSessionKey) return false
      return !hasPersistedSourceSession(info)
    }
    let closeAndDestroyTemporarySession: (
      clientId: string,
      info: TemporarySessionInfo,
    ) => Promise<void> = async () => {}
    let collaboration!: ReturnType<typeof createHostCollaborationBridge>

    const getAgentRootSessionKey = (agentIdOrKey: string): string | undefined => {
      return collaboration?.rootSessionKey?.(agentIdOrKey)
    }

    const checkSessionAuthorization = (
      sessionKeyOrAgentId: string | undefined,
      clientId: string,
      isClosingAllowed = false,
    ) => {
      if (!sessionKeyOrAgentId) return
      const rootKey = getAgentRootSessionKey(sessionKeyOrAgentId) ?? sessionKeyOrAgentId
      const owner = temporarySessionOwners.get(rootKey) ?? temporarySessionOwners.get(sessionKeyOrAgentId)
      if (owner && owner !== clientId) {
        throw new Error('无权访问其他窗口的临时会话')
      }
      if (!isClosingAllowed && (temporaryClosing.has(rootKey) || temporaryClosing.has(sessionKeyOrAgentId))) {
        throw new Error('临时会话正在关闭，操作未执行')
      }
    }

    const emit = (type: HostEvent['type'], value?: DesktopEvent | Connection | DesktopError) => {
      appControl?.observe({ hostId, type, value } as HostEvent)
      for (const [clientId, subscribers] of listeners) {
        const view = views.get(clientId)

        if (type === 'connection') {
          const conn = value as Connection
          if (view && conn?.sessionKey === view.sessionKey) {
            const adjusted = { ...conn, generation: view.generation }
            for (const subscriber of subscribers) subscriber({ hostId, type, value: adjusted } as HostEvent)
          } else if (conn?.sessionKey) {
            const tempInfo = temporarySessions.get(conn.sessionKey)
            if (tempInfo && tempInfo.clientId === clientId) {
              const adjusted = { ...conn, generation: tempInfo.view.generation }
              for (const subscriber of subscribers) subscriber({ hostId, type, value: adjusted } as HostEvent)
            }
          }
          continue
        }

        const targetSessionKey =
          type === 'event'
            ? (value as DesktopEvent)?.sessionKey
            : type === 'error'
              ? (value as DesktopError)?.sessionKey
              : undefined

        let tempRootKey = targetSessionKey
          ? (temporaryChildRoot.get(targetSessionKey) ??
            (temporarySessions.has(targetSessionKey) ? targetSessionKey : undefined))
          : undefined
        if (!tempRootKey && type === 'event' && value) {
          const ev = value as DesktopEvent
          const agentId = ev.agentId ?? ev.rootAgentId
          if (agentId) {
            const rootKey = getAgentRootSessionKey(agentId)
            if (rootKey) {
              tempRootKey = temporaryChildRoot.get(rootKey) ?? (temporarySessions.has(rootKey) ? rootKey : undefined)
            }
          }
          if (!tempRootKey && ev.sessionKey) {
            const rootKey = getAgentRootSessionKey(ev.sessionKey)
            if (rootKey) {
              tempRootKey = temporaryChildRoot.get(rootKey) ?? (temporarySessions.has(rootKey) ? rootKey : undefined)
            }
          }
        }
        const tempOwner =
          (tempRootKey ? temporarySessionOwners.get(tempRootKey) : undefined) ??
          (targetSessionKey ? temporarySessionOwners.get(targetSessionKey) : undefined)
        if (tempOwner !== undefined) {
          const tempInfo = tempRootKey ? temporarySessions.get(tempRootKey) : undefined
          if (clientId === tempOwner && tempInfo) {
            const adjusted = value ? { ...value, generation: tempInfo.view.generation } : undefined
            for (const subscriber of subscribers) subscriber({ hostId, type, value: adjusted } as HostEvent)
          }
          continue
        }

        if (!view) continue
        const adjusted = value ? { ...value, generation: view.generation } : undefined
        for (const subscriber of subscribers) subscriber({ hostId, type, value: adjusted } as HostEvent)
      }
    }
    const activities = new ActivityService({
      hostId,
      dataRoot: root,
      onChange: (activity) => {
        void appControl
          ?.publish({
            type: 'activity',
            sessionId: activity.sessionId,
            value: { serviceId: activity.serviceId, revision: activity.revision },
          })
          .catch((cause: unknown) => emit('error', { generation: 0, message: `活动状态更新失败：${String(cause)}` }))
      },
      onLogs: ({ session, serviceId, sequence }) =>
        appControl?.publishLive({
          type: 'activity',
          sessionId: session.sessionId,
          value: { serviceId, logSequence: sequence },
        }),
    })
    const scheduleClientRelease = (clientId: string) => {
      const previous = clientTimers.get(clientId)
      if (previous) clearTimeout(previous)
      clientTimers.delete(clientId)
      if (listeners.get(clientId)?.size || clientRequests.get(clientId)) return
      const timer = setTimeout(() => {
        clientTimers.delete(clientId)
        appControl?.releaseClientWatches(clientId)
        const clientTempKeys = [...(temporarySessionsByClient.get(clientId) ?? [])]
        for (const tempKey of clientTempKeys) {
          const tempInfo = temporarySessions.get(tempKey)
          if (tempInfo) {
            void closeAndDestroyTemporarySession(clientId, tempInfo).catch((cause: unknown) => {
              emit('error', {
                generation: 0,
                sessionKey: tempInfo.sessionKey,
                message: `清理临时会话失败：${String(cause)}`,
              })
            })
          }
        }
        const view = views.get(clientId)
        if (view) {
          void pi
            .releaseQueueEdits(clientId)
            .catch((cause: unknown) => {
              emit('error', {
                generation: 0,
                sessionKey: view.sessionKey,
                message: `释放队列编辑失败：${String(cause)}`,
              })
            })
            .finally(() => {
              if (views.get(clientId) !== view || listeners.get(clientId)?.size || clientRequests.get(clientId)) return
              pi.releaseClientView(view)
              views.delete(clientId)
              selectionEpochs.delete(clientId)
            })
        }
      }, options.clientGraceMs ?? 120000)
      timer.unref()
      clientTimers.set(clientId, timer)
    }
    let plugins: PluginManager
    let sessionCleanup: SessionCleanupService
    let closing = false
    const activityBridge = createActivityBridge({
      activities,
      caller: (session) => {
        const actor = collaboration.activityCaller(session)
        if (actor.depth !== 0) return actor
        const binding = pi.readSessionBinding(actor.rootSessionKey)
        return {
          ...actor,
          cwd: binding.cwd,
          accessMode: binding.accessMode,
          mode: binding.state.activeMode ?? actor.mode,
        }
      },
      sessionForRuntime: (key) => appControl!.sessionForRuntime(key),
      assertAvailable: (cwd) => {
        if (closing) throw new Error('服务正在退出，不能管理项目服务')
        assertCheckoutAvailable(cwd)
        pi.assertWorkspaceAvailable(cwd)
      },
    })
    let resourceGeneration = 0
    let commandRevision = 0
    const publishResourcesChanged = (generation = resourceGeneration) => {
      resourceGeneration = Math.max(resourceGeneration, generation)
      commandRevision++
      if (closing) return
      for (const subscribers of listeners.values())
        for (const subscriber of subscribers)
          subscriber({ hostId, type: 'resources-changed', value: { generation: resourceGeneration } })
    }
    const contextWindows = new ContextWindowStore(
      storagePaths.moduleDirectory(encodeURIComponent('@pi-meme/context-window')),
      () => settings.settings.contextWindowArchive === true,
    )
    await contextWindows.init()
    let contextCaptureBytes = 0
    const visualizations = new VisualizationStore(
      path.join(storagePaths.moduleDirectory(encodeURIComponent('@pi-meme/visualize')), 'artifacts'),
    )
    const temporaryVisualizations = new Map<string, VisualizationStore>()
    const visualizationStore = (temporaryRoot?: string) => {
      if (!temporaryRoot) return visualizations
      let store = temporaryVisualizations.get(temporaryRoot)
      if (!store) {
        store = new VisualizationStore(path.join(temporaryRoot, 'visualize'))
        temporaryVisualizations.set(temporaryRoot, store)
      }
      return store
    }
    const canonicalImageDataRoot = await realpath(root)
    const imageGeneration = new ImageGenerationService(
      new ImageConfigStore(storagePaths.imageGenerationFile, credentials),
      (name, bytes, signal, destinationDirectory) =>
        storeChatAttachment(root, name, Readable.from([bytes]), signal, { destinationDirectory }),
    )
    let builtins: Awaited<ReturnType<typeof createBuiltinModules>> | undefined
    let retireWorkers: (keys: string[]) => Promise<void>
    const workerSnapshots = new Map<string, ResourceSnapshot>()
    const workerReadSnapshots = new Map<
      string,
      {
        settings: typeof settings.settings
        tools: Record<string, boolean>
        instructions: Awaited<ReturnType<InstructionsStore['snapshot']>>
      }
    >()
    const resources = new ResourceStore(root, {
      hostId,
      getAppPackages: () => plugins?.resourcePackages() ?? [],
      onChange: (generation) => {
        publishResourcesChanged(generation)
        if (!builtins || closing) return
        for (const [key, previous] of workerSnapshots) {
          void resources
            .snapshot(previous.cwd)
            .then((next) => {
              if (workerSnapshots.get(key) === previous && next.id !== previous.id) return retireWorkers([key])
            })
            .catch((cause: unknown) =>
              emit('error', { generation: 0, sessionKey: key, message: `资源更新失败：${String(cause)}` }),
            )
        }
      },
    })
    await resources.init()
    const workerPlugins = new Map<string, PluginDescriptor[]>()
    const workerPluginIds = new Map<string, Set<string>>()
    const pluginNode =
      options.restrictedNode ?? process.env.PI_MEME_PLUGIN_NODE ?? (process.versions.electron ? '' : process.execPath)
    const pluginSandboxCapability = await probePluginSandbox(pluginNode)
    const workers = new Map<string, RuntimeSdkSession>()
    settings.setComposerHintObserver(async (enabled) => {
      await Promise.all([...workers.values()].map((session) => session.configureComposerHint(enabled)))
    })
    const workerPluginBridges = new Map<string, ReturnType<typeof createPluginCallBridge>>()
    const pluginCredentialPrefix = (id: string) => `plugin:${encodeURIComponent(id)}:http:`
    const credentialKey = (id: string, ref: string) => {
      if (!/^[\w.-]{1,128}$/.test(ref)) throw new Error('invalid-input: 凭据引用无效')
      return pluginCredentialPrefix(id) + ref
    }
    const pluginHttp = new PluginHttpBroker((id, ref) => {
      const value = credentials.get(credentialKey(id, ref))
      if (!value) return undefined
      try {
        return JSON.parse(value) as PluginCredentialValue
      } catch {
        return undefined
      }
    })
    const pluginCalls = new Map<string, { pluginId: string; controller: AbortController }>()
    const mcpConfigurationChanged = (cwd?: string) => {
      void pi
        .retireSessions((key) => {
          const actor = pi.getSessionContext(key)
          return actor.accessMode === 'full-access' && (!cwd || actor.cwd === cwd)
        })
        .catch((cause) => emit('error', { generation: 0, message: `MCP 配置已更新，刷新会话失败：${String(cause)}` }))
      systemChanged()
    }
    const pluginClient = new AsyncLocalStorage<string>()
    const goalRuns = new WeakMap<RuntimeSdkSession, GoalRun>()
    const admittedGoalRuns = new WeakMap<RuntimeSdkSession, Set<string>>()
    const memoryCoordinator = new MemoryCoordinator({
      hostId,
      service: () => memory,
      pi: () => pi,
      resolve: (key) => appControl!.sessionForRuntime(key),
      get: (ref) => appControl!.api.sessions.get(ref),
    })
    const createSession = (
      cwd: string,
      notify: Parameters<typeof createWorkerSession>[1],
      sessionKey = `worker:${randomUUID()}`,
      runtimePaths = paths,
      parentSessionKey?: string,
    ) => {
      if (parentSessionKey && temporarySessionOwners.has(parentSessionKey)) {
        temporarySessionOwners.set(sessionKey, temporarySessionOwners.get(parentSessionKey)!)
        temporaryChildRoot.set(sessionKey, temporaryChildRoot.get(parentSessionKey) ?? parentSessionKey)
      }
      if (parentSessionKey && temporaryPathsBySessionKey.has(parentSessionKey)) {
        temporaryPathsBySessionKey.set(sessionKey, temporaryPathsBySessionKey.get(parentSessionKey)!)
      }
      const effectivePaths =
        runtimePaths !== paths
          ? runtimePaths
          : (parentSessionKey && temporaryPathsBySessionKey.get(parentSessionKey)) ||
            (sessionKey && temporaryPathsBySessionKey.get(sessionKey)) ||
            paths
      const isTemporary = Boolean(effectivePaths.temporaryRoot)
      const swarmAllowed = () => !isTemporary && settings.settings.subagentsEnabled !== false
      const session = createWorkerSession(cwd, notify, effectivePaths, async (access, taskMode) => {
        const contextCaptureTargets = new Map<string, { ref: SessionRef; agent?: ContextWindowAgent }>()
        let contextCaptureClosed = false
        let snapshot =
          (parentSessionKey && workerSnapshots.get(parentSessionKey)) || (await resources.snapshotForExecution(cwd))
        let lease: ReturnType<PluginManager['acquire']> | undefined
        if (!canUseExternalAgentTools(access, taskMode)) {
          lease = plugins.acquire(() => false)
        } else if (parentSessionKey && workerPlugins.has(parentSessionKey)) {
          lease = plugins.acquire(undefined, workerPlugins.get(parentSessionKey))
        } else {
          for (let attempt = 0; attempt < 3; attempt++) {
            const disabled = new Set(
              (snapshot.appPlugins ?? []).filter((item) => !item.enabled).map((item) => item.owner.id),
            )
            const selectedAgents =
              agentSelections.get(parentSessionKey ?? sessionKey) ??
              appControl?.selectedAgentPlugins(parentSessionKey ?? sessionKey) ??
              settings.settings.defaultAgentPlugins ??
              []
            const catalog = plugins.list()
            const byId = new Map(catalog.map((item) => [item.id, item]))
            for (const id of selectedAgents) {
              const entry = byId.get(id)
              const reason = !entry
                ? '插件已卸载或不存在'
                : !entry.enabled
                  ? '插件已停用'
                  : disabled.has(id)
                    ? '当前项目已禁用此插件'
                    : entry.status === 'failed'
                      ? (entry.error ?? '插件加载失败')
                      : !entry.agent
                        ? '未提供可用的 Agent 入口'
                        : undefined
              if (reason) throw new Error(`operation-unavailable-in-runtime: 已选择的插件 ${id} 不可用：${reason}`)
            }
            const agentIds = new Set(catalog.filter((item) => item.agent).map((item) => item.id))
            const candidate = plugins.acquire(
              (id) => !disabled.has(id) && (!agentIds.has(id) || selectedAgents.includes(id)),
            )
            const generations = new Map(snapshot.appPlugins?.map((item) => [item.owner.id, item.owner.generation]))
            if (candidate.descriptors.every((item) => generations.get(item.id) === item.generation)) {
              lease = candidate
              break
            }
            await candidate.release()
            snapshot = await resources.snapshotForExecution(cwd)
          }
          if (!lease) throw new Error('插件在资源扫描期间更新，请重试当前任务')
        }
        const releaseResource = resources.acquire(snapshot)
        workerSnapshots.set(sessionKey, snapshot)
        workerReadSnapshots.set(sessionKey, {
          settings: structuredClone(settings.settings),
          tools: {
            codemodeEnabled: true,
            mcpEnabled: Boolean(settings.settings.mcpEnabled),
            subagentsEnabled: swarmAllowed(),
          },
          instructions: await instructions.snapshot(cwd),
        })
        workerPlugins.set(sessionKey, lease.descriptors)
        workerPluginIds.set(sessionKey, new Set(lease.retainedIds))
        workers.set(sessionKey, session)
        const pluginBridge = createPluginCallBridge({
          lease,
          manager: plugins,
          actor: () => ({
            ...collaboration.goalCaller(session),
            accessMode: session.getAccessMode(),
            mode: session.getTaskMode(),
          }),
          sessionRef: () => appControl!.sessionForRuntime(collaboration.goalCaller(session).rootSessionKey),
          node: pluginNode,
          runnerEntry: options.restrictedEntry ?? (process.env.PI_MEME_PLUGIN_ENTRY || undefined),
          dataRoot: root,
          http: pluginHttp,
          sandboxCapability: pluginSandboxCapability,
          ui: async (input, signal) => {
            const target = session as unknown as {
              pluginUi: (input: unknown) => Promise<unknown>
              pluginUiCancel: (scopeId: string) => Promise<void>
            }
            const scopeId = randomUUID()
            const cancel = () => {
              void target.pluginUiCancel(scopeId).catch(() => {})
            }
            signal.throwIfAborted()
            signal.addEventListener('abort', cancel, { once: true })
            try {
              return await target.pluginUi({ ...input, scopeId })
            } finally {
              signal.removeEventListener('abort', cancel)
            }
          },
        })
        workerPluginBridges.set(sessionKey, pluginBridge)
        return {
          credentials,
          acquireMcpRefreshLock,
          watchMcpCredentials: (listener) => {
            mcpCredentialListeners.add(listener)
            return () => mcpCredentialListeners.delete(listener)
          },
          notifyMcpCredential,
          dataRoot: root,
          settings: isTemporary ? { ...settings.settings, subagentsEnabled: false } : settings.settings,
          agentEntries: lease.agentEntries,
          resourceSnapshot: snapshot,
          promptTemplates: await readPiPrompts(root),
          workerPath: options.workerPath ?? fileURLToPath(new URL('./session-worker.ts', import.meta.url)),
          memory: async (request, signal) => {
            signal?.throwIfAborted()
            await memorySourceChanges
            if (!memory || !appControl) throw new Error('记忆服务尚未就绪')
            const actor = collaboration.goalCaller(session)
            const ref = await appControl.sessionForRuntime(actor.rootSessionKey)
            const projectId = ref.project?.projectId ?? ''
            if (request.kind === 'snapshot') return memory.snapshot(projectId)
            return memory.admit(projectId, request.epoch, request.entries, request.hasMemory)
          },
          admit: async (
            message,
            mode,
            continuation,
            signal,
            origin = continuation ? 'collaboration' : 'user',
            expected,
            sourceClientId,
            selectedModel,
          ) => {
            const actor = collaboration.goalCaller(session)
            const current = await appControl?.goalForRuntime(actor.rootSessionKey)
            const promptOrigin = origin === 'stopped' ? 'user' : origin
            if (
              origin === 'goal' &&
              (!current ||
                current.status !== 'active' ||
                current.goalId !== expected?.goalId ||
                current.revision !== expected?.revision)
            )
              throw new Error('目标已暂停或发生变更')
            if (mode === 'plan' && current?.status === 'active')
              await goals.stop(current.session, 'paused', '进入规划模式，目标已暂停')
            if (origin === 'recovery') await collaboration.admitRecovery(session, mode, signal)
            else await collaboration.admit(session, message, mode, origin === 'collaboration', signal)
            if (actor.depth === 0 && !continuation) {
              const admitted = collaboration.goalCaller(session)
              if (sourceClientId)
                executionClients.set(admitted.rootSessionKey, {
                  clientId: sourceClientId,
                  rootTaskId: admitted.rootTaskId,
                  epoch: admitted.epoch,
                  identity: systemClients.identity(sourceClientId),
                })
              else executionClients.delete(admitted.rootSessionKey)
              await appControl?.sessionForRuntime(admitted.rootSessionKey)
            }
            const run =
              actor.depth === 0
                ? await appControl?.admitGoal(actor.rootSessionKey, promptOrigin, expected)
                : current?.status === 'active'
                  ? await appControl?.goalRunForRuntime(actor.rootSessionKey)
                  : undefined
            if (run) {
              goalRuns.set(session, run)
              const known = admittedGoalRuns.get(session) ?? new Set<string>()
              known.add(`${run.goalId}:${run.cycleId}`)
              admittedGoalRuns.set(session, known)
            } else goalRuns.delete(session)
            if (actor.depth === 0 && promptOrigin !== 'collaboration') {
              try {
                await memoryCoordinator.begin(
                  actor.rootSessionKey,
                  message,
                  mode,
                  !continuation &&
                    promptOrigin === 'user' &&
                    Boolean(sourceClientId) &&
                    !sourceClientId!.startsWith('host-') &&
                    !sourceClientId!.startsWith('system-api:') &&
                    !temporaryPathsBySessionKey.has(sessionKey),
                  selectedModel,
                )
              } catch (cause) {
                emit('error', { generation: 0, message: `记忆来源登记失败：${String(cause)}` })
              }
            }
            const swarm =
              actor.depth === 0 && swarmAllowed()
                ? await collaboration
                    .swarmAdmission(session, origin === 'recovery' || origin === 'stopped')
                    .catch((cause: unknown) => {
                      console.error('读取 Swarm 任务状态失败', cause)
                      return undefined
                    })
                : undefined
            const browserCapability = browserCapabilityFor(initiatingClientFor(collaboration.goalCaller(session)))
            return {
              goalRun: run,
              taskProgressEnabled: settings.settings.taskProgressEnabled !== false,
              browserCapability,
              ...swarm,
            }
          },
          goal: async (request, run, signal) => {
            if (signal.aborted) throw new Error('目标请求已取消')
            const actor = collaboration.goalCaller(session)
            if (request.method === 'get')
              return actor.depth === 0 ? appControl?.goalForRuntime(actor.rootSessionKey) : undefined
            const current = goalRuns.get(session)
            if (!run || !current || run.goalId !== current.goalId || run.cycleId !== current.cycleId)
              throw new Error('目标请求来自过期执行')
            await goals.flush()
            if (request.method === 'gate') {
              const goal = goals.get(run.session)
              if (actor.depth === 0 && !request.tool && goal?.goalId === run.goalId && goal.status === 'complete')
                return goal
              goals.assertActive(run)
              return goal
            }
            if (actor.depth !== 0) throw new Error('子代理不能修改根目标')
            if (!['running', 'waiting_children', 'waiting_input'].includes(actor.status))
              throw new Error('目标执行已结束')
            const canComplete = await appControl!.goalCanComplete(actor.rootSessionKey)
            if (request.input.progress === 'waiting' && canComplete)
              throw new Error('没有仍在执行的子任务或待答交互，请记录实际进展或阻塞')
            return goals.update(run, request.input, canComplete)
          },
          goalUsage: async (run, entryId, usage, inputEntryId) => {
            if (!admittedGoalRuns.get(session)?.has(`${run.goalId}:${run.cycleId}`))
              throw new Error('用量来自未接纳的目标执行')
            await goals.usage(run, entryId, usage, inputEntryId)
          },
          contextCapture: async (capture) => {
            if (!appControl || closing || contextCaptureClosed || temporaryClosing.has(sessionKey)) return
            let target = contextCaptureTargets.get(capture.id)
            if (!target || capture.phase === 'payload') {
              if (capture.generation !== session.connection().generation) return
              const nativeId = session.getActiveSession().sessionId
              if (nativeId && nativeId !== capture.nativeSessionId) return
              if (!target) {
                const child = parentSessionKey ? collaboration.goalCaller(session) : undefined
                const rootKey = child?.rootSessionKey ?? sessionKey
                if (temporaryClosing.has(rootKey)) return
                const { hostId, sessionId } = await appControl.sessionForRuntime(rootKey)
                target = { ref: { hostId, sessionId }, agent: child && { agentId: child.agentId, name: child.name } }
              }
            }
            const { ref, agent } = target
            if (contextCaptureClosed || temporaryClosing.has(ref.sessionId)) return
            if (capture.phase === 'payload') contextCaptureTargets.set(capture.id, target)
            contextWindows.registerSession(ref.sessionId, effectivePaths.temporaryRoot)
            const bytes =
              Buffer.byteLength(capture.body ?? '') +
              (capture.reply ? Buffer.byteLength(JSON.stringify(capture.reply)) : 0)
            if (contextCaptureBytes + bytes > 64 * 1024 * 1024)
              capture = {
                ...capture,
                body: undefined,
                reply: undefined,
                bodyState: capture.body ? 'missing' : capture.bodyState,
              }
            const admittedBytes = capture.body || capture.reply ? bytes : 0
            contextCaptureBytes += admittedBytes
            try {
              const record = await contextWindows.capture(ref.sessionId, capture, agent)
              if (record && !temporaryClosing.has(ref.sessionId))
                await appControl.publishContext(ref, { requestId: record.id, revision: record.revision })
            } finally {
              contextCaptureBytes -= admittedBytes
              if (capture.phase !== 'payload') contextCaptureTargets.delete(capture.id)
            }
          },
          plugin: (request, signal) => pluginBridge.dispatch(request, signal),
          visualize: async (request, signal) => {
            signal.throwIfAborted()
            const { entries, leafId } = await session.getEntries()
            const references = projectBranchVisualizations(entries, leafId)
            const store = visualizationStore(effectivePaths.temporaryRoot)
            if (request.action === 'read') return store.read(request.reference, references)
            const actor = collaboration.goalCaller(session)
            const assertActive = () => {
              signal.throwIfAborted()
              const current = collaboration.goalCaller(session)
              if (
                current.runId !== actor.runId ||
                current.epoch !== actor.epoch ||
                current.executionGeneration !== actor.executionGeneration ||
                !['running', 'waiting_children', 'waiting_input'].includes(current.status)
              )
                throw new Error('草图请求来自已结束或过期执行')
            }
            assertActive()
            if (request.action !== 'save') throw new Error('草图请求无效')
            return store.save(request.input, `${sessionKey}:${actor.runId}:${request.callId}`, references, assertActive)
          },
          imageGeneration: async (request, signal) => {
            const actor = collaboration.goalCaller(session)
            const permitted = isBuiltinAgentToolAllowed('image_gen', effectiveAgentAccess(actor.accessMode, actor.mode))
            if (request.action === 'ready') return { ready: permitted && (await imageGeneration.ready()) }
            if (!permitted) throw new Error('当前任务模式或访问权限不允许生成图片')
            if (request.action !== 'generate') throw new Error('图片生成请求无效')
            const result = await imageGeneration.generate(request.input, request.sources, {
              cwd: actor.cwd,
              signal,
              destinationDirectory: effectivePaths.temporaryRoot
                ? path.join(effectivePaths.temporaryRoot, 'attachments')
                : undefined,
              assertActive: () => {
                const current = collaboration.goalCaller(session)
                if (
                  !isBuiltinAgentToolAllowed('image_gen', effectiveAgentAccess(current.accessMode, current.mode)) ||
                  current.runId !== actor.runId ||
                  current.epoch !== actor.epoch ||
                  current.executionGeneration !== actor.executionGeneration ||
                  !['running', 'waiting_children', 'waiting_input'].includes(current.status)
                )
                  throw new Error('图片请求来自已结束或过期执行')
              },
            })
            return result
          },
          system: async (request, signal) => {
            const actor = collaboration.goalCaller(session)
            const assertActive = () => {
              signal.throwIfAborted()
              const current = collaboration.goalCaller(session)
              if (
                current.runId !== actor.runId ||
                current.epoch !== actor.epoch ||
                current.executionGeneration !== actor.executionGeneration ||
                !['running', 'waiting_children', 'waiting_input'].includes(current.status)
              )
                throw new SystemReadError('cancelled', '工作台请求来自已结束或过期执行')
              if (
                !isBuiltinAgentToolAllowed(
                  request.write ? 'system_write' : 'system_read',
                  effectiveAgentAccess(current.accessMode, current.mode),
                )
              )
                throw new Error('工作台写操作需要普通模式和完全权限')
            }
            assertActive()
            const ref = request.write
              ? await appControl!.sessionForRuntime(actor.rootSessionKey)
              : appControl!.peekSessionForRuntime(actor.rootSessionKey)
            const api = appControl!.apiFor(`system-api:${ref.sessionId}`, ref)
            const memoryAccess = memory && memorySystem(memory, ref, ref.project?.projectId)
            const settingsReads = createSettingsReads({
              hostId,
              session: ref,
              cwd: actor.cwd,
              configuration: () => settings.snapshot(),
              models: () => models.snapshot(),
              modelDefaults: () => readConfiguredModelDefaults(paths.agentDir),
              modelAuth: () => readConfiguredModelAuth(credentials),
              imageGeneration: () => imageGeneration.config.snapshot(),
              subagents: async () =>
                (await optionalRuntimeExtensions(settings.settings, storagePaths.subagentsDirectory)).catalog,
              plugins: () => plugins.list(),
              pluginDiagnostics: () => plugins.diagnostics(),
              sessionPlugins: () => workerPlugins.get(actor.rootSessionKey) ?? [],
              mcp: () => mcp.snapshot(),
              mcpCatalog: () =>
                (
                  builtins!.services['mcp.catalog'] as {
                    read: (cwd: string) => import('@pi-meme/contracts/mcp').McpCatalog
                  }
                ).read(actor.cwd),
              usage: () => builtins!.handlers['settings:usage-stats'](),
              instructions: () => instructions.snapshot(actor.cwd),
              captured: () => workerReadSnapshots.get(actor.rootSessionKey),
              execution: () => ({ mode: actor.mode, accessMode: actor.accessMode }),
              runtime: () => ({
                hostId,
                version: options.appUpdate?.getInfo().version,
                distribution: options.appUpdate?.getInfo().kind,
                lastUpdateCheck: options.appUpdate?.getLastCheck(),
                piVersion: pi.connection().piVersion,
                platform: process.platform,
                arch: process.arch,
                nodeVersion: process.versions.node,
                status: closing ? 'stopping' : 'running',
                connection: pi.connection(),
              }),
              modules: () => builtins!.diagnostics(),
              services: () => Object.keys(builtins!.services),
              sandbox: () => (builtins!.services['agent.sandbox'] as { capability: () => unknown }).capability(),
              storage: () => ({
                hostId,
                dataRoot: root,
                source:
                  process.env.PI_MEME_HOME && hostDataRoot(process.env.PI_MEME_HOME) === root
                    ? 'environment'
                    : options.dataRoot
                      ? 'custom'
                      : 'default',
                status: closing ? 'unknown' : 'ready',
              }),
            })
            const resolveReadWorkspace = async (target: unknown = ref) => {
              if (!target || typeof target !== 'object' || !('hostId' in target) || target.hostId !== hostId)
                throw new SystemReadError('invalid-input', '读取目标必须属于当前 Host')
              if ('projectId' in target)
                return (await api.projects.get(target as import('@pi-meme/contracts/app-host').ProjectRef)).cwd
              if ('sessionId' in target)
                return (await api.sessions.get(target as import('@pi-meme/contracts/app-host').SessionRef)).cwd
              throw new SystemReadError('invalid-input', '读取目标必须是 ProjectRef 或 SessionRef')
            }
            const resourceReads = createResourceReads(resources, resolveReadWorkspace)
            const pagedFiles = createWorkspaceFiles(resolveReadWorkspace, canonicalImageDataRoot)
            const safeMcp = async () => {
              const value = await mcp.snapshot()
              return {
                revision: value.revision,
                error: value.error ? { code: 'mcp-configuration-error' } : undefined,
                servers: value.servers.map((entry) => {
                  const config = entry.config as Record<string, unknown> | undefined
                  return {
                    name: entry.name,
                    error: entry.error ? { code: 'mcp-entry-error' } : undefined,
                    enabled: config?.enabled !== false,
                    transport: config?.command ? 'stdio' : 'http',
                    authorized: entry.authorized,
                  }
                }),
              }
            }
            const profile = async () => {
              const value = await settings.getUserProfile()
              const { avatarUrl, ...fields } = value
              return { profile: { ...fields, hasAvatar: Boolean(avatarUrl) }, revision: revisionOf(value) }
            }
            const initiatingClient = () => initiatingClientFor(actor)
            const maxBrowserFileBytes = 16 * 1024 * 1024
            const maxBrowserUploadTotalBytes = 32 * 1024 * 1024
            const resolveBrowserRelative = async (relative: string) => {
              if (!actor.cwd) throw new SystemReadError('disabled', '当前会话未绑定工作区目录')
              if (
                typeof relative !== 'string' ||
                !relative.trim() ||
                path.isAbsolute(relative) ||
                /[\\:\0]/.test(relative) ||
                relative.split('/').some((part) => !part || part === '.' || part === '..')
              )
                throw new SystemReadError('invalid-input', '路径必须是工作区内的合法相对路径')
              const root = await realpath(actor.cwd)
              const resolved = path.resolve(root, relative)
              if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`))
                throw new SystemReadError('permission-denied', '文件路径越出工作区范围')
              return { root, resolved }
            }
            const operations = createSystemOperations({
              api,
              session: ref,
              terminal,
              canWrite: isBuiltinAgentToolAllowed('system_write', effectiveAgentAccess(actor.accessMode, actor.mode)),
              identity: JSON.stringify([ref, actor.rootTaskId, actor.runId, actor.epoch, actor.executionGeneration]),
              swarm: swarmAllowed()
                ? (invocation) => {
                    assertActive()
                    return collaboration.dispatchSwarm(
                      session,
                      { ...invocation, id: randomUUID() },
                      signal,
                      request.write ? undefined : { peekBoard: true },
                    )
                  }
                : undefined,
              results: readResults,
              browserFiles: {
                prepareUpload: async (paths) => {
                  const files: Array<{ name: string; dataBase64: string; size: number }> = []
                  let total = 0
                  for (const relative of paths) {
                    const { root, resolved } = await resolveBrowserRelative(relative)
                    let realFile: string
                    try {
                      realFile = await realpath(resolved)
                    } catch {
                      throw new SystemReadError('not-found', `工作区文件不存在：${relative}`)
                    }
                    if (realFile !== root && !realFile.startsWith(`${root}${path.sep}`))
                      throw new SystemReadError('permission-denied', '文件路径越出工作区范围')
                    assertPublicHostPath(canonicalImageDataRoot, realFile)
                    const handle = await open(realFile, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
                    try {
                      const info = await handle.stat()
                      if (!info.isFile()) throw new SystemReadError('invalid-input', `只能上传普通文件：${relative}`)
                      if (info.size > maxBrowserFileBytes)
                        throw new SystemReadError('invalid-input', `单个上传文件不能超过 16 MiB：${relative}`)
                      total += info.size
                      if (total > maxBrowserUploadTotalBytes)
                        throw new SystemReadError('invalid-input', '单次上传文件总大小不能超过 32 MiB')
                      const buffer = Buffer.alloc(info.size)
                      let offset = 0
                      while (offset < buffer.length) {
                        const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset)
                        if (!bytesRead) break
                        offset += bytesRead
                      }
                      files.push({
                        name: path.basename(realFile),
                        dataBase64: buffer.subarray(0, offset).toString('base64'),
                        size: offset,
                      })
                    } finally {
                      await handle.close()
                    }
                  }
                  return files
                },
                saveDownload: async (relativePath, dataBase64) => {
                  const { root, resolved } = await resolveBrowserRelative(relativePath)
                  const bytes = Buffer.from(dataBase64, 'base64')
                  if (bytes.length > maxBrowserFileBytes)
                    throw new SystemReadError('invalid-input', '下载文件超过 16 MiB 工作区保存上限')
                  const targetParent = path.dirname(resolved)
                  const segments = path.relative(root, targetParent).split(path.sep).filter(Boolean)
                  let checkDir = root
                  for (const segment of segments) {
                    checkDir = path.join(checkDir, segment)
                    try {
                      const info = await lstat(checkDir)
                      if (info.isSymbolicLink()) {
                        const realSegment = await realpath(checkDir)
                        if (realSegment !== root && !realSegment.startsWith(`${root}${path.sep}`))
                          throw new SystemReadError('permission-denied', '目标路径经过的符号链接越出工作区范围')
                        checkDir = realSegment
                      } else if (!info.isDirectory()) {
                        throw new SystemReadError('invalid-input', '目标父路径包含非目录文件')
                      }
                    } catch (cause) {
                      if ((cause as NodeJS.ErrnoException).code === 'ENOENT') break
                      throw cause
                    }
                  }
                  await mkdir(targetParent, { recursive: true })
                  const realParent = await realpath(targetParent)
                  if (realParent !== root && !realParent.startsWith(`${root}${path.sep}`))
                    throw new SystemReadError('permission-denied', '目标目录越出工作区范围')
                  const targetPath = path.join(realParent, path.basename(resolved))
                  assertPublicHostPath(canonicalImageDataRoot, targetPath)
                  try {
                    const existing = await lstat(targetPath)
                    if (existing.isSymbolicLink() || existing.isDirectory())
                      throw new SystemReadError('invalid-input', '目标路径是符号链接或目录，无法写入')
                  } catch (cause) {
                    if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause
                  }
                  const temporary = `${targetPath}.${randomUUID()}.tmp`
                  try {
                    await writeFile(temporary, bytes, { mode: 0o600 })
                    await rename(temporary, targetPath)
                  } finally {
                    await rm(temporary, { force: true })
                  }
                  return { savedPath: relativePath, size: bytes.length }
                },
              },
              clientUnavailableReason: () => (initiatingClient() ? 'not-supported' : 'disconnected'),
              clientAvailable: (operation) => systemClients.supports(initiatingClient(), operation),
              client: async (operation, args) => {
                assertActive()
                return systemClients.request(initiatingClient(), ref, operation, args, signal)
              },
              read: async (operation, args) => {
                assertActive()
                if (operation.startsWith('memory.')) {
                  if (!memoryAccess) throw new SystemReadError('not-supported', '当前服务不支持记忆')
                  return memoryAccess.read(operation, args)
                }
                if (
                  systemSessionReadDefinitions.some((definition) => definition.name === operation) ||
                  operation === 'terminal.list' ||
                  operation === 'terminal.read'
                )
                  return appControl!.systemRead(operation, args, ref)
                if (systemSettingsReadDefinitions.some((definition) => definition.name === operation))
                  return settingsReads.read(operation, args)
                if (systemResourceReadDefinitions.some((definition) => definition.name === operation))
                  return resourceReads.read(operation, args)
                if (operation === projectAuditOperation.name)
                  return appControl!.auditProject(ref, args[0], {
                    instructions: workerReadSnapshots.get(actor.rootSessionKey)?.instructions,
                    resources: workerSnapshots.get(actor.rootSessionKey),
                    catalog: () => resources.peekCatalog(ref.cwd),
                    assertActive,
                  })
                if (operation === 'files.listPage') {
                  const query = readRecord(args[0], ['relativePath', 'cursor', 'offset', 'limit', 'revision'])
                  const selected = (args[1] ?? ref) as import('@pi-meme/contracts/app-host').WorkspaceRef
                  return pagedFiles.listPage(
                    selected,
                    query.relativePath === undefined || query.relativePath === ''
                      ? ''
                      : readString(query.relativePath, '目录相对路径', 4096),
                    query,
                  )
                }
                if (operation === 'files.readPiece') {
                  const query = readRecord(args[0], ['relativePath', 'offset', 'limit', 'revision'])
                  const selected = (args[1] ?? ref) as import('@pi-meme/contracts/app-host').WorkspaceRef
                  return pagedFiles.readPiece(selected, readString(query.relativePath, '文件相对路径', 4096), query)
                }
                if (operation === 'events.read') {
                  const query = readRecord(args[0], ['project', 'session', 'terminalId', 'after', 'limit'])
                  const project = query.project as import('@pi-meme/contracts/app-host').ProjectRef | undefined
                  const selected = (query.session ?? (project ? undefined : ref)) as
                    import('@pi-meme/contracts/app-host').SessionRef | undefined
                  if (project) await api.projects.get(project)
                  if (selected) await api.sessions.get(selected)
                  if (query.terminalId !== undefined) {
                    const allowed = await api.terminal.list?.()
                    if (!allowed?.some((entry) => entry.terminalId === query.terminalId))
                      throw new SystemReadError('permission-denied', '没有读取此终端事件的权限')
                  }
                  const limit = readInteger(query.limit, 50, 100, 1)
                  const page = await api.events.read({
                    projectId: project?.projectId,
                    sessionId: selected?.sessionId,
                    terminalId: query.terminalId as string | undefined,
                    after: query.after as import('@pi-meme/contracts/app-host').EventCursor | undefined,
                  })
                  const events = page.events.slice(0, limit).map((event) => {
                    const value = event.value as Record<string, unknown>
                    const safeValue: Record<string, unknown> = {}
                    if (value && typeof value === 'object')
                      for (const key of [
                        'operationId',
                        'submissionId',
                        'runId',
                        'sessionId',
                        'projectId',
                        'terminalId',
                        'requestId',
                        'revision',
                        'status',
                        'outputSequence',
                        'exitCode',
                        'reason',
                      ]) {
                        const item = value[key]
                        if (key === 'reason') {
                          safeValue.reason = 'changed'
                          continue
                        }
                        if (
                          (typeof item === 'string' && item.length <= 256) ||
                          typeof item === 'number' ||
                          typeof item === 'boolean'
                        )
                          safeValue[key] = item
                      }
                    return { ...event, value: safeValue }
                  })
                  const last = events.at(-1)
                  const cursor = last ? { journalEpoch: last.journalEpoch, seq: last.seq } : page.cursor
                  return {
                    events,
                    cursor,
                    nextAfter: page.events.length > events.length ? cursor : undefined,
                    resyncRequired: page.resyncRequired,
                  }
                }
                if (operation === 'profile.get') return profile()
                if (operation === 'profile.avatar') {
                  const value = await settings.getUserProfile()
                  const match = value.avatarUrl?.match(/^data:([^;]+);base64,(.+)$/)
                  return match ? { type: 'image', mimeType: match[1], data: match[2] } : { hasAvatar: false }
                }
                if (operation === 'usage.get') return builtins!.handlers['settings:usage-stats']()
                if (operation === 'mcp.get') return safeMcp()
                if (operation === 'instructions.get') return instructions.snapshot(actor.cwd)
                if (operation === 'resources.list') return resources.snapshot(actor.cwd)
                if (operation === 'commands.list') return session.getCommands()
                if (operation === 'schedules.schema')
                  return {
                    name: 'string',
                    prompt: 'string',
                    project: '{hostId,projectId} 可选',
                    rule: {
                      once: '{kind:"once",at:ISO时间,timeZone:IANA时区}',
                      daily: '{kind:"daily",time:"HH:mm",timeZone:IANA时区}',
                      weekly: '{kind:"weekly",time:"HH:mm",weekdays:[0到6],timeZone:IANA时区}',
                      interval:
                        '{kind:"interval",every:正整数,unit:"minutes"|"hours",anchor:ISO时间,timeZone:IANA时区}',
                    },
                    newSessionEachRun: 'boolean',
                    notification: 'all | failures | off',
                    configuration: {
                      model: '{provider,id}，使用 models.list 查询',
                      thinkingLevel: 'off | minimal | low | medium | high | xhigh | max',
                      accessMode: 'read-only | workspace-write | full-access',
                      agentPlugins: 'string[]',
                    },
                  }
                throw new Error('读取操作未实现')
              },
              write: (operation, args) => {
                const pending = systemWrites.then(async () => {
                  assertActive()
                  let result: unknown
                  if (operation.startsWith('memory.')) {
                    if (!memoryAccess) throw new Error('当前服务不支持记忆')
                    return memoryAccess.write(operation, args, {
                      idempotencyKey: createHash('sha256')
                        .update(JSON.stringify([ref.sessionId, actor.runId, request.callId]))
                        .digest('hex'),
                    })
                  }
                  if (operation === 'profile.save') {
                    const current = await profile()
                    if (args[1] !== current.revision) throw new Error('个人资料已变化，请重新读取')
                    if (!args[0] || typeof args[0] !== 'object' || Array.isArray(args[0]))
                      throw new Error('个人资料参数无效')
                    const input = args[0] as Record<string, unknown>
                    if (
                      Object.keys(input).some(
                        (key) =>
                          !['name', 'username', 'email', 'avatarData', 'avatarText'].includes(key) ||
                          typeof input[key] !== 'string',
                      )
                    )
                      throw new Error('个人资料字段无效')
                    await settings.saveUserProfile(input)
                    result = await profile()
                  } else if (operation === 'mcp.save') {
                    await mcp.save(args[0] as import('@pi-meme/contracts/mcp').SaveMcpServer, true)
                    mcpConfigurationChanged()
                    result = { ...(await safeMcp()), reload: '新会话或重新加载后生效；当前执行保持原资源快照' }
                  } else if (operation === 'mcp.delete') {
                    await mcp.delete(args[0] as import('@pi-meme/contracts/mcp').DeleteMcpServer)
                    mcpConfigurationChanged()
                    result = { ...(await safeMcp()), reload: '新会话或重新加载后生效；当前执行保持原资源快照' }
                  } else if (operation === 'instructions.save') {
                    await instructions.save(parseSaveInstruction(args[0]))
                    result = {
                      snapshot: await instructions.snapshot(actor.cwd),
                      reload: '新会话或重新加载后生效；当前执行不重启',
                    }
                  } else throw new Error('写操作未实现')
                  systemChanged()
                  return result
                })
                systemWrites = pending.catch(() => {})
                return pending
              },
            })
            assertActive()
            return request.write && !request.operation.startsWith('memory.')
              ? appControl!.store.mutate(
                  `system:${ref.sessionId}:${actor.runId}`,
                  request.callId,
                  request.operation,
                  request.args,
                  async () => {
                    assertActive()
                    return operations.execute(request)
                  },
                )
              : operations.execute(request)
          },
          recordTurnChange: (change) => collaboration.recordTurnChange(session, change),
          activity: (request, signal) => activityBridge.dispatch(session, request, signal),
          swarm: async (request, signal) => {
            if (isTemporary) throw new Error('临时会话不支持 Swarm')
            if (settings.settings.subagentsEnabled === false) {
              const settling =
                request.method === 'read_board' ||
                (request.method === 'swarm' &&
                  (request.params.action === 'finish' || request.params.action === 'status'))
              if (!settling || collaboration.goalCaller(session).depth === 0) throw new Error('Swarm 已停用')
            }
            return collaboration.dispatchSwarm(session, request, signal)
          },
          savePlan: (input, signal) => collaboration.savePlan(session, input, signal),
          syncPlan: (force) => collaboration.syncPlan(session, force),
          historyEdited: async () => {
            const actor = collaboration.goalCaller(session)
            if (actor.depth === 0) await memoryCoordinator.historyEdited(actor.rootSessionKey)
            await collaboration.historyEdited(session)
          },
          resolvePlan: (reference, signal) => collaboration.resolvePlan(session, reference, signal),
          release: async () => {
            contextCaptureClosed = true
            try {
              await memoryCoordinator
                .cancel(sessionKey)
                .catch((cause) => emit('error', { generation: 0, message: `释放记忆轮次失败：${String(cause)}` }))
              try {
                await pluginBridge.close()
              } finally {
                await lease.release()
              }
            } finally {
              await Promise.allSettled(
                [...contextCaptureTargets].map(([id, { ref }]) => contextWindows.abortPending(ref.sessionId, id)),
              )
              contextCaptureTargets.clear()
              releaseResource()
              workerPluginBridges.delete(sessionKey)
              workerSnapshots.delete(sessionKey)
              workerReadSnapshots.delete(sessionKey)
              workerPlugins.delete(sessionKey)
              workerPluginIds.delete(sessionKey)
              workers.delete(sessionKey)
              publishResourcesChanged()
            }
          },
        }
      })
      return session
    }
    const accessStore = new AgentAccessStore(storagePaths.agentPermissionsFile)
    pi = new PiSessionPool(
      paths.workspaceDataRoot,
      {
        connection: (value) => emit('connection', value),
        event: (value) => {
          if (value.sessionKey && pi) {
            const state = pi.readSessionBinding(value.sessionKey).state
            memoryCoordinator.observeState(
              value.sessionKey,
              Boolean(state.isStreaming || state.isCompacting || state.isPaused || state.pendingMessageCount),
            )
          }
          emit('event', value)
        },
        error: (value) => emit('error', value),
        sessionsChanged: (change) => {
          for (const file of change?.paths ?? []) sessions.invalidate(file, change!.kind)
          // Cache rewrites also follow ordinary completed turns; only changed native sources are revoked.
          if (change?.kind === 'rewrite' && memory && appControl) {
            const ids = appControl.store.state.sessions
              .filter((session) => session.sessionFile && change.paths.includes(session.sessionFile))
              .map((session) => session.sessionId)
            if (ids.length) {
              memorySourceChanges = memorySourceChanges
                .catch(() => {})
                .then(() => memory!.revalidateSessionHistory(ids))
              void memorySourceChanges.catch((cause) =>
                emit('error', { generation: 0, message: `记忆来源失效失败：${String(cause)}` }),
              )
            }
          }
          emit('sessions-changed')
        },
      },
      accessStore,
      paths,
      credentials,
      (cwd, notify, runtimePaths, _credentials, _mcp, sessionKey) =>
        createSession(cwd, notify, sessionKey, runtimePaths),
    )
    pi.configureCheckoutGate(assertCheckoutAvailable)
    collaboration = createHostCollaborationBridge({
      getSubagentDefaults: () => settings.snapshot().settings.subagentDefaults,
      listSwarmModels: () => modelService.list(),
      prepareSwarmRuntime: (key, revision) => {
        if (closing) throw new Error('服务正在退出，操作未执行')
        return pi.prepareSwarmRuntime(key, revision)
      },
      resolveSwarmRoot: async (key) => {
        const { hostId, sessionId } = await appControl!.sessionForRuntime(key)
        return { hostId, sessionId }
      },
      onSwarmChange: (ref, change) => appControl?.publishSwarmChange(ref, change),
      dataRoot: root,
      collaborationRootsDirectory: storagePaths.collaborationRootsDirectory,
      collaborationPlansFile: storagePaths.collaborationPlansFile,
      plansDataDirectory: storagePaths.plansDataDirectory,
      assertCheckoutAvailable,
      stopServicesForRun: (run) => activities.stopRun(run),
      createSession: (cwd, notify, key, parentKey) => createSession(cwd, notify, key, paths, parentKey),
      emit: (value) => {
        if (value.agentId && value.agentId === value.rootAgentId && value.sessionKey)
          pi.publishSessionEvent(value.sessionKey, value)
        else emit('event', value)
        if (
          value.event.type === 'agents_update' ||
          (value.agentId !== value.rootAgentId &&
            ['extension_ui_request', 'extension_ui_closed', 'extension_ui_timeout'].includes(value.event.type))
        )
          emit('sessions-changed')
      },
    })
    const withFileUndo = async (cwd: string, operation: () => Promise<void>, excludeUndoSessionKey?: string) => {
      const directory = await realpath(cwd)
      await serializeGit(directory, async () => {
        assertCheckoutAvailable(directory)
        checkoutGates.add(directory)
        try {
          pi.assertCheckoutIdle(() => true, excludeUndoSessionKey)
          collaboration.assertCheckoutIdle(() => true)
          activityBridge.assertIdle(directory)
          await operation()
        } finally {
          checkoutGates.delete(directory)
        }
      })
    }
    pi.configureFileUndo(withFileUndo)
    const bindRoot = async (key: string, ref?: SessionRef) => collaboration.bindRoot(pi.readSessionBinding(key), ref)
    pi.configureCollaboration({
      activityBySession: () => collaboration.activityBySession(),
      pause: async (key) => {
        await bindRoot(key)
        const goal = await appControl?.goalForRuntime(key)
        if (goal?.status === 'active') {
          await goals.stop(goal.session, 'paused', '用户停止了目标执行')
          await pi.abort(key)
          return
        }
        await collaboration.pauseRoot(key)
      },
      resume: async (key) => {
        await bindRoot(key)
        await collaboration.resumeRoot(key)
      },
      beforePolicyChange: async (key, access, mode) => {
        await bindRoot(key)
        await collaboration.assertSessionIdle(key)
        appControl?.assertPolicyQueueIdle(key)
        await activityBridge.waitForStarts(key)
        if (appControl) {
          const ref = await appControl.sessionForRuntime(key)
          appControl.assertActivityAccess(ref, effectiveAgentAccess(access, mode))
        }
      },
      beforeExecution: async (key, access, mode) => {
        await activityBridge.waitForStarts(key)
        if (appControl) {
          const ref = await appControl.sessionForRuntime(key)
          appControl.assertActivityAccess(ref, effectiveAgentAccess(access, mode))
        }
      },
      modeChanged: async (key, mode) => {
        await bindRoot(key)
        await collaboration.setSessionMode(key, mode)
      },
      decorateEvent: (key, event) => collaboration.decorateRootEvent(key, event),
      beforePrompt: async (key) => {
        await bindRoot(key)
      },
      beforeUndo: (key) => collaboration.prepareUndo(key),
      beforeFork: (key, agentIds) => collaboration.prepareFork(key, agentIds),
      forked: async (source, key, agentIds) => {
        await collaboration.adoptFork(source, pi.readSessionBinding(key), agentIds)
      },
      settled: async (key, event) => {
        await bindRoot(key)
        await collaboration.rootSettled(key, event)
      },
      failed: async (key, cause, runId) => {
        await bindRoot(key)
        await collaboration.rootFailed(key, cause, runId)
      },
      stop: async (key) => {
        await bindRoot(key)
        const goal = await appControl?.goalForRuntime(key)
        if (goal?.status === 'active') await goals.stop(goal.session, 'paused', '目标执行已停止')
        await collaboration.stopRoot(key)
      },
    })
    closeAndDestroyTemporarySession = async (clientId: string, info: TemporarySessionInfo) => {
      const inFlight = inFlightClosing.get(info.sessionKey)
      if (inFlight) return inFlight

      temporaryClosing.add(info.sessionKey)

      const performClose = async () => {
        const ref = info.ref ?? (await appControl?.sessionForRuntime(info.sessionKey))
        if (ref) {
          info.ref = ref
          temporaryClosing.add(ref.sessionId)
        }
        const targetSessionIds = [info.sessionKey, ...(ref ? [ref.sessionId] : [])]

        if (pi.hasSession(info.sessionKey)) {
          await bindRoot(info.sessionKey)
          await collaboration.stopRoot(info.sessionKey)
          await activityBridge.waitForStarts(info.sessionKey)
          if (ref) {
            for (const activity of activities.list(ref).activities) {
              if (isLiveServiceActivity(activity)) {
                await activities.stop(ref, activity.serviceId, '关闭临时会话')
              }
            }
          }
          await pi.closeTemporarySession(info.sessionKey)
        }

        if (ref) {
          await appControl?.waitForSessionOperations(ref.sessionId)
        }

        await contextWindows.deleteSessions(targetSessionIds)
        await collaboration.deleteTemporarySessions({
          sessionIds: targetSessionIds,
          sessionFiles: [],
        })

        if (ref) {
          await goals.deleteSessions([ref.sessionId])
        }

        if (ref?.sessionFile) {
          await accessStore.remove([ref.sessionFile])
        }

        await appControl!.deleteSessions({
          deletedPaths: ref?.sessionFile ? [ref.sessionFile] : [],
          deletedKeys: [info.sessionKey],
          deletedSessionIds: ref ? [ref.sessionId] : [],
        })

        const controllers = temporaryUploadControllers.get(info.sessionKey)
        if (controllers) {
          for (const c of controllers) c.abort()
        }
        const uploads = temporaryUploads.get(info.sessionKey)
        if (uploads && uploads.size > 0) {
          await Promise.allSettled(uploads)
        }

        await rm(info.temporaryRoot, { recursive: true, force: true })
        temporaryVisualizations.delete(info.temporaryRoot)

        for (const [key] of [...temporarySessionOwners.entries()]) {
          if (key === info.sessionKey || temporaryChildRoot.get(key) === info.sessionKey) {
            temporarySessionOwners.delete(key)
            temporaryChildRoot.delete(key)
            temporaryPathsBySessionKey.delete(key)
            agentSelections.delete(key)
            workerPlugins.delete(key)
            workerPluginIds.delete(key)
            workerSnapshots.delete(key)
          }
        }
        temporaryUploads.delete(info.sessionKey)
        temporaryUploadControllers.delete(info.sessionKey)
        temporarySessions.delete(info.sessionKey)
        removeClientTemporaryIndex(clientId, info.sessionKey)
        pi.releaseClientView(info.view)
        temporaryClosing.delete(info.sessionKey)
        if (ref) temporaryClosing.delete(ref.sessionId)
      }

      const closePromise = performClose().finally(() => {
        if (inFlightClosing.get(info.sessionKey) === closePromise) {
          inFlightClosing.delete(info.sessionKey)
        }
      })
      inFlightClosing.set(info.sessionKey, closePromise)
      return closePromise
    }
    retireWorkers = async (keys: string[]) => {
      const temporary = keys.filter((key) => key.startsWith('worker:')).map((key) => workers.get(key))
      const coordinated = await pi.retireSessions(
        (key) => keys.includes(key),
        async () => {
          await collaboration.retireSessions(keys)
        },
      )
      if (!coordinated) await collaboration.retireSessions(keys)
      await Promise.all(temporary.map((session) => session?.stopAndWait()))
    }
    cleanup = async () => {
      await (
        builtins?.services['host.schedules.runtime'] as
          import('@pi-meme/schedules/server/service').ScheduleService | undefined
      )?.beginShutdown()
      await collaboration?.stopAndWait()
      await pi.stopAndWait()
      await activities.dispose()
      await plugins?.dispose()
      await builtins?.dispose()
      await resources.waitForIdle()
      await (credentials as SecureCredentialStorage & { flush?: () => Promise<void> }).flush?.()
    }
    pi.configureWorkspaces({
      kind: (cwd) => projects.kind(cwd),
      sourceProjectCwd: (cwd) => projects.sourceProjectCwd(cwd),
      createStandaloneDirectory: () => projects.createStandaloneDirectory(),
    })
    pi.configureCapabilities({
      codemodeEnabled: true,
      mcpEnabled: settings.settings.mcpEnabled ?? false,
    })
    if (settings.settings.defaultAccessMode) await pi.configureDefaultAccessMode(settings.settings.defaultAccessMode)
    models = new ModelConfigStore(storagePaths.modelsFile, credentials, paths.agentDir)
    modelService = new ModelService(pi, models)
    await modelService.refreshCatalog()
    mcp = new McpConfigStore(root, credentials, (provider, origin) =>
      modelService.providerAllowsOrigin(provider, origin),
    )
    const uiDescriptors = (descriptors: PluginDescriptor[]) =>
      descriptors.map((descriptor) => ({
        ...descriptor,
        iconUrl: descriptor.display?.icon
          ? `/api/plugins/${instanceId}/${encodeURIComponent(descriptor.id)}/${descriptor.generation}/${descriptor.display.icon}`
          : undefined,
        ui: descriptor.ui
          ? `/api/plugins/${instanceId}/${encodeURIComponent(descriptor.id)}/${descriptor.generation}/${descriptor.ui}`
          : undefined,
      }))
    const sessionDescriptors = async (sessionId?: string) => {
      const cwd = (sessionId && workerSnapshots.get(sessionId)?.cwd) || pi.cwd
      const disabled = await resources.disabledAppPluginIds(cwd)
      const current = new Map(plugins.list().map((entry) => [entry.id, entry]))
      if (sessionId && workerPlugins.has(sessionId)) {
        const retained = workerPlugins.get(sessionId)!
        // 未进入 Worker 的插件仍可提供 UI；Agent 工具和技能继续由 Worker 快照决定。
        for (const entry of current.values())
          if (
            !entry.ui &&
            (entry.agent || entry.resources?.skills?.length) &&
            !retained.some((old) => old.id === entry.id)
          )
            current.delete(entry.id)
        for (const entry of retained) {
          const latest = current.get(entry.id)
          current.set(
            entry.id,
            latest && latest.policyHash === entry.policyHash
              ? { ...entry, grant: latest.grant, grantChanging: latest.grantChanging }
              : entry,
          )
        }
      }
      const retainedIds = new Set(sessionId ? workerPlugins.get(sessionId)?.map((item) => item.id) : [])
      return uiDescriptors([...current.values()].filter((item) => retainedIds.has(item.id) || !disabled.has(item.id)))
    }
    const enrichSnapshot = async (value: Snapshot, window?: SessionWindow) => {
      const key = value.connection.sessionKey
      const binding = key ? pi.readSessionBinding(key) : undefined
      const [uiPlugins] = await Promise.all([
        sessionDescriptors(key),
        binding ? collaboration.bindRoot(binding) : undefined,
      ])
      const savedMode = key ? await collaboration.getSessionMode(key) : undefined
      if (key && binding && savedMode)
        pi.restoreSessionMode(key, savedMode, { mode: binding.state.mode, revision: binding.modeRevision })
      const [appSession, coordinated] = await Promise.all([
        key ? appControl?.sessionForRuntime(key) : undefined,
        key ? collaboration.snapshot(key) : {},
      ])
      const attention =
        appSession && !appSession.temporary ? await sessionAttention.forSnapshot(appSession, value) : undefined
      const policy = key ? pi.readSessionBinding(key) : undefined
      return {
        ...projectSessionImages(value, window),
        appSession,
        sessionAttention: attention,
        goalsSupported: true,
        promptReceiptsSupported: true,
        goal: appSession ? goals.get(appSession) : undefined,
        connection: {
          ...value.connection,
          ...policy?.executionPolicy,
          sourceProjectCwd: projects.sourceProjectCwd(value.connection.cwd),
          restrictedPluginRuntimeSupported: pluginSandboxCapability.supported,
          restrictedPluginRuntimeReason: pluginSandboxCapability.reason,
        },
        state: {
          ...value.state,
          ...(policy ? { mode: policy.state.mode } : {}),
          resourceSnapshot: key ? workerSnapshots.get(key) : undefined,
        },
        ...coordinated,
        uiPlugins,
      }
    }
    const snapshot = async (window?: SessionWindow) => enrichSnapshot(await pi.snapshot(window), window)
    const readSessionsSnapshot = sessions.getSnapshot.bind(sessions)
    sessions.getSnapshot = async (...args): Promise<PiSessionsSnapshot> => {
      const [raw, children] = await Promise.all([readSessionsSnapshot(...args), collaboration.getChildSessions()])
      const activities = collaboration.activityBySession()
      const attention = (session: PiSessionSummary) => {
        const activity = activities.get(session.id) ?? activities.get(session.path)
        return {
          ...session,
          ...projectSessionActivity('idle', false, Boolean(activity?.runningChild), activity?.inputRequestIds ?? []),
        }
      }
      const value = {
        ...raw,
        recents: raw.recents.map(attention),
        standaloneSessions: raw.standaloneSessions?.map(attention),
        projects: raw.projects.map((group) => ({ ...group, sessions: group.sessions.map(attention) })),
      }
      if (!children.length) return value
      const files = new Set(children.flatMap((child) => (child.sessionFile ? [child.sessionFile] : [])))
      const ids = new Set(children.flatMap((child) => (child.sessionId ? [child.sessionId] : [])))
      const visible = (entry: PiSessionsSnapshot['recents'][number]) => !files.has(entry.path) && !ids.has(entry.id)
      const groups = value.projects
        .map((group) => {
          const entries = group.sessions.filter(visible)
          return {
            ...group,
            sessions: entries,
            sessionCount: group.sessionCount - (group.sessions.length - entries.length),
          }
        })
        .filter((group) => group.sessionCount > 0)
      const standalone = value.standaloneSessions?.filter(visible)
      const all = new Map(
        [...groups.flatMap((group) => group.sessions), ...(standalone ?? []), ...value.recents.filter(visible)].map(
          (entry) => [entry.path, entry],
        ),
      )
      return {
        ...value,
        recents: [...all.values()]
          .sort(
            (a, b) =>
              Date.parse(b.completedAt ?? '1970-01-01T00:00:00.000Z') -
              Date.parse(a.completedAt ?? '1970-01-01T00:00:00.000Z'),
          )
          .slice(0, 30),
        standaloneSessions: standalone,
        pinnedPaths: value.pinnedPaths.filter((file) => !files.has(file) && !ids.has(file)),
        projects: groups,
      }
    }
    const selectWorkspace = async (input: unknown, newSession = false) => {
      const value = input as SelectWorkspace | undefined
      if (!value || !['project', 'standalone'].includes(value.kind)) throw new Error('工作环境参数无效')
      if (newSession) {
        const { cwd, workspaceKind, sessionKey } = pi.connection()
        if (sessionKey && workspaceKind === value.kind && (value.kind === 'standalone' || cwd === value.cwd))
          return pi.newSession()
      }
      const cwd =
        value.kind === 'project'
          ? (await projects.register(await projects.validateDirectory(value.cwd))).cwd
          : await projects.createStandaloneDirectory()
      return pi.selectWorkspaceDirectory(cwd, newSession)
    }
    const workspaceHandlers: Record<string, Action> = {
      'pi:directory': async (input: unknown) => {
        if (typeof input !== 'string' || !input.trim()) throw new Error('项目目录参数无效')
        const cwd = await projects.validateDirectory(input.trim())
        pi.assertWorkspaceAvailable(cwd)
        if (projects.kind(cwd) === 'standalone') {
          if (!projects.isStandaloneDirectory(cwd)) throw new Error('请选择具体的无项目会话目录')
        } else await projects.register(cwd)
        return pi.selectWorkspaceDirectory(cwd)
      },
      'pi:new-session': (input: unknown) => (input === undefined ? pi.newSession() : selectWorkspace(input, true)),
      'pi:restore-session': (ref: unknown, window?: unknown) =>
        appControl!.restoreSessionSelection(
          ref as SessionRef,
          pluginClient.getStore()!,
          window as SessionWindow | undefined,
        ),
      'workspace:select': (input: unknown) => selectWorkspace(input),
      'project:register': async (input: unknown) => {
        if (typeof input !== 'string') throw new Error('项目目录参数无效')
        const value = await projects.register(await projects.validateDirectory(input))
        emit('sessions-changed')
        return value
      },
      'project:preferred-app': (value: unknown) => settings.save({ preferredProjectApp: value }),
    }
    const settingsHandlers: Record<string, Action> = {
      'settings:import-theme-content': async (value: unknown) => {
        const theme = parseTheme(value)
        if (theme.background) throw new Error('背景图片必须随 App 插件分发，请安装 .pim 主题插件')
        if (settings.snapshot().themes.some((entry) => entry.id === theme.id)) throw new Error('主题 ID 已存在')
        await writeFile(
          path.join(settings.themesDirectory, `${theme.id}.json`),
          `${JSON.stringify(theme, null, 2)}\n`,
          { flag: 'wx' },
        )
        return settings.reloadThemes()
      },
      'settings:export-theme-content': (value: unknown) => parseTheme(value),
      'settings:theme-directories': () => ({
        themes: settings.themesDirectory,
      }),
    }
    const backgroundUsageDirectory = storagePaths.usageDirectory
    const backgroundUsage = new BackgroundUsageJournal(backgroundUsageDirectory)
    await backgroundUsage
      .init()
      .catch((cause) => emit('error', { generation: 0, message: `后台用量日志不可写：${String(cause)}` }))
    const sharedContexts = {
      'host.memory': {
        hostId,
        preferences: settings.memoryPreferences,
        complete: memoryModelCompletion(paths.agentDir, credentials),
        recordUsage: (record: import('@pi-meme/contracts/memory').MemoryUsageRecord) => backgroundUsage.record(record),
        validateProject: (id: string) =>
          Boolean(appControl?.store.state.projects.some((project) => project.projectId === id)),
        validateSources: (sources: import('@pi-meme/contracts/memory').MemorySource[]) =>
          memoryCoordinator.validateSources(sources),
        sessionIdleSince: (ref: import('@pi-meme/contracts/app-host').SessionRef) => {
          const key = appControl?.goalRuntimeKey(ref)
          if (key && pi) {
            const state = pi.readSessionBinding(key).state
            memoryCoordinator.observeState(
              key,
              Boolean(state.isStreaming || state.isCompacting || state.isPaused || state.pendingMessageCount),
            )
          }
          return memoryCoordinator.idleSince(ref.sessionId)
        },
        onChanged: () => {
          systemChanged()
          void appControl
            ?.publish({ type: 'memory', value: { changed: true } })
            .catch((cause) => emit('error', { generation: 0, message: `记忆事件发送失败：${String(cause)}` }))
        },
        onError: (cause: unknown) => emit('error', { generation: 0, message: `记忆服务：${String(cause)}` }),
      },
      'host.goals': { goals },
      'host.usage': { sessionsDirectory: paths.sessionsDirectory, backgroundDirectory: backgroundUsageDirectory },
      'host.chat': { pi, getCwd: () => pi.cwd },
      'host.workspace': {
        sessionHistoryCacheDirectory: paths.sessionHistoryCacheDirectory,
        pi,
        projects,
        sessions,
        mutations: pi,
        prepareDelete: async (targets, cwd) => {
          const prepared = await sessionCleanup.prepare(targets, cwd)
          return async (result) => {
            await sessionCleanup.afterDelete(result, prepared, cwd)
            if (cwd && !result.errors.length) {
              const project = appControl!.store.state.projects.find((item) => item.cwd === cwd)
              if (project) await memory!.removeProject(project.projectId)
              await appControl!.forgetProject(cwd)
            }
          }
        },
        beforeDelete: async (targets) => {
          const refs = await appControl!.api.sessions.list()
          for (const ref of refs) {
            const key = appControl!.goalRuntimeKey(ref)
            if (!targets.includes(ref.sessionFile ?? '') && (!key || !targets.includes(key))) continue
            if (key) {
              await bindRoot(key)
              await collaboration.stopRoot(key)
              await activityBridge.waitForStarts(key)
            }
            for (const activity of activities.list(ref).activities)
              if (isLiveServiceActivity(activity)) await activities.stop(ref, activity.serviceId, '删除会话')
          }
        },
        removePins: (value) => settings.removePins(value),
        getPinnedPaths: () => settings.settings.pinnedPaths ?? [],
        getRuntimeSessions: () => pi.getRuntimeSessions(),
        getSessionTasks: async () => {
          const tasks = await (
            builtins!.services['host.schedules.runtime'] as import('@pi-meme/schedules/server/service').ScheduleService
          ).sessionTasks()
          const sources = new Map<string, NonNullable<PiSessionSummary['scheduledTask']>>()
          if (!tasks.size) return sources
          for (const session of await appControl!.api.sessions.list()) {
            const task = tasks.get(session.sessionId)
            if (!task) continue
            const key = session.sessionFile ?? appControl!.goalRuntimeKey(session)
            if (key) sources.set(key, task)
          }
          return sources
        },
        getRuntimeHistory: (value) => pi.getRuntimeHistory(value),
        readRuntimeHistory: (value, window) => pi.readHistory(value, window),
        handlers: workspaceHandlers,
      } satisfies WorkspaceHandlerContext & {
        sessionHistoryCacheDirectory: string
        readRuntimeHistory: PiSessionPool['readHistory']
        handlers: Record<string, Action>
      },
      'host.git': {
        getCwd: () => pi.cwd,
        environment: (key: string) => getGitEnvironment(pi.getSessionContext(key).cwd),
        switchBranch: async (key: string, branch: string, baseRef?: string) => {
          const cwd = pi.getSessionContext(key).cwd
          const environment = await getGitEnvironment(cwd)
          const common = await realpath(
            path.resolve(
              environment.root,
              (await runGit(environment.root, ['rev-parse', '--git-common-dir'])).stdout.trim(),
            ),
          )
          return serializeGit(common, async () => {
            if (checkoutGates.has(environment.root)) throw new Error('此工作目录正在切换分支')
            checkoutGates.add(environment.root)
            const matches = (directory: string) => withinCheckout(directory, environment.root)
            try {
              const current = await getGitEnvironment(cwd)
              if (baseRef === undefined && current.branches.some((item) => item.ref === branch && item.current))
                return current
              pi.assertCheckoutIdle(matches)
              collaboration.assertCheckoutIdle(matches)
              activityBridge.assertIdle(environment.root)
              const sha = baseRef === undefined ? undefined : await resolveGitBase(current, baseRef)
              await switchGitBranch(
                current,
                baseRef ?? branch,
                baseRef === undefined ? undefined : branch,
                sha,
                async () => {
                  await pi.retireCheckout(matches)
                  await collaboration.retireCheckout(matches)
                },
              )
              commandRevision++
              return await getGitEnvironment(cwd)
            } finally {
              checkoutGates.delete(environment.root)
            }
          })
        },
        createWorktree: async (key: string, baseRef: string) => {
          const cwd = pi.getSessionContext(key).cwd
          const environment = await getGitEnvironment(cwd)
          const headSha = await resolveGitBase(environment, baseRef)
          const common = await realpath(
            path.resolve(
              environment.root,
              (await runGit(environment.root, ['rev-parse', '--git-common-dir'])).stdout.trim(),
            ),
          )
          return serializeGit(common, async () => {
            const checkoutRoot = path.join(storagePaths.worktreesDirectory, randomUUID())
            const relative = path.relative(environment.root, cwd)
            const worktree = {
              checkoutRoot,
              cwd: path.join(checkoutRoot, relative),
              sourceProjectCwd: projects.sourceProjectCwd(cwd) ?? cwd,
              baseRef,
              headSha,
            }
            await mkdir(path.dirname(checkoutRoot), { recursive: true })
            await projects.recordWorktree(worktree)
            try {
              await runGit(environment.root, ['worktree', 'add', '--detach', checkoutRoot, headSha])
            } catch (cause) {
              const exists = await stat(checkoutRoot)
                .then((info) => info.isDirectory())
                .catch(() => false)
              const registered = await runGit(environment.root, ['worktree', 'list', '--porcelain'])
                .then((value) => value.stdout.split('\n').includes(`worktree ${checkoutRoot}`))
                .catch(() => exists)
              if (exists || registered) {
                emit('sessions-changed')
                return {
                  ...worktree,
                  selection: { cancelled: true as const },
                  selectionError: `Worktree 创建未完成，目录与来源记录已保留：${checkoutRoot}；${String(cause)}`,
                }
              }
              try {
                await projects.forgetWorktree(checkoutRoot)
              } catch (cleanupError) {
                throw new Error(`Worktree 创建失败：${String(cause)}；清理来源记录失败：${String(cleanupError)}`)
              }
              throw cause
            }
            emit('sessions-changed')
            try {
              return { ...worktree, selection: await pi.selectWorkspaceDirectory(worktree.cwd) }
            } catch (cause) {
              return {
                ...worktree,
                selection: { cancelled: true as const },
                selectionError: `Worktree 已创建，但切换会话失败：${String(cause)}`,
              }
            }
          })
        },
      },
      'host.schedules': {
        hostId,
        onError: (cause: unknown) => emit('error', { generation: 0, message: `定时任务处理失败：${String(cause)}` }),
        draftComplete: async ({
          system,
          prompt,
          maxTokens,
          signal,
        }: {
          system: string
          prompt: string
          maxTokens: number
          signal?: AbortSignal
        }) => {
          signal?.throwIfAborted()
          const runtime = await createDesktopModelRuntime(await loadPiSdk(), paths.agentDir, credentials)
          const available = runtime.getAvailableSnapshot()
          const configured = await readConfiguredModelDefaults(paths.agentDir)
          const selected = configured.model
          const matched =
            selected && available.some((entry) => entry.provider === selected.provider && entry.id === selected.id)
              ? runtime.getModel(selected.provider, selected.id)
              : undefined
          const fallback = available[0] ? runtime.getModel(available[0].provider, available[0].id) : undefined
          const model = matched ?? fallback
          if (!model) throw new Error('未配置可用模型，请先在「设置 -> 模型」中配置默认模型')
          const result = await runtime.completeSimple(
            model,
            {
              systemPrompt: system,
              messages: [{ role: 'user', content: prompt, timestamp: Date.now() }],
              tools: [],
            },
            { signal, maxTokens: Math.min(maxTokens, model.maxTokens || maxTokens), temperature: 0, reasoning: 'low' },
          )
          const text = result.content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('')
          if (!text.trim() && result.errorMessage) throw new Error(result.errorMessage)
          return text
        },
      },
      'host.resources': { store: resources, getCwd: () => pi.cwd, hostId },
      'host.image-generation': imageGeneration,
      'host.visualize': visualizations,
      'host.context-window': contextWindows,
      'host.models': { pi, models, agentDir: paths.agentDir, service: modelService },
      'host.settings': {
        pi,
        onGeneralChanged: systemChanged,
        instructions,
        settings,
        handlers: settingsHandlers,
        getSubagents: async () =>
          (await optionalRuntimeExtensions(settings.settings, storagePaths.subagentsDirectory)).catalog,
        configureOptionalExtensions: async (value: typeof settings.settings) =>
          (await optionalRuntimeExtensions(value, storagePaths.subagentsDirectory)).catalog,
      },
      'host.interaction': { pi },
      'host.mcp': {
        pi,
        store: mcp,
        paths,
        credentials,
        legacyDisabled: () => settings.settings.mcpEnabled === false,
        cwd: (key: string) => {
          checkSessionAuthorization(key, pluginClient.getStore()!)
          return pi.getSessionContext(key).cwd
        },
        owner: () => pluginClient.getStore()!,
        credentialChanged: notifyMcpCredential,
        configurationChanged: mcpConfigurationChanged,
        acquireMcpRefreshLock,
      },
    }
    builtins = await createBuiltinModules(root, sharedContexts, () => {
      if (!appControl) throw new Error('服务 API 尚未初始化')
      return appControl.api
    })
    pi.configureRestrictedAccess(
      (
        builtins.services['agent.sandbox'] as {
          capability: () => import('@pi-meme/pi-runtime/sdk/access-sandbox').SandboxCapability
        }
      ).capability(),
    )
    pi.configureResources(
      (cwd) => resources.snapshot(cwd),
      () => commandRevision,
      () => readPiPrompts(root),
    )
    pi.configureResourceDiscovery(true)
    const parseId = (value: unknown) => {
      if (typeof value !== 'string') throw new Error('插件 ID 参数无效')
      assertExternalPluginId(value)
      return value
    }
    const handlers: Record<string, Action> = {
      'pi:sessions': async () =>
        sessionAttention.decorate((await builtins!.handlers['pi:sessions']()) as PiSessionsSnapshot),
      'host:session-ref': (key) => {
        if (typeof key !== 'string') throw new Error('会话 ID 参数无效')
        return appControl!.sessionForRuntime(key)
      },
      'host:storage-info': () => ({ hostId, dataRoot: root }),
      'pi:connection': () => pi.connection(),
      'pi:snapshot': async (window) => snapshot(window as SessionWindow | undefined),
      'session:history': async (path, window) =>
        projectSessionImages(
          (await builtins!.handlers['session:history'](path, window)) as SessionHistoryData,
          window as SessionWindow | undefined,
        ),
      'pi:agents': async (key) => {
        if (typeof key !== 'string') throw new Error('会话 ID 参数无效')
        await bindRoot(key)
        return collaboration.getAgents(key)
      },
      'pi:agent-snapshot': async (id) => {
        if (typeof id !== 'string') throw new Error('Agent ID 参数无效')
        const value = await collaboration.getAgentSnapshot(id)
        return { ...value, uiPlugins: await sessionDescriptors(value.connection.sessionKey) }
      },
      'pi:interrupt-agent': (id) => {
        if (typeof id !== 'string') throw new Error('Agent ID 参数无效')
        return collaboration.interruptAgent(id)
      },
      'goal:start': async (key, input) => {
        if (typeof key !== 'string') throw new Error('会话 ID 参数无效')
        return appControl!.api.goals.start(
          await appControl!.sessionForRuntime(key),
          input as Parameters<import('@pi-meme/contracts/app-host').HostApi['goals']['start']>[1],
          { idempotencyKey: randomUUID() },
        )
      },
      ...Object.fromEntries(
        (['edit', 'pause', 'resume', 'clear'] as const).map((method) => [
          `goal:${method}`,
          async (key: unknown, input: unknown) => {
            if (typeof key !== 'string') throw new Error('会话 ID 参数无效')
            const ref = await appControl!.sessionForRuntime(key)
            const action = appControl!.api.goals[method] as (
              ref: import('@pi-meme/contracts/app-host').SessionRef,
              input: unknown,
              options: { idempotencyKey: string },
            ) => Promise<unknown>
            return action(ref, input, { idempotencyKey: randomUUID() })
          },
        ]),
      ),
      'temporary-session:open': async (input) => {
        const clientId = pluginClient.getStore()!
        const options = (input && typeof input === 'object' ? input : {}) as {
          sourceSessionKey?: string
          cwd?: string
          accessMode?: AgentAccessMode
        }
        if (options.sourceSessionKey && temporarySessions.has(options.sourceSessionKey)) {
          throw new Error('不能从临时会话再创建临时会话')
        }
        const resolvedSourceKey = options.sourceSessionKey || views.get(clientId)?.sessionKey
        const existing = findClientTemporarySessionBySource(clientId, resolvedSourceKey)
        if (existing) {
          checkSessionAuthorization(existing.sessionKey, clientId)
          return enrichSnapshot(await pi.withClientView(existing.view, () => pi.snapshot()))
        }
        const openKey = `${clientId}\0${resolvedSourceKey ?? '__default__'}`
        const pending = openingTemporarySessions.get(openKey)
        if (pending) return pending

        const performOpen = async () => {
          let targetCwd = options.cwd
          let targetAccess = options.accessMode
          let targetModel: PiModel | undefined
          let targetThinking: SessionThinkingLevel | undefined
          let targetPlugins: string[] | undefined

          if (options.sourceSessionKey) {
            checkSessionAuthorization(options.sourceSessionKey, clientId)
            const sourceContext = pi.readSessionBinding(options.sourceSessionKey)
            targetCwd = sourceContext.cwd
            targetAccess = sourceContext.accessMode
            targetModel = sourceContext.state.model
            targetThinking = sourceContext.state.thinkingLevel
            targetPlugins =
              agentSelections.get(options.sourceSessionKey) ??
              appControl?.selectedAgentPlugins(options.sourceSessionKey) ??
              settings.settings.defaultAgentPlugins ??
              []
          } else {
            const mainView = views.get(clientId)
            if (mainView?.sessionKey) {
              try {
                const mainContext = pi.readSessionBinding(mainView.sessionKey)
                if (!targetCwd) targetCwd = mainContext.cwd
                if (!targetAccess) targetAccess = mainContext.accessMode
                if (!targetModel) targetModel = mainContext.state.model
                if (!targetThinking) targetThinking = mainContext.state.thinkingLevel
                if (!targetPlugins)
                  targetPlugins =
                    agentSelections.get(mainView.sessionKey) ??
                    appControl?.selectedAgentPlugins(mainView.sessionKey) ??
                    settings.settings.defaultAgentPlugins ??
                    []
              } catch {
                /* ignore */
              }
            }
          }
          const sourceRef = resolvedSourceKey
            ? await appControl?.sessionForRuntime(resolvedSourceKey).catch(() => undefined)
            : undefined
          if (sourceRef?.sessionId) {
            for (const key of [...(temporarySessionsByClient.get(clientId) ?? [])]) {
              const info = temporarySessions.get(key)
              if (!info || info.sourceSessionId || temporaryClosing.has(info.sessionKey)) continue
              await syncTemporarySourceSessionId(info)
            }
          }
          const existingBySource = findClientTemporarySessionBySource(clientId, resolvedSourceKey, sourceRef?.sessionId)
          if (existingBySource) {
            checkSessionAuthorization(existingBySource.sessionKey, clientId)
            return enrichSnapshot(await pi.withClientView(existingBySource.view, () => pi.snapshot()))
          }
          if (!targetCwd) {
            targetCwd = await projects.createStandaloneDirectory()
          }
          if (!targetPlugins) {
            targetPlugins = settings.settings.defaultAgentPlugins ?? []
          }

          const tempId = randomUUID()
          const temporaryRoot = path.join(temporarySessionsRoot, tempId)
          await mkdir(path.join(temporaryRoot, 'sessions'), { recursive: true, mode: 0o700 })
          await mkdir(path.join(temporaryRoot, 'attachments'), { recursive: true, mode: 0o700 })
          const tempPaths = createTemporaryRuntimePaths(paths, temporaryRoot)

          let tempRecord: ReturnType<typeof pi.createTemporarySession> | undefined
          let tempView: ClientView | undefined

          try {
            tempRecord = pi.createTemporarySession(targetCwd, {
              temporaryRoot,
              accessMode: targetAccess,
              model: targetModel,
              thinkingLevel: targetThinking,
            })
            if (targetPlugins) {
              agentSelections.set(tempRecord.key, targetPlugins)
            }
            tempView = pi.createClientView()
            tempView.clientId = clientId
            tempView.sessionKey = tempRecord.key
            tempView.generation = 1

            const tempAppSession: import('@pi-meme/contracts/app-host').AppSession = {
              hostId,
              sessionId: tempId,
              cwd: targetCwd,
              createdAt: new Date().toISOString(),
              ownerClientId: clientId,
              configuration: {
                agentPlugins: targetPlugins,
                model: targetModel,
                thinkingLevel: targetThinking,
                accessMode: targetAccess,
                mode: 'default',
              },
              status: 'idle',
              temporary: true,
            }
            contextWindows.registerSession(tempAppSession.sessionId, temporaryRoot)
            await appControl!.registerTemporarySession(tempAppSession, tempRecord.key)

            const info: TemporarySessionInfo = {
              clientId,
              sessionKey: tempRecord.key,
              sourceSessionKey: resolvedSourceKey,
              sourceSessionId: sourceRef?.sessionId,
              view: tempView,
              temporaryRoot,
              runtimePaths: tempPaths,
              ref: tempAppSession,
            }
            temporarySessions.set(tempRecord.key, info)
            let clientKeys = temporarySessionsByClient.get(clientId)
            if (!clientKeys) {
              clientKeys = new Set()
              temporarySessionsByClient.set(clientId, clientKeys)
            }
            clientKeys.add(tempRecord.key)
            temporarySessionOwners.set(tempRecord.key, clientId)
            temporaryPathsBySessionKey.set(tempRecord.key, tempPaths)

            collaboration.markTemporarySession(tempRecord.key)

            emit(
              'connection',
              pi.withSession(tempRecord.key, () => pi.connection()),
            )
            return enrichSnapshot(await pi.withClientView(tempView, () => pi.snapshot()))
          } catch (cause) {
            if (tempRecord) {
              temporarySessions.delete(tempRecord.key)
              removeClientTemporaryIndex(clientId, tempRecord.key)
              temporarySessionOwners.delete(tempRecord.key)
              temporaryPathsBySessionKey.delete(tempRecord.key)
              agentSelections.delete(tempRecord.key)
              await pi.closeTemporarySession(tempRecord.key).catch(() => {})
            }
            if (tempView) {
              pi.releaseClientView(tempView)
            }
            await rm(temporaryRoot, { recursive: true, force: true }).catch(() => {})
            throw cause
          }
        }

        const openPromise = performOpen().finally(() => {
          if (openingTemporarySessions.get(openKey) === openPromise) openingTemporarySessions.delete(openKey)
        })
        openingTemporarySessions.set(openKey, openPromise)
        return openPromise
      },
      'temporary-session:get': async (sessionKey) => {
        const clientId = pluginClient.getStore()!
        let existing: TemporarySessionInfo | undefined
        if (typeof sessionKey === 'string' && sessionKey) {
          const direct = temporarySessions.get(sessionKey)
          if (direct) {
            checkSessionAuthorization(direct.sessionKey, clientId)
            existing = direct
          } else {
            existing = findClientTemporarySessionBySource(clientId, sessionKey, sessionKey)
            if (!existing) {
              for (const key of [...(temporarySessionsByClient.get(clientId) ?? [])]) {
                const info = temporarySessions.get(key)
                if (!info || temporaryClosing.has(info.sessionKey)) continue
                await syncTemporarySourceSessionId(info)
              }
              existing = findClientTemporarySessionBySource(clientId, sessionKey, sessionKey)
            }
          }
        } else {
          const mainKey = views.get(clientId)?.sessionKey
          existing = findClientTemporarySessionBySource(clientId, mainKey)
        }
        if (!existing || temporaryClosing.has(existing.sessionKey)) return null
        checkSessionAuthorization(existing.sessionKey, clientId)
        await syncTemporarySourceSessionId(existing)
        return enrichSnapshot(await pi.withClientView(existing.view, () => pi.snapshot()))
      },
      'temporary-session:list': async () => {
        const clientId = pluginClient.getStore()!
        const keys = [...(temporarySessionsByClient.get(clientId) ?? [])]
        const entries: import('@pi-meme/contracts/desktop').TemporarySessionEntry[] = []
        for (const key of keys) {
          const info = temporarySessions.get(key)
          if (!info || info.clientId !== clientId || temporaryClosing.has(info.sessionKey)) continue
          if (isOrphanedUnsavedDraftTemporary(clientId, info)) {
            void closeAndDestroyTemporarySession(clientId, info).catch((cause: unknown) => {
              emit('error', {
                generation: 0,
                sessionKey: info.sessionKey,
                message: `清理已废弃草稿的临时聊天失败：${String(cause)}`,
              })
            })
            continue
          }
          const sourceSessionId = await syncTemporarySourceSessionId(info)
          const snap = await enrichSnapshot(await pi.withClientView(info.view, () => pi.snapshot()))
          entries.push({
            sessionKey: info.sessionKey,
            sourceSessionKey: info.sourceSessionKey,
            sourceSessionId,
            snapshot: snap,
          })
        }
        return entries
      },
      'temporary-session:close': async (sessionKey) => {
        if (typeof sessionKey !== 'string') throw new Error('会话 ID 参数无效')
        const clientId = pluginClient.getStore()!
        const owner = temporarySessionOwners.get(sessionKey)
        if (owner && owner !== clientId) throw new Error('无权访问其他窗口的临时会话')
        const existing = temporarySessions.get(sessionKey)
        if (!existing) {
          return { closed: true }
        }
        if (existing.clientId !== clientId) throw new Error('无权访问其他窗口的临时会话')
        await closeAndDestroyTemporarySession(clientId, existing)
        return { closed: true }
      },
      'host:directories': async (input?: unknown) => {
        if (input !== undefined && typeof input !== 'string') throw new Error('目录参数无效')
        const directory = await realpath(typeof input === 'string' ? input : homedir())
        const entries = (await readdir(directory, { withFileTypes: true }))
          .filter((entry) => entry.isDirectory())
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((entry) => ({ name: entry.name, path: path.join(directory, entry.name) }))
        return {
          path: directory,
          parent: directory === path.dirname(directory) ? null : path.dirname(directory),
          entries,
        }
      },

      'plugins:diagnostics': () => plugins.diagnostics(),
      'host:modules': () => builtins!.diagnostics(),
      'plugins:list': () => [...systemPlugins, ...uiDescriptors(plugins.list())],
      'plugins:session': (key) => sessionDescriptors(typeof key === 'string' ? key : pi.connection().sessionKey),
      'plugins:install-directory': (value) => plugins.loadDirectory(parseId(value)),
      'plugins:install-package': (value) => {
        if (typeof value !== 'string' || value.length > 48 * 1024 * 1024) throw new Error('插件包内容无效')
        return plugins.installPackage(Buffer.from(value, 'base64'))
      },
      'plugins:enable': (value) => plugins.enable(parseId(value)),
      'plugins:disable': (value) => plugins.disable(parseId(value)),
      'plugins:remove': (value) => plugins.remove(parseId(value)),
      'plugins:reload': (value) => plugins.reload(parseId(value)),
      'plugins:set-grant': async (id, update) => {
        for (const call of pluginCalls.values()) if (call.pluginId === id) call.controller.abort()
        return plugins.setGrant(parseId(id), update as PluginGrantUpdate)
      },
      'plugins:credential-list': (id) =>
        credentials
          .entries()
          .filter(([key]) => key.startsWith(pluginCredentialPrefix(parseId(id))))
          .flatMap(([key, value]) => {
            try {
              const { origin, header } = JSON.parse(value) as PluginCredentialValue
              return [{ id: key.slice(pluginCredentialPrefix(String(id)).length), origin, header }]
            } catch {
              return []
            }
          }),
      'plugins:credential-set': async (id, input) => {
        const pluginId = parseId(id)
        const data = input as PluginCredentialValue & { id: string }
        const plugin = plugins.list().find((p) => p.id === pluginId)
        if (
          !plugin?.permissions?.restricted?.network?.some((r) => r.origin === data.origin) ||
          !['Authorization', 'X-Api-Key'].includes(data.header) ||
          typeof data.value !== 'string' ||
          !data.value ||
          data.value.length > 8192 ||
          /[\r\n]/.test(data.value)
        )
          throw new Error('permission-denied: 凭据目标或内容无效')
        credentials.set(
          credentialKey(pluginId, data.id),
          JSON.stringify({ origin: data.origin, header: data.header, value: data.value }),
        )
        await (credentials as SecureCredentialStorage & { flush?: () => Promise<void> }).flush?.()
      },
      'plugins:credential-remove': async (id, ref) => {
        credentials.delete(credentialKey(parseId(id), parseId(ref)))
        await (credentials as SecureCredentialStorage & { flush?: () => Promise<void> }).flush?.()
      },
      'plugins:call-cancel': (id) => {
        pluginCalls.get(`${pluginClient.getStore()}:${String(id)}`)?.controller.abort()
      },
      'plugins:ui-lease-acquire': (input) =>
        plugins.acquireUiLease(
          pluginClient.getStore()!,
          input as { pluginId: string; generation: number; routeInstance: string },
        ),
      'plugins:ui-lease-renew': (id) => plugins.renewUiLease(pluginClient.getStore()!, parseId(id)),
      'plugins:ui-lease-release': (id) => plugins.releaseUiLease(pluginClient.getStore()!, parseId(id)),
      'plugins:call': async (input) => {
        const request = input as PluginCallRequest
        const owner = pluginClient.getStore()!
        const target = request.target ?? { hostId }
        if (target.hostId !== hostId) throw new Error('permission-denied: 插件目标不属于当前服务')
        if (target.session) await appControl!.api.sessions.get(target.session)
        if (target.project) await appControl!.api.projects.get(target.project)
        const key = `${owner}:${request.requestId}`
        if (pluginCalls.has(key)) throw new Error('invalid-input: 调用标识重复')
        const controller = new AbortController()
        pluginCalls.set(key, { pluginId: request.pluginId, controller })
        try {
          const grant = plugins.getGeneration(request.pluginId, request.generation)?.grant
          const context: PluginCallContext = {
            pluginId: request.pluginId,
            generation: request.generation,
            origin: 'ui',
            target,
            mode: 'default',
            accessMode: 'full-access',
            capabilities: grant?.restricted.capabilities ?? [],
            signal: controller.signal,
            requestId: request.requestId,
          }
          return await plugins.callUi(owner, request, context)
        } finally {
          pluginCalls.delete(key)
        }
      },
    }
    terminal = new TerminalService({
      hostId,
      resolveRoot: (ref) => appControl!.resolveRoot(ref),
      onEvent: (value) => appControl?.publishLive({ type: 'terminal', value }),
    })
    const validateAgentIds = (ids: string[], restore = false) => {
      if (
        !Array.isArray(ids) ||
        ids.some(
          (id) =>
            typeof id !== 'string' ||
            (!restore && !plugins.list().some((item) => item.id === id && item.agent && item.enabled)),
        )
      )
        throw new Error('Agent 插件选择无效')
    }
    const schedules = builtins.services[
      'host.schedules.runtime'
    ] as import('@pi-meme/schedules/server/service').ScheduleService
    sessionAttention = new SessionAttentionService(
      attentionStore,
      async () => ({
        snapshot: mergeRuntimeSessions(await sessions.getSnapshot(), pi.getRuntimeSessions()),
        sessions: await appControl!.api.sessions.list(),
      }),
      (session) => appControl!.goalRuntimeKey(session),
      () => emit('sessions-changed'),
    )
    memory = builtins.services['host.memory.runtime'] as MemoryService
    appControl = await createAppControl({
      memory: memory.api,
      memorySettled: (session, key, aborted) => memoryCoordinator.settled(session, key, aborted),
      sessionAttention,
      lifecycle: {
        renameProject: async (cwd, name) => builtins!.handlers['project:rename'](cwd, name),
        previewProject: async (cwd) =>
          (await builtins!.handlers['project:delete-preview'](cwd)) as { paths: string[]; warnings: string[] },
        deleteProject: async (cwd, paths) =>
          (await builtins!.handlers['project:remove'](cwd, paths)) as WorkspaceDeletionResult,
        renameSession: async (target, name) => builtins!.handlers['session:rename'](target, name),
        deleteSession: async (target) =>
          (await builtins!.handlers['session:delete'](target)) as WorkspaceDeletionResult,
        getPinnedPaths: () => settings.settings.pinnedPaths ?? [],
        registerPinAliases: (paths) => settings.registerPinAliases(paths),
        setPinned: (target, pinned, aliases, mirrors) => settings.setPinned(target, pinned, aliases, mirrors),
        changed: () => emit('sessions-changed'),
      },
      prepareContextSession: (session) => {
        const key = appControl?.goalRuntimeKey(session)
        const temporaryRoot = key ? temporaryPathsBySessionKey.get(key)?.temporaryRoot : undefined
        if (session.temporary && !temporaryRoot) throw new Error('临时会话上下文存储尚未就绪')
        contextWindows.registerSession(session.sessionId, temporaryRoot)
      },
      contextWindow: contextWindows,
      visualizations: (key) => visualizationStore(temporaryPathsBySessionKey.get(key)?.temporaryRoot),
      models: { list: () => modelService.list() },
      imageGeneration: {
        getConfig: () => imageGeneration.config.snapshot(),
        saveModel: (input) => imageGeneration.config.save(input),
        deleteModel: (id, revision) => imageGeneration.config.delete(id, revision),
        setDefault: (id, revision) => imageGeneration.config.setDefault(id, revision),
        test: (id) => {
          if (typeof id !== 'string' || !id) throw new Error('测试图片必须选择模型配置')
          return imageGeneration.generate(
            { prompt: '生成一张简洁的蓝色圆形测试图片，白色背景，不包含文字。' },
            [],
            { cwd: root, signal: new AbortController().signal },
            id,
          )
        },
      },
      schedules,
      withFileUndo: (cwd, operation) => withFileUndo(cwd, operation),
      hostId,
      root,
      controlPaths: storagePaths,
      goals,
      activities,
      pi,
      projects,
      sessions,
      collaboration,
      swarmEnabled: () => settings.settings.subagentsEnabled !== false,
      bindRoot,
      snapshot,
      onError: (cause) => emit('error', { generation: 0, message: `服务控制事件处理失败：${String(cause)}` }),
      isSessionClosing: (session) => {
        const key = appControl?.goalRuntimeKey(session)
        return Boolean(temporaryClosing.has(session.sessionId) || (key && temporaryClosing.has(key)) || closing)
      },
      defaultAgentPlugins: {
        getDefaultAgentPlugins: async () =>
          (settings.settings.defaultAgentPlugins ?? []).filter((id) =>
            plugins?.list().some((item) => item.id === id && item.agent && item.enabled),
          ),
        setDefaultAgentPlugins: async (ids) => {
          validateAgentIds(ids)
          await settings.save({ defaultAgentPlugins: [...new Set(ids)] })
          return [...settings.settings.defaultAgentPlugins!]
        },
      },
      validateAgentPlugins: validateAgentIds,
      configureAgentPlugins: async (key, ids, input) => {
        validateAgentIds(ids, input?.restore === true)
        if (JSON.stringify(agentSelections.get(key)) === JSON.stringify(ids)) return
        await retireWorkers([key])
        agentSelections.set(key, ids)
      },
      workspace: {
        files: createWorkspaceFiles(
          (ref) => appControl!.resolveRoot(ref),
          canonicalImageDataRoot,
          (ref) => {
            const roots = [path.join(canonicalImageDataRoot, storageLayoutRelativePaths.attachmentsDirectory)]
            if (ref && 'sessionId' in ref) {
              for (const item of temporarySessions.values()) {
                if (item.ref?.sessionId === ref.sessionId) {
                  roots.push(path.join(item.temporaryRoot, 'attachments'))
                }
              }
            }
            return roots
          },
        ),
        terminal,
        terminalSupported: terminal.supported,
      },
    })
    await sessionAttention.init()
    sessionCleanup = new SessionCleanupService({
      maintenanceDirectory: storagePaths.maintenanceDirectory,
      prepareArtifacts: (ids) => memory!.invalidateSessions(ids, { permanent: false }),
      resumeArtifacts: (ids) => memory!.resumeSessions(ids),
      detachArtifacts: async (ids) => {
        await memory!.invalidateSessions(ids, { permanent: true })
        await attentionStore.removeSessions(ids)
        await contextWindows.deleteSessions(ids)
        await terminal.closeSessions(ids)
        const deletedIdSet = new Set(ids)
        for (const info of [...temporarySessions.values()]) {
          const sourceSessionId = await syncTemporarySourceSessionId(info)
          if (sourceSessionId && deletedIdSet.has(sourceSessionId)) {
            void closeAndDestroyTemporarySession(info.clientId, info).catch((cause: unknown) => {
              emit('error', {
                generation: 0,
                sessionKey: info.sessionKey,
                message: `清理已删除会话的临时聊天失败：${String(cause)}`,
              })
            })
          }
        }
        for (const subscribers of listeners.values())
          for (const subscriber of subscribers)
            subscriber({ hostId, type: 'sessions-deleted', value: { sessionIds: ids } })
      },
      accessStore,
      collaboration,
      goals,
      control: {
        deleteSessions: (res) => appControl!.deleteSessions(res),
        lookupSessionIds: (paths, keys) => appControl!.lookupSessionIds(paths, keys),
      },
      isStandaloneDirectory: (cwd) => projects.isStandaloneDirectory(cwd),
      hasWorkspaceReferences: async (cwd: string) => {
        if (pi.cwd === cwd) return true
        if (pi.getRuntimeSessions().some((s) => s.cwd === cwd)) return true
        const snapshot = await sessions.getSnapshot(pi.getActiveSession(), settings.settings.pinnedPaths ?? [])
        if (snapshot.projects.some((group) => group.cwd === cwd && group.sessions.length > 0)) return true
        if (snapshot.standaloneSessions?.some((s) => s.cwd === cwd)) return true
        return false
      },
    })
    await sessionCleanup.recoverPending()
    await appControl.restoreManagedDrafts()
    memory.start()
    let pluginsRestored = false
    const refreshPluginThemes = async () => {
      const themes = await loadPluginThemes(
        plugins.resourcePackages(),
        (pkg, relative) =>
          `/api/plugins/${instanceId}/${encodeURIComponent(pkg.id)}/${pkg.generation}/${relative.split('/').map(encodeURIComponent).join('/')}`,
      )
      await settings.setPluginThemes(themes)
      if (!closing) emit('plugins-changed')
    }
    plugins = new PluginManager({
      hostApi: appControl.api,
      hostApiForPlugin: (id) => {
        const api = appControl!.apiFor(`plugin:${id}`)
        return {
          ...api,
          terminal: {
            ...api.terminal,
            open: (ref, input, opts) =>
              appControl!.store.mutate(`plugin:${id}`, opts.idempotencyKey, 'terminal.open', [ref, input], () =>
                terminal.openOwned(ref, input, id),
              ),
          },
        }
      },
      disposePluginHost: (id) => terminal.closeOwner(id),
      validateResources: async (pkg) => {
        await loadPluginThemes([pkg], () => '')
      },
      directory: storagePaths.pluginPackagesDirectory,
      dataDirectory: storagePaths.pluginDataDirectory,
      stateFile: storagePaths.pluginsFile,
      reservedHandlers: [...Object.keys(builtins.handlers), ...Object.keys(handlers)],
      revoke: async (ids) => {
        for (const call of pluginCalls.values()) if (ids.includes(call.pluginId)) call.controller.abort()
        const keys = [...workerPluginIds]
          .filter(([, retained]) => ids.some((id) => retained.has(id)))
          .map(([key]) => key)
        await Promise.all(
          keys.map(async (key) => {
            await workerPluginBridges.get(key)?.close(undefined, true)
            await workers.get(key)?.stopAndWait()
          }),
        )
      },
      drain: async (ids) =>
        retireWorkers(
          [...workerPluginIds]
            .filter(([, retained]) => [...retained].some((id) => ids.includes(id)))
            .map(([key]) => key),
        ),
      onChange: () => {
        emit('plugins-changed')
        if (pluginsRestored && !closing)
          void refreshPluginThemes().catch((cause) =>
            emit('error', { generation: 0, message: `刷新插件主题失败：${String(cause)}` }),
          )
        if (builtins && !closing)
          void resources
            .refresh()
            .catch((cause: unknown) => emit('error', { generation: 0, message: `刷新插件资源失败：${String(cause)}` }))
        for (const [key, previous] of workerPlugins) {
          const selected = agentSelections.get(key) ?? settings.settings.defaultAgentPlugins ?? []
          const agents = plugins
            .list()
            .filter(
              (entry) => selected.includes(entry.id) && entry.agent && entry.enabled && entry.status !== 'pending',
            )
          if (
            agents.some(
              (current) => !previous.some((old) => old.id === current.id && old.generation === current.generation),
            ) ||
            previous.some((old) => {
              const current = plugins.list().find((entry) => entry.id === old.id)
              return (
                !current || !current.enabled || (current.generation !== old.generation && current.status !== 'pending')
              )
            })
          ) {
            void retireWorkers([key]).catch((cause: unknown) =>
              emit('error', { generation: 0, sessionKey: key, message: String(cause) }),
            )
          }
        }
      },
    })
    await plugins.restore()
    pluginsRestored = true
    await schedules.start(appControl.apiFor('host-schedules'), (taskId) =>
      appControl!.publish({ type: 'schedule', value: { taskId } }),
    )
    await refreshPluginThemes()
    const registry = new RequestRegistry(hostId, storagePaths.requestsFile)
    const readPromptResult = async (request: HostRpcRequest) => {
      const [key, id, sessionId] = request.args
      if (
        !request.sessionId ||
        key !== request.sessionId ||
        typeof id !== 'string' ||
        !id ||
        id.length > 128 ||
        (sessionId != null && typeof sessionId !== 'string')
      )
        throw new Error('发送回执参数无效')
      const response = await registry.promptResult(request.clientId, request.sessionId, id)
      const receipt = response?.error ? undefined : (response?.result as PromptReceipt | undefined)
      if (receipt?.entryId) return receipt
      // 正式提交可能先接纳请求，再写入 Pi 原生用户消息。
      const snapshot =
        typeof sessionId === 'string' && !pi.hasSession(request.sessionId)
          ? await appControl!.apiFor(request.clientId).sessions.snapshot({ hostId, sessionId })
          : await pi.snapshot()
      const message = snapshot.messages.find((item) => item.role === 'user' && item.sourceEntry?.promptRequestId === id)
      return message?.sourceEntry ? { entryId: message.sourceEntry.id } : (receipt ?? null)
    }
    const client = async (clientId: string) => {
      let view = views.get(clientId)
      if (!view) {
        view = pi.createClientView()
        view.clientId = clientId
        views.set(clientId, view)
      }
      const current = view
      await pi.withClientView(current, async () => {
        if (!current.sessionKey) {
          const directory = await projects.createStandaloneDirectory()
          if (!current.sessionKey) pi.initializeClient(directory)
        }
      })
      scheduleClientRelease(clientId)
      return current
    }
    let disposal: Promise<void> | undefined
    const inflight = new Set<Promise<unknown>>()
    const goalStates = new Map(goals.list().map((goal) => [goal.goalId, goal.status]))
    const unsubscribeGoals = goals.subscribe((ref, goal, goalId) => {
      const previousStatus = goalStates.get(goalId)
      if (goal) goalStates.set(goalId, goal.status)
      else goalStates.delete(goalId)
      const key = appControl?.goalRuntimeKey(ref)
      if (!key) return
      pi.retainGoalSession(key, goal?.status === 'active')
      pi.publishSessionEvent(key, {
        generation: 0,
        event: goal ? { type: 'goal_updated', goal } : { type: 'goal_cleared', goalId },
      })
      if (previousStatus === 'active' && goal && ['usage_limited', 'paused', 'blocked'].includes(goal.status)) {
        const stamp = pi.goalStopStamp(key)
        setTimeout(() => {
          if (
            closing ||
            goals.get(ref)?.goalId !== goalId ||
            goals.get(ref)?.status === 'active' ||
            pi.goalStopStamp(key) !== stamp
          )
            return
          void pi
            .abort(key)
            .catch((cause: unknown) => emit('error', { generation: 0, sessionKey: key, message: String(cause) }))
        }, 0)
      }
    })
    return {
      hostId,
      instanceId,
      root,
      cleanupReport,
      prepareMaintenance() {
        if (closing || inflight.size || checkoutGates.size || temporarySessions.size)
          throw new Error('服务仍有操作正在执行或有打开的临时会话，请先关闭临时会话后再维护存储')
        pi.assertMaintenanceIdle()
        resources.assertIdle()
        collaboration.assertCheckoutIdle(() => true)
        terminal.assertIdle()
        activityBridge.assertIdle()
        plugins.assertIdle()
        appControl!.prepareMaintenance()
        schedules.prepareMaintenance()
        closing = true
      },
      app: appControl.api,
      control: {
        ...appControl,
        subscribe: (
          input: import('@pi-meme/contracts/app-host').EventSubscription,
          callback: (event: import('@pi-meme/contracts/app-host').HostControlEvent) => void,
          clientId: string,
          connectionId?: string,
        ) => {
          if (clientId === 'host-internal') throw new Error('客户端标识无效')
          const allowed = () => {
            const identity = systemClients.identity(clientId)
            return !identity || connectionId === identity.connectionId
          }
          if (!allowed()) throw new Error('事件订阅来自其他客户端连接')
          return appControl!.apiFor(clientId).events.subscribe(input, (event) => {
            if (allowed()) callback(event)
          })
        },
        dispatch: async (request: import('@pi-meme/contracts/app-host').HostControlRequest) => {
          if (!request || typeof request !== 'object' || Array.isArray(request)) return appControl!.dispatch(request)
          const identity = systemClients.identity(request.clientId)
          if (identity && request.connectionId !== identity.connectionId)
            return { hostId, error: { code: 'permission-denied', message: '控制请求来自其他客户端连接，操作未执行' } }
          return appControl!.dispatch(request)
        },
      },
      settings,
      pi,
      credentials,
      connections: new ConnectionCredentialStore(
        credentials,
        () => (credentials as SecureCredentialStorage & { flush?: () => Promise<void> }).flush?.() ?? Promise.resolve(),
      ),
      flushCredentials: () =>
        (credentials as SecureCredentialStorage & { flush?: () => Promise<void> }).flush?.() ?? Promise.resolve(),
      async uploadAttachment(
        metadata: { clientId: string; hostId: string; sessionKey: string; name: string },
        body: import('node:stream').Readable,
        signal?: AbortSignal,
      ) {
        if (closing) throw new Error('服务正在退出，操作未接纳')
        if (!metadata.clientId || metadata.clientId.length > 128) throw new Error('客户端标识无效')
        if (metadata.hostId !== hostId) throw new Error('服务身份不匹配')
        if (!metadata.sessionKey) throw new Error('会话 ID 参数无效')
        if (metadata.sessionKey) {
          checkSessionAuthorization(metadata.sessionKey, metadata.clientId)
        }
        const tempInfo = temporarySessions.get(metadata.sessionKey)
        const tempPaths = temporaryPathsBySessionKey.get(metadata.sessionKey) || tempInfo?.runtimePaths
        const isTemporary = Boolean(tempPaths || tempInfo)
        const destination = tempPaths
          ? path.join(tempPaths.temporaryRoot ?? path.dirname(tempPaths.sessionsDirectory), 'attachments')
          : isTemporary
            ? path.join(tempInfo!.temporaryRoot, 'attachments')
            : undefined
        const clientId = metadata.clientId
        clientRequests.set(clientId, (clientRequests.get(clientId) ?? 0) + 1)
        const abortController = new AbortController()
        const activeSignal = signal ? AbortSignal.any([signal, abortController.signal]) : abortController.signal
        let uploadSet: Set<Promise<unknown>> | undefined
        let controllerSet: Set<AbortController> | undefined
        if (isTemporary) {
          uploadSet = temporaryUploads.get(metadata.sessionKey)
          if (!uploadSet) {
            uploadSet = new Set()
            temporaryUploads.set(metadata.sessionKey, uploadSet)
          }
          controllerSet = temporaryUploadControllers.get(metadata.sessionKey)
          if (!controllerSet) {
            controllerSet = new Set()
            temporaryUploadControllers.set(metadata.sessionKey, controllerSet)
          }
          controllerSet.add(abortController)
        }
        const pending = (async () => {
          await client(clientId)
          if (closing) throw new Error('服务正在退出，操作未执行')
          pi.getSessionContext(metadata.sessionKey)
          return storeChatAttachment(
            root,
            metadata.name,
            body,
            activeSignal,
            destination ? { destinationDirectory: destination } : undefined,
          )
        })()
        if (uploadSet) uploadSet.add(pending)
        inflight.add(pending)
        try {
          return await pending
        } finally {
          inflight.delete(pending)
          if (uploadSet) uploadSet.delete(pending)
          if (controllerSet) controllerSet.delete(abortController)
          const count = (clientRequests.get(clientId) ?? 1) - 1
          if (count) clientRequests.set(clientId, count)
          else clientRequests.delete(clientId)
          if (!closing) scheduleClientRelease(clientId)
        }
      },
      async rpc(
        request: HostRpcRequest,
        { signal, transportAction }: { signal?: AbortSignal; transportAction?: () => unknown } = {},
      ) {
        if (closing) throw new Error('服务正在退出，操作未接纳')
        if (!isHostRpcRequest(request)) throw new Error('请求参数无效')
        if (request.hostId && request.hostId !== hostId) throw new Error('服务身份不匹配')
        signal?.throwIfAborted()
        const readSignal = reads.has(request.method) ? signal : undefined
        clientRequests.set(request.clientId, (clientRequests.get(request.clientId) ?? 0) + 1)
        const pending = registry.run(
          request,
          async () => {
            readSignal?.throwIfAborted()
            if (transportAction) return transportAction()
            if (request.method === 'system:register') {
              const registration = request.args[0] as SystemClientRegistration | undefined
              if (!registration?.connectionId || request.connectionId !== registration.connectionId)
                throw new Error('客户端注册必须绑定当前已连接的事件通道')
              const subscribers = listeners.get(request.clientId)
              const connected = [...(subscribers ?? [])].some(
                (entry) => listenerConnections.get(entry)?.id === registration.connectionId,
              )
              if (!connected) {
                if (registration.reconnect)
                  return { status: 'event-channel-pending' } satisfies SystemClientRegistrationPending
                throw new Error('客户端注册必须绑定当前已连接的事件通道')
              }
              const previous = systemClients.register(request.clientId, registration)
              if (previous && subscribers) {
                for (const entry of subscribers) {
                  const connection = listenerConnections.get(entry)
                  if (connection?.id !== previous) continue
                  subscribers.delete(entry)
                  listenerConnections.delete(entry)
                  connection.retire?.()
                  break
                }
              }
              return
            }
            if (request.method === 'system:unregister') {
              const identity = request.args[0] as SystemClientIdentity | undefined
              if (!identity || request.connectionId !== identity.connectionId) throw new Error('客户端注销来源不匹配')
              return systemClients.unregister(request.clientId, identity)
            }
            if (request.method === 'system:pending') {
              const [id, identity] = request.args as [string, SystemClientIdentity]
              return Boolean(
                identity &&
                request.connectionId === identity.connectionId &&
                systemClients.isPending(request.clientId, id, identity),
              )
            }
            if (request.method === 'system:reply') {
              const reply = request.args[0] as import('@pi-meme/contracts/system-tools').SystemClientReply
              if (request.connectionId !== reply?.connectionId) throw new Error('客户端回执连接不匹配')
              return systemClients.reply(request.clientId, reply)
            }
            const registered = systemClients.identity(request.clientId)
            if (registered && request.connectionId !== registered.connectionId)
              throw new Error('请求来自其他客户端连接，操作未执行')
            const deletion = request.method === 'session:delete' || request.method === 'project:remove'
            const deletionEpoch = selectionEpochs.get(request.clientId) ?? 0
            const epoch = selections.has(request.method) ? (selectionEpochs.get(request.clientId) ?? 0) + 1 : undefined
            if (epoch !== undefined) selectionEpochs.set(request.clientId, epoch)
            if (request.method === 'pi:extension-ui-response' && request.sessionId?.startsWith('agent:')) {
              const [key, id, response] = request.args
              if (key !== request.sessionId || typeof id !== 'string' || !response || typeof response !== 'object')
                throw new Error('子 Agent 交互响应参数无效')
              checkSessionAuthorization(request.sessionId, request.clientId)
              validateExtensionUIResponse(response)
              return collaboration.respondExtensionUI(key as string, id, response)
            }
            if (request.method === 'pi:agent-snapshot' || request.method === 'pi:interrupt-agent') {
              if (typeof request.args[0] === 'string') {
                checkSessionAuthorization(request.args[0], request.clientId)
              }
            }
            if (request.method === 'pi:agents' || request.method === 'pi:preview-undo') {
              if (typeof request.args[0] === 'string') {
                checkSessionAuthorization(request.args[0], request.clientId)
              }
            }
            const view = await client(request.clientId)
            readSignal?.throwIfAborted()
            if (closing) throw new Error('服务正在退出，操作未执行')
            if (request.method === 'pi:prompt') {
              const options = request.args[4]
              if (
                options &&
                typeof options === 'object' &&
                'promptRequestId' in options &&
                options.promptRequestId !== request.requestId
              )
                throw new Error('发送标识与请求不匹配')
            }
            const action =
              request.method === 'pi:prompt-result'
                ? () => readPromptResult(request)
                : (handlers[request.method] ?? builtins!.handlers[request.method] ?? plugins.handlers()[request.method])
            if (!action) throw new Error(`服务方法不存在：${request.method}`)
            if (sessionWrites.has(request.method) && (!request.sessionId || request.args[0] !== request.sessionId))
              throw new Error('会话写操作必须携带匹配的 sessionId')
            if (epoch !== undefined && selectionEpochs.get(request.clientId) !== epoch) {
              if (request.method === 'git:create-worktree') throw new Error('工作环境选择已变化，Worktree 未创建')
              return { cancelled: true }
            }
            if (request.sessionId) {
              const isClosingAllowed = request.method === 'temporary-session:close'
              checkSessionAuthorization(request.sessionId, request.clientId, isClosingAllowed)
            }
            const tempInfo = request.sessionId ? temporarySessions.get(request.sessionId) : undefined
            const isTempTarget = Boolean(tempInfo && tempInfo.clientId === request.clientId)
            const selected = isTempTarget
              ? tempInfo!.view
              : { ...view, sessionKey: request.sessionId ?? view.sessionKey }
            const previousKey = selected.sessionKey
            const run = () =>
              pi.withClientView(selected, async () => {
                if (epoch !== undefined) await pi.releaseQueueEdits(request.clientId)
                const key = selected.sessionKey
                const sends = ['pi:prompt', 'pi:steer', 'pi:follow-up']
                const sendsMessage = sends.includes(request.method)
                const command =
                  sendsMessage && typeof request.args[1] === 'string' ? parseGoalCommand(request.args[1]) : undefined
                const swarm = sendsMessage && typeof request.args[1] === 'string' && parseSwarmCommand(request.args[1])
                const messageOptions = sendsMessage ? request.args[4] : undefined
                const accessRevision =
                  messageOptions && typeof messageOptions === 'object' && 'accessRevision' in messageOptions
                    ? messageOptions.accessRevision
                    : undefined
                if (key && command) pi.assertExecutionPolicyRevision(key, accessRevision)
                let result: unknown
                if (swarm) {
                  if (isTempTarget) throw new Error('临时会话不支持 Swarm')
                  if (request.method !== 'pi:prompt' || !request.sessionId || key !== request.sessionId)
                    throw new Error('Swarm 目标只能向指定会话直接发送')
                  const ref = await appControl!.sessionForRuntime(key)
                  const submissionOptions = parseMessageOptions(messageOptions)
                  await appControl!.apiFor(request.clientId).sessions.submit(
                    ref,
                    {
                      ...submissionOptions,
                      text: request.args[1] as string,
                      delivery: 'start',
                      images: request.args[2] as import('@pi-meme/contracts/pi').PiImage[] | undefined,
                      skills: request.args[3] as import('@pi-meme/contracts/skills').SkillReference[] | undefined,
                    },
                    { idempotencyKey: request.requestId },
                  )
                  if (submissionOptions?.promptRequestId) result = { entryId: null }
                } else if (request.method.startsWith('goal:') && key) {
                  const ref = await appControl!.sessionForRuntime(key)
                  const method = request.method.slice(5) as 'start' | 'edit' | 'pause' | 'resume' | 'clear'
                  const operation = appControl!.apiFor(request.clientId).goals[method] as (
                    ref: import('@pi-meme/contracts/app-host').SessionRef,
                    input: unknown,
                    options: { idempotencyKey: string },
                  ) => Promise<unknown>
                  result = await operation(ref, request.args[1], { idempotencyKey: request.requestId })
                } else if (command && key) {
                  const ref = await appControl!.sessionForRuntime(key)
                  pi.assertExecutionPolicyRevision(key, accessRevision)
                  if (command.action === 'start')
                    result = await appControl!.apiFor(request.clientId).goals.start(
                      ref,
                      {
                        objective: command.objective,
                        images: request.args[2] as import('@pi-meme/contracts/pi').PiImage[] | undefined,
                        skills: request.args[3] as import('@pi-meme/contracts/skills').SkillReference[] | undefined,
                      },
                      { idempotencyKey: request.requestId },
                    )
                  else if (command.action !== 'open') {
                    const goal = goals.get(ref)
                    if (!goal) throw new Error('当前会话没有目标')
                    const method = command.action === 'edit' ? 'pause' : command.action
                    result = await appControl!
                      .apiFor(request.clientId)
                      .goals[method](ref, goal, { idempotencyKey: request.requestId })
                  }
                } else {
                  if (key && ['pi:undo-message', 'pi:fork-reply'].includes(request.method)) {
                    const ref = await appControl!.sessionForRuntime(key)
                    pi.assertExecutionPolicyRevision(key, accessRevision)
                    const goal = goals.get(ref)
                    if (goal?.status === 'active') {
                      const clientApi = appControl!.apiFor(request.clientId)
                      await clientApi.goals.pause(ref, goal, { idempotencyKey: randomUUID() })
                    }
                  }
                  if (request.method === 'pi:recover' && key) {
                    const goal = await appControl!.goalForRuntime(key)
                    if (goal && goal.status !== 'complete') throw new Error('当前会话有未结束的目标，请使用目标恢复')
                  }
                  if (deletion) {
                    for (const info of [...temporarySessions.values()]) {
                      if (hasPersistedSourceSession(info) || !info.sourceSessionId)
                        await syncTemporarySourceSessionId(info)
                    }
                  }
                  result = await pluginClient.run(request.clientId, () =>
                    settings.withWriteContext(
                      { hostId, clientId: request.clientId, requestId: request.requestId },
                      async () => action(...request.args),
                    ),
                  )
                }
                if (
                  key &&
                  !isTempTarget &&
                  ['pi:set-service-tier', 'pi:access-mode', 'pi:session-mode'].includes(request.method)
                )
                  await appControl!.sessionForRuntime(key)
                if (deletion) {
                  const outcome = result as WorkspaceDeletionResult
                  if (outcome.deletedKeys?.length) {
                    const deletedKeySet = new Set(outcome.deletedKeys)
                    for (const info of [...temporarySessions.values()]) {
                      if (info.sourceSessionKey && deletedKeySet.has(info.sourceSessionKey)) {
                        void closeAndDestroyTemporarySession(info.clientId, info).catch((cause: unknown) => {
                          emit('error', {
                            generation: 0,
                            sessionKey: info.sessionKey,
                            message: `清理已删除会话的临时聊天失败：${String(cause)}`,
                          })
                        })
                      }
                    }
                  }
                  if (outcome.selection && !outcome.selection.cancelled) {
                    if (
                      (selectionEpochs.get(request.clientId) ?? 0) === deletionEpoch &&
                      view.sessionKey === previousKey
                    ) {
                      Object.assign(view, selected)
                      emit('connection', pi.connection())
                      outcome.selection.snapshot = await enrichSnapshot(outcome.selection.snapshot)
                    } else outcome.selection = { cancelled: true }
                  }
                }
                const gitSelection = request.method === 'git:create-worktree'
                if (epoch !== undefined && !gitSelection) {
                  if (selectionEpochs.get(request.clientId) !== epoch) return { cancelled: true }
                  if (!isTempTarget) {
                    Object.assign(view, selected)
                    emit('connection', pi.connection())
                    if (previousKey && previousKey !== selected.sessionKey) {
                      for (const tempKey of [...(temporarySessionsByClient.get(request.clientId) ?? [])]) {
                        const info = temporarySessions.get(tempKey)
                        if (
                          info &&
                          !temporaryClosing.has(info.sessionKey) &&
                          info.sourceSessionKey === previousKey &&
                          !hasPersistedSourceSession(info)
                        ) {
                          void closeAndDestroyTemporarySession(request.clientId, info).catch((cause: unknown) => {
                            emit('error', {
                              generation: 0,
                              sessionKey: info.sessionKey,
                              message: `清理已离开未保存会话的临时聊天失败：${String(cause)}`,
                            })
                          })
                        }
                      }
                    }
                  }
                }
                if (selected.sessionKey === view.sessionKey) view.defaults = selected.defaults
                else if (isTempTarget) tempInfo!.view.defaults = selected.defaults
                if (
                  isTempTarget &&
                  (request.method === 'pi:set-model' ||
                    request.method === 'pi:set-thinking-level' ||
                    request.method === 'pi:set-service-tier' ||
                    request.method === 'pi:session-mode')
                ) {
                  emit(
                    'connection',
                    pi.withSession(tempInfo!.sessionKey, () => pi.connection()),
                  )
                }
                try {
                  if (
                    result &&
                    typeof result === 'object' &&
                    'snapshot' in result &&
                    'cancelled' in result &&
                    !result.cancelled
                  )
                    result = {
                      ...result,
                      snapshot: await enrichSnapshot(
                        result.snapshot as Snapshot,
                        request.method === 'pi:restore-session' || request.method === 'pi:switch-session'
                          ? (request.args[1] as SessionWindow | undefined)
                          : undefined,
                      ),
                    }
                  if (request.method === 'git:create-worktree') {
                    const outcome = result as { selection: import('@pi-meme/contracts/desktop').SessionSelectionResult }
                    if (!outcome.selection.cancelled)
                      outcome.selection.snapshot = await enrichSnapshot(outcome.selection.snapshot)
                  }
                  await (credentials as SecureCredentialStorage & { flush?: () => Promise<void> }).flush?.()
                } catch (cause) {
                  if (request.method !== 'git:create-worktree') throw cause
                  return {
                    ...(result as object),
                    selection: { cancelled: true },
                    selectionError: `Worktree 已创建，但会话初始化失败，目录与来源记录已保留：${String(cause)}`,
                  }
                }
                if (epoch !== undefined && gitSelection) {
                  if (selectionEpochs.get(request.clientId) !== epoch)
                    return request.method === 'git:create-worktree'
                      ? { ...(result as object), selection: { cancelled: true } }
                      : { cancelled: true }
                  Object.assign(view, selected)
                  emit('connection', pi.connection())
                }
                return result
              })
            if (!request.sessionId || reads.has(request.method) || controls.has(request.method)) return run()
            const key = request.sessionId
            const queued = (sessionQueues.get(key) ?? Promise.resolve())
              .catch(() => {})
              .then(() => {
                if (closing) throw new Error('服务正在退出，操作未执行')
                return run()
              })
            sessionQueues.set(key, queued)
            try {
              return await queued
            } finally {
              if (sessionQueues.get(key) === queued) sessionQueues.delete(key)
            }
          },
          !reads.has(request.method),
        )
        inflight.add(pending)
        try {
          const response = await pending
          readSignal?.throwIfAborted()
          return response
        } finally {
          inflight.delete(pending)
          const count = (clientRequests.get(request.clientId) ?? 1) - 1
          if (count) clientRequests.set(request.clientId, count)
          else clientRequests.delete(request.clientId)
          if (!closing) scheduleClientRelease(request.clientId)
        }
      },
      plugins,
      async subscribe(
        clientId: string,
        callback: (event: HostEvent) => void,
        connectionId?: string,
        retire?: () => void,
      ) {
        if (connectionId !== undefined && !/^[a-zA-Z0-9-]{1,128}$/.test(connectionId))
          throw new Error('客户端连接标识无效')
        await client(clientId)
        const values = listeners.get(clientId) ?? new Set()
        if (connectionId && [...values].some((entry) => listenerConnections.get(entry)?.id === connectionId))
          throw new Error('事件连接标识已经使用')
        listeners.set(clientId, values)
        values.add(callback)
        if (connectionId) listenerConnections.set(callback, { id: connectionId, retire })
        scheduleClientRelease(clientId)
        return () => {
          values.delete(callback)
          listenerConnections.delete(callback)
          if (connectionId) systemClients.disconnect(clientId, connectionId)
          if (!values.size && listeners.get(clientId) === values) {
            listeners.delete(clientId)
            if (!connectionId) systemClients.disconnect(clientId)
            scheduleClientRelease(clientId)
          }
        }
      },
      dispose() {
        if (disposal) return disposal
        closing = true
        disposal = (async () => {
          for (const timer of clientTimers.values()) clearTimeout(timer)
          clientTimers.clear()
          for (const info of [...temporarySessions.values()]) {
            await closeAndDestroyTemporarySession(info.clientId, info)
          }
          await memory!.dispose()
          await schedules.beginShutdown()
          await appControl!.beginShutdown()
          await collaboration.stopAndWait()
          await pi.stopAndWait()
          await Promise.allSettled(inflight)
          await activities.dispose()
          await appControl!.dispose()
          unsubscribeGoals()
          await sessions.flush()
          await attentionStore.flush()
          await terminal.dispose()
          await plugins.dispose()
          await builtins!.dispose()
          await resources.waitForIdle()
          try {
            await (credentials as SecureCredentialStorage & { flush?: () => Promise<void> }).flush?.()
          } finally {
            listeners.clear()
            listenerConnections.clear()
            readResults.clear()
            views.clear()
            await unlock()
          }
        })()
        return disposal
      },
    }
  } catch (cause) {
    await cleanup?.()
    await unlock()
    throw cause
  }
}
export type HostService = Awaited<ReturnType<typeof createHost>>
