import path from 'node:path'
import type {
  ResourceAppPackage,
  ResourceCatalog,
  ResourceItem,
  ResourceOwner,
  ResourcePolicy,
  ResourceScope,
} from '@pi-meme/contracts/resources'
import { storageLayoutRelativePaths as layout } from '@pi-meme/contracts/storage-paths'
import { resourceIdentity as identity } from './resource-identity'
import { resourceRevision } from './resource-files'
import { isInside, localSkillAccess, relativePath, type LocalSkillAccess } from './owned-skills'
import { skillMetadata, type SkillMetadata } from './skill-metadata'
import { skillScanRoots, walkSkillRoot, type SkillScanRoot, type WalkedSkill } from './skill-walker'

export type ImportRecord = {
  id: string
  kind: 'skill'
  directory: string
  sourcePath: string
  name: string
  builtinTemplate?: 'plugin-creator'
}
export type StoreState = {
  generation: number
  imports: ImportRecord[]
  policies: Record<string, ResourcePolicy>
  ownerIds?: Record<string, string>
}
export type CatalogLocation = { skill: WalkedSkill; access: LocalSkillAccess }
type Parsed = { fingerprint: string; revision: string; metadata?: SkillMetadata; loadError?: string }
type Candidate = { item: ResourceItem; root: SkillScanRoot }

export function appEnabled(
  app: ResourceAppPackage,
  state: StoreState,
  projectPolicies: Record<string, ResourcePolicy>,
) {
  return (
    app.enabled && (projectPolicies[`app:${app.id}`]?.enabled ?? state.policies[`host:app:${app.id}`]?.enabled ?? true)
  )
}

function resolveCandidates(candidates: Candidate[]) {
  const byName = new Map<string, Map<SkillScanRoot, ResourceItem[]>>()
  for (const { root, item } of candidates) {
    let roots = byName.get(item.name)
    if (!roots) byName.set(item.name, (roots = new Map()))
    let items = roots.get(root)
    if (!items) roots.set(root, (items = []))
    items.push(item)
  }
  // Root 顺序已经是来源优先级（含祖先深度、自定义 Pi 根）；同根冲突不改变用户策略值。
  for (const roots of byName.values()) {
    let winner: ResourceItem | undefined
    for (const [root, items] of roots) {
      const eligible = items.filter((item) => item.enabled && !item.loadError)
      if (eligible.length > 1)
        for (const item of eligible) {
          item.conflict = true
          item.diagnostics.push(`此来源中有多个启用的同名技能 ${item.name}，请停用其中的重复项`)
        }
      if (winner) for (const item of items) item.shadowedBy = winner.id
      else if (eligible.length === 1) winner = eligible[0]
      else if (root.origin === 'builtin') winner = items[0]
    }
  }
}

export class SkillCatalog {
  private readonly parsed = new Map<string, Parsed>()
  constructor(
    private readonly dataRoot: string,
    private readonly hostId?: string,
  ) {}

  private async parse(root: SkillScanRoot, skill: WalkedSkill): Promise<Parsed> {
    const key = JSON.stringify([root.origin, root.boundary, skill.source, skill.relative])
    const cached = this.parsed.get(key)
    if (cached?.fingerprint === skill.metadataFingerprint) {
      this.parsed.delete(key)
      this.parsed.set(key, cached)
      return cached
    }
    const files = await skill.readFiles()
    const value: Parsed = { fingerprint: skill.metadataFingerprint, revision: resourceRevision(files) }
    try {
      value.metadata = await skillMetadata(files, skill.relative, path.basename(path.dirname(skill.filePath)))
    } catch (cause) {
      value.loadError = cause instanceof Error ? cause.message : '技能入口解析失败'
    }
    this.parsed.set(key, value)
    if (this.parsed.size > 4096) this.parsed.delete(this.parsed.keys().next().value!)
    return value
  }

  async scan(
    cwd: string | undefined,
    state: StoreState,
    policies: Record<string, ResourcePolicy>,
    apps: ResourceAppPackage[],
  ) {
    const roots = await skillScanRoots(this.dataRoot, cwd)
    const items: ResourceItem[] = []
    const diagnostics: string[] = []
    const candidates: Candidate[] = []
    const locations = new Map<string, CatalogLocation>()
    const seen = new Set<string>()
    const imports = new Map(state.imports.map((entry) => [entry.directory, entry]))
    const scanRoot = async (root: SkillScanRoot, app?: ResourceAppPackage) => {
      const origin = root.origin
      const scope: ResourceScope = origin.startsWith('project-') ? 'project' : origin === 'builtin' ? 'builtin' : 'host'
      let walked
      try {
        const managedCopies =
          origin === 'meme-user'
            ? new Set(
                state.imports
                  .filter((record) => record.builtinTemplate === 'plugin-creator')
                  .map((record) => record.directory),
              )
            : undefined
        walked = await walkSkillRoot(this.dataRoot, root, app?.resources?.skills, managedCopies)
      } catch (cause) {
        diagnostics.push(`${root.directory}：${cause instanceof Error ? cause.message : String(cause)}`)
        return
      }
      diagnostics.push(...walked.diagnostics)
      for (const skill of walked.skills) {
        if (skill.physicalKey && seen.has(skill.physicalKey)) continue
        if (skill.physicalKey) seen.add(skill.physicalKey)
        let parsed: Parsed | undefined
        let loadError = skill.loadError
        if (!loadError) {
          try {
            parsed = await this.parse(root, skill)
            loadError = parsed.loadError
            if (!parsed.metadata && !loadError) continue
          } catch (cause) {
            loadError = cause instanceof Error ? cause.message : '技能文件读取失败'
          }
        }
        const local = origin === 'meme-user' || origin === 'builtin'
        const ownerPath = local
          ? path.posix.join(
              origin === 'builtin' ? layout.builtinSkillsDirectory : layout.skillsDirectory,
              relativePath(root.directory, skill.source),
            )
          : scope === 'project' && root.boundary
            ? JSON.stringify([
                isInside(this.dataRoot, root.boundary)
                  ? `managed:${relativePath(this.dataRoot, root.boundary)}`
                  : root.boundary,
                relativePath(root.boundary, skill.source),
              ])
            : skill.source
        const registered = origin === 'meme-user' ? imports.get(path.join(this.dataRoot, ownerPath)) : undefined
        const owner: ResourceOwner = app
          ? { type: 'app-package', id: app.id, name: app.id, generation: app.generation, version: app.version }
          : {
              type: origin === 'builtin' ? 'builtin' : 'loose',
              id: registered?.id ?? (local ? state.ownerIds?.[ownerPath] : undefined) ?? identity(ownerPath),
              name: registered?.name,
            }
        const entryKey = app ? relativePath(root.directory, skill.filePath) : skill.relative
        const id = identity(JSON.stringify([this.hostId ?? this.dataRoot, origin, owner.id, entryKey]))
        const hostPolicy = state.policies[`host:${id}`]
        const projectPolicy = policies[id]
        const meta = parsed?.metadata
        const name =
          meta?.name ??
          (skill.filePath === skill.source ? path.basename(skill.source, '.md') : path.basename(skill.source))
        const invocation = meta?.invocation ?? 'automatic'
        const access =
          origin === 'meme-user' ? await localSkillAccess(this.dataRoot, root.directory, skill) : { editable: false }
        const item: ResourceItem = {
          id,
          kind: 'skill',
          name: app ? `${app.id}:${name}` : name,
          displayName: meta?.displayName,
          description: meta?.description,
          shortDescription: meta?.shortDescription,
          revision: parsed?.revision ?? '',
          path: skill.filePath,
          sourcePath: skill.filePath,
          baseDir: path.dirname(skill.filePath),
          scope,
          origin,
          owner,
          ancestorDepth: root.ancestorDepth,
          symlink: skill.symlink,
          loadError,
          diagnostics: [...skill.diagnostics, ...(meta?.diagnostics ?? [])],
          editable: access.editable && !loadError,
          removable: !!access.removal && (access.removal.link || !!parsed?.revision),
          enabled: projectPolicy?.enabled ?? hostPolicy?.enabled ?? true,
          defaultPolicy: { enabled: true, invocation },
          hostPolicy,
          projectPolicy,
          invocation: projectPolicy?.invocation ?? hostPolicy?.invocation ?? invocation,
        }
        items.push(item)
        candidates.push({ root, item })
        locations.set(id, { skill, access })
      }
    }
    for (const root of roots) await scanRoot(root)
    for (const app of [...apps].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
      const id = `app:${app.id}`
      const enabled = appEnabled(app, state, policies)
      items.push({
        id,
        kind: 'app-plugin',
        origin: 'app-plugin',
        scope: 'host',
        name: app.id,
        displayName: app.display?.name,
        description: app.display?.description,
        revision: `${app.version}:${app.generation}`,
        path: app.directory,
        sourcePath: app.directory,
        baseDir: app.directory,
        owner: { type: 'app-package', id: app.id, name: app.id, version: app.version, generation: app.generation },
        enabled,
        defaultPolicy: { enabled: app.enabled, invocation: 'manual' },
        hostPolicy: state.policies[`host:${id}`],
        projectPolicy: policies[id],
        invocation: 'manual',
        diagnostics: [],
        editable: false,
        removable: false,
      })
      if (enabled && app.resources?.skills?.length)
        await scanRoot({ origin: 'app-plugin', directory: app.directory }, app)
    }
    resolveCandidates(candidates)
    const catalog: ResourceCatalog = {
      hostId: this.hostId,
      dataRoot: this.dataRoot,
      cwd,
      generation: state.generation,
      items,
      diagnostics,
    }
    return { catalog, locations }
  }
}
