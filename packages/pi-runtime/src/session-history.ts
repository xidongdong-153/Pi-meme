import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import type { SessionHistoryData, SessionWindow } from '@pi-meme/contracts/sessions'
import { projectSessionWindow } from '@pi-meme/contracts/session-window'
import { loadPiSdk, getPiVersion } from './sdk/load'
import { projectSessionHistory } from './history-projection'
import {
  readIndexedSessionHistory,
  readIndexedBranchMessage,
  readIndexedBranchUserEntries,
  invalidateHistoryIndex,
  prefetchHistoryIndex,
} from './session-history-index'

export type { SessionHistoryData } from '@pi-meme/contracts/sessions'

const cache = new Map<string, { mtime: number; ctime: number; size: number; data: SessionHistoryData }>()
const pending = new Map<string, Promise<SessionHistoryData>>()
const revisions = new Map<string, number>()
export function invalidateSessionHistory(paths: string[]) {
  for (const path of paths) {
    cache.delete(path)
    pending.delete(path)
    revisions.set(path, (revisions.get(path) ?? 0) + 1)
    invalidateHistoryIndex(path)
  }
}

export async function readSessionHistory(
  filePath: string,
  window?: SessionWindow,
  cacheDirectory?: string,
): Promise<SessionHistoryData> {
  if (window) {
    projectSessionWindow({ messages: [] }, { ...window, before: undefined, from: undefined })
    return readIndexedSessionHistory(filePath, window, cacheDirectory, () => readSessionHistory(filePath))
  }
  const inFlight = pending.get(filePath)
  if (inFlight) return inFlight
  const revision = revisions.get(filePath) ?? 0
  const request = (async () => {
    const before = await stat(filePath)
    const cached = cache.get(filePath)
    if (cached && cached.mtime === before.mtimeMs && cached.ctime === before.ctimeMs && cached.size === before.size) {
      cache.delete(filePath)
      cache.set(filePath, cached)
      return cached.data
    }
    const { parseSessionEntries, migrateSessionEntries } = await loadPiSdk()
    const entries = parseSessionEntries(await readFile(filePath, 'utf8'))
    const header = entries.find((entry) => entry.type === 'session')
    if (!header?.cwd) throw new Error('会话文件缺少工作目录')
    // 只迁移内存副本，不使用会改写旧文件的 SessionManager.open。
    migrateSessionEntries(entries)
    const data = await projectSessionHistory(filePath, entries)
    const after = await stat(filePath)
    data.historyRevision = createHash('sha256')
      .update(`6:${getPiVersion()}:${before.dev}:${before.ino}:${before.size}:${before.mtimeMs}:${before.ctimeMs}`)
      .digest('hex')
    data.historyDetails = 'complete'
    data.totalMessages = data.messages.length
    if (
      revision === (revisions.get(filePath) ?? 0) &&
      before.mtimeMs === after.mtimeMs &&
      before.ctimeMs === after.ctimeMs &&
      before.size === after.size
    ) {
      cache.delete(filePath)
      if (cache.size >= 20) cache.delete(cache.keys().next().value!)
      cache.set(filePath, { mtime: before.mtimeMs, ctime: before.ctimeMs, size: before.size, data })
    }
    return data
  })()
  pending.set(filePath, request)
  try {
    return await request
  } finally {
    if (pending.get(filePath) === request) pending.delete(filePath)
  }
}

/** Explicit entry reads parse an in-memory copy and never open a writable SessionManager. */
export async function readSessionEntry(filePath: string, entryId: string) {
  const { parseSessionEntries, migrateSessionEntries } = await loadPiSdk()
  const before = await stat(filePath)
  const entries = parseSessionEntries(await readFile(filePath, 'utf8'))
  migrateSessionEntries(entries)
  const after = await stat(filePath)
  if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs)
    throw new Error('会话历史已变化，请重新读取条目')
  const entry = entries.find((item) => item.type !== 'session' && item.id === entryId)
  if (!entry) throw new Error('原生会话条目不存在')
  return structuredClone(entry)
}

export async function readSessionBranchMessage(filePath: string, entryId: string, cacheDirectory: string) {
  return readIndexedBranchMessage(filePath, entryId, cacheDirectory, () => readSessionHistory(filePath))
}

/** 冷旧格式回退复用完整历史缓存；常规路径仅读取已有索引。 */
export async function readSessionBranchUserEntries(filePath: string, cacheDirectory: string) {
  return readIndexedBranchUserEntries(filePath, cacheDirectory, () => readSessionHistory(filePath))
}

export async function prefetchSessionHistory(filePath: string, cacheDirectory: string): Promise<void> {
  try {
    await prefetchHistoryIndex(filePath, cacheDirectory)
  } catch {
    // 悬停预读失败时，点击会话仍会重新读取并显示错误。
  }
}
