interface HastNode {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

export interface MarkdownTableLayoutOptions {
  streaming?: boolean
}

const compactLimit = 18
const wideGlyph =
  /[\p{Ideographic}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Extended_Pictographic}\u3000-\u303F\uFF01-\uFF60]/u

const RICH_LAYOUT_TAGS = new Set(['video', 'audio', 'picture', 'div', 'figure', 'details'])
const TABLE_SECTION_TAGS = new Set(['thead', 'tbody', 'tfoot'])
const TABLE_CELL_TAGS = new Set(['td', 'th'])

function isElement(node: HastNode | undefined): node is HastNode & { tagName: string } {
  return Boolean(node && node.type === 'element' && typeof node.tagName === 'string')
}

function childElements(node: HastNode): Array<HastNode & { tagName: string }> {
  if (!Array.isArray(node.children)) return []
  return node.children.filter(isElement)
}

function hasNonEmptyWidth(node: HastNode): boolean {
  const width = node.properties?.width
  if (typeof width === 'number') return Number.isFinite(width) && width > 0
  if (typeof width === 'string') return width.trim().length > 0
  return false
}

function spanValue(props: Record<string, unknown> | undefined, camel: string, lower: string): number {
  const raw = props?.[camel] ?? props?.[lower]
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 1
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Number(raw.trim())
    return Number.isFinite(parsed) ? parsed : 1
  }
  return 1
}

function containsRichLayoutElement(node: HastNode): boolean {
  for (const child of childElements(node)) {
    if (RICH_LAYOUT_TAGS.has(child.tagName)) return true
    if (child.tagName === 'table') continue
    if (containsRichLayoutElement(child)) return true
  }
  return false
}

function collectTableRows(table: HastNode): {
  hasThead: boolean
  rows: Array<Array<HastNode & { tagName: string }>>
  columnsMeta: Array<HastNode & { tagName: string }>
} {
  let hasThead = false
  const rows: Array<Array<HastNode & { tagName: string }>> = []
  const columnsMeta: Array<HastNode & { tagName: string }> = []

  for (const child of childElements(table)) {
    if (child.tagName === 'colgroup') {
      columnsMeta.push(child)
      for (const col of childElements(child)) {
        if (col.tagName === 'col') columnsMeta.push(col)
      }
      continue
    }
    if (child.tagName === 'col') {
      columnsMeta.push(child)
      continue
    }
    if (TABLE_SECTION_TAGS.has(child.tagName)) {
      if (child.tagName === 'thead') hasThead = true
      for (const tr of childElements(child)) {
        if (tr.tagName === 'tr') {
          rows.push(childElements(tr).filter((cell) => TABLE_CELL_TAGS.has(cell.tagName)))
        }
      }
      continue
    }
    if (child.tagName === 'tr') {
      rows.push(childElements(child).filter((cell) => TABLE_CELL_TAGS.has(cell.tagName)))
    }
  }

  return { hasThead, rows, columnsMeta }
}

function isHtmlLayoutTable(
  hasThead: boolean,
  rows: Array<Array<HastNode & { tagName: string }>>,
  columnsMeta: Array<HastNode & { tagName: string }>,
): boolean {
  if (columnsMeta.some(hasNonEmptyWidth)) return true

  const firstRow = rows[0] ?? []
  if (!hasThead && !firstRow.some((cell) => cell.tagName === 'th')) {
    return true
  }

  for (const row of rows) {
    for (const cell of row) {
      if (hasNonEmptyWidth(cell)) return true
      if (spanValue(cell.properties, 'colSpan', 'colspan') > 1) return true
      if (spanValue(cell.properties, 'rowSpan', 'rowspan') > 1) return true
      if (containsRichLayoutElement(cell)) return true
    }
  }

  return false
}

function cellTextUnits(element: HastNode | undefined): number {
  if (!element) return 0
  if (element.tagName === 'img' || element.tagName === 'br') return Infinity
  if (!Array.isArray(element.children)) return 0

  let units = 0
  for (const child of element.children) {
    if (child.type === 'text') {
      const value = child.value ?? ''
      if (value.length > compactLimit) return Infinity
      for (const glyph of value) {
        units += wideGlyph.test(glyph) ? 2 : 1
      }
    } else if (child.type === 'element') {
      units += cellTextUnits(child)
    } else {
      return Infinity
    }
    if (units > compactLimit) break
  }
  return units
}

function appendStyleDeclaration(properties: Record<string, unknown>, declaration: string): void {
  const existing = typeof properties.style === 'string' ? properties.style.trim() : ''
  if (!existing) {
    properties.style = declaration
    return
  }
  const separator = existing.endsWith(';') ? ' ' : '; '
  properties.style = `${existing}${separator}${declaration}`
}

function applyTableLayout(table: HastNode, streaming: boolean): void {
  const properties = (table.properties ??= {})
  const { hasThead, rows, columnsMeta } = collectTableRows(table)

  if (isHtmlLayoutTable(hasThead, rows, columnsMeta)) {
    properties['data-layout'] = 'html'
    return
  }

  if (streaming) {
    const columnCount = Math.max(1, rows[0]?.length ?? 1)
    properties['data-layout'] = 'streaming'
    appendStyleDeclaration(properties, `--pi-table-columns: ${columnCount}`)
    return
  }

  const columnCount = rows.reduce((max, row) => Math.max(max, row.length), 0)
  const compact = Array.from({ length: columnCount }, (_, column) =>
    rows.every((row) => {
      const cell = row[column]
      return !cell || cellTextUnits(cell) <= compactLimit
    }),
  )
  const proseCount = compact.filter((short) => !short).length
  properties['data-layout'] = proseCount ? 'balanced' : 'compact'
  if (proseCount) {
    appendStyleDeclaration(properties, `--pi-prose-share: ${100 / proseCount}%`)
  }
  for (const row of rows) {
    for (const [column, cell] of row.entries()) {
      if (compact[column]) {
        const cellProps = (cell.properties ??= {})
        cellProps['data-compact'] = ''
      }
    }
  }
}

/**
 * Post-sanitize HAST rehype plugin that classifies tables as either HTML layout
 * tables (`data-layout="html"`) or data tables (`compact` / `balanced` / `streaming`).
 * Must run after `rehype-raw` and `rehype-sanitize` so inline HTML cells are parsed
 * and computed CSS custom properties are not stripped.
 */
export function rehypeMarkdownTableLayout(options?: MarkdownTableLayoutOptions) {
  const streaming = options?.streaming === true
  return function transformTableLayout(tree: HastNode): void {
    const visit = (node: HastNode): void => {
      if (isElement(node) && node.tagName === 'table') {
        applyTableLayout(node, streaming)
      }
      if (Array.isArray(node.children)) {
        for (const child of node.children) visit(child)
      }
    }
    visit(tree)
  }
}
