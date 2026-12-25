export const systemReadTextByteLimit = 48 * 1024
export const systemReadPageLimit = 100

export type ReadQuery = { cursor?: string; offset?: number; limit?: number; revision?: string }
export type ReadPage<T> = {
  items: T[]
  total: number
  revision: string
  nextCursor?: string
  observedAt: string
}
export type ReadPiece = {
  content: string
  offset: number
  total: number
  revision: string
  nextOffset?: number
  observedAt: string
}
export type ReadErrorCode =
  | 'invalid-input'
  | 'not-found'
  | 'not-supported'
  | 'not-loaded'
  | 'disabled'
  | 'disconnected'
  | 'permission-denied'
  | 'stale-cursor'
  | 'cancelled'
  | 'timeout'
  | 'internal-error'

export type ViewportMeasurement = {
  x: number
  y: number
  scrollX: number
  scrollY: number
  width: number
  height: number
  scale: number
}

type BrowserBlockingElement = {
  tag: string
  elementId?: string
  role?: string
  name?: string
  selector?: string
  position?: string
}

export type BrowserPointerBlocker = BrowserBlockingElement & {
  positionedAncestor?: BrowserBlockingElement & { position: 'fixed' | 'sticky' }
  overlayId?: string
}

export type SystemReadErrorDetails = {
  nativeCode?: string
  phase?: string
  reason?: string
  tabId?: string
  delivery?: 'not_delivered' | 'delivered_unverified' | 'delivered_verified' | 'delivery_uncertain'
  retry?: 'safe' | 'unsafe'
  recovery?: string
  elapsedMs?: number
  viewportChange?: { before: ViewportMeasurement; after: ViewportMeasurement }
  blocker?: BrowserPointerBlocker
}

export class SystemReadError extends Error {
  constructor(
    readonly code: ReadErrorCode,
    message: string,
    readonly details?: SystemReadErrorDetails,
  ) {
    super(message)
    this.name = 'SystemReadError'
  }
}

export function readRecord(value: unknown, keys: readonly string[], label = '读取参数'): Record<string, unknown> {
  if (value === undefined) return {}
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
    Object.keys(value).some(
      (key) => !keys.includes(key) || key === '__proto__' || key === 'constructor' || key === 'prototype',
    )
  )
    throw new SystemReadError('invalid-input', `${label}无效或包含未知字段`)
  return value as Record<string, unknown>
}

export type ValidationContext = {
  operation?: string
  parameters?: string
  examples?: readonly string[]
}

function summarizeShape(shape: Record<string, unknown>): string {
  const props = shape.properties as Record<string, Record<string, unknown>> | undefined
  if (props) {
    const discriminator = props.kind ? 'kind' : 'op'
    const values = props[discriminator]?.enum
    if (Array.isArray(values)) {
      const fields = Object.keys(props).filter((key) => key !== discriminator)
      return `{${[`${discriminator}:${values.map((value) => JSON.stringify(value)).join('|')}`, ...fields].join(',')}}`
    }
    const req = Array.isArray(shape.required) ? (shape.required as string[]) : Object.keys(props)
    if (req.length) return `{${req.join(',')}}`
  }
  if (Array.isArray(shape.enum)) return shape.enum.map((v) => JSON.stringify(v)).join('|')
  if (shape.type === 'string') return 'string'
  if (shape.type === 'number' || shape.type === 'integer') return String(shape.type)
  if (shape.type === 'null') return 'null'
  if (shape.type === 'array') return 'array'
  if (shape.type === 'object') return 'object'
  return 'value'
}

function summarizeAlternatives(alternatives: unknown[]): string {
  const parts: string[] = []
  for (const entry of alternatives) {
    if (!entry || typeof entry !== 'object') continue
    const shape = entry as Record<string, unknown>
    const nested = shape.oneOf ?? shape.anyOf
    if (Array.isArray(nested)) {
      parts.push(summarizeAlternatives(nested))
      continue
    }
    parts.push(summarizeShape(shape))
  }
  return parts.filter(Boolean).slice(0, 16).join(' | ')
}

export function validateReadArguments(
  schema: Record<string, unknown> | undefined,
  args: unknown[],
  context?: ValidationContext,
): void {
  const fail = (path: string, reason: string): never => {
    const hints: string[] = [`${path} ${reason}`]
    if (context?.parameters) hints.push(`用法：${context.parameters}`)
    if (context?.examples?.length) hints.push(`示例：${context.examples.slice(0, 2).join('；')}`)
    const message = hints.join('。').slice(0, 900)
    throw new SystemReadError('invalid-input', message, {
      ...(context?.parameters ? { recovery: `用法：${context.parameters}` } : {}),
    })
  }
  const visit = (value: unknown, shape: Record<string, unknown> | undefined, depth: number, path: string): void => {
    if (depth > 16) fail(path, '嵌套层级超过限制（最多 16 层）')
    if (shape?.enum && !(shape.enum as unknown[]).includes(value)) {
      fail(path, `值必须是 ${(shape.enum as unknown[]).map((v) => JSON.stringify(v)).join(' / ')}`)
    }
    const alternatives = shape?.oneOf ?? shape?.anyOf
    if (Array.isArray(alternatives)) {
      const object =
        value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
      const discriminator =
        object &&
        ['kind', 'op'].find(
          (key) =>
            typeof object[key] === 'string' &&
            alternatives.every((entry) => Array.isArray(entry?.properties?.[key]?.enum)),
        )
      const candidates =
        discriminator && object
          ? alternatives.filter((entry) => entry.properties[discriminator].enum.includes(object[discriminator]))
          : alternatives
      if (discriminator && candidates.length === 0) {
        const allowed = alternatives.flatMap((entry) => entry.properties[discriminator].enum as string[])
        fail(`${path}.${discriminator}`, `值必须是 ${allowed.map((item) => JSON.stringify(item)).join(' / ')}`)
      }
      if (discriminator && candidates.length === 1) {
        visit(value, candidates[0], depth + 1, path)
      } else {
        const matches = candidates.some((entry) => {
          try {
            visit(value, entry as Record<string, unknown>, depth + 1, path)
            return true
          } catch {
            return false
          }
        })
        if (!matches) {
          const summary = summarizeAlternatives(alternatives)
          fail(path, summary ? `不匹配任一允许形态；可选形态：${summary}` : '不匹配任一允许形态')
        }
      }
    }
    const expected = shape?.type
    const actual = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
    const validType = (kind: unknown) => kind === actual || (kind === 'integer' && Number.isSafeInteger(value))
    if (expected !== undefined && !(Array.isArray(expected) ? expected.some(validType) : validType(expected))) {
      const expectedText = Array.isArray(expected) ? expected.join(' | ') : String(expected)
      fail(path, `类型应为 ${expectedText}，实际为 ${actual}`)
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) fail(path, '必须是有限数值')
      if (typeof shape?.minimum === 'number' && value < shape.minimum) fail(path, `不能小于 ${shape.minimum}`)
      if (typeof shape?.maximum === 'number' && value > shape.maximum) fail(path, `不能大于 ${shape.maximum}`)
    }
    if (typeof value === 'string') {
      if (typeof shape?.minLength === 'number' && value.length < shape.minLength)
        fail(path, `长度不能少于 ${shape.minLength}`)
      if (typeof shape?.maxLength === 'number' && value.length > shape.maxLength)
        fail(path, `长度不能超过 ${shape.maxLength}`)
      if (typeof shape?.pattern === 'string' && !new RegExp(shape.pattern).test(value))
        fail(path, shape.pattern === '\\S' ? '必须包含非空白字符' : '格式无效')
    }
    if (Array.isArray(value)) {
      if (typeof shape?.minItems === 'number' && value.length < shape.minItems)
        fail(path, `至少需要 ${shape.minItems} 项（当前 ${value.length} 项）`)
      if (typeof shape?.maxItems === 'number' && value.length > shape.maxItems)
        fail(path, `最多允许 ${shape.maxItems} 项（当前 ${value.length} 项）`)
      const prefix = shape?.prefixItems
      for (let index = 0; index < value.length; index++) {
        const item = Array.isArray(prefix) ? prefix[index] : shape?.items
        visit(
          value[index],
          item && typeof item === 'object' ? (item as Record<string, unknown>) : undefined,
          depth + 1,
          `${path}[${index}]`,
        )
      }
    } else if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>
      const properties = (shape?.properties ?? {}) as Record<string, Record<string, unknown>>
      if (![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail(path, '必须是普通对象')
      if (Array.isArray(shape?.required)) {
        const missing = shape.required.filter((key) => typeof key !== 'string' || !Object.hasOwn(record, key))
        if (missing.length) fail(path, `缺少必填字段：${missing.join(', ')}`)
      }
      for (const key of Object.keys(record)) {
        if (['__proto__', 'prototype', 'constructor'].includes(key)) fail(path, `不允许字段 ${key}`)
        if (shape?.additionalProperties === false && !Object.hasOwn(properties, key)) {
          const allowed = Object.keys(properties)
          fail(`${path}.${key}`, allowed.length ? `未知字段；允许字段：${allowed.join(', ')}` : '不支持附加字段')
        }
        const additional = shape?.additionalProperties
        const field = Object.hasOwn(properties, key) ? properties[key] : additional
        visit(
          record[key],
          field && typeof field === 'object' ? (field as Record<string, unknown>) : undefined,
          depth + 1,
          `${path}.${key}`,
        )
      }
    }
  }
  visit(args, schema, 0, 'args')
}

export function readString(value: unknown, label: string, max = 1024): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw new SystemReadError('invalid-input', `${label}必须是 1 到 ${max} 字符的文本`)
  return value
}

export function readInteger(value: unknown, fallback: number, max: number, min = 0): number {
  if (value === undefined) return fallback
  if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max)
    throw new SystemReadError('invalid-input', `读取范围必须是 ${min} 到 ${max} 之间的整数`)
  return value as number
}

/** A revision is a consistency token, never an authorization credential. */
export function readRevision(value: unknown): string {
  const text = JSON.stringify(value) ?? 'null'
  let first = 2166136261
  let second = 5381
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    first = Math.imul(first ^ code, 16777619)
    second = Math.imul(second, 33) ^ code
  }
  return `${text.length.toString(36)}-${(first >>> 0).toString(36)}-${(second >>> 0).toString(36)}`
}

function encodeCursor(value: unknown): string {
  return encodeURIComponent(JSON.stringify(value))
}

export function readPage<T>(
  items: readonly T[],
  query: ReadQuery = {},
  binding = '',
  revision = readRevision(items),
): ReadPage<T> {
  const limit = readInteger(query.limit, 20, systemReadPageLimit, 1)
  let offset = readInteger(query.offset, 0, Number.MAX_SAFE_INTEGER)
  if (query.revision !== undefined && query.revision !== revision)
    throw new SystemReadError('stale-cursor', '数据已变化，请重新读取')
  if (query.cursor !== undefined) {
    try {
      if (typeof query.cursor !== 'string' || query.cursor.length > 4096) throw new Error('invalid-cursor')
      const cursor = JSON.parse(decodeURIComponent(query.cursor)) as Record<string, unknown>
      if (cursor.binding !== binding || cursor.revision !== revision) throw new Error('stale-cursor')
      offset = readInteger(cursor.offset, 0, Number.MAX_SAFE_INTEGER)
    } catch {
      throw new SystemReadError('stale-cursor', '分页游标已过期或不属于此查询，请重新读取')
    }
  }
  const next = offset + limit
  return {
    items: items.slice(offset, next),
    total: items.length,
    revision,
    nextCursor: next < items.length ? encodeCursor({ binding, revision, offset: next }) : undefined,
    observedAt: new Date().toISOString(),
  }
}

export function readText(content: string, query: ReadQuery = {}, revision = readRevision(content)): ReadPiece {
  if (query.revision !== undefined && query.revision !== revision)
    throw new SystemReadError('stale-cursor', '正文已变化，请重新读取')
  const offset = readInteger(query.offset, 0, content.length)
  if (offset > 0 && /[\uDC00-\uDFFF]/.test(content[offset] ?? '') && /[\uD800-\uDBFF]/.test(content[offset - 1]))
    throw new SystemReadError('invalid-input', '正文偏移不能位于 Unicode 字符中间')
  const limit = readInteger(query.limit, 12_000, 20_000, 1)
  let end = Math.min(content.length, offset + limit)
  if (end < content.length && end > offset && /[\uD800-\uDBFF]/.test(content[end - 1])) end++
  const encoder = new TextEncoder()
  while (end > offset && encoder.encode(JSON.stringify(content.slice(offset, end))).length > 40 * 1024) {
    end = offset + Math.max(1, Math.floor((end - offset) * 0.8))
  }
  if (end < content.length && end > offset && /[\uD800-\uDBFF]/.test(content[end - 1])) end--
  return {
    content: content.slice(offset, end),
    offset,
    total: content.length,
    revision,
    nextOffset: end < content.length ? end : undefined,
    observedAt: new Date().toISOString(),
  }
}
