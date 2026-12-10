import { createHash } from 'node:crypto'
import { mkdir, open, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { storageLayoutRelativePaths } from '@pi-meme/contracts/storage-paths'

export type SwarmStorePosition = {
  fileBytes?: number
  committedBytes: number
}

type StoredFrame = {
  format: 1
  rootKey: string
  transactions: unknown[]
}

const checksumBytes = 64
const newline = 10

function checksum(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

function decodeFrame(frame: Buffer, rootKey: string): StoredFrame {
  const payload = frame.subarray(checksumBytes + 1)
  if (frame[checksumBytes] !== 32 || frame.subarray(0, checksumBytes).toString() !== checksum(payload)) {
    throw new Error('Swarm 日志校验失败')
  }
  const parsed = JSON.parse(payload.toString('utf8')) as Partial<StoredFrame> | null
  if (
    parsed?.format !== 1 ||
    parsed.rootKey !== rootKey ||
    !Array.isArray(parsed.transactions) ||
    !parsed.transactions.length
  ) {
    throw new Error('Swarm 日志格式或会话身份不一致')
  }
  return { format: 1, rootKey, transactions: parsed.transactions }
}

async function syncDirectory(directory: string): Promise<void> {
  if (process.platform === 'win32') return
  const handle = await open(directory, 'r')
  try {
    await handle.sync()
  } finally {
    await handle.close()
  }
}

/** One append-only journal per root under the Host's data-directory lock. */
export class SwarmStore {
  private readonly directory: string
  private preparing?: Promise<void>

  constructor(private readonly dataRoot: string) {
    this.directory = path.join(dataRoot, storageLayoutRelativePaths.swarmRootsDirectory)
  }

  private filename(rootKey: string): string {
    return path.join(this.directory, `${checksum(rootKey)}.journal`)
  }

  private prepare(): Promise<void> {
    return (this.preparing ??= (async () => {
      await mkdir(this.directory, { recursive: true, mode: 0o700 })
      await syncDirectory(path.dirname(this.directory))
      await syncDirectory(path.join(this.dataRoot, storageLayoutRelativePaths.stateDirectory))
      await syncDirectory(path.join(this.dataRoot, storageLayoutRelativePaths.runtimeDirectory))
      await syncDirectory(this.dataRoot)
    })().catch((cause: unknown) => {
      this.preparing = undefined
      throw cause
    }))
  }

  async load(rootKey: string): Promise<{ position: SwarmStorePosition; transactions: unknown[] }> {
    let content: Buffer
    try {
      content = await readFile(this.filename(rootKey))
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === 'ENOENT') {
        return { position: { committedBytes: 0 }, transactions: [] }
      }
      throw cause
    }
    const transactions: unknown[] = []
    let committedBytes = 0
    let end = content.indexOf(newline, committedBytes)
    while (end !== -1) {
      const frame = decodeFrame(content.subarray(committedBytes, end), rootKey)
      for (const transaction of frame.transactions) transactions.push(transaction)
      committedBytes = end + 1
      end = content.indexOf(newline, committedBytes)
    }
    // A killed Host can leave a final frame without its terminating newline.
    return { position: { fileBytes: content.length, committedBytes }, transactions }
  }

  async append(
    rootKey: string,
    position: SwarmStorePosition,
    transactions: readonly unknown[],
  ): Promise<SwarmStorePosition> {
    const payload = JSON.stringify({ format: 1, rootKey, transactions })
    const frame = Buffer.from(`${checksum(payload)} ${payload}\n`, 'utf8')
    await this.prepare()
    const handle = await open(this.filename(rootKey), position.fileBytes === undefined ? 'wx+' : 'r+', 0o600)
    let changed = false
    try {
      const { size } = await handle.stat()
      if (size !== (position.fileBytes ?? 0)) throw new Error('Swarm 日志在提交前发生变化')
      if (position.committedBytes === 0) await syncDirectory(this.directory)
      changed = true
      if (position.committedBytes !== size) await handle.truncate(position.committedBytes)
      let written = 0
      while (written < frame.length) {
        const { bytesWritten } = await handle.write(
          frame,
          written,
          frame.length - written,
          position.committedBytes + written,
        )
        if (bytesWritten === 0) throw new Error('Swarm 日志写入未完成')
        written += bytesWritten
      }
      await handle.sync()
      const committedBytes = position.committedBytes + frame.length
      return { fileBytes: committedBytes, committedBytes }
    } catch (cause) {
      if (changed) {
        try {
          await handle.truncate(position.committedBytes)
          await handle.sync()
        } catch (rollbackError) {
          throw new AggregateError([cause, rollbackError], 'Swarm 日志写入与回退失败')
        }
      }
      throw cause
    } finally {
      await handle.close()
    }
  }

  async sync(rootKey: string): Promise<void> {
    const handle = await open(this.filename(rootKey), 'r+')
    try {
      await handle.sync()
      await syncDirectory(this.directory)
    } finally {
      await handle.close()
    }
  }

  async remove(rootKey: string): Promise<void> {
    try {
      await rm(this.filename(rootKey))
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return
      throw cause
    }
    await syncDirectory(this.directory)
  }
}
