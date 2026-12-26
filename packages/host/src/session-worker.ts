import { createSystemTools } from '@pi-meme/workbench-tools/agent/system-tools'
import { createBrowserRunTool } from '@pi-meme/browser/agent/browser-run'
import { create as createContextWindow } from '@pi-meme/config/agent/context-window/entry'
import { create as createMemory } from '@pi-meme/automation/agent/memory/entry'
import { create as createVisualize } from '@pi-meme/visualize/agent/entry'
import { create as createGoals } from '@pi-meme/automation/agent/goals/entry'
import { create as createActivities } from '@pi-meme/automation/agent/activities/entry'
import { runSessionWorker } from '@pi-meme/pi-runtime/worker/session-worker'
import { create as createPermissions } from '@pi-meme/agent-capabilities/agent/permissions/entry'
import { create as createSandboxMacos } from '@pi-meme/pi-runtime/sandbox/macos-agent'
import { create as createSandboxLinux } from '@pi-meme/pi-runtime/sandbox/linux-agent'
import { create as createSandboxWindows } from '@pi-meme/pi-runtime/sandbox/windows-agent'
import { sandboxPluginId } from './sandbox-platform'
import { create as createResources } from '@pi-meme/agent-capabilities/agent/resources/entry'
import { create as createInteraction } from '@pi-meme/conversation/agent/interaction/entry'
import { create as createCodemode } from '@pi-meme/agent-capabilities/agent/codemode/entry'
import { create as createImageGeneration } from '@pi-meme/agent-capabilities/agent/image-generation/entry'
import { create as createMcp } from '@pi-meme/agent-capabilities/agent/mcp/entry'
import { create as createSwarm } from '@pi-meme/automation/agent/subagents/entry'

runSessionWorker({
  '@pi-meme/workbench-tools': (context) => [
    createSystemTools(context.requestSystem, context.taskMode, context.accessMode),
  ],
  '@pi-meme/browser-run': (context) => [
    createBrowserRunTool({
      request: context.requestSystem,
      capability: context.browserCapability,
      taskMode: context.taskMode,
      accessMode: context.accessMode,
    }),
  ],
  '@pi-meme/context-window': createContextWindow,
  '@pi-meme/memory': createMemory,
  '@pi-meme/visualize': createVisualize,
  '@pi-meme/goals': createGoals,
  '@pi-meme/activities': createActivities,
  '@pi-meme/permissions': createPermissions,
  [sandboxPluginId()]:
    sandboxPluginId() === '@pi-meme/sandbox-windows'
      ? createSandboxWindows
      : sandboxPluginId() === '@pi-meme/sandbox-linux'
        ? createSandboxLinux
        : createSandboxMacos,
  '@pi-meme/resources': createResources,
  '@pi-meme/interaction': createInteraction,
  '@pi-meme/codemode': createCodemode,
  '@pi-meme/mcp': createMcp,
  '@pi-meme/image-generation': createImageGeneration,
  '@pi-meme/subagents': createSwarm,
})
