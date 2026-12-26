import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { storageLayoutRelativePaths as layout } from '@pi-meme/contracts/storage-paths'
import { writeAtomicFile } from '@pi-meme/pi-runtime/config-file'
import { object } from '../../shared/mcp/config'

type Document = Record<string, unknown> & { mcpServers?: Record<string, unknown> }
export type AuthorizationScope = 'global' | `workspace:${string}`
export type Authorizations = Partial<Record<AuthorizationScope, Record<string, string>>>

function readText(file: string) {
  try {
    return readFileSync(file, 'utf8')
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause
    return undefined
  }
}

export function readMcpFile(file: string): { data: Document; revision: string; error?: string } {
  let content: string | undefined
  try {
    content = readText(file)
  } catch {
    return { data: {}, revision: '', error: `无法读取 MCP 配置 ${file}，请检查文件权限` }
  }
  const revision = createHash('sha256')
    .update(content === undefined ? 'missing' : `file:${content}`)
    .digest('hex')
  if (content === undefined) return { data: {}, revision }
  try {
    const parsed: unknown = JSON.parse(content)
    if (object(parsed) && (parsed.mcpServers === undefined || object(parsed.mcpServers))) {
      return { data: parsed as Document, revision }
    }
  } catch {
    // An unreadable or malformed file must never be overwritten.
  }
  return { data: {}, revision, error: `MCP 配置文件无效 ${file}，请修复后重新加载` }
}

export function serializeMcpFile(data: Document, servers: Map<string, unknown>) {
  const next: Document = { ...data, mcpServers: Object.fromEntries(servers) }
  delete next.desktopAuthorizedServers
  return `${JSON.stringify(next, null, 2)}\n`
}

export function readAuthorizations(root: string): Authorizations {
  try {
    const raw = readText(path.join(root, layout.mcpAuthorizationsFile))
    if (raw === undefined) return {}
    const parsed: unknown = JSON.parse(raw)
    if (
      object(parsed) &&
      Object.entries(parsed).every(
        ([scope, entries]) =>
          /^(?:global|workspace:[a-f0-9]{64})$/.test(scope) &&
          object(entries) &&
          Object.entries(entries).every(
            ([name, grant]) => /^[\w-]+$/.test(name) && typeof grant === 'string' && /^[a-f0-9]{64}$/.test(grant),
          ),
      )
    )
      return parsed as Authorizations
  } catch {
    // Do not reset an unreadable state file or grant implicit access.
  }
  throw new Error(`MCP 授权记录无效，请检查 ${layout.mcpAuthorizationsFile}`)
}

export function hasAuthorization(state: Authorizations, scope: AuthorizationScope, name: string, fingerprint: string) {
  const entries = state[scope]
  return !!entries && Object.hasOwn(entries, name) && entries[name] === fingerprint
}

/** The Host serializes config/override and authorization writes through its one McpConfigStore. */
export async function updateAuthorizations(
  root: string,
  state: Authorizations,
  scope: AuthorizationScope,
  changes: Map<string, string | undefined>,
) {
  const previous = state[scope]
  const entries = new Map(Object.entries(previous ?? {}))
  let changed = false
  for (const [name, grant] of changes) {
    if (entries.get(name) === grant) continue
    changed = true
    if (grant === undefined) entries.delete(name)
    else entries.set(name, grant)
  }
  if (!changed) return
  const next = { ...state }
  if (entries.size) next[scope] = Object.fromEntries(entries)
  else delete next[scope]
  const file = path.join(root, layout.mcpAuthorizationsFile)
  await writeAtomicFile(file, `${JSON.stringify(next, null, 2)}\n`, path.dirname(file))
}
