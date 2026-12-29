import type { ExtensionAPI, InlineExtension } from '@earendil-works/pi-coding-agent'
import type { TaskMode } from '@pi-meme/contracts/plan'

function syncSavePlanTool(pi: ExtensionAPI, mode: TaskMode) {
  const active = pi.getActiveTools()
  const hasSavePlan = active.includes('save_plan')
  if (mode === 'plan' && !hasSavePlan) {
    if (pi.getAllTools().some((tool) => tool.name === 'save_plan')) pi.setActiveTools([...active, 'save_plan'])
  } else if (mode !== 'plan' && hasSavePlan) {
    pi.setActiveTools(active.filter((name) => name !== 'save_plan'))
  }
}

/**
 * 规划模式工作流扩展（与权限彻底解耦）：
 * 仅按当前任务模式切换 `save_plan` 工具可见性与规划引导提示词，不拦截任何工具或命令。
 */
export function createPlanModeExtension(
  mode: () => TaskMode,
  registerSync?: (sync: (nextMode: TaskMode) => void) => void,
): InlineExtension {
  return {
    name: 'pi-meme-plan-mode',
    factory: (pi) => {
      registerSync?.((nextMode) => syncSavePlanTool(pi, nextMode))
      pi.on('session_start', () => {
        syncSavePlanTool(pi, mode())
      })
      pi.on('before_agent_start', ({ systemPromptOptions }) => {
        syncSavePlanTool(pi, mode())
        if (mode() !== 'plan') {
          delete systemPromptOptions.sections.app_plan
          return
        }
        systemPromptOptions.sections.app_plan = [
          '当前处于规划模式。请围绕目标充分调研，并在完成分析后调用 save_plan 保存完整、可执行的计划文档。',
          '确认保存成功后简述计划要点，失败如实报告。保存计划本身不授权自动实施，需等待用户确认。',
        ].join('\n')
      })
      pi.on('session_shutdown', () => {
        registerSync?.(() => {})
      })
    },
  }
}
