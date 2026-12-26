import type { AgentToolResult, AgentToolUpdateCallback, ToolExecutionMode } from '@earendil-works/pi-agent-core'
import type { ConstrainedSamplingConfig, Provider } from '@earendil-works/pi-ai'
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionEvent,
  ExtensionToolContext,
  ExtensionVirtualModel,
  McpServerConfig,
  PendingNamespace,
  ProviderConfig,
  RegisteredCommand,
  ToolAnnotations,
  ToolDefinition,
  ToolExposure,
  ToolNamespace,
} from '@earendil-works/pi-coding-agent'
import type { TSchema } from 'typebox'

export type PluginDiagnosticLevel = 'info' | 'warning' | 'error'

export type PluginDiagnostic = {
  level: PluginDiagnosticLevel
  code: string
  message: string
  capability?: string
}

export type CapabilitySource = 'builtin' | 'plugin' | 'pi-extension'

export type CapabilityExecutionContext = {
  cwd?: string
  signal?: AbortSignal
  mode?: 'tui' | 'rpc' | 'json' | 'print'
  hasUI?: boolean
}

export type CapabilityTool = {
  name: string
  label: string
  description: string
  promptSnippet?: string
  promptGuidelines?: string[]
  parameters: TSchema
  constrainedSampling?: false | ConstrainedSamplingConfig
  prepareArguments?: (args: unknown) => unknown
  outputSchema?: TSchema
  exposure?: ToolExposure
  namespace?: ToolNamespace
  reachesTools?: ToolDefinition['reachesTools']
  annotations?: ToolAnnotations
  defaultActive?: boolean
  prepareLoadout?: ToolDefinition['prepareLoadout']
  executionMode?: ToolExecutionMode
  execute: (
    toolCallId: string,
    params: unknown,
    signal: AbortSignal | undefined,
    onUpdate: AgentToolUpdateCallback<unknown> | undefined,
    ctx: ExtensionToolContext,
  ) => Promise<AgentToolResult<unknown>>
}

export type CapabilityCommand = {
  name: string
  description?: string
  getArgumentCompletions?: RegisteredCommand['getArgumentCompletions']
  handler: (args: string, ctx: ExtensionCommandContext) => Promise<void>
}

export type CapabilityFlag = {
  name: string
  description?: string
  type: 'boolean' | 'string'
  default?: boolean | string
}

export type CapabilityMcpServer = {
  name: string
  config: McpServerConfig
}

export type CapabilityProviderRegistration =
  { kind: 'provider'; provider: Provider } | { kind: 'config'; name: string; config: ProviderConfig }

export type CapabilityEventHandler = {
  event: ExtensionEvent['type']
  handler: (...args: unknown[]) => unknown
}

export type CapabilityPendingNamespace = PendingNamespace

export type CapabilityVirtualModel = ExtensionVirtualModel

export type CapabilityResources = {
  themes: string[]
  skills: string[]
  assets: string[]
}

/**
 * 统一的 Headless 能力单元：
 * 内置能力、definePlugin 插件和原生 Pi Extension 均归一化为此结构。
 */
export type CapabilityUnit = {
  id: string
  name: string
  source: CapabilitySource
  tools: CapabilityTool[]
  commands: CapabilityCommand[]
  flags: CapabilityFlag[]
  events: CapabilityEventHandler[]
  providers: CapabilityProviderRegistration[]
  mcpServers: CapabilityMcpServer[]
  virtualModels: CapabilityVirtualModel[]
  pendingNamespaces: CapabilityPendingNamespace[]
  resources: CapabilityResources
  bindToPi?: (pi: ExtensionAPI) => void
}
