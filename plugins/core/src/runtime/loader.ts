import { realpath } from 'node:fs/promises'
import { createJiti } from 'jiti'
import * as typebox from 'typebox'
import * as typeboxCompile from 'typebox/compile'
import * as typeboxError from 'typebox/error'
import * as typeboxFormat from 'typebox/format'
import * as typeboxGuard from 'typebox/guard'
import * as typeboxSchema from 'typebox/schema'
import * as typeboxSystem from 'typebox/system'
import * as typeboxType from 'typebox/type'
import * as typeboxValue from 'typebox/value'
import * as capabilitySdk from '../sdk/capability'
import type { CapabilityUnit, PluginDiagnostic } from '../sdk/capability'
import * as errorsSdk from '../sdk/errors'
import * as pluginSdk from '../sdk/plugin'
import { isPluginDefinition, type PluginManifest } from '../sdk/plugin'
import { adaptPiExtension, adaptPluginDefinition, isPiExtensionFactory } from '../pi/adapter'
import type { HeadlessUiBridge } from '../pi/tui-filter'
import { assertSafePluginPath } from './manifest'
import { readPluginManifest } from './package'

/**
 * 注入到插件 jiti 实例的虚拟模块表。
 * 保证落在仓外安装目录（如 PI_MEME_HOME/plugins/packages/<id>/）或打包后 asar 内的插件
 * 都能直接解析官方 SDK 与 typebox，且与宿主共享同一模块实例。
 */
const PLUGIN_VIRTUAL_MODULES: Record<string, unknown> = {
  '@pi-meme/plugins/sdk/plugin': pluginSdk,
  '@pi-meme/plugins/sdk/errors': errorsSdk,
  '@pi-meme/plugins/sdk/capability': capabilitySdk,
  typebox,
  'typebox/compile': typeboxCompile,
  'typebox/error': typeboxError,
  'typebox/format': typeboxFormat,
  'typebox/guard': typeboxGuard,
  'typebox/schema': typeboxSchema,
  'typebox/system': typeboxSystem,
  'typebox/type': typeboxType,
  'typebox/value': typeboxValue,
}

export type LoadPluginOptions = {
  strictHeadless?: boolean
  uiBridge?: HeadlessUiBridge
}

export type LoadedPlugin = {
  id: string
  name: string
  version: string
  description?: string
  rootDir: string
  manifest: PluginManifest
  unit?: CapabilityUnit
  diagnostics: PluginDiagnostic[]
}

/**
 * 从插件目录加载声明式资源插件、definePlugin 代码插件或原生 Pi Extension。
 * 使用 jiti 以同时支持 .ts/.mts 与 .js/.mjs/.cjs 入口，并关闭模块缓存以便重载。
 */
export async function loadPluginFromDirectory(directory: string, options?: LoadPluginOptions): Promise<LoadedPlugin> {
  const rootDir = await realpath(directory)
  const manifest = await readPluginManifest(rootDir)

  if (!manifest.entry) {
    return {
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      rootDir,
      manifest,
      diagnostics: [],
    }
  }

  const entryPath = await assertSafePluginPath(rootDir, manifest.entry)
  // 传入口绝对路径而非 import.meta.url，避免 Vite CJS 打包后变为 undefined。
  const jiti = createJiti(entryPath, {
    moduleCache: false,
    virtualModules: PLUGIN_VIRTUAL_MODULES,
  })
  const imported: unknown = await jiti.import(entryPath)
  const exported =
    imported && typeof imported === 'object' && 'default' in imported
      ? (imported as Record<string, unknown>).default
      : imported

  const strictHeadless = options?.strictHeadless ?? manifest.strictHeadless
  const adaptOptions = {
    id: manifest.id,
    name: manifest.name,
    strictHeadless,
    resources: manifest.resources,
    uiBridge: options?.uiBridge,
  }

  let unit: CapabilityUnit
  let diagnostics: PluginDiagnostic[]
  if (isPluginDefinition(exported)) {
    const result = await adaptPluginDefinition(exported, adaptOptions)
    unit = result.unit
    diagnostics = result.diagnostics
  } else if (isPiExtensionFactory(exported)) {
    const result = await adaptPiExtension(exported, adaptOptions)
    unit = result.unit
    diagnostics = result.diagnostics
  } else {
    throw new Error(
      `插件 "${manifest.id}" 的入口 "${manifest.entry}" 必须 default 导出 definePlugin(...) 或原生 Pi Extension 函数`,
    )
  }

  return {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    description: manifest.description,
    rootDir,
    manifest,
    unit,
    diagnostics,
  }
}
