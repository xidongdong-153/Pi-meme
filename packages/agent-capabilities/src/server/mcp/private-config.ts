import { createHash, randomBytes } from 'node:crypto'
import { mcpSecretCredentialPrefix } from '@pi-meme/contracts/mcp'
import type { SecureCredentialStorage } from '@pi-meme/contracts/secure-storage'
import { object } from '../../shared/mcp/config'

const saved = '[已保存]'
const slotPrefix = '$PI_MEME_SECRET_MCP_'
const slotPattern = /^\$PI_MEME_SECRET_MCP_([a-f0-9]{24})$/
const invalidSlot = 'MCP 凭据缺失或与当前服务、字段或连接目标不匹配，请重新填写凭据'
const publicFields = [
  'command',
  'args',
  'cwd',
  'url',
  'type',
  'description',
  'timeout',
  'protocol',
  'enabled',
  'exposure',
  'toolExposure',
]
const publicOAuth = [
  'clientId',
  'scope',
  'clientName',
  'callbackPort',
  'callbackUrl',
  'authServerMetadataUrl',
  'clientRegistration',
]
type Config = Record<string, unknown>
type Group = 'headers' | 'env' | 'oauth'

export function containsSecretReference(value: unknown) {
  return /\$\{?PI_MEME_SECRET_/.test(typeof value === 'string' ? value : (JSON.stringify(value) ?? ''))
}

function fields(config: Config, names: string[]) {
  return Object.fromEntries(names.filter((name) => Object.hasOwn(config, name)).map((name) => [name, config[name]]))
}

function mapSecrets(config: Config, map: (group: Group, key: string, value: string) => string): Config {
  const next = { ...config }
  for (const group of ['headers', 'env'] as const) {
    const values = config[group]
    if (object(values))
      next[group] = Object.fromEntries(
        Object.entries(values).map(([key, value]) => [key, typeof value === 'string' ? map(group, key, value) : value]),
      )
  }
  if (object(config.oauth) && typeof config.oauth.clientSecret === 'string')
    next.oauth = { ...config.oauth, clientSecret: map('oauth', 'clientSecret', config.oauth.clientSecret) }
  return next
}

function targetFingerprint(config: Config) {
  if (typeof config.url === 'string' && URL.canParse(config.url)) {
    const url = new URL(config.url)
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.origin
  } else if (typeof config.command === 'string') {
    const invocation = JSON.stringify([config.command, config.args ?? [], config.cwd ?? null])
    return `stdio:${createHash('sha256').update(invocation).digest('hex')}`
  }
  throw new Error(invalidSlot)
}

function binding(serverName: string, config: Config, group: Group, key: string) {
  return {
    serverName,
    field: `${group}.${key}`,
    targetFingerprint: targetFingerprint(config),
    // OAuth sends this field to the authorization server, not just the resource server.
    oauthClient:
      group === 'oauth' && object(config.oauth)
        ? JSON.stringify([config.oauth.clientId ?? null, config.oauth.authServerMetadataUrl ?? null])
        : undefined,
  }
}

function readSlot(ref: string, expected: ReturnType<typeof binding>, credentials: SecureCredentialStorage) {
  const id = slotPattern.exec(ref)?.[1]
  const raw = id && credentials.get(`${mcpSecretCredentialPrefix}${id}`)
  let entry: unknown
  try {
    entry = raw && JSON.parse(raw)
  } catch {
    throw new Error(invalidSlot)
  }
  if (
    !object(entry) ||
    entry.serverName !== expected.serverName ||
    entry.field !== expected.field ||
    entry.targetFingerprint !== expected.targetFingerprint ||
    entry.oauthClient !== expected.oauthClient ||
    typeof entry.value !== 'string'
  )
    throw new Error(invalidSlot)
  return entry.value
}

export function loadGlobalMcpConfig(name: string, config: Config, credentials: SecureCredentialStorage) {
  const resolved = mapSecrets(config, (group, key, value) =>
    containsSecretReference(value) ? readSlot(value, binding(name, config, group, key), credentials) : value,
  )
  if (containsSecretReference(resolved))
    throw new Error('MCP 凭据占位符只能用于所属服务的请求头、环境变量或 OAuth Client Secret')
  return resolved
}

export function editableMcpConfig(config: Config): Config {
  const redacted = (group: Config) => Object.fromEntries(Object.keys(group).map((key) => [key, saved]))
  return {
    ...fields(config, publicFields),
    ...(object(config.auth) ? { auth: fields(config.auth, ['provider']) } : {}),
    ...(object(config.headers) ? { headers: redacted(config.headers) } : {}),
    ...(object(config.env) ? { env: redacted(config.env) } : {}),
    ...(object(config.oauth)
      ? {
          oauth: {
            ...fields(config.oauth, publicOAuth),
            ...(typeof config.oauth.clientSecret === 'string' ? { clientSecret: saved } : {}),
          },
        }
      : {}),
  }
}

export function prepareMcpConfig(
  name: string,
  config: Config,
  previous: { name: string; stored: Config } | undefined,
  credentials: SecureCredentialStorage,
) {
  if (containsSecretReference(config)) throw new Error('请直接填写凭据，不要粘贴凭据占位符')
  const additions = new Map<string, string>()
  const slots = new Map<string, string>()
  const resolved = mapSecrets(config, (group, key, input) => {
    const expected = binding(name, config, group, key)
    let value = input
    if (value === saved) {
      const oldGroup = previous?.stored[group]
      const old = object(oldGroup) && Object.hasOwn(oldGroup, key) ? oldGroup[key] : undefined
      if (!previous || previous.name !== name || typeof old !== 'string') throw new Error(invalidSlot)
      const original = binding(previous.name, previous.stored, group, key)
      if (original.targetFingerprint !== expected.targetFingerprint || original.oauthClient !== expected.oauthClient)
        throw new Error(invalidSlot)
      if (containsSecretReference(old)) {
        const secret = readSlot(old, expected, credentials)
        slots.set(expected.field, old)
        return secret
      }
      value = old
    }
    const id = randomBytes(12).toString('hex')
    additions.set(`${mcpSecretCredentialPrefix}${id}`, JSON.stringify({ ...expected, value }))
    slots.set(expected.field, `${slotPrefix}${id}`)
    return value
  })
  if (containsSecretReference(resolved)) throw new Error(invalidSlot)
  const stored = mapSecrets(resolved, (group, key) => slots.get(`${group}.${key}`)!)
  return { additions, resolved, stored }
}

export function removeUnusedMcpSecrets(
  names: Set<string>,
  keep: Config | undefined,
  credentials: SecureCredentialStorage,
) {
  const retained = new Set<string>()
  if (keep)
    mapSecrets(keep, (_group, _key, value) => {
      const id = slotPattern.exec(value)?.[1]
      if (id) retained.add(`${mcpSecretCredentialPrefix}${id}`)
      return value
    })
  for (const [key, value] of credentials.entries(mcpSecretCredentialPrefix)) {
    if (retained.has(key)) continue
    let entry: unknown
    try {
      entry = JSON.parse(value)
    } catch {
      continue
    }
    if (object(entry) && typeof entry.serverName === 'string' && names.has(entry.serverName)) credentials.delete(key)
  }
}
