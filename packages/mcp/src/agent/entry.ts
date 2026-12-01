import type { InlineExtension } from '@earendil-works/pi-coding-agent'
import type { DesktopSettings } from '@pi-meme/contracts/settings'
import type { PiRuntimePaths } from '@pi-meme/pi-runtime/runtime-paths'
import type { SecureCredentialStorage } from '@pi-meme/contracts/secure-storage'
import type { AcquireMcpRefreshLock, ManualMcpBridge, ManualMcpRuntime, McpReference } from '@pi-meme/contracts/mcp'
import type { AgentAccessMode } from '@pi-meme/contracts/agent-access'
import type { TaskMode } from '@pi-meme/contracts/plan'
import { createDesktopMcpExtension, desktopMcpConnectionOptions } from '../server/runtime-config'
import { createManualMcpExtension } from './manual-runtime'

export function create(context: {
  sdk: typeof import('@earendil-works/pi-coding-agent')
  paths: PiRuntimePaths
  credentials: SecureCredentialStorage
  settings: DesktopSettings
  minimalMode: boolean
  accessMode: () => AgentAccessMode
  taskMode: () => TaskMode
  acquireMcpRefreshLock: AcquireMcpRefreshLock
  registerMcpReferences: (validate: (refs: McpReference[]) => void) => void
  requestManualMcp: ManualMcpBridge
  registerManualMcp: (runtime: ManualMcpRuntime) => void
}): InlineExtension[] {
  if (context.minimalMode)
    return [
      createManualMcpExtension(
        context,
        desktopMcpConnectionOptions(context.paths, context.credentials, context.acquireMcpRefreshLock),
      ),
    ]
  return [
    createDesktopMcpExtension(
      context.sdk,
      context.paths,
      context.credentials,
      context.settings.mcpEnabled === false,
      context.registerMcpReferences,
      context.acquireMcpRefreshLock,
    ),
    { name: 'pi-meme-tool-search', factory: context.sdk.createToolSearchExtension() },
  ]
}
