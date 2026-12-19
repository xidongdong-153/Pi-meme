import { createHash } from 'node:crypto'
import { imageSize } from 'image-size'
import type { WorkspaceRef } from '@pi-meme/contracts/app-host'
import type { PiImage } from '@pi-meme/contracts/pi'
import { loadPiSdk } from '@pi-meme/pi-runtime/sdk/load'

const maxEncodedBytes = 192 * 1024
const thumbnails = new Map<string, PiImage>()
const pending = new Map<string, Promise<PiImage | undefined>>()
let lastResize: Promise<PiImage | undefined> | undefined

function needsThumbnail(bytes: Buffer, mimeType: string, maxSide: number) {
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'].includes(mimeType)) return false
  try {
    const { width, height, type } = imageSize(bytes)
    return (
      type &&
      ['png', 'jpg', 'webp', 'gif', 'bmp'].includes(type) &&
      width > 0 &&
      height > 0 &&
      width <= 16384 &&
      height <= 16384 &&
      width * height <= 32 * 1024 * 1024 &&
      (width > maxSide || height > maxSide || bytes.length * 4 >= maxEncodedBytes * 3)
    )
  } catch {
    return false
  }
}

/** 每次先按原规则鉴权并取到字节。同一会话内的重复内容只缩放一次，不缓存原图。 */
export async function imageThumbnail(
  root: WorkspaceRef,
  bytes: Buffer,
  mimeType: string,
  maxSide = 640,
): Promise<PiImage | undefined> {
  if (!needsThumbnail(bytes, mimeType, maxSide)) return
  const target = 'sessionId' in root ? ['session', root.sessionId] : ['project', root.projectId]
  const key = JSON.stringify([root.hostId, target, mimeType, maxSide, createHash('sha256').update(bytes).digest('hex')])
  const existing = thumbnails.get(key) ?? pending.get(key)
  if (existing) return existing

  // Pi #10695：macOS 的 Node 24 上，上一 Worker 退出时启动下一个可能导致进程退出。
  const request = (lastResize ?? Promise.resolve()).then(async (): Promise<PiImage | undefined> => {
    try {
      const { resizeImage } = await loadPiSdk()
      const result = await resizeImage(bytes, mimeType, {
        maxWidth: maxSide,
        maxHeight: maxSide,
        maxBytes: maxEncodedBytes,
      })
      if (result?.wasResized) return { type: 'image', mimeType: result.mimeType, data: result.data }
    } catch {
      // Worker 不支持的格式仍走原有浏览器预览和失败提示。
    }
  })
  pending.set(key, request)
  lastResize = request
  try {
    const image = await request
    if (image) {
      if (thumbnails.size >= 24) thumbnails.delete(thumbnails.keys().next().value!)
      thumbnails.set(key, image)
    }
    return image
  } finally {
    pending.delete(key)
    if (lastResize === request) lastResize = undefined
  }
}
