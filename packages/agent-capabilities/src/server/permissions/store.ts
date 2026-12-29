import { appendFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import {
  isPermissionPreset,
  networkUrlActions,
  normalizePermissionPreset,
  permissionActions,
  permissionResourceKinds,
  validateNetworkAccessRuleInput,
  validatePermissionRuleInput,
  type NetworkAccessRule,
  type NetworkUrlAction,
  type PermissionAction,
  type PermissionPreset,
  type PermissionResourceKind,
  type PermissionRiskLevel,
  type PermissionRule,
  type PermissionRuleMatchMode,
  type PermissionRulesDocument,
  type ProjectPermissionOverrideRecord,
} from '@pi-meme/contracts/permissions'
import { storageLayoutRelativePaths } from '@pi-meme/contracts/storage-paths'
import { normalizeWorkspacePath, workspaceKey } from '@pi-meme/pi-runtime/runtime-paths'

export type { PermissionRulesDocument }

export type PermissionAuditRecord = {
  timestamp: string
  sessionKey?: string
  toolCallId?: string
  toolName: string
  resourceKind: PermissionResourceKind
  targetSummary: string
  riskLevel: PermissionRiskLevel
  outcome: string
  sandboxed: boolean
  unsandboxedBypass?: boolean
  ruleId?: string
  reason?: string
}

const VALID_MATCH_MODES = new Set<PermissionRuleMatchMode>(['exact', 'prefix', 'glob', 'regex'])
const VALID_ACTIONS = new Set<string>(permissionActions)
const VALID_RULE_KINDS = new Set<string>(permissionResourceKinds.filter((kind) => kind !== 'url'))
const VALID_URL_ACTIONS = new Set<NetworkUrlAction>(networkUrlActions)

const SECRET_REDACTION_PATTERNS = [
  /(Bearer\s+)[\w.~+/=-]{8,}/gi,
  /(sk-[\w-]{8,})/g,
  /((?:api[_-]?key|token|secret|password|authorization)\s*[:=]\s*["']?)[^\s"']{6,}/gi,
]

export function redactAuditText(value: string, maxLength = 240): string {
  let result = value
  for (const pattern of SECRET_REDACTION_PATTERNS) {
    result = result.replace(pattern, (match, prefix?: string) =>
      prefix && prefix !== match ? `${prefix}[REDACTED]` : '[REDACTED]',
    )
  }
  return result.length > maxLength ? `${result.slice(0, maxLength)}…` : result
}

function isValidPermissionRule(value: unknown): value is PermissionRule {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return (
    typeof record.id === 'string' &&
    record.id.length > 0 &&
    typeof record.action === 'string' &&
    VALID_ACTIONS.has(record.action) &&
    typeof record.kind === 'string' &&
    VALID_RULE_KINDS.has(record.kind) &&
    typeof record.target === 'string' &&
    record.target.trim().length > 0 &&
    typeof record.matchMode === 'string' &&
    VALID_MATCH_MODES.has(record.matchMode as PermissionRuleMatchMode) &&
    (record.source === 'manual' || record.source === 'approval') &&
    typeof record.createdAt === 'number' &&
    Number.isFinite(record.createdAt)
  )
}

function isValidNetworkRule(value: unknown): value is NetworkAccessRule {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return (
    typeof record.id === 'string' &&
    record.id.length > 0 &&
    typeof record.action === 'string' &&
    VALID_ACTIONS.has(record.action) &&
    typeof record.urlAction === 'string' &&
    VALID_URL_ACTIONS.has(record.urlAction as NetworkUrlAction) &&
    typeof record.pattern === 'string' &&
    record.pattern.trim().length > 0 &&
    (record.source === 'manual' || record.source === 'approval') &&
    typeof record.createdAt === 'number' &&
    Number.isFinite(record.createdAt)
  )
}

export function validateNewPermissionRule(rule: PermissionRule) {
  const checked = validatePermissionRuleInput(rule)
  if (!checked.ok) throw new Error(checked.error)
  if (!isValidPermissionRule(rule)) throw new Error('权限规则格式无效')
}

export function validateNewNetworkRule(rule: NetworkAccessRule) {
  const checked = validateNetworkAccessRuleInput(rule)
  if (!checked.ok) throw new Error(checked.error)
  if (!isValidNetworkRule(rule)) throw new Error('网络访问规则格式无效')
}

/**
 * Host 唯一写入者原子规则存储：
 * - `runtime/state/permission-rules.json`（支持 `revision` 与 `idempotencyKey`）
 * - `runtime/logs/permission-audit.jsonl`（追加写，脱敏记录拦截与审批轨迹）
 */
export class PermissionRulesStore {
  readonly file: string
  readonly auditFile: string
  private document: PermissionRulesDocument = { rules: [], networkRules: [], revision: 0 }
  private loaded?: Promise<void>
  private writes: Promise<void> = Promise.resolve()

  constructor(dataRoot: string) {
    this.file = path.join(dataRoot, storageLayoutRelativePaths.permissionRulesFile)
    this.auditFile = path.join(dataRoot, storageLayoutRelativePaths.permissionAuditLogFile)
  }

  private load() {
    return (this.loaded ??= (async () => {
      let contents: string
      try {
        contents = await readFile(this.file, 'utf8')
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return
        throw cause
      }
      const data: unknown = JSON.parse(contents)
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('全局权限规则文件无效')
      const record = data as Record<string, unknown>
      if (
        !Array.isArray(record.rules) ||
        !Array.isArray(record.networkRules) ||
        typeof record.revision !== 'number' ||
        !Number.isSafeInteger(record.revision) ||
        record.revision < 0
      ) {
        throw new Error('全局权限规则文件结构无效')
      }
      if (!record.rules.every(isValidPermissionRule) || !record.networkRules.every(isValidNetworkRule)) {
        throw new Error('全局权限规则条目无效')
      }
      this.document = {
        rules: record.rules,
        networkRules: record.networkRules,
        revision: record.revision,
        ...(typeof record.lastIdempotencyKey === 'string' ? { lastIdempotencyKey: record.lastIdempotencyKey } : {}),
      }
    })())
  }

  private async persist(next: PermissionRulesDocument) {
    await mkdir(path.dirname(this.file), { recursive: true })
    const temporary = `${this.file}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
      await rename(temporary, this.file)
    } finally {
      await rm(temporary, { force: true })
    }
    this.document = next
  }

  async read(): Promise<PermissionRulesDocument> {
    await this.load()
    return structuredClone(this.document)
  }

  async addRule(
    rule: PermissionRule,
    options: { expectedRevision?: number; idempotencyKey?: string } = {},
  ): Promise<PermissionRulesDocument> {
    validateNewPermissionRule(rule)
    let result!: PermissionRulesDocument
    const write = this.writes.then(async () => {
      await this.load()
      if (options.idempotencyKey && this.document.lastIdempotencyKey === options.idempotencyKey) {
        result = structuredClone(this.document)
        return
      }
      if (options.expectedRevision != null && options.expectedRevision !== this.document.revision) {
        throw new Error('全局权限规则已变更，请刷新后重试')
      }
      const duplicate = this.document.rules.some(
        (existing) =>
          existing.action === rule.action &&
          existing.kind === rule.kind &&
          existing.target === rule.target &&
          existing.matchMode === rule.matchMode,
      )
      if (duplicate) {
        result = structuredClone(this.document)
        return
      }
      const next: PermissionRulesDocument = {
        rules: [...this.document.rules, rule],
        networkRules: this.document.networkRules,
        revision: this.document.revision + 1,
        ...(options.idempotencyKey ? { lastIdempotencyKey: options.idempotencyKey } : {}),
      }
      await this.persist(next)
      result = structuredClone(next)
    })
    this.writes = write.catch(() => {})
    await write
    return result
  }

  async removeRule(
    id: string,
    options: { expectedRevision?: number; idempotencyKey?: string } = {},
  ): Promise<PermissionRulesDocument> {
    let result!: PermissionRulesDocument
    const write = this.writes.then(async () => {
      await this.load()
      if (options.idempotencyKey && this.document.lastIdempotencyKey === options.idempotencyKey) {
        result = structuredClone(this.document)
        return
      }
      if (options.expectedRevision != null && options.expectedRevision !== this.document.revision) {
        throw new Error('全局权限规则已变更，请刷新后重试')
      }
      const rules = this.document.rules.filter((rule) => rule.id !== id)
      if (rules.length === this.document.rules.length) {
        result = structuredClone(this.document)
        return
      }
      const next: PermissionRulesDocument = {
        rules,
        networkRules: this.document.networkRules,
        revision: this.document.revision + 1,
        ...(options.idempotencyKey ? { lastIdempotencyKey: options.idempotencyKey } : {}),
      }
      await this.persist(next)
      result = structuredClone(next)
    })
    this.writes = write.catch(() => {})
    await write
    return result
  }

  async addNetworkRule(
    rule: NetworkAccessRule,
    options: { expectedRevision?: number; idempotencyKey?: string } = {},
  ): Promise<PermissionRulesDocument> {
    validateNewNetworkRule(rule)
    let result!: PermissionRulesDocument
    const write = this.writes.then(async () => {
      await this.load()
      if (options.idempotencyKey && this.document.lastIdempotencyKey === options.idempotencyKey) {
        result = structuredClone(this.document)
        return
      }
      if (options.expectedRevision != null && options.expectedRevision !== this.document.revision) {
        throw new Error('全局权限规则已变更，请刷新后重试')
      }
      const duplicate = this.document.networkRules.some(
        (existing) =>
          existing.action === rule.action && existing.urlAction === rule.urlAction && existing.pattern === rule.pattern,
      )
      if (duplicate) {
        result = structuredClone(this.document)
        return
      }
      const next: PermissionRulesDocument = {
        rules: this.document.rules,
        networkRules: [...this.document.networkRules, rule],
        revision: this.document.revision + 1,
        ...(options.idempotencyKey ? { lastIdempotencyKey: options.idempotencyKey } : {}),
      }
      await this.persist(next)
      result = structuredClone(next)
    })
    this.writes = write.catch(() => {})
    await write
    return result
  }

  async removeNetworkRule(
    id: string,
    options: { expectedRevision?: number; idempotencyKey?: string } = {},
  ): Promise<PermissionRulesDocument> {
    let result!: PermissionRulesDocument
    const write = this.writes.then(async () => {
      await this.load()
      if (options.idempotencyKey && this.document.lastIdempotencyKey === options.idempotencyKey) {
        result = structuredClone(this.document)
        return
      }
      if (options.expectedRevision != null && options.expectedRevision !== this.document.revision) {
        throw new Error('全局权限规则已变更，请刷新后重试')
      }
      const networkRules = this.document.networkRules.filter((rule) => rule.id !== id)
      if (networkRules.length === this.document.networkRules.length) {
        result = structuredClone(this.document)
        return
      }
      const next: PermissionRulesDocument = {
        rules: this.document.rules,
        networkRules,
        revision: this.document.revision + 1,
        ...(options.idempotencyKey ? { lastIdempotencyKey: options.idempotencyKey } : {}),
      }
      await this.persist(next)
      result = structuredClone(next)
    })
    this.writes = write.catch(() => {})
    await write
    return result
  }

  async appendAudit(record: Omit<PermissionAuditRecord, 'timestamp'>): Promise<void> {
    const entry: PermissionAuditRecord = {
      timestamp: new Date().toISOString(),
      ...record,
      targetSummary: redactAuditText(record.targetSummary),
      ...(record.reason ? { reason: redactAuditText(record.reason) } : {}),
    }
    await mkdir(path.dirname(this.auditFile), { recursive: true })
    await appendFile(this.auditFile, `${JSON.stringify(entry)}\n`, { mode: 0o600 })
  }
}

export function createApprovalPermissionRule(
  action: PermissionAction,
  kind: Exclude<PermissionResourceKind, 'url'>,
  target: string,
  matchMode: Exclude<PermissionRuleMatchMode, 'regex'>,
  note?: string,
): PermissionRule {
  return {
    id: randomUUID(),
    action,
    kind,
    target,
    matchMode,
    source: 'approval',
    ...(note ? { note } : {}),
    createdAt: Date.now(),
  }
}

type StoredProjectPermissionOverride = {
  cwd: string
  preset: PermissionPreset
  revision: string
  updatedAt: string
  lastIdempotencyKey?: string
}

function isStoredProjectPermissionOverride(value: unknown): value is StoredProjectPermissionOverride {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return (
    typeof record.cwd === 'string' &&
    record.cwd.length > 0 &&
    isPermissionPreset(record.preset) &&
    typeof record.revision === 'string' &&
    record.revision.length > 0 &&
    typeof record.updatedAt === 'string' &&
    record.updatedAt.length > 0 &&
    (record.lastIdempotencyKey === undefined || typeof record.lastIdempotencyKey === 'string')
  )
}

function computeProjectOverrideRevision(cwd: string, preset: PermissionPreset, updatedAt: string): string {
  return createHash('sha256').update(`${cwd}\0${preset}\0${updatedAt}`).digest('hex').slice(0, 16)
}

/**
 * Host 唯一写入者的项目级权限档位覆写存储：
 * - 落位 `<dataRoot>/runtime/state/workspaces/<cwd-hash>/permissions.json`
 * - 效仿 `mcp-overrides.json`，绝不写入项目 `.pi/settings.json`
 */
export class ProjectPermissionOverridesStore {
  readonly workspacesDir: string
  private writes: Promise<void> = Promise.resolve()

  constructor(dataRoot: string) {
    this.workspacesDir = path.join(dataRoot, storageLayoutRelativePaths.workspacesConfigDirectory)
  }

  private fileForHash(cwdHash: string): string {
    return path.join(this.workspacesDir, cwdHash, 'permissions.json')
  }

  private async readStoredByHash(cwdHash: string): Promise<StoredProjectPermissionOverride | undefined> {
    let contents: string
    try {
      contents = await readFile(this.fileForHash(cwdHash), 'utf8')
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw cause
    }
    const parsed: unknown = JSON.parse(contents)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>
      const normalized = normalizePermissionPreset(record.preset)
      if (normalized) record.preset = normalized
    }
    if (!isStoredProjectPermissionOverride(parsed)) {
      throw new Error(`项目权限覆写文件无效：${cwdHash}`)
    }
    return parsed
  }

  async get(cwd: string): Promise<ProjectPermissionOverrideRecord | undefined> {
    if (typeof cwd !== 'string' || !cwd.trim()) return undefined
    const normalized = normalizeWorkspacePath(cwd.trim())
    const cwdHash = workspaceKey(normalized)
    const stored = await this.readStoredByHash(cwdHash)
    if (!stored) return undefined
    return {
      cwd: stored.cwd,
      cwdHash,
      preset: stored.preset,
      revision: stored.revision,
    }
  }

  async list(): Promise<ProjectPermissionOverrideRecord[]> {
    let entries: string[]
    try {
      entries = await readdir(this.workspacesDir)
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw cause
    }
    const records: ProjectPermissionOverrideRecord[] = []
    for (const cwdHash of entries.sort()) {
      let stored: StoredProjectPermissionOverride | undefined
      try {
        stored = await this.readStoredByHash(cwdHash)
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code === 'ENOTDIR') continue
        throw cause
      }
      if (stored) {
        records.push({
          cwd: stored.cwd,
          cwdHash,
          preset: stored.preset,
          revision: stored.revision,
        })
      }
    }
    return records.sort((a, b) => a.cwd.localeCompare(b.cwd))
  }

  async set(
    cwd: string,
    preset: PermissionPreset | 'inherit',
    options: { expectedRevision?: string; idempotencyKey?: string } = {},
  ): Promise<ProjectPermissionOverrideRecord[]> {
    if (typeof cwd !== 'string' || !cwd.trim()) throw new Error('项目路径不能为空')
    if (preset !== 'inherit' && !isPermissionPreset(preset)) throw new Error('项目权限档位无效')
    const normalized = normalizeWorkspacePath(cwd.trim())
    const cwdHash = workspaceKey(normalized)
    const file = this.fileForHash(cwdHash)
    let result!: ProjectPermissionOverrideRecord[]
    const write = this.writes.then(async () => {
      const existing = await this.readStoredByHash(cwdHash)
      if (options.idempotencyKey && existing?.lastIdempotencyKey === options.idempotencyKey) {
        result = await this.list()
        return
      }
      if (options.expectedRevision != null && existing?.revision !== options.expectedRevision) {
        throw new Error('项目权限覆写已变更，请刷新后重试')
      }
      if (preset === 'inherit') {
        await rm(file, { force: true })
      } else {
        const updatedAt = new Date().toISOString()
        const revision = computeProjectOverrideRevision(normalized, preset, updatedAt)
        const next: StoredProjectPermissionOverride = {
          cwd: normalized,
          preset,
          revision,
          updatedAt,
          ...(options.idempotencyKey ? { lastIdempotencyKey: options.idempotencyKey } : {}),
        }
        await mkdir(path.dirname(file), { recursive: true })
        const temporary = `${file}.${randomUUID()}.tmp`
        try {
          await writeFile(temporary, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
          await rename(temporary, file)
        } finally {
          await rm(temporary, { force: true })
        }
      }
      result = await this.list()
    })
    this.writes = write.catch(() => {})
    await write
    return result
  }
}
