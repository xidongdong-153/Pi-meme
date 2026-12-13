import { CODEMODE_DESCRIPTION } from '@earendil-works/pi-codemode/discovery'
import type { ExtensionFactory } from '@earendil-works/pi-coding-agent'
import { Type } from 'typebox'
import type { PiSdk } from '../sdk/load'
import { modelGuide } from '../sdk/model-guide.mjs'

const guideTool = 'read_model_guide'

/** 沿用 Pi 的脚本说明和工具发现机制，只在允许调用模型时附上应用内指南。 */
export function createRuntimeCodemode(sdk: PiSdk, models: boolean): ExtensionFactory {
  const register = sdk.createCodemodeExtension({ models })
  const description = models
    ? `${CODEMODE_DESCRIPTION}\nFor classifiers and image generation with \`models\`, call \`${guideTool}\` first.`
    : CODEMODE_DESCRIPTION

  return (pi) => {
    if (models) {
      pi.registerTool({
        name: guideTool,
        label: '读取模型调用指南',
        description:
          'Call with no arguments for the script `models` API. Use this guide for classifiers, image generation and model argument errors that reference a file.',
        exposure: 'model-only',
        parameters: Type.Object({}, { additionalProperties: false }),
        execute: async () => ({ content: [{ type: 'text', text: modelGuide.content }], details: undefined }),
      })
    }

    return register({
      ...pi,
      registerTool(tool) {
        pi.registerTool(tool.name === 'codemode' ? { ...tool, description } : tool)
      },
    })
  }
}
