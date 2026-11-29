import type { BrowserTab } from './browser'
import type { SystemOperation } from './system-tools'

export const browserInteractionFeature = 'browser-interaction'
export const browserWaitDefaultMs = 10_000
export const browserWaitMaxMs = 45_000
export const browserBatchMaxSteps = 20
export const browserSnapshotLimits = {
  text: 40_000,
  elements: 150,
  maxElements: 300,
  optionsPerElement: 40,
  options: 300,
}

export const browserAgentKeys = [
  'Enter',
  'Tab',
  'Shift+Tab',
  'Escape',
  'Space',
  'Backspace',
  'Delete',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'ArrowLeft',
  'ArrowUp',
  'ArrowRight',
  'ArrowDown',
] as const
export type BrowserAgentKey = (typeof browserAgentKeys)[number]

export type BrowserAgentWithinTarget =
  | string
  | { elementId: string }
  | { css: string; nth?: number }
  | { role: string; name?: string; exact?: boolean; nth?: number }
  | { text: string; exact?: boolean; nth?: number }

export type BrowserAgentSelectorTarget =
  | string
  | { elementId: string }
  | { css: string; nth?: number; within?: BrowserAgentWithinTarget }
  | { role: string; name?: string; exact?: boolean; nth?: number; within?: BrowserAgentWithinTarget }
  | { text: string; exact?: boolean; nth?: number; within?: BrowserAgentWithinTarget }

export type BrowserAgentPointTarget = { x: number; y: number }
export type BrowserAgentTarget = BrowserAgentSelectorTarget | BrowserAgentPointTarget

export type BrowserReadOptions = {
  scope?: 'auto' | 'viewport' | 'full' | 'subtree'
  format?: 'json' | 'tree'
  root?: BrowserAgentSelectorTarget
  frameId?: string
  cursor?: string
  maxElements?: number
  includeText?: boolean
}

export const browserExtractAttributes = ['text', 'href', 'title', 'alt', 'datetime', 'aria-label', 'value'] as const
export type BrowserExtractAttribute = (typeof browserExtractAttributes)[number]
export type BrowserExtractFieldSpec =
  | string
  | {
      css?: string
      attr?: BrowserExtractAttribute
      all?: boolean
    }
export type BrowserExtractInput = {
  itemCss: string
  fields: Record<string, BrowserExtractFieldSpec>
  root?: BrowserAgentSelectorTarget
  limit?: number
  offset?: number
}

export type BrowserNavigationWaitUntil = 'domcontentloaded' | 'load' | 'commit' | 'none'

export type BrowserActionOptions = {
  waitFor?: { condition: BrowserWaitCondition; timeoutMs?: number }
  readAfter?: boolean | BrowserReadOptions
}

export type BrowserClickOptions = BrowserActionOptions & {
  button?: 'left' | 'middle' | 'right'
  clickCount?: number
  modifiers?: string[]
}

export type BrowserNavigationOptions = BrowserActionOptions & {
  waitUntil?: BrowserNavigationWaitUntil
  timeoutMs?: number
}

export type BrowserViewportOverride = { width: number; height: number; deviceScaleFactor?: number; mobile?: boolean }
export type BrowserScreenshotOptions = { documentId: number; target: BrowserAgentSelectorTarget }

export type BrowserSelectSingleOption = { value: string } | { label: string } | { index: number }
export type BrowserSelectOption = BrowserSelectSingleOption | BrowserSelectSingleOption[]

export type BrowserDialogInfo = {
  type: 'alert' | 'confirm' | 'prompt' | 'beforeunload'
  message: string
  defaultPrompt?: string
  url?: string
}

export type BrowserDomCondition = { documentId?: number; state: 'visible' | 'hidden' } & (
  { kind: 'element'; role: string; name: string } | { kind: 'text'; text: string }
)

export type BrowserWaitCondition =
  | { kind: 'ready' }
  | { kind: 'url'; url: string; match?: 'path' | 'exact' }
  | { kind: 'domStable'; quietMs?: number }
  | { kind: 'loadState'; state: 'domcontentloaded' | 'load' }
  | { kind: 'networkIdle'; idleMs?: number }
  | { kind: 'download'; since?: string }
  | { kind: 'selector'; documentId?: number; target: BrowserAgentSelectorTarget; state: 'visible' | 'hidden' }
  | BrowserDomCondition

export type BrowserWaitObservation = { tabId: string; documentId: number; url: string; matched: boolean }
export type BrowserWaitResult = Omit<BrowserWaitObservation, 'matched'> &
  (
    | { status: 'matched' | 'timed-out' }
    | { status: 'interrupted'; reason: 'pending-dialog' | 'navigation-error' | 'document-changed' | 'tab-closed' }
  )

export type BrowserContentState = 'loading' | 'ready' | 'unknown'

export type BrowserAgentElement = {
  id: string
  tag: string
  role: string | null
  name: string
  type?: string | null
  value?: string
  href?: string
  selector?: string
  rect?: { x: number; y: number; width: number; height: number }
  inViewport?: boolean
  scrollable?: boolean
  multiple?: boolean
  frameId?: string
  disabled?: boolean
  readOnly?: boolean
  checked?: boolean | 'mixed'
  selected?: boolean
  expanded?: boolean
  options?: { label: string; value?: string; selected: boolean; disabled: boolean }[]
  optionsTruncated?: boolean
}

export type BrowserAgentFrameSummary = {
  id: string
  url: string
  title?: string
  sameOrigin: boolean
}

export type BrowserAgentViewport = {
  width: number
  height: number
  scrollX: number
  scrollY: number
  scrollHeight: number
  scrollWidth: number
  devicePixelRatio?: number
}

export type BrowserAgentOverlaySummary = {
  role: string
  name?: string
  text: string
  elementIds: string[]
}

export type BrowserAgentPageSnapshot = {
  title: string
  contentState: BrowserContentState
  effectiveScope?: 'viewport' | 'full' | 'subtree'
  text?: string
  tree?: string
  elements?: BrowserAgentElement[]
  overlays?: BrowserAgentOverlaySummary[]
  truncated: { text: boolean; elements: boolean }
  viewport: BrowserAgentViewport
  hasMoreBelow: boolean
  totalElements?: number
  nextCursor?: string
  frames?: BrowserAgentFrameSummary[]
  pendingDialog?: BrowserDialogInfo
}

export type BrowserAgentSnapshot = BrowserAgentPageSnapshot & {
  tab: Omit<BrowserTab, 'favicon'>
  documentId: number
}

export type BrowserActionEffect = {
  overlaysBefore?: number
  overlaysAfter?: number
  expandedBefore?: number
  expandedAfter?: number
  focusChanged?: boolean
  valueChanged?: boolean
}

export type BrowserActionReceipt = {
  tabId: string
  documentId: number
  delivery: 'delivered_unverified' | 'not_needed' | 'delivered_verified'
  url?: string
  title?: string
  loading?: boolean
  contentState?: BrowserContentState
  wait?: BrowserWaitResult
  navigated?: boolean
  previousDocumentId?: number
  openedTabs?: Array<{ tabId: string; url: string }>
  dialog?: BrowserDialogInfo
  scroll?: { x: number; y: number }
  effect?: BrowserActionEffect
  hint?: string
  snapshot?: BrowserAgentSnapshot
}

export type BrowserScrollInput =
  | number
  | {
      deltaX?: number
      deltaY?: number
      target?: BrowserAgentTarget
      to?: 'top' | 'bottom'
    }

export type BrowserPreparedUploadFile = {
  name: string
  dataBase64: string
  size: number
}

export type BrowserBatchStep =
  | {
      op: 'click'
      target: BrowserAgentTarget
      options?: BrowserClickOptions
    }
  | { op: 'dblclick'; target: BrowserAgentTarget }
  | { op: 'hover'; target: BrowserAgentTarget }
  | { op: 'drag'; from: BrowserAgentTarget; to: BrowserAgentTarget }
  | { op: 'input'; target: BrowserAgentTarget; text: string; mode?: 'replace' | 'append' | 'type' }
  | { op: 'paste'; target?: BrowserAgentTarget | null; text: string; html?: string }
  | { op: 'press'; target?: BrowserAgentTarget | null; key: string }
  | { op: 'select'; target: BrowserAgentTarget; selection: BrowserSelectOption }
  | {
      op: 'scroll'
      delta?: number
      deltaX?: number
      deltaY?: number
      target?: BrowserAgentTarget
      to?: 'top' | 'bottom'
    }
  | { op: 'waitFor'; condition: BrowserWaitCondition; timeoutMs?: number }
  | { op: 'dialog'; action: 'accept' | 'dismiss'; promptText?: string }
  | { op: 'navigate'; url: string }
  | { op: 'back' }
  | { op: 'forward' }
  | { op: 'reload' }

function string(maxLength: number, minLength = 0) {
  return { type: 'string', maxLength, minLength }
}
const bool = { type: 'boolean' }
const int = (minimum = 0, maximum = Number.MAX_SAFE_INTEGER) => ({ type: 'integer', minimum, maximum })
const num = (minimum = -100_000, maximum = 100_000) => ({ type: 'number', minimum, maximum })
function record(properties: Record<string, unknown>, required = Object.keys(properties)) {
  return { type: 'object', properties, required, additionalProperties: false }
}
function optionalRecord(properties: Record<string, unknown>) {
  return record(properties, [])
}
const nonblank = (maxLength: number) => ({ ...string(maxLength, 1), pattern: '\\S' })
const tabId = nonblank(256)
const documentId = int(0)
const elementId = nonblank(128)
const role = nonblank(64)
const name = string(300)
const url = string(8192, 1)
const label = string(300)
const value = string(1024)
const title = string(512)
function nullable(schema: object) {
  return { anyOf: [schema, { type: 'null' }] }
}

const withinTarget = {
  oneOf: [
    elementId,
    record({ elementId }),
    record({ css: nonblank(2048), nth: int(-1000, 1000) }, ['css']),
    record({ role, name, exact: bool, nth: int(-1000, 1000) }, ['role']),
    record({ text: nonblank(1000), exact: bool, nth: int(-1000, 1000) }, ['text']),
  ],
}

const selectorTarget = {
  oneOf: [
    elementId,
    record({ elementId }),
    record({ css: nonblank(2048), nth: int(-1000, 1000), within: withinTarget }, ['css']),
    record({ role, name, exact: bool, nth: int(-1000, 1000), within: withinTarget }, ['role']),
    record({ text: nonblank(1000), exact: bool, nth: int(-1000, 1000), within: withinTarget }, ['text']),
  ],
}
const pointTarget = record({ x: num(0, 100_000), y: num(0, 100_000) })
const anyTarget = { oneOf: [selectorTarget, pointTarget] }
const nullableTarget = { anyOf: [anyTarget, { type: 'null' }] }

const readOptions = optionalRecord({
  scope: { enum: ['auto', 'viewport', 'full', 'subtree'] },
  format: { enum: ['json', 'tree'] },
  root: selectorTarget,
  frameId: string(256, 1),
  cursor: string(1024, 1),
  maxElements: int(1, browserSnapshotLimits.maxElements),
  includeText: bool,
})
const extractInputSchema = record(
  {
    itemCss: string(2048, 1),
    fields: { type: 'object' },
    root: selectorTarget,
    limit: int(1, 200),
    offset: int(0),
  },
  ['itemCss', 'fields'],
)
const readAfterSchema = { anyOf: [bool, readOptions] }

const option = record({ label, value, selected: bool, disabled: bool }, ['label', 'selected', 'disabled'])
const rectSchema = record({
  x: num(-100_000, 100_000),
  y: num(-100_000, 100_000),
  width: num(0, 100_000),
  height: num(0, 100_000),
})
const element = record(
  {
    id: elementId,
    tag: string(128),
    role: nullable(role),
    name,
    type: nullable(string(64)),
    value,
    href: string(2048),
    selector: string(256),
    rect: rectSchema,
    inViewport: bool,
    scrollable: bool,
    multiple: bool,
    frameId: string(256, 1),
    disabled: bool,
    readOnly: bool,
    checked: { anyOf: [bool, { enum: ['mixed'] }] },
    selected: bool,
    expanded: bool,
    options: { type: 'array', items: option, maxItems: browserSnapshotLimits.optionsPerElement },
    optionsTruncated: bool,
  },
  ['id', 'tag', 'role', 'name'],
)

const state = { enum: ['visible', 'hidden'] }
const condition = {
  oneOf: [
    record({ kind: { enum: ['ready'] } }),
    record({ kind: { enum: ['url'] }, url, match: { enum: ['path', 'exact'] } }, ['kind', 'url']),
    record({ kind: { enum: ['domStable'] }, quietMs: int(100, 5000) }, ['kind']),
    record({ kind: { enum: ['loadState'] }, state: { enum: ['domcontentloaded', 'load'] } }),
    record({ kind: { enum: ['networkIdle'] }, idleMs: int(100, 5000) }, ['kind']),
    record({ kind: { enum: ['download'] }, since: string(128, 1) }, ['kind']),
    record({ kind: { enum: ['selector'] }, documentId, target: selectorTarget, state }, ['kind', 'target', 'state']),
    record({ kind: { enum: ['element'] }, documentId, role, name, state }, ['kind', 'role', 'name', 'state']),
    record({ kind: { enum: ['text'] }, documentId, text: nonblank(500), state }, ['kind', 'text', 'state']),
  ],
}
const actionOptions = {
  waitFor: record({ condition, timeoutMs: int(1, browserWaitMaxMs) }, ['condition']),
  readAfter: readAfterSchema,
}
const actionOptionsSchema = optionalRecord(actionOptions)
export const browserNavigationOptionsSchema = optionalRecord({
  waitUntil: { enum: ['domcontentloaded', 'load', 'commit', 'none'] },
  timeoutMs: int(100, browserWaitMaxMs),
  ...actionOptions,
})
export const browserOpenInputSchema = {
  type: 'array',
  prefixItems: [url, browserNavigationOptionsSchema],
  minItems: 1,
  maxItems: 2,
}
export const browserNavigateInputSchema = {
  type: 'array',
  prefixItems: [tabId, url, browserNavigationOptionsSchema],
  minItems: 2,
  maxItems: 3,
}
export const browserScreenshotInputSchema = {
  type: 'array',
  prefixItems: [tabId, record({ documentId, target: selectorTarget })],
  minItems: 1,
  maxItems: 2,
}

const dialogSchema = record(
  {
    type: { enum: ['alert', 'confirm', 'prompt', 'beforeunload'] },
    message: string(4000),
    defaultPrompt: string(2000),
    url: string(2048),
  },
  ['type', 'message'],
)

const overlaySummarySchema = record(
  {
    role,
    name,
    text: string(2000),
    elementIds: { type: 'array', items: elementId, maxItems: browserSnapshotLimits.maxElements },
  },
  ['role', 'text', 'elementIds'],
)

const contentState = { enum: ['loading', 'ready', 'unknown'] }
const snapshotSchema = record(
  {
    tab: { type: 'object' },
    documentId,
    title,
    contentState,
    effectiveScope: { enum: ['viewport', 'full', 'subtree'] },
    text: string(browserSnapshotLimits.text),
    tree: string(browserSnapshotLimits.text),
    elements: { type: 'array', items: element, maxItems: browserSnapshotLimits.maxElements },
    overlays: { type: 'array', items: overlaySummarySchema, maxItems: 32 },
    truncated: record({ text: bool, elements: bool }),
    viewport: record(
      {
        width: num(0, 100_000),
        height: num(0, 100_000),
        scrollX: num(-1_000_000, 1_000_000),
        scrollY: num(-1_000_000, 1_000_000),
        scrollHeight: num(0, 10_000_000),
        scrollWidth: num(0, 10_000_000),
        devicePixelRatio: num(0.25, 8),
      },
      ['width', 'height', 'scrollX', 'scrollY', 'scrollHeight', 'scrollWidth'],
    ),
    hasMoreBelow: bool,
    totalElements: int(),
    nextCursor: string(1024),
    frames: {
      type: 'array',
      items: record({ id: string(256, 1), url: string(2048), title: string(512), sameOrigin: bool }, [
        'id',
        'url',
        'sameOrigin',
      ]),
    },
    pendingDialog: dialogSchema,
  },
  ['tab', 'documentId', 'title', 'contentState', 'truncated', 'viewport', 'hasMoreBelow'],
)

const effectSchema = optionalRecord({
  overlaysBefore: int(),
  overlaysAfter: int(),
  expandedBefore: int(),
  expandedAfter: int(),
  focusChanged: bool,
  valueChanged: bool,
})

const waitResult = record(
  {
    tabId,
    documentId,
    url: { type: 'string' },
    status: { enum: ['matched', 'timed-out', 'interrupted'] },
    reason: { enum: ['pending-dialog', 'navigation-error', 'document-changed', 'tab-closed'] },
  },
  ['tabId', 'documentId', 'url', 'status'],
)

const receipt = record(
  {
    tabId,
    documentId,
    delivery: { enum: ['delivered_unverified', 'not_needed', 'delivered_verified'] },
    url: string(2048),
    title,
    loading: bool,
    contentState,
    wait: waitResult,
    navigated: bool,
    previousDocumentId: documentId,
    openedTabs: { type: 'array', items: record({ tabId, url: string(2048) }) },
    dialog: dialogSchema,
    scroll: record({ x: num(-1_000_000, 1_000_000), y: num(-1_000_000, 1_000_000) }),
    effect: effectSchema,
    hint: string(400),
    snapshot: snapshotSchema,
  },
  ['tabId', 'documentId', 'delivery'],
)

const singleSelectOption = {
  oneOf: [record({ value }), record({ label }), record({ index: int(0, 10_000) })],
}
const selectOptionSchema = {
  oneOf: [singleSelectOption, { type: 'array', items: singleSelectOption, maxItems: 200 }],
}

const scrollInputSchema = {
  oneOf: [
    num(-10_000, 10_000),
    optionalRecord({
      deltaX: num(-10_000, 10_000),
      deltaY: num(-10_000, 10_000),
      target: anyTarget,
      to: { enum: ['top', 'bottom'] },
    }),
  ],
}

const clickOptions = optionalRecord({
  button: { enum: ['left', 'middle', 'right'] },
  clickCount: int(1, 3),
  modifiers: { type: 'array', items: string(32, 1), maxItems: 4 },
  ...actionOptions,
})

const pageQuery = optionalRecord({
  cursor: string(4096, 1),
  offset: int(),
  limit: int(1, 100),
  revision: string(4096, 1),
})

const batchStepSchema = {
  oneOf: [
    record({ op: { enum: ['click'] }, target: anyTarget, options: clickOptions }, ['op', 'target']),
    record({ op: { enum: ['dblclick', 'hover'] }, target: anyTarget }),
    record({ op: { enum: ['drag'] }, from: anyTarget, to: anyTarget }),
    record(
      {
        op: { enum: ['input'] },
        target: anyTarget,
        text: string(100_000),
        mode: { enum: ['replace', 'append', 'type'] },
      },
      ['op', 'target', 'text'],
    ),
    record({ op: { enum: ['paste'] }, target: nullableTarget, text: string(100_000), html: string(100_000) }, [
      'op',
      'text',
    ]),
    record({ op: { enum: ['press'] }, target: nullableTarget, key: string(64, 1) }, ['op', 'key']),
    record({ op: { enum: ['select'] }, target: anyTarget, selection: selectOptionSchema }),
    record(
      {
        op: { enum: ['scroll'] },
        delta: num(-10_000, 10_000),
        deltaX: num(-10_000, 10_000),
        deltaY: num(-10_000, 10_000),
        target: anyTarget,
        to: { enum: ['top', 'bottom'] },
      },
      ['op'],
    ),
    record({ op: { enum: ['waitFor'] }, condition, timeoutMs: int(1, browserWaitMaxMs) }, ['op', 'condition']),
    record({ op: { enum: ['dialog'] }, action: { enum: ['accept', 'dismiss'] }, promptText: string(2000) }, [
      'op',
      'action',
    ]),
    record({ op: { enum: ['navigate'] }, url }),
    record({ op: { enum: ['back', 'forward', 'reload'] } }),
  ],
}

function operation(
  name: string,
  description: string,
  parameters: string,
  write: boolean,
  prefixItems: object[],
  outputSchema: Record<string, unknown>,
  minItems = prefixItems.length,
  examples?: string[],
): SystemOperation {
  return {
    name: `browser.${name}`,
    description,
    parameters,
    write,
    scope: 'client',
    domain: 'browser',
    group: 'page',
    ...(examples?.length ? { examples } : {}),
    inputSchema: { type: 'array', prefixItems, minItems, maxItems: prefixItems.length },
    outputSchema,
  }
}

export const browserAgentOperations: SystemOperation[] = [
  operation(
    'read',
    '读取网页正文、控件、CSS 坐标、滚动状态、子帧、弹层与 contentState；默认 scope:"auto"（<=4 屏自动全页读全），format:"tree" 返回紧凑语义树。contentState 基于可观察的加载信号，异步结果优先等待目标文字或控件',
    '[tabId,{scope?:"auto"|"viewport"|"full"|"subtree",format?:"json"|"tree",root?,frameId?,cursor?,maxElements?,includeText?}?]',
    false,
    [tabId, readOptions],
    snapshotSchema,
    1,
    ['["tab-1",{"format":"tree"}]', '["tab-1",{"scope":"full","maxElements":100}]'],
  ),
  operation(
    'query',
    '按 CSS、role 或文字检索匹配元素（支持 within 限定作用域，text 默认提升到最近可交互祖先）并返回 elementId 与 selector',
    '[tabId,target,{limit?,interactiveOnly?}?]',
    false,
    [tabId, selectorTarget, optionalRecord({ limit: int(1, 50), interactiveOnly: bool })],
    record({ tabId, documentId, matches: { type: 'array', items: element } }),
    2,
    ['["tab-1",{"text":"文稿"}]', '["tab-1",{"role":"button","name":"查看","within":{"css":"#card-2"}}]'],
  ),
  operation(
    'extract',
    '按 CSS 选择器批量提取列表项的结构化字段（text/href/title/alt/datetime/aria-label/value），支持分页',
    '[tabId,{itemCss,fields,root?,limit?,offset?}]',
    false,
    [tabId, extractInputSchema],
    record(
      {
        tabId,
        documentId,
        total: int(),
        offset: int(),
        nextOffset: int(),
        items: { type: 'array' },
      },
      ['tabId', 'documentId', 'total', 'offset', 'items'],
    ),
    2,
    [
      '["tab-1",{"itemCss":"article","fields":{"title":"h2","url":{"css":"a","attr":"href"},"time":{"css":"time","attr":"datetime"}},"limit":50}]',
    ],
  ),
  operation(
    'waitFor',
    '等待网址、DOM 变更平息、元素/文字可见、文档加载、网络静止或下载；上限 45000 毫秒。condition 支持 url/domStable/selector/element/text/ready/loadState/networkIdle/download',
    '[tabId,condition,{timeoutMs?}?]',
    false,
    [tabId, condition, optionalRecord({ timeoutMs: int(1, browserWaitMaxMs) })],
    waitResult,
    2,
    [
      '["tab-1",{"kind":"url","url":"https://example.com/posts"},{"timeoutMs":10000}]',
      '["tab-1",{"kind":"selector","target":{"css":"#app"},"state":"visible"}]',
    ],
  ),
  operation(
    'console.list',
    '分页读取当前网页已捕获的控制台日志与未捕获异常（仅返回挂载调试会话后的记录）',
    '[tabId,{level?:"log"|"info"|"warn"|"error"|"debug",cursor?,offset?,limit?}?]',
    false,
    [
      tabId,
      optionalRecord({
        level: { enum: ['log', 'info', 'warn', 'error', 'debug'] },
        cursor: string(4096, 1),
        offset: int(),
        limit: int(1, 100),
      }),
    ],
    record(
      {
        items: { type: 'array' },
        total: int(),
        revision: string(256),
        nextCursor: string(4096),
        observedAt: string(128),
      },
      ['items', 'total', 'revision', 'observedAt'],
    ),
    1,
  ),
  operation(
    'network.list',
    '分页读取当前网页已捕获的脱敏网络请求摘要（不含 Cookie/Authorization/Body）',
    '[tabId,{failedOnly?,resourceType?,cursor?,offset?,limit?}?]',
    false,
    [
      tabId,
      optionalRecord({
        failedOnly: bool,
        resourceType: string(64, 1),
        cursor: string(4096, 1),
        offset: int(),
        limit: int(1, 100),
      }),
    ],
    record(
      {
        items: { type: 'array' },
        total: int(),
        revision: string(256),
        nextCursor: string(4096),
        observedAt: string(128),
      },
      ['items', 'total', 'revision', 'observedAt'],
    ),
    1,
  ),
  operation(
    'back',
    '在网页历史中后退一页；默认等待新页面 domcontentloaded 并返回最新标签状态，可选 waitFor 与 readAfter',
    '[tabId,{waitUntil?,timeoutMs?,waitFor?,readAfter?}?]',
    true,
    [tabId, browserNavigationOptionsSchema],
    { type: 'object' },
    1,
    ['["tab-1"]', '["tab-1",{"readAfter":{"format":"tree"}}]'],
  ),
  operation(
    'forward',
    '在网页历史中前进一页；默认等待新页面 domcontentloaded 并返回最新标签状态，可选 waitFor 与 readAfter',
    '[tabId,{waitUntil?,timeoutMs?,waitFor?,readAfter?}?]',
    true,
    [tabId, browserNavigationOptionsSchema],
    { type: 'object' },
    1,
  ),
  operation(
    'reload',
    '重新加载当前网页；默认等待 domcontentloaded 并返回最新标签状态，可选 waitFor 与 readAfter',
    '[tabId,{waitUntil?,timeoutMs?,waitFor?,readAfter?}?]',
    true,
    [tabId, browserNavigationOptionsSchema],
    { type: 'object' },
    1,
  ),
  operation('activate', '将指定网页标签切换到前台可见', '[tabId]', true, [tabId], record({ activated: bool, tabId })),
  operation(
    'keepAlive',
    '开启或关闭网页标签的后台常驻运行（关闭后台节流并保持离屏 60fps 渲染，不抢占当前视图与焦点）',
    '[tabId,enabled]',
    true,
    [tabId, bool],
    record({ tabId, keepAlive: bool }),
  ),
  operation(
    'click',
    '点击明确元素或视口内 CSS 坐标；可用 waitFor 等待延迟跳转或异步内容，再用 readAfter 读取最终状态',
    '[tabId,documentId,target,{button?,clickCount?,modifiers?,waitFor?,readAfter?}?]',
    true,
    [tabId, documentId, anyTarget, clickOptions],
    receipt,
    3,
    [
      '["tab-1",123,"el-1",{"readAfter":{"format":"tree"}}]',
      '["tab-1",123,{"text":"文稿"},{"waitFor":{"condition":{"kind":"url","url":"https://example.com/posts"}}}]',
    ],
  ),
  operation(
    'dblclick',
    '自动滚入视口并发送真实鼠标双击；支持选择器或坐标，可选 waitFor 与 readAfter',
    '[tabId,documentId,target,{waitFor?,readAfter?}?]',
    true,
    [tabId, documentId, anyTarget, actionOptionsSchema],
    receipt,
    3,
  ),
  operation(
    'hover',
    '自动滚入视口并移动鼠标悬停到目标元素或坐标（触发悬停菜单/Tooltip）',
    '[tabId,documentId,target,{waitFor?,readAfter?}?]',
    true,
    [tabId, documentId, anyTarget, actionOptionsSchema],
    receipt,
    3,
  ),
  operation(
    'drag',
    '按住起点并拖拽移动到终点；支持选择器或坐标',
    '[tabId,documentId,fromTarget,toTarget]',
    true,
    [tabId, documentId, anyTarget, anyTarget],
    receipt,
  ),
  operation(
    'input',
    '聚焦输入控件或富文本编辑器并通过真实输入通道写入文本，兼容 React 受控组件与富文本；mode 可选 replace/append/type',
    '[tabId,documentId,target,text,{mode?:"replace"|"append"|"type",waitFor?,readAfter?}?]',
    true,
    [
      tabId,
      documentId,
      anyTarget,
      string(100_000),
      optionalRecord({ mode: { enum: ['replace', 'append', 'type'] }, ...actionOptions }),
    ],
    receipt,
    4,
    ['["tab-1",123,{"css":"input[name=q]"},"关键词",{"mode":"replace"}]'],
  ),
  operation(
    'paste',
    '向指定控件或当前焦点粘贴纯文本或 HTML 内容，不改写系统剪贴板',
    '[tabId,documentId,targetOrNull,{text,html?},{waitFor?,readAfter?}?]',
    true,
    [
      tabId,
      documentId,
      nullableTarget,
      record({ text: string(100_000), html: string(100_000) }, ['text']),
      actionOptionsSchema,
    ],
    receipt,
    4,
  ),
  operation(
    'press',
    '向指定控件或当前页面发送键盘按键及组合键（如 Enter、Backspace、ControlOrMeta+k、Shift+Tab），可选 waitFor 与 readAfter',
    '[tabId,documentId,targetOrNull,key,{waitFor?,readAfter?}?]',
    true,
    [tabId, documentId, nullableTarget, string(64, 1), actionOptionsSchema],
    receipt,
    4,
    ['["tab-1",123,null,"Enter",{"readAfter":true}]'],
  ),
  operation(
    'select',
    '选择原生单选或多选下拉项，支持 {value}/{label}/{index} 或多选数组（[] 清空），可选 waitFor 与 readAfter',
    '[tabId,documentId,target,selection,{waitFor?,readAfter?}?]',
    true,
    [tabId, documentId, selectorTarget, selectOptionSchema, actionOptionsSchema],
    receipt,
    4,
    ['["tab-1",123,{"css":"select[name=sort]"},{"label":"最新"}]'],
  ),
  operation(
    'scroll',
    '滚动页面或指定内部可滚动容器，支持横向/纵向像素或跳至顶/底部',
    '[tabId,documentId,deltaY 或 {deltaX?,deltaY?,target?,to?}]',
    true,
    [tabId, documentId, scrollInputSchema],
    receipt,
    3,
    ['["tab-1",123,600]', '["tab-1",123,{"to":"bottom"}]'],
  ),
  operation(
    'dialog',
    '处理当前网页挂起的 alert/confirm/prompt/beforeunload 原生弹窗',
    '[tabId,"accept"|"dismiss",promptText?]',
    true,
    [tabId, { enum: ['accept', 'dismiss'] }, string(2000)],
    record({ tabId, handled: bool, dialog: dialogSchema }, ['tabId', 'handled']),
    2,
  ),
  operation(
    'upload',
    '向文件输入控件或点击触发的文件选择器注入工作区内的相对路径文件（单文件<=16MiB，最多10个）',
    '[tabId,documentId,target,paths]',
    true,
    [tabId, documentId, anyTarget, { type: 'array', items: string(4096, 1), minItems: 1, maxItems: 10 }],
    receipt,
  ),
  operation(
    'downloads.saveToWorkspace',
    '将已完成的浏览器下载文件安全保存到当前会话工作区的指定相对路径（<=16MiB）',
    '[downloadId,relativePath]',
    true,
    [string(256, 1), string(4096, 1)],
    record({ savedPath: string(4096, 1), name: string(512), size: int() }),
  ),
  operation(
    'batch',
    '顺序执行最多 20 步，支持 {op:"waitFor",condition,timeoutMs?}。页面变化后，由显式等待或导航步骤确认新文档，再继续执行输入操作',
    '[tabId,steps,{stopOnError?,readAfter?}?]',
    true,
    [
      tabId,
      { type: 'array', items: batchStepSchema, minItems: 1, maxItems: browserBatchMaxSteps },
      optionalRecord({ stopOnError: bool, readAfter: readAfterSchema }),
    ],
    record(
      {
        tabId,
        completedSteps: int(),
        totalSteps: int(),
        results: { type: 'array' },
        stoppedReason: string(512),
        snapshot: snapshotSchema,
      },
      ['tabId', 'completedSteps', 'totalSteps', 'results'],
    ),
    2,
    [
      '["tab-1",[{"op":"click","target":{"text":"文稿"}},{"op":"waitFor","condition":{"kind":"url","url":"https://example.com/posts"},"timeoutMs":12000}],{"readAfter":{"format":"tree"}}]',
    ],
  ),
  operation(
    'setViewport',
    '固定标签的 CSS 视口和像素比（默认 1），可启用移动页面布局；传 null 恢复随面板尺寸变化',
    '[tabId,{width,height,deviceScaleFactor?,mobile?}|null]',
    true,
    [
      tabId,
      nullable(
        record({ width: int(240, 2560), height: int(240, 2560), deviceScaleFactor: num(1, 3), mobile: bool }, [
          'width',
          'height',
        ]),
      ),
    ],
    { type: 'object' },
    2,
    ['["tab-1",{"width":390,"height":844,"deviceScaleFactor":2,"mobile":true}]', '["tab-1",null]'],
  ),
  operation(
    'find',
    '使用内置浏览器的页内查找，返回匹配数与当前序号；next:true 继续查找，forward:false 向前查找，空字符串清除高亮',
    '[tabId,documentId,text,{next?,forward?}?]',
    true,
    [tabId, documentId, string(1000), optionalRecord({ next: bool, forward: bool })],
    record({ tabId, documentId, matches: int(), active: int() }),
    3,
  ),
  operation(
    'selectText',
    '选择主文档或同源帧中目标元素的文本，不写入剪贴板；返回选中内容（最多 4000 字符）',
    '[tabId,documentId,target]',
    true,
    [tabId, documentId, selectorTarget],
    record({ tabId, documentId, text: string(4000), truncated: bool }),
  ),
  operation(
    'evaluate',
    '在页面主世界执行有界 JS 表达式并返回纯 JSON（完全权限下默认可用）',
    '[tabId,documentId,expression,arg?]',
    true,
    [tabId, documentId, string(32_000, 1), {}],
    record({ tabId, documentId, result: {} }, ['tabId', 'documentId']),
    3,
  ),
  operation(
    'fetch',
    '复用页面登录态发起 HTTP(S)/相对路径 fetch 请求（完全权限下默认可用）',
    '[tabId,documentId,url,{method?,headers?,body?,timeoutMs?}?]',
    true,
    [
      tabId,
      documentId,
      string(8192, 1),
      optionalRecord({
        method: { enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] },
        headers: { type: 'object' },
        body: string(100_000),
        timeoutMs: int(100, 20_000),
      }),
    ],
    record(
      {
        ok: bool,
        status: int(),
        statusText: string(256),
        url: string(2048),
        headers: { type: 'object' },
        body: string(64_000),
        truncated: bool,
      },
      ['ok', 'status', 'statusText', 'url', 'headers', 'body'],
    ),
    3,
  ),
  operation(
    'handOff',
    '遇到登录、验证码、2FA 或网站权限确认时显式请求人工接管，自动切出该网页标签并展示原因与操作提示',
    '[tabId,{reason,actionHint?}]',
    true,
    [tabId, record({ reason: string(500, 1), actionHint: string(500, 1) }, ['reason'])],
    record({ handedOff: bool, tabId }),
  ),
]

export const browserOperationsWithWait = new Set([
  'browser.waitFor',
  'browser.batch',
  'browser.open',
  'browser.navigate',
  'browser.back',
  'browser.forward',
  'browser.reload',
  'browser.click',
  'browser.dblclick',
  'browser.hover',
  'browser.input',
  'browser.paste',
  'browser.press',
  'browser.select',
])

export const browserInteractionOperations = new Set(
  browserAgentOperations.filter(({ name }) => name !== 'browser.read').map(({ name }) => name),
)

export { pageQuery as browserPageQuerySchema }
