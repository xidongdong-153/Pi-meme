import { createHash } from 'node:crypto'
import path from 'node:path'
import type { McpServerConfig, McpServerEntry } from '@earendil-works/pi-coding-agent'
import type { SecureCredentialStorage } from '@pi-meme/contracts/secure-storage'
import { storageLayoutRelativePaths as layout } from '@pi-meme/contracts/storage-paths'
import type { PiRuntimePaths } from '@pi-meme/pi-runtime/runtime-paths'
import { mcpAuthorization } from '../../shared/mcp/authorization'
import { object, serverError } from '../../shared/mcp/config'
import { hasAuthorization, readAuthorizations, readMcpFile } from './config-files'
import { containsSecretReference, editableMcpConfig, loadGlobalMcpConfig } from './private-config'

type Source = {
  config: Record<string, unknown>
  source: string
  definition: 'global' | 'project'
  override?: string
  error?: string
}
type Service = McpServerEntry & { revision: string; fingerprint: string; authorized: boolean; error?: string }
const policyKeys = new Set(['enabled', 'exposure', 'toolExposure'])

function mergeFile(sources: Map<string, Source>, file: string, scope: Source['definition'], errors: string[]) {
  const loaded = readMcpFile(file)
  if (loaded.error) {
    errors.push(loaded.error)
    return
  }
  const { mcpServers, ...options } = loaded.data
  if (scope === 'project' && containsSecretReference(options)) {
    errors.push(`${file}：项目 MCP 配置禁止引用 Host 凭据占位符`)
    return
  }
  for (const [name, raw] of Object.entries(mcpServers ?? {})) {
    const previous = sources.get(name)
    const config = object(raw) ? raw : {}
    let error: string | undefined
    if (!object(raw)) error = '服务配置必须是 JSON 对象'
    else if (scope === 'project' && (containsSecretReference(config) || containsSecretReference(name))) {
      error = '项目 MCP 配置禁止引用 Host 凭据占位符'
    } else if (scope === 'project' && previous && !('url' in config || 'command' in config || 'type' in config)) {
      if (Object.keys(config).every((key) => policyKeys.has(key))) {
        sources.set(name, { ...previous, config: { ...previous.config, ...config }, override: file })
        continue
      }
      error = '项目 MCP 局部覆盖只允许修改 enabled、exposure 和 toolExposure'
    }
    sources.set(name, { config, source: file, definition: scope, error })
  }
  return typeof options.autoEnableCodemode === 'boolean' ? options.autoEnableCodemode : undefined
}

function disabledEndpoint(config: Record<string, unknown>): McpServerConfig {
  return typeof config.url === 'string'
    ? { url: config.url, enabled: false }
    : { command: typeof config.command === 'string' ? config.command : '', enabled: false }
}

/** The defining file controls which credentials can be expanded; a project policy can never supply a connection field. */
export function loadDesktopMcpConfig(
  paths: PiRuntimePaths,
  cwd: string | undefined,
  credentials: SecureCredentialStorage,
  legacyDisabled = false,
) {
  const globalFile = path.join(paths.dataRoot, layout.mcpFile)
  const sources = new Map<string, Source>()
  const errors: string[] = []
  let autoEnableCodemode = mergeFile(sources, globalFile, 'global', errors)
  let workspace: `workspace:${string}` | undefined
  if (cwd) {
    workspace = `workspace:${paths.workspaceKey(cwd)}`
    for (const file of [
      path.join(cwd, '.pi', 'mcp.json'),
      path.join(paths.workspaceDirectory(cwd), 'mcp-overrides.json'),
    ])
      autoEnableCodemode = mergeFile(sources, file, 'project', errors) ?? autoEnableCodemode
  }
  let grants
  try {
    grants = readAuthorizations(paths.dataRoot)
  } catch (cause) {
    errors.push((cause as Error).message)
  }
  const namespaces = new Set<string>()
  const collisions = new Set<string>()
  for (const name of sources.keys()) {
    const namespace = name.replaceAll('-', '_')
    if (namespaces.has(namespace)) collisions.add(namespace)
    namespaces.add(namespace)
  }
  const services: Service[] = []
  for (const [name, entry] of sources) {
    let config = entry.config
    let error = entry.error
    if (!error) {
      try {
        if (entry.definition === 'global') config = loadGlobalMcpConfig(name, config, credentials)
        error =
          serverError(name, config) ??
          (collisions.has(name.replaceAll('-', '_')) ? '服务名称与其他服务的工具命名空间冲突' : undefined)
      } catch (cause) {
        error = (cause as Error).message
      }
    }
    if (error) errors.push(`${name}：${error}`)
    const fingerprint = mcpAuthorization(config)
    const effectiveScope = entry.override ? 'project' : entry.definition
    const scope = effectiveScope === 'global' ? 'global' : workspace
    const authorized =
      !!grants &&
      !!scope &&
      !error &&
      ((scope === 'global' && !legacyDisabled && !config.auth) || hasAuthorization(grants, scope, name, fingerprint))
    const revision = createHash('sha256')
      .update(
        JSON.stringify([
          entry.source,
          'command' in config ? cwd : null,
          fingerprint,
          config.exposure,
          config.toolExposure,
        ]),
      )
      .digest('hex')
    const effective = error
      ? disabledEndpoint(config)
      : !authorized || config.enabled === false
        ? { ...editableMcpConfig(config), enabled: false }
        : config
    services.push({
      name,
      source: entry.source,
      scope: effectiveScope,
      override: entry.override,
      config: effective as McpServerConfig,
      revision,
      fingerprint,
      authorized,
      error,
    })
  }
  return { servers: services, autoEnableCodemode, errors }
}
