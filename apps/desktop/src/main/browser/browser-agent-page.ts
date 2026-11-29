import type { WebContents } from 'electron'
import {
  browserSnapshotLimits,
  type BrowserAgentElement,
  type BrowserAgentOverlaySummary,
  type BrowserAgentPageSnapshot,
  type BrowserAgentSelectorTarget,
  type BrowserAgentViewport,
  type BrowserContentState,
  type BrowserDomCondition,
  type BrowserExtractAttribute,
  type BrowserExtractFieldSpec,
  type BrowserReadOptions,
  type BrowserSelectOption,
  type BrowserSelectSingleOption,
} from '@pi-meme/contracts/browser-agent'
import type { BrowserRect } from '@pi-meme/contracts/browser'
import { SystemReadError, type ReadErrorCode } from '@pi-meme/contracts/system-read'

export type BrowserPageResolvedTarget = {
  elementId?: string
  x: number
  y: number
  rect: { x: number; y: number; width: number; height: number }
  tag: string
  role: string | null
  isFileInput: boolean
  isEditable: boolean
  isSelect: boolean
  mayNavigate?: boolean
  fileSelector?: string
  directValueFallback?: boolean
}

type BrowserPageRequest =
  | { type: 'read'; prefix: string; options?: BrowserReadOptions }
  | { type: 'query'; prefix: string; target: BrowserAgentSelectorTarget; limit: number; interactiveOnly?: boolean }
  | {
      type: 'extract'
      itemCss: string
      fields: Record<string, BrowserExtractFieldSpec>
      root?: BrowserAgentSelectorTarget
      limit: number
      offset: number
    }
  | {
      type: 'probe'
      condition:
        | BrowserDomCondition
        | { kind: 'selector'; documentId?: number; target: BrowserAgentSelectorTarget; state: 'visible' | 'hidden' }
    }
  | {
      type: 'resolve'
      prefix: string
      target: BrowserAgentSelectorTarget
      allowHiddenFile?: boolean
      intent?: 'click' | 'input' | 'file'
    }
  | {
      type: 'prepareInput'
      prefix: string
      target: BrowserAgentSelectorTarget
      mode: 'replace' | 'append' | 'type'
      text: string
    }
  | { type: 'pasteDom'; prefix: string; target: BrowserAgentSelectorTarget | null; text: string; html?: string }
  | { type: 'contentState' }
  | { type: 'viewport' }
  | { type: 'domStable'; quietMs: number; since?: number }
  | { type: 'elementRect'; target: BrowserAgentSelectorTarget }
  | { type: 'selectText'; target: BrowserAgentSelectorTarget }
  | { type: 'focus'; prefix: string; target: BrowserAgentSelectorTarget }
  | { type: 'select'; prefix: string; target: BrowserAgentSelectorTarget; option: BrowserSelectOption }
  | { type: 'scrollPrep'; prefix: string; target?: BrowserAgentSelectorTarget; to?: 'top' | 'bottom' }
  | { type: 'scrollFallback'; deltaX: number; deltaY: number; target?: BrowserAgentSelectorTarget }
  | { type: 'clearFileMarker'; marker: string }
  | { type: 'uiState' }

type BrowserUiState = {
  activeTag: string
  activeId: string
  activeValue: string
  overlayCount: number
  expandedCount: number
  dialogOpen: boolean
}

type BrowserExtractResult = {
  total: number
  offset: number
  nextOffset?: number
  items: Array<Record<string, string | string[] | null>>
}

type BrowserPageResults = {
  read: BrowserAgentPageSnapshot
  query: BrowserAgentElement[]
  extract: BrowserExtractResult
  probe: boolean
  contentState: BrowserContentState
  viewport: BrowserAgentViewport
  domStable: boolean
  elementRect: BrowserRect
  selectText: { text: string; truncated: boolean }
  resolve: BrowserPageResolvedTarget
  prepareInput: BrowserPageResolvedTarget & { fallbackApplied: boolean }
  pasteDom: { handled: boolean; x?: number; y?: number }
  focus: null
  select: boolean
  scrollPrep: { x: number; y: number; scrollX: number; scrollY: number; applied: boolean }
  scrollFallback: { x: number; y: number }
  clearFileMarker: null
  uiState: BrowserUiState
}

const pageErrors = {
  'stale-document': ['stale-cursor', '网页文档已变化，请重新调用 browser.read'],
  'stale-element': ['stale-cursor', '网页控件已变化，请重新调用 browser.read'],
  'target-not-found': ['not-found', '未找到匹配的网页元素，请重新读取页面或调整选择器'],
  'target-ambiguous': ['invalid-input', '匹配到多个网页元素，请指定 nth 索引或更精确的选择器'],
  'invalid-selector': ['invalid-input', 'CSS 选择器语法无效'],
  'invalid-target': ['invalid-input', '网页目标必须是非空的控件 ID 或选择器'],
  'selection-empty': ['invalid-input', '目标没有可选择的页面文字'],
  'element-disabled': ['disabled', '网页控件已禁用或位于不可操作的区域'],
  'element-unfocusable': ['disabled', '无法将键盘焦点置于指定控件'],
  'not-editable': ['invalid-input', '指定控件不可填写'],
  'not-clickable': ['invalid-input', '指定控件被遮挡或位于可见视口之外，请重新读取或关闭挡住控件的浮层'],
  'not-select': ['invalid-input', '请选择原生下拉控件'],
  'not-multiple-select': ['invalid-input', '单选下拉控件不支持传入多个选项或清空'],
  'option-missing': ['not-found', '下拉菜单中没有该选项'],
  'option-ambiguous': ['invalid-input', '匹配到多个下拉选项，请使用唯一的值或显示标签'],
  'option-disabled': ['disabled', '下拉选项已禁用或隐藏'],
  'text-empty': ['invalid-input', '等待的文字必须包含非空白字符'],
  'page-timeout': ['timeout', '网页未在截止时间前完成操作，请检查页面状态'],
} as const satisfies Record<string, readonly [ReadErrorCode, string]>

type PageError = keyof typeof pageErrors
type PageResponse<T> = { ok: true; result: T } | { ok: false; reason: PageError; detail?: string }

// This function runs in the guest's isolated world and must have no external runtime references.
function browserAgentPage(
  documentId: number,
  url: string,
  deadline: number,
  limits: typeof browserSnapshotLimits,
  request: BrowserPageRequest,
): PageResponse<BrowserPageResults[keyof BrowserPageResults]> {
  const fail = (reason: PageError, detail?: string) => ({
    ok: false as const,
    reason,
    ...(detail ? { detail } : {}),
  })
  const ok = <T>(result: T) => ({ ok: true as const, result })
  const navigationKey = (raw: string) => {
    try {
      const parsed = new URL(raw)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return `${parsed.origin}${parsed.pathname}${parsed.search}`
      }
      return raw
    } catch {
      return raw
    }
  }
  if (Date.now() >= deadline) return fail('page-timeout')
  if (navigationKey(location.href) !== navigationKey(url)) return fail('stale-document')

  type Reference = {
    id: string
    element: Element
    identity: string
    frameId?: string
    offsetX: number
    offsetY: number
  }
  type DomObservation = { observer: MutationObserver; changedAt: number; timer?: number }
  const isolated = globalThis as typeof globalThis & {
    piAgentPage?: {
      documentId: number
      url: string
      references: Map<string, Reference>
      seq: number
      dom?: DomObservation
    }
  }
  const normalize = (value: string) => value.replace(/\s+/g, ' ').trim()
  // Same-origin frames have their own DOM constructors even when this world can access their nodes.
  const isElement = (node: Node): node is Element => node.nodeType === Node.ELEMENT_NODE
  const isDocument = (node: Node): node is Document => node.nodeType === Node.DOCUMENT_NODE
  const isHtml = (element: Element): element is HTMLElement => element.namespaceURI === 'http://www.w3.org/1999/xhtml'
  const isShadowRoot = (node: Node): node is ShadowRoot =>
    node.nodeType === Node.DOCUMENT_FRAGMENT_NODE && 'host' in node
  if (
    !isolated.piAgentPage ||
    isolated.piAgentPage.documentId !== documentId ||
    navigationKey(isolated.piAgentPage.url) !== navigationKey(url)
  ) {
    isolated.piAgentPage?.dom?.observer.disconnect()
    clearTimeout(isolated.piAgentPage?.dom?.timer)
    isolated.piAgentPage = { documentId, url, references: new Map(), seq: 0 }
  } else {
    isolated.piAgentPage.url = url
  }
  const state = isolated.piAgentPage
  const visible = (element: Element) =>
    element.getClientRects().length > 0 && element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  const isClosingOverlay = (element: Element) =>
    Boolean(
      element.matches('[data-ending-style],[data-closed],[data-state="closed"],[data-leave]') ||
      element.closest('[data-ending-style],[data-closed],[data-state="closed"],[data-leave]'),
    )
  const isOverlayVisible = (element: Element) =>
    element.getClientRects().length > 0 &&
    element.checkVisibility({ opacityProperty: false, visibilityProperty: true }) &&
    !isClosingOverlay(element)
  const isHiddenSubtree = (element: Element) =>
    element.getAttribute('aria-hidden') === 'true' || Boolean(element.closest('[aria-hidden="true"],[inert]'))
  const disabled = (element: Element) =>
    element.matches(':disabled') || Boolean(element.closest('[inert], [aria-disabled="true"]'))
  const readOnly = (element: Element) => element.matches('[readonly], [aria-readonly="true"]')
  const optionUnavailable = (option: HTMLOptionElement) => {
    const style = getComputedStyle(option)
    return (
      disabled(option) ||
      Boolean(option.closest('[hidden]')) ||
      style.display === 'none' ||
      style.visibility !== 'visible'
    )
  }

  const interactiveRoles = new Set([
    'button',
    'checkbox',
    'combobox',
    'gridcell',
    'link',
    'listbox',
    'menuitem',
    'menuitemcheckbox',
    'menuitemradio',
    'option',
    'radio',
    'scrollbar',
    'searchbox',
    'slider',
    'spinbutton',
    'switch',
    'tab',
    'textbox',
    'treeitem',
  ])
  const nativeRoles: Record<string, string> = {
    button: 'button',
    textarea: 'textbox',
    summary: 'button',
    table: 'table',
    tr: 'row',
    td: 'cell',
    th: 'columnheader',
    progress: 'progressbar',
    output: 'status',
    img: 'img',
    h1: 'heading',
    h2: 'heading',
    h3: 'heading',
    h4: 'heading',
    h5: 'heading',
    h6: 'heading',
  }
  const decorativeTags = new Set(['svg', 'path', 'circle', 'rect', 'line', 'polygon', 'polyline', 'i', 'img'])
  const stopAncestorTags = new Set(['html', 'body', 'main', 'nav', 'ul', 'ol', 'section', 'article', 'table', 'tbody'])
  const nativeControlTags = new Set(['button', 'input', 'textarea', 'select', 'summary'])

  function roleFor(element: Element): string | null {
    const explicit = element.getAttribute('role')?.trim().split(/\s+/, 1)[0]
    if (explicit) return explicit.toLowerCase().slice(0, 64)
    if (element.localName === 'input') {
      const inputType = (element.getAttribute('type') ?? 'text').toLowerCase()
      switch (inputType) {
        case 'hidden':
          return null
        case 'checkbox':
          return 'checkbox'
        case 'radio':
          return 'radio'
        case 'range':
          return 'slider'
        case 'number':
          return 'spinbutton'
        case 'button':
        case 'submit':
        case 'reset':
        case 'image':
        case 'file':
          return 'button'
        case 'search':
          return element.getAttribute('list') ? 'combobox' : 'searchbox'
        default:
          return element.getAttribute('list') ? 'combobox' : 'textbox'
      }
    }
    if (element.localName === 'select') {
      const el = element as HTMLSelectElement
      return el.multiple || el.size > 1 ? 'listbox' : 'combobox'
    }
    if (element.matches('a[href]')) return 'link'
    if (isHtml(element) && element.isContentEditable) return 'textbox'
    return Object.hasOwn(nativeRoles, element.localName) ? nativeRoles[element.localName] : null
  }

  function isEditableElement(element: Element): boolean {
    if (isHtml(element) && element.isContentEditable) return true
    if (element.localName === 'textarea') return true
    if (element.localName === 'input') {
      const t = (element.getAttribute('type') ?? 'text').toLowerCase()
      return !['file', 'hidden', 'button', 'submit', 'reset', 'checkbox', 'radio'].includes(t)
    }
    return false
  }

  function hasNonNegativeTabIndex(element: Element): boolean {
    const raw = element.getAttribute('tabindex')
    if (raw === null) return false
    const parsed = Number.parseInt(raw.trim(), 10)
    return Number.isFinite(parsed) && parsed >= 0
  }

  function isExplicitInteractive(element: Element, role: string | null): boolean {
    if (element.localName === 'input' && (element as HTMLInputElement).type === 'hidden') return false
    if (element.matches('a[href],button,input,textarea,select,summary')) return true
    if (isHtml(element) && element.isContentEditable) return true
    if (role !== null && interactiveRoles.has(role)) return true
    return hasNonNegativeTabIndex(element)
  }

  function isNativeInteractiveControl(element: Element): boolean {
    if (element.localName === 'input' && (element as HTMLInputElement).type === 'hidden') return false
    return nativeControlTags.has(element.localName) || element.matches('a[href]')
  }

  function isCursorPointerBoundary(element: Element): boolean {
    if (!visible(element)) return false
    const style = getComputedStyle(element)
    if (style.cursor !== 'pointer') return false
    const parent = element.parentElement
    if (parent && getComputedStyle(parent).cursor === 'pointer') return false
    if (
      decorativeTags.has(element.localName) &&
      !element.getAttribute('aria-label') &&
      !element.getAttribute('alt') &&
      !element.getAttribute('title') &&
      !normalize(element.textContent ?? '')
    ) {
      return false
    }
    const box = element.getBoundingClientRect()
    if (box.width < 8 || box.height < 8 || box.width > 1200 || box.height > 360) return false
    if (
      element.querySelector(
        'a[href],button,input:not([type="hidden"]),textarea,select,summary,[role="button"],[role="link"],[role="tab"],[role="menuitem"],[role="checkbox"],[role="radio"],[role="switch"],[contenteditable]',
      )
    ) {
      return false
    }
    return normalize(element.textContent ?? '').length <= 160
  }

  function hasInteractiveAncestor(element: Element, stopAt?: Element): boolean {
    let cur = element.parentElement
    while (cur && cur !== stopAt) {
      if (isExplicitInteractive(cur, roleFor(cur)) || isCursorPointerBoundary(cur)) return true
      cur = cur.parentElement
    }
    return false
  }

  function renderedText(element: Element) {
    // eslint-disable-next-line unicorn/prefer-dom-node-text-content
    return isHtml(element) ? element.innerText : (element.textContent ?? '')
  }

  function labelText(label: HTMLLabelElement, control: Element) {
    if (!label.contains(control)) return renderedText(label)
    const range = label.ownerDocument.createRange()
    range.selectNodeContents(label)
    range.setEndBefore(control)
    const before = range.toString()
    range.selectNodeContents(label)
    range.setStartAfter(control)
    return `${before} ${range.toString()}`
  }

  function nameFor(element: Element, role: string | null): string {
    const doc = element.ownerDocument
    const labelledBy = element.getAttribute('aria-labelledby')?.trim()
    if (labelledBy) {
      const text = normalize(
        labelledBy
          .split(/\s+/)
          .map((id) => doc.getElementById(id)?.textContent ?? '')
          .join(' '),
      )
      if (text) return text.slice(0, 300)
    }
    const ariaLabel = normalize(element.getAttribute('aria-label') ?? '')
    if (ariaLabel) return ariaLabel.slice(0, 300)
    if (
      element.localName === 'input' ||
      element.localName === 'select' ||
      element.localName === 'textarea' ||
      element.localName === 'button'
    ) {
      const labels = (element as HTMLInputElement).labels
      if (labels) {
        const text = normalize(Array.from(labels, (label) => labelText(label, element)).join(' '))
        if (text) return text.slice(0, 300)
      }
    }
    const alt = element.getAttribute('alt') ?? element.querySelector('img[alt]')?.getAttribute('alt') ?? ''
    if (element.localName === 'input' && ['button', 'submit', 'reset'].includes((element as HTMLInputElement).type))
      return normalize((element as HTMLInputElement).value || alt || element.getAttribute('title') || '').slice(0, 300)
    const fromContent = role !== 'textbox' && !['input', 'select', 'textarea'].includes(element.localName)
    const content = fromContent ? renderedText(element) : ''
    return normalize(
      content || alt || element.getAttribute('title') || element.getAttribute('placeholder') || '',
    ).slice(0, 300)
  }

  function conciseName(element: Element, role: string | null, name: string) {
    if (
      name.length <= 120 ||
      role !== 'link' ||
      element.hasAttribute('aria-label') ||
      element.hasAttribute('aria-labelledby')
    )
      return name
    const heading = element.querySelector('h1,h2,h3,h4,h5,h6,[role="heading"]')
    return normalize(element.getAttribute('title') || (heading?.textContent ?? '')) || name
  }

  function identityOf(element: Element, role: string | null, name: string) {
    const form = (element as HTMLInputElement).form ?? null
    return JSON.stringify([
      element.localName,
      role,
      name,
      element.getAttribute('type'),
      element.getAttribute('name'),
      element.getAttribute('href'),
      element.getAttribute('target'),
      form?.action,
      form?.method,
      element.getAttribute('formaction'),
      element.getAttribute('formmethod'),
    ])
  }

  function sanitizeHref(element: Element): string | undefined {
    const raw = element.getAttribute('href')
    if (!raw) return undefined
    try {
      const parsed = new URL(raw, element.ownerDocument.baseURI)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined
      parsed.username = ''
      parsed.password = ''
      parsed.search = ''
      parsed.hash = ''
      return parsed.href.slice(0, 2048)
    } catch {
      return undefined
    }
  }

  function readValue(element: Element, name: string) {
    if (element.localName === 'input') {
      const input = element as HTMLInputElement
      if (['password', 'file', 'hidden'].includes(input.type)) return undefined
      if (/\b(?:one-time-code|current-password|new-password|cc-number|cc-csc)\b/i.test(input.autocomplete))
        return undefined
      const labels = `${name} ${input.name} ${input.id}`.replace(/[_-]/g, ' ')
      if (/\b(?:password|passcode|otp|2fa|verification *code|one *time *(?:password|code))\b|密码|验证码/i.test(labels))
        return undefined
    }
    if (['input', 'select', 'textarea', 'button'].includes(element.localName)) {
      return ((element as HTMLInputElement).value ?? '').slice(0, 1024)
    }
    return undefined
  }

  function ariaState(element: Element, attribute: string) {
    const value = element.getAttribute(attribute)
    return value === 'true' ? true : value === 'false' ? false : undefined
  }

  function isScrollableElement(element: Element) {
    if (element.scrollHeight <= element.clientHeight + 2 && element.scrollWidth <= element.clientWidth + 2) return false
    const style = getComputedStyle(element)
    return /auto|scroll/.test(`${style.overflowY} ${style.overflowX}`)
  }

  type Collected = { element: Element; frameId?: string; offsetX: number; offsetY: number }

  function frameLocation(frame: HTMLIFrameElement, parentId?: string) {
    const box = frame.getBoundingClientRect()
    const style = getComputedStyle(frame)
    const label = frame.name || frame.id || `${Math.round(box.x)},${Math.round(box.y)}`
    return {
      id: parentId ? `${parentId}/${label}` : `frame:${frame.id || label}`,
      x: box.x + (Number.parseFloat(style.borderLeftWidth) || 0) + (Number.parseFloat(style.paddingLeft) || 0),
      y: box.y + (Number.parseFloat(style.borderTopWidth) || 0) + (Number.parseFloat(style.paddingTop) || 0),
    }
  }

  function walkDom(
    rootNode: ParentNode,
    frameId: string | undefined,
    offsetX: number,
    offsetY: number,
    visitor: (item: Collected) => boolean | void,
  ): boolean {
    const doc = isDocument(rootNode) ? rootNode : (rootNode.ownerDocument ?? document)
    const walker = doc.createTreeWalker(rootNode, NodeFilter.SHOW_ELEMENT)
    let current = isElement(rootNode) ? rootNode : walker.nextNode()
    while (current) {
      if (Date.now() >= deadline) return false
      if (isElement(current)) {
        if (visitor({ element: current, frameId, offsetX, offsetY }) === false) return true
        if (current.shadowRoot) {
          if (!walkDom(current.shadowRoot, frameId, offsetX, offsetY, visitor)) return false
        }
        if (current.localName === 'iframe') {
          const frame = current as HTMLIFrameElement
          try {
            const frameDoc = frame.contentDocument
            if (frameDoc && visible(frame)) {
              const child = frameLocation(frame, frameId)
              if (!walkDom(frameDoc, child.id, offsetX + child.x, offsetY + child.y, visitor)) return false
            }
          } catch {
            // Cross-origin iframe is handled via CDP Accessibility tree.
          }
        }
      }
      current = walker.nextNode()
    }
    return true
  }

  function isInteractiveCandidate(element: Element, role: string | null) {
    if (element.localName === 'input' && (element as HTMLInputElement).type === 'hidden') return false
    if (isExplicitInteractive(element, role)) {
      if (hasInteractiveAncestor(element) && !isNativeInteractiveControl(element)) return false
      return true
    }
    if (hasInteractiveAncestor(element)) return false
    return isCursorPointerBoundary(element)
  }

  function stableSelectorFor(element: Element, frameId?: string): string | undefined {
    if (frameId || element.ownerDocument !== document) return undefined
    const escapeAttr = (val: string) => val.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    const isUnique = (selector: string) => {
      if (selector.length > 160) return false
      try {
        return document.querySelectorAll(selector).length === 1
      } catch {
        return false
      }
    }
    const id = element.getAttribute('id')?.trim()
    if (id) {
      const sel = `#${CSS.escape(id)}`
      if (isUnique(sel)) return sel
    }
    const tag = element.localName
    for (const attr of ['data-testid', 'data-test-id', 'aria-label', 'name'] as const) {
      const val = element.getAttribute(attr)?.trim()
      if (val && val.length <= 120) {
        const sel = `${tag}[${attr}="${escapeAttr(val)}"]`
        if (isUnique(sel)) return sel
      }
    }
    if (tag === 'a') {
      const rawHref = element.getAttribute('href')?.trim()
      if (rawHref && rawHref !== '#' && rawHref.length <= 120) {
        const sel = `a[href="${escapeAttr(rawHref)}"]`
        if (isUnique(sel)) return sel
      }
    }
    return undefined
  }

  function promoteInteractiveAncestor(element: Element): Element {
    if (isInteractiveCandidate(element, roleFor(element))) return element
    let cur = element.parentElement
    for (let depth = 0; depth < 6 && cur && !stopAncestorTags.has(cur.localName); depth++) {
      const curRole = roleFor(cur)
      if (cur.localName === 'label') return cur
      if (isExplicitInteractive(cur, curRole)) {
        if (
          isNativeInteractiveControl(cur) ||
          ['button', 'link', 'tab', 'menuitem', 'option', 'checkbox', 'radio', 'switch'].includes(curRole ?? '')
        ) {
          return cur
        }
        const nestedControls = cur.querySelectorAll('a[href],button,input:not([type="hidden"]),textarea,select').length
        if (nestedControls <= 1) return cur
      }
      if (!hasInteractiveAncestor(cur) && isCursorPointerBoundary(cur)) return cur
      cur = cur.parentElement
    }
    return element
  }

  function resolveTargetForIntent(element: Element, intent: 'click' | 'input' | 'file'): Element {
    if (intent === 'file') {
      if (element.localName === 'input' && (element as HTMLInputElement).type === 'file') return element
      if (element.localName === 'label') {
        const ctl = (element as HTMLLabelElement).control
        if (ctl && ctl.localName === 'input' && (ctl as HTMLInputElement).type === 'file') return ctl
      }
      const nested = element.querySelectorAll('input[type="file"]')
      if (nested.length === 1) return nested[0]
      return promoteInteractiveAncestor(element)
    }
    if (intent === 'input') {
      if (isEditableElement(element)) return element
      if (element.localName === 'label') {
        const ctl = (element as HTMLLabelElement).control
        if (ctl && isEditableElement(ctl)) return ctl
      }
      const nested = Array.from(
        element.querySelectorAll('input,textarea,[contenteditable=""],[contenteditable="true"]'),
      ).filter((node) => isEditableElement(node) && visible(node))
      if (nested.length === 1) return nested[0]
      return element
    }
    return promoteInteractiveAncestor(element)
  }

  function registerReference(
    prefix: string,
    element: Element,
    role: string | null,
    name: string,
    frameId: string | undefined,
    offsetX: number,
    offsetY: number,
  ) {
    const identity = identityOf(element, role, name)
    for (const ref of state.references.values()) {
      if (ref.element === element && ref.identity === identity) {
        ref.frameId = frameId
        ref.offsetX = offsetX
        ref.offsetY = offsetY
        return ref.id
      }
    }
    const id = `${prefix}:${state.seq++}`
    state.references.set(id, { id, element, identity, frameId, offsetX, offsetY })
    while (state.references.size > limits.maxElements * 4) {
      const oldest = state.references.keys().next().value
      if (oldest === undefined) break
      state.references.delete(oldest)
    }
    return id
  }

  function projectElement(
    prefix: string,
    item: Collected,
    remainingOptions: { value: number },
    allowNonInteractive = false,
    allowOverlayOpacity = false,
  ): BrowserAgentElement | undefined {
    const { element, frameId, offsetX, offsetY } = item
    const role = roleFor(element)
    if (!allowNonInteractive && !isInteractiveCandidate(element, role)) return undefined
    if (!(allowOverlayOpacity ? isOverlayVisible(element) : visible(element))) return undefined
    const name = nameFor(element, role)
    const id = registerReference(prefix, element, role, name, frameId, offsetX, offsetY)
    const box = element.getBoundingClientRect()
    const rect = {
      x: Math.round(box.x + offsetX),
      y: Math.round(box.y + offsetY),
      width: Math.round(box.width),
      height: Math.round(box.height),
    }
    const inViewport =
      rect.y + rect.height > 0 && rect.y < innerHeight && rect.x + rect.width > 0 && rect.x < innerWidth
    const effectiveRole = role ?? (getComputedStyle(element).cursor === 'pointer' ? 'button' : null)
    const elType = element.getAttribute('type')?.slice(0, 64) ?? null
    const val = readValue(element, name)
    const href = sanitizeHref(element)
    const selector = stableSelectorFor(element, frameId)
    const isDisabled = disabled(element)
    const isReadOnly = readOnly(element)
    const checked =
      element.localName === 'input' && ['checkbox', 'radio'].includes((element as HTMLInputElement).type)
        ? (element as HTMLInputElement).indeterminate
          ? ('mixed' as const)
          : (element as HTMLInputElement).checked
        : element.getAttribute('aria-checked') === 'mixed'
          ? ('mixed' as const)
          : ariaState(element, 'aria-checked')
    const selected = ariaState(element, 'aria-selected')
    const expanded = ariaState(element, 'aria-expanded')
    const result: BrowserAgentElement = {
      id,
      tag: element.localName.slice(0, 128),
      role: effectiveRole,
      name,
      ...(elType !== null ? { type: elType } : {}),
      ...(val !== undefined ? { value: val } : {}),
      ...(href ? { href } : {}),
      ...(selector ? { selector } : {}),
      rect,
      inViewport,
      ...(isScrollableElement(element) ? { scrollable: true } : {}),
      ...(frameId ? { frameId } : {}),
      ...(isDisabled ? { disabled: true } : {}),
      ...(isReadOnly ? { readOnly: true } : {}),
      ...(checked !== undefined ? { checked } : {}),
      ...(selected !== undefined ? { selected } : {}),
      ...(expanded !== undefined ? { expanded } : {}),
    }
    if (element.localName === 'select') {
      const sel = element as HTMLSelectElement
      if (sel.multiple) result.multiple = true
      const count = Math.min(sel.options.length, remainingOptions.value, limits.optionsPerElement)
      result.options = []
      result.optionsTruncated = count < sel.options.length
      for (let index = 0; index < count; index++) {
        const option = sel.options[index]
        const optLabel = option.label.slice(0, 300)
        const optValue = option.value.length <= 1024 ? option.value : undefined
        result.optionsTruncated ||= option.label !== optLabel || optValue === undefined
        result.options.push({
          label: optLabel,
          value: optValue,
          selected: option.selected,
          disabled: optionUnavailable(option),
        })
      }
      remainingOptions.value -= count
    }
    return result
  }

  function isInsideAnyRoot(el: Element, roots: readonly Element[]): boolean {
    for (const root of roots) {
      if (root === el || root.contains(el)) return true
    }
    return false
  }

  function findMatches(
    target: BrowserAgentSelectorTarget,
    options?: { allowHiddenFile?: boolean; promoteInteractive?: boolean },
  ): { items: Collected[]; error?: PageError; detail?: string } {
    if (typeof target !== 'string' && (!target || typeof target !== 'object'))
      return { items: [], error: 'invalid-target' }
    const closingOverlays = collectOverlays(document).closing
    if (typeof target === 'string' || ('elementId' in target && typeof target.elementId === 'string')) {
      const id = typeof target === 'string' ? target : target.elementId
      if (!id.trim()) return { items: [], error: 'invalid-target' }
      const ref = state.references.get(id)
      if (!ref || !ref.element.isConnected) return { items: [], error: 'stale-element' }
      if (isInsideAnyRoot(ref.element, closingOverlays)) return { items: [], error: 'stale-element' }
      const isHiddenFile =
        options?.allowHiddenFile &&
        ref.element.localName === 'input' &&
        (ref.element as HTMLInputElement).type === 'file'
      const isEnteringOverlayEl =
        isOverlayVisible(ref.element) &&
        !isHiddenSubtree(ref.element) &&
        Boolean(
          ref.element.closest(
            '[data-starting-style],[data-open],[data-popup-open],dialog[open],[popover]:popover-open,[role="dialog"],[role="alertdialog"],[role="menu"]',
          ),
        )
      if (!isHiddenFile && !visible(ref.element) && !isEnteringOverlayEl) return { items: [], error: 'stale-element' }
      const role = roleFor(ref.element)
      if (identityOf(ref.element, role, nameFor(ref.element, role)) !== ref.identity) {
        return { items: [], error: 'stale-element' }
      }
      return {
        items: [{ element: ref.element, frameId: ref.frameId, offsetX: ref.offsetX, offsetY: ref.offsetY }],
      }
    }

    let scopeRoot: ParentNode = document
    let scopeFrameId: string | undefined
    let scopeOx = 0
    let scopeOy = 0
    if (typeof target === 'object' && target !== null && 'within' in target && target.within !== undefined) {
      const scoped = resolveSingle(target.within)
      if (scoped.error || !scoped.item)
        return { items: [], error: scoped.error ?? 'target-not-found', detail: scoped.detail }
      scopeRoot = scoped.item.element
      scopeFrameId = scoped.item.frameId
      scopeOx = scoped.item.offsetX
      scopeOy = scoped.item.offsetY
    }

    const items: Collected[] = []
    if ('css' in target) {
      let validCss = true
      try {
        document.querySelector(target.css)
      } catch {
        validCss = false
      }
      if (!validCss) return { items: [], error: 'invalid-selector' }

      const seen = new Set<Element>()
      const scanCss = (rootNode: ParentNode, frameId: string | undefined, ox: number, oy: number): boolean => {
        if (Date.now() >= deadline) return false
        for (const el of rootNode.querySelectorAll(target.css)) {
          if (seen.has(el)) continue
          seen.add(el)
          if (isInsideAnyRoot(el, closingOverlays) || isHiddenSubtree(el)) continue
          const isHiddenFile =
            options?.allowHiddenFile && el.localName === 'input' && (el as HTMLInputElement).type === 'file'
          if (isHiddenFile || visible(el)) {
            items.push({ element: el, frameId, offsetX: ox, offsetY: oy })
          }
        }
        const doc = isDocument(rootNode) ? rootNode : (rootNode.ownerDocument ?? document)
        const walker = doc.createTreeWalker(rootNode, NodeFilter.SHOW_ELEMENT)
        let cur = isElement(rootNode) ? rootNode : walker.nextNode()
        while (cur) {
          if (Date.now() >= deadline) return false
          if (isElement(cur)) {
            if (cur.shadowRoot && !scanCss(cur.shadowRoot, frameId, ox, oy)) return false
            if (cur.localName === 'iframe') {
              const frame = cur as HTMLIFrameElement
              try {
                const frameDoc = frame.contentDocument
                if (frameDoc && visible(frame)) {
                  const child = frameLocation(frame, frameId)
                  if (!scanCss(frameDoc, child.id, ox + child.x, oy + child.y)) return false
                }
              } catch {
                // Ignore cross-origin frame.
              }
            }
          }
          cur = walker.nextNode()
        }
        return true
      }
      if (!scanCss(scopeRoot, scopeFrameId, scopeOx, scopeOy)) return { items: [], error: 'page-timeout' }
      return { items }
    }

    if ('role' in target) {
      const targetRole = target.role.toLowerCase()
      const targetName = target.name !== undefined ? normalize(target.name) : undefined
      const exact = target.exact === true
      const done = walkDom(scopeRoot, scopeFrameId, scopeOx, scopeOy, (entry) => {
        if (!visible(entry.element) || isInsideAnyRoot(entry.element, closingOverlays)) return
        const elRole = roleFor(entry.element)
        if (elRole !== targetRole) return
        if (targetName !== undefined) {
          const elName = nameFor(entry.element, elRole)
          const brief = conciseName(entry.element, elRole, elName)
          const matchesName = (name: string) =>
            exact ? name === targetName : name.toLowerCase().includes(targetName.toLowerCase())
          if (!matchesName(elName) && (brief === elName || !matchesName(brief))) return
        }
        items.push(entry)
      })
      if (!done) return { items: [], error: 'page-timeout' }
      return { items }
    }

    if ('text' in target) {
      const needle = normalize(target.text)
      if (!needle) return { items: [], error: 'text-empty' }
      const exact = target.exact === true
      const lowerNeedle = needle.toLowerCase()
      const closingSet = closingOverlays.length ? new Set(closingOverlays) : undefined
      const allMatched: Collected[] = []
      const done = walkDom(scopeRoot, scopeFrameId, scopeOx, scopeOy, (entry) => {
        const el = entry.element
        if (!visible(el) || isInsideAnyRoot(el, closingOverlays)) return
        const rawTxt =
          closingSet && closingOverlays.some((ov) => el !== ov && el.contains(ov))
            ? collectMainText(el, closingSet, 100_000)
            : renderedText(el)
        const txt = normalize(rawTxt)
        if (!txt) return
        const matches = exact ? txt === needle : txt.toLowerCase().includes(lowerNeedle)
        if (matches) allMatched.push(entry)
      })
      if (!done) return { items: [], error: 'page-timeout' }
      const leafMatches: Collected[] = []
      for (let i = 0; i < allMatched.length; i++) {
        const candidate = allMatched[i]
        const hasChildMatch = allMatched.some((other, j) => j !== i && candidate.element.contains(other.element))
        if (!hasChildMatch) leafMatches.push(candidate)
      }
      if (options?.promoteInteractive === false) return { items: leafMatches }
      const seenElements = new Set<Element>()
      for (const match of leafMatches) {
        const promoted = promoteInteractiveAncestor(match.element)
        const finalEl = isElement(scopeRoot) && !scopeRoot.contains(promoted) ? match.element : promoted
        if (seenElements.has(finalEl)) continue
        seenElements.add(finalEl)
        items.push({ ...match, element: finalEl })
      }
      return { items }
    }

    return { items: [], error: 'target-not-found' }
  }

  function resolveSingle(
    target: BrowserAgentSelectorTarget,
    options?: { allowHiddenFile?: boolean; intent?: 'click' | 'input' | 'file'; promoteInteractive?: boolean },
  ): { item?: Collected; error?: PageError; detail?: string } {
    const { items, error, detail } = findMatches(target, options)
    if (error) return { error, detail }
    if (!items.length) return { error: 'target-not-found' }
    const nth = typeof target === 'object' && target !== null && 'nth' in target ? target.nth : undefined
    let picked: Collected
    if (nth !== undefined) {
      const idx = nth < 0 ? items.length + nth : nth
      if (idx < 0 || idx >= items.length) return { error: 'target-not-found' }
      picked = items[idx]
    } else {
      if (items.length > 1) {
        const preview = items
          .slice(0, 5)
          .map((entry, idx) => {
            const r = roleFor(entry.element)
            const nm = nameFor(entry.element, r).slice(0, 40)
            const sel = stableSelectorFor(entry.element, entry.frameId)
            const kind = r ?? entry.element.localName
            return `[${idx}] ${kind}${nm ? ` "${nm}"` : ''}${sel ? ` (${sel})` : ''}`
          })
          .join('；')
        return {
          error: 'target-ambiguous',
          detail: `匹配到 ${items.length} 个元素（可指定 nth 或 within 缩小范围）：${preview}`.slice(0, 480),
        }
      }
      picked = items[0]
    }
    if (
      options?.intent &&
      !(typeof target === 'string' || ('elementId' in target && typeof target.elementId === 'string'))
    ) {
      const resolvedEl = resolveTargetForIntent(picked.element, options.intent)
      if (resolvedEl !== picked.element) {
        picked = { ...picked, element: resolvedEl }
      }
    }
    return { item: picked }
  }

  function computeResolvedMeta(prefix: string, item: Collected, allowHiddenFile = false): BrowserPageResolvedTarget {
    const el = item.element
    if (!allowHiddenFile) {
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
    }
    const { rect: raw, offsetX: ox, offsetY: oy } = viewportBox(el)
    const rect = {
      x: Math.round(raw.x),
      y: Math.round(raw.y),
      width: Math.round(raw.width),
      height: Math.round(raw.height),
    }
    const role = roleFor(el)
    const name = nameFor(el, role)
    const id = registerReference(prefix, el, role, name, item.frameId, ox, oy)
    const isFileInput = el.localName === 'input' && (el as HTMLInputElement).type === 'file'
    const isSelect = el.localName === 'select'
    const isEditable =
      (isHtml(el) && el.isContentEditable) ||
      el.localName === 'textarea' ||
      (el.localName === 'input' &&
        !['file', 'hidden', 'button', 'submit', 'reset', 'checkbox', 'radio'].includes((el as HTMLInputElement).type))
    const link = el.closest('a[href]')
    return {
      elementId: id,
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
      rect,
      tag: el.localName,
      role,
      isFileInput,
      isEditable,
      isSelect,
      mayNavigate: Boolean(link && !link.getAttribute('href')?.startsWith('#') && !link.hasAttribute('download')),
    }
  }

  function viewportBox(el: Element, clipToFrame = false) {
    const box = el.getBoundingClientRect()
    const rect = { x: box.x, y: box.y, width: box.width, height: box.height }
    let ox = 0
    let oy = 0
    let curWin = el.ownerDocument.defaultView
    while (curWin && curWin !== window) {
      const frame = curWin.frameElement as HTMLIFrameElement | null
      if (!frame) break
      if (clipToFrame) {
        const left = Math.max(0, rect.x)
        const top = Math.max(0, rect.y)
        rect.width = Math.max(0, Math.min(curWin.innerWidth, rect.x + rect.width) - left)
        rect.height = Math.max(0, Math.min(curWin.innerHeight, rect.y + rect.height) - top)
        rect.x = left
        rect.y = top
      }
      const location = frameLocation(frame)
      ox += location.x
      oy += location.y
      rect.x += location.x
      rect.y += location.y
      curWin = frame.ownerDocument.defaultView
    }
    return { offsetX: ox, offsetY: oy, rect }
  }

  function hasInteractiveOverlayControl(root: Element): boolean {
    let found = false
    walkDom(root, undefined, 0, 0, ({ element }) => {
      if (element === root) return
      if (isHiddenSubtree(element) || isClosingOverlay(element)) return
      if (
        isOverlayVisible(element) &&
        isInteractiveCandidate(element, roleFor(element)) &&
        getComputedStyle(element).pointerEvents !== 'none'
      ) {
        found = true
        return false
      }
    })
    return found
  }

  function collectOverlays(rootNode: ParentNode): {
    active: Element[]
    closing: Element[]
    pointerNoneEmpty: Element[]
  } {
    const activeCandidates: Element[] = []
    const closingCandidates: Element[] = []
    const pointerNoneEmptyCandidates: Element[] = []
    const seen = new Set<Element>()
    const isActiveOverlayCandidate = (el: Element) => {
      if (isHiddenSubtree(el) || isClosingOverlay(el)) return false
      if (visible(el)) return true
      if (!isOverlayVisible(el)) return false
      return Boolean(
        el.matches('dialog[open],[popover]:popover-open,[data-starting-style],[data-open],[data-popup-open]') ||
        el.closest('[data-starting-style],[data-open],[data-popup-open]'),
      )
    }
    const classifyOverlay = (el: Element) => {
      if (seen.has(el) || isHiddenSubtree(el)) return
      seen.add(el)
      if (isClosingOverlay(el)) {
        if (
          el.getClientRects().length > 0 &&
          el.checkVisibility({ opacityProperty: false, visibilityProperty: true })
        ) {
          closingCandidates.push(el)
        }
        return
      }
      if (!isActiveOverlayCandidate(el)) return
      if (getComputedStyle(el).pointerEvents === 'none' && !hasInteractiveOverlayControl(el)) {
        pointerNoneEmptyCandidates.push(el)
        return
      }
      activeCandidates.push(el)
    }
    const overlaySelector =
      'dialog[open],dialog[data-ending-style],dialog[data-closed],dialog[data-state="closed"],dialog[data-leave],[popover]:popover-open,[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[role="tooltip"],[data-ending-style],[data-leave]'
    const fallbackSelector =
      'dialog[open],dialog[data-ending-style],dialog[data-closed],dialog[data-state="closed"],dialog[data-leave],[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[role="tooltip"],[data-ending-style],[data-leave]'
    const scanNode = (node: ParentNode) => {
      const doc = isDocument(node) ? node : (node.ownerDocument ?? document)
      try {
        for (const el of node.querySelectorAll(overlaySelector)) classifyOverlay(el)
      } catch {
        // Fallback if :popover-open is unsupported in an older selector engine.
        for (const el of node.querySelectorAll(fallbackSelector)) classifyOverlay(el)
      }
      for (const trigger of node.querySelectorAll('[aria-expanded="true"][aria-controls]')) {
        if (!visible(trigger) || isHiddenSubtree(trigger)) continue
        const controls = trigger.getAttribute('aria-controls')?.trim()
        if (!controls) continue
        for (const id of controls.split(/\s+/)) {
          const target = doc.getElementById(id)
          if (target && !trigger.contains(target) && (isDocument(node) || node.contains(target))) {
            classifyOverlay(target)
          }
        }
      }
    }
    scanNode(rootNode)
    walkDom(rootNode, undefined, 0, 0, ({ element }) => {
      if (element.shadowRoot) scanNode(element.shadowRoot)
    })
    const dedupOuter = (list: Element[]) =>
      list.filter((cand) => !list.some((other) => other !== cand && other.contains(cand)))
    return {
      active: dedupOuter(activeCandidates),
      closing: dedupOuter(closingCandidates),
      pointerNoneEmpty: dedupOuter(pointerNoneEmptyCandidates),
    }
  }

  function overlayLabelFor(el: Element): string | undefined {
    const doc = el.ownerDocument
    const labelledBy = el.getAttribute('aria-labelledby')?.trim()
    if (labelledBy) {
      const text = normalize(
        labelledBy
          .split(/\s+/)
          .map((id) => doc.getElementById(id)?.textContent ?? '')
          .join(' '),
      )
      if (text) return text.slice(0, 120)
    }
    const ariaLabel = normalize(el.getAttribute('aria-label') ?? '')
    return ariaLabel ? ariaLabel.slice(0, 120) : undefined
  }

  function collectMainText(
    rootNode: ParentNode,
    excludeRoots: Set<Element>,
    maxChars = limits.text + 1024,
    checkOpacity = true,
  ): string {
    const chunks: string[] = []
    let total = 0
    const skipTags = new Set(['script', 'style', 'noscript', 'template'])
    const isExcluded = (el: Element) => {
      if (isHiddenSubtree(el)) return true
      for (const root of excludeRoots) {
        if (root === el || root.contains(el)) return true
      }
      return false
    }
    const extractFrom = (node: ParentNode) => {
      if (total >= maxChars) return
      const doc = isDocument(node) ? node : (node.ownerDocument ?? document)
      const rootEl = isDocument(node) ? (node.body ?? node.documentElement) : node
      if (!rootEl || (isElement(rootEl) && isExcluded(rootEl))) return
      const nested: ParentNode[] = []
      const collectNested = (element: Element) => {
        if (element.shadowRoot) nested.push(element.shadowRoot)
        if (element.localName === 'iframe') {
          const frameDoc = (element as HTMLIFrameElement).contentDocument
          if (frameDoc?.body && visible(element)) nested.push(frameDoc)
        }
      }
      if (isElement(rootEl)) collectNested(rootEl)
      const walker = doc.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
        acceptNode: (cur) => {
          if (isElement(cur)) {
            if (
              skipTags.has(cur.localName) ||
              excludeRoots.has(cur) ||
              cur.getAttribute('aria-hidden') === 'true' ||
              cur.hasAttribute('inert') ||
              !cur.checkVisibility({ opacityProperty: checkOpacity, visibilityProperty: true })
            ) {
              return NodeFilter.FILTER_REJECT
            }
            collectNested(cur)
            return NodeFilter.FILTER_SKIP
          }
          return NodeFilter.FILTER_ACCEPT
        },
      })
      const range = doc.createRange()
      let prevBlock: Element | null = null
      let lineBuf = ''
      const flushLine = () => {
        const trimmed = normalize(lineBuf)
        lineBuf = ''
        if (!trimmed) return
        chunks.push(trimmed)
        total += trimmed.length + 1
      }
      for (let cur = walker.nextNode(); cur; cur = walker.nextNode()) {
        if (total >= maxChars || Date.now() >= deadline) break
        if (cur.nodeType !== Node.TEXT_NODE || !cur.textContent) continue
        let parent = cur.parentElement
        while (parent && getComputedStyle(parent).display === 'contents') parent = parent.parentElement
        if (!parent || !parent.checkVisibility({ opacityProperty: checkOpacity, visibilityProperty: true })) continue
        range.selectNodeContents(cur)
        if (!range.getClientRects().length) continue
        let block: Element = parent
        while (block.parentElement && /^(?:inline|contents)/.test(getComputedStyle(block).display)) {
          block = block.parentElement
        }
        if (prevBlock && block !== prevBlock) flushLine()
        prevBlock = block
        lineBuf += cur.textContent
      }
      flushLine()
      for (const entry of nested) extractFrom(entry)
    }
    extractFrom(rootNode)
    return chunks.join('\n')
  }

  function observeContent(): BrowserContentState {
    if (document.readyState === 'loading') return 'loading'
    if (!document.body) return 'unknown'
    const isVisibleSignal = (element: Element) => {
      if (!visible(element) || isHiddenSubtree(element) || isClosingOverlay(element)) return false
      const box = element.getBoundingClientRect()
      return box.right > 0 && box.left < innerWidth && box.bottom > 0 && box.top < innerHeight
    }
    for (const element of document.querySelectorAll(
      '[aria-busy="true"],progress:not([value]),[role="progressbar"]:not([aria-valuenow]),[data-loading="true"],[data-state="loading"],[data-skeleton="true"]',
    )) {
      if (Date.now() >= deadline) return 'unknown'
      if (isVisibleSignal(element)) return 'loading'
    }
    const root = document.querySelector('main,[role="main"]') ?? document.body
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const loadingText = /^(?:loading|正在加载|加载中)\s*[.。…]{1,3}$/iu
    for (let count = 0; count < 1500; count++) {
      if (Date.now() >= deadline) return 'unknown'
      const node = walker.nextNode()
      if (!node) break
      const parent = node.parentElement
      if (
        parent &&
        node.textContent &&
        loadingText.test(normalize(node.textContent)) &&
        !parent.closest('script,style,pre,code,kbd,samp') &&
        isVisibleSignal(parent)
      )
        return 'loading'
    }
    return 'ready'
  }

  function readViewport(): BrowserAgentViewport {
    const scrollEl = document.scrollingElement ?? document.documentElement
    return {
      width: Math.round(innerWidth),
      height: Math.round(innerHeight),
      scrollX: Math.round(scrollX),
      scrollY: Math.round(scrollY),
      scrollHeight: Math.round(scrollEl?.scrollHeight ?? innerHeight),
      scrollWidth: Math.round(scrollEl?.scrollWidth ?? innerWidth),
      devicePixelRatio: Number(window.devicePixelRatio) || 1,
    }
  }

  if (request.type === 'contentState') return ok(observeContent())
  if (request.type === 'viewport') return ok(readViewport())

  if (request.type === 'domStable') {
    if (!state.dom) {
      const observer = new MutationObserver((records) => {
        if (records.some(({ target }) => !target.parentElement?.closest('script,style,head'))) {
          if (state.dom) state.dom.changedAt = Date.now()
        }
      })
      observer.observe(document, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: [
          'aria-busy',
          'aria-hidden',
          'aria-expanded',
          'aria-selected',
          'data-loading',
          'data-state',
          'data-skeleton',
          'disabled',
          'hidden',
          'href',
          'open',
          'role',
        ],
      })
      state.dom = { observer, changedAt: Date.now() }
    }
    clearTimeout(state.dom.timer)
    state.dom.timer = window.setTimeout(() => {
      state.dom?.observer.disconnect()
      state.dom = undefined
    }, 10_000)
    const content = observeContent()
    if (content !== 'ready') state.dom.changedAt = Date.now()
    return ok(content === 'ready' && Date.now() - Math.max(state.dom.changedAt, request.since ?? 0) >= request.quietMs)
  }

  if (request.type === 'elementRect' || request.type === 'selectText') {
    const { item, error, detail } = resolveSingle(request.target, { promoteInteractive: false })
    if (error || !item) return fail(error ?? 'target-not-found', detail)
    const { element } = item
    if (request.type === 'elementRect') return ok(viewportBox(element, true).rect)
    const selection = element.ownerDocument.getSelection()
    if (isHiddenSubtree(element) || !visible(element) || element.matches('input,textarea,select') || !selection)
      return fail('selection-empty')
    const range = element.ownerDocument.createRange()
    range.selectNodeContents(element)
    if (!normalize(range.toString())) return fail('selection-empty')
    selection.removeAllRanges()
    selection.addRange(range)
    const text = selection.toString()
    return ok({ text: text.slice(0, 4000), truncated: text.length > 4000 })
  }

  if (request.type === 'uiState') {
    const { active: overlayRoots } = collectOverlays(document)
    const expandedCount = Array.from(document.querySelectorAll('[aria-expanded="true"]')).filter(
      (el) => visible(el) && !isHiddenSubtree(el),
    ).length
    const dialogOpen = overlayRoots.some((el) => {
      const r = roleFor(el)
      return el.localName === 'dialog' || r === 'dialog' || r === 'alertdialog'
    })
    let active: Element | null = document.activeElement
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
    const activeRole = active ? roleFor(active) : null
    const activeName = active ? nameFor(active, activeRole) : ''
    return ok({
      activeTag: active?.localName ?? '',
      activeId: active?.getAttribute('id') ?? '',
      activeValue: active ? (readValue(active, activeName) ?? '') : '',
      overlayCount: overlayRoots.length,
      expandedCount,
      dialogOpen,
    })
  }

  if (request.type === 'clearFileMarker') {
    const attr = `[data-pi-file-target="${CSS.escape(request.marker)}"]`
    const clearInRoot = (rootNode: ParentNode) => {
      for (const el of rootNode.querySelectorAll(attr)) el.removeAttribute('data-pi-file-target')
    }
    clearInRoot(document)
    walkDom(document, undefined, 0, 0, ({ element }) => {
      if (element.shadowRoot) clearInRoot(element.shadowRoot)
      if (element.localName === 'iframe') {
        try {
          const frameDoc = (element as HTMLIFrameElement).contentDocument
          if (frameDoc) clearInRoot(frameDoc)
        } catch {
          // Cross-origin frame ignored.
        }
      }
    })
    return ok(null)
  }

  if (request.type === 'probe') {
    const condition = request.condition
    if (condition.kind === 'text') {
      const text = normalize(condition.text)
      if (!text) return fail('text-empty')
      const { closing, pointerNoneEmpty } = collectOverlays(document)
      const visibleText = collectMainText(document, new Set([...closing, ...pointerNoneEmpty]), 100_000)
      if (Date.now() >= deadline) return fail('page-timeout')
      return ok(normalize(visibleText).includes(text) === (condition.state === 'visible'))
    }
    if (condition.kind === 'selector') {
      const { items, error } = findMatches(condition.target)
      if (error && error !== 'stale-element') return fail(error)
      const nth = typeof condition.target === 'object' && 'nth' in condition.target ? condition.target.nth : undefined
      const isVisible = nth === undefined ? items.length > 0 : Boolean(items.at(nth))
      return ok(isVisible === (condition.state === 'visible'))
    }
    const role = condition.role
    const name = normalize(condition.name)
    let matched = false
    const done = walkDom(document, undefined, 0, 0, (entry) => {
      if (
        roleFor(entry.element) === role &&
        visible(entry.element) &&
        !isHiddenSubtree(entry.element) &&
        !isClosingOverlay(entry.element)
      ) {
        const currentName = nameFor(entry.element, role)
        if (currentName !== name && conciseName(entry.element, role, currentName) !== name) return
        matched = true
        return false
      }
    })
    if (!done) return fail('page-timeout')
    return ok(matched ? condition.state === 'visible' : condition.state === 'hidden')
  }

  if (request.type === 'read') {
    const opts = request.options ?? {}
    const requestedScope = opts.scope ?? 'auto'
    const maxElements = Math.min(opts.maxElements ?? limits.elements, limits.maxElements)
    const offset = opts.cursor ? Math.max(0, Number.parseInt(opts.cursor, 10) || 0) : 0
    let rootNode: ParentNode = document
    let rootOx = 0
    let rootOy = 0
    let rootFrameId: string | undefined
    if (requestedScope === 'subtree' && opts.root) {
      const { item, error, detail } = resolveSingle(opts.root)
      if (error || !item) return fail(error ?? 'target-not-found', detail)
      rootNode = item.element
      rootOx = item.offsetX
      rootOy = item.offsetY
      rootFrameId = item.frameId
    } else if (opts.frameId?.startsWith('frame:')) {
      let matchedFrame: HTMLIFrameElement | undefined
      let matchedOx = 0
      let matchedOy = 0
      walkDom(document, undefined, 0, 0, (entry) => {
        if (entry.element.localName === 'iframe') {
          const frame = entry.element as HTMLIFrameElement
          const child = frameLocation(frame, entry.frameId)
          if (child.id === opts.frameId) {
            matchedFrame = frame
            matchedOx = entry.offsetX + child.x
            matchedOy = entry.offsetY + child.y
            return false
          }
        }
      })
      if (!matchedFrame) return fail('target-not-found')
      try {
        if (!matchedFrame.contentDocument) return fail('target-not-found')
        rootNode = matchedFrame.contentDocument
        rootOx = matchedOx
        rootOy = matchedOy
        rootFrameId = opts.frameId
      } catch {
        return fail('target-not-found')
      }
    }
    const viewport = readViewport()
    const hasMoreBelow = viewport.scrollY + viewport.height < viewport.scrollHeight - 4
    const contentState = observeContent()

    const buildReadSnapshot = (
      effectiveScope: 'viewport' | 'full' | 'subtree',
    ): PageResponse<BrowserAgentPageSnapshot> => {
      const collectedElements = new Set<Element>()
      const remainingOptions = { value: limits.options }
      const { active: overlayRoots, closing: closingOverlayRoots, pointerNoneEmpty } = collectOverlays(rootNode)
      const suppressedOverlayRoots = [...closingOverlayRoots, ...pointerNoneEmpty]
      const suppressedOverlaySet = new Set(suppressedOverlayRoots)
      const excludedFromMainSet = new Set([...overlayRoots, ...suppressedOverlayRoots])
      const overlayElementIds = new Map<Element, string[]>(overlayRoots.map((root) => [root, []]))

      if (opts.format === 'tree') {
        const semanticContainerTags = new Set([
          'header',
          'nav',
          'main',
          'aside',
          'footer',
          'section',
          'article',
          'dialog',
          'form',
          'ul',
          'ol',
          'li',
          'table',
          'thead',
          'tbody',
          'tr',
          'blockquote',
          'fieldset',
        ])
        const semanticContainerRoles = new Set([
          'banner',
          'navigation',
          'main',
          'complementary',
          'contentinfo',
          'region',
          'dialog',
          'alertdialog',
          'form',
          'search',
          'list',
          'listitem',
          'table',
          'row',
          'toolbar',
          'menu',
          'menubar',
          'tablist',
          'tabpanel',
        ])
        const headingTags = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
        const skippedTags = new Set(['script', 'style', 'noscript', 'template'])
        type TreeLine = { depth: number; kind: 'text' | 'node'; text: string }
        const treeLines: TreeLine[] = []
        const textRange = document.createRange()
        let totalElements = 0
        let emittedElements = 0
        let previousText: { rect: DOMRect; frameId?: string; endsInDigit: boolean } | undefined

        const pushText = (depth: number, raw: string, source: string, rects: DOMRectList, frameId?: string) => {
          const last = treeLines[treeLines.length - 1]
          const first = rects[0]
          const previousRect = previousText?.rect
          const joinsDigits =
            previousText?.endsInDigit &&
            previousRect &&
            previousText.frameId === frameId &&
            /^\d/.test(source) &&
            Math.abs(previousRect.right - first.left) <= 1.5 &&
            Math.min(previousRect.bottom, first.bottom) > Math.max(previousRect.top, first.top)
          previousText = { rect: rects[rects.length - 1], frameId, endsInDigit: /\d$/.test(source) }
          if (last && last.kind === 'text' && last.depth === depth && last.text.length + raw.length + 1 <= 400) {
            last.text += joinsDigits ? raw : ` ${raw}`
            return
          }
          treeLines.push({ depth, kind: 'text', text: raw.slice(0, 400) })
        }

        const formatElLine = (el: BrowserAgentElement, source: Element) => {
          const attrs: string[] = [`id=${el.id}`]
          if (el.value !== undefined && el.value !== '') attrs.push(`val=${JSON.stringify(el.value.slice(0, 120))}`)
          if (el.href) attrs.push(`href=${el.href}`)
          if (el.selector) attrs.push(`loc=${el.selector}`)
          if (el.disabled) attrs.push('disabled')
          if (el.readOnly) attrs.push('readOnly')
          if (el.checked !== undefined) attrs.push(`checked=${String(el.checked)}`)
          if (el.selected) attrs.push('selected')
          if (el.expanded !== undefined) attrs.push(`expanded=${String(el.expanded)}`)
          if (el.scrollable) attrs.push('scrollable')
          if (el.inViewport === false) attrs.push('offscreen')
          if (el.frameId) attrs.push(`frame=${el.frameId}`)
          const kindLabel = el.role ?? el.tag
          const fullName = conciseName(source, el.role, el.name)
          const label = fullName.length > 120 ? `${fullName.slice(0, 119)}…` : fullName
          return `${kindLabel}${label ? ` ${JSON.stringify(label)}` : ''} [${attrs.join(', ')}]`
        }

        const walkTree = (
          node: Node,
          depth: number,
          frameId: string | undefined,
          ox: number,
          oy: number,
          insideInteractive: boolean,
          activeOverlayRoot: Element | null,
        ): boolean => {
          if (Date.now() >= deadline) return false
          const padDepth = Math.min(depth, 10)
          if (node.nodeType === Node.TEXT_NODE) {
            if (insideInteractive || opts.includeText === false || offset > 0) return true
            let parent = node.parentElement
            while (parent && getComputedStyle(parent).display === 'contents') parent = parent.parentElement
            const parentVis = parent ? (activeOverlayRoot ? isOverlayVisible(parent) : visible(parent)) : false
            if (!parent || !parentVis || isHiddenSubtree(parent) || isInsideAnyRoot(parent, suppressedOverlayRoots)) {
              return true
            }
            const source = node.textContent ?? ''
            const txt = normalize(source)
            if (!txt) {
              if (previousText) previousText.endsInDigit = false
              return true
            }
            textRange.selectNodeContents(node)
            const rects = textRange.getClientRects()
            if (!rects.length) return true
            if (effectiveScope === 'viewport' && !activeOverlayRoot) {
              const first = rects[0]
              const last = rects[rects.length - 1]
              const top = first.top + oy
              const bottom = last.bottom + oy
              if (bottom < -120 || top > innerHeight + 120) return true
            }
            pushText(padDepth, txt, source, rects, frameId)
            return true
          }
          if (isDocument(node)) {
            const entryNode = node.body ?? node.documentElement
            return entryNode ? walkTree(entryNode, depth, frameId, ox, oy, insideInteractive, activeOverlayRoot) : true
          }
          if (isShadowRoot(node)) {
            for (let child = node.firstChild; child; child = child.nextSibling) {
              if (!walkTree(child, depth, frameId, ox, oy, insideInteractive, activeOverlayRoot)) return false
            }
            return true
          }
          if (!isElement(node)) return true
          const nodeVis = activeOverlayRoot ? isOverlayVisible(node) : visible(node)
          if (skippedTags.has(node.localName) || !nodeVis || isHiddenSubtree(node)) return true
          if (isInsideAnyRoot(node, suppressedOverlayRoots)) return true
          if (!activeOverlayRoot && excludedFromMainSet.has(node)) return true

          const role = roleFor(node)
          let hasCoveredAncestor = false
          if (!isNativeInteractiveControl(node)) {
            let anc = node.parentElement
            while (anc) {
              if (collectedElements.has(anc)) {
                hasCoveredAncestor = true
                break
              }
              anc = anc.parentElement
            }
          }
          if (!hasCoveredAncestor && isInteractiveCandidate(node, role)) {
            const projected = projectElement(
              request.prefix,
              { element: node, frameId, offsetX: ox, offsetY: oy },
              remainingOptions,
              false,
              Boolean(activeOverlayRoot),
            )
            if (projected) {
              if (effectiveScope === 'viewport' && !activeOverlayRoot && projected.rect) {
                const top = projected.rect.y
                const bottom = top + projected.rect.height
                if (bottom < -120 || top > innerHeight + 120) return true
              }
              collectedElements.add(node)
              if (activeOverlayRoot) overlayElementIds.get(activeOverlayRoot)?.push(projected.id)
              const idx = totalElements++
              if (idx >= offset && emittedElements < maxElements) {
                emittedElements++
                treeLines.push({ depth: padDepth, kind: 'node', text: formatElLine(projected, node) })
              }
            }
            if (node.shadowRoot) {
              if (!walkTree(node.shadowRoot, depth + 1, frameId, ox, oy, true, activeOverlayRoot)) return false
            }
            for (let child = node.firstChild; child; child = child.nextSibling) {
              if (!walkTree(child, depth + 1, frameId, ox, oy, true, activeOverlayRoot)) return false
            }
            return true
          }

          if (!insideInteractive && opts.includeText !== false && offset === 0 && headingTags.has(node.localName)) {
            if (effectiveScope === 'viewport' && !activeOverlayRoot) {
              const hbox = node.getBoundingClientRect()
              if (hbox.bottom + oy < -120 || hbox.top + oy > innerHeight + 120) return true
            }
            if (!node.querySelector('a[href],button,input:not([type="hidden"]),textarea,select,summary,[role]')) {
              const hText = normalize(renderedText(node))
              if (hText) {
                treeLines.push({
                  depth: padDepth,
                  kind: 'node',
                  text: `heading ${JSON.stringify(hText.slice(0, 300))}`,
                })
                return true
              }
            }
          }

          if (node.localName === 'iframe') {
            const frame = node as HTMLIFrameElement
            try {
              const frameDoc = frame.contentDocument
              if (frameDoc && visible(frame)) {
                const child = frameLocation(frame, frameId)
                const startIdx = treeLines.length
                if (
                  !walkTree(
                    frameDoc,
                    depth + 1,
                    child.id,
                    ox + child.x,
                    oy + child.y,
                    insideInteractive,
                    activeOverlayRoot,
                  )
                )
                  return false
                if (treeLines.length > startIdx) {
                  treeLines.splice(startIdx, 0, { depth: padDepth, kind: 'node', text: `iframe [frame=${child.id}]` })
                }
              }
            } catch {
              treeLines.push({ depth: padDepth, kind: 'node', text: 'iframe [cross-origin]' })
            }
            return true
          }

          const explicitRole = node.getAttribute('role')?.trim().split(/\s+/, 1)[0]?.toLowerCase()
          const ariaLabel = normalize(node.getAttribute('aria-label') ?? '')
          const isContainer =
            semanticContainerTags.has(node.localName) ||
            (explicitRole !== undefined && semanticContainerRoles.has(explicitRole)) ||
            Boolean(ariaLabel && (node.localName === 'section' || node.localName === 'div'))
          const childDepth = isContainer && node !== activeOverlayRoot ? depth + 1 : depth
          const startIdx = treeLines.length
          if (node.shadowRoot) {
            if (!walkTree(node.shadowRoot, childDepth, frameId, ox, oy, insideInteractive, activeOverlayRoot))
              return false
          }
          for (let child = node.firstChild; child; child = child.nextSibling) {
            if (!walkTree(child, childDepth, frameId, ox, oy, insideInteractive, activeOverlayRoot)) return false
          }
          if (isContainer && node !== activeOverlayRoot && treeLines.length > startIdx) {
            const label = explicitRole || node.localName
            const header = ariaLabel ? `${label} ${JSON.stringify(ariaLabel.slice(0, 120))}` : label
            treeLines.splice(startIdx, 0, { depth: padDepth, kind: 'node', text: header })
          }
          return true
        }

        const startTarget: Node = isDocument(rootNode)
          ? (rootNode.body ?? rootNode.documentElement ?? rootNode)
          : rootNode
        if (!walkTree(startTarget, 0, rootFrameId, rootOx, rootOy, false, null)) return fail('page-timeout')

        const overlays: BrowserAgentOverlaySummary[] = []
        for (const overlayEl of overlayRoots) {
          const ovRole = roleFor(overlayEl) || (overlayEl.localName === 'dialog' ? 'dialog' : 'menu')
          const ovName = overlayLabelFor(overlayEl)
          const startIdx = treeLines.length
          if (!walkTree(overlayEl, 1, rootFrameId, rootOx, rootOy, false, overlayEl)) return fail('page-timeout')
          const ovIds = overlayElementIds.get(overlayEl) ?? []
          if (ovIds.length === 0 && getComputedStyle(overlayEl).pointerEvents === 'none') {
            treeLines.splice(startIdx)
            continue
          }
          const ovText = collectMainText(overlayEl, suppressedOverlaySet, 2000, false).slice(0, 2000)
          if (treeLines.length > startIdx || ovText) {
            treeLines.splice(startIdx, 0, {
              depth: 0,
              kind: 'node',
              text: `overlay ${ovRole}${ovName ? ` ${JSON.stringify(ovName)}` : ''} [active]`,
            })
            overlays.push({
              role: ovRole,
              ...(ovName ? { name: ovName } : {}),
              text: ovText,
              elementIds: ovIds,
            })
          }
        }

        const nextOffset = offset + emittedElements
        const nextCursor = nextOffset < totalElements ? String(nextOffset) : undefined
        const renderedLines = treeLines.map(
          (line) =>
            `${'  '.repeat(line.depth)}${line.kind === 'text' ? `text ${JSON.stringify(line.text)}` : line.text}`,
        )
        if (effectiveScope === 'viewport' && hasMoreBelow && offset === 0) {
          renderedLines.push(
            `[more content below viewport: scrollY=${viewport.scrollY}, viewport ${viewport.height} / page ${viewport.scrollHeight} px; scroll or use scope:"full"]`,
          )
        }
        const rawTree = renderedLines.join('\n')
        const treeTruncated = rawTree.length > limits.text
        return ok({
          title: document.title.slice(0, 512),
          contentState,
          effectiveScope,
          tree: rawTree.slice(0, limits.text),
          ...(overlays.length ? { overlays } : {}),
          truncated: {
            text: treeTruncated,
            elements: nextCursor !== undefined,
          },
          viewport,
          hasMoreBelow,
          totalElements,
          ...(nextCursor ? { nextCursor } : {}),
        })
      }

      const collected: BrowserAgentElement[] = []
      const done = walkDom(rootNode, rootFrameId, rootOx, rootOy, (entry) => {
        if (isHiddenSubtree(entry.element) || isInsideAnyRoot(entry.element, suppressedOverlayRoots)) return
        if (!isNativeInteractiveControl(entry.element)) {
          let anc = entry.element.parentElement
          while (anc) {
            if (collectedElements.has(anc)) return
            anc = anc.parentElement
          }
        }
        const ownerOverlay = overlayRoots.find((root) => root === entry.element || root.contains(entry.element))
        const projected = projectElement(request.prefix, entry, remainingOptions, false, Boolean(ownerOverlay))
        if (!projected) return
        collectedElements.add(entry.element)
        if (effectiveScope === 'viewport' && !ownerOverlay && projected.rect) {
          const top = projected.rect.y
          const bottom = top + projected.rect.height
          if (bottom < -120 || top > innerHeight + 120) return
        }
        if (ownerOverlay) overlayElementIds.get(ownerOverlay)?.push(projected.id)
        collected.push(projected)
      })
      if (!done) return fail('page-timeout')
      const pageElements = collected.slice(offset, offset + maxElements)
      const nextOffset = offset + pageElements.length
      const nextCursor = nextOffset < collected.length ? String(nextOffset) : undefined
      const rawText = opts.includeText === false ? '' : collectMainText(rootNode, excludedFromMainSet)
      const overlays: BrowserAgentOverlaySummary[] = overlayRoots
        .map((overlayEl) => {
          const ovRole = roleFor(overlayEl) || (overlayEl.localName === 'dialog' ? 'dialog' : 'menu')
          const ovName = overlayLabelFor(overlayEl)
          const ovIds = overlayElementIds.get(overlayEl) ?? []
          if (ovIds.length === 0 && getComputedStyle(overlayEl).pointerEvents === 'none') return null
          const ovText = collectMainText(overlayEl, suppressedOverlaySet, 2000, false).slice(0, 2000)
          return {
            role: ovRole,
            ...(ovName ? { name: ovName } : {}),
            text: ovText,
            elementIds: ovIds,
          }
        })
        .filter((item): item is BrowserAgentOverlaySummary =>
          Boolean(item && (item.text || item.elementIds.length > 0)),
        )
      return ok({
        title: document.title.slice(0, 512),
        contentState,
        effectiveScope,
        text: rawText.slice(0, limits.text),
        elements: pageElements,
        ...(overlays.length ? { overlays } : {}),
        truncated: {
          text: rawText.length > limits.text,
          elements: nextCursor !== undefined,
        },
        viewport,
        hasMoreBelow,
        totalElements: collected.length,
        ...(nextCursor ? { nextCursor } : {}),
      })
    }

    if (requestedScope === 'auto') {
      if (opts.root) return buildReadSnapshot('subtree')
      const maxAutoHeight = Math.max(viewport.height, 400) * 4
      if (viewport.scrollHeight <= maxAutoHeight && offset === 0) {
        const fullAttempt = buildReadSnapshot('full')
        if (!fullAttempt.ok) return fullAttempt
        const fitsElements = (fullAttempt.result.totalElements ?? 0) <= maxElements
        if (fitsElements && !fullAttempt.result.truncated.text) {
          return fullAttempt
        }
      }
      return buildReadSnapshot('viewport')
    }

    return buildReadSnapshot(requestedScope)
  }

  if (request.type === 'query') {
    const interactiveOnly = request.interactiveOnly !== false
    const { items, error, detail } = findMatches(request.target, { promoteInteractive: interactiveOnly })
    if (error) return fail(error, detail)
    const remainingOptions = { value: limits.options }
    const matches: BrowserAgentElement[] = []
    const seen = new Set<Element>()
    for (const item of items) {
      if (matches.length >= request.limit) break
      const targetItem = interactiveOnly ? { ...item, element: promoteInteractiveAncestor(item.element) } : item
      if (seen.has(targetItem.element)) continue
      seen.add(targetItem.element)
      const projected = projectElement(request.prefix, targetItem, remainingOptions, !interactiveOnly)
      if (projected) matches.push(projected)
    }
    return ok(matches)
  }

  if (request.type === 'extract') {
    const validateCss = (sel: string) => {
      try {
        document.querySelector(sel)
        return true
      } catch {
        return false
      }
    }
    if (!validateCss(request.itemCss)) return fail('invalid-selector', `itemCss 语法无效：${request.itemCss}`)
    for (const [key, spec] of Object.entries(request.fields)) {
      const subCss = typeof spec === 'string' ? spec : spec.css
      if (subCss && !validateCss(subCss)) {
        return fail('invalid-selector', `字段 "${key}" 的 CSS 选择器无效：${subCss}`)
      }
    }
    let rootNode: ParentNode = document
    if (request.root) {
      const { item, error, detail } = resolveSingle(request.root)
      if (error || !item) return fail(error ?? 'target-not-found', detail)
      rootNode = item.element
    }
    const closingOverlays = collectOverlays(document).closing
    const matchedItems: Element[] = []
    const seenItems = new Set<Element>()
    const scanExtract = (node: ParentNode): boolean => {
      if (Date.now() >= deadline) return false
      for (const el of node.querySelectorAll(request.itemCss)) {
        if (seenItems.has(el) || isHiddenSubtree(el) || isInsideAnyRoot(el, closingOverlays) || !visible(el)) continue
        seenItems.add(el)
        matchedItems.push(el)
      }
      const doc = isDocument(node) ? node : (node.ownerDocument ?? document)
      const walker = doc.createTreeWalker(node, NodeFilter.SHOW_ELEMENT)
      let cur = isElement(node) ? node : walker.nextNode()
      while (cur) {
        if (Date.now() >= deadline) return false
        if (isElement(cur) && cur.shadowRoot && !isHiddenSubtree(cur)) {
          if (!scanExtract(cur.shadowRoot)) return false
        }
        cur = walker.nextNode()
      }
      return true
    }
    if (!scanExtract(rootNode)) return fail('page-timeout')

    const extractAttrValue = (el: Element, attr: BrowserExtractAttribute): string | null => {
      if (attr === 'text') {
        const text = normalize(renderedText(el)).slice(0, 1000)
        return text || null
      }
      if (attr === 'href') return sanitizeHref(el) ?? null
      if (attr === 'value') return readValue(el, nameFor(el, roleFor(el))) ?? null
      const attrVal = normalize(el.getAttribute(attr) ?? '').slice(0, 1000)
      return attrVal || null
    }

    const total = matchedItems.length
    const slice = matchedItems.slice(request.offset, request.offset + request.limit)
    const nextOffset = request.offset + slice.length < total ? request.offset + slice.length : undefined
    const items = slice.map((itemEl) => {
      const row: Record<string, string | string[] | null> = {}
      for (const [key, spec] of Object.entries(request.fields)) {
        const css = typeof spec === 'string' ? spec : spec.css
        const attr: BrowserExtractAttribute = typeof spec === 'string' ? 'text' : (spec.attr ?? 'text')
        const all = typeof spec === 'object' && spec !== null && spec.all === true
        if (all) {
          const nodes = css ? Array.from(itemEl.querySelectorAll(css)) : [itemEl]
          const values: string[] = []
          for (const node of nodes) {
            if (isHiddenSubtree(node)) continue
            const extracted = extractAttrValue(node, attr)
            if (extracted !== null) values.push(extracted)
            if (values.length >= 20) break
          }
          row[key] = values
        } else {
          const targetEl = css ? itemEl.querySelector(css) : itemEl
          row[key] = targetEl && !isHiddenSubtree(targetEl) ? extractAttrValue(targetEl, attr) : null
        }
      }
      return row
    })
    return ok({
      total,
      offset: request.offset,
      ...(nextOffset !== undefined ? { nextOffset } : {}),
      items,
    })
  }

  if (request.type === 'resolve') {
    const intent = request.allowHiddenFile ? 'file' : (request.intent ?? 'click')
    const { item, error, detail } = resolveSingle(request.target, {
      allowHiddenFile: request.allowHiddenFile,
      intent,
    })
    if (error || !item) return fail(error ?? 'target-not-found', detail)
    if (disabled(item.element)) return fail('element-disabled')
    const meta = computeResolvedMeta(request.prefix, item, request.allowHiddenFile)
    if (intent === 'click') {
      const { element } = item
      let candidate: Element | null = element
      let doc = element.ownerDocument
      while (candidate) {
        const root = candidate.getRootNode()
        const ownBox = viewportBox(candidate)
        const x = meta.x - ownBox.offsetX
        const y = meta.y - ownBox.offsetY
        const hit = (isShadowRoot(root) ? root : doc).elementFromPoint(x, y)
        if (!hit || !candidate.contains(hit)) return fail('not-clickable')
        if (isShadowRoot(root)) candidate = root.host
        else {
          candidate = doc.defaultView?.frameElement ?? null
          if (candidate) doc = candidate.ownerDocument
        }
      }
    }
    if (request.allowHiddenFile && meta.isFileInput) {
      const marker = `${request.prefix}-file`
      item.element.setAttribute('data-pi-file-target', marker)
      meta.fileSelector = marker
    }
    return ok(meta)
  }

  if (request.type === 'focus') {
    const { item, error, detail } = resolveSingle(request.target, { intent: 'click' })
    if (error || !item) return fail(error ?? 'target-not-found', detail)
    const element = item.element
    if (disabled(element)) return fail('element-disabled')
    if (!('focus' in element) || typeof element.focus !== 'function') return fail('element-unfocusable')
    if (element.ownerDocument.activeElement !== element) element.focus({ preventScroll: true })
    if (navigationKey(location.href) !== navigationKey(url)) return fail('stale-document')
    return ok(null)
  }

  if (request.type === 'prepareInput') {
    const { item, error, detail } = resolveSingle(request.target, { intent: 'input' })
    if (error || !item) return fail(error ?? 'target-not-found', detail)
    const element = item.element
    if (disabled(element)) return fail('element-disabled')
    if (readOnly(element)) return fail('not-editable')
    const meta = computeResolvedMeta(request.prefix, item)
    if (!meta.isEditable) return fail('not-editable')
    if (isHtml(element)) element.focus({ preventScroll: true })
    let fallbackApplied = false
    if (element.localName === 'input' || element.localName === 'textarea') {
      const input = element as HTMLInputElement | HTMLTextAreaElement
      const nonTextInput =
        element.localName === 'input' &&
        ['date', 'datetime-local', 'month', 'time', 'week', 'color', 'range'].includes(
          (element as HTMLInputElement).type,
        )
      const setNativeInputValue = (el: HTMLInputElement, next: string) => {
        const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
        if (descriptor?.set) descriptor.set.call(el, next)
        else el.value = next
        el.dispatchEvent(new Event('input', { bubbles: true }))
        el.dispatchEvent(new Event('change', { bubbles: true }))
      }
      if (nonTextInput) {
        setNativeInputValue(input as HTMLInputElement, request.text)
        fallbackApplied = true
      } else if (request.mode === 'replace') {
        input.select()
      } else if (request.mode === 'append') {
        const len = input.value.length
        try {
          input.setSelectionRange(len, len)
        } catch {
          if (element.localName === 'input') {
            setNativeInputValue(input as HTMLInputElement, `${input.value}${request.text}`)
            fallbackApplied = true
          }
        }
      }
    } else if (isHtml(element) && element.isContentEditable) {
      const doc = element.ownerDocument
      const sel = doc.getSelection()
      if (sel) {
        const range = doc.createRange()
        range.selectNodeContents(element)
        if (request.mode === 'append' || request.mode === 'type') range.collapse(false)
        sel.removeAllRanges()
        sel.addRange(range)
      }
    }
    return ok({ ...meta, fallbackApplied })
  }

  if (request.type === 'pasteDom') {
    let targetEl: Element | null = document.activeElement
    if (request.target !== null) {
      const { item, error, detail } = resolveSingle(request.target, { intent: 'input' })
      if (error || !item) return fail(error ?? 'target-not-found', detail)
      if (disabled(item.element)) return fail('element-disabled')
      if (readOnly(item.element)) return fail('not-editable')
      const meta = computeResolvedMeta(request.prefix, item)
      targetEl = item.element
      if (isHtml(targetEl)) targetEl.focus({ preventScroll: true })
      if (!request.html) return ok({ handled: false, x: meta.x, y: meta.y })
    }
    if (request.html && targetEl && isHtml(targetEl) && targetEl.isContentEditable) {
      const dt = new DataTransfer()
      dt.setData('text/plain', request.text)
      dt.setData('text/html', request.html)
      const pasteEvent = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt })
      const notCanceled = targetEl.dispatchEvent(pasteEvent)
      if (!notCanceled) return ok({ handled: true })
      const doc = targetEl.ownerDocument
      if (typeof doc.execCommand === 'function') {
        doc.execCommand('insertHTML', false, request.html)
        return ok({ handled: true })
      }
    }
    return ok({ handled: false })
  }

  if (request.type === 'select') {
    const { item, error, detail } = resolveSingle(request.target)
    if (error || !item) return fail(error ?? 'target-not-found', detail)
    const element = item.element
    if (disabled(element)) return fail('element-disabled')
    if (element.localName !== 'select') return fail('not-select')
    if (readOnly(element)) return fail('not-editable')
    const sel = element as HTMLSelectElement
    const isArray = Array.isArray(request.option)
    if (isArray && !sel.multiple) return fail('not-multiple-select')
    const specs: BrowserSelectSingleOption[] = isArray
      ? (request.option as BrowserSelectSingleOption[])
      : [request.option as BrowserSelectSingleOption]

    const resolvedOptions: HTMLOptionElement[] = []
    for (const spec of specs) {
      if ('index' in spec) {
        const option = sel.options[spec.index]
        if (!option) return fail('option-missing')
        if (optionUnavailable(option)) return fail('option-disabled')
        resolvedOptions.push(option)
        continue
      }
      const field = 'value' in spec ? 'value' : 'label'
      const wanted = 'value' in spec ? spec.value : spec.label
      let match: HTMLOptionElement | undefined
      for (const option of sel.options) {
        if (Date.now() >= deadline) return fail('page-timeout')
        if (option[field] !== wanted) continue
        if (match) return fail('option-ambiguous')
        match = option
      }
      if (!match) return fail('option-missing')
      if (optionUnavailable(match)) return fail('option-disabled')
      resolvedOptions.push(match)
    }

    let changed = false
    if (sel.multiple) {
      const wantedSet = new Set(resolvedOptions)
      for (const option of sel.options) {
        const nextSelected = wantedSet.has(option)
        if (option.selected !== nextSelected) {
          option.selected = nextSelected
          changed = true
        }
      }
    } else {
      const targetOption = resolvedOptions[0]
      if (!targetOption) return fail('option-missing')
      if (!targetOption.selected) {
        sel.selectedIndex = targetOption.index
        changed = true
      }
    }
    if (changed) {
      sel.dispatchEvent(new Event('input', { bubbles: true }))
      sel.dispatchEvent(new Event('change', { bubbles: true }))
    }
    return ok(changed)
  }

  if (request.type === 'scrollPrep') {
    let container: Element | null = document.scrollingElement ?? document.documentElement
    let x = Math.round(innerWidth / 2)
    let y = Math.round(innerHeight / 2)
    if (request.target !== undefined) {
      const { item, error, detail } = resolveSingle(request.target)
      if (error || !item) return fail(error ?? 'target-not-found', detail)
      let cur: Element | null = item.element
      while (cur && !isScrollableElement(cur)) cur = cur.parentElement
      if (cur) container = cur
      const box = (cur ?? item.element).getBoundingClientRect()
      x = Math.round(item.offsetX + box.x + Math.min(box.width / 2, Math.max(10, box.width - 10)))
      y = Math.round(item.offsetY + box.y + Math.min(box.height / 2, Math.max(10, box.height - 10)))
    }
    if (request.to && container) {
      if (request.to === 'top') container.scrollTop = 0
      else container.scrollTop = container.scrollHeight - container.clientHeight
      return ok({
        x,
        y,
        scrollX: Math.round(container.scrollLeft),
        scrollY: Math.round(container.scrollTop),
        applied: true,
      })
    }
    return ok({
      x,
      y,
      scrollX: Math.round(container?.scrollLeft ?? scrollX),
      scrollY: Math.round(container?.scrollTop ?? scrollY),
      applied: false,
    })
  }

  if (request.type === 'scrollFallback') {
    let container: Element | null = document.scrollingElement ?? document.documentElement
    if (request.target !== undefined) {
      const { item } = resolveSingle(request.target)
      if (item) {
        let cur: Element | null = item.element
        while (cur && !isScrollableElement(cur)) cur = cur.parentElement
        if (cur) container = cur
      }
    }
    if (
      container === document.scrollingElement ||
      container === document.documentElement ||
      container === document.body
    ) {
      window.scrollBy(request.deltaX, request.deltaY)
      return ok({ x: Math.round(scrollX), y: Math.round(scrollY) })
    }
    if (container) {
      container.scrollBy(request.deltaX, request.deltaY)
      return ok({ x: Math.round(container.scrollLeft), y: Math.round(container.scrollTop) })
    }
    return ok({ x: Math.round(scrollX), y: Math.round(scrollY) })
  }

  return fail('page-timeout')
}

export async function runBrowserAgentPage<T extends BrowserPageRequest>(
  web: WebContents,
  documentId: number,
  url: string,
  deadline: number,
  request: T,
): Promise<BrowserPageResults[T['type']]> {
  const remaining = deadline - Date.now()
  if (remaining <= 0) throw new SystemReadError('timeout', '网页操作已过期')
  const args = [documentId, url, deadline, browserSnapshotLimits, request]
    .map((value) => JSON.stringify(value))
    .join(',')
  const code = `(${browserAgentPage.toString()})(${args})`
  const pageWrite = ['prepareInput', 'pasteDom', 'select', 'selectText', 'scrollPrep', 'scrollFallback'].includes(
    request.type,
  )
  const uncertain = pageWrite ? ({ delivery: 'delivery_uncertain', retry: 'unsafe' } as const) : undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const response: PageResponse<BrowserPageResults[T['type']]> = await Promise.race([
      web.executeJavaScriptInIsolatedWorld(998, [{ code }]),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new SystemReadError('timeout', '网页未在截止时间前返回，请先读取页面状态', uncertain)),
          remaining,
        )
      }),
    ])
    if (response.ok) return response.result
    const [errorCode, defaultMessage] = pageErrors[response.reason]
    const message = response.detail ? response.detail.slice(0, 480) : defaultMessage
    throw new SystemReadError(errorCode, message, { reason: response.reason })
  } catch (cause) {
    if (cause instanceof SystemReadError) throw cause
    throw new SystemReadError('internal-error', '网页控件操作失败，请重新读取当前页面', uncertain)
  } finally {
    clearTimeout(timer)
  }
}
