import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath, rm } from 'node:fs/promises'
import path from 'node:path'
import { storageLayoutRelativePaths as layout } from '@pi-meme/contracts/storage-paths'
import { writeAtomicFile } from '@pi-meme/pi-runtime/config-file'
import { assertDesktopInstructionPath } from '@pi-meme/pi-runtime/sdk/context-files'
import type {
  InstructionFile,
  InstructionKind,
  InstructionsSnapshot,
  SaveInstruction,
} from '@pi-meme/contracts/settings'

const filenames: Record<InstructionKind, string> = {
  agents: layout.agentsFile,
  'append-system': layout.appendSystemFile,
  system: layout.systemFile,
}

async function optionalStat(file: string) {
  try {
    return await lstat(file)
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause
    return undefined
  }
}

async function resolveInstruction(file: string): Promise<string> {
  if (await optionalStat(file)) return realpath(file)
  return path.join(await resolveInstruction(path.dirname(file)), path.basename(file))
}

async function readInstruction(
  root: string,
  kind: InstructionKind,
  dataRoot: string,
  project: boolean,
): Promise<InstructionFile> {
  const directory = await realpath(root)
  const override = path.join(directory, layout.agentsOverrideFile)
  const filename =
    kind === 'agents' && (await optionalStat(override))
      ? override
      : path.join(directory, project && kind !== 'agents' ? '.pi' : '', filenames[kind])
  const target = await resolveInstruction(filename)
  assertDesktopInstructionPath(directory, target, dataRoot)
  const before = await optionalStat(target)
  let content = ''
  if (before) {
    if (!before.isFile()) throw new Error(`指令路径必须是普通文件：${target}`)
    const handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    try {
      const stat = await handle.stat()
      if (!stat.isFile() || stat.dev !== before.dev || stat.ino !== before.ino || (await realpath(filename)) !== target)
        throw new Error('指令文件在读取期间被替换')
      content = await handle.readFile('utf8')
    } finally {
      await handle.close()
    }
  }
  return {
    path: target,
    exists: Boolean(before),
    content,
    revision: createHash('sha256')
      .update(JSON.stringify([target, Boolean(before), content]))
      .digest('hex'),
  }
}

export function parseSaveInstruction(value: unknown): SaveInstruction {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('指令保存参数无效')
  const input = value as SaveInstruction
  if (
    typeof input.kind !== 'string' ||
    !Object.hasOwn(filenames, input.kind) ||
    (input.content !== null && typeof input.content !== 'string') ||
    typeof input.revision !== 'string' ||
    !/^[a-f0-9]{64}$/.test(input.revision) ||
    Object.keys(input).some((key) => !['kind', 'content', 'revision'].includes(key))
  )
    throw new Error('指令保存参数必须包含有效的类型、正文和文件版本')
  return input
}

export class InstructionsStore {
  private readonly root: string
  private writes: Promise<void> = Promise.resolve()

  constructor(dataRoot: string) {
    if (!dataRoot || typeof dataRoot !== 'string') throw new Error('InstructionsStore 必须提供有效的数据目录')
    this.root = path.resolve(dataRoot)
  }

  async hostFile(kind: InstructionKind) {
    const root = await realpath(this.root)
    return readInstruction(root, kind, root, false)
  }

  async snapshot(cwd: string): Promise<InstructionsSnapshot> {
    const root = await realpath(this.root)
    const entries = await Promise.all(
      (Object.keys(filenames) as InstructionKind[]).map(async (kind) => {
        const host = await this.hostFile(kind)
        const projectFile = await readInstruction(cwd, kind, root, true)
        const project = projectFile.exists ? projectFile : null
        const effective = project
          ? kind === 'agents' && host.exists
            ? 'combined'
            : 'project'
          : host.exists
            ? 'host'
            : 'default'
        return { kind, host, project, effective } as const
      }),
    )
    return { entries, cwd }
  }

  save(input: SaveInstruction) {
    const next = this.writes.then(() => this.saveNow(input))
    this.writes = next.catch(() => {})
    return next
  }

  private async saveNow(input: SaveInstruction) {
    const assertCurrent = async () => {
      const current = await this.hostFile(input.kind)
      if (current.revision !== input.revision)
        throw new Error('指令文件已被其他操作修改，请重新读取后再保存；当前草稿仍保留')
      return current
    }
    const current = await assertCurrent()
    if (input.content === null) {
      if (current.exists) await rm(current.path)
      return
    }
    await writeAtomicFile(current.path, input.content, path.join(this.root, layout.tmpDirectory), async () => {
      await assertCurrent()
    })
  }
}
