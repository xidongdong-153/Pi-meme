import { randomUUID } from 'node:crypto'
import { mkdir, open, rename, rm } from 'node:fs/promises'
import path from 'node:path'
import { storageLayoutRelativePaths } from '@pi-meme/contracts/storage-paths'

function stagingPath(directory: string) {
  return path.join(directory, `${randomUUID()}.tmp`)
}

function configStagingDirectory(file: string) {
  return path.join(path.dirname(file), storageLayoutRelativePaths.tmpDirectory)
}

export function configStagingPath(file: string) {
  return stagingPath(configStagingDirectory(file))
}

/** 原子发布根目录配置；即便写入中止，未完成的内容也不会出现在公开目录。 */
export function writeConfigFile(
  file: string,
  content: string | Uint8Array,
  beforeRename?: (stagedFile: string) => void | Promise<void>,
) {
  return writeAtomicFile(file, content, configStagingDirectory(file), beforeRename)
}

export async function writeAtomicFile(
  file: string,
  content: string | Uint8Array,
  temporaryDirectory: string,
  beforeRename?: (stagedFile: string) => void | Promise<void>,
) {
  const temporary = stagingPath(temporaryDirectory)
  await mkdir(temporaryDirectory, { recursive: true, mode: 0o700 })
  const handle = await open(temporary, 'wx', 0o600)
  try {
    try {
      await handle.writeFile(content)
      await handle.sync()
    } finally {
      await handle.close()
    }
    if (beforeRename) await beforeRename(temporary)
    await rename(temporary, file)
  } finally {
    await rm(temporary, { force: true })
  }
}
