import type { InlineExtension } from '@earendil-works/pi-coding-agent'
import { Type } from 'typebox'

function normalizeFocus(raw: string): string {
  const focus = raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[。．.]+$/, '')
    .trim()
  if (!focus) throw new Error('工作焦点不能为空')
  return focus
}

export function workFocusExtension(): InlineExtension {
  return {
    name: 'pi-meme-work-focus',
    factory: (pi) => {
      pi.registerTool({
        name: 'update_focus',
        label: '更新工作焦点',
        description:
          'Update a short high-level status label for the current phase of multi-step work. Call only for tasks with 3+ tool calls or clear phase transitions, in parallel with the first tool of that phase. Skip simple 1–2 call lookups. Use a brief verb-object phrase without "正在"/"已" prefixes or a trailing period.',
        annotations: { readOnlyHint: true, openWorldHint: false },
        parameters: Type.Object(
          {
            focus: Type.String({
              minLength: 1,
              maxLength: 80,
              description:
                '简短动宾短语概括当前高层阶段目标（如「排查工具渲染链路」「验证权限签名校验」），不加「正在/已」前缀和末尾句号。',
            }),
          },
          { additionalProperties: false },
        ),
        execute: async (_id, input, signal) => {
          signal?.throwIfAborted()
          const focus = normalizeFocus(input.focus)
          return {
            content: [{ type: 'text', text: 'OK' }],
            details: { focus },
          }
        },
      })
    },
  }
}
