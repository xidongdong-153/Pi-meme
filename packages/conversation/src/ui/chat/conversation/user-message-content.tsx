import { memo, useContext, useId, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { ChevronDown } from 'lucide-react'
import {
  fileReferenceBasename,
  fileReferenceLocationLabel,
  formatFileReferenceFullLabel,
  type FileCodeReference,
} from '@pi-meme/contracts/file-references'
import type { PiPluginMention } from '@pi-meme/contracts/pi'
import { findLeadingGoalCommandToken } from '@pi-meme/contracts/goal'
import { findLeadingPlanCommandToken } from '@pi-meme/contracts/plan'
import { findSwarmCommandTokens } from '@pi-meme/contracts/swarm'
import { skillMarker, skillMessageParts } from '@pi-meme/contracts/skills'
import { FileIcon } from '@pi-meme/ui/components/file-icon'
import { cn } from '@pi-meme/ui/lib/utils'
import { composerReferences } from '../composer/completion-query'
import {
  editorResourceIcon,
  inlineTokenIconClassName,
  inlineTokenLabelClassName,
  inlineTokenResourceClassName,
} from '../composer/editor-token-style'
import { FileReferences, type GoalBubbleTokenAction } from '../content/file-reference'
import { MarkdownLinkContext } from '../content/markdown-link'

export type UserMessagePluginInfo = {
  id: string
  name?: string
  iconUrl?: string
}

type UserMessagePart =
  | { type: 'text'; text: string }
  | { type: 'skill'; name: string }
  | { type: 'plugin'; mention: PiPluginMention }
  | { type: 'file-ref'; reference: FileCodeReference }

function FileReferencePill({ reference }: { reference: FileCodeReference }) {
  const { openFile, openFileReference } = useContext(MarkdownLinkContext)
  const fullLabel = formatFileReferenceFullLabel(reference)
  const location = fileReferenceLocationLabel(reference)
  const isHeadingLocation = reference.startLine === undefined && Boolean(reference.headingId)
  const canOpen = Boolean(openFileReference || openFile)
  const handleClick = (event: ReactMouseEvent) => {
    const targetGroup = event.altKey ? 'other' : undefined
    if (openFileReference) {
      void openFileReference(reference, targetGroup ? { targetGroup } : undefined)
      return
    }
    if (!openFile) return
    const session =
      'sessionId' in reference.root ? { hostId: reference.root.hostId, sessionId: reference.root.sessionId } : undefined
    void openFile(reference.path, {
      line: reference.startLine !== undefined ? String(reference.startLine) : undefined,
      session,
      ...(targetGroup ? { targetGroup } : {}),
    })
  }
  return (
    <button
      type="button"
      disabled={!canOpen}
      onClick={handleClick}
      aria-label={`打开代码引用：${fullLabel}`}
      title={fullLabel}
      className={cn(
        'composer-file-ref-pill disabled:cursor-default',
        !canOpen && 'hover:bg-[color-mix(in_srgb,var(--chat-token-resource)_11%,transparent)]',
      )}
    >
      <FileIcon path={reference.path} className="size-[1em] shrink-0" />
      <span className="composer-file-ref-text">
        <span className="composer-file-ref-name">{fileReferenceBasename(reference.path)}</span>
        {location && (
          <span className={cn('composer-file-ref-loc', isHeadingLocation && 'composer-file-ref-loc-heading')}>
            {location}
          </span>
        )}
      </span>
    </button>
  )
}

function SkillToken({ name }: { name: string }) {
  const icon = editorResourceIcon('skill', name)
  return (
    <span aria-label={icon.ariaLabel} title={name} className={inlineTokenResourceClassName}>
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
      <span className={inlineTokenLabelClassName}>{name}</span>
    </span>
  )
}

function PluginToken({ mention, resolved }: { mention: PiPluginMention; resolved?: UserMessagePluginInfo }) {
  const name = resolved?.name || mention.name || mention.id
  const icon = editorResourceIcon('plugin', name)
  return (
    <span aria-label={icon.ariaLabel} title={name} className={inlineTokenResourceClassName}>
      {resolved?.iconUrl ? (
        <img src={resolved.iconUrl} alt="" draggable={false} className={inlineTokenIconClassName} />
      ) : (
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
      )}
      <span className={inlineTokenLabelClassName}>{name}</span>
    </span>
  )
}

function alignOffsetOutsideAtomicTokens(text: string, localOffset: number, leadingCommand = false): number {
  const leadingPlan = leadingCommand ? findLeadingPlanCommandToken(text) : undefined
  const leadingGoal = leadingCommand && !leadingPlan ? findLeadingGoalCommandToken(text) : undefined
  const ranges = [
    ...(leadingPlan ? [{ start: leadingPlan.start, end: leadingPlan.end }] : []),
    ...(leadingGoal ? [{ start: leadingGoal.start, end: leadingGoal.end }] : []),
    ...composerReferences(text).map((reference) => ({ start: reference.start, end: reference.end })),
    ...findSwarmCommandTokens(text).map((token) => ({ start: token.start, end: token.end })),
  ]
  for (const range of ranges) {
    if (localOffset > range.start && localOffset < range.end) {
      return localOffset - range.start <= range.end - localOffset ? range.start : range.end
    }
  }
  return localOffset
}

type OffsetInlineItem =
  | { kind: 'plugin'; mention: PiPluginMention; offset: number; index: number }
  | { kind: 'file-ref'; reference: FileCodeReference; offset: number; index: number }

function userMessageParts(
  text: string,
  pendingSkills?: string[],
  pluginMentions?: readonly PiPluginMention[],
  fileReferences?: readonly FileCodeReference[],
): UserMessagePart[] {
  const base: UserMessagePart[] = !pendingSkills
    ? skillMessageParts(text).map((part) =>
        part.type === 'text' ? { type: 'text', text: part.text } : { type: 'skill', name: part.name },
      )
    : text.split(skillMarker).flatMap((segment, index) => {
        const parts: UserMessagePart[] = skillMessageParts(segment).map((part) =>
          part.type === 'text' ? { type: 'text', text: part.text } : { type: 'skill', name: part.name },
        )
        const name = pendingSkills[index - 1]
        return name ? [{ type: 'skill' as const, name }, ...parts] : parts
      })

  const ordered: OffsetInlineItem[] = [
    ...(pluginMentions ?? []).map((mention, index) => ({
      kind: 'plugin' as const,
      mention,
      offset: mention.offset ?? 0,
      index,
    })),
    ...(fileReferences ?? []).map((reference, index) => ({
      kind: 'file-ref' as const,
      reference,
      offset: reference.offset ?? text.length,
      index: (pluginMentions?.length ?? 0) + index,
    })),
  ].sort((left, right) => left.offset - right.offset || left.index - right.index)

  if (!ordered.length) return base

  const result: UserMessagePart[] = []
  let cursor = 0
  let nextItem = 0

  const toPart = (item: OffsetInlineItem): UserMessagePart =>
    item.kind === 'plugin' ? { type: 'plugin', mention: item.mention } : { type: 'file-ref', reference: item.reference }

  const emitAtOrBefore = (limit: number) => {
    while (nextItem < ordered.length && ordered[nextItem]!.offset <= limit) {
      result.push(toPart(ordered[nextItem++]!))
    }
  }

  for (const part of base) {
    emitAtOrBefore(cursor)
    if (part.type === 'skill') {
      result.push(part)
      cursor += 1
      continue
    }
    if (part.type !== 'text') {
      result.push(part)
      continue
    }
    const end = cursor + part.text.length
    const isLeading = cursor === 0
    const segmentItems: Array<{ item: OffsetInlineItem; localOffset: number; index: number }> = []
    while (nextItem < ordered.length && ordered[nextItem]!.offset < end) {
      const item = ordered[nextItem++]!
      const rawLocal = Math.max(0, item.offset - cursor)
      const alignedLocal = alignOffsetOutsideAtomicTokens(part.text, rawLocal, isLeading)
      segmentItems.push({ item, localOffset: alignedLocal, index: item.index })
    }
    segmentItems.sort((left, right) => left.localOffset - right.localOffset || left.index - right.index)
    let localStart = 0
    for (const entry of segmentItems) {
      const splitAt = Math.max(localStart, entry.localOffset)
      if (splitAt > localStart) result.push({ type: 'text', text: part.text.slice(localStart, splitAt) })
      result.push(toPart(entry.item))
      localStart = splitAt
    }
    if (localStart < part.text.length) result.push({ type: 'text', text: part.text.slice(localStart) })
    cursor = end
  }

  while (nextItem < ordered.length) {
    result.push(toPart(ordered[nextItem++]!))
  }

  return result
}

export const UserMessageContent = memo(
  ({
    text,
    pendingSkills,
    pluginMentions,
    fileReferences,
    plugins,
    goalTokenAction,
  }: {
    text: string
    pendingSkills?: string[]
    pluginMentions?: readonly PiPluginMention[]
    fileReferences?: readonly FileCodeReference[]
    plugins?: readonly UserMessagePluginInfo[]
    goalTokenAction?: GoalBubbleTokenAction
  }) => {
    const contentId = useId()
    const content = useRef<HTMLDivElement>(null)
    const [expanded, setExpanded] = useState(false)
    const [overflowing, setOverflowing] = useState(false)

    useLayoutEffect(() => {
      const element = content.current
      if (!element) return
      const measure = () => {
        const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight)
        setOverflowing(element.scrollHeight > lineHeight * 12 + 1)
      }
      measure()
      const observer = new ResizeObserver(measure)
      observer.observe(element)
      return () => observer.disconnect()
    }, [text, pluginMentions, fileReferences])

    return (
      <div className="min-w-0 max-w-full [overflow-wrap:anywhere]">
        <div id={contentId} ref={content} className={cn('pi-content', !expanded && 'max-h-[12lh] overflow-hidden')}>
          {userMessageParts(text, pendingSkills, pluginMentions, fileReferences).map((part, index) =>
            part.type === 'text' ? (
              <FileReferences
                key={index}
                text={part.text}
                leadingCommand={index === 0}
                goalTokenAction={index === 0 ? goalTokenAction : undefined}
              />
            ) : part.type === 'skill' ? (
              <SkillToken key={index} name={part.name} />
            ) : part.type === 'file-ref' ? (
              <FileReferencePill key={part.reference.id} reference={part.reference} />
            ) : (
              <PluginToken
                key={index}
                mention={part.mention}
                resolved={plugins?.find((entry) => entry.id === part.mention.id)}
              />
            ),
          )}
        </div>
        {overflowing && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={contentId}
            onClick={() => setExpanded(!expanded)}
            className="mt-2 inline-flex cursor-pointer items-center gap-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          >
            {expanded ? '收起' : '显示更多'}
            <ChevronDown
              className={cn(
                'size-3.5 transition-[rotate] duration-200 ease-out motion-reduce:transition-none',
                expanded && 'rotate-180',
              )}
            />
          </button>
        )}
      </div>
    )
  },
)
