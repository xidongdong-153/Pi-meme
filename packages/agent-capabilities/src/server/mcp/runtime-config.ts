import { createHash } from 'node:crypto'
import path from 'node:path'
import type { InlineExtension, LoadedMcpConfig, McpServerConfig } from '@earendil-works/pi-coding-agent'
import type { McpOAuthState } from '@earendil-works/pi-mcp/oauth'
import type { McpReference, AcquireMcpRefreshLock } from '@pi-meme/contracts/mcp'
import type { SecureCredentialStorage } from '@pi-meme/contracts/secure-storage'
import { storageLayoutRelativePaths } from '@pi-meme/contracts/storage-paths'
import type { PiRuntimePaths } from '@pi-meme/pi-runtime/runtime-paths'
import { createMcpProviderTokenReader } from './provider-auth'
import { object } from '../../shared/mcp/config'
import { createMcpTransport } from './connection'
import { loadDesktopMcpConfig } from './config-loader'

export { loadDesktopMcpConfig }

export function createMcpRefreshLocks(): AcquireMcpRefreshLock {
  const tails = new Map<string, Promise<void>>()
  return async (key) => {
    const previous = tails.get(key) ?? Promise.resolve()
    const { promise, resolve } = Promise.withResolvers<void>()
    tails.set(key, promise)
    await previous
    return () => {
      resolve()
      if (tails.get(key) === promise) tails.delete(key)
    }
  }
}

export class DesktopMcpOAuthCredentials {
  constructor(
    private readonly storage: SecureCredentialStorage,
    private readonly changed?: (key: string, value?: string) => void,
    private readonly acquire: AcquireMcpRefreshLock = createMcpRefreshLocks(),
  ) {}

  private key(name: string, serverUrl: string) {
    const id = createHash('sha256').update(`${name}\0${serverUrl}`).digest('hex')
    return `mcp-oauth:${id}`
  }

  private state(key: string): McpOAuthState | undefined {
    const value = this.storage.get(key)
    if (!value) return undefined
    const parsed: unknown = JSON.parse(value)
    if (!object(parsed) || typeof parsed.serverUrl !== 'string') throw new Error('MCP OAuth 凭据格式无效')
    return parsed as unknown as McpOAuthState
  }

  forServer(name: string, serverUrl: string) {
    const key = this.key(name, serverUrl)
    return {
      load: () => this.state(key),
      save: (state: McpOAuthState) => {
        const value = JSON.stringify(state)
        this.storage.set(key, value)
        this.changed?.(key, value)
      },
      withRefreshLock: async <T>(fn: () => Promise<T>): Promise<T> => {
        const release = await this.acquire(key)
        try {
          return await fn()
        } finally {
          await release()
        }
      },
    }
  }

  tokens(name: string, serverUrl: string) {
    return this.state(this.key(name, serverUrl))?.tokens
  }

  remove(name: string, serverUrl: string) {
    const key = this.key(name, serverUrl)
    const removed = this.storage.delete(key)
    this.changed?.(key)
    return removed
  }
}

export function mcpToolsVisible(config: McpServerConfig) {
  return config.exposure !== 'hidden' || Object.values(config.toolExposure ?? {}).some((mode) => mode !== 'hidden')
}

export function createDesktopMcpExtension(
  sdk: typeof import('@earendil-works/pi-coding-agent'),
  paths: PiRuntimePaths,
  credentials: SecureCredentialStorage,
  legacyDisabled = false,
  registerReferences?: (validate: (refs: McpReference[]) => void) => void,
  acquire?: AcquireMcpRefreshLock,
): InlineExtension {
  const providerToken = createMcpProviderTokenReader(paths.agentDir, credentials)
  const options: NonNullable<Parameters<typeof sdk.createMcpExtension>[0]> = {
    loadConfig: (context): LoadedMcpConfig => {
      const loaded = loadDesktopMcpConfig(paths, context.cwd, credentials, legacyDisabled)
      registerReferences?.((refs) => {
        const current = loadDesktopMcpConfig(paths, context.cwd, credentials, legacyDisabled)
        for (const ref of refs) {
          const matches = (entry: (typeof loaded.servers)[number]) =>
            entry.name === ref.name &&
            entry.revision === ref.revision &&
            entry.config.enabled !== false &&
            mcpToolsVisible(entry.config)
          if (!loaded.servers.some(matches) || !current.servers.some(matches))
            throw new Error(`MCP 服务 ${ref.name} 已改变或不可用，请移除引用并重新选择`)
        }
      })
      return {
        ...loaded,
        // Pi interprets OAuth client secrets as templates even with a custom transport.
        servers: loaded.servers.map((entry) => {
          const config = entry.config
          if (!('url' in config) || !config.oauth?.clientSecret) return entry
          return {
            ...entry,
            config: {
              ...config,
              oauth: { ...config.oauth, clientSecret: config.oauth.clientSecret.replaceAll('$', () => '$$') },
            },
          }
        }),
      }
    },
    credentials: new DesktopMcpOAuthCredentials(credentials, undefined, acquire) as unknown as NonNullable<
      NonNullable<Parameters<typeof sdk.createMcpExtension>[0]>['credentials']
    >,
    createTransport: (entry, cwd, authProvider) =>
      createMcpTransport(entry.config, cwd, { authProvider, providerToken }),
    logPath: path.join(paths.dataRoot, storageLayoutRelativePaths.mcpLogFile),
  }
  return {
    name: 'pi-meme-mcp',
    factory: (pi) =>
      sdk.createMcpExtension(options)({
        ...pi,
        registerCommand: (name, command) => {
          if (name !== 'mcp') pi.registerCommand(name, command)
        },
      }),
  }
}
