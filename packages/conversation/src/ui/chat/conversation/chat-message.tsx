import {
  annotationEmptyComment,
  annotationSourceLabel,
  annotationTargetLabel,
  parseAnnotations,
  type BrowserAnnotation,
} from '@pi-meme/contracts/browser-annotations'
import { parseFileReferencesBlock } from '@pi-meme/contracts/file-references'
import type { GoalBubbleTokenAction } from '../content/file-reference'
import { UserMessageContent, type UserMessagePluginInfo } from './user-message-content'
import { userMessageBubbleClassName } from './user-message-bubble'
import { UserMessageAttachments } from './user-message-attachments'
import { messageAttachmentParts } from '../model/message-attachments'
import * as React from 'react'
import { ErrorLine } from '@pi-meme/ui/components/error-line'
import { Popover, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { MessageSquare } from 'lucide-react'
import type { PiImage, PiMessage } from '@pi-meme/contracts/pi'
import type { PendingPrompt } from '../model/pending-prompts'
import type { ChatState } from '../model/types'
import { groupMessageParts } from '../model/message-parts'
import { MarkdownContent } from '../content/markdown-content'
import { AttachmentPreview } from '../content/attachment-preview'
import { ActivityGroup } from './activity-group'
import { cn } from '@pi-meme/ui/lib/utils'
import { MessageActions } from './message-actions'
import { MessageTime } from './message-time'
import { messageText } from '../model/message-text'

const emptyTools: ChatState['tools'] = {}
export const ChatMessage = React.memo(ChatMessageContent)

function ChatMessageContent({
  mobile = false,
  message,
  tools = emptyTools,
  live = false,
  pending = false,
  className,
  onUndo,
  canUndo,
  undoUnavailable,
  onCopyError,
  plugins,
  goalTokenAction,
}: {
  mobile?: boolean
  message: PiMessage | PendingPrompt['message']
  tools?: ChatState['tools']
  live?: boolean
  pending?: boolean
  className?: string
  onUndo?: (message: Extract<PiMessage, { role: 'user' }>) => void
  canUndo?: boolean
  undoUnavailable?: string
  onCopyError?: (message: string) => void
  plugins?: readonly UserMessagePluginInfo[]
  goalTokenAction?: GoalBubbleTokenAction
}) {
  const content = 'content' in message ? message.content : undefined
  const segments = React.useMemo(
    () => (Array.isArray(content) ? groupMessageParts(content, tools, live) : null),
    [content, tools, live],
  )
  if (!message || message.role === 'toolResult' || message.role === 'system') return null

  // 独立的 bash 执行消息
  if (message.role === 'bashExecution') {
    return (
      <div className={cn('w-full', className)}>
        <ActivityGroup
          items={[
            {
              id: String(message.timestamp || 'bash'),
              type: 'tool',
              name: 'bash',
              command: message.command,
              output: messageText(message),
              status:
                !message.cancelled && typeof message.exitCode === 'number' && message.exitCode !== 0
                  ? 'error'
                  : 'success',
            },
          ]}
        />
      </div>
    )
  }

  const isUser = message.role === 'user'
  const displayedText = isUser && !pending ? messageText(message) : ''
  const pendingSkills = pending && 'pendingSkills' in message ? message.pendingSkills : undefined
  const userContent = isUser
    ? messageAttachmentParts(
        pendingSkills?.text ??
          (typeof content === 'string'
            ? content
            : (segments?.flatMap((segment) => (segment.type === 'text' ? [segment.text] : [])).join('') ?? '')),
      )
    : null

  // 提取消息中的图片
  const images: Array<PiImage & { id?: string }> = []
  if (Array.isArray(content)) {
    for (const part of content) {
      if (part.type === 'image' && part.data) {
        images.push({
          type: 'image',
          data: part.data,
          mimeType: part.mimeType || 'image/png',
          id: 'id' in part && typeof part.id === 'string' ? part.id : undefined,
        })
      }
    }
  }

  const browserContent = userContent ? parseAnnotations(userContent.text, images) : undefined
  const pendingFileRefs = pending && 'pendingFileReferences' in message ? message.pendingFileReferences : undefined
  const parsedFileContent = browserContent ? parseFileReferencesBlock(browserContent.text) : undefined
  const fileRefs = pendingFileRefs ?? parsedFileContent?.references ?? []
  const displayUserText = parsedFileContent?.text ?? browserContent?.text ?? userContent?.text ?? ''
  const pluginMentions = isUser && 'pluginMentions' in message ? message.pluginMentions : undefined

  return (
    <article
      data-message-role={message.role}
      className={cn(
        'group/message relative flex w-full flex-col text-sm select-text',
        isUser ? 'items-end' : 'items-start',
        className,
      )}
    >
      <div className={cn('flex flex-col min-w-0', isUser ? 'max-w-[82%] items-end' : 'w-full items-start')}>
        {userContent && <UserMessageAttachments attachments={userContent.attachments} images={images} />}
        {browserContent?.annotations.length ? (
          <MessageAnnotationSummary annotations={browserContent.annotations} />
        ) : null}
        {(!userContent || displayUserText || Boolean(pluginMentions?.length) || Boolean(fileRefs.length)) && (
          <div
            data-message-body=""
            className={cn(
              'text-sm',
              isUser
                ? cn('leading-[1.55]', userMessageBubbleClassName)
                : 'leading-[var(--conversation-line-height,1.62)] bg-transparent p-0 w-full text-foreground',
            )}
          >
            {!isUser && images.length > 0 && <AttachmentPreview images={images} />}

            {userContent ? (
              <UserMessageContent
                text={displayUserText}
                pendingSkills={pendingSkills?.names}
                pluginMentions={pluginMentions}
                fileReferences={fileRefs}
                plugins={plugins}
                goalTokenAction={goalTokenAction}
              />
            ) : typeof content === 'string' ? (
              <MarkdownContent isStreaming={live}>{content}</MarkdownContent>
            ) : segments ? (
              segments.map((seg, idx) => {
                if (seg.type === 'text') {
                  return (
                    <MarkdownContent key={idx} isStreaming={live}>
                      {seg.text}
                    </MarkdownContent>
                  )
                }
                if (seg.type === 'activity') {
                  return <ActivityGroup key={idx} items={seg.items} isLive={live} />
                }
                return null
              })
            ) : null}

            {message.role === 'assistant' && message.stopReason !== 'aborted' && message.errorMessage && (
              <ErrorLine className="mt-2" message={message.role === 'assistant' ? message.errorMessage! : ''} />
            )}
          </div>
        )}
        {pending && (
          <span
            role="status"
            className="ui-loading-delayed pointer-events-none absolute right-0 top-full mt-1 flex h-5 items-center text-[length:var(--text-chrome-xs)] text-muted-foreground"
          >
            等待确认
          </span>
        )}
      </div>
      {isUser && !pending && (
        <div
          className={cn(
            'flex items-center gap-1 text-sm text-muted-foreground/75',
            mobile
              ? 'mt-1 max-w-full min-w-0 min-h-9'
              : 'pointer-events-none absolute right-0 top-full z-10 w-max max-w-full opacity-0 transition-opacity focus-within:pointer-events-auto focus-within:opacity-100 group-hover/message:pointer-events-auto group-hover/message:opacity-100',
          )}
        >
          <div
            className={cn(
              'flex min-w-0 items-center gap-1',
              !mobile && 'min-h-7 rounded-md bg-background/95 backdrop-blur-xs',
            )}
          >
            <MessageActions
              mobile={mobile}
              onCopy={() => navigator.clipboard.writeText(displayedText)}
              onCopyError={onCopyError}
              canCopy={Boolean(displayedText.trim())}
              onUndo={onUndo ? () => onUndo(message) : undefined}
              canUndo={Boolean(canUndo && message.sourceEntry)}
              unavailableReason={message.sourceEntry ? undoUnavailable : '找不到此消息的历史记录，无法撤销'}
            />
            <MessageTime timestamp={message.timestamp} />
          </div>
        </div>
      )}
    </article>
  )
}

function MessageAnnotationSummary({ annotations }: { annotations: BrowserAnnotation[] }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`查看 ${annotations.length} 条批注`}
          className="mb-2 inline-flex h-8 max-w-full items-center gap-2 rounded-xl border border-border bg-secondary/50 px-2 text-xs text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <MessageSquare className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="whitespace-nowrap tabular-nums">{annotations.length} 条批注</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="批注详情"
        side="top"
        align="end"
        className="max-h-[min(20rem,var(--radix-popover-content-available-height))] w-[min(360px,calc(100vw-32px))] overflow-y-auto p-1"
      >
        <div className="divide-y divide-border/70">
          {annotations.map((annotation, index) => (
            <div key={annotation.id} className="px-3 py-3">
              <div className="flex items-center gap-1">
                <span className="inline-flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-full bg-primary/15 px-1 text-[11px] font-semibold tabular-nums text-primary">
                  {index + 1}
                </span>
                <span className="truncate rounded-md border border-border px-1 py-0.5 font-mono text-xs text-muted-foreground">
                  {annotationTargetLabel(annotation)}
                </span>
              </div>
              <p className="mt-1 truncate text-[11px] text-muted-foreground">{annotationSourceLabel(annotation)}</p>
              <p
                className={`mt-1 whitespace-pre-wrap break-words text-sm ${annotation.comment.trim() ? 'text-foreground' : 'text-muted-foreground'}`}
              >
                {annotation.comment.trim() || annotationEmptyComment(annotation)}
              </p>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
