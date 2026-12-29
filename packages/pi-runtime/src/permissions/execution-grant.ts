import { createHash } from 'node:crypto'
import type { PermissionRiskLevel } from '@pi-meme/contracts/permissions'

export type ExecutionGrant = {
  mode: 'sandboxed' | 'host'
  extraReadPaths?: string[]
  extraWritePaths?: string[]
  inputDigest: string
  unsandboxedBypass?: boolean
  riskLevel?: PermissionRiskLevel
  outcome?: 'allowed-rule' | 'allowed-preset' | 'approved-once' | 'approved-rule'
}

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(canonicalize)
  const record = value as Record<string, unknown>
  const sorted: Record<string, unknown> = {}
  for (const key of Object.keys(record).sort()) {
    const entry = record[key]
    if (entry !== undefined) sorted[key] = canonicalize(entry)
  }
  return sorted
}

export function computeInputDigest(input: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(input)))
    .digest('hex')
}

/**
 * 会话级一次性执行票据表（按 toolCallId 绑定，消费即焚）。
 * 用于将 PermissionGuard 的裁决安全透传给 bash/powershell/write/edit 执行层，
 * 同时通过 inputDigest 防止后续钩子篡改参数。
 */
export class ExecutionGrantMap {
  private readonly grants = new Map<string, ExecutionGrant>()

  issue(toolCallId: string, grant: ExecutionGrant) {
    this.grants.set(toolCallId, grant)
  }

  peek(toolCallId: string): ExecutionGrant | undefined {
    return this.grants.get(toolCallId)
  }

  consume(toolCallId: string, input?: unknown): ExecutionGrant | undefined {
    const grant = this.grants.get(toolCallId)
    if (!grant) return undefined
    this.grants.delete(toolCallId)
    if (input !== undefined) {
      const actual = computeInputDigest(input)
      if (actual !== grant.inputDigest) {
        throw new Error('工具调用参数在权限审批后被修改，已拒绝执行')
      }
    }
    return grant
  }

  discard(toolCallId: string) {
    this.grants.delete(toolCallId)
  }

  clear() {
    this.grants.clear()
  }
}
