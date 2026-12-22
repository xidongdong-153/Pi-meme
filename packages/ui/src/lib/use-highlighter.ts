import { useEffect, useMemo, useState } from 'react'
import { type HighlighterCore, createHighlighterCore } from 'shiki/core'
import { createOnigurumaEngine } from 'shiki/engine/oniguruma'
import type { CodeThemeId } from '@pi-meme/contracts/settings'
import { detectLanguageFromPath, normalizeLanguage } from './code-language'
import { shikiLanguageLoaders } from './shiki-langs'
import { isValidCodeThemeId, loadShikiTheme } from './syntax-themes'
import { readCodeTheme, useCodeTheme } from './use-app-appearance'

export { detectLanguageFromPath, normalizeLanguage }

let instance: HighlighterCore | null = null
let pending: Promise<HighlighterCore> | null = null
const pendingLanguages = new Map<string, Promise<boolean>>()
const failedLanguages = new Set<string>()
const pendingThemes = new Map<CodeThemeId, Promise<boolean>>()
const failedThemes = new Set<CodeThemeId>()

/**
 * 获取主线程共享 Shiki HighlighterCore 单例。
 * 所有语言均按需懒加载（不再预载 22 门语言）。
 * 初始仅加载当前激活的代码主题以及向后兼容的 github-{dark,light}-default（供尚未迁移的 Diff 视图使用）。
 */
export async function getHighlighter(): Promise<HighlighterCore> {
  if (instance) return instance
  if (!pending) {
    const initialTheme = readCodeTheme()
    const initialThemeIds = [...new Set<CodeThemeId>([initialTheme, 'github-dark-default', 'github-light-default'])]
    pending = Promise.all(initialThemeIds.map((id) => loadShikiTheme(id)))
      .then((themes) =>
        createHighlighterCore({
          engine: createOnigurumaEngine(import('shiki/wasm')),
          themes,
          langs: [],
        }),
      )
      .then((h) => {
        instance = h
        return h
      })
      .catch((cause: unknown) => {
        pending = null
        throw cause
      })
  }
  return pending
}

export function normalizeCodeLanguage(language: string): string {
  return normalizeLanguage(language)
}

export function resolveCodeLanguageFromPath(path?: string, firstLine?: string): string {
  return path ? detectLanguageFromPath(path, firstLine) : 'text'
}

export function isHighlighterLanguageLoaded(highlighter: HighlighterCore | null, language: string): boolean {
  if (!highlighter) return false
  const normalized = normalizeLanguage(language)
  if (!normalized || normalized === 'text') return false
  return highlighter.getLoadedLanguages().includes(normalized)
}

export function isHighlighterThemeLoaded(highlighter: HighlighterCore | null, themeId: CodeThemeId): boolean {
  if (!highlighter || !isValidCodeThemeId(themeId)) return false
  return highlighter.getLoadedThemes().includes(themeId)
}

export async function ensureHighlighterLanguage(language: string): Promise<boolean> {
  const normalized = normalizeLanguage(language)
  if (!normalized || normalized === 'text') return false
  const highlighter = await getHighlighter()
  if (highlighter.getLoadedLanguages().includes(normalized)) return true
  if (failedLanguages.has(normalized) || !Object.hasOwn(shikiLanguageLoaders, normalized)) return false

  let loading = pendingLanguages.get(normalized)
  if (!loading) {
    const loader = shikiLanguageLoaders[normalized]!
    loading = highlighter
      .loadLanguage(loader())
      .then(() => true)
      .catch(() => {
        failedLanguages.add(normalized)
        return false
      })
      .finally(() => {
        pendingLanguages.delete(normalized)
      })
    pendingLanguages.set(normalized, loading)
  }
  return loading
}

export const ensureLanguageLoaded = ensureHighlighterLanguage

export async function ensureHighlighterTheme(themeId: CodeThemeId): Promise<boolean> {
  if (!isValidCodeThemeId(themeId)) return false
  const highlighter = await getHighlighter()
  if (highlighter.getLoadedThemes().includes(themeId)) return true
  if (failedThemes.has(themeId)) return false

  let loading = pendingThemes.get(themeId)
  if (!loading) {
    loading = loadShikiTheme(themeId)
      .then((theme) => highlighter.loadTheme(theme))
      .then(() => true)
      .catch(() => {
        failedThemes.add(themeId)
        return false
      })
      .finally(() => {
        pendingThemes.delete(themeId)
      })
    pendingThemes.set(themeId, loading)
  }
  return loading
}

export const ensureThemeLoaded = ensureHighlighterTheme

export function useHighlighter(language?: string, themeId?: CodeThemeId): HighlighterCore | null {
  const [highlighter, setHighlighter] = useState<HighlighterCore | null>(instance)
  const [, setRevision] = useState(0)
  const normalizedLanguage = language ? normalizeLanguage(language) : ''

  useEffect(() => {
    if (instance) {
      setHighlighter(instance)
      return
    }
    let current = true
    void getHighlighter()
      .then((value) => {
        if (current) setHighlighter(value)
      })
      .catch(() => {
        // 加载失败时继续显示代码原文。
      })
    return () => {
      current = false
    }
  }, [])

  useEffect(() => {
    if (!highlighter || !normalizedLanguage || normalizedLanguage === 'text') return
    if (highlighter.getLoadedLanguages().includes(normalizedLanguage)) return
    if (failedLanguages.has(normalizedLanguage) || !Object.hasOwn(shikiLanguageLoaders, normalizedLanguage)) return

    let current = true
    void ensureHighlighterLanguage(normalizedLanguage).then((loaded) => {
      if (current && loaded) setRevision((value) => value + 1)
    })
    return () => {
      current = false
    }
  }, [highlighter, normalizedLanguage])

  useEffect(() => {
    if (!highlighter || !themeId || !isValidCodeThemeId(themeId)) return
    if (highlighter.getLoadedThemes().includes(themeId)) return
    if (failedThemes.has(themeId)) return

    let current = true
    void ensureHighlighterTheme(themeId).then((loaded) => {
      if (current && loaded) setRevision((value) => value + 1)
    })
    return () => {
      current = false
    }
  }, [highlighter, themeId])

  return highlighter
}

export const useShikiHighlighter = useHighlighter

/** 按当前激活代码主题与按需懒加载语言，将代码文本转为 Shiki HTML。 */
export function useHighlightedCode(code: string, language = 'text', explicitThemeId?: CodeThemeId): string {
  const activeCodeTheme = useCodeTheme()
  const themeId = explicitThemeId ?? activeCodeTheme
  const normalizedLanguage = normalizeLanguage(language)
  const highlighter = useHighlighter(normalizedLanguage, themeId)
  const languageLoaded = isHighlighterLanguageLoaded(highlighter, normalizedLanguage)
  const themeLoaded = isHighlighterThemeLoaded(highlighter, themeId)

  return useMemo(() => {
    if (!highlighter || !languageLoaded || !themeLoaded || !code) return ''
    try {
      return highlighter.codeToHtml(code, {
        lang: normalizedLanguage,
        theme: themeId,
      })
    } catch {
      return ''
    }
  }, [highlighter, languageLoaded, themeLoaded, code, normalizedLanguage, themeId])
}
