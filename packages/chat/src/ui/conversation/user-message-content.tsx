import { memo, useId, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { PiPluginMention } from '@pi-meme/contracts/pi'
import { findSwarmCommandTokens } from '@pi-meme/contracts/swarm'
import { skillMarker, skillMessageParts } from '@pi-meme/contracts/skills'
import { cn } from '@pi-meme/ui/lib/utils'
import { composerReferences } from '../composer/completion-query'
import {
  editorResourceIcon,
  inlineTokenIconClassName,
  inlineTokenLabelClassName,
  inlineTokenResourceClassName,
} from '../composer/editor-token-style'
import { FileReferences } from '../content/file-reference'

export type UserMessagePluginInfo = {
  id: string
  name?: string
  iconUrl?: string
}

type UserMessagePart =
  { type: 'text'; text: string } | { type: 'skill'; name: string } | { type: 'plugin'; mention: PiPluginMention }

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

function alignOffsetOutsideAtomicTokens(text: string, localOffset: number): number {
  const ranges = [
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

function userMessageParts(
  text: string,
  pendingSkills?: string[],
  pluginMentions?: readonly PiPluginMention[],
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

  if (!pluginMentions?.length) return base

  const ordered = pluginMentions
    .map((mention, index) => ({ mention, offset: mention.offset ?? 0, index }))
    .sort((left, right) => left.offset - right.offset || left.index - right.index)

  const result: UserMessagePart[] = []
  let cursor = 0
  let nextMention = 0

  const emitAtOrBefore = (limit: number) => {
    while (nextMention < ordered.length && ordered[nextMention]!.offset <= limit) {
      result.push({ type: 'plugin', mention: ordered[nextMention++]!.mention })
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
    const segmentMentions: Array<{ mention: PiPluginMention; localOffset: number; index: number }> = []
    while (nextMention < ordered.length && ordered[nextMention]!.offset < end) {
      const item = ordered[nextMention++]!
      const rawLocal = Math.max(0, item.offset - cursor)
      const alignedLocal = alignOffsetOutsideAtomicTokens(part.text, rawLocal)
      segmentMentions.push({ mention: item.mention, localOffset: alignedLocal, index: item.index })
    }
    segmentMentions.sort((left, right) => left.localOffset - right.localOffset || left.index - right.index)
    let localStart = 0
    for (const item of segmentMentions) {
      const splitAt = Math.max(localStart, item.localOffset)
      if (splitAt > localStart) result.push({ type: 'text', text: part.text.slice(localStart, splitAt) })
      result.push({ type: 'plugin', mention: item.mention })
      localStart = splitAt
    }
    if (localStart < part.text.length) result.push({ type: 'text', text: part.text.slice(localStart) })
    cursor = end
  }

  while (nextMention < ordered.length) {
    result.push({ type: 'plugin', mention: ordered[nextMention++]!.mention })
  }

  return result
}

export const UserMessageContent = memo(
  ({
    text,
    pendingSkills,
    pluginMentions,
    plugins,
  }: {
    text: string
    pendingSkills?: string[]
    pluginMentions?: readonly PiPluginMention[]
    plugins?: readonly UserMessagePluginInfo[]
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
    }, [text, pluginMentions])

    return (
      <div className="min-w-0 max-w-full [overflow-wrap:anywhere]">
        <div id={contentId} ref={content} className={cn('pi-content', !expanded && 'max-h-[12lh] overflow-hidden')}>
          {userMessageParts(text, pendingSkills, pluginMentions).map((part, index) =>
            part.type === 'text' ? (
              <FileReferences key={index} text={part.text} />
            ) : part.type === 'skill' ? (
              <SkillToken key={index} name={part.name} />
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
