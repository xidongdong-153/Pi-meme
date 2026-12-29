import type { ReactNode } from 'react'
import { findLeadingGoalCommandToken } from '@pi-meme/contracts/goal'
import { findLeadingPlanCommandToken } from '@pi-meme/contracts/plan'
import { builtinCommandIcons } from '@pi-meme/ui/assets/builtin'
import { findSwarmCommandTokens } from '@pi-meme/contracts/swarm'
import { FileIcon } from '@pi-meme/ui/components/file-icon'
import { cn } from '@pi-meme/ui/lib/utils'
import { composerReferences } from '../composer/completion-query'
import {
  editorResourceIcon,
  inlineTokenCommandClassName,
  inlineTokenIconClassName,
  inlineTokenLabelClassName,
  inlineTokenResourceClassName,
} from '../composer/editor-token-style'

export type GoalBubbleTokenAction = {
  open: boolean
  title?: string
  ariaLabel: string
  onToggle: (anchor: HTMLElement) => void
}

export const fileReferenceClassName = inlineTokenResourceClassName
export const fileReferenceIconClassName = inlineTokenIconClassName

export function fileReferenceDetails(path: string) {
  const directory = path.endsWith('/')
  const iconPath = path.replace(/\/$/, '')
  return {
    directory,
    iconPath,
    label: `${directory ? '已选择文件夹' : '已选择文件'}：${path}`,
  }
}

export function FileReferences({
  text,
  leadingCommand = false,
  goalTokenAction,
}: {
  text: string
  leadingCommand?: boolean
  goalTokenAction?: GoalBubbleTokenAction
}) {
  const parts: ReactNode[] = []
  const leadingPlan = leadingCommand ? findLeadingPlanCommandToken(text) : undefined
  const leadingGoal = leadingCommand && !leadingPlan ? findLeadingGoalCommandToken(text) : undefined
  const items = [
    ...(leadingPlan ? [{ kind: 'plan' as const, start: leadingPlan.start, end: leadingPlan.end }] : []),
    ...(leadingGoal ? [{ kind: 'goal' as const, start: leadingGoal.start, end: leadingGoal.end }] : []),
    ...composerReferences(text).map((reference) => ({
      kind: 'reference' as const,
      start: reference.start,
      end: reference.end,
      reference,
    })),
    ...findSwarmCommandTokens(text).map((token) => ({ kind: 'swarm' as const, start: token.start, end: token.end })),
  ].sort((left, right) => left.start - right.start)

  let offset = 0
  for (const item of items) {
    if (item.start < offset) continue
    if (item.kind === 'plan') {
      parts.push(
        text.slice(offset, item.start),
        <span key={`plan-${item.start}`} aria-label="计划模式" className={inlineTokenCommandClassName}>
          <img src={builtinCommandIcons.plan} alt="" draggable={false} className={inlineTokenIconClassName} />
          <span className={inlineTokenLabelClassName}>plan</span>
        </span>,
      )
      offset = item.end
      continue
    }
    if (item.kind === 'goal') {
      parts.push(
        text.slice(offset, item.start),
        goalTokenAction ? (
          <button
            key={`goal-${item.start}`}
            type="button"
            data-goal-message-token="active"
            aria-label={goalTokenAction.ariaLabel}
            aria-expanded={goalTokenAction.open}
            title={goalTokenAction.title}
            onClick={(event) => {
              event.stopPropagation()
              goalTokenAction.onToggle(event.currentTarget)
            }}
            className={cn(
              inlineTokenCommandClassName,
              'cursor-pointer transition-colors hover:bg-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            )}
          >
            <img src={builtinCommandIcons.goal} alt="" draggable={false} className={inlineTokenIconClassName} />
            <span className={inlineTokenLabelClassName}>goal</span>
          </button>
        ) : (
          <span key={`goal-${item.start}`} aria-label="目标模式" className={inlineTokenCommandClassName}>
            <img src={builtinCommandIcons.goal} alt="" draggable={false} className={inlineTokenIconClassName} />
            <span className={inlineTokenLabelClassName}>goal</span>
          </span>
        ),
      )
      offset = item.end
      continue
    }
    if (item.kind === 'swarm') {
      parts.push(
        text.slice(offset, item.start),
        <span key={`swarm-${item.start}`} aria-label="Swarm 模式" className={inlineTokenCommandClassName}>
          <img src={builtinCommandIcons.swarm} alt="" draggable={false} className={inlineTokenIconClassName} />
          <span className={inlineTokenLabelClassName}>swarm</span>
        </span>,
      )
      offset = item.end
      continue
    }
    const { reference } = item
    if (reference.mcp) {
      const icon = editorResourceIcon('mcp', reference.mcp)
      parts.push(
        text.slice(offset, reference.start),
        <span key={reference.start} aria-label={icon.ariaLabel} className={inlineTokenResourceClassName}>
          <svg
            aria-hidden="true"
            className={inlineTokenIconClassName}
            viewBox={icon.viewBox}
            fill="none"
            stroke="currentColor"
            strokeWidth={icon.strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={icon.path} />
          </svg>
          <span className={inlineTokenLabelClassName}>{reference.mcp}</span>
        </span>,
      )
      offset = reference.end
      continue
    }
    const file = fileReferenceDetails(reference.path)
    parts.push(
      text.slice(offset, reference.start),
      <span key={reference.start} aria-label={file.label} className={fileReferenceClassName}>
        <FileIcon path={file.iconPath} directory={file.directory} className={fileReferenceIconClassName} />
        <span className={inlineTokenLabelClassName}>{reference.path}</span>
      </span>,
    )
    offset = reference.end
  }
  parts.push(text.slice(offset))
  return parts
}
