import { useEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject } from 'react'
import { removeCodeMirrorTitles } from '@pi-meme/ui/lib/codemirror-titles'
import { useAppAppearance, useCodeTheme } from '@pi-meme/ui/lib/use-app-appearance'
import { getCrossAppearanceSurfaceVars, getSyntaxPalette, syntaxPaletteToCssVars } from '@pi-meme/ui/lib/syntax-themes'
import { basicSetup } from 'codemirror'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { go } from '@codemirror/lang-go'
import { python } from '@codemirror/lang-python'
import { sql } from '@codemirror/lang-sql'
import { yaml } from '@codemirror/lang-yaml'
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { toml } from '@codemirror/legacy-modes/mode/toml'
import {
  Compartment,
  EditorState,
  Prec,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type Extension,
  type SelectionRange,
  type Text,
} from '@codemirror/state'
import { Decoration, EditorView, gutter, GutterMarker, type DecorationSet } from '@codemirror/view'
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { truncateFileReferenceSnippet } from '@pi-meme/contracts/file-references'
import type { CodeThemeId } from '@pi-meme/contracts/settings'
import { createIndentGuidesExtension } from './indent-guides-extension'
import {
  clearFindEffect,
  createCmFindKeymap,
  findHighlightPlugin,
  findStateField,
  type CmFindKeymapCallbacks,
} from './cm-find-extension'
import { FindOverviewRuler } from './find-overview-ruler'
import type { FindRulerPositions } from './file-search-engine'
import {
  createShikiExtension,
  evictShikiCache,
  setShikiConfigEffect,
  type ShikiExtensionConfig,
} from './shiki-cm-extension'

const dockerfileLanguage = StreamLanguage.define(dockerFile)
const shellLanguage = StreamLanguage.define(shell)
const tomlLanguage = StreamLanguage.define(toml)

// 非 fallback 空样式：Shiki 就绪后占住 highlighterFacet 压制 basicSetup 的 defaultHighlightStyle
const noopHighlight = syntaxHighlighting(HighlightStyle.define([]))

function isYamlPath(path: string): boolean {
  const ext = path.split(/[\\/]/).at(-1)?.toLowerCase().split('.').at(-1) ?? ''
  return ext === 'yaml' || ext === 'yml'
}

function isShellPath(path: string): boolean {
  const filename = path.split(/[\\/]/).at(-1)?.toLowerCase() ?? ''
  const extensionStart = filename.lastIndexOf('.')
  const ext = extensionStart >= 0 ? filename.slice(extensionStart + 1) : ''
  return ['sh', 'bash', 'zsh'].includes(ext) || filename === '.bashrc' || filename === '.zshrc'
}

const yamlLezerColors = Prec.high(
  syntaxHighlighting(
    HighlightStyle.define([
      { tag: tags.definition(tags.propertyName), color: 'var(--syntax-keyword)' },
      { tag: tags.content, color: 'var(--syntax-string)' },
    ]),
  ),
)

const shellLezerColors = Prec.high(
  syntaxHighlighting(
    HighlightStyle.define([{ tag: tags.standard(tags.variableName), color: 'var(--syntax-constant)' }]),
  ),
)

const lezerHighlightCache = new Map<string, Extension>()

function getFallbackLezerHighlight(themeId: CodeThemeId, filePath: string): Extension {
  const variant = isYamlPath(filePath) ? 'yaml' : isShellPath(filePath) ? 'shell' : 'base'
  const cacheKey = `${themeId}:${variant}`
  const cached = lezerHighlightCache.get(cacheKey)
  if (cached) return cached

  let base = lezerHighlightCache.get(`${themeId}:base`)
  if (!base) {
    const palette = getSyntaxPalette(themeId)
    base = syntaxHighlighting(
      HighlightStyle.define([
        {
          tag: [
            tags.keyword,
            tags.controlKeyword,
            tags.definitionKeyword,
            tags.moduleKeyword,
            tags.modifier,
            tags.operatorKeyword,
          ],
          color: 'var(--syntax-keyword)',
        },
        {
          tag: [tags.typeName, tags.className],
          color: 'var(--syntax-type)',
          ...(palette.type.italic ? { fontStyle: 'italic' } : {}),
        },
        {
          tag: [tags.namespace],
          color: 'var(--syntax-namespace)',
          ...(palette.namespace.italic ? { fontStyle: 'italic' } : {}),
        },
        {
          tag: [
            tags.function(tags.variableName),
            tags.function(tags.propertyName),
            tags.definition(tags.function(tags.variableName)),
          ],
          color: 'var(--syntax-function)',
          ...(palette.function.italic ? { fontStyle: 'italic' } : {}),
        },
        {
          tag: [tags.constant(tags.variableName), tags.standard(tags.variableName), tags.special(tags.variableName)],
          color: 'var(--syntax-constant)',
        },
        {
          tag: [tags.number, tags.integer, tags.float],
          color: 'var(--syntax-number)',
        },
        {
          tag: [tags.bool, tags.null, tags.atom],
          color: 'var(--syntax-boolean)',
        },
        {
          tag: [tags.string, tags.character],
          color: 'var(--syntax-string)',
        },
        {
          tag: [tags.docString],
          color: 'var(--syntax-string)',
          fontStyle: 'italic',
        },
        {
          tag: [tags.regexp, tags.escape, tags.special(tags.string)],
          color: 'var(--syntax-regex)',
        },
        {
          tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment],
          color: 'var(--syntax-comment)',
          fontStyle: 'italic',
        },
        {
          tag: [tags.variableName, tags.definition(tags.variableName)],
          color: 'var(--syntax-foreground)',
        },
        {
          tag: [tags.labelName],
          color: 'var(--syntax-parameter)',
          ...(palette.parameter.italic ? { fontStyle: 'italic' } : {}),
        },
        {
          tag: [tags.propertyName],
          color: 'var(--syntax-property)',
        },
        {
          tag: [tags.attributeName],
          color: 'var(--syntax-attribute)',
        },
        {
          tag: [
            tags.operator,
            tags.compareOperator,
            tags.arithmeticOperator,
            tags.logicOperator,
            tags.bitwiseOperator,
            tags.derefOperator,
            tags.updateOperator,
          ],
          color: 'var(--syntax-operator)',
        },
        {
          tag: [
            tags.punctuation,
            tags.bracket,
            tags.separator,
            tags.paren,
            tags.squareBracket,
            tags.brace,
            tags.angleBracket,
          ],
          color: 'var(--syntax-punctuation)',
        },
        {
          tag: [tags.tagName],
          color: 'var(--syntax-tag)',
        },
        {
          tag: [tags.meta, tags.annotation, tags.processingInstruction],
          color: 'var(--syntax-builtin)',
        },
        {
          tag: [tags.url, tags.link],
          color: 'var(--syntax-link)',
          textDecoration: 'underline',
        },
        {
          tag: [tags.heading],
          color: 'var(--syntax-keyword)',
          fontWeight: 'bold',
        },
        {
          tag: [tags.emphasis],
          fontStyle: 'italic',
        },
        {
          tag: [tags.strong],
          fontWeight: 'bold',
        },
      ]),
    )
    lezerHighlightCache.set(`${themeId}:base`, base)
  }
  const result = variant === 'yaml' ? [base, yamlLezerColors] : variant === 'shell' ? [base, shellLezerColors] : base
  if (variant !== 'base') lezerHighlightCache.set(cacheKey, result)
  return result
}

const foldGutterTheme = EditorView.theme({
  '.cm-foldGutter span': {
    display: 'inline-block',
    width: '16px',
    height: '16px',
    padding: '0',
    verticalAlign: 'middle',
    fontSize: '0',
  },
  '.cm-foldGutter span::before': {
    content: '""',
    display: 'block',
    width: '100%',
    height: '100%',
    backgroundColor: 'currentColor',
    maskImage:
      "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='m6 9 6 6 6-6' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")",
    maskSize: 'contain',
    maskRepeat: 'no-repeat',
  },
  '.cm-foldGutter .is-folded::before': {
    transform: 'rotate(-90deg)',
  },
})

function language(path: string): Extension {
  const filename = path.split(/[\\/]/).at(-1)?.toLowerCase() ?? ''
  const extensionStart = filename.lastIndexOf('.')
  const ext = extensionStart >= 0 ? filename.slice(extensionStart + 1) : ''
  if (['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts'].includes(ext))
    return javascript({ typescript: ['ts', 'tsx', 'mts', 'cts'].includes(ext), jsx: ['jsx', 'tsx'].includes(ext) })
  if (ext === 'json') return json()
  if (['md', 'markdown', 'mdx'].includes(ext)) return markdown()
  if (ext === 'html') return html()
  if (ext === 'css' || ext === 'scss') return css()
  if (ext === 'go') return go()
  if (['py', 'pyi', 'pyw'].includes(ext)) return python()
  if (ext === 'yaml' || ext === 'yml') return yaml()
  if (ext === 'sql') return sql()
  if (['sh', 'bash', 'zsh'].includes(ext) || filename === '.bashrc' || filename === '.zshrc') {
    return shellLanguage
  }
  if (ext === 'toml') return tomlLanguage
  if (ext === 'dockerfile' || filename === 'dockerfile') return dockerfileLanguage
  return []
}

export type FileEditorLineRange = {
  startLine: number
  endLine: number
}

export type FileEditorSelectionRange = {
  startLine: number
  endLine: number
  text: string
  truncated?: boolean
}

function clampLine(doc: Text, value: number): number {
  return Math.max(1, Math.min(Math.trunc(value), doc.lines))
}

function normalizeLineRanges(ranges: readonly FileEditorLineRange[]): FileEditorLineRange[] {
  return ranges
    .filter((range) => Number.isFinite(range.startLine) && range.startLine >= 1)
    .map((range) => {
      const startLine = Math.trunc(range.startLine)
      const endLine =
        Number.isFinite(range.endLine) && range.endLine >= startLine ? Math.trunc(range.endLine) : startLine
      return { startLine, endLine }
    })
}

function isLineInRanges(lineNo: number, ranges: readonly FileEditorLineRange[]): boolean {
  return ranges.some((range) => lineNo >= range.startLine && lineNo <= range.endLine)
}

function buildLineDecorations(doc: Text, ranges: readonly FileEditorLineRange[], className: string): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  if (!ranges.length || doc.lines < 1) return builder.finish()
  const deco = Decoration.line({ class: className })
  const markedLines = new Set<number>()
  for (const range of ranges) {
    const start = clampLine(doc, range.startLine)
    const end = clampLine(doc, range.endLine)
    for (let lineNo = start; lineNo <= end; lineNo += 1) {
      markedLines.add(lineNo)
    }
  }
  const sorted = [...markedLines].sort((a, b) => a - b)
  for (const lineNo of sorted) {
    const line = doc.line(lineNo)
    builder.add(line.from, line.from, deco)
  }
  return builder.finish()
}

const setReferencedRangesEffect = StateEffect.define<readonly FileEditorLineRange[]>()
const setFlashRangeEffect = StateEffect.define<FileEditorLineRange | null>()

const referencedRangesField = StateField.define<readonly FileEditorLineRange[]>({
  create: () => [],
  update(ranges, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setReferencedRangesEffect)) return normalizeLineRanges(effect.value)
    }
    return ranges
  },
  provide: (field) =>
    EditorView.decorations.compute([field], (state) =>
      buildLineDecorations(state.doc, state.field(field), 'cm-file-ref-line'),
    ),
})

const flashRangeField = StateField.define<FileEditorLineRange | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setFlashRangeEffect)) return effect.value
    }
    return value
  },
  provide: (field) =>
    EditorView.decorations.compute([field], (state) => {
      const range = state.field(field)
      return buildLineDecorations(state.doc, range ? [range] : [], 'cm-file-ref-flash')
    }),
})

function rangeToLineSpan(doc: Text, range: SelectionRange): { startLine: number; endLine: number } {
  const startLine = doc.lineAt(range.from).number
  const effectiveTo = range.to > range.from && doc.lineAt(range.to).from === range.to ? range.to - 1 : range.to
  const endLine = Math.max(startLine, doc.lineAt(effectiveTo).number)
  return { startLine, endLine }
}

/**
 * Extract accurate 1-based line ranges and truncated snippets from CodeMirror 6 selection ranges.
 * Immune to viewport virtualization (never uses `.cm-line` DOM indexes).
 */
export function extractEditorSelectionRanges(view: EditorView): FileEditorSelectionRange[] {
  const { doc, selection } = view.state
  const results: Array<FileEditorSelectionRange & { from: number }> = []
  for (const range of selection.ranges) {
    if (range.empty) continue
    const rawText = doc.sliceString(range.from, range.to)
    if (!rawText.trim()) continue
    const { startLine, endLine } = rangeToLineSpan(doc, range)
    const clipped = truncateFileReferenceSnippet(rawText)
    results.push({
      from: range.from,
      startLine,
      endLine,
      text: clipped.snippet,
      ...(clipped.truncated ? { truncated: true } : {}),
    })
  }
  results.sort((a, b) => a.startLine - b.startLine || a.from - b.from)
  return results.map(({ from: _from, ...rest }) => rest)
}

function buildLineRangeSelection(doc: Text, startLine: number, endLine: number): FileEditorSelectionRange {
  const safeStart = clampLine(doc, Math.min(startLine, endLine))
  const safeEnd = clampLine(doc, Math.max(startLine, endLine))
  const from = doc.line(safeStart).from
  const to = doc.line(safeEnd).to
  const clipped = truncateFileReferenceSnippet(doc.sliceString(from, to))
  return {
    startLine: safeStart,
    endLine: safeEnd,
    text: clipped.snippet,
    ...(clipped.truncated ? { truncated: true } : {}),
  }
}

class ReferenceLineMarker extends GutterMarker {
  constructor(
    readonly lineNumber: number,
    readonly active: boolean,
  ) {
    super()
  }

  override eq(other: GutterMarker): boolean {
    return other instanceof ReferenceLineMarker && other.lineNumber === this.lineNumber && other.active === this.active
  }

  override toDOM(): HTMLElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.tabIndex = -1
    button.dataset.refLine = String(this.lineNumber)
    button.setAttribute('aria-label', `引用第 ${this.lineNumber} 行到输入框`)
    button.className = this.active ? 'cm-reference-add-btn is-referenced' : 'cm-reference-add-btn'
    button.textContent = '+'
    return button
  }
}

const referenceLineGutter = gutter({
  class: 'cm-reference-gutter',
  renderEmptyElements: false,
  lineMarker(view, line) {
    const lineNo = view.state.doc.lineAt(line.from).number
    const active = isLineInRanges(lineNo, view.state.field(referencedRangesField, false) ?? [])
    return new ReferenceLineMarker(lineNo, active)
  },
  lineMarkerChange(update) {
    return (
      update.docChanged ||
      update.transactions.some((tr) => tr.effects.some((effect) => effect.is(setReferencedRangesEffect)))
    )
  },
})

function lineNumberFromTarget(view: EditorView, target: EventTarget | null): number | null {
  if (!(target instanceof Element)) return null
  const btn = target.closest<HTMLElement>('[data-ref-line]')
  if (btn?.dataset.refLine) {
    const parsed = Number(btn.dataset.refLine)
    return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null
  }
  try {
    const lineEl = target.closest('.cm-line')
    if (lineEl && view.contentDOM.contains(lineEl)) {
      const pos = view.posAtDOM(lineEl, 0)
      return view.state.doc.lineAt(pos).number
    }
    const gutterEl = target.closest('.cm-gutterElement')
    if (gutterEl && view.dom.contains(gutterEl)) {
      const rect = gutterEl.getBoundingClientRect()
      const block = view.lineBlockAtHeight(rect.top - view.documentTop + rect.height / 2)
      return view.state.doc.lineAt(block.from).number
    }
  } catch {
    return null
  }
  return null
}

type CachedEditorEntry = {
  state: EditorState
  scrollTop: number
  loadId: number
  editableCompartment: Compartment
  referenceGutterCompartment: Compartment
  lezerHighlightCompartment: Compartment
  findKeymapCompartment: Compartment
}

const MAX_EDITOR_CACHE = 24
const editorStateCache = new Map<string, CachedEditorEntry>()

function touchCache(key: string, entry: CachedEditorEntry) {
  editorStateCache.delete(key)
  editorStateCache.set(key, entry)
  while (editorStateCache.size > MAX_EDITOR_CACHE) {
    const oldest = editorStateCache.keys().next().value
    if (oldest !== undefined) editorStateCache.delete(oldest)
  }
}

export function evictEditorStateCache(keys: string[]) {
  for (const key of keys) {
    editorStateCache.delete(key)
  }
  evictShikiCache(keys)
}

export type FileEditorProps = {
  path: string
  content: string
  editable: boolean
  onChange: (value: string) => void
  line?: number
  endLine?: number
  column?: number
  /** Optional stable cache key (e.g. `${rootKey}:${path}`) to preserve cursor, scroll, and undo history across tab switches. */
  cacheKey?: string
  /** Incrementing reload counter; forces a fresh EditorState (resetting undo stack) when changed. */
  loadId?: number
  /** Initial scroll position when no cached EditorState exists yet. */
  scrollTop?: number
  onScrollChange?: (scrollTop: number) => void
  onLineHandled?: () => void
  subscribeEvict?: (listener: (keys: string[]) => void) => () => void
  /** Line ranges in the current file already referenced in the composer (visual highlight + gutter dot). */
  referencedRanges?: readonly FileEditorLineRange[]
  /** Enables the quick-reference `+` gutter (in both editable and read-only modes). */
  onReferenceLines?: (ranges: FileEditorSelectionRange[]) => void
  /** Optional ref exposing the mounted EditorView so selection menus can read exact CM6 document lines. */
  editorViewRef?: MutableRefObject<EditorView | null>
  /** File-level Cmd/Ctrl+F find callbacks (overrides basicSetup's native CM search panel). */
  onRequestFind?: () => void
  onRequestFindStep?: (delta: 1 | -1) => boolean
  onRequestFindClose?: () => boolean
  /** Notifies find controller whenever the CM document changes (user edit or external reload). */
  onDocChanged?: () => void
  /** Overview ruler match ticks drawn next to the vertical scrollbar. */
  findRulerPositions?: FindRulerPositions
  findOpen?: boolean
}

export function FileEditor({
  path,
  content,
  editable,
  onChange,
  line,
  endLine,
  column,
  cacheKey,
  loadId = 0,
  scrollTop = 0,
  onScrollChange,
  onLineHandled,
  subscribeEvict,
  referencedRanges,
  onReferenceLines,
  editorViewRef,
  onRequestFind,
  onRequestFindStep,
  onRequestFindClose,
  onDocChanged,
  findRulerPositions,
  findOpen = false,
}: FileEditorProps) {
  const appAppearance = useAppAppearance()
  const codeTheme = useCodeTheme()
  const crossSurfaceVars = useMemo(
    () => getCrossAppearanceSurfaceVars(codeTheme, appAppearance),
    [codeTheme, appAppearance],
  )
  const syntaxVars = useMemo(
    () => ({ ...syntaxPaletteToCssVars(codeTheme), ...crossSurfaceVars }) as CSSProperties,
    [codeTheme, crossSurfaceVars],
  )
  const docKey = cacheKey ?? path
  const [minifiedStatus, setMinifiedStatus] = useState<{ key: string; minified: boolean }>({
    key: '',
    minified: false,
  })
  const [forcedHighlightKeys, setForcedHighlightKeys] = useState<ReadonlySet<string>>(() => new Set())
  const forceHighlight = forcedHighlightKeys.has(docKey)
  const showMinifiedBanner = minifiedStatus.key === docKey && minifiedStatus.minified && !forceHighlight

  const parent = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const compartmentRef = useRef<Compartment>(new Compartment())
  const gutterCompartmentRef = useRef<Compartment>(new Compartment())
  const lezerCompartmentRef = useRef<Compartment>(new Compartment())
  const findKeymapCompartmentRef = useRef<Compartment>(new Compartment())
  const activeKeyRef = useRef<string | undefined>(undefined)
  const lastClickedRefLineRef = useRef<number | null>(null)
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const codeThemeRef = useRef(codeTheme)
  codeThemeRef.current = codeTheme
  const forceHighlightRef = useRef(forceHighlight)
  forceHighlightRef.current = forceHighlight
  const changeRef = useRef(onChange)
  changeRef.current = onChange
  const scrollChangeRef = useRef(onScrollChange)
  scrollChangeRef.current = onScrollChange
  const lineHandledRef = useRef(onLineHandled)
  lineHandledRef.current = onLineHandled
  const referenceLinesRef = useRef(onReferenceLines)
  referenceLinesRef.current = onReferenceLines
  const docChangedRef = useRef(onDocChanged)
  docChangedRef.current = onDocChanged
  const findCallbacksRef = useRef<CmFindKeymapCallbacks>({})
  findCallbacksRef.current = {
    onOpenFind: onRequestFind,
    onStep: onRequestFindStep,
    onEscape: onRequestFindClose,
  }
  const referencedRangesRef = useRef<readonly FileEditorLineRange[]>(referencedRanges ?? [])
  referencedRangesRef.current = referencedRanges ?? []
  const applyingExternalRef = useRef(false)
  const hasReferenceGutter = Boolean(onReferenceLines)

  const handleMinifiedChange = useRef((key: string, minified: boolean) => {
    setMinifiedStatus((prev) => {
      if (prev.key === key && prev.minified === minified) return prev
      return { key, minified }
    })
  })

  const buildShikiConfig = (
    targetDocKey: string,
    filePath: string,
    themeId: CodeThemeId,
    force: boolean,
    lezerCompartment: Compartment,
  ): ShikiExtensionConfig => ({
    docKey: targetDocKey,
    filePath,
    themeId,
    forceHighlight: force,
    lezerHighlightCompartment: lezerCompartment,
    fallbackLezerHighlight: getFallbackLezerHighlight(themeId, filePath),
    noopHighlight,
    onMinifiedChange: handleMinifiedChange.current,
  })

  const createState = (
    doc: string,
    filePath: string,
    isEditable: boolean,
    compartment: Compartment,
    gutterCompartment: Compartment,
    lezerCompartment: Compartment,
    findKeymapCompartment: Compartment,
    showGutter: boolean,
    targetDocKey: string,
    themeId: CodeThemeId,
    force: boolean,
  ) => {
    const shikiConfig = buildShikiConfig(targetDocKey, filePath, themeId, force, lezerCompartment)
    return EditorState.create({
      doc,
      extensions: [
        basicSetup,
        findStateField,
        findHighlightPlugin,
        findKeymapCompartment.of(createCmFindKeymap(findCallbacksRef)),
        referencedRangesField,
        flashRangeField,
        gutterCompartment.of(showGutter ? referenceLineGutter : []),
        foldGutterTheme,
        lezerCompartment.of(shikiConfig.fallbackLezerHighlight),
        language(filePath),
        createIndentGuidesExtension(),
        createShikiExtension(shikiConfig),
        compartment.of([EditorState.readOnly.of(!isEditable), EditorView.editable.of(isEditable)]),
        EditorView.contentAttributes.of({ 'aria-label': `文件编辑器：${filePath}`, spellcheck: 'false' }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            if (!applyingExternalRef.current) {
              changeRef.current(update.state.doc.toString())
            }
            docChangedRef.current?.()
          }
        }),
      ],
    })
  }

  // Mount EditorView once for the lifetime of this FileEditor instance.
  useEffect(() => {
    const container = parent.current
    if (!container) return

    const compartment = new Compartment()
    const gutterCompartment = new Compartment()
    const lezerCompartment = new Compartment()
    const findKeymapCompartment = new Compartment()
    compartmentRef.current = compartment
    gutterCompartmentRef.current = gutterCompartment
    lezerCompartmentRef.current = lezerCompartment
    findKeymapCompartmentRef.current = findKeymapCompartment

    const view = new EditorView({
      parent: container,
      state: createState(
        '',
        '',
        false,
        compartment,
        gutterCompartment,
        lezerCompartment,
        findKeymapCompartment,
        Boolean(referenceLinesRef.current),
        '',
        codeThemeRef.current,
        false,
      ),
    })
    viewRef.current = view
    if (editorViewRef) editorViewRef.current = view
    const disposeTitles = removeCodeMirrorTitles(view.dom)

    let hoveredLine: number | null = null
    const setHoveredLine = (nextLine: number | null) => {
      if (hoveredLine === nextLine) return
      if (hoveredLine !== null) {
        const prevBtn = view.dom.querySelector<HTMLElement>(`.cm-reference-add-btn[data-ref-line="${hoveredLine}"]`)
        prevBtn?.classList.remove('is-hovered')
      }
      hoveredLine = nextLine
      if (hoveredLine !== null) {
        const nextBtn = view.dom.querySelector<HTMLElement>(`.cm-reference-add-btn[data-ref-line="${hoveredLine}"]`)
        nextBtn?.classList.add('is-hovered')
      }
    }

    const onPointerMove = (event: PointerEvent) => {
      if (!referenceLinesRef.current) {
        setHoveredLine(null)
        return
      }
      setHoveredLine(lineNumberFromTarget(view, event.target))
    }

    const onPointerLeave = () => {
      setHoveredLine(null)
    }

    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return
      const btn = event.target.closest<HTMLElement>('[data-ref-line]')
      if (!btn || !view.dom.contains(btn)) return
      // Keep editor/composer focus and existing selection completely intact.
      event.preventDefault()
      event.stopPropagation()
    }

    const onClick = (event: MouseEvent) => {
      const emit = referenceLinesRef.current
      if (!emit || !(event.target instanceof Element)) return
      const btn = event.target.closest<HTMLElement>('[data-ref-line]')
      if (!btn || !view.dom.contains(btn)) return
      const lineNo = Number(btn.dataset.refLine)
      if (!Number.isSafeInteger(lineNo) || lineNo < 1 || lineNo > view.state.doc.lines) return
      event.preventDefault()
      event.stopPropagation()

      const { doc } = view.state
      if (event.shiftKey && lastClickedRefLineRef.current !== null) {
        const range = buildLineRangeSelection(doc, lastClickedRefLineRef.current, lineNo)
        lastClickedRefLineRef.current = lineNo
        emit([range])
        return
      }

      const selected = extractEditorSelectionRanges(view)
      const clickedInsideSelection = selected.some((range) => lineNo >= range.startLine && lineNo <= range.endLine)
      lastClickedRefLineRef.current = lineNo
      if (clickedInsideSelection && selected.length > 0) {
        emit(selected)
        return
      }
      emit([buildLineRangeSelection(doc, lineNo, lineNo)])
    }

    let rafId = 0
    const onScroll = () => {
      if (rafId) return
      rafId = requestAnimationFrame(() => {
        rafId = 0
        const currentView = viewRef.current
        if (!currentView) return
        scrollChangeRef.current?.(currentView.scrollDOM.scrollTop)
      })
    }
    view.scrollDOM.addEventListener('scroll', onScroll, { passive: true })
    view.dom.addEventListener('pointermove', onPointerMove)
    view.dom.addEventListener('pointerleave', onPointerLeave)
    view.dom.addEventListener('mousedown', onMouseDown, true)
    view.dom.addEventListener('click', onClick, true)

    return () => {
      if (rafId) cancelAnimationFrame(rafId)
      if (flashTimerRef.current !== undefined) clearTimeout(flashTimerRef.current)
      view.scrollDOM.removeEventListener('scroll', onScroll)
      view.dom.removeEventListener('pointermove', onPointerMove)
      view.dom.removeEventListener('pointerleave', onPointerLeave)
      view.dom.removeEventListener('mousedown', onMouseDown, true)
      view.dom.removeEventListener('click', onClick, true)
      if (activeKeyRef.current) {
        const existing = editorStateCache.get(activeKeyRef.current)
        if (existing) {
          touchCache(activeKeyRef.current, {
            ...existing,
            state: view.state,
            scrollTop: view.scrollDOM.scrollTop,
          })
        }
      }
      disposeTitles()
      viewRef.current = null
      if (editorViewRef?.current === view) editorViewRef.current = null
      view.destroy()
    }
  }, [editorViewRef])

  // Switch active document / restore cached EditorState without destroying EditorView.
  useEffect(() => {
    const view = viewRef.current
    if (!view) return

    const prevKey = activeKeyRef.current
    if (prevKey && prevKey !== cacheKey) {
      lastClickedRefLineRef.current = null
      const existing = editorStateCache.get(prevKey)
      if (existing) {
        touchCache(prevKey, {
          ...existing,
          state: view.state,
          scrollTop: view.scrollDOM.scrollTop,
        })
      }
    }

    activeKeyRef.current = cacheKey

    const cached = cacheKey ? editorStateCache.get(cacheKey) : undefined
    if (cached && cached.loadId === loadId) {
      compartmentRef.current = cached.editableCompartment
      gutterCompartmentRef.current = cached.referenceGutterCompartment
      lezerCompartmentRef.current = cached.lezerHighlightCompartment
      findKeymapCompartmentRef.current = cached.findKeymapCompartment
      view.setState(cached.state)
      view.dispatch({
        effects: [
          cached.editableCompartment.reconfigure([
            EditorState.readOnly.of(!editable),
            EditorView.editable.of(editable),
          ]),
          cached.referenceGutterCompartment.reconfigure(hasReferenceGutter ? referenceLineGutter : []),
          cached.findKeymapCompartment.reconfigure(createCmFindKeymap(findCallbacksRef)),
          setShikiConfigEffect.of(
            buildShikiConfig(
              docKey,
              path,
              codeThemeRef.current,
              forceHighlightRef.current,
              cached.lezerHighlightCompartment,
            ),
          ),
          setReferencedRangesEffect.of(referencedRangesRef.current),
          setFlashRangeEffect.of(null),
          clearFindEffect.of(),
        ],
      })
      if (view.state.doc.toString() !== content) {
        const savedScroll = cached.scrollTop
        applyingExternalRef.current = true
        try {
          view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: content },
          })
        } finally {
          applyingExternalRef.current = false
        }
        requestAnimationFrame(() => {
          if (viewRef.current === view) view.scrollDOM.scrollTop = savedScroll
        })
      } else {
        const savedScroll = cached.scrollTop
        requestAnimationFrame(() => {
          if (viewRef.current === view) view.scrollDOM.scrollTop = savedScroll
        })
      }
      touchCache(cacheKey!, { ...cached, state: view.state })
      docChangedRef.current?.()
      return
    }

    const compartment = new Compartment()
    const gutterCompartment = new Compartment()
    const lezerCompartment = new Compartment()
    const findKeymapCompartment = new Compartment()
    compartmentRef.current = compartment
    gutterCompartmentRef.current = gutterCompartment
    lezerCompartmentRef.current = lezerCompartment
    findKeymapCompartmentRef.current = findKeymapCompartment
    const freshState = createState(
      content,
      path,
      editable,
      compartment,
      gutterCompartment,
      lezerCompartment,
      findKeymapCompartment,
      hasReferenceGutter,
      docKey,
      codeThemeRef.current,
      forceHighlightRef.current,
    )
    view.setState(freshState)
    if (referencedRangesRef.current.length > 0) {
      view.dispatch({ effects: setReferencedRangesEffect.of(referencedRangesRef.current) })
    }
    docChangedRef.current?.()

    if (cacheKey) {
      touchCache(cacheKey, {
        state: view.state,
        scrollTop,
        loadId,
        editableCompartment: compartment,
        referenceGutterCompartment: gutterCompartment,
        lezerHighlightCompartment: lezerCompartment,
        findKeymapCompartment,
      })
    }

    if (scrollTop > 0) {
      requestAnimationFrame(() => {
        if (viewRef.current === view) view.scrollDOM.scrollTop = scrollTop
      })
    }
  }, [cacheKey, path, loadId])

  // Reconfigure editable / readOnly in place via Compartment without rebuilding EditorView or losing undo stack.
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: compartmentRef.current.reconfigure([
        EditorState.readOnly.of(!editable),
        EditorView.editable.of(editable),
      ]),
    })
  }, [editable])

  // Reconfigure Shiki theme / forceHighlight in place without losing undo stack or scroll position.
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: setShikiConfigEffect.of(
        buildShikiConfig(docKey, path, codeTheme, forceHighlight, lezerCompartmentRef.current),
      ),
    })
  }, [codeTheme, forceHighlight, docKey, path])

  // Reconfigure reference gutter visibility in place.
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: gutterCompartmentRef.current.reconfigure(hasReferenceGutter ? referenceLineGutter : []),
    })
  }, [hasReferenceGutter])

  // Sync composer-referenced line highlights & gutter dots.
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: setReferencedRangesEffect.of(referencedRanges ?? []),
    })
  }, [referencedRanges, cacheKey, loadId])

  // Reconcile external clean content updates (e.g., refreshActiveIfChanged) while preserving scroll position.
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    if (view.state.doc.toString() === content) return
    const savedScroll = view.scrollDOM.scrollTop
    applyingExternalRef.current = true
    try {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: content },
      })
    } finally {
      applyingExternalRef.current = false
    }
    requestAnimationFrame(() => {
      if (viewRef.current === view) view.scrollDOM.scrollTop = savedScroll
    })
  }, [content])

  // Subscribe to store eviction events so closed/LRU-evicted tabs release their EditorStates.
  useEffect(() => {
    if (!subscribeEvict) return
    return subscribeEvict(evictEditorStateCache)
  }, [subscribeEvict])

  // Jump to requested line / column and briefly highlight target range.
  useEffect(() => {
    const view = viewRef.current
    if (!view || !line || !Number.isFinite(line)) return
    const startLineNo = clampLine(view.state.doc, line)
    const endLineNo =
      endLine && Number.isFinite(endLine) ? clampLine(view.state.doc, Math.max(line, endLine)) : startLineNo
    const target = view.state.doc.line(startLineNo)
    const offset = target.from + Math.max(0, Math.min((column ?? 1) - 1, target.length))
    view.dispatch({
      selection: { anchor: offset },
      effects: [
        EditorView.scrollIntoView(offset, { y: 'center' }),
        setFlashRangeEffect.of({ startLine: startLineNo, endLine: endLineNo }),
      ],
    })
    if (flashTimerRef.current !== undefined) clearTimeout(flashTimerRef.current)
    flashTimerRef.current = setTimeout(() => {
      flashTimerRef.current = undefined
      if (viewRef.current === view) {
        view.dispatch({ effects: setFlashRangeEffect.of(null) })
      }
    }, 1200)
    lineHandledRef.current?.()
  }, [line, endLine, column, path, cacheKey])

  return (
    <div
      className="file-editor flex min-h-0 flex-1 flex-col overflow-hidden"
      data-cross-appearance={crossSurfaceVars ? 'true' : undefined}
      style={syntaxVars}
    >
      {showMinifiedBanner && (
        <div
          role="status"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-border/70 bg-card/70 px-3 py-1 text-xs text-muted-foreground"
        >
          <span>检测到超长行或压缩文件，已暂停 Shiki 精染以保持流畅。</span>
          <button
            type="button"
            className="shrink-0 rounded px-2 py-0.5 font-medium text-foreground underline decoration-border underline-offset-2 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
            onClick={() => {
              setForcedHighlightKeys((prev) => {
                if (prev.has(docKey)) return prev
                const next = new Set(prev)
                next.add(docKey)
                return next
              })
            }}
          >
            强制高亮
          </button>
        </div>
      )}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div ref={parent} className="h-full w-full overflow-hidden" />
        <FindOverviewRuler positions={findRulerPositions} visible={findOpen} />
      </div>
    </div>
  )
}
