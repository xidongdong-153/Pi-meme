import * as React from 'react'
import { Check, Copy, ExternalLink, Globe, ScanEye } from 'lucide-react'
import type { FileCodeReference } from '@pi-meme/contracts/file-references'
import type { LinkPreview } from '@pi-meme/contracts/link-preview'
import type { SessionRef } from '@pi-meme/contracts/app-host'
import { Button } from '@pi-meme/ui/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '@pi-meme/ui/components/ui/context-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { cn } from '@pi-meme/ui/lib/utils'

export const MarkdownLinkContext = React.createContext<{
  loadPreview?: (url: string) => Promise<LinkPreview>
  openFile?: (
    path: string,
    location?: {
      line?: string
      column?: string
      session?: SessionRef
      targetGroup?: 'active' | 'other' | 'left' | 'right'
    },
  ) => Promise<void>
  openFileReference?: (
    reference: FileCodeReference,
    options?: { targetGroup?: 'other' | 'right' },
  ) => Promise<void> | void
}>({})
export const MarkdownWorkingDirectoryContext = React.createContext<string | undefined>(undefined)
export const MarkdownFileSessionContext = React.createContext<SessionRef | undefined>(undefined)

export function fileLinkTarget(href: string, cwd?: string) {
  if (!href || href.startsWith('#') || /^(?:https?:)?\/\//i.test(href)) return null
  const windows = /^[a-z]:[\\/]/i.test(href)
  const withoutLocation = href.replace(/:\d+(?::\d+)?$/, '')
  const fileWithLine = withoutLocation !== href && /[\\/.]/.test(withoutLocation)
  if (!windows && !fileWithLine && /^[a-z][\w+.-]*:/i.test(href) && !href.startsWith('file:')) return null
  let path = href
  if (href.startsWith('file:')) {
    try {
      const url = new URL(href)
      if (url.hostname && url.hostname !== 'localhost') return null
      path = url.pathname.replace(/^\/(?=[a-z]:\/)/i, '') + url.hash
    } catch {
      return null
    }
  }
  const location = /(?::(\d+)(?::(\d+))?|#L(\d+)(?:C(\d+))?(?:-L?\d+)?)$/.exec(path)
  if (location) path = path.slice(0, location.index)
  try {
    path = decodeURIComponent(path)
  } catch {
    // 保留不完整的 URI 编码，流式输出不应导致正文崩溃。
  }
  if (!path || /[\r\n\0]/.test(path) || (!/^[a-z]:[\\/]/i.test(path) && /^[a-z][\w+.-]*:/i.test(path))) return null
  if (cwd && !/^(?:\/|~\/|[a-z]:[\\/])/i.test(path)) path = `${cwd.replace(/[\\/]$/, '')}/${path}`
  const line = location?.[1] ?? location?.[3]
  const column = location?.[2] ?? location?.[4]
  return { path, line, column, label: `${path}${line ? `（第 ${line} 行${column ? `，第 ${column} 列` : ''}）` : ''}` }
}

function FileLink({ href, children, title }: { href: string; children: React.ReactNode; title?: string }) {
  const cwd = React.useContext(MarkdownWorkingDirectoryContext)
  const { openFile } = React.useContext(MarkdownLinkContext)
  const session = React.useContext(MarkdownFileSessionContext)
  const target = fileLinkTarget(href, cwd)!
  const description = [title, target.label, openFile ? '在标签页中打开' : '复制路径'].filter(Boolean).join('。')
  const [status, setStatus] = React.useState<{ message: string; failed?: boolean }>()
  const activate = async (opener?: typeof openFile, targetGroup?: 'other' | 'right') => {
    setStatus(undefined)
    try {
      if (opener)
        await opener(target.path, {
          line: target.line,
          column: target.column,
          session,
          ...(targetGroup ? { targetGroup } : {}),
        })
      else {
        await navigator.clipboard.writeText(
          target.path + (target.line ? `:${target.line}${target.column ? `:${target.column}` : ''}` : ''),
        )
        setStatus({ message: '路径已复制' })
      }
    } catch (cause) {
      const message = opener ? (cause instanceof Error && cause.message) || '无法打开文件' : '复制路径失败，请重试'
      setStatus({ message, failed: true })
    }
  }
  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <button
            type="button"
            className="pi-link pi-file-link"
            aria-description={description}
            onClick={(event) => void activate(openFile, event.altKey ? 'other' : undefined)}
            onBlur={() => setStatus((previous) => (previous?.failed ? previous : undefined))}
          >
            {children}
            {target.line && !String(children).includes(target.line) ? (
              <span className="pi-link-location">（第 {target.line} 行）</span>
            ) : null}
          </button>
        </ContextMenuTrigger>
        <ContextMenuContent aria-label="文件链接" className="max-w-[min(32rem,calc(100vw-24px))]">
          <div className="px-2.5 py-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {title ? <span className="block">{title}</span> : null}
            <span className="font-mono">{target.label}</span>
          </div>
          {openFile && (
            <ContextMenuItem onSelect={() => void activate(openFile, 'right')}>在右侧组打开</ContextMenuItem>
          )}
          <ContextMenuItem onSelect={() => void activate()}>
            <Copy aria-hidden="true" />
            复制路径
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      <span
        role="status"
        className={
          status
            ? cn('ml-1 text-xs [overflow-wrap:anywhere]', status.failed ? 'text-destructive' : 'text-muted-foreground')
            : 'sr-only'
        }
      >
        {status?.message}
      </span>
    </>
  )
}

function Github({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 .5a12 12 0 0 0-3.79 23.38c.6.11.82-.26.82-.58v-2.23c-3.34.73-4.04-1.42-4.04-1.42-.55-1.39-1.33-1.76-1.33-1.76-1.09-.75.08-.73.08-.73 1.2.08 1.84 1.23 1.84 1.23 1.07 1.83 2.81 1.3 3.5.99.11-.78.42-1.3.76-1.6-2.66-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.23-3.22-.12-.3-.53-1.52.12-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.29-1.55 3.3-1.23 3.3-1.23.65 1.66.24 2.88.12 3.18.77.84 1.23 1.91 1.23 3.22 0 4.61-2.81 5.62-5.49 5.92.43.37.82 1.1.82 2.22v3.31c0 .32.22.7.83.58A12 12 0 0 0 12 .5Z" />
    </svg>
  )
}

function PreviewImage({ src, className }: { src: string; className: string }) {
  const [failed, setFailed] = React.useState(false)
  return failed ? null : (
    <img src={src} alt="" referrerPolicy="no-referrer" className={className} onError={() => setFailed(true)} />
  )
}

function WebLink({ href, children, title }: { href: string; children: React.ReactNode; title?: string }) {
  const { loadPreview } = React.useContext(MarkdownLinkContext)
  const [open, setOpen] = React.useState(false)
  const [result, setResult] = React.useState<{ data?: LinkPreview; failed?: boolean }>()
  const [copyStatus, setCopyStatus] = React.useState<'copied' | 'failed'>()
  const url = new URL(href.startsWith('//') ? `https:${href}` : href)
  const github = url.hostname === 'github.com'
  React.useEffect(() => {
    if (!open || !loadPreview || result) return
    let active = true
    void loadPreview(url.href).then(
      (data) => {
        if (active) setResult({ data })
      },
      () => {
        if (active) setResult({ failed: true })
      },
    )
    return () => {
      active = false
    }
  }, [open, loadPreview, result, url.href])
  const data = result?.data
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setResult((previous) => (previous?.failed ? undefined : previous))
        setOpen(next)
      }}
    >
      <a href={href} target="_blank" rel="noopener noreferrer" className="pi-link" aria-description={title}>
        {github ? <Github aria-hidden="true" className="pi-link-icon" /> : null}
        {children}
      </a>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ms-0.5 size-6 align-middle text-muted-foreground [&_svg]:size-3.5"
          aria-label="预览链接"
          aria-description={url.href}
        >
          <ScanEye aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        collisionPadding={12}
        className="pi-link-preview"
        aria-label="链接预览"
      >
        <div className="pi-link-preview-header">
          {data?.icon ? (
            <PreviewImage key={data.icon} src={data.icon} className="pi-link-site-icon" />
          ) : github ? (
            <Github aria-hidden="true" />
          ) : (
            <Globe aria-hidden="true" />
          )}
          <span className="pi-link-domain">{url.hostname}</span>
          <a href={href} target="_blank" rel="noopener noreferrer" className="pi-link-preview-open">
            打开 <ExternalLink aria-hidden="true" />
          </a>
        </div>
        {data?.image ? <PreviewImage key={data.image} src={data.image} className="pi-link-cover" /> : null}
        <div className="pi-link-preview-body" aria-busy={Boolean(!result && loadPreview)}>
          <p className="pi-link-preview-title">{data?.title || title || children}</p>
          {data?.description ? <p className="pi-link-preview-description">{data.description}</p> : null}
          {!result && loadPreview ? (
            <p className="pi-link-preview-description" role="status">
              正在读取网页预览…
            </p>
          ) : null}
          {result?.failed ? (
            <div className="pi-link-preview-error" role="status">
              <span>网页预览加载失败</span>
              <button type="button" className="pi-link-preview-retry" onClick={() => setResult(undefined)}>
                重试
              </button>
            </div>
          ) : null}
          <p role="status" className={copyStatus === 'failed' ? 'mt-1 text-xs text-destructive' : 'sr-only'}>
            {copyStatus === 'failed' ? '复制链接失败，请重试' : copyStatus === 'copied' ? '链接已复制' : null}
          </p>
          <div className="pi-link-preview-address">
            <span>{url.href}</span>
            <button
              type="button"
              aria-label={copyStatus === 'copied' ? '链接已复制' : '复制链接'}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(href)
                  setCopyStatus('copied')
                } catch {
                  setCopyStatus('failed')
                }
              }}
            >
              {copyStatus === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            </button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}

export function MarkdownLink({ href, children, title }: { href?: string; children: React.ReactNode; title?: string }) {
  if (!href) return <>{children}</>
  if (fileLinkTarget(href))
    return (
      <FileLink key={href} href={href} title={title}>
        {children}
      </FileLink>
    )
  if (/^(?:https?:)?\/\//i.test(href)) {
    if (!URL.canParse(href.startsWith('//') ? `https:${href}` : href)) return <>{children}</>
    return (
      <WebLink key={href} href={href} title={title}>
        {children}
      </WebLink>
    )
  }
  return (
    <a href={href} className="pi-link" aria-description={title}>
      {children}
    </a>
  )
}
