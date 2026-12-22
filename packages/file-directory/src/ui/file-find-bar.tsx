import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Input } from '@pi-meme/ui/components/ui/input'
import { cn } from '@pi-meme/ui/lib/utils'

const HIGHLIGHT_ALL = 'file-find-matches'
const HIGHLIGHT_ACTIVE = 'file-find-active'

type HighlightRegistry = {
  set: (name: string, highlight: unknown) => void
  delete: (name: string) => void
}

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

function clearCssHighlights() {
  const registry = getCssHighlights()
  if (!registry) return
  registry.delete(HIGHLIGHT_ALL)
  registry.delete(HIGHLIGHT_ACTIVE)
}

function collectTextMatches(root: HTMLElement, query: string): Range[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []

  const ranges: Range[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement
      if (!parent) return NodeFilter.FILTER_REJECT
      // Skip hidden elements, scripts, styles, KaTeX mathML duplicate layer, media fallback text, and SVG internals
      if (parent.closest('script, style, .katex-mathml, svg, video, audio')) return NodeFilter.FILTER_REJECT
      return node.nodeValue && node.nodeValue.trim().length > 0 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
    },
  })

  let current = walker.nextNode()
  while (current) {
    const text = current.nodeValue ?? ''
    const lower = text.toLowerCase()
    let index = lower.indexOf(needle)
    while (index !== -1) {
      const range = document.createRange()
      range.setStart(current, index)
      range.setEnd(current, index + needle.length)
      ranges.push(range)
      index = lower.indexOf(needle, index + needle.length)
      if (ranges.length >= 2000) return ranges
    }
    current = walker.nextNode()
  }

  return ranges
}

export type FileFindBarProps = {
  open: boolean
  containerRef: React.RefObject<HTMLElement | null>
  documentKey: string
  mobile?: boolean
  onClose: () => void
}

export function FileFindBar({ open, containerRef, documentKey, mobile = false, onClose }: FileFindBarProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const rangesRef = useRef<Range[]>([])
  const [query, setQuery] = useState('')
  const [matchCount, setMatchCount] = useState(0)
  const [activeIndex, setActiveIndex] = useState(0)

  const applyHighlights = useCallback((ranges: Range[], index: number, scroll: boolean) => {
    const registry = getCssHighlights()
    if (registry) {
      if (ranges.length > 0) {
        const all = createHighlight(ranges)
        if (all) registry.set(HIGHLIGHT_ALL, all)
        const current = ranges[index]
        if (current) {
          const active = createHighlight([current])
          if (active) registry.set(HIGHLIGHT_ACTIVE, active)
        } else {
          registry.delete(HIGHLIGHT_ACTIVE)
        }
      } else {
        clearCssHighlights()
      }
    }

    if (scroll && ranges[index]) {
      const range = ranges[index]
      const targetEl =
        range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement
      if (targetEl) {
        let details = targetEl.closest('details')
        while (details) {
          if (!details.open) details.open = true
          details = details.parentElement?.closest('details') ?? null
        }
        targetEl.scrollIntoView({ block: 'center', behavior: 'auto' })
      }
    }
  }, [])

  // Focus input when opened (except mobile where autoFocus triggers virtual keyboard unexpectedly)
  useEffect(() => {
    if (!open) {
      clearCssHighlights()
      rangesRef.current = []
      setMatchCount(0)
      setActiveIndex(0)
      return
    }
    if (!mobile) {
      requestAnimationFrame(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      })
    }
  }, [open, mobile])

  // Re-run search when query or document changes while open.
  useEffect(() => {
    if (!open) return
    const root = containerRef.current
    if (!root || !query.trim()) {
      rangesRef.current = []
      setMatchCount(0)
      setActiveIndex(0)
      clearCssHighlights()
      return
    }

    const ranges = collectTextMatches(root, query)
    rangesRef.current = ranges
    setMatchCount(ranges.length)
    const nextIdx = ranges.length > 0 ? 0 : 0
    setActiveIndex(nextIdx)
    applyHighlights(ranges, nextIdx, ranges.length > 0)
  }, [open, query, documentKey, containerRef, applyHighlights])

  // Cleanup highlights on unmount.
  useEffect(() => () => clearCssHighlights(), [])

  const step = useCallback(
    (delta: number) => {
      const ranges = rangesRef.current
      if (!ranges.length) return
      const next = (activeIndex + delta + ranges.length) % ranges.length
      setActiveIndex(next)
      applyHighlights(ranges, next, true)
    },
    [activeIndex, applyHighlights],
  )

  if (!open) return null

  return (
    <div
      role="search"
      aria-label="文档内搜索"
      className="flex shrink-0 items-center gap-1.5 border-b border-border/70 bg-card/90 px-2.5 py-1.5"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          onClose()
        }
      }}
    >
      <div className="relative flex min-w-0 flex-1 items-center">
        <Search className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground" />
        <Input
          ref={inputRef}
          aria-label="在文档中查找"
          placeholder="在文档中查找…"
          autoFocus={false}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              step(event.shiftKey ? -1 : 1)
            }
          }}
          className={cn('rounded-md bg-background pl-7 pr-16', mobile ? 'h-9 text-base' : 'h-7 text-xs')}
        />
        <span
          role="status"
          className="pointer-events-none absolute right-2 text-[11px] tabular-nums text-muted-foreground"
        >
          {query.trim() ? (matchCount > 0 ? `${activeIndex + 1}/${matchCount}` : '0/0') : ''}
        </span>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="上一处匹配"
        disabled={matchCount === 0}
        onClick={() => step(-1)}
        className={cn(mobile ? 'size-9' : 'size-6')}
      >
        <ChevronUp className="size-3.5" />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="下一处匹配"
        disabled={matchCount === 0}
        onClick={() => step(1)}
        className={cn(mobile ? 'size-9' : 'size-6')}
      >
        <ChevronDown className="size-3.5" />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="关闭文档内搜索"
        onClick={onClose}
        className={cn(mobile ? 'size-9' : 'size-6')}
      >
        <X className="size-3.5" />
      </Button>
    </div>
  )
}
