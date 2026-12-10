import path from 'node:path'
import { InMemoryModelsStore, type Api, type CredentialStore, type Model } from '@earendil-works/pi-ai'
import { getSupportedThinkingLevels } from '@earendil-works/pi-ai/models'
import type { PiModel } from '@pi-meme/contracts/pi'
import type { SecureCredentialStorage } from '@pi-meme/contracts/secure-storage'
import { storageLayoutRelativePaths as layout } from '@pi-meme/contracts/storage-paths'
import { MemoryCredentialStorage } from '../secure-store'
import { readModelDocument } from './model-document'
import { modelSpeed } from './service-tier'
import type { PiSdk } from './load'
import { observeModelRuntime, type ContextObserverOptions } from './context-observer'
import {
  assertModelKeyBinding,
  literalModelSecret,
  modelBindingError,
  modelCredentialKey,
  modelHeaderGroups,
  modelEndpoint,
  readModelSecrets,
  sdkModelDefinition,
  type ModelDefinition,
  type ModelSecrets,
} from './model-credentials'

export function projectModel(model: Model<Api>): PiModel {
  return {
    provider: model.provider,
    id: model.id,
    name: model.name,
    reasoning: model.reasoning,
    thinkingLevels: getSupportedThinkingLevels(model),
    ...modelSpeed(model),
    api: model.api,
    contextWindow: model.contextWindow,
    maxTokens: model.maxTokens,
    input: [...model.input],
  }
}

type CredentialStorage = SecureCredentialStorage & { flush?: () => Promise<void> }
const credentialLocks = new WeakMap<SecureCredentialStorage, Map<string, Promise<unknown>>>()

export function createModelCredentialStore(
  storage: CredentialStorage,
  allowed: (id: string, value: ModelSecrets) => boolean = () => true,
): CredentialStore {
  const locks = credentialLocks.get(storage) ?? new Map<string, Promise<unknown>>()
  credentialLocks.set(storage, locks)
  const serialize = <T>(id: string, work: () => Promise<T>) => {
    const previous = locks.get(id) ?? Promise.resolve()
    const next = previous.then(work)
    const settled = next.catch(() => {})
    locks.set(id, settled)
    void settled.then(() => {
      if (locks.get(id) === settled) locks.delete(id)
    })
    return next
  }
  return {
    read: async (id) => {
      const value = readModelSecrets(storage, id)
      return allowed(id, value) ? value.credential : undefined
    },
    list: async () =>
      storage.entries('model-provider:').flatMap(([key]) => {
        const providerId = key.slice('model-provider:'.length)
        const value = readModelSecrets(storage, providerId)
        return value.credential && allowed(providerId, value) ? [{ providerId, type: value.credential.type }] : []
      }),
    modify: (id, fn, options) =>
      serialize(id, async () => {
        options?.signal?.throwIfAborted()
        const key = modelCredentialKey(id)
        const original = storage.get(key)
        const value = readModelSecrets(storage, id)
        const previous = allowed(id, value) ? value.credential : undefined
        const credential = await fn(previous)
        if (!credential) return previous
        if (credential.type === 'api_key' && credential.key !== undefined) literalModelSecret(credential.key, 'API Key')
        if (storage.get(key) !== original) throw new Error('模型凭据已变化，请重新操作')
        storage.set(key, JSON.stringify({ ...value, origin: previous ? value.origin : undefined, credential }))
        await storage.flush?.()
        return credential
      }),
    delete: (id) =>
      serialize(id, async () => {
        const key = modelCredentialKey(id)
        const value = readModelSecrets(storage, id)
        if (!allowed(id, value)) return
        const { env } = value
        if (env && Object.keys(env).length) storage.set(key, JSON.stringify({ env }))
        else storage.delete(key)
        await storage.flush?.()
      }),
  }
}

function createRuntime(sdk: PiSdk, agentDir: string, modelsPath: string | null, credentials: CredentialStore) {
  return sdk.ModelRuntime.create({
    modelsPath,
    modelsStore: new InMemoryModelsStore(),
    authPath: path.join(agentDir, layout.authDirectory, 'pi-sdk-unused.json'),
    credentials,
    allowModelNetwork: false,
    refreshOnCreate: false,
  })
}

/** 只验证已暂存的文件，不解析凭据、刷新目录或修改用户的登录状态。 */
export async function validateDesktopModelsFile(sdk: PiSdk, agentDir: string, stagedFile: string) {
  const runtime = await createRuntime(
    sdk,
    agentDir,
    stagedFile,
    createModelCredentialStore(new MemoryCredentialStorage()),
  )
  if (runtime.getError()) throw new Error('Pi 无法加载此模型配置，请检查协议和高级参数')
}

type ProviderCatalog = Map<string, ReadonlySet<string>>
let builtinCatalog: Promise<ProviderCatalog> | undefined

export function desktopBuiltinProviderOrigins() {
  builtinCatalog ??= import('@earendil-works/pi-ai/providers/all')
    .then(
      ({ builtinProviders }) =>
        new Map(
          builtinProviders().map((provider) => {
            const urls = [
              provider.baseUrl,
              ...(provider.getAllModels?.() ?? provider.getModels()).map((model) => model.baseUrl),
            ]
            return [
              provider.id,
              new Set(urls.flatMap((url) => (url && URL.canParse(url) ? [new URL(url).origin] : []))),
            ]
          }),
        ),
    )
    .catch((cause: unknown) => {
      builtinCatalog = undefined
      throw cause
    })
  return builtinCatalog
}

export async function desktopBuiltinProviderIds(): Promise<ReadonlySet<string>> {
  return new Set((await desktopBuiltinProviderOrigins()).keys())
}

function allowsCredentialOrigin(
  id: string,
  origin: string,
  provider: ModelDefinition,
  secrets: ModelSecrets,
  native?: ReadonlySet<string>,
) {
  if (!URL.canParse(origin) || modelEndpoint(origin).origin !== origin) return false
  if (provider.baseUrl !== undefined) return modelEndpoint(provider.baseUrl).origin === origin
  const azure =
    id === 'azure' && secrets.credential?.type === 'api_key' && secrets.credential.env?.AZURE_OPENAI_BASE_URL
  if (azure) return modelEndpoint(azure).origin === origin
  return (
    native?.has(origin) === true ||
    modelHeaderGroups(provider).some(
      ([, group]) => group.baseUrl !== undefined && modelEndpoint(group.baseUrl).origin === origin,
    )
  )
}

/** 只读当前声明及凭据归属；配置解析失败不回退到旧的 Host 目录缓存。 */
export async function modelProviderAllowsOrigin(
  agentDir: string,
  storage: SecureCredentialStorage,
  id: string,
  origin: string,
) {
  const [{ data }, catalog] = await Promise.all([
    readModelDocument(path.join(agentDir, layout.modelsFile)),
    desktopBuiltinProviderOrigins(),
  ])
  const provider = Object.hasOwn(data.providers, id) ? data.providers[id]! : {}
  const secrets = readModelSecrets(storage, id)
  const native = catalog.get(id)
  sdkModelDefinition(provider, secrets, native)
  return allowsCredentialOrigin(id, origin, provider, secrets, native)
}

type DesktopModelRuntime = Awaited<ReturnType<PiSdk['ModelRuntime']['create']>>
const boundaries = new WeakMap<DesktopModelRuntime, ModelConfigBoundary>()

/** 发送给外部服务前，用签发 token 的同一份模型快照校验目标。 */
export async function modelProviderTokenForOrigin(runtime: DesktopModelRuntime, id: string, origin: string) {
  const boundary = boundaries.get(runtime)
  if (!boundary?.allowsOrigin(id, origin)) throw new Error('MCP 服务地址与模型凭据目标不一致')
  const resolved = await runtime.getAuth(id)
  if (
    !boundary.allowsOrigin(id, origin) ||
    (resolved?.auth.baseUrl && modelEndpoint(resolved.auth.baseUrl).origin !== origin)
  )
    throw new Error('MCP 服务地址与模型凭据目标不一致')
  return resolved?.auth.apiKey
}

type SdkConfig = {
  getProviderIds: () => string[]
  getProvider: (id: string) => ModelDefinition | undefined
  getError: () => string | undefined
}

/** Pi 1.8 的 ModelConfig 是不可变快照；每次刷新替换整份配置后才会装配 provider。 */
class ModelConfigBoundary {
  private providers = new Map<string, ModelDefinition>()
  private errors = new Map<string, string>()
  constructor(
    private readonly storage: SecureCredentialStorage,
    private readonly native: ProviderCatalog,
  ) {}

  load(source: SdkConfig): SdkConfig {
    const projected = new Map<string, ModelDefinition>()
    this.providers = new Map()
    this.errors = new Map()
    for (const id of source.getProviderIds()) {
      const provider = source.getProvider(id)!
      this.providers.set(id, provider)
      try {
        projected.set(id, sdkModelDefinition(provider, readModelSecrets(this.storage, id), this.native.get(id)))
      } catch (cause) {
        this.errors.set(id, (cause as Error).message)
      }
    }
    const error = [
      source.getError() && '模型配置无法读取或格式无效，请修正后刷新',
      ...Array.from(this.errors, ([id, reason]) => `服务商 ${id}：${reason}`),
    ]
      .filter(Boolean)
      .join('\n')
    return {
      getProviderIds: () => [...projected.keys()],
      getProvider: (id) => projected.get(id),
      getError: () => error || undefined,
    }
  }

  allowsOrigin(id: string, origin: string) {
    const secrets = readModelSecrets(this.storage, id)
    this.assertAllowed(id, secrets)
    return allowsCredentialOrigin(id, origin, this.providers.get(id) ?? {}, secrets, this.native.get(id))
  }

  assertAllowed(id: string, secrets: ModelSecrets, baseUrl?: string) {
    const error = this.errors.get(id)
    if (error) throw new Error(error)
    const provider = this.providers.get(id) ?? {}
    assertModelKeyBinding(secrets, provider, this.native.get(id))
    if (
      baseUrl &&
      provider.baseUrl !== undefined &&
      modelEndpoint(baseUrl).origin !== modelEndpoint(provider.baseUrl).origin
    )
      throw new Error(modelBindingError)
    return provider.apiKey === undefined
  }
}

export async function createDesktopModelRuntime(
  sdk: PiSdk,
  agentDir: string,
  storage: SecureCredentialStorage,
  modelsPath: string | null = path.join(agentDir, layout.modelsFile),
  observer?: ContextObserverOptions,
) {
  const boundary = new ModelConfigBoundary(storage, await desktopBuiltinProviderOrigins())
  const runtime = await createRuntime(
    sdk,
    agentDir,
    null,
    createModelCredentialStore(storage, (id, value) => {
      try {
        return boundary.assertAllowed(id, value)
      } catch {
        return false
      }
    }),
  )
  const internals = runtime as unknown as {
    config: SdkConfig
    modelsPath?: string
    models?: { authContext?: { env: () => Promise<undefined>; fileExists: () => Promise<boolean> } }
  }
  if (
    !internals.models ||
    !('authContext' in internals.models) ||
    !('modelsPath' in internals) ||
    typeof internals.config?.getProviderIds !== 'function'
  )
    throw new Error('当前 Pi SDK 不支持隔离模型配置和认证上下文')
  internals.models.authContext = { env: async () => undefined, fileExists: async () => false }
  let config = boundary.load(internals.config)
  Object.defineProperty(internals, 'config', {
    get: () => config,
    set: (next: SdkConfig) => {
      config = boundary.load(next)
    },
  })
  internals.modelsPath = modelsPath ?? undefined
  boundaries.set(runtime, boundary)
  const getAuth = runtime.getAuth.bind(runtime)
  runtime.getAuth = async (target, overrides) => {
    const id = typeof target === 'string' ? target : target.provider
    const secrets = readModelSecrets(storage, id)
    boundary.assertAllowed(id, secrets, typeof target === 'string' ? undefined : target.baseUrl)
    let auth
    if (typeof target === 'string') auth = await getAuth(target, overrides)
    else {
      const registered = runtime.getModelOfType(target.type ?? 'chat', id, target.id)
      if (
        !registered ||
        (target.baseUrl !== registered.baseUrl &&
          modelEndpoint(target.baseUrl).origin !== modelEndpoint(registered.baseUrl).origin)
      )
        throw new Error(modelBindingError)
      auth = await getAuth(target, overrides)
    }
    if (auth?.auth.baseUrl) boundary.assertAllowed(id, secrets, auth.auth.baseUrl)
    return auth
  }
  await runtime.refresh({ allowNetwork: false })
  if (observer) observeModelRuntime(runtime, observer)
  return runtime
}
