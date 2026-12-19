import { messageAttachmentParts } from '../model/message-attachments'
import { restoreAnnotationAttachments, type ComposerAttachment, type ComposerImageAttachment } from './image-attachment'
import type { PiMessage, PiSlashCommand } from '@pi-meme/contracts/pi'
import { skillMarker, skillMessageParts } from '@pi-meme/contracts/skills'

export type RestoredUserMessageDraft = {
  draft: string
  selectedSkills: PiSlashCommand[]
  pluginMentions: string[]
  pluginAnchors: Record<string, number>
  attachments: ComposerAttachment[]
  caretEnd: number
}

/** 将历史用户消息完整还原为底部输入框草稿（文本、图片、文件附件、网页批注、技能标签、插件引用与 @file）。 */
export function restoreUserMessageDraft(
  message: Extract<PiMessage, { role: 'user' }>,
  commands: readonly PiSlashCommand[],
): RestoredUserMessageDraft {
  const content = 'content' in message ? message.content : undefined
  const images: ComposerImageAttachment[] = Array.isArray(content)
    ? content.flatMap((part) =>
        part.type === 'image'
          ? [{ id: crypto.randomUUID(), type: 'image' as const, data: part.data, mimeType: part.mimeType }]
          : [],
      )
    : []
  const text =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content
            .filter((part) => part.type === 'text')
            .map((part) => part.text)
            .join('')
        : ''
  const parts = messageAttachmentParts(text)
  const restoredAnnotations = restoreAnnotationAttachments(parts.text, images)
  const selectedSkills: PiSlashCommand[] = []
  const draft = skillMessageParts(restoredAnnotations.text)
    .map((part) => {
      if (part.type === 'text') return part.text
      const skill = commands.find(
        (entry) =>
          entry.source === 'skill' && entry.name === `skill:${part.name}` && entry.sourceInfo.path === part.path,
      )
      if (!skill) return `$${part.name}`
      selectedSkills.push(skill)
      return skillMarker
    })
    .join('')
  const pluginMentions: string[] = []
  const pluginAnchors: Record<string, number> = {}
  for (const mention of message.pluginMentions ?? []) {
    if (pluginMentions.includes(mention.id)) continue
    pluginMentions.push(mention.id)
    pluginAnchors[mention.id] = Math.max(0, Math.min(draft.length, mention.offset ?? 0))
  }
  const attachments: ComposerAttachment[] = [
    ...restoredAnnotations.attachments,
    ...parts.attachments.map((file) => ({ ...file, id: crypto.randomUUID(), type: 'file' as const })),
  ]
  const caretEnd = draft.length + pluginMentions.length
  return {
    draft,
    selectedSkills,
    pluginMentions,
    pluginAnchors,
    attachments,
    caretEnd,
  }
}
