import { randomUUID } from 'node:crypto'
import { chmod, lstat, mkdir, readFile, realpath, rename, rm, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type {
  ResourceAppPackage,
  ResourceImportInput,
  ResourceItem,
  ResourcePolicy,
  ResourcePolicyInput,
  ResourceRemoveConfirmation,
  ResourceSkillSaveInput,
  ResourceSnapshot,
} from '@pi-meme/contracts/resources'
import { storageLayoutRelativePaths as layout } from '@pi-meme/contracts/storage-paths'
import {
  readPage,
  readRecord,
  readString,
  readText,
  SystemReadError,
  type ReadQuery,
} from '@pi-meme/contracts/system-read'
import { writeAtomicFile } from '@pi-meme/pi-runtime/config-file'
import { normalizeWorkspacePath, workspaceKey } from '@pi-meme/pi-runtime/runtime-paths'
import { resourceIdentity as identity } from './resource-identity'
import {
  findResourceSnapshot,
  materializeResource,
  resourceRevision,
  safeRelative,
  type ResourceFile,
} from './resource-files'
import { appEnabled, SkillCatalog, type CatalogLocation, type ImportRecord, type StoreState } from './skill-catalog'
import { importInput, prepareSkill } from './skill-import'
import { optionalStat, ownedSkillPath, relativePath } from './owned-skills'

export type ResourceStoreOptions = {
  hostId?: string
  getAppPackages?: () => ResourceAppPackage[] | Promise<ResourceAppPackage[]>
  onChange?: (generation: number) => void | Promise<void>
}
type Scan = Awaited<ReturnType<SkillCatalog['scan']>>

function sourceIn(scan: Scan, id: string, revision?: string) {
  readString(id, '资源 ID', 256)
  const item = scan.catalog.items.find((entry) => entry.id === id && entry.kind === 'skill')
  const location = scan.locations.get(id)
  if (!item || !location) throw new SystemReadError('not-found', '技能资源不存在')
  if (revision !== undefined && revision !== item.revision)
    throw new SystemReadError('stale-cursor', '资源已变化，请重新读取目录')
  return { item, ...location }
}
async function capture(source: CatalogLocation & { item: ResourceItem }) {
  if (source.item.loadError) throw new Error(source.item.loadError)
  const files = await source.skill.readFiles()
  if (resourceRevision(files) !== source.item.revision)
    throw new SystemReadError('stale-cursor', '资源在读取期间变化，请刷新后重试')
  return files
}

export class ResourceStore {
  readonly dataRoot: string
  readonly stateFile: string
  readonly skillsDirectory: string
  readonly workspacesConfigDirectory: string
  private readonly listing: SkillCatalog
  private state?: StoreState
  private pending: Promise<unknown> = Promise.resolve()
  private writes: Promise<unknown> = Promise.resolve()
  private policyReads = new Set<Promise<unknown>>()
  private projectPolicyCache = new Map<string, Promise<Record<string, ResourcePolicy>>>()
  private pendingCount = 0
  private readonly leases = new Map<string, number>()

  constructor(
    root: string,
    private readonly options: ResourceStoreOptions = {},
  ) {
    this.dataRoot = path.resolve(root)
    this.listing = new SkillCatalog(this.dataRoot, options.hostId)
    this.stateFile = path.join(this.dataRoot, layout.resourcesFile)
    this.skillsDirectory = path.join(this.dataRoot, layout.skillsDirectory)
    this.workspacesConfigDirectory = path.join(this.dataRoot, layout.workspacesConfigDirectory)
  }
  init(): Promise<void> {
    return this.serialize(async () => {
      await this.initialize()
    }, true)
  }
  assertIdle() {
    if (this.pendingCount) throw new Error('资源仍有操作正在执行，请稍后再维护存储')
  }
  async waitForIdle(): Promise<void> {
    await Promise.all([this.pending, ...this.policyReads])
  }
  acquire(snapshot: ResourceSnapshot) {
    this.leases.set(snapshot.id, (this.leases.get(snapshot.id) ?? 0) + 1)
    let released = false
    return () => {
      if (released) return
      released = true
      const remaining = (this.leases.get(snapshot.id) ?? 1) - 1
      if (remaining) this.leases.set(snapshot.id, remaining)
      else this.leases.delete(snapshot.id)
    }
  }
  private serialize<T>(action: () => Promise<T>, mutation = false): Promise<T> {
    this.pendingCount++
    const result = this.pending.then(action).finally(() => {
      this.pendingCount--
    })
    this.pending = result.catch(() => {})
    if (mutation) this.writes = this.pending
    return result
  }
  private async initialize(): Promise<StoreState> {
    if (this.state) return this.state
    try {
      const state = JSON.parse(await readFile(this.stateFile, 'utf8')) as StoreState
      if (
        !Number.isSafeInteger(state?.generation) ||
        !Array.isArray(state.imports) ||
        !state.policies ||
        typeof state.policies !== 'object'
      )
        throw new Error('资源状态字段无效')
      this.state = state
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('资源配置不可读取或格式无效')
      this.state = { generation: 0, imports: [], policies: {} }
    }
    return this.state
  }
  private persistState(state: StoreState) {
    return writeAtomicFile(this.stateFile, `${JSON.stringify(state, null, 2)}\n`, path.dirname(this.stateFile))
  }
  private async commit(next: StoreState) {
    const previous = await this.initialize()
    await this.persistState(next)
    this.state = next
    try {
      await this.options.onChange?.(next.generation)
    } catch (cause) {
      await this.persistState(previous)
      this.state = previous
      throw cause
    }
  }
  private projectPolicyPath(cwd: string) {
    return path.join(this.workspacesConfigDirectory, workspaceKey(cwd), 'resources.json')
  }
  private async projectPolicies(cwd?: string): Promise<Record<string, ResourcePolicy>> {
    if (!cwd) return {}
    const cached = this.projectPolicyCache.get(cwd)
    if (cached) return cached
    const pending = readFile(this.projectPolicyPath(cwd), 'utf8').then(
      (content) => JSON.parse(content) as Record<string, ResourcePolicy>,
      (cause: NodeJS.ErrnoException) => {
        if (cause.code === 'ENOENT') return {}
        throw cause
      },
    )
    this.projectPolicyCache.set(cwd, pending)
    try {
      return await pending
    } catch (cause) {
      if (this.projectPolicyCache.get(cwd) === pending) this.projectPolicyCache.delete(cwd)
      throw cause
    }
  }
  private async scan(cwd?: string) {
    const project = cwd && normalizeWorkspacePath(cwd)
    const [state, policies, apps] = await Promise.all([
      this.initialize(),
      this.projectPolicies(project),
      this.options.getAppPackages?.() ?? [],
    ])
    return this.listing.scan(project, state, policies, apps)
  }
  catalog(cwd?: string) {
    return this.peekCatalog(cwd)
  }
  peekCatalog(cwd?: string) {
    return this.serialize(async () => (await this.scan(cwd)).catalog)
  }
  detail(id: string, cwd?: string) {
    return this.serialize(async () => {
      const item = (await this.scan(cwd)).catalog.items.find((entry) => entry.id === id)
      if (!item) throw new SystemReadError('not-found', '资源不存在')
      return item
    })
  }
  disabledAppPluginIds(cwd?: string): Promise<Set<string>> {
    this.pendingCount++
    const read = (async () => {
      const project = cwd && normalizeWorkspacePath(cwd)
      for (;;) {
        const writes = this.writes
        await writes
        const state = await this.initialize()
        const policies = await this.projectPolicies(project)
        const apps = (await this.options.getAppPackages?.()) ?? []
        if (writes === this.writes)
          return new Set(apps.filter((app) => !appEnabled(app, state, policies)).map((app) => app.id))
      }
    })().finally(() => {
      this.pendingCount--
      this.policyReads.delete(read)
    })
    this.policyReads.add(read)
    return read
  }
  snapshot(cwd: string) {
    return this.readSnapshot(cwd, false)
  }
  snapshotForExecution(cwd: string) {
    return this.readSnapshot(cwd, true)
  }
  private readSnapshot(cwd: string, forExecution: boolean): Promise<ResourceSnapshot> {
    return this.serialize(async () => {
      const scan = await this.scan(cwd)
      const { catalog } = scan
      const skills = catalog.items.filter(
        (item) => item.kind === 'skill' && item.enabled && !item.shadowedBy && !item.loadError && !item.conflict,
      )
      const appPlugins = catalog.items.filter((item) => item.kind === 'app-plugin')
      if (forExecution && skills.length) {
        for (const item of skills) {
          const location = scan.locations.get(item.id)!
          const target =
            (await findResourceSnapshot(this.dataRoot, item.revision)) ??
            (await materializeResource(this.dataRoot, await capture({ item, ...location })))
          const file = path.join(target, location.skill.relative)
          if (!(await lstat(file)).isFile() || path.relative(file, await realpath(file)) !== '')
            throw new Error('技能快照入口已损坏')
          item.path = file
          item.baseDir = path.dirname(file)
        }
      }
      return {
        id: identity(
          JSON.stringify([
            catalog.cwd,
            skills.map((item) => [item.id, item.revision, item.invocation, item.owner.generation, item.symlink]),
            appPlugins.map((item) => [item.id, item.revision, item.enabled]),
          ]),
        ),
        generation: catalog.generation,
        cwd: catalog.cwd!,
        skills,
        appPlugins,
      }
    }, forExecution)
  }
  refresh(cwd?: string) {
    return this.serialize(async () => {
      if (cwd) this.projectPolicyCache.delete(normalizeWorkspacePath(cwd))
      else this.projectPolicyCache.clear()
      return (await this.scan(cwd)).catalog
    })
  }
  private async readSource(id: string, revision?: string, cwd?: string) {
    const source = sourceIn(await this.scan(cwd), id, revision)
    return { item: source.item, relative: source.skill.relative, files: await capture(source) }
  }
  readSkill(id: string, cwd?: string) {
    return this.serialize(async () => {
      const { item, relative, files } = await this.readSource(id, undefined, cwd)
      const file = files.find((entry) => entry.path === relative)
      if (!file) throw new SystemReadError('not-found', '技能入口不存在')
      return { item, content: new TextDecoder('utf-8', { fatal: true }).decode(file.content) }
    })
  }
  listFiles(id: string, revision: string, query: ReadQuery = {}, cwd?: string) {
    return this.serialize(async () => {
      readString(revision, '资源修订', 256)
      readRecord(query, ['cursor', 'offset', 'limit', 'revision'], '资源文件查询')
      const { item, files } = await this.readSource(id, revision, cwd)
      return readPage(
        files.map((file) => ({ relativePath: file.path, size: file.content.length, kind: 'file' as const })),
        query,
        JSON.stringify([this.options.hostId ?? this.dataRoot, cwd ?? null, item.id]),
        item.revision,
      )
    })
  }
  readFilePiece(id: string, revision: string, relativePath: string, query: ReadQuery = {}, cwd?: string) {
    return this.serialize(async () => {
      readString(revision, '资源修订', 256)
      readRecord(query, ['offset', 'limit', 'revision'], '资源正文查询')
      const relative = safeRelative(readString(relativePath, '资源相对路径', 4096))
      const { item, files } = await this.readSource(id, revision, cwd)
      const file = files.find((entry) => entry.path === relative)
      if (!file) throw new SystemReadError('not-found', '资源文件不存在')
      let content: string
      try {
        if (file.content.includes(0)) throw new Error('二进制资源内容')
        content = new TextDecoder('utf-8', { fatal: true }).decode(file.content)
      } catch {
        return {
          kind: 'unsupported' as const,
          reason: 'binary-or-encoding',
          relativePath: relative,
          revision: item.revision,
          size: file.content.length,
        }
      }
      return { kind: 'text' as const, relativePath: relative, ...readText(content, query, item.revision) }
    })
  }
  private async publish(logical: string, files: ResourceFile[], next: StoreState, replace?: () => Promise<void>) {
    const { target, root } = await ownedSkillPath(this.dataRoot, this.skillsDirectory, logical, true)
    const initial = await optionalStat(target)
    if (initial?.isSymbolicLink() || !!initial !== !!replace)
      throw new Error('技能目标已存在、已变化或为只读软链接，请刷新后重试')
    const staging = path.join(root, `.stage-${randomUUID()}`)
    const backup = path.join(root, `.backup-${randomUUID()}`)
    let replaced = false
    let published = false
    try {
      if (initial?.isFile()) {
        if (files.length !== 1) throw new Error('单文件技能不能包含其他文件')
        await writeFile(staging, files[0].content, { flag: 'wx', mode: files[0].mode ?? 0o644 })
        await chmod(staging, files[0].mode ?? 0o644)
      } else {
        await mkdir(staging, { mode: 0o700 })
        for (const file of files) {
          const output = path.join(staging, safeRelative(file.path))
          await mkdir(path.dirname(output), { recursive: true })
          await writeFile(output, file.content, { flag: 'wx', mode: file.mode ?? 0o644 })
          await chmod(output, file.mode ?? 0o644)
        }
      }
      if (replace) await replace()
      if ((await ownedSkillPath(this.dataRoot, this.skillsDirectory, logical)).target !== target)
        throw new Error('技能目标目录已变化')
      const current = await optionalStat(target)
      if (current?.dev !== initial?.dev || current?.ino !== initial?.ino || current?.isSymbolicLink())
        throw new Error('技能目标在保存期间已变化')
      if (current) {
        await rename(target, backup)
        replaced = true
      }
      await rename(staging, target)
      published = true
      await this.commit(next)
    } catch (cause) {
      if (published) await rm(target, { recursive: true, force: true })
      if (replaced) await rename(backup, target)
      throw cause
    } finally {
      await rm(staging, { recursive: true, force: true })
    }
    if (replaced) await rm(backup, { recursive: true, force: true })
  }
  private registered(
    state: StoreState,
    target: string,
    sourcePath: string,
    name: string,
    ownerId?: string,
    builtinTemplate?: ImportRecord['builtinTemplate'],
  ): StoreState {
    const key = relativePath(this.dataRoot, target)
    const record: ImportRecord = {
      id: ownerId ?? state.ownerIds?.[key] ?? identity(key),
      kind: 'skill',
      directory: target,
      sourcePath,
      name,
      builtinTemplate,
    }
    return {
      ...state,
      imports: [...state.imports.filter((entry) => entry.directory !== target), record],
      generation: state.generation + 1,
    }
  }
  import(input: ResourceImportInput, cwd?: string) {
    return this.serialize(async () => {
      if (input.kind !== undefined && input.kind !== 'skill') throw new Error('资源导入类型无效')
      const scan = await this.scan(cwd)
      const state = await this.initialize()
      const replaced =
        input.replace && sourceIn(scan, input.replace.id, readString(input.replace.revision, '资源修订', 256))
      if (replaced && !replaced.item.editable) throw new Error('只有我的实体技能可替换；链接或外部来源请复制为本地副本')
      const payload = await importInput(input, this.dataRoot, cwd, async (id, revision) => {
        const source = sourceIn(scan, id, revision)
        return {
          files: await capture(source),
          sourcePath: source.skill.source,
          builtinTemplate: source.skill.builtinTemplate,
        }
      })
      const prepared = await prepareSkill(
        payload.files,
        input.replace ? undefined : input.name,
        path.isAbsolute(payload.sourcePath) ? path.basename(payload.sourcePath, '.md') : '',
      )
      if (
        replaced &&
        (prepared.name !== replaced.item.name ||
          (input.name !== undefined && input.name !== replaced.item.name) ||
          prepared.relative !== replaced.skill.relative)
      )
        throw new Error('更新技能的名称和入口必须与原技能一致')
      const target = replaced?.skill.source ?? path.join(this.skillsDirectory, prepared.name)
      const existing = await optionalStat(target)
      const recorded = state.imports.find((entry) => entry.directory === target)
      let previous = replaced
      if (existing && !previous) {
        if (!input.path || !recorded || recorded.sourcePath !== payload.sourcePath)
          throw new Error('同级技能已存在，请更换名称或显式更新')
        const matched = [...scan.locations].find(([, location]) => location.skill.source === target)
        if (!matched) throw new Error('此技能不可覆盖，请刷新后重试')
        previous = sourceIn(scan, matched[0])
        if (!previous.item.editable) throw new Error('链接或外部技能不可覆盖')
      }
      const files = prepared.files.map((file) =>
        file.path === prepared.relative && !existing?.isFile() ? { ...file, path: 'SKILL.md' } : file,
      )
      await this.publish(
        target,
        files,
        this.registered(
          state,
          target,
          payload.sourcePath,
          prepared.name,
          previous?.item.owner.id,
          payload.builtinTemplate,
        ),
        previous
          ? async () => {
              await capture(previous)
            }
          : undefined,
      )
      return (await this.scan(cwd)).catalog
    }, true)
  }
  remove(id: string, cwd: string | undefined, expected: ResourceRemoveConfirmation) {
    return this.serialize(async () => {
      if (!expected || typeof expected.revision !== 'string' || typeof expected.linkOnly !== 'boolean')
        throw new Error('缺少卸载确认的修订或目标类型')
      const source = sourceIn(await this.scan(cwd), id, expected.revision)
      const { removal } = source.access
      if (!source.item.removable || !removal) throw new Error('只能卸载我的技能内的实体目录或当前链接')
      if (removal.link !== expected.linkOnly || (!removal.link && !source.item.revision))
        throw new Error('卸载目标已变化，请刷新并重新确认')
      if (source.item.revision && resourceRevision(await source.skill.readFiles()) !== expected.revision)
        throw new Error('技能修订已变化，请刷新并重新确认')
      const { target } = await ownedSkillPath(this.dataRoot, this.skillsDirectory, removal.path)
      const before = await lstat(target)
      if (before.isSymbolicLink() !== removal.link || (!removal.link && !before.isDirectory() && !before.isFile()))
        throw new Error('卸载目标已变化，请刷新后重试')
      const state = await this.initialize()
      const backup = path.join(path.dirname(target), `.removed-${randomUUID()}`)
      await rename(target, backup)
      try {
        const moved = await lstat(backup)
        if (moved.dev !== before.dev || moved.ino !== before.ino || moved.isSymbolicLink() !== removal.link)
          throw new Error('卸载目标在操作期间发生变化')
        const policies = { ...state.policies }
        delete policies[`host:${id}`]
        await this.commit({
          ...state,
          policies,
          imports: state.imports.filter((entry) => entry.id !== source.item.owner.id),
          generation: state.generation + 1,
        })
      } catch (cause) {
        await rename(backup, target)
        throw cause
      }
      if (removal.link) await unlink(backup)
      else await rm(backup, { recursive: true, force: true })
      return (await this.scan(cwd)).catalog
    }, true)
  }
  saveSkill(input: ResourceSkillSaveInput, cwd?: string) {
    return this.serialize(async () => {
      if (typeof input.content !== 'string') throw new Error('技能正文必须是文本')
      const state = await this.initialize()
      const previous = input.id
        ? sourceIn(await this.scan(cwd), input.id, readString(input.revision, '资源修订', 256))
        : undefined
      if (previous && !previous.item.editable) throw new Error('链接、项目、内置和插件技能只读，请复制为本地副本')
      const relative = previous?.skill.relative ?? 'SKILL.md'
      const files = previous ? await capture(previous) : []
      const entry = {
        path: relative,
        content: Buffer.from(input.content),
        mode: files.find((file) => file.path === relative)?.mode,
      }
      const prepared = await prepareSkill(
        [...files.filter((file) => file.path !== relative), entry],
        undefined,
        input.name ?? previous?.item.name,
      )
      if (input.name !== undefined && prepared.name !== input.name)
        throw new Error('技能名称与 frontmatter name 不一致')
      const directory = previous?.skill.source ?? path.join(this.skillsDirectory, prepared.name)
      const recorded = state.imports.find((item) => item.directory === directory)
      const next = this.registered(
        state,
        directory,
        recorded?.sourcePath ?? directory,
        prepared.name,
        previous?.item.owner.id,
        previous && recorded?.builtinTemplate,
      )
      // 编辑现有入口只原子替换此文件，保留脚本、未收录文件和内部引用链接的原形态。
      await this.publish(
        previous?.skill.filePath ?? directory,
        [entry],
        next,
        previous
          ? async () => {
              await capture(previous)
            }
          : undefined,
      )
      return (await this.scan(cwd)).catalog
    }, true)
  }
  setPolicy(input: ResourcePolicyInput) {
    return this.serialize(async () => {
      const cwd = input.cwd && normalizeWorkspacePath(input.cwd)
      const state = await this.initialize()
      if (input.scope !== 'host' && input.scope !== 'project') throw new Error('资源策略作用域错误')
      if (input.scope === 'project' && !cwd) throw new Error('项目策略必须提供 cwd')
      if (input.invocation !== undefined && input.invocation !== 'automatic' && input.invocation !== 'manual')
        throw new Error('技能调用策略错误')
      const item = (await this.scan(cwd)).catalog.items.find((entry) => entry.id === input.id)
      if (!item) throw new Error('资源不存在')
      if (item.scope === 'project' && input.scope === 'host') throw new Error('项目资源只能设置项目策略')
      if (input.enabled !== undefined && typeof input.enabled !== 'boolean') throw new Error('资源开关必须是布尔值')
      if (input.reset !== undefined && typeof input.reset !== 'boolean') throw new Error('恢复默认参数必须是布尔值')
      const policies = input.scope === 'project' ? await this.projectPolicies(cwd) : state.policies
      const key = input.scope === 'project' ? item.id : `host:${item.id}`
      const nextPolicies = { ...policies }
      if (input.reset) delete nextPolicies[key]
      else
        nextPolicies[key] = {
          ...policies[key],
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          ...(input.invocation !== undefined ? { invocation: input.invocation } : {}),
        }
      if (input.scope === 'project') {
        const target = this.projectPolicyPath(cwd!)
        const previous = (await optionalStat(target)) ? await readFile(target) : undefined
        const write = (content: string | Uint8Array) => writeAtomicFile(target, content, path.dirname(target))
        await write(`${JSON.stringify(nextPolicies, null, 2)}\n`)
        this.projectPolicyCache.set(cwd!, Promise.resolve(nextPolicies))
        try {
          await this.commit({ ...state, generation: state.generation + 1 })
        } catch (cause) {
          if (previous) await write(previous)
          else await rm(target, { force: true })
          this.projectPolicyCache.delete(cwd!)
          throw cause
        }
      } else await this.commit({ ...state, policies: nextPolicies, generation: state.generation + 1 })
      return (await this.scan(cwd)).catalog
    }, true)
  }
}
