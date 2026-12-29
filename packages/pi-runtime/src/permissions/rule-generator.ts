import { randomUUID } from 'node:crypto'
import type {
  PermissionApprovalCandidateRule,
  PiPermissionApprovalRequest,
} from '@pi-meme/contracts/permission-approval'
import type { PermissionResourceKind, PermissionRiskLevel, PermissionRule } from '@pi-meme/contracts/permissions'
import type { ParsedCommand } from './command-parser'
import type { RiskFinding } from './risk-classifier'

export type CandidateBuildInput = {
  resourceKind: PermissionResourceKind
  target: string
  parsedCommand?: ParsedCommand
  findings: RiskFinding[]
  riskLevel: PermissionRiskLevel
  requiresUnsandboxed?: boolean
  isBrowserUpload?: boolean
}

export type CandidateBuildResult = {
  candidateRule?: PermissionApprovalCandidateRule
  allowedScopes: PiPermissionApprovalRequest['allowedScopes']
}

export function buildCandidateAndScopes(input: CandidateBuildInput): CandidateBuildResult {
  const { resourceKind, target, parsedCommand, findings, riskLevel, requiresUnsandboxed, isBrowserUpload } = input

  if (isBrowserUpload) {
    return {
      allowedScopes: {
        session: false,
        sessionDisabledReason: '浏览器文件上传仅支持单次确认',
        global: false,
        globalDisabledReason: '浏览器文件上传仅支持单次确认',
      },
    }
  }

  if (riskLevel === 'critical') {
    return {
      candidateRule:
        resourceKind === 'command' && target
          ? { kind: 'command', target, matchMode: 'exact', displayLabel: target }
          : undefined,
      allowedScopes: {
        session: false,
        sessionDisabledReason: '极高风险操作仅支持单次确认',
        global: false,
        globalDisabledReason: '极高风险操作不支持全局始终允许',
      },
    }
  }

  if (requiresUnsandboxed || resourceKind === 'unsandboxed') {
    return {
      candidateRule: {
        kind: 'unsandboxed',
        target,
        matchMode: 'exact',
        displayLabel: target,
      },
      allowedScopes: {
        session: true,
        global: false,
        globalDisabledReason: '沙箱外运行仅支持单次或本对话确认',
      },
    }
  }

  const hasDegradation = Boolean(parsedCommand && (parsedCommand.unparsed || parsedCommand.degradations.size > 0))
  const hasHighRisk = riskLevel === 'high' || findings.some((f) => f.riskLevel === 'high')
  const hasSensitiveRead = findings.some((f) => f.category === 'sensitive_read')
  const hasTaintedEgress = findings.some((f) => f.category === 'sensitive_tainted_egress')
  const hasWriteEscapeOrConfig = findings.some(
    (f) => f.category === 'workspace_escape_write' || f.category === 'sensitive_config_write',
  )

  let global = true
  let globalDisabledReason: string | undefined

  if (hasTaintedEgress) {
    global = false
    globalDisabledReason = '本轮已读取敏感信息，外发不支持全局始终允许'
  } else if (hasSensitiveRead) {
    global = false
    globalDisabledReason = '敏感凭据读取不支持全局始终允许'
  } else if (hasWriteEscapeOrConfig) {
    global = false
    globalDisabledReason = '越界写或敏感配置修改不支持全局始终允许'
  } else if (hasDegradation) {
    global = false
    globalDisabledReason = '复杂或降级命令不支持全局始终允许'
  } else if (hasHighRisk) {
    global = false
    globalDisabledReason = '高危操作不支持全局始终允许'
  }

  // Exact target by default (WYSIWYG): never auto-generalize to broad prefixes or globs
  const matchMode: PermissionApprovalCandidateRule['matchMode'] = 'exact'
  const candidateRule: PermissionApprovalCandidateRule = {
    kind: resourceKind,
    target,
    matchMode,
    displayLabel: target,
  }

  return {
    candidateRule,
    allowedScopes: {
      session: true,
      global,
      ...(globalDisabledReason ? { globalDisabledReason } : {}),
    },
  }
}

export function materializePermissionRule(
  candidate: PermissionApprovalCandidateRule,
  note?: string,
): PermissionRule | undefined {
  if (candidate.kind === 'url') return undefined
  return {
    id: randomUUID(),
    action: 'allow',
    kind: candidate.kind,
    target: candidate.target,
    matchMode: candidate.matchMode,
    source: 'approval',
    ...(note ? { note } : {}),
    createdAt: Date.now(),
  }
}
