export type ResourceKind = 'skill' | 'app-plugin'
export type ResourceScope = 'builtin' | 'host' | 'project'
export const resourceOrigins = [
  'builtin',
  'project-pi',
  'project-agents',
  'meme-user',
  'pi-agent',
  'user-agents',
  'app-plugin',
] as const
export type ResourceOrigin = (typeof resourceOrigins)[number]
export type ResourceRemoveConfirmation = { revision: string; linkOnly: boolean }
export type ResourceInvocation = 'automatic' | 'manual'
export type ResourcePolicy = { enabled?: boolean; invocation?: ResourceInvocation }
export type ResourceOwner = {
  id: string
  type: 'loose' | 'app-package' | 'builtin'
  name?: string
  version?: string
  generation?: number
}
export type ResourceItem = {
  id: string
  kind: ResourceKind
  name: string
  displayName?: string
  description?: string
  shortDescription?: string
  revision: string
  path: string
  sourcePath: string
  baseDir: string
  scope: ResourceScope
  origin: ResourceOrigin
  ancestorDepth?: number
  symlink?: { isSymlink: boolean; targetPath?: string }
  owner: ResourceOwner
  enabled: boolean
  defaultPolicy: ResourcePolicy
  hostPolicy?: ResourcePolicy
  projectPolicy?: ResourcePolicy
  invocation: ResourceInvocation
  shadowedBy?: string
  conflict?: boolean
  loadError?: string
  diagnostics: string[]
  editable: boolean
  removable: boolean
}
export type ResourceSnapshot = {
  id: string
  generation: number
  cwd: string
  skills: ResourceItem[]
  appPlugins?: ResourceItem[]
}
export type ResourceCatalog = {
  hostId?: string
  generation: number
  cwd?: string
  dataRoot: string
  items: ResourceItem[]
  diagnostics: string[]
}
type ResourceRevision = { id: string; revision: string }
type SkillSources = {
  path: string
  content: string
  archiveBase64: string
  files: Array<{ path: string; content: string; encoding?: 'utf8' | 'base64' }>
  from: ResourceRevision
}
export type ResourceImportInput = {
  [Source in keyof SkillSources]: Pick<SkillSources, Source> &
    Partial<Record<Exclude<keyof SkillSources, Source>, never>> & {
      kind?: 'skill'
      name?: string
      replace?: Source extends 'from' ? never : ResourceRevision
    }
}[keyof SkillSources]
export type ResourceSkillSaveInput = { id?: string; name?: string; content: string; revision?: string }
export type ResourcePolicyInput = {
  id: string
  scope: 'host' | 'project'
  reset?: boolean
  cwd?: string
  enabled?: boolean
  invocation?: ResourceInvocation
}
export type ResourceAppPackage = {
  id: string
  version: string
  generation: number
  directory: string
  enabled: boolean
  display?: { name?: string; description?: string }
  resources?: { skills?: string[]; themes?: string[]; assets?: string[] }
}
