import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { app, safeStorage } from 'electron'
import type { BrowserPasswordSummary } from '@pi-meme/contracts/browser'

export type SafeStorageAdapter = {
  isEncryptionAvailable: () => boolean
  encryptString: (plainText: string) => Buffer
  decryptString: (encrypted: Buffer) => string
}

type VaultStoredEntry = {
  id: string
  origin: string
  username: string
  password: string
  updatedAt: string
  lastUsedAt?: string
}

type VaultPayload = {
  version: 1
  entries: VaultStoredEntry[]
  ignoredOrigins: string[]
}

const safeProfileIdPattern = /^[\w-]{1,64}$/
const maxUsernameLength = 512
const maxPasswordLength = 4096

const defaultSafeStorageAdapter: SafeStorageAdapter = {
  isEncryptionAvailable: () => safeStorage.isEncryptionAvailable(),
  encryptString: (plainText) => safeStorage.encryptString(plainText),
  decryptString: (encrypted) => safeStorage.decryptString(encrypted),
}

export function normalizeVaultOrigin(raw: string): string | undefined {
  if (typeof raw !== 'string' || !raw) return undefined
  try {
    const parsed = new URL(raw)
    if (parsed.protocol === 'https:') {
      return parsed.hostname ? parsed.origin : undefined
    }
    if (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
      return parsed.origin
    }
    return undefined
  } catch {
    return undefined
  }
}

function toSummary(entry: VaultStoredEntry): BrowserPasswordSummary {
  return {
    id: entry.id,
    origin: entry.origin,
    username: entry.username,
    updatedAt: entry.updatedAt,
    ...(entry.lastUsedAt ? { lastUsedAt: entry.lastUsedAt } : {}),
  }
}

function emptyPayload(): VaultPayload {
  return { version: 1, entries: [], ignoredOrigins: [] }
}

function parsePayload(raw: string): VaultPayload {
  const value = JSON.parse(raw) as unknown
  if (!value || typeof value !== 'object' || (value as { version?: unknown }).version !== 1) {
    throw new Error('密码库格式无效或版本不受支持')
  }
  const record = value as { entries?: unknown; ignoredOrigins?: unknown }
  const entries = Array.isArray(record.entries)
    ? record.entries.filter((item): item is VaultStoredEntry => {
        if (!item || typeof item !== 'object') return false
        const entry = item as Partial<VaultStoredEntry>
        return (
          typeof entry.id === 'string' &&
          typeof entry.origin === 'string' &&
          typeof entry.username === 'string' &&
          typeof entry.password === 'string' &&
          typeof entry.updatedAt === 'string' &&
          (entry.lastUsedAt === undefined || typeof entry.lastUsedAt === 'string')
        )
      })
    : []
  const ignoredOrigins = Array.isArray(record.ignoredOrigins)
    ? record.ignoredOrigins.filter(
        (item): item is string => typeof item === 'string' && Boolean(normalizeVaultOrigin(item)),
      )
    : []
  return { version: 1, entries, ignoredOrigins: [...new Set(ignoredOrigins)] }
}

function sortByRecent(a: VaultStoredEntry, b: VaultStoredEntry): number {
  const left = a.lastUsedAt ?? a.updatedAt
  const right = b.lastUsedAt ?? b.updatedAt
  return right.localeCompare(left)
}

export function createBrowserVault(options?: { baseDir?: string; adapter?: SafeStorageAdapter }) {
  const baseDir = path.resolve(options?.baseDir ?? path.join(app.getPath('userData'), 'browser-vault'))
  const adapter = options?.adapter ?? defaultSafeStorageAdapter
  const queues = new Map<string, Promise<unknown>>()
  const cache = new Map<string, VaultPayload>()

  const isAvailable = (): boolean => Boolean(adapter.isEncryptionAvailable())

  const assertAvailable = (): void => {
    if (!isAvailable()) {
      throw new Error('系统安全存储不可用，已拒绝明文保存或读取密码')
    }
  }

  const resolveFilePath = (profileId: string): { safeProfileId: string; filePath: string } => {
    if (typeof profileId !== 'string' || !safeProfileIdPattern.test(profileId)) {
      throw new Error('浏览器配置标识无效')
    }
    const filePath = path.resolve(baseDir, `${profileId}.enc`)
    if (!filePath.startsWith(`${baseDir}${path.sep}`)) {
      throw new Error('密码库文件路径越界')
    }
    return { safeProfileId: profileId, filePath }
  }

  const enqueue = <T>(profileId: string, task: () => Promise<T>): Promise<T> => {
    const previous = queues.get(profileId) ?? Promise.resolve()
    const next = previous.catch(() => {}).then(task)
    queues.set(profileId, next)
    void next.finally(() => {
      if (queues.get(profileId) === next) queues.delete(profileId)
    })
    return next
  }

  const loadLocked = async (safeProfileId: string, filePath: string): Promise<VaultPayload> => {
    const cached = cache.get(safeProfileId)
    if (cached) return cached
    let encrypted: Buffer
    try {
      encrypted = await readFile(filePath)
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException)?.code === 'ENOENT') {
        const fresh = emptyPayload()
        return fresh
      }
      throw cause
    }
    assertAvailable()
    const plainText = adapter.decryptString(encrypted)
    const payload = parsePayload(plainText)
    cache.set(safeProfileId, payload)
    return payload
  }

  const saveLocked = async (safeProfileId: string, filePath: string, payload: VaultPayload): Promise<void> => {
    assertAvailable()
    await mkdir(baseDir, { recursive: true, mode: 0o700 })
    const encrypted = adapter.encryptString(JSON.stringify(payload))
    const tempPath = path.join(baseDir, `.${safeProfileId}.${randomUUID()}.tmp`)
    try {
      await writeFile(tempPath, encrypted, { mode: 0o600 })
      await chmod(tempPath, 0o600).catch(() => {})
      await rename(tempPath, filePath)
      cache.set(safeProfileId, payload)
    } catch (cause) {
      await rm(tempPath, { force: true }).catch(() => {})
      throw cause
    }
  }

  const clonePayload = (payload: VaultPayload): VaultPayload => ({
    version: 1,
    entries: payload.entries.map((entry) => ({ ...entry })),
    ignoredOrigins: [...payload.ignoredOrigins],
  })

  return {
    isAvailable,

    async list(profileId: string): Promise<{ entries: BrowserPasswordSummary[]; ignoredOrigins: string[] }> {
      const { safeProfileId, filePath } = resolveFilePath(profileId)
      return enqueue(safeProfileId, async () => {
        const payload = await loadLocked(safeProfileId, filePath)
        return {
          entries: [...payload.entries].sort(sortByRecent).map(toSummary),
          ignoredOrigins: [...payload.ignoredOrigins].sort((a, b) => a.localeCompare(b)),
        }
      })
    },

    async matchCandidates(profileId: string, origin: string): Promise<BrowserPasswordSummary[]> {
      const normalized = normalizeVaultOrigin(origin)
      if (!normalized || !isAvailable()) return []
      const { safeProfileId, filePath } = resolveFilePath(profileId)
      return enqueue(safeProfileId, async () => {
        const payload = await loadLocked(safeProfileId, filePath)
        return payload.entries
          .filter((entry) => entry.origin === normalized)
          .sort(sortByRecent)
          .map(toSummary)
      })
    },

    async checkPromptCandidate(
      profileId: string,
      origin: string,
      username: string,
      password: string,
    ): Promise<'save' | 'update' | null> {
      const normalized = normalizeVaultOrigin(origin)
      if (!normalized || !password || !isAvailable()) return null
      if (username.length > maxUsernameLength || password.length > maxPasswordLength) return null
      const { safeProfileId, filePath } = resolveFilePath(profileId)
      return enqueue(safeProfileId, async () => {
        const payload = await loadLocked(safeProfileId, filePath)
        if (payload.ignoredOrigins.includes(normalized)) return null
        const existing = payload.entries.find((entry) => entry.origin === normalized && entry.username === username)
        if (!existing) return 'save'
        return existing.password === password ? null : 'update'
      })
    },

    async save(profileId: string, origin: string, username: string, password: string): Promise<BrowserPasswordSummary> {
      assertAvailable()
      const normalized = normalizeVaultOrigin(origin)
      if (!normalized) throw new Error('仅支持在 HTTPS 或本机 localhost/127.0.0.1 站点保存密码')
      if (!password) throw new Error('密码不能为空')
      if (username.length > maxUsernameLength || password.length > maxPasswordLength) {
        throw new Error('用户名或密码长度超出限制')
      }
      const { safeProfileId, filePath } = resolveFilePath(profileId)
      return enqueue(safeProfileId, async () => {
        const current = clonePayload(await loadLocked(safeProfileId, filePath))
        const now = new Date().toISOString()
        const index = current.entries.findIndex((entry) => entry.origin === normalized && entry.username === username)
        let saved: VaultStoredEntry
        if (index >= 0) {
          saved = { ...current.entries[index], password, updatedAt: now }
          current.entries[index] = saved
        } else {
          saved = { id: randomUUID(), origin: normalized, username, password, updatedAt: now }
          current.entries.push(saved)
        }
        current.ignoredOrigins = current.ignoredOrigins.filter((item) => item !== normalized)
        await saveLocked(safeProfileId, filePath, current)
        return toSummary(saved)
      })
    },

    async addIgnored(profileId: string, origin: string): Promise<void> {
      assertAvailable()
      const normalized = normalizeVaultOrigin(origin)
      if (!normalized) throw new Error('仅支持在 HTTPS 或本机 localhost/127.0.0.1 站点配置忽略规则')
      const { safeProfileId, filePath } = resolveFilePath(profileId)
      return enqueue(safeProfileId, async () => {
        const current = clonePayload(await loadLocked(safeProfileId, filePath))
        if (current.ignoredOrigins.includes(normalized)) return
        current.ignoredOrigins.push(normalized)
        await saveLocked(safeProfileId, filePath, current)
      })
    },

    async removeIgnored(profileId: string, origin: string): Promise<void> {
      assertAvailable()
      const normalized = normalizeVaultOrigin(origin)
      if (!normalized) throw new Error('站点来源无效')
      const { safeProfileId, filePath } = resolveFilePath(profileId)
      return enqueue(safeProfileId, async () => {
        const current = clonePayload(await loadLocked(safeProfileId, filePath))
        const next = current.ignoredOrigins.filter((item) => item !== normalized)
        if (next.length === current.ignoredOrigins.length) return
        current.ignoredOrigins = next
        await saveLocked(safeProfileId, filePath, current)
      })
    },

    async reveal(profileId: string, id: string): Promise<{ password: string }> {
      assertAvailable()
      if (typeof id !== 'string' || !id) throw new Error('密码条目不存在')
      const { safeProfileId, filePath } = resolveFilePath(profileId)
      return enqueue(safeProfileId, async () => {
        const payload = await loadLocked(safeProfileId, filePath)
        const entry = payload.entries.find((item) => item.id === id)
        if (!entry) throw new Error('密码条目不存在')
        return { password: entry.password }
      })
    },

    async consumeForAutofill(
      profileId: string,
      origin: string,
      id: string,
    ): Promise<{ username: string; password: string } | null> {
      assertAvailable()
      const normalized = normalizeVaultOrigin(origin)
      if (!normalized || typeof id !== 'string' || !id) return null
      const { safeProfileId, filePath } = resolveFilePath(profileId)
      return enqueue(safeProfileId, async () => {
        const current = clonePayload(await loadLocked(safeProfileId, filePath))
        const index = current.entries.findIndex((item) => item.id === id && item.origin === normalized)
        if (index < 0) return null
        const entry = current.entries[index]
        const credentials = { username: entry.username, password: entry.password }
        current.entries[index] = { ...entry, lastUsedAt: new Date().toISOString() }
        await saveLocked(safeProfileId, filePath, current)
        return credentials
      })
    },

    async delete(profileId: string, id: string): Promise<void> {
      assertAvailable()
      if (typeof id !== 'string' || !id) throw new Error('密码条目不存在')
      const { safeProfileId, filePath } = resolveFilePath(profileId)
      return enqueue(safeProfileId, async () => {
        const current = clonePayload(await loadLocked(safeProfileId, filePath))
        const next = current.entries.filter((item) => item.id !== id)
        if (next.length === current.entries.length) return
        current.entries = next
        await saveLocked(safeProfileId, filePath, current)
      })
    },

    async deleteProfile(profileId: string): Promise<void> {
      const { safeProfileId, filePath } = resolveFilePath(profileId)
      return enqueue(safeProfileId, async () => {
        cache.delete(safeProfileId)
        await rm(filePath, { force: true })
      })
    },

    clearMemoryCache(): void {
      cache.clear()
    },
  }
}

export type BrowserVault = ReturnType<typeof createBrowserVault>
