import { useEffect, useRef, useState } from 'react'
import { Copy, MessageSquare, MessagesSquare, Quote } from 'lucide-react'
import { Button } from '@pi-meme/ui/components/ui/button'
import { cn } from '@pi-meme/ui/lib/utils'

export type FileSelectionContext = {
  path: string
  selection?: string
  startLine?: number
  endLine?: number
  headingId?: string
}

export type FileSelectionMenuProps = {
  containerRef: React.RefObject<HTMLElement | null>
  path: string
  activeHeadingId?: string
  enabled: boolean
  mobile?: boolean
  onQuoteToComposer?: (context: FileSelectionContext) => void
  onAskInChat?: (context: FileSelectionContext) => void
  onAskSideChat?: (context: FileSelectionContext) => void
  onCopyText: (text: string) => void
}

type FloatingState = {
  text: string
  top: number
  left: number
  startLine?: number
  endLine?: number
}

function computeEditorLineRange(container: HTMLElement, range: Range): { startLine?: number; endLine?: number } {
  const cmContent = container.querySelector('.cm-content')
  if (!cmContent || !cmContent.contains(range.commonAncestorContainer)) return {}

  const lines = Array.from(cmContent.querySelectorAll('.cm-line'))
  if (!lines.length) return {}

  const findLineIndex = (node: Node): number => {
    const el = node instanceof Element ? node : node.parentElement
    const lineEl = el?.closest('.cm-line')
    if (!lineEl) return -1
    return lines.indexOf(lineEl)
  }

  const startIdx = findLineIndex(range.startContainer)
  const endIdx = findLineIndex(range.endContainer)
  if (startIdx < 0) return {}
  return {
    startLine: startIdx + 1,
    endLine: endIdx >= startIdx ? endIdx + 1 : startIdx + 1,
  }
}

export function FileSelectionMenu({
  containerRef,
  path,
  activeHeadingId,
  enabled,
  mobile = false,
  onQuoteToComposer,
  onAskInChat,
  onAskSideChat,
  onCopyText,
}: FileSelectionMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  const [floating, setFloating] = useState<FloatingState | null>(null)

  const hasAiActions = Boolean(onQuoteToComposer || onAskInChat || onAskSideChat)

  useEffect(() => {
    setFloating(null)
  }, [path, enabled])

  useEffect(() => {
    if (!enabled) {
      setFloating(null)
      return
    }

    let rafId = 0
    const updateSelection = () => {
      rafId = 0
      const container = containerRef.current
      if (!container) {
        setFloating(null)
        return
      }
      const sel = window.getSelection()
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        setFloating(null)
        return
      }
      const text = sel.toString().trim()
      if (!text) {
        setFloating(null)
        return
      }
      const range = sel.getRangeAt(0)
      if (!container.contains(range.commonAncestorContainer)) {
        setFloating(null)
        return
      }
      // Don't show over form inputs inside the container
      const ancestorEl =
        range.commonAncestorContainer instanceof Element
          ? range.commonAncestorContainer
          : range.commonAncestorContainer.parentElement
      if (ancestorEl?.closest('input, textarea, [data-selection-menu="true"]')) {
        setFloating(null)
        return
      }

      const rect = range.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) {
        setFloating(null)
        return
      }
      const containerRect = container.getBoundingClientRect()
      const menuWidth = hasAiActions ? 300 : 84
      const rawLeft = rect.left - containerRect.left + rect.width / 2
      const clampedLeft = Math.max(menuWidth / 2 + 8, Math.min(containerRect.width - menuWidth / 2 - 8, rawLeft))
      const preferAbove = rect.top - containerRect.top > 48
      const top = preferAbove ? rect.top - containerRect.top - 40 : rect.bottom - containerRect.top + 8
      const lines = computeEditorLineRange(container, range)

      setFloating({
        text,
        top: Math.max(6, top),
        left: clampedLeft,
        ...lines,
      })
    }

    const scheduleUpdate = () => {
      if (rafId) cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(updateSelection)
    }

    const onMouseDown = (event: MouseEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return
      setFloating(null)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && floating) {
        setFloating(null)
      }
    }

    document.addEventListener('selectionchange', scheduleUpdate)
    document.addEventListener('mouseup', scheduleUpdate)
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      if (rafId) cancelAnimationFrame(rafId)
      document.removeEventListener('selectionchange', scheduleUpdate)
      document.removeEventListener('mouseup', scheduleUpdate)
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [containerRef, enabled, hasAiActions, floating])

  if (!floating) return null

  const buildContext = (): FileSelectionContext => ({
    path,
    selection: floating.text,
    startLine: floating.startLine,
    endLine: floating.endLine,
    headingId: activeHeadingId || undefined,
  })

  const clearAndRun = (fn: () => void) => {
    fn()
    setFloating(null)
    window.getSelection()?.removeAllRanges()
  }

  const btnClass = mobile ? 'h-9 px-2.5 text-xs' : 'h-7 px-2 text-[11px]'

  return (
    <div
      ref={menuRef}
      role="toolbar"
      aria-label="选中文本操作"
      data-selection-menu="true"
      style={{ top: floating.top, left: floating.left }}
      onMouseDown={(event) => {
        // Keep selection intact until click fires
        event.preventDefault()
      }}
      className="file-selection-menu absolute z-30 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md"
    >
      {onQuoteToComposer && (
        <Button
          size="sm"
          variant="ghost"
          className={cn(btnClass, 'gap-1')}
          onClick={() => clearAndRun(() => onQuoteToComposer(buildContext()))}
        >
          <Quote className="size-3" />
          引用到输入框
        </Button>
      )}
      {onAskInChat && (
        <Button
          size="sm"
          variant="ghost"
          className={cn(btnClass, 'gap-1')}
          onClick={() => clearAndRun(() => onAskInChat(buildContext()))}
        >
          <MessageSquare className="size-3" />
          发给聊天解释
        </Button>
      )}
      {onAskSideChat && (
        <Button
          size="sm"
          variant="ghost"
          className={cn(btnClass, 'gap-1')}
          onClick={() => clearAndRun(() => onAskSideChat(buildContext()))}
        >
          <MessagesSquare className="size-3" />
          发给侧边聊天
        </Button>
      )}
      <Button
        size="sm"
        variant="ghost"
        className={cn(btnClass, 'gap-1')}
        onClick={() => clearAndRun(() => onCopyText(floating.text))}
      >
        <Copy className="size-3" />
        复制
      </Button>
    </div>
  )
}
