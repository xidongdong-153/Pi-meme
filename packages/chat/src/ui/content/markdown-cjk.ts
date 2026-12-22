export const CJK_EMPHASIS_SENTINEL = '\uE000'

type MdastNode = {
  type: string
  value?: string
  url?: string
  title?: string | null
  alt?: string | null
  label?: string | null
  identifier?: string
  children?: MdastNode[]
}

const CJK_CHAR = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
const UNICODE_PUNCT = /[\p{P}\p{S}]/u
const CJK_PUNCT = /[\u3000-\u303F\uFF01-\uFF0F\uFF1A-\uFF20\uFF3B-\uFF40\uFF5B-\uFF65\u2010-\u2027\u2030-\u205E]/u
const WHITESPACE = /\s/
const REF_DEF_START = /^ {0,3}\[[^\]\n]+\]:[ \t]*/
const ENCODED_SENTINEL = /%ee%80%80/gi

function isCjk(char: string | undefined): boolean {
  return Boolean(char && CJK_CHAR.test(char))
}

function isPunct(char: string | undefined): boolean {
  return Boolean(char && UNICODE_PUNCT.test(char))
}

function isCjkPunct(char: string | undefined): boolean {
  return Boolean(char && CJK_PUNCT.test(char))
}

function isWordChar(char: string | undefined): boolean {
  return Boolean(char && !WHITESPACE.test(char) && !UNICODE_PUNCT.test(char))
}

/**
 * 跳过行内链接/图片的目标部分 `](...)`，支持嵌套括号、`<...>` 目标和引号标题。
 * 若未正常闭合则返回 -1。
 */
function scanLinkDestinationEnd(markdown: string, openParenIndex: number): number {
  const len = markdown.length
  let i = openParenIndex + 1
  let depth = 1
  let inAngle = false
  let quote: '"' | "'" | null = null

  while (i < len) {
    const ch = markdown[i]
    if (ch === '\\' && i + 1 < len) {
      i += 2
      continue
    }
    if (ch === '\n' && markdown[i + 1] === '\n') {
      return -1
    }
    if (quote) {
      if (ch === quote) quote = null
      i += 1
      continue
    }
    if (inAngle) {
      if (ch === '>') inAngle = false
      else if (ch === '\n') return -1
      i += 1
      continue
    }
    if (ch === '<' && depth === 1 && markdown.slice(openParenIndex + 1, i).trim() === '') {
      inAngle = true
      i += 1
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      i += 1
      continue
    }
    if (ch === '(') {
      depth += 1
    } else if (ch === ')') {
      depth -= 1
      if (depth === 0) return i + 1
    }
    i += 1
  }
  return -1
}

/**
 * 跳过裸链接 `https://...` / `http://...`，保留成对括号，遇到空白、尖括号、引号或未配对右括号停止。
 */
function scanBareUrlEnd(markdown: string, start: number): number {
  const len = markdown.length
  let i = start
  let parenDepth = 0

  while (i < len) {
    const ch = markdown[i]
    if (WHITESPACE.test(ch) || ch === '<' || ch === '>' || ch === '"' || ch === "'") {
      break
    }
    if (ch === '(') {
      parenDepth += 1
    } else if (ch === ')') {
      if (parenDepth === 0) break
      parenDepth -= 1
    }
    i += 1
  }
  return i
}

/**
 * CommonMark 的左右侧翼规则在中文字符与中/英文标点相邻时容易导致加粗/斜体/删除线失效
 * （例如 `中文**（括号）**中文`、`**附件（4 个）**说明`、`共**3个（含附件）**文件`）。
 * 在代码块、行内代码与链接 URL 之外，于这类边界插入私有区哨兵字符，解析后由 `remarkStripSentinel` 移除。
 */
export function normalizeCjkEmphasis(markdown: string): { text: string; hasSentinel: boolean } {
  if (!markdown.includes('*') && !markdown.includes('~')) {
    return { text: markdown, hasSentinel: false }
  }

  let out = ''
  let hasSentinel = false
  let i = 0
  const len = markdown.length
  let atLineStart = true
  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0
  let inlineCodeTicks = 0

  while (i < len) {
    if (atLineStart && inlineCodeTicks === 0) {
      let indent = 0
      while (i + indent < len && indent < 3 && markdown[i + indent] === ' ') {
        indent += 1
      }
      const ch = markdown[i + indent]
      if (ch === '`' || ch === '~') {
        let run = 0
        while (i + indent + run < len && markdown[i + indent + run] === ch) {
          run += 1
        }
        if (run >= 3) {
          let lineEnd = markdown.indexOf('\n', i + indent + run)
          if (lineEnd === -1) lineEnd = len
          else lineEnd += 1
          const restOfLine = markdown.slice(i + indent + run, lineEnd)
          if (fenceChar === null) {
            if (ch === '~' || !restOfLine.includes('`')) {
              fenceChar = ch
              fenceLen = run
              out += markdown.slice(i, lineEnd)
              i = lineEnd
              atLineStart = true
              continue
            }
          } else if (fenceChar === ch && run >= fenceLen && restOfLine.trim() === '') {
            fenceChar = null
            fenceLen = 0
            out += markdown.slice(i, lineEnd)
            i = lineEnd
            atLineStart = true
            continue
          }
        }
      }

      // 跳过引用式链接定义整行：`[id]: https://...`
      if (fenceChar === null) {
        let lineEnd = markdown.indexOf('\n', i)
        if (lineEnd === -1) lineEnd = len
        else lineEnd += 1
        const line = markdown.slice(i, lineEnd)
        if (REF_DEF_START.test(line)) {
          out += line
          i = lineEnd
          atLineStart = true
          continue
        }
      }
    }

    if (fenceChar !== null) {
      let lineEnd = markdown.indexOf('\n', i)
      if (lineEnd === -1) lineEnd = len
      else lineEnd += 1
      out += markdown.slice(i, lineEnd)
      i = lineEnd
      atLineStart = true
      continue
    }

    const ch = markdown[i]

    if (ch === '\n') {
      out += ch
      i += 1
      atLineStart = true
      continue
    }
    atLineStart = false

    // 反斜杠转义（仅在行内代码外生效）
    if (inlineCodeTicks === 0 && ch === '\\' && i + 1 < len) {
      out += markdown.slice(i, i + 2)
      i += 2
      continue
    }

    // 行内代码跨度
    if (ch === '`') {
      let run = 0
      while (i + run < len && markdown[i + run] === '`') {
        run += 1
      }
      if (inlineCodeTicks === 0) {
        // 仅当后文存在同长度闭合反引号时才进入行内代码，避免未闭合反引号吞掉整段文本
        let probe = i + run
        let foundClosing = false
        while (probe < len) {
          if (markdown[probe] === '`') {
            let closeRun = 0
            while (probe + closeRun < len && markdown[probe + closeRun] === '`') {
              closeRun += 1
            }
            if (closeRun === run) {
              foundClosing = true
              break
            }
            probe += closeRun
          } else {
            probe += 1
          }
        }
        if (foundClosing) {
          inlineCodeTicks = run
        }
      } else if (run === inlineCodeTicks) {
        inlineCodeTicks = 0
      }
      out += markdown.slice(i, i + run)
      i += run
      continue
    }

    if (inlineCodeTicks > 0) {
      out += ch
      i += 1
      continue
    }

    // 跳过行内链接/图片的目标 `](...)`
    if (ch === ']' && markdown[i + 1] === '(') {
      const destEnd = scanLinkDestinationEnd(markdown, i + 1)
      if (destEnd !== -1) {
        out += markdown.slice(i, destEnd)
        i = destEnd
        continue
      }
    }

    // 跳过尖括号自动链接 `<https://...>` / `<http://...>` / `<mailto:...>`
    if (ch === '<' && /^<(?:[a-z][a-z0-9+.-]{1,31}:[^\s<>]+|[^\s<>@]+@[^\s<>@]+)>/i.test(markdown.slice(i))) {
      const closeIndex = markdown.indexOf('>', i + 1)
      if (closeIndex !== -1) {
        out += markdown.slice(i, closeIndex + 1)
        i = closeIndex + 1
        continue
      }
    }

    // 跳过裸链接 `https://...` / `http://...`
    if (
      (ch === 'h' || ch === 'H') &&
      (markdown.slice(i, i + 8).toLowerCase() === 'https://' || markdown.slice(i, i + 7).toLowerCase() === 'http://')
    ) {
      const urlEnd = scanBareUrlEnd(markdown, i)
      out += markdown.slice(i, urlEnd)
      i = urlEnd
      continue
    }

    if (ch === '*' || ch === '~') {
      let run = 0
      while (i + run < len && markdown[i + run] === ch) {
        run += 1
      }
      const token = markdown.slice(i, i + run)
      const validRun = ch === '*' || run === 1 || run === 2
      if (validRun) {
        const prev = i > 0 ? markdown[i - 1] : undefined
        const next = i + run < len ? markdown[i + run] : undefined

        // 闭合边界：标点 + 分隔符 + 词字符（其中至少一侧为 CJK 或 CJK 标点）
        const needsBefore = isPunct(prev) && isWordChar(next) && (isCjk(next) || isCjkPunct(prev))
        // 开启边界：词字符 + 分隔符 + 标点（其中至少一侧为 CJK 或 CJK 标点）
        const needsAfter = isWordChar(prev) && isPunct(next) && (isCjk(prev) || isCjkPunct(next))

        if (needsBefore) {
          out += CJK_EMPHASIS_SENTINEL
          hasSentinel = true
        }
        out += token
        if (needsAfter) {
          out += CJK_EMPHASIS_SENTINEL
          hasSentinel = true
        }
      } else {
        out += token
      }
      i += run
      continue
    }

    out += ch
    i += 1
  }

  return { text: out, hasSentinel }
}

function stripSentinelFromTree(node: MdastNode) {
  if (typeof node.value === 'string' && node.value.includes(CJK_EMPHASIS_SENTINEL)) {
    node.value = node.value.replaceAll(CJK_EMPHASIS_SENTINEL, '')
  }
  if (typeof node.url === 'string') {
    if (node.url.includes(CJK_EMPHASIS_SENTINEL)) {
      node.url = node.url.replaceAll(CJK_EMPHASIS_SENTINEL, '')
    }
    if (node.url.includes('%')) {
      node.url = node.url.replaceAll(ENCODED_SENTINEL, '')
    }
  }
  if (typeof node.title === 'string' && node.title.includes(CJK_EMPHASIS_SENTINEL)) {
    node.title = node.title.replaceAll(CJK_EMPHASIS_SENTINEL, '')
  }
  if (typeof node.alt === 'string' && node.alt.includes(CJK_EMPHASIS_SENTINEL)) {
    node.alt = node.alt.replaceAll(CJK_EMPHASIS_SENTINEL, '')
  }
  if (typeof node.label === 'string' && node.label.includes(CJK_EMPHASIS_SENTINEL)) {
    node.label = node.label.replaceAll(CJK_EMPHASIS_SENTINEL, '')
  }
  if (typeof node.identifier === 'string' && node.identifier.includes(CJK_EMPHASIS_SENTINEL)) {
    node.identifier = node.identifier.replaceAll(CJK_EMPHASIS_SENTINEL, '')
  }
  if (node.children) {
    for (const child of node.children) {
      stripSentinelFromTree(child)
    }
  }
}

export function remarkStripSentinel() {
  return (tree: MdastNode) => {
    stripSentinelFromTree(tree)
  }
}

function splitSingleLineBreaks(node: MdastNode) {
  if (!node.children || node.children.length === 0) return

  const nextChildren: MdastNode[] = []
  let changed = false

  for (const child of node.children) {
    if (child.type === 'text' && typeof child.value === 'string' && child.value.includes('\n')) {
      changed = true
      const lines = child.value.split(/\r?\n/)
      for (let index = 0; index < lines.length; index += 1) {
        if (index > 0) {
          nextChildren.push({ type: 'break' })
        }
        if (lines[index].length > 0) {
          nextChildren.push({ type: 'text', value: lines[index] })
        }
      }
    } else {
      splitSingleLineBreaks(child)
      nextChildren.push(child)
    }
  }

  if (changed) {
    node.children = nextChildren
  }
}

/**
 * 将段落/列表等文本节点中的单个软换行转换为 `<br>`，
 * 避免消息板里逐行书写的条目被 CommonMark 合并成一整行。
 */
export function remarkSingleLineBreaks() {
  return (tree: MdastNode) => {
    splitSingleLineBreaks(tree)
  }
}
