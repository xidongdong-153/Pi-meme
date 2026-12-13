import * as React from 'react'
import type { PiImage } from '@pi-meme/contracts/pi'
import { cn } from '@pi-meme/ui/lib/utils'
import { ImagePreviewButton } from './image-preview-button'
import { MessageImageViewer } from './message-image-viewer'

export function AttachmentPreview({
  images,
  className,
}: {
  images: Array<PiImage & { id?: string }>
  className?: string
}) {
  const [activeIndex, setActiveIndex] = React.useState<number | null>()
  const triggerRef = React.useRef<HTMLButtonElement>(null)

  if (activeIndex != null && !images.length) setActiveIndex(null)

  if (!images.length) return null

  return (
    <>
      <div className={cn('flex flex-wrap gap-2 my-2', className)}>
        {images.map((image, index) => (
          <ImagePreviewButton
            key={image.id ?? index}
            image={image}
            alt="用户附件图片"
            label={`预览第 ${index + 1} 张图片`}
            onClick={(event) => {
              triggerRef.current = event.currentTarget
              setActiveIndex(index)
            }}
            className="group relative size-16 overflow-hidden rounded-lg border border-border bg-secondary/60 hover:opacity-90 transition-opacity focus:outline-none focus:ring-2 focus:ring-ring cursor-pointer"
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
