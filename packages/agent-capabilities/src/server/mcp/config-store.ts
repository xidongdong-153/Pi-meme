import path from 'node:path'
import type { DeleteMcpServer, McpConfigSnapshot, SaveMcpServer } from '@pi-meme/contracts/mcp'
import type { SecureCredentialStorage } from '@pi-meme/contracts/secure-storage'
import { storageLayoutRelativePaths as layout } from '@pi-meme/contracts/storage-paths'
import { writeAtomicFile, writeConfigFile } from '@pi-meme/pi-runtime/config-file'
import { workspaceKey } from '@pi-meme/pi-runtime/runtime-paths'
import { mcpAuthorization } from '../../shared/mcp/authorization'
import { object, serverError } from '../../shared/mcp/config'
import {
  hasAuthorization,
  readAuthorizations,
  readMcpFile,
  serializeMcpFile,
  updateAuthorizations,
} from './config-files'
import { editableMcpConfig, loadGlobalMcpConfig, prepareMcpConfig, removeUnusedMcpSecrets } from './private-config'

const conflict = 'MCP 配置已被其他程序修改，请重新加载后再保存'

function uniqueNamespace(names: Iterable<string>, name: string, previous?: string) {
  for (const other of names)
    if (other !== previous && other.replaceAll('-', '_') === name.replaceAll('-', '_')) return false
  return true
}

export class McpConfigStore {
  readonly filePath: string
  private writing = false

  constructor(
    private readonly root: string,
    private readonly credentials: SecureCredentialStorage & { flush?: () => Promise<void> },
    private readonly providerAllowsOrigin: (provider: string, origin: string) => Promise<boolean>,
  ) {
    this.filePath = path.join(root, layout.mcpFile)
  }

  async snapshot(): Promise<McpConfigSnapshot> {
    const { revision, data, error } = readMcpFile(this.filePath)
    const result: McpConfigSnapshot = { path: this.filePath, revision, servers: [], error }
    let grants
    try {
      grants = readAuthorizations(this.root)
    } catch (cause) {
      result.error = (cause as Error).message
    }
    const entries = data.mcpServers ?? {}
    const names = Object.keys(entries)
    for (const [name, stored] of Object.entries(entries)) {
      if (!object(stored)) {
        result.servers.push({ name, config: null, authorized: false, error: '服务配置必须是 JSON 对象' })
        continue
      }
      let issue: string | undefined
      let authorized = false
      try {
        const config = loadGlobalMcpConfig(name, stored, this.credentials)
        issue = serverError(name, config)
        if (!issue && !uniqueNamespace(names, name, name)) issue = '服务名称与其他服务的工具命名空间冲突'
        authorized = !issue && !!grants && hasAuthorization(grants, 'global', name, mcpAuthorization(config))
      } catch (cause) {
        issue = (cause as Error).message
      }
      result.servers.push({ name, config: editableMcpConfig(stored), authorized, error: issue })
    }
    return result
  }

  async assertProviderOrigin(provider: string, url: string) {
    if (!(await this.providerAllowsOrigin(provider, new URL(url).origin)))
      throw new Error('MCP 服务地址必须与所用模型凭据的服务商同源')
  }

  private async exclusive<T>(change: () => Promise<T>) {
    if (this.writing) throw new Error('MCP 配置正在保存，请等待完成')
    this.writing = true
    try {
      return await change()
    } finally {
      this.writing = false
    }
  }

  private checkedFile(file: string, revision?: string) {
    const current = readMcpFile(file)
    if (current.error) throw new Error(current.error)
    if (revision !== undefined && revision !== current.revision) throw new Error(conflict)
    return current
  }

  save(input: SaveMcpServer, agent = false) {
    return this.exclusive(async () => {
      if (
        !input ||
        typeof input.revision !== 'string' ||
        typeof input.name !== 'string' ||
        (input.previousName !== undefined && typeof input.previousName !== 'string')
      )
        throw new Error('MCP 服务目标无效')
      const { name, previousName, revision } = input
      const { data } = this.checkedFile(this.filePath, revision)
      const grants = readAuthorizations(this.root)
      const servers = new Map(Object.entries(data.mcpServers ?? {}))
      if (previousName !== undefined && !servers.has(previousName)) throw new Error('原服务已不存在，请重新加载')
      if (name !== previousName && servers.has(name)) throw new Error('服务名称已存在')
      if (!uniqueNamespace(servers.keys(), name, previousName)) throw new Error('服务名称与其他服务的工具命名空间冲突')
      if (!object(input.config)) throw new Error('服务配置必须是 JSON 对象')
      const issue = serverError(name, input.config)
      if (issue) throw new Error(issue)
      const old = previousName === undefined ? undefined : servers.get(previousName)
      const previous = previousName !== undefined && object(old) ? { name: previousName, stored: old } : undefined
      const { additions, resolved, stored } = prepareMcpConfig(name, input.config, previous, this.credentials)
      const restoredIssue = serverError(name, resolved)
      if (restoredIssue) throw new Error(restoredIssue)
      const fingerprint = mcpAuthorization(resolved)
      if (agent) {
        const prior = previous && loadGlobalMcpConfig(previous.name, previous.stored, this.credentials)
        if (
          object(resolved.auth) &&
          !(previous?.name === name && hasAuthorization(grants, 'global', name, fingerprint))
        )
          throw new Error('Agent 只能使用已绑定到该服务地址的模型凭据')
        if (
          prior &&
          (name !== previousName || mcpAuthorization(prior) !== fingerprint) &&
          ['auth', 'headers', 'env', 'oauth'].some((key) => Object.hasOwn(prior, key))
        )
          throw new Error('Agent 无法更改使用已保存凭据的 MCP 连接')
      }
      if (resolved.enabled !== false && object(resolved.auth))
        await this.assertProviderOrigin(resolved.auth.provider as string, resolved.url as string)
      if (previousName !== undefined && previousName !== name) servers.delete(previousName)
      servers.set(name, stored)
      try {
        for (const [key, value] of additions) this.credentials.set(key, value)
        await this.credentials.flush?.()
        await writeConfigFile(this.filePath, serializeMcpFile(data, servers), () => {
          this.checkedFile(this.filePath, revision)
        })
      } catch (cause) {
        for (const key of additions.keys()) this.credentials.delete(key)
        await this.credentials.flush?.()
        throw cause
      }
      const changes = new Map<string, string | undefined>()
      if (previousName !== undefined) changes.set(previousName, undefined)
      changes.set(name, resolved.enabled === false ? undefined : fingerprint)
      await updateAuthorizations(this.root, grants, 'global', changes)
      removeUnusedMcpSecrets(new Set(changes.keys()), stored, this.credentials)
      await this.credentials.flush?.()
      return this.snapshot()
    })
  }

  delete(input: DeleteMcpServer) {
    return this.exclusive(async () => {
      if (!input || typeof input.name !== 'string' || typeof input.revision !== 'string')
        throw new Error('MCP 服务目标无效')
      const { data } = this.checkedFile(this.filePath, input.revision)
      const grants = readAuthorizations(this.root)
      const servers = new Map(Object.entries(data.mcpServers ?? {}))
      if (!servers.delete(input.name)) throw new Error('服务已不存在，请重新加载')
      await writeConfigFile(this.filePath, serializeMcpFile(data, servers), () => {
        this.checkedFile(this.filePath, input.revision)
      })
      await updateAuthorizations(this.root, grants, 'global', new Map([[input.name, undefined]]))
      removeUnusedMcpSecrets(new Set([input.name]), undefined, this.credentials)
      await this.credentials.flush?.()
      return this.snapshot()
    })
  }

  setWorkspaceEnabled(cwd: string, name: string, enabled: boolean, fingerprint: string) {
    return this.exclusive(async () => {
      const hash = workspaceKey(cwd)
      const file = path.join(this.root, layout.workspacesConfigDirectory, hash, 'mcp-overrides.json')
      const { data, revision } = this.checkedFile(file)
      const grants = readAuthorizations(this.root)
      const servers = new Map(Object.entries(data.mcpServers ?? {}))
      const previous = servers.get(name)
      servers.set(name, { ...(object(previous) ? previous : {}), enabled })
      await writeAtomicFile(file, serializeMcpFile(data, servers), path.dirname(file), () => {
        this.checkedFile(file, revision)
      })
      await updateAuthorizations(
        this.root,
        grants,
        `workspace:${hash}`,
        new Map([[name, enabled ? fingerprint : undefined]]),
      )
    })
  }
}
