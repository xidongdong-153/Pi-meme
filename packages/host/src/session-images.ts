import type { SessionRef } from '@pi-meme/contracts/app-host'
import type { PiImage, PiMessage, SessionImageRef } from '@pi-meme/contracts/pi'
import type { SessionWindow } from '@pi-meme/contracts/sessions'
import { ControlError } from './control-store'
import { imageThumbnail } from './image-thumbnail'

type ImageToolResult = Extract<PiMessage, { role: 'toolResult' }> & {
  sourceEntry: NonNullable<PiMessage['sourceEntry']>
}

function canReferenceImages(message?: PiMessage): message is ImageToolResult {
  return (
    message?.role === 'toolResult' &&
    !message.source &&
    message.sourceEntry?.type === 'message' &&
    Boolean(message.sourceEntry.id && message.sourceEntry.revision) &&
    Array.isArray(message.content)
  )
}

/** 只在 UI 响应边界投影。保留运行时快照、插件工具原文和用户附件的编辑重发语义。 */
export function projectSessionImages<T extends { messages: PiMessage[] }>(value: T, window?: SessionWindow): T {
  if (window?.images !== 'deferred') return value
  const messages = value.messages.map((message) => {
    if (!canReferenceImages(message) || !message.content.some((part) => part?.type === 'image' && part.data))
      return message
    const { id: entryId, revision } = message.sourceEntry
    let index = 0
    const content = message.content.map((part) => {
      if (part?.type !== 'image') return part
      const previewRef = { entryId, revision, index: index++ }
      return part.data ? { ...part, data: '', previewRef } : part
    })
    return { ...message, content }
  })
  return { ...value, messages }
}

export async function readSessionImage(
  session: SessionRef,
  ref: SessionImageRef,
  size: 'thumbnail' | undefined,
  readMessage: (entryId: string) => Promise<PiMessage | undefined>,
): Promise<PiImage> {
  if (
    !ref ||
    typeof ref.entryId !== 'string' ||
    !ref.entryId ||
    typeof ref.revision !== 'string' ||
    !ref.revision ||
    !Number.isSafeInteger(ref.index) ||
    ref.index < 0 ||
    (size !== undefined && size !== 'thumbnail')
  )
    throw new ControlError('invalid-input', '图片引用无效')
  const message = await readMessage(ref.entryId)
  if (
    !canReferenceImages(message) ||
    message.sourceEntry.id !== ref.entryId ||
    message.sourceEntry.revision !== ref.revision
  )
    throw new ControlError('message-not-found', '图片不存在于当前分支或消息已修改，请重新加载')
  const image = message.content.filter((part) => part?.type === 'image')[ref.index]
  if (!image?.data || typeof image.data !== 'string' || typeof image.mimeType !== 'string')
    throw new ControlError('message-not-found', '消息图片不存在')
  if (size === 'thumbnail') {
    const thumbnail = await imageThumbnail(
      session,
      Buffer.from(image.data, 'base64'),
      image.mimeType,
      message.toolName === 'image_gen' ? 768 : undefined,
    )
    if (thumbnail) return thumbnail
  }
  return { type: 'image', data: image.data, mimeType: image.mimeType }
}
