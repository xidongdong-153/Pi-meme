import { Type } from 'typebox'
import type { InlineExtension, SessionEntry } from '@earendil-works/pi-coding-agent'
import { effectiveAgentAccess, type AgentAccessMode } from '@pi-meme/contracts/agent-access'
import {
  browserEntryToolName,
  browserGuideTopics,
  formatBrowserGuide,
  type BrowserClientCapability,
  type BrowserGuideTopic,
} from '@pi-meme/contracts/browser-agent'
import type { TaskMode } from '@pi-meme/contracts/plan'

export const browserGuideEntry = 'pi-meme.browser-guide-use'

function entryLoadedBrowserGuide(entry: SessionEntry): boolean {
  if (entry.type === 'custom' && entry.customType === browserGuideEntry) return true
  if (entry.type !== 'message' || entry.message.role !== 'assistant' || !Array.isArray(entry.message.content))
    return false
  return entry.message.content.some((part) => part.type === 'toolCall' && part.name === browserEntryToolName)
}

function entryUsedBrowser(entry: SessionEntry): boolean {
  if (entryLoadedBrowserGuide(entry)) return true
  if (entry.type !== 'message' || entry.message.role !== 'assistant' || !Array.isArray(entry.message.content))
    return false
  for (const part of entry.message.content) {
    if (part.type !== 'toolCall') continue
    if (part.name !== 'system_read' && part.name !== 'system_write') continue
    const operation = (part.arguments as { operation?: unknown } | undefined)?.operation
    if (typeof operation === 'string' && operation.startsWith('browser.')) return true
  }
  return false
}

function browserSummary(capability: BrowserClientCapability, canWrite: boolean, supportsImage: boolean): string {
  const base =
    capability === 'interactive' && canWrite
      ? 'Builtin Desktop browser is available (read & interact; localhost refers to user’s machine). Call enable_browser before browser work. Stop and call browser.handOff on login, CAPTCHA, 2FA, or permission prompts.'
      : capability === 'basic' && canWrite
        ? 'Builtin Desktop browser is available (open/navigate/close and read; no click/input interaction; localhost refers to user’s machine). Call enable_browser before browser work.'
        : 'Builtin Desktop browser is available (read-only in current mode; localhost refers to user’s machine). Call enable_browser before inspecting pages.'
  return supportsImage ? base : `${base} Text/DOM only (skip screenshots).`
}

export function createBrowserDisclosureExtension(options: {
  capability: () => BrowserClientCapability
  taskMode: () => TaskMode
  accessMode: () => AgentAccessMode
}): InlineExtension {
  return {
    name: 'pi-meme-browser-disclosure',
    factory: (pi) => {
      pi.registerTool({
        name: browserEntryToolName,
        label: '启用内置浏览器指引',
        description: 'Load built-in Desktop browser instructions for the requested topic before operating the browser.',
        parameters: Type.Object(
          {
            topic: Type.Optional(
              Type.Union(
                browserGuideTopics.map((topic) => Type.Literal(topic)),
                { description: 'Guide topic to load. Defaults to overview.' },
              ),
            ),
          },
          { additionalProperties: false },
        ),
        exposure: 'model-only',
        defaultActive: false,
        execute: async (_id, input, _signal, _update, ctx) => {
          const capability = options.capability()
          if (capability === 'none') throw new Error('当前发起客户端不支持内置浏览器或已断开')
          const topic: BrowserGuideTopic = input.topic ?? 'overview'
          const canWrite = effectiveAgentAccess(options.accessMode(), options.taskMode()) === 'full-access'
          const supportsImage = ctx.model ? ctx.model.input.includes('image') : true
          pi.appendEntry(browserGuideEntry, { topic, capability })
          return {
            content: [{ type: 'text', text: formatBrowserGuide(topic, capability, canWrite, supportsImage) }],
            details: { topic, capability, canWrite },
          }
        },
      })
      pi.on('before_agent_start', (event, ctx) => {
        const capability = options.capability()
        if (capability === 'none') {
          delete event.systemPromptOptions.sections.app_browser
          return
        }
        const canWrite = effectiveAgentAccess(options.accessMode(), options.taskMode()) === 'full-access'
        const supportsImage = ctx.model ? ctx.model.input.includes('image') : true
        const lines = [browserSummary(capability, canWrite, supportsImage)]
        const branch = ctx.sessionManager.getBranch()
        const boundary = branch.findLastIndex((entry) => entry.type === 'compaction')
        if (
          boundary >= 0 &&
          branch.slice(0, boundary).some(entryUsedBrowser) &&
          !branch.slice(boundary + 1).some(entryLoadedBrowserGuide)
        ) {
          lines.push('Browser guide was loaded before compaction; call enable_browser({topic}) again if needed.')
        }
        event.systemPromptOptions.sections.app_browser = lines.join('\n')
      })
    },
  }
}
