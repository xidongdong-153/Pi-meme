import { Children, cloneElement, isValidElement, type ReactNode } from 'react'
import { stripMarkdownClobberPrefix } from '@pi-meme/ui/lib/markdown-html'

// ============================================================================
// YAML Frontmatter
// ============================================================================

export type FrontmatterScalar = string | number | boolean | null
export type FrontmatterValue = FrontmatterScalar | FrontmatterScalar[]

export interface FrontmatterEntry {
  key: string
  value: FrontmatterValue
}

export interface ParsedFrontmatter {
  entries: FrontmatterEntry[]
  body: string
  raw: string
  /** Number of source lines consumed before `body` starts (0-based offset for 1-based line numbers). */
  bodyLineOffset: number
}

const FRONTMATTER_OPEN = /^\uFEFF?---[ \t]*\r?\n/
const FRONTMATTER_CLOSE = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/
const NUMBER_LITERAL = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/

function stripInlineComment(raw: string): string {
  let quote: '"' | "'" | null = null
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]
    if (quote === '"') {
      if (ch === '\\') {
        i += 1
        continue
      }
      if (ch === '"') quote = null
      continue
    }
    if (quote === "'") {
      if (ch === "'" && raw[i + 1] === "'") {
        i += 1
        continue
      }
      if (ch === "'") quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '#' && (i === 0 || /\s/.test(raw[i - 1]))) {
      return raw.slice(0, i).trimEnd()
    }
  }
  return raw.trimEnd()
}

function unquoteScalar(value: string): string | null {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1).replace(/\\(["\\ntr])/g, (_, ch: string) => {
      switch (ch) {
        case 'n':
          return '\n'
        case 't':
          return '\t'
        case 'r':
          return '\r'
        default:
          return ch
      }
    })
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'")
  }
  return null
}

function parseYamlScalar(raw: string): FrontmatterScalar {
  const cleaned = stripInlineComment(raw).trim()
  if (cleaned === '') return ''
  const unquoted = unquoteScalar(cleaned)
  if (unquoted !== null) return unquoted
  if (cleaned === 'null' || cleaned === 'Null' || cleaned === 'NULL' || cleaned === '~') return null
  if (cleaned === 'true' || cleaned === 'True' || cleaned === 'TRUE') return true
  if (cleaned === 'false' || cleaned === 'False' || cleaned === 'FALSE') return false
  if (NUMBER_LITERAL.test(cleaned)) {
    const num = Number(cleaned)
    if (Number.isFinite(num)) return num
  }
  return cleaned
}

function splitInlineSequence(inner: string): string[] {
  const parts: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  let depth = 0
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]
    if (quote === '"') {
      current += ch
      if (ch === '\\' && i + 1 < inner.length) {
        i += 1
        current += inner[i]
      } else if (ch === '"') {
        quote = null
      }
      continue
    }
    if (quote === "'") {
      current += ch
      if (ch === "'" && inner[i + 1] === "'") {
        i += 1
        current += inner[i]
      } else if (ch === "'") {
        quote = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      current += ch
      continue
    }
    if (ch === '[' || ch === '{') {
      depth += 1
      current += ch
      continue
    }
    if (ch === ']' || ch === '}') {
      depth = Math.max(0, depth - 1)
      current += ch
      continue
    }
    if (ch === ',' && depth === 0) {
      parts.push(current.trim())
      current = ''
      continue
    }
    current += ch
  }
  if (current.trim() !== '') parts.push(current.trim())
  return parts
}

function parseInlineArray(raw: string): FrontmatterScalar[] | null {
  const cleaned = stripInlineComment(raw).trim()
  if (!cleaned.startsWith('[') || !cleaned.endsWith(']')) return null
  const inner = cleaned.slice(1, -1).trim()
  if (!inner) return []
  return splitInlineSequence(inner).map((item) => parseYamlScalar(item))
}

function getIndent(line: string): number {
  let count = 0
  while (count < line.length && line[count] === ' ') count += 1
  return count
}

function parseMappingLine(trimmed: string): { key: string; rest: string } | null {
  if (trimmed.startsWith('-')) return null
  let key: string
  let afterKey: string
  if (trimmed.startsWith('"') || trimmed.startsWith("'")) {
    const quote = trimmed[0]
    let end = -1
    for (let i = 1; i < trimmed.length; i += 1) {
      if (quote === '"' && trimmed[i] === '\\') {
        i += 1
        continue
      }
      if (quote === "'" && trimmed[i] === "'" && trimmed[i + 1] === "'") {
        i += 1
        continue
      }
      if (trimmed[i] === quote) {
        end = i
        break
      }
    }
    if (end === -1) return null
    const rawKey = trimmed.slice(0, end + 1)
    const remainder = trimmed.slice(end + 1).trimStart()
    if (!remainder.startsWith(':')) return null
    if (remainder.length > 1 && !/\s/.test(remainder[1])) return null
    key = unquoteScalar(rawKey) ?? rawKey
    afterKey = remainder.slice(1).trim()
  } else {
    const colonIndex = trimmed.indexOf(':')
    if (colonIndex <= 0) return null
    const rawKey = trimmed.slice(0, colonIndex)
    if (rawKey.includes('#')) return null
    const afterColon = trimmed.slice(colonIndex + 1)
    if (afterColon.length > 0 && afterColon[0] !== ' ' && afterColon[0] !== '\t') return null
    key = rawKey.trim()
    afterKey = afterColon.trim()
  }
  if (!key) return null
  return { key, rest: afterKey }
}

function parseYamlBlock(
  lines: string[],
  startIndex: number,
  minIndent: number,
  prefix: string,
): {
  entries: FrontmatterEntry[]
  nextIndex: number
} | null {
  const entries: FrontmatterEntry[] = []
  let i = startIndex

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) {
      i += 1
      continue
    }
    const indent = getIndent(line)
    if (indent < minIndent) break
    if (indent > minIndent) return null

    const parsed = parseMappingLine(trimmed)
    if (!parsed) return null

    const fullKey = prefix ? `${prefix}.${parsed.key}` : parsed.key
    const restNoComment = stripInlineComment(parsed.rest).trim()

    if (restNoComment === '') {
      // Look ahead for block list or nested mapping
      let j = i + 1
      while (j < lines.length && (!lines[j].trim() || lines[j].trim().startsWith('#'))) j += 1

      if (j < lines.length) {
        const nextLine = lines[j]
        const nextIndent = getIndent(nextLine)
        const nextTrimmed = nextLine.trim()

        if (nextIndent >= indent && /^-(?:[ \t]+|$)/.test(nextTrimmed)) {
          const listIndent = nextIndent
          const items: FrontmatterScalar[] = []
          let k = j
          while (k < lines.length) {
            const itemLine = lines[k]
            const itemTrimmed = itemLine.trim()
            if (!itemTrimmed || itemTrimmed.startsWith('#')) {
              k += 1
              continue
            }
            const itemIndent = getIndent(itemLine)
            if (itemIndent < listIndent) break
            if (itemIndent > listIndent || !/^-(?:[ \t]+|$)/.test(itemTrimmed)) break
            const rawItem = itemTrimmed.slice(1).trim()
            items.push(parseYamlScalar(rawItem))
            k += 1
          }
          entries.push({ key: fullKey, value: items })
          i = k
          continue
        }

        if (nextIndent > indent) {
          const nested = parseYamlBlock(lines, j, nextIndent, fullKey)
          if (nested && nested.entries.length > 0) {
            entries.push(...nested.entries)
            i = nested.nextIndex
            continue
          }
          // Fall back to stringifying unrecognized nested block
          const nestedLines: string[] = []
          let k = j
          while (k < lines.length) {
            const subLine = lines[k]
            if (!subLine.trim()) {
              nestedLines.push('')
              k += 1
              continue
            }
            if (getIndent(subLine) <= indent) break
            nestedLines.push(subLine.slice(nextIndent))
            k += 1
          }
          entries.push({ key: fullKey, value: nestedLines.join('\n').trim() })
          i = k
          continue
        }
      }

      entries.push({ key: fullKey, value: null })
      i += 1
      continue
    }

    // Block scalar (|, >, |-, >-, |+, >+)
    if (/^[|>][+-]?$/.test(restNoComment)) {
      const folded = restNoComment.startsWith('>')
      const chomp = restNoComment.endsWith('-') ? 'strip' : restNoComment.endsWith('+') ? 'keep' : 'clip'
      const blockLines: string[] = []
      let blockIndent: number | null = null
      let k = i + 1
      while (k < lines.length) {
        const subLine = lines[k]
        if (!subLine.trim()) {
          blockLines.push('')
          k += 1
          continue
        }
        const subIndent = getIndent(subLine)
        if (subIndent <= indent) break
        if (blockIndent === null) blockIndent = subIndent
        blockLines.push(subLine.slice(Math.min(blockIndent, subIndent)))
        k += 1
      }
      if (chomp !== 'keep') {
        while (blockLines.length > 0 && blockLines[blockLines.length - 1] === '') {
          blockLines.pop()
        }
      }
      const text = folded ? blockLines.join(' ').replace(/\s+/g, ' ').trim() : blockLines.join('\n')
      entries.push({ key: fullKey, value: text })
      i = k
      continue
    }

    const inlineArray = parseInlineArray(parsed.rest)
    if (inlineArray !== null) {
      entries.push({ key: fullKey, value: inlineArray })
      i += 1
      continue
    }

    entries.push({ key: fullKey, value: parseYamlScalar(parsed.rest) })
    i += 1
  }

  return { entries, nextIndex: i }
}

/**
 * 解析并剥离文档开头的 YAML Frontmatter。
 * 若文档开头不是合法的 Frontmatter（如普通分隔线 `---`），返回 `null`。
 */
export function parseFrontmatter(markdown: string): ParsedFrontmatter | null {
  const openMatch = FRONTMATTER_OPEN.exec(markdown)
  if (!openMatch) return null

  const afterOpen = markdown.slice(openMatch[0].length)
  const lines = afterOpen.split(/\r?\n/)

  let closeLineIndex = -1
  for (let i = 0; i < lines.length; i += 1) {
    if (FRONTMATTER_CLOSE.test(`${lines[i]}\n`)) {
      closeLineIndex = i
      break
    }
  }
  if (closeLineIndex === -1) return null

  const yamlLines = lines.slice(0, closeLineIndex)
  const raw = yamlLines.join('\n')

  const parsed = parseYamlBlock(yamlLines, 0, 0, '')
  if (!parsed || parsed.entries.length === 0 || parsed.nextIndex < yamlLines.length) return null

  // Compute exact slice after the closing fence line in original markdown to preserve original line endings
  let offset = openMatch[0].length
  for (let i = 0; i <= closeLineIndex; i += 1) {
    const nlIndex = markdown.indexOf('\n', offset)
    if (nlIndex === -1) {
      offset = markdown.length
      break
    }
    offset = nlIndex + 1
  }

  return {
    entries: parsed.entries,
    body: markdown.slice(offset),
    raw,
    bodyLineOffset: closeLineIndex + 2,
  }
}

const TASK_LIST_LINE = /^([ \t]*(?:>[ \t]*)*(?:[-*+]|\d+[.)])[ \t]+\[)([ xX])(\](?:[ \t]|$).*)$/

/**
 * Flip a GFM task list checkbox at a specific 1-based source line number without altering any other line.
 * Returns `null` if the target line is out of bounds or not a task list item.
 */
export function toggleMarkdownTaskAtLine(markdown: string, lineNumber: number, checked: boolean): string | null {
  if (!Number.isInteger(lineNumber) || lineNumber < 1) return null
  const lines = markdown.split('\n')
  const index = lineNumber - 1
  if (index >= lines.length) return null

  const target = lines[index]
  const hasCr = target.endsWith('\r')
  const cleanLine = hasCr ? target.slice(0, -1) : target
  const match = TASK_LIST_LINE.exec(cleanLine)
  if (!match) return null

  const nextMark = checked ? 'x' : ' '
  if ((match[2] !== ' ') === checked) return markdown

  lines[index] = `${match[1]}${nextMark}${match[3]}${hasCr ? '\r' : ''}`
  return lines.join('\n')
}

// ============================================================================
// Heading Slug & Table of Contents
// ============================================================================

export interface Slugger {
  slug: (text: string) => string
  reset: () => void
}

export interface TocHeading {
  level: 1 | 2 | 3 | 4 | 5 | 6
  text: string
  id: string
}

/**
 * 将标题纯文本转换为稳定的 URL 片段（支持 Unicode / 中英文）。
 */
export function slugifyHeading(text: string): string {
  const slug = text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s_-]+/gu, '')
    .replace(/[\s-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || 'section'
}

/**
 * 创建带自动去重的标题 Slug 生成器。
 * 同名标题依次生成 `foo`、`foo-1`、`foo-2`。
 */
export function createSlugger(): Slugger {
  const counts = new Map<string, number>()
  const used = new Set<string>()
  return {
    slug(text: string): string {
      const base = slugifyHeading(text)
      if (!used.has(base)) {
        used.add(base)
        counts.set(base, 0)
        return base
      }
      let count = (counts.get(base) ?? 0) + 1
      let candidate = `${base}-${count}`
      while (used.has(candidate)) {
        count += 1
        candidate = `${base}-${count}`
      }
      counts.set(base, count)
      used.add(candidate)
      return candidate
    },
    reset(): void {
      counts.clear()
      used.clear()
    },
  }
}

/**
 * 从 ReactNode 子树中提取纯文本，供渲染标题时生成与 TOC 一致的 slug。
 */
export function extractReactNodeText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractReactNodeText).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractReactNodeText(node.props.children)
  }
  return ''
}

/**
 * 剥离标题中的行内 Markdown 语法，保留可读纯文本。
 */
export function stripInlineMarkdown(input: string): string {
  // 1. Protect inline code spans so formatting markers inside code are preserved verbatim
  const codeTokens: string[] = []
  let text = input.replace(/(`+)([\s\S]*?)\1/g, (_, _ticks: string, content: string) => {
    const token = `\uE000CODE${codeTokens.length}\uE001`
    codeTokens.push(content.trim())
    return token
  })

  // 2. Images: ![alt](url) -> alt
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
  text = text.replace(/!\[([^\]]*)\]\[[^\]]*\]/g, '$1')

  // 3. Links: [label](url) / [label][ref] -> label
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  text = text.replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')

  // 4. Autolinks: <https://...> / <mailto:...> -> inner text
  text = text.replace(/<((?:https?:\/\/|mailto:)[^>]+)>/gi, '$1')

  // 5. HTML comments & inline HTML tags (preserve img alt to match HAST extractHastText)
  text = text.replace(/<!--[\s\S]*?-->/g, '')
  text = text.replace(/<img\b[^>]*>/gi, (tag) => {
    const altMatch = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(tag)
    return altMatch ? (altMatch[1] ?? altMatch[2] ?? altMatch[3] ?? '') : ''
  })
  text = text.replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^>]*)?\/?>/g, '')

  // 6. Emphasis & strikethrough (repeat to handle nested formatting like ***bold italic***)
  for (let pass = 0; pass < 3; pass += 1) {
    const next = text
      .replace(/~~([^~]+)~~/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/(^|[^\p{L}\p{N}])__([^_]+)__(?=[^\p{L}\p{N}]|$)/gu, '$1$2')
      .replace(/\*([^*]+)\*/g, '$1')
      .replace(/(^|[^\p{L}\p{N}])_([^_]+)_(?=[^\p{L}\p{N}]|$)/gu, '$1$2')
    if (next === text) break
    text = next
  }

  // 7. Unescape backslash-escaped ASCII punctuation
  text = text.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, '$1')

  // 7b. Decode basic HTML entities outside inline code spans to match HAST extractHastText
  text = decodeBasicHtmlEntities(text)

  // 8. Restore inline code spans
  text = text.replace(/\uE000CODE(\d+)\uE001/g, (_, idx: string) => codeTokens[Number(idx)] ?? '')

  return text.replace(/\s+/g, ' ').trim()
}

function decodeBasicHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
}

function claimUniqueSlug(base: string, used: Set<string>, counts: Map<string, number>): string {
  if (!used.has(base)) {
    used.add(base)
    counts.set(base, 0)
    return base
  }
  let count = (counts.get(base) ?? 0) + 1
  let candidate = `${base}-${count}`
  while (used.has(candidate)) {
    count += 1
    candidate = `${base}-${count}`
  }
  counts.set(base, count)
  used.add(candidate)
  return candidate
}

const HTML_HEADING_OPEN_RE = /<h([1-6])\b([^>]*)>/gi
const HTML_ID_ATTR_RE = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i

/**
 * 扫描 Markdown 正文中的 ATX 标题（`#` ~ `######`）与 HTML `<h1>`–`<h6>` 标题，
 * 跳过 fenced code block、HTML 注释块（`<!-- ... -->`）与 `<pre>...</pre>` 块，
 * 返回与渲染标题 id 一致的目录大纲列表。
 */
export function extractTocHeadings(markdownBody: string): TocHeading[] {
  const lines = markdownBody.split(/\r?\n/)
  const used = new Set<string>()
  const counts = new Map<string, number>()
  const headings: TocHeading[] = []

  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0
  let inComment = false
  let inPre = false
  let pendingHtmlHeading: { level: TocHeading['level']; explicitId?: string; buffer: string } | null = null

  const pushHeading = (level: TocHeading['level'], rawContent: string, explicitId?: string) => {
    const plainText = decodeBasicHtmlEntities(stripInlineMarkdown(rawContent))
    if (!plainText && !explicitId) return
    const text = plainText || explicitId || 'section'
    let id: string
    if (explicitId) {
      const semantic = stripMarkdownClobberPrefix(explicitId.trim()) || 'section'
      used.add(semantic)
      id = semantic
    } else {
      id = claimUniqueSlug(slugifyHeading(text), used, counts)
    }
    headings.push({ level, text, id })
  }

  for (const rawLine of lines) {
    if (fenceChar !== null) {
      const closeMatch = new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}[ \\t]*$`).exec(rawLine)
      if (closeMatch) {
        fenceChar = null
        fenceLen = 0
      }
      continue
    }

    if (!inComment && !inPre && !pendingHtmlHeading) {
      const openFence = /^ {0,3}(`{3,}|~{3,})/.exec(rawLine)
      if (openFence) {
        const char = openFence[1][0] as '`' | '~'
        const info = rawLine.slice(openFence[0].length)
        // CommonMark: backtick fence info string cannot contain backticks
        if (char === '~' || !info.includes('`')) {
          fenceChar = char
          fenceLen = openFence[1].length
          continue
        }
      }
    }

    // Strip HTML comments (single-line and multi-line) before inspecting headings.
    let line = ''
    let cursor = 0
    while (cursor < rawLine.length) {
      if (inComment) {
        const endIdx = rawLine.indexOf('-->', cursor)
        if (endIdx === -1) {
          cursor = rawLine.length
          break
        }
        inComment = false
        cursor = endIdx + 3
        continue
      }
      const startIdx = rawLine.indexOf('<!--', cursor)
      if (startIdx === -1) {
        line += rawLine.slice(cursor)
        break
      }
      line += rawLine.slice(cursor, startIdx)
      inComment = true
      cursor = startIdx + 4
    }

    if (!line.trim()) continue

    // Skip <pre>...</pre> blocks (single-line and multi-line).
    let withoutPre = ''
    let preCursor = 0
    while (preCursor < line.length) {
      if (inPre) {
        const closeMatch = /<\/pre\s*>/i.exec(line.slice(preCursor))
        if (!closeMatch) {
          preCursor = line.length
          break
        }
        inPre = false
        preCursor += closeMatch.index + closeMatch[0].length
        continue
      }
      const openMatch = /<pre\b[^>]*>/i.exec(line.slice(preCursor))
      if (!openMatch) {
        withoutPre += line.slice(preCursor)
        break
      }
      withoutPre += line.slice(preCursor, preCursor + openMatch.index)
      inPre = true
      preCursor += openMatch.index + openMatch[0].length
    }

    if (!withoutPre.trim()) continue

    // Continue accumulating a multi-line HTML heading if active.
    if (pendingHtmlHeading) {
      const closeRe = new RegExp(`</h${pendingHtmlHeading.level}\\s*>`, 'i')
      const closeMatch = closeRe.exec(withoutPre)
      if (!closeMatch) {
        pendingHtmlHeading.buffer += ` ${withoutPre}`
        continue
      }
      pendingHtmlHeading.buffer += ` ${withoutPre.slice(0, closeMatch.index)}`
      pushHeading(pendingHtmlHeading.level, pendingHtmlHeading.buffer, pendingHtmlHeading.explicitId)
      const remainder = withoutPre.slice(closeMatch.index + closeMatch[0].length)
      pendingHtmlHeading = null
      if (!remainder.trim()) continue
      withoutPre = remainder
    }

    const headingMatch = /^ {0,3}(#{1,6})(?:[ \t]+|$)/.exec(withoutPre)
    if (headingMatch) {
      const level = headingMatch[1].length as TocHeading['level']
      let rawText = withoutPre.slice(headingMatch[0].length).trim()
      // Strip optional closing ATX sequence (e.g. `## Title ##`)
      rawText = rawText.replace(/(?:^|[ \t]+)#+[ \t]*$/, '').trim()
      const plainText = stripInlineMarkdown(rawText)
      if (!plainText) continue
      headings.push({
        level,
        text: plainText,
        id: claimUniqueSlug(slugifyHeading(plainText), used, counts),
      })
      continue
    }

    // Extract HTML <h1>-<h6> headings (ignore tags inside inline code spans).
    if (!/<h[1-6]\b/i.test(withoutPre)) continue
    const htmlScanLine = withoutPre.replace(/(`+)[\s\S]*?\1/g, (match) => ' '.repeat(match.length))
    HTML_HEADING_OPEN_RE.lastIndex = 0
    let htmlMatch = HTML_HEADING_OPEN_RE.exec(htmlScanLine)
    while (htmlMatch) {
      const level = Number(htmlMatch[1]) as TocHeading['level']
      const attrs = htmlMatch[2] ?? ''
      const idMatch = HTML_ID_ATTR_RE.exec(attrs)
      const explicitId = idMatch ? (idMatch[1] ?? idMatch[2] ?? idMatch[3]) : undefined
      const afterOpen = htmlMatch.index + htmlMatch[0].length
      const closeRe = new RegExp(`</h${level}\\s*>`, 'i')
      const restScan = htmlScanLine.slice(afterOpen)
      const closeMatch = closeRe.exec(restScan)
      if (!closeMatch) {
        pendingHtmlHeading = { level, explicitId, buffer: withoutPre.slice(afterOpen) }
        break
      }
      pushHeading(level, withoutPre.slice(afterOpen, afterOpen + closeMatch.index), explicitId)
      HTML_HEADING_OPEN_RE.lastIndex = afterOpen + closeMatch.index + closeMatch[0].length
      htmlMatch = HTML_HEADING_OPEN_RE.exec(htmlScanLine)
    }
  }

  return headings
}

// ============================================================================
// Workspace Relative Path & Link Classification
// ============================================================================

export type ExternalLinkProtocol = 'http:' | 'https:' | 'mailto:' | 'tel:'

export type ClassifiedMarkdownLink =
  | { kind: 'anchor'; href: string; hash: string }
  | { kind: 'external'; href: string; protocol: ExternalLinkProtocol }
  | { kind: 'data'; href: string }
  | { kind: 'workspace'; href: string; path: string; hash?: string }
  | { kind: 'invalid'; href: string; reason: string }

const ALLOWED_EXTERNAL_PROTOCOLS = new Set<ExternalLinkProtocol>(['http:', 'https:', 'mailto:', 'tel:'])
const FORBIDDEN_WORKSPACE_PATH_CHARS = /[\\:\0]/

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

function safeDecodeURIComponent(value: string): string | null {
  try {
    return decodeURIComponent(value)
  } catch {
    return null
  }
}

/**
 * 将相对于当前文档的路径规范化为工作区根目录下的 POSIX 相对路径。
 * 越出工作区根目录或包含 Host `target()` 拒绝的非法字符时返回 `null`。
 */
export function resolveWorkspaceRelativePath(currentFilePath: string, targetPath: string): string | null {
  const trimmed = targetPath.trim()
  if (!trimmed || hasControlChars(trimmed)) return null

  const withoutHash = trimmed.split('#', 1)[0] ?? ''
  const withoutQuery = withoutHash.split('?', 1)[0] ?? ''
  if (!withoutQuery) return null

  const decoded = safeDecodeURIComponent(withoutQuery)
  if (decoded === null || !decoded || hasControlChars(decoded) || FORBIDDEN_WORKSPACE_PATH_CHARS.test(decoded)) {
    return null
  }

  const isRootRelative = decoded.startsWith('/')
  const stack: string[] = []

  if (!isRootRelative) {
    const currentNormalized = currentFilePath.replace(/^\/+/, '')
    const currentParts = currentNormalized.split('/').filter(Boolean)
    // Pop filename to obtain parent directory segments
    currentParts.pop()
    for (const part of currentParts) {
      if (part === '.' || part === '') continue
      if (part === '..') {
        if (stack.length === 0) return null
        stack.pop()
      } else {
        stack.push(part)
      }
    }
  }

  const targetParts = (isRootRelative ? decoded.slice(1) : decoded).split('/')
  for (const part of targetParts) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      if (stack.length === 0) return null
      stack.pop()
      continue
    }
    stack.push(part)
  }

  if (stack.length === 0) return null

  const resolved = stack.join('/')
  if (resolved.startsWith('/') || FORBIDDEN_WORKSPACE_PATH_CHARS.test(resolved) || stack.includes('..')) {
    return null
  }
  return resolved
}

/**
 * 对 Markdown 中的 `href` / `src` 进行安全分类与工作区相对路径解析。
 */
export function classifyMarkdownLink(href: string | undefined | null, currentFilePath: string): ClassifiedMarkdownLink {
  const raw = typeof href === 'string' ? href.trim() : ''
  if (!raw) return { kind: 'invalid', href: '', reason: 'empty' }

  if (hasControlChars(raw)) {
    return { kind: 'invalid', href: raw, reason: 'unsafe-characters' }
  }

  if (raw.startsWith('#')) {
    const rawHash = raw.slice(1)
    const hash = safeDecodeURIComponent(rawHash) ?? rawHash
    return { kind: 'anchor', href: raw, hash }
  }

  if (raw.startsWith('//')) {
    return { kind: 'invalid', href: raw, reason: 'protocol-relative-url' }
  }

  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(raw)
  if (schemeMatch) {
    const protocol = `${schemeMatch[1].toLowerCase()}:`
    if (protocol === 'data:') {
      return { kind: 'data', href: raw }
    }
    if (ALLOWED_EXTERNAL_PROTOCOLS.has(protocol as ExternalLinkProtocol)) {
      if (protocol === 'http:' || protocol === 'https:') {
        try {
          const parsed = new URL(raw)
          if (parsed.protocol !== protocol) {
            return { kind: 'invalid', href: raw, reason: 'malformed-url' }
          }
        } catch {
          return { kind: 'invalid', href: raw, reason: 'malformed-url' }
        }
      } else if (raw.length <= protocol.length) {
        return { kind: 'invalid', href: raw, reason: 'malformed-url' }
      }
      return { kind: 'external', href: raw, protocol: protocol as ExternalLinkProtocol }
    }
    return { kind: 'invalid', href: raw, reason: `unsupported-protocol:${protocol}` }
  }

  const hashIndex = raw.indexOf('#')
  const pathPart = hashIndex === -1 ? raw : raw.slice(0, hashIndex)
  const rawHash = hashIndex === -1 ? undefined : raw.slice(hashIndex + 1)

  const resolvedPath = resolveWorkspaceRelativePath(currentFilePath, pathPart)
  if (!resolvedPath) {
    return { kind: 'invalid', href: raw, reason: 'invalid-workspace-path' }
  }

  if (rawHash !== undefined) {
    const hash = safeDecodeURIComponent(rawHash) ?? rawHash
    return { kind: 'workspace', href: raw, path: resolvedPath, hash }
  }

  return { kind: 'workspace', href: raw, path: resolvedPath }
}

// ============================================================================
// GitHub Alerts
// ============================================================================

export type MarkdownAlertType = 'note' | 'tip' | 'important' | 'warning' | 'caution'

export interface ParsedMarkdownAlert {
  type: MarkdownAlertType
  children: ReactNode[]
}

const ALERT_MARKER = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]*\r?\n|[ \t]+|$)/i

function isWhitespaceText(node: ReactNode): boolean {
  return typeof node === 'string' && node.trim() === ''
}

/**
 * 识别 blockquote 首段的 GitHub-style alert 标记（`[!NOTE]`、`[!TIP]`、`[!IMPORTANT]`、`[!WARNING]`、`[!CAUTION]`），
 * 返回 alert 类型与去除标记后的子节点列表。
 */
export function parseMarkdownAlert(children: ReactNode): ParsedMarkdownAlert | null {
  const kids = Children.toArray(children)
  if (kids.length === 0) return null

  const firstIndex = kids.findIndex((kid) => !isWhitespaceText(kid))
  if (firstIndex === -1) return null

  const first = kids[firstIndex]
  if (!isValidElement<{ children?: ReactNode }>(first)) return null

  const paragraphChildren = Children.toArray(first.props.children)
  if (paragraphChildren.length === 0) return null

  const firstText = typeof paragraphChildren[0] === 'string' ? paragraphChildren[0] : null
  if (!firstText) return null

  const match = ALERT_MARKER.exec(firstText)
  if (!match) return null

  const type = match[1].toLowerCase() as MarkdownAlertType
  const remainingText = firstText.slice(match[0].length)

  let nextParagraphChildren: ReactNode[]
  if (remainingText) {
    nextParagraphChildren = [remainingText, ...paragraphChildren.slice(1)]
  } else {
    const rest = paragraphChildren.slice(1)
    if (rest.length > 0 && isValidElement(rest[0]) && rest[0].type === 'br') {
      const afterBr = rest.slice(1)
      if (typeof afterBr[0] === 'string') {
        const trimmedLeadingNewline = afterBr[0].replace(/^\r?\n/, '')
        nextParagraphChildren = trimmedLeadingNewline ? [trimmedLeadingNewline, ...afterBr.slice(1)] : afterBr.slice(1)
      } else {
        nextParagraphChildren = afterBr
      }
    } else {
      nextParagraphChildren = rest
    }
  }

  const trailingKids = kids.slice(firstIndex + 1)
  const hasParagraphContent = nextParagraphChildren.some((node) => !isWhitespaceText(node))

  if (hasParagraphContent) {
    return {
      type,
      children: [cloneElement(first, undefined, ...nextParagraphChildren), ...trailingKids],
    }
  }

  const firstTrailingNonWhitespace = trailingKids.findIndex((kid) => !isWhitespaceText(kid))
  return {
    type,
    children: firstTrailingNonWhitespace === -1 ? [] : trailingKids.slice(firstTrailingNonWhitespace),
  }
}
