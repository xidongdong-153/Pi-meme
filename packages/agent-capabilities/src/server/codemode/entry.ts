import type {
  BuiltinModuleDescriptor as PluginManifest,
  BuiltinModuleContext as ServerPluginContext,
} from '@pi-meme/contracts/builtin-module'

export const manifest: PluginManifest = {
  name: '@pi-meme/codemode',
  version: '0.1.0',
  piMeme: {},
}
export function create(_context: ServerPluginContext) {}
