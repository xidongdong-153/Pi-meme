import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { parse, type ParseError } from 'jsonc-parser'
import { readModelDocument } from '@pi-meme/pi-runtime/sdk/model-document'
import type { SecureCredentialStorage } from '@pi-meme/contracts/secure-storage'
import { storageLayoutRelativePaths as layout } from '@pi-meme/contracts/storage-paths'
import { writeConfigFile } from '@pi-meme/pi-runtime/config-file'
import { thinkingLevels } from '@pi-meme/contracts/pi'
import {
  modelApis,
  type ConfiguredModel,
  type DiscoverModels,
  type ModelConfigSnapshot,
  type SaveModelProvider,
} from '@pi-meme/contracts/model-config'
import { loadPiSdk } from '@pi-meme/pi-runtime/sdk/load'
import {
  desktopBuiltinProviderIds,
  desktopBuiltinProviderOrigins,
  validateDesktopModelsFile,
} from '@pi-meme/pi-runtime/sdk/model-runtime'
import {
  assertModelKeyBinding,
  literalModelSecret,
  modelBindingError,
  modelCredentialKey,
  modelEndpoint as endpoint,
  modelHeaderGroups,
  modelHeaders as stringHeaders,
  readModelSecrets,
  resolveModelHeader,
  sdkModelDefinition,
  sealModelHeaders,
  type ModelSecrets,
} from '@pi-meme/pi-runtime/sdk/model-credentials'

type JsonObject = Record<string, unknown>
export function object(value: unknown, label: string): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label}必须是 JSON 对象`)
  return value as JsonObject
}
export function validateApi(value: unknown) {
  if (!modelApis.includes(value as (typeof modelApis)[number])) throw new Error('请选择支持的 API 协议')
}
function validateCompat(value: unknown) {
  if (value === undefined) return
  const compat = object(value, 'compat')
  for (const [key, entry] of Object.entries(compat)) {
    if (/^(?:supports|requires|sendSession|forceAdaptive|allowEmptySignature)/.test(key) && typeof entry !== 'boolean')
      throw new Error(`compat.${key} 必须是布尔值`)
  }
  if (
    compat.maxTokensField !== undefined &&
    !['max_tokens', 'max_completion_tokens'].includes(String(compat.maxTokensField))
  )
    throw new Error('compat.maxTokensField 必须是 max_tokens 或 max_completion_tokens')
}
function displayEndpoint(value: unknown) {
  if (typeof value !== 'string') return ''
  try {
    endpoint(value)
    return value
  } catch {
    return ''
  }
}
function secretHeaders(value: unknown) {
  const headers = stringHeaders(value)
  return headers ? Object.fromEntries(Object.keys(headers).map((key) => [key, ''])) : undefined
}
export function validateThinkingLevelMap(value: unknown): Record<string, string | null> {
  const map = object(value, '思考等级映射')
  for (const [key, val] of Object.entries(map)) {
    if (
      !(thinkingLevels as readonly string[]).includes(key) ||
      (val !== null && (typeof val !== 'string' || !val.trim()))
    )
      throw new Error('思考等级映射的键必须是 Pi 思考等级，值必须是非空字符串或 null')
  }
  return map as Record<string, string | null>
}
function validateModel(value: unknown): ConfiguredModel {
  const model = object(value, '模型')
  if (typeof model.id !== 'string' || !model.id.trim()) throw new Error('模型 ID 不能为空')
  if (model.name !== undefined && (typeof model.name !== 'string' || !model.name.trim()))
    throw new Error('模型名称不能为空')
  if (model.api !== undefined) validateApi(model.api)
  if (model.baseUrl !== undefined) endpoint(model.baseUrl)
  for (const field of ['contextWindow', 'maxTokens']) {
    if (model[field] !== undefined && (!Number.isSafeInteger(model[field]) || Number(model[field]) <= 0))
      throw new Error(`模型 ${model.id} 的 ${field} 必须是正整数`)
  }
  if (model.reasoning !== undefined && typeof model.reasoning !== 'boolean') throw new Error('思考支持必须是布尔值')
  if (
    model.input !== undefined &&
    (!Array.isArray(model.input) ||
      !model.input.includes('text') ||
      model.input.some((v) => v !== 'text' && v !== 'image'))
  )
    throw new Error('模型输入必须包含 text，可选 image')
  stringHeaders(model.headers)
  validateCompat(model.compat)
  if (model.thinkingLevelMap !== undefined) {
    const map = validateThinkingLevelMap(model.thinkingLevelMap)
    if (
      model.reasoning &&
      !thinkingLevels.some(
        (level) => map[level] !== null && ((level !== 'xhigh' && level !== 'max') || map[level] !== undefined),
      )
    )
      throw new Error('支持思考的模型必须至少保留一个思考档位')
  }
  return model as ConfiguredModel
}
const editableFields = [
  'id',
  'name',
  'api',
  'baseUrl',
  'contextWindow',
  'maxTokens',
  'reasoning',
  'input',
  'headers',
  'compat',
  'thinkingLevelMap',
] as const
/** Read defaults without constructing SDK settings managers or applying migrations. */
export async function readConfiguredModelDefaults(agentDir: string) {
  let raw: string
  try {
    raw = await readFile(path.join(agentDir, layout.settingsFile), 'utf8')
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === 'ENOENT')
      return { status: 'missing', source: 'host-settings', model: null, thinkingLevel: null }
    throw new Error('模型默认配置不可读取')
  }
  const errors: ParseError[] = []
  const parsed = parse(raw.replace(/^\uFEFF/, ''), errors, { allowTrailingComma: true }) as unknown
  if (errors.length || !parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new Error('模型默认配置无效')
  const value = parsed as Record<string, unknown>
  const levels = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
  return {
    status: 'configured',
    source: 'host-settings',
    model:
      typeof value.defaultProvider === 'string' && typeof value.defaultModel === 'string'
        ? { provider: value.defaultProvider, id: value.defaultModel }
        : null,
    thinkingLevel:
      typeof value.defaultThinkingLevel === 'string' && levels.includes(value.defaultThinkingLevel)
        ? value.defaultThinkingLevel
        : null,
  }
}

/** Only credential metadata leaves this helper; it never refreshes or resolves auth. */
export async function readConfiguredModelAuth(credentials: SecureCredentialStorage) {
  const stored = credentials.entries('model-provider:').map(([key, raw]) => {
    const provider = key.slice('model-provider:'.length)
    try {
      const value = JSON.parse(raw) as { credential?: { type?: unknown; key?: unknown }; env?: unknown }
      const type = value?.credential?.type
      return {
        provider,
        configured:
          type === 'oauth' ||
          (type === 'api_key' && typeof value.credential?.key === 'string' && Boolean(value.credential.key)),
        authType: type === 'oauth' || type === 'api_key' ? type : 'unknown',
        source: 'host-credential-store',
        status: 'stored',
        validity: 'unknown',
        headersConfigured: Boolean(value?.env && typeof value.env === 'object' && Object.keys(value.env).length),
      }
    } catch {
      return {
        provider,
        configured: false,
        authType: 'unknown',
        source: 'host-credential-store',
        status: 'invalid',
        validity: 'unknown',
      }
    }
  })
  const known = new Set(stored.map((entry) => entry.provider))
  const unconfigured = [...(await desktopBuiltinProviderIds())]
    .filter((provider) => !known.has(provider))
    .map((provider) => ({
      provider,
      configured: false,
      authType: 'unknown',
      source: 'none',
      status: 'missing',
      validity: 'unknown',
    }))
  return [...stored, ...unconfigured].sort((left, right) => left.provider.localeCompare(right.provider))
}

export class ModelConfigStore {
  private writing = false
  constructor(
    readonly filePath: string,
    private readonly credentialsStore: SecureCredentialStorage & { flush?: () => Promise<void> },
    readonly agentDir = path.dirname(filePath),
  ) {}
  get credentialStorage() {
    return this.credentialsStore
  }
  private read() {
    return readModelDocument(this.filePath)
  }
  async snapshot(): Promise<ModelConfigSnapshot> {
    const [{ data, revision }, native] = await Promise.all([this.read(), desktopBuiltinProviderOrigins()])
    const providers = Object.entries(object(data.providers, 'providers')).map(([id, raw]) => {
      const provider = object(raw, '服务商')
      if (provider.models !== undefined && !Array.isArray(provider.models))
        throw new Error('服务商的 models 必须是数组')
      const secrets = readModelSecrets(this.credentialsStore, id)
      let credentialError: string | undefined
      try {
        sdkModelDefinition(provider, secrets, native.get(id))
      } catch (cause) {
        credentialError = (cause as Error).message
      }
      return {
        id,
        name: typeof provider.name === 'string' ? provider.name : id,
        api: typeof provider.api === 'string' ? provider.api : '',
        baseUrl: displayEndpoint(provider.baseUrl),
        hasApiKey: Boolean(provider.apiKey || (secrets.credential?.type === 'api_key' && secrets.credential.key)),
        credentialError,
        headers: secretHeaders(provider.headers),
        compat: provider.compat as Record<string, unknown> | undefined,
        models: ((provider.models ?? []) as unknown[]).map((entry) => {
          const model = validateModel(entry)
          const clean = Object.fromEntries(
            editableFields.filter((key) => model[key] !== undefined).map((key) => [key, model[key]]),
          ) as ConfiguredModel
          clean.headers = secretHeaders(model.headers)
          return clean
        }),
      }
    })
    return { path: this.filePath, revision, providers }
  }

  private async stored(id: string) {
    const [{ data }, native] = await Promise.all([this.read(), desktopBuiltinProviderOrigins()])
    const providers = object(data.providers, 'providers')
    return {
      provider: Object.hasOwn(providers, id) ? object(providers[id], '服务商') : undefined,
      secrets: readModelSecrets(this.credentialsStore, id),
      native: native.get(id),
    }
  }

  async discoveryCredentials(input: DiscoverModels) {
    const origin = endpoint(input.baseUrl).origin
    const saved = input.providerId ? await this.stored(input.providerId) : undefined
    if (input.providerId && !saved?.provider) throw new Error('自定义服务商不存在，请刷新')
    const provider = saved?.provider ?? {}
    const secrets = saved?.secrets ?? {}
    const sameOrigin = provider.baseUrl !== undefined && origin === endpoint(provider.baseUrl).origin
    const oldHeaders = new Map(
      Object.entries(stringHeaders(provider.headers) ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
    )
    const headers = Object.fromEntries(
      Object.entries(stringHeaders(input.headers) ?? secretHeaders(provider.headers) ?? {}).map(([name, value]) => {
        const previous = oldHeaders.get(name.toLowerCase())
        if (value || !previous) return [name, literalModelSecret(value, '请求头')]
        if (!sameOrigin) throw new Error(modelBindingError)
        return [name, resolveModelHeader(previous, secrets, origin, 'provider', name)]
      }),
    )
    let key = input.apiKey
    const storedKey = provider.apiKey ?? (secrets.credential?.type === 'api_key' ? secrets.credential.key : undefined)
    if (!key && !input.clearApiKey && storedKey !== undefined) {
      if (!sameOrigin) throw new Error(modelBindingError)
      assertModelKeyBinding(secrets, provider, saved?.native)
      key = literalModelSecret(storedKey, 'API Key')
    }
    return { headers, key: literalModelSecret(key ?? '', 'API Key') }
  }

  async save(value: unknown) {
    const input = object(value, '保存参数') as unknown as SaveModelProvider
    const provider = object(input.provider, '服务商')
    const id = provider.id
    if (
      typeof id !== 'string' ||
      !/^[a-z0-9][\w.-]*$/i.test(id) ||
      ['__proto__', 'constructor', 'prototype'].includes(id)
    )
      throw new Error('服务商 ID 只能包含字母、数字、点、下划线和连字符')
    if (typeof provider.name !== 'string' || !provider.name.trim()) throw new Error('服务商名称不能为空')
    const origin = endpoint(provider.baseUrl).origin
    validateApi(provider.api)
    validateCompat(provider.compat)
    if (!Array.isArray(provider.models) || !provider.models.length) throw new Error('请至少添加一个模型')
    const models = provider.models.map(validateModel)
    if (new Set(models.map((m) => m.id)).size !== models.length) throw new Error('模型 ID 不能重复')
    if (input.apiKey !== undefined && !literalModelSecret(input.apiKey, 'API Key').trim())
      throw new Error('API Key 不能为空；清除请使用清除操作')
    if (input.clearApiKey !== undefined && typeof input.clearApiKey !== 'boolean')
      throw new Error('清除 API Key 参数无效')
    if (input.apiKey && input.clearApiKey) throw new Error('不能同时替换和清除 API Key')
    if (input.originalId !== undefined && input.originalId !== id) throw new Error('编辑时不能更改服务商 ID')
    const native = (await desktopBuiltinProviderOrigins()).get(id)
    return this.mutate(input.revision, id, (providers, secrets) => {
      const present = Object.hasOwn(providers, id)
      if (input.originalId && !present) throw new Error('服务商已删除，请刷新')
      if (!input.originalId && present) throw new Error('服务商 ID 已存在')
      const previous = present ? object(providers[id], '服务商') : {}
      const previousOrigin = previous.baseUrl === undefined ? undefined : endpoint(previous.baseUrl).origin
      const oldModels = new Map(
        (Array.isArray(previous.models) ? previous.models : []).map((model) => [model.id, model]),
      )
      const env: NonNullable<ModelSecrets['env']> = {}
      const next: JsonObject = {
        ...previous,
        name: provider.name,
        api: provider.api,
        baseUrl: provider.baseUrl,
        compat: provider.compat,
      }
      next.headers = sealModelHeaders(
        provider.headers,
        previous.headers,
        previousOrigin,
        origin,
        'provider',
        secrets,
        env,
      )
      next.models = models.map((model) => {
        const old = oldModels.get(model.id)
        const result = { ...old }
        for (const field of editableFields) {
          if (model[field] === undefined) delete result[field]
          else result[field] = model[field]
        }
        result.headers = sealModelHeaders(
          model.headers,
          old?.headers,
          previousOrigin,
          origin,
          `model:${model.id}`,
          secrets,
          env,
        )
        return result
      })
      if (next.modelOverrides) {
        next.modelOverrides = structuredClone(next.modelOverrides)
        for (const [scope, entry] of modelHeaderGroups({ modelOverrides: next.modelOverrides })) {
          if (entry.headers !== undefined)
            entry.headers = sealModelHeaders(
              secretHeaders(entry.headers),
              entry.headers,
              previousOrigin,
              origin,
              scope,
              secrets,
              env,
            )
        }
      }
      const nextSecrets = { ...secrets, env: Object.keys(env).length ? env : undefined }
      if (input.apiKey) {
        nextSecrets.credential = { type: 'api_key', key: input.apiKey }
        nextSecrets.origin = origin
      } else if (input.clearApiKey) {
        if (nextSecrets.credential?.type === 'api_key') {
          delete nextSecrets.credential
          delete nextSecrets.origin
        }
      } else if (previous.apiKey !== undefined) {
        if (previousOrigin !== origin) throw new Error(modelBindingError)
        nextSecrets.credential = { type: 'api_key', key: literalModelSecret(previous.apiKey, 'API Key') }
        nextSecrets.origin = origin
      }
      delete next.apiKey
      sdkModelDefinition(next, nextSecrets, native)
      Object.defineProperty(providers, id, { value: next, enumerable: true, configurable: true, writable: true })
      return nextSecrets
    })
  }

  async delete(id: unknown, revision: unknown) {
    if (typeof id !== 'string') throw new Error('服务商 ID 无效')
    return this.mutate(revision, id, (providers, secrets) => {
      if (!Object.hasOwn(providers, id)) throw new Error('服务商已删除，请刷新')
      delete providers[id]
      return secrets.credential && !secrets.origin ? { credential: secrets.credential } : {}
    })
  }

  private async mutate(
    revision: unknown,
    id: string,
    edit: (providers: JsonObject, current: ModelSecrets) => ModelSecrets,
  ) {
    if (this.writing) throw new Error('模型配置正在保存，请稍后重试')
    this.writing = true
    const conflict = '模型配置或凭据已被修改，请刷新后重新编辑'
    const key = modelCredentialKey(id)
    const previous = this.credentialsStore.get(key)
    let prepared: string | undefined
    let applied = false
    const set = (value: string | undefined) => {
      if (value === undefined) this.credentialsStore.delete(key)
      else this.credentialsStore.set(key, value)
    }
    try {
      const current = await this.read()
      if (current.revision !== revision) throw new Error(conflict)
      const next = edit(object(current.data.providers, 'providers'), readModelSecrets(this.credentialsStore, id))
      if (next.credential || next.env) prepared = JSON.stringify(next)
      await writeConfigFile(this.filePath, `${JSON.stringify(current.data, null, 2)}\n`, async (staged) => {
        await validateDesktopModelsFile(await loadPiSdk(), this.agentDir, staged)
        if ((await this.read()).revision !== revision || this.credentialsStore.get(key) !== previous)
          throw new Error(conflict)
        if (prepared !== previous) {
          set(prepared)
          applied = true
          await this.credentialsStore.flush?.()
        }
        if ((await this.read()).revision !== revision || this.credentialsStore.get(key) !== prepared)
          throw new Error(conflict)
      })
      applied = false
      return await this.snapshot()
    } catch (cause) {
      if (applied && this.credentialsStore.get(key) === prepared) {
        set(previous)
        await this.credentialsStore.flush?.()
      }
      throw cause
    } finally {
      this.writing = false
    }
  }
}
