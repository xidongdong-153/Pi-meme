import { memo, useId, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { skillMarker, skillMessageParts } from '@pi-meme/contracts/skills'
import { cn } from '@pi-meme/ui/lib/utils'
import {
  editorInlineTokenClassName,
  editorInlineTokenIconClassName,
  editorResourceIcon,
} from '../composer/editor-token-style'
import { FileReferences } from '../content/file-reference'

function SkillIcon({ name }: { name: string }) {
  const icon = editorResourceIcon('skill', name)
  return (
    <span
      role="img"
      aria-label={icon.ariaLabel}
      title={name}
      className={cn(editorInlineTokenClassName, 'align-middle')}
    >
      <svg
        aria-hidden="true"
        className={editorInlineTokenIconClassName}
        viewBox={icon.viewBox}
        fill="none"
        stroke="currentColor"
        strokeWidth={icon.strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={icon.path} />
      </svg>
    </span>
  )
}

function userMessageParts(text: string, pendingSkills?: string[]) {
  if (!pendingSkills) return skillMessageParts(text)
  return text.split(skillMarker).flatMap((segment, index) => {
    const parts = skillMessageParts(segment)
    const name = pendingSkills[index - 1]
    return name ? [{ type: 'skill' as const, name }, ...parts] : parts
  })
}

export const UserMessageContent = memo(({ text, pendingSkills }: { text: string; pendingSkills?: string[] }) => {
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
  }, [text])

  return (
    <div className="min-w-0 max-w-full [overflow-wrap:anywhere]">
      <div id={contentId} ref={content} className={cn('pi-content', !expanded && 'max-h-[12lh] overflow-hidden')}>
        {userMessageParts(text, pendingSkills).map((part, index) =>
          part.type === 'text' ? (
            <FileReferences key={index} text={part.text} />
          ) : (
            <SkillIcon key={index} name={part.name} />
          ),
        )}
      </div>
      {overflowing && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={contentId}
          onClick={() => setExpanded(!expanded)}
          className="mt-2 inline-flex cursor-pointer items-center gap-1 text-xs text-white/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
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
})
