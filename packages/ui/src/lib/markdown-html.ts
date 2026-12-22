import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema, type Options as SanitizeSchema } from 'rehype-sanitize'
import { rehypeMarkdownTableLayout } from './markdown-table-layout'

export const MARKDOWN_CLOBBER_PREFIX = 'user-content-'

interface HastNode {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

export interface HastElementLike {
  type?: string
  tagName?: string
  properties?: Record<string, unknown>
}

export type RichMarkdownUrlTransform = (url: string, key: string, node: Readonly<HastElementLike>) => string

export type RichMarkdownCoreRehypePlugin =
  | typeof rehypeRaw
  | typeof rehypeNormalizeRichHtml
  | [typeof rehypeSanitize, SanitizeSchema]
  | typeof rehypeHeadingIdsWithClobberPrefix
  | typeof rehypeMarkdownTableLayout

export interface RichMarkdownRehypePluginsOptions<TKatexPlugin = never, TKatexOptions = unknown> {
  /** Ensure every `h1`-`h6` has `id="user-content-<slug>"` and `data-heading-id="<slug>"`. */
  headingIds?: boolean
  /** Optional `rehype-katex` plugin (or `[plugin, options]` tuple), always run after sanitize. */
  katex?: TKatexPlugin | [TKatexPlugin, TKatexOptions] | false | null
}

export interface MediaDimensions {
  width?: string
  height?: string
}

export interface NormalizedExternalImageUrl {
  primarySrc: string
  originalSrc: string
  upgradedFromHttp: boolean
}

const ALIGN_VALUES = ['left', 'center', 'right', 'justify'] as const
const VALIGN_VALUES = ['top', 'middle', 'bottom', 'baseline'] as const
const DIR_VALUES = ['ltr', 'rtl', 'auto'] as const
const PRELOAD_VALUES = ['none', 'metadata', 'auto'] as const
const LOADING_VALUES = ['lazy', 'eager'] as const
const DECODING_VALUES = ['async', 'sync', 'auto'] as const
const SCOPE_VALUES = ['row', 'col', 'rowgroup', 'colgroup'] as const

const ALIGN_SET = new Set<string>(ALIGN_VALUES)
const VALIGN_SET = new Set<string>(VALIGN_VALUES)
const DIR_SET = new Set<string>(DIR_VALUES)
const PRELOAD_SET = new Set<string>(PRELOAD_VALUES)
const LOADING_SET = new Set<string>(LOADING_VALUES)
const DECODING_SET = new Set<string>(DECODING_VALUES)
const SCOPE_SET = new Set<string>(SCOPE_VALUES)

const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|gif|webp|avif)[;,]/i
const SCHEME_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):/
const DIMENSION_RE = /^(\d+(?:\.\d+)?)(px|%)?$/i

const STRIP_TAGS = [
  'script',
  'style',
  'noscript',
  'template',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'svg',
  'math',
  'canvas',
  'head',
  'title',
  'textarea',
  'select',
  'option',
  'link',
  'meta',
  'base',
] as const

const ALLOWED_TAGS = [
  ...(defaultSchema.tagNames ?? []),
  'div',
  'p',
  'span',
  'br',
  'hr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'pre',
  'code',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'section',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'colgroup',
  'col',
  'details',
  'summary',
  'kbd',
  'sub',
  'sup',
  'mark',
  'ins',
  'del',
  's',
  'em',
  'strong',
  'b',
  'i',
  'u',
  'small',
  'abbr',
  'q',
  'cite',
  'dfn',
  'samp',
  'var',
  'time',
  'figure',
  'figcaption',
  'a',
  'img',
  'picture',
  'source',
  'video',
  'audio',
  'input',
]

function uniqueStrings(items: readonly string[]): string[] {
  return Array.from(new Set(items))
}

const alignAttr: [string, ...string[]] = ['align', ...ALIGN_VALUES]
const vAlignAttr: [string, ...string[]] = ['vAlign', ...VALIGN_VALUES]
const preloadAttr: [string, ...string[]] = ['preload', ...PRELOAD_VALUES]
const loadingAttr: [string, ...string[]] = ['loading', ...LOADING_VALUES]
const decodingAttr: [string, ...string[]] = ['decoding', ...DECODING_VALUES]
const scopeAttr: [string, ...string[]] = ['scope', ...SCOPE_VALUES]

/**
 * Custom `rehype-sanitize` schema extended from `defaultSchema` for trusted
 * workspace Markdown documents. Disallows active content, arbitrary `style`,
 * `on*` handlers, `tabIndex`, `autoPlay`, and non-allowlisted classes while
 * preserving safe layout HTML, GFM task-lists/footnotes, and `remark-math`
 * `code` classes (`math-inline`, `math-display`).
 */
export const richMarkdownSanitizeSchema: SanitizeSchema = {
  ...defaultSchema,
  allowComments: false,
  allowDoctypes: false,
  clobberPrefix: MARKDOWN_CLOBBER_PREFIX,
  clobber: uniqueStrings([...(defaultSchema.clobber ?? []), 'ariaDescribedBy', 'ariaLabelledBy', 'id', 'name']),
  strip: uniqueStrings([...(defaultSchema.strip ?? []), ...STRIP_TAGS]),
  ancestors: {
    ...(defaultSchema.ancestors ?? {}),
    caption: ['table'],
    colgroup: ['table'],
    col: ['table', 'colgroup'],
    figcaption: ['figure'],
    source: ['picture', 'video', 'audio'],
    summary: ['details'],
    dt: ['dl'],
    dd: ['dl'],
  },
  tagNames: uniqueStrings(ALLOWED_TAGS),
  attributes: {
    '*': ['ariaDescribedBy', 'ariaLabel', 'ariaLabelledBy', ['dir', ...DIR_VALUES], 'id', 'lang', 'name', 'title'],
    a: [...(defaultSchema.attributes?.a ?? []), alignAttr, 'hrefLang'],
    abbr: ['title'],
    audio: ['controls', 'loop', 'muted', preloadAttr, 'src'],
    blockquote: ['cite'],
    code: [['className', /^language-./, 'math-inline', 'math-display']],
    col: [alignAttr, vAlignAttr, 'span', 'width'],
    colgroup: [alignAttr, vAlignAttr, 'span', 'width'],
    del: ['cite', 'dateTime'],
    details: ['open'],
    div: [alignAttr, 'itemScope', 'itemType'],
    h1: [alignAttr],
    h2: [alignAttr, ['className', 'sr-only']],
    h3: [alignAttr],
    h4: [alignAttr],
    h5: [alignAttr],
    h6: [alignAttr],
    img: [alignAttr, 'alt', decodingAttr, 'height', loadingAttr, 'longDesc', 'sizes', 'src', 'srcSet', 'width'],
    input: [['disabled', true], ['type', 'checkbox'], 'checked'],
    ins: ['cite', 'dateTime'],
    li: [['className', 'task-list-item']],
    ol: [['className', 'contains-task-list'], 'reversed', 'start', 'type'],
    p: [alignAttr],
    picture: [],
    q: ['cite'],
    section: ['dataFootnotes', ['className', 'footnotes']],
    source: ['media', 'sizes', 'src', 'srcSet', 'type'],
    table: [alignAttr, 'height', 'width'],
    tbody: [alignAttr, vAlignAttr],
    td: [alignAttr, vAlignAttr, 'colSpan', 'headers', 'height', 'rowSpan', scopeAttr, 'width'],
    tfoot: [alignAttr, vAlignAttr],
    th: [alignAttr, vAlignAttr, 'colSpan', 'headers', 'height', 'rowSpan', scopeAttr, 'width'],
    thead: [alignAttr, vAlignAttr],
    time: ['dateTime'],
    tr: [alignAttr, vAlignAttr],
    ul: [['className', 'contains-task-list'], 'type'],
    video: ['controls', 'height', 'loop', 'muted', 'playsInline', 'poster', preloadAttr, 'src', 'width'],
  },
  protocols: {
    cite: ['http', 'https'],
    href: ['http', 'https', 'mailto', 'tel'],
    longDesc: ['http', 'https'],
    poster: ['http', 'https'],
    // Note: `rehypeNormalizeRichHtml` and `createRichMarkdownUrlTransform` restrict
    // `data:` to `img.src` with raster image MIME types (`png/jpeg/gif/webp/avif`).
    src: ['http', 'https', 'data'],
  },
  required: {
    input: {
      disabled: true,
      type: 'checkbox',
    },
  },
}

/**
 * Strip a single leading `user-content-` clobber prefix from a DOM element id.
 */
export function stripMarkdownClobberPrefix(id: string): string {
  return id.startsWith(MARKDOWN_CLOBBER_PREFIX) ? id.slice(MARKDOWN_CLOBBER_PREFIX.length) : id
}

/**
 * Normalize external image URLs for CSP policy A1 (`img-src https:` only):
 * upgrades `http://` URLs to `https://` as the primary load candidate while
 * retaining the original URL for fallback "open in browser" links.
 */
export function normalizeExternalImageUrl(src: string): NormalizedExternalImageUrl {
  const trimmed = src.trim()
  if (/^http:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed)
      if (parsed.protocol === 'http:') {
        return {
          primarySrc: trimmed.replace(/^http:\/\//i, 'https://'),
          originalSrc: trimmed,
          upgradedFromHttp: true,
        }
      }
    } catch {
      // Keep original malformed URL unchanged.
    }
  }
  return {
    primarySrc: trimmed,
    originalSrc: trimmed,
    upgradedFromHttp: false,
  }
}

function normalizeSingleDimension(value: unknown): string | undefined {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return undefined
    return `${value}px`
  }
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  const match = DIMENSION_RE.exec(trimmed)
  if (!match) return undefined
  const numeric = Number(match[1])
  if (!Number.isFinite(numeric) || numeric <= 0) return undefined
  const unit = match[2] ? match[2].toLowerCase() : 'px'
  return `${match[1]}${unit}`
}

function isValidHtmlDimensionAttribute(value: unknown): boolean {
  return normalizeSingleDimension(value) !== undefined
}

/**
 * Parse numeric (`"300"` -> `"300px"`), pixel (`"300px"`), and percentage
 * (`"49%"`, `"100%"`) media dimensions while discarding invalid values.
 */
export function parseMediaDimensions(width: unknown, height: unknown): MediaDimensions {
  const result: MediaDimensions = {}
  const parsedWidth = normalizeSingleDimension(width)
  const parsedHeight = normalizeSingleDimension(height)
  if (parsedWidth) result.width = parsedWidth
  if (parsedHeight) result.height = parsedHeight
  return result
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

function sanitizeRichUrl(rawUrl: string, options: { allowDataImage: boolean; allowMailtoTel: boolean }): string {
  const trimmed = rawUrl.trim()
  if (!trimmed || hasControlChars(trimmed) || trimmed.startsWith('//')) return ''

  const schemeMatch = SCHEME_RE.exec(trimmed)
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase()
    const protocol = `${scheme}:`
    if (protocol === 'http:' || protocol === 'https:') {
      return `${scheme}:${trimmed.slice(schemeMatch[0].length)}`
    }
    if (options.allowMailtoTel && (protocol === 'mailto:' || protocol === 'tel:')) {
      return `${scheme}:${trimmed.slice(schemeMatch[0].length)}`
    }
    if (options.allowDataImage && protocol === 'data:' && SAFE_DATA_IMAGE_RE.test(trimmed)) {
      return `data:${trimmed.slice(schemeMatch[0].length)}`
    }
    return ''
  }

  return trimmed
}

function isAsciiWhitespace(char: string): boolean {
  return char === ' ' || char === '\t' || char === '\n' || char === '\f' || char === '\r'
}

/**
 * Validate every candidate URL in an HTML `srcset` attribute, preserving
 * descriptors and supporting commas inside `data:image/*;base64,...` URLs.
 */
function sanitizeSrcSet(rawSrcSet: string): string {
  const input = rawSrcSet.trim()
  if (!input || hasControlChars(input)) return ''

  const safeCandidates: string[] = []
  let i = 0
  const len = input.length

  while (i < len) {
    while (i < len && (isAsciiWhitespace(input[i]) || input[i] === ',')) {
      i += 1
    }
    if (i >= len) break

    const urlStart = i
    const isData = input.slice(i, i + 5).toLowerCase() === 'data:'

    if (isData) {
      while (i < len && !isAsciiWhitespace(input[i])) {
        i += 1
      }
      // If a trailing comma ends a data URL candidate without descriptor, strip it.
      let urlEnd = i
      while (urlEnd > urlStart && input[urlEnd - 1] === ',') {
        urlEnd -= 1
      }
      const rawUrl = input.slice(urlStart, urlEnd)
      let descriptor = ''
      if (urlEnd === i) {
        while (i < len && isAsciiWhitespace(input[i])) i += 1
        const descStart = i
        while (i < len && input[i] !== ',') i += 1
        descriptor = input.slice(descStart, i).trim()
        if (i < len && input[i] === ',') i += 1
      }
      const safeUrl = sanitizeRichUrl(rawUrl, { allowDataImage: true, allowMailtoTel: false })
      if (safeUrl) {
        safeCandidates.push(descriptor ? `${safeUrl} ${descriptor}` : safeUrl)
      }
    } else {
      while (i < len && !isAsciiWhitespace(input[i]) && input[i] !== ',') {
        i += 1
      }
      const rawUrl = input.slice(urlStart, i)
      let descriptor = ''
      if (i < len && input[i] === ',') {
        i += 1
      } else {
        while (i < len && isAsciiWhitespace(input[i])) i += 1
        const descStart = i
        while (i < len && input[i] !== ',') i += 1
        descriptor = input.slice(descStart, i).trim()
        if (i < len && input[i] === ',') i += 1
      }
      const safeUrl = sanitizeRichUrl(rawUrl, { allowDataImage: true, allowMailtoTel: false })
      if (safeUrl) {
        safeCandidates.push(descriptor ? `${safeUrl} ${descriptor}` : safeUrl)
      }
    }
  }

  return safeCandidates.join(', ')
}

function normalizeEnumProperty(properties: Record<string, unknown>, key: string, allowed: Set<string>): void {
  if (!(key in properties)) return
  const raw = properties[key]
  if (typeof raw !== 'string') {
    delete properties[key]
    return
  }
  const normalized = raw.trim().toLowerCase()
  if (allowed.has(normalized)) {
    properties[key] = normalized
  } else {
    delete properties[key]
  }
}

function isTruthyBooleanAttr(value: unknown): boolean {
  return value === true || value === '' || (typeof value === 'string' && value.toLowerCase() === 'muted')
}

function normalizeElementNode(node: HastNode & { tagName: string }): void {
  const properties = (node.properties ??= {})

  // Normalize enum attributes before `rehype-sanitize` strict comparisons.
  if ('valign' in properties && !('vAlign' in properties)) {
    properties.vAlign = properties.valign
    delete properties.valign
  }
  normalizeEnumProperty(properties, 'align', ALIGN_SET)
  if (node.tagName === 'center') {
    node.tagName = 'div'
    if (properties.align === undefined) {
      properties.align = 'center'
    }
  }
  normalizeEnumProperty(properties, 'vAlign', VALIGN_SET)
  normalizeEnumProperty(properties, 'dir', DIR_SET)
  normalizeEnumProperty(properties, 'preload', PRELOAD_SET)
  normalizeEnumProperty(properties, 'loading', LOADING_SET)
  normalizeEnumProperty(properties, 'decoding', DECODING_SET)
  normalizeEnumProperty(properties, 'scope', SCOPE_SET)

  // Drop invalid non-numeric / non-percentage dimensions.
  if ('width' in properties && !isValidHtmlDimensionAttribute(properties.width)) {
    delete properties.width
  }
  if ('height' in properties && !isValidHtmlDimensionAttribute(properties.height)) {
    delete properties.height
  }

  // Strip unmuted autoplay on video/audio.
  if (node.tagName === 'video' || node.tagName === 'audio') {
    const hasAutoPlay = 'autoPlay' in properties || 'autoplay' in properties
    if (hasAutoPlay && !isTruthyBooleanAttr(properties.muted)) {
      delete properties.autoPlay
      delete properties.autoplay
    }
  }

  // Normalize and filter URL attributes prior to `rehype-sanitize`.
  if (typeof properties.src === 'string') {
    const safeSrc = sanitizeRichUrl(properties.src, {
      allowDataImage: node.tagName === 'img',
      allowMailtoTel: false,
    })
    if (safeSrc) {
      properties.src = safeSrc
    } else {
      delete properties.src
    }
  }

  if (typeof properties.poster === 'string') {
    const safePoster = sanitizeRichUrl(properties.poster, {
      allowDataImage: false,
      allowMailtoTel: false,
    })
    if (safePoster) {
      properties.poster = safePoster
    } else {
      delete properties.poster
    }
  }

  if (typeof properties.href === 'string') {
    const safeHref = sanitizeRichUrl(properties.href, {
      allowDataImage: false,
      allowMailtoTel: true,
    })
    if (safeHref) {
      properties.href = safeHref
    } else {
      delete properties.href
    }
  }

  for (const attr of ['cite', 'longDesc'] as const) {
    if (typeof properties[attr] === 'string') {
      const safe = sanitizeRichUrl(properties[attr], {
        allowDataImage: false,
        allowMailtoTel: false,
      })
      if (safe) {
        properties[attr] = safe
      } else {
        delete properties[attr]
      }
    }
  }

  const rawSrcSet = properties.srcSet ?? properties.srcset
  if (rawSrcSet !== undefined) {
    delete properties.srcset
    const serialized = Array.isArray(rawSrcSet) ? rawSrcSet.join(', ') : typeof rawSrcSet === 'string' ? rawSrcSet : ''
    const safeSrcSet = sanitizeSrcSet(serialized)
    if (safeSrcSet) {
      properties.srcSet = safeSrcSet
    } else {
      delete properties.srcSet
    }
  }
}

/**
 * Rehype plugin that normalizes safe raw HTML before `rehype-sanitize`:
 * converts `<center>` to `<div align="center">`, drops invalid `width`/`height`,
 * strips unmuted `autoplay`, lowercases enum attributes, and validates URLs /
 * `srcSet` candidates (including restricting `data:` URLs to raster `img.src`).
 */
export function rehypeNormalizeRichHtml() {
  return function transformRichHtml(tree: HastNode): void {
    const visit = (node: HastNode): void => {
      if (node.type === 'element' && typeof node.tagName === 'string') {
        normalizeElementNode(node as HastNode & { tagName: string })
      }
      if (Array.isArray(node.children)) {
        for (const child of node.children) visit(child)
      }
    }
    visit(tree)
  }
}

function slugifyHeading(text: string): string {
  const slug = text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s_-]+/gu, '')
    .replace(/[\s-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || 'section'
}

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

function rehypeHeadingIdsWithClobberPrefix() {
  return function transformHeadingIds(tree: HastNode): void {
    const usedSlugs = new Set<string>()
    const slugCounts = new Map<string, number>()
    const usedDomIds = new Set<string>()
    const domIdCounts = new Map<string, number>()

    const claimUnique = (base: string, used: Set<string>, counts: Map<string, number>): string => {
      if (!used.has(base)) {
        used.add(base)
        counts.set(base, 0)
        return base
      }
      let count = (counts.get(base) ?? 0) + 1
      let candidate = `${base}-${count}`
      while (used.has(candidate)) {
        count += 1
        candidate = `${base}-${count}`
      }
      counts.set(base, count)
      used.add(candidate)
      return candidate
    }

    const collectNonHeadingIds = (node: HastNode): void => {
      if (node.type === 'element' && node.tagName && !HEADING_TAGS.has(node.tagName)) {
        const existingId = typeof node.properties?.id === 'string' ? node.properties.id.trim() : ''
        if (existingId) {
          usedDomIds.add(existingId)
        }
      }
      if (Array.isArray(node.children)) {
        for (const child of node.children) collectNonHeadingIds(child)
      }
    }

    const visit = (node: HastNode): void => {
      if (node.type === 'element' && node.tagName && HEADING_TAGS.has(node.tagName)) {
        const properties = (node.properties ??= {})
        const existingId = typeof properties.id === 'string' ? properties.id.trim() : ''
        if (existingId) {
          const semanticId = stripMarkdownClobberPrefix(existingId) || 'section'
          usedSlugs.add(semanticId)
          properties.id = claimUnique(`${MARKDOWN_CLOBBER_PREFIX}${semanticId}`, usedDomIds, domIdCounts)
          properties['data-heading-id'] = semanticId
        } else {
          const semanticId = claimUnique(slugifyHeading(extractHastText(node)), usedSlugs, slugCounts)
          properties.id = claimUnique(`${MARKDOWN_CLOBBER_PREFIX}${semanticId}`, usedDomIds, domIdCounts)
          properties['data-heading-id'] = semanticId
        }
      }
      if (Array.isArray(node.children)) {
        for (const child of node.children) visit(child)
      }
    }

    collectNonHeadingIds(tree)
    visit(tree)
  }
}

/**
 * Create the ordered rehype plugin pipeline for rich workspace Markdown documents:
 * `rehypeRaw` -> `rehypeNormalizeRichHtml` -> `[rehypeSanitize, richMarkdownSanitizeSchema]`
 * -> optional `headingIds` -> `rehypeMarkdownTableLayout()` -> optional `katex`.
 */
export function createRichMarkdownRehypePlugins(options?: {
  headingIds?: boolean
  katex?: false | null
}): RichMarkdownCoreRehypePlugin[]
export function createRichMarkdownRehypePlugins<TKatexPlugin, TKatexOptions>(options: {
  headingIds?: boolean
  katex: [TKatexPlugin, TKatexOptions]
}): Array<RichMarkdownCoreRehypePlugin | [TKatexPlugin, TKatexOptions]>
export function createRichMarkdownRehypePlugins<TKatexPlugin>(options: {
  headingIds?: boolean
  katex?: TKatexPlugin | false | null
}): Array<RichMarkdownCoreRehypePlugin | Exclude<TKatexPlugin, false | null | undefined>>
export function createRichMarkdownRehypePlugins<TKatexPlugin = never, TKatexOptions = unknown>(
  options?: RichMarkdownRehypePluginsOptions<TKatexPlugin, TKatexOptions>,
): Array<RichMarkdownCoreRehypePlugin | TKatexPlugin | [TKatexPlugin, TKatexOptions]> {
  const plugins: Array<RichMarkdownCoreRehypePlugin | TKatexPlugin | [TKatexPlugin, TKatexOptions]> = [
    rehypeRaw,
    rehypeNormalizeRichHtml,
    [rehypeSanitize, richMarkdownSanitizeSchema],
  ]

  if (options?.headingIds) {
    plugins.push(rehypeHeadingIdsWithClobberPrefix)
  }

  plugins.push(rehypeMarkdownTableLayout)

  if (options?.katex) {
    plugins.push(options.katex)
  }

  return plugins
}

/**
 * Create a `react-markdown` `urlTransform` covering `href`, `src`, `poster`, and
 * `srcSet` (candidate-by-candidate). Rejects unsafe schemes (`javascript:`,
 * `vbscript:`, `file:`, `data:text/html`, protocol-relative `//`) and control
 * characters; restricts `data:` URIs to raster `img.src` (`png/jpeg/gif/webp/avif`).
 */
export function createRichMarkdownUrlTransform(baseTransform?: RichMarkdownUrlTransform): RichMarkdownUrlTransform {
  return function richMarkdownUrlTransform(url: string, key: string, node: Readonly<HastElementLike>): string {
    const lowerKey = key.toLowerCase()
    let safeUrl: string

    if (lowerKey === 'srcset') {
      safeUrl = sanitizeSrcSet(url)
    } else if (lowerKey === 'href') {
      safeUrl = sanitizeRichUrl(url, { allowDataImage: false, allowMailtoTel: true })
    } else if (lowerKey === 'src') {
      safeUrl = sanitizeRichUrl(url, { allowDataImage: node?.tagName === 'img', allowMailtoTel: false })
    } else {
      safeUrl = sanitizeRichUrl(url, { allowDataImage: false, allowMailtoTel: false })
    }

    if (!safeUrl) return ''
    if (baseTransform) {
      return baseTransform(safeUrl, key, node) ?? ''
    }
    return safeUrl
  }
}
