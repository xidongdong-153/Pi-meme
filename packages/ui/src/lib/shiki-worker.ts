/**
 * 纯浏览器 ES Module Shiki Web Worker（严禁导入 React 或 Node 模块）。
 *
 * - 使用单当前激活主题 `codeToTokensBase` + `getLastGrammarState`（无 2× 双主题算力浪费）。
 * - 按需懒加载单门语言与当前主题。
 * - 200 行 `GrammarState` 检查点缓存 + 大文件（>1500 行）视口乐观预热 + `_StateStackImpl.equals` 早停。
 * - 强制 `tokenizeMaxLineLength: 4000`、`tokenizeTimeLimit: 500`。
 * - Style Interning + Transferable `Int32Array` 三元组 `[colStart, colEnd, styleId]` 零拷贝回传。
 */
import { createHighlighterCore, type GrammarState, type HighlighterCore, type ThemedToken } from 'shiki/core'
import { createOnigurumaEngine } from 'shiki/engine/oniguruma'
import type { CodeThemeId } from '@pi-meme/contracts/settings'
import { resolveShikiLanguage, shikiLanguageLoaders } from './shiki-langs'
import { isValidCodeThemeId, loadShikiTheme } from './syntax-themes'

const CHUNK_SIZE = 200
const LARGE_FILE_THRESHOLD = 1500
const OPTIMISTIC_WARMUP_LINES = 30
const MAX_CACHED_DOCS = 32
const TOKENIZE_MAX_LINE_LENGTH = 4000
const TOKENIZE_TIME_LIMIT = 500
const YIELD_INTERVAL_MS = 12

export type ShikiTokenStyle = {
  color?: string
  fontStyle?: number
}

export type ShikiTokenizeMessage = {
  type: 'tokenize'
  jobId: number
  docKey: string
  revision: number
  lang: string
  themeId: CodeThemeId
  lines: string[]
  startLine: number
  endLine: number
  fullFromStart?: boolean
  priorityStart?: number
  priorityEnd?: number
  dirtyLine?: number
}

export type ShikiCancelMessage = {
  type: 'cancel'
  jobId: number
}

export type ShikiEvictMessage = {
  type: 'evict'
  docKey: string
}

export type ShikiWorkerRequest = ShikiTokenizeMessage | ShikiCancelMessage | ShikiEvictMessage

export type ShikiChunkMessage = {
  type: 'chunk'
  jobId: number
  docKey: string
  revision: number
  lang: string
  themeId: CodeThemeId
  startLine: number
  endLine: number
  optimistic: boolean
  palette: ShikiTokenStyle[]
  /** 扁平三元组 [colStart, colEnd, styleId, ...]（UTF-16 行内偏移）。 */
  data: Int32Array
  /** 每一行包含的三元组数量，长度等于 endLine - startLine。 */
  lineTokenCounts: Int32Array
}

export type ShikiDoneMessage = {
  type: 'done'
  jobId: number
  docKey: string
  revision: number
  lang: string
  themeId: CodeThemeId
}

export type ShikiErrorMessage = {
  type: 'error'
  jobId: number
  docKey: string
  revision: number
  error: string
}

export type ShikiEvictedMessage = {
  type: 'evicted'
  docKey: string
}

export type ShikiWorkerResponse = ShikiChunkMessage | ShikiDoneMessage | ShikiErrorMessage | ShikiEvictedMessage

interface DedicatedWorkerScopeLike {
  onmessage: ((event: MessageEvent<ShikiWorkerRequest>) => void) | null
  postMessage: (message: ShikiWorkerResponse, transfer?: Transferable[]) => void
}

type DocCache = {
  docKey: string
  revision: number
  lang: string
  themeId: CodeThemeId
  checkpoints: Map<number, GrammarState>
}

type ComparableStack = {
  equals?: (other: unknown) => boolean
}

const workerScope = globalThis as unknown as DedicatedWorkerScopeLike

let highlighterInstance: HighlighterCore | null = null
let highlighterPromise: Promise<HighlighterCore> | null = null
let activeTheme: CodeThemeId | null = null
const loadedThemes = new Set<CodeThemeId>()
const loadedLanguages = new Set<string>()
const failedLanguages = new Set<string>()
const pendingLanguages = new Map<string, Promise<boolean>>()
const pendingThemes = new Map<CodeThemeId, Promise<boolean>>()
const docCaches = new Map<string, DocCache>()
const cancelledJobs = new Set<number>()

function isCancelled(jobId: number): boolean {
  return cancelledJobs.has(jobId)
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
}

async function ensureHighlighter(): Promise<HighlighterCore> {
  if (highlighterInstance) return highlighterInstance
  if (!highlighterPromise) {
    highlighterPromise = createHighlighterCore({
      engine: createOnigurumaEngine(import('shiki/wasm')),
      themes: [],
      langs: [],
    })
      .then((instance) => {
        highlighterInstance = instance
        return instance
      })
      .catch((cause: unknown) => {
        highlighterPromise = null
        throw cause
      })
  }
  return highlighterPromise
}

async function ensureTheme(highlighter: HighlighterCore, themeId: CodeThemeId): Promise<boolean> {
  if (!isValidCodeThemeId(themeId)) return false
  if (loadedThemes.has(themeId)) return true
  let loading = pendingThemes.get(themeId)
  if (!loading) {
    loading = loadShikiTheme(themeId)
      .then(async (theme) => {
        await highlighter.loadTheme(theme)
        loadedThemes.add(themeId)
        return true
      })
      .catch(() => false)
      .finally(() => {
        pendingThemes.delete(themeId)
      })
    pendingThemes.set(themeId, loading)
  }
  return loading
}

async function ensureLanguage(highlighter: HighlighterCore, lang: string): Promise<boolean> {
  const resolved = resolveShikiLanguage(lang)
  if (resolved === 'text') return false
  if (loadedLanguages.has(resolved)) return true
  if (failedLanguages.has(resolved) || !Object.hasOwn(shikiLanguageLoaders, resolved)) return false
  let loading = pendingLanguages.get(resolved)
  if (!loading) {
    loading = highlighter
      .loadLanguage(shikiLanguageLoaders[resolved]!())
      .then(() => {
        loadedLanguages.add(resolved)
        return true
      })
      .catch(() => {
        failedLanguages.add(resolved)
        return false
      })
      .finally(() => {
        pendingLanguages.delete(resolved)
      })
    pendingLanguages.set(resolved, loading)
  }
  return loading
}

function clearAllCheckpoints(): void {
  for (const cache of docCaches.values()) {
    cache.checkpoints.clear()
  }
}

function touchDocCache(docKey: string, revision: number, lang: string, themeId: CodeThemeId): DocCache {
  let cache = docCaches.get(docKey)
  if (cache) {
    docCaches.delete(docKey)
    if (cache.lang !== lang || cache.themeId !== themeId) {
      cache.checkpoints.clear()
      cache.lang = lang
      cache.themeId = themeId
      cache.revision = revision
    }
  } else {
    cache = {
      docKey,
      revision,
      lang,
      themeId,
      checkpoints: new Map(),
    }
  }
  docCaches.set(docKey, cache)

  while (docCaches.size > MAX_CACHED_DOCS) {
    const oldestKey = docCaches.keys().next().value as string | undefined
    if (!oldestKey) break
    docCaches.delete(oldestKey)
    workerScope.postMessage({ type: 'evicted', docKey: oldestKey })
  }
  return cache
}

function grammarStatesEqual(a: GrammarState | undefined, b: GrammarState | undefined, themeId: string): boolean {
  if (!a || !b) return false
  const stackA = a.getInternalStack(themeId) as ComparableStack | undefined
  const stackB = b.getInternalStack(themeId) as ComparableStack | undefined
  if (!stackA || !stackB || typeof stackA.equals !== 'function') return false
  return stackA.equals(stackB)
}

function findNearestCheckpoint(checkpoints: Map<number, GrammarState>, beforeLine: number): number {
  let best = 0
  for (const cpLine of checkpoints.keys()) {
    if (cpLine <= beforeLine && cpLine > best) {
      best = cpLine
    }
  }
  return best
}

function packTokens(
  tokenLines: ThemedToken[][],
  sliceOffset: number,
  sliceCount: number,
): { palette: ShikiTokenStyle[]; data: Int32Array; lineTokenCounts: Int32Array } {
  const palette: ShikiTokenStyle[] = []
  const styleToId = new Map<string, number>()
  const triples: number[] = []
  const lineTokenCounts = new Int32Array(sliceCount)

  for (let i = 0; i < sliceCount; i++) {
    const lineTokens = tokenLines[sliceOffset + i]
    if (!lineTokens || lineTokens.length === 0) {
      lineTokenCounts[i] = 0
      continue
    }
    let col = 0
    let emitted = 0
    for (let t = 0; t < lineTokens.length; t++) {
      const token = lineTokens[t]!
      const len = token.content.length
      const colStart = col
      const colEnd = col + len
      col = colEnd
      if (len === 0) continue

      const color = token.color
      const fontStyle = token.fontStyle ?? 0
      if (!color && fontStyle === 0) continue

      const key = `${color ?? ''}|${fontStyle}`
      let styleId = styleToId.get(key)
      if (styleId === undefined) {
        styleId = palette.length
        styleToId.set(key, styleId)
        palette.push(fontStyle !== 0 ? { ...(color ? { color } : {}), fontStyle } : { color })
      }
      triples.push(colStart, colEnd, styleId)
      emitted++
    }
    lineTokenCounts[i] = emitted
  }

  return {
    palette,
    data: new Int32Array(triples),
    lineTokenCounts,
  }
}

function emitChunk(
  msg: ShikiTokenizeMessage,
  resolvedLang: string,
  startLine: number,
  endLine: number,
  optimistic: boolean,
  tokenLines: ThemedToken[][],
  sliceOffset: number,
): void {
  const count = endLine - startLine
  if (count <= 0) return
  const { palette, data, lineTokenCounts } = packTokens(tokenLines, sliceOffset, count)
  workerScope.postMessage(
    {
      type: 'chunk',
      jobId: msg.jobId,
      docKey: msg.docKey,
      revision: msg.revision,
      lang: resolvedLang,
      themeId: msg.themeId,
      startLine,
      endLine,
      optimistic,
      palette,
      data,
      lineTokenCounts,
    },
    [data.buffer, lineTokenCounts.buffer],
  )
}

async function handleTokenize(msg: ShikiTokenizeMessage): Promise<void> {
  const { jobId, docKey, revision, themeId, lines } = msg
  if (isCancelled(jobId)) return

  const resolvedLang = resolveShikiLanguage(msg.lang)
  const totalLines = lines.length
  const startLine = Math.max(0, Math.min(msg.startLine, totalLines))
  const endLine = Math.max(startLine, Math.min(msg.endLine, totalLines))

  if (totalLines === 0 || startLine >= endLine || resolvedLang === 'text') {
    if (!isCancelled(jobId)) {
      workerScope.postMessage({ type: 'done', jobId, docKey, revision, lang: resolvedLang, themeId })
    }
    return
  }

  const highlighter = await ensureHighlighter()
  if (isCancelled(jobId)) return

  const [themeOk, langOk] = await Promise.all([
    ensureTheme(highlighter, themeId),
    ensureLanguage(highlighter, resolvedLang),
  ])
  if (isCancelled(jobId)) return

  if (!themeOk || !langOk) {
    workerScope.postMessage({ type: 'done', jobId, docKey, revision, lang: resolvedLang, themeId })
    return
  }

  // 切换主题必须清空旧主题检查点，避免 ShikiError: grammarState.themes mismatch
  if (activeTheme !== themeId) {
    clearAllCheckpoints()
    activeTheme = themeId
  }

  const cache = touchDocCache(docKey, revision, resolvedLang, themeId)
  if (msg.dirtyLine !== undefined) {
    const validCpLimit = Math.floor(Math.max(0, msg.dirtyLine) / CHUNK_SIZE) * CHUNK_SIZE
    for (const cpLine of [...cache.checkpoints.keys()]) {
      if (cpLine > validCpLimit) {
        cache.checkpoints.delete(cpLine)
      }
    }
    cache.revision = revision
  } else if (cache.revision !== revision) {
    cache.checkpoints.clear()
    cache.revision = revision
  }

  const targetStart = Math.max(0, Math.min(msg.priorityStart ?? startLine, totalLines))
  const targetEnd = Math.max(targetStart, Math.min(msg.priorityEnd ?? endLine, totalLines))
  const nearestCp = findNearestCheckpoint(cache.checkpoints, targetStart)

  // 大文件（>1500 行）视口远离已知检查点时，先用前 30 行预热返回乐观高亮
  if (totalLines > LARGE_FILE_THRESHOLD && !msg.fullFromStart && targetStart - nearestCp > CHUNK_SIZE * 2) {
    const warmupStart = Math.max(0, targetStart - OPTIMISTIC_WARMUP_LINES)
    const optimisticCode = lines.slice(warmupStart, targetEnd).join('\n')
    const optimisticTokens = highlighter.codeToTokensBase(optimisticCode, {
      lang: resolvedLang,
      theme: themeId,
      tokenizeMaxLineLength: TOKENIZE_MAX_LINE_LENGTH,
      tokenizeTimeLimit: TOKENIZE_TIME_LIMIT,
    })
    if (isCancelled(jobId)) return
    emitChunk(msg, resolvedLang, targetStart, targetEnd, true, optimisticTokens, targetStart - warmupStart)
  }

  // 从最近检查点按 200 行 chunk 顺推精确语法状态
  let cursor = nearestCp
  let grammarState: GrammarState | undefined = cursor > 0 ? cache.checkpoints.get(cursor) : undefined
  let sliceStart = performance.now()
  const walkEnd = Math.max(endLine, targetEnd)

  while (cursor < walkEnd) {
    if (isCancelled(jobId)) return
    if (performance.now() - sliceStart >= YIELD_INTERVAL_MS) {
      await yieldToEventLoop()
      if (isCancelled(jobId)) return
      sliceStart = performance.now()
    }

    const chunkEnd = Math.min(cursor + CHUNK_SIZE, totalLines)
    const chunkText = lines.slice(cursor, chunkEnd).join('\n')
    const tokens = highlighter.codeToTokensBase(chunkText, {
      lang: resolvedLang,
      theme: themeId,
      grammarState,
      tokenizeMaxLineLength: TOKENIZE_MAX_LINE_LENGTH,
      tokenizeTimeLimit: TOKENIZE_TIME_LIMIT,
    })
    if (isCancelled(jobId)) return

    const nextState = highlighter.getLastGrammarState(tokens)
    const existingState = cache.checkpoints.get(chunkEnd)
    const canEarlyStop =
      msg.dirtyLine !== undefined &&
      cursor > msg.dirtyLine &&
      chunkEnd >= endLine &&
      grammarStatesEqual(existingState, nextState, themeId)

    if (chunkEnd % CHUNK_SIZE === 0 && nextState) {
      cache.checkpoints.set(chunkEnd, nextState)
    }

    const overlapStart = Math.max(cursor, startLine)
    const overlapEnd = Math.min(chunkEnd, endLine)
    if (overlapEnd > overlapStart) {
      emitChunk(msg, resolvedLang, overlapStart, overlapEnd, false, tokens, overlapStart - cursor)
    }

    if (canEarlyStop) break
    grammarState = nextState
    cursor = chunkEnd
  }

  if (!isCancelled(jobId)) {
    workerScope.postMessage({ type: 'done', jobId, docKey, revision, lang: resolvedLang, themeId })
  }
}

workerScope.onmessage = (event: MessageEvent<ShikiWorkerRequest>) => {
  const msg = event.data
  if (!msg) return

  if (msg.type === 'cancel') {
    cancelledJobs.add(msg.jobId)
    return
  }

  if (msg.type === 'evict') {
    docCaches.delete(msg.docKey)
    return
  }

  if (msg.type === 'tokenize') {
    void handleTokenize(msg)
      .catch((cause: unknown) => {
        if (isCancelled(msg.jobId)) return
        workerScope.postMessage({
          type: 'error',
          jobId: msg.jobId,
          docKey: msg.docKey,
          revision: msg.revision,
          error: cause instanceof Error ? cause.message : String(cause),
        })
      })
      .finally(() => {
        cancelledJobs.delete(msg.jobId)
      })
  }
}
