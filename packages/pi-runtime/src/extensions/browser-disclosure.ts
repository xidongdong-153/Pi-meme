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
const browserRunToolName = 'browser_run'
type DisclosureTopic = BrowserGuideTopic | 'script'

function formatScriptGuide(supportsImage: boolean): string {
  return [
    '当前模式支持 browser_run（已激活）。脚本运行在隔离的 QuickJS-WASM 沙箱中（无 fs/fetch/process/timers），唯一能力是通过内置 browser/page 对象操作发起客户端的内置浏览器。',
    '限制：内存上限 128 MiB、默认超时 90s（上限 180s）、单脚本最多 40 次浏览器操作、每会话同时仅允许 1 个在跑脚本。',
    '输出：文本合并后按 48 KiB 截断（保留头尾与摘要/workspaceSummary）；image(block) 独立返回原生图片（单张 ≤ 8 MiB，单脚本最多 4 张）。',
    '强中断：一旦用户点「接管」、停止任务或脚本调用 page.handOff(...)，宿主会在结果返回 VM 前强杀 Worker，try/catch 无法绕过。',
    '',
    '顶层对象 browser：',
    '- await browser.list() → 标签摘要数组（tabId, url, title, openedBy, ownership, active）',
    '- await browser.open(url, { waitUntil?, timeoutMs?, waitFor?, readAfter?, intent? }?) → Page 句柄',
    '- await browser.use(tabId) → 绑定已有标签并返回 Page 句柄',
    '- await browser.cleanup({ keep?: string[] }?) → 仅清理未保留的 Agent 打开标签',
    '',
    'Page 句柄（自动维护最新 documentId 与 openedTabs；只读属性 tabId/documentId/url/openedTabs）：',
    `- 观测：page.snapshot(opts?)（默认 { format:"tree", scope:"viewport" }）、page.article(opts?)、page.query(target, opts?)、page.extract(spec)、page.console(query?)、page.network(query?)${
      supportsImage
        ? '、page.screenshot(opts?)（返回 { type:"image", data, mimeType }，可直接传给 image(...)）'
        : '（当前模型仅支持文本，跳过截图）'
    }`,
    '- 交互（支持 intent）：page.click(target, opts?)、page.dblclick(target, opts?)、page.hover(target, opts?)、page.drag(from, to)、page.fill(target, text, opts?)、page.paste(targetOrNull, textOrPayload, opts?)、page.press(key, opts?)、page.select(target, selection, opts?)、page.scroll(input)、page.scrollIntoView(target, opts?)、page.closeOverlay(overlayId, opts?)、page.dialog(action, promptText?)、page.upload(target, paths)',
    '- 导航与等待：page.goto(url, opts?)、page.back(opts?)、page.forward(opts?)、page.reload(opts?)、page.waitFor(condition, timeoutMs?)、page.waitForURL(pattern, timeoutMs?, match?)、page.waitForSelector(target, state?, timeoutMs?)',
    '- 上下文与交接：page.evaluate(expression, arg?)、page.fetch(url, opts?)、page.handOff(reason, actionHint?, resumeHint?)',
    `- 输出原语：text(value)、${supportsImage ? 'image(block)、' : ''}exit()、return value`,
    '',
    '示例：',
    'const page = await browser.open("https://example.com");',
    'const data = await page.extract({ itemCss: "article", fields: { title: "h2", url: { css: "a", attr: "href" } }, limit: 20 });',
    'return { count: data.total, items: data.items };',
  ].join('\n')
}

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
      ? 'Builtin Desktop browser is available (read & interact; localhost refers to user’s machine). Call enable_browser before browser work. Protect user-opened tabs (openedBy:"user"), pass optional intent on write actions, use compact tree readAfter by default, and stop to call browser.handOff on login, CAPTCHA, 2FA, or permission prompts.'
      : capability === 'basic' && canWrite
        ? 'Builtin Desktop browser is available (open/navigate/close and read; no click/input interaction; localhost refers to user’s machine). Call enable_browser before browser work. Only close Agent-opened tabs (openedBy:"agent").'
        : 'Builtin Desktop browser is available (read-only in current mode; localhost refers to user’s machine). Call enable_browser before inspecting pages.'
  return supportsImage ? base : `${base} Text/DOM only (skip screenshots).`
}

function browserOwnershipSupplement(
  topic: BrowserGuideTopic,
  capability: BrowserClientCapability,
  canWrite: boolean,
): string {
  if (capability === 'none') return ''
  if (topic === 'overview' || topic === 'page') {
    const lines = [
      '紧凑快照与工作区摘要：readAfter:true 默认等价于 {format:"tree",scope:"viewport",settle:true}；browser.open/close/cleanup/handOff/workspace 及产生 openedTabs 的交互回执会附带精简 workspaceSummary（最多 16 项），优先复用而减少重复调用 browser.list。',
    ]
    if (canWrite) {
      lines.push(
        '标签所有权保护：browser.close 禁止关闭用户手动打开的标签（openedBy:"user"，会返回 permission-denied / reason:"user-tab-protected"）。如需在任务收尾清理 Agent 打开的临时标签，请调用 browser.cleanup([{keepTabIds?}])。',
      )
      if (capability === 'interactive') {
        lines.push('动作意图：写操作与 batch 步骤支持可选 intent（≤60 字），会在网页光标胶囊与标签状态中展示给用户。')
        if (topic === 'overview')
          lines.push(
            '多步 JS 编排：需要循环翻页、条件分支或聚合大 JSON 时，调用 enable_browser({topic:"script"}) 激活 browser_run。',
          )
      }
    }
    return lines.join('\n')
  }
  if (topic === 'interact' && canWrite && capability === 'interactive') {
    return [
      '动作意图与保护：每步可选传 intent（≤60 字）说明目的；readAfter:true 默认返回 {format:"tree",scope:"viewport",settle:true}；若返回 cancelled（reason:"user-takeover"），说明用户已接管标签，立即停止重试并等待用户交还。',
    ].join('\n')
  }
  if (topic === 'wait-batch' && canWrite && capability === 'interactive') {
    return [
      '批处理步骤同样支持可选 intent（≤60 字），且 readAfter:true 默认使用紧凑 tree + viewport。',
      '扩展子步（当 Host 具备 browser-batch-extended 能力时可用）：',
      '- {op:"assert",condition:{kind:"url"|"selector"|"text",...},intent?}：即时断言，不满足即以 stoppedReason:"assertion-failed" 早停。',
      '- {op:"extract",spec:{itemCss,fields,root?,limit?,offset?},intent?}：动作后同轮返回结构化抽取结果，减少额外往返。',
      '- {op:"switchToOpenedTab",index?,intent?}：切换到前序步骤新打开的 openedTabs 标签（默认第一个，index:0）并更新当前文档上下文。',
    ].join('\n')
  }
  return ''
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
                [
                  ...browserGuideTopics.filter((t) => (t as string) !== 'script').map((t) => Type.Literal(t)),
                  Type.Literal('script'),
                ],
                { description: 'Guide topic to load. Defaults to overview. Use "script" to enable browser_run.' },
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
          const rawTopic = (input as { topic?: DisclosureTopic }).topic
          const topic: DisclosureTopic = rawTopic ?? 'overview'
          const canWrite = effectiveAgentAccess(options.accessMode(), options.taskMode()) === 'full-access'
          const supportsImage = ctx.model ? ctx.model.input.includes('image') : true
          pi.appendEntry(browserGuideEntry, { topic, capability })
          if (topic === 'script') {
            if (!canWrite || capability !== 'interactive') {
              return {
                content: [
                  {
                    type: 'text',
                    text: 'browser_run 仅在支持交互的 Desktop 内置浏览器客户端且处于普通模式完全权限（full-access）下可用，当前未激活。',
                  },
                ],
                details: { topic, capability, canWrite, scriptEnabled: false },
              }
            }
            const hasBrowserRun = pi.getAllTools().some((tool) => tool.name === browserRunToolName)
            if (hasBrowserRun) {
              pi.setActiveTools([...new Set([...pi.getActiveTools(), browserRunToolName])])
            }
            return {
              content: [{ type: 'text', text: formatScriptGuide(supportsImage) }],
              details: { topic, capability, canWrite, scriptEnabled: hasBrowserRun },
            }
          }
          const baseGuide = formatBrowserGuide(topic, capability, canWrite, supportsImage)
          const supplement = browserOwnershipSupplement(topic, capability, canWrite)
          const guide = supplement ? `${baseGuide}\n\n${supplement}` : baseGuide
          return {
            content: [{ type: 'text', text: guide }],
            details: { topic, capability, canWrite },
          }
        },
      })
      pi.on('before_agent_start', (event, ctx) => {
        const capability = options.capability()
        const canWrite = effectiveAgentAccess(options.accessMode(), options.taskMode()) === 'full-access'
        if (!(capability === 'interactive' && canWrite)) {
          const active = pi.getActiveTools()
          if (active.includes(browserRunToolName)) {
            pi.setActiveTools(active.filter((name) => name !== browserRunToolName))
          }
        }
        if (capability === 'none') {
          delete event.systemPromptOptions.sections.app_browser
          return
        }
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
