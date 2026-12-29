import type {
  BuiltinModuleDescriptor as PluginManifest,
  BuiltinModuleContext as ServerPluginContext,
} from '@pi-meme/contracts/builtin-module'
import type { PiRuntime } from '@pi-meme/pi-runtime/runtime'
import {
  isPermissionPreset,
  isPermissionRevision,
  permissionPresets,
  type NetworkAccessRule,
  type PermissionPreset,
  type PermissionRule,
  type SandboxCapability,
} from '@pi-meme/contracts/permissions'
import { text } from '@pi-meme/contracts/ipc'
import type { PermissionRulesStore, ProjectPermissionOverridesStore } from './store'

export const manifest: PluginManifest = {
  name: '@pi-meme/permissions',
  version: '0.1.0',
  piMeme: { requires: ['host.chat', 'agent.sandbox'], provides: ['agent.permissions'] },
}

export function create(context: ServerPluginContext) {
  const { pi, permissionRulesStore, projectPermissionOverridesStore, onProjectOverrideChanged } =
    context.services.require<{
      pi: PiRuntime
      permissionRulesStore?: PermissionRulesStore
      projectPermissionOverridesStore?: ProjectPermissionOverridesStore
      onProjectOverrideChanged?: (cwd: string, preset: PermissionPreset | undefined) => Promise<void> | void
    }>('host.chat')
  const sandbox = context.services.require<{ available: () => boolean; capability: () => SandboxCapability }>(
    'agent.sandbox',
  )
  const requireRulesStore = () => {
    if (!permissionRulesStore) throw new Error('全局权限规则存储未初始化')
    return permissionRulesStore
  }
  const requireProjectOverridesStore = () => {
    if (!projectPermissionOverridesStore) throw new Error('项目权限覆写存储未初始化')
    return projectPermissionOverridesStore
  }
  context.provide('agent.permissions', {
    modes: permissionPresets,
    restrictedSupported: () => sandbox.available(),
    rulesStore: permissionRulesStore,
    projectOverridesStore: projectPermissionOverridesStore,
  })
  context.registerHandlers({
    'pi:access-mode': (sessionKey, mode, expectedRevision) => {
      text(sessionKey)
      if (!isPermissionPreset(mode)) throw new Error('Agent 权限无效')
      if (expectedRevision !== undefined && !isPermissionRevision(expectedRevision)) throw new Error('会话权限修订无效')
      if (mode !== 'turbo' && !sandbox.available())
        throw new Error(sandbox.capability().reason ?? '受限权限沙箱不可用；不能启动该会话')
      return pi.setAccessMode(sessionKey, mode, expectedRevision)
    },
    'pi:reset-session-permission-preset': (sessionKey) => {
      text(sessionKey)
      return pi.resetSessionPermissionPreset(sessionKey)
    },
    'pi:clear-session-permission-rules': (sessionKey) => {
      text(sessionKey)
      return pi.clearSessionPermissionRules(sessionKey)
    },
    'permissions:rules': () => requireRulesStore().read(),
    'permissions:add-rule': (rule, options) => {
      const opts = (options && typeof options === 'object' ? options : undefined) as
        { expectedRevision?: number; idempotencyKey?: string } | undefined
      return requireRulesStore().addRule(rule as PermissionRule, opts)
    },
    'permissions:remove-rule': (id, options) => {
      text(id)
      const opts = (options && typeof options === 'object' ? options : undefined) as
        { expectedRevision?: number; idempotencyKey?: string } | undefined
      return requireRulesStore().removeRule(id, opts)
    },
    'permissions:add-network-rule': (rule, options) => {
      const opts = (options && typeof options === 'object' ? options : undefined) as
        { expectedRevision?: number; idempotencyKey?: string } | undefined
      return requireRulesStore().addNetworkRule(rule as NetworkAccessRule, opts)
    },
    'permissions:remove-network-rule': (id, options) => {
      text(id)
      const opts = (options && typeof options === 'object' ? options : undefined) as
        { expectedRevision?: number; idempotencyKey?: string } | undefined
      return requireRulesStore().removeNetworkRule(id, opts)
    },
    'permissions:project-overrides': () => requireProjectOverridesStore().list(),
    'permissions:set-project-override': async (cwd, preset, options) => {
      text(cwd)
      if (preset !== 'inherit' && !isPermissionPreset(preset)) throw new Error('项目权限档位无效')
      const opts = (options && typeof options === 'object' ? options : undefined) as
        { expectedRevision?: string; idempotencyKey?: string } | undefined
      const records = await requireProjectOverridesStore().set(cwd, preset, opts)
      await onProjectOverrideChanged?.(cwd, preset === 'inherit' ? undefined : preset)
      return records
    },
    'permissions:sandbox-capability': () => sandbox.capability(),
  })
}
