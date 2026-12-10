import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type MouseEvent,
  type ReactNode,
} from 'react'
import {
  AlertTriangle,
  ChevronRight,
  ImageOff,
  Info,
  Lightbulb,
  ListTree,
  Loader2,
  Maximize2,
  MessageSquareWarning,
  OctagonAlert,
  RefreshCw,
} from 'lucide-react'
import type { ExtraProps } from 'react-markdown'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@pi-meme/ui/components/ui/collapsible'
import { Dialog, DialogContent, DialogTitle } from '@pi-meme/ui/components/ui/dialog'
import { cn } from '@pi-meme/ui/lib/utils'
import {
  classifyMarkdownLink,
  type FrontmatterEntry,
  type FrontmatterScalar,
  type MarkdownAlertType,
  type TocHeading,
} from './markdown-utils'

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

export function MarkdownTable({ node, ...props }: ComponentPropsWithoutRef<'table'> & ExtraProps) {
  const [fullscreen, setFullscreen] = useState(false)
  const compact = node?.properties['data-layout'] === 'compact'
  const table = <table {...props} className="file-md-table" />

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
  filePath,
  loadImage,
  imageCache,
  onOpenLightbox,
}: MarkdownImageProps) {
  const classified = useMemo(() => classifyMarkdownLink(src, filePath), [src, filePath])
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [retryCount, setRetryCount] = useState(0)

  const workspacePath = classified.kind === 'workspace' ? classified.path : null
  const cachedSrc = workspacePath ? imageCache.get(workspacePath) : undefined

  const [workspaceState, setWorkspaceState] = useState<{
    path: string | null
    status: 'idle' | 'loading' | 'loaded' | 'error'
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
        const message = cause instanceof Error ? cause.message : String(cause)
        setWorkspaceState({ path: workspacePath, status: 'error', error: message || '图片加载失败' })
      })

    return () => {
      cancelled = true
    }
  }, [workspacePath, loadImage, imageCache, retryCount])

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
        <span className="file-md-img-status" role="status">
          <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
          <span>正在加载图片…</span>
        </span>
      )
    }

    if (activeState.status === 'error' || !activeState.dataUrl) {
      return (
        <span className="file-md-img-status file-md-img-error" role="alert">
          <ImageOff className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{activeState.error || '图片加载失败'}</span>
          {loadImage && (
            <button type="button" className="file-md-img-retry" onClick={() => setRetryCount((count) => count + 1)}>
              <RefreshCw className="size-3" aria-hidden="true" />
              <span>重试</span>
            </button>
          )}
        </span>
      )
    }

    const resolvedSrc = activeState.dataUrl
    const handleOpen = (event: MouseEvent<HTMLButtonElement>) => {
      event.preventDefault()
      event.stopPropagation()
      onOpenLightbox(resolvedSrc, alt, buttonRef.current)
    }

    return (
      <button
        ref={buttonRef}
        type="button"
        className="file-md-img-trigger"
        aria-label={alt ? `放大查看图片：${alt}` : '放大查看图片'}
        title={title}
        onClick={handleOpen}
      >
        <img src={resolvedSrc} alt={alt ?? ''} width={width} height={height} className="file-md-img" loading="lazy" />
      </button>
    )
  }

  // external or data URL
  if (directError) {
    return (
      <span className="file-md-img-status file-md-img-error" role="alert">
        <ImageOff className="size-3.5 shrink-0" aria-hidden="true" />
        <span>{alt ? `图片加载失败：${alt}` : '图片加载失败'}</span>
        <button type="button" className="file-md-img-retry" onClick={() => setRetryCount((count) => count + 1)}>
          <RefreshCw className="size-3" aria-hidden="true" />
          <span>重试</span>
        </button>
      </span>
    )
  }

  const handleOpenDirect = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.stopPropagation()
    onOpenLightbox(classified.href, alt, buttonRef.current)
  }

  return (
    <button
      ref={buttonRef}
      type="button"
      className="file-md-img-trigger"
      aria-label={alt ? `放大查看图片：${alt}` : '放大查看图片'}
      title={title}
      onClick={handleOpenDirect}
    >
      <img
        key={`${classified.href}:${retryCount}`}
        src={classified.href}
        alt={alt ?? ''}
        width={width}
        height={height}
        className="file-md-img"
        loading="lazy"
        onError={() => setDirectError(true)}
      />
    </button>
  )
}
