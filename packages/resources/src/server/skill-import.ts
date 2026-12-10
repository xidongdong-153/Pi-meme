import { realpath } from 'node:fs/promises'
import path from 'node:path'
import type { ResourceImportInput } from '@pi-meme/contracts/resources'
import { assertPublicHostPath } from '@pi-meme/pi-runtime/sdk/private-host-files'
import { loadPiSdk } from '@pi-meme/pi-runtime/sdk/load'
import { resourceSizeLimit, safeRelative, unzipResource, type ResourceFile } from './resource-files'
import { isInside } from './owned-skills'
import { SkillFileAccess } from './skill-file-access'
import { skillScanRoots, walkSkillRoot, type SkillScanRoot } from './skill-walker'
import { skillMetadata, skillName } from './skill-metadata'

function checkedFiles(files: ResourceFile[]) {
  let bytes = 0
  if (!files.length || files.length > 10000) throw new Error('技能文件数量无效或超过 10000 个')
  const seen = new Set<string>()
  const directories = new Set<string>()
  return files.map((file) => {
    const relative = safeRelative(file.path)
    const key = process.platform === 'linux' ? relative : relative.normalize('NFC').toLowerCase()
    const parts = key.split('/')
    if (parts.length > 64) throw new Error('技能目录超过 64 层')
    if (seen.has(key) || directories.has(key)) throw new Error(`技能文件路径冲突：${relative}`)
    for (let i = 1; i < parts.length; i++) {
      const parent = parts.slice(0, i).join('/')
      if (seen.has(parent)) throw new Error(`技能目录与文件路径冲突：${relative}`)
      directories.add(parent)
    }
    seen.add(key)
    bytes += file.content.length
    if (bytes > resourceSizeLimit) throw new Error('技能超过 32 MiB')
    return { ...file, path: relative }
  })
}

async function importRoot(source: string, roots: SkillScanRoot[]): Promise<SkillScanRoot> {
  const boundary = roots.find((root) => root.origin === 'project-pi')?.boundary
  if (boundary) {
    let logical: string | undefined
    // 同一项目可能经由 /var 或用户目录别名到达。先找到项目内的逻辑锚点，不能只检查最终 realpath。
    for (let ancestor = source; ; ancestor = path.dirname(ancestor)) {
      const actual = await realpath(ancestor)
      if (isInside(boundary, actual)) logical = path.join(actual, path.relative(ancestor, source))
      if (ancestor === path.dirname(ancestor)) break
    }
    if (logical) return { origin: 'project-pi', boundary, directory: logical }
  }
  return { origin: 'meme-user', directory: source }
}

type SkillPayload = { files: ResourceFile[]; sourcePath: string; builtinTemplate?: 'plugin-creator' }

export async function importInput(
  input: ResourceImportInput,
  dataRoot: string,
  cwd: string | undefined,
  copy: (id: string, revision: string) => Promise<SkillPayload>,
): Promise<SkillPayload> {
  const count = [input.from, input.path, input.content, input.archiveBase64, input.files].filter(
    (item) => item !== undefined,
  ).length
  if (count !== 1) throw new Error('必须提供且只提供一种技能来源：目录条目、设备路径、正文、ZIP 或文件列表')
  if (input.from !== undefined) {
    if (!input.from || typeof input.from.id !== 'string' || typeof input.from.revision !== 'string' || input.replace)
      throw new Error('复制技能参数无效')
    return copy(input.from.id, input.from.revision)
  }
  if (input.path !== undefined) {
    if (typeof input.path !== 'string' || !path.isAbsolute(input.path)) throw new Error('设备路径必须是绝对路径')
    const source = path.resolve(input.path)
    const [actual, canonicalRoot, roots] = await Promise.all([
      realpath(source),
      realpath(dataRoot),
      skillScanRoots(dataRoot, cwd),
    ])
    const root = await importRoot(source, roots)
    assertPublicHostPath(canonicalRoot, actual, true)
    if (path.extname(source).toLowerCase() === '.zip') {
      const access = await SkillFileAccess.forRoot(dataRoot, root)
      const file = await access.start(root.directory)
      return { files: unzipResource(await access.bytes(file, resourceSizeLimit)), sourcePath: source }
    }
    const result = await walkSkillRoot(dataRoot, root)
    if (result.skills.length !== 1 || result.skills[0].source !== root.directory)
      throw new Error('请选择单个技能文件或包含 SKILL.md 的技能目录')
    const entry = result.skills[0]
    if (entry.loadError) throw new Error(entry.loadError)
    return { files: await entry.readFiles(), sourcePath: source }
  }
  if (input.archiveBase64 !== undefined) {
    if (typeof input.archiveBase64 !== 'string' || input.archiveBase64.length > Math.ceil(resourceSizeLimit / 3) * 4)
      throw new Error('上传压缩包超过 32 MiB 或编码无效')
    return { files: unzipResource(Buffer.from(input.archiveBase64, 'base64')), sourcePath: 'upload:zip' }
  }
  if (input.files !== undefined) {
    if (!Array.isArray(input.files) || input.files.length > 10000) throw new Error('技能文件列表无效')
    let size = 0
    const files = input.files.map((file) => {
      if (
        !file ||
        typeof file.content !== 'string' ||
        (file.encoding !== undefined && file.encoding !== 'utf8' && file.encoding !== 'base64')
      )
        throw new Error('技能文件内容或编码无效')
      size += Buffer.byteLength(file.content, file.encoding)
      if (size > resourceSizeLimit) throw new Error('技能超过 32 MiB')
      return { path: safeRelative(file.path), content: Buffer.from(file.content, file.encoding) }
    })
    return { files, sourcePath: 'upload:files' }
  }
  if (typeof input.content !== 'string' || Buffer.byteLength(input.content) > resourceSizeLimit)
    throw new Error('技能正文无效或超过 32 MiB')
  return { files: [{ path: 'SKILL.md', content: Buffer.from(input.content) }], sourcePath: 'upload:text' }
}

/** 在内存里验证一次发布内容；验证、复制与编辑本身不产生可执行快照。 */
export async function prepareSkill(files: ResourceFile[], renameTo?: string, fallbackName = '') {
  files = checkedFiles(files)
  for (;;) {
    const first = `${files[0].path.split('/')[0]}/`
    if (!files.every((file) => file.path.startsWith(first))) break
    files = files.map((file) => ({ ...file, path: file.path.slice(first.length) }))
    fallbackName ||= first.slice(0, -1)
  }
  const manifest = files.find((file) => file.path === 'package.json')
  if (manifest && JSON.parse(manifest.content.toString('utf8'))?.piMeme)
    throw new Error('这是应用插件，请通过应用插件安装入口导入')
  const entry =
    files.find((file) => file.path === 'SKILL.md') ??
    (files.length === 1 && !files[0].path.includes('/') && files[0].path.endsWith('.md') ? files[0] : undefined)
  if (!entry) throw new Error('技能导入必须包含根 SKILL.md 或单个 Markdown 技能')
  if (renameTo !== undefined) {
    const name = skillName(renameTo)
    const { parseFrontmatter } = await loadPiSdk()
    const document = new TextDecoder('utf-8', { fatal: true }).decode(entry.content).replace(/\r\n?/g, '\n')
    const { frontmatter } = parseFrontmatter(document)
    const header = /^---\n([\s\S]*?)\n---(?=\n|$)/.exec(document)
    if (!header || !frontmatter || typeof frontmatter !== 'object' || Array.isArray(frontmatter))
      throw new Error('技能缺少有效的 frontmatter')
    // 普通 YAML 保留全部注释与格式；复杂键/多行名称回退为等价的 YAML 流式映射。
    const simple = /^name:[ \t]*(?:[\w-]+|'[\w-]+'|"[\w-]+")[ \t]*(?:#[^\n]*)?$/m
    const rewritten = simple.test(header[1])
      ? header[1].replace(simple, `name: ${name}`)
      : JSON.stringify({ ...frontmatter, name }, null, 2)
    entry.content = Buffer.from(`---\n${rewritten}\n---${document.slice(header[0].length)}`)
  }
  const meta = await skillMetadata(files, entry.path, fallbackName || path.basename(entry.path, '.md'))
  if (!meta) throw new Error('技能必须填写 description')
  if (renameTo !== undefined && meta.name !== renameTo) throw new Error('复制后的技能名称不匹配')
  return { name: skillName(meta.name), relative: entry.path, files: checkedFiles(files) }
}
