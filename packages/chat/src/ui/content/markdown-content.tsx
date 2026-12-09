import { memo } from 'react'
import { balancedTableOptions, streamingTableOptions } from '@pi-meme/ui/lib/markdown-table-layout'
import Markdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { MarkdownStreamingContext, useMarkdownComponents } from './markdown-components'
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
  }: {
    children: string
    isStreaming?: boolean
    imagePresentation?: ImagePresentation
  }) => {
    const components = useMarkdownComponents()
    const root = useStreamingLines(isStreaming, children)
    return (
      <MarkdownStreamingContext.Provider value={isStreaming}>
        <MessageImagePresentationContext value={imagePresentation}>
          <div ref={root} className="pi-markdown">
            <Markdown
              remarkPlugins={[remarkGfm, remarkMath]}
              remarkRehypeOptions={isStreaming ? streamingTableOptions : balancedTableOptions}
              rehypePlugins={[rehypeKatex]}
              components={components}
              urlTransform={markdownUrlTransform}
            >
              {children}
            </Markdown>
          </div>
        </MessageImagePresentationContext>
      </MarkdownStreamingContext.Provider>
    )
  },
)
