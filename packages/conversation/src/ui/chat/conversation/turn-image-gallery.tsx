import * as React from 'react'
import { cn } from '@pi-meme/ui/lib/utils'
import { ImagePreviewButton } from '../content/image-preview-button'
import { MessageImageViewer } from '../content/message-image-viewer'
import { ImageDisclosure } from '../content/message-image'
import type { TurnImageGeneration } from '../model/turn-image-generations'
import './turn-image-gallery.css'

export const TurnImageGallery = React.memo(TurnImageGalleryContent)

function TurnImageGalleryContent({
  generations,
  isLive,
  isPaused,
}: {
  generations: readonly TurnImageGeneration[]
  isLive: boolean
  isPaused: boolean
}) {
  const completed = generations.filter((item) => item.image)
  const images = completed.map((item) => item.image!)
  const [selectedId, setSelectedId] = React.useState<string>()
  const [previewIndex, setPreviewIndex] = React.useState<number | null>()
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const thumbnailsRef = React.useRef<HTMLDivElement>(null)
  const selectedThumbnailRef = React.useRef<HTMLButtonElement>(null)
  const selected = completed.find((item) => item.id === selectedId) ?? completed.at(-1)
  const index = selected ? completed.indexOf(selected) : -1

  React.useLayoutEffect(() => {
    const list = thumbnailsRef.current
    const thumbnail = selectedThumbnailRef.current
    if (!list || !thumbnail) return
    const top = thumbnail.offsetTop - 4
    const bottom = thumbnail.offsetTop + thumbnail.offsetHeight + 4
    if (top < list.scrollTop) list.scrollTop = top
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight
  }, [selected?.id])

  if (!generations.length) return null

  return (
    <section className="turn-image-gallery my-3 min-w-0" aria-label="本轮生成的图片">
      {selected && (
        <ImageDisclosure label={`已生成 ${completed.length} 张图像`}>
          <div className={cn('turn-image-gallery-layout mt-2', completed.length > 1 && 'has-thumbnails')}>
            <ImagePreviewButton
              key={selected.id}
              ref={triggerRef}
              image={selected.image!}
              label={`放大第 ${index + 1} 张生成图片`}
              alt={`本轮生成图片 ${index + 1}`}
              fit="contain"
              onClick={() => setPreviewIndex(index)}
              className="relative flex aspect-square w-full min-w-0 items-center justify-center overflow-hidden rounded-2xl border border-border/75 bg-secondary/35 shadow-2xs transition-[border-color,box-shadow] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none hover:border-foreground/25 hover:shadow-xs cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            />
            {completed.length > 1 && (
              <div className="relative min-h-0">
                <div ref={thumbnailsRef} className="turn-image-thumbnails" aria-label="选择生成的图片">
                  {completed.map((item, imageIndex) => (
                    <ImagePreviewButton
                      key={item.id}
                      ref={selected.id === item.id ? selectedThumbnailRef : undefined}
                      image={item.image!}
                      label={`查看第 ${imageIndex + 1} 张生成图片`}
                      alt={`生成图片 ${imageIndex + 1} 的缩略图`}
                      aria-pressed={selected.id === item.id}
                      onClick={() => setSelectedId(item.id)}
                      className={cn(
                        'aspect-square w-full shrink-0 overflow-hidden rounded-xl border border-border/60 bg-secondary/40 cursor-pointer transition-[border-color,opacity] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                        selected.id === item.id
                          ? 'ring-2 ring-primary ring-offset-2 ring-offset-background'
                          : 'hover:opacity-80',
                      )}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
          {previewIndex !== undefined && (
            <MessageImageViewer
              images={images}
              activeIndex={previewIndex}
              onActiveIndexChange={setPreviewIndex}
              triggerRef={triggerRef}
            />
          )}
        </ImageDisclosure>
      )}
      <div className="flex flex-wrap gap-3">
        {generations
          .filter((item) => !item.image)
          .map((item) => {
            const running = item.status === 'running' && isLive
            const label = running
              ? isPaused
                ? '已暂停等待'
                : item.editing
                  ? '正在编辑图片'
                  : '正在生成图片'
              : item.status === 'running'
                ? '图片生成已中断'
                : '未返回可预览图片'
            return (
              <div
                key={item.id}
                className="image-generation-placeholder relative mt-2 flex aspect-square w-56 max-w-full flex-col justify-end overflow-hidden rounded-2xl border border-border/60 bg-secondary/40 p-4"
                aria-busy={running && !isPaused}
                data-running={running && !isPaused}
              >
                <div className="image-generation-dots" aria-hidden="true" />
                <span
                  role="status"
                  className={
                    running && !isPaused
                      ? 'sr-only'
                      : 'relative ml-auto rounded-full border border-border bg-background px-3 py-1.5 text-xs text-foreground'
                  }
                >
                  {label}
                </span>
              </div>
            )
          })}
      </div>
    </section>
  )
}
