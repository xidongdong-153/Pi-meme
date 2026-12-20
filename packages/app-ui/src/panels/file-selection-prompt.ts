import type { FileSelectionContext } from '@pi-meme/file-directory/ui/files-panel'

export type FilePromptIntent = 'quote' | 'ask-chat' | 'ask-side-chat'

function formatReferenceLabel(context: FileSelectionContext): string {
  if (context.startLine !== undefined) {
    const range =
      context.endLine !== undefined && context.endLine !== context.startLine
        ? `L${context.startLine}-L${context.endLine}`
        : `L${context.startLine}`
    return `${context.path}:${range}`
  }
  if (context.headingId) {
    return `${context.path}#${context.headingId}`
  }
  return context.path
}

/**
 * 将文件划词或整篇上下文格式化为可预填到输入框的提示文本（仅预填，不自动提交）。
 */
export function formatFileSelectionPrompt(context: FileSelectionContext, intent: FilePromptIntent): string {
  const ref = formatReferenceLabel(context)
  const selected = context.selection?.trim()
  if (selected) {
    const quoted = selected
      .split(/\r?\n/)
      .map((line) => `> ${line}`)
      .join('\n')
    if (intent === 'quote') return `引用 \`${ref}\`：\n${quoted}`
    if (intent === 'ask-side-chat') return `请帮我解释 \`${ref}\` 中的以下内容：\n${quoted}`
    return `请解释 \`${ref}\` 中的以下内容：\n${quoted}`
  }
  if (intent === 'quote') return `参考文件 \`${ref}\``
  if (intent === 'ask-side-chat') return `请帮我导读文件 \`${ref}\``
  return `请解读文件 \`${ref}\``
}

/**
 * 安全追加文本到已有草稿末尾，不覆盖用户已输入的内容。
 */
export function appendDraftText(existing: string, addition: string): string {
  const trimmed = existing.trimEnd()
  return trimmed ? `${trimmed}\n\n${addition}` : addition
}
