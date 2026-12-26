import {
  EMPTY_FIND_SNAPSHOT,
  normalizeSeedText,
  searchTextInRanges,
  type FileFindAdapter,
  type FindOptions,
  type FindSnapshot,
} from './file-search-engine'

const HIGHLIGHT_ALL = 'file-find-matches'
const HIGHLIGHT_ACTIVE = 'file-find-active'
const DOM_MAX_MATCHES = 2000
const DOM_SEARCH_BUDGET_MS = 50

const SKIP_SELECTOR =
  'script, style, .katex-mathml, svg, video, audio, button, [aria-hidden="true"], [data-file-find-bar="true"], [data-selection-menu="true"]'

const BLOCK_TAGS = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'DD',
  'DETAILS',
  'DIV',
  'DL',
  'DT',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'HR',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'SUMMARY',
  'TABLE',
  'TBODY',
  'TD',
  'TFOOT',
  'TH',
  'THEAD',
  'TR',
  'UL',
])

type HighlightRegistry = {
  set: (name: string, highlight: unknown) => void
  delete: (name: string) => void
}

let activeHighlightOwner: string | null = null

function getCssHighlights(): HighlightRegistry | undefined {
  if (typeof CSS === 'undefined') return undefined
  const cssAny = CSS as unknown as { highlights?: HighlightRegistry }
  return cssAny.highlights
}

function createHighlight(ranges: Range[]): unknown | undefined {
  const HighlightCtor = (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight
  if (!HighlightCtor) return undefined
  return new HighlightCtor(...ranges)
}

function applyOwnedCssHighlights(ownerId: string, ranges: Range[], activeIndex: number) {
  const registry = getCssHighlights()
  if (!registry) return

  activeHighlightOwner = ownerId
  if (ranges.length === 0) {
    registry.delete(HIGHLIGHT_ALL)
    registry.delete(HIGHLIGHT_ACTIVE)
    return
  }

  const all = createHighlight(ranges)
  if (all) registry.set(HIGHLIGHT_ALL, all)
  const activeRange = activeIndex >= 0 ? ranges[activeIndex] : undefined
  if (activeRange) {
    const active = createHighlight([activeRange])
    if (active) registry.set(HIGHLIGHT_ACTIVE, active)
  } else {
    registry.delete(HIGHLIGHT_ACTIVE)
  }
}

export function releaseOwnedCssHighlights(ownerId: string) {
  if (activeHighlightOwner !== ownerId) return
  activeHighlightOwner = null
  const registry = getCssHighlights()
  if (!registry) return
  registry.delete(HIGHLIGHT_ALL)
  registry.delete(HIGHLIGHT_ACTIVE)
}

type TextSegment = {
  node: Text
  start: number
  end: number
}

type TextBlock = {
  text: string
  segments: TextSegment[]
}

function nearestBlockAncestor(node: Node, root: HTMLElement): HTMLElement {
  let el = node.parentElement
  while (el && el !== root) {
    if (BLOCK_TAGS.has(el.tagName)) return el
    el = el.parentElement
  }
  return root
}

function hasBrBetween(prev: Node, next: Node, block: HTMLElement): boolean {
  let cursor: Node | null = prev
  while (cursor && cursor !== block) {
    let sibling = cursor.nextSibling
    while (sibling) {
      if (sibling === next || sibling.contains(next)) return false
      if (sibling instanceof Element && (sibling.tagName === 'BR' || sibling.querySelector('br'))) {
        return true
      }
      sibling = sibling.nextSibling
    }
    cursor = cursor.parentNode
  }
  return false
}

function collectTextBlocks(root: HTMLElement): TextBlock[] {
  const blocks: TextBlock[] = []
  let currentBlockEl: HTMLElement | null = null
  let currentSegments: TextSegment[] = []
  let currentParts: string[] = []
  let currentOffset = 0
  let prevTextNode: Text | null = null

  const flush = () => {
    if (currentSegments.length > 0) {
      blocks.push({
        text: currentParts.join(''),
        segments: currentSegments,
      })
    }
    currentSegments = []
    currentParts = []
    currentOffset = 0
    prevTextNode = null
  }

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement
      if (!parent) return NodeFilter.FILTER_REJECT
      if (parent.closest(SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT
      const value = node.nodeValue
      if (!value || value.length === 0) return NodeFilter.FILTER_SKIP
      return NodeFilter.FILTER_ACCEPT
    },
  })

  let current = walker.nextNode()
  while (current) {
    const textNode = current as Text
    const value = textNode.nodeValue ?? ''
    const blockEl = nearestBlockAncestor(textNode, root)

    if (currentBlockEl !== blockEl || (prevTextNode && hasBrBetween(prevTextNode, textNode, blockEl))) {
      flush()
      currentBlockEl = blockEl
    }

    currentSegments.push({
      node: textNode,
      start: currentOffset,
      end: currentOffset + value.length,
    })
    currentParts.push(value)
    currentOffset += value.length
    prevTextNode = textNode
    current = walker.nextNode()
  }

  flush()
  return blocks
}

function findSegmentIndex(segments: readonly TextSegment[], offset: number, isEnd: boolean): number {
  let lo = 0
  let hi = segments.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    const seg = segments[mid]!
    if (isEnd ? offset <= seg.start : offset < seg.start) {
      hi = mid - 1
    } else if (isEnd ? offset > seg.end : offset >= seg.end) {
      lo = mid + 1
    } else {
      return mid
    }
  }
  return Math.max(0, Math.min(segments.length - 1, lo))
}

function createDomRangeFromBlock(block: TextBlock, from: number, to: number): Range | null {
  if (block.segments.length === 0) return null
  const clampedFrom = Math.max(0, Math.min(from, block.text.length))
  const clampedTo = Math.max(clampedFrom, Math.min(to, block.text.length))
  const startIdx = findSegmentIndex(block.segments, clampedFrom, false)
  const endIdx = findSegmentIndex(block.segments, clampedTo, clampedTo > clampedFrom)
  const startSeg = block.segments[startIdx]
  const endSeg = block.segments[endIdx]
  if (!startSeg || !endSeg) return null

  const range = document.createRange()
  range.setStart(startSeg.node, Math.max(0, clampedFrom - startSeg.start))
  range.setEnd(endSeg.node, Math.max(0, clampedTo - endSeg.start))
  return range
}

function scrollRangeIntoView(root: HTMLElement, range: Range) {
  const targetEl = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement
  if (targetEl) {
    let details = targetEl.closest('details')
    while (details) {
      if (!details.open) details.open = true
      details = details.parentElement?.closest('details') ?? null
    }
  }

  const rangeRect = range.getBoundingClientRect()
  const rootRect = root.getBoundingClientRect()
  if (rangeRect.height > 0 && rootRect.height > 0 && root.scrollHeight > root.clientHeight) {
    const targetTop = root.scrollTop + (rangeRect.top - rootRect.top) - rootRect.height / 2 + rangeRect.height / 2
    root.scrollTop = Math.max(0, targetTop)
    return
  }

  targetEl?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' })
}

export function createDomFindAdapter(getRoot: () => HTMLElement | null, ownerId: string): FileFindAdapter {
  let ranges: Range[] = []
  let activeIndex = -1
  let lastCapped = false
  let lastError: string | undefined

  const snapshot = (): FindSnapshot => ({
    total: ranges.length,
    capped: lastCapped,
    activeIndex,
    ...(lastError ? { error: lastError } : {}),
    hasSelectionScope: false,
  })

  return {
    supportsSelectionScope: false,

    readInitialSeed() {
      const root = getRoot()
      if (!root) return {}
      const sel = window.getSelection()
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return {}
      const range = sel.getRangeAt(0)
      if (!root.contains(range.commonAncestorContainer)) return {}
      const ancestorEl =
        range.commonAncestorContainer instanceof Element
          ? range.commonAncestorContainer
          : range.commonAncestorContainer.parentElement
      if (ancestorEl?.closest('input, textarea, [data-file-find-bar="true"], [data-selection-menu="true"]')) {
        return {}
      }
      return normalizeSeedText(sel.toString())
    },

    setSelectionScope() {
      return false
    },

    search(options: FindOptions, opts) {
      const root = getRoot()
      if (!root || options.query.length === 0) {
        ranges = []
        activeIndex = -1
        lastCapped = false
        lastError = undefined
        releaseOwnedCssHighlights(ownerId)
        return EMPTY_FIND_SNAPSHOT
      }

      const blocks = collectTextBlocks(root)
      const collected: Range[] = []
      let capped = false
      let error: string | undefined
      const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now()

      for (const block of blocks) {
        const remaining = DOM_MAX_MATCHES - collected.length
        if (remaining <= 0) {
          capped = true
          break
        }
        const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startTime
        const remainingBudget = DOM_SEARCH_BUDGET_MS - elapsed
        if (remainingBudget <= 0) {
          capped = true
          error = '匹配耗时过长，请精简表达式'
          break
        }

        const result = searchTextInRanges(block.text, [{ from: 0, to: block.text.length }], options, {
          maxMatches: remaining,
          budgetMs: remainingBudget,
        })
        if (result.error) {
          error = result.error
          if (result.matches.length === 0 && collected.length === 0) {
            break
          }
        }
        for (const match of result.matches) {
          const domRange = createDomRangeFromBlock(block, match.from, match.to)
          if (domRange) collected.push(domRange)
        }
        if (result.capped) {
          capped = true
          break
        }
      }

      ranges = collected
      lastCapped = capped
      lastError = error
      activeIndex = ranges.length === 0 ? -1 : activeIndex >= 0 ? Math.min(activeIndex, ranges.length - 1) : 0

      applyOwnedCssHighlights(ownerId, ranges, activeIndex)

      if (opts?.scrollToActive && activeIndex >= 0 && ranges[activeIndex]) {
        scrollRangeIntoView(root, ranges[activeIndex]!)
      }

      return snapshot()
    },

    step(delta) {
      const root = getRoot()
      if (!root || ranges.length === 0) return snapshot()
      const base = activeIndex >= 0 ? activeIndex : delta > 0 ? -1 : 0
      activeIndex = (base + delta + ranges.length) % ranges.length
      applyOwnedCssHighlights(ownerId, ranges, activeIndex)
      if (ranges[activeIndex]) {
        scrollRangeIntoView(root, ranges[activeIndex]!)
      }
      return snapshot()
    },

    clear(opts) {
      ranges = []
      activeIndex = -1
      lastCapped = false
      lastError = undefined
      releaseOwnedCssHighlights(ownerId)

      if (opts?.commitActiveToSelection) {
        const root = getRoot()
        if (root) {
          if (!root.hasAttribute('tabindex')) root.setAttribute('tabindex', '-1')
          root.focus({ preventScroll: true })
        }
      }
    },
  }
}
