import { parseAnnotations } from '@pi-meme/contracts/browser-annotations'
import { messageAttachmentParts } from '@pi-meme/contracts/chat-attachments'
import { formatFileReferenceLabel, parseFileReferencesBlock } from '@pi-meme/contracts/file-references'
import { skillMessageText } from '@pi-meme/contracts/skills'
import type { PiMessage } from '@pi-meme/contracts/pi'

function summarizeUserText(text: string): string {
  // 严格逆序剥离：chat-attachments → browserAnnotations → fileReferences
  const withoutAttachments = messageAttachmentParts(text).text
  const parsedAnnotations = parseAnnotations(withoutAttachments, [])
  const parsedFileRefs = parseFileReferencesBlock(parsedAnnotations.text)
  const parts = [
    parsedFileRefs.text.trim(),
    ...parsedFileRefs.references.map((ref) => formatFileReferenceLabel(ref)),
    ...parsedAnnotations.annotations.map(
      (item) => item.comment || `${item.title}：${item.name || item.text || item.tag || '区域截图'}`,
    ),
  ].filter(Boolean)
  return skillMessageText(parts.join('\n'))
}

export function messageText(message?: PiMessage | null): string {
  if (!message) return ''
  if (message.role === 'bashExecution') {
    if (!message.truncated) return message.output
    let note = '输出已截断'
    if (message.fullOutputPath) note += `，完整输出见 ${message.fullOutputPath}`
    else if (message.fullOutputError) note += `，完整输出保存失败：${message.fullOutputError}`
    return [message.output, note].filter(Boolean).join('\n\n')
  }
  if (!('content' in message)) return ''
  const text =
    typeof message.content === 'string'
      ? message.content
      : message.content
          .filter((part) => part.type === 'text')
          .map((part) => part.text)
          .join('')
  return message.role === 'user' ? summarizeUserText(text) : text
}

export { sameMessage } from '@pi-meme/contracts/pi'
