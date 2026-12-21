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
const SWAP_HYSTERESIS_PX = 6
const AUTO_SCROLL_EDGE_PX = 32
const AUTO_SCROLL_MAX_SPEED = 10
const MAX_TILT_DEG = 1.8
const TILT_VELOCITY_FACTOR = 0.04
const PINNED_MAX_OVERSHOOT_PX = 14
const PINNED_RESISTANCE = 0.28
const PINNED_HIT_THRESHOLD_PX = 6
const FLIP_DURATION_MS = 200
const SETTLE_DURATION_MS = 190
const DETENT_DURATION_MS = 160
const SHEEN_DURATION_MS = 280
const MAGNETIC_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)'

export type DropIndicatorState = {
  /** Horizontal offset (px) relative to `scrollContainerRef` scroll content origin. */
  left: number
  visible: boolean
}

export type ReorderableTabItemProps = {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void
  onClickCapture: (event: ReactMouseEvent<HTMLElement>) => void
  onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void
  'aria-posinset': number
  'aria-setsize': number
  'data-tab-dragging'?: 'true'
  'data-tab-detent'?: 'true'
  'data-tab-settled'?: 'left' | 'right'
}

export type PinnedBoundaryProps = {
  'data-tab-pinned-hit'?: 'true'
}

export type ReorderableTabsOptions<T extends string> = {
  /** Visible sortable tab IDs (excluding any fixed pinned prefix tabs). */
  items: readonly T[]
  /** Optional ref to a fixed leading tab (e.g. unified session tab) for clamping and rubber-band bump. */
  pinnedBoundaryRef?: RefObject<HTMLElement | null>
  /** Scroll container holding the tab items (used for edge auto-scroll and drop indicator geometry). */
  scrollContainerRef: RefObject<HTMLElement | null>
  /** Disable all pointer and keyboard reordering. */
  disabled?: boolean
  /** Disable reordering for specific items (e.g. closing tabs). */
  isItemDisabled?: (id: T) => boolean
  /** Human-readable label for `aria-live` announcements. */
  getItemLabel?: (id: T) => string
  /** Number of fixed pinned tabs preceding `items` (default `0`). */
  pinnedCount?: number
  /** Invoked once on drop or keyboard reorder when the tab's index actually changed. */
  onReorder: (sourceId: T, targetIndex: number) => void
}

export type ReorderableTabsResult<T extends string> = {
  orderedItems: readonly T[]
  isDragging: boolean
  activeId: T | null
  hittingPinnedBoundary: boolean
  dropIndicator: DropIndicatorState
  announcement: string
  setItemRef: (id: T, el: HTMLElement | null) => void
  getItemProps: (id: T) => ReorderableTabItemProps
  pinnedBoundaryProps: PinnedBoundaryProps
}

type SettledState<T extends string> = {
  id: T
  direction: 'left' | 'right'
}

type PendingPointer<T extends string> = {
  id: T
  pointerId: number
  startX: number
  lastX: number
  lastTime: number
}

type ActiveDrag<T extends string> = {
  id: T
  pointerId: number
  startIndex: number
  startPointerX: number
  lastPointerX: number
  lastTime: number
  startScrollLeft: number
  /** Real horizontal overflow range captured before any drag transform is applied. */
  startMaxScrollLeft: number
  /** Sortable track left boundary in scroll-content coordinates captured at drag start. */
  trackMinLeft: number
  /** Sortable track right boundary in scroll-content coordinates captured at drag start. */
  trackMaxRight: number
  /** Dragged element's untransformed `left` relative to the scroll container content box at drag start. */
  startSlotLeft: number
  draggedWidth: number
  emaVelocityX: number
  appliedTranslateX: number
  /** Last viewport `left` of the dragged element before a preview swap (for zero-flicker compensation). */
  pendingSwapLeft: number | null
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

/**
 * Headless reorderable tabs engine implementing Scheme A「磁轨微光 · Magnetic Glide」:
 * - Zero external dependencies (Pointer Events + rAF + WAAPI horizontal FLIP)
 * - Zero store churn during drag (only commits `onReorder` once on drop)
 * - Optional pinned boundary clamping, rubber-band resistance, and hit signal
 * - Full keyboard reordering (`Ctrl+Shift+ArrowLeft/Right/Home/End`) and reduced-motion fallback
 */
export function useReorderableTabs<T extends string>(options: ReorderableTabsOptions<T>): ReorderableTabsResult<T> {
  const {
    items,
    pinnedBoundaryRef,
    scrollContainerRef,
    disabled = false,
    isItemDisabled,
    getItemLabel,
    pinnedCount = 0,
    onReorder,
  } = options

  const reducedMotion = useReducedMotion()

  const [previewOrder, setPreviewOrder] = useState<T[] | null>(null)
  const [activeId, setActiveId] = useState<T | null>(null)
  const [hittingPinnedBoundary, setHittingPinnedBoundary] = useState(false)
  const [detentId, setDetentId] = useState<T | null>(null)
  const [settled, setSettled] = useState<SettledState<T> | null>(null)
  const [dropIndicator, setDropIndicator] = useState<DropIndicatorState>({ left: 0, visible: false })
  const [announcement, setAnnouncement] = useState('')

  const itemRefs = useRef<Map<T, HTMLElement>>(new Map())
  const flipBeforeRef = useRef<Map<T, number>>(new Map())
  const flipAnimationsRef = useRef<Map<T, Animation>>(new Map())
  const pendingSettleRef = useRef<{ id: T; fromLeft: number; fromScale: number; fromY: number } | null>(null)

  const pendingPointerRef = useRef<PendingPointer<T> | null>(null)
  const activeDragRef = useRef<ActiveDrag<T> | null>(null)
  const suppressClickIdRef = useRef<T | null>(null)
  const suppressClickTimerRef = useRef<number | null>(null)
  const detentTimerRef = useRef<number | null>(null)
  const settledTimerRef = useRef<number | null>(null)
  const rafIdRef = useRef<number | null>(null)
  const boundaryHitRef = useRef(false)
  const listenersAttachedRef = useRef(false)

  // Keep latest options in refs so window event handlers stay stable without re-binding.
  const itemsRef = useRef(items)
  const disabledRef = useRef(disabled)
  const isItemDisabledRef = useRef(isItemDisabled)
  const getItemLabelRef = useRef(getItemLabel)
  const pinnedCountRef = useRef(pinnedCount)
  const onReorderRef = useRef(onReorder)
  const reducedMotionRef = useRef(reducedMotion)

  itemsRef.current = items
  disabledRef.current = disabled
  isItemDisabledRef.current = isItemDisabled
  getItemLabelRef.current = getItemLabel
  pinnedCountRef.current = pinnedCount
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

  const setBoundaryHit = useCallback((next: boolean) => {
    if (boundaryHitRef.current === next) return
    boundaryHitRef.current = next
    setHittingPinnedBoundary(next)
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

  const triggerSettled = useCallback((id: T, direction: 'left' | 'right') => {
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

  const announceMove = useCallback((id: T, targetIndex: number, totalSortable: number) => {
    const label = getItemLabelRef.current?.(id) ?? id
    const position = targetIndex + pinnedCountRef.current + 1
    const total = totalSortable + pinnedCountRef.current
    setAnnouncement(`已将「${label}」移动到第 ${position} 位，共 ${total} 个标签`)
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

  const getUntransformedLeft = useCallback((el: HTMLElement, appliedTranslateX: number): number => {
    const rect = el.getBoundingClientRect()
    const centerX = rect.left + rect.width / 2 - appliedTranslateX
    return centerX - el.offsetWidth / 2
  }, [])

  const captureSiblingRects = useCallback((excludeId: T) => {
    flipBeforeRef.current.clear()
    for (const [id, el] of itemRefs.current) {
      if (id === excludeId) continue
      flipBeforeRef.current.set(id, el.getBoundingClientRect().left)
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
    (drag: ActiveDrag<T>, pointerX: number) => {
      const container = scrollContainerRef.current
      if (!container) return
      const containerRect = container.getBoundingClientRect()
      const currentItems = itemsRef.current
      const startIndex = currentItems.indexOf(drag.id)
      if (startIndex < 0) return

      // Find the insertion gap index by comparing pointerX against each tab's midpoint.
      let insertionSlot = currentItems.length
      for (let i = 0; i < currentItems.length; i += 1) {
        const el = itemRefs.current.get(currentItems[i]!)
        if (!el) continue
        const rect = el.getBoundingClientRect()
        if (pointerX < rect.left + rect.width / 2) {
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

      // Position the crisp 2px indicator line at the insertion slot edge.
      let indicatorLeft = 0
      if (insertionSlot < currentItems.length) {
        const targetEl = itemRefs.current.get(currentItems[insertionSlot]!)
        if (targetEl) {
          indicatorLeft = targetEl.getBoundingClientRect().left - containerRect.left + container.scrollLeft
        }
      } else {
        const lastEl = itemRefs.current.get(currentItems[currentItems.length - 1]!)
        if (lastEl) {
          indicatorLeft = lastEl.getBoundingClientRect().right - containerRect.left + container.scrollLeft
        }
      }

      // Clamp indicator left so it never crosses into the pinned boundary tab.
      const pinnedEl = pinnedBoundaryRef?.current
      if (pinnedEl) {
        const minLeft = pinnedEl.getBoundingClientRect().right - containerRect.left + container.scrollLeft
        indicatorLeft = Math.max(indicatorLeft, minLeft)
      }

      setDropIndicator((prev) => {
        if (prev.visible && Math.abs(prev.left - indicatorLeft) < 0.5) return prev
        return { left: indicatorLeft, visible: true }
      })
    },
    [pinnedBoundaryRef, scrollContainerRef],
  )

  const detachWindowListenersRef = useRef<() => void>(() => {})

  const abortDrag = useCallback(() => {
    stopRaf()
    pendingPointerRef.current = null
    const drag = activeDragRef.current
    activeDragRef.current = null
    detachWindowListenersRef.current()
    setBoundaryHit(false)
    setDropIndicator((prev) => (prev.visible ? { left: 0, visible: false } : prev))
    flipBeforeRef.current.clear()

    if (!drag) return

    restoreBodyUserSelect(drag)
    const draggedEl = itemRefs.current.get(drag.id)
    if (draggedEl) {
      if (!reducedMotionRef.current && Math.abs(drag.appliedTranslateX) > 0.5) {
        const fromLeft = draggedEl.getBoundingClientRect().left
        pendingSettleRef.current = {
          id: drag.id,
          fromLeft,
          fromScale: 1.03,
          fromY: -1,
        }
      }
      clearDraggedInlineStyles(draggedEl)
    }

    setPreviewOrder(null)
    setActiveId(null)
  }, [clearDraggedInlineStyles, restoreBodyUserSelect, setBoundaryHit, stopRaf])

  const commitDrag = useCallback(() => {
    stopRaf()
    pendingPointerRef.current = null
    const drag = activeDragRef.current
    activeDragRef.current = null
    detachWindowListenersRef.current()
    setBoundaryHit(false)
    setDropIndicator((prev) => (prev.visible ? { left: 0, visible: false } : prev))

    if (!drag) return

    restoreBodyUserSelect(drag)
    const currentItems = itemsRef.current
    const startIndex = currentItems.indexOf(drag.id)
    const finalIndex = reducedMotionRef.current ? drag.reducedTargetIndex : drag.previewOrder.indexOf(drag.id)
    const draggedEl = itemRefs.current.get(drag.id)

    if (draggedEl && !reducedMotionRef.current) {
      pendingSettleRef.current = {
        id: drag.id,
        fromLeft: draggedEl.getBoundingClientRect().left,
        fromScale: 1.03,
        fromY: -1,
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
      triggerSettled(drag.id, finalIndex > startIndex ? 'right' : 'left')
    }
  }, [
    announceMove,
    clearDraggedInlineStyles,
    restoreBodyUserSelect,
    scheduleClickSuppression,
    setBoundaryHit,
    stopRaf,
    triggerSettled,
  ])

  const stepDragFrame = useCallback(() => {
    rafIdRef.current = null
    const drag = activeDragRef.current
    if (!drag) return

    const container = scrollContainerRef.current
    const draggedEl = itemRefs.current.get(drag.id)
    if (!container || !draggedEl) {
      abortDrag()
      return
    }

    // Overflow edge auto-scroll using pre-drag overflow range so CSS transforms never inflate it.
    const containerRect = container.getBoundingClientRect()
    let scrolled = false
    const maxScrollLeft = drag.startMaxScrollLeft
    if (container.scrollLeft > maxScrollLeft) {
      container.scrollLeft = maxScrollLeft
    }
    if (maxScrollLeft > 0) {
      if (drag.lastPointerX < containerRect.left + AUTO_SCROLL_EDGE_PX && container.scrollLeft > 0) {
        const proximity = clamp(
          (containerRect.left + AUTO_SCROLL_EDGE_PX - drag.lastPointerX) / AUTO_SCROLL_EDGE_PX,
          0,
          1,
        )
        const delta = Math.max(1, proximity * AUTO_SCROLL_MAX_SPEED)
        container.scrollLeft = Math.max(0, container.scrollLeft - delta)
        scrolled = true
      } else if (
        drag.lastPointerX > containerRect.right - AUTO_SCROLL_EDGE_PX &&
        container.scrollLeft < maxScrollLeft
      ) {
        const proximity = clamp(
          (drag.lastPointerX - (containerRect.right - AUTO_SCROLL_EDGE_PX)) / AUTO_SCROLL_EDGE_PX,
          0,
          1,
        )
        const delta = Math.max(1, proximity * AUTO_SCROLL_MAX_SPEED)
        container.scrollLeft = Math.min(maxScrollLeft, container.scrollLeft + delta)
        scrolled = true
      }
    }

    if (reducedMotionRef.current) {
      updateDropIndicatorForPointer(drag, drag.lastPointerX)
      if (scrolled) {
        rafIdRef.current = window.requestAnimationFrame(stepDragFrame)
      }
      return
    }

    // Decay velocity smoothly so tilt returns to 0deg once pointer stops moving.
    const now = performance.now()
    if (now - drag.lastTime > 24) {
      drag.emaVelocityX *= 0.72
      if (Math.abs(drag.emaVelocityX) < 0.08) {
        drag.emaVelocityX = 0
      }
    }

    // Compute raw horizontal translate keeping the tab glued to cursor across swaps and scroll.
    const currentUntransformedLeft = getUntransformedLeft(draggedEl, drag.appliedTranslateX)
    const currentSlotLeft = currentUntransformedLeft - containerRect.left + container.scrollLeft
    const slotOffset = currentSlotLeft - drag.startSlotLeft
    const rawTranslateX =
      drag.lastPointerX - drag.startPointerX + (container.scrollLeft - drag.startScrollLeft) - slotOffset

    // Fixed pinned boundary clamping with rubber-band resistance (or track left bound when unpinned).
    let clampedTranslateX = rawTranslateX
    const pinnedEl = pinnedBoundaryRef?.current
    if (pinnedEl) {
      const minAllowedViewportLeft = pinnedEl.getBoundingClientRect().right
      const proposedViewportLeft = currentUntransformedLeft + rawTranslateX
      if (proposedViewportLeft < minAllowedViewportLeft) {
        const rawOvershoot = minAllowedViewportLeft - proposedViewportLeft
        const dampedOvershoot = Math.min(PINNED_MAX_OVERSHOOT_PX, rawOvershoot * PINNED_RESISTANCE)
        clampedTranslateX = rawTranslateX + rawOvershoot - dampedOvershoot
        setBoundaryHit(rawOvershoot > PINNED_HIT_THRESHOLD_PX)
      } else {
        setBoundaryHit(false)
      }
    } else {
      setBoundaryHit(false)
      clampedTranslateX = Math.max(clampedTranslateX, drag.trackMinLeft - currentSlotLeft)
    }

    // Clamp right edge to the pre-drag sortable track end so the tab cannot extend into empty space.
    const proposedSlotRight = currentSlotLeft + clampedTranslateX + drag.draggedWidth
    if (proposedSlotRight > drag.trackMaxRight) {
      clampedTranslateX = drag.trackMaxRight - drag.draggedWidth - currentSlotLeft
    }

    const tiltDeg = clamp(drag.emaVelocityX * TILT_VELOCITY_FACTOR, -MAX_TILT_DEG, MAX_TILT_DEG)
    drag.appliedTranslateX = clampedTranslateX
    draggedEl.style.willChange = 'transform'
    draggedEl.style.zIndex = '20'
    draggedEl.style.transform = `translate3d(${clampedTranslateX.toFixed(2)}px, -1px, 0) scale(1.03) rotate(${tiltDeg.toFixed(2)}deg)`

    // Swap detection against neighbor midpoints with hysteresis.
    // Use the unclamped cursor-tracked center so a wider tab clamped flush at an edge
    // can still swap past a narrower first or last tab.
    const currentIndex = drag.previewOrder.indexOf(drag.id)
    if (currentIndex >= 0) {
      const draggedRect = draggedEl.getBoundingClientRect()
      const dragCenter = currentUntransformedLeft + rawTranslateX + drag.draggedWidth / 2
      let nextIndex = currentIndex

      // Check moving right.
      for (let i = currentIndex + 1; i < drag.previewOrder.length; i += 1) {
        const siblingId = drag.previewOrder[i]!
        const siblingEl = itemRefs.current.get(siblingId)
        if (!siblingEl) continue
        const siblingRect = siblingEl.getBoundingClientRect()
        const siblingCenter = siblingRect.left + siblingRect.width / 2
        if (dragCenter > siblingCenter + SWAP_HYSTERESIS_PX) {
          nextIndex = i
        } else {
          break
        }
      }

      // Check moving left.
      if (nextIndex === currentIndex) {
        for (let i = currentIndex - 1; i >= 0; i -= 1) {
          const siblingId = drag.previewOrder[i]!
          const siblingEl = itemRefs.current.get(siblingId)
          if (!siblingEl) continue
          const siblingRect = siblingEl.getBoundingClientRect()
          const siblingCenter = siblingRect.left + siblingRect.width / 2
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
          drag.pendingSwapLeft = draggedRect.left
          drag.previewOrder = nextOrder
          setPreviewOrder(nextOrder)
          if (swappedNeighborId !== undefined) {
            triggerDetent(swappedNeighborId)
          }
        }
      }
    }

    if (scrolled || Math.abs(drag.emaVelocityX) > 0.25) {
      rafIdRef.current = window.requestAnimationFrame(stepDragFrame)
    }
  }, [
    abortDrag,
    captureSiblingRects,
    getUntransformedLeft,
    pinnedBoundaryRef,
    scrollContainerRef,
    setBoundaryHit,
    triggerDetent,
    updateDropIndicatorForPointer,
  ])

  const scheduleFrame = useCallback(() => {
    if (rafIdRef.current !== null) return
    rafIdRef.current = window.requestAnimationFrame(stepDragFrame)
  }, [stepDragFrame])

  const beginDrag = useCallback(
    (pending: PendingPointer<T>, currentX: number, currentTime: number) => {
      const container = scrollContainerRef.current
      const draggedEl = itemRefs.current.get(pending.id)
      const currentItems = itemsRef.current
      const startIndex = currentItems.indexOf(pending.id)
      if (!container || !draggedEl || startIndex < 0) {
        pendingPointerRef.current = null
        detachWindowListenersRef.current()
        return
      }

      const containerRect = container.getBoundingClientRect()
      const draggedRect = draggedEl.getBoundingClientRect()
      const startMaxScrollLeft = Math.max(0, container.scrollWidth - container.clientWidth)
      let trackMinLeft = Number.POSITIVE_INFINITY
      let trackMaxRight = Number.NEGATIVE_INFINITY
      for (const itemId of currentItems) {
        const el = itemRefs.current.get(itemId)
        if (!el) continue
        const rect = el.getBoundingClientRect()
        const left = rect.left - containerRect.left + container.scrollLeft
        const right = rect.right - containerRect.left + container.scrollLeft
        if (left < trackMinLeft) trackMinLeft = left
        if (right > trackMaxRight) trackMaxRight = right
      }
      if (!Number.isFinite(trackMinLeft) || !Number.isFinite(trackMaxRight)) {
        trackMinLeft = draggedRect.left - containerRect.left + container.scrollLeft
        trackMaxRight = draggedRect.right - containerRect.left + container.scrollLeft
      }
      const previousUserSelect = typeof document !== 'undefined' ? document.body.style.userSelect : ''
      if (typeof document !== 'undefined') {
        document.body.style.userSelect = 'none'
      }

      const dt = Math.max(8, currentTime - pending.lastTime)
      const instantVx = (currentX - pending.lastX) / dt

      const drag: ActiveDrag<T> = {
        id: pending.id,
        pointerId: pending.pointerId,
        startIndex,
        startPointerX: pending.startX,
        lastPointerX: currentX,
        lastTime: currentTime,
        startScrollLeft: container.scrollLeft,
        startMaxScrollLeft,
        trackMinLeft,
        trackMaxRight,
        startSlotLeft: draggedRect.left - containerRect.left + container.scrollLeft,
        draggedWidth: draggedRect.width,
        emaVelocityX: instantVx * 16,
        appliedTranslateX: 0,
        pendingSwapLeft: null,
        reducedTargetIndex: startIndex,
        previousUserSelect,
        previewOrder: currentItems.slice(),
      }

      pendingPointerRef.current = null
      activeDragRef.current = drag
      setActiveId(drag.id)

      if (reducedMotionRef.current) {
        updateDropIndicatorForPointer(drag, currentX)
      } else {
        setPreviewOrder(drag.previewOrder)
      }

      scheduleFrame()
    },
    [scheduleFrame, scrollContainerRef, updateDropIndicatorForPointer],
  )

  const handleWindowPointerMove = useCallback(
    (event: PointerEvent) => {
      const now = performance.now()
      const active = activeDragRef.current
      if (active) {
        if (event.pointerId !== active.pointerId) return
        const dt = Math.max(4, now - active.lastTime)
        const instVx = ((event.clientX - active.lastPointerX) / dt) * 16
        active.emaVelocityX = active.emaVelocityX * 0.68 + instVx * 0.32
        active.lastPointerX = event.clientX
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
      if (Math.abs(event.clientX - pending.startX) >= ACTIVATION_THRESHOLD_PX) {
        beginDrag(pending, event.clientX, now)
        return
      }
      pending.lastX = event.clientX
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

  // Horizontal FLIP for sibling tabs when `previewOrder` changes during drag.
  useLayoutEffect(() => {
    const drag = activeDragRef.current
    if (!drag || !previewOrder || reducedMotion) return

    // Compensate dragged element's transform synchronously before paint so swaps never flicker.
    const draggedEl = itemRefs.current.get(drag.id)
    if (draggedEl && drag.pendingSwapLeft !== null) {
      const currentUntransformedLeft = getUntransformedLeft(draggedEl, drag.appliedTranslateX)
      const compensatedTranslateX = drag.pendingSwapLeft - currentUntransformedLeft
      drag.appliedTranslateX = compensatedTranslateX
      drag.pendingSwapLeft = null
      const tiltDeg = clamp(drag.emaVelocityX * TILT_VELOCITY_FACTOR, -MAX_TILT_DEG, MAX_TILT_DEG)
      draggedEl.style.transform = `translate3d(${compensatedTranslateX.toFixed(2)}px, -1px, 0) scale(1.03) rotate(${tiltDeg.toFixed(2)}deg)`
    }

    if (flipBeforeRef.current.size === 0) return

    for (const [id, oldLeft] of flipBeforeRef.current) {
      if (id === drag.id) continue
      const el = itemRefs.current.get(id)
      if (!el) continue
      const newLeft = el.getBoundingClientRect().left
      const deltaX = oldLeft - newLeft
      if (Math.abs(deltaX) < 0.5) continue
      cancelFlipAnimation(id)
      if (typeof el.animate === 'function') {
        const anim = el.animate(
          [{ transform: `translate3d(${deltaX.toFixed(2)}px, 0, 0)` }, { transform: 'translate3d(0, 0, 0)' }],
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
  }, [cancelFlipAnimation, getUntransformedLeft, previewOrder, reducedMotion])

  // Smooth drop settle animation (WAAPI, no bounce) after preview clears or items commit.
  useLayoutEffect(() => {
    if (activeId !== null) return
    const pendingSettle = pendingSettleRef.current
    if (!pendingSettle) return
    pendingSettleRef.current = null

    if (reducedMotion) return
    const el = itemRefs.current.get(pendingSettle.id)
    if (!el || typeof el.animate !== 'function') return

    const targetLeft = el.getBoundingClientRect().left
    const deltaX = pendingSettle.fromLeft - targetLeft
    if (Math.abs(deltaX) < 0.5 && Math.abs(pendingSettle.fromScale - 1) < 0.005) return

    cancelFlipAnimation(pendingSettle.id)
    const anim = el.animate(
      [
        {
          transform: `translate3d(${deltaX.toFixed(2)}px, ${pendingSettle.fromY}px, 0) scale(${pendingSettle.fromScale})`,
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

      const tabEl = event.currentTarget
      if (event.target instanceof Element) {
        if (event.target.closest('[data-tab-no-drag]')) return
        const interactive = event.target.closest('button, a, input, [role="menuitem"]')
        if (interactive && interactive !== tabEl) return
      }

      pendingPointerRef.current = {
        id,
        pointerId: event.pointerId,
        startX: event.clientX,
        lastX: event.clientX,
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
      if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey) return
      if (disabledRef.current || isItemDisabledRef.current?.(id)) return

      const currentItems = itemsRef.current
      const currentIndex = currentItems.indexOf(id)
      if (currentIndex < 0) return

      let targetIndex = currentIndex
      switch (event.key) {
        case 'ArrowLeft':
          targetIndex = Math.max(0, currentIndex - 1)
          break
        case 'ArrowRight':
          targetIndex = Math.min(currentItems.length - 1, currentIndex + 1)
          break
        case 'Home':
          targetIndex = 0
          break
        case 'End':
          targetIndex = currentItems.length - 1
          break
        default:
          return
      }

      event.preventDefault()
      event.stopPropagation()

      if (targetIndex === currentIndex) {
        if (currentIndex === 0) {
          setAnnouncement('已到达最左侧可排序位置')
        } else if (currentIndex === currentItems.length - 1) {
          setAnnouncement('已到达最右侧可排序位置')
        }
        return
      }

      onReorderRef.current(id, targetIndex)
      announceMove(id, targetIndex, currentItems.length)
      triggerSettled(id, targetIndex > currentIndex ? 'right' : 'left')

      if (typeof window !== 'undefined') {
        window.requestAnimationFrame(() => {
          const el = itemRefs.current.get(id)
          el?.focus()
          el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
        })
      }
    },
    [announceMove, triggerSettled],
  )

  const getItemProps = useCallback(
    (id: T): ReorderableTabItemProps => {
      const idx = orderedItems.indexOf(id)
      const isItemDragging = activeId === id && !reducedMotion
      const isItemDetent = detentId === id && !reducedMotion
      const settledDir = settled?.id === id && !reducedMotion ? settled.direction : undefined

      const props: ReorderableTabItemProps = {
        onPointerDown: (event) => handleItemPointerDown(id, event),
        onClickCapture: (event) => handleItemClickCapture(id, event),
        onKeyDown: (event) => handleItemKeyDown(id, event),
        'aria-posinset': (idx >= 0 ? idx : 0) + pinnedCount + 1,
        'aria-setsize': orderedItems.length + pinnedCount,
      }
      if (isItemDragging) props['data-tab-dragging'] = 'true'
      if (isItemDetent) props['data-tab-detent'] = 'true'
      if (settledDir) props['data-tab-settled'] = settledDir
      return props
    },
    [
      activeId,
      detentId,
      handleItemClickCapture,
      handleItemKeyDown,
      handleItemPointerDown,
      orderedItems,
      pinnedCount,
      reducedMotion,
      settled,
    ],
  )

  const pinnedBoundaryProps: PinnedBoundaryProps =
    hittingPinnedBoundary && !reducedMotion ? { 'data-tab-pinned-hit': 'true' } : {}

  return {
    orderedItems,
    isDragging: activeId !== null,
    activeId,
    hittingPinnedBoundary,
    dropIndicator,
    announcement,
    setItemRef,
    getItemProps,
    pinnedBoundaryProps,
  }
}
