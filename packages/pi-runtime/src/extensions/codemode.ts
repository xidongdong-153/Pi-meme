import path from 'node:path'
import type { ExtensionFactory } from '@earendil-works/pi-coding-agent'
import { Type } from 'typebox'
import type { PiSdk } from '../sdk/load'

const guideTool = 'read_model_guide'

/** 由应用定位随 SDK 分发的说明，模型只需调用无参工具。 */
export function createRuntimeCodemode(sdk: PiSdk, models: boolean): ExtensionFactory {
  const register = sdk.createCodemodeExtension({ models })
  if (!models) return register

  const guidePath = path.join(sdk.getDocsPath(), 'codemode.md')
  const describe = (description: string) =>
    description.replace(`Read ${guidePath} first.`, `Call \`${guideTool}\` first.`)

  return (pi) => {
    pi.registerTool({
      name: guideTool,
      label: '读取模型调用指南',
      description: 'Read the reference for the script `models` API, including classifiers and image generation.',
      exposure: 'model-only',
      parameters: Type.Object({}, { additionalProperties: false }),
      reachesTools: () => ['read'],
      execute: async (_id, _params, signal, _update, ctx) => {
        const { result, isError } = await ctx.executeTool('read', { path: guidePath }, { signal })
        if (isError) {
          const reason = result.content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')
          throw new Error(reason || '模型调用指南读取失败')
        }
        return result
      },
    })

    // SDK 激活工具或切换工具集时会重新生成说明，保留它为其他工具计算的描述和可见性。
    return register({
      ...pi,
      registerTool(tool) {
        if (tool.name !== 'codemode') return pi.registerTool(tool)
        pi.registerTool({
          ...tool,
          description: describe(tool.description),
          prepareLoadout(loadout) {
            const changes = tool.prepareLoadout?.(loadout)
            const description = changes?.descriptions?.codemode
            if (!description) return changes
            return { ...changes, descriptions: { ...changes.descriptions, codemode: describe(description) } }
          },
        })
      },
    })
  }
}
