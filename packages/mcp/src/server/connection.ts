import { homedir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  McpAuthRequiredError,
  McpClient,
  McpHttpError,
  McpInitializeRejectedError,
  McpTimeoutError,
  STATELESS_PROTOCOL_VERSION,
  StdioTransport,
  StreamableHttpTransport,
  type AuthProvider,
  type McpProtocolMode,
} from '@earendil-works/pi-mcp'
import {
  createMcpAuthProvider,
  McpOAuthAuthorizationRequiredError,
  type McpOAuthClientOptions,
  type OAuthChallenge,
} from '@earendil-works/pi-mcp/oauth'
import type { McpServerConfig } from '@earendil-works/pi-coding-agent'
import type { McpCheck, McpService } from '@pi-meme/contracts/mcp'
import { serviceProcessEnvironment } from '@pi-meme/pi-runtime/sdk/managed-process'
import type { DesktopMcpOAuthCredentials } from './runtime-config'
import { containsSecretReference } from './private-config'

type Http = Extract<McpServerConfig, { url: string }>
export function authentication(config: McpServerConfig): McpService['authentication'] {
  if (!('url' in config)) return 'environment'
  if (config.auth) return 'provider'
  return Object.keys(config.headers ?? {}).some((key) => key.toLowerCase() === 'authorization') ? 'headers' : 'auto'
}

function literalCredential(value: string) {
  if (value.trimStart().startsWith('!') || containsSecretReference(value))
    throw new Error('MCP 凭据必须是已解析的字面值')
  return value
}
function literalValues(input?: Record<string, string>) {
  return Object.fromEntries(Object.entries(input ?? {}).map(([key, value]) => [key, literalCredential(value)]))
}
function expandHome(value: string) {
  return value === '~'
    ? homedir()
    : /^~\//.test(value) || (process.platform === 'win32' && value.startsWith('~\\'))
      ? path.join(homedir(), value.slice(2))
      : value
}
class PrivateStdioTransport extends StdioTransport {
  override get stderr() {
    return ''
  }

  override async start() {
    try {
      await super.start()
    } catch {
      throw new Error('MCP 本地进程启动失败')
    }
  }
}

type ProviderToken = (provider: string, url: string) => Promise<string | undefined>
type TransportOptions = { authProvider?: AuthProvider; providerToken?: ProviderToken; openGetStream?: boolean }

function boundAuth(config: Http, { authProvider, providerToken }: TransportOptions): AuthProvider | undefined {
  if (!config.auth) return authProvider
  if (!providerToken) throw new Error('此 MCP 连接缺少同源模型凭据读取器')
  const { provider } = config.auth
  return { token: () => providerToken(provider, config.url) }
}

export function createMcpTransport(config: McpServerConfig, cwd: string, options: TransportOptions = {}) {
  return 'url' in config
    ? new StreamableHttpTransport({
        url: config.url,
        headers: literalValues(config.headers),
        authProvider: boundAuth(config, options),
        openGetStream: options.openGetStream ?? true,
        fetch: async (input, init) => {
          if (config.auth && new URL(input).origin !== new URL(config.url).origin)
            throw new Error('MCP 请求不属于模型凭据授权的服务地址')
          const response = await fetch(input, { ...init, redirect: 'error' })
          if (response.ok) return response
          await response.body?.cancel().catch(() => {})
          return new Response(null, { status: response.status, headers: response.headers })
        },
      })
    : new PrivateStdioTransport({
        command: expandHome(config.command),
        args: config.args?.map(expandHome),
        env: Object.fromEntries(
          Object.entries(serviceProcessEnvironment(literalValues(config.env))).filter(
            (entry): entry is [string, string] => entry[1] !== undefined,
          ),
        ),
        inheritEnv: false,
        cwd: path.resolve(cwd, expandHome(config.cwd ?? '.')),
        stderr: 'pipe',
        maxStderrBytes: 1,
      })
}

export function oauthClient(
  name: string,
  config: Http,
  credentials: DesktopMcpOAuthCredentials,
): McpOAuthClientOptions {
  const { clientSecret, authServerMetadataUrl, ...options } = config.oauth ?? {}
  return {
    clientName: 'pi',
    serverUrl: config.url,
    store: credentials.forServer(name, config.url),
    clientMetadataDocuments: {
      baseUrl: 'https://pi.dev/oauth',
      listsRedirectUrl(value) {
        if (!URL.canParse(value)) return false
        const url = new URL(value)
        return (
          url.protocol === 'http:' &&
          ['localhost', '127.0.0.1'].includes(url.hostname) &&
          url.pathname === '/callback' &&
          !url.search &&
          !url.hash &&
          !url.username &&
          !url.password
        )
      },
    },
    settings: {
      ...options,
      clientSecret: clientSecret ? literalCredential(clientSecret) : undefined,
      authServerMetadataUrl: authServerMetadataUrl ? new URL(authServerMetadataUrl) : undefined,
    },
  }
}
export async function connectMcpClient(
  config: McpServerConfig,
  createClient: (protocol: McpProtocolMode) => McpClient,
  createTransport: () => ReturnType<typeof createMcpTransport>,
  options: { signal?: AbortSignal; onClient?: (client: McpClient) => void } = {},
): Promise<McpClient> {
  let protocol: McpProtocolMode = config.protocol ?? 'auto'
  let rejected: McpInitializeRejectedError | undefined
  for (;;) {
    const client = createClient(protocol)
    options.onClient?.(client)
    try {
      await client.connect(createTransport())
      return client
    } catch (error) {
      await client.close().catch(() => {})
      const shouldRetry =
        config.protocol === undefined &&
        !rejected &&
        !options.signal?.aborted &&
        !('url' in config) &&
        error instanceof McpInitializeRejectedError &&
        !(error.discoverError instanceof McpTimeoutError)
      if (!shouldRetry) throw rejected ?? error
      rejected = error
      protocol = STATELESS_PROTOCOL_VERSION
    }
  }
}

export async function probeMcpService(
  name: string,
  config: McpServerConfig,
  cwd: string,
  credentials: DesktopMcpOAuthCredentials,
  providerToken: ProviderToken,
) {
  let challenge: OAuthChallenge | undefined
  const checkedAt = new Date().toISOString()
  const timeoutMs = Math.min((config.timeout ?? 30) * 1000, 90_000)
  let client: McpClient | undefined
  let auth: ReturnType<typeof createMcpAuthProvider> | undefined
  const controller = new AbortController()
  const timer = setTimeout(() => {
    controller.abort()
    void client?.close().catch(() => {})
  }, timeoutMs)
  let check: McpCheck
  try {
    if ('url' in config && authentication(config) === 'auto') {
      const options = oauthClient(name, config, credentials)
      auth = createMcpAuthProvider({
        ...options,
        settings: () => options.settings,
        onChallenge: (value) => {
          challenge = value
        },
      })
    }
    const connected = await connectMcpClient(
      config,
      (protocol) =>
        new McpClient({
          name: 'pi-meme',
          version: '1',
          protocol,
          requestTimeoutMs: timeoutMs,
          roots: [{ uri: pathToFileURL(cwd).href, name: path.basename(cwd) }],
        }),
      () => createMcpTransport(config, cwd, { authProvider: auth, providerToken, openGetStream: false }),
      {
        signal: controller.signal,
        onClient: (next) => {
          client = next
        },
      },
    )
    const tools = connected.serverCapabilities?.tools ? (await connected.listTools()).length : 0
    check = { state: 'connected', checkedAt, tools }
  } catch (error) {
    const needsAuth = error instanceof McpOAuthAuthorizationRequiredError || error instanceof McpAuthRequiredError
    check = {
      state: needsAuth ? 'needs-auth' : 'failed',
      checkedAt,
      message: needsAuth
        ? authentication(config) === 'headers'
          ? '服务拒绝了请求头中的凭据'
          : '服务要求登录或补充授权'
        : error instanceof McpHttpError
          ? `服务返回 HTTP ${error.status}`
          : '连接失败，请检查服务地址、启动配置与网络',
    }
  } finally {
    clearTimeout(timer)
    await client?.close().catch(() => {})
    await auth?.settled()
  }
  return { check, challenge }
}
