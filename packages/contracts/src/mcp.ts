import type { McpServerConfig } from '@earendil-works/pi-coding-agent'

export type McpServerEntry = { name: string; config: unknown; error?: string }
export type McpConfigSnapshot = {
  path: string
  revision: string
  servers: McpServerEntry[]
  error?: string
}
export type SaveMcpServer = { revision: string; name: string; previousName?: string; config: unknown }
export type DeleteMcpServer = { revision: string; name: string }
export type McpDiagnostic = { checkedAt: string; output: string; exitCode: number | null; timedOut: boolean }

/** 仅在 Host 与本次执行的 Worker 间传递，连接配置不进入界面清单或模型上下文。 */
export type ManualMcpServer = McpReference & { config: McpServerConfig; oauth?: { key: string; value?: string } }
export type ManualMcpRequest =
  | { action: 'validate'; refs: McpReference[] }
  | { action: 'open'; scopeId: string; refs: McpReference[] }
  | { action: 'close'; scopeId: string }
export type ManualMcpBridge = (request: ManualMcpRequest, signal?: AbortSignal) => Promise<ManualMcpServer[]>

export const mcpConfigCredentialPrefix = 'mcp-config:'
export type AcquireMcpRefreshLock = (credentialKey: string) => Promise<() => void | Promise<void>>
export type McpReference = { name: string; revision: string }
/** 同一标记在正文中重复出现时，记录实际点选的是哪一次（从 0 起）。 */
export type McpSelection = McpReference & { occurrence?: number }
export type ManualMcpRuntime = {
  validate: (refs: McpReference[]) => void | Promise<void>
  activate: (refs: McpReference[], signal: AbortSignal) => Promise<void>
  clear: () => void | Promise<void>
}
export type McpTarget = McpReference & { sessionKey?: string }
export type McpCheck = { checkedAt: string } & (
  { state: 'connected'; tools: number } | { state: 'needs-auth' | 'failed'; message: string }
)
export type McpService = McpReference & {
  source: 'global' | 'project'
  transport: 'http' | 'stdio'
  endpoint: string
  endpointConfigured?: boolean
  description?: string
  enabled: boolean
  authorized: boolean
  visible: boolean
  authentication: 'auto' | 'headers' | 'provider' | 'environment'
  provider?: string
  authenticationConfigured: boolean
  environmentConfigured: boolean
  headersConfigured: boolean
  signedIn: boolean
  loginId?: string
  check?: McpCheck
  error?: string
}
export type McpCatalog = { services: McpService[]; errors: string[] }
export type McpLogin = {
  id: string
  status: 'starting' | 'waiting' | 'checking' | 'done' | 'cancelled' | 'failed'
  url?: string
  error?: string
}

/** Stable, message-local references survive draft recovery, queueing and history edits. */
export function mcpMention(ref: McpReference) {
  return `@[MCP:${ref.name}#${ref.revision}]`
}
export function mcpReferences(text: string) {
  return Array.from(text.matchAll(/@\[MCP:([\w-]+)#([a-f0-9]{64})\]/g), (match) => ({
    name: match[1],
    revision: match[2],
    text: match[0],
    start: match.index,
    end: match.index + match[0].length,
  }))
}
export function isMcpReference(value: unknown): value is McpReference {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const ref = value as Partial<McpReference>
  return (
    typeof ref.name === 'string' &&
    /^[\w-]+$/.test(ref.name) &&
    typeof ref.revision === 'string' &&
    /^[a-f0-9]{64}$/.test(ref.revision)
  )
}

export function isMcpSelection(value: unknown): value is McpSelection {
  if (!isMcpReference(value)) return false
  const { occurrence } = value as McpSelection
  return (
    (occurrence === undefined || (Number.isSafeInteger(occurrence) && occurrence >= 0)) &&
    Object.keys(value).every((key) => ['name', 'revision', 'occurrence'].includes(key))
  )
}

/** 只有提交者显式选中且仍在该条正文中的引用才授予极简任务访问权。 */
export function validateMcpSelection(text: string, selected: unknown): McpReference[] {
  if (selected === undefined) return []
  if (!Array.isArray(selected) || !selected.every(isMcpSelection)) throw new Error('MCP 服务引用无效，请重新选择')
  if (!selected.length) return []
  const counts = new Map<string, number>()
  for (const ref of mcpReferences(text)) counts.set(ref.text, (counts.get(ref.text) ?? 0) + 1)
  const servers = new Map<string, McpReference>()
  for (const ref of selected) {
    const marker = mcpMention(ref)
    if ((counts.get(marker) ?? 0) <= (ref.occurrence ?? 0)) throw new Error('MCP 服务引用与消息不符，请重新选择')
    servers.set(marker, { name: ref.name, revision: ref.revision })
  }
  return [...servers.values()]
}

export const mcpSettingsHint = '请前往设置 → Agent → MCP 管理服务。'

export interface McpBridge {
  getMcpCatalog: (sessionKey?: string) => Promise<McpCatalog>
  setMcpServiceEnabled: (target: McpTarget, enabled: boolean) => Promise<void>
  checkMcpService: (target: McpTarget) => Promise<McpCheck>
  startMcpLogin: (target: McpTarget) => Promise<McpLogin>
  getMcpLogin: (id: string) => Promise<McpLogin>
  respondMcpLogin: (id: string, redirectUrl: string) => Promise<McpLogin>
  cancelMcpLogin: (id: string) => Promise<McpLogin>
  logoutMcpService: (target: McpTarget) => Promise<void>
  getMcpConfig: () => Promise<McpConfigSnapshot>
  saveMcpServer: (input: SaveMcpServer) => Promise<McpConfigSnapshot>
  deleteMcpServer: (input: DeleteMcpServer) => Promise<McpConfigSnapshot>
  checkMcpServers: (sessionKey: string) => Promise<McpDiagnostic>
}
