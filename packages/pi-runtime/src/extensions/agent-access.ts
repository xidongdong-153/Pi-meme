import type { BashOperations, ExtensionAPI, InlineExtension } from '@earendil-works/pi-coding-agent'
import { isBuiltinAgentToolAllowed, type AgentAccessMode } from '@pi-meme/contracts/agent-access'
import type { AccessSandboxOperations as AccessSandbox } from '../sdk/access-sandbox'
import type { PiSdk } from '../sdk/load'
import { createTurnChangesExtension } from './turn-changes'
import { shellCommand } from '../sdk/command-shell'

/**
 * 受限权限会话的扩展工厂：替换 bash/写入/编辑工具，让所有落盘操作经过沙箱，
 * 并在会话内限制可用工具。沙箱在创建会话前已经过原生命令启动校验。
 *
 * 参数由 `SdkSession` 按会话传入，不使用环境变量（同进程多会话时环境变量是进程级）。
 */
export function createAgentAccessExtension(options: {
  sdk: PiSdk
  sandbox: AccessSandbox
  cwd: string
  mode: AgentAccessMode
  recordTurnChange?: (change: import('../turn-change-store').FileChangeRecord) => Promise<string>
  onTurnSaved?: (entryId: string, revision: string) => void
}): InlineExtension {
  const { sdk, sandbox, cwd, mode } = options
  return {
    name: 'pi-desktop-access',
    factory: (pi: ExtensionAPI) => {
      const bashOperations: BashOperations = {
        exec: async (command, directory, runOptions) => {
          const shell = await shellCommand(command)
          return sandbox.run(shell.executable, shell.args, { ...runOptions, cwd: directory })
        },
      }
      pi.registerTool(
        process.platform === 'win32'
          ? sdk.createPowerShellToolDefinition(cwd, { operations: bashOperations })
          : sdk.createBashToolDefinition(cwd, { operations: bashOperations }),
      )
      createTurnChangesExtension(sdk, cwd, sandbox, options.onTurnSaved, options.recordTurnChange).factory(pi)
      const isAllowed = (name: string) =>
        (process.platform !== 'win32' || name !== 'bash') && isBuiltinAgentToolAllowed(name, mode)
      pi.on('session_start', () => {
        pi.setActiveTools(pi.getActiveTools().filter(isAllowed))
      })
      pi.on('before_agent_start', ({ systemPromptOptions }) => {
        const access =
          mode === 'read-only'
            ? 'read-only, no project writes'
            : 'write only in the workspace and session temp directory'
        systemPromptOptions.sections.app_access =
          process.platform === 'win32'
            ? `Windows sandbox: ${access}. Read access is limited to the project, system and runtime directories. Network access depends on sandbox policy.`
            : `Host sandbox: ${access}. This file policy does not restrict network access.`
      })
      pi.on('tool_call', (event) => {
        if (!isAllowed(event.toolName)) throw new Error(`受限权限不允许执行工具：${event.toolName}`)
        if (
          mode === 'read-only' &&
          event.toolName === 'manage_service' &&
          event.input.action !== 'list' &&
          event.input.action !== 'logs'
        )
          throw new Error('本地只读权限不允许启动或停止服务')
      })
      pi.on('user_bash', () => ({ operations: bashOperations }))
      pi.on('session_shutdown', () => sandbox.stopAll())
    },
  }
}
