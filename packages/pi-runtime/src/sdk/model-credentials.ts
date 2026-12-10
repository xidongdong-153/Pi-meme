import { randomBytes } from 'node:crypto'
import type { Credential } from '@earendil-works/pi-ai'
import type { SecureCredentialStorage } from '@pi-meme/contracts/secure-storage'

export type ModelDefinition = Record<string, unknown>
type HeaderSlot = { scope: string; name: string; origin: string; value: string }
export type ModelSecrets = { credential?: Credential; origin?: string; env?: Record<string, HeaderSlot> }
export const modelBindingError = '凭据不属于当前服务商、地址或请求头，请重新填写或清除后保存'
const slotPattern = /^\$(PI_MEME_SECRET_MODEL_[a-f0-9]{24})$/

export function modelCredentialKey(id: string) {
  return `model-provider:${id}`
}

export function readModelSecrets(storage: SecureCredentialStorage, id: string): ModelSecrets {
  const raw = storage.get(modelCredentialKey(id))
  if (raw === undefined) return {}
  try {
    const value = JSON.parse(raw)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {
    throw new Error('模型凭据格式无效')
  }
  throw new Error('模型凭据格式无效')
}

export function modelEndpoint(value: unknown): URL {
  if (typeof value !== 'string' || !URL.canParse(value)) throw new Error('Base URL 必须是完整的 HTTP(S) 地址')
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    throw new Error('Base URL 必须是 HTTP(S) 地址，不能包含凭据、查询参数或片段')
  return url
}

export function literalModelSecret(value: unknown, label: string): string {
  if (typeof value !== 'string' || /[\r\n]/.test(value)) throw new Error(`${label}必须是单行字符串`)
  if (value.trimStart().startsWith('!') || /\$\{?[a-z_]\w*/i.test(value))
    throw new Error(`${label}不能使用命令或环境变量，请填写实际值`)
  return value
}

export function modelHeaders(value: unknown): Record<string, string> | undefined {
  if (value === undefined) return undefined
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('请求头必须是 JSON 对象')
  const entries = Object.entries(value)
  const names = new Set<string>()
  for (const [name, entry] of entries) {
    if (!/^[!#$%&'*+.^`|~\w-]+$/.test(name) || typeof entry !== 'string' || /[\r\n]/.test(entry))
      throw new Error('请求头名称或值无效')
    if (names.has(name.toLowerCase())) throw new Error('请求头名称不能重复')
    names.add(name.toLowerCase())
  }
  return value as Record<string, string>
}

export function modelHeaderGroups(provider: ModelDefinition): Array<[string, ModelDefinition]> {
  const entries: Array<[string, ModelDefinition]> = [['provider', provider]]
  for (const model of Array.isArray(provider.models) ? provider.models : [])
    if (model && typeof model.id === 'string') entries.push([`model:${model.id}`, model])
  const overrides = provider.modelOverrides
  if (overrides && typeof overrides === 'object' && !Array.isArray(overrides))
    for (const [id, model] of Object.entries(overrides))
      if (model && typeof model === 'object' && !Array.isArray(model))
        entries.push([`override:${id}`, model as ModelDefinition])
  return entries
}

export function modelTargetOrigins(provider: ModelDefinition) {
  const origin = provider.baseUrl === undefined ? undefined : modelEndpoint(provider.baseUrl).origin
  const targets = new Set<string>()
  for (const [, entry] of modelHeaderGroups(provider)) {
    if (entry.baseUrl === undefined) continue
    const target = modelEndpoint(entry.baseUrl).origin
    if (origin && target !== origin) throw new Error('模型地址必须与服务商同源；不同地址请分别声明服务商')
    targets.add(target)
  }
  return { origin, targets }
}

export function assertModelKeyBinding(
  secrets: ModelSecrets,
  provider: ModelDefinition,
  nativeOrigins: ReadonlySet<string> | undefined,
) {
  const { origin, targets } = modelTargetOrigins(provider)
  if (!secrets.credential || provider.apiKey !== undefined) return
  if (
    secrets.origin !== undefined
      ? origin !== secrets.origin
      : [...targets].some((target) => !nativeOrigins?.has(target))
  )
    throw new Error(modelBindingError)
}

export function resolveModelHeader(
  value: string,
  secrets: ModelSecrets,
  origin: string | undefined,
  scope: string,
  name: string,
) {
  const variable = slotPattern.exec(value)?.[1]
  if (!variable) return literalModelSecret(value, '请求头')
  const slot = secrets.env?.[variable]
  if (!slot || !origin || slot.scope !== scope || slot.name !== name.toLowerCase() || slot.origin !== origin)
    throw new Error(modelBindingError)
  return literalModelSecret(slot.value, '请求头')
}

/** 设置页只传空值表示保留该字段。只有重新输入的值才可绑定到新目标。 */
export function sealModelHeaders(
  input: unknown,
  previous: unknown,
  previousOrigin: string | undefined,
  origin: string,
  scope: string,
  secrets: ModelSecrets,
  env: NonNullable<ModelSecrets['env']>,
) {
  const entries = Object.entries(modelHeaders(input) ?? {})
  if (!entries.length) return undefined
  const old = new Map(Object.entries(modelHeaders(previous) ?? {}).map(([name, value]) => [name.toLowerCase(), value]))
  return Object.fromEntries(
    entries.map(([name, value]) => {
      const field = name.toLowerCase()
      const existing = old.get(field)
      if (value === '' && existing) {
        if (previousOrigin !== origin) throw new Error(modelBindingError)
        value = resolveModelHeader(existing, secrets, origin, scope, name)
        const retained = slotPattern.exec(existing)?.[1]
        if (retained) {
          env[retained] = secrets.env![retained]!
          return [name, existing]
        }
      }
      if (!value) return [name, '']
      const variable = `PI_MEME_SECRET_MODEL_${randomBytes(12).toString('hex')}`
      env[variable] = { name: field, scope, origin, value: literalModelSecret(value, '请求头') }
      return [name, `$${variable}`]
    }),
  )
}

/** 仅在该服务商自己的凭据记录内解析字段；SDK 得到的字面量不再触发命令或进程环境插值。 */
export function sdkModelDefinition(
  provider: ModelDefinition,
  secrets: ModelSecrets,
  nativeOrigins?: ReadonlySet<string>,
) {
  assertModelKeyBinding(secrets, provider, nativeOrigins)
  const origin = provider.baseUrl === undefined ? undefined : modelEndpoint(provider.baseUrl).origin
  const next = structuredClone(provider)
  const literal = (value: string) => value.replaceAll('$', () => '$$')
  if (provider.apiKey !== undefined) next.apiKey = literal(literalModelSecret(provider.apiKey, 'API Key'))
  for (const [scope, group] of modelHeaderGroups(next)) {
    const headers = modelHeaders(group.headers)
    if (headers)
      group.headers = Object.fromEntries(
        Object.entries(headers).map(([name, value]) => [
          name,
          literal(resolveModelHeader(value, secrets, origin, scope, name)),
        ]),
      )
  }
  return next
}
