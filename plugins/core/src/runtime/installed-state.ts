import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import path from 'node:path'
import type { PluginManifest } from '../sdk/plugin'

export const installedStateFormat = 'pi-meme-plugins' as const

export type InstalledPluginRecord = {
  id: string
  name: string
  version: string
  description?: string
  installPath: string
  enabled: boolean
  manifest: PluginManifest
  installedAt: string
}

export type InstalledState = {
  format: typeof installedStateFormat
  records: InstalledPluginRecord[]
}

export function createInstalledState(records: InstalledPluginRecord[] = []): InstalledState {
  return { format: installedStateFormat, records }
}

function isValidRecord(value: unknown): value is InstalledPluginRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const item = value as Record<string, unknown>
  return (
    typeof item.id === 'string' &&
    item.id.length > 0 &&
    typeof item.name === 'string' &&
    item.name.length > 0 &&
    typeof item.version === 'string' &&
    item.version.length > 0 &&
    (item.description === undefined || typeof item.description === 'string') &&
    typeof item.installPath === 'string' &&
    item.installPath.length > 0 &&
    typeof item.enabled === 'boolean' &&
    typeof item.installedAt === 'string' &&
    Boolean(item.manifest && typeof item.manifest === 'object' && !Array.isArray(item.manifest))
  )
}

export async function readInstalledState(filePath: string): Promise<InstalledState> {
  let source: string
  try {
    source = await readFile(filePath, 'utf8')
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === 'ENOENT') {
      return createInstalledState()
    }
    throw cause
  }
  const parsed: unknown = JSON.parse(source)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('已安装插件清单格式无效')
  }
  const state = parsed as Record<string, unknown>
  if (state.format !== installedStateFormat || !Array.isArray(state.records)) {
    throw new Error('已安装插件清单格式不受支持')
  }
  const seen = new Set<string>()
  const records: InstalledPluginRecord[] = []
  for (const item of state.records) {
    if (!isValidRecord(item)) {
      throw new Error('已安装插件记录字段无效')
    }
    if (seen.has(item.id)) {
      throw new Error(`已安装插件 ID 重复：${item.id}`)
    }
    seen.add(item.id)
    records.push(item)
  }
  return { format: installedStateFormat, records }
}

/** 先同步写入临时文件，再原子替换目标清单；非 Windows 平台同步父目录。 */
export async function writeInstalledState(filePath: string, state: InstalledState): Promise<void> {
  const dir = path.dirname(filePath)
  await mkdir(dir, { recursive: true })
  const temporary = path.join(dir, `installed-${randomUUID()}.tmp`)
  try {
    const file = await open(temporary, 'wx', 0o600)
    try {
      await file.writeFile(JSON.stringify(state, null, 2))
      await file.sync()
    } finally {
      await file.close()
    }
    await rename(temporary, filePath)
    if (process.platform !== 'win32') {
      const parent = await open(dir, 'r')
      try {
        await parent.sync()
      } finally {
        await parent.close()
      }
    }
  } finally {
    await rm(temporary, { force: true })
  }
}
