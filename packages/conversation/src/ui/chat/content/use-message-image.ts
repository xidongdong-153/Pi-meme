import * as React from 'react'
import type { PiImage } from '@pi-meme/contracts/pi'
import { imageSource } from '@pi-meme/ui/components/image-viewer'
import { usePresentationActive } from '../conversation/retained-disclosure'
import { MessageImageLoaderContext, subscribeImage } from './image-requests'
import { fileLinkTarget } from './markdown-link'

export const ImageDisclosureContext = React.createContext(true)
export type MessageImageSource = string | PiImage

const observers = new WeakMap<Element, (near: boolean) => void>()
let observer: IntersectionObserver | undefined

function useNearViewport(ref: React.RefObject<HTMLElement | null>) {
  const open = React.useContext(ImageDisclosureContext)
  const active = usePresentationActive() && open
  const [near, setNear] = React.useState(false)
  React.useEffect(() => {
    const element = ref.current
    if (!active || !element) return
    if (typeof IntersectionObserver !== 'function') {
      setNear(true)
      return
    }
    // 新版浏览器还为对话滚动容器与画廊缩略图列表留出预读距离。
    const options = { rootMargin: '320px 0px', scrollMargin: '320px 0px' }
    observer ??= new IntersectionObserver((entries) => {
      for (const entry of entries) observers.get(entry.target)?.(entry.isIntersecting)
    }, options)
    observers.set(element, setNear)
    observer.observe(element)
    return () => {
      observer?.unobserve(element)
      observers.delete(element)
      setNear(false)
    }
  }, [ref, active])
  return active && near
}

export function isRemoteImage(image: MessageImageSource) {
  return typeof image === 'string' && /^(?:https?:)?\/\//i.test(image)
}

function localImagePath(src: string) {
  const path = src.split(/[?#]/, 1)[0]
  try {
    return path.startsWith('file:') ? (fileLinkTarget(path)?.path ?? path) : decodeURIComponent(path)
  } catch {
    return path
  }
}

export function useMessageImage(image: MessageImageSource | undefined, size?: 'thumbnail') {
  const loader = React.useContext(MessageImageLoaderContext)
  const [attempt, setAttempt] = React.useState(0)
  const retrying = React.useRef(false)
  const target = React.useMemo(() => {
    if (typeof image === 'string') return isRemoteImage(image) ? undefined : localImagePath(image)
    return image?.data ? undefined : image?.previewRef
  }, [image])
  const request = React.useMemo(
    () => (target === undefined ? undefined : { target, loader, size, attempt }),
    [target, loader, size, attempt],
  )
  const [result, setResult] = React.useState<{ request: typeof request; url?: string; error?: string }>()
  if (result && result.request !== request) setResult(undefined)
  React.useEffect(() => {
    if (!request?.loader) return
    const retry = retrying.current
    retrying.current = false
    return subscribeImage(request.loader, request.target, request.size, retry, (value) =>
      setResult({ request, ...value }),
    )
  }, [request])

  const retry = () => {
    retrying.current = true
    setAttempt((value) => value + 1)
  }
  const inline = React.useMemo(() => {
    if (request || image === undefined) return undefined
    return typeof image === 'string' ? image : image.data ? imageSource(image) : undefined
  }, [request, image])
  const error =
    request && !loader
      ? '当前内容没有可用的会话文件读取器。'
      : image !== undefined && !request && !inline
        ? '图片加载失败'
        : result?.error
  return { url: inline ?? result?.url, error, retry, attempt }
}

export function useImageThumbnail(image: MessageImageSource, ref: React.RefObject<HTMLElement | null>) {
  const near = useNearViewport(ref)
  const { url, error, retry, attempt } = useMessageImage(near ? image : undefined, 'thumbnail')
  const [decoded, setDecoded] = React.useState<{ url: string; failed: boolean }>()
  if (decoded && decoded.url !== url) setDecoded(undefined)
  return {
    error: error || (decoded?.failed ? '图片加载失败' : undefined),
    loaded: Boolean(decoded && !decoded.failed),
    retry: () => {
      setDecoded(undefined)
      retry()
    },
    attempt,
    img: url
      ? {
          src: url,
          loading: 'lazy' as const,
          decoding: 'async' as const,
          referrerPolicy: 'no-referrer' as const,
          onLoad: () => setDecoded({ url, failed: false }),
          onError: () => setDecoded({ url, failed: true }),
        }
      : undefined,
  }
}
