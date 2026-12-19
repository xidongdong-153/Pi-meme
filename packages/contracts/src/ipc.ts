import { isAccessRevision } from './agent-access'
import { validateVisualizationContext } from './visualize'
import { isTaskMode, type MessageConfiguration, type MessageOptions, type UndoMessageOptions } from './plan'
import type { SkillReference } from './skills'
import { isServiceTier, sessionThinkingLevels, type PiImage } from './pi'

export function text(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !value.trim()) throw new Error('参数必须是非空文本')
}
export function images(value: unknown): PiImage[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) throw new Error('图片参数无效')
  for (const image of value) {
    if (
      !image ||
      image.type !== 'image' ||
      typeof image.data !== 'string' ||
      !image.data ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(image.data) ||
      !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(image.mimeType)
    )
      throw new Error('图片内容无效')
  }
  return value as PiImage[]
}
export function message(value: unknown, valueImages: unknown, valueSkills?: unknown) {
  if (typeof value !== 'string') throw new Error('消息参数无效')
  const parsedImages = images(valueImages)
  if (!value.trim() && !parsedImages?.length) throw new Error('消息不能为空')
  if (
    valueSkills !== undefined &&
    (!Array.isArray(valueSkills) ||
      valueSkills.some(
        (skill) =>
          !skill ||
          typeof skill.name !== 'string' ||
          !skill.name.startsWith('skill:') ||
          skill.name.length <= 6 ||
          typeof skill.id !== 'string' ||
          !skill.id ||
          typeof skill.revision !== 'string' ||
          !skill.revision,
      ))
  )
    throw new Error('技能参数无效')
  return { text: value, images: parsedImages, skills: (valueSkills ?? []) as SkillReference[] }
}

export function messageOptions(value: unknown): MessageOptions | undefined {
  if (value === undefined) return undefined
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some(
      (key) =>
        ![
          'mode',
          'plan',
          'visualization',
          'clientProcessingAudit',
          'model',
          'thinkingLevel',
          'serviceTier',
          'promptRequestId',
          'accessRevision',
          'pluginMentions',
        ].includes(key),
    )
  )
    throw new Error('消息模式参数无效')
  const {
    mode,
    plan,
    visualization,
    clientProcessingAudit,
    model,
    thinkingLevel,
    serviceTier,
    promptRequestId,
    accessRevision,
    pluginMentions,
  } = value as MessageOptions
  if (accessRevision !== undefined && !isAccessRevision(accessRevision)) throw new Error('会话权限修订无效')
  if (
    promptRequestId !== undefined &&
    (typeof promptRequestId !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(promptRequestId))
  )
    throw new Error('发送请求标识无效')
  if (serviceTier !== undefined && !isServiceTier(serviceTier)) throw new Error('速度选择无效')
  if (visualization !== undefined) validateVisualizationContext(visualization)
  if (mode !== undefined && !isTaskMode(mode)) throw new Error('消息模式无效')
  if (plan !== undefined) {
    if (
      !plan ||
      typeof plan !== 'object' ||
      Array.isArray(plan) ||
      Object.keys(plan).some((key) => !['intent', 'reference'].includes(key)) ||
      !['execute', 'revise'].includes(plan.intent) ||
      !plan.reference ||
      typeof plan.reference !== 'object' ||
      Array.isArray(plan.reference) ||
      Object.keys(plan.reference).some((key) => !['id', 'revision'].includes(key)) ||
      typeof plan.reference.id !== 'string' ||
      !plan.reference.id.trim() ||
      !Number.isSafeInteger(plan.reference.revision) ||
      plan.reference.revision < 1 ||
      mode !== (plan.intent === 'execute' ? 'default' : 'plan')
    )
      throw new Error('计划引用或任务模式无效')
  }
  if (model !== undefined) {
    if (!model || typeof model !== 'object' || Array.isArray(model)) throw new Error('模型参数无效')
    text(model.provider)
    text(model.id)
  }
  if (thinkingLevel !== undefined && !sessionThinkingLevels.includes(thinkingLevel)) throw new Error('思考强度无效')
  if (
    clientProcessingAudit !== undefined &&
    (!Array.isArray(clientProcessingAudit) ||
      clientProcessingAudit.length > 64 ||
      clientProcessingAudit.some(
        (entry) =>
          !entry ||
          typeof entry !== 'object' ||
          Array.isArray(entry) ||
          Object.keys(entry).some(
            (key) =>
              !['attemptId', 'pluginId', 'generation', 'hookId', 'outcome', 'reason', 'userConfirmedAt'].includes(key),
          ) ||
          ![entry.attemptId, entry.pluginId, entry.hookId].every((id) => typeof id === 'string' && id.length <= 256) ||
          !Number.isSafeInteger(entry.generation) ||
          !['pass', 'replace', 'block', 'error', 'timeout', 'skipped'].includes(entry.outcome) ||
          (entry.reason !== undefined && typeof entry.reason !== 'string') ||
          (entry.userConfirmedAt !== undefined &&
            (typeof entry.userConfirmedAt !== 'string' || !Number.isFinite(Date.parse(entry.userConfirmedAt)))),
      ))
  )
    throw new Error('客户端处理来源记录无效')
  if (
    pluginMentions !== undefined &&
    (!Array.isArray(pluginMentions) ||
      pluginMentions.length > 64 ||
      pluginMentions.some(
        (entry) =>
          !entry ||
          typeof entry !== 'object' ||
          Array.isArray(entry) ||
          Object.keys(entry).some((key) => !['id', 'name', 'offset'].includes(key)) ||
          typeof entry.id !== 'string' ||
          !entry.id.trim() ||
          entry.id.length > 256 ||
          typeof entry.name !== 'string' ||
          !entry.name.trim() ||
          entry.name.length > 256 ||
          (entry.offset !== undefined && (!Number.isSafeInteger(entry.offset) || entry.offset < 0)),
      ))
  )
    throw new Error('插件引用参数无效')
  return {
    mode,
    ...(promptRequestId ? { promptRequestId } : {}),
    ...(accessRevision === undefined ? {} : { accessRevision }),
    ...(plan ? { plan } : {}),
    ...(visualization ? { visualization: structuredClone(visualization) } : {}),
    ...(clientProcessingAudit === undefined ? {} : { clientProcessingAudit }),
    ...(pluginMentions?.length
      ? {
          pluginMentions: pluginMentions.map((entry) => ({
            id: entry.id,
            name: entry.name,
            ...(entry.offset !== undefined ? { offset: entry.offset } : {}),
          })),
        }
      : {}),
    ...(model ? { model: { provider: model.provider, id: model.id } } : {}),
    ...(thinkingLevel !== undefined ? { thinkingLevel } : {}),
    ...(serviceTier !== undefined ? { serviceTier } : {}),
  }
}

export function messageConfiguration(value: unknown): MessageConfiguration | undefined {
  if (value === undefined) return undefined
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !['model', 'thinkingLevel', 'serviceTier'].includes(key))
  )
    throw new Error('消息配置无效')
  const { model, thinkingLevel, serviceTier } = value as MessageConfiguration
  if (serviceTier !== undefined && !isServiceTier(serviceTier)) throw new Error('速度选择无效')
  if (model !== undefined) {
    if (!model || typeof model !== 'object' || Array.isArray(model)) throw new Error('模型参数无效')
    text(model.provider)
    text(model.id)
  }
  if (thinkingLevel !== undefined && !sessionThinkingLevels.includes(thinkingLevel)) throw new Error('思考强度无效')
  return {
    ...(model ? { model: { provider: model.provider, id: model.id } } : {}),
    ...(thinkingLevel !== undefined ? { thinkingLevel } : {}),
    ...(serviceTier !== undefined ? { serviceTier } : {}),
  }
}

export function undoMessageOptions(value: unknown): UndoMessageOptions {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => key !== 'revertFiles')
  )
    throw new Error('撤销选项无效')
  const { revertFiles } = value as Partial<UndoMessageOptions>
  if (typeof revertFiles !== 'boolean') throw new Error('撤销选项无效')
  return { revertFiles }
}
