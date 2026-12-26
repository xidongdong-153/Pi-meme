import { lstat, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import type { ResourceOrigin } from '@pi-meme/contracts/resources'
import {
  defaultHomeRelativePath,
  nativePiAgentHomeRelativePath,
  storageLayoutRelativePaths as layout,
} from '@pi-meme/contracts/storage-paths'

export type SkillScanRoot = { origin: ResourceOrigin; directory: string; boundary?: string; ancestorDepth?: number }

/** 只用物理路径作授权判断；不要在大小写敏感卷上用折叠后的路径授予访问权。 */
export function containsPath(root: string, file: string) {
  return root === file || file.startsWith(root.endsWith(path.sep) ? root : `${root}${path.sep}`)
}

async function comparisonPath(file: string) {
  const canonical = await realpath(file).catch(() => path.resolve(file))
  return process.platform === 'win32' ? canonical.toLowerCase() : canonical
}

async function projectRoots(cwd: string, home: string): Promise<SkillScanRoot[]> {
  const project = await realpath(cwd).catch(() => undefined)
  if (!project || project === path.parse(project).root || containsPath(project, home)) return []
  const ancestors: string[] = []
  let boundary = project
  for (let dir = project; dir !== path.parse(dir).root && !containsPath(dir, home); dir = path.dirname(dir)) {
    ancestors.push(dir)
    const git = await lstat(path.join(dir, '.git')).catch(() => undefined)
    if (git?.isDirectory() || git?.isFile()) {
      boundary = dir
      break
    }
  }
  const roots: SkillScanRoot[] = [{ origin: 'project-pi', directory: path.join(project, '.pi', 'skills'), boundary }]
  const sharedUserRoot = await comparisonPath(path.join(home, '.agents', 'skills'))
  for (const [ancestorDepth, ancestor] of ancestors.entries()) {
    const directory = path.join(ancestor, '.agents', 'skills')
    if ((await comparisonPath(directory)) !== sharedUserRoot)
      roots.push({ origin: 'project-agents', directory, ancestorDepth, boundary })
    if (ancestor === boundary) break
  }
  return roots
}

export async function skillScanRoots(dataRoot: string, cwd?: string): Promise<SkillScanRoot[]> {
  const home = homedir()
  const root = path.resolve(dataRoot)
  const native = path.join(home, nativePiAgentHomeRelativePath)
  const custom = process.env.PI_CODING_AGENT_DIR
  const roots: SkillScanRoot[] = [{ origin: 'builtin', directory: path.join(root, layout.builtinSkillsDirectory) }]
  if (cwd) roots.push(...(await projectRoots(cwd, await realpath(home))))
  roots.push({ origin: 'meme-user', directory: path.join(root, layout.skillsDirectory) })
  if (custom) {
    const directory = path.resolve(custom.replace(/^~(?=$|[/\\])/, () => home))
    const [configured, ...excluded] = await Promise.all(
      [directory, native, root, path.join(home, defaultHomeRelativePath)].map(comparisonPath),
    )
    if (!excluded.includes(configured)) roots.push({ origin: 'pi-agent', directory: path.join(directory, 'skills') })
  }
  roots.push(
    { origin: 'pi-agent', directory: path.join(native, 'skills') },
    { origin: 'user-agents', directory: path.join(home, '.agents', 'skills') },
  )
  return roots
}
