import path from 'node:path'
import type { ExtensionFactory } from '@earendil-works/pi-coding-agent'
import { Type } from 'typebox'
import type { PiSdk } from '../sdk/load'
import { modelGuide } from '../sdk/model-guide.mjs'

const guideTool = 'read_model_guide'

/** 替换 SDK 文档引用，保留其余脚本说明、工具清单和调用权限。 */
export function createRuntimeCodemode(sdk: PiSdk, models: boolean): ExtensionFactory {
  const register = sdk.createCodemodeExtension({ models })
  if (!models) return register

  const guidePath = path.resolve(sdk.getPackageDir(), modelGuide.relativePath)
  const referToGuide = (text: string) => text.replaceAll(guidePath, `the guide returned by \`${guideTool}\``)

  return (pi) => {
    pi.registerTool({
      name: guideTool,
      label: '读取模型调用指南',
      description:
        'Call with no arguments for the script `models` API. Use this guide for classifiers, image generation and model argument errors that reference a file.',
      exposure: 'model-only',
      parameters: Type.Object({}, { additionalProperties: false }),
      execute: async () => ({ content: [{ type: 'text', text: modelGuide.content }], details: undefined }),
    })

    // SDK 激活工具或切换工具集时会重新生成说明，保留它为其他工具计算的描述和可见性。
    return register({
      ...pi,
      registerTool(tool) {
        if (tool.name !== 'codemode') return pi.registerTool(tool)
        pi.registerTool({
          ...tool,
          description: referToGuide(tool.description),
          prepareLoadout(loadout) {
            const changes = tool.prepareLoadout?.(loadout)
            const description = changes?.descriptions?.codemode
            if (!description) return changes
            return { ...changes, descriptions: { ...changes.descriptions, codemode: referToGuide(description) } }
          },
        })
      },
    })
  }
}
