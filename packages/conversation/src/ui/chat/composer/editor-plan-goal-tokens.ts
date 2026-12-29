import { builtinCommandIcons } from '@pi-meme/ui/assets/builtin'
import { createEditorInlineToken, createEditorTokenImageIcon } from './editor-token-style'

export type ComposerGoalTokenStatus = 'draft' | 'active' | 'paused' | 'blocked' | 'usage_limited' | 'complete'

export type ComposerGoalToken = {
  /** 'draft' 表示草稿态，其余为 Goal 的 goalId。 */
  id: string
  status: ComposerGoalTokenStatus
  /** 用于悬停 title 展示的目标摘要。 */
  objective?: string
  /** 退格删除草稿态 Token 或点击移动端草稿药丸 X 时触发。 */
  onDismissDraft?: () => void
  /** 点击非草稿态 Token/药丸或退格触发时切换/唤起 GoalPopover。 */
  onTogglePopover?: (open: boolean) => void
  /** 移动端非草稿态药丸点击右侧 X 时清除或触发确认。 */
  onClear?: () => void
  /** GoalPopover 是否展开（由会话状态控制）。 */
  open?: boolean
}

export type ComposerModeTokens = {
  plan?: boolean
  goal?: ComposerGoalToken
}

const goalStatusLabels: Record<Exclude<ComposerGoalTokenStatus, 'draft'>, string> = {
  active: '执行中',
  paused: '已暂停',
  blocked: '受阻',
  usage_limited: '用量受限',
  complete: '已完成',
}

export function goalTokenStatusLabel(status: ComposerGoalTokenStatus): string {
  return status === 'draft' ? '草稿' : goalStatusLabels[status]
}

export function formatGoalTokenLabel(status: ComposerGoalTokenStatus, base = 'goal'): string {
  return status === 'draft' ? base : `${base} · ${goalStatusLabels[status]}`
}

export function formatGoalTokenTitle(goal: Pick<ComposerGoalToken, 'status' | 'objective'>): string {
  if (goal.status === 'draft') return '目标模式草稿（退格删除可取消）'
  const summary = goal.objective?.replace(/\s+/g, ' ').trim()
  const statusText = `目标 · ${goalStatusLabels[goal.status]}`
  return summary ? `${statusText}：${summary}` : statusText
}

export function createPlanEditorToken(): HTMLSpanElement {
  const token = createEditorInlineToken({
    ariaLabel: '计划模式',
    icon: createEditorTokenImageIcon(builtinCommandIcons.plan),
    label: 'plan',
    title: '计划模式（退格删除可退出）',
    tone: 'command',
  })
  token.classList.add('mr-1')
  token.dataset.planToken = 'plan'
  return token
}

export function createGoalEditorToken(goal: ComposerGoalToken): HTMLSpanElement {
  const isDraft = goal.status === 'draft'
  const token = createEditorInlineToken({
    ariaLabel: isDraft ? '目标模式草稿' : `目标模式：${goalTokenStatusLabel(goal.status)}`,
    icon: createEditorTokenImageIcon(builtinCommandIcons.goal),
    label: formatGoalTokenLabel(goal.status, 'goal'),
    title: formatGoalTokenTitle(goal),
    tone: 'command',
  })
  token.classList.add('mr-1')
  if (!isDraft) {
    token.classList.add('cursor-pointer')
    token.setAttribute('role', 'button')
    token.setAttribute('tabindex', '-1')
    token.setAttribute('aria-expanded', String(Boolean(goal.open)))
  }
  token.dataset.goalToken = isDraft ? 'draft' : goal.id
  token.dataset.goalStatus = goal.status
  return token
}
