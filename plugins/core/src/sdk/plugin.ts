import type { AgentToolResult, AgentToolUpdateCallback, ToolExecutionMode } from '@earendil-works/pi-agent-core'
import type { ConstrainedSamplingConfig, Provider } from '@earendil-works/pi-ai'
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  ExtensionEvent,
  ExtensionToolContext,
  McpServerConfig,
  ProviderConfig,
  RegisteredCommand,
  ToolAnnotations,
  ToolDefinition,
  ToolExposure,
  ToolNamespace,
} from '@earendil-works/pi-coding-agent'
import type { Static, TSchema } from 'typebox'

export type PluginResources = {
  themes?: string[]
  skills?: string[]
  assets?: string[]
}

export type NormalizedPluginResources = {
  themes: string[]
  skills: string[]
  assets: string[]
}

export type PluginManifest = {
  id: string
  name: string
  version: string
  description?: string
  entry?: string
  strictHeadless: boolean
  resources: NormalizedPluginResources
}

/** Headless 插件工具定义：不含终端 TUI 渲染钩子。 */
export type PluginTool<TParams extends TSchema = TSchema, TDetails = unknown> = {
  name: string
  label: string
  description: string
  promptSnippet?: string
  promptGuidelines?: string[]
  parameters: TParams
  constrainedSampling?: false | ConstrainedSamplingConfig
  prepareArguments?: (args: unknown) => Static<TParams>
  outputSchema?: TSchema
  exposure?: ToolExposure
  namespace?: ToolNamespace
  reachesTools?: ToolDefinition<TParams, TDetails>['reachesTools']
  annotations?: ToolAnnotations
  defaultActive?: boolean
  prepareLoadout?: ToolDefinition<TParams, TDetails>['prepareLoadout']
  executionMode?: ToolExecutionMode
  execute: (
    toolCallId: string,
    params: Static<TParams>,
    signal: AbortSignal | undefined,
    onUpdate: AgentToolUpdateCallback<TDetails> | undefined,
    ctx: ExtensionToolContext,
  ) => Promise<AgentToolResult<TDetails>>
}

export type PluginCommand = {
  name: string
  description?: string
  getArgumentCompletions?: RegisteredCommand['getArgumentCompletions']
  handler: (args: string, ctx: ExtensionCommandContext) => Promise<void>
}

/** 面向 definePlugin 的 Headless 安装上下文（剔除 TUI 专属注册方法）。 */
export type PluginSetupContext = Pick<
  ExtensionAPI,
  | 'on'
  | 'registerFlag'
  | 'getFlag'
  | 'sendMessage'
  | 'sendUserMessage'
  | 'appendEntry'
  | 'appendUsage'
  | 'setSessionName'
  | 'getSessionName'
  | 'setLabel'
  | 'exec'
  | 'getActiveTools'
  | 'getAllTools'
  | 'setActiveTools'
  | 'registerPendingNamespace'
  | 'getPendingNamespaces'
  | 'getSettings'
  | 'getCommands'
  | 'setModel'
  | 'getThinkingLevel'
  | 'setThinkingLevel'
  | 'registerProvider'
  | 'unregisterProvider'
  | 'registerMcpServer'
  | 'unregisterMcpServer'
  | 'getMcpServers'
  | 'registerVirtualModel'
  | 'unregisterVirtualModel'
  | 'events'
> & {
  registerTool: <TParams extends TSchema = TSchema, TDetails = unknown>(tool: PluginTool<TParams, TDetails>) => void
  registerCommand: (name: string, options: Omit<PluginCommand, 'name'>) => void
}

/** 供声明式 `tools` 数组使用的已定义工具类型（允许任意参数 Schema 与 details 类型传入）。 */
export type RegisteredPluginTool = Omit<
  PluginTool<TSchema, unknown>,
  'prepareArguments' | 'execute' | 'reachesTools' | 'prepareLoadout'
> & {
  prepareArguments?: (args: unknown) => unknown
  reachesTools?: ToolDefinition<TSchema, unknown>['reachesTools']
  prepareLoadout?: ToolDefinition<TSchema, unknown>['prepareLoadout']
  execute: (
    toolCallId: string,
    params: never,
    signal: AbortSignal | undefined,
    onUpdate: AgentToolUpdateCallback<unknown> | undefined,
    ctx: ExtensionToolContext,
  ) => Promise<AgentToolResult<unknown>>
}

export type PluginHooks = Partial<{
  [K in ExtensionEvent['type']]: (
    event: Extract<ExtensionEvent, { type: K }>,
    ctx: ExtensionContext,
  ) => unknown | Promise<unknown>
}>

const pluginDefinitionBrand = Symbol.for('pi-meme.plugin-definition')

export type PluginDefinition = {
  readonly [pluginDefinitionBrand]: true
  id: string
  name?: string
  description?: string
  tools?: readonly RegisteredPluginTool[]
  commands?: readonly PluginCommand[]
  hooks?: PluginHooks
  mcpServers?: Readonly<Record<string, McpServerConfig>>
  providers?: Readonly<Record<string, ProviderConfig>> | readonly Provider[]
  setup?: (ctx: PluginSetupContext) => void | Promise<void>
}

export type PluginDefinitionInput = Omit<PluginDefinition, typeof pluginDefinitionBrand>

export function definePlugin(input: PluginDefinitionInput): PluginDefinition {
  if (!input.id || !input.id.trim()) {
    throw new Error('插件 id 不能为空')
  }
  if (input.setup !== undefined && typeof input.setup !== 'function') {
    throw new TypeError(`插件 "${input.id}" 的 setup 必须是函数`)
  }
  return {
    [pluginDefinitionBrand]: true,
    ...input,
  }
}

export function defineTool<TParams extends TSchema, TDetails = unknown>(
  tool: PluginTool<TParams, TDetails>,
): PluginTool<TParams, TDetails> {
  return tool
}

export function isPluginDefinition(value: unknown): value is PluginDefinition {
  if (!value || typeof value !== 'object') {
    return false
  }
  const candidate = value as Record<PropertyKey, unknown>
  return (
    candidate[pluginDefinitionBrand] === true &&
    typeof candidate.id === 'string' &&
    (candidate.setup === undefined || typeof candidate.setup === 'function')
  )
}
