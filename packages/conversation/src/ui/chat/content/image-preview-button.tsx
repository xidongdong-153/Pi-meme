import * as React from 'react'
import { ImageOff } from 'lucide-react'
import type { PiImage } from '@pi-meme/contracts/pi'
import { cn } from '@pi-meme/ui/lib/utils'
import { useImageThumbnail } from './use-message-image'

export function ImagePreviewButton({
  image,
  alt,
  label,
  ref,
  fit = 'cover',
  onClick,
  ...props
}: {
  image: PiImage
  alt: string
  label: string
  ref?: React.RefObject<HTMLButtonElement | null>
  fit?: 'cover' | 'contain'
  onClick: React.MouseEventHandler<HTMLButtonElement>
  className: string
  'aria-pressed'?: boolean
}) {
  const button = React.useRef<HTMLButtonElement>(null)
  React.useImperativeHandle(ref, () => button.current!, [])
  const { img, error, retry, loaded, attempt } = useImageThumbnail(image, button)
  const large = fit === 'contain'
  return (
    <button
      {...props}
      ref={button}
      type="button"
      aria-label={error ? '图片加载失败，点击重新加载' : label}
      aria-busy={!loaded && !error}
      onClick={error ? retry : onClick}
    >
      {error ? (
        <span className="inline-flex items-center gap-2 text-sm text-muted-foreground" title={error}>
          <ImageOff className="size-4" />
          {large && '图片加载失败，点击重新加载'}
        </span>
      ) : (
        <>
          {large && !loaded && (
            <span role="status" className="absolute text-xs text-muted-foreground">
              正在加载图片
            </span>
          )}
          {img && (
            <img
              key={attempt}
              {...img}
              alt={alt}
              className={cn('size-full', large ? 'object-contain' : 'object-cover', !loaded && 'opacity-0')}
            />
          )}
        </>
      )}
    </button>
  )
}
