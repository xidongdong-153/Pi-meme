import { memo, useMemo, type ComponentProps } from 'react'
import { rehypeMarkdownTableLayout } from '@pi-meme/ui/lib/markdown-table-layout'
import { cn } from '@pi-meme/ui/lib/utils'
import Markdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { normalizeCjkEmphasis, remarkSingleLineBreaks, remarkStripSentinel } from './markdown-cjk'
import { MarkdownStreamingContext, useMarkdownComponents, type MarkdownTextRenderer } from './markdown-components'
import { fileLinkTarget } from './markdown-link'
import { useStreamingLines } from './use-streaming-lines'
import { MessageImagePresentationContext, type ImagePresentation } from './message-image'

function markdownUrlTransform(url: string, key: string) {
  return (key === 'href' || key === 'src') && fileLinkTarget(url) ? url : defaultUrlTransform(url)
}

export const MarkdownContent = memo(
  ({
    children,
    isStreaming = false,
    imagePresentation = 'inline',
    className,
    singleLineBreaks = false,
    renderText,
  }: {
    children: string
    isStreaming?: boolean
    imagePresentation?: ImagePresentation
    className?: string
    singleLineBreaks?: boolean
    renderText?: MarkdownTextRenderer
  }) => {
    const components = useMarkdownComponents({ renderText })
    const root = useStreamingLines(isStreaming, children)
    const normalized = useMemo(() => normalizeCjkEmphasis(children), [children])
    const remarkPlugins = useMemo(
      () => [
        remarkGfm,
        remarkMath,
        ...(normalized.hasSentinel ? [remarkStripSentinel] : []),
        ...(singleLineBreaks ? [remarkSingleLineBreaks] : []),
      ],
      [normalized.hasSentinel, singleLineBreaks],
    )
    const rehypePlugins = useMemo<NonNullable<ComponentProps<typeof Markdown>['rehypePlugins']>>(
      () => [[rehypeMarkdownTableLayout, { streaming: isStreaming }], rehypeKatex],
      [isStreaming],
    )
    return (
      <MarkdownStreamingContext.Provider value={isStreaming}>
        <MessageImagePresentationContext value={imagePresentation}>
          <div ref={root} className={cn('pi-markdown', className)}>
            <Markdown
              remarkPlugins={remarkPlugins}
              rehypePlugins={rehypePlugins}
              components={components}
              urlTransform={markdownUrlTransform}
            >
              {normalized.text}
            </Markdown>
          </div>
        </MessageImagePresentationContext>
      </MarkdownStreamingContext.Provider>
    )
  },
)
