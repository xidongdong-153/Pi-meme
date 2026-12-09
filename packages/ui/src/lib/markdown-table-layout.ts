import { defaultHandlers } from 'mdast-util-to-hast'

type TableHandler = typeof defaultHandlers.table
type HtmlElement = ReturnType<TableHandler>

const compactLimit = 18
const wideGlyph =
  /[\p{Ideographic}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Extended_Pictographic}\u3000-\u303F\uFF01-\uFF60]/u

function cellTextUnits(element: HtmlElement): number {
  if (element.tagName === 'img' || element.tagName === 'br') return Infinity
  let units = 0
  for (const child of element.children) {
    if (child.type === 'text') {
      if (child.value.length > compactLimit) return Infinity
      for (const glyph of child.value) units += wideGlyph.test(glyph) ? 2 : 1
    } else if (child.type === 'element') {
      units += cellTextUnits(child)
    } else {
      return Infinity
    }
    if (units > compactLimit) break
  }
  return units
}

function elements(parent: HtmlElement) {
  return parent.children.filter((child) => child.type === 'element')
}

const balancedTable: TableHandler = (state, node) => {
  const table = defaultHandlers.table(state, node)
  const rows = elements(table).flatMap((section) => elements(section).map(elements))
  const compact = rows[0]?.map((_, column) => rows.every((row) => cellTextUnits(row[column]) <= compactLimit)) ?? []
  const proseCount = compact.filter((short) => !short).length
  table.properties['data-layout'] = proseCount ? 'balanced' : 'compact'
  if (proseCount) table.properties.style = `--pi-prose-share: ${100 / proseCount}%`
  for (const row of rows) {
    for (const [column, cell] of row.entries()) {
      if (compact[column]) cell.properties['data-compact'] = ''
    }
  }
  return table
}

const streamingTable: TableHandler = (state, node) => {
  const table = defaultHandlers.table(state, node)
  table.properties['data-layout'] = 'streaming'
  table.properties.style = `--pi-table-columns: ${node.children[0]?.children.length ?? 1}`
  return table
}

export const balancedTableOptions = { handlers: { table: balancedTable } }
export const streamingTableOptions = { handlers: { table: streamingTable } }
