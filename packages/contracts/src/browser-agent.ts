import type { BrowserRect, BrowserTab } from './browser'
import type { SystemOperation } from './system-tools'

export const browserInteractionFeature = 'browser-interaction'
export const browserTaskFeature = 'browser-agent-tasks'
export const browserWaitDefaultMs = 10_000
export const browserWaitMaxMs = 45_000
export const browserBatchMaxSteps = 20
export const browserSnapshotLimits = {
  text: 40_000,
  articleText: 200_000,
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
  mode?: 'article'
  scope?: 'auto' | 'viewport' | 'full' | 'subtree'
  format?: 'json' | 'tree'
  root?: BrowserAgentSelectorTarget
  frameId?: string
  cursor?: string
  maxChars?: number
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

export type BrowserReadAfterRequest = boolean | (BrowserReadOptions & { settle?: boolean })

export type BrowserActionOptions = {
  waitFor?: BrowserWaitRequest
  readAfter?: BrowserReadAfterRequest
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
export type BrowserScreenshotOptions = {
  documentId?: number
  target?: BrowserAgentSelectorTarget
  fullPage?: boolean
  fullElement?: boolean
}

type BrowserScrollAlignment = 'start' | 'center' | 'end' | 'nearest'
export type BrowserScrollIntoViewOptions = { block?: BrowserScrollAlignment; inline?: BrowserScrollAlignment }
export type BrowserCloseOverlayOptions = { timeoutMs?: number; readAfter?: BrowserReadAfterRequest }

export type BrowserSelectSingleOption = { value: string } | { label: string } | { index: number }
export type BrowserSelectOption = BrowserSelectSingleOption | BrowserSelectSingleOption[]

export type BrowserDialogInfo = {
  type: 'alert' | 'confirm' | 'prompt' | 'beforeunload'
  message: string
  defaultPrompt?: string
  url?: string
}

type BrowserVisibilityState = 'visible' | 'hidden' | 'inViewport'
export type BrowserDomCondition = { documentId?: number; state: BrowserVisibilityState } & (
  { kind: 'element'; role: string; name: string } | { kind: 'text'; text: string }
)

export type BrowserSelectorCondition = {
  kind: 'selector'
  documentId?: number
  target: BrowserAgentSelectorTarget
  state: BrowserVisibilityState | 'attached' | 'detached'
}

export type BrowserWaitCondition =
  | { kind: 'ready' }
  | { kind: 'url'; url: string; match?: 'path' | 'exact' }
  | { kind: 'domStable'; quietMs?: number }
  | { kind: 'loadState'; state: 'domcontentloaded' | 'load' }
  | { kind: 'networkIdle'; idleMs?: number }
  | { kind: 'download'; since?: string }
  | BrowserSelectorCondition
  | BrowserDomCondition

export type BrowserWaitOptions = { condition: BrowserWaitCondition; timeoutMs?: number }
type BrowserWaitRequest = BrowserWaitOptions | (BrowserWaitCondition & { timeoutMs?: number })

function isDirectWaitCondition(value: unknown): value is BrowserWaitCondition & { timeoutMs?: number } {
  return (
    typeof value === 'object' && value !== null && Object.hasOwn(value, 'kind') && !Object.hasOwn(value, 'condition')
  )
}

export function normalizeBrowserWaitRequest(wait: BrowserWaitRequest): BrowserWaitOptions {
  if ('condition' in wait) return wait
  const { timeoutMs, ...condition } = wait
  return { condition, timeoutMs }
}

/** Extracts the wait options after the independent wait arguments have been validated. */
export function normalizeBrowserWaitOptions(args: readonly unknown[]): BrowserWaitOptions {
  const [, options, legacyTimeout] = args
  const wait = normalizeBrowserWaitRequest(options as BrowserWaitRequest)
  return args.length === 3 ? { ...wait, timeoutMs: (legacyTimeout as { timeoutMs?: number }).timeoutMs } : wait
}

export type BrowserDocumentProgress = {
  phase: 'opening' | 'committed' | 'dom-ready' | 'complete' | 'stopped' | 'failed'
  elapsedMs: number
}

export type BrowserWaitObservation = {
  tabId: string
  documentId: number
  url: string
  matched: boolean
  documentProgress?: BrowserDocumentProgress
}
export type BrowserWaitResult = Omit<BrowserWaitObservation, 'matched'> & { elapsedMs?: number } & (
    | { status: 'matched' | 'timed-out' }
    | { status: 'interrupted'; reason: 'pending-dialog' | 'navigation-error' | 'document-changed' | 'tab-closed' }
  )

export type BrowserContentState = 'loading' | 'ready' | 'unknown'
const browserContentSignals = [
  'document-loading',
  'visible-loading-indicator',
  'visible-loading-text',
  'dom-changing',
  'active-animation',
  'pending-data-request',
] as const
export type BrowserContentSignal = (typeof browserContentSignals)[number]
export type BrowserContentObservation = { state: BrowserContentState; signals: BrowserContentSignal[] }

export type BrowserReadAfterResult =
  | { status: 'captured'; settle?: 'settled' | 'timed-out' | 'skipped' }
  | {
      status: 'unavailable'
      reason:
        | 'tab-closed'
        | 'navigation-error'
        | 'pending-dialog'
        | 'document-loading'
        | 'document-changed'
        | 'cancelled'
        | 'timeout'
        | 'read-error'
      detail?: string
    }

export type BrowserExtractResult = {
  total: number
  offset: number
  nextOffset?: number
  items: Array<Record<string, string | string[] | null>>
  fieldDiagnostics?: Record<string, { unmatched?: number; empty?: number }>
}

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
  activeDescendant?: string
  current?: string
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
  visibleRect?: BrowserRect
}

export type BrowserAgentTargetSummary = { elementId?: string; role?: string; name?: string; selector?: string }

export type BrowserAgentOverlayState = {
  id?: string
  role: string
  name?: string
  blocksPage?: boolean
  blockingEvidence?: 'modal' | 'inert-content' | 'hit-test'
  coveredContentRatio?: number
  closeTargets?: BrowserAgentTargetSummary[]
  backdropPoint?: BrowserAgentPointTarget
}

export type BrowserAgentOverlaySummary = BrowserAgentOverlayState & { text?: string; elementIds: string[] }

export type BrowserAgentPageSnapshot = {
  title: string
  contentState: BrowserContentState
  contentSignals?: BrowserContentSignal[]
  effectiveScope?: 'viewport' | 'full' | 'subtree'
  coverage?: { source: 'mounted-dom' | 'accessibility-tree'; next?: 'scroll' | 'read-full' | 'next-cursor' }
  text?: string
  tree?: string
  markdown?: string
  elements?: BrowserAgentElement[]
  focus?: BrowserAgentTargetSummary
  activeDescendant?: BrowserAgentTargetSummary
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
  documentProgress?: BrowserDocumentProgress
}

export type BrowserAgentTabSummary = Omit<BrowserTab, 'favicon'> & {
  active: boolean
  visible?: boolean
  selected?: boolean
  documentProgress?: BrowserDocumentProgress
}

export type BrowserActionEffect = {
  overlaysBefore?: number
  overlaysAfter?: number
  expandedBefore?: number
  expandedAfter?: number
  focusChanged?: boolean
  valueChanged?: boolean
  activeDescendantChanged?: boolean
  overlaysChanged?: boolean
  targetChanged?: boolean
  revealedControls?: string[]
  hiddenControls?: string[]
}

export type BrowserActionReceipt = {
  tabId: string
  documentId: number
  delivery: 'delivered_unverified' | 'not_needed' | 'delivered_verified'
  url?: string
  title?: string
  loading?: boolean
  documentProgress?: BrowserDocumentProgress
  contentState?: BrowserContentState
  contentSignals?: BrowserContentSignal[]
  wait?: BrowserWaitResult
  navigated?: boolean
  navigationPending?: boolean
  previousDocumentId?: number
  openedTabs?: Array<{ tabId: string; url: string }>
  dialog?: BrowserDialogInfo
  scroll?: { x: number; y: number }
  viewportChange?: { before: BrowserRect; after: BrowserRect }
  effect?: BrowserActionEffect
  focus?: BrowserAgentTargetSummary
  activeDescendant?: string
  overlays?: BrowserAgentOverlayState[]
  hint?: string
  readAfter?: BrowserReadAfterResult
  snapshot?: BrowserAgentSnapshot
}

const overlayCloseMethods = ['control', 'escape', 'backdrop', 'trigger'] as const
export type BrowserOverlayCloseMethod = (typeof overlayCloseMethods)[number]
export type BrowserCloseOverlayResult = {
  tabId: string
  documentId: number
  overlayId: string
  status: 'closed' | 'already-closed' | 'still-open'
  attempts: BrowserOverlayCloseMethod[]
  overlay?: BrowserAgentOverlayState
  readAfter?: BrowserReadAfterResult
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
  | { op: 'scrollIntoView'; target: BrowserAgentSelectorTarget; options?: BrowserScrollIntoViewOptions }
  | { op: 'closeOverlay'; overlayId: string; options?: BrowserCloseOverlayOptions }
  | ({ op: 'waitFor' } & BrowserWaitOptions)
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
function tuple(prefixItems: object[], minItems = prefixItems.length) {
  return { type: 'array', prefixItems, minItems, maxItems: prefixItems.length }
}
const nonblank = (maxLength: number) => ({ ...string(maxLength, 1), pattern: '\\S' })
const tabId = nonblank(256)
const tabIds = { type: 'array', items: tabId }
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

const readProperties = {
  mode: { enum: ['article'] },
  scope: { enum: ['auto', 'viewport', 'full', 'subtree'] },
  format: { enum: ['json', 'tree'] },
  root: selectorTarget,
  frameId: string(256, 1),
  cursor: string(1024, 1),
  maxChars: int(1, browserSnapshotLimits.text),
  maxElements: int(1, browserSnapshotLimits.maxElements),
  includeText: bool,
}
const readOptions = optionalRecord(readProperties)
const extractInputSchema = record(
  {
    itemCss: string(2048, 1),
    fields: {
      type: 'object',
      description: '每个键映射到子 CSS 选择器字符串，或 {css?,attr?,all?}；省略 css 读取当前项。',
      additionalProperties: {
        oneOf: [
          nonblank(2048),
          optionalRecord({ css: nonblank(2048), attr: { enum: browserExtractAttributes }, all: bool }),
        ],
      },
    },
    root: selectorTarget,
    limit: int(1, 200),
    offset: int(0),
  },
  ['itemCss', 'fields'],
)
const readAfterSchema = { anyOf: [bool, optionalRecord({ ...readProperties, settle: bool })] }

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
    activeDescendant: elementId,
    current: string(32),
    expanded: bool,
    options: { type: 'array', items: option, maxItems: browserSnapshotLimits.optionsPerElement },
    optionsTruncated: bool,
  },
  ['id', 'tag', 'role', 'name'],
)

const state = { enum: ['visible', 'hidden', 'inViewport'] }
const conditionShapes = [
  record({ kind: { enum: ['ready'] } }),
  record({ kind: { enum: ['url'] }, url, match: { enum: ['path', 'exact'] } }, ['kind', 'url']),
  record({ kind: { enum: ['domStable'] }, quietMs: int(100, 5000) }, ['kind']),
  record({ kind: { enum: ['loadState'] }, state: { enum: ['domcontentloaded', 'load'] } }),
  record({ kind: { enum: ['networkIdle'] }, idleMs: int(100, 5000) }, ['kind']),
  record({ kind: { enum: ['download'] }, since: string(128, 1) }, ['kind']),
  record(
    {
      kind: { enum: ['selector'] },
      documentId,
      target: selectorTarget,
      state: { enum: [...state.enum, 'attached', 'detached'] },
    },
    ['kind', 'target', 'state'],
  ),
  record({ kind: { enum: ['element'] }, documentId, role, name, state }, ['kind', 'role', 'name', 'state']),
  record({ kind: { enum: ['text'] }, documentId, text: nonblank(500), state }, ['kind', 'text', 'state']),
]
const condition = { oneOf: conditionShapes }
const timeoutMs = int(1, browserWaitMaxMs)
const directWaitSchema = {
  oneOf: conditionShapes.map(({ properties, required }) => record({ ...properties, timeoutMs }, required)),
}
const waitProperties = { condition, timeoutMs }
const waitOptionsSchema = record(waitProperties, ['condition'])
const directWaitInputSchema = tuple([tabId, directWaitSchema])
const wrappedWaitInputSchema = tuple([tabId, waitOptionsSchema])
const legacyWaitInputSchema = tuple([tabId, condition, optionalRecord({ timeoutMs })])

/** Selects the accepted tuple shape so validation reports the path of a malformed wait field. */
export function browserWaitInputSchemaForArgs(args: readonly unknown[]): Record<string, unknown> {
  if (!isDirectWaitCondition(args[1])) return wrappedWaitInputSchema
  return args.length === 3 ? legacyWaitInputSchema : directWaitInputSchema
}

const actionOptions = {
  waitFor: { oneOf: [directWaitSchema, waitOptionsSchema] },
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
export const browserScreenshotInputSchema = tuple(
  [tabId, optionalRecord({ documentId, target: selectorTarget, fullPage: bool, fullElement: bool })],
  1,
)
export const browserScreenshotParameters = '[tabId,{documentId?,target?,fullPage?,fullElement?}?]'

const dialogSchema = record(
  {
    type: { enum: ['alert', 'confirm', 'prompt', 'beforeunload'] },
    message: string(4000),
    defaultPrompt: string(2000),
    url: string(2048),
  },
  ['type', 'message'],
)

const targetSummarySchema = optionalRecord({ elementId, role, name, selector: string(256) })
const overlayState = {
  id: elementId,
  role,
  name,
  blocksPage: bool,
  blockingEvidence: { enum: ['modal', 'inert-content', 'hit-test'] },
  coveredContentRatio: num(0, 1),
  closeTargets: { type: 'array', items: targetSummarySchema },
  backdropPoint: pointTarget,
}
const overlaySummarySchema = record(
  {
    ...overlayState,
    text: string(2000),
    elementIds: { type: 'array', items: elementId, maxItems: browserSnapshotLimits.maxElements },
  },
  ['role', 'elementIds'],
)

const contentState = { enum: ['loading', 'ready', 'unknown'] }
const contentSignals = { type: 'array', items: { enum: browserContentSignals } }
const documentProgress = record({
  phase: { enum: ['opening', 'committed', 'dom-ready', 'complete', 'stopped', 'failed'] },
  elapsedMs: int(),
})
const readAfterResult = record(
  {
    status: { enum: ['captured', 'unavailable'] },
    settle: { enum: ['settled', 'timed-out', 'skipped'] },
    reason: {
      enum: [
        'tab-closed',
        'navigation-error',
        'pending-dialog',
        'document-loading',
        'document-changed',
        'cancelled',
        'timeout',
        'read-error',
      ],
    },
    detail: string(400),
  },
  ['status'],
)
const snapshotSchema = record(
  {
    tab: { type: 'object' },
    documentId,
    title,
    contentState,
    contentSignals,
    documentProgress,
    effectiveScope: { enum: ['viewport', 'full', 'subtree'] },
    coverage: record(
      {
        source: { enum: ['mounted-dom', 'accessibility-tree'] },
        next: { enum: ['scroll', 'read-full', 'next-cursor'] },
      },
      ['source'],
    ),
    text: string(browserSnapshotLimits.text),
    tree: string(browserSnapshotLimits.text),
    markdown: string(browserSnapshotLimits.text),
    elements: { type: 'array', items: element, maxItems: browserSnapshotLimits.maxElements },
    focus: targetSummarySchema,
    activeDescendant: targetSummarySchema,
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
        visibleRect: rectSchema,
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
  activeDescendantChanged: bool,
  overlaysChanged: bool,
  targetChanged: bool,
  revealedControls: { type: 'array', items: elementId },
  hiddenControls: { type: 'array', items: elementId },
})

const waitResult = record(
  {
    tabId,
    documentId,
    url: { type: 'string' },
    status: { enum: ['matched', 'timed-out', 'interrupted'] },
    reason: { enum: ['pending-dialog', 'navigation-error', 'document-changed', 'tab-closed'] },
    documentProgress,
    elapsedMs: int(),
  },
  ['tabId', 'documentId', 'url', 'status'],
)

const receiptProperties = {
  tabId,
  documentId,
  delivery: { enum: ['delivered_unverified', 'not_needed', 'delivered_verified'] },
  url: string(2048),
  title,
  loading: bool,
  documentProgress,
  contentState,
  contentSignals,
  wait: waitResult,
  navigated: bool,
  navigationPending: bool,
  previousDocumentId: documentId,
  openedTabs: { type: 'array', items: record({ tabId, url: string(2048) }) },
  dialog: dialogSchema,
  scroll: record({ x: num(-1_000_000, 1_000_000), y: num(-1_000_000, 1_000_000) }),
  viewportChange: record({ before: rectSchema, after: rectSchema }),
  rect: rectSchema,
  inViewport: bool,
  effect: effectSchema,
  focus: targetSummarySchema,
  activeDescendant: name,
  overlays: { type: 'array', items: record(overlayState, ['role']) },
  hint: string(400),
  readAfter: readAfterResult,
  snapshot: snapshotSchema,
}
const receipt = record(receiptProperties, ['tabId', 'documentId', 'delivery'])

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
const scrollAlignment = { enum: ['start', 'center', 'end', 'nearest'] }
const scrollIntoViewOptions = optionalRecord({ block: scrollAlignment, inline: scrollAlignment })
const closeOverlayOptions = optionalRecord({ timeoutMs: int(100, 10_000), readAfter: readAfterSchema })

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
    record({ op: { enum: ['scrollIntoView'] }, target: selectorTarget, options: scrollIntoViewOptions }, [
      'op',
      'target',
    ]),
    record({ op: { enum: ['closeOverlay'] }, overlayId: elementId, options: closeOverlayOptions }, ['op', 'overlayId']),
    record({ op: { enum: ['waitFor'] }, ...waitProperties }, ['op', 'condition']),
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
  args: object[] | Record<string, unknown>,
  outputSchema: Record<string, unknown>,
  minItems?: number,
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
    inputSchema: Array.isArray(args) ? tuple(args, minItems) : args,
    outputSchema,
  }
}

export const browserAgentOperations: SystemOperation[] = [
  operation(
    'read',
    '读取当前已挂载的文字、控件、键盘焦点、可见 CSS 视口、子帧和弹层。mode:"article" 返回题头、摘要和正文 Markdown，支持 maxChars、cursor 和 root。scope:"full" 读取当前挂载范围。',
    '[tabId,{mode?:"article",scope?:"auto"|"viewport"|"full"|"subtree",format?:"json"|"tree",root?,frameId?,cursor?,maxChars?,maxElements?,includeText?}?]',
    false,
    [tabId, readOptions],
    snapshotSchema,
    1,
    [
      '["tab-1",{"format":"tree"}]',
      '["tab-1",{"scope":"full","maxElements":100}]',
      '["tab-1",{"mode":"article","maxChars":6000}]',
      '["tab-1",{"mode":"article","root":{"css":"main article"}}]',
    ],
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
    '按 CSS 批量提取列表项。fields 的字符串是子选择器，{attr:"text"} 读取列表项自身。{css,attr,all:true} 可读多个子节点。fieldDiagnostics 按当前页统计未匹配项和空值。',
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
        fieldDiagnostics: {
          type: 'object',
          additionalProperties: optionalRecord({ unmatched: int(), empty: int() }),
        },
      },
      ['tabId', 'documentId', 'total', 'offset', 'items'],
    ),
    2,
    [
      '["tab-1",{"itemCss":"main h1","fields":{"heading":{"attr":"text"}}}]',
      '["tab-1",{"itemCss":"article","fields":{"title":"h2","url":{"css":"a","attr":"href"},"tags":{"css":".tag","attr":"text","all":true}},"limit":50}]',
    ],
  ),
  operation(
    'waitFor',
    `只读等待网页条件。默认 ${browserWaitDefaultMs} 毫秒，上限 ${browserWaitMaxMs} 毫秒。visible 允许首屏外已渲染的目标，inViewport 要求进入可见视口，selector 的 attached 只检查挂载。也接受 {condition,timeoutMs?} 和旧三项写法。`,
    '[tabId,{kind,...,timeoutMs?}]',
    false,
    { oneOf: [directWaitInputSchema, wrappedWaitInputSchema, legacyWaitInputSchema] },
    waitResult,
    undefined,
    [
      '["tab-1",{"kind":"url","url":"https://example.com/posts","match":"path","timeoutMs":10000}]',
      '["tab-1",{"kind":"selector","target":{"css":"main h1"},"state":"attached"}]',
      '["tab-1",{"kind":"url","url":"https://example.com/posts?sort=new#list","match":"exact"},{"timeoutMs":10000}]',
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
    '点击元素或可见视口内的 CSS 坐标。回执报告输入送达和观察到的变化。waitFor:{kind,...,timeoutMs?} 确认预期结果，readAfter 默认短暂等待页面稳定后取快照。',
    '[tabId,documentId,target,{button?,clickCount?,modifiers?,waitFor?,readAfter?}?]',
    true,
    [tabId, documentId, anyTarget, clickOptions],
    receipt,
    3,
    [
      '["tab-1",123,"el:example:5",{"readAfter":{"format":"tree"}}]',
      '["tab-1",123,{"text":"文稿"},{"waitFor":{"kind":"url","url":"https://innei.in/posts","match":"path","timeoutMs":10000},"readAfter":{"format":"tree"}}]',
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
    '自动滚入视口并发送鼠标悬停。readAfter 在同一轮观察短时出现的菜单和控件。延迟较长的菜单可用 waitFor:{kind,...,timeoutMs?} 等待目标可见。',
    '[tabId,documentId,target,{waitFor?,readAfter?}?]',
    true,
    [tabId, documentId, anyTarget, actionOptionsSchema],
    receipt,
    3,
    [
      '["tab-1",123,{"role":"button","name":"更多","exact":true},{"readAfter":{"format":"tree"}}]',
      '["tab-1",123,{"role":"button","name":"更多","exact":true},{"waitFor":{"kind":"selector","target":{"role":"link","name":"友链"},"state":"visible","timeoutMs":4000},"readAfter":{"format":"tree"}}]',
    ],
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
    'scrollIntoView',
    '将主文档或同源帧内的元素滚入视口，默认纵向居中。返回目标矩形、视口相交状态与主文档滚动偏移。可用于绕开固定栏遮挡。',
    '[tabId,documentId,target,{block?,inline?}?]',
    true,
    [tabId, documentId, selectorTarget, scrollIntoViewOptions],
    receipt,
    3,
    ['["tab-1",123,{"css":"main h2"},{"block":"center"}]'],
  ),
  operation(
    'closeOverlay',
    '关闭 overlays 中指定的网页弹层，尝试可用的关闭控件、Escape、遮罩或关联触发器，确认关闭并报告尝试结果。原生弹窗用 browser.dialog。',
    '[tabId,documentId,overlayId,{timeoutMs?,readAfter?}?]',
    true,
    [tabId, documentId, elementId, closeOverlayOptions],
    record(
      {
        tabId,
        documentId,
        overlayId: elementId,
        status: { enum: ['closed', 'already-closed', 'still-open'] },
        attempts: { type: 'array', items: { enum: overlayCloseMethods } },
        overlay: record(overlayState, ['role']),
        readAfter: readAfterResult,
        snapshot: snapshotSchema,
      },
      ['tabId', 'documentId', 'overlayId', 'status', 'attempts'],
    ),
    3,
    ['["tab-1",123,"el:example:5",{"readAfter":{"format":"tree"}}]'],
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
    `顺序执行最多 ${browserBatchMaxSteps} 步。用 {op:"waitFor",condition,timeoutMs?} 确认新文档或异步内容。等待匹配后或导航步骤完成后，可继续操作新文档。默认遇错停止。`,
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
        readAfter: readAfterResult,
        snapshot: snapshotSchema,
      },
      ['tabId', 'completedSteps', 'totalSteps', 'results'],
    ),
    2,
    [
      '["tab-1",[{"op":"click","target":{"text":"文稿"}},{"op":"waitFor","condition":{"kind":"url","url":"https://innei.in/posts","match":"path"},"timeoutMs":12000},{"op":"waitFor","condition":{"kind":"selector","target":{"css":"main article a"},"state":"visible"}}],{"readAfter":{"format":"tree"}}]',
      '["tab-1",[{"op":"hover","target":{"role":"button","name":"更多","exact":true}},{"op":"waitFor","condition":{"kind":"text","text":"友链","state":"visible"}},{"op":"click","target":{"text":"友链"}},{"op":"waitFor","condition":{"kind":"url","url":"https://innei.in/friends","match":"path"}}],{"readAfter":{"format":"tree"}}]',
      '["tab-1",[{"op":"input","target":{"css":"input[name=q]"},"text":"关键词"},{"op":"press","key":"Enter"},{"op":"waitFor","condition":{"kind":"selector","target":{"css":"main .result"},"state":"visible"}},{"op":"scroll","deltaY":600}],{"readAfter":{"format":"tree","scope":"viewport"}}]',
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
    'taskStatus',
    '查看本次执行的浏览任务状态、受控标签和临时标签。首次写入网页时自动创建任务，查询状态不会取得控制。',
    '[]',
    false,
    [],
    record({ status: { enum: ['idle', 'active', 'handoff', 'stopped'] }, tabIds, temporaryTabIds: tabIds }),
  ),
  operation(
    'finishTask',
    '结束本轮浏览任务。默认保留最后一个结果页，可用 keepTabIds 指定保留的临时页。只清理本任务其余临时页，保留用户页。结束后本轮不能重新控制。',
    '[{keepTabIds?:string[]}?]',
    true,
    [optionalRecord({ keepTabIds: tabIds })],
    record({ keptTabIds: tabIds, closedTabIds: tabIds }),
    0,
    ['[]', '[{"keepTabIds":["tab-1"]}]'],
  ),
  operation(
    'handOff',
    '登录、验证码、2FA 或网站权限确认需人工接管。展示原因和操作提示并等待用户明确交还，最长 15 分钟。交还后重新读取页面，停止或超时勿重试。',
    '[tabId,{reason,actionHint?}]',
    true,
    [tabId, record({ reason: string(500, 1), actionHint: string(500, 1) }, ['reason'])],
    record({ handedOff: bool, tabId, resumed: bool }),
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

export const browserWriteOperations = new Set([
  'browser.open',
  'browser.navigate',
  'browser.close',
  ...browserAgentOperations.filter(({ write }) => write).map(({ name }) => name),
])

export const browserTaskOperations = new Set(['browser.taskStatus', ...browserWriteOperations])

export const browserInteractionOperations = new Set(
  browserAgentOperations.filter(({ name }) => name !== 'browser.read').map(({ name }) => name),
)

export { pageQuery as browserPageQuerySchema }
