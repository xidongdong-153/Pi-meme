import { realpath } from 'node:fs/promises'
import { windowsRuntimeReadPaths } from '../platform/sandbox'
import type { WindowsSandboxPolicy } from '../platform/process'
import type { AccessSandboxOptions } from './access-sandbox'
import { isWithin, privateHostPaths } from './private-host-files'
import { containsCanonicalPath, pathsOverlap, sandboxReadDirectories } from './sandbox-paths'
import { existingWorkspaceSensitivePaths, resolveGrantTargets, type SandboxGrantPaths } from './sensitive-paths'

export async function windowsSandboxPolicy(
  { writable = true, cwd, temporary, dataRoot }: AccessSandboxOptions,
  executable: string,
  grant?: SandboxGrantPaths,
): Promise<WindowsSandboxPolicy> {
  const read = [cwd, temporary, ...(await sandboxReadDirectories(dataRoot))]
  const runtime = await windowsRuntimeReadPaths(executable)
  for (const directory of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]) {
    if (directory) runtime.push(await realpath(directory))
  }
  for (const directory of runtime) {
    if (read.some((allowed) => containsCanonicalPath(allowed, directory))) continue
    if (pathsOverlap(directory, dataRoot)) throw new Error('Windows 沙箱运行时目录不能与应用数据目录重叠')
    read.push(directory)
  }

  const privateDeny: string[] = []
  const { directories, files } = privateHostPaths(dataRoot)
  for (const target of [...directories, ...files]) {
    try {
      privateDeny.push(await realpath(target))
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause
    }
  }

  const workspaceSensitive = await existingWorkspaceSensitivePaths(cwd, 'win32')
  const workspaceDeny = [
    ...(workspaceSensitive.gitHooksDir ? [workspaceSensitive.gitHooksDir] : []),
    ...(workspaceSensitive.gitConfigFile ? [workspaceSensitive.gitConfigFile] : []),
    ...workspaceSensitive.envDirs,
    ...workspaceSensitive.envFiles,
  ]

  const [extraReads, extraWrites] = await Promise.all([
    resolveGrantTargets(grant?.extraReadPaths, dataRoot),
    resolveGrantTargets(grant?.extraWritePaths, dataRoot),
  ])
  const grantedPaths = [...extraReads, ...extraWrites].map((target) => target.path)
  const filteredWorkspaceDeny = workspaceDeny.filter(
    (entry) => !grantedPaths.some((allowed) => isWithin(allowed, entry) && isWithin(entry, allowed)),
  )
  const deny = [...new Set([...privateDeny, ...filteredWorkspaceDeny])]
  const write = [temporary, ...(writable ? [cwd] : [])]
  for (const target of extraReads) {
    if (target.exists) read.push(target.path)
  }
  for (const target of extraWrites) {
    if (target.exists) {
      read.push(target.path)
      write.push(target.path)
    }
  }

  return {
    read: [...new Set(read)],
    write: [...new Set(write)],
    deny,
    allowNetwork: true,
    allowChildren: true,
  }
}
