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
  type MouseEvent,
} from 'react'
import Markdown, { type Components, type ExtraProps } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { CodeBlock } from '@pi-meme/ui/components/code-block'
import { ImageViewer, type PreviewImage } from '@pi-meme/ui/components/image-viewer'
import { MermaidBlock } from '@pi-meme/ui/components/mermaid-block'
import { balancedTableOptions } from '@pi-meme/ui/lib/markdown-table-layout'
import { cn } from '@pi-meme/ui/lib/utils'
import { MarkdownAlert, MarkdownFrontmatterCard, MarkdownImage, MarkdownTable } from './file-markdown-blocks'
import { FileOutlineSidebar } from './file-outline'
import {
  classifyMarkdownLink,
  createSlugger,
  extractReactNodeText,
  extractTocHeadings,
  parseFrontmatter,
  parseMarkdownAlert,
  slugifyHeading,
} from './markdown-utils'

interface HastNode {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])

function extractHastText(node: HastNode): string {
  if (node.type === 'text') return node.value ?? ''
  if (node.type === 'element' && node.tagName === 'img') {
    return typeof node.properties?.alt === 'string' ? node.properties.alt : ''
  }
  if (Array.isArray(node.children)) {
    return node.children.map(extractHastText).join('')
  }
  return ''
}

function rehypeHeadingIds() {
  return (tree: HastNode) => {
    const slugger = createSlugger()
    const visit = (node: HastNode) => {
      if (node.type === 'element' && node.tagName && HEADING_TAGS.has(node.tagName)) {
        const existingId = node.properties?.id
        if (typeof existingId !== 'string' || !existingId) {
          const text = extractHastText(node)
          node.properties = { ...node.properties, id: slugger.slug(text) }
        }
      }
      if (Array.isArray(node.children)) {
        for (const child of node.children) visit(child)
      }
    }
    visit(tree)
  }
}

function fileMarkdownUrlTransform(url: string, key: string): string {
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
    if (key === 'src' && protocol === 'data:' && /^data:image\//i.test(trimmed)) {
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

function findElementByHash(container: HTMLElement, rawHash: string): HTMLElement | null {
  const clean = rawHash.replace(/^#/, '').trim()
  if (!clean) return null

  let decoded = clean
  try {
    decoded = decodeURIComponent(clean)
  } catch {
    decoded = clean
  }

  const candidates = Array.from(new Set([decoded, clean, slugifyHeading(decoded)]))
  for (const candidate of candidates) {
    if (!candidate) continue
    const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(candidate) : candidate
    try {
      const target = container.querySelector<HTMLElement>(`#${escaped}`)
      if (target) return target
    } catch {
      // Fallback to linear scan if CSS.escape is unavailable
      const all = container.querySelectorAll<HTMLElement>('[id]')
      for (const el of all) {
        if (el.id === candidate) return el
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
const rehypePlugins = [rehypeHeadingIds, rehypeKatex]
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
  onOpenFile?: (relativePath: string, hash?: string) => void
  initialScrollTop?: number
  onScrollTopChange?: (scrollTop: number) => void
  showOutlineSidebar?: boolean
  onCloseOutlineSidebar?: () => void
  onActiveHeadingChange?: (id: string) => void
  canToggleTasks?: boolean
  onToggleTask?: (lineNumber: number, checked: boolean) => void
}

export const FileMarkdown = memo(
  ({
    children,
    filePath = '',
    initialHash,
    navigateToHash,
    onHashHandled,
    loadImage,
    onOpenFile,
    initialScrollTop = 0,
    onScrollTopChange,
    showOutlineSidebar = false,
    onCloseOutlineSidebar,
    onActiveHeadingChange,
    canToggleTasks = false,
    onToggleTask,
  }: FileMarkdownProps) => {
    const containerRef = useRef<HTMLDivElement>(null)
    const imageCacheRef = useRef<Map<string, string>>(new Map())
    const lightboxTriggerRef = useRef<HTMLElement | null>(null)
    const [lightbox, setLightbox] = useState<{ src: string; alt?: string } | null>(null)
    const [activeHeadingId, setActiveHeadingId] = useState('')
    const scrollTopChangeRef = useRef(onScrollTopChange)
    scrollTopChangeRef.current = onScrollTopChange
    const activeHeadingChangeRef = useRef(onActiveHeadingChange)
    activeHeadingChangeRef.current = onActiveHeadingChange
    const activeHeadingRef = useRef('')

    useEffect(() => {
      imageCacheRef.current.clear()
    }, [loadImage])

    const frontmatter = useMemo(() => parseFrontmatter(children), [children])
    const body = frontmatter ? frontmatter.body : children
    const bodyLineOffset = frontmatter?.bodyLineOffset ?? 0
    const tocHeadings = useMemo(() => extractTocHeadings(body), [body])

    const scrollToHash = useCallback((hash: string) => {
      const container = containerRef.current
      if (!container) return false
      const target = findElementByHash(container, hash)
      if (!target) return false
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
        table: MarkdownTable,
        blockquote({ children: quoteChildren }: ComponentPropsWithoutRef<'blockquote'>) {
          const alert = parseMarkdownAlert(quoteChildren)
          if (alert) {
            return <MarkdownAlert type={alert.type}>{alert.children}</MarkdownAlert>
          }
          return <blockquote className="file-md-blockquote">{quoteChildren}</blockquote>
        },
        a({
          href,
          title,
          id,
          children: linkChildren,
          node: _node,
          ...props
        }: ComponentPropsWithoutRef<'a'> & ExtraProps) {
          const classified = classifyMarkdownLink(href, filePath)
          if (classified.kind === 'anchor') {
            const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
              event.preventDefault()
              scrollToHash(classified.hash)
            }
            return (
              <a {...props} id={id} href={classified.href} title={title} onClick={handleClick} className="file-md-link">
                {linkChildren}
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
                id={id}
                href={classified.href}
                title={title ?? classified.path}
                onClick={handleClick}
                className="file-md-link"
              >
                {linkChildren}
              </a>
            )
          }
          if (classified.kind === 'external') {
            return (
              <a
                {...props}
                id={id}
                href={classified.href}
                title={title}
                target="_blank"
                rel="noopener noreferrer"
                className="file-md-link"
              >
                {linkChildren}
              </a>
            )
          }
          return (
            <span id={id} className="file-md-link-disabled" aria-disabled="true" title={title ?? '无效链接已禁用'}>
              {linkChildren}
            </span>
          )
        },
        img({ src, alt, title, width, height }: ComponentPropsWithoutRef<'img'>) {
          return (
            <MarkdownImage
              src={typeof src === 'string' ? src : undefined}
              alt={alt}
              title={title}
              width={width}
              height={height}
              filePath={filePath}
              loadImage={loadImage}
              imageCache={imageCacheRef.current}
              onOpenLightbox={openLightbox}
            />
          )
        },
        h1({ id, children: headingChildren }: ComponentPropsWithoutRef<'h1'>) {
          return (
            <h1 id={id} className="file-md-h1">
              {headingChildren}
            </h1>
          )
        },
        h2({ id, children: headingChildren }: ComponentPropsWithoutRef<'h2'>) {
          return (
            <h2 id={id} className="file-md-h2">
              {headingChildren}
            </h2>
          )
        },
        h3({ id, children: headingChildren }: ComponentPropsWithoutRef<'h3'>) {
          return (
            <h3 id={id} className="file-md-h3">
              {headingChildren}
            </h3>
          )
        },
        h4({ id, children: headingChildren }: ComponentPropsWithoutRef<'h4'>) {
          return (
            <h4 id={id} className="file-md-h4">
              {headingChildren}
            </h4>
          )
        },
        h5({ id, children: headingChildren }: ComponentPropsWithoutRef<'h5'>) {
          return (
            <h5 id={id} className="file-md-h5">
              {headingChildren}
            </h5>
          )
        },
        h6({ id, children: headingChildren }: ComponentPropsWithoutRef<'h6'>) {
          return (
            <h6 id={id} className="file-md-h6">
              {headingChildren}
            </h6>
          )
        },
        p({ children: pChildren }: ComponentPropsWithoutRef<'p'>) {
          return <p className="file-md-p">{pChildren}</p>
        },
        ul({ children: ulChildren, className }: ComponentPropsWithoutRef<'ul'>) {
          return <ul className={cn('file-md-ul', className)}>{ulChildren}</ul>
        },
        ol({ children: olChildren, start, className }: ComponentPropsWithoutRef<'ol'>) {
          const itemCount = Children.toArray(olChildren).filter(isValidElement).length
          const digits = String(Math.max(1, (start ?? 1) + itemCount - 1)).length
          return (
            <ol
              start={start}
              className={cn('file-md-ol', className)}
              style={{ paddingLeft: `calc(${digits}ch + 1.5em)` }}
            >
              {olChildren}
            </ol>
          )
        },
        li({ children: liChildren, className, id, node }: ComponentPropsWithoutRef<'li'> & ExtraProps) {
          const isTaskItem = Boolean(className && className.includes('task-list-item'))
          const startLine = isTaskItem ? node?.position?.start?.line : undefined
          if (startLine) {
            return (
              <TaskLineContext.Provider value={bodyLineOffset + startLine}>
                <li id={id} className={cn('file-md-li', className)}>
                  {liChildren}
                </li>
              </TaskLineContext.Provider>
            )
          }
          return (
            <li id={id} className={cn('file-md-li', className)}>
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
        hr() {
          return <hr className="file-md-hr" />
        },
        del({ children: delChildren }: ComponentPropsWithoutRef<'del'>) {
          return <del className="file-md-del">{delChildren}</del>
        },
        strong({ children: strongChildren }: ComponentPropsWithoutRef<'strong'>) {
          return <strong className="file-md-strong">{strongChildren}</strong>
        },
        em({ children: emChildren }: ComponentPropsWithoutRef<'em'>) {
          return <em className="file-md-em">{emChildren}</em>
        },
      }),
      [filePath, loadImage, onOpenFile, openLightbox, scrollToHash, bodyLineOffset, canToggleTasks, onToggleTask],
    )

    return (
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div ref={containerRef} className="file-markdown min-h-0 flex-1 overflow-auto px-5 py-6 text-sm select-text">
          <article className="file-md-article">
            {frontmatter && (
              <div className="file-md-meta-stack">
                <MarkdownFrontmatterCard entries={frontmatter.entries} />
              </div>
            )}
            <Markdown
              remarkPlugins={remarkPlugins}
              remarkRehypeOptions={balancedTableOptions}
              rehypePlugins={rehypePlugins}
              components={components}
              urlTransform={fileMarkdownUrlTransform}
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
