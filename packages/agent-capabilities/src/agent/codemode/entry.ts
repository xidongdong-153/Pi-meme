import { isBuiltinAgentToolAllowed, type PermissionPreset } from '@pi-meme/contracts/permissions'
import { createRuntimeCodemode } from '@pi-meme/pi-runtime/extensions/codemode'

export function create(context: {
  sdk: typeof import('@earendil-works/pi-coding-agent')
  taskMode: () => import('@pi-meme/contracts/plan').TaskMode
  accessMode: () => PermissionPreset
}) {
  return [
    {
      name: 'pi-meme-codemode',
      factory: async (pi: import('@earendil-works/pi-coding-agent').ExtensionAPI) => {
        await createRuntimeCodemode(context.sdk, isBuiltinAgentToolAllowed('image_gen', context.accessMode()))(pi)
        pi.on('session_start', () => {
          pi.setActiveTools([...new Set([...pi.getActiveTools(), 'codemode'])])
        })
      },
    },
  ]
}
