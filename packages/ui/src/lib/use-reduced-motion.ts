import { useEffect, useState } from 'react'

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

/** Read whether reduced motion is active via app setting (`data-reduced-motion`) or system media query. */
export function readReducedMotion(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return false
  }
  const preference = document.documentElement.dataset.reducedMotion
  if (preference !== undefined) {
    return preference === 'true'
  }
  return window.matchMedia?.(REDUCED_MOTION_QUERY).matches === true
}

/**
 * Subscribe to both `prefers-reduced-motion: reduce` and `:root[data-reduced-motion='true']`.
 * Safe for SSR environments where `window` or `document` is unavailable.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(readReducedMotion)

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      return
    }
    const media = window.matchMedia?.(REDUCED_MOTION_QUERY)
    const update = () => {
      setReduced(readReducedMotion())
    }
    const observer = new MutationObserver(update)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-reduced-motion'],
    })
    update()
    media?.addEventListener('change', update)
    return () => {
      observer.disconnect()
      media?.removeEventListener('change', update)
    }
  }, [])

  return reduced
}
