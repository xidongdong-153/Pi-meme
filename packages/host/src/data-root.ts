import { chmod, lstat, mkdir, readFile, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import lockfile from 'proper-lockfile'
import { windowsMounts } from '@pi-meme/pi-runtime/sdk/linux-sandbox'
import { isWithin, resolvePotentialFile } from '@pi-meme/pi-runtime/sdk/private-host-files'
import {
  defaultHomeRelativePath,
  nativePiAgentHomeRelativePath,
  storageLayoutRelativePaths as layout,
} from '@pi-meme/contracts/storage-paths'
import { physicalPath, readJson } from './storage/files'
import { ensureStorageManifest, inspectStorageManifest } from './storage/manifest'

export const relocatedMarker = layout.relocatedMarkerFile
export const storageOwnerFile = layout.storageJobFile

export async function assertActiveDataRoot(root: string) {
  if (await physicalPath(root, relocatedMarker))
    throw new Error(`此数据目录已迁移或正在维护，不能启动服务：${root}。请通过 Desktop 查看当前目录或完成维护`)
  const file = await physicalPath(root, storageOwnerFile)
  if (!file) return
  const job = await readJson<{ version?: number; stage?: string; target?: string; hostId?: string }>(file)
  if (
    job?.version !== 1 ||
    job.stage !== 'committed' ||
    job.target !== (await realpath(root)) ||
    job.hostId !== (await readFile(path.join(root, layout.hostIdFile), 'utf8')).trim()
  )
    throw new Error('此目录是尚未提交或身份不符的换根副本，请通过 Desktop 完成维护后使用')
}

export function defaultHomeDirectory(home = homedir()) {
  return path.join(home, defaultHomeRelativePath)
}

export function hostDataRoot(value = process.env.PI_MEME_HOME) {
  if (value !== undefined && !value.trim()) throw new Error('PI_MEME_HOME 不能为空')
  return path.resolve(value ?? defaultHomeDirectory())
}

export async function assertDataRootLocation(root: string) {
  const requested = path.resolve(root)
  const native = path.join(homedir(), nativePiAgentHomeRelativePath)
  const [resolved, physicalNative] = await Promise.all([resolvePotentialFile(requested), resolvePotentialFile(native)])
  const overlap = (a: string, b: string) => isWithin(a, b) || isWithin(b, a)
  if (overlap(requested, native) || overlap(resolved, physicalNative))
    throw new Error('Pi meme 的数据目录必须与原生 Pi 的 ~/.pi/agent 完全分离，不能使用该目录、其祖先或子目录')
  if (process.platform === 'linux') {
    const drives = windowsMounts(await readFile('/proc/self/mountinfo', 'utf8'))
    if (drives.some((drive) => isWithin(drive, resolved)))
      throw new Error('应用数据目录必须位于 Linux 文件系统，请将 PI_MEME_HOME 移入 Linux 用户目录')
  }
}

async function privateDirectory(directory: string) {
  await mkdir(directory, { mode: 0o700 }).catch((cause: NodeJS.ErrnoException) => {
    if (cause.code !== 'EEXIST') throw cause
  })
  const info = await lstat(directory)
  if (!info.isDirectory()) throw new Error(`私有运行态路径不是实体目录：${directory}`)
  if (process.platform !== 'win32' && (info.mode & 0o777) !== 0o700) await chmod(directory, 0o700)
}

/** 已识别的 v3 根或已验证归属的换根目标使用同一把锁。 */
export async function acquireStorageLock(root: string) {
  await assertDataRootLocation(root)
  await mkdir(root, { recursive: true, mode: 0o700 })
  await privateDirectory(path.join(root, layout.runtimeDirectory))
  try {
    return await lockfile.lock(root, {
      lockfilePath: path.join(root, layout.hostLockFile),
      stale: 30000,
      update: 5000,
      retries: 0,
    })
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === 'ELOCKED')
      throw Object.assign(new Error(`此数据目录已有服务：${root}`, { cause }), { code: 'ELOCKED' })
    throw cause
  }
}

export async function lockDataRoot(root: string) {
  await inspectStorageManifest(root)
  const release = await acquireStorageLock(root)
  try {
    await assertActiveDataRoot(root)
    await ensureStorageManifest(root)
    for (const directory of [
      layout.authDirectory,
      layout.tmpDirectory,
      layout.stateDirectory,
      layout.cacheDirectory,
      layout.logsDirectory,
    ])
      await privateDirectory(path.join(root, directory))
    return release
  } catch (cause) {
    await release()
    throw cause
  }
}
