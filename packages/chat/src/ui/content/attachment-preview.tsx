import * as React from 'react'
import type { PiImage } from '@pi-meme/contracts/pi'
import { cn } from '@pi-meme/ui/lib/utils'
import { ImageThumbnail, type ImageThumbnailVariant } from './message-image'
import { MessageImageViewer } from './message-image-viewer'

export function AttachmentPreview({
  images,
  className,
  variant,
}: {
  images: Array<PiImage & { id?: string }>
  className?: string
  variant?: ImageThumbnailVariant
}) {
  const [activeIndex, setActiveIndex] = React.useState<number | null>()
  const triggerRef = React.useRef<HTMLButtonElement>(null)

  if (activeIndex != null && !images.length) setActiveIndex(null)

  if (!images.length) return null

  const resolvedVariant = variant ?? (images.length > 1 ? 'attachment-compact' : 'attachment')

  return (
    <>
      <div className={cn('my-2 flex flex-wrap items-end gap-2', className)}>
        {images.map((image, index) => (
          <ImageThumbnail
            key={image.id ?? index}
            image={image}
            label={`第 ${index + 1} 张图片`}
            filename={`image-${index + 1}`}
            variant={resolvedVariant}
            className="m-0"
            onPreview={(trigger) => {
              triggerRef.current = trigger
              setActiveIndex(index)
            }}
          />
        ))}
      </div>

      {activeIndex !== undefined && (
        <MessageImageViewer
          images={images}
          activeIndex={activeIndex}
          onActiveIndexChange={setActiveIndex}
          triggerRef={triggerRef}
        />
      )}
    </>
  )
}
