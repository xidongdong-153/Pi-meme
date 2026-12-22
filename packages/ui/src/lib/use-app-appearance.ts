import { useEffect, useState } from 'react'

export type AppAppearance = 'dark' | 'light'

/** Read the current app appearance from `:root[data-appearance]`. Defaults to `'dark'`. */
export function readAppAppearance(): AppAppearance {
  if (typeof document === 'undefined') {
    return 'dark'
  }
  return document.documentElement.getAttribute('data-appearance') === 'light' ? 'light' : 'dark'
}

/**
 * Subscribe to `:root[data-appearance]` changes via `MutationObserver`.
 * Safe for SSR environments where `document` is unavailable.
 */
export function useAppAppearance(): AppAppearance {
  const [appearance, setAppearance] = useState<AppAppearance>(readAppAppearance)

  useEffect(() => {
    if (typeof document === 'undefined') {
      return
    }
    const update = () => {
      setAppearance(readAppAppearance())
    }
    const observer = new MutationObserver(update)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-appearance'],
    })
    update()
    return () => {
      observer.disconnect()
    }
  }, [])

  return appearance
}
