export type FindOptions = {
  query: string
  caseSensitive: boolean
  wholeWord: boolean
  regexp: boolean
  inSelection: boolean
}

export const DEFAULT_FIND_OPTIONS: FindOptions = {
  query: '',
  caseSensitive: false,
  wholeWord: false,
  regexp: false,
  inSelection: false,
}

export type TextMatchRange = {
  from: number
  to: number
}

export type FindRulerPositions = {
  ratios: Float32Array
  activeRatio: number
}

export type FindSnapshot = {
  total: number
  /** True when results were truncated at adapter limit or time budget. */
  capped: boolean
  /** 0-based active match index, or -1 when there are no matches. */
  activeIndex: number
  /** Syntax error or time-budget abort reason, if any. */
  error?: string
  /** True when selection scope is actively locked in the adapter. */
  hasSelectionScope: boolean
  /** Normalized vertical positions (0..1) for the scrollbar overview ruler. */
  rulerPositions?: FindRulerPositions
}

export const EMPTY_FIND_SNAPSHOT: FindSnapshot = {
  total: 0,
  capped: false,
  activeIndex: -1,
  hasSelectionScope: false,
}

export type FindSeed = {
  seedQuery?: string
  suggestInSelection?: boolean
}

export interface FileFindAdapter {
  readonly supportsSelectionScope: boolean
  /**
   * Read the current selection to seed the search box on Cmd/Ctrl+F.
   * Single-line short selections populate `seedQuery`; multiline selections suggest `inSelection`.
   */
  readInitialSeed: () => FindSeed
  /** Lock or unlock "Find in Selection" scope. Returns true if a non-empty scope is now locked. */
  setSelectionScope: (enabled: boolean) => boolean
  /** Execute search, sync visual highlights, and optionally scroll the active match into view. */
  search: (
    options: FindOptions,
    opts?: { preserveActiveNearCursor?: boolean; scrollToActive?: boolean },
  ) => FindSnapshot
  /** Move to next (+1) or previous (-1) match with wrap-around without mutating editor selection. */
  step: (delta: 1 | -1) => FindSnapshot
  /** Clear highlights and optionally restore editor focus / caret on Escape. */
  clear: (opts?: { commitActiveToSelection?: boolean }) => void
}

export type TextSearchLimits = {
  maxMatches: number
  budgetMs?: number
}

export type TextSearchResult = {
  matches: TextMatchRange[]
  capped: boolean
  error?: string
}

const REGEXP_SPECIAL_RE = /[.*+?^${}()|[\]\\]/g
const UNICODE_WORD_CHAR_RE = /[\p{L}\p{N}_]/u
const DEFAULT_BUDGET_MS = 50
const BUDGET_CHECK_INTERVAL = 256

export function escapeRegExp(value: string): string {
  return value.replace(REGEXP_SPECIAL_RE, '\\$&')
}

function isWordCodePoint(codePoint: number | undefined): boolean {
  if (codePoint === undefined) return false
  return UNICODE_WORD_CHAR_RE.test(String.fromCodePoint(codePoint))
}

function codePointBefore(text: string, index: number): number | undefined {
  if (index <= 0) return undefined
  const code = text.charCodeAt(index - 1)
  if (code >= 0xdc00 && code <= 0xdfff && index >= 2) {
    const high = text.charCodeAt(index - 2)
    if (high >= 0xd800 && high <= 0xdbff) {
      return text.codePointAt(index - 2)
    }
  }
  return code
}

function codePointAtStart(text: string, index: number): number | undefined {
  if (index < 0 || index >= text.length) return undefined
  return text.codePointAt(index)
}

function matchesWholeWordBoundary(text: string, from: number, to: number): boolean {
  if (from === to) return true
  const startCp = codePointAtStart(text, from)
  if (isWordCodePoint(startCp) && isWordCodePoint(codePointBefore(text, from))) {
    return false
  }
  const endCp = codePointBefore(text, to)
  if (isWordCodePoint(endCp) && isWordCodePoint(codePointAtStart(text, to))) {
    return false
  }
  return true
}

export type CompiledSearchPattern =
  { kind: 'empty' } | { kind: 'error'; error: string } | { kind: 'regex'; regex: RegExp; wholeWord: boolean }

export function compileSearchPattern(
  options: Pick<FindOptions, 'query' | 'caseSensitive' | 'wholeWord' | 'regexp'>,
): CompiledSearchPattern {
  // Never trim query: whitespace searches (e.g. "  " or "foo ") are valid in code files.
  if (options.query.length === 0) return { kind: 'empty' }

  const source = options.regexp ? options.query : escapeRegExp(options.query)
  const flags = options.caseSensitive ? 'gm' : 'gim'
  try {
    const regex = new RegExp(source, flags)
    return { kind: 'regex', regex, wholeWord: options.wholeWord }
  } catch (cause) {
    const raw = cause instanceof Error ? cause.message : String(cause)
    const detail = raw.replace(/^Invalid regular expression:\s*/i, '')
    return { kind: 'error', error: `正则表达式语法错误：${detail}` }
  }
}

export function searchTextInRanges(
  text: string,
  ranges: readonly TextMatchRange[],
  options: Pick<FindOptions, 'query' | 'caseSensitive' | 'wholeWord' | 'regexp'>,
  limits: TextSearchLimits,
): TextSearchResult {
  const compiled = compileSearchPattern(options)
  if (compiled.kind === 'empty') return { matches: [], capped: false }
  if (compiled.kind === 'error') return { matches: [], capped: false, error: compiled.error }

  const { regex, wholeWord } = compiled
  const maxMatches = Math.max(1, limits.maxMatches)
  const budgetMs = limits.budgetMs ?? DEFAULT_BUDGET_MS
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const matches: TextMatchRange[] = []
  let capped = false
  let iterations = 0

  for (const range of ranges) {
    const rangeFrom = Math.max(0, Math.min(range.from, text.length))
    const rangeTo = Math.max(rangeFrom, Math.min(range.to, text.length))
    if (rangeFrom === rangeTo && text.length > 0 && ranges.length > 0 && range.from === range.to) {
      continue
    }

    const slice = rangeFrom === 0 && rangeTo === text.length ? text : text.slice(rangeFrom, rangeTo)
    regex.lastIndex = 0

    while (true) {
      iterations += 1
      if ((iterations & (BUDGET_CHECK_INTERVAL - 1)) === 0) {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
        if (now - startTime > budgetMs) {
          return {
            matches,
            capped: true,
            error: '匹配耗时过长，请精简表达式',
          }
        }
      }

      const execResult = regex.exec(slice)
      if (!execResult) break

      const localFrom = execResult.index
      const matchLength = execResult[0].length
      const localTo = localFrom + matchLength
      const globalFrom = rangeFrom + localFrom
      const globalTo = rangeFrom + localTo

      if (matchLength === 0) {
        // Zero-width match (e.g. ^, $, (?=x)): always advance lastIndex to prevent infinite loops.
        matches.push({ from: globalFrom, to: globalTo })
        if (matches.length >= maxMatches) {
          capped = true
          break
        }
        if (localFrom >= slice.length) break
        regex.lastIndex = localFrom + 1
        continue
      }

      if (wholeWord && !matchesWholeWordBoundary(text, globalFrom, globalTo)) {
        // Advance by 1 so overlapping or shorter regex alternatives are not skipped.
        regex.lastIndex = localFrom + 1
        continue
      }

      matches.push({ from: globalFrom, to: globalTo })
      if (matches.length >= maxMatches) {
        capped = true
        break
      }
    }

    if (capped) break
  }

  return { matches, capped }
}

/**
 * Pick the best initial active match index relative to an anchor offset (e.g. cursor/selection start).
 */
export function pickInitialMatchIndex(
  matches: readonly TextMatchRange[],
  anchorFrom: number,
  anchorTo: number = anchorFrom,
): number {
  if (matches.length === 0) return -1
  // Prefer an exact match or match containing/overlapping the current selection.
  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i]!
    if (match.from === anchorFrom && match.to === anchorTo) return i
  }
  // Otherwise pick the first match at or after anchorFrom.
  let lo = 0
  let hi = matches.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (matches[mid]!.from < anchorFrom) lo = mid + 1
    else hi = mid
  }
  return lo < matches.length ? lo : 0
}

export function normalizeSeedText(raw: string): FindSeed {
  if (!raw) return {}
  if (raw.includes('\n') || raw.includes('\r')) {
    return { suggestInSelection: true }
  }
  if (raw.length <= 200) {
    return { seedQuery: raw }
  }
  return {}
}
