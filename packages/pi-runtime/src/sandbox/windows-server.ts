import type {
  BuiltinModuleDescriptor as PluginManifest,
  BuiltinModuleContext as ServerPluginContext,
} from '@pi-meme/contracts/builtin-module'
import { registerAccessSandbox } from '../sdk/access-sandbox-service'

export const manifest: PluginManifest = {
  name: '@pi-meme/sandbox-windows',
  version: '0.1.0',
  piMeme: { provides: ['agent.sandbox'] },
}
export async function create(context: ServerPluginContext) {
  await registerAccessSandbox(context)
}
