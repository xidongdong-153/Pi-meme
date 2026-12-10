import { readdir } from 'node:fs/promises'
import path from 'node:path'
import {
  STORAGE_LAYOUT_FORMAT,
  STORAGE_LAYOUT_VERSION,
  storageLayoutRelativePaths as layout,
  type StorageLayoutManifest,
} from '@pi-meme/contracts/storage-paths'
import { optionalStat, readJson, writeJson } from './files'

function unsupported(root: string) {
  return new Error(
    `数据目录不是受支持的 Pi meme v${STORAGE_LAYOUT_VERSION} 布局：${root}。本次更新不迁移旧目录，请通过 PI_MEME_HOME 指定新的空目录；原文件不会更改`,
  )
}

/** 加锁前只读识别；首次启动也可能看到另一 Host 刚创建的 runtime 或锁。 */
export async function inspectStorageManifest(root: string): Promise<'empty' | 'current'> {
  const entries: string[] = await readdir(root).catch((cause: NodeJS.ErrnoException) => {
    if (cause.code === 'ENOENT') return []
    throw cause
  })
  if (entries.includes('storage.json')) throw unsupported(root)
  const runtime = path.join(root, layout.runtimeDirectory)
  const directory = await optionalStat(runtime)
  if (directory && !directory.isDirectory()) throw new Error(`运行态路径不是实体目录：${runtime}`)
  const file = path.join(root, layout.manifestFile)
  const info = await optionalStat(file)
  if (info) {
    if (!info.isFile() || info.size > 4096) throw unsupported(root)
    let manifest: StorageLayoutManifest | undefined
    try {
      manifest = await readJson<StorageLayoutManifest>(file)
    } catch (cause) {
      throw new Error(`数据目录清单无法读取：${file}；不会重置或升级原目录`, { cause })
    }
    if (manifest?.format !== STORAGE_LAYOUT_FORMAT || manifest.version !== STORAGE_LAYOUT_VERSION)
      throw unsupported(root)
    return 'current'
  }
  if (entries.some((name) => name !== '.DS_Store' && name !== layout.runtimeDirectory)) throw unsupported(root)
  if (directory) {
    const names = await readdir(runtime)
    if (
      names.some((name) => name !== path.basename(layout.hostLockFile) && !/^\.storage-[\da-f-]{36}\.tmp$/i.test(name))
    )
      throw unsupported(root)
  }
  return 'empty'
}

/** 仅在持有 runtime/host.lock 后初始化，已存在的清单不重写。 */
export async function ensureStorageManifest(root: string) {
  if ((await inspectStorageManifest(root)) === 'current') return
  await writeJson(path.join(root, layout.manifestFile), {
    format: STORAGE_LAYOUT_FORMAT,
    version: STORAGE_LAYOUT_VERSION,
  } satisfies StorageLayoutManifest)
}
