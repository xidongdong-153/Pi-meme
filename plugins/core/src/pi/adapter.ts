import type { AgentToolResult, AgentToolUpdateCallback } from '@earendil-works/pi-agent-core'
import type { Provider } from '@earendil-works/pi-ai'
import type {
  EventBus,
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  ExtensionEvent,
  ExtensionFactory,
  ExtensionToolContext,
  ExtensionVirtualModel,
  McpServerConfig,
  ProviderConfig,
  RegisteredMcpServer,
  ToolDefinition,
} from '@earendil-works/pi-coding-agent'
import type { TSchema } from 'typebox'
import type {
  CapabilityCommand,
  CapabilityEventHandler,
  CapabilityFlag,
  CapabilityMcpServer,
  CapabilityPendingNamespace,
  CapabilityProviderRegistration,
  CapabilitySource,
  CapabilityTool,
  CapabilityUnit,
  PluginDiagnostic,
} from '../sdk/capability'
import { UnsupportedTuiCapabilityError } from '../sdk/errors'
import type { PluginDefinition, PluginResources, PluginSetupContext } from '../sdk/plugin'
import { type HeadlessUiBridge, wrapHeadlessContext } from './tui-filter'

export type AdaptOptions = {
  id: string
  name?: string
  source?: CapabilitySource
  strictHeadless?: boolean
  resources?: PluginResources
  uiBridge?: HeadlessUiBridge
  onDiagnostic?: (diag: PluginDiagnostic) => void
}

export type AdaptResult = {
  unit: CapabilityUnit
  diagnostics: PluginDiagnostic[]
}

function createLocalEventBus(): EventBus {
  const listeners = new Map<string, Set<(data: unknown) => void>>()
  return {
    emit(channel, data) {
      const set = listeners.get(channel)
      if (!set) {
        return
      }
      for (const listener of set) {
        listener(data)
      }
    },
    on(channel, handler) {
      let set = listeners.get(channel)
      if (!set) {
        set = new Set()
        listeners.set(channel, set)
      }
      set.add(handler)
      return () => {
        set?.delete(handler)
      }
    },
  }
}

/** 移除工具定义中的终端 TUI 渲染钩子，返回纯净的 Headless 工具定义。 */
export function stripToolRenderers<TParams extends TSchema = TSchema, TDetails = unknown, TState = unknown>(
  tool: ToolDefinition<TParams, TDetails, TState>,
): { tool: CapabilityTool; strippedFields: string[] } {
  const strippedFields: string[] = []
  const { renderShell, renderCall, renderResult, ...rest } = tool
  if (renderShell !== undefined) {
    strippedFields.push('renderShell')
  }
  if (renderCall !== undefined) {
    strippedFields.push('renderCall')
  }
  if (renderResult !== undefined) {
    strippedFields.push('renderResult')
  }
  const normalized: CapabilityTool = {
    name: rest.name,
    label: rest.label,
    description: rest.description,
    promptSnippet: rest.promptSnippet,
    promptGuidelines: rest.promptGuidelines,
    parameters: rest.parameters,
    constrainedSampling: rest.constrainedSampling,
    prepareArguments: rest.prepareArguments ? (args) => rest.prepareArguments?.(args) : undefined,
    outputSchema: rest.outputSchema,
    exposure: rest.exposure,
    namespace: rest.namespace,
    reachesTools: rest.reachesTools,
    annotations: rest.annotations,
    defaultActive: rest.defaultActive,
    prepareLoadout: rest.prepareLoadout,
    executionMode: rest.executionMode,
    execute: (toolCallId, params, signal, onUpdate, ctx) =>
      rest.execute(
        toolCallId,
        params as Parameters<typeof rest.execute>[1],
        signal,
        onUpdate as AgentToolUpdateCallback<TDetails> | undefined,
        ctx,
      ) as Promise<AgentToolResult<unknown>>,
  }
  return { tool: normalized, strippedFields }
}

export function isPiExtensionFactory(value: unknown): value is ExtensionFactory {
  return typeof value === 'function'
}

type AdapterState = {
  unit: CapabilityUnit
  diagnostics: PluginDiagnostic[]
  api: ExtensionAPI
}

function createAdapterState(options: AdaptOptions, source: CapabilitySource): AdapterState {
  const diagnostics: PluginDiagnostic[] = []
  const emitDiag = (diag: PluginDiagnostic) => {
    diagnostics.push(diag)
    options.onDiagnostic?.(diag)
  }

  const tools: CapabilityTool[] = []
  const commands: CapabilityCommand[] = []
  const flags: CapabilityFlag[] = []
  const flagValues = new Map<string, boolean | string | undefined>()
  const events: CapabilityEventHandler[] = []
  const providers: CapabilityProviderRegistration[] = []
  const mcpServers: CapabilityMcpServer[] = []
  const virtualModels: ExtensionVirtualModel[] = []
  const pendingNamespaces: CapabilityPendingNamespace[] = []
  const replayOps: Array<(pi: ExtensionAPI) => void> = []
  const localBus = createLocalEventBus()
  let boundPi: ExtensionAPI | undefined

  const policy = { strictHeadless: options.strictHeadless, pluginId: options.id }
  const wrapCtx = <T extends ExtensionContext>(ctx: T): T =>
    wrapHeadlessContext(ctx, options.uiBridge, emitDiag, policy)

  const handlePassiveTuiRegistration = (method: string) => {
    const capability = `pi.${method}`
    if (options.strictHeadless) {
      throw new UnsupportedTuiCapabilityError(capability, 'load', options.id)
    }
    emitDiag({
      level: 'warning',
      code: 'tui-registration-ignored',
      capability,
      message: `Headless 环境已忽略终端 TUI 注册方法 ${capability}`,
    })
  }

  const requireBoundPi = (method: string): ExtensionAPI => {
    if (!boundPi) {
      throw new Error(`插件 "${options.id}" 尚未绑定到会话运行时，无法调用 pi.${method}`)
    }
    return boundPi
  }

  const api: ExtensionAPI = {
    on: ((event: ExtensionEvent['type'], handler: (...args: unknown[]) => unknown) => {
      const wrapped = (eventData: unknown, ctx: unknown) => {
        const safeCtx = ctx && typeof ctx === 'object' ? wrapCtx(ctx as ExtensionContext) : ctx
        return handler(eventData, safeCtx)
      }
      events.push({ event, handler: wrapped })
      let unsub: (() => void) | undefined
      if (boundPi) {
        unsub = (boundPi.on as (e: string, h: (...args: unknown[]) => unknown) => () => void)(event, wrapped)
      } else {
        replayOps.push((pi) => {
          unsub = (pi.on as (e: string, h: (...args: unknown[]) => unknown) => () => void)(event, wrapped)
        })
      }
      return () => {
        unsub?.()
        const idx = events.findIndex((item) => item.event === event && item.handler === wrapped)
        if (idx >= 0) {
          events.splice(idx, 1)
        }
      }
    }) as ExtensionAPI['on'],

    registerTool(tool) {
      const { tool: stripped, strippedFields } = stripToolRenderers(tool)
      if (strippedFields.length > 0) {
        emitDiag({
          level: 'info',
          code: 'tool-renderers-stripped',
          capability: `tool:${stripped.name}`,
          message: `已从工具 "${stripped.name}" 移除终端渲染字段：${strippedFields.join(', ')}`,
        })
      }
      const wrappedTool: CapabilityTool = {
        ...stripped,
        execute: (toolCallId, params, signal, onUpdate, ctx: ExtensionToolContext) =>
          stripped.execute(toolCallId, params, signal, onUpdate, wrapCtx(ctx)),
      }
      const existing = tools.findIndex((item) => item.name === wrappedTool.name)
      if (existing >= 0) {
        tools[existing] = wrappedTool
      } else {
        tools.push(wrappedTool)
      }
      const registerOnPi = (pi: ExtensionAPI) => {
        pi.registerTool(wrappedTool as ToolDefinition<TSchema, unknown, unknown>)
      }
      if (boundPi) {
        registerOnPi(boundPi)
      } else {
        replayOps.push(registerOnPi)
      }
    },

    registerCommand(name, commandOptions) {
      const wrapped: CapabilityCommand = {
        name,
        description: commandOptions.description,
        getArgumentCompletions: commandOptions.getArgumentCompletions,
        handler: (args, ctx: ExtensionCommandContext) => commandOptions.handler(args, wrapCtx(ctx)),
      }
      const existing = commands.findIndex((item) => item.name === name)
      if (existing >= 0) {
        commands[existing] = wrapped
      } else {
        commands.push(wrapped)
      }
      const registerOnPi = (pi: ExtensionAPI) => {
        pi.registerCommand(name, {
          description: wrapped.description,
          getArgumentCompletions: wrapped.getArgumentCompletions,
          handler: wrapped.handler,
        })
      }
      if (boundPi) {
        registerOnPi(boundPi)
      } else {
        replayOps.push(registerOnPi)
      }
    },

    registerFlag(name, flagOptions) {
      const flag: CapabilityFlag = {
        name,
        description: flagOptions.description,
        type: flagOptions.type,
        default: flagOptions.default,
      }
      const existing = flags.findIndex((item) => item.name === name)
      if (existing >= 0) {
        flags[existing] = flag
      } else {
        flags.push(flag)
      }
      flagValues.set(name, flagOptions.default)
      const registerOnPi = (pi: ExtensionAPI) => {
        if (flagOptions.type === 'boolean') {
          pi.registerFlag(name, {
            description: flagOptions.description,
            type: 'boolean',
            default: flagOptions.default,
          })
        } else {
          pi.registerFlag(name, {
            description: flagOptions.description,
            type: 'string',
            default: flagOptions.default,
          })
        }
      }
      if (boundPi) {
        registerOnPi(boundPi)
      } else {
        replayOps.push(registerOnPi)
      }
    },

    getFlag(name) {
      return boundPi ? boundPi.getFlag(name) : flagValues.get(name)
    },

    registerShortcut() {
      handlePassiveTuiRegistration('registerShortcut')
    },

    registerMessageRenderer() {
      handlePassiveTuiRegistration('registerMessageRenderer')
    },

    registerEntryRenderer() {
      handlePassiveTuiRegistration('registerEntryRenderer')
    },

    registerToolRenderer() {
      handlePassiveTuiRegistration('registerToolRenderer')
    },

    registerMarkdownTransformer() {
      handlePassiveTuiRegistration('registerMarkdownTransformer')
    },

    sendMessage(message, sendOptions) {
      requireBoundPi('sendMessage').sendMessage(message, sendOptions)
    },

    sendUserMessage(content, sendOptions) {
      requireBoundPi('sendUserMessage').sendUserMessage(content, sendOptions)
    },

    appendEntry(customType, data) {
      requireBoundPi('appendEntry').appendEntry(customType, data)
    },

    appendUsage(record) {
      requireBoundPi('appendUsage').appendUsage(record)
    },

    setSessionName(name) {
      requireBoundPi('setSessionName').setSessionName(name)
    },

    getSessionName() {
      return boundPi ? boundPi.getSessionName() : undefined
    },

    setLabel(entryId, label) {
      requireBoundPi('setLabel').setLabel(entryId, label)
    },

    exec(command, args, execOptions) {
      return requireBoundPi('exec').exec(command, args, execOptions)
    },

    getActiveTools() {
      return requireBoundPi('getActiveTools').getActiveTools()
    },

    getAllTools() {
      return requireBoundPi('getAllTools').getAllTools()
    },

    setActiveTools(toolNames) {
      requireBoundPi('setActiveTools').setActiveTools(toolNames)
    },

    registerPendingNamespace(namespace, ready) {
      const existing = pendingNamespaces.findIndex((item) => item.namespace.name === namespace.name)
      const entry: CapabilityPendingNamespace = { namespace, ready: ready.then(() => undefined) }
      if (existing >= 0) {
        pendingNamespaces[existing] = entry
      } else {
        pendingNamespaces.push(entry)
      }
      if (boundPi) {
        boundPi.registerPendingNamespace(namespace, ready)
      } else {
        replayOps.push((pi) => {
          pi.registerPendingNamespace(namespace, ready)
        })
      }
    },

    getPendingNamespaces() {
      return boundPi ? boundPi.getPendingNamespaces() : [...pendingNamespaces]
    },

    getSettings() {
      return requireBoundPi('getSettings').getSettings()
    },

    getCommands() {
      return requireBoundPi('getCommands').getCommands()
    },

    setModel(model) {
      return requireBoundPi('setModel').setModel(model)
    },

    getThinkingLevel() {
      return requireBoundPi('getThinkingLevel').getThinkingLevel()
    },

    setThinkingLevel(level) {
      requireBoundPi('setThinkingLevel').setThinkingLevel(level)
    },

    registerProvider(providerOrName: Provider | string, config?: ProviderConfig) {
      if (typeof providerOrName === 'string') {
        if (!config) {
          throw new Error(`registerProvider("${providerOrName}") 缺少配置对象`)
        }
        const idx = providers.findIndex((item) =>
          item.kind === 'config' ? item.name === providerOrName : item.provider.id === providerOrName,
        )
        const entry: CapabilityProviderRegistration = { kind: 'config', name: providerOrName, config }
        if (idx >= 0) {
          providers[idx] = entry
        } else {
          providers.push(entry)
        }
        if (boundPi) {
          boundPi.registerProvider(providerOrName, config)
        } else {
          replayOps.push((pi) => {
            pi.registerProvider(providerOrName, config)
          })
        }
        return
      }
      const idx = providers.findIndex((item) =>
        item.kind === 'config' ? item.name === providerOrName.id : item.provider.id === providerOrName.id,
      )
      const entry: CapabilityProviderRegistration = { kind: 'provider', provider: providerOrName }
      if (idx >= 0) {
        providers[idx] = entry
      } else {
        providers.push(entry)
      }
      if (boundPi) {
        boundPi.registerProvider(providerOrName)
      } else {
        replayOps.push((pi) => {
          pi.registerProvider(providerOrName)
        })
      }
    },

    unregisterProvider(name) {
      const idx = providers.findIndex((item) =>
        item.kind === 'config' ? item.name === name : item.provider.id === name,
      )
      if (idx >= 0) {
        providers.splice(idx, 1)
      }
      if (boundPi) {
        boundPi.unregisterProvider(name)
      } else {
        replayOps.push((pi) => {
          pi.unregisterProvider(name)
        })
      }
    },

    registerMcpServer(name: string, config: McpServerConfig) {
      const idx = mcpServers.findIndex((item) => item.name === name)
      const entry: CapabilityMcpServer = { name, config }
      if (idx >= 0) {
        mcpServers[idx] = entry
      } else {
        mcpServers.push(entry)
      }
      if (boundPi) {
        boundPi.registerMcpServer(name, config)
      } else {
        replayOps.push((pi) => {
          pi.registerMcpServer(name, config)
        })
      }
    },

    unregisterMcpServer(name) {
      const idx = mcpServers.findIndex((item) => item.name === name)
      if (idx >= 0) {
        mcpServers.splice(idx, 1)
      }
      if (boundPi) {
        boundPi.unregisterMcpServer(name)
      } else {
        replayOps.push((pi) => {
          pi.unregisterMcpServer(name)
        })
      }
    },

    getMcpServers(): RegisteredMcpServer[] {
      if (boundPi) {
        return boundPi.getMcpServers()
      }
      return mcpServers.map((item) => ({ name: item.name, config: item.config, extensionPath: options.id }))
    },

    registerVirtualModel<TState = unknown>(model: ExtensionVirtualModel<TState>) {
      const idx = virtualModels.findIndex((item) => item.provider === model.provider && item.id === model.id)
      const wrapped: ExtensionVirtualModel<TState> = {
        ...model,
        route: (request, ctx) => model.route(request, wrapCtx(ctx)),
      }
      const stored = wrapped as unknown as ExtensionVirtualModel<unknown>
      if (idx >= 0) {
        virtualModels[idx] = stored
      } else {
        virtualModels.push(stored)
      }
      if (boundPi) {
        boundPi.registerVirtualModel(wrapped)
      } else {
        replayOps.push((pi) => {
          pi.registerVirtualModel(wrapped)
        })
      }
    },

    unregisterVirtualModel(provider, id) {
      const idx = virtualModels.findIndex((item) => item.provider === provider && item.id === id)
      if (idx >= 0) {
        virtualModels.splice(idx, 1)
      }
      if (boundPi) {
        boundPi.unregisterVirtualModel(provider, id)
      } else {
        replayOps.push((pi) => {
          pi.unregisterVirtualModel(provider, id)
        })
      }
    },

    get events() {
      return boundPi ? boundPi.events : localBus
    },
  }

  const unit: CapabilityUnit = {
    id: options.id,
    name: options.name ?? options.id,
    source,
    tools,
    commands,
    flags,
    events,
    providers,
    mcpServers,
    virtualModels,
    pendingNamespaces,
    resources: {
      themes: [...(options.resources?.themes ?? [])],
      skills: [...(options.resources?.skills ?? [])],
      assets: [...(options.resources?.assets ?? [])],
    },
    bindToPi(livePi: ExtensionAPI) {
      boundPi = livePi
      for (const op of replayOps) {
        op(livePi)
      }
    },
  }

  return { unit, diagnostics, api }
}

/** 将原生 Pi ExtensionFactory 适配为统一的 Headless CapabilityUnit。 */
export async function adaptPiExtension(factory: ExtensionFactory, options: AdaptOptions): Promise<AdaptResult> {
  const state = createAdapterState(options, options.source ?? 'pi-extension')
  await factory(state.api)
  return { unit: state.unit, diagnostics: state.diagnostics }
}

/** 将 Pi meme definePlugin 定义适配为统一的 Headless CapabilityUnit。 */
export async function adaptPluginDefinition(
  definition: PluginDefinition,
  options?: Omit<AdaptOptions, 'id' | 'name'> & { id?: string; name?: string },
): Promise<AdaptResult> {
  const resolvedOptions: AdaptOptions = {
    ...options,
    id: options?.id ?? definition.id,
    name: options?.name ?? definition.name ?? definition.id,
  }
  const state = createAdapterState(resolvedOptions, resolvedOptions.source ?? 'plugin')
  const setupCtx: PluginSetupContext = {
    on: state.api.on,
    registerTool: (tool) => {
      state.api.registerTool(tool as ToolDefinition<TSchema, unknown, unknown>)
    },
    registerCommand: (name, commandOptions) => {
      state.api.registerCommand(name, commandOptions)
    },
    registerFlag: state.api.registerFlag,
    getFlag: state.api.getFlag,
    sendMessage: state.api.sendMessage,
    sendUserMessage: state.api.sendUserMessage,
    appendEntry: state.api.appendEntry,
    appendUsage: state.api.appendUsage,
    setSessionName: state.api.setSessionName,
    getSessionName: state.api.getSessionName,
    setLabel: state.api.setLabel,
    exec: state.api.exec,
    getActiveTools: state.api.getActiveTools,
    getAllTools: state.api.getAllTools,
    setActiveTools: state.api.setActiveTools,
    registerPendingNamespace: state.api.registerPendingNamespace,
    getPendingNamespaces: state.api.getPendingNamespaces,
    getSettings: state.api.getSettings,
    getCommands: state.api.getCommands,
    setModel: state.api.setModel,
    getThinkingLevel: state.api.getThinkingLevel,
    setThinkingLevel: state.api.setThinkingLevel,
    registerProvider: state.api.registerProvider,
    unregisterProvider: state.api.unregisterProvider,
    registerMcpServer: state.api.registerMcpServer,
    unregisterMcpServer: state.api.unregisterMcpServer,
    getMcpServers: state.api.getMcpServers,
    registerVirtualModel: state.api.registerVirtualModel,
    unregisterVirtualModel: state.api.unregisterVirtualModel,
    get events() {
      return state.api.events
    },
  }
  for (const tool of definition.tools ?? []) {
    setupCtx.registerTool(tool as unknown as Parameters<PluginSetupContext['registerTool']>[0])
  }
  for (const command of definition.commands ?? []) {
    const { name, ...commandOptions } = command
    setupCtx.registerCommand(name, commandOptions)
  }
  if (definition.hooks) {
    for (const [event, handler] of Object.entries(definition.hooks)) {
      if (typeof handler === 'function') {
        ;(state.api.on as (e: string, h: (...args: unknown[]) => unknown) => () => void)(
          event,
          handler as (...args: unknown[]) => unknown,
        )
      }
    }
  }
  if (definition.mcpServers) {
    for (const [name, config] of Object.entries(definition.mcpServers)) {
      setupCtx.registerMcpServer(name, config)
    }
  }
  if (definition.providers) {
    if (Array.isArray(definition.providers)) {
      for (const provider of definition.providers) {
        setupCtx.registerProvider(provider)
      }
    } else {
      for (const [name, config] of Object.entries(definition.providers)) {
        setupCtx.registerProvider(name, config)
      }
    }
  }
  await definition.setup?.(setupCtx)
  return { unit: state.unit, diagnostics: state.diagnostics }
}
