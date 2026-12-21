import type { FileCodeReference } from '@pi-meme/contracts/file-references'
import type { PiImage, PiMessage, PiPluginMention } from '@pi-meme/contracts/pi'
import { skillMarker, type SkillReference } from '@pi-meme/contracts/skills'

export type PendingPrompt = {
  sessionKey: string
  sessionId?: string
  requestId: string
  message: Extract<PiMessage, { role: 'user' }> & {
    /** 气泡按原始占位显示技能，大纲仍用 content 中的 $名称。 */
    pendingSkills?: { text: string; names: string[] }
    /** 乐观气泡直接渲染代码引用标签，正式消息确认后由正文结尾块解析还原。 */
    pendingFileReferences?: FileCodeReference[]
  }
  entryId?: string
}

export function confirmsPrompt(prompt: PendingPrompt, message: PiMessage) {
  const entry = message.sourceEntry
  return message.role === 'user' && entry && (entry.promptRequestId === prompt.requestId || entry.id === prompt.entryId)
}

/** 仅供发起窗口展示，正式消息仍由会话事件和快照维护。 */
export class PendingPrompts {
  private prompts: PendingPrompt[] = []
  private readonly listeners = new Set<() => void>()
  getSnapshot = () => this.prompts
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  private publish(prompts: PendingPrompt[]) {
    this.prompts = prompts
    for (const listener of this.listeners) listener()
  }
  forSession(key?: string) {
    return this.prompts.find((prompt) => prompt.sessionKey === key)
  }
  start(
    sessionKey: string,
    sessionId: string | undefined,
    text: string,
    images: PiImage[],
    skills: SkillReference[],
    pluginMentions?: readonly PiPluginMention[],
    fileReferences?: readonly FileCodeReference[],
  ) {
    const names = skills.map(({ name }) => name.replace(/^skill:/, ''))
    let index = 0
    const preview = text.replaceAll(skillMarker, () => {
      const name = names[index++]
      return name ? `$${name}` : ''
    })
    const prompt: PendingPrompt = {
      sessionKey,
      sessionId,
      requestId: crypto.randomUUID(),
      message: {
        role: 'user',
        timestamp: Date.now(),
        content: images.length ? [{ type: 'text', text: preview }, ...images] : preview,
        ...(names.length ? { pendingSkills: { text, names } } : {}),
        ...(pluginMentions?.length ? { pluginMentions: [...pluginMentions] } : {}),
        ...(fileReferences?.length ? { pendingFileReferences: [...fileReferences] } : {}),
      },
    }
    this.publish([...this.prompts, prompt])
    return prompt
  }
  remove(prompt: PendingPrompt) {
    if (this.prompts.includes(prompt)) this.publish(this.prompts.filter((item) => item !== prompt))
  }
  observe(key: string | undefined, messages: readonly PiMessage[], sessionId?: string) {
    for (const prompt of this.prompts) {
      if (prompt.sessionKey !== key && (!sessionId || prompt.sessionId !== sessionId)) continue
      const entry = messages.find((message) => confirmsPrompt(prompt, message))?.sourceEntry
      if (entry) {
        prompt.entryId = entry.id
        this.remove(prompt)
      }
    }
  }
}
