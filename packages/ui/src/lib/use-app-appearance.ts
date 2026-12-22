import { useEffect, useState } from 'react'
import type { CodeThemeId } from '@pi-meme/contracts/settings'
import { defaultCodeThemeForAppearance, isValidCodeThemeId } from './syntax-themes'

export type AppAppearance = 'dark' | 'light'

/** Read the current app appearance from `:root[data-appearance]`. Defaults to `'dark'`. */
export function readAppAppearance(): AppAppearance {
  if (typeof document === 'undefined') {
    return 'dark'
  }
  return document.documentElement.getAttribute('data-appearance') === 'light' ? 'light' : 'dark'
}

/**
 * Read the current code syntax theme from `:root[data-code-theme]`.
 * Falls back to the default theme for the current `data-appearance` when unset or invalid.
 */
export function readCodeTheme(): CodeThemeId {
  if (typeof document === 'undefined') {
    return defaultCodeThemeForAppearance('dark')
  }
  const value = document.documentElement.getAttribute('data-code-theme')
  if (isValidCodeThemeId(value)) {
    return value
  }
  return defaultCodeThemeForAppearance(readAppAppearance())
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

/**
 * Subscribe to `:root[data-code-theme]` and `:root[data-appearance]` changes via `MutationObserver`.
 * Safe for SSR environments where `document` is unavailable.
 */
export function useCodeTheme(): CodeThemeId {
  const [codeTheme, setCodeTheme] = useState<CodeThemeId>(readCodeTheme)

  useEffect(() => {
    if (typeof document === 'undefined') {
      return
    }
    const update = () => {
      setCodeTheme(readCodeTheme())
    }
    const observer = new MutationObserver(update)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-code-theme', 'data-appearance'],
    })
    update()
    return () => {
      observer.disconnect()
    }
  }, [])

  return codeTheme
}
