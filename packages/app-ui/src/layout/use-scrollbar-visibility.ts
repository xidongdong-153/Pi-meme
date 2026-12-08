import { useEffect } from 'react'

const SCROLLBAR_VISIBLE_ATTR = 'data-scrollbar-visible'
const SCROLLBAR_OPACITY_VAR = '--scrollbar-thumb-opacity'
const SCROLLBAR_HIDE_DELAY_MS = 1000
const SCROLLBAR_FADE_IN_MS = 150
const SCROLLBAR_FADE_OUT_MS = 240

type ContainerState = {
  opacity: number
  target: 0 | 1
  frameId: number | null
  hideTimer: ReturnType<typeof setTimeout> | null
}

let mountCount = 0
let detachListeners: (() => void) | null = null

function isScrollableOverflow(value: string): boolean {
  return value === 'auto' || value === 'scroll' || value === 'overlay'
}

function isScrollableContainer(element: HTMLElement): boolean {
  const style = window.getComputedStyle(element)
  return isScrollableOverflow(style.overflowY) || isScrollableOverflow(style.overflowX)
}

function isReducedMotion(): boolean {
  const attr = document.documentElement.getAttribute('data-reduced-motion')
  if (attr === 'true') return true
  if (attr === 'false') return false
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

function collectScrollableAncestors(start: EventTarget | null): Set<HTMLElement> {
  const containers = new Set<HTMLElement>()
  let node: Node | null = start instanceof Node ? start : null
  while (node) {
    if (node instanceof HTMLElement && isScrollableContainer(node)) {
      containers.add(node)
    }
    node = node.parentNode
  }
  return containers
}

function attachGlobalScrollbarController(): () => void {
  const activeContainers = new Set<HTMLElement>()
  const states = new Map<HTMLElement, ContainerState>()
  let lastTarget: EventTarget | null = null

  const clearHideTimer = (state: ContainerState) => {
    if (state.hideTimer !== null) {
      clearTimeout(state.hideTimer)
      state.hideTimer = null
    }
  }

  const clearFrame = (state: ContainerState) => {
    if (state.frameId !== null) {
      cancelAnimationFrame(state.frameId)
      state.frameId = null
    }
  }

  const applyOpacity = (element: HTMLElement, value: number) => {
    const clamped = Math.min(1, Math.max(0, value))
    if (clamped <= 0) {
      element.style.removeProperty(SCROLLBAR_OPACITY_VAR)
      element.removeAttribute(SCROLLBAR_VISIBLE_ATTR)
      return
    }
    element.setAttribute(SCROLLBAR_VISIBLE_ATTR, '')
    element.style.setProperty(SCROLLBAR_OPACITY_VAR, clamped >= 1 ? '1' : clamped.toFixed(3))
  }

  const cleanupIfIdle = (element: HTMLElement, state: ContainerState) => {
    if (state.opacity <= 0 && state.frameId === null && state.hideTimer === null && !activeContainers.has(element)) {
      states.delete(element)
    }
  }

  const getOrCreateState = (element: HTMLElement): ContainerState => {
    let state = states.get(element)
    if (!state) {
      state = { opacity: 0, target: 0, frameId: null, hideTimer: null }
      states.set(element, state)
    }
    return state
  }

  const animateTo = (element: HTMLElement, target: 0 | 1) => {
    const state = getOrCreateState(element)
    clearFrame(state)
    state.target = target

    if (!element.isConnected) {
      clearHideTimer(state)
      state.opacity = 0
      applyOpacity(element, 0)
      states.delete(element)
      return
    }

    if (isReducedMotion()) {
      state.opacity = target
      applyOpacity(element, target)
      cleanupIfIdle(element, state)
      return
    }

    const startOpacity = state.opacity
    if (startOpacity === target) {
      applyOpacity(element, target)
      cleanupIfIdle(element, state)
      return
    }

    const baseDuration = target === 1 ? SCROLLBAR_FADE_IN_MS : SCROLLBAR_FADE_OUT_MS
    const duration = Math.max(16, baseDuration * Math.abs(target - startOpacity))
    const startTime = performance.now()

    if (target === 1 && startOpacity === 0) {
      element.setAttribute(SCROLLBAR_VISIBLE_ATTR, '')
      element.style.setProperty(SCROLLBAR_OPACITY_VAR, '0')
    }

    const step = (now: number) => {
      if (!element.isConnected) {
        state.frameId = null
        clearHideTimer(state)
        state.opacity = 0
        applyOpacity(element, 0)
        states.delete(element)
        return
      }

      const rawProgress = Math.min(1, Math.max(0, (now - startTime) / duration))
      const eased = target === 1 ? 1 - (1 - rawProgress) ** 3 : rawProgress * rawProgress
      const nextOpacity = startOpacity + (target - startOpacity) * eased

      if (rawProgress < 1) {
        state.opacity = nextOpacity
        applyOpacity(element, nextOpacity)
        state.frameId = requestAnimationFrame(step)
      } else {
        state.frameId = null
        state.opacity = target
        applyOpacity(element, target)
        cleanupIfIdle(element, state)
      }
    }

    state.frameId = requestAnimationFrame(step)
  }

  const showContainer = (element: HTMLElement) => {
    const state = getOrCreateState(element)
    clearHideTimer(state)
    if (state.target !== 1 || state.opacity < 1) {
      animateTo(element, 1)
    }
  }

  const scheduleHide = (element: HTMLElement) => {
    const state = states.get(element)
    if (!state) {
      applyOpacity(element, 0)
      return
    }
    clearHideTimer(state)
    if (!element.isConnected) {
      clearFrame(state)
      state.opacity = 0
      applyOpacity(element, 0)
      states.delete(element)
      return
    }
    state.hideTimer = setTimeout(() => {
      state.hideTimer = null
      if (!activeContainers.has(element)) {
        animateTo(element, 0)
      }
    }, SCROLLBAR_HIDE_DELAY_MS)
  }

  const syncHoveredContainers = (nextHovered: Set<HTMLElement>) => {
    for (const element of nextHovered) {
      activeContainers.add(element)
      showContainer(element)
    }

    for (const element of Array.from(activeContainers)) {
      if (!nextHovered.has(element)) {
        activeContainers.delete(element)
        scheduleHide(element)
      }
    }
  }

  const handlePointerOver = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    if (event.target === lastTarget) return
    lastTarget = event.target
    syncHoveredContainers(collectScrollableAncestors(event.target))
  }

  const handleWindowLeave = () => {
    lastTarget = null
    if (activeContainers.size === 0) return
    syncHoveredContainers(new Set())
  }

  const handlePointerOut = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    if (event.relatedTarget === null) {
      handleWindowLeave()
    }
  }

  const root = document.documentElement
  document.addEventListener('pointerover', handlePointerOver, { passive: true })
  document.addEventListener('pointerout', handlePointerOut, { passive: true })
  document.addEventListener('mouseleave', handleWindowLeave, { passive: true })
  root.addEventListener('mouseleave', handleWindowLeave, { passive: true })
  root.addEventListener('pointerleave', handleWindowLeave, { passive: true })

  return () => {
    document.removeEventListener('pointerover', handlePointerOver)
    document.removeEventListener('pointerout', handlePointerOut)
    document.removeEventListener('mouseleave', handleWindowLeave)
    root.removeEventListener('mouseleave', handleWindowLeave)
    root.removeEventListener('pointerleave', handleWindowLeave)
    for (const [element, state] of states) {
      clearFrame(state)
      clearHideTimer(state)
      applyOpacity(element, 0)
    }
    states.clear()
    activeContainers.clear()
    lastTarget = null
  }
}

export function useScrollbarVisibility(): void {
  useEffect(() => {
    mountCount += 1
    if (mountCount === 1 && typeof document !== 'undefined') {
      detachListeners = attachGlobalScrollbarController()
    }
    return () => {
      mountCount = Math.max(0, mountCount - 1)
      if (mountCount === 0 && detachListeners) {
        detachListeners()
        detachListeners = null
      }
    }
  }, [])
}
