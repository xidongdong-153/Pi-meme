import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { assertLocalHostUrl, defaultDevelopmentHostPort, hostPort, localHostUrl } from '@pi-meme/contracts/host-runtime'
import { defaultMcpHomeRelativePath } from '@pi-meme/contracts/storage-paths'
import { z } from 'zod'

const envName = z.string().regex(/^[A-Za-z_]\w{0,127}$/)
const identifier = z.string().min(1).max(128).regex(/^\S+$/)
const transport = z.enum(['http', 'stdio'])
const hostSchema = z
  .object({
    name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,47}$/),
    url: z.string().max(2048).transform(assertLocalHostUrl),
    tokenEnv: envName.optional(),
    hostId: identifier.optional(),
    allowWrites: z.boolean().default(false),
    allowProjectRegistration: z.boolean().default(false),
    projectIds: z.array(identifier).max(2000).optional(),
    allowStandaloneSessions: z.boolean().optional(),
  })
  .strict()

const configSchema = z
  .object({
    transport: transport.default('http'),
    hostname: z.enum(['127.0.0.1', 'localhost', '::1', '[::1]']).default('127.0.0.1'),
    port: z.number().int().min(0).max(65535).default(4311),
    tokenEnv: envName.optional(),
    clientId: z.string().min(1).max(64).regex(/^\S+$/).default('pi-meme-mcp'),
    allowedOrigins: z.array(z.string().max(2048)).max(32).default([]),
    requestTimeoutMs: z.number().int().min(1000).max(300000).default(30000),
    hosts: z.array(hostSchema).min(1).max(32),
  })
  .strict()

export type HostConfiguration = Omit<z.infer<typeof hostSchema>, 'allowStandaloneSessions'> & {
  token?: string
  allowStandaloneSessions: boolean
}
export type McpConfiguration = Omit<z.infer<typeof configSchema>, 'hosts'> & {
  hosts: HostConfiguration[]
  token?: string
  clientDirectory: string
}

function booleanEnvironment(environment: NodeJS.ProcessEnv, key: string) {
  const value = environment[key]
  if (value === undefined || value === 'false') return false
  if (value === 'true') return true
  throw new Error(`${key} 只接受 true 或 false`)
}

function secret(environment: NodeJS.ProcessEnv, key: string, minimum = 1) {
  const value = environment[key]
  if (!value || value.length < minimum || value.length > 512 || /\s/.test(value)) {
    throw new Error(`请为 ${key} 设置 ${minimum}–512 字符的无空白令牌`)
  }
  return value
}

function portNumber(value: string) {
  if (!/^\d+$/.test(value) || Number(value) > 65535) throw new Error('MCP 端口必须是 0 到 65535 的整数')
  return Number(value)
}

export async function loadConfiguration(
  options: { file?: string; transport?: string; port?: string; dev?: boolean } = {},
  environment: NodeJS.ProcessEnv = process.env,
): Promise<McpConfiguration> {
  let input: unknown
  const file = options.file ?? environment.PI_MEME_MCP_CONFIG
  if (file) {
    if (options.dev) throw new Error('使用 JSON 配置时请在 hosts 中填写开发 Host 地址')
    const bytes = await readFile(file)
    if (bytes.length > 1024 * 1024) throw new Error('MCP 配置文件不能超过 1 MiB')
    try {
      input = JSON.parse(bytes.toString('utf8'))
    } catch {
      throw new Error('MCP 配置文件必须是有效 JSON')
    }
  } else {
    if (
      [environment.PI_MEME_MCP_PUBLIC_URL, environment.PI_MEME_MCP_TLS_CERT, environment.PI_MEME_MCP_TLS_KEY].some(
        (value) => value !== undefined,
      )
    )
      throw new Error('本机 MCP 使用回环 HTTP，请移除 MCP 的公网地址和 TLS 监听参数')
    const port = options.port ?? environment.PI_MEME_MCP_PORT
    const url = options.dev
      ? (environment.PI_MEME_DEV_HOST_URL ??
        localHostUrl(hostPort(environment.PI_MEME_DEV_PORT, defaultDevelopmentHostPort)))
      : (environment.PI_MEME_HOST_URL ?? localHostUrl())
    input = {
      transport: environment.PI_MEME_MCP_TRANSPORT,
      hostname: environment.PI_MEME_MCP_HOST,
      port: port === undefined ? undefined : portNumber(port),
      hosts: [
        {
          name: 'local',
          url,
          tokenEnv: environment.PI_MEME_HOST_TOKEN === undefined ? undefined : 'PI_MEME_HOST_TOKEN',
          hostId: environment.PI_MEME_HOST_ID,
          allowWrites: booleanEnvironment(environment, 'PI_MEME_MCP_ALLOW_WRITE'),
          allowProjectRegistration: booleanEnvironment(environment, 'PI_MEME_MCP_ALLOW_PROJECT_REGISTRATION'),
        },
      ],
    }
  }
  const parsed = configSchema.safeParse(input)
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'config'}: ${issue.message}`)
    throw new Error(`MCP 配置无效：${issues.join('；')}`)
  }
  const config = parsed.data
  if (options.transport !== undefined) config.transport = transport.parse(options.transport)
  if (file && options.port !== undefined) config.port = portNumber(options.port)
  const names = new Set<string>()
  const hosts = config.hosts.map((host): HostConfiguration => {
    if (names.has(host.name)) throw new Error(`Host 名称重复：${host.name}`)
    names.add(host.name)
    if (host.allowProjectRegistration && (!host.allowWrites || host.projectIds !== undefined)) {
      throw new Error(`${host.name}：项目登记需要 allowWrites=true 且不能与 projectIds 限定同时开启`)
    }
    return {
      ...host,
      allowStandaloneSessions: host.allowStandaloneSessions ?? host.projectIds === undefined,
      token: host.tokenEnv ? secret(environment, host.tokenEnv) : undefined,
    }
  })
  for (const origin of config.allowedOrigins) {
    if (assertLocalHostUrl(origin) !== origin) throw new Error('allowedOrigins 只接受本机 HTTP(S) origin')
  }
  const tokenEnv = config.tokenEnv ?? (environment.PI_MEME_MCP_TOKEN === undefined ? undefined : 'PI_MEME_MCP_TOKEN')
  const token = config.transport === 'http' && tokenEnv ? secret(environment, tokenEnv, 32) : undefined
  if (token && !/^[\w.~+/-]+=*$/.test(token)) throw new Error(`${tokenEnv} 必须使用 ASCII Bearer token 字符`)
  return {
    ...config,
    hosts,
    token,
    clientDirectory: path.resolve(environment.PI_MEME_MCP_HOME || path.join(homedir(), defaultMcpHomeRelativePath)),
  }
}
