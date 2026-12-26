import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { storageLayoutRelativePaths } from '@pi-meme/contracts/storage-paths'

export type LaunchWindowColors = {
  appearance: 'dark' | 'light'
  background: string
  surface: string
  text: string
  muted: string
}

const HEX_COLOR = /^#[\da-f]{6}$/i
const MAX_THEME_FILE_BYTES = 256 * 1024

const BUILTIN_THEMES: Record<string, LaunchWindowColors> = {
  dark: {
    appearance: 'dark',
    background: '#08080a',
    surface: '#15151b',
    text: '#d4d7dc',
    muted: '#858b94',
  },
  light: {
    appearance: 'light',
    background: '#faf9f5',
    surface: '#f2f0e9',
    text: '#1d201e',
    muted: '#535a55',
  },
  'catppuccin-latte': {
    appearance: 'light',
    background: '#e6e9ef',
    surface: '#eff1f5',
    text: '#4c4f69',
    muted: '#5c5f77',
  },
  'catppuccin-mocha': {
    appearance: 'dark',
    background: '#181825',
    surface: '#1e1e2e',
    text: '#cdd6f4',
    muted: '#a6adc8',
  },
  'everforest-light': {
    appearance: 'light',
    background: '#fdf6e3',
    surface: '#f4f0d9',
    text: '#5c6a72',
    muted: '#939f91',
  },
  'everforest-dark': {
    appearance: 'dark',
    background: '#232a2e',
    surface: '#2d353b',
    text: '#d3c6aa',
    muted: '#859289',
  },
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR.test(value)
}

function readCustomTheme(dataRoot: string, themeId: string, appearance: 'dark' | 'light'): LaunchWindowColors | null {
  try {
    const directory = path.join(dataRoot, storageLayoutRelativePaths.themesDirectory)
    const entries = readdirSync(directory)
    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue
      const file = path.join(directory, entry)
      const info = statSync(file)
      if (!info.isFile() || info.size > MAX_THEME_FILE_BYTES) continue
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (!isRecord(parsed) || parsed.id !== themeId || parsed.appearance !== appearance) continue
      const colors = isRecord(parsed.colors) ? parsed.colors : null
      if (!colors) continue
      const fallback = BUILTIN_THEMES[appearance]
      return {
        appearance,
        background: isHexColor(colors.background) ? colors.background : fallback.background,
        surface: isHexColor(colors.surface) ? colors.surface : fallback.surface,
        text: isHexColor(colors.text) ? colors.text : fallback.text,
        muted: isHexColor(colors.muted) ? colors.muted : fallback.muted,
      }
    }
  } catch {
    /* 主题目录缺失或损坏时回退内置默认配色。 */
  }
  return null
}

/** 建窗前同步预读用户主题底色，避免窗口首帧与目标主题跳色。 */
export function readLaunchWindowColors(dataRoot: string, systemDark: boolean): LaunchWindowColors {
  const defaultAppearance: 'dark' | 'light' = systemDark ? 'dark' : 'light'
  const fallback = BUILTIN_THEMES[defaultAppearance]
  try {
    const configFile = path.join(dataRoot, storageLayoutRelativePaths.appConfigFile)
    const info = statSync(configFile)
    if (!info.isFile() || info.size > 1024 * 1024) return fallback
    const parsed: unknown = JSON.parse(readFileSync(configFile, 'utf8'))
    if (!isRecord(parsed)) return fallback

    const appearanceConfig = isRecord(parsed.appearance) ? parsed.appearance : null
    if (appearanceConfig) {
      const mode =
        appearanceConfig.mode === 'light' || appearanceConfig.mode === 'dark' || appearanceConfig.mode === 'system'
          ? appearanceConfig.mode
          : 'system'
      const resolved: 'dark' | 'light' = mode === 'system' ? defaultAppearance : mode
      const themeIdKey = resolved === 'light' ? 'lightThemeId' : 'darkThemeId'
      const themeId = typeof appearanceConfig[themeIdKey] === 'string' ? appearanceConfig[themeIdKey] : resolved
      const builtin = BUILTIN_THEMES[themeId]
      const base =
        (builtin && builtin.appearance === resolved ? builtin : null) ??
        readCustomTheme(dataRoot, themeId, resolved) ??
        BUILTIN_THEMES[resolved]
      const overrides = appearanceConfig.separate === true ? appearanceConfig[resolved] : appearanceConfig.shared
      const overrideColors = isRecord(overrides) && isRecord(overrides.colors) ? overrides.colors : null
      return {
        ...base,
        background: isHexColor(overrideColors?.background) ? overrideColors.background : base.background,
        text: isHexColor(overrideColors?.text) ? overrideColors.text : base.text,
      }
    }

    if (typeof parsed.themeId === 'string') {
      const builtin = BUILTIN_THEMES[parsed.themeId]
      if (builtin) return builtin
      return (
        readCustomTheme(dataRoot, parsed.themeId, defaultAppearance) ??
        readCustomTheme(dataRoot, parsed.themeId, defaultAppearance === 'dark' ? 'light' : 'dark') ??
        fallback
      )
    }
    return fallback
  } catch {
    return fallback
  }
}
