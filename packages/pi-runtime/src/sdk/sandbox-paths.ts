import { lstat, realpath } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { nativePiAgentHomeRelativePath, storageLayoutRelativePaths as layout } from '@pi-meme/contracts/storage-paths'
import { isWithin, resolvePotentialFile } from './private-host-files'

/** 授权时使用已解析的物理路径，不把区分大小写的目录别名误判为同一目录。 */
export function containsCanonicalPath(directory: string, file: string) {
  return file === directory || file.startsWith(directory.endsWith(path.sep) ? directory : `${directory}${path.sep}`)
}

export function pathsOverlap(first: string, second: string) {
  return isWithin(first, second) || isWithin(second, first)
}

function isManagedWorkspace(dataRoot: string, workspace: string) {
  return [layout.standaloneWorkspacesDirectory, layout.worktreesDirectory].some((relative) => {
    const parent = path.join(dataRoot, relative)
    return workspace !== parent && containsCanonicalPath(parent, workspace)
  })
}

export async function assertSandboxWorkspace(workspace: string, dataRoot?: string) {
  if (dataRoot && pathsOverlap(workspace, dataRoot) && !isManagedWorkspace(dataRoot, workspace))
    throw new Error('不能将应用数据目录、其上级或非受管子目录授权为工作区，请选择具体项目目录')
  const home = await realpath(homedir())
  const piHome = path.dirname(path.join(home, nativePiAgentHomeRelativePath))
  const temporaryRoots = process.platform === 'win32' ? [tmpdir()] : [tmpdir(), '/tmp', '/var/tmp']
  if (
    workspace === path.parse(workspace).root ||
    isWithin(workspace, piHome) ||
    isWithin(workspace, await resolvePotentialFile(piHome)) ||
    (await Promise.all(temporaryRoots.map(resolvePotentialFile))).includes(workspace)
  )
    throw new Error('不能将用户目录、Pi 配置目录或系统临时目录整体授权为工作区，请选择具体项目目录')
}

const publicDirectories = [
  layout.skillsDirectory,
  layout.promptsDirectory,
  layout.subagentsDirectory,
  layout.themesDirectory,
  layout.builtinSkillsDirectory,
  layout.snapshotsDirectory,
  layout.attachmentsDirectory,
]

/** 只授权数据根中实际存在的实体目录；外部链接技能的内容由 Host 物化到 snapshots。 */
export async function sandboxReadDirectories(dataRoot: string): Promise<string[]> {
  const directories = await Promise.all(
    publicDirectories.map(async (relative) => {
      const target = path.join(dataRoot, relative)
      try {
        return (await lstat(target)).isDirectory() && (await realpath(target)) === target ? target : undefined
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause
        return undefined
      }
    }),
  )
  return directories.filter((directory): directory is string => directory !== undefined)
}
