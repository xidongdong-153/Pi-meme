import { lstat, readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { isWithin, privateHostPaths, resolvePotentialFile } from './private-host-files'

export type SandboxGrantPaths = {
  extraReadPaths?: readonly string[]
  extraWritePaths?: readonly string[]
}

export const HOST_CREDENTIAL_DIRECTORIES = ['.ssh', '.aws', '.gnupg', '.kube', '.config/gh'] as const
export const MAC_HOST_CREDENTIAL_DIRECTORIES = ['Library/Keychains'] as const
export const HOST_CREDENTIAL_FILES = ['.git-credentials', '.netrc', '.pypirc', '.npmrc', '.docker/config.json'] as const

export const WORKSPACE_GIT_HOOKS_RELATIVE = '.git/hooks'
export const WORKSPACE_GIT_CONFIG_RELATIVE = '.git/config'
export const WORKSPACE_ENV_EXEMPT_NAMES = ['.env.example', '.env.sample', '.env.template'] as const

const workspaceEnvExemptSet = new Set<string>(WORKSPACE_ENV_EXEMPT_NAMES)

export function isWorkspaceEnvFile(name: string, platform: NodeJS.Platform = process.platform): boolean {
  const normalized = platform === 'win32' ? name.toLowerCase() : name
  if (normalized !== '.env' && !normalized.startsWith('.env.')) return false
  return !workspaceEnvExemptSet.has(normalized)
}

/** 转义 POSIX ERE 特殊字符，用于 macOS Seatbelt `(regex ...)`。 */
export function escapePosixEre(value: string): string {
  return value.replace(/[\\.^$*+?()[\]{}|]/g, '\\$&')
}

export function hostCredentialPaths(home = homedir(), platform: NodeJS.Platform = process.platform) {
  const dirRelatives =
    platform === 'darwin'
      ? [...HOST_CREDENTIAL_DIRECTORIES, ...MAC_HOST_CREDENTIAL_DIRECTORIES]
      : [...HOST_CREDENTIAL_DIRECTORIES]
  return {
    directories: dirRelatives.map((relative) => path.join(home, relative)),
    files: HOST_CREDENTIAL_FILES.map((relative) => path.join(home, relative)),
  }
}

export function workspaceTamperPaths(cwd: string) {
  return {
    gitHooksDir: path.join(cwd, WORKSPACE_GIT_HOOKS_RELATIVE),
    gitConfigFile: path.join(cwd, WORKSPACE_GIT_CONFIG_RELATIVE),
    envExemptFiles: WORKSPACE_ENV_EXEMPT_NAMES.map((name) => path.join(cwd, name)),
  }
}

function isIgnorablePathError(cause: unknown): boolean {
  const code = (cause as NodeJS.ErrnoException | undefined)?.code
  return code === 'ENOENT' || code === 'ENOTDIR' || code === 'ELOOP' || code === 'EACCES'
}

/** 展开路径及其物理 realpath（路径不存在时仍保留规范化路径，兼容 macOS SBPL 预置拒绝）。 */
export async function expandSandboxPaths(paths: readonly string[]): Promise<string[]> {
  const result = new Set<string>()
  for (const target of paths) {
    if (!target) continue
    const normalized = path.resolve(target)
    result.add(normalized)
    try {
      result.add(await realpath(normalized))
    } catch (cause) {
      if (!isIgnorablePathError(cause)) throw cause
      try {
        result.add(await resolvePotentialFile(normalized))
      } catch {
        // 断链或父目录不可读时保留原始规范化路径拒绝项。
      }
    }
  }
  return [...result]
}

export type ExistingSensitivePaths = {
  directories: string[]
  files: string[]
}

/** 仅返回磁盘上实际存在的宿主机敏感路径（用于 bwrap 挂载遮罩）。 */
export async function existingHostCredentialPaths(
  home = homedir(),
  platform: NodeJS.Platform = process.platform,
): Promise<ExistingSensitivePaths> {
  const { directories, files } = hostCredentialPaths(home, platform)
  const existingDirs = new Set<string>()
  const existingFiles = new Set<string>()
  for (const target of [...directories, ...files]) {
    try {
      const entry = await lstat(target)
      const resolved = entry.isSymbolicLink() ? await realpath(target) : target
      const info = entry.isSymbolicLink() ? await stat(resolved) : entry
      if (info.isDirectory()) existingDirs.add(resolved)
      else if (info.isFile()) existingFiles.add(resolved)
    } catch (cause) {
      if (!isIgnorablePathError(cause)) throw cause
    }
  }
  return { directories: [...existingDirs], files: [...existingFiles] }
}

export type ExistingWorkspaceSensitivePaths = {
  gitHooksDir?: string
  gitConfigFile?: string
  envFiles: string[]
  envDirs: string[]
}

/** 收集工作区内已存在的 `.git/hooks`、`.git/config` 与非示例 `.env*` 路径。 */
export async function existingWorkspaceSensitivePaths(
  cwd: string,
  platform: NodeJS.Platform = process.platform,
): Promise<ExistingWorkspaceSensitivePaths> {
  const { gitHooksDir, gitConfigFile } = workspaceTamperPaths(cwd)
  let resolvedHooks: string | undefined
  let resolvedConfig: string | undefined
  try {
    const info = await lstat(gitHooksDir)
    const actual = info.isSymbolicLink() ? await realpath(gitHooksDir) : gitHooksDir
    if ((info.isSymbolicLink() ? await stat(actual) : info).isDirectory()) resolvedHooks = actual
  } catch (cause) {
    if (!isIgnorablePathError(cause)) throw cause
  }
  try {
    const info = await lstat(gitConfigFile)
    const actual = info.isSymbolicLink() ? await realpath(gitConfigFile) : gitConfigFile
    if ((info.isSymbolicLink() ? await stat(actual) : info).isFile()) resolvedConfig = actual
  } catch (cause) {
    if (!isIgnorablePathError(cause)) throw cause
  }

  const envFiles = new Set<string>()
  const envDirs = new Set<string>()
  try {
    for (const entry of await readdir(cwd, { withFileTypes: true })) {
      if (!isWorkspaceEnvFile(entry.name, platform)) continue
      const target = path.join(cwd, entry.name)
      try {
        const info = entry.isSymbolicLink() ? await stat(target) : entry
        if (info.isDirectory()) envDirs.add(entry.isSymbolicLink() ? await realpath(target) : target)
        else if (info.isFile()) envFiles.add(entry.isSymbolicLink() ? await realpath(target) : target)
      } catch (cause) {
        if (!isIgnorablePathError(cause)) throw cause
      }
    }
  } catch (cause) {
    if (!isIgnorablePathError(cause)) throw cause
  }

  return {
    gitHooksDir: resolvedHooks,
    gitConfigFile: resolvedConfig,
    envFiles: [...envFiles],
    envDirs: [...envDirs],
  }
}

/** 规范化单次 ExecutionGrant 例外路径，过滤与宿主私有资产重叠的路径，识别目录与文件。 */
export async function resolveGrantTargets(paths: readonly string[] | undefined, dataRoot?: string) {
  if (!paths?.length) return []
  const resolved = new Set<string>()
  for (const input of paths) {
    if (!input) continue
    try {
      resolved.add(await resolvePotentialFile(input))
    } catch (cause) {
      if (!isIgnorablePathError(cause)) throw cause
      resolved.add(path.resolve(input))
    }
  }
  const privateTargets = dataRoot
    ? (() => {
        const { directories, files } = privateHostPaths(dataRoot)
        return [...directories, ...files]
      })()
    : []
  const targets: Array<{ path: string; exists: boolean; isDirectory: boolean }> = []
  for (const target of resolved) {
    if (privateTargets.some((blocked) => isWithin(blocked, target) || isWithin(target, blocked))) continue
    try {
      const info = await stat(target)
      targets.push({ path: target, exists: true, isDirectory: info.isDirectory() })
    } catch (cause) {
      if (!isIgnorablePathError(cause)) throw cause
      targets.push({ path: target, exists: false, isDirectory: false })
    }
  }
  return targets
}
