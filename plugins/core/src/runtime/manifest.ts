import { lstat, readdir, readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
import type { PluginManifest } from '../sdk/plugin'

export const maxThemeFileBytes = 2 * 1024 * 1024
export const maxSkillFileBytes = 2 * 1024 * 1024
export const maxAssetFileBytes = 16 * 1024 * 1024

const validPackageName = /^(?:@[a-z0-9-]+\/)?[a-z0-9][a-z0-9._-]*$/
const validSemver = /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/
const validEntryExtension = /\.(?:ts|mts|js|mjs|cjs)$/

export function safeRelativePath(value: string): boolean {
  return (
    Boolean(value) &&
    !value.startsWith('/') &&
    !value.includes('\\') &&
    !value.includes('\0') &&
    value.split('/').every((part) => part !== '..' && part !== '.' && part !== '')
  )
}

export function safeResourcePath(value: string): boolean {
  return (
    safeRelativePath(value) &&
    !/[*?#[\]{}:%]/.test(value) &&
    !Array.from(value).some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)
  )
}

function assertUniqueStrings(value: unknown, field: string): asserts value is string[] | undefined {
  if (value === undefined) {
    return
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || !item.trim())) {
    throw new Error(`插件 ${field} 必须是非空字符串数组`)
  }
  if (new Set(value).size !== value.length) {
    throw new Error(`插件 ${field} 不能包含重复项`)
  }
}

/**
 * 解析并校验插件 package.json#piMeme 清单。
 * 支持两种插件形态：Headless 代码插件（声明 entry）与声明式资源插件（themes/skills/assets）。
 */
export function parsePluginManifest(value: unknown): PluginManifest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('插件 package.json 必须是 JSON 对象')
  }
  const raw = value as Record<string, unknown>
  if (typeof raw.name !== 'string' || !validPackageName.test(raw.name)) {
    throw new Error('插件 name 必须是合法的 npm 包名')
  }
  if (typeof raw.version !== 'string' || !validSemver.test(raw.version)) {
    throw new Error('插件 version 必须是语义版本号')
  }
  if (raw.description !== undefined && typeof raw.description !== 'string') {
    throw new Error('插件 description 必须是字符串')
  }

  const piMemeRaw = raw.piMeme
  if (!piMemeRaw || typeof piMemeRaw !== 'object' || Array.isArray(piMemeRaw)) {
    throw new Error('插件 package.json 必须包含 piMeme 字段对象')
  }
  const cfg = piMemeRaw as Record<string, unknown>

  if (cfg.name !== undefined && (typeof cfg.name !== 'string' || !cfg.name.trim())) {
    throw new Error('插件 piMeme.name 必须是非空字符串')
  }
  if (cfg.description !== undefined && typeof cfg.description !== 'string') {
    throw new Error('插件 piMeme.description 必须是字符串')
  }
  if (cfg.strictHeadless !== undefined && typeof cfg.strictHeadless !== 'boolean') {
    throw new Error('插件 piMeme.strictHeadless 必须是布尔值')
  }

  let entry: string | undefined
  if (cfg.entry !== undefined) {
    if (typeof cfg.entry !== 'string' || !safeResourcePath(cfg.entry) || !validEntryExtension.test(cfg.entry)) {
      throw new Error('插件 piMeme.entry 必须是包内相对路径的 .ts/.mts/.js/.mjs/.cjs 文件')
    }
    entry = cfg.entry
  }

  let themes: string[] = []
  let skills: string[] = []
  let assets: string[] = []
  if (cfg.resources !== undefined) {
    if (!cfg.resources || typeof cfg.resources !== 'object' || Array.isArray(cfg.resources)) {
      throw new Error('插件 piMeme.resources 必须是对象')
    }
    const res = cfg.resources as Record<string, unknown>
    const unknownKey = Object.keys(res).find((k) => k !== 'themes' && k !== 'skills' && k !== 'assets')
    if (unknownKey) {
      throw new Error(`插件 piMeme.resources 不支持字段：${unknownKey}`)
    }
    assertUniqueStrings(res.themes, 'resources.themes')
    assertUniqueStrings(res.skills, 'resources.skills')
    assertUniqueStrings(res.assets, 'resources.assets')
    for (const [field, items] of [
      ['themes', res.themes],
      ['skills', res.skills],
      ['assets', res.assets],
    ] as const) {
      if (items?.some((p) => !safeResourcePath(p))) {
        throw new Error(`插件 resources.${field} 必须是合法的包内相对路径`)
      }
    }
    themes = [...(res.themes ?? [])]
    skills = [...(res.skills ?? [])]
    assets = [...(res.assets ?? [])]
  }

  if (!entry && themes.length === 0 && skills.length === 0 && assets.length === 0) {
    throw new Error('插件必须声明 piMeme.entry 或至少一项资源（themes/skills/assets）')
  }

  return {
    id: raw.name,
    name: typeof cfg.name === 'string' ? cfg.name.trim() : raw.name,
    version: raw.version,
    description: typeof cfg.description === 'string' ? cfg.description : raw.description,
    entry,
    strictHeadless: cfg.strictHeadless === true,
    resources: { themes, skills, assets },
  }
}

/** 逐段检查路径不存在软链接且解析结果严格位于 root 内。 */
export async function assertSafePluginPath(root: string, relative: string): Promise<string> {
  if (!safeRelativePath(relative)) {
    throw new Error(`非法插件路径：${relative}`)
  }
  const realRoot = await realpath(root)
  let current = realRoot
  for (const segment of relative.split('/')) {
    current = path.join(current, segment)
    const info = await lstat(current)
    if (info.isSymbolicLink()) {
      throw new Error(`插件路径不能包含软链接：${relative}`)
    }
  }
  const resolved = await realpath(current)
  if (resolved !== realRoot && !resolved.startsWith(`${realRoot}${path.sep}`)) {
    throw new Error(`插件路径越界：${relative}`)
  }
  return resolved
}

async function checkAssetTree(root: string, relative: string): Promise<void> {
  const target = await assertSafePluginPath(root, relative)
  const info = await lstat(target)
  if (info.isDirectory()) {
    for (const child of await readdir(target)) {
      await checkAssetTree(root, `${relative}/${child}`)
    }
    return
  }
  if (!info.isFile()) {
    throw new Error(`插件资源必须是文件或目录：${relative}`)
  }
  if (info.size > maxAssetFileBytes) {
    throw new Error(`插件资源文件超过 ${maxAssetFileBytes} 字节限制：${relative}`)
  }
}

/** 校验插件声明的 themes/skills/assets 是否存在、无软链接逃逸且符合格式与大小限制。 */
export async function validatePluginResources(directory: string, manifest: PluginManifest): Promise<void> {
  const root = await realpath(directory)

  for (const theme of manifest.resources.themes) {
    if (!theme.endsWith('.json')) {
      throw new Error(`插件主题必须是 JSON 文件：${theme}`)
    }
    const target = await assertSafePluginPath(root, theme)
    const info = await lstat(target)
    if (!info.isFile()) {
      throw new Error(`插件主题必须是包内文件：${theme}`)
    }
    if (info.size > maxThemeFileBytes) {
      throw new Error(`插件主题文件超过 ${maxThemeFileBytes} 字节限制：${theme}`)
    }
    const parsed: unknown = JSON.parse(await readFile(target, 'utf8'))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`插件主题必须是 JSON 对象：${theme}`)
    }
  }

  for (const skill of manifest.resources.skills) {
    const target = await assertSafePluginPath(root, skill)
    const info = await lstat(target)
    if (info.isDirectory()) {
      const skillFile = await assertSafePluginPath(root, `${skill}/SKILL.md`)
      const skillInfo = await lstat(skillFile)
      if (!skillInfo.isFile()) {
        throw new Error(`插件技能缺少 SKILL.md 文件：${skill}`)
      }
      if (skillInfo.size > maxSkillFileBytes) {
        throw new Error(`插件技能文件超过 ${maxSkillFileBytes} 字节限制：${skill}/SKILL.md`)
      }
    } else if (info.isFile()) {
      if (!skill.endsWith('.md')) {
        throw new Error(`插件技能文件必须是 Markdown：${skill}`)
      }
      if (info.size > maxSkillFileBytes) {
        throw new Error(`插件技能文件超过 ${maxSkillFileBytes} 字节限制：${skill}`)
      }
    } else {
      throw new Error(`插件技能必须是文件或目录：${skill}`)
    }
  }

  for (const asset of manifest.resources.assets) {
    await checkAssetTree(root, asset)
  }
}

export function listManifestResourceRoots(manifest: PluginManifest): string[] {
  return [...manifest.resources.themes, ...manifest.resources.skills, ...manifest.resources.assets]
}
