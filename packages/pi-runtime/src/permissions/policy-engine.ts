import path from 'node:path'
import type {
  PermissionApprovalCandidateRule,
  PiPermissionApprovalRequest,
  ToolPermissionTrace,
} from '@pi-meme/contracts/permission-approval'
import {
  builtinAgentToolRequirements,
  isBuiltinAgentToolAllowed,
  isReservedAgentName,
  canLoadCodePlugins,
  canUseMcpTools,
  type NetworkAccessRule,
  type NetworkUrlAction,
  type PermissionAction,
  type PermissionPreset,
  type PermissionResourceKind,
  type PermissionRiskLevel,
  type PermissionRule,
} from '@pi-meme/contracts/permissions'
import { agentFilePath, assertPublicHostPath, resolvePotentialFile } from '../sdk/private-host-files'
import { parseShellCommand, type ParsedCommand } from './command-parser'
import { classifyFileRisk, classifyShellRisk, maxRiskLevel, type RiskFinding } from './risk-classifier'
import { buildCandidateAndScopes } from './rule-generator'

export type McpToolIdentity = {
  server: string
  toolName: string
  rawName: string
}

export type ToolOwnershipLookup = {
  getPluginOwner: (toolName: string) => string | undefined
  getMcpTool: (toolName: string) => McpToolIdentity | undefined
  isBuiltinTool: (toolName: string) => boolean
}

export type PolicyRuleSet = {
  globalRules: readonly PermissionRule[]
  sessionRules: readonly PermissionRule[]
  networkRules: readonly NetworkAccessRule[]
}

export type PolicyCallInput = {
  toolCallId: string
  toolName: string
  input: Record<string, unknown>
  cwd: string
  temporary?: string
  dataRoot?: string
  mode: PermissionPreset
  sandboxActive: boolean
  turnSensitiveTainted: boolean
  rules: PolicyRuleSet
  ownership: ToolOwnershipLookup
  requiresUnsandboxed?: boolean
}

export type PolicyDecision = {
  decision: PermissionAction
  outcome: ToolPermissionTrace['outcome']
  reason: string
  resourceKind: PermissionResourceKind
  riskLevel: PermissionRiskLevel
  ruleId?: string
  hardDeny?: boolean
  sandboxed: boolean
  unsandboxedBypass?: boolean
  requiresUnsandboxed?: boolean
  sensitiveTainted?: boolean
  isSensitiveRead?: boolean
  extraReadPaths?: string[]
  extraWritePaths?: string[]
  title: string
  targetPreview: string
  candidateRule?: PermissionApprovalCandidateRule
  allowedScopes: PiPermissionApprovalRequest['allowedScopes']
  parsedCommand?: ParsedCommand
}

const FILE_READ_TOOLS = new Set(['read', 'grep', 'find', 'ls'])
const FILE_WRITE_TOOLS = new Set(['write', 'edit'])
const SHELL_TOOLS = new Set(['bash', 'powershell'])
const SYSTEM_TOOLS = new Set(['system_read', 'system_write', 'manage_service', 'swarm'])

function normalizeMatchText(value: string): string {
  return value.replaceAll('\\', '/').trim()
}

function globToRegExp(glob: string): RegExp {
  let pattern = '^'
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob[i]!
    const next = glob[i + 1]
    if (ch === '*' && next === '*') {
      if (glob[i + 2] === '/') {
        pattern += '(?:.*/)?'
        i += 2
      } else {
        pattern += '.*'
        i += 1
      }
    } else if (ch === '*') {
      pattern += '[^/]*'
    } else if (ch === '?') {
      pattern += '[^/]'
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      pattern += `\\${ch}`
    } else {
      pattern += ch
    }
  }
  pattern += '$'
  return new RegExp(pattern, process.platform === 'win32' ? 'i' : '')
}

function matchesRuleTarget(
  kind: PermissionRule['kind'],
  matchMode: PermissionRule['matchMode'],
  ruleTarget: string,
  actualTarget: string,
): boolean {
  const normRule = kind === 'command' || kind === 'unsandboxed' ? ruleTarget.trim() : normalizeMatchText(ruleTarget)
  const normActual =
    kind === 'command' || kind === 'unsandboxed' ? actualTarget.trim() : normalizeMatchText(actualTarget)
  if (!normRule) return false

  if (matchMode === 'exact') {
    if (kind === 'mcp' || kind === 'plugin') {
      if (normRule.endsWith(':*')) {
        const prefix = normRule.slice(0, -1)
        return normActual.startsWith(prefix)
      }
    }
    return normActual === normRule
  }
  if (matchMode === 'prefix') {
    if (kind === 'command') {
      return normActual === normRule || normActual.startsWith(`${normRule} `)
    }
    return normActual.startsWith(normRule)
  }
  if (matchMode === 'glob') {
    return globToRegExp(normRule).test(normActual)
  }
  if (matchMode === 'regex') {
    try {
      return new RegExp(normRule).test(normActual)
    } catch {
      return false
    }
  }
  return false
}

function findMatchingRule(
  rules: readonly PermissionRule[],
  action: PermissionAction,
  kind: Exclude<PermissionResourceKind, 'url'>,
  target: string,
  cwd?: string,
): PermissionRule | undefined {
  const candidates = [target]
  if ((kind === 'read_file' || kind === 'write_file') && cwd && path.isAbsolute(target)) {
    const rel = path.relative(path.resolve(cwd), target)
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) candidates.push(rel.replaceAll('\\', '/'))
  }
  for (const rule of rules) {
    if (rule.action !== action) continue
    // Implicit rule derivations:
    // - Allow write_file(P) => Allow read_file(P)
    // - Deny read_file(P) => Deny write_file(P)
    const direct = rule.kind === kind
    const implicitAllowRead = action === 'allow' && kind === 'read_file' && rule.kind === 'write_file'
    const implicitDenyWrite = action === 'deny' && kind === 'write_file' && rule.kind === 'read_file'
    if (!direct && !implicitAllowRead && !implicitDenyWrite) continue
    if (candidates.some((candidate) => matchesRuleTarget(rule.kind, rule.matchMode, rule.target, candidate))) {
      return rule
    }
  }
  return undefined
}

function matchesNetworkRule(rule: NetworkAccessRule, urlAction: NetworkUrlAction, target: string): boolean {
  const direct = rule.urlAction === urlAction
  // Implicit derivation: Deny read_url(D) => Deny execute_url(D)
  const implicitDenyExec = rule.action === 'deny' && urlAction === 'execute_url' && rule.urlAction === 'read_url'
  if (!direct && !implicitDenyExec) return false
  const pattern = rule.pattern.trim().toLowerCase()
  const value = target.trim().toLowerCase()
  if (!pattern || !value) return false
  if (pattern.includes('*')) return globToRegExp(pattern).test(value)
  try {
    const parsed = new URL(value.includes('://') ? value : `https://${value}`)
    const host = parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname
    if (pattern.includes('://')) return value.startsWith(pattern)
    if (pattern.includes(':')) return host === pattern || parsed.host === pattern
    return parsed.hostname === pattern || parsed.hostname.endsWith(`.${pattern}`)
  } catch {
    return value.startsWith(pattern)
  }
}

function evaluateExplicitRules(
  allRules: readonly PermissionRule[],
  kind: Exclude<PermissionResourceKind, 'url'>,
  target: string,
  cwd?: string,
  degradedCommand = false,
): PermissionRule | undefined {
  const deny = findMatchingRule(allRules, 'deny', kind, target, cwd)
  if (deny) return deny
  const ask = findMatchingRule(allRules, 'ask', kind, target, cwd)
  if (ask) return ask
  const allow = findMatchingRule(allRules, 'allow', kind, target, cwd)
  if (allow) {
    // Degraded commands must NEVER match a prefix allow rule (exact match only!)
    if (kind === 'command' && degradedCommand && allow.matchMode === 'prefix') return undefined
    return allow
  }
  return undefined
}

function resolveFileTarget(rawPath: string, cwd: string): string {
  return agentFilePath(rawPath || '.', cwd)
}

function isBrowserUploadCall(toolName: string, input: Record<string, unknown>): boolean {
  if (toolName !== 'browser_run') return false
  const action = typeof input.action === 'string' ? input.action : ''
  return action === 'upload' || action === 'set_input_files'
}

function extractUrlTarget(input: Record<string, unknown>): string | undefined {
  for (const key of ['url', 'origin', 'href']) {
    if (typeof input[key] === 'string' && input[key]!.trim()) return input[key]!.trim()
  }
  return undefined
}

function toolDisplayTitle(resourceKind: PermissionResourceKind, toolName: string): string {
  switch (resourceKind) {
    case 'command':
      return '运行终端命令'
    case 'unsandboxed':
      return '在沙箱外运行命令'
    case 'read_file':
      return '读取文件'
    case 'write_file':
      return '修改文件'
    case 'mcp':
      return `调用 MCP 工具`
    case 'plugin':
      return `调用插件工具`
    case 'browser':
      return '操作浏览器'
    case 'url':
      return '访问网络地址'
    case 'system_tool':
      return `调用系统工具 ${toolName}`
  }
}

export async function evaluatePermissionPolicy(call: PolicyCallInput): Promise<PolicyDecision> {
  const { toolName, input, cwd, temporary, dataRoot, mode, sandboxActive, turnSensitiveTainted, rules, ownership } =
    call
  const allRules = [...rules.globalRules, ...rules.sessionRules]
  const deniedScopes: PiPermissionApprovalRequest['allowedScopes'] = {
    session: false,
    sessionDisabledReason: '硬性安全策略拒绝',
    global: false,
    globalDisabledReason: '硬性安全策略拒绝',
  }

  // Determine authoritative resource kind
  const mcpMeta = ownership.getMcpTool(toolName)
  const pluginOwner = ownership.getPluginOwner(toolName)
  let resourceKind: PermissionResourceKind = 'system_tool'
  let resourceTarget = toolName

  if (SHELL_TOOLS.has(toolName)) {
    resourceKind = call.requiresUnsandboxed ? 'unsandboxed' : 'command'
    resourceTarget = typeof input.command === 'string' ? input.command.trim() : ''
  } else if (FILE_READ_TOOLS.has(toolName)) {
    resourceKind = 'read_file'
    const rawPath = typeof input.path === 'string' ? input.path : '.'
    resourceTarget = resolveFileTarget(rawPath, cwd)
  } else if (FILE_WRITE_TOOLS.has(toolName)) {
    resourceKind = 'write_file'
    const rawPath = typeof input.path === 'string' ? input.path : ''
    resourceTarget = resolveFileTarget(rawPath, cwd)
  } else if (toolName === 'browser_run') {
    resourceKind = 'browser'
    const action = typeof input.action === 'string' ? input.action : 'run'
    const origin = extractUrlTarget(input)
    resourceTarget = origin ? `${action}:${origin}` : action
  } else if (mcpMeta) {
    resourceKind = 'mcp'
    resourceTarget = `${mcpMeta.server}:${mcpMeta.rawName}`
  } else if (pluginOwner) {
    resourceKind = 'plugin'
    resourceTarget = `${pluginOwner}:${toolName}`
  } else if (SYSTEM_TOOLS.has(toolName)) {
    resourceKind = 'system_tool'
    const op =
      typeof input.action === 'string'
        ? input.action
        : typeof input.operation === 'string'
          ? input.operation
          : undefined
    resourceTarget = op ? `${toolName}:${op}` : toolName
  } else if (!ownership.isBuiltinTool(toolName) && !isReservedAgentName(toolName)) {
    // Unknown non-builtin tool falls back conservatively to mcp only if MCP tools are permitted
    resourceKind = 'mcp'
    resourceTarget = toolName
  }

  // Layer 2: Preset tool-loading gates
  const toolAllowedByPreset = (() => {
    if (process.platform === 'win32' && toolName === 'bash') return false
    if (Object.hasOwn(builtinAgentToolRequirements, toolName)) return isBuiltinAgentToolAllowed(toolName, mode)
    if (isReservedAgentName(toolName)) return false
    if (pluginOwner) return canLoadCodePlugins(mode)
    return canUseMcpTools(mode)
  })()

  if (!toolAllowedByPreset) {
    return {
      decision: 'deny',
      outcome: 'denied-policy',
      reason: `当前权限档位（${mode}）不允许执行工具：${toolName}`,
      resourceKind,
      riskLevel: 'medium',
      hardDeny: true,
      sandboxed: sandboxActive,
      title: toolDisplayTitle(resourceKind, toolName),
      targetPreview: resourceTarget,
      allowedScopes: deniedScopes,
    }
  }

  // Layer 2: read-only manage_service write guard
  if (mode === 'read-only' && toolName === 'manage_service' && input.action !== 'list' && input.action !== 'logs') {
    return {
      decision: 'deny',
      outcome: 'denied-policy',
      reason: '仅只读权限不允许启动或停止服务',
      resourceKind,
      riskLevel: 'medium',
      hardDeny: true,
      sandboxed: sandboxActive,
      title: toolDisplayTitle(resourceKind, toolName),
      targetPreview: resourceTarget,
      allowedScopes: deniedScopes,
    }
  }

  // Layer 2: Strong-guarantee private host files & permission storage protection
  if (dataRoot && (FILE_READ_TOOLS.has(toolName) || FILE_WRITE_TOOLS.has(toolName))) {
    try {
      const recursive = toolName === 'grep'
      assertPublicHostPath(dataRoot, resourceTarget, recursive)
      const resolved = await resolvePotentialFile(resourceTarget)
      assertPublicHostPath(dataRoot, resolved, recursive)
      resourceTarget = resolved
    } catch (error) {
      return {
        decision: 'deny',
        outcome: 'denied-policy',
        reason: error instanceof Error ? error.message : '应用私有配置和凭据不能通过文件工具访问',
        resourceKind,
        riskLevel: 'critical',
        hardDeny: true,
        sandboxed: sandboxActive,
        title: toolDisplayTitle(resourceKind, toolName),
        targetPreview: resourceTarget,
        allowedScopes: deniedScopes,
      }
    }
  }

  // Handle shell commands (bash / powershell)
  if (SHELL_TOOLS.has(toolName)) {
    const command = typeof input.command === 'string' ? input.command : ''
    const parsed = parseShellCommand(command, {
      cwd,
      platform: toolName === 'powershell' ? 'win32' : process.platform,
    })
    const findings = classifyShellRisk(parsed, { cwd, turnSensitiveTainted })
    const catastrophic = findings.find((f) => f.hardDeny)
    const isSensitiveRead = findings.some((f) => f.taintsTurn)
    const riskLevel = findings.reduce<PermissionRiskLevel>((acc, f) => maxRiskLevel(acc, f.riskLevel), 'low')
    const sensitiveTainted = findings.some((f) => f.sensitiveTainted)

    // Layer 2 catastrophic command block (hard guarantee in restricted modes, best-effort static guard in turbo)
    if (catastrophic) {
      const suffix = mode === 'turbo' ? '（极速档静态护栏，best-effort，不防对抗性绕过）' : ''
      return {
        decision: 'deny',
        outcome: 'denied-policy',
        reason: `${catastrophic.reason}${suffix}`,
        resourceKind,
        riskLevel: 'critical',
        hardDeny: true,
        sandboxed: sandboxActive,
        title: toolDisplayTitle(resourceKind, toolName),
        targetPreview: command,
        allowedScopes: deniedScopes,
        parsedCommand: parsed,
      }
    }

    // Best-effort private host path guard in turbo shell
    if (mode === 'turbo' && dataRoot) {
      const lower = command.replaceAll('\\', '/').normalize('NFC').toLowerCase()
      for (const file of ['permission-rules.json', 'session-permissions.json', 'permission-audit.jsonl']) {
        if (lower.includes(file)) {
          return {
            decision: 'deny',
            outcome: 'denied-policy',
            reason: `检测到命令直接访问宿主权限存储（${file}），已由极速档静态护栏拦截（best-effort，不防对抗性脚本绕过）`,
            resourceKind,
            riskLevel: 'critical',
            hardDeny: true,
            sandboxed: false,
            title: toolDisplayTitle(resourceKind, toolName),
            targetPreview: command,
            allowedScopes: deniedScopes,
            parsedCommand: parsed,
          }
        }
      }
    }

    const degraded = parsed.unparsed || parsed.degradations.size > 0
    const checkUnsandboxedRules = Boolean(call.requiresUnsandboxed || (!sandboxActive && mode === 'review'))
    const ruleKindsToCheck: Array<'command' | 'unsandboxed'> = call.requiresUnsandboxed
      ? ['unsandboxed', 'command']
      : checkUnsandboxedRules
        ? ['command', 'unsandboxed']
        : ['command']
    // Evaluate Deny / Ask across BOTH the whole command AND every parsed segment (strictest wins).
    const segmentTargets = parsed.segments.map((seg) => seg.raw.trim()).filter(Boolean)
    const segmentExecTargets = parsed.segments.map((seg) => seg.tokens.join(' ').trim()).filter(Boolean)
    const allMatchTargets = [...new Set([resourceTarget, ...segmentTargets, ...segmentExecTargets])]

    let matchedRule: PermissionRule | undefined
    for (const kindToCheck of ruleKindsToCheck) {
      for (const candidate of allMatchTargets) {
        const denyRule = findMatchingRule(allRules, 'deny', kindToCheck, candidate, cwd)
        if (denyRule) {
          matchedRule = denyRule
          break
        }
      }
      if (matchedRule) break
    }
    if (!matchedRule) {
      for (const kindToCheck of ruleKindsToCheck) {
        for (const candidate of allMatchTargets) {
          const askRule = findMatchingRule(allRules, 'ask', kindToCheck, candidate, cwd)
          if (askRule) {
            matchedRule = askRule
            break
          }
        }
        if (matchedRule) break
      }
    }
    if (!matchedRule) {
      if (call.requiresUnsandboxed) {
        matchedRule = evaluateExplicitRules(allRules, 'unsandboxed', resourceTarget, cwd, degraded)
      } else {
        matchedRule = evaluateExplicitRules(allRules, 'command', resourceTarget, cwd, degraded)
        if (!matchedRule && checkUnsandboxedRules) {
          matchedRule = evaluateExplicitRules(allRules, 'unsandboxed', resourceTarget, cwd, degraded)
        }
      }
    }

    if (matchedRule?.action === 'deny') {
      return {
        decision: 'deny',
        outcome: 'denied-policy',
        reason: `命中显式拒绝规则：${matchedRule.target}`,
        resourceKind,
        riskLevel,
        ruleId: matchedRule.id,
        sandboxed: sandboxActive,
        title: toolDisplayTitle(resourceKind, toolName),
        targetPreview: command,
        allowedScopes: deniedScopes,
        parsedCommand: parsed,
      }
    }

    const { candidateRule, allowedScopes } = buildCandidateAndScopes({
      resourceKind,
      target: resourceTarget,
      parsedCommand: parsed,
      findings,
      riskLevel,
      requiresUnsandboxed: call.requiresUnsandboxed,
    })

    if (matchedRule?.action === 'ask') {
      return {
        decision: 'ask',
        outcome: 'approved-once',
        reason: matchedRule.note ?? `命中显式询问规则：${matchedRule.target}`,
        resourceKind,
        riskLevel,
        ruleId: matchedRule.id,
        sandboxed: sandboxActive,
        requiresUnsandboxed: call.requiresUnsandboxed,
        unsandboxedBypass: call.requiresUnsandboxed,
        sensitiveTainted,
        isSensitiveRead,
        title: toolDisplayTitle(resourceKind, toolName),
        targetPreview: command,
        candidateRule,
        allowedScopes,
        parsedCommand: parsed,
      }
    }

    if (matchedRule?.action === 'allow') {
      // Even with an explicit allow rule, turn-scoped sensitive taint still forces confirmation on outbound!
      if (sensitiveTainted) {
        return {
          decision: 'ask',
          outcome: 'approved-once',
          reason: findings.find((f) => f.sensitiveTainted)?.reason ?? '本轮已读取敏感信息，外发需人工确认',
          resourceKind,
          riskLevel: 'high',
          sandboxed: sandboxActive,
          sensitiveTainted: true,
          isSensitiveRead,
          title: toolDisplayTitle(resourceKind, toolName),
          targetPreview: command,
          candidateRule,
          allowedScopes,
          parsedCommand: parsed,
        }
      }
      const useHost = Boolean(call.requiresUnsandboxed || mode === 'turbo' || !sandboxActive)
      return {
        decision: 'allow',
        outcome: 'allowed-rule',
        reason: `命中显式允许规则：${matchedRule.target}`,
        resourceKind,
        riskLevel,
        ruleId: matchedRule.id,
        sandboxed: !useHost,
        unsandboxedBypass: Boolean(call.requiresUnsandboxed),
        isSensitiveRead,
        title: toolDisplayTitle(resourceKind, toolName),
        targetPreview: command,
        parsedCommand: parsed,
        allowedScopes,
      }
    }

    // Turbo preset allows ordinary shell commands after Layer 2 and explicit Deny/Ask
    if (mode === 'turbo') {
      return {
        decision: 'allow',
        outcome: 'allowed-preset',
        reason: '极速档默认放行',
        resourceKind,
        riskLevel,
        sandboxed: false,
        isSensitiveRead,
        title: toolDisplayTitle(resourceKind, toolName),
        targetPreview: command,
        parsedCommand: parsed,
        allowedScopes,
      }
    }

    // Explicit unsandboxed request without an explicit Allow unsandboxed(...) rule must ALWAYS ask.
    if (call.requiresUnsandboxed) {
      return {
        decision: 'ask',
        outcome: 'approved-once',
        reason: '请求在沙箱外执行，可直接访问宿主机文件与网络',
        resourceKind: 'unsandboxed',
        riskLevel: maxRiskLevel(riskLevel, 'high'),
        sandboxed: false,
        requiresUnsandboxed: true,
        unsandboxedBypass: true,
        sensitiveTainted,
        isSensitiveRead,
        title: toolDisplayTitle('unsandboxed', toolName),
        targetPreview: command,
        candidateRule,
        allowedScopes,
        parsedCommand: parsed,
      }
    }

    // Risk classifier escalation in read-only / review
    const significantFinding = findings.find(
      (f) =>
        f.category === 'destructive_command' ||
        f.category === 'sensitive_config_write' ||
        f.category === 'workspace_escape_write' ||
        f.category === 'sensitive_read' ||
        f.category === 'sensitive_tainted_egress' ||
        f.category === 'outbound_channel' ||
        f.category === 'unparsed_shell' ||
        f.category === 'degraded_shell',
    )
    if (significantFinding) {
      return {
        decision: 'ask',
        outcome: 'approved-once',
        reason: significantFinding.reason,
        resourceKind,
        riskLevel,
        sandboxed: sandboxActive,
        requiresUnsandboxed: call.requiresUnsandboxed,
        unsandboxedBypass: call.requiresUnsandboxed,
        sensitiveTainted,
        isSensitiveRead,
        title: toolDisplayTitle(resourceKind, toolName),
        targetPreview: command,
        candidateRule,
        allowedScopes,
        parsedCommand: parsed,
      }
    }

    // Sandbox unavailable fallback in review preset: force Ask with unsandboxed exact rule (option 3 disabled).
    if (!sandboxActive && mode === 'review') {
      const unsandboxedResult = buildCandidateAndScopes({
        resourceKind: 'unsandboxed',
        target: resourceTarget,
        parsedCommand: parsed,
        findings,
        riskLevel: maxRiskLevel(riskLevel, 'medium'),
        requiresUnsandboxed: true,
      })
      return {
        decision: 'ask',
        outcome: 'approved-once',
        reason: '当前 OS 沙箱不可用，未加白终端命令需逐条确认（将在宿主机无沙箱运行）',
        resourceKind: 'unsandboxed',
        riskLevel: maxRiskLevel(riskLevel, 'medium'),
        sandboxed: false,
        requiresUnsandboxed: true,
        unsandboxedBypass: true,
        isSensitiveRead,
        title: toolDisplayTitle('unsandboxed', toolName),
        targetPreview: command,
        candidateRule: unsandboxedResult.candidateRule,
        allowedScopes: unsandboxedResult.allowedScopes,
        parsedCommand: parsed,
      }
    }

    return {
      decision: 'allow',
      outcome: 'allowed-preset',
      reason: sandboxActive ? '沙箱内安全命令放行' : '档位默认放行',
      resourceKind,
      riskLevel,
      sandboxed: sandboxActive,
      isSensitiveRead,
      title: toolDisplayTitle(resourceKind, toolName),
      targetPreview: command,
      parsedCommand: parsed,
      allowedScopes,
    }
  }

  // Handle file read / write tools
  if (FILE_READ_TOOLS.has(toolName) || FILE_WRITE_TOOLS.has(toolName)) {
    const fileAction = FILE_WRITE_TOOLS.has(toolName) ? 'write' : 'read'
    const kind = fileAction === 'write' ? 'write_file' : 'read_file'
    const findings = classifyFileRisk(fileAction, resourceTarget, { cwd, temporary })
    const isSensitiveRead = findings.some((f) => f.taintsTurn)
    const riskLevel = findings.reduce<PermissionRiskLevel>((acc, f) => maxRiskLevel(acc, f.riskLevel), 'low')
    const matchedRule = evaluateExplicitRules(allRules, kind, resourceTarget, cwd)

    if (matchedRule?.action === 'deny') {
      return {
        decision: 'deny',
        outcome: 'denied-policy',
        reason: `命中显式拒绝规则：${matchedRule.target}`,
        resourceKind: kind,
        riskLevel,
        ruleId: matchedRule.id,
        sandboxed: sandboxActive,
        title: toolDisplayTitle(kind, toolName),
        targetPreview: resourceTarget,
        allowedScopes: deniedScopes,
      }
    }

    const { candidateRule, allowedScopes } = buildCandidateAndScopes({
      resourceKind: kind,
      target: resourceTarget,
      findings,
      riskLevel,
    })

    if (matchedRule?.action === 'ask') {
      return {
        decision: 'ask',
        outcome: 'approved-once',
        reason: matchedRule.note ?? `命中显式询问规则：${matchedRule.target}`,
        resourceKind: kind,
        riskLevel,
        ruleId: matchedRule.id,
        sandboxed: sandboxActive,
        isSensitiveRead,
        extraReadPaths: fileAction === 'read' ? [resourceTarget] : undefined,
        extraWritePaths: fileAction === 'write' ? [resourceTarget] : undefined,
        title: toolDisplayTitle(kind, toolName),
        targetPreview: resourceTarget,
        candidateRule,
        allowedScopes,
      }
    }

    if (matchedRule?.action === 'allow') {
      return {
        decision: 'allow',
        outcome: 'allowed-rule',
        reason: `命中显式允许规则：${matchedRule.target}`,
        resourceKind: kind,
        riskLevel,
        ruleId: matchedRule.id,
        sandboxed: sandboxActive,
        isSensitiveRead,
        extraReadPaths: fileAction === 'read' ? [resourceTarget] : undefined,
        extraWritePaths: fileAction === 'write' ? [resourceTarget] : undefined,
        title: toolDisplayTitle(kind, toolName),
        targetPreview: resourceTarget,
        allowedScopes,
      }
    }

    if (mode === 'turbo') {
      return {
        decision: 'allow',
        outcome: 'allowed-preset',
        reason: '极速档默认放行',
        resourceKind: kind,
        riskLevel,
        sandboxed: false,
        isSensitiveRead,
        title: toolDisplayTitle(kind, toolName),
        targetPreview: resourceTarget,
        allowedScopes,
      }
    }

    if (findings.length > 0) {
      return {
        decision: 'ask',
        outcome: 'approved-once',
        reason: findings[0]!.reason,
        resourceKind: kind,
        riskLevel,
        sandboxed: sandboxActive,
        isSensitiveRead,
        extraReadPaths: fileAction === 'read' ? [resourceTarget] : undefined,
        extraWritePaths: fileAction === 'write' ? [resourceTarget] : undefined,
        title: toolDisplayTitle(kind, toolName),
        targetPreview: resourceTarget,
        candidateRule,
        allowedScopes,
      }
    }

    return {
      decision: 'allow',
      outcome: 'allowed-preset',
      reason: '工作区内文件访问放行',
      resourceKind: kind,
      riskLevel,
      sandboxed: sandboxActive,
      isSensitiveRead,
      title: toolDisplayTitle(kind, toolName),
      targetPreview: resourceTarget,
      allowedScopes,
    }
  }

  // Handle browser_run (including network rules & forced single-confirm upload)
  if (resourceKind === 'browser') {
    const upload = isBrowserUploadCall(toolName, input)
    if (upload) {
      const { allowedScopes } = buildCandidateAndScopes({
        resourceKind: 'browser',
        target: resourceTarget,
        findings: [{ category: 'browser_upload', riskLevel: 'high', reason: '浏览器文件上传需单次确认' }],
        riskLevel: 'high',
        isBrowserUpload: true,
      })
      return {
        decision: 'ask',
        outcome: 'approved-once',
        reason: '浏览器文件上传在全部权限档位均需单次确认',
        resourceKind: 'browser',
        riskLevel: 'high',
        sandboxed: false,
        title: '确认上传文件到浏览器',
        targetPreview: resourceTarget,
        allowedScopes,
      }
    }

    const urlTarget = extractUrlTarget(input)
    if (urlTarget) {
      const urlAction: NetworkUrlAction =
        input.action === 'navigate' || input.action === 'read' ? 'read_url' : 'execute_url'
      const denyNet = rules.networkRules.find((r) => r.action === 'deny' && matchesNetworkRule(r, urlAction, urlTarget))
      if (denyNet) {
        return {
          decision: 'deny',
          outcome: 'denied-policy',
          reason: `命中网络拒绝规则：${denyNet.pattern}`,
          resourceKind: 'url',
          riskLevel: 'medium',
          ruleId: denyNet.id,
          sandboxed: false,
          title: '访问网络地址',
          targetPreview: urlTarget,
          allowedScopes: deniedScopes,
        }
      }
      const askNet = rules.networkRules.find((r) => r.action === 'ask' && matchesNetworkRule(r, urlAction, urlTarget))
      if (askNet) {
        return {
          decision: 'ask',
          outcome: 'approved-once',
          reason: `命中网络询问规则：${askNet.pattern}`,
          resourceKind: 'url',
          riskLevel: 'medium',
          ruleId: askNet.id,
          sandboxed: false,
          title: '访问网络地址',
          targetPreview: urlTarget,
          allowedScopes: {
            session: true,
            global: false,
            globalDisabledReason: '请在设置 → 网络访问规则中配置 URL 规则',
          },
        }
      }
      const allowNet = rules.networkRules.find(
        (r) => r.action === 'allow' && matchesNetworkRule(r, urlAction, urlTarget),
      )
      if (allowNet) {
        return {
          decision: 'allow',
          outcome: 'allowed-rule',
          reason: `命中网络允许规则：${allowNet.pattern}`,
          resourceKind: 'url',
          riskLevel: 'low',
          ruleId: allowNet.id,
          sandboxed: false,
          title: '访问网络地址',
          targetPreview: urlTarget,
          allowedScopes: { session: true, global: true },
        }
      }
    }
  }

  // Generic explicit rules for mcp / plugin / browser / system_tool
  const ruleKind = resourceKind as Exclude<PermissionResourceKind, 'url'>
  const matched = evaluateExplicitRules(allRules, ruleKind, resourceTarget, cwd)
  if (matched?.action === 'deny') {
    return {
      decision: 'deny',
      outcome: 'denied-policy',
      reason: `命中显式拒绝规则：${matched.target}`,
      resourceKind,
      riskLevel: 'medium',
      ruleId: matched.id,
      sandboxed: sandboxActive,
      title: toolDisplayTitle(resourceKind, toolName),
      targetPreview: resourceTarget,
      allowedScopes: deniedScopes,
    }
  }

  const findings: RiskFinding[] =
    turnSensitiveTainted && (resourceKind === 'mcp' || resourceKind === 'browser')
      ? [
          {
            category: 'sensitive_tainted_egress',
            riskLevel: 'high',
            reason: '本轮已读取敏感信息，外部工具调用需确认',
            sensitiveTainted: true,
          },
        ]
      : []
  const riskLevel: PermissionRiskLevel = findings.length ? 'high' : resourceKind === 'mcp' ? 'medium' : 'low'
  const sensitiveTainted = findings.some((f) => f.sensitiveTainted)
  const { candidateRule, allowedScopes } = buildCandidateAndScopes({
    resourceKind,
    target: resourceTarget,
    findings,
    riskLevel,
  })

  if (matched?.action === 'ask') {
    return {
      decision: 'ask',
      outcome: 'approved-once',
      reason: matched.note ?? `命中显式询问规则：${matched.target}`,
      resourceKind,
      riskLevel,
      ruleId: matched.id,
      sandboxed: sandboxActive,
      sensitiveTainted,
      title: toolDisplayTitle(resourceKind, toolName),
      targetPreview: resourceTarget,
      candidateRule,
      allowedScopes,
    }
  }

  if (matched?.action === 'allow' && !sensitiveTainted) {
    return {
      decision: 'allow',
      outcome: 'allowed-rule',
      reason: `命中显式允许规则：${matched.target}`,
      resourceKind,
      riskLevel,
      ruleId: matched.id,
      sandboxed: sandboxActive,
      title: toolDisplayTitle(resourceKind, toolName),
      targetPreview: resourceTarget,
      allowedScopes,
    }
  }

  // Review preset defaults MCP calls to Ask
  if (mode === 'review' && resourceKind === 'mcp') {
    return {
      decision: 'ask',
      outcome: 'approved-once',
      reason: sensitiveTainted ? '本轮已读取敏感信息，调用 MCP 工具需人工确认' : '请求审查档默认确认 MCP 工具调用',
      resourceKind,
      riskLevel,
      sandboxed: sandboxActive,
      sensitiveTainted,
      title: mcpMeta ? `调用 MCP：${mcpMeta.server}` : '调用 MCP 工具',
      targetPreview: resourceTarget,
      candidateRule,
      allowedScopes,
    }
  }

  if (sensitiveTainted) {
    return {
      decision: 'ask',
      outcome: 'approved-once',
      reason: '本轮已读取敏感信息，外部工具调用需人工确认',
      resourceKind,
      riskLevel: 'high',
      sandboxed: sandboxActive,
      sensitiveTainted: true,
      title: toolDisplayTitle(resourceKind, toolName),
      targetPreview: resourceTarget,
      candidateRule,
      allowedScopes,
    }
  }

  return {
    decision: 'allow',
    outcome: 'allowed-preset',
    reason: '档位默认放行',
    resourceKind,
    riskLevel,
    sandboxed: sandboxActive && !mcpMeta && !pluginOwner && resourceKind !== 'browser',
    title: toolDisplayTitle(resourceKind, toolName),
    targetPreview: resourceTarget,
    allowedScopes,
  }
}
