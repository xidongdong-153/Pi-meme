import type { RefObject } from 'react'
import { ImageViewer, type PreviewImage } from '@pi-meme/ui/components/image-viewer'
import { isRemoteImage, useMessageImage } from './use-message-image'

export function OriginalImageLink({ url, filename }: { url: string; filename: string }) {
  const remote = isRemoteImage(url)
  return (
    <a
      href={url}
      target={remote ? '_blank' : undefined}
      rel={remote ? 'noopener noreferrer' : undefined}
      download={remote ? undefined : filename}
      className="inline-flex shrink-0 items-center justify-center rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {remote ? '打开原图' : '下载原图'}
    </a>
  )
}

export function MessageImageViewer({
  images,
  activeIndex,
  onActiveIndexChange,
  triggerRef,
  filename,
}: {
  images: Array<PreviewImage | string>
  activeIndex: number | null
  onActiveIndexChange: (index: number | null) => void
  triggerRef: RefObject<HTMLElement | null>
  filename?: string
}) {
  // 首次打开才挂载对话框，关闭时释放原图，保留 Dialog 的退出动画和焦点恢复。
  const index = Math.min(activeIndex ?? 0, images.length - 1)
  const original = useMessageImage(activeIndex === null ? undefined : images[index])
  return (
    <ImageViewer
      images={images.map((image) => (typeof image === 'string' ? { type: 'image', mimeType: '', data: image } : image))}
      original={original}
      activeIndex={activeIndex}
      onActiveIndexChange={onActiveIndexChange}
      triggerRef={triggerRef}
      actions={original.url && <OriginalImageLink url={original.url} filename={filename ?? `image-${index + 1}`} />}
    />
  )
}
