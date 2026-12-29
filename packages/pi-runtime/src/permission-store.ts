import { mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  defaultPermissionPreset,
  isPermissionPreset,
  isPermissionRevision,
  normalizePermissionPreset,
  type PermissionPreset,
  type PermissionRule,
  type SessionPermissionState,
} from '@pi-meme/contracts/permissions'

function normalizeSessionPermissionState(value: unknown): SessionPermissionState | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  let presetOverride: PermissionPreset | undefined
  if (record.presetOverride !== undefined) {
    presetOverride = normalizePermissionPreset(record.presetOverride)
    if (!presetOverride) return undefined
  }
  if (!Array.isArray(record.sessionRules)) return undefined
  if (!isPermissionRevision(record.revision)) return undefined
  return {
    ...(presetOverride ? { presetOverride } : {}),
    sessionRules: record.sessionRules as PermissionRule[],
    revision: record.revision,
  }
}

/**
 * 持久化会话权限状态到 `runtime/state/session-permissions.json`。
 * 支持 `presetOverride`、`sessionRules` 与一键清除会话规则。写入串行执行，失败不更新内存记录。
 */
export class PermissionStore {
  private records: Record<string, SessionPermissionState> = {}
  private loaded?: Promise<void>
  private writes: Promise<void> = Promise.resolve()

  constructor(private readonly file?: string) {}

  private load() {
    return (this.loaded ??= (async () => {
      if (!this.file) return
      let contents: string
      try {
        contents = await readFile(this.file, 'utf8')
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return
        throw cause
      }
      const data: unknown = JSON.parse(contents)
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('会话权限记录无效')
      for (const [key, value] of Object.entries(data)) {
        const normalized = normalizeSessionPermissionState(value)
        if (!path.isAbsolute(key) || !normalized) throw new Error('会话权限记录无效')
        this.records[key] = normalized
      }
    })())
  }

  private async key(sessionFile: string) {
    try {
      return await realpath(sessionFile)
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause
      return path.join(await realpath(path.dirname(sessionFile)), path.basename(sessionFile))
    }
  }

  private async persist(next: Record<string, SessionPermissionState>) {
    if (this.file) {
      await mkdir(path.dirname(this.file), { recursive: true })
      const temporary = `${this.file}.${randomUUID()}.tmp`
      try {
        await writeFile(temporary, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
        await rename(temporary, this.file)
      } finally {
        await rm(temporary, { force: true })
      }
    }
    this.records = next
  }

  async canonicalKey(sessionFile: string): Promise<string> {
    return this.key(sessionFile)
  }

  async savedState(sessionFile: string): Promise<SessionPermissionState | undefined> {
    await this.load()
    const state = this.records[await this.key(sessionFile)]
    return state ? structuredClone(state) : undefined
  }

  async savedMode(sessionFile: string): Promise<PermissionPreset | undefined> {
    return (await this.savedState(sessionFile))?.presetOverride
  }

  async get(sessionFile: string): Promise<PermissionPreset> {
    return (await this.savedMode(sessionFile)) ?? defaultPermissionPreset
  }

  async getSessionRules(sessionFile: string): Promise<PermissionRule[]> {
    return (await this.savedState(sessionFile))?.sessionRules ?? []
  }

  async remove(keysOrFiles: string[]): Promise<string[]> {
    if (!keysOrFiles.length) return []
    let deleted: string[] = []
    const write = this.writes.then(async () => {
      await this.load()
      const targets = new Set<string>()
      for (const item of keysOrFiles) {
        targets.add(item)
        try {
          targets.add(await this.key(item))
        } catch {
          // 若文件/目录已删除，直接以传入的 key 进行比对
        }
      }
      const next = { ...this.records }
      const removed: string[] = []
      for (const key of Object.keys(next)) {
        if (targets.has(key)) {
          delete next[key]
          removed.push(key)
        }
      }
      if (!removed.length) return
      await this.persist(next)
      deleted = removed
    })
    this.writes = write.catch(() => {})
    await write
    return deleted
  }

  async set(sessionFile: string, preset: PermissionPreset) {
    if (!isPermissionPreset(preset)) throw new Error('Agent 权限无效')
    const write = this.writes.then(async () => {
      await this.load()
      const key = await this.key(sessionFile)
      const current = this.records[key]
      if (current?.presetOverride === preset) return
      const nextState: SessionPermissionState = {
        presetOverride: preset,
        sessionRules: current?.sessionRules ?? [],
        revision: (current?.revision ?? 0) + 1,
      }
      await this.persist({ ...this.records, [key]: nextState })
    })
    this.writes = write.catch(() => {})
    return write
  }

  /** 清除会话级档位覆写（保留已持久化的 `sessionRules`），使会话重新继承项目或 Host 默认档位。 */
  async clearPresetOverride(sessionFile: string): Promise<SessionPermissionState> {
    let result!: SessionPermissionState
    const write = this.writes.then(async () => {
      await this.load()
      const key = await this.key(sessionFile)
      const current = this.records[key]
      if (!current || current.presetOverride === undefined) {
        result = current ? structuredClone(current) : { sessionRules: [], revision: 0 }
        return
      }
      const nextState: SessionPermissionState = {
        sessionRules: current.sessionRules,
        revision: current.revision + 1,
      }
      await this.persist({ ...this.records, [key]: nextState })
      result = structuredClone(nextState)
    })
    this.writes = write.catch(() => {})
    await write
    return result
  }

  async addSessionRule(sessionFile: string, rule: PermissionRule): Promise<SessionPermissionState> {
    let result!: SessionPermissionState
    const write = this.writes.then(async () => {
      await this.load()
      const key = await this.key(sessionFile)
      const current = this.records[key]
      const duplicate = current?.sessionRules.some(
        (existing) =>
          existing.action === rule.action &&
          existing.kind === rule.kind &&
          existing.target === rule.target &&
          existing.matchMode === rule.matchMode,
      )
      if (duplicate && current) {
        result = structuredClone(current)
        return
      }
      const nextState: SessionPermissionState = {
        ...(current?.presetOverride ? { presetOverride: current.presetOverride } : {}),
        sessionRules: [...(current?.sessionRules ?? []), rule],
        revision: (current?.revision ?? 0) + 1,
      }
      await this.persist({ ...this.records, [key]: nextState })
      result = structuredClone(nextState)
    })
    this.writes = write.catch(() => {})
    await write
    return result
  }

  async clearSessionRules(sessionFile: string): Promise<SessionPermissionState> {
    let result!: SessionPermissionState
    const write = this.writes.then(async () => {
      await this.load()
      const key = await this.key(sessionFile)
      const current = this.records[key]
      if (!current || !current.sessionRules.length) {
        result = current ? structuredClone(current) : { sessionRules: [], revision: 0 }
        return
      }
      const nextState: SessionPermissionState = {
        ...(current.presetOverride ? { presetOverride: current.presetOverride } : {}),
        sessionRules: [],
        revision: current.revision + 1,
      }
      await this.persist({ ...this.records, [key]: nextState })
      result = structuredClone(nextState)
    })
    this.writes = write.catch(() => {})
    await write
    return result
  }
}
