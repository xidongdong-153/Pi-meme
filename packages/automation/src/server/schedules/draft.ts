import { isAgentAccessMode } from '@pi-meme/contracts/agent-access'
import type { ScheduleDraftInput, ScheduleDraftResult, ScheduleRule } from '@pi-meme/contracts/schedules'
import { nextOccurrence, validateRule } from '../../shared/schedules/rules'

export type ScheduleDraftComplete = (input: {
  system: string
  prompt: string
  maxTokens: number
  signal?: AbortSignal
}) => Promise<string>

function assertTimeZone(timeZone: string): string {
  if (typeof timeZone !== 'string' || !timeZone.trim()) throw new Error('时区参数无效')
  try {
    new Intl.DateTimeFormat('zh-CN', { timeZone }).resolvedOptions()
    return timeZone.trim()
  } catch {
    throw new Error('时区无效，请使用 IANA 时区名称')
  }
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.startsWith('```') && trimmed.endsWith('```')) {
    const firstNewline = trimmed.indexOf('\n')
    const inner = firstNewline >= 0 ? trimmed.slice(firstNewline + 1, -3) : trimmed.slice(3, -3)
    return inner.trim()
  }
  const firstBrace = trimmed.indexOf('{')
  const lastBrace = trimmed.lastIndexOf('}')
  if (firstBrace >= 0 && lastBrace > firstBrace) return trimmed.slice(firstBrace, lastBrace + 1)
  return trimmed
}

function normalizeRule(raw: unknown, fallbackTimeZone: string, now: number): ScheduleRule {
  if (!raw || typeof raw !== 'object') throw new Error('模型未返回有效的定时规则')
  const record = raw as Record<string, unknown>
  const timeZone =
    typeof record.timeZone === 'string' && record.timeZone.trim()
      ? (() => {
          try {
            return assertTimeZone(record.timeZone.trim())
          } catch {
            return fallbackTimeZone
          }
        })()
      : fallbackTimeZone

  const kind = record.kind
  let rule: ScheduleRule
  if (kind === 'once') {
    const at = typeof record.at === 'string' ? record.at.trim() : ''
    if (!Number.isFinite(Date.parse(at))) throw new Error('模型生成的单次执行时间无效')
    rule = { kind: 'once', at: new Date(at).toISOString(), timeZone }
  } else if (kind === 'interval') {
    const every = Number(record.every)
    const unit = record.unit === 'minutes' || record.unit === 'hours' ? record.unit : 'hours'
    const anchorRaw =
      typeof record.anchor === 'string' && Number.isFinite(Date.parse(record.anchor)) ? record.anchor : ''
    const anchor = anchorRaw ? new Date(anchorRaw).toISOString() : new Date(now).toISOString()
    rule = { kind: 'interval', every, unit, anchor, timeZone }
  } else if (kind === 'daily' || kind === 'weekdays' || kind === 'weekly') {
    const time = typeof record.time === 'string' ? record.time.trim() : '09:00'
    const weekdays =
      kind === 'weekly'
        ? Array.isArray(record.weekdays)
          ? [...new Set(record.weekdays.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))]
          : []
        : undefined
    rule = kind === 'weekly' ? { kind, time, timeZone, weekdays } : { kind, time, timeZone }
  } else {
    throw new Error('模型生成的定时类型不受支持')
  }

  validateRule(rule)
  const next = nextOccurrence(rule, now)
  if (!next) throw new Error('模型生成的时间已过，请补充未来的执行时间后重试')
  return rule
}

/**
 * Uses a text-only completion (zero tools, zero side effects) to turn a user's
 * natural-language description into a validated task draft for confirmation.
 */
export async function draftScheduleFromPrompt(
  input: ScheduleDraftInput,
  options: {
    complete?: ScheduleDraftComplete
    projects: { projectId: string; name: string }[]
    now?: number
    signal?: AbortSignal
  },
): Promise<ScheduleDraftResult> {
  if (!input || typeof input !== 'object') throw new Error('草稿请求参数无效')
  const userPrompt = typeof input.prompt === 'string' ? input.prompt.trim() : ''
  if (!userPrompt) throw new Error('请先输入定时任务描述')
  const timeZone = assertTimeZone(input.timeZone)
  if (!options.complete) throw new Error('当前服务不支持通过对话生成定时任务草稿')

  const now = options.now ?? Date.now()
  const knownProjects = options.projects.map((project) => ({ id: project.projectId, name: project.name }))
  const preferredProject = input.projectId ? knownProjects.find((project) => project.id === input.projectId) : undefined

  const system = [
    '你是一个定时任务规划助手。请把用户的自然语言描述整理为一个严格合法的 JSON 对象，供用户一键确认创建定时任务。',
    '只输出单个 JSON 对象，不要输出解释文字或代码块以外的任何内容。',
    '',
    'JSON 字段规范：',
    '- name (string, 必填): 简短清晰的任务名称（不超过 40 字）。',
    '- prompt (string, 必填): 每次触发时发给 Agent 执行的完整清晰指令（保留用户的全部要求与输出标准）。',
    '- projectId (string, 可选): 若明确关联某个可用项目，填其 id；否则省略。',
    '- newSessionEachRun (boolean, 可选): 每次执行是否新建会话，默认 true。',
    "- notification ('all' | 'failures' | 'off', 可选): 默认 'all'。",
    "- accessMode ('read-only' | 'workspace-write' | 'full-access', 可选): 默认按最小权限选择（仅检查/总结用 'read-only'，需要修改工作区用 'workspace-write'）。",
    '- rule (object, 必填): 必须严格符合以下五种之一：',
    '  1) { "kind": "once", "at": "<ISO-8601 UTC string in future>", "timeZone": "<IANA>" }',
    '  2) { "kind": "daily", "time": "HH:MM", "timeZone": "<IANA>" }',
    '  3) { "kind": "weekdays", "time": "HH:MM", "timeZone": "<IANA>" }',
    '  4) { "kind": "weekly", "time": "HH:MM", "weekdays": [0..6 其中 0=周日], "timeZone": "<IANA>" }',
    '  5) { "kind": "interval", "every": <正整数>, "unit": "minutes" | "hours", "anchor": "<ISO-8601 string>", "timeZone": "<IANA>" }',
    '',
    `当前 UTC 时间：${new Date(now).toISOString()}`,
    `用户当前时区：${timeZone}`,
    preferredProject ? `用户预设项目：${JSON.stringify(preferredProject)}` : '',
    `可用项目列表：${JSON.stringify(knownProjects)}`,
  ]
    .filter(Boolean)
    .join('\n')

  const rawText = await options.complete({
    system,
    prompt: userPrompt,
    maxTokens: 1200,
    signal: options.signal,
  })

  let parsed: Record<string, unknown>
  try {
    const data = JSON.parse(stripJsonFences(rawText)) as unknown
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not object')
    parsed = data as Record<string, unknown>
  } catch {
    throw new Error('无法解析模型返回的定时任务草稿，请换个说法或改用手动新建')
  }

  const name = typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim().slice(0, 80) : ''
  const prompt = typeof parsed.prompt === 'string' && parsed.prompt.trim() ? parsed.prompt.trim() : userPrompt
  if (!name) throw new Error('模型未生成有效的任务名称，请补充说明后重试')

  const rule = normalizeRule(parsed.rule, timeZone, now)
  const validProjectIds = new Set(knownProjects.map((project) => project.id))
  const candidateProjectId =
    typeof parsed.projectId === 'string' && validProjectIds.has(parsed.projectId)
      ? parsed.projectId
      : preferredProject?.id

  const notification =
    parsed.notification === 'all' || parsed.notification === 'failures' || parsed.notification === 'off'
      ? parsed.notification
      : undefined
  const accessMode = isAgentAccessMode(parsed.accessMode) ? parsed.accessMode : undefined
  const newSessionEachRun = typeof parsed.newSessionEachRun === 'boolean' ? parsed.newSessionEachRun : undefined

  return {
    name,
    prompt,
    rule,
    ...(candidateProjectId ? { projectId: candidateProjectId } : {}),
    ...(newSessionEachRun !== undefined ? { newSessionEachRun } : {}),
    ...(notification ? { notification } : {}),
    ...(accessMode ? { accessMode } : {}),
  }
}
