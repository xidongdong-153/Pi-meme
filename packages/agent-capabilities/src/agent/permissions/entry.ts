import { createPermissionGuardExtension } from '@pi-meme/pi-runtime/extensions/permission-guard'

export function create(context: { registerAccessExtension: (factory: typeof createPermissionGuardExtension) => void }) {
  context.registerAccessExtension(createPermissionGuardExtension)
  return []
}
