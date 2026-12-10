import { constants } from 'node:fs'
import { open, readdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import type { PromptTemplate } from '@earendil-works/pi-coding-agent'
import { builtinCommands } from '@pi-meme/contracts/pi'
import { storageLayoutRelativePaths } from '@pi-meme/contracts/storage-paths'
import { loadPiSdk, type PiSdk } from '@pi-meme/pi-runtime/sdk/load'
import { optionalStat, physicalPath } from './storage/files'

async function listDirectory(root: string, relative: string) {
  const directory = await physicalPath(root, relative)
  if (!directory) return []
  return (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))
}

async function readConfigFile(root: string, relative: string) {
  const target = await physicalPath(root, relative)
  if (!target) return undefined
  const initial = await optionalStat(target)
  if (!initial?.isFile()) throw new Error('配置路径必须是普通文件')
  const maxSize = 4 * 1024 * 1024
  const handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.ino !== initial.ino || info.dev !== initial.dev || (await realpath(target)) !== target)
      throw new Error('配置文件在读取期间被替换')
    if (info.size > maxSize) throw new Error('单个配置文件超过 4 MiB')
    const buffer = Buffer.alloc(info.size + 1)
    let length = 0
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length)
      if (!bytesRead) break
      length += bytesRead
    }
    const end = await handle.stat()
    if (length !== info.size || end.mtimeMs !== info.mtimeMs || end.ctimeMs !== info.ctimeMs)
      throw new Error('配置文件在读取期间变化')
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer.subarray(0, length))
  } finally {
    await handle.close()
  }
}

function parsePiPrompt(file: string, content: string, parseFrontmatter: PiSdk['parseFrontmatter']): PromptTemplate {
  const name = path.basename(file, '.md')
  if (
    !name ||
    /[\s/\\]/u.test(name) ||
    ['计划', '计划模式'].includes(name) ||
    builtinCommands.some((command) => command.name === name)
  )
    throw new Error('提示词名称无法用作 Pi meme 的斜杠命令')
  const { frontmatter, body } = parseFrontmatter(content)
  const firstLine = body.split('\n').find((line) => line.trim()) ?? ''
  const description =
    typeof frontmatter.description === 'string' && frontmatter.description
      ? frontmatter.description
      : firstLine.length > 60
        ? `${firstLine.slice(0, 60)}...`
        : firstLine
  return {
    name,
    description,
    argumentHint: typeof frontmatter['argument-hint'] === 'string' ? frontmatter['argument-hint'] : undefined,
    content: body,
    filePath: file,
    sourceInfo: { path: file, source: 'local', scope: 'user', origin: 'top-level', baseDir: path.dirname(file) },
  }
}

export async function readPiPrompts(root: string) {
  const directory = storageLayoutRelativePaths.promptsDirectory
  const files = await listDirectory(root, directory).catch(() => [])
  if (!files.length) return []
  const { parseFrontmatter } = await loadPiSdk()
  const prompts: PromptTemplate[] = []
  for (const file of files) {
    if (!file.isFile() || !file.name.endsWith('.md')) continue
    const relative = path.join(directory, file.name)
    try {
      const content = await readConfigFile(root, relative)
      if (content !== undefined) prompts.push(parsePiPrompt(path.join(root, relative), content, parseFrontmatter))
    } catch {
      // A damaged local template does not hide other commands or prevent session startup.
    }
  }
  return prompts
}
