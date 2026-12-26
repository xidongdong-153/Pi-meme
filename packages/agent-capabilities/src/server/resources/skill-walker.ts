import { createHash } from 'node:crypto'
import path from 'node:path'
import type { ResourceItem } from '@pi-meme/contracts/resources'
import { storageLayoutRelativePaths as layout } from '@pi-meme/contracts/storage-paths'
import { resourceSizeLimit, safeRelative, type ResourceFile } from './resource-files'
import {
  LinkFailure,
  maxSkillDepth,
  maxSkillEntries,
  missing,
  physicalKey,
  SkillFileAccess,
  stamp,
  type SkillNode,
} from './skill-file-access'
import type { SkillScanRoot } from './skill-scan-roots'

export { type SkillScanRoot, skillScanRoots } from './skill-scan-roots'

export type WalkedSkill = {
  source: string
  filePath: string
  relative: string
  builtinTemplate?: 'plugin-creator'
  physicalKey?: string
  metadataFingerprint: string
  symlink?: ResourceItem['symlink']
  loadError?: string
  diagnostics: string[]
  readFiles: () => Promise<ResourceFile[]>
}

const entryName = 'SKILL.md'
const pluginCreatorDependencies = 'dist/toolchain/node_modules'
const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause))
const linkInfo = (node: SkillNode) => (node.linked ? { isSymlink: true, targetPath: node.actual } : undefined)
const ignored = (name: string) => name === '.git' || name === '.DS_Store'

/** 兄弟节点可并行取元数据，但遍历顺序与祖先栈必须保持确定。 */
async function mapFiles<T, R>(entries: T[], read: (entry: T) => Promise<R>) {
  const result: R[] = []
  for (let offset = 0; offset < entries.length; offset += 16)
    result.push(...(await Promise.all(entries.slice(offset, offset + 16).map(read))))
  return result
}

function invalidSkill(
  source: string,
  filePath: string,
  cause: unknown,
  entry?: SkillNode,
  symlink?: ResourceItem['symlink'],
): WalkedSkill {
  const loadError = message(cause)
  return {
    source,
    filePath,
    relative: path.basename(filePath),
    physicalKey: entry && physicalKey(entry),
    metadataFingerprint: '',
    loadError,
    diagnostics: [],
    symlink: symlink ?? (!entry && cause instanceof LinkFailure ? { isSymlink: true } : undefined),
    readFiles: async () => {
      throw new Error(loadError)
    },
  }
}

async function collectSkill(
  access: SkillFileAccess,
  source: SkillNode,
  entry: SkillNode,
  parents: Set<string>,
  toolchain: boolean,
): Promise<WalkedSkill> {
  const symlink = linkInfo(entry) ?? linkInfo(source)
  try {
    if (!entry.info.isFile()) throw new Error('技能入口不是普通文件')
    const relative = path.basename(entry.logical)
    const fingerprint = createHash('sha256')
    const files: { relative: string; node: SkillNode }[] = []
    const directories: SkillNode[] = []
    const diagnostics: string[] = []
    const ancestors = new Set(parents)
    let size = 0
    let inspected = 0
    async function collect(node: SkillNode, key: string, depth: number) {
      if (depth > maxSkillDepth) throw new Error('单技能目录超过 64 层')
      fingerprint.update(JSON.stringify([key, node.actual, stamp(node.info)])).update('\0')
      if (node.info.isFile()) {
        if (files.length >= maxSkillEntries) throw new Error('单技能超过 10000 个文件')
        size += Number(node.info.size)
        if (size > resourceSizeLimit) throw new Error('单个技能超过 32 MiB')
        files.push({ relative: safeRelative(key), node })
        return
      }
      const physical = physicalKey(node)
      if (ancestors.has(physical)) {
        diagnostics.push(`${key}：已跳过循环目录`)
        return
      }
      if (directories.length >= maxSkillEntries) throw new Error('单技能超过 10000 个目录')
      ancestors.add(physical)
      directories.push(node)
      try {
        const entries = await access.entries(node)
        inspected += entries.length
        if (inspected > 2 * maxSkillEntries) throw new Error('技能资源目录项过多')
        const children = await mapFiles(entries, async (childEntry) => {
          const name = childEntry.name
          if ((name.startsWith('.') && !childEntry.isFile()) || ignored(name)) return
          const childKey = key ? `${key}/${name}` : name
          const packaged =
            toolchain &&
            (childKey === pluginCreatorDependencies || childKey.startsWith(`${pluginCreatorDependencies}/`))
          if (name === 'node_modules' && !packaged) return
          try {
            return {
              key: childKey,
              node:
                childKey === relative && source.info.isDirectory() ? entry : await access.child(node, name, packaged),
            }
          } catch (cause) {
            if (!(cause instanceof LinkFailure && cause.skippable)) throw cause
            return { warning: `${childKey}：${cause.message}` }
          }
        })
        for (const child of children) {
          if (child?.node) await collect(child.node, child.key, depth + 1)
          else if (child?.warning) diagnostics.push(child.warning)
        }
      } finally {
        ancestors.delete(physical)
      }
    }
    await collect(source, source.info.isDirectory() ? '' : relative, 0)
    if (!files.some((file) => file.relative === relative)) throw new Error('技能入口在读取期间变化')
    return {
      source: source.logical,
      filePath: entry.logical,
      relative,
      physicalKey: physicalKey(entry),
      metadataFingerprint: fingerprint.digest('hex'),
      builtinTemplate:
        toolchain && files.some((file) => file.relative.startsWith(`${pluginCreatorDependencies}/`))
          ? 'plugin-creator'
          : undefined,
      symlink,
      diagnostics,
      readFiles: async () => {
        const captured = await mapFiles(files, async ({ relative, node }): Promise<ResourceFile> => ({
          path: relative,
          content: await access.bytes(node, resourceSizeLimit),
          mode: Number(node.info.mode & 0o777n),
        }))
        await mapFiles(directories, (directory) => access.verify(directory))
        return captured
      },
    }
  } catch (cause) {
    return invalidSkill(source.logical, entry.logical, cause, entry, symlink)
  }
}

export async function walkSkillRoot(
  dataRoot: string,
  root: SkillScanRoot,
  declared?: string[],
  managedPluginCreatorCopies?: ReadonlySet<string>,
) {
  const directory = path.resolve(root.directory)
  const skills: WalkedSkill[] = []
  const diagnostics: string[] = []
  const access = await SkillFileAccess.forRoot(dataRoot, root)
  const agents = root.origin === 'project-agents' || root.origin === 'user-agents'
  const ancestors = new Set<string>()
  const builtinCreator = path.resolve(dataRoot, layout.builtinSkillsDirectory, 'plugin-creator')
  const creatorCopies =
    root.origin === 'meme-user' && directory === path.resolve(dataRoot, layout.skillsDirectory)
      ? managedPluginCreatorCopies
      : undefined
  const failure = (logical: string, cause: unknown, symlink?: ResourceItem['symlink']) =>
    skills.push(
      invalidSkill(
        logical,
        logical.endsWith('.md') ? logical : path.join(logical, entryName),
        cause,
        undefined,
        symlink,
      ),
    )
  let visited = 0
  async function discover(node: SkillNode, depth: number) {
    if (depth > maxSkillDepth) throw new Error('技能源分类目录超过 64 层')
    if (node.info.isFile()) {
      if (node.logical.endsWith('.md') && (depth === 0 || (agents ? depth > 1 : depth === 1)))
        skills.push(await collectSkill(access, node, node, ancestors, false))
      return
    }
    const physical = physicalKey(node)
    if (ancestors.has(physical)) {
      diagnostics.push(`${node.logical}：已跳过循环分类目录`)
      return
    }
    const entries = await access.entries(node)
    if (entries.some(({ name }) => name === entryName)) {
      try {
        const entry = await access.child(node, entryName)
        const toolchain =
          (root.origin === 'builtin' && node.logical === builtinCreator) ||
          (node.logical !== directory && !entry.linked && creatorCopies?.has(node.logical) === true)
        skills.push(await collectSkill(access, node, entry, ancestors, toolchain))
      } catch (cause) {
        skills.push(invalidSkill(node.logical, path.join(node.logical, entryName), cause, undefined, linkInfo(node)))
      }
      return
    }
    ancestors.add(physical)
    try {
      for (const { name } of entries) {
        if (++visited > maxSkillEntries) break
        if (name.startsWith('.') || name === 'node_modules') continue
        const logical = path.join(node.logical, name)
        try {
          await discover(await access.child(node, name), depth + 1)
        } catch (cause) {
          failure(logical, cause, node.linked ? { isSymlink: true } : undefined)
        }
      }
    } finally {
      ancestors.delete(physical)
    }
  }

  const roots = root.origin === 'app-plugin' ? (declared ?? []) : ['']
  for (const relative of roots) {
    let logical = directory
    try {
      if (root.origin === 'app-plugin') logical = path.join(directory, safeRelative(relative))
      // 插件可声明技能目录或其 SKILL.md；两者均保留该目录内配套资源。
      if (root.origin === 'app-plugin' && path.basename(logical) === entryName) {
        const source = await access.start(path.dirname(logical))
        skills.push(await collectSkill(access, source, await access.child(source, entryName), ancestors, false))
      } else await discover(await access.start(logical), 0)
    } catch (cause) {
      if (!missing(cause) || root.origin === 'app-plugin') failure(logical, cause)
    }
  }
  if (visited > maxSkillEntries) diagnostics.push(`${directory}：技能源分类超过 10000 项，已停止继续发现`)
  return { skills, diagnostics }
}
