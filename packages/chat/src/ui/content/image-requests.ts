import * as React from 'react'
import { maxImagePreviewBytes, type FilePreview, type HostApi, type SessionRef } from '@pi-meme/contracts/app-host'
import type { PiImage, SessionImageRef } from '@pi-meme/contracts/pi'
import { imageSource } from '@pi-meme/ui/components/image-viewer'

type ImageSize = 'thumbnail' | undefined
export type MessageImageLoader = ((path: string, size?: ImageSize) => Promise<FilePreview>) & {
  scope?: SessionRef & { files: HostApi['files'] }
  readImage?: (image: SessionImageRef, size?: ImageSize) => Promise<PiImage>
}
export const MessageImageLoaderContext = React.createContext<MessageImageLoader | undefined>(undefined)

export function useMessageImageLoader(
  files: HostApi['files'],
  session: SessionRef | undefined | null,
  sessions?: HostApi['sessions'],
) {
  const hostId = session?.hostId
  const sessionId = session?.sessionId
  return React.useMemo<MessageImageLoader | undefined>(() => {
    if (!hostId || !sessionId) return undefined
    const ref = { hostId, sessionId }
    const load = (path: string, size?: ImageSize) => files.preview(ref, path, size)
    load.scope = { ...ref, files }
    if (sessions) load.readImage = (image: SessionImageRef, size?: ImageSize) => sessions.image(ref, image, size)
    return load
  }, [files, sessions, hostId, sessionId])
}

function imageLoadError(cause: unknown, relativePath: string) {
  const rawMessage = cause instanceof Error ? cause.message : ''
  const isAbsolute = /^(?:\/|[a-z]:[\\/]|\\\\)/i.test(relativePath)
  if (rawMessage.includes('越出工作目录和附件目录')) return '图片路径不在当前会话工作目录或附件目录内。'
  if (rawMessage.includes('越出附件目录')) return '图片路径越出附件目录。'
  if (rawMessage.includes('越出工作目录') || rawMessage.includes('必须是工作目录内的相对路径')) {
    return '图片路径越出当前会话工作目录。'
  }
  if (rawMessage.includes('只支持图片') || rawMessage.includes('只能预览普通文件')) {
    return '该文件不是可预览的图片。'
  }
  if (rawMessage.includes('目标 Host 无效')) return '无法连接图片所在设备。'
  if (rawMessage.includes('EACCES') || rawMessage.includes('EPERM')) return '没有读取该图片的系统权限。'
  return isAbsolute ? '图片不存在或无法读取。' : '图片不存在或无法读取，请确认路径相对于当前会话工作目录。'
}

type ImageTarget = string | SessionImageRef
type ImageResult = { url: string; error?: never } | { error: string; url?: never }
type Subscriber = (result: ImageResult) => void

async function readImage(loader: MessageImageLoader, target: ImageTarget, size: ImageSize): Promise<ImageResult> {
  try {
    if (typeof target !== 'string') {
      const image = await loader.readImage?.(target, size)
      return image?.data ? { url: imageSource(image) } : { error: '无法读取当前会话中的图片。' }
    }
    const preview = await loader(target, size)
    if (preview.kind === 'image' && preview.dataUrl) return { url: preview.dataUrl }
    if (preview.kind === 'unsupported' && preview.reason === 'too-large') {
      return { error: `图片超过 ${Math.round(maxImagePreviewBytes / (1024 * 1024))} MiB，无法预览。` }
    }
    return { error: '该文件不是可预览的图片。' }
  } catch (cause) {
    return { error: typeof target === 'string' ? imageLoadError(cause, target) : '无法读取当前会话中的图片。' }
  }
}

const scopes = new WeakMap<object, number>()
let lastScope = 0

function requestKey(loader: MessageImageLoader, target: ImageTarget, size: ImageSize) {
  // 连接实例也参与隔离，避免重连到相同 Host ID 时命中上个客户端的缓存。
  const scope = loader.scope
  const client = scope?.files ?? loader
  if (!scopes.has(client)) scopes.set(client, ++lastScope)
  const source = typeof target === 'string' ? target : [target.entryId, target.revision, target.index]
  return JSON.stringify([scopes.get(client), scope?.hostId, scope?.sessionId, source, size])
}

// 只短暂复用小缩略图。原图和解码失败后的重试不从这里读取。
const thumbnails = new Map<string, { url: string; expires: number }>()
const maxThumbnails = 48
const maxThumbnailLength = 256 * 1024
const concurrency = 3
const pending = new Map<string, Set<Subscriber>>()
const queue: Array<{ key: string; start: () => Promise<void> }> = []
let running = 0

function drain() {
  while (running < concurrency && queue.length) {
    const work = queue.shift()!
    running++
    void work.start().finally(() => {
      running--
      drain()
    })
  }
}

export function subscribeImage(
  loader: MessageImageLoader,
  target: ImageTarget,
  size: ImageSize,
  retry: boolean,
  receive: Subscriber,
) {
  const key = requestKey(loader, target, size)
  const cached = thumbnails.get(key)
  if (cached) {
    thumbnails.delete(key)
    if (!retry && cached.expires > Date.now()) {
      thumbnails.set(key, cached)
      receive({ url: cached.url })
      return
    }
  }
  const subscribers = pending.get(key) ?? new Set<Subscriber>()
  subscribers.add(receive)
  if (!pending.has(key)) {
    pending.set(key, subscribers)
    const work = {
      key,
      async start() {
        const result = await readImage(loader, target, size)
        pending.delete(key)
        if (!subscribers.size) return
        if (size === 'thumbnail' && result.url && result.url.length <= maxThumbnailLength) {
          if (thumbnails.size >= maxThumbnails) thumbnails.delete(thumbnails.keys().next().value!)
          thumbnails.set(key, { url: result.url, expires: Date.now() + 30_000 })
        }
        for (const subscriber of subscribers) subscriber(result)
      },
    }
    if (size === 'thumbnail') queue.push(work)
    else queue.unshift(work)
    drain()
  }
  return () => {
    subscribers.delete(receive)
    if (subscribers.size || pending.get(key) !== subscribers) return
    // 已发出的 RPC 仍占用并发名额，可供再次进入视口时复用。
    const index = queue.findIndex((work) => work.key === key)
    if (index >= 0) {
      queue.splice(index, 1)
      pending.delete(key)
    }
  }
}
