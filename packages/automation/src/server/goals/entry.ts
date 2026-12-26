import type {
  BuiltinModuleDescriptor as PluginManifest,
  BuiltinModuleContext as ServerPluginContext,
} from '@pi-meme/contracts/builtin-module'

export const manifest: PluginManifest = {
  name: '@pi-meme/goals',
  version: '0.0.0',
  piMeme: { requires: ['host.goals'] },
}
export function create(context: ServerPluginContext) {
  context.services.require('host.goals')
}
