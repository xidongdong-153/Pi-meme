import { realpath } from 'node:fs/promises'
import { windowsRuntimeReadPaths } from '@pi-meme/windows-native/sandbox'
import type { WindowsSandboxPolicy } from '@pi-meme/windows-native/process'
import type { AccessSandboxOptions } from './access-sandbox'
import { privateHostPaths } from './private-host-files'
import { containsCanonicalPath, pathsOverlap, sandboxReadDirectories } from './sandbox-paths'

export async function windowsSandboxPolicy(
  { mode, cwd, temporary, dataRoot }: AccessSandboxOptions,
  executable: string,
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

  const deny: string[] = []
  const { directories, files } = privateHostPaths(dataRoot)
  for (const target of [...directories, ...files]) {
    try {
      deny.push(await realpath(target))
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause
    }
  }
  return {
    read: [...new Set(read)],
    write: [temporary, ...(mode === 'workspace-write' ? [cwd] : [])],
    deny,
    allowNetwork: true,
    allowChildren: true,
  }
}
