import * as React from 'react'
import { ChevronDown, ImageOff, Images } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { cn } from '@pi-meme/ui/lib/utils'
import { MessageImageViewer, OriginalImageLink } from './message-image-viewer'
import { ImageDisclosureContext, isRemoteImage, type MessageImageSource, useImageThumbnail } from './use-message-image'

export { type MessageImageLoader, MessageImageLoaderContext, useMessageImageLoader } from './image-requests'
export type ImagePresentation = 'inline' | 'activity'
export const MessageImagePresentationContext = React.createContext<ImagePresentation>('inline')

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
            'mt-[0.16em] inline-flex size-[1.4em] shrink-0 items-center justify-center transition-transform duration-200 motion-reduce:transition-none',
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
}: {
  src: string
  alt?: string
  className?: string
  compact?: boolean
}) {
  const presentation = React.useContext(MessageImagePresentationContext)
  const thumbnail = (
    <ImageThumbnail
      image={src}
      label={imageLabel(src, alt)}
      filename={imageLabel(src)}
      className={className}
      compact={compact}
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
}: {
  image: MessageImageSource
  label: string
  filename: string
  className?: string
  compact?: boolean
}) {
  const frameRef = React.useRef<HTMLSpanElement>(null)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const [previewIndex, setPreviewIndex] = React.useState<number | null>()
  const { img, error: failure, loaded, retry, attempt } = useImageThumbnail(image, frameRef)
  const failureId = React.useId()
  const failureDetails = failure ? (
    <>
      <span id={failureId} role="status" className="block text-muted-foreground [overflow-wrap:anywhere]">
        {failure}
      </span>
      <span className="flex flex-wrap gap-1">
        <button
          type="button"
          aria-label={`重试预览图片：${label}`}
          aria-describedby={failureId}
          onClick={retry}
          className="cursor-pointer rounded-md px-2 py-1 text-xs text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          重试
        </button>
        {typeof image === 'string' && isRemoteImage(image) && <OriginalImageLink url={image} filename={filename} />}
      </span>
    </>
  ) : null

  return (
    <span
      ref={frameRef}
      className={cn(
        'my-2 mr-2 inline-flex align-top',
        failure && !compact ? 'max-w-[min(100%,16rem)]' : 'size-24 max-w-full',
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
                className="flex size-full cursor-pointer items-center justify-center rounded-xl bg-secondary/30 text-muted-foreground hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <ImageOff aria-hidden="true" className="size-4" />
              </button>
            </PopoverTrigger>
            <PopoverContent
              side="bottom"
              align="start"
              collisionPadding={12}
              className="w-64 max-w-[calc(100vw-24px)] space-y-2 p-3 text-xs"
              aria-label="图片预览失败详情"
            >
              {failureDetails}
            </PopoverContent>
          </Popover>
        ) : (
          <span className="flex min-h-24 w-full flex-col justify-center gap-1 rounded-xl bg-secondary/30 p-2 text-xs">
            {failureDetails}
          </span>
        )
      ) : (
        <button
          ref={triggerRef}
          type="button"
          aria-label={`预览图片：${label}`}
          disabled={!img}
          aria-busy={!loaded}
          onClick={() => setPreviewIndex(0)}
          className="block size-full cursor-zoom-in overflow-hidden rounded-xl bg-secondary/30 transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
        >
          {img && (
            <img key={attempt} {...img} alt={label} className={cn('size-full object-cover', !loaded && 'opacity-0')} />
          )}
        </button>
      )}
      {previewIndex !== undefined && (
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
