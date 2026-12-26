import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react'
import { createPortal } from 'react-dom'
import { Copy, MessagesSquare, Quote } from 'lucide-react'
import type { EditorView } from '@codemirror/view'
import type { WorkspaceRef } from '@pi-meme/contracts/app-host'
import { truncateFileReferenceSnippet, type FileSelectionInput } from '@pi-meme/contracts/file-references'
import { Button } from '@pi-meme/ui/components/ui/button'
import { stripMarkdownClobberPrefix } from '@pi-meme/ui/lib/markdown-html'
import { cn } from '@pi-meme/ui/lib/utils'
import { extractEditorSelectionRanges } from './file-editor'

export type FileSelectionMenuProps = {
  containerRef: React.RefObject<HTMLElement | null>
  editorViewRef?: MutableRefObject<EditorView | null>
  root: WorkspaceRef
  path: string
  revision?: string
  dirty?: boolean
  activeHeadingId?: string
  enabled: boolean
  /** Incremented externally (e.g. on Cmd+F) to immediately dismiss any open selection menu. */
  dismissKey?: number
  mobile?: boolean
  onQuoteToComposer?: (references: FileSelectionInput[]) => void
  onAskSideChat?: (references: FileSelectionInput[]) => void
  onCopyText: (text: string) => void
}

type RectBounds = {
  left: number
  right: number
  top: number
  bottom: number
}

type FloatingState = {
  text: string
  firstLine: RectBounds
  containerRect: RectBounds
  inEditor: boolean
  lineBadge: string
  startLine?: number
  endLine?: number
  rangeCount: number
}

type MenuPosition = {
  top: number
  left: number
}

const SELECTION_DEBOUNCE_MS = 200
const VIEWPORT_PADDING = 8

function toRectBounds(rect: DOMRect): RectBounds {
  return {
    left: rect.left,
    right: rect.right,
    top: rect.top,
    bottom: rect.bottom,
  }
}

function isSameRect(a: RectBounds, b: RectBounds): boolean {
  return a.left === b.left && a.right === b.right && a.top === b.top && a.bottom === b.bottom
}

function isSameFloating(a: FloatingState, b: FloatingState): boolean {
  return (
    a.text === b.text &&
    a.inEditor === b.inEditor &&
    a.lineBadge === b.lineBadge &&
    a.rangeCount === b.rangeCount &&
    a.startLine === b.startLine &&
    a.endLine === b.endLine &&
    isSameRect(a.firstLine, b.firstLine) &&
    isSameRect(a.containerRect, b.containerRect)
  )
}

function computeFirstLineRect(range: Range): RectBounds | null {
  const clientRects = Array.from(range.getClientRects()).filter((rect) => rect.width > 0 && rect.height > 0)
  const rects = clientRects.length > 0 ? clientRects : [range.getBoundingClientRect()]
  const first = rects[0]
  if (!first || (first.width === 0 && first.height === 0)) return null

  const lineTolerance = Math.max(4, first.height * 0.5)
  let left = first.left
  let right = first.right
  let top = first.top
  let bottom = first.bottom

  for (let i = 1; i < rects.length; i += 1) {
    const rect = rects[i]
    if (Math.abs(rect.top - first.top) < lineTolerance) {
      left = Math.min(left, rect.left)
      right = Math.max(right, rect.right)
      top = Math.min(top, rect.top)
      bottom = Math.max(bottom, rect.bottom)
    }
  }

  return { left, right, top, bottom }
}

function isValidSelectionInContainer(container: HTMLElement): { range: Range; text: string } | null {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null
  const text = sel.toString().trim()
  if (!text) return null
  const range = sel.getRangeAt(0)
  if (!container.contains(range.commonAncestorContainer)) return null
  const ancestorEl =
    range.commonAncestorContainer instanceof Element
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement
  if (ancestorEl?.closest('input, textarea, [data-selection-menu="true"], [data-file-find-bar="true"]')) return null
  return { range, text }
}

function isSelectionInsideEditor(container: HTMLElement, range: Range): boolean {
  const cmContent = container.querySelector('.cm-content')
  return Boolean(cmContent && cmContent.contains(range.commonAncestorContainer))
}

function readHeadingId(el: Element): string | undefined {
  if (!/^H[1-6]$/.test(el.tagName)) return undefined
  const datasetId = el instanceof HTMLElement ? el.dataset.headingId : el.getAttribute('data-heading-id')
  const raw = datasetId || el.id
  if (!raw) return undefined
  return stripMarkdownClobberPrefix(raw) || undefined
}

function findNearestHeadingId(container: HTMLElement, node: Node, fallback?: string): string | undefined {
  let current: Node | null = node instanceof Element ? node : node.parentElement
  while (current && container.contains(current)) {
    if (current instanceof Element) {
      const direct = readHeadingId(current)
      if (direct) return direct
    }
    let sibling = current.previousSibling
    while (sibling) {
      if (sibling instanceof Element) {
        const direct = readHeadingId(sibling)
        if (direct) return direct
        const nested = sibling.querySelectorAll<HTMLElement>(
          'h1[data-heading-id], h2[data-heading-id], h3[data-heading-id], h4[data-heading-id], h5[data-heading-id], h6[data-heading-id], h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]',
        )
        if (nested.length > 0) {
          const last = readHeadingId(nested[nested.length - 1]!)
          if (last) return last
        }
      }
      sibling = sibling.previousSibling
    }
    current = current.parentElement
  }
  return fallback || undefined
}

function formatLineBadge(ranges: ReadonlyArray<{ startLine: number; endLine: number }>): string {
  if (!ranges.length) return ''
  if (ranges.length > 1) return `${ranges.length} 处`
  const first = ranges[0]!
  return first.endLine > first.startLine ? `#L${first.startLine}-L${first.endLine}` : `#L${first.startLine}`
}

export function FileSelectionMenu({
  containerRef,
  editorViewRef,
  root,
  path,
  revision,
  dirty,
  activeHeadingId,
  enabled,
  dismissKey = 0,
  mobile = false,
  onQuoteToComposer,
  onAskSideChat,
  onCopyText,
}: FileSelectionMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  const isPointerSelectingRef = useRef(false)
  const isOpenRef = useRef(false)
  const [floating, setFloating] = useState<FloatingState | null>(null)
  const [position, setPosition] = useState<MenuPosition | null>(null)

  const hasQuote = Boolean(onQuoteToComposer)
  const hasAskSideChat = Boolean(onAskSideChat)

  const hideMenu = useCallback(() => {
    isOpenRef.current = false
    setFloating(null)
    setPosition(null)
  }, [])

  useEffect(() => {
    hideMenu()
  }, [path, enabled, dismissKey, hideMenu])

  useEffect(() => {
    if (!enabled) {
      hideMenu()
      return
    }

    const container = containerRef.current
    let rafId = 0
    let debounceTimer = 0

    const cancelPending = () => {
      if (rafId) {
        cancelAnimationFrame(rafId)
        rafId = 0
      }
      if (debounceTimer) {
        window.clearTimeout(debounceTimer)
        debounceTimer = 0
      }
    }

    const hideNow = () => {
      cancelPending()
      hideMenu()
    }

    const updateSelection = () => {
      rafId = 0
      const currentContainer = containerRef.current
      if (!currentContainer) {
        hideMenu()
        return
      }
      const valid = isValidSelectionInContainer(currentContainer)
      if (!valid) {
        hideMenu()
        return
      }

      const firstLine = computeFirstLineRect(valid.range)
      if (!firstLine) {
        hideMenu()
        return
      }

      const containerRect = toRectBounds(currentContainer.getBoundingClientRect())
      const isVerticallyVisible = firstLine.bottom > containerRect.top && firstLine.top < containerRect.bottom
      if (!isVerticallyVisible) {
        hideMenu()
        return
      }

      const inEditor = isSelectionInsideEditor(currentContainer, valid.range)
      const view = inEditor ? editorViewRef?.current : null
      const cmRanges = view ? extractEditorSelectionRanges(view) : []
      const firstCm = cmRanges[0]
      const copyValue = cmRanges.length > 0 ? cmRanges.map((item) => item.text).join('\n') : valid.text
      const next: FloatingState = {
        text: copyValue,
        firstLine,
        containerRect,
        inEditor,
        lineBadge: formatLineBadge(cmRanges),
        startLine: firstCm?.startLine,
        endLine: firstCm?.endLine,
        rangeCount: cmRanges.length || 1,
      }
      isOpenRef.current = true
      setFloating((prev) => (prev && isSameFloating(prev, next) ? prev : next))
    }

    const scheduleUpdate = () => {
      if (rafId) cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(updateSelection)
    }

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Node && menuRef.current?.contains(target)) return
      if (target instanceof Element && target.closest('[data-ref-line], [data-file-find-bar="true"]')) return
      hideNow()
      const currentContainer = containerRef.current
      if (
        currentContainer &&
        target instanceof Node &&
        currentContainer.contains(target) &&
        (event.pointerType !== 'mouse' || event.button === 0)
      ) {
        isPointerSelectingRef.current = true
      }
    }

    const onPointerUp = (event: PointerEvent) => {
      const wasPointerSelecting = isPointerSelectingRef.current
      isPointerSelectingRef.current = false
      const target = event.target
      if (!wasPointerSelecting) return
      if (target instanceof Node && menuRef.current?.contains(target)) return
      const currentContainer = containerRef.current
      if (!currentContainer || !isValidSelectionInContainer(currentContainer)) {
        hideNow()
        return
      }
      if (debounceTimer) {
        window.clearTimeout(debounceTimer)
        debounceTimer = 0
      }
      scheduleUpdate()
    }

    const resetPointerSelecting = () => {
      isPointerSelectingRef.current = false
    }

    const onSelectionChange = () => {
      if (isPointerSelectingRef.current) return
      const currentContainer = containerRef.current
      if (!currentContainer || !isValidSelectionInContainer(currentContainer)) {
        hideNow()
        return
      }
      if (debounceTimer) window.clearTimeout(debounceTimer)
      debounceTimer = window.setTimeout(() => {
        debounceTimer = 0
        scheduleUpdate()
      }, SELECTION_DEBOUNCE_MS)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isOpenRef.current) {
        event.preventDefault()
        event.stopPropagation()
        hideNow()
      }
    }

    const onScroll = () => {
      hideNow()
    }

    const onResize = () => {
      hideNow()
    }

    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('pointerup', onPointerUp)
    document.addEventListener('pointercancel', resetPointerSelecting)
    document.addEventListener('selectionchange', onSelectionChange)
    document.addEventListener('keydown', onKeyDown, true)
    container?.addEventListener('scroll', onScroll, { capture: true, passive: true })
    window.addEventListener('resize', onResize)
    window.addEventListener('blur', resetPointerSelecting)
    return () => {
      cancelPending()
      isPointerSelectingRef.current = false
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('pointerup', onPointerUp)
      document.removeEventListener('pointercancel', resetPointerSelecting)
      document.removeEventListener('selectionchange', onSelectionChange)
      document.removeEventListener('keydown', onKeyDown, true)
      container?.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('blur', resetPointerSelecting)
    }
  }, [containerRef, editorViewRef, enabled, hideMenu])

  useLayoutEffect(() => {
    if (!floating) {
      setPosition(null)
      return
    }
    const menuEl = menuRef.current
    if (!menuEl) return

    const { width, height } = menuEl.getBoundingClientRect()
    if (width === 0 && height === 0) return

    const { firstLine, containerRect } = floating
    const vw = window.innerWidth
    const vh = window.innerHeight

    const anchorCenterX = (firstLine.left + firstLine.right) / 2
    const rawLeft = anchorCenterX - width / 2

    const containerMinLeft = containerRect.left + VIEWPORT_PADDING
    const containerMaxLeft = containerRect.right - width - VIEWPORT_PADDING
    let left =
      containerMaxLeft >= containerMinLeft ? Math.max(containerMinLeft, Math.min(containerMaxLeft, rawLeft)) : rawLeft

    const viewportMaxLeft = Math.max(VIEWPORT_PADDING, vw - width - VIEWPORT_PADDING)
    left = Math.max(VIEWPORT_PADDING, Math.min(viewportMaxLeft, Math.round(left)))

    const aboveTop = firstLine.top - height - VIEWPORT_PADDING
    const aboveMinTop = Math.max(VIEWPORT_PADDING, containerRect.top + 4)
    const rawTop = aboveTop >= aboveMinTop ? aboveTop : firstLine.bottom + VIEWPORT_PADDING

    const viewportMaxTop = Math.max(VIEWPORT_PADDING, vh - height - VIEWPORT_PADDING)
    const top = Math.max(VIEWPORT_PADDING, Math.min(viewportMaxTop, Math.round(rawTop)))

    setPosition((prev) => (prev && prev.top === top && prev.left === left ? prev : { top, left }))
  }, [floating, mobile, hasQuote, hasAskSideChat])

  if (!floating || typeof document === 'undefined') return null

  const buildReferences = (): FileSelectionInput[] => {
    const common = {
      root,
      path,
      pathScope: 'workspace' as const,
      ...(revision ? { revision } : {}),
      ...(dirty ? { dirty: true } : {}),
    }

    if (floating.inEditor) {
      const view = editorViewRef?.current
      const cmRanges = view ? extractEditorSelectionRanges(view) : []
      if (cmRanges.length > 0) {
        return cmRanges.map((range) => ({
          ...common,
          source: 'code' as const,
          startLine: range.startLine,
          endLine: range.endLine,
          snippet: range.text,
          ...(range.truncated ? { truncated: true } : {}),
        }))
      }
    }

    const container = containerRef.current
    const sel = window.getSelection()
    const startNode = sel && sel.rangeCount > 0 ? sel.getRangeAt(0).startContainer : null
    const headingId =
      container && startNode
        ? findNearestHeadingId(container, startNode, activeHeadingId)
        : activeHeadingId || undefined
    const clipped = truncateFileReferenceSnippet(floating.text)
    return [
      {
        ...common,
        source: 'markdown',
        ...(headingId ? { headingId } : {}),
        ...(clipped.snippet ? { snippet: clipped.snippet, ...(clipped.truncated ? { truncated: true } : {}) } : {}),
      },
    ]
  }

  const hideAndRun = (fn: () => void, clearSelection: boolean) => {
    fn()
    hideMenu()
    if (clearSelection) window.getSelection()?.removeAllRanges()
  }

  const btnClass = mobile ? 'h-9 px-2.5 text-xs whitespace-nowrap' : 'h-7 px-2 text-[11px] whitespace-nowrap'
  const quoteLabel = floating.lineBadge ? `引用 ${floating.lineBadge}` : '引用'

  return createPortal(
    <div
      ref={menuRef}
      role="toolbar"
      aria-label="选中文本操作"
      data-selection-menu="true"
      style={{
        top: position?.top ?? 0,
        left: position?.left ?? 0,
        visibility: position ? 'visible' : 'hidden',
      }}
      onMouseDown={(event) => {
        // Keep selection intact until click fires
        event.preventDefault()
      }}
      className={cn(
        'file-selection-menu fixed z-50 flex items-center gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md transition-none',
        position &&
          'animate-in fade-in-0 [animation-duration:150ms] [animation-timing-function:ease-out] motion-reduce:animate-none',
      )}
    >
      {onQuoteToComposer && (
        <Button
          size="sm"
          variant="ghost"
          title="引用到输入框"
          aria-label="引用到输入框"
          className={cn(btnClass, 'gap-1')}
          onClick={() => hideAndRun(() => onQuoteToComposer(buildReferences()), false)}
        >
          <Quote className="size-3" />
          <span className="tabular-nums">{quoteLabel}</span>
        </Button>
      )}
      {onAskSideChat && (
        <Button
          size="sm"
          variant="ghost"
          title="发给侧边聊天"
          aria-label="发给侧边聊天"
          className={cn(btnClass, 'gap-1')}
          onClick={() => hideAndRun(() => onAskSideChat(buildReferences()), true)}
        >
          <MessagesSquare className="size-3" />
          侧边聊
        </Button>
      )}
      <Button
        size="sm"
        variant="ghost"
        title="复制选中文本"
        aria-label="复制选中文本"
        className={cn(btnClass, 'gap-1')}
        onClick={() => hideAndRun(() => onCopyText(floating.text), true)}
      >
        <Copy className="size-3" />
        复制
      </Button>
    </div>,
    document.body,
  )
}
