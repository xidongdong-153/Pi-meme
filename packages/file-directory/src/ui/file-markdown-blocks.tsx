import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react'
import {
  AlertTriangle,
  ChevronRight,
  ExternalLink,
  Film,
  ImageOff,
  Info,
  Lightbulb,
  ListTree,
  Loader2,
  Maximize2,
  MessageSquareWarning,
  Music,
  OctagonAlert,
  RefreshCw,
} from 'lucide-react'
import type { ExtraProps } from 'react-markdown'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@pi-meme/ui/components/ui/collapsible'
import { Dialog, DialogContent, DialogTitle } from '@pi-meme/ui/components/ui/dialog'
import { normalizeExternalImageUrl, parseMediaDimensions } from '@pi-meme/ui/lib/markdown-html'
import { useAppAppearance } from '@pi-meme/ui/lib/use-app-appearance'
import { cn } from '@pi-meme/ui/lib/utils'
import { isNotFoundError } from './file-store'
import {
  classifyMarkdownLink,
  type FrontmatterEntry,
  type FrontmatterScalar,
  type MarkdownAlertType,
  type TocHeading,
} from './markdown-utils'

export const MarkdownInsideAnchorContext = createContext(false)
export const MarkdownInlineRowContext = createContext(false)

interface HastChildNode {
  type?: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: HastChildNode[]
}

function isAsciiWhitespace(char: string): boolean {
  return char === ' ' || char === '\t' || char === '\n' || char === '\f' || char === '\r'
}

function extractFirstSrcSetUrl(rawSrcSet: unknown): string | undefined {
  const input = Array.isArray(rawSrcSet) ? rawSrcSet.join(', ') : typeof rawSrcSet === 'string' ? rawSrcSet : ''
  const trimmed = input.trim()
  if (!trimmed) return undefined

  let i = 0
  const len = trimmed.length
  while (i < len && (isAsciiWhitespace(trimmed[i]) || trimmed[i] === ',')) {
    i += 1
  }
  if (i >= len) return undefined

  const start = i
  const isData = trimmed.slice(i, i + 5).toLowerCase() === 'data:'
  if (isData) {
    while (i < len && !isAsciiWhitespace(trimmed[i])) {
      i += 1
    }
    let end = i
    while (end > start && trimmed[end - 1] === ',') {
      end -= 1
    }
    return trimmed.slice(start, end) || undefined
  }
  while (i < len && !isAsciiWhitespace(trimmed[i]) && trimmed[i] !== ',') {
    i += 1
  }
  return trimmed.slice(start, i) || undefined
}

function mediaLabelFromUrl(url: string, fallback: string): string {
  try {
    const parsed = new URL(url)
    const segment = parsed.pathname.split('/').filter(Boolean).at(-1)
    if (segment) return decodeURIComponent(segment)
    return parsed.hostname || fallback
  } catch {
    return url.split('/').filter(Boolean).at(-1) || fallback
  }
}

function extractMediaSourceFromHast(
  directSrc: string | undefined,
  node: ExtraProps['node'],
): { src?: string; type?: string } {
  if (typeof directSrc === 'string' && directSrc.trim()) {
    return { src: directSrc.trim() }
  }
  const children = (node?.children ?? []) as HastChildNode[]
  for (const child of children) {
    if (child.type === 'element' && child.tagName === 'source') {
      const rawSrc = child.properties?.src
      if (typeof rawSrc === 'string' && rawSrc.trim()) {
        return {
          src: rawSrc.trim(),
          type: typeof child.properties?.type === 'string' ? child.properties.type : undefined,
        }
      }
    }
  }
  return {}
}

function applyImageDimensions(
  dims: { width?: string; height?: string },
  options: { isPercentWidth: boolean; isWrappedByButton: boolean },
): { triggerStyle?: CSSProperties; imgStyle?: CSSProperties } {
  if (options.isPercentWidth && options.isWrappedByButton) {
    return {
      triggerStyle: { width: dims.width },
      imgStyle: {
        width: '100%',
        ...(dims.height ? { height: dims.height } : {}),
      },
    }
  }
  if (!dims.width && !dims.height) return {}
  return {
    imgStyle: {
      ...(dims.width ? { width: dims.width } : {}),
      ...(dims.height ? { height: dims.height } : {}),
    },
  }
}

function formatScalar(value: FrontmatterScalar): string {
  if (value === null) return '—'
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return String(value)
}

export function MarkdownFrontmatterCard({ entries }: { entries: FrontmatterEntry[] }) {
  const [open, setOpen] = useState(entries.length <= 5)

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="file-md-frontmatter">
      <CollapsibleTrigger asChild>
        <button type="button" className="file-md-card-trigger">
          <ChevronRight
            className={cn(
              'size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none',
              open && 'rotate-90',
            )}
          />
          <span className="font-medium text-foreground">Frontmatter</span>
          <span className="text-muted-foreground">{entries.length}</span>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="file-md-frontmatter-body">
        <dl className="file-md-fm-list">
          {entries.map((entry) => (
            <div key={entry.key} className="file-md-fm-row">
              <dt className="file-md-fm-key">{entry.key}</dt>
              <dd className="file-md-fm-value">
                {Array.isArray(entry.value) ? (
                  entry.value.length > 0 ? (
                    <span className="file-md-fm-tags">
                      {entry.value.map((item, idx) => (
                        <span key={`${entry.key}-${idx}`} className="file-md-fm-tag">
                          {formatScalar(item)}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )
                ) : entry.value === null ? (
                  <span className="text-muted-foreground">—</span>
                ) : (
                  <span>{formatScalar(entry.value)}</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function MarkdownToc({ headings, onNavigate }: { headings: TocHeading[]; onNavigate: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const minLevel = useMemo(() => Math.min(...headings.map((item) => item.level)), [headings])

  if (headings.length < 2) return null

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="file-md-toc">
      <CollapsibleTrigger asChild>
        <button type="button" className="file-md-card-trigger">
          <ListTree className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="font-medium text-foreground">目录</span>
          <span className="text-muted-foreground">{headings.length}</span>
          <ChevronRight
            className={cn(
              'ml-auto size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none',
              open && 'rotate-90',
            )}
          />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="file-md-toc-body">
        <nav aria-label="文档目录">
          <ul className="file-md-toc-list">
            {headings.map((heading) => {
              const depth = Math.max(0, heading.level - minLevel)
              return (
                <li key={heading.id} className="file-md-toc-item" style={{ paddingLeft: `${depth * 12}px` }}>
                  <button type="button" className="file-md-toc-link" onClick={() => onNavigate(heading.id)}>
                    {heading.text}
                  </button>
                </li>
              )
            })}
          </ul>
        </nav>
      </CollapsibleContent>
    </Collapsible>
  )
}

const ALERT_META: Record<MarkdownAlertType, { label: string; icon: typeof Info }> = {
  note: { label: 'Note', icon: Info },
  tip: { label: 'Tip', icon: Lightbulb },
  important: { label: 'Important', icon: MessageSquareWarning },
  warning: { label: 'Warning', icon: AlertTriangle },
  caution: { label: 'Caution', icon: OctagonAlert },
}

export function MarkdownAlert({ type, children }: { type: MarkdownAlertType; children: ReactNode }) {
  const { label, icon: Icon } = ALERT_META[type]
  return (
    <div role="note" className={`file-md-alert file-md-alert-${type}`}>
      <div className="file-md-alert-title">
        <Icon className="file-md-alert-icon" aria-hidden="true" />
        <span>{label}</span>
      </div>
      <div className="file-md-alert-body">{children}</div>
    </div>
  )
}

export function MarkdownTable({ node, className, ...props }: ComponentPropsWithoutRef<'table'> & ExtraProps) {
  const [fullscreen, setFullscreen] = useState(false)
  const layout = node?.properties['data-layout']
  const compact = layout === 'compact'
  const isHtmlLayout = layout === 'html'
  const table = <table {...props} className={cn('file-md-table', className)} />

  if (isHtmlLayout) {
    return <div className="file-md-table-wrapper file-md-table-wrapper-html">{table}</div>
  }

  return (
    <div className={cn('group/table relative my-3', compact && 'flex items-start gap-1')}>
      <button
        type="button"
        aria-label="全屏查看表格"
        onClick={() => setFullscreen(true)}
        className={cn(
          'z-10 inline-flex size-7 items-center justify-center rounded-lg bg-background/85 text-muted-foreground opacity-0 shadow-2xs backdrop-blur-xs transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover/table:opacity-100',
          compact ? 'order-last shrink-0' : 'absolute right-1 top-1',
        )}
      >
        <Maximize2 className="size-3.5" />
      </button>
      <div className="file-md-table-wrapper">{table}</div>
      {fullscreen && (
        <Dialog open onOpenChange={setFullscreen}>
          <DialogContent
            aria-describedby={undefined}
            className="flex h-[88dvh] max-h-none w-[calc(100vw-16px)] max-w-5xl flex-col gap-0 overflow-hidden rounded-2xl p-0"
            closeButtonProps={{
              'aria-label': '关闭全屏表格',
              className:
                'right-3 top-2.5 inline-flex size-9 items-center justify-center rounded-xl text-muted-foreground opacity-100 active:bg-secondary active:text-foreground',
            }}
          >
            <div className="flex shrink-0 items-center border-b border-border/60 py-3 pl-4 pr-14">
              <DialogTitle className="text-sm font-medium">表格视图</DialogTitle>
            </div>
            <div className="file-markdown file-md-table-viewport min-h-0 flex-1 overflow-auto p-4">{table}</div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

export interface MarkdownImageProps {
  src?: string
  alt?: string
  title?: string
  width?: number | string
  height?: number | string
  align?: string
  filePath: string
  loadImage?: (relativePath: string) => Promise<string>
  imageCache: Map<string, string>
  onOpenLightbox: (src: string, alt: string | undefined, trigger: HTMLElement | null) => void
}

export function MarkdownImage({
  src,
  alt,
  title,
  width,
  height,
  align,
  filePath,
  loadImage,
  imageCache,
  onOpenLightbox,
}: MarkdownImageProps) {
  const insideAnchor = useContext(MarkdownInsideAnchorContext)
  const inInlineRow = useContext(MarkdownInlineRowContext)
  const classified = useMemo(() => classifyMarkdownLink(src, filePath), [src, filePath])
  const dims = useMemo(() => parseMediaDimensions(width, height), [width, height])
  const isPercentWidth = typeof dims.width === 'string' && dims.width.endsWith('%')
  const isInline = insideAnchor || inInlineRow
  const isBorderless = insideAnchor || (inInlineRow && !isPercentWidth)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [retryCount, setRetryCount] = useState(0)

  const workspacePath = classified.kind === 'workspace' ? classified.path : null
  const cachedSrc = workspacePath ? imageCache.get(workspacePath) : undefined

  const [workspaceState, setWorkspaceState] = useState<{
    path: string | null
    status: 'idle' | 'loading' | 'loaded' | 'missing' | 'error'
    dataUrl?: string
    error?: string
  }>(() =>
    cachedSrc
      ? { path: workspacePath, status: 'loaded', dataUrl: cachedSrc }
      : { path: workspacePath, status: workspacePath ? 'loading' : 'idle' },
  )

  const [directError, setDirectError] = useState(false)

  useEffect(() => {
    setDirectError(false)
  }, [src, retryCount])

  useEffect(() => {
    if (!workspacePath) return
    const existing = imageCache.get(workspacePath)
    if (existing) {
      setWorkspaceState({ path: workspacePath, status: 'loaded', dataUrl: existing })
      return
    }
    if (!loadImage) {
      setWorkspaceState({ path: workspacePath, status: 'error', error: '当前环境不支持加载工作区图片' })
      return
    }

    let cancelled = false
    setWorkspaceState({ path: workspacePath, status: 'loading' })
    loadImage(workspacePath)
      .then((dataUrl) => {
        if (cancelled) return
        imageCache.set(workspacePath, dataUrl)
        setWorkspaceState({ path: workspacePath, status: 'loaded', dataUrl })
      })
      .catch((cause: unknown) => {
        if (cancelled) return
        if (isNotFoundError(cause)) {
          setWorkspaceState({ path: workspacePath, status: 'missing' })
          return
        }
        const message = cause instanceof Error ? cause.message : String(cause)
        setWorkspaceState({ path: workspacePath, status: 'error', error: message || '图片加载失败' })
      })

    return () => {
      cancelled = true
    }
  }, [workspacePath, loadImage, imageCache, retryCount])

  const renderImageElement = (
    resolvedSrc: string,
    opts: { key?: string; onError?: () => void; external?: boolean },
  ) => {
    const wrappedByButton = !insideAnchor
    const { triggerStyle, imgStyle } = applyImageDimensions(dims, {
      isPercentWidth,
      isWrappedByButton: wrappedByButton,
    })

    const imgEl = (
      <img
        key={opts.key}
        src={resolvedSrc}
        alt={alt ?? ''}
        title={insideAnchor ? title : undefined}
        style={imgStyle}
        data-inline={isInline ? 'true' : undefined}
        data-borderless={isBorderless ? 'true' : undefined}
        data-align={align || undefined}
        className="file-md-img"
        loading="lazy"
        decoding="async"
        referrerPolicy={opts.external ? 'no-referrer' : undefined}
        onError={opts.onError}
      />
    )

    if (!wrappedByButton) {
      return imgEl
    }

    const handleOpen = (event: MouseEvent<HTMLButtonElement>) => {
      event.preventDefault()
      event.stopPropagation()
      onOpenLightbox(resolvedSrc, alt, buttonRef.current)
    }

    return (
      <button
        ref={buttonRef}
        type="button"
        style={triggerStyle}
        data-inline={isInline ? 'true' : undefined}
        data-percent-width={isPercentWidth ? 'true' : undefined}
        className="file-md-img-trigger"
        aria-label={alt ? `放大查看图片：${alt}` : '放大查看图片'}
        title={title}
        onClick={handleOpen}
      >
        {imgEl}
      </button>
    )
  }

  if (classified.kind === 'invalid' || classified.kind === 'anchor') {
    return (
      <span className="file-md-img-status" role="img" aria-label={alt || '图片路径无效或已拦截'}>
        <ImageOff className="size-3.5 shrink-0" aria-hidden="true" />
        <span>{alt ? `图片已拦截：${alt}` : '图片路径无效或已拦截'}</span>
      </span>
    )
  }

  if (classified.kind === 'workspace') {
    const activeState =
      workspaceState.path === workspacePath
        ? workspaceState
        : cachedSrc
          ? { path: workspacePath, status: 'loaded' as const, dataUrl: cachedSrc }
          : { path: workspacePath, status: 'loading' as const }

    if (activeState.status === 'loading' || activeState.status === 'idle') {
      return (
        <span className="file-md-img-status ui-loading-delayed" role="status">
          <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
          <span>正在加载图片…</span>
        </span>
      )
    }

    if (activeState.status === 'missing') {
      return (
        <span className="file-md-img-status" role="img" aria-label={alt || '图片不可用'}>
          <ImageOff className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{alt || workspacePath}</span>
        </span>
      )
    }

    if (activeState.status === 'error' || !activeState.dataUrl) {
      return (
        <span className="file-md-img-status file-md-img-error" role="alert">
          <ImageOff className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{activeState.error || '图片加载失败'}</span>
          {loadImage && !insideAnchor && (
            <button
              type="button"
              className="file-md-img-retry"
              onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
                setRetryCount((count) => count + 1)
              }}
            >
              <RefreshCw className="size-3" aria-hidden="true" />
              <span>重试</span>
            </button>
          )}
        </span>
      )
    }

    return renderImageElement(activeState.dataUrl, { external: false })
  }

  // external or data URL
  const isExternal = classified.kind === 'external'
  const normalized = isExternal
    ? normalizeExternalImageUrl(classified.href)
    : { primarySrc: classified.href, originalSrc: classified.href, upgradedFromHttp: false }

  if (directError) {
    return (
      <span className="file-md-img-status file-md-img-error" role="alert">
        <ImageOff className="size-3.5 shrink-0" aria-hidden="true" />
        <span>
          {alt ? `图片加载失败：${alt}` : '图片加载失败'}
          {normalized.upgradedFromHttp ? '（已尝试升级为 HTTPS）' : ''}
        </span>
        {!insideAnchor && (
          <button
            type="button"
            className="file-md-img-retry"
            onClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
              setRetryCount((count) => count + 1)
            }}
          >
            <RefreshCw className="size-3" aria-hidden="true" />
            <span>重试</span>
          </button>
        )}
        {isExternal && !insideAnchor && (
          <a href={normalized.originalSrc} target="_blank" rel="noopener noreferrer" className="file-md-img-open-link">
            <ExternalLink className="size-3" aria-hidden="true" />
            <span>在浏览器中打开</span>
          </a>
        )}
      </span>
    )
  }

  return renderImageElement(normalized.primarySrc, {
    key: `${normalized.primarySrc}:${retryCount}`,
    external: isExternal,
    onError: () => setDirectError(true),
  })
}

export interface MarkdownPictureProps extends ExtraProps {
  filePath: string
  loadImage?: (relativePath: string) => Promise<string>
  imageCache: Map<string, string>
  onOpenLightbox: (src: string, alt: string | undefined, trigger: HTMLElement | null) => void
}

export function MarkdownPicture({ node, filePath, loadImage, imageCache, onOpenLightbox }: MarkdownPictureProps) {
  const appearance = useAppAppearance()
  const children = (node?.children ?? []) as HastChildNode[]
  const imgNode = children.find((child) => child.type === 'element' && child.tagName === 'img')
  const sources = children.filter((child) => child.type === 'element' && child.tagName === 'source')

  const matchRe =
    appearance === 'dark' ? /\(\s*prefers-color-scheme\s*:\s*dark\s*\)/i : /\(\s*prefers-color-scheme\s*:\s*light\s*\)/i
  const oppositeRe =
    appearance === 'dark' ? /\(\s*prefers-color-scheme\s*:\s*light\s*\)/i : /\(\s*prefers-color-scheme\s*:\s*dark\s*\)/i

  let selectedSrc: string | undefined
  for (const source of sources) {
    const media = typeof source.properties?.media === 'string' ? source.properties.media : ''
    if (matchRe.test(media)) {
      const candidate =
        extractFirstSrcSetUrl(source.properties?.srcSet ?? source.properties?.srcset) ??
        (typeof source.properties?.src === 'string' ? source.properties.src.trim() : undefined)
      if (candidate) {
        selectedSrc = candidate
        break
      }
    }
  }

  if (!selectedSrc) {
    const fallbackSrc =
      typeof imgNode?.properties?.src === 'string' && imgNode.properties.src.trim()
        ? imgNode.properties.src.trim()
        : undefined
    selectedSrc = fallbackSrc
  }

  if (!selectedSrc) {
    for (const source of sources) {
      const media = typeof source.properties?.media === 'string' ? source.properties.media : ''
      if (oppositeRe.test(media)) continue
      const candidate =
        extractFirstSrcSetUrl(source.properties?.srcSet ?? source.properties?.srcset) ??
        (typeof source.properties?.src === 'string' ? source.properties.src.trim() : undefined)
      if (candidate) {
        selectedSrc = candidate
        break
      }
    }
  }

  const alt = typeof imgNode?.properties?.alt === 'string' ? imgNode.properties.alt : undefined
  const title = typeof imgNode?.properties?.title === 'string' ? imgNode.properties.title : undefined
  const width = imgNode?.properties?.width as number | string | undefined
  const height = imgNode?.properties?.height as number | string | undefined
  const align = typeof imgNode?.properties?.align === 'string' ? imgNode.properties.align : undefined

  return (
    <MarkdownImage
      src={selectedSrc}
      alt={alt}
      title={title}
      width={width}
      height={height}
      align={align}
      filePath={filePath}
      loadImage={loadImage}
      imageCache={imageCache}
      onOpenLightbox={onOpenLightbox}
    />
  )
}

export interface MarkdownMediaProps {
  kind: 'video' | 'audio'
  src?: string
  poster?: string
  title?: string
  width?: number | string
  height?: number | string
  controls?: boolean
  loop?: boolean
  muted?: boolean
  preload?: 'none' | 'metadata' | 'auto'
  filePath: string
  node?: ExtraProps['node']
}

export function MarkdownMedia({
  kind,
  src,
  poster,
  title,
  width,
  height,
  loop,
  muted,
  preload,
  filePath,
  node,
}: MarkdownMediaProps) {
  const insideAnchor = useContext(MarkdownInsideAnchorContext)
  const resolved = useMemo(() => extractMediaSourceFromHast(src, node), [src, node])
  const classified = useMemo(() => classifyMarkdownLink(resolved.src, filePath), [resolved.src, filePath])
  const dims = useMemo(() => parseMediaDimensions(width, height), [width, height])
  const [failed, setFailed] = useState(false)
  const [retryCount, setRetryCount] = useState(0)

  useEffect(() => {
    setFailed(false)
  }, [resolved.src, retryCount])

  const Icon = kind === 'video' ? Film : Music
  const defaultTitle = kind === 'video' ? '视频媒体' : '音频媒体'

  if (classified.kind === 'invalid' || classified.kind === 'anchor' || classified.kind === 'data') {
    return (
      <div className="file-md-media-card file-md-media-card-error" role="status">
        <Icon className="file-md-media-card-icon" aria-hidden="true" />
        <div className="file-md-media-card-body">
          <div className="file-md-media-card-title">{title || defaultTitle}</div>
          <div className="file-md-media-card-subtitle">媒体地址无效或已拦截</div>
        </div>
      </div>
    )
  }

  if (classified.kind === 'workspace') {
    return (
      <div className="file-md-media-card" role="group" aria-label={title || classified.path}>
        <Icon className="file-md-media-card-icon" aria-hidden="true" />
        <div className="file-md-media-card-body">
          <div className="file-md-media-card-title">{title || classified.path}</div>
          <div className="file-md-media-card-subtitle">
            {classified.path} · 本地{kind === 'video' ? '视频' : '音频'}暂不支持内联播放
          </div>
        </div>
      </div>
    )
  }

  const normalized = normalizeExternalImageUrl(classified.href)
  const posterClassified = poster ? classifyMarkdownLink(poster, filePath) : null
  const normalizedPoster =
    posterClassified?.kind === 'external' ? normalizeExternalImageUrl(posterClassified.href).primarySrc : undefined
  const label = title || mediaLabelFromUrl(normalized.originalSrc, defaultTitle)

  if (failed) {
    return (
      <div className="file-md-media-card file-md-media-card-error" role="alert">
        <Icon className="file-md-media-card-icon" aria-hidden="true" />
        <div className="file-md-media-card-body">
          <div className="file-md-media-card-title">{label}</div>
          <div className="file-md-media-card-subtitle">
            {kind === 'video' ? '视频' : '音频'}加载失败
            {normalized.upgradedFromHttp ? '（已尝试升级为 HTTPS）' : ''}
          </div>
          <div className="file-md-media-card-actions">
            {!insideAnchor && (
              <button type="button" className="file-md-img-retry" onClick={() => setRetryCount((count) => count + 1)}>
                <RefreshCw className="size-3" aria-hidden="true" />
                <span>重试</span>
              </button>
            )}
            {!insideAnchor && (
              <a
                href={normalized.originalSrc}
                target="_blank"
                rel="noopener noreferrer"
                className="file-md-img-open-link"
              >
                <ExternalLink className="size-3" aria-hidden="true" />
                <span>在浏览器中打开</span>
              </a>
            )}
          </div>
        </div>
      </div>
    )
  }

  const safePreload = preload === 'none' ? 'none' : 'metadata'

  if (kind === 'audio') {
    return (
      <audio
        key={`${normalized.primarySrc}:${retryCount}`}
        src={normalized.primarySrc}
        title={title}
        controls
        loop={loop}
        muted={muted}
        preload={safePreload}
        className="file-md-audio"
        onError={() => setFailed(true)}
      />
    )
  }

  const videoStyle: CSSProperties | undefined =
    dims.width || dims.height
      ? {
          ...(dims.width ? { width: dims.width } : {}),
          ...(dims.height ? { height: dims.height } : {}),
        }
      : undefined

  return (
    <video
      key={`${normalized.primarySrc}:${retryCount}`}
      src={normalized.primarySrc}
      poster={normalizedPoster}
      title={title}
      style={videoStyle}
      controls
      playsInline
      loop={loop}
      muted={muted}
      preload={safePreload}
      className="file-md-video"
      onError={() => setFailed(true)}
    />
  )
}
