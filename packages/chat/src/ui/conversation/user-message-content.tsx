import { TooltipHint } from '@pi-meme/ui/components/ui/tooltip'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Box, ChevronDown } from 'lucide-react'
import { skillMarker, skillMessageParts } from '@pi-meme/contracts/skills'
import type { McpSelection } from '@pi-meme/contracts/mcp'
import { restoreMcpMentions } from '../composer/mcp-draft'
import { cn } from '@pi-meme/ui/lib/utils'
import { FileReferences } from '../content/file-reference'

export function UserMessageContent({ text, mcp }: { text: string; mcp?: McpSelection[] }) {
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
  }, [text, mcp])

  const parts = skillMessageParts(text)
  // 点选序号来自发送前的正文，技能展开带入的示例引用不占位置。
  const mentions = mcp?.length
    ? restoreMcpMentions(parts.map((part) => (part.type === 'text' ? part.text : skillMarker)).join(''), mcp)
    : []
  let draftOffset = 0
  return (
    <div className="min-w-0 max-w-full [overflow-wrap:anywhere]">
      <div id={contentId} ref={content} className={cn('pi-content', !expanded && 'max-h-[12lh] overflow-hidden')}>
        {parts.map((part, index) => {
          if (part.type === 'text') {
            const selection = mcp && { mentions, offset: draftOffset, explicitOnly: true }
            draftOffset += part.text.length
            return <FileReferences key={index} text={part.text} selection={selection} />
          }
          draftOffset += skillMarker.length
          return (
            <TooltipHint key={index} content={part.path}>
              <span className="inline text-blue-400" aria-label={`技能：${part.name}`}>
                <Box aria-hidden="true" className="inline-block size-4 align-[-0.125em] mr-1" />${part.name}
              </span>
            </TooltipHint>
          )
        })}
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
}
