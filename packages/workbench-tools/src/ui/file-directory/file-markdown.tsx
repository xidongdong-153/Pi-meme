import {
  Children,
  createContext,
  isValidElement,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type CSSProperties,
  type MouseEvent,
  type MutableRefObject,
  type ReactNode,
} from 'react'
import Markdown, { type Components, type ExtraProps } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { CodeBlock } from '@pi-meme/ui/components/code-block'
import { ImageViewer, type PreviewImage } from '@pi-meme/ui/components/image-viewer'
import { MermaidBlock } from '@pi-meme/ui/components/mermaid-block'
import {
  createRichMarkdownRehypePlugins,
  createRichMarkdownUrlTransform,
  MARKDOWN_CLOBBER_PREFIX,
  stripMarkdownClobberPrefix,
  type HastElementLike,
} from '@pi-meme/ui/lib/markdown-html'
import { cn } from '@pi-meme/ui/lib/utils'
import {
  MarkdownAlert,
  MarkdownFrontmatterCard,
  MarkdownImage,
  MarkdownInlineRowContext,
  MarkdownInsideAnchorContext,
  MarkdownMedia,
  MarkdownPicture,
  MarkdownTable,
} from './file-markdown-blocks'
import { FileOutlineSidebar } from './file-outline'
import {
  classifyMarkdownLink,
  extractReactNodeText,
  extractTocHeadings,
  parseFrontmatter,
  parseMarkdownAlert,
  slugifyHeading,
} from './markdown-utils'

interface HastChildLike {
  type?: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastChildLike[]
}

const MEDIA_TAGS = new Set(['img', 'picture', 'video', 'audio'])

function hastContainsMedia(node: HastChildLike | undefined): boolean {
  if (!node || !Array.isArray(node.children)) return false
  for (const child of node.children) {
    if (child.type === 'element' && child.tagName && MEDIA_TAGS.has(child.tagName)) return true
    if (child.type === 'element' && hastContainsMedia(child)) return true
  }
  return false
}

function isInlineImageRow(node: HastChildLike | undefined): boolean {
  if (!node || !Array.isArray(node.children)) return false
  let mediaCount = 0
  let hasNonWhitespaceText = false
  for (const child of node.children) {
    if (child.type === 'text') {
      if ((child.value ?? '').trim()) hasNonWhitespaceText = true
      continue
    }
    if (child.type !== 'element') continue
    if (child.tagName === 'img' || child.tagName === 'picture') {
      mediaCount += 1
      continue
    }
    if (child.tagName === 'a' && hastContainsMedia(child)) {
      mediaCount += 1
      continue
    }
  }
  return mediaCount > 1 || (mediaCount === 1 && hasNonWhitespaceText)
}

function firstNonWhitespaceHastChild(node: HastChildLike | undefined): HastChildLike | undefined {
  if (!node || !Array.isArray(node.children)) return undefined
  for (const child of node.children) {
    if (child.type === 'text' && !(child.value ?? '').trim()) continue
    return child
  }
  return undefined
}

function normalizeTableCellProps<T extends { style?: CSSProperties; vAlign?: string; align?: string }>(
  props: T & { valign?: string },
): {
  rest: Omit<T, 'style' | 'vAlign' | 'valign'>
  style: CSSProperties | undefined
} {
  const { vAlign, valign, style, ...rest } = props
  const resolvedVAlign = (vAlign ?? valign) as CSSProperties['verticalAlign'] | undefined
  const resolvedAlign = props.align as CSSProperties['textAlign'] | undefined
  if (!resolvedVAlign && !resolvedAlign) {
    return { rest, style }
  }
  return {
    rest,
    style: {
      ...(resolvedAlign ? { textAlign: resolvedAlign } : {}),
      ...(resolvedVAlign ? { verticalAlign: resolvedVAlign } : {}),
      ...style,
    },
  }
}

function fileMarkdownUrlTransform(url: string, key: string, node: Readonly<HastElementLike>): string {
  const lowerKey = key.toLowerCase()
  if (lowerKey === 'srcset') {
    return url
  }
  const trimmed = url.trim()
  if (!trimmed) return ''
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return ''
  }
  if (trimmed.startsWith('//')) return ''
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(trimmed)
  if (schemeMatch) {
    const protocol = `${schemeMatch[1].toLowerCase()}:`
    if (protocol === 'http:' || protocol === 'https:' || protocol === 'mailto:' || protocol === 'tel:') {
      return trimmed
    }
    if (
      lowerKey === 'src' &&
      node?.tagName === 'img' &&
      protocol === 'data:' &&
      /^data:image\/(?:png|jpeg|gif|webp|avif)[;,]/i.test(trimmed)
    ) {
      return trimmed
    }
    return ''
  }
  return trimmed
}

function inferMimeType(src: string): string {
  const dataMatch = /^data:([^;,]+)/i.exec(src)
  if (dataMatch) return dataMatch[1]
  if (/\.svg(?:$|[?#])/i.test(src)) return 'image/svg+xml'
  if (/\.webp(?:$|[?#])/i.test(src)) return 'image/webp'
  if (/\.gif(?:$|[?#])/i.test(src)) return 'image/gif'
  if (/\.jpe?g(?:$|[?#])/i.test(src)) return 'image/jpeg'
  return 'image/png'
}

function prefersReducedMotion(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.reducedMotion === 'true'
}

function escapeCssValue(value: string): string {
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(value) : value
}

function expandAncestorDetails(element: HTMLElement): void {
  let details = element.closest('details')
  while (details) {
    if (!details.open) details.open = true
    details = details.parentElement?.closest('details') ?? null
  }
}

function findElementByHash(container: HTMLElement, rawHash: string): HTMLElement | null {
  const clean = rawHash.replace(/^#/, '').trim()
  if (!clean) return null

  let decoded = clean
  try {
    decoded = decodeURIComponent(clean)
  } catch {
    decoded = clean
  }

  const unprefixedDecoded = stripMarkdownClobberPrefix(decoded)
  const unprefixedClean = stripMarkdownClobberPrefix(clean)
  const candidates = Array.from(
    new Set([decoded, unprefixedDecoded, clean, unprefixedClean, slugifyHeading(unprefixedDecoded)].filter(Boolean)),
  )

  for (const candidate of candidates) {
    const prefixed = `${MARKDOWN_CLOBBER_PREFIX}${candidate}`
    const escapedCandidate = escapeCssValue(candidate)
    const escapedPrefixed = escapeCssValue(prefixed)
    const selectors = [
      `#${escapedPrefixed}`,
      `#${escapedCandidate}`,
      `[data-heading-id="${escapedCandidate}"]`,
      `a[name="${escapedPrefixed}"]`,
      `a[name="${escapedCandidate}"]`,
    ]
    try {
      for (const selector of selectors) {
        const target = container.querySelector<HTMLElement>(selector)
        if (target) return target
      }
    } catch {
      const byId = container.querySelectorAll<HTMLElement>('[id], [data-heading-id], a[name]')
      for (const el of byId) {
        if (
          el.id === prefixed ||
          el.id === candidate ||
          el.dataset.headingId === candidate ||
          el.getAttribute('name') === prefixed ||
          el.getAttribute('name') === candidate
        ) {
          return el
        }
      }
    }
  }
  return null
}

function MarkdownPre({ children }: ComponentPropsWithoutRef<'pre'>) {
  const child = Children.toArray(children)[0]
  if (!isValidElement<ComponentPropsWithoutRef<'code'>>(child)) {
    return <pre className="file-md-pre">{children}</pre>
  }
  const language = /(?:^|\s)language-(\S+)/.exec(child.props.className ?? '')?.[1]
  const code = extractReactNodeText(child.props.children).replace(/\n$/, '')
  if (language?.toLowerCase() === 'mermaid') {
    return <MermaidBlock code={code} isStreaming={false} />
  }
  return <CodeBlock code={code} language={language} />
}

const remarkPlugins = [remarkGfm, remarkMath]
const TaskLineContext = createContext<number | undefined>(undefined)

function MarkdownTaskCheckbox({
  checked,
  disabled,
  line,
  canToggle,
  onToggleTask,
  ...rest
}: ComponentPropsWithoutRef<'input'> & {
  line?: number
  canToggle: boolean
  onToggleTask?: (lineNumber: number, checked: boolean) => void
}) {
  const contextLine = useContext(TaskLineContext)
  const resolvedLine = line ?? contextLine
  if (canToggle && onToggleTask && resolvedLine) {
    return (
      <input
        {...rest}
        type="checkbox"
        checked={Boolean(checked)}
        disabled={false}
        onChange={(event) => onToggleTask(resolvedLine, event.target.checked)}
        className={cn('cursor-pointer', rest.className)}
      />
    )
  }
  return <input {...rest} type="checkbox" checked={Boolean(checked)} disabled={disabled ?? true} />
}

export interface FileMarkdownProps {
  children: string
  filePath?: string
  initialHash?: string
  navigateToHash?: { id: string; seq: number }
  onHashHandled?: () => void
  loadImage?: (relativePath: string) => Promise<string>
  imageCache?: Map<string, string>
  onOpenFile?: (relativePath: string, hash?: string) => void
  initialScrollTop?: number
  onScrollTopChange?: (scrollTop: number) => void
  showOutlineSidebar?: boolean
  onCloseOutlineSidebar?: () => void
  onActiveHeadingChange?: (id: string) => void
  canToggleTasks?: boolean
  onToggleTask?: (lineNumber: number, checked: boolean) => void
  /** Exposes the scrollable markdown content element (excludes FileOutlineSidebar and overlays). */
  contentRef?: MutableRefObject<HTMLDivElement | null>
  /** Optional floating overlay anchored inside the markdown viewport (left of FileOutlineSidebar). */
  overlay?: ReactNode
}

export const FileMarkdown = memo(
  ({
    children,
    filePath = '',
    initialHash,
    navigateToHash,
    onHashHandled,
    loadImage,
    imageCache,
    onOpenFile,
    initialScrollTop = 0,
    onScrollTopChange,
    showOutlineSidebar = false,
    onCloseOutlineSidebar,
    onActiveHeadingChange,
    canToggleTasks = false,
    onToggleTask,
    contentRef,
    overlay,
  }: FileMarkdownProps) => {
    const containerRef = useRef<HTMLDivElement>(null)
    const fallbackImageCacheRef = useRef<Map<string, string>>(new Map())
    const activeImageCache = imageCache ?? fallbackImageCacheRef.current
    const lightboxTriggerRef = useRef<HTMLElement | null>(null)
    const [lightbox, setLightbox] = useState<{ src: string; alt?: string } | null>(null)
    const [activeHeadingId, setActiveHeadingId] = useState('')
    const scrollTopChangeRef = useRef(onScrollTopChange)
    scrollTopChangeRef.current = onScrollTopChange
    const activeHeadingChangeRef = useRef(onActiveHeadingChange)
    activeHeadingChangeRef.current = onActiveHeadingChange
    const activeHeadingRef = useRef('')

    useEffect(() => {
      if (!imageCache) fallbackImageCacheRef.current.clear()
    }, [loadImage, imageCache])

    const frontmatter = useMemo(() => parseFrontmatter(children), [children])
    const body = frontmatter ? frontmatter.body : children
    const bodyLineOffset = frontmatter?.bodyLineOffset ?? 0
    const tocHeadings = useMemo(() => extractTocHeadings(body), [body])

    const rehypePlugins = useMemo(() => createRichMarkdownRehypePlugins({ headingIds: true, katex: rehypeKatex }), [])
    const urlTransform = useMemo(() => createRichMarkdownUrlTransform(fileMarkdownUrlTransform), [])

    const scrollToHash = useCallback((hash: string) => {
      const container = containerRef.current
      if (!container) return false
      const target = findElementByHash(container, hash)
      if (!target) return false
      expandAncestorDetails(target)
      target.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'start',
      })
      return true
    }, [])

    useEffect(() => {
      if (!initialHash) return
      const frame = requestAnimationFrame(() => {
        scrollToHash(initialHash)
        onHashHandled?.()
      })
      return () => cancelAnimationFrame(frame)
    }, [initialHash, body, scrollToHash, onHashHandled])

    useEffect(() => {
      if (!navigateToHash?.id) return
      scrollToHash(navigateToHash.id)
    }, [navigateToHash, scrollToHash])

    // Restore per-tab scroll position when switching to a document (unless jumping to a hash).
    useEffect(() => {
      if (initialHash) return
      const container = containerRef.current
      if (!container) return
      const frame = requestAnimationFrame(() => {
        if (containerRef.current === container) {
          container.scrollTop = initialScrollTop
        }
      })
      return () => cancelAnimationFrame(frame)
    }, [filePath])

    // ScrollSpy + scroll position persistence.
    useEffect(() => {
      const container = containerRef.current
      if (!container) return

      const updateActiveHeading = () => {
        if (!tocHeadings.length) {
          if (activeHeadingRef.current !== '') {
            activeHeadingRef.current = ''
            setActiveHeadingId('')
            activeHeadingChangeRef.current?.('')
          }
          return
        }
        const containerTop = container.getBoundingClientRect().top
        const threshold = containerTop + 88
        let currentId = tocHeadings[0].id
        for (const heading of tocHeadings) {
          const el = findElementByHash(container, heading.id)
          if (!el) continue
          if (el.getBoundingClientRect().top <= threshold) {
            currentId = heading.id
          } else {
            break
          }
        }
        if (activeHeadingRef.current !== currentId) {
          activeHeadingRef.current = currentId
          setActiveHeadingId(currentId)
          activeHeadingChangeRef.current?.(currentId)
        }
      }

      const initFrame = requestAnimationFrame(updateActiveHeading)
      let rafId = 0
      const onScroll = () => {
        if (rafId) return
        rafId = requestAnimationFrame(() => {
          rafId = 0
          // 折叠或隐藏容器（clientHeight 为 0）时浏览器会把 scrollTop 归零并派发 scroll，忽略该非用户滚动。
          if (container.clientHeight === 0) return
          scrollTopChangeRef.current?.(container.scrollTop)
          updateActiveHeading()
        })
      }

      container.addEventListener('scroll', onScroll, { passive: true })
      return () => {
        cancelAnimationFrame(initFrame)
        if (rafId) cancelAnimationFrame(rafId)
        container.removeEventListener('scroll', onScroll)
      }
    }, [tocHeadings, filePath])

    const openLightbox = useCallback((src: string, alt: string | undefined, trigger: HTMLElement | null) => {
      lightboxTriggerRef.current = trigger
      setLightbox({ src, alt })
    }, [])

    const lightboxImages = useMemo<PreviewImage[]>(
      () =>
        lightbox
          ? [
              {
                type: 'image',
                data: lightbox.src,
                mimeType: inferMimeType(lightbox.src),
                id: lightbox.alt || lightbox.src,
              },
            ]
          : [],
      [lightbox],
    )

    const components = useMemo<Components>(
      () => ({
        pre: MarkdownPre,
        code({
          className,
          children: codeChildren,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'code'> & ExtraProps) {
          return (
            <code className={cn('file-md-inline-code', className)} {...props}>
              {codeChildren}
            </code>
          )
        },
        table({ node, ...props }: ComponentPropsWithoutRef<'table'> & ExtraProps) {
          return <MarkdownTable node={node} {...props} />
        },
        thead({
          className,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'thead'> & ExtraProps & { valign?: string }) {
          const { rest, style } = normalizeTableCellProps(props)
          return <thead {...rest} style={style} className={className} />
        },
        tbody({
          className,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'tbody'> & ExtraProps & { valign?: string }) {
          const { rest, style } = normalizeTableCellProps(props)
          return <tbody {...rest} style={style} className={className} />
        },
        tfoot({
          className,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'tfoot'> & ExtraProps & { valign?: string }) {
          const { rest, style } = normalizeTableCellProps(props)
          return <tfoot {...rest} style={style} className={className} />
        },
        tr({ className, node: _node, ...props }: ComponentPropsWithoutRef<'tr'> & ExtraProps & { valign?: string }) {
          const { rest, style } = normalizeTableCellProps(props)
          return <tr {...rest} style={style} className={className} />
        },
        th({ className, node: _node, ...props }: ComponentPropsWithoutRef<'th'> & ExtraProps & { valign?: string }) {
          const { rest, style } = normalizeTableCellProps(props)
          return <th {...rest} style={style} className={className} />
        },
        td({ className, node: _node, ...props }: ComponentPropsWithoutRef<'td'> & ExtraProps & { valign?: string }) {
          const { rest, style } = normalizeTableCellProps(props)
          return <td {...rest} style={style} className={className} />
        },
        blockquote({
          children: quoteChildren,
          className,
          node,
          ...props
        }: ComponentPropsWithoutRef<'blockquote'> & ExtraProps) {
          const firstChild = firstNonWhitespaceHastChild(node as HastChildLike | undefined)
          const alert =
            !firstChild || (firstChild.type === 'element' && firstChild.tagName === 'p')
              ? parseMarkdownAlert(quoteChildren)
              : null
          if (alert) {
            return <MarkdownAlert type={alert.type}>{alert.children}</MarkdownAlert>
          }
          return (
            <blockquote {...props} className={cn('file-md-blockquote', className)}>
              {quoteChildren}
            </blockquote>
          )
        },
        a({
          href,
          title,
          id,
          name,
          className,
          children: linkChildren,
          node,
          ...props
        }: ComponentPropsWithoutRef<'a'> & ExtraProps & { name?: string }) {
          const anchorNameProps = name ? ({ name } as ComponentPropsWithoutRef<'a'>) : undefined
          if (!href && (id || name)) {
            return (
              <a
                {...props}
                {...anchorNameProps}
                id={id}
                title={title}
                className={cn('file-md-anchor-target', className)}
              >
                {linkChildren}
              </a>
            )
          }
          const isMediaLink = hastContainsMedia(node as HastChildLike | undefined)
          const linkClass = cn('file-md-link', isMediaLink && 'file-md-media-link', className)
          const classified = classifyMarkdownLink(href, filePath)
          if (classified.kind === 'anchor') {
            const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
              event.preventDefault()
              scrollToHash(classified.hash)
            }
            return (
              <a
                {...props}
                {...anchorNameProps}
                id={id}
                href={classified.href}
                title={title}
                onClick={handleClick}
                className={linkClass}
              >
                <MarkdownInsideAnchorContext.Provider value={true}>{linkChildren}</MarkdownInsideAnchorContext.Provider>
              </a>
            )
          }
          if (classified.kind === 'workspace') {
            const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
              event.preventDefault()
              onOpenFile?.(classified.path, classified.hash)
            }
            return (
              <a
                {...props}
                {...anchorNameProps}
                id={id}
                href={classified.href}
                title={title ?? classified.path}
                onClick={handleClick}
                className={linkClass}
              >
                <MarkdownInsideAnchorContext.Provider value={true}>{linkChildren}</MarkdownInsideAnchorContext.Provider>
              </a>
            )
          }
          if (classified.kind === 'external') {
            return (
              <a
                {...props}
                {...anchorNameProps}
                id={id}
                href={classified.href}
                title={title}
                target="_blank"
                rel="noopener noreferrer"
                className={linkClass}
              >
                <MarkdownInsideAnchorContext.Provider value={true}>{linkChildren}</MarkdownInsideAnchorContext.Provider>
              </a>
            )
          }
          return (
            <span id={id} className="file-md-link-disabled" aria-disabled="true" title={title ?? '无效链接已禁用'}>
              {linkChildren}
            </span>
          )
        },
        img({
          src,
          alt,
          title,
          width,
          height,
          align,
        }: ComponentPropsWithoutRef<'img'> & ExtraProps & { align?: string }) {
          return (
            <MarkdownImage
              src={typeof src === 'string' ? src : undefined}
              alt={alt}
              title={title}
              width={width}
              height={height}
              align={align}
              filePath={filePath}
              loadImage={loadImage}
              imageCache={activeImageCache}
              onOpenLightbox={openLightbox}
            />
          )
        },
        picture({ node }: ComponentPropsWithoutRef<'picture'> & ExtraProps) {
          return (
            <MarkdownPicture
              node={node}
              filePath={filePath}
              loadImage={loadImage}
              imageCache={activeImageCache}
              onOpenLightbox={openLightbox}
            />
          )
        },
        video({
          src,
          poster,
          title,
          width,
          height,
          loop,
          muted,
          preload,
          node,
        }: ComponentPropsWithoutRef<'video'> & ExtraProps) {
          return (
            <MarkdownMedia
              kind="video"
              src={typeof src === 'string' ? src : undefined}
              poster={typeof poster === 'string' ? poster : undefined}
              title={title}
              width={width}
              height={height}
              loop={loop}
              muted={muted}
              preload={preload as 'none' | 'metadata' | 'auto' | undefined}
              filePath={filePath}
              node={node}
            />
          )
        },
        audio({ src, title, loop, muted, preload, node }: ComponentPropsWithoutRef<'audio'> & ExtraProps) {
          return (
            <MarkdownMedia
              kind="audio"
              src={typeof src === 'string' ? src : undefined}
              title={title}
              loop={loop}
              muted={muted}
              preload={preload as 'none' | 'metadata' | 'auto' | undefined}
              filePath={filePath}
              node={node}
            />
          )
        },
        div({ className, children: divChildren, node, ...props }: ComponentPropsWithoutRef<'div'> & ExtraProps) {
          const inlineRow = isInlineImageRow(node as HastChildLike | undefined)
          const content = inlineRow ? (
            <MarkdownInlineRowContext.Provider value={true}>{divChildren}</MarkdownInlineRowContext.Provider>
          ) : (
            divChildren
          )
          return (
            <div {...props} className={className}>
              {content}
            </div>
          )
        },
        h1({
          id,
          className,
          children: headingChildren,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'h1'> & ExtraProps) {
          return (
            <h1 {...props} id={id} className={cn('file-md-h1', className)}>
              {headingChildren}
            </h1>
          )
        },
        h2({
          id,
          className,
          children: headingChildren,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'h2'> & ExtraProps) {
          return (
            <h2 {...props} id={id} className={cn('file-md-h2', className)}>
              {headingChildren}
            </h2>
          )
        },
        h3({
          id,
          className,
          children: headingChildren,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'h3'> & ExtraProps) {
          return (
            <h3 {...props} id={id} className={cn('file-md-h3', className)}>
              {headingChildren}
            </h3>
          )
        },
        h4({
          id,
          className,
          children: headingChildren,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'h4'> & ExtraProps) {
          return (
            <h4 {...props} id={id} className={cn('file-md-h4', className)}>
              {headingChildren}
            </h4>
          )
        },
        h5({
          id,
          className,
          children: headingChildren,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'h5'> & ExtraProps) {
          return (
            <h5 {...props} id={id} className={cn('file-md-h5', className)}>
              {headingChildren}
            </h5>
          )
        },
        h6({
          id,
          className,
          children: headingChildren,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'h6'> & ExtraProps) {
          return (
            <h6 {...props} id={id} className={cn('file-md-h6', className)}>
              {headingChildren}
            </h6>
          )
        },
        p({ className, children: pChildren, node, ...props }: ComponentPropsWithoutRef<'p'> & ExtraProps) {
          const inlineRow = isInlineImageRow(node as HastChildLike | undefined)
          const content = inlineRow ? (
            <MarkdownInlineRowContext.Provider value={true}>{pChildren}</MarkdownInlineRowContext.Provider>
          ) : (
            pChildren
          )
          return (
            <p {...props} className={cn('file-md-p', className)}>
              {content}
            </p>
          )
        },
        ul({ children: ulChildren, className, node: _node, ...props }: ComponentPropsWithoutRef<'ul'> & ExtraProps) {
          return (
            <ul {...props} className={cn('file-md-ul', className)}>
              {ulChildren}
            </ul>
          )
        },
        ol({
          children: olChildren,
          start,
          className,
          style,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'ol'> & ExtraProps) {
          const itemCount = Children.toArray(olChildren).filter(isValidElement).length
          const digits = String(Math.max(1, (start ?? 1) + itemCount - 1)).length
          return (
            <ol
              {...props}
              start={start}
              className={cn('file-md-ol', className)}
              style={{ ...style, paddingLeft: `calc(${digits}ch + 1.5em)` }}
            >
              {olChildren}
            </ol>
          )
        },
        li({ children: liChildren, className, id, node, ...props }: ComponentPropsWithoutRef<'li'> & ExtraProps) {
          const isTaskItem = Boolean(className && className.includes('task-list-item'))
          const startLine = isTaskItem ? node?.position?.start?.line : undefined
          if (startLine) {
            return (
              <TaskLineContext.Provider value={bodyLineOffset + startLine}>
                <li {...props} id={id} className={cn('file-md-li', className)}>
                  {liChildren}
                </li>
              </TaskLineContext.Provider>
            )
          }
          return (
            <li {...props} id={id} className={cn('file-md-li', className)}>
              {liChildren}
            </li>
          )
        },
        input({ type, checked, disabled, node, ...rest }: ComponentPropsWithoutRef<'input'> & ExtraProps) {
          if (type === 'checkbox') {
            const directLine = node?.position?.start?.line ? bodyLineOffset + node.position.start.line : undefined
            return (
              <MarkdownTaskCheckbox
                {...rest}
                checked={checked}
                disabled={disabled}
                line={directLine}
                canToggle={canToggleTasks}
                onToggleTask={onToggleTask}
              />
            )
          }
          return <input type={type} checked={checked} disabled={disabled} {...rest} />
        },
        hr({ className, node: _node, ...props }: ComponentPropsWithoutRef<'hr'> & ExtraProps) {
          return <hr {...props} className={cn('file-md-hr', className)} />
        },
        details({
          className,
          children: detailsChildren,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'details'> & ExtraProps) {
          return (
            <details {...props} className={cn('file-md-details', className)}>
              {detailsChildren}
            </details>
          )
        },
        summary({
          className,
          children: summaryChildren,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'summary'> & ExtraProps) {
          return (
            <summary {...props} className={cn('file-md-summary', className)}>
              {summaryChildren}
            </summary>
          )
        },
        figure({
          className,
          children: figChildren,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'figure'> & ExtraProps) {
          return (
            <figure {...props} className={cn('file-md-figure', className)}>
              {figChildren}
            </figure>
          )
        },
        figcaption({
          className,
          children: capChildren,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'figcaption'> & ExtraProps) {
          return (
            <figcaption {...props} className={cn('file-md-figcaption', className)}>
              {capChildren}
            </figcaption>
          )
        },
        dl({ className, children: dlChildren, node: _node, ...props }: ComponentPropsWithoutRef<'dl'> & ExtraProps) {
          return (
            <dl {...props} className={cn('file-md-dl', className)}>
              {dlChildren}
            </dl>
          )
        },
        dt({ className, children: dtChildren, node: _node, ...props }: ComponentPropsWithoutRef<'dt'> & ExtraProps) {
          return (
            <dt {...props} className={cn('file-md-dt', className)}>
              {dtChildren}
            </dt>
          )
        },
        dd({ className, children: ddChildren, node: _node, ...props }: ComponentPropsWithoutRef<'dd'> & ExtraProps) {
          return (
            <dd {...props} className={cn('file-md-dd', className)}>
              {ddChildren}
            </dd>
          )
        },
        kbd({ className, children: kbdChildren, node: _node, ...props }: ComponentPropsWithoutRef<'kbd'> & ExtraProps) {
          return (
            <kbd {...props} className={cn('file-md-kbd', className)}>
              {kbdChildren}
            </kbd>
          )
        },
        sub({ className, children: subChildren, node: _node, ...props }: ComponentPropsWithoutRef<'sub'> & ExtraProps) {
          return (
            <sub {...props} className={cn('file-md-sub', className)}>
              {subChildren}
            </sub>
          )
        },
        sup({ className, children: supChildren, node: _node, ...props }: ComponentPropsWithoutRef<'sup'> & ExtraProps) {
          return (
            <sup {...props} className={cn('file-md-sup', className)}>
              {supChildren}
            </sup>
          )
        },
        mark({
          className,
          children: markChildren,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'mark'> & ExtraProps) {
          return (
            <mark {...props} className={cn('file-md-mark', className)}>
              {markChildren}
            </mark>
          )
        },
        ins({ className, children: insChildren, node: _node, ...props }: ComponentPropsWithoutRef<'ins'> & ExtraProps) {
          return (
            <ins {...props} className={cn('file-md-ins', className)}>
              {insChildren}
            </ins>
          )
        },
        del({ className, children: delChildren, node: _node, ...props }: ComponentPropsWithoutRef<'del'> & ExtraProps) {
          return (
            <del {...props} className={cn('file-md-del', className)}>
              {delChildren}
            </del>
          )
        },
        strong({
          className,
          children: strongChildren,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'strong'> & ExtraProps) {
          return (
            <strong {...props} className={cn('file-md-strong', className)}>
              {strongChildren}
            </strong>
          )
        },
        em({ className, children: emChildren, node: _node, ...props }: ComponentPropsWithoutRef<'em'> & ExtraProps) {
          return (
            <em {...props} className={cn('file-md-em', className)}>
              {emChildren}
            </em>
          )
        },
        abbr({
          className,
          children: abbrChildren,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'abbr'> & ExtraProps) {
          return (
            <abbr {...props} className={cn('file-md-abbr', className)}>
              {abbrChildren}
            </abbr>
          )
        },
        q({ className, children: qChildren, node: _node, ...props }: ComponentPropsWithoutRef<'q'> & ExtraProps) {
          return (
            <q {...props} className={cn('file-md-q', className)}>
              {qChildren}
            </q>
          )
        },
        cite({
          className,
          children: citeChildren,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'cite'> & ExtraProps) {
          return (
            <cite {...props} className={cn('file-md-cite', className)}>
              {citeChildren}
            </cite>
          )
        },
        span({
          className,
          children: spanChildren,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'span'> & ExtraProps) {
          return (
            <span {...props} className={className}>
              {spanChildren}
            </span>
          )
        },
      }),
      [filePath, loadImage, onOpenFile, openLightbox, scrollToHash, bodyLineOffset, canToggleTasks, onToggleTask],
    )

    return (
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {overlay}
          <div
            ref={(el) => {
              containerRef.current = el
              if (contentRef) contentRef.current = el
            }}
            className="file-markdown min-h-0 flex-1 overflow-auto px-4 py-6 text-sm select-text focus:outline-none"
          >
            <article className="file-md-article">
              {frontmatter && (
                <div className="file-md-meta-stack">
                  <MarkdownFrontmatterCard entries={frontmatter.entries} />
                </div>
              )}
              <Markdown
                remarkPlugins={remarkPlugins}
                rehypePlugins={rehypePlugins}
                components={components}
                urlTransform={urlTransform}
              >
                {body}
              </Markdown>
            </article>
            <ImageViewer
              images={lightboxImages}
              activeIndex={lightbox ? 0 : null}
              onActiveIndexChange={(index) => {
                if (index === null) setLightbox(null)
              }}
              triggerRef={lightboxTriggerRef}
            />
          </div>
        </div>
        {showOutlineSidebar && tocHeadings.length > 0 && (
          <FileOutlineSidebar
            headings={tocHeadings}
            activeId={activeHeadingId}
            onNavigate={scrollToHash}
            onClose={() => onCloseOutlineSidebar?.()}
          />
        )}
      </div>
    )
  },
)
