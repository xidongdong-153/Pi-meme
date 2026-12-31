import type { BashOperations, ExtensionAPI, InlineExtension } from '@earendil-works/pi-coding-agent'
import type {
  PiPermissionApprovalRequest,
  PiPermissionApprovalResponse,
  ToolPermissionTrace,
} from '@pi-meme/contracts/permission-approval'
import {
  builtinAgentToolRequirements,
  canLoadCodePlugins,
  canUseMcpTools,
  isBuiltinAgentToolAllowed,
  isReservedAgentName,
  type NetworkAccessRule,
  type PermissionPreset,
  type PermissionRiskLevel,
  type PermissionRule,
} from '@pi-meme/contracts/permissions'
import type { InteractionMode, TaskMode } from '@pi-meme/contracts/plan'
import { Type } from 'typebox'
import { ExecutionGrantMap, computeInputDigest, type ExecutionGrant } from '../permissions/execution-grant'
import {
  evaluatePermissionPolicy,
  type McpToolIdentity,
  type PolicyDecision,
  type ToolOwnershipLookup,
} from '../permissions/policy-engine'
import { materializePermissionRule } from '../permissions/rule-generator'
import type { AccessSandboxOperations as AccessSandbox } from '../sdk/access-sandbox'
import type { CapabilityOwnershipTracker } from '../sdk/capability-unit'
import { shellCommand } from '../sdk/command-shell'
import { serviceProcessEnvironment, spawnManagedProcess } from '../sdk/managed-process'
import type { PiSdk } from '../sdk/load'
import { createTurnChangesExtension } from './turn-changes'

export const skippedApprovalReason =
  '用户跳过了本次权限审批。请勿原地重复发起相同调用，请改用其他方案或直接向用户说明情况。'
export const unattendedApprovalReason =
  'UNATTENDED_APPROVAL_REQUIRED: 无人值守任务禁止挂起等待人工审批，请勿重试该需审批操作。'

export type PermissionAuditEvent = {
  toolCallId: string
  toolName: string
  resourceKind: PolicyDecision['resourceKind']
  targetSummary: string
  riskLevel: PermissionRiskLevel
  outcome: ToolPermissionTrace['outcome']
  sandboxed: boolean
  unsandboxedBypass?: boolean
  ruleId?: string
  reason?: string
}

export type PermissionGuardOptions = {
  sdk: PiSdk
  sandbox?: AccessSandbox
  temporary?: string
  dataRoot?: string
  capabilityOwnership?: CapabilityOwnershipTracker
  mcpTools?: ReadonlyMap<string, McpToolIdentity>
  cwd: string
  mode: PermissionPreset
  recordTurnChange?: (change: import('../turn-change-store').FileChangeRecord) => Promise<string>
  onTurnSaved?: (entryId: string, revision: string) => void
  getRules?: () => Promise<{
    globalRules: readonly PermissionRule[]
    sessionRules: readonly PermissionRule[]
    networkRules: readonly NetworkAccessRule[]
  }>
  addSessionRule?: (rule: PermissionRule) => Promise<void>
  addGlobalRule?: (rule: PermissionRule) => Promise<void>
  requestApproval?: (
    request: Omit<PiPermissionApprovalRequest, 'type' | 'id' | 'method' | 'timeout'>,
    options?: { signal?: AbortSignal },
  ) => Promise<PiPermissionApprovalResponse>
  getRunAbortSignal?: () => AbortSignal | undefined
  getInteractionMode?: () => InteractionMode
  getTaskMode?: () => TaskMode
  appendTrace?: (trace: ToolPermissionTrace) => void
  onTrace?: (trace: ToolPermissionTrace) => void
  onAudit?: (event: PermissionAuditEvent) => Promise<void> | void
}

async function runOnHost(
  command: string,
  directory: string,
  options: Parameters<BashOperations['exec']>[2],
): Promise<{ exitCode: number }> {
  if (options.signal?.aborted) throw new Error('aborted')
  const shell = await shellCommand(command)
  let timedOut = false
  const child = await spawnManagedProcess(shell.executable, shell.args, {
    cwd: directory,
    env: serviceProcessEnvironment(options.env),
    onData: options.onData,
  })
  const timer = options.timeout
    ? setTimeout(() => {
        timedOut = true
        child.kill()
      }, options.timeout * 1000)
    : undefined
  const onAbort = () => child.kill()
  options.signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const result = await child.completion
    if (options.signal?.aborted) throw new Error('aborted')
    if (timedOut) throw new Error(`timeout:${options.timeout}`)
    return { exitCode: result.exitCode ?? 1 }
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', onAbort)
  }
}

/**
 * 权限守卫扩展：
 * - 在全部 3 个档位（review / auto / turbo）均挂载，且注册在扩展链最末，防止后续钩子篡改 event.input；
 * - 统一执行 Layer 2 硬红线、Layer 3 规则与三类高危风险分类、同 Turn 敏感污点追踪；
 * - 内置会话级串行 approvalMutex（解决 codemode Promise.all 并发审批风暴，锁内重检 abort 与重跑 evaluate）；
 * - 使用 ExecutionGrantMap 绑定 toolCallId + inputDigest 一次性消费票据；
 * - 无论允许还是拒绝/跳过/超时，均立即写入 `pi-meme.permission-trace` 自定义条目并回调审计日志。
 */
export function createPermissionGuardExtension(options: PermissionGuardOptions): InlineExtension {
  const { sdk, sandbox, temporary, dataRoot, capabilityOwnership, mcpTools, cwd, mode } = options
  const grants = new ExecutionGrantMap()
  const ownership: ToolOwnershipLookup = {
    getPluginOwner: (name) => capabilityOwnership?.tools.get(name)?.ownerId,
    getMcpTool: (name) => mcpTools?.get(name),
    isBuiltinTool: (name) => Object.hasOwn(builtinAgentToolRequirements, name),
  }

  let approvalChain: Promise<void> = Promise.resolve()
  let turnSensitiveTainted = false
  const localSessionRules: PermissionRule[] = []
  const localGlobalRules: PermissionRule[] = []
  const pendingSensitiveReads = new Set<string>()
  const approvedDigests = new Map<string, string>()

  const withApprovalMutex = async <T>(fn: () => Promise<T>): Promise<T> => {
    const previous = approvalChain
    let release!: () => void
    approvalChain = new Promise<void>((resolve) => {
      release = resolve
    })
    await previous
    try {
      return await fn()
    } finally {
      release()
    }
  }

  const loadRules = async () => {
    const fetched = options.getRules
      ? await options.getRules()
      : { globalRules: [], sessionRules: [], networkRules: [] }
    return {
      globalRules: options.addGlobalRule ? fetched.globalRules : [...fetched.globalRules, ...localGlobalRules],
      sessionRules: options.addSessionRule ? fetched.sessionRules : [...fetched.sessionRules, ...localSessionRules],
      networkRules: fetched.networkRules,
    }
  }

  const isAllowedByPreset = (name: string) => {
    if (process.platform === 'win32' && name === 'bash') return false
    if (Object.hasOwn(builtinAgentToolRequirements, name)) return isBuiltinAgentToolAllowed(name, mode)
    if (isReservedAgentName(name)) return false
    if (capabilityOwnership?.tools.has(name)) return canLoadCodePlugins(mode)
    return canUseMcpTools(mode)
  }

  const emitTrace = (
    decision: PolicyDecision,
    toolCallId: string,
    toolName: string,
    outcome: ToolPermissionTrace['outcome'],
    reason?: string,
    sandboxedOverride?: boolean,
  ) => {
    const trace: ToolPermissionTrace = {
      toolCallId,
      outcome,
      sandboxed: sandboxedOverride ?? decision.sandboxed,
      ...(decision.unsandboxedBypass ? { unsandboxedBypass: true } : {}),
      riskLevel: decision.riskLevel,
      ...(decision.ruleId ? { ruleId: decision.ruleId } : {}),
      ...(reason ? { summary: reason } : {}),
    }
    try {
      options.appendTrace?.(trace)
    } catch {
      // 会话正在关闭或未持久化时仍推送实时 trace 与审计
    }
    options.onTrace?.(trace)
    if (options.onAudit) {
      void Promise.resolve(
        options.onAudit({
          toolCallId,
          toolName,
          resourceKind: decision.resourceKind,
          targetSummary: decision.targetPreview,
          riskLevel: decision.riskLevel,
          outcome,
          sandboxed: trace.sandboxed,
          unsandboxedBypass: trace.unsandboxedBypass,
          ruleId: trace.ruleId,
          reason,
        }),
      ).catch(() => {})
    }
  }

  const issueGrant = (
    toolCallId: string,
    input: unknown,
    decision: PolicyDecision,
    outcome: ToolPermissionTrace['outcome'],
  ) => {
    const useHost = !sandbox || decision.requiresUnsandboxed || mode === 'turbo' || !decision.sandboxed
    const grant: ExecutionGrant = {
      mode: useHost ? 'host' : 'sandboxed',
      ...(decision.extraReadPaths?.length ? { extraReadPaths: decision.extraReadPaths } : {}),
      ...(decision.extraWritePaths?.length ? { extraWritePaths: decision.extraWritePaths } : {}),
      inputDigest: computeInputDigest(input),
      ...(decision.unsandboxedBypass ? { unsandboxedBypass: true } : {}),
      riskLevel: decision.riskLevel,
      outcome: outcome === 'denied-policy' || outcome === 'denied-user' ? undefined : outcome,
    }
    grants.issue(toolCallId, grant)
    approvedDigests.set(toolCallId, grant.inputDigest)
  }

  const createShellOperations = (grant: ExecutionGrant | undefined): BashOperations => ({
    exec: async (command, directory, runOptions) => {
      if (!sandbox || grant?.mode === 'host') {
        return runOnHost(command, directory, runOptions)
      }
      const shell = await shellCommand(command)
      return sandbox.run(shell.executable, shell.args, {
        ...runOptions,
        cwd: directory,
        ...(grant?.extraReadPaths?.length || grant?.extraWritePaths?.length
          ? {
              grant: {
                extraReadPaths: grant.extraReadPaths,
                extraWritePaths: grant.extraWritePaths,
              },
            }
          : {}),
      })
    },
  })

  return {
    name: 'pi-meme-permission-guard',
    factory: (pi: ExtensionAPI) => {
      const baseShellTool =
        process.platform === 'win32' ? sdk.createPowerShellToolDefinition(cwd) : sdk.createBashToolDefinition(cwd)
      const shellToolParameters = Type.Object({
        toolSummary: Type.Optional(
          Type.String({
            description:
              '简短动宾或名词短语概括命令目的（如「检查 Git 状态」「查看临时目录」「查询会话日志」），不加句号、不重复「运行/执行」前缀。',
          }),
        ),
        command: Type.String({
          description: process.platform === 'win32' ? 'PowerShell command to execute' : 'Shell command to execute',
        }),
        timeout: Type.Optional(Type.Number({ description: 'Timeout in seconds (optional, no default timeout)' })),
      })
      pi.registerTool({
        ...baseShellTool,
        parameters: shellToolParameters,
        execute: async (id, params, signal, update, ctx) => {
          const grant = grants.consume(id, params)
          try {
            const operations = createShellOperations(grant)
            const tool =
              process.platform === 'win32'
                ? sdk.createPowerShellToolDefinition(cwd, { operations })
                : sdk.createBashToolDefinition(cwd, { operations })
            const execParams = {
              command: params.command,
              ...(params.timeout !== undefined ? { timeout: params.timeout } : {}),
            }
            return await tool.execute(id, execParams, signal, update, ctx)
          } finally {
            grants.discard(id)
            approvedDigests.delete(id)
          }
        },
      })
      createTurnChangesExtension(sdk, cwd, sandbox, options.onTurnSaved, options.recordTurnChange, grants).factory(pi)

      pi.on('session_start', () => {
        pi.setActiveTools(pi.getActiveTools().filter(isAllowedByPreset))
      })
      pi.on('turn_start', () => {
        turnSensitiveTainted = false
        pendingSensitiveReads.clear()
      })
      pi.on('before_agent_start', ({ systemPromptOptions }) => {
        const taskMode = options.getTaskMode?.() ?? 'default'
        const planNote =
          taskMode === 'plan'
            ? ' Plan mode (/plan) is active: file writes and service start/stop require explicit user confirmation.'
            : ''
        if (mode === 'turbo') {
          systemPromptOptions.sections.app_access = `Permission preset: 完全权限 (turbo, OS sandbox disabled). Ordinary commands, files, MCP, browser, and system tools proceed unless blocked by explicit Deny/Ask rules, private host storage guards, or mandatory single-confirm browser uploads. Static shell guards are best-effort, not a sandbox.${planNote}`
          return
        }
        const presetDesc =
          mode === 'auto'
            ? '自动 (auto): workspace/temp ops and safe reversible commands or non-overwriting / other-VCS edits proceed automatically; risky, destructive, sensitive, MCP, browser, and system_write actions ask.'
            : '请求审查 (review): workspace ops and safe sandboxed commands proceed; outside-workspace reads/writes, outbound or risky commands, MCP, browser, and system_write actions ask.'
        if (sandbox) {
          const sandboxDesc =
            process.platform === 'win32'
              ? 'Windows sandbox isolates local writes to the workspace and session temp dir and blocks host credentials.'
              : 'Host OS sandbox isolates local writes to the workspace and session temp dir and blocks host credentials.'
          systemPromptOptions.sections.app_access = `Permission preset: ${presetDesc} ${sandboxDesc} Outbound network commands are currently governed by policy-layer classification and approval rules rather than OS-level network blocking.${planNote}`
        } else {
          systemPromptOptions.sections.app_access = `Permission preset: ${presetDesc} OS sandbox is unavailable on this host (degraded confirmation mode): only workspace file access auto-allows, and every non-allowlisted terminal command requires per-command confirmation.${planNote}`
        }
      })

      pi.on('tool_call', async (event, context) => {
        const input = (event.input && typeof event.input === 'object' ? event.input : {}) as Record<string, unknown>
        const rules = await loadRules()
        const taskMode = options.getTaskMode?.() ?? 'default'
        const decision = await evaluatePermissionPolicy({
          toolCallId: event.toolCallId,
          toolName: event.toolName,
          input,
          cwd: context.cwd,
          temporary,
          dataRoot,
          mode,
          taskMode,
          sandboxActive: Boolean(sandbox),
          turnSensitiveTainted,
          rules,
          ownership,
        })

        if (decision.decision === 'deny') {
          emitTrace(decision, event.toolCallId, event.toolName, 'denied-policy', decision.reason)
          return { block: true, reason: decision.reason }
        }

        if (decision.decision === 'allow') {
          if (decision.isSensitiveRead) pendingSensitiveReads.add(event.toolCallId)
          issueGrant(event.toolCallId, event.input, decision, decision.outcome)
          emitTrace(decision, event.toolCallId, event.toolName, decision.outcome, decision.reason)
          return
        }

        // decision === 'ask'
        const interactionMode = options.getInteractionMode?.() ?? 'interactive'
        if (interactionMode === 'unattended' || !options.requestApproval) {
          emitTrace(decision, event.toolCallId, event.toolName, 'denied-policy', unattendedApprovalReason)
          return { block: true, reason: unattendedApprovalReason }
        }

        return withApprovalMutex(async () => {
          const abortSignal = options.getRunAbortSignal?.()
          if (abortSignal?.aborted) {
            emitTrace(decision, event.toolCallId, event.toolName, 'denied-user', '运行已中止')
            return { block: true, reason: '运行已中止' }
          }

          // Re-evaluate inside the mutex so rules added by earlier concurrent approvals apply immediately.
          const latestRules = await loadRules()
          const refreshed = await evaluatePermissionPolicy({
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            input,
            cwd: context.cwd,
            temporary,
            dataRoot,
            mode,
            taskMode: options.getTaskMode?.() ?? 'default',
            sandboxActive: Boolean(sandbox),
            turnSensitiveTainted,
            rules: latestRules,
            ownership,
          })

          if (refreshed.decision === 'deny') {
            emitTrace(refreshed, event.toolCallId, event.toolName, 'denied-policy', refreshed.reason)
            return { block: true, reason: refreshed.reason }
          }

          if (refreshed.decision === 'allow') {
            if (refreshed.isSensitiveRead) pendingSensitiveReads.add(event.toolCallId)
            issueGrant(event.toolCallId, event.input, refreshed, refreshed.outcome)
            emitTrace(refreshed, event.toolCallId, event.toolName, refreshed.outcome, refreshed.reason)
            return
          }

          const response = await options.requestApproval!(
            {
              toolCallId: event.toolCallId,
              toolName: event.toolName,
              resourceKind: refreshed.resourceKind,
              title: refreshed.title,
              targetPreview: refreshed.targetPreview,
              cwd: context.cwd,
              riskLevel: refreshed.riskLevel,
              reason: refreshed.reason,
              ...(refreshed.requiresUnsandboxed ? { requiresUnsandboxed: true } : {}),
              ...(refreshed.sensitiveTainted ? { sensitiveTainted: true } : {}),
              allowedScopes: refreshed.allowedScopes,
              ...(refreshed.candidateRule ? { candidateRule: refreshed.candidateRule } : {}),
            },
            { signal: abortSignal },
          )

          if ('cancelled' in response) {
            const reason = abortSignal?.aborted ? '运行已中止' : skippedApprovalReason
            emitTrace(refreshed, event.toolCallId, event.toolName, 'denied-user', reason)
            return { block: true, reason }
          }

          if (response.permissionDecision === 'deny') {
            const instruction = response.instruction?.trim()
            const reason = instruction
              ? `用户拒绝了本次操作，并给出后续指示：${instruction}`
              : '用户拒绝了本次权限申请。请勿原地重复发起相同调用，请改用其他方案或直接向用户说明情况。'
            emitTrace(refreshed, event.toolCallId, event.toolName, 'denied-user', reason)
            return { block: true, reason }
          }

          // Re-verify input digest after approval to defend against concurrent mutation
          const digestAfter = computeInputDigest(event.input)
          let outcome: ToolPermissionTrace['outcome'] = 'approved-once'
          if (
            response.permissionDecision === 'allow-session' &&
            refreshed.allowedScopes.session &&
            refreshed.candidateRule
          ) {
            const rule = materializePermissionRule(refreshed.candidateRule)
            if (rule) {
              if (options.addSessionRule) await options.addSessionRule(rule)
              else localSessionRules.push(rule)
              outcome = 'approved-rule'
            }
          } else if (
            response.permissionDecision === 'allow-global' &&
            refreshed.allowedScopes.global &&
            refreshed.candidateRule
          ) {
            const rule = materializePermissionRule(refreshed.candidateRule)
            if (rule) {
              if (options.addGlobalRule) await options.addGlobalRule(rule)
              else localGlobalRules.push(rule)
              outcome = 'approved-rule'
            }
          }

          if (refreshed.isSensitiveRead) pendingSensitiveReads.add(event.toolCallId)
          issueGrant(event.toolCallId, event.input, refreshed, outcome)
          approvedDigests.set(event.toolCallId, digestAfter)
          emitTrace(refreshed, event.toolCallId, event.toolName, outcome, refreshed.reason)
        })
      })

      pi.on('tool_result', (event) => {
        if (pendingSensitiveReads.delete(event.toolCallId) && !event.isError) {
          turnSensitiveTainted = true
        }
        grants.discard(event.toolCallId)
        approvedDigests.delete(event.toolCallId)
      })

      pi.on('user_bash', async (event) => {
        if (mode === 'turbo') {
          const decision = await evaluatePermissionPolicy({
            toolCallId: 'user-bash',
            toolName: process.platform === 'win32' ? 'powershell' : 'bash',
            input: { command: event.command },
            cwd,
            temporary,
            dataRoot,
            mode,
            sandboxActive: false,
            turnSensitiveTainted: false,
            rules: { globalRules: [], sessionRules: [], networkRules: [] },
            ownership,
          })
          if (decision.decision === 'deny') {
            return { result: { output: decision.reason, exitCode: 1, cancelled: false, truncated: false } }
          }
          return {
            operations: createShellOperations({
              mode: 'host',
              inputDigest: computeInputDigest({ command: event.command }),
            }),
          }
        }
        return {
          operations: createShellOperations(
            sandbox
              ? { mode: 'sandboxed', inputDigest: computeInputDigest({ command: event.command }) }
              : { mode: 'host', inputDigest: computeInputDigest({ command: event.command }) },
          ),
        }
      })

      pi.on('session_shutdown', () => {
        grants.clear()
        approvedDigests.clear()
        pendingSensitiveReads.clear()
        sandbox?.stopAll()
      })
    },
  }
}
