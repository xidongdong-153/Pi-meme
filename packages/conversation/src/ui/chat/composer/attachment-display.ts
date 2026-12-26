export type FileBadgeCategory =
  'sheet' | 'doc' | 'pdf' | 'slide' | 'archive' | 'image' | 'audio' | 'video' | 'code' | 'data' | 'text' | 'generic'

export type AttachmentFileDisplay = {
  badge: string
  category: FileBadgeCategory
  label: string
}

const extensionCategoryGroups: ReadonlyArray<[FileBadgeCategory, readonly string[]]> = [
  ['sheet', ['xlsx', 'xls', 'xlsm', 'xlsb', 'csv', 'tsv', 'ods', 'numbers']],
  ['doc', ['doc', 'docx', 'odt', 'rtf', 'pages', 'wps']],
  ['pdf', ['pdf']],
  ['slide', ['ppt', 'pptx', 'odp', 'key']],
  ['archive', ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'tgz', 'zst', 'dmg', 'iso']],
  ['image', ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'bmp', 'ico', 'tif', 'tiff', 'heic', 'heif']],
  ['audio', ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'wma', 'opus']],
  ['video', ['mp4', 'mov', 'mkv', 'avi', 'webm', 'wmv', 'flv', 'm4v']],
  [
    'code',
    [
      'ts',
      'tsx',
      'mts',
      'cts',
      'js',
      'jsx',
      'mjs',
      'cjs',
      'py',
      'go',
      'rs',
      'java',
      'kt',
      'kts',
      'swift',
      'scala',
      'c',
      'cc',
      'cpp',
      'cxx',
      'h',
      'hpp',
      'cs',
      'rb',
      'php',
      'lua',
      'zig',
      'sh',
      'bash',
      'zsh',
      'fish',
      'ps1',
      'bat',
      'sql',
      'html',
      'htm',
      'css',
      'scss',
      'sass',
      'less',
      'vue',
      'svelte',
      'astro',
      'proto',
      'graphql',
      'gql',
      'diff',
      'patch',
      'wasm',
      'r',
      'dart',
      'ex',
      'exs',
      'elm',
      'clj',
      'hs',
      'pl',
    ],
  ],
  ['data', ['json', 'jsonl', 'jsonc', 'yaml', 'yml', 'toml', 'xml', 'ini', 'cfg', 'conf', 'env', 'lock', 'plist']],
  ['text', ['txt', 'md', 'mdx', 'log', 'rst', 'tex', 'epub', 'mobi']],
]

const extensionCategories = new Map<string, FileBadgeCategory>(
  extensionCategoryGroups.flatMap(([category, extensions]) => extensions.map((ext) => [ext, category] as const)),
)

const longExtensionAliases: Readonly<Record<string, { badge: string; category: FileBadgeCategory }>> = {
  markdown: { badge: 'MD', category: 'text' },
  typescript: { badge: 'TS', category: 'code' },
  javascript: { badge: 'JS', category: 'code' },
  python: { badge: 'PY', category: 'code' },
  plaintext: { badge: 'TXT', category: 'text' },
}

const imageMimeBadges: Readonly<Record<string, string>> = {
  'image/png': 'PNG',
  'image/jpeg': 'JPG',
  'image/webp': 'WEBP',
  'image/gif': 'GIF',
  'image/svg+xml': 'SVG',
  'image/avif': 'AVIF',
  'image/bmp': 'BMP',
  'image/x-icon': 'ICO',
  'image/vnd.microsoft.icon': 'ICO',
  'image/tiff': 'TIFF',
  'image/heic': 'HEIC',
  'image/heif': 'HEIF',
}

const compactExtensionPattern = /^[a-z0-9]{1,5}$/i
const asciiLetterPattern = /[a-z]/i

function mimeFallback(mimeType?: string): { badge: string; category: FileBadgeCategory } {
  const normalized = mimeType?.split(';', 1)[0].trim().toLowerCase()
  if (normalized) {
    const imageBadge = imageMimeBadges[normalized]
    if (imageBadge) return { badge: imageBadge, category: 'image' }
    if (normalized.startsWith('image/')) return { badge: 'IMG', category: 'image' }
  }
  return { badge: 'FILE', category: 'generic' }
}

/**
 * 解析文件附件的徽章文案、语义配色分类与卡片展示名。
 * 仅当徽章精确展示该扩展名（1~5 位 ASCII 字母/数字后缀且至少含一个字母）、
 * 非点文件且去后缀后主名非空时省略后缀；其余情况保留完整文件名避免丢失信息。
 */
export function resolveAttachmentFileDisplay(filename: string, mimeType?: string): AttachmentFileDisplay {
  const lastDot = filename.lastIndexOf('.')
  if (lastDot <= 0 || lastDot === filename.length - 1) {
    const fallback = mimeFallback(mimeType)
    return { ...fallback, label: filename }
  }

  const base = filename.slice(0, lastDot)
  const rawExt = filename.slice(lastDot + 1)
  const ext = rawExt.toLowerCase()

  if (compactExtensionPattern.test(rawExt) && asciiLetterPattern.test(rawExt)) {
    const canStrip = !filename.startsWith('.') && base.trim().length > 0
    return {
      badge: ext.toUpperCase(),
      category: extensionCategories.get(ext) ?? 'generic',
      label: canStrip ? base : filename,
    }
  }

  const alias = longExtensionAliases[ext]
  if (alias) {
    return { ...alias, label: filename }
  }

  const fallback = mimeFallback(mimeType)
  return { ...fallback, label: filename }
}
