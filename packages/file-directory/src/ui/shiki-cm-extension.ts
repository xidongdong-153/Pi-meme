import {
  type Compartment,
  type Extension,
  Prec,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type Text,
} from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import type { CodeThemeId } from '@pi-meme/contracts/settings'
import { detectLanguageFromPath } from '@pi-meme/ui/lib/code-language'
import {
  getShikiWorkerClient,
  type ShikiChunkResult,
  type ShikiJobHandle,
  type ShikiTokenStyle,
} from '@pi-meme/ui/lib/shiki-worker-client'

const MAX_SHIKI_L1_CACHE = 24
const EDIT_DEBOUNCE_MS = 100
const SCROLL_DEBOUNCE_MS = 24
const VIEWPORT_OVERSCAN_LINES = 100
const MINIFIED_SAMPLE_LINES = 20
const MINIFIED_MAX_LINE_LENGTH = 4000
const MINIFIED_AVG_LINE_LENGTH = 500
const MINIFIED_TINY_FILE_MAX_LINES = 5
const MINIFIED_TINY_FILE_MIN_BYTES = 65_536

// @shikijs/vscode-textmate FontStyle 位掩码（保持零直接依赖 shiki 内部包）
const FONT_STYLE_ITALIC = 1
const FONT_STYLE_BOLD = 2
const FONT_STYLE_UNDERLINE = 4
const FONT_STYLE_STRIKETHROUGH = 8

export type ShikiExtensionConfig = {
  docKey: string
  filePath: string
  themeId: CodeThemeId
  forceHighlight: boolean
  lezerHighlightCompartment: Compartment
  fallbackLezerHighlight: Extension
  noopHighlight: Extension
  onMinifiedChange?: (docKey: string, minified: boolean) => void
}

type LineTokenSlice = {
  chunk: ShikiChunkResult
  offset: number
  count: number
}

type CachedShikiDoc = {
  cacheKey: string
  docKey: string
  lang: string
  themeId: CodeThemeId
  revision: number
  doc: Text
  lineMap: Map<number, LineTokenSlice>
}

const shikiL1Cache = new Map<string, CachedShikiDoc>()
const docRevisions = new Map<string, number>()
const markDecorationCache = new Map<string, Decoration>()

function makeL1CacheKey(docKey: string, lang: string, themeId: CodeThemeId): string {
  return JSON.stringify([docKey, lang, themeId])
}

function nextDocRevision(docKey: string): number {
  const next = (docRevisions.get(docKey) ?? 0) + 1
  docRevisions.set(docKey, next)
  return next
}

function touchL1Cache(entry: CachedShikiDoc): void {
  shikiL1Cache.delete(entry.cacheKey)
  shikiL1Cache.set(entry.cacheKey, entry)
  while (shikiL1Cache.size > MAX_SHIKI_L1_CACHE) {
    const oldest = shikiL1Cache.keys().next().value
    if (oldest === undefined) break
    shikiL1Cache.delete(oldest)
  }
}

function getL1CacheEntry(docKey: string, lang: string, themeId: CodeThemeId): CachedShikiDoc | undefined {
  const key = makeL1CacheKey(docKey, lang, themeId)
  const entry = shikiL1Cache.get(key)
  if (!entry) return undefined
  touchL1Cache(entry)
  return entry
}

/** 清理主线程 Shiki L1 缓存并通知 Worker 释放对应文档检查点。 */
export function evictShikiCache(keys: string[]): void {
  if (!keys.length) return
  const keySet = new Set(keys)
  const workerClient = getShikiWorkerClient()
  for (const [cacheKey, entry] of shikiL1Cache) {
    if (keySet.has(entry.docKey)) {
      shikiL1Cache.delete(cacheKey)
    }
  }
  for (const docKey of keySet) {
    docRevisions.delete(docKey)
    workerClient.evict(docKey)
  }
}

/** 快速抽检超长单行 / minified 文件，避免在无换行压缩产物上浪费高亮算力。 */
export function isMinifiedDocument(doc: Text): boolean {
  if (doc.length === 0) return false
  if (doc.lines < MINIFIED_TINY_FILE_MAX_LINES && doc.length > MINIFIED_TINY_FILE_MIN_BYTES) {
    return true
  }
  const sampleCount = Math.min(MINIFIED_SAMPLE_LINES, doc.lines)
  let maxLen = 0
  let totalLen = 0
  for (let i = 1; i <= sampleCount; i += 1) {
    const len = doc.line(i).length
    if (len > maxLen) maxLen = len
    totalLen += len
  }
  const avgLen = sampleCount > 0 ? totalLen / sampleCount : 0
  return maxLen > MINIFIED_MAX_LINE_LENGTH && avgLen > MINIFIED_AVG_LINE_LENGTH
}

function getMarkDecoration(style: ShikiTokenStyle): Decoration | null {
  const color = style.color
  const fontStyle = style.fontStyle ?? 0
  if (!color && (fontStyle === 0 || fontStyle === -1)) return null

  const key = `${color ?? ''}|${fontStyle}`
  const cached = markDecorationCache.get(key)
  if (cached) return cached

  const declarations: string[] = []
  if (color) declarations.push(`color:${color}`)
  if (fontStyle > 0) {
    if (fontStyle & FONT_STYLE_ITALIC) declarations.push('font-style:italic')
    if (fontStyle & FONT_STYLE_BOLD) declarations.push('font-weight:bold')
    const decorations: string[] = []
    if (fontStyle & FONT_STYLE_UNDERLINE) decorations.push('underline')
    if (fontStyle & FONT_STYLE_STRIKETHROUGH) decorations.push('line-through')
    if (decorations.length > 0) {
      declarations.push(`text-decoration:${decorations.join(' ')}`)
    }
  }
  if (declarations.length === 0) return null

  // 绝不设置 background，避免干扰选区、括号匹配、搜索高亮与引用行高亮
  const mark = Decoration.mark({
    class: 'cm-shiki-tok',
    attributes: { style: declarations.join(';') },
  })
  if (markDecorationCache.size > 512) {
    markDecorationCache.clear()
  }
  markDecorationCache.set(key, mark)
  return mark
}

function applyChunkToEntry(entry: CachedShikiDoc, chunk: ShikiChunkResult): void {
  const { startLine, endLine, lineTokenCounts, optimistic } = chunk
  let cursor = 0
  for (let lineIdx = startLine; lineIdx < endLine; lineIdx += 1) {
    const localIdx = lineIdx - startLine
    const count = lineTokenCounts[localIdx] ?? 0
    if (!optimistic) {
      entry.lineMap.set(lineIdx, { chunk, offset: cursor, count })
    } else {
      const existing = entry.lineMap.get(lineIdx)
      if (!existing || existing.chunk.optimistic) {
        entry.lineMap.set(lineIdx, { chunk, offset: cursor, count })
      }
    }
    cursor += count * 3
  }
}

function buildVisibleDecorations(view: EditorView, entry: CachedShikiDoc): DecorationSet {
  const { doc } = view.state
  const builder = new RangeSetBuilder<Decoration>()
  let lastLineNo = 0
  let lastAddedFrom = -1

  for (const range of view.visibleRanges) {
    const startLineNo = doc.lineAt(range.from).number
    const endLineNo = doc.lineAt(range.to).number
    for (let lineNo = startLineNo; lineNo <= endLineNo; lineNo += 1) {
      if (lineNo <= lastLineNo) continue
      lastLineNo = lineNo

      const slice = entry.lineMap.get(lineNo - 1)
      if (!slice || slice.count === 0) continue

      const line = doc.line(lineNo)
      const { chunk, offset, count } = slice
      const { data, palette } = chunk
      let prevEnd = line.from

      for (let i = 0; i < count; i += 1) {
        const base = offset + i * 3
        const rawStart = data[base] ?? 0
        const rawEnd = data[base + 1] ?? 0
        const styleId = data[base + 2] ?? -1
        const style = styleId >= 0 ? palette[styleId] : undefined
        if (!style) continue

        const from = Math.max(prevEnd, Math.min(line.from + rawStart, line.to))
        const to = Math.max(from, Math.min(line.from + rawEnd, line.to))
        if (to <= from || from < lastAddedFrom) continue

        const mark = getMarkDecoration(style)
        if (!mark) continue

        builder.add(from, to, mark)
        prevEnd = to
        lastAddedFrom = from
      }
    }
  }

  return builder.finish()
}

function getVisibleLineBounds(view: EditorView): { startLine: number; endLine: number } {
  const { doc } = view.state
  if (doc.lines === 0 || view.visibleRanges.length === 0) {
    return { startLine: 0, endLine: Math.min(doc.lines, VIEWPORT_OVERSCAN_LINES) }
  }
  const first = view.visibleRanges[0]!
  const last = view.visibleRanges[view.visibleRanges.length - 1]!
  const startLine = Math.max(0, doc.lineAt(first.from).number - 1)
  const endLine = Math.min(doc.lines, doc.lineAt(last.to).number)
  return { startLine, endLine }
}

function isRangeFullyCovered(
  entry: CachedShikiDoc,
  startLine: number,
  endLine: number,
  requirePrecise: boolean,
): boolean {
  for (let lineIdx = startLine; lineIdx < endLine; lineIdx += 1) {
    const slice = entry.lineMap.get(lineIdx)
    if (!slice) return false
    if (requirePrecise && slice.chunk.optimistic) return false
  }
  return true
}

function sameConfig(a: ShikiExtensionConfig, b: ShikiExtensionConfig): boolean {
  return (
    a.docKey === b.docKey &&
    a.filePath === b.filePath &&
    a.themeId === b.themeId &&
    a.forceHighlight === b.forceHighlight &&
    a.lezerHighlightCompartment === b.lezerHighlightCompartment &&
    a.fallbackLezerHighlight === b.fallbackLezerHighlight &&
    a.noopHighlight === b.noopHighlight
  )
}

export const setShikiConfigEffect = StateEffect.define<ShikiExtensionConfig>()
const setShikiDecorationsEffect = StateEffect.define<DecorationSet>()
const setShikiActiveEffect = StateEffect.define<boolean>()

const shikiConfigField = StateField.define<ShikiExtensionConfig | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setShikiConfigEffect)) return effect.value
    }
    return value
  },
})

const shikiActiveField = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setShikiActiveEffect)) return effect.value
    }
    return value
  },
})

// 使用 Prec.highest 叠加在 Lezer AST 之上（就绪后 Lezer 已切为 noopHighlight）
const shikiDecorationsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, tr) {
    let next = tr.docChanged ? decorations.map(tr.changes) : decorations
    for (const effect of tr.effects) {
      if (effect.is(setShikiDecorationsEffect)) {
        next = effect.value
      }
    }
    return next
  },
  provide: (field) => Prec.highest(EditorView.decorations.from(field)),
})

function createShikiViewPlugin() {
  return ViewPlugin.fromClass(
    class ShikiHighlighterPlugin {
      private activeJob: ShikiJobHandle | null = null
      private activeJobRange: { startLine: number; endLine: number } | null = null
      private editTimer: ReturnType<typeof setTimeout> | null = null
      private scrollTimer: ReturnType<typeof setTimeout> | null = null
      private pendingDirtyLine: number | undefined
      private activeEntry: CachedShikiDoc | null = null
      private lastLang = ''
      private lastConfig: ShikiExtensionConfig | null = null
      private lastMinifiedState: { key: string; minified: boolean } | null = null
      private syncQueued = false
      private pendingForceReset = false
      private destroyed = false

      constructor(private readonly view: EditorView) {
        const config = view.state.field(shikiConfigField, false)
        if (config) {
          this.lastConfig = config
          this.queueSync(false)
        }
      }

      private queueSync(forceReset: boolean): void {
        if (forceReset) this.pendingForceReset = true
        if (this.syncQueued) return
        this.syncQueued = true
        queueMicrotask(() => {
          this.syncQueued = false
          const shouldReset = this.pendingForceReset
          this.pendingForceReset = false
          if (this.destroyed) return
          const config = this.view.state.field(shikiConfigField, false)
          if (config) {
            this.lastConfig = config
            this.syncForConfig(config, shouldReset)
          }
        })
      }

      update(update: ViewUpdate): void {
        const config = update.state.field(shikiConfigField, false)
        if (!config) return

        const configChanged = !this.lastConfig || !sameConfig(this.lastConfig, config)
        if (configChanged) {
          const prev = this.lastConfig
          this.lastConfig = config
          const themeOrKeyChanged =
            !prev ||
            prev.docKey !== config.docKey ||
            prev.filePath !== config.filePath ||
            prev.themeId !== config.themeId ||
            prev.forceHighlight !== config.forceHighlight
          if (themeOrKeyChanged) {
            this.pendingDirtyLine = undefined
            this.clearTimers()
            this.cancelJob()
            this.queueSync(true)
            return
          }
        }

        if (update.docChanged) {
          const doc = update.state.doc
          let earliestLine: number | undefined
          update.changes.iterChangedRanges((fromA, _toA, fromB) => {
            const lineIdx = Math.max(0, doc.lineAt(Math.min(fromB, doc.length)).number - 1)
            if (earliestLine === undefined || lineIdx < earliestLine) {
              earliestLine = lineIdx
            }
            const lineA = Math.max(
              0,
              update.startState.doc.lineAt(Math.min(fromA, update.startState.doc.length)).number - 1,
            )
            if (earliestLine === undefined || lineA < earliestLine) {
              earliestLine = lineA
            }
          })
          if (earliestLine !== undefined) {
            this.pendingDirtyLine =
              this.pendingDirtyLine === undefined ? earliestLine : Math.min(this.pendingDirtyLine, earliestLine)
          }
          this.scheduleEditTokenize()
          return
        }

        if (update.viewportChanged || update.geometryChanged) {
          this.scheduleScrollTokenize()
        }
      }

      destroy(): void {
        this.destroyed = true
        this.clearTimers()
        this.cancelJob()
      }

      private clearTimers(): void {
        if (this.editTimer !== null) {
          clearTimeout(this.editTimer)
          this.editTimer = null
        }
        if (this.scrollTimer !== null) {
          clearTimeout(this.scrollTimer)
          this.scrollTimer = null
        }
      }

      private cancelJob(): void {
        if (this.activeJob) {
          this.activeJob.cancel()
          this.activeJob = null
          this.activeJobRange = null
        }
      }

      private notifyMinified(config: ShikiExtensionConfig, minified: boolean): void {
        const prev = this.lastMinifiedState
        if (prev && prev.key === config.docKey && prev.minified === minified) return
        this.lastMinifiedState = { key: config.docKey, minified }
        config.onMinifiedChange?.(config.docKey, minified)
      }

      private resolveLanguage(config: ShikiExtensionConfig): string {
        const doc = this.view.state.doc
        const firstLine = doc.lines > 0 ? doc.line(1).text : ''
        return detectLanguageFromPath(config.filePath, firstLine)
      }

      private applyFallback(config: ShikiExtensionConfig): void {
        const isActive = this.view.state.field(shikiActiveField, false) ?? false
        const hasDecos = (this.view.state.field(shikiDecorationsField, false)?.size ?? 0) > 0
        if (!isActive && !hasDecos) {
          this.view.dispatch({
            effects: config.lezerHighlightCompartment.reconfigure(config.fallbackLezerHighlight),
          })
          return
        }
        this.view.dispatch({
          effects: [
            config.lezerHighlightCompartment.reconfigure(config.fallbackLezerHighlight),
            setShikiDecorationsEffect.of(Decoration.none),
            setShikiActiveEffect.of(false),
          ],
        })
      }

      private applyEntryDecorations(config: ShikiExtensionConfig, entry: CachedShikiDoc): void {
        const decorations = buildVisibleDecorations(this.view, entry)
        const wasActive = this.view.state.field(shikiActiveField, false) ?? false
        const effects: StateEffect<unknown>[] = [setShikiDecorationsEffect.of(decorations)]
        if (!wasActive) {
          effects.push(
            config.lezerHighlightCompartment.reconfigure(config.noopHighlight),
            setShikiActiveEffect.of(true),
          )
        }
        this.view.dispatch({ effects })
      }

      private syncForConfig(config: ShikiExtensionConfig, forceReset: boolean): void {
        if (this.destroyed) return
        const doc = this.view.state.doc
        const minified = isMinifiedDocument(doc)
        this.notifyMinified(config, minified)

        if (minified && !config.forceHighlight) {
          this.activeEntry = null
          this.applyFallback(config)
          return
        }

        const lang = this.resolveLanguage(config)
        this.lastLang = lang
        if (lang === 'text' || doc.length === 0) {
          this.activeEntry = null
          this.applyFallback(config)
          return
        }

        const cached = getL1CacheEntry(config.docKey, lang, config.themeId)
        const { startLine, endLine } = getVisibleLineBounds(this.view)
        if (cached && cached.doc.eq(doc)) {
          this.activeEntry = cached
          if (isRangeFullyCovered(cached, startLine, endLine, false)) {
            this.applyEntryDecorations(config, cached)
            if (isRangeFullyCovered(cached, startLine, endLine, true)) {
              return
            }
          }
          this.requestTokenize(config, lang, cached, undefined)
          return
        }

        if (forceReset) {
          // 主题/文件变更时切回已更新 CSS 变量的升级版 Lezer 兜底，避免残留旧主题颜色
          this.applyFallback(config)
        }

        const entry: CachedShikiDoc = {
          cacheKey: makeL1CacheKey(config.docKey, lang, config.themeId),
          docKey: config.docKey,
          lang,
          themeId: config.themeId,
          revision: nextDocRevision(config.docKey),
          doc,
          lineMap: new Map(),
        }
        touchL1Cache(entry)
        this.activeEntry = entry
        this.requestTokenize(config, lang, entry, undefined)
      }

      private scheduleEditTokenize(): void {
        if (this.editTimer !== null) clearTimeout(this.editTimer)
        this.editTimer = setTimeout(() => {
          this.editTimer = null
          if (this.destroyed) return
          const config = this.lastConfig
          if (!config) return
          const dirtyLine = this.pendingDirtyLine
          this.pendingDirtyLine = undefined

          const doc = this.view.state.doc
          const minified = isMinifiedDocument(doc)
          this.notifyMinified(config, minified)
          if (minified && !config.forceHighlight) {
            this.cancelJob()
            this.activeEntry = null
            this.applyFallback(config)
            return
          }

          const lang = this.resolveLanguage(config)
          if (lang === 'text' || doc.length === 0) {
            this.cancelJob()
            this.activeEntry = null
            this.applyFallback(config)
            return
          }

          // 语言发生变化（如首行 shebang 被编辑）时清空旧缓存条目
          const revision = nextDocRevision(config.docKey)
          const reuseEntry =
            this.activeEntry &&
            this.activeEntry.docKey === config.docKey &&
            this.activeEntry.lang === lang &&
            this.activeEntry.themeId === config.themeId &&
            dirtyLine !== undefined

          const entry: CachedShikiDoc = {
            cacheKey: makeL1CacheKey(config.docKey, lang, config.themeId),
            docKey: config.docKey,
            lang,
            themeId: config.themeId,
            revision,
            doc,
            lineMap: new Map(),
          }
          if (reuseEntry && this.activeEntry && dirtyLine !== undefined) {
            // 保留编辑行之前未受影响的精确行缓存，减少抖动
            for (const [lineIdx, slice] of this.activeEntry.lineMap) {
              if (lineIdx < dirtyLine && !slice.chunk.optimistic) {
                entry.lineMap.set(lineIdx, slice)
              }
            }
          }
          this.lastLang = lang
          this.activeEntry = entry
          touchL1Cache(entry)
          this.requestTokenize(config, lang, entry, dirtyLine)
        }, EDIT_DEBOUNCE_MS)
      }

      private scheduleScrollTokenize(): void {
        if (this.scrollTimer !== null) clearTimeout(this.scrollTimer)
        this.scrollTimer = setTimeout(() => {
          this.scrollTimer = null
          if (this.destroyed) return
          const config = this.lastConfig
          const entry = this.activeEntry
          if (!config || !entry) return
          if (!entry.doc.eq(this.view.state.doc)) return

          const { startLine, endLine } = getVisibleLineBounds(this.view)
          if (isRangeFullyCovered(entry, startLine, endLine, false)) {
            this.applyEntryDecorations(config, entry)
          }
          if (isRangeFullyCovered(entry, startLine, endLine, true)) {
            return
          }
          if (
            this.activeJob &&
            this.activeJobRange &&
            this.activeJobRange.startLine <= startLine &&
            this.activeJobRange.endLine >= endLine
          ) {
            return
          }
          this.requestTokenize(config, this.lastLang || entry.lang, entry, undefined)
        }, SCROLL_DEBOUNCE_MS)
      }

      private requestTokenize(
        config: ShikiExtensionConfig,
        lang: string,
        entry: CachedShikiDoc,
        dirtyLine: number | undefined,
      ): void {
        this.cancelJob()

        const doc = this.view.state.doc
        const totalLines = doc.lines
        if (totalLines === 0) return

        const vis = getVisibleLineBounds(this.view)
        const startLine = Math.max(0, vis.startLine - VIEWPORT_OVERSCAN_LINES)
        const endLine = Math.min(totalLines, vis.endLine + VIEWPORT_OVERSCAN_LINES)

        const workerClient = getShikiWorkerClient()
        let receivedAnyChunk = false
        this.activeJobRange = { startLine: vis.startLine, endLine: vis.endLine }

        const handle = workerClient.tokenize(
          {
            docKey: config.docKey,
            revision: entry.revision,
            lang,
            themeId: config.themeId,
            lines: doc.toJSON(),
            startLine,
            endLine,
            priorityStart: vis.startLine,
            priorityEnd: vis.endLine,
            ...(dirtyLine !== undefined ? { dirtyLine } : {}),
          },
          {
            onChunk: (chunk) => {
              if (this.destroyed) return
              if (this.activeJob?.jobId !== chunk.jobId) return
              if (
                chunk.docKey !== entry.docKey ||
                chunk.revision !== entry.revision ||
                chunk.themeId !== entry.themeId
              ) {
                return
              }
              if (!entry.doc.eq(this.view.state.doc)) return

              receivedAnyChunk = true
              applyChunkToEntry(entry, chunk)
              touchL1Cache(entry)
              this.applyEntryDecorations(config, entry)
            },
            onDone: () => {
              if (this.activeJob?.jobId === handle.jobId) {
                this.activeJob = null
                this.activeJobRange = null
              }
              if (this.destroyed) return
              if (!receivedAnyChunk && entry.lineMap.size === 0) {
                this.applyFallback(config)
              }
            },
            onError: () => {
              if (this.activeJob?.jobId === handle.jobId) {
                this.activeJob = null
                this.activeJobRange = null
              }
              if (this.destroyed) return
              if (entry.lineMap.size === 0) {
                this.applyFallback(config)
              }
            },
          },
        )
        this.activeJob = handle
      }
    },
  )
}

/** 创建 CodeMirror 6 Shiki 精染扩展，负责按视口增量渲染并无冲突接管 Lezer HighlightStyle。 */
export function createShikiExtension(initialConfig: ShikiExtensionConfig): Extension {
  return [shikiConfigField.init(() => initialConfig), shikiActiveField, shikiDecorationsField, createShikiViewPlugin()]
}
