import type {
  BuiltinModuleDescriptor as PluginManifest,
  BuiltinModuleContext as ServerPluginContext,
} from '@pi-meme/contracts/builtin-module'
import { createExtensionHandlers, type ExtensionHandlerContext } from './handlers'

export const manifest: PluginManifest = {
  name: '@pi-meme/interaction',
  version: '0.0.0',
  piMeme: { requires: ['host.interaction'] },
}

export function create(context: ServerPluginContext) {
  context.registerHandlers(
    createExtensionHandlers(context.services.require<ExtensionHandlerContext>('host.interaction')),
  )
}
