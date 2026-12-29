import { parseFileReferencesBlock, type FileCodeReference } from '@pi-meme/contracts/file-references'
import { findLeadingGoalCommandToken, stripLeadingGoalCommands } from '@pi-meme/contracts/goal'
import { findLeadingPlanCommandToken, stripLeadingPlanCommand } from '@pi-meme/contracts/plan'
import { messageAttachmentParts } from '../model/message-attachments'
import { restoreAnnotationAttachments, type ComposerAttachment, type ComposerImageAttachment } from './image-attachment'
import type { PiMessage, PiSlashCommand } from '@pi-meme/contracts/pi'
import { skillMarker, skillMessageParts } from '@pi-meme/contracts/skills'

export type RestoredUserMessageDraft = {
  draft: string
  planMode?: true
  goalMode?: true
  selectedSkills: PiSlashCommand[]
  pluginMentions: string[]
  pluginAnchors: Record<string, number>
  fileReferences: FileCodeReference[]
  fileReferenceAnchors: Record<string, number>
  attachments: ComposerAttachment[]
  caretEnd: number
}

/** 将历史用户消息完整还原为底部输入框草稿（文本、图片、文件附件、网页批注、代码引用、技能标签、插件引用与 @file）。 */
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
  // 严格逆序剥离：chat-attachments → browserAnnotations → fileReferences
  const parts = messageAttachmentParts(text)
  const restoredAnnotations = restoreAnnotationAttachments(parts.text, images)
  const parsedFileRefs = parseFileReferencesBlock(restoredAnnotations.text)
  const selectedSkills: PiSlashCommand[] = []
  const rawDraft = skillMessageParts(parsedFileRefs.text)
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
  const leadingPlan = findLeadingPlanCommandToken(rawDraft)
  const leadingGoal = !leadingPlan ? findLeadingGoalCommandToken(rawDraft) : undefined
  const draft = leadingPlan
    ? stripLeadingPlanCommand(rawDraft)
    : leadingGoal
      ? stripLeadingGoalCommands(rawDraft)
      : rawDraft
  const leadingShift = rawDraft.length - draft.length
  const pluginMentions: string[] = []
  const pluginAnchors: Record<string, number> = {}
  for (const mention of message.pluginMentions ?? []) {
    if (pluginMentions.includes(mention.id)) continue
    pluginMentions.push(mention.id)
    pluginAnchors[mention.id] = Math.max(0, Math.min(draft.length, (mention.offset ?? 0) - leadingShift))
  }
  const fileReferences: FileCodeReference[] = []
  const fileReferenceAnchors: Record<string, number> = {}
  for (const ref of parsedFileRefs.references) {
    if (fileReferences.some((item) => item.id === ref.id)) continue
    const { offset, ...clean } = ref
    fileReferences.push(clean)
    fileReferenceAnchors[ref.id] = Math.max(0, Math.min(draft.length, (offset ?? rawDraft.length) - leadingShift))
  }
  const attachments: ComposerAttachment[] = [
    ...restoredAnnotations.attachments,
    ...parts.attachments.map((file) => ({ ...file, id: crypto.randomUUID(), type: 'file' as const })),
  ]
  const caretEnd = draft.length + pluginMentions.length + fileReferences.length
  return {
    draft,
    ...(leadingPlan ? { planMode: true as const } : {}),
    ...(leadingGoal ? { goalMode: true as const } : {}),
    selectedSkills,
    pluginMentions,
    pluginAnchors,
    fileReferences,
    fileReferenceAnchors,
    attachments,
    caretEnd,
  }
}
