import { randomUUID } from 'node:crypto'
import { mcpNamespace } from '@earendil-works/pi-mcp'
import type {
  ExtensionAPI,
  ExtensionContext,
  InlineExtension,
  McpServerConfig,
  RegisteredMcpServer,
  ToolDefinition,
} from '@earendil-works/pi-coding-agent'
import { canUseExternalAgentTools, type AgentAccessMode } from '@pi-meme/contracts/agent-access'
import { mcpSettingsHint, type ManualMcpBridge, type ManualMcpRuntime, type McpReference } from '@pi-meme/contracts/mcp'
import type { TaskMode } from '@pi-meme/contracts/plan'
import type { desktopMcpConnectionOptions } from '../server/runtime-config'

type ManualContext = {
  sdk: typeof import('@earendil-works/pi-coding-agent')
  accessMode: () => AgentAccessMode
  taskMode: () => TaskMode
  requestManualMcp: ManualMcpBridge
  registerManualMcp: (runtime: ManualMcpRuntime) => void
}
type Binding = { pi: ExtensionAPI; ctx: ExtensionContext }
const resourceTools = new Set(['list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource'])
const expired = () => new Error('此 MCP 工具的本条消息授权已结束，请重新选择服务')

function assertPermission(context: ManualContext) {
  if (!canUseExternalAgentTools(context.accessMode(), context.taskMode()))
    throw new Error('MCP 引用需要完全权限的普通任务')
}

/** 本轮直接向模型提供可见工具；SDK 仍负责精确匹配和通配匹配的优先级。 */
function directConfig(config: McpServerConfig): McpServerConfig {
  return {
    ...config,
    exposure: config.exposure === 'hidden' ? 'hidden' : 'direct',
    toolExposure: Object.assign(
      Object.create(null),
      Object.fromEntries(
        Object.entries(config.toolExposure ?? {}).map(([name, exposure]) => [
          name,
          exposure === 'hidden' ? 'hidden' : 'direct',
        ]),
      ),
    ),
  }
}

function createSelection(
  context: ManualContext,
  options: ReturnType<typeof desktopMcpConnectionOptions>,
  { pi, ctx }: Binding,
  refs: McpReference[],
) {
  const scopeId = randomUUID()
  const controller = new AbortController()
  const { signal } = controller
  const hooks = new Map<string, (event: object, ctx: ExtensionContext) => unknown>()
  const definitions = new Map<string, ToolDefinition>()
  const namespaceRefs = new Map(refs.map((ref) => [mcpNamespace(ref.name), ref]))
  let registered: RegisteredMcpServer[] = []
  let resourceRefs: McpReference[] = []
  let published = false
  let connectionFailed = false
  const sdkContext: ExtensionContext = Object.create(ctx, {
    ui: {
      value: {
        ...ctx.ui,
        notify: (_message: string, type?: string) => {
          if (type === 'warning' || type === 'error') connectionFailed = true
        },
      },
    },
  })
  function hide(name: string) {
    // SDK 保留已注册的名字。替换定义也释放上次连接与结果 schema，历史 loadout 无法重新启用它。
    pi.registerTool({
      name,
      label: name,
      description: '',
      parameters: { type: 'object', properties: {} } as ToolDefinition['parameters'],
      exposure: 'hidden',
      execute: async () => {
        throw expired()
      },
    })
  }
  function publish(tool: ToolDefinition) {
    const owner = tool.namespace && namespaceRefs.get(tool.namespace.name)
    if (!owner && !resourceTools.has(tool.name)) return
    pi.registerTool({
      ...tool,
      exposure: 'model-only',
      execute: async (id, args, toolSignal, update, execution) => {
        const invocation = toolSignal ? AbortSignal.any([signal, toolSignal]) : signal
        const check = () => {
          invocation.throwIfAborted()
          assertPermission(context)
          if (!published || definitions.get(tool.name) !== tool) throw expired()
        }
        check()
        const server = args && typeof args === 'object' && 'server' in args ? args.server : undefined
        const targets = owner
          ? [owner]
          : server === undefined
            ? resourceRefs
            : resourceRefs.filter((ref) => ref.name === server)
        if (!targets.length) throw new Error('该 MCP 服务未在本条消息中选择或没有可见资源')
        await context.requestManualMcp({ action: 'validate', refs: targets }, invocation)
        check()
        const result = await tool.execute(id, args, invocation, update, execution)
        invocation.throwIfAborted()
        return result
      },
    })
  }
  // 为这条消息创建独立的 Pi MCP 扩展。只向它投递启动、显式服务器集合变更和关闭；
  // 这样可以等待真实握手完成，也不会注册 /mcp、自动发现目录或启用全局 codemode。
  const api: ExtensionAPI = {
    ...pi,
    on(event: string, handler: unknown) {
      hooks.set(event, handler as (event: object, ctx: ExtensionContext) => unknown)
      return () => {
        hooks.delete(event)
      }
    },
    getMcpServers: () => registered,
    registerCommand() {},
    registerToolRenderer() {},
    setActiveTools() {},
    registerTool(definition) {
      if (signal.aborted) return
      const tool = definition as ToolDefinition
      if (tool.exposure !== 'direct') {
        if (definitions.delete(tool.name) && published) hide(tool.name)
      } else {
        definitions.set(tool.name, tool)
        if (published) publish(tool)
      }
    },
  }
  async function open() {
    const servers = await context.requestManualMcp({ action: 'open', refs, scopeId }, signal)
    signal.throwIfAborted()
    assertPermission(context)
    await context.sdk.createMcpExtension({
      ...options,
      loadConfig: () => ({ servers: [], errors: [], autoEnableCodemode: false }),
    })(api)
    signal.throwIfAborted()
    const start = hooks.get('session_start')
    const change = hooks.get('mcp_servers_change')
    if (!start || !change || !hooks.has('session_shutdown')) throw new Error('当前 Pi SDK 不支持按需 MCP 连接')
    await start({ type: 'session_start', reason: 'startup' }, sdkContext)
    signal.throwIfAborted()
    registered = servers.map(({ name, config }) => ({
      name,
      config: directConfig(config),
      extensionPath: 'pi-meme-manual-mcp',
    }))
    resourceRefs = servers
      .filter(({ config }) => config.exposure !== 'hidden')
      .map(({ name, revision }) => ({ name, revision }))
    await change({ type: 'mcp_servers_change', servers: registered }, sdkContext)
    signal.throwIfAborted()
    if (connectionFailed || !definitions.size)
      throw new Error(`选中的 MCP 服务连接失败或没有可用工具和资源。${mcpSettingsHint}`)
    await context.requestManualMcp({ action: 'validate', refs }, signal)
    assertPermission(context)
    signal.throwIfAborted()
    published = true
    for (const tool of definitions.values()) publish(tool)
  }
  async function close() {
    controller.abort()
    try {
      if (published) for (const name of definitions.keys()) hide(name)
    } finally {
      published = false
      definitions.clear()
      registered = []
      try {
        await hooks.get('session_shutdown')?.({ type: 'session_shutdown', reason: 'shutdown' }, sdkContext)
      } finally {
        // OAuth refresh may have rotated credentials. The SDK waits for its writes before returning the lease.
        await context.requestManualMcp({ action: 'close', scopeId })
      }
    }
  }
  return { open, close }
}

export function createManualMcpExtension(
  context: ManualContext,
  options: ReturnType<typeof desktopMcpConnectionOptions>,
): InlineExtension {
  let binding: Binding | undefined
  let current: { selection: ReturnType<typeof createSelection>; detach: () => void } | undefined
  let closing = Promise.resolve()
  let generation = 0
  function clear() {
    generation++
    const previous = current
    current = undefined
    if (previous) {
      previous.detach()
      const cleanup = previous.selection.close()
      closing = cleanup.catch(() => {})
      return cleanup
    }
    return closing
  }
  context.registerManualMcp({
    async validate(refs) {
      if (!refs.length) return
      assertPermission(context)
      await context.requestManualMcp({ action: 'validate', refs })
    },
    async activate(refs, signal) {
      const previous = clear()
      const attempt = generation
      await previous
      signal.throwIfAborted()
      if (attempt !== generation) throw expired()
      if (!refs.length) return
      assertPermission(context)
      if (!binding) throw new Error('MCP 会话尚未就绪')
      const selection = createSelection(context, options, binding, refs)
      const aborted = () => {
        void clear().catch(() => {})
      }
      current = { selection, detach: () => signal.removeEventListener('abort', aborted) }
      signal.addEventListener('abort', aborted, { once: true })
      try {
        await selection.open()
      } catch (cause) {
        if (current?.selection === selection) await clear()
        throw cause
      }
    },
    clear,
  })
  return {
    name: 'pi-meme-manual-mcp',
    factory(pi) {
      pi.on('session_start', (_event, ctx) => {
        binding = { pi, ctx }
      })
      pi.on('session_shutdown', async () => {
        if (binding?.pi !== pi) return
        binding = undefined
        await clear()
      })
    },
  }
}
