import { readdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import type {
  AgentSessionServices,
  CreateAgentSessionServicesOptions,
  ResolvedResource,
} from '@earendil-works/pi-coding-agent'
import { storageLayoutRelativePaths as layout } from '@pi-meme/contracts/storage-paths'
import { assertPublicHostPath } from './private-host-files'
import type { PiSdk } from './load'

type ServiceOptions = Pick<AgentSessionServices, 'cwd' | 'agentDir' | 'settingsManager' | 'modelRuntime'> & {
  resourceLoaderOptions: NonNullable<CreateAgentSessionServicesOptions['resourceLoaderOptions']>
}

async function templateFiles(baseDir: string, folder: string, suffix: string, scope: 'project' | 'user', root: string) {
  const directory = path.join(baseDir, folder)
  try {
    if ((await realpath(directory)) !== directory) return []
    assertPublicHostPath(root, directory, true)
    return (await readdir(directory, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && entry.name.endsWith(suffix))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((entry): ResolvedResource => ({
        path: path.join(directory, entry.name),
        enabled: true,
        metadata: { source: 'auto', scope, origin: 'top-level', baseDir },
      }))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

export async function createDesktopSessionServices(
  sdk: PiSdk,
  { cwd, agentDir, settingsManager, modelRuntime, resourceLoaderOptions }: ServiceOptions,
): Promise<AgentSessionServices> {
  const resourceLoader = new sdk.DefaultResourceLoader({
    ...resourceLoaderOptions,
    cwd,
    agentDir,
    settingsManager,
    noSkills: true,
    noExtensions: true,
  })
  // SDK 1.8 在 noSkills / noExtensions 之前递归扫描目录并解析包。只替换本会话的发现器，保留 SDK 的扩展装配和诊断。
  const manager: unknown = Reflect.get(resourceLoader, 'packageManager')
  if (!(manager instanceof sdk.DefaultPackageManager)) throw new Error('当前 Pi SDK 不支持 Host 管理的资源发现')
  const root = await realpath(agentDir)
  const project = path.join(await realpath(cwd), '.pi')
  manager.resolve = async () => {
    const files = async (folder: string, suffix: string) =>
      (
        await Promise.all([
          templateFiles(project, folder, suffix, 'project', root),
          templateFiles(root, folder, suffix, 'user', root),
        ])
      ).flat()
    return {
      extensions: [],
      skills: [],
      prompts: resourceLoaderOptions.noPromptTemplates ? [] : await files(layout.promptsDirectory, '.md'),
      themes: await files(layout.themesDirectory, '.json'),
    }
  }
  await resourceLoader.reload()
  const diagnostics: AgentSessionServices['diagnostics'] = []
  const register = (source: string, apply: () => void) => {
    try {
      apply()
    } catch (cause) {
      diagnostics.push({
        type: 'error',
        message: `Extension "${source}": ${cause instanceof Error ? cause.message : String(cause)}`,
      })
    }
  }
  const { runtime } = resourceLoader.getExtensions()
  for (const { name, config, extensionPath } of runtime.pendingProviderRegistrations.splice(0))
    register(extensionPath, () => modelRuntime.registerProvider(name, config))
  for (const { provider, extensionPath } of runtime.pendingNativeProviderRegistrations.splice(0))
    register(extensionPath, () => modelRuntime.registerNativeProvider(provider))
  for (const { definition, extensionPath } of runtime.pendingVirtualModelRegistrations.splice(0))
    register(extensionPath, () => modelRuntime.registerVirtualModel(definition))
  await modelRuntime.refresh({ allowNetwork: false })
  const modelError = modelRuntime.getError()
  if (modelError) diagnostics.push({ type: 'warning', message: `models.json: ${modelError}` })
  return { cwd, agentDir, modelRuntime, settingsManager, resourceLoader, diagnostics }
}
