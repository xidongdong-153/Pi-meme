import { randomBytes } from 'node:crypto'
import type { ToolResultMessage } from '@earendil-works/pi-ai'
import type { ExtensionContext, InlineExtension, SessionEntry } from '@earendil-works/pi-coding-agent'
import { Type } from 'typebox'
import { isAgentAccessMode, type AgentAccessMode } from '@pi-meme/contracts/agent-access'
import { readInteger, readText } from '@pi-meme/contracts/system-read'
import { piNestedInteractionToolNames } from '@pi-meme/contracts/pi'
import type { TaskMode } from '@pi-meme/contracts/plan'

const outputTool = 'read_tool_output'
const outputEntry = 'pi-meme.tool-output'
const textTools = new Set(['bash', 'powershell', 'read', 'grep', 'find', 'ls', 'codemode'])
const interactions = new Set<string>([...piNestedInteractionToolNames, 'read_skill'])
const inlineLimit = 8192
const pageLimit = 3072

type OutputReceipt = { ref: string; targetId: string; sessionId: string; access: AgentAccessMode; mode: TaskMode }
type ContextEdit = Extract<SessionEntry, { type: 'context_edit' }>

/** 原文留在工具消息中。只有本扩展成对追加的记录和 context_edit 标识模型摘要。 */
export function toolOutputReceipt(parent: SessionEntry | undefined, edit: ContextEdit) {
  if (
    !edit.replacement ||
    parent?.type !== 'custom' ||
    parent.customType !== outputEntry ||
    edit.parentId !== parent.id
  )
    return
  const data = parent.data as Partial<OutputReceipt> | undefined
  if (
    data?.targetId === edit.targetId &&
    typeof data.ref === 'string' &&
    typeof data.sessionId === 'string' &&
    isAgentAccessMode(data.access) &&
    (data.mode === 'default' || data.mode === 'plan')
  )
    return data
}

function resultText(message: ToolResultMessage) {
  if (message.isError || !textTools.has(message.toolName)) return
  const nested = message.nestedCalls
  if (nested && (!nested.complete || nested.calls.some((call) => interactions.has(call.name)))) return
  let text = ''
  for (const block of message.content) {
    if (block.type !== 'text') return
    text += block.text
  }
  return text
}

// 与 Codemode 的 String.slice 共用偏移量，永远不在代理对内部切页。
function boundary(text: string, index: number) {
  return index > 0 && text.codePointAt(index - 1)! > 0xffff ? index - 1 : index
}

function preview(text: string, tool: string, ref: string) {
  const shell = tool === 'bash' || tool === 'powershell'
  const head = shell ? 1024 : 2048
  const tail = text.length - (shell ? 2048 : 1024)
  const lineEnd = text.lastIndexOf('\n', head - 1) + 1
  const lineStart = text.indexOf('\n', tail) + 1
  const start = lineEnd > head - 256 ? lineEnd : boundary(text, head)
  const end = lineStart && lineStart < tail + 256 ? lineStart : boundary(text, tail)
  return [
    text.slice(0, start),
    `[Truncated ${tool} result, ${text.length} UTF-16 units. Omitted [${start},${end}). ` +
      `Continue with ${outputTool}(${JSON.stringify({ ref, offset: start })}). ` +
      `In codemode, filter page.text from tools.${outputTool} and follow page.nextOffset.]`,
    text.slice(end),
  ].join('\n')
}

function storedText(manager: ExtensionContext['sessionManager'], ref: string, access: AgentAccessMode, mode: TaskMode) {
  const branch = manager.getBranch()
  for (let index = branch.length - 1; index > 0; index--) {
    const edit = branch[index]
    if (edit.type !== 'context_edit') continue
    const receipt = toolOutputReceipt(branch[index - 1], edit)
    if (!receipt || receipt.ref !== ref) continue
    if (receipt.sessionId !== manager.getSessionId() || receipt.access !== access || receipt.mode !== mode) return
    // 后续编辑（包括重试省略）使引用失效，不能用它绕过最新投影。
    const latest = branch.findLast((entry) => entry.type === 'context_edit' && entry.targetId === edit.targetId)
    if (latest !== edit) return
    const entry = branch.find((item) => item.id === edit.targetId)
    if (entry?.type === 'message' && entry.message.role === 'toolResult') return resultText(entry.message)
    return
  }
}

export function createToolOutputExtension(access: AgentAccessMode, mode: TaskMode): InlineExtension {
  return {
    name: 'pi-meme-tool-output',
    factory: (pi) => {
      pi.registerTool({
        name: outputTool,
        label: '续读工具结果',
        description: 'Read a truncated result on this branch. Offset starts at 0. Counts use UTF-16 units.',
        annotations: { readOnlyHint: true, openWorldHint: false },
        parameters: Type.Object(
          {
            ref: Type.String({ minLength: 1, maxLength: 64 }),
            offset: Type.Optional(Type.Integer({ minimum: 0 })),
            limit: Type.Optional(Type.Integer({ minimum: 1, maximum: pageLimit })),
          },
          { additionalProperties: false },
        ),
        outputSchema: Type.Object({
          text: Type.String(),
          offset: Type.Integer(),
          total: Type.Integer(),
          nextOffset: Type.Optional(Type.Integer()),
        }),
        execute: async (_id, { ref, offset, limit }, signal, _update, ctx) => {
          signal?.throwIfAborted()
          const text = storedText(ctx.sessionManager, ref, access, mode)
          if (!text) throw new Error('当前会话、分支、权限或任务模式下无法续读该结果，请使用当前结果给出的引用')
          const page = readText(text, { offset, limit: readInteger(limit, pageLimit, pageLimit, 1) }, ref)
          const { content, nextOffset, total } = page
          const footer =
            nextOffset === undefined
              ? '[End of stored result]'
              : `[Truncated. Continue with ${outputTool}(${JSON.stringify({ ref, offset: nextOffset })})]`
          return {
            content: [{ type: 'text', text: `${content}\n\n${footer}` }],
            details: {},
            structuredContent: {
              text: content,
              offset: page.offset,
              total,
              ...(nextOffset === undefined ? {} : { nextOffset }),
            },
          }
        },
      })

      pi.on('turn_end', (event, ctx) => {
        if (!event.toolResultEntryIds.length || !pi.getActiveTools().includes(outputTool)) return
        const entries = [...event.entries]
        for (const targetId of event.toolResultEntryIds) {
          if (event.entries.some((draft) => draft.type === 'context_edit' && draft.targetId === targetId)) continue
          const entry = ctx.sessionManager.getEntry(targetId)
          if (entry?.type !== 'message' || entry.message.role !== 'toolResult') continue
          const text = resultText(entry.message)
          if (!text || text.length <= inlineLimit) continue
          const ref = randomBytes(12).toString('base64url')
          const data: OutputReceipt = { ref, targetId, sessionId: ctx.sessionManager.getSessionId(), access, mode }
          entries.push(
            { type: 'custom', customType: outputEntry, data },
            { type: 'context_edit', targetId, replacement: { content: preview(text, entry.message.toolName, ref) } },
          )
        }
        if (entries.length !== event.entries.length) return { entries }
      })
    },
  }
}
