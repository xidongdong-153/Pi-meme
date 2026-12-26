import path from 'node:path'
import { loadPiSdk } from '@pi-meme/pi-runtime/sdk/load'
import type { ResourceInvocation } from '@pi-meme/contracts/resources'
import type { ResourceFile } from './resource-files'

export type SkillMetadata = {
  name: string
  description: string
  displayName?: string
  shortDescription?: string
  invocation: ResourceInvocation
  diagnostics: string[]
}

export function skillName(value: unknown) {
  if (typeof value !== 'string' || !/^[a-z\d][a-z\d-]{0,63}$/.test(value))
    throw new Error('技能名称必须是 1 至 64 位小写字母、数字或连字符')
  return value
}

function fields(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function label(value: unknown, limit: number) {
  // Frontmatter 字段不应通过子串把整份文档留在元数据缓存中。
  return typeof value === 'string' && value.trim() ? Buffer.from(value.slice(0, limit)).toString() : undefined
}

export async function skillMetadata(
  files: ResourceFile[],
  relative: string,
  fallbackName: string,
): Promise<SkillMetadata | undefined> {
  const entry = files.find((file) => file.path === relative)
  if (!entry) throw new Error('技能入口不存在')
  const { parseFrontmatter } = await loadPiSdk()
  const utf8 = new TextDecoder('utf-8', { fatal: true })
  let frontmatter: Record<string, unknown>
  try {
    const parsed = parseFrontmatter(utf8.decode(entry.content)).frontmatter
    if (!fields(parsed)) throw new Error('frontmatter 必须是 YAML 映射')
    frontmatter = parsed
  } catch {
    throw new Error('技能入口必须是有效的 UTF-8 Markdown，且 frontmatter 必须是 YAML 映射')
  }
  if (typeof frontmatter.description !== 'string' || !frontmatter.description.trim()) {
    if (path.posix.basename(relative) !== 'SKILL.md') return undefined
    throw new Error('技能必须填写 description')
  }
  const diagnostics: string[] = []
  const name = label(frontmatter.name, 256) ?? fallbackName
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) || name.length > 64)
    diagnostics.push('技能名称应为 1 至 64 位小写字母、数字或连字符')
  if (frontmatter.description.length > 1024) diagnostics.push('技能说明超过 1024 字符，目录仅展示前 1024 字符')
  const metadata = fields(frontmatter.metadata) ? frontmatter.metadata : {}
  let displayName = label(metadata['display-name'] ?? frontmatter['display-name'], 256)
  let shortDescription = label(metadata['short-description'] ?? frontmatter['short-description'], 1024)
  let manual = frontmatter['disable-model-invocation'] === true
  const interfaceFile = files.find(
    (file) => file.path === path.posix.join(path.posix.dirname(relative), 'agents/openai.yaml'),
  )
  if (interfaceFile) {
    try {
      const { frontmatter: config, body } = parseFrontmatter(`---\n${utf8.decode(interfaceFile.content)}\n---`)
      if (body || !fields(config)) throw new Error('预期一份 YAML 映射')
      if (config.interface !== undefined) {
        if (!fields(config.interface)) diagnostics.push('agents/openai.yaml：interface 必须是字段映射')
        else {
          const display = label(config.interface.display_name, 256)
          const short = label(config.interface.short_description, 1024)
          if (!display && config.interface.display_name !== undefined)
            diagnostics.push('agents/openai.yaml：display_name 必须是非空字符串')
          if (!short && config.interface.short_description !== undefined)
            diagnostics.push('agents/openai.yaml：short_description 必须是非空字符串')
          displayName = display ?? displayName
          shortDescription = short ?? shortDescription
        }
      }
      if (config.policy !== undefined) {
        const valid =
          fields(config.policy) &&
          (config.policy.allow_implicit_invocation === undefined ||
            typeof config.policy.allow_implicit_invocation === 'boolean')
        if (!valid) diagnostics.push('agents/openai.yaml：policy.allow_implicit_invocation 必须是布尔值')
        if (!valid || (fields(config.policy) && config.policy.allow_implicit_invocation === false)) manual = true
      }
    } catch {
      diagnostics.push('agents/openai.yaml 格式无效；默认仅允许手动调用')
      manual = true
    }
  }
  return {
    name,
    description: label(frontmatter.description, 1024)!,
    displayName,
    shortDescription,
    invocation: manual ? 'manual' : 'automatic',
    diagnostics,
  }
}
