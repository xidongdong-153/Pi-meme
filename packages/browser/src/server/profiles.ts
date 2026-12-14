import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import {
  isBrowserProfileId,
  personalBrowserOwner,
  personalBrowserProfileId,
  profileNameLimit,
  type BrowserProfiles,
} from '@pi-meme/contracts/browser-profiles'
import { BrowserStore, writeJson } from './store'

function profileName(value: unknown) {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || name.length > profileNameLimit || /[\r\n\t]/.test(name))
    throw new Error(`档案名称须为 1 到 ${profileNameLimit} 个字符`)
  return name
}

function parseProfiles(value: BrowserProfiles): BrowserProfiles {
  if (!Array.isArray(value?.profiles)) throw new Error('浏览器档案列表无效')
  const ids = new Set<string>()
  const profiles = value.profiles.map((profile) => {
    if (!isBrowserProfileId(profile?.id) || ids.has(profile.id)) throw new Error('浏览器档案标识无效')
    ids.add(profile.id)
    return { id: profile.id, name: profileName(profile.name) }
  })
  if (!ids.has(value.activeId)) throw new Error('上次使用的浏览器档案不存在')
  return { profiles, activeId: value.activeId }
}

export class BrowserStores {
  readonly collaboration: BrowserStore
  private readonly personal = new Map<string, Promise<BrowserStore>>()
  private registry?: BrowserProfiles
  private pending: Promise<unknown> = Promise.resolve()

  constructor(private readonly directory: string) {
    // The original store and all of its workspaces stay at their existing paths.
    this.collaboration = new BrowserStore(directory)
  }

  private async readProfiles(file: string): Promise<BrowserProfiles> {
    try {
      return parseProfiles(JSON.parse(await readFile(file, 'utf8')))
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause
    }
    const id = randomUUID()
    const initial = { profiles: [{ id, name: '个人' }], activeId: id }
    await writeJson(file, initial)
    return initial
  }

  profiles(change?: unknown) {
    const result = this.pending.then(async () => {
      const file = path.join(this.directory, 'profiles.json')
      this.registry ??= await this.readProfiles(file)
      const next = structuredClone(this.registry)
      if (change === undefined) return next
      if (!change || typeof change !== 'object' || !('type' in change)) throw new Error('浏览器档案操作无效')
      if (change.type === 'create' && 'name' in change) {
        next.activeId = randomUUID()
        next.profiles.push({ id: next.activeId, name: profileName(change.name) })
      } else if ('id' in change && (change.type === 'select' || change.type === 'rename')) {
        const target = next.profiles.find((item) => item.id === change.id)
        if (!target) throw new Error('浏览器档案不存在')
        if (change.type === 'select') next.activeId = target.id
        else target.name = profileName('name' in change ? change.name : undefined)
      } else throw new Error('浏览器档案操作无效')
      await writeJson(file, next)
      this.registry = next
      return structuredClone(next)
    })
    this.pending = result.catch(() => {})
    return result
  }

  async forProfile(id: unknown): Promise<BrowserStore> {
    if (id === undefined) return this.collaboration
    if (!isBrowserProfileId(id)) throw new Error('浏览器档案标识无效')
    const existing = this.personal.get(id)
    if (existing) return existing
    const { profiles } = await this.profiles()
    if (!profiles.some((item) => item.id === id)) throw new Error('浏览器档案不存在')
    // Two first requests can be waiting on the same registry write.
    const loading = this.personal.get(id)
    if (loading) return loading
    const store = new BrowserStore(path.join(this.directory, 'profiles', id), personalBrowserOwner(id))
    const initialized = store.initialize().then(
      () => store,
      (cause) => {
        this.personal.delete(id)
        throw cause
      },
    )
    this.personal.set(id, initialized)
    return initialized
  }

  forOwner(owner: string) {
    return this.forProfile(personalBrowserProfileId(owner))
  }
}
