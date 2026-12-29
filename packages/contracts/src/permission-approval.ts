import type { PermissionResourceKind, PermissionRiskLevel } from './permissions'

export const permissionApprovalDecisions = ['allow-once', 'allow-session', 'allow-global', 'deny'] as const
export type PermissionApprovalDecision = (typeof permissionApprovalDecisions)[number]

export function isPermissionApprovalDecision(value: unknown): value is PermissionApprovalDecision {
  return typeof value === 'string' && (permissionApprovalDecisions as readonly string[]).includes(value)
}

export type PermissionApprovalCandidateRule = {
  kind: PermissionResourceKind
  target: string
  matchMode: 'exact' | 'prefix' | 'glob'
  /** 直接展示在选项 2/3 引号内的精确可读文本（所见即所得）。 */
  displayLabel: string
}

export type PiPermissionApprovalRequest = {
  type: 'extension_ui_request'
  id: string
  method: 'permission_approval'
  toolCallId: string
  toolName: string
  resourceKind: PermissionResourceKind
  title: string
  targetPreview: string
  cwd?: string
  riskLevel: PermissionRiskLevel
  reason: string
  requiresUnsandboxed?: boolean
  sensitiveTainted?: boolean
  allowedScopes: {
    session: boolean
    sessionDisabledReason?: string
    global: boolean
    /** 不可全局白名单化时，选项 3 置灰禁用并展示此 1 行短原因。 */
    globalDisabledReason?: string
  }
  candidateRule?: PermissionApprovalCandidateRule
  originLabel?: string
  timeout?: number
}

export type PiPermissionApprovalResponse =
  | { cancelled: true }
  | {
      permissionDecision: PermissionApprovalDecision
      /** 仅 permissionDecision === 'deny' 时可附带后续指令（允许为空）。 */
      instruction?: string
    }

export const piPermissionTraceEntryType = 'pi-meme.permission-trace'
export type ToolPermissionTrace = {
  toolCallId: string
  outcome: 'allowed-rule' | 'allowed-preset' | 'approved-once' | 'approved-rule' | 'denied-policy' | 'denied-user'
  sandboxed: boolean
  unsandboxedBypass?: boolean
  riskLevel?: PermissionRiskLevel
  ruleId?: string
  summary?: string
}
