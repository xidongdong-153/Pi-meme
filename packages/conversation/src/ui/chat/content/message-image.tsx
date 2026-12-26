import * as React from 'react'
import { ChevronDown, ImageOff, Images, Maximize2 } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { cn } from '@pi-meme/ui/lib/utils'
import { MessageImageViewer, OriginalImageLink } from './message-image-viewer'
import { ImageDisclosureContext, isRemoteImage, type MessageImageSource, useImageThumbnail } from './use-message-image'

export { type MessageImageLoader, MessageImageLoaderContext, useMessageImageLoader } from './image-requests'
export type ImagePresentation = 'inline' | 'activity'
export type ImageThumbnailVariant = 'default' | 'gallery' | 'attachment' | 'attachment-compact'
export const MessageImagePresentationContext = React.createContext<ImagePresentation>('inline')

const thumbnailVariants: Record<ImageThumbnailVariant, { outer: string; loading: string; image: string }> = {
  default: {
    outer: 'max-w-[min(100%,22rem)]',
    loading: 'h-32 w-48',
    image: 'max-h-56 max-w-full',
  },
  gallery: {
    outer: 'max-w-[min(100%,15rem)]',
    loading: 'h-28 w-40',
    image: 'max-h-40 max-w-full',
  },
  attachment: {
    outer: 'max-w-[min(100%,16rem)]',
    loading: 'h-28 w-40',
    image: 'max-h-44 max-w-full',
  },
  'attachment-compact': {
    outer: 'max-w-[min(100%,12.5rem)]',
    loading: 'h-24 w-32',
    image: 'max-h-32 max-w-full',
  },
}

export function ImageDisclosure({
  label,
  children,
  inline = false,
}: {
  label: string
  children: React.ReactNode
  inline?: boolean
}) {
  const parentOpen = React.useContext(ImageDisclosureContext)
  const [open, setOpen] = React.useState(true)
  const detailsId = React.useId()
  const Container = inline ? 'span' : 'div'
  return (
    <Container className={inline ? 'my-2 mr-2 inline-flex max-w-full flex-col align-top' : 'min-w-0'}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={() => setOpen((value) => !value)}
        className="conversation-activity-toggle flex min-h-6 w-fit max-w-full items-start gap-2 rounded-sm pr-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
      >
        <span aria-hidden="true" className="mt-[0.16em] inline-flex size-[1.4em] shrink-0 items-center justify-center">
          <Images className="size-[1.15em]" />
        </span>
        <span className="min-w-0 truncate">{label}</span>
        <span
          aria-hidden="true"
          className={cn(
            'mt-[0.16em] inline-flex size-[1.4em] shrink-0 items-center justify-center text-muted-foreground/70 transition-transform duration-200 motion-reduce:transition-none',
            !open && '-rotate-90',
          )}
        >
          <ChevronDown className="size-3.5" />
        </span>
      </button>
      <Container id={detailsId} hidden={!open}>
        <ImageDisclosureContext value={parentOpen && open}>{children}</ImageDisclosureContext>
      </Container>
    </Container>
  )
}

export function isImageLink(href: string) {
  return /\.(?:png|jpe?g|gif|webp|avif|svg|bmp|ico)$/i.test(href.split(/[?#]/, 1)[0])
}

function imageLabel(src: string, alt?: string) {
  if (alt?.trim()) return alt.trim()
  const filename = src.split(/[?#]/, 1)[0].split('/').pop()
  if (!filename || src.startsWith('data:')) return '图片'
  try {
    return decodeURIComponent(filename)
  } catch {
    return filename
  }
}

export function MessageImage({
  src,
  alt,
  className,
  compact,
  variant,
}: {
  src: string
  alt?: string
  className?: string
  compact?: boolean
  variant?: ImageThumbnailVariant
}) {
  const presentation = React.useContext(MessageImagePresentationContext)
  const thumbnail = (
    <ImageThumbnail
      image={src}
      label={imageLabel(src, alt)}
      filename={imageLabel(src)}
      className={cn(presentation === 'activity' && 'mt-2 mb-0 mr-0', className)}
      compact={compact}
      variant={variant}
    />
  )
  return presentation === 'activity' ? (
    <ImageDisclosure label="查看图像" inline>
      {thumbnail}
    </ImageDisclosure>
  ) : (
    thumbnail
  )
}

export function ImageThumbnail({
  image,
  label,
  filename,
  className,
  compact = false,
  variant = 'default',
  onPreview,
}: {
  image: MessageImageSource
  label: string
  filename: string
  className?: string
  compact?: boolean
  variant?: ImageThumbnailVariant
  onPreview?: (trigger: HTMLButtonElement | null) => void
}) {
  const frameRef = React.useRef<HTMLSpanElement>(null)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const [previewIndex, setPreviewIndex] = React.useState<number | null>()
  const { img, error: failure, loaded, retry, attempt } = useImageThumbnail(image, frameRef)
  const failureId = React.useId()
  const sizing = thumbnailVariants[variant]

  const failureActions = failure ? (
    <span className="flex flex-wrap items-center gap-1">
      <button
        type="button"
        aria-label={`重试预览图片：${label}`}
        aria-describedby={failureId}
        onClick={retry}
        className="cursor-pointer rounded-md border border-border/70 bg-background/70 px-2 py-0.5 text-xs text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        重试
      </button>
      {typeof image === 'string' && isRemoteImage(image) && <OriginalImageLink url={image} filename={filename} />}
    </span>
  ) : null

  const openPreview = () => {
    if (onPreview) onPreview(triggerRef.current)
    else setPreviewIndex(0)
  }

  return (
    <span
      ref={frameRef}
      className={cn(
        'inline-flex min-w-0 max-w-full align-top',
        compact ? 'size-24' : failure ? 'my-2 mr-2 max-w-[min(100%,18rem)]' : cn('my-2 mr-2', sizing.outer),
        className,
      )}
    >
      {failure ? (
        compact ? (
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={`图片预览失败，查看详情：${label}`}
                className="flex size-full cursor-pointer items-center justify-center rounded-lg bg-secondary/30 text-muted-foreground hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <ImageOff aria-hidden="true" className="size-4" />
              </button>
            </PopoverTrigger>
            <PopoverContent
              side="bottom"
              align="start"
              collisionPadding={12}
              className="flex w-64 max-w-[calc(100vw-24px)] flex-col gap-2 p-3 text-xs"
              aria-label="图片预览失败详情"
            >
              <span id={failureId} role="status" className="block text-muted-foreground [overflow-wrap:anywhere]">
                {failure}
              </span>
              {failureActions}
            </PopoverContent>
          </Popover>
        ) : (
          <span className="flex min-h-20 w-full flex-col justify-center gap-2 rounded-xl border border-border/75 bg-secondary/30 px-3 py-2 text-xs">
            <span className="flex items-start gap-2">
              <ImageOff aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground/80" />
              <span id={failureId} role="status" className="text-muted-foreground [overflow-wrap:anywhere]">
                {failure}
              </span>
            </span>
            <span className="pl-6">{failureActions}</span>
          </span>
        )
      ) : compact ? (
        <button
          ref={triggerRef}
          type="button"
          aria-label={`预览图片：${label}`}
          disabled={!img}
          aria-busy={!loaded}
          onClick={openPreview}
          className="block size-full cursor-zoom-in overflow-hidden bg-secondary/30 transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default"
        >
          {img && (
            <img key={attempt} {...img} alt={label} className={cn('size-full object-cover', !loaded && 'opacity-0')} />
          )}
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          aria-label={`预览图片：${label}`}
          disabled={!img}
          aria-busy={!loaded}
          onClick={openPreview}
          className={cn(
            'group/image relative inline-flex min-w-0 max-w-full cursor-zoom-in items-center justify-center overflow-hidden rounded-xl border border-border/75 bg-secondary/35 shadow-2xs',
            'transition-[border-color,box-shadow,background-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
            'hover:border-foreground/25 hover:shadow-xs',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
            'disabled:cursor-default',
            loaded ? 'min-h-14 min-w-14' : sizing.loading,
          )}
        >
          {!loaded && (
            <span
              aria-hidden="true"
              className="ui-loading-delayed pointer-events-none absolute inset-0 flex items-center justify-center text-muted-foreground/45"
            >
              <Images className="size-5" />
            </span>
          )}
          {img && (
            <img
              key={attempt}
              {...img}
              alt={label}
              className={cn(
                'transition-opacity duration-150 motion-reduce:transition-none',
                loaded
                  ? cn('block h-auto w-auto object-contain opacity-100', sizing.image)
                  : 'absolute inset-0 size-full object-contain opacity-0',
              )}
            />
          )}
          {loaded && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-2 top-2 inline-flex size-6 items-center justify-center rounded-lg border border-border/60 bg-background/80 text-foreground/85 opacity-0 shadow-2xs backdrop-blur-xs transition-opacity duration-150 group-hover/image:opacity-100 group-focus-visible/image:opacity-100 motion-reduce:transition-none"
            >
              <Maximize2 className="size-3.5" />
            </span>
          )}
        </button>
      )}
      {!onPreview && previewIndex !== undefined && (
        <MessageImageViewer
          images={[image]}
          activeIndex={previewIndex}
          onActiveIndexChange={setPreviewIndex}
          triggerRef={triggerRef}
          filename={filename}
        />
      )}
    </span>
  )
}
