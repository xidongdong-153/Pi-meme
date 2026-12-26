import type { ChatUploadedFile } from '@pi-meme/contracts/chat-attachments'
import type { PiImage } from '@pi-meme/contracts/pi'
import { FileIcon } from '@pi-meme/ui/components/file-icon'
import { AttachmentPreview } from '../content/attachment-preview'
import { isImageLink, MessageImage } from '../content/message-image'

export function UserMessageAttachments({
  attachments,
  images,
}: {
  attachments: ChatUploadedFile[]
  images: Array<PiImage & { id?: string }>
}) {
  if (!attachments.length && !images.length) return null
  const imageAttachmentCount =
    images.length + attachments.filter((attachment) => isImageLink(encodeURIComponent(attachment.name))).length
  const imageVariant = imageAttachmentCount > 1 ? 'attachment-compact' : 'attachment'
  return (
    <div className="mb-2 flex max-w-full flex-wrap items-end justify-end gap-2" aria-label="消息附件">
      {images.length > 0 && <AttachmentPreview images={images} variant={imageVariant} className="my-0 justify-end" />}
      {attachments.map((attachment, index) =>
        isImageLink(encodeURIComponent(attachment.name)) ? (
          <MessageImage
            key={index}
            src={encodeURIComponent(attachment.path)}
            alt={attachment.name}
            variant={imageVariant}
            className="m-0"
          />
        ) : (
          <div
            key={index}
            className="flex min-h-16 w-28 max-w-full shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-secondary/50 text-foreground shadow-xs"
          >
            <div className="flex min-h-9 flex-1 items-center justify-center bg-background/70">
              <FileIcon path={attachment.name} className="size-6" />
            </div>
            <div className="flex min-h-6 items-center gap-1.5 bg-background/50 px-2 py-1 text-xs">
              <FileIcon path={attachment.name} className="size-3.5" />
              <span className="min-w-0 [overflow-wrap:anywhere]">{attachment.name}</span>
            </div>
          </div>
        ),
      )}
    </div>
  )
}
