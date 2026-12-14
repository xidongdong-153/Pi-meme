import { MessageChannelMain, type WebContents } from 'electron'
import {
  browserSnapshotLimits,
  type BrowserAgentElement,
  type BrowserAgentOverlayState,
  type BrowserAgentOverlaySummary,
  type BrowserAgentPageSnapshot,
  type BrowserAgentPointTarget,
  type BrowserAgentSelectorTarget,
  type BrowserAgentTarget,
  type BrowserAgentTargetSummary,
  type BrowserAgentViewport,
  type BrowserContentObservation,
  type BrowserDomCondition,
  type BrowserExtractAttribute,
  type BrowserExtractFieldSpec,
  type BrowserExtractResult,
  type BrowserReadOptions,
  type BrowserScrollIntoViewOptions,
  type BrowserSelectorCondition,
  type BrowserSelectOption,
  type BrowserSelectSingleOption,
} from '@pi-meme/contracts/browser-agent'
import type { BrowserRect } from '@pi-meme/contracts/browser'
import { SystemReadError, type BrowserPointerBlocker, type ReadErrorCode } from '@pi-meme/contracts/system-read'
import { renderBrowserArticle } from './browser-agent-article'
import { currentBrowserAction } from './browser-agent-control'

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
  | { type: 'read'; options?: BrowserReadOptions }
  | { type: 'query'; target: BrowserAgentSelectorTarget; limit: number; interactiveOnly?: boolean }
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
      condition: BrowserDomCondition | BrowserSelectorCondition
    }
  | {
      type: 'resolve'
      target: BrowserAgentSelectorTarget
      allowHiddenFile?: boolean
      fileMarker?: string
      intent?: 'click' | 'input' | 'file'
    }
  | {
      type: 'prepareInput'
      target: BrowserAgentSelectorTarget
      mode: 'replace' | 'append' | 'type'
      text: string
    }
  | { type: 'pasteDom'; target: BrowserAgentSelectorTarget | null; text: string; html?: string }
  | { type: 'contentState' }
  | { type: 'viewport' }
  | { type: 'prepareFullPageScreenshot' | 'restoreFullPageScreenshot'; token: string }
  | { type: 'domStable'; quietMs: number; since?: number; requireContent?: boolean }
  | { type: 'elementRect'; target: BrowserAgentSelectorTarget; full?: boolean }
  | { type: 'verifyPointer'; target: string; point: BrowserAgentPointTarget }
  | { type: 'overlay'; overlayId: string }
  | { type: 'selectText'; target: BrowserAgentSelectorTarget }
  | { type: 'focus'; target: BrowserAgentSelectorTarget }
  | { type: 'select'; target: BrowserAgentSelectorTarget; option: BrowserSelectOption }
  | { type: 'scroll'; deltaX: number; deltaY: number; target?: BrowserAgentSelectorTarget; to?: 'top' | 'bottom' }
  | { type: 'scrollIntoView'; target: BrowserAgentSelectorTarget; options?: BrowserScrollIntoViewOptions }
  | { type: 'clearFileMarker'; marker: string }
  | { type: 'uiState'; hoverPoint?: BrowserAgentPointTarget; subject?: BrowserAgentTarget; observeEnter?: boolean }

export type BrowserUiState = {
  activeTag: string
  activeId: string
  activeValue: string
  overlayCount: number
  expandedCount: number
  dialogOpen: boolean
  visibleRect: BrowserRect
  focus?: BrowserAgentTargetSummary
  activeDescendant?: string
  overlays: BrowserAgentOverlayState[]
  hoverControls?: string[]
  hoverOverlayControls?: string[]
  subjectState?: string
  mayNavigateWithEnter?: boolean
}

type BrowserPageResults = {
  read: BrowserAgentPageSnapshot
  query: BrowserAgentElement[]
  extract: BrowserExtractResult
  probe: boolean
  contentState: BrowserContentObservation
  viewport: BrowserAgentViewport
  prepareFullPageScreenshot: null
  restoreFullPageScreenshot: null
  domStable: boolean
  elementRect: BrowserRect
  verifyPointer: null
  overlay: {
    overlay?: BrowserAgentOverlayState
    closing?: boolean
    expanded?: number
    nested?: number
    coveredByAnother?: boolean
    closePoint?: BrowserAgentPointTarget
    triggerPoint?: BrowserAgentPointTarget
  }
  selectText: { text: string; truncated: boolean }
  resolve: BrowserPageResolvedTarget
  prepareInput: BrowserPageResolvedTarget & { fallbackApplied: boolean }
  pasteDom: { handled: boolean; x?: number; y?: number }
  focus: null
  select: boolean
  scroll: { x: number; y: number; changed: boolean }
  scrollIntoView: { rect: BrowserRect; inViewport: boolean; scroll: { x: number; y: number }; changed: boolean }
  clearFileMarker: null
  uiState: BrowserUiState
}

const pageErrors = {
  'stale-document': ['stale-cursor', '网页文档已变化，请重新调用 browser.read'],
  'stale-element': ['stale-cursor', '网页控件已变化，请重新调用 browser.read'],
  'stale-article': ['stale-cursor', '阅读位置已失效，请从文章开头重新读取'],
  'target-not-found': ['not-found', '未找到匹配的网页元素，请重新读取页面或调整选择器'],
  'target-ambiguous': ['invalid-input', '匹配到多个网页元素，请指定 nth 索引或更精确的选择器'],
  'invalid-selector': ['invalid-input', 'CSS 选择器语法无效'],
  'invalid-target': ['invalid-input', '网页目标必须是非空的控件 ID 或选择器'],
  'selection-empty': ['invalid-input', '目标没有可选择的页面文字'],
  'element-disabled': ['disabled', '网页控件已禁用或位于不可操作的区域'],
  'element-unfocusable': ['disabled', '无法将键盘焦点置于指定控件'],
  'not-editable': ['invalid-input', '指定控件不可填写'],
  'target-outside-viewport': ['not-loaded', '指定控件不在可见视口，请滚动到目标后重新读取'],
  'target-blocked': ['invalid-input', '指定控件被遮挡，可尝试 browser.scrollIntoView 后重试'],
  'target-hidden': ['not-found', '匹配的元素已隐藏或正在关闭，请等待目标出现后重新定位'],
  'not-select': ['invalid-input', '请选择原生下拉控件'],
  'not-multiple-select': ['invalid-input', '单选下拉控件不支持传入多个选项或清空'],
  'option-missing': ['not-found', '下拉菜单中没有该选项'],
  'option-ambiguous': ['invalid-input', '匹配到多个下拉选项，请使用唯一的值或显示标签'],
  'option-disabled': ['disabled', '下拉选项已禁用或隐藏'],
  'text-empty': ['invalid-input', '等待的文字必须包含非空白字符'],
  'page-timeout': ['timeout', '网页未在截止时间前完成操作，请检查页面状态'],
} as const satisfies Record<string, readonly [ReadErrorCode, string]>

type PageError = keyof typeof pageErrors
type PageResponse<T> =
  | { ok: true; result: T; cursor?: BrowserAgentPointTarget }
  | { ok: false; reason: PageError; detail?: string; blocker?: BrowserPointerBlocker }

// This function runs in the guest's isolated world and must have no external runtime references.
function browserAgentPage(
  documentId: number,
  url: string,
  deadline: number,
  limits: typeof browserSnapshotLimits,
  request: BrowserPageRequest,
  renderArticle?: typeof renderBrowserArticle,
): PageResponse<BrowserPageResults[keyof BrowserPageResults]> {
  const fail = (reason: PageError, detail?: string, blocker?: BrowserPointerBlocker) => ({
    ok: false as const,
    reason,
    ...(detail ? { detail } : {}),
    ...(blocker ? { blocker } : {}),
  })
  let cursor: BrowserAgentPointTarget | undefined
  const ok = <T>(result: T) => ({ ok: true as const, result, cursor })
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

  type Reference = { id: string; element: Element; identity: string; overlay?: boolean }
  type DomObservation = {
    observer: MutationObserver
    startedAt: number
    changedAt: number
    timer?: number
  }
  const isolated = globalThis as typeof globalThis & {
    piAgentPage?: {
      documentId: number
      url: string
      referencePrefix: string
      references: Map<string, Reference>
      latestReferences: WeakMap<Element, Reference>
      seq: number
      dom?: DomObservation
      screenshot?: { token: string; restore: () => void }
    }
  }
  const normalize = (value: string) => value.replace(/\s+/g, ' ').trim()
  // Same-origin frames have their own DOM constructors even when this world can access their nodes.
  const isElement = (node: Node): node is Element => node.nodeType === Node.ELEMENT_NODE
  const isDocument = (node: Node): node is Document => node.nodeType === Node.DOCUMENT_NODE
  const isHtml = (element: Element): element is HTMLElement => element.namespaceURI === 'http://www.w3.org/1999/xhtml'
  const isShadowRoot = (node: Node): node is ShadowRoot =>
    node.nodeType === Node.DOCUMENT_FRAGMENT_NODE && 'host' in node
  if (request.type === 'restoreFullPageScreenshot') {
    const screenshot = isolated.piAgentPage?.screenshot
    if (screenshot?.token === request.token) screenshot.restore()
    return ok(null)
  }
  if (navigationKey(location.href) !== navigationKey(url)) return fail('stale-document')
  if (
    !isolated.piAgentPage ||
    isolated.piAgentPage.documentId !== documentId ||
    navigationKey(isolated.piAgentPage.url) !== navigationKey(url)
  ) {
    isolated.piAgentPage?.screenshot?.restore()
    isolated.piAgentPage?.dom?.observer.disconnect()
    clearTimeout(isolated.piAgentPage?.dom?.timer)
    const nonce = Array.from(crypto.getRandomValues(new Uint32Array(2)), (part) => part.toString(36)).join('-')
    isolated.piAgentPage = {
      documentId,
      url,
      referencePrefix: `el:${nonce}`,
      references: new Map(),
      latestReferences: new WeakMap(),
      seq: 0,
    }
  } else {
    isolated.piAgentPage.url = url
  }
  const state = isolated.piAgentPage
  const visible = (element: Element) =>
    element.getClientRects().length > 0 && element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  const semanticOverlaySelector =
    'dialog,[popover],[role~="dialog"],[role~="alertdialog"],[role~="menu"],[role~="listbox"],[role~="tooltip"]'
  const exitOverlaySelector = '[data-ending-style],[data-leave]'
  const closedOverlaySelector = '[data-closed],[data-state="closed"]'
  const controlSelector =
    'a[href],button,input:not([type="hidden"]),textarea,select,summary,[role="button"],[role="link"],[role^="menuitem"],[role="option"],[tabindex]'
  const mainSelector = 'main,[role="main"]'
  const peripheralSelector = 'nav,aside,footer,[role="navigation"],[role="complementary"],[role="contentinfo"]'
  const printHiddenSelector = '[data-hide-print="true"]'
  const decorationSelector = 'head,script,style,template,noscript,svg,canvas,[aria-hidden="true"],[role="timer"]'
  const busySelector =
    '[aria-busy="true"],progress:not([value]),[role="progressbar"]:not([aria-valuenow]),[data-loading="true"],[data-state="loading"],[data-skeleton="true"]'

  function composedParent(element: Element): Element | null {
    if (element.assignedSlot || element.parentElement) return element.assignedSlot ?? element.parentElement
    const root = element.getRootNode()
    return isShadowRoot(root) ? root.host : (element.ownerDocument.defaultView?.frameElement ?? null)
  }

  function composedContains(root: Element, element: Element): boolean {
    if (root.contains(element)) return true
    for (let parent = composedParent(element); parent; parent = composedParent(parent)) {
      if (parent === root) return true
    }
    return false
  }

  function isHiddenSubtree(element: Element): boolean {
    for (let node: Element | null = element; node; node = composedParent(node)) {
      if (node.matches('[aria-hidden="true"],[inert]')) return true
    }
    return false
  }

  function isClosingOverlay(element: Element): boolean {
    for (let node: Element | null = element; node; node = composedParent(node)) {
      if (node.matches('dialog:not([open]),[popover]:not(:popover-open)') || node.matches(exitOverlaySelector))
        return true
      if (!node.matches(closedOverlaySelector)) continue
      if (node.matches(semanticOverlaySelector)) return true
      // Disclosure triggers also use data-state="closed" while remaining operable.
      if (!node.matches(`${controlSelector},[aria-expanded],[aria-haspopup]`) && isFloating(node)) return true
    }
    return false
  }

  function isReadableElement(element: Element, allowHiddenFile = false): boolean {
    if (isHiddenSubtree(element) || isClosingOverlay(element)) return false
    return (allowHiddenFile && element.matches('input[type="file"]')) || visible(element)
  }

  function disabled(element: Element): boolean {
    if (element.matches(':disabled')) return true
    for (let node: Element | null = element; node; node = composedParent(node)) {
      if (node.matches('[inert],[aria-disabled="true"]')) return true
    }
    return false
  }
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
    if (element.localName === 'th' && ['row', 'rowgroup'].includes((element as HTMLTableCellElement).scope))
      return 'rowheader'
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

  function isIndependentControl(element: Element, role: string | null): boolean {
    return isNativeInteractiveControl(element) || role === 'option' || role === 'treeitem'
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
    const labelledBy = element.getAttribute('aria-labelledby')?.trim()
    if (labelledBy) {
      const text = normalize(
        labelledBy
          .split(/\s+/)
          .map((id) => referencedElement(element, id)?.textContent ?? '')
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

  function identityOf(element: Element, role: string | null, name: string, overlay = false) {
    const form = (element as HTMLInputElement).form ?? null
    return JSON.stringify([
      element.localName,
      role,
      overlay ? element.getAttribute('aria-label') : name,
      overlay ? element.getAttribute('aria-labelledby') : undefined,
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

  function isSensitiveControl(element: Element, name: string): boolean {
    if (!element.matches('input,textarea,select,[contenteditable]')) return false
    const attributes = `${name} ${element.getAttribute('name') ?? ''} ${element.id}`.replace(/[_-]/g, ' ')
    return (
      element.matches('input[type="password"],input[type="file"],input[type="hidden"]') ||
      /\b(?:one-time-code|current-password|new-password|cc-number|cc-csc)\b/i.test(
        element.getAttribute('autocomplete') ?? '',
      ) ||
      /\b(?:password|passcode|otp|2fa|verification *code|one *time *(?:password|code))\b|密码|验证码/i.test(attributes)
    )
  }

  function readValue(element: Element, name: string) {
    if (isSensitiveControl(element, name)) return undefined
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
      if (hasInteractiveAncestor(element) && !isIndependentControl(element, role)) return false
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
      ).filter((node) => isEditableElement(node) && isReadableElement(node))
      if (nested.length === 1) return nested[0]
      return element
    }
    return promoteInteractiveAncestor(element)
  }

  function registerReference(element: Element, role: string | null, name: string, isOverlay = false) {
    const previous = state.latestReferences.get(element)
    const overlay = isOverlay || previous?.overlay
    const identity = identityOf(element, role, name, overlay || element.matches(semanticOverlaySelector))
    const reference =
      previous?.identity === identity
        ? { ...previous, overlay }
        : { id: `${state.referencePrefix}:${state.seq++}`, element, identity, overlay }
    if (previous) state.references.delete(previous.id)
    state.latestReferences.set(element, reference)
    state.references.set(reference.id, reference)
    while (state.references.size > limits.maxElements * 4) {
      const oldest = state.references.keys().next().value
      if (oldest === undefined) break
      state.references.delete(oldest)
    }
    return reference.id
  }

  function projectElement(
    item: Collected,
    remainingOptions: { value: number },
    allowNonInteractive = false,
  ): BrowserAgentElement | undefined {
    const { element, frameId, offsetX, offsetY } = item
    const role = roleFor(element)
    if (!allowNonInteractive && !isInteractiveCandidate(element, role)) return undefined
    if (!isReadableElement(element)) return undefined
    const name = nameFor(element, role)
    const id = registerReference(element, role, name)
    const box = element.getBoundingClientRect()
    const rect = {
      x: Math.round(box.x + offsetX),
      y: Math.round(box.y + offsetY),
      width: Math.round(box.width),
      height: Math.round(box.height),
    }
    const inViewport = Boolean(visiblePart(element))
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
    const selected = selectedState(element)
    const current = element.getAttribute('aria-current')?.trim().toLowerCase()
    const descendant = activeDescendantFor(element)
    const activeDescendant = descendant ? targetSummary(descendant).elementId : undefined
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
      ...(activeDescendant ? { activeDescendant } : {}),
      ...(current && current !== 'false'
        ? { current: ['page', 'step', 'location', 'date', 'time'].includes(current) ? current : 'true' }
        : {}),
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

  function isCurrentElement(element: Element): boolean {
    for (let node = element; ;) {
      if (!node.isConnected) return false
      const doc = node.ownerDocument
      if (doc === document) return true
      const frame = doc.defaultView?.frameElement as HTMLIFrameElement | null | undefined
      if (!frame || frame.contentDocument !== doc) return false
      node = frame
    }
  }

  type MatchOptions = { allowHiddenFile?: boolean; includeHidden?: boolean; promoteInteractive?: boolean }
  function findMatches(
    target: BrowserAgentSelectorTarget,
    options?: MatchOptions,
  ): { items: Collected[]; error?: PageError; detail?: string; hiddenMatch?: boolean } {
    const eligible = (element: Element) =>
      options?.includeHidden || isReadableElement(element, options?.allowHiddenFile)
    if (typeof target !== 'string' && (!target || typeof target !== 'object'))
      return { items: [], error: 'invalid-target' }
    if (typeof target === 'string' || ('elementId' in target && typeof target.elementId === 'string')) {
      const id = typeof target === 'string' ? target : target.elementId
      if (!id.trim()) return { items: [], error: 'invalid-target' }
      const ref = state.references.get(id)
      if (!ref || !isCurrentElement(ref.element) || !eligible(ref.element)) return { items: [], error: 'stale-element' }
      const role = roleFor(ref.element)
      if (
        identityOf(
          ref.element,
          role,
          nameFor(ref.element, role),
          ref.overlay || ref.element.matches(semanticOverlaySelector),
        ) !== ref.identity
      ) {
        return { items: [], error: 'stale-element' }
      }
      return { items: [collectElement(ref.element)] }
    }

    let scopeRoot: ParentNode = document
    let scopeFrameId: string | undefined
    let scopeOx = 0
    let scopeOy = 0
    if (typeof target === 'object' && target !== null && 'within' in target && target.within !== undefined) {
      const scoped = resolveSingle(target.within, { includeHidden: options?.includeHidden })
      if (scoped.error || !scoped.item)
        return { items: [], error: scoped.error ?? 'target-not-found', detail: scoped.detail }
      scopeRoot = scoped.item.element
      scopeFrameId = scoped.item.frameId
      scopeOx = scoped.item.offsetX
      scopeOy = scoped.item.offsetY
    }

    const items: Collected[] = []
    let hiddenMatch = false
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
          if (eligible(el)) {
            items.push({ element: el, frameId, offsetX: ox, offsetY: oy })
          } else {
            hiddenMatch = true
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
                if (frameDoc && (options?.includeHidden || visible(frame))) {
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
      return { items, hiddenMatch }
    }

    if ('role' in target) {
      const targetRole = target.role.toLowerCase()
      const targetName = target.name !== undefined ? normalize(target.name) : undefined
      const matchesName = (name: string) =>
        targetName === undefined ||
        (target.exact ? name === targetName : name.toLowerCase().includes(targetName.toLowerCase()))
      const done = walkDom(scopeRoot, scopeFrameId, scopeOx, scopeOy, (entry) => {
        const { element } = entry
        const role = roleFor(element) ?? (targetRole === 'button' && isCursorPointerBoundary(element) ? 'button' : null)
        if (role !== targetRole) return
        const name = targetName !== undefined ? nameFor(element, role) : ''
        if (!matchesName(name) && !matchesName(conciseName(element, role, name))) return
        if (eligible(element)) items.push(entry)
        else hiddenMatch = true
      })
      if (!done) return { items: [], error: 'page-timeout' }
      return { items, hiddenMatch }
    }

    if ('text' in target) {
      const needle = normalize(target.text)
      if (!needle) return { items: [], error: 'text-empty' }
      const lowerNeedle = needle.toLowerCase()
      const matchesText = (text: string) => (target.exact ? text === needle : text.toLowerCase().includes(lowerNeedle))
      const allMatched: Collected[] = []
      const done = walkDom(scopeRoot, scopeFrameId, scopeOx, scopeOy, (entry) => {
        const { element } = entry
        if (['script', 'style', 'template', 'noscript'].includes(element.localName)) return
        if (!matchesText(normalize(options?.includeHidden ? (element.textContent ?? '') : renderedText(element))))
          return
        if (eligible(element)) allMatched.push(entry)
        else hiddenMatch = true
      })
      if (!done) return { items: [], error: 'page-timeout' }
      const leafMatches: Collected[] = []
      const ancestorsOfMatches = new Set<Element>()
      const noExclusions = new Set<Element>()
      for (let index = allMatched.length - 1; index >= 0; index--) {
        if (Date.now() >= deadline) return { items: [], error: 'page-timeout' }
        const candidate = allMatched[index]
        const { element } = candidate
        if (ancestorsOfMatches.has(element)) continue
        if (
          !options?.includeHidden &&
          element.childElementCount &&
          !matchesText(normalize(collectMainText(element, noExclusions, 100_000)))
        ) {
          hiddenMatch = true
          continue
        }
        leafMatches.push(candidate)
        for (let ancestor = composedParent(element); ancestor; ancestor = composedParent(ancestor)) {
          ancestorsOfMatches.add(ancestor)
        }
      }
      leafMatches.reverse()
      if (options?.promoteInteractive === false) return { items: leafMatches, hiddenMatch }
      const seenElements = new Set<Element>()
      for (const match of leafMatches) {
        const promoted = promoteInteractiveAncestor(match.element)
        const inScope = !isElement(scopeRoot) || composedContains(scopeRoot, promoted)
        const finalEl = inScope && isReadableElement(promoted, options?.allowHiddenFile) ? promoted : match.element
        if (seenElements.has(finalEl)) continue
        seenElements.add(finalEl)
        items.push({ ...match, element: finalEl })
      }
      return { items, hiddenMatch }
    }

    return { items: [], error: 'target-not-found' }
  }

  function resolveSingle(
    target: BrowserAgentSelectorTarget,
    options?: MatchOptions & { intent?: 'click' | 'input' | 'file' },
  ): { item?: Collected; error?: PageError; detail?: string } {
    const { items, error, detail, hiddenMatch } = findMatches(target, options)
    if (error) return { error, detail }
    if (!items.length) return { error: hiddenMatch ? 'target-hidden' : 'target-not-found' }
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
      if (!isReadableElement(resolvedEl, options.allowHiddenFile)) return { error: 'target-hidden' }
      if (resolvedEl !== picked.element) picked = collectElement(resolvedEl)
    }
    return { item: picked }
  }

  function isNavigationLink(element: Element): boolean {
    const link = element.closest('a[href]')
    return Boolean(link && !link.getAttribute('href')?.startsWith('#') && !link.hasAttribute('download'))
  }

  function computeResolvedMeta(item: Collected, allowHiddenFile = false): BrowserPageResolvedTarget {
    const el = item.element
    if (!allowHiddenFile) {
      const part = visiblePart(el)
      const parent = composedParent(el)
      const container = parent ? scrollContainer(parent) : undefined
      const clippedByContainer =
        part &&
        container &&
        container !== container.ownerDocument.scrollingElement &&
        !intersectRects(part, viewportBox(container, true).rect) &&
        !pointerPosition(el).point
      if (!part || clippedByContainer) {
        el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
      }
    }
    const { rect: raw } = viewportBox(el)
    const rect = {
      x: Math.round(raw.x),
      y: Math.round(raw.y),
      width: Math.round(raw.width),
      height: Math.round(raw.height),
    }
    const role = roleFor(el)
    const name = nameFor(el, role)
    const id = registerReference(el, role, name)
    const isFileInput = el.localName === 'input' && (el as HTMLInputElement).type === 'file'
    const isSelect = el.localName === 'select'
    const isEditable =
      (isHtml(el) && el.isContentEditable) ||
      el.localName === 'textarea' ||
      (el.localName === 'input' &&
        !['file', 'hidden', 'button', 'submit', 'reset', 'checkbox', 'radio'].includes((el as HTMLInputElement).type))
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
      mayNavigate: isNavigationLink(el),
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
        const clipped = intersectRects(rect, visualViewportRect(curWin))
        Object.assign(rect, clipped ?? { width: 0, height: 0 })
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

  function visualViewportRect(view: Window): BrowserRect {
    const viewport = view.visualViewport
    if (viewport && viewport.width > 0 && viewport.height > 0) {
      return { x: viewport.offsetLeft, y: viewport.offsetTop, width: viewport.width, height: viewport.height }
    }
    const root = view.document.documentElement
    return { x: 0, y: 0, width: root?.clientWidth || view.innerWidth, height: root?.clientHeight || view.innerHeight }
  }

  function intersectRects(first: BrowserRect, second: BrowserRect): BrowserRect | undefined {
    const x = Math.max(first.x, second.x)
    const y = Math.max(first.y, second.y)
    const width = Math.min(first.x + first.width, second.x + second.width) - x
    const height = Math.min(first.y + first.height, second.y + second.height) - y
    if (width > 0 && height > 0) return { x, y, width, height }
  }

  function collectElement(element: Element): Collected {
    const frames: HTMLIFrameElement[] = []
    for (let view = element.ownerDocument.defaultView; view && view !== window;) {
      const frame = view.frameElement as HTMLIFrameElement | null
      if (!frame) break
      frames.push(frame)
      view = frame.ownerDocument.defaultView
    }
    let frameId: string | undefined
    let offsetX = 0
    let offsetY = 0
    for (const frame of frames.reverse()) {
      const location = frameLocation(frame, frameId)
      frameId = location.id
      offsetX += location.x
      offsetY += location.y
    }
    return { element, frameId, offsetX, offsetY }
  }

  function visiblePart(element: Element) {
    return intersectRects(viewportBox(element, true).rect, visualViewportRect(window))
  }

  // DOM actions do not emit mouse events. Show the visible portion of their actual target.
  function pointAt(element: Element) {
    const box = visiblePart(element)
    if (!box) return
    const viewport = visualViewportRect(window)
    const scale = window.visualViewport?.scale ?? 1
    cursor = { x: (box.x + box.width / 2 - viewport.x) * scale, y: (box.y + box.height / 2 - viewport.y) * scale }
  }

  function pointerBlocker(element: Element, point: BrowserAgentPointTarget): Element | null | undefined {
    for (let candidate: Element | null = element; candidate;) {
      const root = candidate.getRootNode()
      const doc: Document = candidate.ownerDocument
      const { offsetX, offsetY } = viewportBox(candidate)
      const hit = (isShadowRoot(root) ? root : doc).elementFromPoint(point.x - offsetX, point.y - offsetY)
      if (!hit || !composedContains(candidate, hit)) return hit
      candidate = isShadowRoot(root) ? root.host : (doc.defaultView?.frameElement ?? null)
    }
  }

  function pointerPosition(element: Element): { point?: BrowserAgentPointTarget; blocker?: Element; outside?: true } {
    const box = visiblePart(element)
    if (!box) return { outside: true }
    let blocker: Element | undefined
    for (const [ratioX, ratioY] of [
      [0.5, 0.5],
      [0.2, 0.2],
      [0.8, 0.2],
      [0.2, 0.8],
      [0.8, 0.8],
    ]) {
      const point = { x: box.x + box.width * ratioX, y: box.y + box.height * ratioY }
      const hit = pointerBlocker(element, point)
      if (hit === undefined) return { point }
      blocker ??= hit ?? undefined
    }
    return { blocker }
  }

  function isFloating(element: Element): boolean {
    const position = getComputedStyle(element).position
    return position === 'absolute' || position === 'fixed'
  }

  function viewportElementAt({ x, y }: BrowserAgentPointTarget): Element | null {
    let element = document.elementFromPoint(x, y)
    for (let depth = 0; element && depth < 12; depth++) {
      let child = element.shadowRoot?.elementFromPoint(x, y)
      if (element.localName === 'iframe') {
        const frame = element as HTMLIFrameElement
        const { x: dx, y: dy } = frameLocation(frame)
        child = frame.contentDocument?.elementFromPoint(x - dx, y - dy)
        if (child) {
          x -= dx
          y -= dy
        }
      }
      if (!child || child === element) break
      element = child
    }
    return element
  }

  function hoverAncestors(element: Element | null): Element[] {
    const ancestors: Element[] = []
    for (let node = element; node && ancestors.length < 6; node = composedParent(node)) {
      if (['html', 'body', 'main', 'article'].includes(node.localName)) break
      ancestors.push(node)
    }
    return ancestors
  }

  function hasVisibleControl(element: Element): boolean {
    let checked = 0
    for (const control of element.querySelectorAll(controlSelector)) {
      if (checked++ >= 24 || Date.now() >= deadline) break
      if (isReadableElement(control) && !disabled(control) && pointerPosition(control).point) return true
    }
    return false
  }

  function collectOverlays(
    rootNode: ParentNode,
    hoverPoint?: BrowserAgentPointTarget,
    includeNested = false,
  ): Element[] {
    const candidates = new Map<Element, 'semantic' | 'hover'>()
    const sidebarSelector = 'aside,[role="complementary"]'
    const isSidebar = (element: Element) => Boolean(element.closest(sidebarSelector))
    const scanned = new Set<ParentNode>()
    const inScope = (element: Element) =>
      isDocument(rootNode)
        ? composedContains(rootNode.documentElement, element)
        : isElement(rootNode)
          ? composedContains(rootNode, element)
          : rootNode.contains(element)
    const add = (element: Element, kind: 'semantic' | 'hover' = 'semantic') => {
      if (candidates.size >= 32 || candidates.get(element) === 'semantic' || !inScope(element)) return
      if (isHiddenSubtree(element) || isClosingOverlay(element)) return
      const isVisible = visible(element) && Boolean(visiblePart(element))
      // Semantic dialog shells can be boxless while their content is positioned over the page.
      const hasVisibleSurface =
        kind === 'semantic' &&
        !isVisible &&
        Array.from(element.querySelectorAll(semanticOverlaySelector))
          .slice(0, 16)
          .some((panel) => isReadableElement(panel) && Boolean(visiblePart(panel)))
      if (!isVisible && !hasVisibleSurface && (kind !== 'semantic' || !hasVisibleControl(element))) return
      if (
        roleFor(element) !== 'tooltip' &&
        !hasVisibleSurface &&
        getComputedStyle(element).pointerEvents === 'none' &&
        !hasVisibleControl(element)
      )
        return
      candidates.set(element, kind)
    }
    const addHoverPanels = (hovered: Element | null) => {
      for (const branch of hoverAncestors(hovered)) {
        for (const child of Array.from(branch.children).slice(0, 24)) {
          if (isNativeInteractiveControl(child) || !isFloating(child) || !isReadableElement(child)) continue
          if (isSidebar(child)) continue
          if (visiblePart(child) && hasVisibleControl(child)) add(child, 'hover')
        }
      }
    }
    const scan = (node: ParentNode) => {
      if (scanned.has(node) || Date.now() >= deadline) return
      scanned.add(node)
      if (isElement(node) && node.matches(semanticOverlaySelector)) add(node)
      for (const surface of node.querySelectorAll(semanticOverlaySelector)) add(surface)
      for (const trigger of node.querySelectorAll('[aria-expanded="true"][aria-controls]')) {
        if (!isReadableElement(trigger)) continue
        for (const id of trigger.getAttribute('aria-controls')?.trim().split(/\s+/) ?? []) {
          const surface = referencedElement(trigger, id)
          if (
            surface &&
            !composedContains(trigger, surface) &&
            (surface.matches(semanticOverlaySelector) ||
              (!isSidebar(surface) &&
                (trigger.hasAttribute('aria-haspopup') ||
                  surface.matches('[data-open],[data-popup-open]') ||
                  isFloating(surface))))
          )
            add(surface)
        }
      }
      // A pointed observation also checks that branch before hover changes its CSS.
      if (!hoverPoint) addHoverPanels(Array.from(node.querySelectorAll(':hover')).at(-1) ?? null)
    }
    scan(rootNode)
    if (hoverPoint) addHoverPanels(viewportElementAt(hoverPoint))
    walkDom(rootNode, undefined, 0, 0, ({ element }) => {
      if (element.shadowRoot) scan(element.shadowRoot)
      if (element.localName === 'iframe') {
        const frameDocument = (element as HTMLIFrameElement).contentDocument
        if (frameDocument && isReadableElement(element)) scan(frameDocument)
      }
    })
    const roots = [...candidates.keys()]
    if (includeNested) return roots
    return roots.filter(
      (item) =>
        !roots.some((other) => {
          if (other === item) return false
          if (candidates.get(other) === 'hover') {
            return candidates.get(item) === 'hover' && composedContains(other, item)
          }
          return composedContains(other, item) || (candidates.get(item) === 'hover' && composedContains(item, other))
        }),
    )
  }

  function referencedElement(element: Element, id: string): Element | null {
    if (!id) return null
    const root = element.getRootNode()
    return isShadowRoot(root) ? root.getElementById(id) : element.ownerDocument.getElementById(id)
  }

  function targetSummary(element: Element): BrowserAgentTargetSummary {
    const role = roleFor(element)
    const name = nameFor(element, role)
    const elementId = registerReference(element, role, name)
    if (isSensitiveControl(element, name)) return { elementId, ...(role ? { role } : {}) }
    const selector = stableSelectorFor(element)
    return { elementId, ...(role ? { role } : {}), ...(name ? { name } : {}), ...(selector ? { selector } : {}) }
  }

  function observedBackdrop(element: Element): BrowserAgentPointTarget | undefined {
    const viewport = visualViewportRect(window)
    const panels = Array.from(element.querySelectorAll('dialog,[role~="dialog"],[role~="alertdialog"]')).filter(
      (panel) => isReadableElement(panel),
    )
    const nativeLightDismiss = element.matches('dialog:modal[closedby="any"]')
    if (nativeLightDismiss) panels.push(element)
    const panelRects = panels.map(visiblePart).filter((rect): rect is BrowserRect => Boolean(rect))
    const backdropSelector =
      '[data-backdrop],[data-overlay-backdrop],[part~="backdrop"],[id^="headlessui-dialog-backdrop-"]'
    const isRelated = (hit: Element) =>
      composedContains(element, hit) ||
      (hit.matches(backdropSelector) && hit.parentElement !== null && hit.parentElement === element.parentElement)
    for (const ratioY of [0.14, 0.86, 0.5, 0.06, 0.94]) {
      for (const ratioX of [0.5, 0.16, 0.84, 0.06, 0.94]) {
        const point = { x: viewport.x + viewport.width * ratioX, y: viewport.y + viewport.height * ratioY }
        if (
          panelRects.some(
            (rect) =>
              point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height,
          )
        )
          continue
        const hit = viewportElementAt(point)
        if (!hit || !isRelated(hit)) continue
        if (nativeLightDismiss && hit === element) return point
        if (
          hit === element ||
          !isFloating(hit) ||
          hit.matches(
            'html,body,main,a[href],button,input,textarea,select,summary,[role],[contenteditable],[tabindex]:not([tabindex="-1"])',
          )
        )
          continue
        if (panels.some((panel) => composedContains(panel, hit) || composedContains(hit, panel))) continue
        if (hit.childElementCount || normalize(hit.textContent ?? '')) continue
        const box = visiblePart(hit)
        if (
          box &&
          box.width >= viewport.width * 0.8 &&
          box.height >= viewport.height * 0.8 &&
          (hit.matches(backdropSelector) || (panelRects.length > 0 && hit.getAttribute('tabindex') === '-1'))
        )
          return point
      }
    }
  }

  function coveredContentRatio(element: Element, content: Element): number {
    if (composedContains(element, content)) return 0
    const contentRect = visiblePart(content)
    const surfaceRect = visiblePart(element)
    const overlap = contentRect && surfaceRect ? intersectRects(contentRect, surfaceRect) : undefined
    if (!contentRect || !overlap || !overlap.width || !overlap.height) return 0
    const { offsetX, offsetY } = collectElement(content)
    let covered = 0
    for (const row of [1 / 6, 0.5, 5 / 6]) {
      for (const column of [1 / 6, 0.5, 5 / 6]) {
        const x = overlap.x + overlap.width * column
        const y = overlap.y + overlap.height * row
        const hit = viewportElementAt({ x, y })
        if (!hit || !composedContains(element, hit)) continue
        const underneath = content.ownerDocument
          .elementsFromPoint(x - offsetX, y - offsetY)
          .some(
            (candidate) =>
              composedContains(content, candidate) &&
              !composedContains(element, candidate) &&
              !composedContains(candidate, element) &&
              !candidate.closest(peripheralSelector) &&
              isReadableElement(candidate),
          )
        if (underneath) covered++
      }
    }
    return (covered / 9) * ((overlap.width * overlap.height) / (contentRect.width * contentRect.height))
  }

  function overlaySummary(element: Element): BrowserAgentOverlayState {
    const semanticRole = roleFor(element)
    const role = semanticRole ?? (element.localName === 'dialog' ? 'dialog' : 'menu')
    const name = overlayLabelFor(element)
    const id = registerReference(element, semanticRole, nameFor(element, semanticRole), true)
    const main = element.ownerDocument.querySelector(mainSelector)
    const content = main ?? element.ownerDocument.body
    const isDialog = role === 'dialog' || role === 'alertdialog'
    const covered = content ? coveredContentRatio(element, content) : 0
    const blockingEvidence = element.matches('dialog:modal,[aria-modal="true"]')
      ? 'modal'
      : isDialog && main && !composedContains(element, main) && isHiddenSubtree(main)
        ? 'inert-content'
        : covered > 0
          ? 'hit-test'
          : undefined
    const blocksPage = blockingEvidence !== undefined
    const closeTargets: BrowserAgentTargetSummary[] = []
    const closeName =
      /^(?:close(?: (?:the )?(?:dialog|menu|search|popup|window))?|dismiss(?: (?:dialog|menu|search|popup))?|关闭(?:对话框|弹窗|菜单|搜索)?|取消|cancel)$/iu
    for (const control of element.querySelectorAll('button,[role="button"],input[type="button"]')) {
      if (Date.now() >= deadline || closeTargets.length >= 3) break
      if (
        !control.matches('[command="close"],[popovertargetaction="hide"]') &&
        !closeName.test(nameFor(control, 'button'))
      )
        continue
      if (isReadableElement(control) && !disabled(control) && pointerPosition(control).point) {
        closeTargets.push(targetSummary(control))
      }
    }
    const backdropPoint = blocksPage && isDialog ? observedBackdrop(element) : undefined
    return {
      id,
      role,
      ...(name ? { name } : {}),
      blocksPage,
      ...(blockingEvidence ? { blockingEvidence } : {}),
      ...(covered > 0 ? { coveredContentRatio: covered } : {}),
      ...(closeTargets.length ? { closeTargets } : {}),
      ...(backdropPoint ? { backdropPoint } : {}),
    }
  }

  function blockedTarget(hit?: Element) {
    if (!hit) return fail('target-blocked')
    const overlay = collectOverlays(document).find((root) => composedContains(root, hit))
    const describeElement = (element: Element) => ({
      tag: element.localName.slice(0, 128),
      ...targetSummary(element),
    })
    const position = getComputedStyle(hit).position
    let positionedAncestor: BrowserPointerBlocker['positionedAncestor']
    if (position !== 'fixed' && position !== 'sticky') {
      for (let ancestor = composedParent(hit); ancestor; ancestor = composedParent(ancestor)) {
        const ancestorPosition = getComputedStyle(ancestor).position
        if (ancestorPosition === 'fixed' || ancestorPosition === 'sticky') {
          positionedAncestor = { ...describeElement(ancestor), position: ancestorPosition }
          break
        }
      }
    }
    const detail = {
      ...describeElement(hit),
      position,
      ...(positionedAncestor ? { positionedAncestor } : {}),
      ...(overlay ? { overlayId: overlaySummary(overlay).id } : {}),
    }
    const label = [detail.selector ?? detail.tag, detail.name && `「${detail.name.slice(0, 120)}」`]
      .filter(Boolean)
      .join(' ')
    const recovery = overlay
      ? '可用 browser.closeOverlay 关闭该弹层后重试'
      : '可用 browser.scrollIntoView 居中后重试，固定栏仍遮挡时可先滚至顶部'
    return fail('target-blocked', `指定控件被 ${label} 遮挡。${recovery}`, detail)
  }

  function overlayLabelFor(el: Element): string | undefined {
    const labelledBy = el.getAttribute('aria-labelledby')?.trim()
    if (labelledBy) {
      const text = normalize(
        labelledBy
          .split(/\s+/)
          .map((id) => referencedElement(el, id)?.textContent ?? '')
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
    viewport?: BrowserRect,
    includePlaceholders = false,
  ): string {
    const chunks: string[] = []
    let total = 0
    const skipTags = new Set(['script', 'style', 'noscript', 'template'])
    const isExcluded = (el: Element) => {
      if (isHiddenSubtree(el) || isClosingOverlay(el)) return true
      for (const root of excludeRoots) {
        if (composedContains(root, el)) return true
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
              isExcluded(cur) ||
              (!visible(cur) && getComputedStyle(cur).display !== 'contents')
            ) {
              return NodeFilter.FILTER_REJECT
            }
            collectNested(cur)
            if (includePlaceholders && cur.matches('input:placeholder-shown,textarea:placeholder-shown'))
              return NodeFilter.FILTER_ACCEPT
            return NodeFilter.FILTER_SKIP
          }
          return NodeFilter.FILTER_ACCEPT
        },
      })
      const range = doc.createRange()
      const offsetY = viewport && doc !== document ? collectElement(doc.documentElement).offsetY : 0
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
        if (isElement(cur)) {
          if ((!viewport || visiblePart(cur)) && isReadableElement(cur)) {
            flushLine()
            lineBuf = cur.getAttribute('placeholder') ?? ''
            flushLine()
          }
          continue
        }
        if (cur.nodeType !== Node.TEXT_NODE || !cur.textContent) continue
        let parent = cur.parentElement
        while (parent && getComputedStyle(parent).display === 'contents') parent = parent.parentElement
        if (!parent || !isReadableElement(parent)) continue
        range.selectNodeContents(cur)
        const boxes = range.getClientRects()
        if (!boxes.length) continue
        if (viewport) {
          if (includePlaceholders) {
            const { offsetX } = viewportBox(parent)
            if (
              !visiblePart(parent) ||
              !Array.from(boxes).some(({ x, y, width, height }) =>
                intersectRects({ x: x + offsetX, y: y + offsetY, width, height }, viewport),
              )
            )
              continue
          } else if (!inReadViewport(boxes[0].top + offsetY, boxes[boxes.length - 1].bottom + offsetY, viewport)) {
            continue
          }
        }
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

  function observeDom(): DomObservation {
    if (!state.dom) {
      const observer = new MutationObserver((records) => {
        if (!state.dom) return
        const main = document.querySelector(mainSelector)
        const relevant = (element: Element) =>
          !element.closest(decorationSelector) &&
          (Boolean(element.closest(semanticOverlaySelector)) ||
            element.matches('[aria-expanded],[aria-activedescendant]') ||
            (!element.closest(peripheralSelector) && (!main || main.contains(element) || element.contains(main))))
        const changed = records.some(({ target, type, attributeName, addedNodes, removedNodes }) => {
          const element = isElement(target) ? target : target.parentElement
          if (!element || !relevant(element)) return false
          if (type === 'attributes' && (attributeName === 'class' || attributeName === 'style'))
            return element.matches(`${semanticOverlaySelector},${busySelector}`)
          if (type !== 'childList') return true
          return [...addedNodes, ...removedNodes].some((node) =>
            isElement(node)
              ? !node.matches(`${decorationSelector},${peripheralSelector}`)
              : node.nodeType === Node.TEXT_NODE && Boolean(normalize(node.textContent ?? '')),
          )
        })
        if (changed) state.dom.changedAt = Date.now()
      })
      observer.observe(document, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: [
          'aria-activedescendant',
          'aria-busy',
          'aria-current',
          'aria-hidden',
          'aria-expanded',
          'aria-selected',
          'class',
          'data-loading',
          'data-state',
          'data-skeleton',
          'data-selected',
          'data-ending-style',
          'data-starting-style',
          'disabled',
          'hidden',
          'href',
          'open',
          'role',
          'style',
        ],
      })
      state.dom = { observer, startedAt: Date.now(), changedAt: 0 }
    }
    const observation = state.dom
    clearTimeout(observation.timer)
    observation.timer = window.setTimeout(() => {
      observation.observer.disconnect()
      if (state.dom === observation) state.dom = undefined
    }, 10_000)
    return observation
  }

  function observeContent(quietMs = 220): BrowserContentObservation {
    const dom = observeDom()
    if (document.readyState === 'loading') return { state: 'loading', signals: ['document-loading'] }
    const signals: BrowserContentObservation['signals'] = []
    if (!document.body) return { state: 'unknown', signals }
    const main = Array.from(document.querySelectorAll(mainSelector)).find((element) => visible(element))
    const scope = main ?? document.body
    // A single article defines the reading surface on pages that also contain comments or related content.
    const articles = Array.from(scope.querySelectorAll('article,[role="article"]')).filter(
      (element) => !element.closest(peripheralSelector) && isReadableElement(element),
    )
    const root = articles.length === 1 ? articles[0] : scope
    const inContent = (element: Element) =>
      !element.closest(`${peripheralSelector},${semanticOverlaySelector},${decorationSelector}`) &&
      (articles.length > 0 || !element.closest(printHiddenSelector))
    const isPrimaryContent = (element: Element) => {
      if (!isReadableElement(element) || !inContent(element)) return false
      if (element.closest('[role="status"],[role="progressbar"],progress')) return false
      if (!main && element.closest('header,[role="banner"]')) return false
      for (let node: Element | null = element; node && node !== root; node = composedParent(node)) {
        if (getComputedStyle(node).position === 'fixed') return false
      }
      return true
    }
    const isVisibleSignal = (element: Element) => isReadableElement(element) && Boolean(visiblePart(element))
    const busyAncestor = root.closest(busySelector)
    const busy = [...(busyAncestor ? [busyAncestor] : []), ...root.querySelectorAll(busySelector)].some(
      (element) =>
        Date.now() < deadline && element.matches(busySelector) && inContent(element) && isVisibleSignal(element),
    )
    if (busy) signals.push('visible-loading-indicator')

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const loadingText =
      /^(?:loading(?: content)?|please wait|正在加载|加载中|正在载入|载入中|请稍候|请稍等)\s*[.。…]*$/iu
    let hasContent = false
    for (let count = 0; count < 1500 && Date.now() < deadline; count++) {
      const node = walker.nextNode()
      if (!node) break
      const parent = node.parentElement
      const text = normalize(node.textContent ?? '')
      if (!parent || !text || !inContent(parent)) continue
      if (loadingText.test(text) && !parent.closest('pre,code,kbd,samp,h1,h2,h3,h4,h5,h6')) {
        if (isVisibleSignal(parent) && !signals.includes('visible-loading-text')) signals.push('visible-loading-text')
      } else if (!hasContent && isPrimaryContent(parent)) hasContent = true
    }
    hasContent ||= Array.from(root.querySelectorAll('img,canvas,video,input,iframe')).some(
      (element) => Date.now() < deadline && isPrimaryContent(element),
    )
    const contentState = signals.length ? 'loading' : hasContent ? 'ready' : 'unknown'
    const now = Date.now()
    if (now - dom.changedAt < quietMs) signals.push('dom-changing')
    for (const animation of document.getAnimations()) {
      if (Date.now() >= deadline) break
      if (animation.playState !== 'running' && !animation.pending) continue
      const effect = animation.effect
      if (!effect || !Number.isFinite(effect.getComputedTiming().endTime) || !('target' in effect)) continue
      const target = effect.target
      if (
        target &&
        typeof target === 'object' &&
        'nodeType' in target &&
        isElement(target as Node) &&
        (target as Element).matches(semanticOverlaySelector) &&
        visiblePart(target as Element)
      ) {
        signals.push('active-animation')
        break
      }
    }
    return { state: contentState, signals }
  }

  function inReadViewport(top: number, bottom: number, viewport: BrowserRect): boolean {
    return bottom >= viewport.y - 120 && top <= viewport.y + viewport.height + 120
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
      visibleRect: visualViewportRect(window),
    }
  }

  if (request.type === 'contentState') return ok(observeContent())
  if (request.type === 'viewport') return ok(readViewport())

  if (request.type === 'prepareFullPageScreenshot') {
    state.screenshot?.restore()
    const restoreStyles: Array<() => void> = []
    let timer: number | undefined
    const restore = () => {
      if (state.screenshot?.token !== request.token) return
      state.screenshot = undefined
      clearTimeout(timer)
      window.removeEventListener('pagehide', restore)
      for (const restoreStyle of restoreStyles.reverse()) restoreStyle()
    }
    timer = window.setTimeout(restore, Math.max(0, deadline - Date.now()))
    state.screenshot = { token: request.token, restore }
    window.addEventListener('pagehide', restore, { once: true })
    const content = document.querySelector(mainSelector) ?? document.querySelector('article')
    const applied = walkDom(document, undefined, 0, 0, ({ element }) => {
      if (element.ownerDocument !== document || !isHtml(element)) return
      const position = getComputedStyle(element).position
      if (position !== 'fixed' && position !== 'sticky') return
      if (!visible(element)) return
      if (
        position === 'fixed' &&
        (element.offsetParent || element === document.body || (content && composedContains(element, content)))
      )
        return
      const changes: Record<string, string> = { 'transition-property': 'none' }
      if (position === 'fixed') changes.opacity = '0'
      else Object.assign(changes, { position: 'relative', top: 'auto', right: 'auto', bottom: 'auto', left: 'auto' })
      const original = element.getAttribute('style')
      const { style } = element
      const properties = Object.entries(changes).map(([name, value]) => {
        const before = style.getPropertyValue(name)
        const priority = style.getPropertyPriority(name)
        style.setProperty(name, value, 'important')
        return { name, value, before, priority }
      })
      const overridden = element.getAttribute('style')
      restoreStyles.push(() => {
        if (element.getAttribute('style') === overridden) {
          if (original === null) element.removeAttribute('style')
          else element.setAttribute('style', original)
          return
        }
        for (const { name, value, before, priority } of properties.reverse()) {
          if (style.getPropertyValue(name) !== value || style.getPropertyPriority(name) !== 'important') continue
          if (before) style.setProperty(name, before, priority)
          else style.removeProperty(name)
        }
      })
    })
    if (!applied) {
      restore()
      return fail('page-timeout')
    }
    return ok(null)
  }

  if (request.type === 'domStable') {
    const content = observeContent(request.quietMs)
    const observedSince = Math.max(state.dom?.startedAt ?? Date.now(), request.since ?? 0)
    return ok(
      Date.now() - observedSince >= request.quietMs &&
        content.state !== 'loading' &&
        (!request.requireContent || content.state === 'ready') &&
        !content.signals.includes('dom-changing') &&
        !content.signals.includes('active-animation'),
    )
  }

  if (request.type === 'elementRect' || request.type === 'selectText') {
    const { item, error, detail } = resolveSingle(request.target, { promoteInteractive: false })
    if (error || !item) return fail(error ?? 'target-not-found', detail)
    const { element } = item
    if (request.type === 'elementRect') return ok(viewportBox(element, !request.full).rect)
    pointAt(element)
    const selection = element.ownerDocument.getSelection()
    if (
      isSensitiveControl(element, nameFor(element, roleFor(element))) ||
      element.matches('input,textarea,select') ||
      !selection
    )
      return fail('selection-empty')
    const range = element.ownerDocument.createRange()
    range.selectNodeContents(element)
    if (!normalize(range.toString())) return fail('selection-empty')
    selection.removeAllRanges()
    selection.addRange(range)
    const text = selection.toString()
    return ok({ text: text.slice(0, 4000), truncated: text.length > 4000 })
  }

  function focusedElement(): Element | null {
    let active = document.activeElement
    for (let depth = 0; active && depth < 12; depth++) {
      const nested =
        active.shadowRoot?.activeElement ??
        (active.localName === 'iframe' ? (active as HTMLIFrameElement).contentDocument?.activeElement : undefined)
      if (!nested) break
      active = nested
    }
    return active
  }

  function selectedState(element: Element) {
    return ariaState(element, 'aria-selected') ?? ariaState(element, 'data-selected')
  }

  function activeDescendantFor(element: Element): Element | undefined {
    const id = element.getAttribute('aria-activedescendant')?.trim()
    if (!id || isSensitiveControl(element, nameFor(element, roleFor(element)))) return undefined
    const target = referencedElement(element, id)
    return target && isReadableElement(target) ? target : undefined
  }

  function observedFocus() {
    const active = focusedElement()
    if (!active || active.matches('html,body') || !isReadableElement(active)) return {}
    const descendant = activeDescendantFor(active)
    return { active, focus: targetSummary(active), activeDescendant: descendant && targetSummary(descendant) }
  }

  function observedSubject(target: BrowserAgentTarget): Element | null | undefined {
    if (typeof target === 'object' && 'x' in target) return viewportElementAt(target)
    const id = typeof target === 'string' ? target : 'elementId' in target ? target.elementId : undefined
    if (id) {
      // Compare the same node even if its accessible name changed during the action.
      const element = state.references.get(id)?.element
      return element?.isConnected ? element : undefined
    }
    return resolveSingle(target).item?.element
  }

  function observedSubjectState(element: Element): string {
    const role = roleFor(element)
    const name = element.getAttribute('aria-label') || element.getAttribute('title') || ''
    const toggle = element.matches('input[type="checkbox"],input[type="radio"]') ? (element as HTMLInputElement) : null
    const details = element.localName === 'details' ? element : element.closest('summary')?.parentElement
    return JSON.stringify({
      visible: isReadableElement(element),
      disabled: disabled(element),
      name: isSensitiveControl(element, nameFor(element, role)) ? undefined : normalize(name).slice(0, 120),
      expanded: ariaState(element, 'aria-expanded'),
      checked: toggle ? toggle.checked : ariaState(element, 'aria-checked'),
      mixed: toggle ? toggle.indeterminate : element.getAttribute('aria-checked') === 'mixed',
      pressed: ariaState(element, 'aria-pressed'),
      selected: selectedState(element),
      open: details?.localName === 'details' ? details.hasAttribute('open') : undefined,
    })
  }

  if (request.type === 'uiState') {
    observeDom()
    const subject = request.subject ? observedSubject(request.subject) : undefined
    const hoverHit = request.hoverPoint ? viewportElementAt(request.hoverPoint) : null
    const overlayRoots = collectOverlays(document, request.hoverPoint)
    const overlays = overlayRoots.map(overlaySummary)
    const expandedCount = Array.from(document.querySelectorAll('[aria-expanded="true"]')).filter((element) =>
      isReadableElement(element),
    ).length
    const { active, focus, activeDescendant: descendant } = observedFocus()
    const activeName = focus && active ? nameFor(active, roleFor(active)) : ''
    const activeDescendant = descendant?.elementId
    const keyTarget = request.observeEnter ? (request.subject ? subject : active) : undefined
    const mayNavigateWithEnter =
      keyTarget &&
      isReadableElement(keyTarget) &&
      (isNavigationLink(keyTarget) ||
        (keyTarget === active && Boolean(activeDescendant)) ||
        (['textbox', 'searchbox', 'combobox'].includes(roleFor(keyTarget) ?? '') &&
          overlayRoots.some(
            (root, index) =>
              overlays[index].blocksPage &&
              composedContains(root, keyTarget) &&
              Array.from(root.querySelectorAll('a[href]'))
                .slice(0, 24)
                .some(
                  (link) =>
                    isNavigationLink(link) && isReadableElement(link) && !disabled(link) && pointerPosition(link).point,
                ),
          )))
    const hoverControls: string[] = []
    const hoverOverlayControls: string[] = []
    if (request.hoverPoint) {
      const seen = new Set<Element>()
      const scopes = [...overlayRoots, ...hoverAncestors(hoverHit)]
      for (const scope of scopes) {
        const controls = [scope, ...Array.from(scope.querySelectorAll(controlSelector)).slice(0, 48)]
        for (const element of controls) {
          if (seen.has(element) || Date.now() >= deadline || hoverControls.length >= 24) continue
          seen.add(element)
          if (!isReadableElement(element) || !isInteractiveCandidate(element, roleFor(element))) continue
          if (!disabled(element) && pointerPosition(element).point) {
            const { elementId } = targetSummary(element)
            if (elementId) {
              hoverControls.push(elementId)
              if (overlayRoots.includes(scope)) hoverOverlayControls.push(elementId)
            }
          }
        }
      }
    }
    return ok({
      activeTag: active?.localName ?? '',
      activeId: focus?.elementId ?? '',
      activeValue: focus && active ? (readValue(active, activeName) ?? '') : '',
      overlayCount: overlays.length,
      expandedCount,
      dialogOpen: overlays.some(({ role }) => role === 'dialog' || role === 'alertdialog'),
      visibleRect: visualViewportRect(window),
      overlays,
      ...(focus ? { focus } : {}),
      ...(activeDescendant ? { activeDescendant } : {}),
      ...(request.hoverPoint ? { hoverControls, hoverOverlayControls } : {}),
      ...(subject ? { subjectState: observedSubjectState(subject) } : {}),
      ...(mayNavigateWithEnter ? { mayNavigateWithEnter } : {}),
    } satisfies BrowserUiState)
  }

  if (request.type === 'overlay') {
    const ref = state.references.get(request.overlayId)
    if (!ref?.overlay || state.latestReferences.get(ref.element)?.id !== ref.id) return fail('stale-element')
    const { element } = ref
    if (!isCurrentElement(element)) return ok({})
    const roots = collectOverlays(document, undefined, true)
    if (Date.now() >= deadline) return fail('page-timeout')
    if (!roots.includes(element)) {
      return ok({ closing: isClosingOverlay(element) && visible(element) && Boolean(visiblePart(element)) })
    }
    const overlay = overlaySummary(element)
    if (overlay.id !== ref.id) return fail('stale-element')
    const active = focusedElement()
    const closeElement = overlay.closeTargets?.[0]?.elementId
    const closeControl = closeElement ? state.references.get(closeElement)?.element : undefined
    const closePoint = closeControl ? pointerPosition(closeControl).point : undefined
    const scope = element.getRootNode()
    const controlledIds = new Set<string>()
    const expanded = Array.from(element.querySelectorAll('[aria-expanded="true"]')).filter((node) =>
      isReadableElement(node),
    )
    for (const control of expanded) {
      for (const id of control.getAttribute('aria-controls')?.trim().split(/\s+/) ?? []) controlledIds.add(id)
    }
    const nested = roots.filter(
      (root) =>
        root !== element &&
        (composedContains(element, root) || (root.getRootNode() === scope && controlledIds.has(root.id))),
    )
    let triggerPoint: BrowserAgentPointTarget | undefined
    if (element.id && (isDocument(scope) || isShadowRoot(scope))) {
      for (const trigger of scope.querySelectorAll('[aria-controls][aria-expanded="true"],[popovertarget]')) {
        if (Date.now() >= deadline) break
        if (
          !composedContains(element, trigger) &&
          (trigger.getAttribute('aria-controls')?.split(/\s+/).includes(element.id) ||
            trigger.getAttribute('popovertarget') === element.id) &&
          isReadableElement(trigger) &&
          !disabled(trigger)
        ) {
          triggerPoint = pointerPosition(trigger).point
          if (triggerPoint) break
        }
      }
    }
    return ok({
      overlay,
      closePoint,
      triggerPoint,
      nested: nested.length,
      expanded: expanded.length,
      coveredByAnother: roots.some(
        (root) =>
          root !== element &&
          !nested.includes(root) &&
          !composedContains(root, element) &&
          ((active && composedContains(root, active)) ||
            (!closePoint &&
              !overlay.backdropPoint &&
              root.matches('dialog:modal,[aria-modal="true"]') &&
              hasVisibleControl(root))),
      ),
    })
  }

  if (request.type === 'verifyPointer') {
    const { item, error, detail } = resolveSingle(request.target)
    if (error || !item) return fail(error ?? 'target-not-found', detail)
    if (disabled(item.element)) return fail('element-disabled')
    const hit = pointerBlocker(item.element, request.point)
    return hit === undefined ? ok(null) : blockedTarget(hit ?? undefined)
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
    const { state: desired } = condition
    const inViewport = desired === 'inViewport'
    if (condition.kind === 'text') {
      const normalizeProbeText = (text: string) => normalize(text).replace(/…/g, '...')
      const text = normalizeProbeText(condition.text)
      if (!text) return fail('text-empty')
      const visibleText = collectMainText(
        document,
        new Set(),
        Infinity,
        inViewport ? visualViewportRect(window) : undefined,
        true,
      )
      if (Date.now() >= deadline) return fail('page-timeout')
      return ok(normalizeProbeText(visibleText).includes(text) === (desired !== 'hidden'))
    }
    const target =
      condition.kind === 'selector' ? condition.target : { role: condition.role, name: condition.name, exact: true }
    const { items, error, detail } = findMatches(target, {
      includeHidden: desired === 'attached' || desired === 'detached',
      promoteInteractive: false,
    })
    if (error && !['stale-element', 'target-not-found', 'target-hidden'].includes(error)) return fail(error, detail)
    const nth = typeof target === 'object' && 'nth' in target ? target.nth : undefined
    const matches = (item?: Collected) => Boolean(item && (!inViewport || visiblePart(item.element)))
    const found = nth === undefined ? items.some(matches) : matches(items.at(nth))
    return ok(found === (desired !== 'hidden' && desired !== 'detached'))
  }

  if (request.type === 'read') {
    const opts = request.options ?? {}
    const requestedScope = opts.scope ?? 'auto'
    const maxElements = Math.min(opts.maxElements ?? limits.elements, limits.maxElements)
    const articleCursor = /^article:(\d+):(\d+):([a-z0-9]+)$/.exec(opts.cursor ?? '')
    if (
      opts.cursor &&
      (opts.mode === 'article' ? !articleCursor || Number(articleCursor[1]) !== documentId : Boolean(articleCursor))
    )
      return fail('stale-article')
    const offset = articleCursor ? Number(articleCursor[2]) : Math.max(0, Number.parseInt(opts.cursor ?? '', 10) || 0)
    let rootNode: ParentNode = document
    let rootOx = 0
    let rootOy = 0
    let rootFrameId: string | undefined
    if ((opts.mode === 'article' || requestedScope === 'subtree' || requestedScope === 'auto') && opts.root) {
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
    const visibleRect = viewport.visibleRect ?? visualViewportRect(window)
    const hasMoreBelow = scrollY + visibleRect.y + visibleRect.height < viewport.scrollHeight - 4
    const overlayRoots = collectOverlays(rootNode)
    const excludedFromMain = new Set(overlayRoots)
    const content = observeContent()
    if (opts.mode === 'article' && renderArticle) {
      const explicitRoot = isElement(rootNode) ? rootNode : undefined
      const readable = (element: Element) =>
        !isHiddenSubtree(element) &&
        !isClosingOverlay(element) &&
        (explicitRoot !== undefined || content.state === 'ready' || !element.closest(printHiddenSelector)) &&
        (visible(element) || getComputedStyle(element).display === 'contents')
      const doc = isDocument(rootNode) ? rootNode : (rootNode.ownerDocument ?? document)
      const scope =
        explicitRoot ?? Array.from(doc.querySelectorAll(mainSelector)).find(readable) ?? doc.body ?? doc.documentElement
      if (offset >= limits.articleText) return fail('stale-article')
      const maxChars = opts.maxChars ?? limits.text
      const { markdown, truncated } = renderArticle(
        scope,
        Boolean(explicitRoot),
        readable,
        renderedText,
        excludedFromMain,
        limits.articleText,
        deadline,
      )
      if (Date.now() >= deadline) return fail('page-timeout')
      // Bind each continuation to the prefix already returned, even if a SPA changes it without a navigation.
      const prefixRevision = (end: number) => {
        let hash = 2166136261
        for (let i = 0; i < end; i++) hash = Math.imul(hash ^ markdown.charCodeAt(i), 16777619)
        return (hash >>> 0).toString(36)
      }
      if (articleCursor && (offset >= markdown.length || articleCursor[3] !== prefixRevision(offset)))
        return fail('stale-article')
      let end = Math.min(markdown.length, offset + maxChars)
      if (end < markdown.length && /[\uD800-\uDBFF]/.test(markdown[end - 1])) end += end === offset + 1 ? 1 : -1
      const nextCursor = end < markdown.length ? `article:${documentId}:${end}:${prefixRevision(end)}` : undefined
      return ok({
        title: doc.title.slice(0, 512),
        contentState: content.state,
        contentSignals: content.signals,
        effectiveScope: 'subtree',
        coverage: { source: 'mounted-dom', ...(nextCursor ? { next: 'next-cursor' } : {}) },
        markdown: markdown.slice(offset, end),
        truncated: { text: truncated || end < markdown.length, elements: false },
        viewport,
        hasMoreBelow,
        ...(nextCursor ? { nextCursor } : {}),
      } satisfies BrowserAgentPageSnapshot)
    }
    const { focus, activeDescendant } = observedFocus()
    const focusState = { ...(focus ? { focus } : {}), ...(activeDescendant ? { activeDescendant } : {}) }
    const coverageFor = (scope: 'viewport' | 'full' | 'subtree', nextCursor: string | undefined) => {
      const scrollablePage = hasMoreBelow || scrollY + visibleRect.y > 4
      const next = nextCursor
        ? 'next-cursor'
        : scrollablePage && scope !== 'subtree'
          ? scope === 'full'
            ? 'scroll'
            : 'read-full'
          : undefined
      return { source: 'mounted-dom', ...(next ? { next } : {}) } satisfies BrowserAgentPageSnapshot['coverage']
    }

    const buildReadSnapshot = (
      effectiveScope: 'viewport' | 'full' | 'subtree',
    ): PageResponse<BrowserAgentPageSnapshot> => {
      const collectedElements = new Set<Element>()
      const remainingOptions = { value: limits.options }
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
          'caption',
          'thead',
          'tbody',
          'tfoot',
          'tr',
          'th',
          'td',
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
          'grid',
          'treegrid',
          'rowgroup',
          'row',
          'cell',
          'gridcell',
          'columnheader',
          'rowheader',
          'toolbar',
          'menu',
          'menubar',
          'tablist',
          'tabpanel',
        ])
        const tableCellRoles = new Set(['cell', 'gridcell', 'columnheader', 'rowheader'])
        const headingTags = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
        const skippedTags = new Set(['script', 'style', 'noscript', 'template'])
        const tableAttributes = (element: Element, role: string | null): string[] => {
          const attrs: string[] = []
          if (element.matches('th,td')) {
            const cell = element as HTMLTableCellElement
            if (cell.rowSpan !== 1) attrs.push(`rowspan=${cell.rowSpan}`)
            if (cell.colSpan !== 1) attrs.push(`colspan=${cell.colSpan}`)
            if (['row', 'col', 'rowgroup', 'colgroup'].includes(cell.scope)) attrs.push(`scope=${cell.scope}`)
          } else if (role && tableCellRoles.has(role)) {
            for (const span of ['rowspan', 'colspan']) {
              const value = element.getAttribute(`aria-${span}`)
              if (value && /^[1-9]\d{0,4}$/.test(value)) attrs.push(`${span}=${value}`)
            }
          }
          if (role === 'row' || (role && tableCellRoles.has(role))) {
            for (const index of ['rowindex', 'colindex']) {
              const value = element.getAttribute(`aria-${index}`)
              if (value && /^[1-9]\d{0,6}$/.test(value)) attrs.push(`${index}=${value}`)
            }
          }
          return attrs
        }
        type TreeLine = { depth: number; kind: 'text' | 'node'; text: string }
        const treeLines: TreeLine[] = []
        const textRange = document.createRange()
        let totalElements = 0
        let emittedElements = 0
        let textLength = 0
        let treeTruncated = false
        let previousText: { rect: DOMRect; frameId?: string; endsInDigit: boolean } | undefined

        const pushText = (depth: number, raw: string, source: string, rects: DOMRectList, frameId?: string) => {
          const text = raw.slice(0, Math.max(0, limits.text - textLength))
          textLength += text.length
          treeTruncated ||= text.length < raw.length
          if (!text) return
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
          if (last && last.kind === 'text' && last.depth === depth && last.text.length + text.length + 1 <= 400) {
            last.text += joinsDigits ? text : ` ${text}`
            return
          }
          for (let start = 0; start < text.length; start += 400) {
            treeLines.push({ depth, kind: 'text', text: text.slice(start, start + 400) })
          }
        }

        const formatElLine = (el: BrowserAgentElement, source: Element) => {
          const attrs: string[] = [`id=${el.id}`, ...tableAttributes(source, el.role)]
          if (el.value !== undefined && el.value !== '') attrs.push(`val=${JSON.stringify(el.value.slice(0, 120))}`)
          if (el.href) attrs.push(`href=${el.href}`)
          if (el.selector) attrs.push(`loc=${el.selector}`)
          if (el.disabled) attrs.push('disabled')
          if (el.readOnly) attrs.push('readOnly')
          if (el.checked !== undefined) attrs.push(`checked=${String(el.checked)}`)
          if (el.selected !== undefined) attrs.push(`selected=${el.selected}`)
          if (el.activeDescendant) attrs.push(`active-descendant=${el.activeDescendant}`)
          if (el.current) attrs.push(`current=${JSON.stringify(el.current)}`)
          if (el.id === focus?.elementId) attrs.push('focused')
          if (el.id === activeDescendant?.elementId) attrs.push('active-descendant-target')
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
          const padDepth = Math.min(depth, 20)
          if (node.nodeType === Node.TEXT_NODE) {
            if (insideInteractive || opts.includeText === false || offset > 0) return true
            let parent: Element | null = node.parentElement
            while (parent && getComputedStyle(parent).display === 'contents') parent = composedParent(parent)
            if (!parent || !isReadableElement(parent)) return true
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
              if (!inReadViewport(first.top + oy, last.bottom + oy, visibleRect)) return true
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
          if (skippedTags.has(node.localName) || isHiddenSubtree(node) || isClosingOverlay(node)) return true
          if (node !== activeOverlayRoot && !visible(node) && getComputedStyle(node).display !== 'contents') return true
          if (!activeOverlayRoot && excludedFromMain.has(node)) return true

          const role = roleFor(node)
          let hasCoveredAncestor = false
          if (!isIndependentControl(node, role)) {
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
            if (effectiveScope === 'viewport' && !activeOverlayRoot) {
              const box = node.getBoundingClientRect()
              if (!inReadViewport(box.top + oy, box.bottom + oy, visibleRect)) return true
            }
            collectedElements.add(node)
            const idx = totalElements++
            if (idx >= offset && emittedElements < maxElements) {
              const projected = projectElement({ element: node, frameId, offsetX: ox, offsetY: oy }, remainingOptions)
              if (projected) {
                emittedElements++
                if (activeOverlayRoot) overlayElementIds.get(activeOverlayRoot)?.push(projected.id)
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
              if (!inReadViewport(hbox.top + oy, hbox.bottom + oy, visibleRect)) return true
            }
            if (!node.querySelector('a[href],button,input:not([type="hidden"]),textarea,select,summary,[role]')) {
              const hText = normalize(renderedText(node))
              if (hText) {
                treeTruncated ||= hText.length > 300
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
          const tableBoundary = role === 'row' || Boolean(role && tableCellRoles.has(role))
          const showContainer = isContainer && node !== activeOverlayRoot
          const childDepth = showContainer ? depth + 1 : depth
          const startIdx = treeLines.length
          if (showContainer) {
            const label = tableBoundary ? (role ?? node.localName) : explicitRole || node.localName
            const attrs = tableAttributes(node, role)
            const header = `${label}${ariaLabel ? ` ${JSON.stringify(ariaLabel.slice(0, 120))}` : ''}${attrs.length ? ` [${attrs.join(', ')}]` : ''}`
            treeLines.push({ depth: padDepth, kind: 'node', text: header })
            previousText = undefined
          }
          if (node.shadowRoot) {
            if (!walkTree(node.shadowRoot, childDepth, frameId, ox, oy, insideInteractive, activeOverlayRoot))
              return false
          }
          for (let child = node.firstChild; child; child = child.nextSibling) {
            if (!walkTree(child, childDepth, frameId, ox, oy, insideInteractive, activeOverlayRoot)) return false
          }
          if (showContainer && treeLines.length === startIdx + 1) {
            const box = node.getBoundingClientRect()
            const inScope =
              effectiveScope !== 'viewport' ||
              Boolean(activeOverlayRoot) ||
              inReadViewport(box.top + oy, box.bottom + oy, visibleRect)
            if (!tableBoundary || !inScope || opts.includeText === false || offset > 0) treeLines.pop()
          }
          return true
        }

        const overlays: BrowserAgentOverlaySummary[] = []
        for (const overlay of overlayRoots) {
          const summary = overlaySummary(overlay)
          const { role, name, id, blocksPage } = summary
          treeLines.push({
            depth: 0,
            kind: 'node',
            text: `overlay ${role}${name ? ` ${JSON.stringify(name)}` : ''} [id=${id}, active${blocksPage ? ', blocks page' : ''}]`,
          })
          const { frameId, offsetX, offsetY } = collectElement(overlay)
          if (!walkTree(overlay, 1, frameId, offsetX, offsetY, false, overlay)) return fail('page-timeout')
          overlays.push({ ...summary, elementIds: overlayElementIds.get(overlay) ?? [] })
        }
        const startTarget: Node = isDocument(rootNode)
          ? (rootNode.body ?? rootNode.documentElement ?? rootNode)
          : rootNode
        if (!walkTree(startTarget, 0, rootFrameId, rootOx, rootOy, false, null)) return fail('page-timeout')

        const nextOffset = offset + emittedElements
        const nextCursor = nextOffset < totalElements ? String(nextOffset) : undefined
        let tree = ''
        for (const line of treeLines) {
          const rendered = `${'  '.repeat(line.depth)}${line.kind === 'text' ? `text ${JSON.stringify(line.text)}` : line.text}`
          if (tree.length + rendered.length + 1 > limits.text) {
            treeTruncated = true
            break
          }
          tree += tree ? `\n${rendered}` : rendered
        }
        return ok({
          title: document.title.slice(0, 512),
          contentState: content.state,
          contentSignals: content.signals,
          effectiveScope,
          coverage: coverageFor(effectiveScope, nextCursor),
          tree,
          ...focusState,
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

      const elements: BrowserAgentElement[] = []
      let totalElements = 0
      const done = walkDom(rootNode, rootFrameId, rootOx, rootOy, (entry) => {
        const { element, offsetY } = entry
        const role = roleFor(element)
        if (!isReadableElement(element) || !isInteractiveCandidate(element, role)) return
        if (!isIndependentControl(element, role)) {
          for (let parent = composedParent(element); parent; parent = composedParent(parent)) {
            if (collectedElements.has(parent)) return
          }
        }
        const ownerOverlay = overlayRoots.find((root) => composedContains(root, element))
        if (effectiveScope === 'viewport' && !ownerOverlay) {
          const box = element.getBoundingClientRect()
          if (!inReadViewport(box.top + offsetY, box.bottom + offsetY, visibleRect)) return
        }
        collectedElements.add(element)
        const index = totalElements++
        if (index < offset || elements.length >= maxElements) return
        const projected = projectElement(entry, remainingOptions)
        if (!projected) return
        if (ownerOverlay) overlayElementIds.get(ownerOverlay)?.push(projected.id)
        elements.push(projected)
      })
      if (!done) return fail('page-timeout')
      const nextOffset = offset + elements.length
      const nextCursor = nextOffset < totalElements ? String(nextOffset) : undefined
      const rawText =
        opts.includeText === false
          ? ''
          : collectMainText(
              rootNode,
              excludedFromMain,
              limits.text + 1024,
              effectiveScope === 'viewport' ? visibleRect : undefined,
            )
      const overlays: BrowserAgentOverlaySummary[] = overlayRoots.map((overlay) => ({
        ...overlaySummary(overlay),
        ...(opts.includeText === false ? {} : { text: collectMainText(overlay, new Set(), 2000).slice(0, 2000) }),
        elementIds: overlayElementIds.get(overlay) ?? [],
      }))
      return ok({
        title: document.title.slice(0, 512),
        contentState: content.state,
        contentSignals: content.signals,
        effectiveScope,
        coverage: coverageFor(effectiveScope, nextCursor),
        text: rawText.slice(0, limits.text),
        elements,
        ...focusState,
        ...(overlays.length ? { overlays } : {}),
        truncated: {
          text: rawText.length > limits.text,
          elements: nextCursor !== undefined,
        },
        viewport,
        hasMoreBelow,
        totalElements,
        ...(nextCursor ? { nextCursor } : {}),
      })
    }

    if (requestedScope === 'auto') {
      if (opts.root) return buildReadSnapshot('subtree')
      const maxAutoHeight = Math.max(visibleRect.height, 400) * 4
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
      const projected = projectElement(targetItem, remainingOptions, !interactiveOnly)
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
    const matchedItems: Element[] = []
    const seenItems = new Set<Element>()
    const scanExtract = (node: ParentNode): boolean => {
      if (Date.now() >= deadline) return false
      for (const el of node.querySelectorAll(request.itemCss)) {
        if (seenItems.has(el) || !isReadableElement(el)) continue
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
        if (isSensitiveControl(el, nameFor(el, roleFor(el)))) return null
        const text = normalize(renderedText(el)).slice(0, 1000)
        return text || null
      }
      if (attr === 'href') return sanitizeHref(el) ?? null
      if (attr === 'value') return readValue(el, nameFor(el, roleFor(el))) ?? null
      const attrVal = normalize(el.getAttribute(attr) ?? '').slice(0, 1000)
      return attrVal || null
    }

    const fields = Object.entries(request.fields).map(([key, spec]) => ({
      key,
      css: typeof spec === 'string' ? spec : spec.css,
      attr: typeof spec === 'string' ? ('text' as const) : (spec.attr ?? 'text'),
      all: typeof spec === 'object' && spec.all === true,
    }))
    const total = matchedItems.length
    const slice = matchedItems.slice(request.offset, request.offset + request.limit)
    const nextOffset = request.offset + slice.length < total ? request.offset + slice.length : undefined
    const fieldDiagnostics = new Map<string, { unmatched?: number; empty?: number }>()
    const items: BrowserExtractResult['items'] = []
    for (const itemEl of slice) {
      const row: BrowserExtractResult['items'][number] = {}
      for (const { key, css, attr, all } of fields) {
        if (Date.now() >= deadline) return fail('page-timeout')
        const first = css && !all ? itemEl.querySelector(css) : null
        const nodes = !css ? [itemEl] : all ? itemEl.querySelectorAll(css) : first ? [first] : []
        const values: string[] = []
        let matched = false
        for (const node of nodes) {
          if (Date.now() >= deadline) return fail('page-timeout')
          if (!isReadableElement(node)) continue
          matched = true
          const value = extractAttrValue(node, attr)
          if (value !== null) values.push(value)
          if (!all || values.length >= 20) break
        }
        row[key] = all ? values : (values[0] ?? null)
        if (!values.some((value) => value !== '')) {
          const kind = matched ? 'empty' : 'unmatched'
          const diagnostics = fieldDiagnostics.get(key) ?? {}
          diagnostics[kind] = (diagnostics[kind] ?? 0) + 1
          fieldDiagnostics.set(key, diagnostics)
        }
      }
      items.push(row)
    }
    return ok({
      total,
      offset: request.offset,
      ...(nextOffset !== undefined ? { nextOffset } : {}),
      items,
      ...(fieldDiagnostics.size ? { fieldDiagnostics: Object.fromEntries(fieldDiagnostics) } : {}),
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
    const meta = computeResolvedMeta(item, request.allowHiddenFile)
    if (!request.allowHiddenFile && !isReadableElement(item.element)) return fail('stale-element')
    if (intent === 'click' || (intent === 'file' && !meta.isFileInput)) {
      const { point, outside, blocker } = pointerPosition(item.element)
      if (outside) return fail('target-outside-viewport')
      if (!point) return blockedTarget(blocker)
      meta.x = point.x
      meta.y = point.y
    }
    if (request.allowHiddenFile && meta.isFileInput && request.fileMarker) {
      item.element.setAttribute('data-pi-file-target', request.fileMarker)
      meta.fileSelector = request.fileMarker
    }
    return ok(meta)
  }

  function focusTarget(element: Element): boolean {
    if (!('focus' in element) || typeof element.focus !== 'function') return false
    if (focusedElement() !== element) element.focus({ preventScroll: true })
    const active = focusedElement()
    pointAt(element)
    return Boolean(active && composedContains(element, active))
  }

  if (request.type === 'focus') {
    const { item, error, detail } = resolveSingle(request.target, { intent: 'click' })
    if (error || !item) return fail(error ?? 'target-not-found', detail)
    const element = item.element
    if (disabled(element)) return fail('element-disabled')
    if (!focusTarget(element)) return fail('element-unfocusable')
    if (navigationKey(location.href) !== navigationKey(url)) return fail('stale-document')
    return ok(null)
  }

  if (request.type === 'prepareInput') {
    const { item, error, detail } = resolveSingle(request.target, { intent: 'input' })
    if (error || !item) return fail(error ?? 'target-not-found', detail)
    const element = item.element
    if (disabled(element)) return fail('element-disabled')
    if (readOnly(element)) return fail('not-editable')
    const meta = computeResolvedMeta(item)
    if (!meta.isEditable) return fail('not-editable')
    if (!isReadableElement(element)) return fail('stale-element')
    if (!focusTarget(element)) return fail('element-unfocusable')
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
      const meta = computeResolvedMeta(item)
      targetEl = item.element
      if (!isReadableElement(targetEl)) return fail('stale-element')
      if (!focusTarget(targetEl)) return fail('element-unfocusable')
      if (!request.html) return ok({ handled: false, x: meta.x, y: meta.y })
    }
    if (targetEl && request.target === null && targetEl !== document.body) pointAt(targetEl)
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
    pointAt(element)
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

  function scrollContainer(element: Element): Element | undefined {
    for (let node: Element | null = element; node; node = composedParent(node)) {
      if (isScrollableElement(node)) return node
      if (node === node.ownerDocument.scrollingElement) return node
    }
  }

  if (request.type === 'scrollIntoView') {
    const { item, error, detail } = resolveSingle(request.target, { promoteInteractive: false })
    if (error || !item) return fail(error ?? 'target-not-found', detail)
    const { element } = item
    const before = viewportBox(element).rect
    const beforeX = scrollX
    const beforeY = scrollY
    element.scrollIntoView({
      block: request.options?.block ?? 'center',
      inline: request.options?.inline ?? 'nearest',
      behavior: 'instant',
    })
    const { rect } = viewportBox(element)
    pointAt(element)
    return ok({
      rect,
      inViewport: Boolean(visiblePart(element)),
      changed: scrollX !== beforeX || scrollY !== beforeY || rect.x !== before.x || rect.y !== before.y,
      scroll: { x: scrollX, y: scrollY },
    })
  }

  if (request.type === 'scroll') {
    let container: Element | null = document.scrollingElement ?? document.documentElement
    if (request.target !== undefined) {
      const { item, error, detail } = resolveSingle(request.target)
      if (error || !item) return fail(error ?? 'target-not-found', detail)
      pointAt(item.element)
      container = scrollContainer(item.element) ?? container
    }
    if (!container) return fail('target-not-found')
    const beforeX = container.scrollLeft
    const beforeY = container.scrollTop
    if (request.to) {
      const top = request.to === 'top' ? 0 : Math.max(0, container.scrollHeight - container.clientHeight)
      container.scrollTo({ top, behavior: 'instant' })
    } else if (request.deltaX || request.deltaY) {
      container.scrollBy({ left: request.deltaX, top: request.deltaY, behavior: 'instant' })
    }
    const x = container.scrollLeft
    const y = container.scrollTop
    return ok({ x, y, changed: x !== beforeX || y !== beforeY })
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
  // Cleanup only removes the temporary changes owned by the original operation.
  const cleanup = request.type === 'restoreFullPageScreenshot' || request.type === 'clearFileMarker'
  const action = cleanup ? undefined : currentBrowserAction()
  const remaining = deadline - Date.now()
  if (remaining <= 0) throw new SystemReadError('timeout', '网页操作已过期')
  const args = [documentId, url, deadline, browserSnapshotLimits, request]
    .map((value) => JSON.stringify(value))
    .join(',')
  const article =
    request.type === 'read' && request.options?.mode === 'article' ? `,(${renderBrowserArticle.toString()})` : ''
  const code = `(${browserAgentPage.toString()})(${args}${article})`
  const pageWrite = ['prepareInput', 'pasteDom', 'select', 'selectText', 'scroll', 'scrollIntoView'].includes(
    request.type,
  )
  const uncertain = pageWrite ? ({ delivery: 'delivery_uncertain', retry: 'unsafe' } as const) : undefined
  const { port1, port2 } = new MessageChannelMain()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const response = await Promise.race([
      new Promise<PageResponse<BrowserPageResults[T['type']]> | undefined>((resolve, reject) => {
        port1.once('message', ({ data }) => resolve(data))
        port1.once('close', () =>
          reject(
            new SystemReadError('stale-cursor', '网页文档已变化，请重新调用 browser.read', {
              ...uncertain,
              reason: 'stale-document',
            }),
          ),
        )
        port1.start()
        web.mainFrame.postMessage('browser:agent-page', code, [port2])
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new SystemReadError('timeout', '网页未在截止时间前返回，请先读取页面状态', uncertain)),
          remaining,
        )
      }),
    ])
    action?.signal.throwIfAborted()
    if (!response) throw new SystemReadError('internal-error', '网页控件操作失败，请重新读取当前页面', uncertain)
    if (response.ok) {
      if (response.cursor) action?.page.point(response.cursor.x, response.cursor.y)
      return response.result
    }
    const [errorCode, defaultMessage] = pageErrors[response.reason]
    const message = response.detail ? response.detail.slice(0, 480) : defaultMessage
    const recoveries: Partial<Record<PageError, string>> = {
      'stale-document': 'browser.read',
      'stale-element': 'browser.read',
      'stale-article': 'browser.read',
      'target-hidden': 'browser.waitFor',
      'target-outside-viewport': 'browser.scroll',
      'target-blocked': response.blocker?.overlayId ? 'browser.closeOverlay' : 'browser.scrollIntoView',
    }
    const recovery = recoveries[response.reason]
    throw new SystemReadError(errorCode, message, {
      reason: response.reason,
      ...(recovery ? { recovery } : {}),
      ...(response.reason === 'target-blocked'
        ? { delivery: 'not_delivered', retry: 'safe', blocker: response.blocker }
        : {}),
    })
  } catch (cause) {
    if (cause instanceof SystemReadError) throw cause
    throw new SystemReadError('internal-error', '网页控件操作失败，请重新读取当前页面', uncertain)
  } finally {
    clearTimeout(timer)
    port1.close()
  }
}
