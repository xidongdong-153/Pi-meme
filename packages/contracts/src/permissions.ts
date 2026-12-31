export const permissionPresets = ['review', 'auto', 'turbo'] as const
export type PermissionPreset = (typeof permissionPresets)[number]
export const defaultPermissionPreset: PermissionPreset = 'review'

export function isPermissionPreset(value: unknown): value is PermissionPreset {
  return typeof value === 'string' && (permissionPresets as readonly string[]).includes(value)
}

/** 读取历史持久化值时无损归一化到新三档；对外写接口仍须使用 isPermissionPreset 严校验。 */
export function normalizePermissionPreset(value: unknown): PermissionPreset | undefined {
  if (isPermissionPreset(value)) return value
  if (value === 'read-only' || value === 'workspace-write') return 'review'
  if (value === 'full-access') return 'turbo'
  return undefined
}

const presetRank: Record<PermissionPreset, number> = {
  review: 0,
  auto: 1,
  turbo: 2,
}

export function permissionPresetRank(preset: PermissionPreset): number {
  return presetRank[preset]
}

/** 计算最严权限交集（用于远端 maxPreset 主权裁决与 Swarm 子成员权限收敛）。 */
export function narrowPermissionPreset(a: PermissionPreset, b: PermissionPreset): PermissionPreset {
  return presetRank[a] <= presetRank[b] ? a : b
}

/** 是否允许加载 HTTP / 受控 stdio MCP（全档允许，由策略引擎决定 ask 或 allow；与 Plan/Goal 模式零耦合）。 */
export function canUseMcpTools(_preset: PermissionPreset): boolean {
  return true
}

/** 是否允许加载同进程 JS/TS 外部代码插件（仅 turbo / 完全权限档放行，声明式资源插件全档允许）。 */
export function canLoadCodePlugins(preset: PermissionPreset): boolean {
  return preset === 'turbo'
}

export const permissionActions = ['allow', 'ask', 'deny'] as const
export type PermissionAction = (typeof permissionActions)[number]

export const permissionResourceKinds = [
  'read_file',
  'write_file',
  'command',
  'unsandboxed',
  'mcp',
  'plugin',
  'browser',
  'url',
  'system_tool',
] as const
export type PermissionResourceKind = (typeof permissionResourceKinds)[number]

export const permissionRiskLevels = ['low', 'medium', 'high', 'critical'] as const
export type PermissionRiskLevel = (typeof permissionRiskLevels)[number]

export type PermissionRuleMatchMode = 'exact' | 'prefix' | 'glob' | 'regex'

export type PermissionRule = {
  id: string
  action: PermissionAction
  kind: Exclude<PermissionResourceKind, 'url'>
  target: string
  matchMode: PermissionRuleMatchMode
  source: 'manual' | 'approval'
  note?: string
  createdAt: number
}

export const networkUrlActions = ['read_url', 'execute_url', 'download_url'] as const
export type NetworkUrlAction = (typeof networkUrlActions)[number]
export type NetworkAccessRule = {
  id: string
  action: PermissionAction
  urlAction: NetworkUrlAction
  /** 域名或 URL 前缀；localhost 必须包含端口。仅强控内置网页读取与浏览器。 */
  pattern: string
  source: 'manual' | 'approval'
  note?: string
  createdAt: number
}

export type SandboxBackend = 'seatbelt' | 'bwrap' | 'psec' | 'none'
export type SandboxCapability = {
  supported: boolean
  backend?: SandboxBackend
  credentialIsolation?: boolean
  reason?: string
}

export type HostPermissionPreferences = {
  localPreset: PermissionPreset
  /** 仅入口本机 Host（connection.local === true）向 RemoteServices 建会话时使用。 */
  remotePreset: PermissionPreset
  /** 当前 Host 允许的最高权限上限（用于远端主权最严交集裁决）。 */
  maxPreset?: PermissionPreset
  approvalTimeoutMs?: number
}

export const defaultHostPermissionPreferences: Readonly<HostPermissionPreferences> = {
  localPreset: defaultPermissionPreset,
  remotePreset: defaultPermissionPreset,
}

export function isHostPermissionPreferences(value: unknown): value is HostPermissionPreferences {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (!isPermissionPreset(record.localPreset) || !isPermissionPreset(record.remotePreset)) return false
  if (record.maxPreset !== undefined && !isPermissionPreset(record.maxPreset)) return false
  if (
    record.approvalTimeoutMs !== undefined &&
    (typeof record.approvalTimeoutMs !== 'number' ||
      !Number.isSafeInteger(record.approvalTimeoutMs) ||
      record.approvalTimeoutMs <= 0)
  )
    return false
  return Object.keys(record).every((key) =>
    ['localPreset', 'remotePreset', 'maxPreset', 'approvalTimeoutMs'].includes(key),
  )
}

export const permissionPresetSources = ['host', 'project', 'session'] as const
export type PermissionPresetSource = (typeof permissionPresetSources)[number]

export type ProjectPermissionOverride = {
  /** 本期聚焦项目档位覆写；底层结构预留后续细粒度规则扩展位。 */
  preset: PermissionPreset | 'inherit'
  revision: string
}

export type ProjectPermissionOverrideRecord = {
  cwd: string
  cwdHash: string
  preset: PermissionPreset
  revision: string
}

export type PermissionRulesDocument = {
  rules: PermissionRule[]
  networkRules: NetworkAccessRule[]
  revision: number
  lastIdempotencyKey?: string
}

export type PermissionRuleValidationResult = { ok: true } | { ok: false; error: string }

export type PermissionRuleInput = {
  action: unknown
  kind: unknown
  target: unknown
  matchMode: unknown
  note?: unknown
}

export type NetworkAccessRuleInput = {
  action: unknown
  urlAction: unknown
  pattern: unknown
  note?: unknown
}

const VALID_RULE_MATCH_MODES = new Set<string>(['exact', 'prefix', 'glob', 'regex'])
const VALID_RULE_KINDS = new Set<string>(permissionResourceKinds.filter((kind) => kind !== 'url'))
const VALID_URL_ACTIONS = new Set<string>(networkUrlActions)

/**
 * 前后端共享的工具权限规则输入校验：
 * - 拒绝空 target、无效 action/kind/matchMode；
 * - 禁止过于宽泛的允许规则（如 `Allow command(*)` / `Allow unsandboxed(*)`）；
 * - 若为 `regex` 模式，校验正则表达式语法合法性。
 */
export function validatePermissionRuleInput(input: PermissionRuleInput): PermissionRuleValidationResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: '权限规则格式无效' }
  }
  if (typeof input.action !== 'string' || !(permissionActions as readonly string[]).includes(input.action)) {
    return { ok: false, error: '权限动作无效' }
  }
  if (typeof input.kind !== 'string' || !VALID_RULE_KINDS.has(input.kind)) {
    return { ok: false, error: '资源类别无效' }
  }
  if (typeof input.matchMode !== 'string' || !VALID_RULE_MATCH_MODES.has(input.matchMode)) {
    return { ok: false, error: '匹配方式无效' }
  }
  if (typeof input.target !== 'string' || input.target.trim().length === 0) {
    return { ok: false, error: '规则目标不能为空' }
  }
  const trimmed = input.target.trim()
  if (
    input.action === 'allow' &&
    (input.kind === 'command' || input.kind === 'unsandboxed') &&
    (trimmed === '*' || trimmed === '**')
  ) {
    return { ok: false, error: `不允许添加宽泛规则 Allow ${input.kind}(${trimmed})` }
  }
  if (input.matchMode === 'regex') {
    try {
      void new RegExp(trimmed)
    } catch {
      return { ok: false, error: '正则表达式规则语法无效' }
    }
  }
  return { ok: true }
}

/**
 * 前后端共享的网络访问规则输入校验：
 * - 拒绝空 pattern、无效 action/urlAction；
 * - 强制要求 `localhost` / `127.0.0.1` / `[::1]` 携带显式端口号（1–65535）。
 */
export function validateNetworkAccessRuleInput(input: NetworkAccessRuleInput): PermissionRuleValidationResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: '网络访问规则格式无效' }
  }
  if (typeof input.action !== 'string' || !(permissionActions as readonly string[]).includes(input.action)) {
    return { ok: false, error: '权限动作无效' }
  }
  if (typeof input.urlAction !== 'string' || !VALID_URL_ACTIONS.has(input.urlAction)) {
    return { ok: false, error: '网络动作类型无效' }
  }
  if (typeof input.pattern !== 'string' || input.pattern.trim().length === 0) {
    return { ok: false, error: '域名或 URL 规则不能为空' }
  }
  const trimmed = input.pattern.trim().toLowerCase()
  const withoutScheme = trimmed.replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
  const authority = withoutScheme.split(/[/?#]/, 1)[0] ?? ''
  const hostPort = authority.includes('@') ? authority.slice(authority.lastIndexOf('@') + 1) : authority
  const isLoopback = /^(?:(?:\*\.)?localhost|127\.0\.0\.1|\[::1\]|::1)(?:$|:)/i.test(hostPort)
  if (isLoopback) {
    const portMatch = hostPort.startsWith('[')
      ? hostPort.match(/^\[::1\]:(\d+)$/)
      : hostPort.match(/^(?:(?:\*\.)?localhost|127\.0\.0\.1):(\d+)$/i)
    const port = portMatch ? Number(portMatch[1]) : Number.NaN
    if (!portMatch || !Number.isInteger(port) || port < 1 || port > 65535) {
      return {
        ok: false,
        error: 'localhost / 本地回环地址必须指定端口号（如 http://localhost:3000/*）',
      }
    }
  }
  return { ok: true }
}

export type SessionPermissionState = {
  /** 未设置时继承项目/Host 默认档位。 */
  presetOverride?: PermissionPreset
  /** 经「2. 在此对话中始终允许」持久化的会话级规则，支持一键清除。 */
  sessionRules: PermissionRule[]
  revision: number
}

/** manage_service 的 list/logs 可读；start/stop 还须在执行入口检查工作区写入权限与 /plan 规划态。 */
export const builtinAgentToolRequirements: Readonly<Record<string, PermissionPreset>> = {
  read: 'review',
  bash: 'review',
  powershell: 'review',
  grep: 'review',
  find: 'review',
  ls: 'review',
  codemode: 'review',
  tool_search: 'review',
  read_tool_output: 'review',
  read_skill: 'review',
  read_model_guide: 'review',
  enable_browser: 'review',
  enable_swarm: 'review',
  browser_run: 'review',
  system_read: 'review',
  system_write: 'review',
  write: 'review',
  edit: 'review',
  image_gen: 'review',
  manage_service: 'review',
  // Host 按动作校验有效执行权限和独立工作副本的创建权限。
  swarm: 'review',
  post_message: 'review',
  read_board: 'review',
  swarm_wait: 'review',
  request_user_input: 'review',
  save_visualization: 'review',
  read_visualization: 'review',
  save_plan: 'review',
  update_plan: 'review',
  update_focus: 'review',
  get_goal: 'review',
  update_goal: 'review',
}

const legacyAgentNames = new Set([
  'spawn_agent',
  'followup_task',
  'send_message',
  'wait_agent',
  'finish_agent',
  'list_agents',
  'list_agent_models',
  'interrupt_agent',
])

export function isReservedAgentName(name: string) {
  return Object.hasOwn(builtinAgentToolRequirements, name) || legacyAgentNames.has(name)
}

export function isBuiltinAgentToolAllowed(name: string, preset: PermissionPreset): boolean {
  const required = Object.hasOwn(builtinAgentToolRequirements, name) ? builtinAgentToolRequirements[name] : undefined
  return required !== undefined && presetRank[preset] >= presetRank[required]
}

export function isPermissionRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export type SessionExecutionPolicy = {
  accessMode: PermissionPreset
  presetSource?: PermissionPresetSource
  /** 继承或目标档位因沙箱不可用自动降级时，记录降级前档位。 */
  downgradedFrom?: PermissionPreset
  taskMode: import('./plan').TaskMode
  accessRevision: number
}

export type PermissionEvent = {
  type: 'access_mode_changed'
  mode: PermissionPreset
  presetSource?: PermissionPresetSource
  downgradedFrom?: PermissionPreset
  taskMode?: import('./plan').TaskMode
  revision?: number
}
