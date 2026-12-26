import { effectiveAgentAccess, isBuiltinAgentToolAllowed, type AgentAccessMode } from '@pi-meme/contracts/agent-access'
import { createRuntimeCodemode } from '@pi-meme/pi-runtime/extensions/codemode'

export function create(context: {
  sdk: typeof import('@earendil-works/pi-coding-agent')
  taskMode: () => import('@pi-meme/contracts/plan').TaskMode
  accessMode: () => AgentAccessMode
}) {
  return [
    {
      name: 'pi-meme-codemode',
      factory: async (pi: import('@earendil-works/pi-coding-agent').ExtensionAPI) => {
        const access = effectiveAgentAccess(context.accessMode(), context.taskMode())
        await createRuntimeCodemode(context.sdk, isBuiltinAgentToolAllowed('image_gen', access))(pi)
        pi.on('session_start', () => {
          pi.setActiveTools([...new Set([...pi.getActiveTools(), 'codemode'])])
        })
      },
    },
  ]
}
