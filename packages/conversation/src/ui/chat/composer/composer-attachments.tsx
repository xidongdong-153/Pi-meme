import { ComposerAnnotationSummary } from './composer-annotation-summary'
import * as React from 'react'
import { AlertTriangle, X } from 'lucide-react'
import { maxImagePreviewBytes } from '@pi-meme/contracts/app-host'
import { cn } from '@pi-meme/ui/lib/utils'
import { ImageViewer, imageSource } from '@pi-meme/ui/components/image-viewer'
import type { ComposerProps } from './composer'
import { resolveAttachmentFileDisplay } from './attachment-display'
import type { ComposerAttachment, ComposerImageAttachment, ComposerPendingAttachment } from './image-attachment'
import { isImageLink, MessageImage } from '../content/message-image'

function isOversizedImageAttachment(attachment: ComposerAttachment | ComposerPendingAttachment): boolean {
  if (attachment.type === 'file' && attachment.preview) {
    return attachment.preview.size > maxImagePreviewBytes
  }
  return false
}

function attachmentMimeType(attachment: ComposerAttachment | ComposerPendingAttachment): string | undefined {
  if (attachment.type === 'image') return attachment.mimeType
  return attachment.preview?.type || undefined
}

function useAttachmentImages(
  attachments: (ComposerAttachment | ComposerPendingAttachment)[],
): ComposerImageAttachment[] {
  const urls = React.useRef(new Map<File, string>())
  const [sources, setSources] = React.useState(() => new Map<File, string>())

  React.useEffect(() => {
    const files = new Set(
      attachments.flatMap((attachment) =>
        attachment.type === 'file' && attachment.preview ? [attachment.preview] : [],
      ),
    )
    let changed = false
    for (const [file, url] of urls.current) {
      if (files.has(file)) continue
      URL.revokeObjectURL(url)
      urls.current.delete(file)
      changed = true
    }
    for (const file of files) {
      if (urls.current.has(file)) continue
      urls.current.set(file, URL.createObjectURL(file))
      changed = true
    }
    if (changed) setSources(new Map(urls.current))
  }, [attachments])

  React.useEffect(() => {
    const current = urls.current
    return () => {
      for (const url of current.values()) URL.revokeObjectURL(url)
      current.clear()
    }
  }, [])

  return attachments.flatMap((attachment) => {
    if (attachment.type === 'image') return [attachment]
    if (!attachment.preview) return []
    const data = sources.get(attachment.preview)
    return data
      ? [{ id: attachment.id, name: attachment.name, type: 'image', data, mimeType: attachment.preview.type }]
      : []
  })
}

export function ComposerAttachments({
  attachments,
  onRemoveImage,
  disabled,
  uploads = [],
  onCancelUpload,
  onAnnotationChange,
}: Pick<ComposerProps, 'attachments' | 'onRemoveImage'> & {
  disabled?: boolean
  uploads?: ComposerPendingAttachment[]
  onCancelUpload?: (id: string) => void
  onAnnotationChange?: (id: string, comment: string) => void
}) {
  const items = [...attachments, ...uploads]
  const annotations = attachments.flatMap((attachment) =>
    attachment.browserAnnotation ? [{ id: attachment.id, value: attachment.browserAnnotation }] : [],
  )
  const otherItems = items.filter((attachment) => !('browserAnnotation' in attachment && attachment.browserAnnotation))
  const [activeId, setActiveId] = React.useState<string | null>(null)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const previews = useAttachmentImages(items)
  const [failedSources, setFailedSources] = React.useState(() => new Set<string>())
  const images = previews.filter((image) => !failedSources.has(imageSource(image)))
  const activeIndex = activeId === null ? -1 : images.findIndex((image) => image.id === activeId)

  if (activeId !== null && activeIndex === -1) setActiveId(null)

  const hasOversized = otherItems.some(isOversizedImageAttachment)

  return (
    <>
      <ComposerAnnotationSummary
        annotations={annotations}
        disabled={disabled}
        onRemove={onRemoveImage}
        onChange={onAnnotationChange}
      />
      {otherItems.length > 0 && (
        <div
          role="group"
          className="composer-attachments-scroll mb-1 min-w-0 overflow-x-auto border-b border-border/60"
          aria-label="已附加文件"
        >
          <div className="inline-flex min-w-full items-center gap-1.5 pt-2 pr-2 pb-1.5">
            {otherItems.map((attachment) => {
              const progress = 'progress' in attachment ? attachment.progress : undefined
              const imageIndex = images.findIndex((image) => image.id === attachment.id)
              const image = images[imageIndex]
              const hostImage =
                !image &&
                attachment.type === 'file' &&
                !attachment.preview &&
                'path' in attachment &&
                isImageLink(encodeURIComponent(attachment.name))
                  ? attachment
                  : undefined
              const isVisualImage = Boolean(image || hostImage)
              const name =
                attachment.name || `图片 ${previews.findIndex((preview) => preview.id === attachment.id) + 1}`
              const oversized = isOversizedImageAttachment(attachment)
              const display = resolveAttachmentFileDisplay(name, attachmentMimeType(attachment))

              return (
                <div key={attachment.id} className={cn('relative shrink-0', isVisualImage && 'size-8')}>
                  {image ? (
                    <button
                      type="button"
                      title={name}
                      aria-label={`预览第 ${imageIndex + 1} 张图片：${name}`}
                      onClick={(event) => {
                        triggerRef.current = event.currentTarget
                        setActiveId(attachment.id)
                      }}
                      className={cn(
                        'composer-attachment-thumb relative block size-8 cursor-pointer overflow-hidden rounded-[7px] border border-border/75 bg-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                        oversized && 'composer-attachment-oversized',
                      )}
                    >
                      <img
                        src={imageSource(image)}
                        alt={name}
                        onError={() => setFailedSources((current) => new Set(current).add(imageSource(image)))}
                        className="size-full object-cover"
                      />
                    </button>
                  ) : hostImage ? (
                    <div
                      title={name}
                      className="composer-attachment-thumb relative size-8 overflow-hidden rounded-[7px] border border-border/75 bg-secondary/40"
                    >
                      <MessageImage
                        src={encodeURIComponent(hostImage.path)}
                        alt={name}
                        compact
                        className="m-0 size-8 rounded-[7px]"
                      />
                    </div>
                  ) : (
                    <div
                      title={name}
                      className={cn(
                        'composer-attachment-file relative flex h-8 max-w-[164px] items-center gap-1.5 rounded-[7px] px-1.5 pr-2',
                        oversized && 'composer-attachment-oversized',
                      )}
                    >
                      {progress !== undefined && (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 overflow-hidden rounded-[7px]"
                        >
                          <div
                            className="composer-attachment-progress-bar h-full bg-primary/10 transition-[width] duration-150"
                            style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
                          />
                          <div
                            className="composer-attachment-progress-line absolute inset-x-0 bottom-0 h-[2px] bg-primary transition-[width] duration-150"
                            style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
                          />
                        </div>
                      )}
                      <span
                        className={cn(
                          'composer-attachment-badge relative shrink-0',
                          `composer-attachment-badge-${display.category}`,
                        )}
                        aria-hidden="true"
                      >
                        {display.badge}
                      </span>
                      {display.label !== name ? (
                        <>
                          <span
                            aria-hidden="true"
                            className="relative min-w-0 truncate text-[11.5px] font-medium leading-none text-foreground"
                          >
                            {display.label}
                          </span>
                          <span className="sr-only">{name}</span>
                        </>
                      ) : (
                        <span className="relative min-w-0 truncate text-[11.5px] font-medium leading-none text-foreground">
                          {display.label}
                        </span>
                      )}
                      {progress !== undefined && (
                        <span
                          role="progressbar"
                          aria-label={`上传文件：${name}`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={progress}
                          aria-valuetext={progress === 100 ? '上传完成，正在处理' : `${progress}%`}
                          className="relative shrink-0 text-[10px] font-medium tabular-nums text-muted-foreground"
                        >
                          {progress}%
                        </span>
                      )}
                    </div>
                  )}

                  {isVisualImage && oversized && (
                    <span
                      role="status"
                      title="图片超过 8 MiB，发送后无法在会话中预览"
                      aria-label={`${name}：图片超过 8 MiB，发送后无法在会话中预览`}
                      className="composer-attachment-oversized-badge pointer-events-none absolute bottom-0.5 left-0.5 flex size-3.5 items-center justify-center rounded-full shadow-xs"
                    >
                      <AlertTriangle className="size-2 stroke-[2.5]" aria-hidden="true" />
                    </span>
                  )}

                  {isVisualImage && progress !== undefined && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-[7px] bg-black/50">
                      <div
                        role="progressbar"
                        aria-label={`上传文件：${name}`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={progress}
                        aria-valuetext={progress === 100 ? '上传完成，正在处理' : `${progress}%`}
                        className="relative flex size-6 items-center justify-center rounded-full bg-black/55 text-white"
                      >
                        <svg viewBox="0 0 24 24" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
                          <circle
                            cx="12"
                            cy="12"
                            r="10"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            opacity="0.28"
                          />
                          <circle
                            cx="12"
                            cy="12"
                            r="10"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            pathLength="100"
                            strokeDasharray="100"
                            strokeDashoffset={100 - progress}
                          />
                        </svg>
                        <span className="text-[8px] font-semibold leading-none tabular-nums">{progress}%</span>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={
                      progress !== undefined ? `取消上传：${name}` : `移除${isVisualImage ? '图片' : '文件'}：${name}`
                    }
                    onClick={() =>
                      progress !== undefined ? onCancelUpload?.(attachment.id) : onRemoveImage(attachment.id)
                    }
                    className="composer-attachment-remove absolute -top-1 -right-1 z-10 flex size-4 cursor-pointer items-center justify-center rounded-full disabled:cursor-default disabled:opacity-40"
                  >
                    <X className="size-2.5 stroke-[2.25]" aria-hidden="true" />
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}
      {hasOversized && (
        <p role="status" className="composer-attachment-oversized-text mb-1.5 text-xs">
          图片超过 8 MiB，发送后无法在会话中预览。
        </p>
      )}
      <ImageViewer
        images={images}
        activeIndex={activeIndex === -1 ? null : activeIndex}
        onActiveIndexChange={(index) => setActiveId(index === null ? null : (images[index]?.id ?? null))}
        triggerRef={triggerRef}
      />
    </>
  )
}
