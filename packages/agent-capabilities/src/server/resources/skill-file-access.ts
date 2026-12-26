import { constants, type BigIntStats, type Dirent } from 'node:fs'
import { lstat, open, opendir, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { assertPublicHostPath } from '@pi-meme/pi-runtime/sdk/private-host-files'
import { containsPath, type SkillScanRoot } from './skill-scan-roots'

export type SkillNode = { logical: string; actual: string; linked: boolean; info: BigIntStats }

export const maxSkillEntries = 10_000
export const maxSkillDepth = 64
const changed = () => new Error('技能资源在读取期间变化，请刷新后重试')
export const missing = (cause: unknown) => (cause as NodeJS.ErrnoException).code === 'ENOENT'

export function physicalKey({ actual, info }: SkillNode) {
  if (process.platform === 'win32') return `path:${actual.toLowerCase()}`
  return info.ino ? `inode:${info.dev}:${info.ino}` : `path:${actual}`
}

export function stamp(info: BigIntStats) {
  return `${info.dev}:${info.ino}:${info.mode}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`
}

export class LinkFailure extends Error {
  constructor(
    message: string,
    readonly skippable = false,
  ) {
    super(message)
  }
}

export class SkillFileAccess {
  private constructor(
    private readonly host: string,
    private readonly boundary: string | undefined,
    private readonly forbidLinks: boolean,
    readonly anchor: string,
  ) {}

  static async forRoot(dataRoot: string, root: SkillScanRoot) {
    const directory = path.resolve(root.directory)
    const host = await realpath(dataRoot)
    const project = root.origin === 'project-pi' || root.origin === 'project-agents'
    const boundary = root.boundary
    if (
      project &&
      (!boundary ||
        boundary === path.parse(boundary).root ||
        !containsPath(boundary, directory) ||
        (await realpath(boundary)) !== boundary ||
        containsPath(boundary, await realpath(homedir())))
    )
      throw new Error('项目技能源缺少安全的项目边界')
    const anchor = project
      ? boundary!
      : ([path.resolve(dataRoot), homedir()].find((dir) => containsPath(dir, directory)) ?? path.dirname(directory))
    return new SkillFileAccess(
      host,
      project ? boundary : undefined,
      root.origin === 'builtin' || root.origin === 'app-plugin',
      anchor,
    )
  }

  private allow(actual: string, recursive = false) {
    if (this.boundary && !containsPath(this.boundary, actual)) throw new Error('技能资源超出项目边界')
    assertPublicHostPath(this.host, actual, recursive)
  }

  async start(logical: string): Promise<SkillNode> {
    if (!containsPath(this.anchor, logical)) throw new Error('技能源路径超出扫描根')
    const actual = await realpath(this.anchor)
    const info = await lstat(actual, { bigint: true })
    let node: SkillNode = { actual, logical: this.anchor, linked: false, info }
    for (const part of path.relative(this.anchor, logical).split(path.sep).filter(Boolean))
      node = await this.child(node, part)
    return node
  }

  async child(parent: SkillNode, name: string, packaged = false): Promise<SkillNode> {
    if (packaged && parent.linked) throw new LinkFailure('随包工具链不允许符号链接')
    const logical = path.join(parent.logical, name)
    const expected = path.join(parent.actual, name)
    this.allow(expected)
    const entry = await lstat(expected, { bigint: true })
    const link = entry.isSymbolicLink()
    if (link && packaged) throw new LinkFailure('随包工具链不允许符号链接')
    if (link && this.forbidLinks) throw new LinkFailure('内置和插件技能不允许符号链接')
    let actual: string
    try {
      actual = await realpath(logical)
    } catch (cause) {
      if (link && (missing(cause) || (cause as NodeJS.ErrnoException).code === 'ELOOP'))
        throw new LinkFailure('符号链接已断开或形成循环', true)
      throw cause
    }
    if (actual !== expected) {
      if (!link) throw changed()
      try {
        this.allow(actual)
      } catch (cause) {
        throw new LinkFailure((cause as Error).message)
      }
    }
    const info = link ? await lstat(actual, { bigint: true }) : entry
    if (!info.isDirectory() && !info.isFile()) throw new Error('技能不允许特殊文件')
    return { logical, actual, info, linked: parent.linked || link }
  }

  async verify(node: SkillNode) {
    this.allow(node.actual)
    const actual = await realpath(node.logical)
    if (actual !== node.actual || stamp(await lstat(actual, { bigint: true })) !== stamp(node.info)) throw changed()
  }

  async entries(node: SkillNode) {
    this.allow(node.actual, true)
    const entries: Dirent<string>[] = []
    for await (const entry of await opendir(node.actual)) {
      if (entries.length >= maxSkillEntries) throw new Error('单个资源目录超过 10000 项')
      entries.push(entry)
    }
    await this.verify(node)
    return entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  }

  async bytes(node: SkillNode, limit: number): Promise<Buffer> {
    if (!node.info.isFile() || node.info.size > BigInt(limit)) throw new Error('技能不是普通文件或超过 32 MiB')
    this.allow(node.actual)
    const handle = await open(
      node.actual,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
    )
    try {
      const info = await handle.stat({ bigint: true })
      if (!info.isFile() || stamp(info) !== stamp(node.info)) throw changed()
      await this.verify(node)
      const content = Buffer.alloc(Number(info.size))
      let length = 0
      while (length < content.length) {
        const { bytesRead } = await handle.read(content, length, content.length - length, length)
        if (!bytesRead) throw changed()
        length += bytesRead
      }
      if (stamp(await handle.stat({ bigint: true })) !== stamp(info)) throw changed()
      return content
    } finally {
      await handle.close()
    }
  }
}
