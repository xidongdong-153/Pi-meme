import { indentUnit } from '@codemirror/language'
import { type Extension, RangeSetBuilder, type Text } from '@codemirror/state'
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'

const MAX_INDENT_LEVELS = 24
const SAMPLE_NON_BLANK_LINES = 120
const MAX_BLANK_LOOKAROUND = 200
const MAX_SCOPE_SCAN_LINES = 500

type LineIndentInfo = {
  cols: number
  isBlank: boolean
}

function measureLineIndent(lineText: string, tabSize: number): LineIndentInfo {
  let cols = 0
  for (let i = 0; i < lineText.length; i += 1) {
    const ch = lineText.charCodeAt(i)
    if (ch === 32) {
      cols += 1
    } else if (ch === 9) {
      cols += tabSize - (cols % tabSize)
    } else {
      return { cols, isBlank: false }
    }
  }
  return { cols, isBlank: true }
}

function detectIndentStep(doc: Text, tabSize: number, fallbackUnit: number): number {
  let tabLines = 0
  let spaceLines = 0
  let twoSpaceHits = 0
  let fourSpaceHits = 0
  let seen = 0

  for (let lineNo = 1; lineNo <= doc.lines && seen < SAMPLE_NON_BLANK_LINES; lineNo += 1) {
    const text = doc.line(lineNo).text
    if (!text) continue
    const info = measureLineIndent(text, tabSize)
    if (info.isBlank || info.cols === 0) continue
    seen += 1
    if (text.charCodeAt(0) === 9) {
      tabLines += 1
      continue
    }
    spaceLines += 1
    if (info.cols % 4 === 2) twoSpaceHits += 1
    else if (info.cols % 4 === 0) fourSpaceHits += 1
  }

  if (tabLines > 0 && (spaceLines === 0 || tabLines >= spaceLines)) {
    return Math.max(1, tabSize)
  }
  if (spaceLines === 0) return Math.max(1, fallbackUnit || tabSize || 2)
  if (twoSpaceHits >= 2 || (twoSpaceHits > 0 && twoSpaceHits / spaceLines >= 0.2)) return 2
  if (fourSpaceHits > 0) return 4
  return Math.max(1, fallbackUnit || tabSize || 2)
}

function getFallbackIndentUnit(view: EditorView): number {
  const unit = view.state.facet(indentUnit)
  if (!unit) return view.state.tabSize
  if (unit.includes('\t')) return view.state.tabSize
  return unit.length || view.state.tabSize
}

function readSampleLinePaddingLeft(view: EditorView): number {
  const sample = view.contentDOM.querySelector<HTMLElement>('.cm-line')
  if (!sample) return 6
  const parsed = Number.parseFloat(getComputedStyle(sample).paddingLeft)
  return Number.isFinite(parsed) ? parsed : 6
}

type IndentScope = {
  guideIndex: number
  startLine: number
  endLine: number
}

function createIndentGuidesPlugin() {
  return ViewPlugin.fromClass(
    class IndentGuidesPlugin {
      decorations: DecorationSet = Decoration.none
      private indentStep = 2
      private paddingLeft = 6
      private charWidth = 7.8
      private decoCache = new Map<string, Decoration>()
      private measureScheduled = false

      constructor(view: EditorView) {
        this.indentStep = detectIndentStep(view.state.doc, view.state.tabSize, getFallbackIndentUnit(view))
        this.charWidth = view.defaultCharacterWidth > 0 ? view.defaultCharacterWidth : 7.8
        this.decorations = this.build(view)
        this.schedulePaddingMeasure(view)
      }

      update(update: ViewUpdate): void {
        const docChanged = update.docChanged
        const tabSizeChanged = update.startState.tabSize !== update.state.tabSize
        const unitChanged = update.startState.facet(indentUnit) !== update.state.facet(indentUnit)
        const nextCharWidth = update.view.defaultCharacterWidth > 0 ? update.view.defaultCharacterWidth : this.charWidth
        const charWidthChanged = Math.abs(nextCharWidth - this.charWidth) > 0.05

        if (docChanged || tabSizeChanged || unitChanged) {
          this.indentStep = detectIndentStep(update.state.doc, update.state.tabSize, getFallbackIndentUnit(update.view))
        }
        if (charWidthChanged) {
          this.charWidth = nextCharWidth
          this.decoCache.clear()
        }
        if (update.geometryChanged) {
          this.schedulePaddingMeasure(update.view)
        }
        if (
          docChanged ||
          tabSizeChanged ||
          unitChanged ||
          charWidthChanged ||
          update.viewportChanged ||
          update.selectionSet ||
          update.geometryChanged
        ) {
          this.decorations = this.build(update.view)
        }
      }

      private schedulePaddingMeasure(view: EditorView): void {
        if (this.measureScheduled) return
        this.measureScheduled = true
        view.requestMeasure({
          read: (v) => readSampleLinePaddingLeft(v),
          write: (nextPadding, v) => {
            this.measureScheduled = false
            if (Math.abs(nextPadding - this.paddingLeft) <= 0.1) return
            this.paddingLeft = nextPadding
            this.decoCache.clear()
            this.decorations = this.build(v)
          },
        })
      }

      private getLineDecoration(levels: number, activeIndex: number): Decoration {
        const key = `${levels}|${activeIndex}`
        const cached = this.decoCache.get(key)
        if (cached) return cached

        const images: string[] = []
        const positions: string[] = []
        for (let k = 0; k < levels; k += 1) {
          const color = k === activeIndex ? 'var(--cm-indent-guide-active)' : 'var(--cm-indent-guide)'
          images.push(`linear-gradient(to right, ${color} 1px, transparent 1px)`)
          const x = this.paddingLeft + k * this.indentStep * this.charWidth
          positions.push(`${x.toFixed(2)}px 0`)
        }

        const deco = Decoration.line({
          attributes: {
            style: `background-image:${images.join(',')};background-position:${positions.join(',')};background-size:1px 100%;background-repeat:no-repeat`,
          },
        })
        if (this.decoCache.size > 256) this.decoCache.clear()
        this.decoCache.set(key, deco)
        return deco
      }

      private build(view: EditorView): DecorationSet {
        const { doc, tabSize, selection } = view.state
        const step = this.indentStep
        const builder = new RangeSetBuilder<Decoration>()
        if (doc.lines === 0 || step <= 0 || view.visibleRanges.length === 0) {
          return builder.finish()
        }

        const rawCache = new Map<number, LineIndentInfo>()
        const getRaw = (lineNo: number): LineIndentInfo => {
          const cached = rawCache.get(lineNo)
          if (cached) return cached
          const info = measureLineIndent(doc.line(lineNo).text, tabSize)
          rawCache.set(lineNo, info)
          return info
        }

        const effectiveCols = (lineNo: number): number => {
          const info = getRaw(lineNo)
          if (!info.isBlank) return info.cols

          let prevCols = 0
          const minLine = Math.max(1, lineNo - MAX_BLANK_LOOKAROUND)
          for (let i = lineNo - 1; i >= minLine; i -= 1) {
            const candidate = getRaw(i)
            if (!candidate.isBlank) {
              prevCols = candidate.cols
              break
            }
          }
          if (prevCols === 0) return 0

          let nextCols = 0
          const maxLine = Math.min(doc.lines, lineNo + MAX_BLANK_LOOKAROUND)
          for (let i = lineNo + 1; i <= maxLine; i += 1) {
            const candidate = getRaw(i)
            if (!candidate.isBlank) {
              nextCols = candidate.cols
              break
            }
          }
          return Math.min(prevCols, nextCols)
        }

        const levelOf = (lineNo: number): number =>
          Math.min(MAX_INDENT_LEVELS, Math.floor(effectiveCols(lineNo) / step))

        // 计算主选区所在行的活跃作用域参考线
        let activeScope: IndentScope | null = null
        const headLineNo = doc.lineAt(selection.main.head).number
        const headLevel = levelOf(headLineNo)
        if (headLevel >= 1) {
          const guideIndex = headLevel - 1
          let startLine = headLineNo
          const scanMin = Math.max(1, headLineNo - MAX_SCOPE_SCAN_LINES)
          for (let i = headLineNo - 1; i >= scanMin; i -= 1) {
            const info = getRaw(i)
            if (!info.isBlank && Math.floor(info.cols / step) <= guideIndex) break
            startLine = i
          }
          let endLine = headLineNo
          const scanMax = Math.min(doc.lines, headLineNo + MAX_SCOPE_SCAN_LINES)
          for (let i = headLineNo + 1; i <= scanMax; i += 1) {
            const info = getRaw(i)
            if (!info.isBlank && Math.floor(info.cols / step) <= guideIndex) break
            endLine = i
          }
          activeScope = { guideIndex, startLine, endLine }
        }

        let lastLineNo = 0
        for (const range of view.visibleRanges) {
          const fromLine = doc.lineAt(range.from).number
          const toLine = doc.lineAt(range.to).number
          for (let lineNo = fromLine; lineNo <= toLine; lineNo += 1) {
            if (lineNo <= lastLineNo) continue
            lastLineNo = lineNo

            const levels = levelOf(lineNo)
            if (levels <= 0) continue

            const activeIndex =
              activeScope && lineNo >= activeScope.startLine && lineNo <= activeScope.endLine
                ? activeScope.guideIndex
                : -1
            const line = doc.line(lineNo)
            builder.add(line.from, line.from, this.getLineDecoration(levels, activeIndex))
          }
        }

        return builder.finish()
      }
    },
    { decorations: (plugin) => plugin.decorations },
  )
}

/** 轻量缩进参考线扩展：仅用 Decoration.line 背景渐变绘制，不插入额外 DOM 节点。 */
export function createIndentGuidesExtension(): Extension {
  return createIndentGuidesPlugin()
}
