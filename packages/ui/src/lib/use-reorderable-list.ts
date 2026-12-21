import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import { useReducedMotion } from './use-reduced-motion'

const ACTIVATION_THRESHOLD_PX = 4
const SWAP_HYSTERESIS_PX = 4
const AUTO_SCROLL_EDGE_PX = 36
const AUTO_SCROLL_MAX_SPEED = 10
const MAX_TILT_DEG = 0.8
const TILT_VELOCITY_FACTOR = 0.02
const DRAG_SCALE = 1.015
const FLIP_DURATION_MS = 200
const SETTLE_DURATION_MS = 190
const DETENT_DURATION_MS = 160
const SHEEN_DURATION_MS = 260
const MAGNETIC_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)'
const DRAG_IGNORE_SELECTOR =
  '[data-sidebar-drag-ignore], [data-tab-no-drag], input, textarea, select, [role="menuitem"]'

export type VerticalDropIndicatorState = {
  /** Vertical offset (px) relative to `listContainerRef` top edge. */
  top: number
  visible: boolean
}

export type ReorderableListItemProps = {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void
  onClickCapture: (event: ReactMouseEvent<HTMLElement>) => void
  onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void
  'data-list-sortable'?: 'true'
  'data-list-dragging'?: 'true'
  'data-list-detent'?: 'true'
  'data-list-settled'?: 'up' | 'down'
}

export type ReorderableListOptions<T extends string> = {
  /** Sortable item IDs in their current persisted order. */
  items: readonly T[]
  /** Container holding the sortable rows (also the positioning reference for `dropIndicator.top`). */
  listContainerRef: RefObject<HTMLElement | null>
  /** Optional explicit scroll container; auto-detected by walking ancestors with `overflowY` auto/scroll. */
  scrollContainerRef?: RefObject<HTMLElement | null>
  /** Disable all pointer and keyboard reordering. */
  disabled?: boolean
  /** Disable reordering for specific items. */
  isItemDisabled?: (id: T) => boolean
  /** Human-readable label for `aria-live` announcements. */
  getItemLabel?: (id: T) => string
  /** Invoked once on drop or keyboard reorder when the item's index actually changed. */
  onReorder: (sourceId: T, targetIndex: number) => void
}

export type ReorderableListResult<T extends string> = {
  orderedItems: readonly T[]
  isDragging: boolean
  activeId: T | null
  dropIndicator: VerticalDropIndicatorState
  announcement: string
  setItemRef: (id: T, el: HTMLElement | null) => void
  getItemProps: (id: T) => ReorderableListItemProps
}

type SettledState<T extends string> = {
  id: T
  direction: 'up' | 'down'
}

type PendingPointer<T extends string> = {
  id: T
  pointerId: number
  startY: number
  lastY: number
  lastTime: number
}

type ActiveDrag<T extends string> = {
  id: T
  pointerId: number
  scroller: HTMLElement
  startIndex: number
  startPointerY: number
  lastPointerY: number
  lastTime: number
  startScrollTop: number
  /** Real vertical overflow range captured before any drag transform is applied. */
  startMaxScrollTop: number
  /** Sortable track top boundary in scroll-content coordinates captured at drag start. */
  trackMinTop: number
  /** Sortable track bottom boundary in scroll-content coordinates captured at drag start. */
  trackMaxBottom: number
  /** Dragged element's untransformed `top` relative to the scroll container content box at drag start. */
  startSlotTop: number
  draggedHeight: number
  emaVelocityY: number
  appliedTranslateY: number
  /** Last viewport `top` of the dragged element before a preview swap (for zero-flicker compensation). */
  pendingSwapTop: number | null
  /** Last computed target index in reduced-motion mode. */
  reducedTargetIndex: number
  previousUserSelect: string
  previewOrder: T[]
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function sameOrder<T extends string>(a: readonly T[], b: readonly T[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false
  }
  return true
}

function moveItem<T extends string>(list: readonly T[], fromIndex: number, toIndex: number): T[] {
  const next = list.slice()
  const [item] = next.splice(fromIndex, 1)
  if (item === undefined) return next
  next.splice(toIndex, 0, item)
  return next
}

function resolveScrollContainer(
  listContainer: HTMLElement | null,
  explicitScroller?: HTMLElement | null,
): HTMLElement | null {
  if (explicitScroller) return explicitScroller
  if (!listContainer) return null
  let node: HTMLElement | null = listContainer
  while (node) {
    if (typeof window !== 'undefined') {
      const overflowY = window.getComputedStyle(node).overflowY
      if (overflowY === 'auto' || overflowY === 'scroll') {
        return node
      }
    }
    node = node.parentElement
  }
  return listContainer
}

/**
 * Headless vertical reorderable list engine implementing Scheme A「磁轨微光 · Magnetic Glide」:
 * - Zero external dependencies (Pointer Events + rAF + WAAPI vertical FLIP)
 * - Zero store churn during drag (only commits `onReorder` once on drop)
 * - Pre-drag track & overflow clamping so CSS transforms never cause runaway auto-scroll
 * - Unclamped cursor-tracked swap center so taller items cleanly swap past shorter edge items
 * - Keyboard reordering (`ArrowUp`/`ArrowDown`) and reduced-motion drop-indicator fallback
 */
export function useReorderableList<T extends string>(options: ReorderableListOptions<T>): ReorderableListResult<T> {
  const {
    items,
    listContainerRef,
    scrollContainerRef,
    disabled = false,
    isItemDisabled,
    getItemLabel,
    onReorder,
  } = options

  const reducedMotion = useReducedMotion()

  const [previewOrder, setPreviewOrder] = useState<T[] | null>(null)
  const [activeId, setActiveId] = useState<T | null>(null)
  const [detentId, setDetentId] = useState<T | null>(null)
  const [settled, setSettled] = useState<SettledState<T> | null>(null)
  const [dropIndicator, setDropIndicator] = useState<VerticalDropIndicatorState>({ top: 0, visible: false })
  const [announcement, setAnnouncement] = useState('')

  const itemRefs = useRef<Map<T, HTMLElement>>(new Map())
  const flipBeforeRef = useRef<Map<T, number>>(new Map())
  const flipAnimationsRef = useRef<Map<T, Animation>>(new Map())
  const pendingSettleRef = useRef<{ id: T; fromTop: number; fromScale: number } | null>(null)

  const pendingPointerRef = useRef<PendingPointer<T> | null>(null)
  const activeDragRef = useRef<ActiveDrag<T> | null>(null)
  const suppressClickIdRef = useRef<T | null>(null)
  const suppressClickTimerRef = useRef<number | null>(null)
  const detentTimerRef = useRef<number | null>(null)
  const settledTimerRef = useRef<number | null>(null)
  const rafIdRef = useRef<number | null>(null)
  const listenersAttachedRef = useRef(false)

  // Keep latest options in refs so window event handlers stay stable without re-binding.
  const itemsRef = useRef(items)
  const disabledRef = useRef(disabled)
  const isItemDisabledRef = useRef(isItemDisabled)
  const getItemLabelRef = useRef(getItemLabel)
  const onReorderRef = useRef(onReorder)
  const reducedMotionRef = useRef(reducedMotion)

  itemsRef.current = items
  disabledRef.current = disabled
  isItemDisabledRef.current = isItemDisabled
  getItemLabelRef.current = getItemLabel
  onReorderRef.current = onReorder
  reducedMotionRef.current = reducedMotion

  const orderedItems: readonly T[] = previewOrder ?? items

  const cancelFlipAnimation = useCallback((id: T) => {
    const existing = flipAnimationsRef.current.get(id)
    if (existing) {
      existing.cancel()
      flipAnimationsRef.current.delete(id)
    }
  }, [])

  const clearDraggedInlineStyles = useCallback((el: HTMLElement | undefined) => {
    if (!el) return
    el.style.transform = ''
    el.style.willChange = ''
    el.style.zIndex = ''
  }, [])

  const triggerDetent = useCallback((id: T) => {
    if (detentTimerRef.current !== null) {
      window.clearTimeout(detentTimerRef.current)
    }
    setDetentId(id)
    detentTimerRef.current = window.setTimeout(() => {
      detentTimerRef.current = null
      setDetentId((current) => (current === id ? null : current))
    }, DETENT_DURATION_MS)
  }, [])

  const triggerSettled = useCallback((id: T, direction: 'up' | 'down') => {
    if (reducedMotionRef.current) return
    if (settledTimerRef.current !== null) {
      window.clearTimeout(settledTimerRef.current)
    }
    setSettled({ id, direction })
    settledTimerRef.current = window.setTimeout(() => {
      settledTimerRef.current = null
      setSettled((current) => (current?.id === id ? null : current))
    }, SHEEN_DURATION_MS)
  }, [])

  const announceMove = useCallback((id: T, targetIndex: number, total: number) => {
    const label = getItemLabelRef.current?.(id) ?? id
    setAnnouncement(`已将「${label}」移动到第 ${targetIndex + 1} 位，共 ${total} 项`)
  }, [])

  const stopRaf = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current)
      rafIdRef.current = null
    }
  }, [])

  const restoreBodyUserSelect = useCallback((drag: ActiveDrag<T> | null) => {
    if (typeof document === 'undefined' || !drag) return
    document.body.style.userSelect = drag.previousUserSelect
  }, [])

  const getUntransformedTop = useCallback((el: HTMLElement, appliedTranslateY: number): number => {
    const rect = el.getBoundingClientRect()
    const centerY = rect.top + rect.height / 2 - appliedTranslateY
    return centerY - el.offsetHeight / 2
  }, [])

  const captureSiblingRects = useCallback((excludeId: T) => {
    flipBeforeRef.current.clear()
    for (const [id, el] of itemRefs.current) {
      if (id === excludeId) continue
      flipBeforeRef.current.set(id, el.getBoundingClientRect().top)
    }
  }, [])

  const scheduleClickSuppression = useCallback((id: T) => {
    suppressClickIdRef.current = id
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current)
    }
    suppressClickTimerRef.current = window.setTimeout(() => {
      suppressClickTimerRef.current = null
      if (suppressClickIdRef.current === id) {
        suppressClickIdRef.current = null
      }
    }, 0)
  }, [])

  const updateDropIndicatorForPointer = useCallback(
    (drag: ActiveDrag<T>, pointerY: number) => {
      const listContainer = listContainerRef.current
      if (!listContainer) return
      const listRect = listContainer.getBoundingClientRect()
      const currentItems = itemsRef.current
      const startIndex = currentItems.indexOf(drag.id)
      if (startIndex < 0) return

      // Find the insertion gap index by comparing pointerY against each item's midpoint.
      let insertionSlot = currentItems.length
      for (let i = 0; i < currentItems.length; i += 1) {
        const el = itemRefs.current.get(currentItems[i]!)
        if (!el) continue
        const rect = el.getBoundingClientRect()
        if (pointerY < rect.top + rect.height / 2) {
          insertionSlot = i
          break
        }
      }

      // Compute final index after removing startIndex.
      const finalIndex = clamp(
        insertionSlot > startIndex ? insertionSlot - 1 : insertionSlot,
        0,
        currentItems.length - 1,
      )
      drag.reducedTargetIndex = finalIndex

      // Position the crisp 2px horizontal indicator line relative to `listContainerRef`.
      let indicatorTop = 0
      if (insertionSlot < currentItems.length) {
        const targetEl = itemRefs.current.get(currentItems[insertionSlot]!)
        if (targetEl) {
          indicatorTop = targetEl.getBoundingClientRect().top - listRect.top
        }
      } else {
        const lastEl = itemRefs.current.get(currentItems[currentItems.length - 1]!)
        if (lastEl) {
          indicatorTop = lastEl.getBoundingClientRect().bottom - listRect.top
        }
      }

      setDropIndicator((prev) => {
        if (prev.visible && Math.abs(prev.top - indicatorTop) < 0.5) return prev
        return { top: indicatorTop, visible: true }
      })
    },
    [listContainerRef],
  )

  const detachWindowListenersRef = useRef<() => void>(() => {})

  const abortDrag = useCallback(() => {
    stopRaf()
    pendingPointerRef.current = null
    const drag = activeDragRef.current
    activeDragRef.current = null
    detachWindowListenersRef.current()
    setDropIndicator((prev) => (prev.visible ? { top: 0, visible: false } : prev))
    flipBeforeRef.current.clear()

    if (!drag) return

    restoreBodyUserSelect(drag)
    const draggedEl = itemRefs.current.get(drag.id)
    if (draggedEl) {
      if (!reducedMotionRef.current && Math.abs(drag.appliedTranslateY) > 0.5) {
        pendingSettleRef.current = {
          id: drag.id,
          fromTop: draggedEl.getBoundingClientRect().top,
          fromScale: DRAG_SCALE,
        }
      }
      clearDraggedInlineStyles(draggedEl)
    }

    setPreviewOrder(null)
    setActiveId(null)
  }, [clearDraggedInlineStyles, restoreBodyUserSelect, stopRaf])

  const commitDrag = useCallback(() => {
    stopRaf()
    pendingPointerRef.current = null
    const drag = activeDragRef.current
    activeDragRef.current = null
    detachWindowListenersRef.current()
    setDropIndicator((prev) => (prev.visible ? { top: 0, visible: false } : prev))

    if (!drag) return

    restoreBodyUserSelect(drag)
    const currentItems = itemsRef.current
    const startIndex = currentItems.indexOf(drag.id)
    const finalIndex = reducedMotionRef.current ? drag.reducedTargetIndex : drag.previewOrder.indexOf(drag.id)
    const draggedEl = itemRefs.current.get(drag.id)

    if (draggedEl && !reducedMotionRef.current) {
      pendingSettleRef.current = {
        id: drag.id,
        fromTop: draggedEl.getBoundingClientRect().top,
        fromScale: DRAG_SCALE,
      }
      clearDraggedInlineStyles(draggedEl)
    } else if (draggedEl) {
      clearDraggedInlineStyles(draggedEl)
    }

    flipBeforeRef.current.clear()
    scheduleClickSuppression(drag.id)
    setPreviewOrder(null)
    setActiveId(null)

    if (startIndex >= 0 && finalIndex >= 0 && finalIndex !== startIndex) {
      onReorderRef.current(drag.id, finalIndex)
      announceMove(drag.id, finalIndex, currentItems.length)
      triggerSettled(drag.id, finalIndex > startIndex ? 'down' : 'up')
    }
  }, [announceMove, clearDraggedInlineStyles, restoreBodyUserSelect, scheduleClickSuppression, stopRaf, triggerSettled])

  const stepDragFrame = useCallback(() => {
    rafIdRef.current = null
    const drag = activeDragRef.current
    if (!drag) return

    const scroller = drag.scroller
    const draggedEl = itemRefs.current.get(drag.id)
    if (!scroller.isConnected || !draggedEl) {
      abortDrag()
      return
    }

    // Overflow edge auto-scroll using pre-drag overflow range so CSS transforms never inflate it.
    const scrollerRect = scroller.getBoundingClientRect()
    let scrolled = false
    const maxScrollTop = drag.startMaxScrollTop
    if (scroller.scrollTop > maxScrollTop) {
      scroller.scrollTop = maxScrollTop
    }
    if (maxScrollTop > 0) {
      if (drag.lastPointerY < scrollerRect.top + AUTO_SCROLL_EDGE_PX && scroller.scrollTop > 0) {
        const proximity = clamp(
          (scrollerRect.top + AUTO_SCROLL_EDGE_PX - drag.lastPointerY) / AUTO_SCROLL_EDGE_PX,
          0,
          1,
        )
        const delta = Math.max(1, proximity * AUTO_SCROLL_MAX_SPEED)
        scroller.scrollTop = Math.max(0, scroller.scrollTop - delta)
        scrolled = true
      } else if (drag.lastPointerY > scrollerRect.bottom - AUTO_SCROLL_EDGE_PX && scroller.scrollTop < maxScrollTop) {
        const proximity = clamp(
          (drag.lastPointerY - (scrollerRect.bottom - AUTO_SCROLL_EDGE_PX)) / AUTO_SCROLL_EDGE_PX,
          0,
          1,
        )
        const delta = Math.max(1, proximity * AUTO_SCROLL_MAX_SPEED)
        scroller.scrollTop = Math.min(maxScrollTop, scroller.scrollTop + delta)
        scrolled = true
      }
    }

    if (reducedMotionRef.current) {
      updateDropIndicatorForPointer(drag, drag.lastPointerY)
      if (scrolled) {
        rafIdRef.current = window.requestAnimationFrame(stepDragFrame)
      }
      return
    }

    // Decay velocity smoothly so tilt returns to 0deg once pointer stops moving.
    const now = performance.now()
    if (now - drag.lastTime > 24) {
      drag.emaVelocityY *= 0.72
      if (Math.abs(drag.emaVelocityY) < 0.08) {
        drag.emaVelocityY = 0
      }
    }

    // Compute raw vertical translate keeping the row glued to cursor across swaps and scroll.
    const currentUntransformedTop = getUntransformedTop(draggedEl, drag.appliedTranslateY)
    const currentSlotTop = currentUntransformedTop - scrollerRect.top + scroller.scrollTop
    const slotOffset = currentSlotTop - drag.startSlotTop
    const rawTranslateY =
      drag.lastPointerY - drag.startPointerY + (scroller.scrollTop - drag.startScrollTop) - slotOffset

    // Clamp visual translateY strictly within the pre-drag sortable track bounds.
    let clampedTranslateY = Math.max(rawTranslateY, drag.trackMinTop - currentSlotTop)
    const proposedSlotBottom = currentSlotTop + clampedTranslateY + drag.draggedHeight
    if (proposedSlotBottom > drag.trackMaxBottom) {
      clampedTranslateY = drag.trackMaxBottom - drag.draggedHeight - currentSlotTop
    }

    const tiltDeg = clamp(drag.emaVelocityY * TILT_VELOCITY_FACTOR, -MAX_TILT_DEG, MAX_TILT_DEG)
    drag.appliedTranslateY = clampedTranslateY
    draggedEl.style.willChange = 'transform'
    draggedEl.style.zIndex = '20'
    draggedEl.style.transform = `translate3d(0, ${clampedTranslateY.toFixed(2)}px, 0) scale(${DRAG_SCALE}) rotate(${tiltDeg.toFixed(2)}deg)`

    // Swap detection against neighbor midpoints with hysteresis.
    // Use the unclamped cursor-tracked vertical center so a taller item (e.g. expanded project)
    // clamped flush at an edge can still swap past a shorter first or last item.
    const currentIndex = drag.previewOrder.indexOf(drag.id)
    if (currentIndex >= 0) {
      const draggedRect = draggedEl.getBoundingClientRect()
      const dragCenter = currentUntransformedTop + rawTranslateY + drag.draggedHeight / 2
      let nextIndex = currentIndex

      // Check moving down.
      for (let i = currentIndex + 1; i < drag.previewOrder.length; i += 1) {
        const siblingId = drag.previewOrder[i]!
        const siblingEl = itemRefs.current.get(siblingId)
        if (!siblingEl) continue
        const siblingRect = siblingEl.getBoundingClientRect()
        const siblingCenter = siblingRect.top + siblingRect.height / 2
        if (dragCenter > siblingCenter + SWAP_HYSTERESIS_PX) {
          nextIndex = i
        } else {
          break
        }
      }

      // Check moving up.
      if (nextIndex === currentIndex) {
        for (let i = currentIndex - 1; i >= 0; i -= 1) {
          const siblingId = drag.previewOrder[i]!
          const siblingEl = itemRefs.current.get(siblingId)
          if (!siblingEl) continue
          const siblingRect = siblingEl.getBoundingClientRect()
          const siblingCenter = siblingRect.top + siblingRect.height / 2
          if (dragCenter < siblingCenter - SWAP_HYSTERESIS_PX) {
            nextIndex = i
          } else {
            break
          }
        }
      }

      if (nextIndex !== currentIndex) {
        const nextOrder = moveItem(drag.previewOrder, currentIndex, nextIndex)
        const swappedNeighborId = drag.previewOrder[nextIndex]
        if (!sameOrder(nextOrder, drag.previewOrder)) {
          captureSiblingRects(drag.id)
          drag.pendingSwapTop = draggedRect.top
          drag.previewOrder = nextOrder
          setPreviewOrder(nextOrder)
          if (swappedNeighborId !== undefined) {
            triggerDetent(swappedNeighborId)
          }
        }
      }
    }

    if (scrolled || Math.abs(drag.emaVelocityY) > 0.25) {
      rafIdRef.current = window.requestAnimationFrame(stepDragFrame)
    }
  }, [abortDrag, captureSiblingRects, getUntransformedTop, triggerDetent, updateDropIndicatorForPointer])

  const scheduleFrame = useCallback(() => {
    if (rafIdRef.current !== null) return
    rafIdRef.current = window.requestAnimationFrame(stepDragFrame)
  }, [stepDragFrame])

  const beginDrag = useCallback(
    (pending: PendingPointer<T>, currentY: number, currentTime: number) => {
      const listContainer = listContainerRef.current
      const scroller = resolveScrollContainer(listContainer, scrollContainerRef?.current)
      const draggedEl = itemRefs.current.get(pending.id)
      const currentItems = itemsRef.current
      const startIndex = currentItems.indexOf(pending.id)
      if (!listContainer || !scroller || !draggedEl || startIndex < 0) {
        pendingPointerRef.current = null
        detachWindowListenersRef.current()
        return
      }

      const scrollerRect = scroller.getBoundingClientRect()
      const draggedRect = draggedEl.getBoundingClientRect()
      const startMaxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
      let trackMinTop = Number.POSITIVE_INFINITY
      let trackMaxBottom = Number.NEGATIVE_INFINITY
      for (const itemId of currentItems) {
        const el = itemRefs.current.get(itemId)
        if (!el) continue
        const rect = el.getBoundingClientRect()
        const top = rect.top - scrollerRect.top + scroller.scrollTop
        const bottom = rect.bottom - scrollerRect.top + scroller.scrollTop
        if (top < trackMinTop) trackMinTop = top
        if (bottom > trackMaxBottom) trackMaxBottom = bottom
      }
      if (!Number.isFinite(trackMinTop) || !Number.isFinite(trackMaxBottom)) {
        trackMinTop = draggedRect.top - scrollerRect.top + scroller.scrollTop
        trackMaxBottom = draggedRect.bottom - scrollerRect.top + scroller.scrollTop
      }

      const previousUserSelect = typeof document !== 'undefined' ? document.body.style.userSelect : ''
      if (typeof document !== 'undefined') {
        document.body.style.userSelect = 'none'
      }

      const dt = Math.max(8, currentTime - pending.lastTime)
      const instantVy = (currentY - pending.lastY) / dt

      const drag: ActiveDrag<T> = {
        id: pending.id,
        pointerId: pending.pointerId,
        scroller,
        startIndex,
        startPointerY: pending.startY,
        lastPointerY: currentY,
        lastTime: currentTime,
        startScrollTop: scroller.scrollTop,
        startMaxScrollTop,
        trackMinTop,
        trackMaxBottom,
        startSlotTop: draggedRect.top - scrollerRect.top + scroller.scrollTop,
        draggedHeight: draggedRect.height,
        emaVelocityY: instantVy * 16,
        appliedTranslateY: 0,
        pendingSwapTop: null,
        reducedTargetIndex: startIndex,
        previousUserSelect,
        previewOrder: currentItems.slice(),
      }

      pendingPointerRef.current = null
      activeDragRef.current = drag
      setActiveId(drag.id)

      if (reducedMotionRef.current) {
        updateDropIndicatorForPointer(drag, currentY)
      } else {
        setPreviewOrder(drag.previewOrder)
      }

      scheduleFrame()
    },
    [listContainerRef, scheduleFrame, scrollContainerRef, updateDropIndicatorForPointer],
  )

  const handleWindowPointerMove = useCallback(
    (event: PointerEvent) => {
      const now = performance.now()
      const active = activeDragRef.current
      if (active) {
        if (event.pointerId !== active.pointerId) return
        const dt = Math.max(4, now - active.lastTime)
        const instVy = ((event.clientY - active.lastPointerY) / dt) * 16
        active.emaVelocityY = active.emaVelocityY * 0.68 + instVy * 0.32
        active.lastPointerY = event.clientY
        active.lastTime = now
        scheduleFrame()
        return
      }

      const pending = pendingPointerRef.current
      if (!pending || event.pointerId !== pending.pointerId) return
      if (disabledRef.current || isItemDisabledRef.current?.(pending.id)) {
        pendingPointerRef.current = null
        detachWindowListenersRef.current()
        return
      }
      if (Math.abs(event.clientY - pending.startY) >= ACTIVATION_THRESHOLD_PX) {
        beginDrag(pending, event.clientY, now)
        return
      }
      pending.lastY = event.clientY
      pending.lastTime = now
    },
    [beginDrag, scheduleFrame],
  )

  const handleWindowPointerUp = useCallback(
    (event: PointerEvent) => {
      const active = activeDragRef.current
      if (active) {
        if (event.pointerId !== active.pointerId) return
        commitDrag()
        return
      }
      const pending = pendingPointerRef.current
      if (pending && event.pointerId === pending.pointerId) {
        pendingPointerRef.current = null
        detachWindowListenersRef.current()
      }
    },
    [commitDrag],
  )

  const handleWindowPointerCancel = useCallback(
    (event: PointerEvent) => {
      const active = activeDragRef.current
      if (active) {
        if (event.pointerId !== active.pointerId) return
        abortDrag()
        return
      }
      const pending = pendingPointerRef.current
      if (pending && event.pointerId === pending.pointerId) {
        pendingPointerRef.current = null
        detachWindowListenersRef.current()
      }
    },
    [abortDrag],
  )

  const handleWindowKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (activeDragRef.current) {
        event.preventDefault()
        event.stopPropagation()
        abortDrag()
      } else if (pendingPointerRef.current) {
        pendingPointerRef.current = null
        detachWindowListenersRef.current()
      }
    },
    [abortDrag],
  )

  const handleWindowBlur = useCallback(() => {
    if (activeDragRef.current) {
      abortDrag()
    } else if (pendingPointerRef.current) {
      pendingPointerRef.current = null
      detachWindowListenersRef.current()
    }
  }, [abortDrag])

  const attachWindowListeners = useCallback(() => {
    if (listenersAttachedRef.current || typeof window === 'undefined') return
    listenersAttachedRef.current = true
    window.addEventListener('pointermove', handleWindowPointerMove)
    window.addEventListener('pointerup', handleWindowPointerUp)
    window.addEventListener('pointercancel', handleWindowPointerCancel)
    window.addEventListener('keydown', handleWindowKeyDown, { capture: true })
    window.addEventListener('blur', handleWindowBlur)
  }, [handleWindowBlur, handleWindowKeyDown, handleWindowPointerCancel, handleWindowPointerMove, handleWindowPointerUp])

  const detachWindowListeners = useCallback(() => {
    if (!listenersAttachedRef.current || typeof window === 'undefined') return
    listenersAttachedRef.current = false
    window.removeEventListener('pointermove', handleWindowPointerMove)
    window.removeEventListener('pointerup', handleWindowPointerUp)
    window.removeEventListener('pointercancel', handleWindowPointerCancel)
    window.removeEventListener('keydown', handleWindowKeyDown, { capture: true })
    window.removeEventListener('blur', handleWindowBlur)
  }, [handleWindowBlur, handleWindowKeyDown, handleWindowPointerCancel, handleWindowPointerMove, handleWindowPointerUp])

  detachWindowListenersRef.current = detachWindowListeners

  // Abort cleanly if the dragged item disappears from `items` or reordering becomes disabled mid-drag.
  useEffect(() => {
    const active = activeDragRef.current
    if (!active) return
    if (disabled || !items.includes(active.id)) {
      abortDrag()
    }
  }, [abortDrag, disabled, items])

  // Cleanup on unmount.
  useEffect(() => {
    return () => {
      stopRaf()
      detachWindowListenersRef.current()
      if (suppressClickTimerRef.current !== null) window.clearTimeout(suppressClickTimerRef.current)
      if (detentTimerRef.current !== null) window.clearTimeout(detentTimerRef.current)
      if (settledTimerRef.current !== null) window.clearTimeout(settledTimerRef.current)
      for (const anim of flipAnimationsRef.current.values()) {
        anim.cancel()
      }
      flipAnimationsRef.current.clear()
      const drag = activeDragRef.current
      if (drag) {
        restoreBodyUserSelect(drag)
        activeDragRef.current = null
      }
    }
  }, [restoreBodyUserSelect, stopRaf])

  // Vertical FLIP for sibling items when `previewOrder` changes during drag.
  useLayoutEffect(() => {
    const drag = activeDragRef.current
    if (!drag || !previewOrder || reducedMotion) return

    // Compensate dragged element's transform synchronously before paint so swaps never flicker.
    const draggedEl = itemRefs.current.get(drag.id)
    if (draggedEl && drag.pendingSwapTop !== null) {
      const currentUntransformedTop = getUntransformedTop(draggedEl, drag.appliedTranslateY)
      const compensatedTranslateY = drag.pendingSwapTop - currentUntransformedTop
      drag.appliedTranslateY = compensatedTranslateY
      drag.pendingSwapTop = null
      const tiltDeg = clamp(drag.emaVelocityY * TILT_VELOCITY_FACTOR, -MAX_TILT_DEG, MAX_TILT_DEG)
      draggedEl.style.transform = `translate3d(0, ${compensatedTranslateY.toFixed(2)}px, 0) scale(${DRAG_SCALE}) rotate(${tiltDeg.toFixed(2)}deg)`
    }

    if (flipBeforeRef.current.size === 0) return

    for (const [id, oldTop] of flipBeforeRef.current) {
      if (id === drag.id) continue
      const el = itemRefs.current.get(id)
      if (!el) continue
      const newTop = el.getBoundingClientRect().top
      const deltaY = oldTop - newTop
      if (Math.abs(deltaY) < 0.5) continue
      cancelFlipAnimation(id)
      if (typeof el.animate === 'function') {
        const anim = el.animate(
          [{ transform: `translate3d(0, ${deltaY.toFixed(2)}px, 0)` }, { transform: 'translate3d(0, 0, 0)' }],
          { duration: FLIP_DURATION_MS, easing: MAGNETIC_EASING },
        )
        flipAnimationsRef.current.set(id, anim)
        anim.addEventListener(
          'finish',
          () => {
            if (flipAnimationsRef.current.get(id) === anim) {
              flipAnimationsRef.current.delete(id)
            }
          },
          { once: true },
        )
      }
    }
    flipBeforeRef.current.clear()
  }, [cancelFlipAnimation, getUntransformedTop, previewOrder, reducedMotion])

  // Smooth drop settle animation (WAAPI, no bounce) after preview clears or items commit.
  useLayoutEffect(() => {
    if (activeId !== null) return
    const pendingSettle = pendingSettleRef.current
    if (!pendingSettle) return
    pendingSettleRef.current = null

    if (reducedMotion) return
    const el = itemRefs.current.get(pendingSettle.id)
    if (!el || typeof el.animate !== 'function') return

    const targetTop = el.getBoundingClientRect().top
    const deltaY = pendingSettle.fromTop - targetTop
    if (Math.abs(deltaY) < 0.5 && Math.abs(pendingSettle.fromScale - 1) < 0.005) return

    cancelFlipAnimation(pendingSettle.id)
    const anim = el.animate(
      [
        {
          transform: `translate3d(0, ${deltaY.toFixed(2)}px, 0) scale(${pendingSettle.fromScale})`,
        },
        { transform: 'translate3d(0, 0, 0) scale(1)' },
      ],
      { duration: SETTLE_DURATION_MS, easing: MAGNETIC_EASING },
    )
    flipAnimationsRef.current.set(pendingSettle.id, anim)
    anim.addEventListener(
      'finish',
      () => {
        if (flipAnimationsRef.current.get(pendingSettle.id) === anim) {
          flipAnimationsRef.current.delete(pendingSettle.id)
        }
      },
      { once: true },
    )
  }, [activeId, cancelFlipAnimation, items, reducedMotion])

  const setItemRef = useCallback((id: T, el: HTMLElement | null) => {
    if (el) {
      itemRefs.current.set(id, el)
    } else {
      itemRefs.current.delete(id)
    }
  }, [])

  const handleItemPointerDown = useCallback(
    (id: T, event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0) return
      if (disabledRef.current || isItemDisabledRef.current?.(id)) return

      if (event.target instanceof Element && event.target.closest(DRAG_IGNORE_SELECTOR)) {
        return
      }

      pendingPointerRef.current = {
        id,
        pointerId: event.pointerId,
        startY: event.clientY,
        lastY: event.clientY,
        lastTime: performance.now(),
      }
      attachWindowListeners()
    },
    [attachWindowListeners],
  )

  const handleItemClickCapture = useCallback((id: T, event: ReactMouseEvent<HTMLElement>) => {
    if (suppressClickIdRef.current !== id) return
    suppressClickIdRef.current = null
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current)
      suppressClickTimerRef.current = null
    }
    event.preventDefault()
    event.stopPropagation()
  }, [])

  const handleItemKeyDown = useCallback(
    (id: T, event: ReactKeyboardEvent<HTMLElement>) => {
      if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return
      if (disabledRef.current || isItemDisabledRef.current?.(id)) return
      if (event.target instanceof Element && event.target.closest(DRAG_IGNORE_SELECTOR)) return

      const currentItems = itemsRef.current
      const currentIndex = currentItems.indexOf(id)
      if (currentIndex < 0) return

      let targetIndex = currentIndex
      switch (event.key) {
        case 'ArrowUp':
          targetIndex = Math.max(0, currentIndex - 1)
          break
        case 'ArrowDown':
          targetIndex = Math.min(currentItems.length - 1, currentIndex + 1)
          break
        default:
          return
      }

      event.preventDefault()
      event.stopPropagation()

      if (targetIndex === currentIndex) {
        if (currentIndex === 0) {
          setAnnouncement('已到达最顶部可排序位置')
        } else if (currentIndex === currentItems.length - 1) {
          setAnnouncement('已到达最底部可排序位置')
        }
        return
      }

      onReorderRef.current(id, targetIndex)
      announceMove(id, targetIndex, currentItems.length)
      triggerSettled(id, targetIndex > currentIndex ? 'down' : 'up')

      if (typeof window !== 'undefined') {
        window.requestAnimationFrame(() => {
          const el = itemRefs.current.get(id)
          el?.scrollIntoView?.({ block: 'nearest' })
        })
      }
    },
    [announceMove, triggerSettled],
  )

  const getItemProps = useCallback(
    (id: T): ReorderableListItemProps => {
      const isSortable = !disabled && !isItemDisabled?.(id)
      const isItemDragging = activeId === id && !reducedMotion
      const isItemDetent = detentId === id && !reducedMotion
      const settledDir = settled?.id === id && !reducedMotion ? settled.direction : undefined

      const props: ReorderableListItemProps = {
        onPointerDown: (event) => handleItemPointerDown(id, event),
        onClickCapture: (event) => handleItemClickCapture(id, event),
        onKeyDown: (event) => handleItemKeyDown(id, event),
      }
      if (isSortable) props['data-list-sortable'] = 'true'
      if (isItemDragging) props['data-list-dragging'] = 'true'
      if (isItemDetent) props['data-list-detent'] = 'true'
      if (settledDir) props['data-list-settled'] = settledDir
      return props
    },
    [
      activeId,
      detentId,
      disabled,
      handleItemClickCapture,
      handleItemKeyDown,
      handleItemPointerDown,
      isItemDisabled,
      reducedMotion,
      settled,
    ],
  )

  return {
    orderedItems,
    isDragging: activeId !== null,
    activeId,
    dropIndicator,
    announcement,
    setItemRef,
    getItemProps,
  }
}
