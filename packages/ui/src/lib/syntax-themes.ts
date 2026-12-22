import type { CodeThemeId } from '@pi-meme/contracts/settings'
import type { ThemeRegistrationRaw } from 'shiki/core'

export type CodeSurfaceColors = {
  background: string
  foreground: string
  muted: string
  border: string
}

export type SyntaxColorRole = {
  color: string
  italic?: boolean
  bold?: boolean
}

export type SyntaxPalette = {
  appearance: 'dark' | 'light'
  foreground: string
  keyword: SyntaxColorRole
  type: SyntaxColorRole
  function: SyntaxColorRole
  constant: SyntaxColorRole
  string: SyntaxColorRole
  number: SyntaxColorRole
  boolean: SyntaxColorRole
  comment: SyntaxColorRole
  parameter: SyntaxColorRole
  operator: SyntaxColorRole
  punctuation: SyntaxColorRole
  property: SyntaxColorRole
  builtin: SyntaxColorRole
  namespace: SyntaxColorRole
  tag: SyntaxColorRole
  attribute: SyntaxColorRole
  regex: SyntaxColorRole
  link: SyntaxColorRole
  indentGuide: string
  indentGuideActive: string
}

const codeThemeAppearances: Record<CodeThemeId, 'dark' | 'light'> = {
  'catppuccin-mocha': 'dark',
  'everforest-dark': 'dark',
  'one-dark-pro': 'dark',
  'tokyo-night': 'dark',
  dracula: 'dark',
  'github-dark-default': 'dark',
  'catppuccin-latte': 'light',
  'everforest-light': 'light',
  'one-light': 'light',
  'github-light-default': 'light',
}

/** 判断未知值是否为受支持的 `CodeThemeId`。 */
export function isValidCodeThemeId(id: unknown): id is CodeThemeId {
  return typeof id === 'string' && Object.hasOwn(codeThemeAppearances, id)
}

/** 根据明暗外观返回默认代码语法主题 ID。 */
export function defaultCodeThemeForAppearance(appearance: 'dark' | 'light'): CodeThemeId {
  return appearance === 'light' ? 'catppuccin-latte' : 'catppuccin-mocha'
}

/** 获取代码语法主题所属的明暗外观。 */
export function getCodeThemeAppearance(id: CodeThemeId): 'dark' | 'light' {
  return codeThemeAppearances[id]
}

const rawThemeLoaders: Record<CodeThemeId, () => Promise<{ default: ThemeRegistrationRaw }>> = {
  'catppuccin-mocha': () => import('shiki/themes/catppuccin-mocha.mjs'),
  'everforest-dark': () => import('shiki/themes/everforest-dark.mjs'),
  'one-dark-pro': () => import('shiki/themes/one-dark-pro.mjs'),
  'tokyo-night': () => import('shiki/themes/tokyo-night.mjs'),
  dracula: () => import('shiki/themes/dracula.mjs'),
  'github-dark-default': () => import('shiki/themes/github-dark-default.mjs'),
  'catppuccin-latte': () => import('shiki/themes/catppuccin-latte.mjs'),
  'everforest-light': () => import('shiki/themes/everforest-light.mjs'),
  'one-light': () => import('shiki/themes/one-light.mjs'),
  'github-light-default': () => import('shiki/themes/github-light-default.mjs'),
}

const syntaxPalettes: Record<CodeThemeId, SyntaxPalette> = {
  'catppuccin-mocha': {
    appearance: 'dark',
    foreground: '#cdd6f4',
    keyword: { color: '#cba6f7' },
    type: { color: '#f9e2af', italic: true },
    function: { color: '#89b4fa', italic: true },
    constant: { color: '#fab387' },
    string: { color: '#a6e3a1' },
    number: { color: '#fab387' },
    boolean: { color: '#f38ba8' },
    comment: { color: '#9399b2', italic: true },
    parameter: { color: '#eba0ac', italic: true },
    operator: { color: '#94e2d5' },
    punctuation: { color: '#9399b2' },
    property: { color: '#89b4fa' },
    builtin: { color: '#f38ba8' },
    namespace: { color: '#f9e2af', italic: true },
    tag: { color: '#89b4fa' },
    attribute: { color: '#f9e2af' },
    regex: { color: '#f5c2e7' },
    link: { color: '#89b4fa' },
    indentGuide: 'color-mix(in srgb, #cdd6f4 10%, transparent)',
    indentGuideActive: 'color-mix(in srgb, #cba6f7 28%, transparent)',
  },
  'everforest-dark': {
    appearance: 'dark',
    foreground: '#d3c6aa',
    keyword: { color: '#e67e80' },
    type: { color: '#7fbbb3', italic: true },
    function: { color: '#a7c080', italic: true },
    constant: { color: '#d699b6' },
    string: { color: '#dbbc7f' },
    number: { color: '#d699b6' },
    boolean: { color: '#d699b6' },
    comment: { color: '#859289', italic: true },
    parameter: { color: '#d3c6aa', italic: true },
    operator: { color: '#e69875' },
    punctuation: { color: '#9da9a0' },
    property: { color: '#7fbbb3' },
    builtin: { color: '#e69875' },
    namespace: { color: '#83c092', italic: true },
    tag: { color: '#e69875' },
    attribute: { color: '#dbbc7f' },
    regex: { color: '#a7c080' },
    link: { color: '#7fbbb3' },
    indentGuide: 'color-mix(in srgb, #d3c6aa 10%, transparent)',
    indentGuideActive: 'color-mix(in srgb, #a7c080 28%, transparent)',
  },
  'one-dark-pro': {
    appearance: 'dark',
    foreground: '#abb2bf',
    keyword: { color: '#c678dd' },
    type: { color: '#e5c07b', italic: true },
    function: { color: '#61afef', italic: true },
    constant: { color: '#d19a66' },
    string: { color: '#98c379' },
    number: { color: '#d19a66' },
    boolean: { color: '#d19a66' },
    comment: { color: '#7f848e', italic: true },
    parameter: { color: '#e06c75', italic: true },
    operator: { color: '#56b6c2' },
    punctuation: { color: '#8b93a1' },
    property: { color: '#e06c75' },
    builtin: { color: '#56b6c2' },
    namespace: { color: '#e5c07b', italic: true },
    tag: { color: '#e06c75' },
    attribute: { color: '#d19a66' },
    regex: { color: '#56b6c2' },
    link: { color: '#61afef' },
    indentGuide: 'color-mix(in srgb, #abb2bf 10%, transparent)',
    indentGuideActive: 'color-mix(in srgb, #61afef 28%, transparent)',
  },
  'tokyo-night': {
    appearance: 'dark',
    foreground: '#c0caf5',
    keyword: { color: '#bb9af7' },
    type: { color: '#2ac3de', italic: true },
    function: { color: '#7aa2f7', italic: true },
    constant: { color: '#ff9e64' },
    string: { color: '#9ece6a' },
    number: { color: '#ff9e64' },
    boolean: { color: '#ff9e64' },
    comment: { color: '#737aa2', italic: true },
    parameter: { color: '#e0af68', italic: true },
    operator: { color: '#89ddff' },
    punctuation: { color: '#89ddff' },
    property: { color: '#73daca' },
    builtin: { color: '#2ac3de' },
    namespace: { color: '#0db9d7', italic: true },
    tag: { color: '#f7768e' },
    attribute: { color: '#bb9af7' },
    regex: { color: '#b4f9f8' },
    link: { color: '#73daca' },
    indentGuide: 'color-mix(in srgb, #c0caf5 10%, transparent)',
    indentGuideActive: 'color-mix(in srgb, #7aa2f7 28%, transparent)',
  },
  dracula: {
    appearance: 'dark',
    foreground: '#f8f8f2',
    keyword: { color: '#ff79c6' },
    type: { color: '#8be9fd', italic: true },
    function: { color: '#50fa7b', italic: true },
    constant: { color: '#bd93f9' },
    string: { color: '#f1fa8c' },
    number: { color: '#bd93f9' },
    boolean: { color: '#bd93f9' },
    comment: { color: '#8091c2', italic: true },
    parameter: { color: '#ffb86c', italic: true },
    operator: { color: '#ff79c6' },
    punctuation: { color: '#b0b8c9' },
    property: { color: '#8be9fd' },
    builtin: { color: '#8be9fd' },
    namespace: { color: '#8be9fd', italic: true },
    tag: { color: '#ff79c6' },
    attribute: { color: '#50fa7b', italic: true },
    regex: { color: '#ff5555' },
    link: { color: '#8be9fd' },
    indentGuide: 'color-mix(in srgb, #f8f8f2 10%, transparent)',
    indentGuideActive: 'color-mix(in srgb, #bd93f9 28%, transparent)',
  },
  'github-dark-default': {
    appearance: 'dark',
    foreground: '#e6edf3',
    keyword: { color: '#ff7b72' },
    type: { color: '#ffa657' },
    function: { color: '#d2a8ff' },
    constant: { color: '#79c0ff' },
    string: { color: '#a5d6ff' },
    number: { color: '#79c0ff' },
    boolean: { color: '#79c0ff' },
    comment: { color: '#8b949e', italic: true },
    parameter: { color: '#e6edf3' },
    operator: { color: '#ff7b72' },
    punctuation: { color: '#9ea7b3' },
    property: { color: '#79c0ff' },
    builtin: { color: '#ffa657' },
    namespace: { color: '#ffa657' },
    tag: { color: '#7ee787' },
    attribute: { color: '#79c0ff' },
    regex: { color: '#a5d6ff' },
    link: { color: '#58a6ff' },
    indentGuide: 'color-mix(in srgb, #e6edf3 10%, transparent)',
    indentGuideActive: 'color-mix(in srgb, #58a6ff 28%, transparent)',
  },
  // 浅色 4 套：全部在 #faf9f5 / #eff1f5 / #e6e9ef 三种浅底色上实测 WCAG AA ≥ 4.7:1
  'catppuccin-latte': {
    appearance: 'light',
    foreground: '#3c3f56',
    keyword: { color: '#7c2ae8' },
    type: { color: '#8f5400', italic: true },
    function: { color: '#1455d9', italic: true },
    constant: { color: '#b34100' },
    string: { color: '#23701d' },
    number: { color: '#b34100' },
    boolean: { color: '#b5163a' },
    comment: { color: '#5d6278', italic: true },
    parameter: { color: '#be2d45', italic: true },
    operator: { color: '#0d6e75' },
    punctuation: { color: '#5f6478' },
    property: { color: '#1455d9' },
    builtin: { color: '#b5163a' },
    namespace: { color: '#8f5400', italic: true },
    tag: { color: '#1455d9' },
    attribute: { color: '#8f5400' },
    regex: { color: '#9c2380' },
    link: { color: '#1455d9' },
    indentGuide: 'color-mix(in srgb, #3c3f56 10%, transparent)',
    indentGuideActive: 'color-mix(in srgb, #7c2ae8 28%, transparent)',
  },
  'everforest-light': {
    appearance: 'light',
    foreground: '#3e4a52',
    keyword: { color: '#b32828' },
    type: { color: '#13668f', italic: true },
    function: { color: '#4c6500', italic: true },
    constant: { color: '#9c2d7c' },
    string: { color: '#825b00' },
    number: { color: '#9c2d7c' },
    boolean: { color: '#9c2d7c' },
    comment: { color: '#5c665f', italic: true },
    parameter: { color: '#3e4a52', italic: true },
    operator: { color: '#a64400' },
    punctuation: { color: '#5c665f' },
    property: { color: '#13668f' },
    builtin: { color: '#a64400' },
    namespace: { color: '#176e4f', italic: true },
    tag: { color: '#a64400' },
    attribute: { color: '#825b00' },
    regex: { color: '#4c6500' },
    link: { color: '#13668f' },
    indentGuide: 'color-mix(in srgb, #3e4a52 10%, transparent)',
    indentGuideActive: 'color-mix(in srgb, #4c6500 28%, transparent)',
  },
  'one-light': {
    appearance: 'light',
    foreground: '#2c2e36',
    keyword: { color: '#8e1f8c' },
    type: { color: '#875800', italic: true },
    function: { color: '#1e54c7', italic: true },
    constant: { color: '#8a5200' },
    string: { color: '#287027' },
    number: { color: '#8a5200' },
    boolean: { color: '#a80f38' },
    comment: { color: '#5e606b', italic: true },
    parameter: { color: '#b8251e', italic: true },
    operator: { color: '#00698f' },
    punctuation: { color: '#565a66' },
    property: { color: '#b8251e' },
    builtin: { color: '#00698f' },
    namespace: { color: '#875800', italic: true },
    tag: { color: '#b8251e' },
    attribute: { color: '#8a5200' },
    regex: { color: '#00698f' },
    link: { color: '#1e54c7' },
    indentGuide: 'color-mix(in srgb, #2c2e36 10%, transparent)',
    indentGuideActive: 'color-mix(in srgb, #1e54c7 28%, transparent)',
  },
  'github-light-default': {
    appearance: 'light',
    foreground: '#1f2328',
    keyword: { color: '#bd1e2a' },
    type: { color: '#953800' },
    function: { color: '#6c3bc9' },
    constant: { color: '#0550ae' },
    string: { color: '#0a3069' },
    number: { color: '#0550ae' },
    boolean: { color: '#0550ae' },
    comment: { color: '#57606a', italic: true },
    parameter: { color: '#1f2328' },
    operator: { color: '#bd1e2a' },
    punctuation: { color: '#57606a' },
    property: { color: '#0550ae' },
    builtin: { color: '#953800' },
    namespace: { color: '#953800' },
    tag: { color: '#116329' },
    attribute: { color: '#0550ae' },
    regex: { color: '#0a3069' },
    link: { color: '#0550ae' },
    indentGuide: 'color-mix(in srgb, #1f2328 10%, transparent)',
    indentGuideActive: 'color-mix(in srgb, #0550ae 26%, transparent)',
  },
}

/**
 * 浅色主题 WCAG AA 对比度校准表（在 `#faf9f5` / `#eff1f5` / `#e6e9ef` 三种浅底色上均 ≥ 4.7:1）。
 * 保持与原生主题相同的色相结构，仅压暗过浅颜色。
 */
const lightColorMaps: Partial<Record<CodeThemeId, Record<string, string>>> = {
  'catppuccin-latte': {
    '#4c4f69': '#3c3f56',
    '#5c5f77': '#474a60',
    '#6c6f85': '#565a70',
    '#7c7f93': '#5d6278',
    '#8c8fa1': '#5f6478',
    '#9ca0b0': '#5f6478',
    '#8839ef': '#7c2ae8',
    '#df8e1d': '#8f5400',
    '#1e66f5': '#1455d9',
    '#fe640b': '#b34100',
    '#e64553': '#be2d45',
    '#40a02b': '#23701d',
    '#179299': '#0d6e75',
    '#d20f39': '#b5163a',
    '#04a5e5': '#006894',
    '#209fb5': '#0b6b7d',
    '#ea76cb': '#9c2380',
    '#dd7878': '#a13838',
    '#dc8a78': '#9e4736',
    '#7287fd': '#364ed9',
  },
  'everforest-light': {
    '#f85552': '#b32828',
    '#f57d26': '#a64400',
    '#dfa000': '#825b00',
    '#8da101': '#4c6500',
    '#35a77c': '#176e4f',
    '#3a94c5': '#13668f',
    '#df69ba': '#9c2d7c',
    '#5c6a72': '#3e4a52',
    '#708089': '#4e5b63',
    '#829181': '#546154',
    '#939f91': '#5c665f',
    '#a6b0a0': '#5c665f',
  },
  'one-light': {
    '#a0a1a7': '#5e606b',
    '#696c77': '#565a66',
    '#383a42': '#2c2e36',
    '#c18401': '#875800',
    '#986801': '#8a5200',
    '#a626a4': '#8e1f8c',
    '#4078f2': '#1e54c7',
    '#0184bc': '#00698f',
    '#e45649': '#b8251e',
    '#ca1243': '#a80f38',
    '#50a14f': '#287027',
  },
  'github-light-default': {
    '#6e7781': '#57606a',
    '#8c959f': '#57606a',
    '#cf222e': '#bd1e2a',
    '#8250df': '#6c3bc9',
  },
}

const calibratedItalicScopes = [
  'comment',
  'punctuation.definition.comment',
  'entity.name.type',
  'entity.name.class',
  'entity.name.interface',
  'entity.name.namespace',
  'entity.name.function',
  'variable.parameter',
]

function calibrateLightTheme(id: CodeThemeId, base: ThemeRegistrationRaw): ThemeRegistrationRaw {
  const map = lightColorMaps[id]
  if (!map) return { ...base, name: id, type: 'light' }
  const remapHex = (hex: string | undefined): string | undefined => {
    if (!hex) return undefined
    const lower = hex.toLowerCase()
    // 兼容带透明度的 #rrggbbaa
    if (lower.length === 9 && Object.hasOwn(map, lower.slice(0, 7))) {
      return `${map[lower.slice(0, 7)]!}${lower.slice(7)}`
    }
    return Object.hasOwn(map, lower) ? map[lower]! : hex
  }
  const tokenColors = (base.tokenColors ?? []).map((rule) => {
    const fg = remapHex(rule.settings?.foreground)
    const scopes = Array.isArray(rule.scope) ? rule.scope : rule.scope ? [rule.scope] : []
    const wantsItalic =
      id !== 'github-light-default' &&
      !rule.settings?.fontStyle &&
      scopes.some((scope) => calibratedItalicScopes.includes(scope))
    return {
      ...rule,
      settings: {
        ...rule.settings,
        ...(fg ? { foreground: fg } : {}),
        ...(wantsItalic ? { fontStyle: 'italic' } : {}),
      },
    }
  })

  // 确保浅色主题的评论斜体与关键角色有显式兜底规则
  const palette = syntaxPalettes[id]
  const extraRules =
    id === 'catppuccin-latte'
      ? [
          {
            scope: ['comment', 'punctuation.definition.comment', 'string.comment'],
            settings: { foreground: palette.comment.color, fontStyle: 'italic' },
          },
          {
            scope: ['entity.name.type', 'entity.name.namespace', 'support.type'],
            settings: { foreground: palette.type.color, fontStyle: 'italic' },
          },
          {
            scope: ['entity.name.function', 'support.function'],
            settings: { foreground: palette.function.color, fontStyle: 'italic' },
          },
          {
            scope: ['variable.parameter'],
            settings: { foreground: palette.parameter.color, fontStyle: 'italic' },
          },
          {
            scope: ['constant.language'],
            settings: { foreground: palette.boolean.color },
          },
        ]
      : id === 'everforest-light'
        ? [
            {
              scope: ['comment', 'punctuation.definition.comment'],
              settings: { foreground: palette.comment.color, fontStyle: 'italic' },
            },
            {
              scope: ['entity.name.type', 'support.type'],
              settings: { foreground: palette.type.color, fontStyle: 'italic' },
            },
            {
              scope: ['entity.name.function', 'support.function'],
              settings: { foreground: palette.function.color, fontStyle: 'italic' },
            },
            {
              scope: ['variable.parameter'],
              settings: { foreground: palette.parameter.color, fontStyle: 'italic' },
            },
          ]
        : []

  return {
    ...base,
    name: id,
    type: 'light',
    ...(base.fg ? { fg: remapHex(base.fg) } : {}),
    colors: {
      ...base.colors,
      'editor.foreground': palette.foreground,
    },
    tokenColors: [...tokenColors, ...extraRules],
  }
}

const themeCache = new Map<CodeThemeId, ThemeRegistrationRaw>()

/** 按需懒加载 Shiki 主题注册对象；浅色主题自动应用 WCAG AA 校准。 */
export async function loadShikiTheme(id: CodeThemeId): Promise<ThemeRegistrationRaw> {
  const cached = themeCache.get(id)
  if (cached) return cached
  const mod = await rawThemeLoaders[id]()
  const raw = mod.default
  const theme = getCodeThemeAppearance(id) === 'light' ? calibrateLightTheme(id, raw) : { ...raw, name: id }
  themeCache.set(id, theme)
  return theme
}

/** 获取指定代码主题的语义色板（供 CM6 Lezer 0ms 兜底层及 CSS 变量共用）。 */
export function getSyntaxPalette(id: CodeThemeId): SyntaxPalette {
  return syntaxPalettes[id]
}

const codeSurfaceColors: Record<CodeThemeId, CodeSurfaceColors> = {
  'catppuccin-mocha': {
    background: '#1e1e2e',
    foreground: '#cdd6f4',
    muted: '#9399b2',
    border: '#313244',
  },
  'everforest-dark': {
    background: '#2d353b',
    foreground: '#d3c6aa',
    muted: '#859289',
    border: '#475258',
  },
  'one-dark-pro': {
    background: '#282c34',
    foreground: '#abb2bf',
    muted: '#7f848e',
    border: '#3e4451',
  },
  'tokyo-night': {
    background: '#1a1b26',
    foreground: '#c0caf5',
    muted: '#737aa2',
    border: '#292e42',
  },
  dracula: {
    background: '#282a36',
    foreground: '#f8f8f2',
    muted: '#8091c2',
    border: '#44475a',
  },
  'github-dark-default': {
    background: '#0d1117',
    foreground: '#e6edf3',
    muted: '#8b949e',
    border: '#30363d',
  },
  'catppuccin-latte': {
    background: '#eff1f5',
    foreground: '#3c3f56',
    muted: '#5d6278',
    border: '#ccd0da',
  },
  'everforest-light': {
    background: '#fdf6e3',
    foreground: '#3e4a52',
    muted: '#5c665f',
    border: '#e0dcc7',
  },
  'one-light': {
    background: '#fafafa',
    foreground: '#2c2e36',
    muted: '#5e606b',
    border: '#e5e5e6',
  },
  'github-light-default': {
    background: '#ffffff',
    foreground: '#1f2328',
    muted: '#57606a',
    border: '#d0d7de',
  },
}

/** 获取指定代码语法主题的高可读表面色（用于跨明暗混搭时提供独立底色与前景）。 */
export function getCodeSurfaceColors(id: CodeThemeId): CodeSurfaceColors {
  return codeSurfaceColors[id]
}

/** 判断代码语法主题与当前界面明暗模式是否为跨明暗混搭。 */
export function isCrossAppearanceCodeTheme(id: CodeThemeId, appearance: 'dark' | 'light'): boolean {
  return getCodeThemeAppearance(id) !== appearance
}

/**
 * 跨明暗混搭时返回代码容器局部表面底色与 CSS 变量覆盖；
 * 同明暗返回 `undefined`，保持原有透明底色与壁纸兼容。
 */
export function getCrossAppearanceSurfaceVars(
  id: CodeThemeId,
  appearance: 'dark' | 'light',
): Record<string, string> | undefined {
  if (!isCrossAppearanceCodeTheme(id, appearance)) return undefined
  const s = codeSurfaceColors[id]
  return {
    backgroundColor: s.background,
    color: s.foreground,
    colorScheme: getCodeThemeAppearance(id),
    '--background': s.background,
    '--card': s.background,
    '--foreground': s.foreground,
    '--muted-foreground': s.muted,
    '--border': s.border,
  }
}

/** 将语义色板导出为 `--syntax-*` CSS 自定义属性映射。 */
export function syntaxPaletteToCssVars(id: CodeThemeId): Record<string, string> {
  const palette = syntaxPalettes[id]
  return {
    '--syntax-foreground': palette.foreground,
    '--syntax-keyword': palette.keyword.color,
    '--syntax-type': palette.type.color,
    '--syntax-function': palette.function.color,
    '--syntax-constant': palette.constant.color,
    '--syntax-string': palette.string.color,
    '--syntax-number': palette.number.color,
    '--syntax-boolean': palette.boolean.color,
    '--syntax-comment': palette.comment.color,
    '--syntax-parameter': palette.parameter.color,
    '--syntax-operator': palette.operator.color,
    '--syntax-punctuation': palette.punctuation.color,
    '--syntax-property': palette.property.color,
    '--syntax-builtin': palette.builtin.color,
    '--syntax-namespace': palette.namespace.color,
    '--syntax-tag': palette.tag.color,
    '--syntax-attribute': palette.attribute.color,
    '--syntax-regex': palette.regex.color,
    '--syntax-link': palette.link.color,
    '--syntax-indent-guide': palette.indentGuide,
    '--syntax-indent-guide-active': palette.indentGuideActive,
  }
}
