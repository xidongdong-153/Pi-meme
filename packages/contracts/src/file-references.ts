import type { WorkspaceRef } from './app-host'

export const FILE_REFERENCE_SNIPPET_MAX_BYTES = 8 * 1024
export const FILE_REFERENCE_SNIPPET_MAX_LINES = 200
export const FILE_REFERENCE_INLINE_MAX_LINES = 20
export const MAX_COMPOSER_FILE_REFERENCES = 32
export const MAX_FILE_REFERENCES_BLOCK_BYTES = 512 * 1024
export const PERSISTED_FILE_REFERENCE_SNIPPET_MAX_BYTES = 32 * 1024

export const fileReferencesHeading = '代码引用（请按需读取）：'

export type FileReferenceSource = 'code' | 'markdown' | 'diff' | 'file'

export type FileSelectionInput = {
  /** 来源工作区/会话（含 hostId），用于跨会话/远程隔离与点击跳回。 */
  root: WorkspaceRef
  /** 相对于 root 的 POSIX 路径；独立预览来源时为原始路径。 */
  path: string
  /** 区分工作区文件面板与独立 LinkedFilePanel 跳回路由。 */
  pathScope?: 'workspace' | 'linked'
  /** 引用来源视图。 */
  source: FileReferenceSource
  /** 1-based 起始行（闭区间；省略时表示整文件或 Markdown 标题）。 */
  startLine?: number
  /** 1-based 结束行（闭区间；单行时可省略或等于 startLine）。 */
  endLine?: number
  /** Markdown 预览态标题锚点。 */
  headingId?: string
  /** Diff 视图来源侧，与 git-diff-viewer 的 before/after 命名一致。 */
  side?: 'before' | 'after'
  /** 选区文本快照（单条上限 8 KiB / 200 行）。 */
  snippet?: string
  /** snippet 是否因超长被截断。 */
  truncated?: boolean
  /** 采集时的文件版本标识（若 Host 提供）。 */
  revision?: string
  /** 是否采集自未保存缓冲。 */
  dirty?: boolean
}

export type FileCodeReference = FileSelectionInput & {
  /** 客户端生成的稳定标识（crypto.randomUUID），不以时间戳作标识。 */
  id: string
  /** 采集时间（ISO 字符串，仅作辅助信息）。 */
  capturedAt: string
  /** 仅在序列化用户消息块中携带，表示相对于正文 UTF-16 字符的穿插偏移。 */
  offset?: number
}

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

export function workspaceRootKey(root: WorkspaceRef): string {
  const scope = 'sessionId' in root ? ['session', root.sessionId] : ['project', root.projectId]
  return JSON.stringify([root.hostId, ...scope])
}

export function sameWorkspaceRoot(a: WorkspaceRef, b: WorkspaceRef): boolean {
  if (a.hostId !== b.hostId) return false
  if ('sessionId' in a && 'sessionId' in b) return a.sessionId === b.sessionId
  if ('projectId' in a && 'projectId' in b) return a.projectId === b.projectId
  return false
}

export function fileReferenceBasename(path: string): string {
  const cleaned = path.replace(/[\\/]+$/, '')
  const index = Math.max(cleaned.lastIndexOf('/'), cleaned.lastIndexOf('\\'))
  return index >= 0 ? cleaned.slice(index + 1) : cleaned || path
}

export function fileReferenceLocationLabel(
  ref: Pick<FileSelectionInput, 'startLine' | 'endLine' | 'headingId' | 'side'>,
): string {
  if (ref.startLine !== undefined) {
    const end = ref.endLine !== undefined && ref.endLine > ref.startLine ? ref.endLine : ref.startLine
    const linePart = end > ref.startLine ? `#L${ref.startLine}-L${end}` : `#L${ref.startLine}`
    return ref.side === 'before' ? `${linePart}（改前）` : linePart
  }
  if (ref.headingId) return `#${ref.headingId}`
  return ''
}

export function formatFileReferenceLabel(
  ref: Pick<FileSelectionInput, 'path' | 'startLine' | 'endLine' | 'headingId' | 'side'>,
): string {
  const name = fileReferenceBasename(ref.path)
  const location = fileReferenceLocationLabel(ref)
  return location ? `${name} ${location}` : name
}

export function formatFileReferenceFullLabel(
  ref: Pick<FileSelectionInput, 'path' | 'startLine' | 'endLine' | 'headingId' | 'side'>,
): string {
  const location = fileReferenceLocationLabel(ref)
  return location ? `${ref.path} ${location}` : ref.path
}

export function formatFileReferenceClipboardText(
  ref: Pick<FileSelectionInput, 'path' | 'startLine' | 'endLine' | 'headingId'>,
): string {
  if (ref.startLine !== undefined) {
    const end = ref.endLine !== undefined && ref.endLine > ref.startLine ? ref.endLine : ref.startLine
    const suffix = end > ref.startLine ? `#L${ref.startLine}-L${end}` : `#L${ref.startLine}`
    return `@"${ref.path}${suffix}"`
  }
  if (ref.headingId) return `@"${ref.path}#${ref.headingId}"`
  return `@"${ref.path}"`
}

export function fileReferenceDedupKey(
  ref: Pick<FileSelectionInput, 'root' | 'path' | 'pathScope' | 'startLine' | 'endLine' | 'headingId' | 'side'>,
): string {
  const start = ref.startLine
  const end = start !== undefined ? (ref.endLine !== undefined && ref.endLine > start ? ref.endLine : start) : undefined
  return JSON.stringify([
    workspaceRootKey(ref.root),
    ref.pathScope ?? 'workspace',
    ref.path,
    start ?? null,
    end ?? null,
    ref.headingId ?? null,
    ref.side ?? null,
  ])
}

export function truncateFileReferenceSnippet(snippet: string): { snippet: string; truncated: boolean } {
  let truncated = false
  const lines = snippet.split(/\r?\n/)
  let value = snippet
  if (lines.length > FILE_REFERENCE_SNIPPET_MAX_LINES) {
    value = lines.slice(0, FILE_REFERENCE_SNIPPET_MAX_LINES).join('\n')
    truncated = true
  }
  const encoded = textEncoder.encode(value)
  if (encoded.byteLength > FILE_REFERENCE_SNIPPET_MAX_BYTES) {
    let sliceEnd = FILE_REFERENCE_SNIPPET_MAX_BYTES
    while (sliceEnd > 0 && (encoded[sliceEnd]! & 0xc0) === 0x80) sliceEnd -= 1
    value = textDecoder.decode(encoded.subarray(0, sliceEnd))
    truncated = true
  }
  return { snippet: value, truncated }
}

export function shouldInlineFileReferenceSnippet(
  ref: Pick<FileSelectionInput, 'dirty' | 'side' | 'startLine' | 'endLine' | 'snippet'>,
): boolean {
  if (!ref.snippet) return false
  if (ref.dirty === true || ref.side !== undefined) return true
  if (ref.startLine !== undefined) {
    const end = ref.endLine !== undefined && ref.endLine > ref.startLine ? ref.endLine : ref.startLine
    return end - ref.startLine + 1 <= FILE_REFERENCE_INLINE_MAX_LINES
  }
  return ref.snippet.split(/\r?\n/).length <= FILE_REFERENCE_INLINE_MAX_LINES
}

export function createFileCodeReference(input: FileSelectionInput): FileCodeReference {
  const normalizedStart =
    typeof input.startLine === 'number' && Number.isSafeInteger(input.startLine) && input.startLine >= 1
      ? input.startLine
      : undefined
  const normalizedEnd =
    normalizedStart !== undefined
      ? typeof input.endLine === 'number' && Number.isSafeInteger(input.endLine) && input.endLine >= normalizedStart
        ? input.endLine
        : normalizedStart
      : undefined
  const clipped = input.snippet !== undefined ? truncateFileReferenceSnippet(input.snippet) : undefined
  return {
    id: crypto.randomUUID(),
    root: input.root,
    path: input.path,
    ...(input.pathScope ? { pathScope: input.pathScope } : {}),
    source: input.source,
    ...(normalizedStart !== undefined ? { startLine: normalizedStart, endLine: normalizedEnd } : {}),
    ...(input.headingId ? { headingId: input.headingId } : {}),
    ...(input.side ? { side: input.side } : {}),
    ...(clipped && clipped.snippet.length > 0
      ? { snippet: clipped.snippet, ...(clipped.truncated || input.truncated ? { truncated: true } : {}) }
      : {}),
    ...(input.revision !== undefined ? { revision: input.revision } : {}),
    ...(input.dirty ? { dirty: true } : {}),
    capturedAt: new Date().toISOString(),
  }
}

export function isValidWorkspaceRef(value: unknown): value is WorkspaceRef {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (typeof record.hostId !== 'string' || !record.hostId) return false
  if (typeof record.sessionId === 'string' && record.sessionId.length > 0) return true
  if (typeof record.projectId === 'string' && record.projectId.length > 0) return true
  return false
}

const validSources = new Set<FileReferenceSource>(['code', 'markdown', 'diff', 'file'])

export function isValidFileCodeReference(value: unknown): value is FileCodeReference {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (typeof record.id !== 'string' || !record.id || record.id.length > 128) return false
  if (!isValidWorkspaceRef(record.root)) return false
  if (typeof record.path !== 'string' || !record.path || /[\r\n\0]/.test(record.path) || record.path.length > 4096)
    return false
  if (record.pathScope !== undefined && record.pathScope !== 'workspace' && record.pathScope !== 'linked') return false
  if (typeof record.source !== 'string' || !validSources.has(record.source as FileReferenceSource)) return false
  if (record.startLine !== undefined) {
    if (typeof record.startLine !== 'number' || !Number.isSafeInteger(record.startLine) || record.startLine < 1)
      return false
  }
  if (record.endLine !== undefined) {
    if (
      typeof record.endLine !== 'number' ||
      !Number.isSafeInteger(record.endLine) ||
      record.endLine < 1 ||
      (record.startLine !== undefined && record.endLine < (record.startLine as number))
    )
      return false
  }
  if (record.startLine === undefined && record.endLine !== undefined) return false
  if (record.headingId !== undefined && (typeof record.headingId !== 'string' || record.headingId.length > 1024))
    return false
  if (record.side !== undefined && record.side !== 'before' && record.side !== 'after') return false
  if (
    record.snippet !== undefined &&
    (typeof record.snippet !== 'string' ||
      textEncoder.encode(record.snippet).byteLength > FILE_REFERENCE_SNIPPET_MAX_BYTES)
  )
    return false
  if (record.truncated !== undefined && typeof record.truncated !== 'boolean') return false
  if (record.revision !== undefined && (typeof record.revision !== 'string' || record.revision.length > 512))
    return false
  if (record.dirty !== undefined && typeof record.dirty !== 'boolean') return false
  if (typeof record.capturedAt !== 'string' || !record.capturedAt || record.capturedAt.length > 64) return false
  if (
    record.offset !== undefined &&
    (typeof record.offset !== 'number' || !Number.isInteger(record.offset) || record.offset < 0)
  )
    return false
  return true
}

/** 序列化代码引用结尾块；按决策 #4 按需内联 snippet，按决策 #2 附带正文 UTF-16 offset。 */
export function fileReferencesBlockText(
  references: readonly FileCodeReference[],
  resolveOffset?: (ref: FileCodeReference) => number | undefined,
): string {
  if (!references.length) return ''
  const serialized = references.slice(0, MAX_COMPOSER_FILE_REFERENCES).map((ref) => {
    const includeSnippet = shouldInlineFileReferenceSnippet(ref)
    const offset = resolveOffset ? resolveOffset(ref) : ref.offset
    const entry: FileCodeReference = {
      id: ref.id,
      root: ref.root,
      path: ref.path,
      ...(ref.pathScope ? { pathScope: ref.pathScope } : {}),
      source: ref.source,
      ...(ref.startLine !== undefined ? { startLine: ref.startLine, endLine: ref.endLine ?? ref.startLine } : {}),
      ...(ref.headingId ? { headingId: ref.headingId } : {}),
      ...(ref.side ? { side: ref.side } : {}),
      ...(includeSnippet && ref.snippet !== undefined
        ? { snippet: ref.snippet, ...(ref.truncated ? { truncated: true } : {}) }
        : {}),
      ...(ref.revision !== undefined ? { revision: ref.revision } : {}),
      ...(ref.dirty ? { dirty: true } : {}),
      capturedAt: ref.capturedAt,
      ...(offset !== undefined && Number.isInteger(offset) && offset >= 0 ? { offset } : {}),
    }
    return entry
  })
  return `${fileReferencesHeading}\n${JSON.stringify(serialized)}`
}

/** 从正文末尾剥离严格合法的代码引用块；任何格式不符时保留原文不丢失消息。 */
export function parseFileReferencesBlock(text: string): { text: string; references: FileCodeReference[] } {
  const unchanged = { text, references: [] as FileCodeReference[] }
  const needle = `${fileReferencesHeading}\n`
  const start = text.lastIndexOf(needle)
  if (start < 0 || (start > 0 && text.slice(start - 2, start) !== '\n\n')) return unchanged
  const rawPayload = text.slice(start + needle.length)
  if (rawPayload.length > MAX_FILE_REFERENCES_BLOCK_BYTES) return unchanged
  try {
    const parsed: unknown = JSON.parse(rawPayload)
    if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > MAX_COMPOSER_FILE_REFERENCES) return unchanged
    const references: FileCodeReference[] = []
    for (const item of parsed) {
      if (!isValidFileCodeReference(item)) return unchanged
      references.push(item)
    }
    return {
      text: start === 0 ? '' : text.slice(0, start - 2),
      references,
    }
  } catch {
    return unchanged
  }
}

/** 将代码引用结尾块替换为可读短摘要，供消息复制与会话大纲使用。 */
export function fileReferenceSummaryText(text: string): string {
  const parsed = parseFileReferencesBlock(text)
  if (!parsed.references.length) return text
  const summary = parsed.references.map((ref) => formatFileReferenceLabel(ref)).join(', ')
  return [parsed.text.trim(), summary].filter(Boolean).join(' ')
}

/** 限制持久化到 localStorage 的 snippet 总预算，保留非 dirty 外的核心定位信息。 */
export function compactFileReferencesForStorage(
  references: readonly FileCodeReference[],
  maxSnippetBytes = PERSISTED_FILE_REFERENCE_SNIPPET_MAX_BYTES,
): FileCodeReference[] {
  let remaining = maxSnippetBytes
  const keepSnippet = new Set<string>()
  // 优先保留未保存缓冲的 snippet
  for (const ref of references) {
    if (!ref.dirty || !ref.snippet) continue
    const size = textEncoder.encode(ref.snippet).byteLength
    if (size <= remaining) {
      keepSnippet.add(ref.id)
      remaining -= size
    }
  }
  for (const ref of references) {
    if (ref.dirty || !ref.snippet) continue
    const size = textEncoder.encode(ref.snippet).byteLength
    if (size <= remaining) {
      keepSnippet.add(ref.id)
      remaining -= size
    }
  }
  return references.map((ref) => {
    if (!ref.snippet || keepSnippet.has(ref.id)) return ref
    const { snippet: _snippet, truncated: _truncated, ...rest } = ref
    return rest
  })
}
