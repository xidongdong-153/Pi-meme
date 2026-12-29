import { lstat, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { storageLayoutRelativePaths as layout } from '@pi-meme/contracts/storage-paths'

export function privateHostPaths(root: string) {
  return {
    directories: [
      layout.authDirectory,
      layout.tmpDirectory,
      layout.stateDirectory,
      layout.workspacesConfigDirectory,
      layout.cacheDirectory,
      layout.logsDirectory,
      layout.temporarySessionsDirectory,
      layout.sessionsDirectory,
      layout.pluginDataDirectory,
    ].map((directory) => path.join(root, directory)),
    files: [
      layout.appConfigFile,
      layout.settingsFile,
      layout.modelsFile,
      layout.mcpFile,
      layout.imageGenerationFile,
      layout.sshConnectionsFile,
      layout.sessionPermissionsFile,
      layout.permissionRulesFile,
    ].map((file) => path.join(root, file)),
  }
}

function normalizeForComparison(value: string) {
  const resolved = path.resolve(value)
  return process.platform === 'darwin' || process.platform === 'win32'
    ? resolved.normalize('NFC').toLowerCase()
    : resolved
}

/** 私有路径的拒绝判定保守地折叠大小写；不要据此授予可写目录。 */
export function isWithin(directory: string, file: string) {
  const relative = path.relative(normalizeForComparison(directory), normalizeForComparison(file))
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
}

/** root、file 应已解链；尚未创建的文件可以使用已解链的父目录。 */
export function assertPublicHostPath(root: string, file: string, recursive = false) {
  const { directories, files } = privateHostPaths(root)
  if ([...directories, ...files].some((target) => isWithin(target, file) || (recursive && isWithin(file, target))))
    throw new Error('应用私有配置和凭据不能通过文件工具访问')
}

export function agentFilePath(input: string, cwd: string) {
  let file = input.replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ').replace(/^@/, '')
  if (process.platform === 'win32')
    file = file.replace(
      /^\/(?:mnt\/|cygdrive\/)?([a-z])(?:\/(.*))?$/i,
      (_, drive: string, rest = '') => `${drive}:/${rest}`,
    )
  if (file === '~') return homedir()
  if (file.startsWith('~/') || (process.platform === 'win32' && file.startsWith('~\\')))
    return path.join(homedir(), file.slice(2))
  if (file.startsWith('file://')) return fileURLToPath(file)
  return path.resolve(cwd, file)
}

export async function resolvePotentialFile(file: string): Promise<string> {
  let current = path.resolve(file)
  const missing: string[] = []
  for (;;) {
    try {
      return path.join(await realpath(current), ...missing)
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== 'ENOENT' || path.dirname(current) === current) throw cause
      const entry = await lstat(current).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
        return undefined
      })
      if (entry?.isSymbolicLink()) throw new Error('无法解析目标符号链接')
      missing.unshift(path.basename(current))
      current = path.dirname(current)
    }
  }
}

export async function assertPublicAgentFile(root: string, file: string, recursive = false) {
  assertPublicHostPath(root, file, recursive)
  assertPublicHostPath(root, await resolvePotentialFile(file), recursive)
}
