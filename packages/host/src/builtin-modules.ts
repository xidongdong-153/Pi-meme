import * as memory from '@pi-meme/automation/server/memory/entry'
import * as visualize from '@pi-meme/visualize/server/entry'
import * as contextWindow from '@pi-meme/config/server/context-window/entry'
import * as browser from '@pi-meme/browser/server/entry'
import * as schedules from '@pi-meme/automation/server/schedules/entry'
import * as goals from '@pi-meme/automation/server/goals/entry'
import path from 'node:path'
import { mkdir } from 'node:fs/promises'
import * as chat from '@pi-meme/conversation/server/chat/entry'
import * as workspace from '@pi-meme/conversation/server/workspace/entry'
import * as git from '@pi-meme/workbench-tools/server/git/entry'
import * as imageGeneration from '@pi-meme/agent-capabilities/server/image-generation/entry'
import * as models from '@pi-meme/config/server/models/entry'
import * as settings from '@pi-meme/config/server/settings/entry'
import * as interaction from '@pi-meme/conversation/server/interaction/entry'
import * as mcp from '@pi-meme/agent-capabilities/server/mcp/entry'
import * as history from '@pi-meme/conversation/server/history/entry'
import * as usage from '@pi-meme/config/server/usage/entry'
import * as resources from '@pi-meme/agent-capabilities/server/resources/entry'
import * as sandboxMacos from '@pi-meme/pi-runtime/sandbox/macos-server'
import * as sandboxLinux from '@pi-meme/pi-runtime/sandbox/linux-server'
import * as sandboxWindows from '@pi-meme/pi-runtime/sandbox/windows-server'
import { sandboxPluginId } from './sandbox-platform'
import * as permissions from '@pi-meme/agent-capabilities/server/permissions/entry'
import * as codemode from '@pi-meme/agent-capabilities/server/codemode/entry'
import * as subagents from '@pi-meme/automation/server/subagents/entry'
import type {
  BuiltinHandlers as PluginHandlers,
  BuiltinModule as ServerPluginModule,
} from '@pi-meme/contracts/builtin-module'
import { DisposableScope } from '@pi-meme/contracts/disposable-scope'
import { storageLayoutRelativePaths } from '@pi-meme/contracts/storage-paths'
import type { MemoryServiceOptions } from '@pi-meme/contracts/memory'

const modules = [
  memory,
  contextWindow,
  visualize,
  browser,
  schedules,
  goals,
  chat,
  workspace,
  git,
  models,
  imageGeneration,
  settings,
  interaction,
  mcp,
  history,
  usage,
  resources,
  sandboxPluginId() === '@pi-meme/sandbox-windows'
    ? sandboxWindows
    : sandboxPluginId() === '@pi-meme/sandbox-linux'
      ? sandboxLinux
      : sandboxMacos,
  permissions,
  codemode,
  subagents,
]

export async function createBuiltinModules(
  dataRoot: string,
  contexts: Record<string, object> & { 'host.memory': Omit<MemoryServiceOptions, 'directory'> },
  hostApi?: () => import('@pi-meme/contracts/app-host').HostApi,
) {
  const services = { ...contexts }
  const handlers: PluginHandlers = {}
  const scope = new DisposableScope()
  try {
    for (const module of modules) {
      const { manifest } = module
      const dataDirectory = path.join(
        dataRoot,
        storageLayoutRelativePaths.modulesDirectory,
        encodeURIComponent(manifest.name),
      )
      await mkdir(dataDirectory, { recursive: true })
      const instance = await (module as ServerPluginModule).create({
        get host() {
          if (!hostApi) throw new Error('服务 API 尚未初始化')
          return hostApi()
        },
        pluginId: manifest.name,
        dataDirectory,
        services: {
          require: <T>(name: string) => {
            if (!manifest.piMeme.requires?.includes(name) || !Object.hasOwn(services, name))
              throw new Error(`内置模块所需服务不可用：${manifest.name} / ${name}`)
            return services[name] as T
          },
        },
        registerHandlers: (values) => {
          for (const [name, handler] of Object.entries(values)) {
            if (typeof handler !== 'function' || Object.hasOwn(handlers, name))
              throw new Error(`内置操作无效或重复：${name}`)
            handlers[name] = handler
          }
          return scope.own(() => {
            for (const name of Object.keys(values)) delete handlers[name]
          })
        },
        provide: (name, service) => {
          if (
            !manifest.piMeme.provides?.includes(name) ||
            Object.hasOwn(services, name) ||
            !service ||
            (typeof service !== 'object' && typeof service !== 'function')
          )
            throw new Error(`内置服务无效或重复：${name}`)
          services[name] = service as object
          return scope.own(() => {
            delete services[name]
          })
        },
        onDispose: (effect) => {
          scope.own(effect)
        },
      })
      if (instance?.dispose) scope.own(instance.dispose)
      for (const name of manifest.piMeme.provides ?? []) {
        if (!Object.hasOwn(services, name)) throw new Error(`内置模块未提供声明的服务：${name}`)
      }
    }
    return {
      services,
      handlers,
      diagnostics: () =>
        modules.map(({ manifest }) => ({ id: manifest.name, version: manifest.version, status: 'active' as const })),
      dispose: () => scope.dispose(),
    }
  } catch (cause) {
    await scope.dispose().catch(() => {})
    throw cause
  }
}
