import { createHash, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import {
  imageGenerationCredentialPrefix,
  imageQualities,
  imageSizes,
  type ImageGenerationConfig,
  type ImageModelDefinition,
  type SaveImageModel,
} from '@pi-meme/contracts/image-generation'
import type { SecureCredentialStorage } from '@pi-meme/contracts/secure-storage'
import { writeConfigFile } from '@pi-meme/pi-runtime/config-file'

type StoredModel = ImageModelDefinition & { apiKey?: string }
type StoredConfig = { models: StoredModel[]; defaultId?: string }
const slotPattern = /^\$PI_MEME_SECRET_IMG_([a-f0-9]{24})$/
const reservedReference = /\$\{?PI_MEME_SECRET_/
const bindingError = '此 API Key 不属于当前图片模型或服务地址，请重新填写或清除'
const changedError = '图片模型配置已变化，请刷新后重试'

function validateModel(raw: unknown): ImageModelDefinition {
  const value = raw as ImageModelDefinition
  if (!value || typeof value !== 'object') throw new Error('图片模型配置无效')
  for (const field of ['id', 'name', 'baseUrl', 'model'] as const)
    if (typeof value[field] !== 'string' || !value[field].trim() || value[field].length > 2048)
      throw new Error(`图片模型 ${field} 必须是非空字符串，且不超过 2048 字符`)
  let url: URL
  try {
    url = new URL(value.baseUrl)
  } catch {
    throw new Error('Base URL 必须是完整的 HTTP(S) 地址')
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    throw new Error('Base URL 必须是 HTTP(S) 地址，不能包含凭据、查询参数或片段')
  if (!imageSizes.includes(value.size) || !imageQualities.includes(value.quality)) throw new Error('图片尺寸或质量无效')
  return {
    id: value.id.trim(),
    name: value.name.trim(),
    baseUrl: url.href.replace(/\/+$/, ''),
    model: value.model.trim(),
    size: value.size,
    quality: value.quality,
  }
}

function literalKey(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > 8192 ||
    /[\r\n]/.test(value) ||
    value.trimStart().startsWith('!') ||
    reservedReference.test(value)
  )
    throw new Error('请填写实际的 API Key，不能使用命令或凭据引用')
  return value.trim()
}

function credentialId(ref: string | undefined) {
  const id = ref && slotPattern.exec(ref)?.[1]
  return id ? `${imageGenerationCredentialPrefix}${id}` : undefined
}

export class ImageConfigStore {
  private writing = false
  constructor(
    readonly file: string,
    private readonly credentials: SecureCredentialStorage & { flush?: () => Promise<void> },
  ) {}

  private resolveKey({ id, baseUrl, apiKey }: StoredModel) {
    if (!apiKey) return undefined
    if (!reservedReference.test(apiKey)) return literalKey(apiKey)
    const key = credentialId(apiKey)
    const raw = key && this.credentials.get(key)
    try {
      const entry = raw && (JSON.parse(raw) as { modelId?: string; origin?: string; value?: string })
      if (entry && entry.modelId === id && entry.origin === new URL(baseUrl).origin) return literalKey(entry.value)
    } catch {
      /* 缺失、损坏和错绑的凭据均不允许用于发送请求。 */
    }
    throw new Error(bindingError)
  }

  private async read(): Promise<{ value: StoredConfig; revision: string }> {
    let raw: string
    try {
      raw = await readFile(this.file, 'utf8')
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return { value: { models: [] }, revision: '0' }
      throw new Error('无法读取图片模型配置，请检查文件权限')
    }
    try {
      const config: StoredConfig = JSON.parse(raw)
      if (!config || !Array.isArray(config.models)) throw new Error('models 必须是数组')
      const models = config.models.map((item) => {
        const model = validateModel(item)
        if ('credentialRef' in item || (item.apiKey !== undefined && typeof item.apiKey !== 'string'))
          throw new Error('apiKey 必须是文本或绑定到当前模型的凭据槽')
        return { ...model, ...(item.apiKey ? { apiKey: item.apiKey } : {}) }
      })
      const ids = new Set(models.map(({ id }) => id))
      if (ids.size !== models.length) throw new Error('图片模型 ID 重复')
      if (config.defaultId !== undefined && !ids.has(config.defaultId)) throw new Error('defaultId 未指向已有模型')
      return {
        value: { models, defaultId: config.defaultId },
        revision: createHash('sha256').update(raw).digest('hex'),
      }
    } catch (cause) {
      const reason = cause instanceof SyntaxError || !(cause instanceof Error) ? 'JSON 无效' : cause.message
      throw new Error(`图片模型配置格式无效，原文件已保留：${reason}`)
    }
  }

  async snapshot(): Promise<ImageGenerationConfig> {
    try {
      const { value, revision } = await this.read()
      return {
        revision,
        defaultId: value.defaultId,
        models: value.models.map(({ apiKey, ...model }) => {
          try {
            return { ...model, hasApiKey: Boolean(this.resolveKey({ ...model, apiKey })) }
          } catch (cause) {
            return { ...model, hasApiKey: false, credentialError: (cause as Error).message }
          }
        }),
      }
    } catch (cause) {
      return { revision: '', models: [], error: (cause as Error).message }
    }
  }

  async selected(id?: string) {
    const { value } = await this.read()
    const model = value.models.find((item) => item.id === (id ?? value.defaultId))
    const apiKey = model && this.resolveKey(model)
    if (!model || !apiKey) throw new Error('请先在“设置 → Agent → 图片生成”配置默认模型和 API Key')
    return { ...model, apiKey }
  }

  private async change(revision: string, update: (value: StoredConfig) => void) {
    if (this.writing) throw new Error('图片配置正在保存，请稍后重试')
    this.writing = true
    const created: string[] = []
    let published = false
    try {
      const current = await this.read()
      if (current.revision !== revision) throw new Error(changedError)
      const oldIds = current.value.models.map((model) => credentialId(model.apiKey))
      update(current.value)
      for (const model of current.value.models) {
        if (!model.apiKey || reservedReference.test(model.apiKey)) continue
        const value = literalKey(model.apiKey)
        const id = randomBytes(12).toString('hex')
        const key = `${imageGenerationCredentialPrefix}${id}`
        this.credentials.set(key, JSON.stringify({ modelId: model.id, origin: new URL(model.baseUrl).origin, value }))
        created.push(key)
        model.apiKey = `$PI_MEME_SECRET_IMG_${id}`
      }
      await this.credentials.flush?.()
      await writeConfigFile(this.file, `${JSON.stringify(current.value, null, 2)}\n`, async () => {
        if ((await this.read()).revision !== revision) throw new Error(changedError)
      })
      published = true
      const used = new Set(current.value.models.map((model) => credentialId(model.apiKey)))
      for (const key of oldIds) if (key && !used.has(key)) this.credentials.delete(key)
      await this.credentials.flush?.()
      return await this.snapshot()
    } finally {
      try {
        if (!published && created.length) {
          for (const key of created) this.credentials.delete(key)
          await this.credentials.flush?.()
        }
      } finally {
        this.writing = false
      }
    }
  }

  save(input: SaveImageModel) {
    if (!input || typeof input.revision !== 'string') throw new Error('图片模型保存参数无效')
    const definition = validateModel(input.model)
    const newKey = input.apiKey === undefined ? undefined : literalKey(input.apiKey)
    if (newKey && input.clearApiKey) throw new Error('不能同时替换和清除 API Key')
    if (input.clearApiKey !== undefined && typeof input.clearApiKey !== 'boolean')
      throw new Error('清除凭据标志必须是布尔值')
    return this.change(input.revision, (value) => {
      const index = value.models.findIndex(({ id }) => id === definition.id)
      const previous = value.models[index]
      if (!previous && !newKey) throw new Error('新增图片模型时必须填写 API Key')
      let apiKey = newKey
      if (!apiKey && !input.clearApiKey && previous?.apiKey) {
        if (new URL(previous.baseUrl).origin !== new URL(definition.baseUrl).origin) throw new Error(bindingError)
        this.resolveKey(previous)
        apiKey = previous.apiKey
      }
      const model = { ...definition, apiKey }
      if (previous) value.models[index] = model
      else {
        if (!value.models.length) value.defaultId = model.id
        value.models.push(model)
      }
    })
  }

  delete(id: string, revision: string) {
    return this.change(revision, (value) => {
      const index = value.models.findIndex((item) => item.id === id)
      if (index < 0) throw new Error('图片模型配置不存在')
      value.models.splice(index, 1)
      if (value.defaultId === id) delete value.defaultId
    })
  }

  setDefault(id: string, revision: string) {
    return this.change(revision, (value) => {
      if (!value.models.some((model) => model.id === id)) throw new Error('图片模型配置不存在')
      value.defaultId = id
    })
  }
}
