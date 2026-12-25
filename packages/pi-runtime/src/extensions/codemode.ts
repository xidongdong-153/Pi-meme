import fs from 'node:fs'
import path from 'node:path'
import {
  CodemodeSandbox,
  loadQuickJSWasm,
  type CodemodeExecuteOptions,
  type CodemodeOutputItem,
  type CodemodeResult,
  type CodemodeSandboxOptions,
  type CodemodeTool,
  type CodemodeToolContext,
} from '@earendil-works/pi-codemode'
import { CODEMODE_DESCRIPTION } from '@earendil-works/pi-codemode/discovery'
import type { ExtensionFactory } from '@earendil-works/pi-coding-agent'
import { Type } from 'typebox'
import { findPiPackageRoot, type PiSdk } from '../sdk/load'
import { modelGuide } from '../sdk/model-guide.mjs'

export {
  type CodemodeExecuteOptions,
  type CodemodeOutputItem,
  type CodemodeResult,
  CodemodeSandbox,
  type CodemodeSandboxOptions,
  type CodemodeTool,
  type CodemodeToolContext,
  loadQuickJSWasm,
}

let cachedQuickJSWasmPath: string | undefined
let cachedCodemodeWorkerUrl: URL | undefined

/** 定位随应用打包或安装的 quickjs-wasi/quickjs.wasm。 */
export function getQuickJSWasmPath(): string {
  if (cachedQuickJSWasmPath) return cachedQuickJSWasmPath
  const piRoot = findPiPackageRoot()
  const nodeModulesDir = path.dirname(path.dirname(piRoot))
  const candidates = [
    path.join(nodeModulesDir, 'quickjs-wasi', 'quickjs.wasm'),
    path.join(piRoot, 'node_modules', 'quickjs-wasi', 'quickjs.wasm'),
  ]
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      cachedQuickJSWasmPath = candidate
      return candidate
    }
  }
  throw new Error(`未找到 quickjs-wasi/quickjs.wasm：已检查 ${candidates.join('、')}`)
}

/** 从 pi-coding-agent 预打包自包含 codemode-worker.js 生成内存 data URL，避免 asar/bundle 相对路径失效。 */
export function getCodemodeWorkerSpecifier(): URL {
  if (cachedCodemodeWorkerUrl) return cachedCodemodeWorkerUrl
  const piRoot = findPiPackageRoot()
  const bundledWorker = path.join(piRoot, 'dist', 'bundle', 'chunks', 'codemode-worker.js')
  if (!fs.existsSync(bundledWorker)) {
    throw new Error(`未找到 codemode worker 入口：${bundledWorker}`)
  }
  const source = fs.readFileSync(bundledWorker)
  cachedCodemodeWorkerUrl = new URL(`data:text/javascript;base64,${source.toString('base64')}`)
  return cachedCodemodeWorkerUrl
}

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
