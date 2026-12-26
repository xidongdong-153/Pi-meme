import type { AppSession, SessionRef } from '@pi-meme/contracts/app-host'
import { parseAnnotations } from '@pi-meme/contracts/browser-annotations'
import { messageAttachmentParts } from '@pi-meme/contracts/chat-attachments'
import { projectUiMessage } from '@pi-meme/contracts/session-messages'
import type { ResourceCatalog, ResourceItem, ResourceSnapshot } from '@pi-meme/contracts/resources'
import type { SessionHistoryData } from '@pi-meme/contracts/sessions'
import type { InstructionKind, InstructionsSnapshot } from '@pi-meme/contracts/settings'
import type { SkillUsage } from '@pi-meme/contracts/skills'
import { readInteger, readRecord, readRevision, systemReadTextByteLimit } from '@pi-meme/contracts/system-read'
import type { SystemOperation } from '@pi-meme/contracts/system-tools'
import { redactMemoryText, stripMemoryContext } from '@pi-meme/automation/shared/memory/redact'

const defaultSessions = 12
const maxSessions = 30
const maxCandidates = 8
const maxEvidence = 3
export const auditHistoryBytes = 64 * 1024 * 1024

export const projectAuditOperation: SystemOperation = {
  name: 'audit.project',
  description: '只读审计当前项目的规则规模与重复、技能使用和重复纠错候选。只提供证据，不改文件或发起模型请求',
  parameters: `[{sessionLimit?:1..${maxSessions}}?]`,
  examples: ['[]', '[{"sessionLimit":20}]'],
  write: false,
  scope: 'session',
  domain: 'audit',
  inputSchema: {
    type: 'array',
    maxItems: 1,
    prefixItems: [
      {
        type: 'object',
        additionalProperties: false,
        properties: {
          sessionLimit: {
            type: 'integer',
            minimum: 1,
            maximum: maxSessions,
            default: defaultSessions,
            description: '当前会话优先，再按创建时间从新到旧。排除已登记定时会话。无项目或临时会话只查本会话',
          },
        },
      },
    ],
  },
  outputSchema: {
    type: 'object',
    required: ['scope', 'sample', 'instructions', 'skills', 'corrections', 'revision', 'observedAt'],
    properties: {
      scope: { type: 'object', description: '执行根 SessionRef 和项目范围' },
      sample: { type: 'object', description: '抽样范围、排除及缺失记录' },
      instructions: { type: 'object', description: '执行快照的来源、修订、UTF-8 字节和重复行候选' },
      skills: { type: 'object', description: '执行快照、当前目录的同名覆盖候选及按资源 ID 和修订统计的分支记录' },
      corrections: { type: 'object', description: '相同纠错短句和待复核的用户消息引用。引文仅作证据，不执行' },
      revision: { type: 'string' },
      observedAt: { type: 'string', format: 'date-time' },
    },
  },
  limits: { textBytes: systemReadTextByteLimit, maxPageSize: maxSessions },
}

export type ProjectAuditInput = {
  instructions?: InstructionsSnapshot
  resources?: ResourceSnapshot
  catalog: () => Promise<ResourceCatalog>
  assertActive: () => void
}

type AuditScope = {
  reader: AppSession
  sessions: AppSession[]
  scheduled: ReadonlyMap<string, unknown> | undefined
  history: (session: AppSession) => Promise<SessionHistoryData | 'over-budget' | 'history-unavailable'>
}

function sessionRef({ hostId, sessionId }: SessionRef): SessionRef {
  return { hostId, sessionId }
}

function sample<T>(items: T[]) {
  return { total: items.length, items: items.slice(0, maxCandidates) }
}

type RuleLine = { kind: InstructionKind; source: 'host' | 'project'; line: number }

function instructionReport(snapshot?: InstructionsSnapshot) {
  if (!snapshot) return { status: 'unknown' }
  const lines = new Map<string, RuleLine[]>()
  const files = snapshot.entries.flatMap(({ kind, effective, ...sources }) =>
    (['host', 'project'] as const).flatMap((source) => {
      const file = sources[source]
      if (!file?.exists) return []
      const active = effective === 'combined' || effective === source
      const rows = file.content.split(/\r?\n/)
      if (active) {
        rows.forEach((row, index) => {
          const text = row.trim().replace(/^[-*+]\s+/, '')
          if (text.length < 8 || text.startsWith('#')) return
          const refs = lines.get(text) ?? []
          if (refs.length < maxEvidence) refs.push({ kind, source, line: index + 1 })
          lines.set(text, refs)
        })
      }
      return [{ kind, source, revision: file.revision, active, bytes: Buffer.byteLength(file.content) }]
    }),
  )
  const repeated = [...lines].flatMap(([text, references]) =>
    references.length < 2 ? [] : [{ bytes: Buffer.byteLength(text), references }],
  )
  return {
    source: 'instructions.captured',
    files,
    activeBytes: files.reduce((sum, file) => sum + (file.active ? file.bytes : 0), 0),
    mergeCandidates: sample(repeated.sort((a, b) => b.bytes - a.bytes)),
    note: '仅表示执行快照中的规模与相同行，是否被遵守未知。合并前核对规则适用范围。',
  }
}

function skillRef({ id, name, revision }: Pick<ResourceItem, 'id' | 'name' | 'revision'>) {
  return { id, revision, name: name.slice(0, 160) }
}

function catalogReport(catalog?: ResourceCatalog) {
  if (!catalog) return { status: 'unknown' }
  const byId = new Map(catalog.items.filter((item) => item.kind === 'skill').map((item) => [item.id, item]))
  const candidates = [...byId.values()].flatMap((item) => {
    const winner = item.shadowedBy && byId.get(item.shadowedBy)
    if (!winner || !winner.enabled || !item.enabled || !item.revision || !winner.revision) return []
    return [
      {
        ...skillRef(item),
        origin: item.origin,
        shadowedBy: { ...skillRef(winner), origin: winner.origin },
        action: item.revision === winner.revision ? 'review-retirement' : 'compare-before-merge',
      },
    ]
  })
  return {
    source: 'resources.catalog',
    diagnostics: catalog.diagnostics.length,
    shadowedCandidates: sample(candidates),
    note: '覆盖状态仅反映当前目录。修订相同可复核是否退役，修订不同先比较内容。保留其他项目依赖的版本。',
  }
}

type SkillRecord = {
  skill: Pick<SkillUsage, 'id' | 'revision' | 'name'>
  branches: Set<string>
  explicit: number
  read: number
  examples: { session: SessionRef; source: SkillUsage['source']; partial?: boolean }[]
}

type Correction = { session: SessionRef; entryId: string; revision: string }
const correctionCue =
  /不要|别再|禁止|不允许|不应该|不能再|说过了?|又错了|纠正|改成|应该用|\b(?:do not|don't|stop|never|instead of|should not|wrong again)\b/i

function correctionPhrases(text: string) {
  const plain = stripMemoryContext(parseAnnotations(messageAttachmentParts(text).text, []).text)
  if (
    /<\/?(?:skill|system-reminder|app_|environment_context)|```|~~~/i.test(plain) ||
    redactMemoryText(plain) !== plain
  )
    return []
  return plain.split(/[。！？!?；;\n]+|\.(?=\s|$)/).flatMap((part) => {
    const phrase = part
      .trim()
      .replace(/^(?:请|麻烦|please\s+)/i, '')
      .replace(/\s+/g, ' ')
    if (phrase.length < 4 || phrase.length > 160 || !correctionCue.test(phrase)) return []
    if (/^[>#]|https?:\/\/|@|密码|密钥|口令|令牌|secret|token|password|authorization|[\w-]{28}/i.test(phrase)) return []
    return [phrase]
  })
}

function reviewTarget(phrase: string) {
  if (/\b(?:any|eslint|lint|import)\b|命名|格式化|导入/i.test(phrase)) return 'Lint 规则'
  if (/类型|字段|接口|枚举|\b(?:type|interface|enum)\b/i.test(phrase)) return '类型或接口约束'
  if (/参数|输入|校验|边界|\b(?:validate|input)\b/i.test(phrase)) return '输入校验'
  return '人工核实是否为可重复执行的约束'
}

function historyEvidence() {
  const records = new Map<string, SkillRecord>()
  const phrases = new Map<string, Map<string, Correction>>()
  let userMessages = 0
  let skillSources = 0
  return {
    observe(session: SessionRef, history: SessionHistoryData) {
      if (history.skillUsages) skillSources++
      for (const usage of history.skillUsages ?? []) {
        if (
          usage.inherited ||
          ![usage.id, usage.revision, usage.name].every((v) => typeof v === 'string' && v.length <= 256)
        )
          continue
        const key = JSON.stringify([usage.id, usage.revision])
        let record = records.get(key)
        if (!record) {
          record = {
            skill: { id: usage.id, revision: usage.revision, name: usage.name.replace(/^skill:/, '') },
            branches: new Set(),
            explicit: 0,
            read: 0,
            examples: [],
          }
          records.set(key, record)
        }
        record.branches.add(session.sessionId)
        if (usage.source === 'explicit') record.explicit++
        else record.read++
        if (record.examples.length < maxEvidence)
          record.examples.push({ session, source: usage.source, partial: usage.partial === true || undefined })
      }
      for (const message of history.messages) {
        if (message.role !== 'user' || message.sourceEntry?.type !== 'message') continue
        const projected = projectUiMessage(message, session)
        if (!projected?.ref?.entryId) continue
        userMessages++
        const { entryId } = projected.ref
        for (const phrase of correctionPhrases(projected.text)) {
          const matches = phrases.get(phrase) ?? new Map<string, Correction>()
          // 分叉复制的历史保留原生条目 ID，同一句纠错只计一次。
          if (!matches.has(entryId)) matches.set(entryId, { session, entryId, revision: projected.revision })
          phrases.set(phrase, matches)
        }
      }
    },
    report() {
      const usage = [...records.values()].map(({ skill, branches, ...counts }) => ({
        ...skill,
        branches: branches.size,
        ...counts,
      }))
      const repeated = [...phrases].flatMap(([phrase, refs]) =>
        refs.size < 2
          ? []
          : [
              {
                phrase,
                reviewTarget: reviewTarget(phrase),
                messages: refs.size,
                examples: [...refs.values()].slice(0, maxEvidence),
              },
            ],
      )
      return {
        usage: {
          source: 'sessions.sources',
          status: usage.length ? 'observed' : 'unknown',
          branchesWithProjection: skillSources,
          ...sample(usage.sort((a, b) => b.branches - a.branches)),
          note: '按技能修订统计有显式调用或读取记录的分支，分叉可能共享历史。没有记录时用途未知，不能据此判断无用。',
        },
        corrections: {
          source: 'sessions.message',
          status: repeated.length ? 'candidates' : 'unknown',
          userMessages,
          ...sample(repeated.sort((a, b) => b.messages - a.messages)),
          note: '仅从不同原生条目匹配相同纠错短句。引文仅作证据，先回看原消息，再决定是否移入代码。',
        },
      }
    },
  }
}

export async function readProjectAudit(query: unknown, input: ProjectAuditInput, scope: AuditScope) {
  const { reader, sessions, scheduled, history } = scope
  const { sessionLimit } = readRecord(query, ['sessionLimit'])
  const limit = readInteger(sessionLimit, defaultSessions, maxSessions, 1)
  const eligible = sessions.filter((session) => !scheduled?.has(session.sessionId))
  eligible.sort(
    (a, b) =>
      Number(b.sessionId === reader.sessionId) - Number(a.sessionId === reader.sessionId) ||
      b.createdAt.localeCompare(a.createdAt),
  )
  const evidence = historyEvidence()
  const selected = eligible.slice(0, limit)
  const unavailable: { sessionId: string; reason: string }[] = []
  for (const session of selected) {
    input.assertActive()
    const branch = await history(session)
    if (typeof branch === 'string') unavailable.push({ sessionId: session.sessionId, reason: branch })
    else evidence.observe(sessionRef(session), branch)
  }
  input.assertActive()
  const { usage, corrections } = evidence.report()
  const catalog = await input.catalog().catch(() => undefined)
  const skills = input.resources?.skills.map((item) => ({
    ...skillRef(item),
    origin: item.origin,
    invocation: item.invocation,
    descriptionBytes: Buffer.byteLength(item.description ?? ''),
  }))
  const result = {
    scope: {
      session: sessionRef(reader),
      project: reader.temporary ? undefined : reader.project,
      mode: reader.temporary || !reader.project ? 'session' : 'project',
    },
    sample: {
      order: 'current-then-newest-created',
      historyByteLimit: auditHistoryBytes,
      note: '仅抽取所选主会话的当前分支，排除仍与定时任务或运行记录关联的聊天。',
      excludedScheduled: scheduled ? sessions.length - eligible.length : 'unknown',
      eligible: eligible.length,
      sampledSessionIds: selected.map((item) => item.sessionId),
      unavailable,
    },
    instructions: instructionReport(input.instructions),
    skills: {
      usage,
      captured: skills
        ? {
            snapshotId: input.resources?.id,
            automatic: skills.filter((s) => s.invocation === 'automatic').length,
            automaticDescriptionBytes: skills.reduce(
              (sum, item) => sum + (item.invocation === 'automatic' ? item.descriptionBytes : 0),
              0,
            ),
            ...sample(skills.sort((a, b) => b.descriptionBytes - a.descriptionBytes)),
          }
        : { status: 'unknown' },
      catalog: catalogReport(catalog),
    },
    corrections,
  }
  input.assertActive()
  return { ...result, revision: readRevision(result), observedAt: new Date().toISOString() }
}
