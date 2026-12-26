import type { ExtensionAPI, InlineExtension } from '@earendil-works/pi-coding-agent'
import {
  agentAccessRank,
  effectiveAgentAccess,
  isReservedAgentName,
  type AgentAccessMode,
} from '@pi-meme/contracts/agent-access'
import type { TaskMode } from '@pi-meme/contracts/plan'
import type { EnabledPluginRef } from '@pi-meme/contracts/plugins'
import type { HeadlessUiBridge } from '@pi-meme/plugins/pi/tui-filter'
import { loadPluginFromDirectory } from '@pi-meme/plugins/runtime/loader'
import type { CapabilitySource, CapabilityUnit, PluginDiagnostic } from '@pi-meme/plugins/sdk/capability'

export type CapabilityToolOwner = {
  ownerId: string
  source: CapabilitySource
  minAccess: AgentAccessMode
}

export type CapabilitySourceRegistry = Map<string, CapabilityToolOwner>

export type CustomMessageOwner = {
  ownerId: string
  source: CapabilitySource
}

export type CapabilityOwnershipTracker = {
  tools: CapabilitySourceRegistry
  customMessages: Map<string, CustomMessageOwner>
}

export function createCapabilityOwnershipTracker(): CapabilityOwnershipTracker {
  return {
    tools: new Map(),
    customMessages: new Map(),
  }
}

export function isCapabilityAllowed(
  accessMode: AgentAccessMode,
  taskMode: TaskMode,
  minAccess: AgentAccessMode = 'full-access',
): boolean {
  return agentAccessRank(effectiveAgentAccess(accessMode, taskMode)) >= agentAccessRank(minAccess)
}

export function capabilityExtensionName(pluginId: string): string {
  return `plugin:${pluginId}`
}

function assertValidCapabilityName(
  name: string,
  pluginId: string,
  owned: Set<string>,
  sources: CapabilitySourceRegistry,
  reservedNames?: ReadonlySet<string>,
) {
  if (
    !/^[a-zA-Z][\w-]*$/.test(name) ||
    isReservedAgentName(name) ||
    reservedNames?.has(name) ||
    owned.has(name) ||
    sources.has(name)
  ) {
    throw new Error(`插件 "${pluginId}" 的工具或命令名称无效或重复：${name}`)
  }
}

function bindUnitWithOwnership(
  unit: CapabilityUnit,
  pi: ExtensionAPI,
  tracker: CapabilityOwnershipTracker,
  ownedTools: Set<string>,
  ownedCustomTypes: Set<string>,
  reservedNames?: ReadonlySet<string>,
) {
  for (const tool of unit.tools) {
    assertValidCapabilityName(tool.name, unit.id, ownedTools, tracker.tools, reservedNames)
    ownedTools.add(tool.name)
    tracker.tools.set(tool.name, { ownerId: unit.id, source: unit.source, minAccess: 'full-access' })
  }
  for (const command of unit.commands) {
    assertValidCapabilityName(command.name, unit.id, ownedTools, tracker.tools, reservedNames)
    ownedTools.add(command.name)
    tracker.tools.set(command.name, { ownerId: unit.id, source: unit.source, minAccess: 'full-access' })
  }

  const wrappedPi = new Proxy(pi, {
    get(target, prop, receiver) {
      if (prop === 'sendMessage') {
        return (
          message: Parameters<ExtensionAPI['sendMessage']>[0],
          options?: Parameters<ExtensionAPI['sendMessage']>[1],
        ) => {
          if (message?.customType) {
            ownedCustomTypes.add(message.customType)
            tracker.customMessages.set(message.customType, { ownerId: unit.id, source: unit.source })
          }
          return target.sendMessage(message, options)
        }
      }
      const value = Reflect.get(target, prop, receiver)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })

  if (!unit.bindToPi) {
    throw new Error(`插件 "${unit.id}" 未提供 bindToPi 绑定入口`)
  }
  unit.bindToPi(wrappedPi)
}

export type CreateCapabilityExtensionOptions = {
  plugin: EnabledPluginRef
  getUiBridge?: () => HeadlessUiBridge | undefined
  tracker: CapabilityOwnershipTracker
  reservedNames?: ReadonlySet<string>
  onDiagnostic?: (pluginId: string, diag: PluginDiagnostic) => void
  onError?: (pluginId: string, error: string) => void
}

/**
 * 统一的外部能力扩展加载器：
 * 通过 @pi-meme/plugins/runtime/loader 加载 definePlugin 或原生 Pi ExtensionFactory，
 * 经 Headless TUI 过滤器与能力所有权追踪绑定到 Pi ExtensionAPI。
 */
export function createCapabilityExtension(options: CreateCapabilityExtensionOptions): InlineExtension {
  const { plugin, tracker, reservedNames } = options
  const ownedTools = new Set<string>()
  const ownedCustomTypes = new Set<string>()

  const cleanupOwnership = () => {
    for (const name of ownedTools) {
      if (tracker.tools.get(name)?.ownerId === plugin.id) {
        tracker.tools.delete(name)
      }
    }
    ownedTools.clear()
    for (const customType of ownedCustomTypes) {
      if (tracker.customMessages.get(customType)?.ownerId === plugin.id) {
        tracker.customMessages.delete(customType)
      }
    }
    ownedCustomTypes.clear()
  }

  return {
    name: capabilityExtensionName(plugin.id),
    factory: async (pi) => {
      try {
        const uiBridge = options.getUiBridge?.()
        const loaded = await loadPluginFromDirectory(plugin.rootDir, {
          strictHeadless: plugin.strictHeadless,
          uiBridge,
        })
        for (const diag of loaded.diagnostics) {
          options.onDiagnostic?.(plugin.id, diag)
        }
        if (!loaded.unit) {
          return
        }
        bindUnitWithOwnership(loaded.unit, pi, tracker, ownedTools, ownedCustomTypes, reservedNames)
        pi.on('session_shutdown', () => {
          cleanupOwnership()
        })
      } catch (cause) {
        cleanupOwnership()
        const message = cause instanceof Error ? cause.message : String(cause)
        options.onError?.(plugin.id, message)
      }
    },
  }
}
