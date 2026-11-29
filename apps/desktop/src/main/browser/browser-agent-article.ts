// Invoked in the guest's isolated world with no imports or page-side dependencies.
export function renderBrowserArticle(
  scope: Element,
  explicitRoot: boolean,
  readable: (element: Element) => boolean,
  text: (element: Element) => string,
  excluded: ReadonlySet<Element>,
  limit: number,
  deadline: number,
): { markdown: string; truncated: boolean } {
  let truncated = false
  const chrome =
    'script,style,template,noscript,nav,aside,form,button,input,textarea,select,[contenteditable],[role="navigation"],[role="complementary"],[role="button"],[role="menu"],[role="dialog"]'
  const block = (value: string) => (value.trim() ? `\n\n${value.trim()}\n\n` : '')
  const escape = (value: string) => value.replace(/[\\`*_{}[\]<>#]/g, '\\$&')
  const normalize = (value: string) => value.replace(/\s+/g, ' ').trim()
  const articleSelector = 'article,[role="article"],[itemprop~="articleBody"]'
  const pageChrome = 'nav,aside,footer,dialog,[role="dialog"],[role="navigation"],[role="complementary"]'
  const preface = new Array<Element>()
  let root = scope
  let titleElement: Element | undefined
  let lead = ''

  function firstHeading(element: Element): Element | undefined {
    return [element, ...element.querySelectorAll('h1,[role="heading"][aria-level="1"]')].find(
      (candidate) =>
        candidate.matches('h1,[role="heading"][aria-level="1"]') &&
        !candidate.closest(pageChrome) &&
        readable(candidate) &&
        Boolean(normalize(text(candidate))),
    )
  }

  if (!explicitRoot) {
    let longest = 0
    const articles = Array.from(scope.querySelectorAll(articleSelector)).filter(
      (candidate) => !candidate.closest(pageChrome) && readable(candidate),
    )
    for (const candidate of articles) {
      if (Date.now() >= deadline) break
      const length = text(candidate).trim().length
      if (length <= longest) continue
      longest = length
      root = candidate
    }

    titleElement = firstHeading(root)
    if (!titleElement && root !== scope) {
      // A header and its summary can sit alongside an article instead of inside it.
      for (let branch = root; branch !== scope && branch.parentElement; branch = branch.parentElement) {
        const siblings: Element[] = []
        for (
          let node = branch.previousElementSibling, count = 0;
          node && count < 6 && Date.now() < deadline;
          node = node.previousElementSibling, count++
        ) {
          if (excluded.has(node) || !readable(node) || node.matches(pageChrome)) continue
          if (node.matches(articleSelector) || node.querySelector(articleSelector) || text(node).length > 5000) break
          siblings.unshift(node)
          titleElement = firstHeading(node)
          if (titleElement) break
        }
        preface.unshift(...siblings)
        if (titleElement) break
      }
      if (!titleElement) preface.length = 0
    }

    const title = titleElement ? normalize(text(titleElement)) : ''
    const singleArticle = articles.filter((candidate) => !candidate.parentElement?.closest(articleSelector)).length <= 1
    const article = title || singleArticle ? readStructuredArticle(scope.ownerDocument, title) : undefined
    const meta = (selector: string) =>
      singleArticle ? (scope.ownerDocument.querySelector(selector)?.getAttribute('content') ?? '') : ''
    const titleText =
      title || clean(article?.headline, 512) || (singleArticle ? clean(scope.ownerDocument.title, 512) : '')
    const header = preface[0] ?? titleElement?.closest('header') ?? root.querySelector('header')
    const author = valueList(article?.author, (item) => clean(asRecord(item)?.name ?? item, 120), 5).join('、')
    const authorNode = header?.querySelector('[rel~="author"],[itemprop~="author"]')
    const authorText =
      author || clean(authorNode && readable(authorNode) ? text(authorNode) : meta('meta[name="author"]'), 120)
    const date =
      clean(article?.datePublished, 64) ||
      clean(
        header?.querySelector('time[datetime]')?.getAttribute('datetime') ??
          meta('meta[property="article:published_time"]'),
        64,
      )
    const tags = valueList(
      article?.keywords ??
        (singleArticle
          ? Array.from(scope.ownerDocument.querySelectorAll('meta[property="article:tag"]')).map((tag) =>
              tag.getAttribute('content'),
            )
          : undefined),
      (item) => clean(item, 120),
      12,
    )
    const abstract =
      clean(article?.abstract, 1800) ||
      (!preface.length && singleArticle && article ? clean(article.description, 1800) : '')
    const byline = [authorText, date].filter(Boolean).map(escape).join(' · ')
    lead =
      block(titleText ? `# ${escape(titleText)}` : '') +
      block(byline) +
      block(tags.length ? `标签 ${tags.map(escape).join('、')}` : '') +
      block(escape(abstract))
  }

  function clean(value: unknown, maxChars: number): string {
    return typeof value === 'string' ? normalize(value.slice(0, maxChars)) : ''
  }

  function asRecord(value: unknown): Record<string, unknown> | undefined {
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
  }

  function valueList(value: unknown, format: (item: unknown) => string, max: number): string[] {
    return [...new Set((Array.isArray(value) ? value : [value]).slice(0, max).map(format).filter(Boolean))]
  }

  function readStructuredArticle(doc: Document, title: string): Record<string, unknown> | undefined {
    const articles: Record<string, unknown>[] = []
    for (const script of Array.from(doc.querySelectorAll('script[type="application/ld+json"]')).slice(0, 12)) {
      const content = script.textContent ?? ''
      if (!content || content.length > 100_000 || Date.now() >= deadline) continue
      let queue: unknown[]
      try {
        queue = [JSON.parse(content)]
      } catch {
        continue
      }
      for (let index = 0; index < Math.min(queue.length, 64); index++) {
        const value = queue[index]
        if (Array.isArray(value)) queue.push(...value.slice(0, 32))
        const record = asRecord(value)
        if (!record) continue
        if (Array.isArray(record['@graph'])) queue.push(...record['@graph'].slice(0, 32))
        const kinds = valueList(record['@type'], (kind) => clean(kind, 120), 8)
        if (
          !kinds.some((kind) => /^(?:https?:\/\/schema\.org\/)?(?:[A-Za-z]*Article|[A-Za-z]*BlogPosting)$/.test(kind))
        )
          continue
        if (title && clean(record.headline ?? record.name, 512) === title) return record
        articles.push(record)
      }
    }
    return !title && articles.length === 1 ? articles[0] : undefined
  }
  const fenceFor = (value: string, minimum: number) => {
    const longest = (value.match(/`+/g) ?? []).reduce((length, run) => Math.max(length, run.length), 0)
    return '`'.repeat(Math.max(minimum, longest + 1))
  }

  function urlFor(element: Element, raw: string | null, image = false): string | undefined {
    if (!raw) return undefined
    try {
      let url = new URL(raw, element.ownerDocument.baseURI)
      const original = image && url.pathname.endsWith('/_next/image') ? url.searchParams.get('url') : null
      if (original) url = new URL(original, url.origin)
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
      url.username = ''
      url.password = ''
      url.search = ''
      url.hash = ''
      return `<${url.href.replace(/[<>]/g, (character) => encodeURIComponent(character))}>`
    } catch {
      return undefined
    }
  }

  function childrenOf(node: Element | ShadowRoot): NodeListOf<ChildNode> | Node[] {
    if ('localName' in node) {
      if (node.localName === 'slot') {
        const slot = node as HTMLSlotElement
        const assigned = slot.assignedNodes({ flatten: true })
        if (assigned.length) return assigned
      }
      if (node.shadowRoot) return node.shadowRoot.childNodes
    }
    return node.childNodes
  }

  function children(element: Element, depth: number): string {
    let result = ''
    for (const node of childrenOf(element)) {
      const chunk = render(node, depth + 1)
      if (chunk.startsWith('\n\n')) result = result.trimEnd() + chunk
      else result += result.endsWith('\n\n') ? chunk.trimStart() : chunk
      if (result.length <= limit) continue
      truncated = true
      return result.slice(0, limit + 1)
    }
    return result
  }

  function table(element: HTMLTableElement, depth: number): string {
    const rows: string[][] = []
    let headerIndex = -1
    let width = 0
    let consumed = 0
    for (const row of element.rows) {
      if (Date.now() >= deadline || consumed > limit) {
        truncated = true
        break
      }
      if (!readable(row)) continue
      const values: string[] = []
      for (const cell of row.cells) {
        if (!readable(cell)) continue
        const content = children(cell, depth)
          .trim()
          .replace(/\s*\n\s*/g, '<br>')
          .replace(/\|/g, '\\|')
        values.push(content)
        for (let column = 1; column < cell.colSpan; column++) values.push('')
        consumed += content.length + cell.colSpan * 3
      }
      if (!values.length) continue
      if (
        headerIndex < 0 &&
        (row.parentElement?.localName === 'thead' || row.querySelector('th[scope="col"], th:not([scope])'))
      ) {
        headerIndex = rows.length
      }
      width = Math.max(width, values.length)
      rows.push(values)
    }
    if (!width) return ''
    const header = headerIndex < 0 ? [] : (rows.splice(headerIndex, 1)[0] ?? [])
    const line = (cells: string[]) =>
      `| ${Array.from({ length: width }, (_, index) => cells[index] ?? '').join(' | ')} |`
    const caption = element.caption ? children(element.caption, depth) : ''
    let result = `${block(caption)}${line(header)}\n|${' --- |'.repeat(width)}`
    for (const row of rows) {
      if (result.length > limit) {
        truncated = true
        break
      }
      result += `\n${line(row)}`
    }
    return block(result)
  }

  function render(node: Node, depth: number): string {
    if (Date.now() >= deadline || depth > 100) {
      truncated = true
      return ''
    }
    if (node.nodeType === Node.TEXT_NODE)
      return escape((node.textContent ?? '').slice(0, limit + 1)).replace(/\s+/g, ' ')
    if (node.nodeType !== Node.ELEMENT_NODE) return ''
    const element = node as Element
    if (element === titleElement || excluded.has(element) || element.matches(chrome)) return ''
    if (!readable(element)) return ''
    if (element.matches('footer,[role="contentinfo"]') && element !== root) return ''
    if (
      element.localName === 'header' &&
      element.parentElement?.localName !== 'article' &&
      !preface.includes(element) &&
      !element.contains(titleElement ?? root) &&
      element !== root
    )
      return ''

    const tag = element.localName
    if (tag === 'br') return '  \n'
    if (tag === 'hr') return block('---')
    if (tag === 'pre') {
      const code = element.querySelector('code') ?? element
      const language =
        code.getAttribute('data-language') ??
        element.getAttribute('data-language') ??
        code.className.match(/(?:^|\s)(?:language|lang)-([\w+-]+)/)?.[1] ??
        ''
      const codeText = (code.textContent ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '')
      const fence = fenceFor(codeText, 3)
      return block(`${fence + language.replace(/[^\w+-]/g, '')}\n${codeText}\n${fence}`)
    }
    if (tag === 'code') {
      const value = (element.textContent ?? '').replace(/\s+/g, ' ')
      const fence = fenceFor(value, 1)
      const padding = /^`|`$|^\s|\s$/.test(value) ? ' ' : ''
      return fence + padding + value + padding + fence
    }
    if (tag === 'img') {
      const alt = escape((element.getAttribute('alt') ?? '').replace(/\s+/g, ' ').trim())
      const image = element as HTMLImageElement
      const src =
        urlFor(element, image.currentSrc, true) ??
        urlFor(element, element.getAttribute('src'), true) ??
        urlFor(element, element.getAttribute('data-src'), true)
      return src ? `![${alt}](${src})` : alt
    }
    if (tag === 'table') return table(element as HTMLTableElement, depth)
    if (tag === 'ol' || tag === 'ul') {
      const list = element as HTMLOListElement
      let index =
        tag === 'ol' && list.hasAttribute('start')
          ? list.start
          : tag === 'ol' && list.reversed
            ? list.querySelectorAll(':scope > li').length
            : 1
      const items: string[] = []
      let consumed = 0
      for (const item of element.children) {
        if (item.localName !== 'li' || !readable(item)) continue
        if (Date.now() >= deadline || consumed > limit) {
          truncated = true
          break
        }
        if (tag === 'ol' && item.hasAttribute('value')) index = (item as HTMLLIElement).value
        const marker = tag === 'ol' ? `${index}. ` : '- '
        const value = children(item, depth + 1)
          .trim()
          .replace(/\n[ \t]*\n+/g, '\n\n')
        if (value) items.push(marker + value.replace(/\n(?!\n)/g, `\n${' '.repeat(marker.length)}`))
        consumed += value.length + marker.length
        index += list.reversed ? -1 : 1
      }
      return block(items.join('\n'))
    }
    if (tag === 'iframe' || tag === 'canvas' || tag === 'video' || tag === 'audio') {
      const label = escape(
        element.getAttribute('aria-label') || element.getAttribute('title') || children(element, depth),
      )
      return block(label)
    }

    const content = children(element, depth)
    if (/^h[1-6]$/.test(tag)) return block(`${'#'.repeat(Number(tag[1]))} ${content.trim()}`)
    if (tag === 'blockquote')
      return block(
        content
          .trim()
          .split('\n')
          .map((line) => `> ${line}`)
          .join('\n'),
      )
    if (tag === 'a') {
      const href = urlFor(element, element.getAttribute('href'))
      return href && content.trim() ? `[${content.trim()}](${href})` : content
    }
    if (tag === 'strong' || tag === 'b') return content.trim() ? `**${content.trim()}**` : ''
    if (tag === 'em' || tag === 'i') return content.trim() ? `*${content.trim()}*` : ''
    if (
      tag === 'p' ||
      tag === 'figure' ||
      tag === 'figcaption' ||
      tag === 'section' ||
      tag === 'div' ||
      tag === 'header' ||
      tag === 'details' ||
      tag === 'summary'
    )
      return block(content)
    return content
  }

  const markdown = (lead + [...preface, root].map((section) => block(render(section, 0))).join('')).trim()
  const end = markdown.length > limit && /[\uD800-\uDBFF]/.test(markdown[limit - 1]) ? limit - 1 : limit
  return { markdown: markdown.slice(0, end), truncated: truncated || markdown.length > end }
}
