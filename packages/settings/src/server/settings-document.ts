import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import path from 'node:path'

type PublishFile = (file: string, contents: string, beforeRename: () => Promise<void>) => Promise<void>

function fingerprint(bytes: string | Buffer | null) {
  return bytes === null ? null : createHash('sha256').update(bytes).digest('hex')
}

/** 每份文档单独记录最后一次成功读取的内容；一份损坏不阻塞另一份。 */
export class SettingsDocument {
  private revision?: string | null
  error?: string
  readonly file: string

  constructor(
    private readonly root: string,
    relative: string,
    private readonly label: string,
    private readonly publish: PublishFile,
  ) {
    this.file = path.join(root, relative)
  }

  get hasSnapshot() {
    return this.revision !== undefined
  }

  private async bytes() {
    try {
      const root = await realpath(this.root)
      let directory = root
      for (const part of path.relative(this.root, path.dirname(this.file)).split(path.sep).filter(Boolean)) {
        directory = path.join(directory, part)
        if (!(await lstat(directory)).isDirectory()) throw new Error(`${this.label}目录不能是符号链接`)
      }
      const file = path.join(directory, path.basename(this.file))
      const before = await lstat(file)
      if (!before.isFile()) throw new Error(`${this.label}必须是普通文件，不能使用符号链接`)
      const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
      try {
        const stat = await handle.stat()
        if (
          !stat.isFile() ||
          stat.ino !== before.ino ||
          stat.dev !== before.dev ||
          (await realpath(directory)) !== directory
        )
          throw new Error(`${this.label}在读取期间被替换`)
        return await handle.readFile()
      } finally {
        await handle.close()
      }
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw cause
    }
  }

  async load<T>(parse: (value: unknown) => T, missing: () => T) {
    try {
      const bytes = await this.bytes()
      if (bytes === null && this.revision != null) throw new Error('文件已消失，请恢复后重新读取')
      const value =
        bytes === null ? missing() : parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
      this.revision = fingerprint(bytes)
      this.error = undefined
      return value
    } catch (cause) {
      this.error = `${this.label}已保护，不会覆盖；请修复后重新读取：${String(cause)}`
      return undefined
    }
  }

  async assertWritable() {
    if (this.error || this.revision === undefined) throw new Error(this.error ?? `${this.label}尚未读取`)
    try {
      if (fingerprint(await this.bytes()) !== this.revision)
        throw new Error(`${this.label}已被外部修改，请重新读取后保存；当前修改仍保留`)
    } catch (cause) {
      this.error = String(cause)
      throw cause
    }
  }

  async save(value: unknown) {
    await this.assertWritable()
    const raw = `${JSON.stringify(value, null, 2)}\n`
    await this.publish(this.file, raw, () => this.assertWritable())
    this.revision = fingerprint(raw)
  }
}
