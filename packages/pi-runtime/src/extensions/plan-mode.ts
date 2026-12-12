import type { InlineExtension } from '@earendil-works/pi-coding-agent'
import type { TaskMode } from '@pi-meme/contracts/plan'
import { isBuiltinAgentToolAllowed } from '@pi-meme/contracts/agent-access'

export function assertPlanTool(mode: TaskMode, name: string) {
  if (mode === 'plan' && !isBuiltinAgentToolAllowed(name, 'read-only')) throw new Error(`规划模式不能执行工具：${name}`)
}

/** 嵌套工具同样触发 tool_call；文件修改由只读沙箱拒绝，不判读命令字符串。 */
export function createPlanGuard(mode: () => TaskMode): InlineExtension {
  return {
    name: 'pi-meme-plan-guard',
    factory: (pi) => {
      pi.on('session_start', () => {
        pi.setActiveTools(
          pi
            .getActiveTools()
            .filter((name) =>
              mode() === 'plan' ? isBuiltinAgentToolAllowed(name, 'read-only') : name !== 'save_plan',
            ),
        )
      })
      pi.on('tool_call', (event, context) => {
        assertPlanTool(mode(), event.toolName)
        if (mode() !== 'plan') return
        if (context.signal?.aborted) throw new Error('调研操作已取消')
        if (event.toolName === 'manage_service' && event.input.action !== 'list' && event.input.action !== 'logs')
          throw new Error('规划模式不允许启动或停止服务')
      })
      pi.on('user_bash', () => {
        assertPlanTool(mode(), 'bash')
      })
      pi.on('before_agent_start', ({ systemPromptOptions }) => {
        if (mode() !== 'plan') return
        systemPromptOptions.sections.app_plan = [
          '当前为规划模式。只读调研，命令仅可写入会话临时目录。禁止实施、安装、提交、发布或通过网络向外写入。嵌套调用和成员遵守同样限制。',
          '协调者在处理成员结果和未决限制后用 save_plan 保存完整计划。确认保存成功后简述结果，失败如实报告。保存不授权实施。',
        ].join('\n')
      })
    },
  }
}
