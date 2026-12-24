import { existsSync, constants } from 'node:fs'
import { lstat, mkdir, open, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import {
  app,
  BrowserWindow,
  WebContentsView,
  dialog,
  ipcMain,
  nativeImage,
  session,
  shell,
  systemPreferences,
  type DownloadItem,
  type FoundInPageResult,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type {
  BrowserAgentActivity,
  BrowserAgentGesture,
  BrowserAgentTargetVisual,
  BrowserAnnotation,
  BrowserAnnotationMode,
  BrowserCommand,
  BrowserDownload,
  BrowserEvent,
  BrowserOverlayAction,
  BrowserOverlayAnnotationItem,
  BrowserOverlayState,
  BrowserPermission,
  BrowserRect,
  BrowserSnapshot,
  BrowserSuggestion,
  BrowserTab,
  BrowserViewMode,
  BrowserWorkspace,
  BrowserWorkspaceMetadata,
} from '@pi-meme/contracts/browser'
import type { ThemeColors } from '@pi-meme/contracts/settings'
import { browserUrl, isLikelyUrlInput, isLocalBrowserUrl } from '@pi-meme/browser/shared/navigation'
import { validAnnotation } from '@pi-meme/browser/shared/annotations'
import {
  browserClientReadNames,
  clientReadList,
  clientReadPage,
  systemMetadataUrl,
} from '@pi-meme/contracts/system-client-reads'
import {
  browserAgentOperations,
  browserBatchMaxSteps,
  browserExtractAttributes,
  browserNavigateInputSchema,
  browserOpenInputSchema,
  browserOperationsWithWait,
  browserScreenshotInputSchema,
  browserScreenshotParameters,
  browserSnapshotLimits,
  browserWaitDefaultMs,
  browserWaitInputSchemaForArgs,
  browserWaitMaxMs,
  normalizeBrowserWaitOptions,
  normalizeBrowserWaitRequest,
  type BrowserActionEffect,
  type BrowserActionOptions,
  type BrowserActionReceipt,
  type BrowserAgentPointTarget,
  type BrowserAgentSelectorTarget,
  type BrowserAgentSnapshot,
  type BrowserAgentTabSummary,
  type BrowserAgentTarget,
  type BrowserBatchStep,
  type BrowserClickOptions,
  type BrowserCloseOverlayOptions,
  type BrowserCloseOverlayResult,
  type BrowserContentObservation,
  type BrowserDocumentProgress,
  type BrowserExtractAttribute,
  type BrowserExtractFieldSpec,
  type BrowserExtractInput,
  type BrowserNavigationOptions,
  type BrowserOverlayCloseMethod,
  type BrowserPreparedUploadFile,
  type BrowserReadAfterResult,
  type BrowserReadOptions,
  type BrowserScreenshotOptions,
  type BrowserScrollIntoViewOptions,
  type BrowserScrollInput,
  type BrowserSelectOption,
  type BrowserViewportOverride,
  type BrowserWaitCondition,
  type BrowserWaitObservation,
  type BrowserWaitOptions,
  type BrowserWaitResult,
} from '@pi-meme/contracts/browser-agent'
import {
  readInteger,
  readText,
  readRecord,
  SystemReadError,
  validateReadArguments,
  type ReadErrorCode,
  type SystemReadErrorDetails,
  type ViewportMeasurement,
} from '@pi-meme/contracts/system-read'
import { runBrowserAgentPage, type BrowserUiState } from './browser-agent-page'
import { BrowserCdpController, type CdpSend } from './browser-debugger'

const agentDefinitions = new Map(browserAgentOperations.map((operation) => [operation.name, operation]))
const readAfterQuietMs = 220
const readAfterSettleMs = 950
const clickNavigationObservationMs = 450
const routeNavigationObservationMs = 6000

function agentTabMetadata(tab: BrowserTab): Omit<BrowserTab, 'favicon'> {
  const { id, owner, title, documentId, zoom, loading, canGoBack, canGoForward, error, keepAlive } = tab
  return {
    id,
    owner,
    title: title.slice(0, 512),
    documentId,
    zoom,
    loading,
    canGoBack,
    canGoForward,
    error,
    ...(keepAlive ? { keepAlive: true } : {}),
    url: systemMetadataUrl(tab.url),
  }
}

function waitUrl(input: string, match: 'path' | 'exact' = 'path') {
  const url = URL.parse(input)
  if (!url || url.username || url.password) return undefined
  if (url.href === 'about:blank') return url.href
  if (!['http:', 'https:'].includes(url.protocol)) return undefined
  return match === 'exact' ? url.href : url.origin + url.pathname
}

type BrowserLayoutMetrics = {
  cssContentSize?: BrowserRect
  cssVisualViewport?: {
    pageX: number
    pageY: number
    offsetX: number
    offsetY: number
    clientWidth: number
    clientHeight: number
    scale: number
  }
}

function visualViewportFromMetrics({ cssVisualViewport: viewport }: BrowserLayoutMetrics): ViewportMeasurement {
  if (!viewport || viewport.clientWidth <= 0 || viewport.clientHeight <= 0)
    throw new SystemReadError('not-loaded', '网页尚未完成布局，请等待页面加载', { phase: 'viewport-measurement' })
  return {
    x: viewport.offsetX,
    y: viewport.offsetY,
    width: viewport.clientWidth,
    height: viewport.clientHeight,
    scrollX: viewport.pageX - viewport.offsetX,
    scrollY: viewport.pageY - viewport.offsetY,
    scale: viewport.scale,
  }
}

async function readVisualViewport(send: CdpSend): Promise<ViewportMeasurement> {
  return visualViewportFromMetrics(await send('Page.getLayoutMetrics'))
}

function visibleRect({ x, y, width, height }: ViewportMeasurement): BrowserRect {
  return { x, y, width, height }
}

type BrowserViewportTransform = Pick<ViewportMeasurement, 'x' | 'y' | 'scale'>

function layoutRectInView(rect: BrowserRect, zoom: number, viewport?: BrowserViewportTransform): BrowserRect {
  const scale = zoom * (viewport?.scale ?? 1)
  return {
    x: (rect.x - (viewport?.x ?? 0)) * scale,
    y: (rect.y - (viewport?.y ?? 0)) * scale,
    width: rect.width * scale,
    height: rect.height * scale,
  }
}

function viewportTransform(value?: BrowserViewportTransform) {
  return value &&
    Number.isFinite(value.x) &&
    Number.isFinite(value.y) &&
    Number.isFinite(value.scale) &&
    value.scale > 0
    ? value
    : undefined
}

function samePixelGeometry(before: BrowserRect, after: BrowserRect) {
  const keys = ['x', 'y', 'width', 'height'] as const
  return keys.every((key) => Math.abs(before[key] - after[key]) <= 0.25)
}

function screenshotCrop(viewport: BrowserRect, target?: BrowserRect): BrowserRect {
  const left = target ? Math.max(0, target.x - viewport.x) : 0
  const top = target ? Math.max(0, target.y - viewport.y) : 0
  const right = target ? Math.min(viewport.width, target.x + target.width - viewport.x) : viewport.width
  const bottom = target ? Math.min(viewport.height, target.y + target.height - viewport.y) : viewport.height
  if (right <= left || bottom <= top)
    throw new SystemReadError('not-loaded', '目标不在可见视口内，请先滚动到目标', {
      phase: 'viewport-measurement',
      reason: 'target-outside-viewport',
      recovery: '滚动至目标后重新读取或截图',
    })
  const x = Math.floor(left)
  const y = Math.floor(top)
  return {
    x,
    y,
    width: Math.max(1, Math.min(Math.round(viewport.width), Math.ceil(right)) - x),
    height: Math.max(1, Math.min(Math.round(viewport.height), Math.ceil(bottom)) - y),
  }
}

function documentScreenshotRect(
  viewport: ViewportMeasurement,
  content?: BrowserRect,
  target?: BrowserRect,
): BrowserRect {
  const bounds = target ? { ...target, x: target.x + viewport.scrollX, y: target.y + viewport.scrollY } : content
  if (
    !bounds ||
    Object.values(bounds).some((value) => !Number.isFinite(value)) ||
    bounds.width <= 0 ||
    bounds.height <= 0
  )
    throw new SystemReadError('not-loaded', '网页截图范围为空，请等待目标完成布局', { phase: 'screenshot' })
  const x = Math.floor(bounds.x)
  const y = Math.floor(bounds.y)
  const width = Math.ceil(bounds.x + bounds.width) - x
  const height = Math.ceil(bounds.y + bounds.height) - y
  if (width > 32_768 || height > 32_768 || width * height > 24_000_000)
    throw new SystemReadError('invalid-input', '截图超过 32768 像素边长或 2400 万像素面积限制', {
      phase: 'screenshot',
      reason: 'image-too-large',
      recovery: '缩小截图范围，或按视口分段截图',
    })
  return { x, y, width, height }
}

async function captureDocumentTile(send: CdpSend, tile: BrowserRect, zoom: number, dpr: number): Promise<Buffer> {
  const { data } = await send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: true,
    // CDP's clip coordinates are in DIPs before device scaling.
    clip: {
      x: tile.x * zoom,
      y: tile.y * zoom,
      width: tile.width * zoom,
      height: tile.height * zoom,
      scale: 1 / dpr,
    },
  }).catch((cause: unknown) => {
    if (cause instanceof SystemReadError) throw cause
    const detail = cause instanceof Error ? `（${cause.message.slice(0, 230)}）` : ''
    throw new SystemReadError('not-loaded', `Chromium 未能截取网页画面${detail}`, {
      phase: 'screenshot',
      reason: 'capture-failed',
      retry: 'safe',
    })
  })
  if (typeof data !== 'string' || !data.startsWith('iVBORw0KGgo'))
    throw new SystemReadError('not-loaded', '网页截图为空', { phase: 'screenshot' })
  const png = Buffer.from(data, 'base64')
  if (png.length < 24) throw new SystemReadError('not-loaded', '网页截图为空', { phase: 'screenshot' })
  const width = png.readUInt32BE(16)
  const height = png.readUInt32BE(20)
  if (width === tile.width && height === tile.height) return png
  if (Math.abs(width - tile.width) > 1 || Math.abs(height - tile.height) > 1)
    throw new SystemReadError('not-loaded', `截图画面尺寸为 ${width}×${height}，预期 ${tile.width}×${tile.height}`, {
      phase: 'screenshot',
      reason: 'capture-size-mismatch',
      recovery: '缩小截图范围，或按视口分段截图',
    })
  return nativeImage.createFromBuffer(png).resize({ width: tile.width, height: tile.height }).toPNG()
}

async function captureDocumentRegion(
  send: CdpSend,
  region: BrowserRect,
  zoom: number,
  dpr: number,
  assertCurrent: () => void,
): Promise<Buffer> {
  // Large clips can exceed Chromium's per-surface limits even at 1:1 CSS pixels.
  const tileSide = 4096
  if (region.width <= tileSide && region.height <= tileSide) {
    assertCurrent()
    return captureDocumentTile(send, region, zoom, dpr)
  }
  const bytesPerPixel = 4
  const rowBytes = region.width * bytesPerPixel
  const bitmap = Buffer.alloc(rowBytes * region.height)
  for (let y = 0; y < region.height; y += tileSide) {
    for (let x = 0; x < region.width; x += tileSide) {
      assertCurrent()
      const width = Math.min(tileSide, region.width - x)
      const height = Math.min(tileSide, region.height - y)
      const tile = { x: region.x + x, y: region.y + y, width, height }
      const png = await captureDocumentTile(send, tile, zoom, dpr)
      const pixels = nativeImage.createFromBuffer(png).toBitmap({ scaleFactor: 1 })
      const stride = width * bytesPerPixel
      if (pixels.length !== stride * height)
        throw new SystemReadError('not-loaded', '截图区域像素数据不完整', {
          phase: 'screenshot',
          reason: 'capture-size-mismatch',
        })
      for (let row = 0; row < height; row++) {
        pixels.copy(bitmap, (y + row) * rowBytes + x * bytesPerPixel, row * stride, (row + 1) * stride)
      }
    }
  }
  return nativeImage.createFromBitmap(bitmap, { width: region.width, height: region.height, scaleFactor: 1 }).toPNG()
}

function cropScreenshot(
  image: Electron.NativeImage,
  crop: BrowserRect,
  device: { width: number; height: number },
  cssToDip: number,
) {
  const size = image.getSize()
  // Screencast metadata describes the whole surface, including classic scrollbar gutters.
  const scale = Math.min(size.width / device.width, size.height / device.height) * cssToDip
  const x = Math.min(Math.round(crop.x * scale), size.width - 1)
  const y = Math.min(Math.round(crop.y * scale), size.height - 1)
  const right = Math.min(size.width, Math.round((crop.x + crop.width) * scale))
  const bottom = Math.min(size.height, Math.round((crop.y + crop.height) * scale))
  const width = Math.max(1, right - x)
  const height = Math.max(1, bottom - y)
  const region =
    x === 0 && y === 0 && width === size.width && height === size.height ? image : image.crop({ x, y, width, height })
  return width === crop.width && height === crop.height
    ? region
    : region.resize({ width: crop.width, height: crop.height, quality: 'good' })
}

function navigationKey(raw: string) {
  const url = URL.parse(raw)
  if (!url) return raw
  if (url.protocol === 'http:' || url.protocol === 'https:') {
    return `${url.origin}${url.pathname}${url.search}`
  }
  return raw
}

type Rpc = <T>(method: string, args?: unknown[]) => Promise<T>
type ActiveAgentOp = {
  id: string
  operation: string
  controller: AbortController
  isWrite: boolean
  visual: boolean
}
type Tab = {
  state: BrowserTab
  view: WebContentsView
  bounds?: BrowserRect
  enabled: boolean
  mode: BrowserAnnotationMode
  viewMode: BrowserViewMode
  original: boolean
  theme: 'dark' | 'light'
  colors?: ThemeColors
  annotations: BrowserAnnotation[]
  editorVisible: boolean
  editor?: BrowserAnnotation
  editorPosition?: BrowserRect
  editorViewport?: BrowserViewportTransform
  editorOriginal?: BrowserAnnotation
  editorScreenshotInitial?: BrowserSnapshot['settings']['screenshots']
  editorError?: string
  editorHeight?: number
  expanded: boolean
  hidden: boolean
  toolbarOffset: { x: number; y: number }
  toolbarWidth?: number
  toolbarHeight?: number
  toolbarMenuOpen: boolean
  screenshot: BrowserSnapshot['settings']['screenshots']
  find?: { requestId: number; text: string }
  cdp: BrowserCdpController
  domReady: boolean
  navigation: { phase: BrowserDocumentProgress['phase']; committed: boolean; startedAt: number; finishedAt?: number }
  inPageNavigatedAt: number
  agentOps: Map<string, ActiveAgentOp>
  agentActivity?: BrowserAgentActivity
  agentSeq: number
  agentGraceTimer?: ReturnType<typeof setTimeout>
  agentTaskTitle?: string
  agentOwnerRunning: boolean
  agentHandoff?: { reason: string; actionHint?: string }
  agentHandoffWidth?: number
  agentHandoffHeight?: number
  reducedMotion: boolean
  cdpInputDepth: number
  lastViewport: { width: number; height: number }
  agentKeepAliveUntil: number
  agentKeepAliveTimer?: ReturnType<typeof setTimeout>
  uploadTempDirs: string[]
  popupCollector?: Array<{ tabId: string; url: string }>
}
type Overlay = { view: WebContentsView; kind: 'editor' | 'toolbar' | 'agent' | 'handoff'; tab: Tab; ready?: boolean }

type BrowserReadAfter = { readAfter?: BrowserReadAfterResult; snapshot?: BrowserAgentSnapshot }
type BrowserBatchResult = {
  index: number
  op: string
  ok: boolean
  result?: unknown
  error?: string
  errorCode?: ReadErrorCode
  errorDetails?: SystemReadErrorDetails
}
type BrowserUiProbe = { subject?: BrowserAgentTarget; hoverPoint?: BrowserAgentPointTarget; observeEnter?: boolean }

function documentProgress(tab: Tab): BrowserDocumentProgress {
  const { phase, startedAt, finishedAt } = tab.navigation
  return { phase, elapsedMs: Math.max(0, (finishedAt ?? Date.now()) - startedAt) }
}

function readLoadingError(tab: Tab) {
  const progress = documentProgress(tab)
  return new SystemReadError('not-loaded', '主文档尚未就绪，当前页面内容尚不可用', {
    ...progress,
    reason: 'document-loading',
    recovery:
      progress.phase === 'stopped'
        ? '导航已停止，可调用 browser.reload 重新加载'
        : '可用 browser.waitFor 等待 domcontentloaded 或目标文字，再读取当前文档',
  })
}

function overlayChanged(before: BrowserUiState, after: BrowserUiState) {
  return (
    before.overlays.length !== after.overlays.length ||
    before.overlays.some((overlay, index) => {
      const observed = after.overlays[index]
      return overlay.id !== observed.id || overlay.blocksPage !== observed.blocksPage
    })
  )
}

function uiEffect(before: BrowserUiState, after: BrowserUiState): BrowserActionEffect | undefined {
  const revealedControls = after.hoverControls?.filter((id) => !before.hoverControls?.includes(id))
  const hiddenControls = before.hoverControls?.filter((id) => !after.hoverControls?.includes(id))
  const effect: BrowserActionEffect = {
    ...(overlayChanged(before, after) ? { overlaysChanged: true } : {}),
    ...(before.overlayCount !== after.overlayCount
      ? { overlaysBefore: before.overlayCount, overlaysAfter: after.overlayCount }
      : {}),
    ...(before.expandedCount !== after.expandedCount
      ? { expandedBefore: before.expandedCount, expandedAfter: after.expandedCount }
      : {}),
    ...(before.focus?.elementId !== after.focus?.elementId ||
    before.activeTag !== after.activeTag ||
    before.activeId !== after.activeId
      ? { focusChanged: true }
      : {}),
    ...(before.activeValue !== after.activeValue ? { valueChanged: true } : {}),
    ...(before.activeDescendant !== after.activeDescendant ? { activeDescendantChanged: true } : {}),
    ...(before.subjectState !== undefined &&
    after.subjectState !== undefined &&
    before.subjectState !== after.subjectState
      ? { targetChanged: true }
      : {}),
    ...(revealedControls?.length ? { revealedControls } : {}),
    ...(hiddenControls?.length ? { hiddenControls } : {}),
  }
  return Object.keys(effect).length ? effect : undefined
}

function hasHoverReveal(before: BrowserUiState, after: BrowserUiState) {
  return (
    after.hoverOverlayControls?.some((id) => !before.hoverOverlayControls?.includes(id)) ||
    after.overlays.some(
      (overlay) => overlay.role === 'tooltip' && !before.overlays.some((item) => item.id === overlay.id),
    )
  )
}

export function registerBrowserRuntime(options: {
  getWindow: () => BrowserWindow | null
  origin: () => string
  rpc: Rpc
}) {
  const tabs = new Map<string, Tab>()
  const visitedWorkspaces = new Set<string>()
  const overlays = new Set<Overlay>()
  const persistentOverlays = new Map<'agent' | 'handoff', Overlay>()
  const ownerAgentMeta = new Map<string, { taskTitle?: string; running: boolean; reducedMotion?: boolean }>()
  let agentHideTimer: ReturnType<typeof setTimeout> | undefined
  const activeDownloads = new Map<string, DownloadItem>()
  const guestSession = session.fromPartition('persist:pi-meme-browser-v1')
  let lastPanelViewport = { width: 1024, height: 768 }
  let snapshot: BrowserSnapshot | undefined
  let attachedWindow: BrowserWindow | undefined
  let visible: Tab | undefined
  let lastFocusedSurface: 'window' | 'overlay' | string = 'window'
  let permissionPending = false
  let overlayBusy = false
  let submitBusy = false
  const refresh = async () => {
    snapshot = await options.rpc<BrowserSnapshot>('browser:snapshot')
    return snapshot
  }
  const emit = (event: BrowserEvent) => {
    const window = options.getWindow()
    if (window && !window.isDestroyed()) window.webContents.send('browser:event', event)
  }
  const changed = () => emit({ type: 'changed' })
  const liveWeb = (view: WebContentsView): WebContents | undefined => {
    try {
      const web = view.webContents as WebContents | undefined
      return web && !web.isDestroyed() ? web : undefined
    } catch {
      return undefined
    }
  }
  const tabFor = (sender: WebContents) => [...tabs.values()].find((tab) => liveWeb(tab.view) === sender)
  const overlayFor = (sender: WebContents) =>
    [...overlays, ...persistentOverlays.values()].find((item) => liveWeb(item.view) === sender)
  const detachTabView = (tab: Tab) => {
    // Electron can give an attached view native focus during navigation even when it is hidden.
    tab.view.setVisible(false)
    if (attachedWindow && !attachedWindow.isDestroyed()) attachedWindow.contentView.removeChildView(tab.view)
  }
  const isKeepAliveEffective = (tab: Tab) => Boolean(tab.state.keepAlive || tab.agentKeepAliveUntil > Date.now())
  const syncTabHosting = (tab: Tab) => {
    const web = liveWeb(tab.view)
    if (!web) return
    const keepAlive = isKeepAliveEffective(tab)
    if (visible === tab) {
      web.setBackgroundThrottling(!keepAlive)
      return
    }
    if (
      keepAlive &&
      !tab.state.error &&
      tab.state.url !== 'about:blank' &&
      attachedWindow &&
      !attachedWindow.isDestroyed()
    ) {
      web.setBackgroundThrottling(false)
      const { width, height } = tab.lastViewport
      const bounds = tab.view.getBounds()
      if (bounds.x !== -20_000 || bounds.y !== -20_000 || bounds.width !== width || bounds.height !== height)
        tab.view.setBounds({ x: -20_000, y: -20_000, width, height })
      if (!attachedWindow.contentView.children.includes(tab.view)) attachedWindow.contentView.addChildView(tab.view)
      if (!tab.view.getVisible()) tab.view.setVisible(true)
      return
    }
    web.setBackgroundThrottling(true)
    detachTabView(tab)
  }
  const clearAgentKeepAlive = (tab: Tab) => {
    tab.agentKeepAliveUntil = 0
    if (tab.agentKeepAliveTimer) {
      clearTimeout(tab.agentKeepAliveTimer)
      tab.agentKeepAliveTimer = undefined
    }
  }
  const touchAgentKeepAlive = (tab: Tab, durationMs = 30_000) => {
    tab.agentKeepAliveUntil = Math.max(tab.agentKeepAliveUntil, Date.now() + durationMs)
    if (tab.agentKeepAliveTimer) clearTimeout(tab.agentKeepAliveTimer)
    const delay = Math.max(100, tab.agentKeepAliveUntil - Date.now() + 50)
    tab.agentKeepAliveTimer = setTimeout(() => {
      tab.agentKeepAliveTimer = undefined
      syncTabHosting(tab)
    }, delay)
    syncTabHosting(tab)
  }
  const advanceBackgroundRendering = async (tab: Tab, deadline: number) => {
    if (visible !== tab || !attachedWindow?.isVisible()) await tab.cdp.advanceRendering(deadline)
  }
  const publish = (tab: Tab) => emit({ type: 'tab', tab: { ...tab.state } })
  const preview = (tab: Tab) =>
    tab.state.error || tab.state.url === 'about:blank'
      ? Promise.resolve(null)
      : tab.view.webContents
          .capturePage()
          .then((image) => image.resize({ width: Math.min(1200, image.getSize().width) }).toDataURL())
          .catch(() => null)
  const closeOverlays = (kind?: 'editor' | 'toolbar') => {
    for (const item of overlays)
      if (!kind || item.kind === kind) {
        overlays.delete(item)
        if (item.kind === 'toolbar') item.tab.toolbarMenuOpen = false
        if (attachedWindow && !attachedWindow.isDestroyed()) attachedWindow.contentView.removeChildView(item.view)
        liveWeb(item.view)?.close()
      }
  }
  const destroyPersistentOverlays = () => {
    if (agentHideTimer) {
      clearTimeout(agentHideTimer)
      agentHideTimer = undefined
    }
    for (const item of persistentOverlays.values()) {
      if (attachedWindow && !attachedWindow.isDestroyed()) attachedWindow.contentView.removeChildView(item.view)
      liveWeb(item.view)?.close()
    }
    persistentOverlays.clear()
  }
  const hidePersistentOverlays = (kind?: 'agent' | 'handoff') => {
    if (!kind || kind === 'agent') {
      if (agentHideTimer) {
        clearTimeout(agentHideTimer)
        agentHideTimer = undefined
      }
    }
    for (const [key, item] of persistentOverlays) {
      if (kind && key !== kind) continue
      if (item.view.getVisible()) item.view.setVisible(false)
    }
  }
  const raiseOverlays = (tab: Tab) => {
    const parent = attachedWindow?.contentView
    if (!parent || !attachedWindow || attachedWindow.isDestroyed()) return
    for (const item of overlays) {
      if (item.tab === tab && item.view.getVisible()) parent.addChildView(item.view)
    }
    for (const kind of ['agent', 'handoff'] as const) {
      const item = persistentOverlays.get(kind)
      if (item && item.tab === tab && item.view.getVisible()) parent.addChildView(item.view)
    }
  }
  const withCdpInput = async <T>(tab: Tab, run: () => Promise<T>): Promise<T> => {
    tab.cdpInputDepth++
    try {
      return await run()
    } finally {
      tab.cdpInputDepth = Math.max(0, tab.cdpInputDepth - 1)
    }
  }
  const hasVisualAgentOp = (tab: Tab) => {
    for (const op of tab.agentOps.values()) if (op.visual) return true
    return false
  }
  const emitAgentActivity = (tab: Tab) => {
    const activity = tab.agentActivity
    emit({
      type: 'agent-activity',
      owner: tab.state.owner,
      tabId: tab.state.id,
      ...(activity ?? { active: false }),
    })
  }
  const picker = (tab: Tab, value: object) => {
    liveWeb(tab.view)?.send('browser:picker', value)
  }
  const visibleMarkers = (tab: Tab) =>
    tab.annotations.flatMap((annotation, index) =>
      annotation.tabId === tab.state.id && annotation.documentId === tab.state.documentId
        ? [{ ...annotation, markerNumber: index + 1 }]
        : [],
    )
  const overlayItems = (tab: Tab): BrowserOverlayAnnotationItem[] =>
    tab.annotations.map((annotation, index) => ({
      id: annotation.id,
      markerNumber: index + 1,
      tabId: annotation.tabId,
      documentId: annotation.documentId,
      url: annotation.url,
      title: annotation.title,
      kind: annotation.kind,
      tag: annotation.tag,
      comment: annotation.comment,
      rect: annotation.rect,
      isCurrentPage: annotation.tabId === tab.state.id && annotation.documentId === tab.state.documentId,
      hasImage: Boolean(annotation.image),
    }))
  const editorMarkerNumber = (tab: Tab) => {
    if (!tab.editor) return undefined
    if (tab.editorOriginal) {
      const index = tab.annotations.findIndex((item) => item.id === tab.editorOriginal?.id)
      return index >= 0 ? index + 1 : tab.annotations.length + 1
    }
    return tab.annotations.length + 1
  }
  const hasUnsavedEditorChanges = (tab: Tab) => {
    if (!tab.editorVisible || !tab.editor) return false
    if (!tab.editorOriginal) return tab.editor.comment.trim().length > 0
    return (
      tab.editor.comment !== tab.editorOriginal.comment ||
      (tab.editorScreenshotInitial !== undefined && tab.screenshot !== tab.editorScreenshotInitial)
    )
  }
  const overlayState = (item: Overlay): BrowserOverlayState => ({
    kind: item.kind,
    tabId: item.tab.state.id,
    owner: item.tab.state.owner,
    annotation: item.tab.editor ? { ...item.tab.editor, image: undefined } : undefined,
    markerNumber: editorMarkerNumber(item.tab),
    items: overlayItems(item.tab),
    mode: item.tab.mode,
    viewMode: item.tab.viewMode,
    screenshot: item.tab.screenshot,
    count: item.tab.annotations.length,
    enabled: item.tab.enabled,
    hidden: item.tab.hidden,
    original: item.tab.original,
    editing: !!item.tab.editorOriginal,
    expanded: item.tab.expanded,
    toolbarOffset: item.tab.toolbarOffset,
    viewportWidth: item.tab.bounds?.width,
    viewportHeight: item.tab.bounds?.height,
    theme: item.tab.theme,
    colors: item.tab.colors,
    reducedMotion: item.tab.reducedMotion,
    agent: item.kind === 'agent' ? item.tab.agentActivity : undefined,
    handoff: item.kind === 'handoff' ? item.tab.agentHandoff : undefined,
    error: item.kind === 'editor' ? item.tab.editorError : undefined,
  })
  const positionPersistentOverlay = (item: Overlay, tab: Tab) => {
    const bounds = tab.bounds
    if (!bounds) return
    if (item.kind === 'agent') {
      item.view.setBounds({
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
      })
    } else if (item.kind === 'handoff') {
      const maxWidth = Math.max(220, bounds.width - 16)
      const width = Math.min(Math.max(260, tab.agentHandoffWidth ?? 420), maxWidth)
      const height = Math.min(Math.max(48, tab.agentHandoffHeight ?? 68), Math.max(48, bounds.height - 16))
      const x = bounds.x + Math.round((bounds.width - width) / 2)
      const y = bounds.y + Math.max(8, bounds.height - height - 14)
      item.view.setBounds({ x, y, width: Math.round(width), height: Math.round(height) })
    }
    const web = liveWeb(item.view)
    if (web) web.send('browser:overlay-update', overlayState(item))
  }
  const ensurePersistentOverlay = (tab: Tab, kind: 'agent' | 'handoff') => {
    const window = options.getWindow()
    if (!window || window.isDestroyed()) return undefined
    let item = persistentOverlays.get(kind)
    if (item && !liveWeb(item.view)) {
      persistentOverlays.delete(kind)
      item = undefined
    }
    if (item) {
      item.tab = tab
      if (!window.contentView.children.includes(item.view)) window.contentView.addChildView(item.view)
      positionPersistentOverlay(item, tab)
      return item
    }
    const view = new WebContentsView({
      webPreferences: {
        partition: 'pi-meme-browser-chrome',
        preload: path.join(__dirname, 'browser-overlay.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    view.setBackgroundColor('#00000000')
    view.setVisible(false)
    item = { view, kind, tab, ready: false }
    persistentOverlays.set(kind, item)
    window.contentView.addChildView(view)
    view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    view.webContents.on('will-navigate', (event) => event.preventDefault())
    view.webContents.on('focus', () => {
      lastFocusedSurface = 'overlay'
    })
    positionPersistentOverlay(item, tab)
    void view.webContents.loadURL(`${options.origin()}/?browser-overlay=${kind}`).catch(() => {
      if (persistentOverlays.get(kind) === item) persistentOverlays.delete(kind)
    })
    return item
  }
  const syncPersistentOverlays = (tab: Tab, opts?: { instantHide?: boolean }) => {
    if (visible !== tab || !tab.bounds || tab.state.error || tab.state.url === 'about:blank') {
      hidePersistentOverlays()
      return
    }
    if (tab.agentHandoff) {
      hidePersistentOverlays('agent')
      const handoffOverlay = ensurePersistentOverlay(tab, 'handoff')
      if (handoffOverlay?.ready) {
        handoffOverlay.view.setVisible(true)
        raiseOverlays(tab)
      }
      return
    }
    hidePersistentOverlays('handoff')
    if (tab.agentActivity?.active) {
      if (agentHideTimer) {
        clearTimeout(agentHideTimer)
        agentHideTimer = undefined
      }
      const agentOverlay = ensurePersistentOverlay(tab, 'agent')
      if (agentOverlay?.ready) {
        agentOverlay.view.setVisible(true)
        raiseOverlays(tab)
      }
      return
    }
    const agentOverlay = persistentOverlays.get('agent')
    if (!agentOverlay) return
    if (opts?.instantHide || tab.reducedMotion) {
      hidePersistentOverlays('agent')
      return
    }
    if (agentOverlay.view.getVisible()) {
      agentOverlay.tab = tab
      const web = liveWeb(agentOverlay.view)
      if (web) web.send('browser:overlay-update', { ...overlayState(agentOverlay), agent: { active: false } })
      if (agentHideTimer) clearTimeout(agentHideTimer)
      agentHideTimer = setTimeout(() => {
        agentHideTimer = undefined
        if (visible?.agentActivity?.active) return
        agentOverlay.view.setVisible(false)
      }, 200)
    }
  }
  const clearAgentOverlay = (tab: Tab, instant = false) => {
    if (tab.agentGraceTimer) {
      clearTimeout(tab.agentGraceTimer)
      tab.agentGraceTimer = undefined
    }
    tab.agentActivity = undefined
    emitAgentActivity(tab)
    if (visible === tab) syncPersistentOverlays(tab, { instantHide: instant })
  }
  const abortAllAgentOps = (tab: Tab, instant = true) => {
    if (tab.agentGraceTimer) {
      clearTimeout(tab.agentGraceTimer)
      tab.agentGraceTimer = undefined
    }
    const ops = [...tab.agentOps.values()]
    tab.agentOps.clear()
    for (const op of ops) op.controller.abort()
    clearAgentOverlay(tab, instant)
  }
  const isVisualAgentOperation = (operation: string) =>
    new Set([
      'open',
      'navigate',
      'back',
      'forward',
      'reload',
      'read',
      'query',
      'extract',
      'waitFor',
      'find',
      'screenshot',
      'click',
      'dblclick',
      'hover',
      'drag',
      'input',
      'paste',
      'press',
      'select',
      'scroll',
      'scrollIntoView',
      'closeOverlay',
      'dialog',
      'upload',
      'batch',
      'setViewport',
      'selectText',
      'evaluate',
      'fetch',
    ]).has(operation)

  const operationLabel = (operation: string) =>
    (
      ({
        open: '正在打开网页',
        navigate: '正在打开网址',
        back: '正在后退网页',
        forward: '正在前进网页',
        reload: '正在刷新网页',
        read: '正在浏览网页',
        query: '正在查找网页元素',
        extract: '正在提取网页内容',
        waitFor: '正在等待页面就绪',
        screenshot: '正在截取网页画面',
        activate: '正在切换网页标签',
        keepAlive: '正在更新后台常驻状态',
        click: '正在点击网页元素',
        dblclick: '正在双击网页元素',
        hover: '正在悬停网页元素',
        drag: '正在拖拽网页元素',
        input: '正在输入网页内容',
        paste: '正在粘贴网页内容',
        press: '正在发送网页按键',
        select: '正在选择下拉选项',
        scroll: '正在滚动网页',
        scrollIntoView: '正在滚动到网页元素',
        closeOverlay: '正在关闭网页弹层',
        setViewport: '正在调整网页视口',
        find: '正在查找网页文字',
        selectText: '正在选择网页文字',
        dialog: '正在处理网页弹窗',
        upload: '正在上传工作区文件',
        batch: '正在批量执行网页操作',
        evaluate: '正在执行页面脚本',
        fetch: '正在发起页内请求',
        handOff: '等待人工接管网页',
      }) as Record<string, string>
    )[operation] ?? `正在执行 ${operation}`

  const pushAgentTarget = (
    tab: Tab,
    operation: string,
    rawTarget?: { x: number; y: number; rect?: BrowserRect; from?: { x: number; y: number } },
    gesture?: BrowserAgentGesture,
    viewport?: BrowserViewportTransform,
  ) => {
    if (!tab.agentActivity?.active) return
    const web = liveWeb(tab.view)
    const zoom = web && !web.isDestroyed() ? web.getZoomFactor() : 1
    let target: BrowserAgentTargetVisual | undefined
    if (rawTarget) {
      const pt = layoutRectInView({ x: rawTarget.x, y: rawTarget.y, width: 0, height: 0 }, zoom, viewport)
      const from = rawTarget.from
        ? layoutRectInView({ x: rawTarget.from.x, y: rawTarget.from.y, width: 0, height: 0 }, zoom, viewport)
        : undefined
      const rect = rawTarget.rect ? layoutRectInView(rawTarget.rect, zoom, viewport) : undefined
      target = {
        x: Math.round(pt.x),
        y: Math.round(pt.y),
        ...(rect
          ? {
              rect: {
                x: Math.round(rect.x),
                y: Math.round(rect.y),
                width: Math.max(0, Math.round(rect.width)),
                height: Math.max(0, Math.round(rect.height)),
              },
            }
          : {}),
        ...(from ? { from: { x: Math.round(from.x), y: Math.round(from.y) } } : {}),
      }
    }
    tab.agentActivity = {
      ...tab.agentActivity,
      active: true,
      phase: 'active',
      operation,
      label: operationLabel(operation),
      ...(target ? { target } : {}),
      gesture,
      seq: ++tab.agentSeq,
      taskTitle: tab.agentTaskTitle,
    }
    emitAgentActivity(tab)
    if (visible === tab) syncPersistentOverlays(tab)
  }
  const positionOverlays = (tab: Tab) => {
    const bounds = tab.bounds
    if (!bounds) return
    for (const item of overlays)
      if (item.tab === tab) {
        if (item.kind === 'toolbar') {
          const maxWidth = Math.max(180, bounds.width - 12)
          const width = Math.min(Math.max(220, tab.toolbarWidth ?? 580), maxWidth)
          const fallbackHeight = tab.toolbarMenuOpen ? 280 : 48
          const height = Math.min(Math.max(44, tab.toolbarHeight ?? fallbackHeight), Math.max(44, bounds.height - 16))
          const originX = Math.round((bounds.width - width) / 2)
          const x = Math.max(6, Math.min(bounds.width - width - 6, originX + tab.toolbarOffset.x))
          const bottomAnchor = bounds.height - 10 + tab.toolbarOffset.y
          const y = Math.max(8, Math.min(bounds.height - height - 8, bottomAnchor - height))
          item.view.setBounds({
            x: bounds.x + Math.round(x),
            y: bounds.y + Math.round(y),
            width: Math.round(width),
            height: Math.round(height),
          })
        } else {
          const sourceBox = tab.editorPosition ?? tab.editor?.rect
          const zoom = tab.view.webContents.getZoomFactor()
          const box = sourceBox ? layoutRectInView(sourceBox, zoom, tab.editorViewport) : undefined
          if (!box) continue
          const width = Math.min(tab.expanded ? 372 : 356, Math.max(240, bounds.width - 16))
          const height = Math.min(Math.max(112, tab.editorHeight ?? 148), Math.max(112, bounds.height - 76))
          const below = box.y + box.height + 10
          const above = box.y - height - 10
          const y =
            below + height <= bounds.height - 64
              ? below
              : above >= 8
                ? above
                : Math.max(8, Math.min(bounds.height - height - 64, below))
          item.view.setBounds({
            x: bounds.x + Math.round(Math.max(8, Math.min(box.x, bounds.width - width - 8))),
            y: bounds.y + Math.round(Math.max(8, Math.min(y, bounds.height - height - 8))),
            width: Math.round(width),
            height: Math.round(height),
          })
        }
        item.view.webContents.send('browser:overlay-update', overlayState(item))
      }
    for (const item of persistentOverlays.values()) {
      if (item.tab === tab) positionPersistentOverlay(item, tab)
    }
  }
  const showOverlay = async (tab: Tab, kind: 'editor' | 'toolbar') => {
    const window = options.getWindow()
    if (
      !window ||
      visible !== tab ||
      !tab.view.getVisible() ||
      !tab.bounds ||
      !tab.enabled ||
      (kind === 'editor' && !tab.editorVisible)
    )
      return
    const found = [...overlays].find((item) => item.kind === kind && item.tab === tab)
    if (found) {
      positionOverlays(tab)
      if (kind === 'editor') found.view.webContents.focus()
      return
    }
    closeOverlays(kind)
    const view = new WebContentsView({
      webPreferences: {
        partition: 'pi-meme-browser-chrome',
        preload: path.join(__dirname, 'browser-overlay.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    view.setBackgroundColor('#00000000')
    view.setVisible(false)
    const item: Overlay = { view, kind, tab }
    overlays.add(item)
    window.contentView.addChildView(view)
    view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    view.webContents.on('will-navigate', (event) => event.preventDefault())
    view.webContents.on('focus', () => {
      lastFocusedSurface = 'overlay'
    })
    positionOverlays(tab)
    try {
      await view.webContents.loadURL(`${options.origin()}/?browser-overlay=${kind}`)
    } catch (cause) {
      // 加载中的浮层被主动关闭时，Electron 也会以 ERR_FAILED 拒绝 loadURL。
      if (!overlays.has(item)) return
      closeOverlays(kind)
      throw cause
    }
  }
  const capture = async (tab: Tab, mode: Tab['screenshot'], annotation: BrowserAnnotation) => {
    if (mode === 'none') return { ...annotation, image: undefined }
    const web = tab.view.webContents
    const documentId = tab.state.documentId
    picker(tab, { original: true })
    try {
      await new Promise<void>((resolve) => setTimeout(resolve, 35))
      const bounds = tab.bounds
      if (!bounds) throw new Error('网页当前不可见，无法截图')
      const zoom = web.getZoomFactor()
      const box =
        mode === 'viewport'
          ? { x: 0, y: 0, width: bounds.width, height: bounds.height }
          : layoutRectInView(annotation.rect, zoom, tab.editorViewport)
      const x = Math.max(0, Math.floor(box.x))
      const y = Math.max(0, Math.floor(box.y))
      const width = Math.min(Math.ceil(box.width + Math.min(0, box.x)), bounds.width - x)
      const height = Math.min(Math.ceil(box.height + Math.min(0, box.y)), bounds.height - y)
      if (width < 1 || height < 1) throw new Error('选中区域已移出页面，请重新选择')
      let image = await web.capturePage({ x, y, width, height })
      if (documentId !== tab.state.documentId) throw new Error('网页已跳转，请重新选择元素')
      if (image.getSize().width > 1800) image = image.resize({ width: 1800 })
      const data = image.toPNG().toString('base64')
      if (data.length > 8 * 1024 * 1024) throw new Error('截图过大，请选择更小的区域')
      return { ...annotation, image: { type: 'image' as const, mimeType: 'image/png', data } }
    } finally {
      picker(tab, { original: false })
    }
  }
  const setEnabled = async (tab: Tab, enabled: boolean, region?: boolean) => {
    tab.enabled = enabled
    if (region !== undefined) tab.mode = region ? 'region' : 'element'
    if (!enabled) {
      tab.original = false
      tab.editorVisible = false
      tab.editorError = undefined
      tab.toolbarMenuOpen = false
    }
    picker(tab, {
      enabled,
      region: tab.mode === 'region',
      hidden: tab.hidden,
      original: tab.original,
      editing: enabled && tab.editorVisible,
      nextNumber: tab.annotations.length + 1,
      annotations: visibleMarkers(tab),
      colors: tab.colors,
      reset: !enabled,
    })
    emit({ type: 'annotation-mode', tabId: tab.state.id, enabled, mode: tab.mode })
    if (enabled) {
      await showOverlay(tab, 'toolbar')
      if (tab.editor && tab.editorVisible) await showOverlay(tab, 'editor')
      positionOverlays(tab)
    } else closeOverlays()
  }
  const findInTab = (tab: Tab, text: string, opts?: { next?: boolean; forward?: boolean }) => {
    const web = tab.view.webContents
    if (typeof text !== 'string' || text.length > 1000) throw new SystemReadError('invalid-input', '查找文字无效')
    if (!text) {
      tab.find = undefined
      web.stopFindInPage('clearSelection')
      return undefined
    }
    const next = opts?.next === true && tab.find?.text === text
    if (!next) web.stopFindInPage('clearSelection')
    // Electron 的 findNext 对应 Chromium 的 new_session。
    const requestId = web.findInPage(text, { forward: opts?.forward !== false, findNext: !next })
    tab.find = { requestId, text }
    return requestId
  }
  const command = async (tab: Tab, value: BrowserCommand) => {
    const web = tab.view.webContents
    switch (value.type) {
      case 'navigate': {
        tab.state.error = undefined
        const trimmed = value.url.trim()
        if (trimmed && !isLikelyUrlInput(trimmed)) {
          void options
            .rpc('browser:search-query', [trimmed])
            .then(changed)
            .catch(() => {})
        }
        await web.loadURL(browserUrl(value.url, (snapshot ?? (await refresh())).settings.search)).catch(() => {})
        break
      }
      case 'go-to-index': {
        if (!Number.isInteger(value.index)) throw new Error('历史索引无效')
        const entries = web.navigationHistory.getAllEntries()
        if (value.index >= 0 && value.index < entries.length) web.navigationHistory.goToIndex(value.index)
        break
      }
      case 'back':
        if (web.navigationHistory.canGoBack()) web.navigationHistory.goBack()
        break
      case 'forward':
        if (web.navigationHistory.canGoForward()) web.navigationHistory.goForward()
        break
      case 'reload':
        tab.state.error = undefined
        publish(tab)
        web.reload()
        break
      case 'keep-alive': {
        tab.state.keepAlive = Boolean(value.enabled)
        syncTabHosting(tab)
        publish(tab)
        const workspace = await options
          .rpc<BrowserWorkspace>('browser:workspace', [tab.state.owner])
          .catch(() => undefined)
        if (workspace) {
          const nextTabs = workspace.tabs.some((item) => item.id === tab.state.id)
            ? workspace.tabs.map((item) =>
                item.id === tab.state.id ? { ...item, keepAlive: tab.state.keepAlive } : item,
              )
            : [...workspace.tabs, { ...tab.state }]
          await options
            .rpc('browser:save-workspace', [tab.state.owner, { ...workspace, tabs: nextTabs }])
            .catch(() => {})
        }
        break
      }
      case 'stop':
        web.stop()
        break
      case 'focus':
        if (visible === tab && tab.view.getVisible()) web.focus()
        break
      case 'external':
        if (/^https?:/.test(tab.state.url)) await shell.openExternal(tab.state.url)
        break
      case 'zoom':
        if (!Number.isFinite(value.value) || value.value < 0.25 || value.value > 3)
          throw new Error('缩放范围为 25% 至 300%')
        web.setZoomFactor(value.value)
        tab.state.zoom = value.value
        publish(tab)
        break
      case 'find':
        findInTab(tab, value.text, value)
        break
      case 'annotate':
        if (value.enabled && tab.agentActivity?.active) {
          throw new Error('Agent 正在控制网页，请先点击「接管」后再批注')
        }
        await setEnabled(tab, value.enabled, value.region)
        break
      case 'agent-meta': {
        if (tab.state.owner !== value.owner) return
        const prevMeta = ownerAgentMeta.get(value.owner)
        const nextMeta = {
          taskTitle: value.taskTitle !== undefined ? value.taskTitle : prevMeta?.taskTitle,
          running: typeof value.running === 'boolean' ? value.running : (prevMeta?.running ?? false),
          reducedMotion: typeof value.reducedMotion === 'boolean' ? value.reducedMotion : prevMeta?.reducedMotion,
        }
        ownerAgentMeta.set(value.owner, nextMeta)
        if (value.taskTitle !== undefined) tab.agentTaskTitle = value.taskTitle
        if (typeof value.reducedMotion === 'boolean') tab.reducedMotion = value.reducedMotion
        if (typeof value.running === 'boolean') tab.agentOwnerRunning = value.running
        if (!tab.agentOwnerRunning && !hasVisualAgentOp(tab) && tab.agentActivity?.phase === 'thinking') {
          clearAgentOverlay(tab, false)
          break
        }
        if (tab.agentActivity) {
          tab.agentActivity = { ...tab.agentActivity, taskTitle: tab.agentTaskTitle }
        }
        if (visible === tab) positionOverlays(tab)
        break
      }
      case 'view-mode':
        if (tab.viewMode !== value.mode) {
          tab.viewMode = value.mode
          positionOverlays(tab)
        }
        break
      case 'markers':
        if (!Array.isArray(value.annotations)) throw new Error('批注标记无效')
        tab.annotations = value.annotations.filter(validAnnotation)
        picker(tab, { annotations: visibleMarkers(tab), nextNumber: tab.annotations.length + 1 })
        positionOverlays(tab)
        break
      case 'annotation-state':
        emit({ type: 'annotation-mode', tabId: tab.state.id, enabled: tab.enabled, mode: tab.mode })
        break
      case 'restore-editor':
        if (!validAnnotation(value.annotation) || value.annotation.tabId !== tab.state.id)
          throw new Error('待恢复批注无效')
        tab.editor = value.annotation
        tab.editorPosition = value.annotation.rect
        tab.editorOriginal = tab.annotations.find((item) => item.id === value.annotation.id)
        tab.editorScreenshotInitial = tab.screenshot
        tab.editorError = undefined
        tab.editorHeight = undefined
        tab.editorVisible = true
        picker(tab, { highlightId: tab.editorOriginal?.id ?? null, editing: true })
        await setEnabled(tab, true)
        await showOverlay(tab, 'editor')
        break
      case 'screenshot': {
        if (!tab.bounds) throw new Error('网页当前不可见')
        const annotation: BrowserAnnotation = {
          id: randomUUID(),
          tabId: tab.state.id,
          documentId: tab.state.documentId,
          url: tab.state.url,
          title: tab.state.title,
          capturedAt: new Date().toISOString(),
          kind: 'region',
          text: '',
          comment: '当前页面截图',
          rect: { x: 0, y: 0, width: tab.bounds.width, height: tab.bounds.height },
          viewport: {
            width: tab.bounds.width,
            height: tab.bounds.height,
            scale: web.getZoomFactor(),
            scrollX: 0,
            scrollY: 0,
          },
        }
        const captured = await capture(tab, 'viewport', annotation)
        const workspace = await options.rpc<BrowserWorkspace>('browser:workspace', [tab.state.owner])
        const annotations = [...workspace.annotations, captured]
        await options.rpc('browser:save-workspace', [tab.state.owner, { ...workspace, annotations }])
        tab.annotations = annotations
        picker(tab, { annotations: visibleMarkers(tab), nextNumber: tab.annotations.length + 1 })
        emit({ type: 'annotation', owner: tab.state.owner, annotation: captured })
        positionOverlays(tab)
        break
      }
    }
  }
  const makeTab = async (
    owner: string,
    id: string,
    url = 'about:blank',
    tabOptions?: { deferLoad?: boolean },
  ): Promise<BrowserTab> => {
    if (!owner || owner.length > 2048 || !/^[a-zA-Z0-9-]{1,128}$/.test(id)) throw new Error('网页标签参数无效')
    const existing = tabs.get(id)
    if (existing) {
      if (existing.state.owner !== owner) throw new Error('网页标签不属于当前聊天')
      return { ...existing.state }
    }
    const window = options.getWindow()
    if (!window) throw new Error('桌面窗口已关闭')
    if (attachedWindow !== window) {
      attachedWindow = window
      const windowWeb = window.webContents
      const onWindowFocus = () => {
        lastFocusedSurface = 'window'
      }
      windowWeb.on('focus', onWindowFocus)
      window.once('closed', () => {
        attachedWindow = undefined
        if (!windowWeb.isDestroyed()) windowWeb.removeListener('focus', onWindowFocus)
        closeOverlays()
        destroyPersistentOverlays()
        for (const tab of tabs.values()) {
          abortAllAgentOps(tab, true)
          clearAgentKeepAlive(tab)
          tab.cdp.dispose()
          for (const dir of tab.uploadTempDirs) void rm(dir, { recursive: true, force: true }).catch(() => {})
          liveWeb(tab.view)?.close()
        }
        tabs.clear()
        ownerAgentMeta.clear()
        visible = undefined
        lastFocusedSurface = 'window'
      })
    }
    const view = new WebContentsView({
      webPreferences: {
        partition: 'persist:pi-meme-browser-v1',
        preload: path.join(__dirname, 'browser-guest.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
      },
    })
    view.setBackgroundColor('#ffffff')
    const initialViewport = { ...lastPanelViewport }
    view.setBounds({ x: 0, y: 0, width: initialViewport.width, height: initialViewport.height })
    const config = snapshot ?? (await refresh())
    const initialMeta = ownerAgentMeta.get(owner)
    const tab: Tab = {
      view,
      state: {
        id,
        owner,
        url: browserUrl(url, config.settings.search),
        title: '新网页',
        documentId: Date.now(),
        loading: false,
        canGoBack: false,
        canGoForward: false,
      },
      enabled: false,
      mode: 'element',
      viewMode: 'split',
      original: false,
      theme: 'dark',
      annotations: [],
      editorVisible: false,
      expanded: false,
      hidden: false,
      toolbarOffset: { x: 0, y: 0 },
      toolbarMenuOpen: false,
      screenshot: config.settings.screenshots,
      cdp: new BrowserCdpController(view),
      domReady: false,
      navigation: { phase: 'opening', committed: false, startedAt: Date.now() },
      inPageNavigatedAt: 0,
      agentOps: new Map(),
      agentSeq: 0,
      agentTaskTitle: initialMeta?.taskTitle,
      agentOwnerRunning: Boolean(initialMeta?.running),
      reducedMotion: Boolean(initialMeta?.reducedMotion),
      cdpInputDepth: 0,
      lastViewport: initialViewport,
      agentKeepAliveUntil: 0,
      uploadTempDirs: [],
    }
    tabs.set(id, tab)
    view.setVisible(false)
    const web = view.webContents
    web.on('focus', () => {
      if (visible === tab) {
        lastFocusedSurface = tab.state.id
        return
      }
      if (!attachedWindow || attachedWindow.isDestroyed() || !attachedWindow.isFocused()) return
      if (lastFocusedSurface === 'overlay') {
        const editorOverlay = [...overlays].find((item) => item.kind === 'editor')
        const editorWeb = editorOverlay ? liveWeb(editorOverlay.view) : undefined
        if (editorWeb) {
          editorWeb.focus()
          return
        }
      }
      if (lastFocusedSurface === visible?.state.id && visible) {
        const visibleWeb = liveWeb(visible.view)
        if (visibleWeb) {
          visibleWeb.focus()
          return
        }
      }
      attachedWindow.webContents.focus()
    })
    web.on('found-in-page', (_event, result) => {
      if (!tab.find || result.requestId !== tab.find.requestId || !result.finalUpdate) return
      emit({
        type: 'find-result',
        tabId: id,
        text: tab.find.text,
        active: result.activeMatchOrdinal,
        matches: result.matches,
      })
    })
    web.on('before-input-event', (event, input) => {
      if (tab.agentActivity?.active && !tab.agentHandoff && tab.cdpInputDepth === 0) {
        if (input.type === 'keyDown' && !input.isComposing && input.key.toLowerCase() === 'escape') {
          event.preventDefault()
          abortAllAgentOps(tab, true)
          return
        }
        event.preventDefault()
        return
      }
      if (visible !== tab || input.type !== 'keyDown' || input.isComposing || input.alt) return
      const key = input.key.toLowerCase()
      const modifier = process.platform === 'darwin' ? input.meta : input.control
      const action =
        modifier && !input.shift && key === 'f'
          ? 'find'
          : modifier && !input.shift && key === 'l'
            ? 'address'
            : key === 'escape' && tab.find
              ? 'close-find'
              : undefined
      if (!action) return
      event.preventDefault()
      window.webContents.focus()
      emit({ type: 'browser-shortcut', tabId: id, action })
    })
    const sync = () => {
      if (web.isDestroyed()) return
      tab.state = {
        ...tab.state,
        url: web.getURL() || tab.state.url,
        title: web.getURL() === 'about:blank' ? '新网页' : web.getTitle() || '新网页',
        zoom: web.getZoomFactor(),
        loading: web.isLoading(),
        canGoBack: web.navigationHistory.canGoBack(),
        canGoForward: web.navigationHistory.canGoForward(),
      }
      publish(tab)
    }
    let lastHistoryVisit: { url: string; visitedAt: string; hasFavicon: boolean } | undefined
    const recordHistory = (updateFaviconOnly = false) => {
      if (!/^https?:/.test(tab.state.url)) return
      if (updateFaviconOnly) {
        if (
          !tab.state.favicon ||
          !lastHistoryVisit ||
          lastHistoryVisit.url !== tab.state.url ||
          lastHistoryVisit.hasFavicon
        )
          return
        lastHistoryVisit.hasFavicon = true
        void options
          .rpc('browser:history', [
            {
              id: randomUUID(),
              url: tab.state.url,
              title: tab.state.title,
              visitedAt: lastHistoryVisit.visitedAt,
              favicon: tab.state.favicon,
            },
          ])
          .then(changed)
          .catch(console.error)
        return
      }
      const visitedAt = new Date().toISOString()
      lastHistoryVisit = { url: tab.state.url, visitedAt, hasFavicon: Boolean(tab.state.favicon) }
      void options
        .rpc('browser:history', [
          {
            id: randomUUID(),
            url: tab.state.url,
            title: tab.state.title,
            visitedAt,
            favicon: tab.state.favicon,
          },
        ])
        .then(changed)
        .catch(console.error)
    }
    const setNavigationPhase = (phase: BrowserDocumentProgress['phase'], finished = false) => {
      tab.navigation.phase = phase
      if (finished) tab.navigation.finishedAt = Date.now()
    }
    web.on('did-start-navigation', (_event, _url, inPlace, isMainFrame) => {
      if (isMainFrame && !inPlace) {
        tab.find = undefined
        tab.domReady = false
        tab.navigation = { phase: 'opening', committed: false, startedAt: Date.now() }
        tab.cdp.resetNavigationState()
        tab.state.documentId++
        tab.state.error = undefined
        tab.state.favicon = undefined
        lastHistoryVisit = undefined
        tab.editorVisible = false
        tab.editorViewport = undefined
        if (visible === tab) closeOverlays('editor')
      }
    })
    web.on('did-start-loading', sync)
    web.on('did-stop-loading', () => {
      if (tab.navigation.finishedAt === undefined && !web.isLoadingMainFrame()) setNavigationPhase('stopped', true)
      sync()
    })
    web.on('page-title-updated', sync)
    web.on('update-target-url', (_event, url) => emit({ type: 'target-url', tabId: tab.state.id, url }))
    web.on('page-favicon-updated', (_event, favicons) => {
      const candidate = favicons.find((value) => /^https?:|^data:image\//.test(value))
      const documentId = tab.state.documentId
      if (!candidate) return
      if (candidate.startsWith('data:image/')) {
        if (candidate.length <= 700_000) {
          tab.state.favicon = candidate
          publish(tab)
          if (!web.isLoading()) recordHistory(true)
        }
        return
      }
      void guestSession
        .fetch(candidate)
        .then(async (response) => {
          const mimeType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
          if (!response.ok || !mimeType?.startsWith('image/')) return
          const bytes = Buffer.from(await response.arrayBuffer())
          if (bytes.length > 512 * 1024 || tab.state.documentId !== documentId || web.isDestroyed()) return
          tab.state.favicon = `data:${mimeType};base64,${bytes.toString('base64')}`
          publish(tab)
          if (!web.isLoading()) recordHistory(true)
        })
        .catch(() => {})
    })
    let committedRoute = navigationKey(tab.state.url)
    web.on('did-navigate', (_event, targetUrl) => {
      committedRoute = navigationKey(targetUrl)
      tab.navigation.committed = true
      if (tab.navigation.phase === 'opening') setNavigationPhase('committed')
      sync()
    })
    web.on('did-navigate-in-page', (_event, targetUrl, isMainFrame) => {
      if (!isMainFrame) return
      const route = navigationKey(targetUrl)
      if (route === committedRoute) {
        sync()
        return
      }
      committedRoute = route
      tab.inPageNavigatedAt = Date.now()
      if (!web.isLoadingMainFrame() && tab.domReady) {
        tab.navigation = {
          phase: 'complete',
          committed: true,
          startedAt: tab.inPageNavigatedAt,
          finishedAt: tab.inPageNavigatedAt,
        }
      }
      tab.state.documentId++
      if (tab.find) findInTab(tab, '')
      tab.editorVisible = false
      tab.state.favicon = undefined
      lastHistoryVisit = undefined
      if (visible === tab) closeOverlays('editor')
      sync()
      picker(tab, { enabled: tab.enabled, documentId: tab.state.documentId, annotations: [], reset: true })
    })
    web.on('dom-ready', () => {
      if (process.platform === 'darwin') void web.setVisualZoomLevelLimits(1, 3).catch(() => {})
      tab.domReady = true
      tab.navigation.committed = true
      if (tab.navigation.finishedAt === undefined) setNavigationPhase('dom-ready')
      picker(tab, {
        enabled: tab.enabled,
        region: tab.mode === 'region',
        hidden: tab.hidden,
        original: tab.original,
        documentId: tab.state.documentId,
        annotations: visibleMarkers(tab),
        nextNumber: tab.annotations.length + 1,
        colors: tab.colors,
      })
      if (tab.enabled && visible === tab) void showOverlay(tab, 'toolbar').catch(console.error)
    })
    web.on('did-finish-load', () => {
      setNavigationPhase('complete', true)
      sync()
      recordHistory(false)
      if (visible !== tab) syncTabHosting(tab)
    })
    web.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
      if (isMainFrame && code !== -3) {
        setNavigationPhase('failed', true)
        clearAgentKeepAlive(tab)
        abortAllAgentOps(tab, true)
        web.setBackgroundThrottling(true)
        tab.state.error = `网页加载失败：${description}（${code}）`
        sync()
        detachTabView(tab)
        if (visible === tab) {
          closeOverlays()
          hidePersistentOverlays()
        }
      }
    })
    web.on('render-process-gone', (_event, details) => {
      setNavigationPhase('failed', true)
      clearAgentKeepAlive(tab)
      abortAllAgentOps(tab, true)
      web.setBackgroundThrottling(true)
      tab.state.documentId++
      tab.state.error = `网页进程已退出：${details.reason}`
      tab.state.loading = false
      detachTabView(tab)
      if (visible === tab) {
        closeOverlays()
        hidePersistentOverlays()
      }
      publish(tab)
    })
    web.on('will-navigate', (event, target) => {
      try {
        browserUrl(target)
      } catch {
        event.preventDefault()
      }
    })
    web.setWindowOpenHandler((details) => {
      try {
        browserUrl(details.url)
      } catch {
        return { action: 'deny' }
      }
      if ((details.features || details.postBody) && !tab.popupCollector)
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            parent: window,
            width: 600,
            height: 720,
            webPreferences: {
              partition: 'persist:pi-meme-browser-v1',
              sandbox: true,
              contextIsolation: true,
              nodeIntegration: false,
              preload: undefined,
            },
          },
        }
      const newId = randomUUID()
      const fromAgent = Boolean(tab.popupCollector)
      if (tab.popupCollector) {
        tab.popupCollector.push({ tabId: newId, url: systemMetadataUrl(details.url) })
      }
      void makeTab(tab.state.owner, newId, details.url)
        .then((value) => {
          emit({ type: fromAgent ? 'tab' : 'open', tab: value })
        })
        .catch(console.error)
      return { action: 'deny' }
    })
    web.on('did-create-window', (popup) => {
      popup.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      popup.webContents.on('will-navigate', (event, target) => {
        try {
          browserUrl(target)
        } catch {
          event.preventDefault()
        }
      })
    })
    if (!tabOptions?.deferLoad) void web.loadURL(tab.state.url).catch(() => {})
    return { ...tab.state }
  }
  const guestHandler = (event: Electron.IpcMainEvent) => {
    const tab = tabFor(event.sender)
    return tab && event.senderFrame === event.sender.mainFrame && event.senderFrame.url === tab.state.url
      ? tab
      : undefined
  }
  const clearEditorState = (tab: Tab) => {
    tab.editor = undefined
    tab.editorPosition = undefined
    tab.editorViewport = undefined
    tab.editorOriginal = undefined
    tab.editorScreenshotInitial = undefined
    tab.editorError = undefined
    tab.editorHeight = undefined
    tab.editorVisible = false
    tab.expanded = false
  }
  const saveEditor = async (tab: Tab, options_?: { keepOverlayOpen?: boolean }) => {
    if (overlayBusy || !tab.editor) throw new Error('正在处理批注，请稍后重试')
    overlayBusy = true
    const selected = structuredClone(tab.editor)
    try {
      const annotation =
        selected.documentId === tab.state.documentId
          ? {
              ...(await capture(
                tab,
                tab.screenshot,
                tab.editorPosition ? { ...selected, rect: tab.editorPosition } : selected,
              )),
              rect: selected.rect,
            }
          : tab.screenshot === 'none'
            ? { ...selected, image: undefined }
            : selected.image
              ? selected
              : undefined
      if (!annotation) throw new Error('旧页面没有保存截图，请关闭截图后加入，或重新选择元素')
      if (visible !== tab || tab.editor?.id !== selected.id) throw new Error('批注目标已切换')
      const workspace = await options.rpc<BrowserWorkspace>('browser:workspace', [tab.state.owner])
      const previous = workspace.annotations.findIndex((value) => value.id === annotation.id)
      const annotations = [...workspace.annotations]
      if (previous < 0) annotations.push(annotation)
      else annotations[previous] = annotation
      await options.rpc('browser:save-workspace', [tab.state.owner, { ...workspace, annotations, editor: undefined }])
      tab.annotations = annotations
      clearEditorState(tab)
      picker(tab, { annotations: visibleMarkers(tab), nextNumber: tab.annotations.length + 1, reset: true })
      emit({ type: 'annotation', owner: tab.state.owner, annotation })
      emit({ type: 'editor', owner: tab.state.owner })
      if (!options_?.keepOverlayOpen) closeOverlays('editor')
      positionOverlays(tab)
    } finally {
      overlayBusy = false
    }
  }
  const openMarkerEditor = async (tab: Tab, id: string, scroll = false) => {
    const annotation = tab.annotations.find(
      (item) => item.id === id && item.tabId === tab.state.id && item.documentId === tab.state.documentId,
    )
    if (!annotation) return
    if (tab.editorVisible && tab.editor?.id === id) {
      if (scroll) picker(tab, { highlightId: id, editing: true, scrollToId: id })
      return
    }
    if (hasUnsavedEditorChanges(tab)) {
      try {
        await saveEditor(tab, { keepOverlayOpen: true })
      } catch (cause) {
        tab.editorError = String(cause)
        positionOverlays(tab)
        return
      }
    }
    tab.editorOriginal = annotation
    tab.editorScreenshotInitial = tab.screenshot
    tab.editorError = undefined
    tab.editorHeight = undefined
    tab.editor = structuredClone(annotation)
    tab.editorPosition = annotation.rect
    tab.editorVisible = true
    tab.expanded = false
    picker(tab, { highlightId: id, editing: true, ...(scroll ? { scrollToId: id } : {}) })
    emit({ type: 'editor', owner: tab.state.owner, annotation: tab.editor })
    await showOverlay(tab, 'editor')
    positionOverlays(tab)
  }
  ipcMain.on('browser:selected', (event, value: unknown, viewport?: BrowserViewportTransform) => {
    const tab = guestHandler(event)
    if (
      !tab ||
      !tab.enabled ||
      tab !== visible ||
      !value ||
      typeof value !== 'object' ||
      (value as BrowserAnnotation).documentId !== tab.state.documentId
    )
      return
    const annotation = {
      ...(value as BrowserAnnotation),
      id: randomUUID(),
      tabId: tab.state.id,
      documentId: tab.state.documentId,
      url: tab.state.url,
      title: tab.state.title,
      capturedAt: new Date().toISOString(),
      comment: '',
    }
    delete annotation.image
    if (!validAnnotation(annotation)) return
    void (async () => {
      if (hasUnsavedEditorChanges(tab)) {
        try {
          await saveEditor(tab, { keepOverlayOpen: true })
        } catch (cause) {
          tab.editorError = String(cause)
          picker(tab, {
            highlightId: tab.editorOriginal?.id ?? null,
            editing: true,
            annotations: visibleMarkers(tab),
            nextNumber: tab.annotations.length + 1,
          })
          positionOverlays(tab)
          return
        }
      }
      if (!tab.enabled || tab !== visible || tab.state.documentId !== annotation.documentId) return
      tab.editor = annotation
      tab.editorPosition = annotation.rect
      tab.editorViewport = viewportTransform(viewport)
      tab.editorOriginal = undefined
      tab.editorScreenshotInitial = tab.screenshot
      tab.editorError = undefined
      tab.editorHeight = undefined
      tab.expanded = false
      picker(tab, { highlightId: null, editing: true, nextNumber: tab.annotations.length + 1 })
      tab.editorVisible = true
      try {
        const saved = await capture(tab, tab.screenshot, annotation)
        if (tab.editor?.id !== annotation.id || tab.state.documentId !== annotation.documentId) return
        tab.editor = saved
        emit({ type: 'editor', owner: tab.state.owner, annotation: saved })
        await showOverlay(tab, 'editor')
        positionOverlays(tab)
      } catch (cause) {
        if (tab.editor?.id !== annotation.id || tab.state.documentId !== annotation.documentId) return
        tab.editor = annotation
        emit({ type: 'editor', owner: tab.state.owner, annotation })
        await showOverlay(tab, 'editor').catch(console.error)
        positionOverlays(tab)
        console.error(String(cause))
      }
    })()
  })
  ipcMain.on('browser:selection-position', (event, box: BrowserRect, viewport?: BrowserViewportTransform) => {
    const tab = guestHandler(event)
    if (tab?.editor && tab.editorVisible && box && [box.x, box.y, box.width, box.height].every(Number.isFinite)) {
      tab.editorPosition = box
      tab.editorViewport = viewportTransform(viewport)
      positionOverlays(tab)
    }
  })
  ipcMain.on('browser:selection-dismiss', (event) => {
    const tab = guestHandler(event)
    if (!tab || tab !== visible || !tab.enabled || !tab.editorVisible) return
    void (async () => {
      if (hasUnsavedEditorChanges(tab)) {
        try {
          await saveEditor(tab)
          return
        } catch (cause) {
          tab.editorError = String(cause)
          positionOverlays(tab)
          return
        }
      }
      clearEditorState(tab)
      picker(tab, { reset: true, nextNumber: tab.annotations.length + 1 })
      emit({ type: 'editor', owner: tab.state.owner })
      closeOverlays('editor')
      positionOverlays(tab)
    })()
  })
  ipcMain.on('browser:selection-cancel', (event) => {
    const tab = guestHandler(event)
    if (!tab || tab !== visible || !tab.enabled || !tab.editorVisible) return
    clearEditorState(tab)
    picker(tab, { reset: true, nextNumber: tab.annotations.length + 1 })
    emit({ type: 'editor', owner: tab.state.owner })
    closeOverlays('editor')
    positionOverlays(tab)
  })
  ipcMain.on('browser:marker-click', (event, id: unknown) => {
    const tab = guestHandler(event)
    if (!tab || !tab.enabled || typeof id !== 'string') return
    void openMarkerEditor(tab, id).catch(console.error)
  })
  ipcMain.on('browser:original-toggle', (event, pressed: unknown) => {
    const tab = guestHandler(event)
    if (!tab || !tab.enabled || typeof pressed !== 'boolean') return
    tab.original = pressed
    picker(tab, { original: pressed })
    positionOverlays(tab)
  })
  ipcMain.on('browser:picker-exit', (event) => {
    const tab = guestHandler(event)
    if (tab) void setEnabled(tab, false)
  })
  const trusted = (event: IpcMainInvokeEvent) => {
    const window = options.getWindow()
    if (
      !window ||
      event.sender !== window.webContents ||
      event.senderFrame !== event.sender.mainFrame ||
      new URL(event.senderFrame.url).origin !== options.origin()
    )
      throw new Error('不允许此页面调用浏览器接口')
  }
  ipcMain.handle('browser:overlay-state', (event) => {
    const item = overlayFor(event.sender)
    if (!item || event.senderFrame !== event.sender.mainFrame) throw new Error('批注浮层已失效')
    return overlayState(item)
  })
  ipcMain.handle('browser:overlay-action', async (event, action: BrowserOverlayAction) => {
    const item = overlayFor(event.sender)
    if (!item || event.senderFrame !== event.sender.mainFrame) throw new Error('批注浮层已失效')
    if (!action || typeof action.type !== 'string') throw new Error('批注操作无效')
    const isPersistent = item.kind === 'agent' || item.kind === 'handoff'
    if (action.type === 'ready' && isPersistent) {
      item.ready = true
      if (visible === item.tab && item.tab.bounds && !item.tab.state.error && item.tab.state.url !== 'about:blank') {
        if (item.kind === 'agent' && item.tab.agentActivity?.active && !item.tab.agentHandoff) {
          positionPersistentOverlay(item, item.tab)
          item.view.setVisible(true)
          raiseOverlays(item.tab)
        } else if (item.kind === 'handoff' && item.tab.agentHandoff) {
          positionPersistentOverlay(item, item.tab)
          item.view.setVisible(true)
          raiseOverlays(item.tab)
        }
      }
      return
    }
    if (visible !== item.tab) throw new Error('批注目标已切换')
    const tab = item.tab
    if (action.type === 'ready') {
      item.ready = true
      if (item.kind === 'toolbar' ? !tab.enabled : !tab.editorVisible) return
      positionOverlays(tab)
      item.view.setVisible(true)
      raiseOverlays(tab)
      if (item.kind === 'editor') item.view.webContents.focus()
      return
    }
    if (action.type === 'agent-takeover') {
      if (item.kind !== 'agent') throw new Error('控制浮层已失效')
      abortAllAgentOps(tab, true)
      return
    }
    if (action.type === 'agent-abort-task') {
      if (item.kind !== 'agent') throw new Error('控制浮层已失效')
      const owner = tab.state.owner
      const tabId = tab.state.id
      abortAllAgentOps(tab, true)
      emit({ type: 'agent-abort-task', owner, tabId })
      return
    }
    if (action.type === 'agent-handoff-resolve') {
      if (item.kind !== 'handoff') throw new Error('接管浮层已失效')
      tab.agentHandoff = undefined
      emit({ type: 'agent-handoff-clear', owner: tab.state.owner, tabId: tab.state.id })
      syncPersistentOverlays(tab, { instantHide: true })
      return
    }
    if (action.type === 'mode') {
      if (!['element', 'region'].includes(action.mode)) throw new Error('批注模式无效')
      tab.mode = action.mode
      picker(tab, { region: tab.mode === 'region' })
      emit({ type: 'annotation-mode', tabId: tab.state.id, enabled: tab.enabled, mode: tab.mode })
      positionOverlays(tab)
      return
    }
    if (action.type === 'comment') {
      if (item.kind !== 'editor' || !tab.editor || typeof action.text !== 'string' || action.text.length > 16000)
        throw new Error('批注评论无效')
      tab.editor.comment = action.text
      tab.editorError = undefined
      emit({ type: 'editor', owner: tab.state.owner, annotation: tab.editor })
      return
    }
    if (action.type === 'include') {
      if (!['element', 'viewport', 'none'].includes(action.screenshot)) throw new Error('截图方式无效')
      tab.screenshot = action.screenshot
      tab.editorError = undefined
      positionOverlays(tab)
      return
    }
    if (action.type === 'hide') {
      tab.hidden = action.hidden
      picker(tab, { hidden: action.hidden })
      positionOverlays(tab)
      return
    }
    if (action.type === 'expand') {
      if (item.kind !== 'editor') throw new Error('批注浮层已失效')
      tab.expanded = action.expanded
      positionOverlays(tab)
      return
    }
    if (action.type === 'resize-editor') {
      if (item.kind !== 'editor' || !Number.isFinite(action.height) || action.height < 64 || action.height > 4096)
        throw new Error('批注输入高度无效')
      const height = Math.round(action.height)
      if (tab.editorHeight !== height) {
        tab.editorHeight = height
        positionOverlays(tab)
      }
      return
    }
    if (action.type === 'resize-toolbar') {
      if (
        (item.kind !== 'toolbar' && item.kind !== 'handoff') ||
        !Number.isFinite(action.width) ||
        !Number.isFinite(action.height) ||
        action.width < 120 ||
        action.width > 1600 ||
        action.height < 40 ||
        action.height > 900
      )
        throw new Error('工具条尺寸无效')
      const width = Math.round(action.width)
      const height = Math.round(action.height)
      if (item.kind === 'handoff') {
        if (tab.agentHandoffWidth !== width || tab.agentHandoffHeight !== height) {
          tab.agentHandoffWidth = width
          tab.agentHandoffHeight = height
          positionPersistentOverlay(item, tab)
        }
        return
      }
      if (tab.toolbarWidth !== width || tab.toolbarHeight !== height) {
        tab.toolbarWidth = width
        tab.toolbarHeight = height
        positionOverlays(tab)
      }
      return
    }
    if (action.type === 'move-toolbar') {
      if (item.kind !== 'toolbar' || !tab.bounds || !Number.isFinite(action.x) || !Number.isFinite(action.y))
        throw new Error('工具条位置无效')
      const width = Math.min(Math.max(220, tab.toolbarWidth ?? 580), Math.max(180, tab.bounds.width - 12))
      const originX = Math.round((tab.bounds.width - width) / 2)
      tab.toolbarOffset = {
        x: Math.max(-originX + 6, Math.min(tab.bounds.width - width - originX - 6, action.x)),
        y: Math.max(-(tab.bounds.height - 64), Math.min(4, action.y)),
      }
      positionOverlays(tab)
      return
    }
    if (action.type === 'toolbar-menu') {
      if (item.kind !== 'toolbar') throw new Error('批注工具条已失效')
      tab.toolbarMenuOpen = action.open
      positionOverlays(tab)
      return
    }
    if (action.type === 'original') {
      tab.original = action.pressed
      picker(tab, { original: action.pressed })
      positionOverlays(tab)
      return
    }
    if (action.type === 'focus-marker') {
      if (typeof action.id !== 'string') throw new Error('批注标识无效')
      tab.toolbarMenuOpen = false
      await openMarkerEditor(tab, action.id, true)
      return
    }
    if (action.type === 'open-chat') {
      emit({ type: 'focus-chat', owner: tab.state.owner })
      return
    }
    if (action.type === 'cancel') {
      clearEditorState(tab)
      picker(tab, { reset: true, nextNumber: tab.annotations.length + 1 })
      emit({ type: 'editor', owner: tab.state.owner })
      closeOverlays('editor')
      positionOverlays(tab)
      return
    }
    if (action.type === 'remove') {
      const id = action.id ?? tab.editorOriginal?.id
      if (!id) throw new Error('批注目标无效')
      const workspace = await options.rpc<BrowserWorkspace>('browser:workspace', [tab.state.owner])
      const annotations = workspace.annotations.filter((value) => value.id !== id)
      await options.rpc('browser:save-workspace', [tab.state.owner, { ...workspace, annotations, editor: undefined }])
      tab.annotations = annotations
      if (tab.editorOriginal?.id === id || tab.editor?.id === id) {
        clearEditorState(tab)
        closeOverlays('editor')
      }
      picker(tab, {
        annotations: visibleMarkers(tab),
        nextNumber: tab.annotations.length + 1,
        reset: !tab.editorVisible,
      })
      emit({ type: 'annotation-remove', owner: tab.state.owner, id })
      if (!tab.editorVisible) emit({ type: 'editor', owner: tab.state.owner })
      positionOverlays(tab)
      return
    }
    if (action.type === 'exit') {
      await setEnabled(tab, false)
      return
    }
    if (action.type === 'discard') {
      const workspace = await options.rpc<BrowserWorkspace>('browser:workspace', [tab.state.owner])
      await options.rpc('browser:save-workspace', [
        tab.state.owner,
        { ...workspace, annotations: [], editor: undefined },
      ])
      tab.annotations = []
      clearEditorState(tab)
      picker(tab, { annotations: [], nextNumber: 1, reset: true })
      emit({ type: 'editor', owner: tab.state.owner })
      emit({ type: 'discard', owner: tab.state.owner })
      closeOverlays('editor')
      positionOverlays(tab)
      return
    }
    if (action.type === 'submit') {
      if (submitBusy) return
      submitBusy = true
      try {
        if (tab.editorVisible && tab.editor) await saveEditor(tab)
        await setEnabled(tab, false)
        if (visible === tab) emit({ type: 'submit', owner: tab.state.owner })
      } finally {
        submitBusy = false
      }
      return
    }
    if (action.type === 'screenshot') {
      await command(tab, { type: 'screenshot' })
      return
    }
    if (action.type === 'add') {
      await saveEditor(tab)
    }
  })
  guestSession.setPermissionCheckHandler((web, permission, origin) => {
    if (!web || (!tabFor(web) && !BrowserWindow.fromWebContents(web)?.getParentWindow())) return false
    return (
      snapshot?.permissions.find((item) => item.origin === origin && item.permission === permission)?.value === 'allow'
    )
  })
  guestSession.setPermissionRequestHandler((web, permission, callback, details) => {
    void (async () => {
      const config = snapshot ?? (await refresh())
      let origin: string
      try {
        origin = new URL(details.requestingUrl || web.getURL()).origin
      } catch {
        callback(false)
        return
      }
      const value =
        config.permissions.find((item) => item.origin === origin && item.permission === permission)?.value ?? 'ask'
      if (value === 'deny') {
        callback(false)
        return
      }
      const allowed = ['media', 'geolocation', 'clipboard-read', 'notifications', 'fullscreen']
      if (!allowed.includes(permission) || permissionPending) {
        callback(false)
        return
      }
      let grant = value === 'allow'
      if (!grant) {
        const window = options.getWindow()
        if (!window) {
          callback(false)
          return
        }
        permissionPending = true
        try {
          const result = await dialog.showMessageBox(window, {
            type: 'question',
            title: '网站权限',
            message: `${origin} 请求${({ media: '使用摄像头或麦克风', geolocation: '获取位置', 'clipboard-read': '读取剪贴板', notifications: '发送通知', fullscreen: '进入全屏' } as Record<string, string>)[permission]}`,
            buttons: ['拒绝', '仅本次允许', '始终允许', '始终拒绝'],
            defaultId: 0,
            cancelId: 0,
          })
          grant = result.response === 1 || result.response === 2
          if (result.response >= 2)
            snapshot = await options.rpc('browser:permission', [
              { origin, permission, value: result.response === 2 ? 'allow' : 'deny' } satisfies BrowserPermission,
            ])
          changed()
        } finally {
          permissionPending = false
        }
      }
      if (grant && permission === 'media' && process.platform === 'darwin') {
        const types = (details as { mediaTypes?: string[] }).mediaTypes ?? []
        for (const type of types)
          if (type === 'audio' || type === 'video')
            grant = (await systemPreferences.askForMediaAccess(type === 'audio' ? 'microphone' : 'camera')) && grant
      }
      callback(grant)
    })().catch(() => callback(false))
  })
  guestSession.on('will-download', (_event, item, web) => {
    const tab = tabFor(web)
    if (!tab) {
      item.cancel()
      return
    }
    const id = randomUUID()
    activeDownloads.set(id, item)
    const record: BrowserDownload = {
      id,
      url: item.getURL(),
      name: item.getFilename(),
      path: '',
      received: 0,
      total: item.getTotalBytes(),
      state: 'progressing',
      createdAt: new Date().toISOString(),
    }
    let lastWrite = 0
    const save = () =>
      options
        .rpc('browser:download', [{ ...record }])
        .then(changed)
        .catch(console.error)
    item.on('updated', (_event, state) => {
      record.received = item.getReceivedBytes()
      record.total = item.getTotalBytes()
      record.path = item.getSavePath()
      if (state === 'interrupted') record.state = 'interrupted'
      if (Date.now() - lastWrite > 700) {
        lastWrite = Date.now()
        void save()
      }
    })
    item.once('done', (_event, state) => {
      activeDownloads.delete(id)
      record.state = state
      record.path = item.getSavePath()
      record.received = item.getReceivedBytes()
      void save()
    })
    const config = snapshot?.settings
    if (config?.askDownload)
      item.setSaveDialogOptions({
        defaultPath: path.join(config.downloadDirectory || app.getPath('downloads'), path.basename(item.getFilename())),
      })
    else {
      const directory = config?.downloadDirectory || app.getPath('downloads')
      const name = path.basename(item.getFilename())
      const extension = path.extname(name)
      const stem = name.slice(0, name.length - extension.length)
      let destination = path.join(directory, name)
      for (let index = 1; existsSync(destination); index++)
        destination = path.join(directory, `${stem} (${index})${extension}`)
      item.setSavePath(destination)
    }
    void save()
  })
  const cleanupTab = (tab: Tab) => {
    abortAllAgentOps(tab, true)
    clearAgentKeepAlive(tab)
    tab.cdp.dispose()
    for (const dir of tab.uploadTempDirs) void rm(dir, { recursive: true, force: true }).catch(() => {})
    tab.uploadTempDirs = []
  }

  const isPointTarget = (value: unknown): value is { x: number; y: number } =>
    Boolean(value && typeof value === 'object' && !Array.isArray(value) && 'x' in value && 'y' in value)

  const getCrossOriginId = (target: unknown): string | undefined => {
    if (typeof target === 'string' && target.startsWith('ax:')) return target
    if (
      target &&
      typeof target === 'object' &&
      'elementId' in target &&
      typeof (target as { elementId?: unknown }).elementId === 'string' &&
      (target as { elementId: string }).elementId.startsWith('ax:')
    )
      return (target as { elementId: string }).elementId
    return undefined
  }

  const syncTabLiveState = (tab: Tab) => {
    const web = liveWeb(tab.view)
    if (!web) return
    tab.state = {
      ...tab.state,
      url: web.getURL() || tab.state.url,
      title: web.getURL() === 'about:blank' ? '新网页' : web.getTitle() || '新网页',
      zoom: web.getZoomFactor(),
      loading: web.isLoading(),
      canGoBack: web.navigationHistory.canGoBack(),
      canGoForward: web.navigationHistory.canGoForward(),
    }
  }

  const waitForMainFrameLoadQuiet = (tab: Tab, limitMs: number, signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      const web = liveWeb(tab.view)
      if (!web || tab.domReady || !web.isLoadingMainFrame() || limitMs <= 0) {
        resolve()
        return
      }
      if (signal?.aborted) {
        reject(new SystemReadError('cancelled', '用户已接管当前网页操作'))
        return
      }
      let settled = false
      let timer: ReturnType<typeof setTimeout> | undefined
      let removeListeners = () => {}
      const done = () => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        removeListeners()
        resolve()
      }
      const onAbort = () => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        removeListeners()
        reject(new SystemReadError('cancelled', '用户已接管当前网页操作'))
      }
      const check = () => {
        if (web.isDestroyed() || tab.domReady || !web.isLoadingMainFrame() || tab.state.error) done()
      }
      removeListeners = () => {
        signal?.removeEventListener('abort', onAbort)
        if (!web.isDestroyed()) {
          web.removeListener('dom-ready', check)
          web.removeListener('did-finish-load', check)
          web.removeListener('did-stop-loading', check)
          web.removeListener('did-fail-load', check)
          web.removeListener('destroyed', done)
        }
      }
      timer = setTimeout(done, limitMs)
      signal?.addEventListener('abort', onAbort, { once: true })
      web.on('dom-ready', check)
      web.on('did-finish-load', check)
      web.on('did-stop-loading', check)
      web.on('did-fail-load', check)
      web.once('destroyed', done)
    })

  const waitForNavigationSettle = async (
    tab: Tab,
    opts: {
      prevDocId: number
      prevUrl: string
      prevInPageAt: number
      waitUntil?: BrowserNavigationOptions['waitUntil']
      timeoutMs?: number
      deadline: number
      signal?: AbortSignal
      unchangedMs?: number
      routeRequestSince?: number
    },
  ) => {
    const web = liveWeb(tab.view)
    const waitUntil = opts.waitUntil ?? 'domcontentloaded'
    if (!web || waitUntil === 'none') {
      syncTabLiveState(tab)
      publish(tab)
      return
    }
    const maxWait = Math.min(browserWaitMaxMs, Math.max(100, opts.timeoutMs ?? 10_000))
    const limit = Math.min(opts.deadline, Date.now() + maxWait)
    const startedAt = Date.now()
    let startedLoading = web.isLoadingMainFrame()
    if (Date.now() < limit) {
      await new Promise<void>((resolve, reject) => {
        if (opts.signal?.aborted) {
          reject(new SystemReadError('cancelled', '用户已接管当前网页操作'))
          return
        }
        let finished = false
        let poller: ReturnType<typeof setInterval> | undefined
        let timer: ReturnType<typeof setTimeout> | undefined
        let cleanup = () => {}
        const finish = () => {
          if (finished) return
          finished = true
          cleanup()
          resolve()
        }
        const onAbort = () => {
          if (finished) return
          finished = true
          cleanup()
          reject(new SystemReadError('cancelled', '用户已接管当前网页操作'))
        }
        const onCheck = () => {
          if (web.isDestroyed() || tab.cdp.getPendingDialog() || tab.state.error) {
            finish()
            return
          }
          if (web.isLoadingMainFrame()) startedLoading = true
          const curUrl = web.getURL() || tab.state.url
          const changed =
            tab.state.documentId !== opts.prevDocId || navigationKey(curUrl) !== navigationKey(opts.prevUrl)
          const inPage = tab.inPageNavigatedAt > opts.prevInPageAt
          const { phase, committed } = tab.navigation
          if (
            (changed && committed && (waitUntil === 'commit' || (waitUntil === 'domcontentloaded' && tab.domReady))) ||
            ((changed || inPage) && waitUntil === 'load' && phase === 'complete') ||
            (inPage && waitUntil !== 'load' && tab.domReady) ||
            (changed && phase === 'stopped')
          ) {
            finish()
            return
          }
          if (
            opts.unchangedMs !== undefined &&
            !startedLoading &&
            !changed &&
            !inPage &&
            Date.now() - startedAt >= opts.unchangedMs &&
            (opts.routeRequestSince === undefined ||
              !tab.cdp.hasRouteDataRequestSince(opts.routeRequestSince, opts.prevUrl))
          )
            finish()
        }
        const onStart = () => {
          if (web.isLoadingMainFrame()) startedLoading = true
          onCheck()
        }
        cleanup = () => {
          if (poller) clearInterval(poller)
          if (timer) clearTimeout(timer)
          opts.signal?.removeEventListener('abort', onAbort)
          if (!web.isDestroyed()) {
            web.removeListener('did-start-loading', onStart)
            web.removeListener('did-start-navigation', onCheck)
            web.removeListener('did-navigate', onCheck)
            web.removeListener('did-navigate-in-page', onCheck)
            web.removeListener('dom-ready', onCheck)
            web.removeListener('did-finish-load', onCheck)
            web.removeListener('did-stop-loading', onCheck)
            web.removeListener('did-fail-load', onCheck)
            web.removeListener('destroyed', finish)
          }
        }
        timer = setTimeout(finish, Math.max(0, limit - Date.now()))
        poller = setInterval(onCheck, 50)
        opts.signal?.addEventListener('abort', onAbort, { once: true })
        web.on('did-start-loading', onStart)
        web.on('did-start-navigation', onCheck)
        web.on('did-navigate', onCheck)
        web.on('did-navigate-in-page', onCheck)
        web.on('dom-ready', onCheck)
        web.on('did-finish-load', onCheck)
        web.on('did-stop-loading', onCheck)
        web.on('did-fail-load', onCheck)
        web.once('destroyed', finish)
        onCheck()
      })
    }
    syncTabLiveState(tab)
    publish(tab)
  }

  const validateWaitCondition = (condition: BrowserWaitCondition | undefined) => {
    if (condition?.kind === 'url' && !waitUrl(condition.url, condition.match))
      throw new SystemReadError('invalid-input', '等待的网址须为完整 HTTP(S) 地址或 about:blank')
  }

  const actionWaitOptions = (options?: BrowserActionOptions) => {
    const wait = options?.waitFor ? normalizeBrowserWaitRequest(options.waitFor) : undefined
    validateWaitCondition(wait?.condition)
    return wait
  }

  const captureAgentScreenshot = async (
    tab: Tab,
    owner: string,
    screenshot: BrowserScreenshotOptions | undefined,
    deadline: number,
  ) => {
    const web = tab.view.webContents
    const { id: tabId, documentId } = tab.state
    const url = web.getURL() || tab.state.url
    const full = screenshot?.fullPage || screenshot?.fullElement
    if ((screenshot?.fullPage && screenshot.target) || (screenshot?.fullElement && !screenshot.target)) {
      throw new SystemReadError('invalid-input', '整页截图使用 fullPage，完整元素截图使用 target 和 fullElement')
    }
    const assertCaptureDocument = () => {
      if (!liveWeb(tab.view) || tab.state.owner !== owner) throw new SystemReadError('not-found', '网页已关闭')
      if (
        (screenshot?.documentId !== undefined && screenshot.documentId !== documentId) ||
        documentId !== tab.state.documentId ||
        navigationKey(url) !== navigationKey(web.getURL() || tab.state.url)
      )
        throw new SystemReadError('stale-cursor', '截图期间网页文档已变化，请重新读取', {
          phase: 'screenshot',
          reason: 'stale-document',
          recovery: '重新调用 browser.read 获取当前文档 ID',
        })
      if (tab.state.error) throw new SystemReadError('not-loaded', '网页加载失败，请重新加载后截图')
      if (!tab.navigation.committed) throw readLoadingError(tab)
    }
    assertCaptureDocument()
    touchAgentKeepAlive(tab)
    const captureDeadline = Math.min(deadline, Date.now() + 20_000)
    const axId = getCrossOriginId(screenshot?.target)
    await advanceBackgroundRendering(tab, captureDeadline)
    const screenshotResult = (
      data: string,
      viewport: ViewportMeasurement,
      rect: BrowserRect,
      coordinateSpace: 'css-pixels' | 'document-css-pixels',
    ) => ({
      type: 'image',
      mimeType: 'image/png',
      data,
      meta: {
        tabId,
        documentId,
        url: systemMetadataUrl(web.getURL() || url),
        viewport: { width: Math.round(viewport.width), height: Math.round(viewport.height) },
        visibleRect: visibleRect(viewport),
        scroll: { x: viewport.scrollX, y: viewport.scrollY },
        imageSize: { width: rect.width, height: rect.height },
        rect,
        coordinateSpace,
      },
    })
    return tab.cdp.withSession(captureDeadline, async (send) => {
      const readTarget = async () => {
        if (!screenshot?.target) return undefined
        if (!axId)
          return runBrowserAgentPage(web, documentId, url, captureDeadline, {
            type: 'elementRect',
            target: screenshot.target,
            full: screenshot.fullElement,
          })
        const box = await tab.cdp.resolveCrossOriginBoxWithSend(send, axId)
        if (!box)
          throw new SystemReadError('stale-cursor', '子帧控件已失效，请重新读取', {
            phase: 'screenshot',
            reason: 'stale-element',
          })
        return screenshot.fullElement ? box.fullRect : box.rect
      }

      if (full) {
        const screenshotToken = screenshot?.fullPage ? randomUUID() : undefined
        try {
          if (screenshotToken) {
            assertCaptureDocument()
            if (tab.cdp.getPendingDialog())
              throw new SystemReadError('not-loaded', '请先用 browser.dialog 处理当前原生弹窗')
            await runBrowserAgentPage(web, documentId, url, captureDeadline, {
              type: 'prepareFullPageScreenshot',
              token: screenshotToken,
            })
          }
          for (let attempt = 0; ; attempt++) {
            assertCaptureDocument()
            if (tab.cdp.getPendingDialog())
              throw new SystemReadError('not-loaded', '请先用 browser.dialog 处理当前原生弹窗')
            const target = await readTarget()
            const before = (await send('Page.getLayoutMetrics')) as BrowserLayoutMetrics
            const viewport = visualViewportFromMetrics(before)
            const region = documentScreenshotRect(viewport, before.cssContentSize, target)
            const { devicePixelRatio } = await runBrowserAgentPage(web, documentId, url, captureDeadline, {
              type: 'viewport',
            })
            const zoom = web.getZoomFactor()
            const png = await captureDocumentRegion(send, region, zoom, devicePixelRatio ?? 1, assertCaptureDocument)
            assertCaptureDocument()
            const afterTarget = await readTarget()
            const after = (await send('Page.getLayoutMetrics')) as BrowserLayoutMetrics
            const afterViewport = visualViewportFromMetrics(after)
            assertCaptureDocument()
            const afterRegion = documentScreenshotRect(afterViewport, after.cssContentSize, afterTarget)
            if (
              !samePixelGeometry(region, afterRegion) ||
              !samePixelGeometry(viewport, afterViewport) ||
              zoom !== web.getZoomFactor() ||
              Math.abs(viewport.scrollX - afterViewport.scrollX) > 0.25 ||
              Math.abs(viewport.scrollY - afterViewport.scrollY) > 0.25 ||
              Math.abs(viewport.scale - afterViewport.scale) > 0.001
            ) {
              if (attempt === 0 && Date.now() + 150 < captureDeadline) continue
              throw new SystemReadError('stale-cursor', '截图期间页面布局或滚动位置发生变化', {
                phase: 'screenshot',
                reason: 'viewport-changed',
                retry: 'safe',
                recovery: '等待布局稳定后重新截图',
              })
            }
            if (png.length > 8 * 1024 * 1024)
              throw new SystemReadError('invalid-input', '截图超过 8 MiB 图片限制', {
                phase: 'screenshot',
                reason: 'image-too-large',
                recovery: '缩小截图范围，或按视口分段截图',
              })
            return screenshotResult(png.toString('base64'), viewport, region, 'document-css-pixels')
          }
        } finally {
          if (screenshotToken && liveWeb(tab.view))
            await runBrowserAgentPage(web, documentId, url, Date.now() + 1000, {
              type: 'restoreFullPageScreenshot',
              token: screenshotToken,
            }).catch(() => {})
        }
      }

      for (let attempt = 0; ; attempt++) {
        assertCaptureDocument()
        const target = await readTarget()
        const before = await readVisualViewport(send)
        const clip = screenshotCrop(before, target)
        assertCaptureDocument()
        const zoom = web.getZoomFactor()
        const cssToDip = zoom * before.scale
        // Screencast scroll offsets include panning within the layout viewport after a pinch.
        const pageX = before.scrollX + before.x
        const pageY = before.scrollY + before.y
        const sampledAt = (Date.now() - 32) / 1000
        const frame = await tab.cdp.captureCompositorFrame(
          send,
          {
            width: Math.min(4096, Math.ceil(before.width * Math.max(1, cssToDip) + 32)),
            height: Math.min(4096, Math.ceil(before.height * Math.max(1, cssToDip) + 32)),
          },
          Math.min(captureDeadline - 120, Date.now() + 1500),
          (sample) =>
            sample.timestamp >= sampledAt &&
            Math.abs(sample.scrollOffsetX / zoom - pageX) <= 1 &&
            Math.abs(sample.scrollOffsetY / zoom - pageY) <= 1 &&
            Math.abs(sample.pageScaleFactor - before.scale) <= 0.001 &&
            sample.deviceWidth + 1 >= before.width * cssToDip &&
            sample.deviceHeight + 1 >= before.height * cssToDip,
        )
        assertCaptureDocument()
        const after = await readVisualViewport(send)
        assertCaptureDocument()
        const afterTarget = target ? await readTarget() : undefined
        assertCaptureDocument()
        const viewportChanged =
          !samePixelGeometry(before, after) ||
          Math.abs(before.scrollX - after.scrollX) > 0.25 ||
          Math.abs(before.scrollY - after.scrollY) > 0.25 ||
          Math.abs(before.scale - after.scale) > 0.001
        const targetMoved = target && afterTarget && !samePixelGeometry(target, afterTarget)
        if (viewportChanged || targetMoved) {
          if (attempt === 0 && Date.now() + 150 < captureDeadline) continue
          const reason = viewportChanged ? 'viewport-changed' : 'target-moved'
          throw new SystemReadError(
            'stale-cursor',
            viewportChanged
              ? '截图期间可见视口发生变化'
              : `截图期间目标矩形由 ${JSON.stringify(target)} 变为 ${JSON.stringify(afterTarget)}`,
            {
              phase: 'screenshot',
              reason,
              ...(viewportChanged ? { viewportChange: { before, after } } : {}),
              retry: 'safe',
              recovery: '等待滚动或布局变化停止，读取当前区域后重新截图',
            },
          )
        }
        if (!frame) {
          if (attempt === 0 && Date.now() + 200 < captureDeadline) continue
          throw new SystemReadError('timeout', '未取得与当前滚动位置一致的新画面', {
            phase: 'screenshot',
            reason: 'frame-not-current',
            retry: 'safe',
            recovery: '等待页面停止滚动，再重试当前截图',
          })
        }
        const image = nativeImage.createFromBuffer(Buffer.from(frame.data, 'base64'))
        if (image.isEmpty()) throw new SystemReadError('not-loaded', '网页截图为空', { phase: 'screenshot' })
        const cropped = cropScreenshot(image, clip, { width: frame.deviceWidth, height: frame.deviceHeight }, cssToDip)
        const { width, height } = clip
        return screenshotResult(
          cropped.toPNG().toString('base64'),
          before,
          { x: before.x + clip.x, y: before.y + clip.y, width, height },
          'css-pixels',
        )
      }
    })
  }

  const observeWait = async (
    tab: Tab,
    condition: BrowserWaitCondition,
    deadline: number,
    since?: number,
    requireContent = false,
  ): Promise<BrowserWaitObservation> => {
    const web = tab.view.webContents
    const { id: tabId, documentId } = tab.state
    const url = web.getURL()
    const { committed } = tab.navigation
    let matched = false
    if (condition.kind === 'url') {
      validateWaitCondition(condition)
      matched = committed && waitUrl(url, condition.match) === waitUrl(condition.url, condition.match)
    } else if (condition.kind === 'ready') {
      matched = committed && Boolean(url) && !web.isLoadingMainFrame()
    } else if (condition.kind === 'loadState') {
      matched = Boolean(url) && (condition.state === 'load' ? tab.navigation.phase === 'complete' : tab.domReady)
    } else if (condition.kind === 'networkIdle') {
      await tab.cdp.ensureObserving(deadline)
      matched = committed && !web.isLoadingMainFrame() && tab.cdp.isNetworkIdle(condition.idleMs ?? 500)
    } else if (condition.kind === 'download') {
      const profile = await refresh()
      matched = profile.downloads.some(
        (item) => item.state === 'completed' && (!condition.since || item.createdAt >= condition.since),
      )
    } else {
      const pinnedDocument = 'documentId' in condition ? condition.documentId : undefined
      const staleDocument = () =>
        new SystemReadError('stale-cursor', '网页文档已变化，请重新调用 browser.read', { reason: 'stale-document' })
      if (pinnedDocument !== undefined && pinnedDocument !== documentId) throw staleDocument()
      if (committed && url && (tab.domReady || !web.isLoadingMainFrame())) {
        try {
          matched =
            condition.kind === 'domStable'
              ? await runBrowserAgentPage(web, documentId, url, deadline, {
                  type: 'domStable',
                  quietMs: condition.quietMs ?? 400,
                  since,
                  requireContent,
                })
              : await runBrowserAgentPage(web, documentId, url, deadline, { type: 'probe', condition })
        } catch (cause) {
          if (
            !(cause instanceof SystemReadError) ||
            cause.details?.reason !== 'stale-document' ||
            pinnedDocument !== undefined
          )
            throw cause
        }
      }
      if (!matched && committed) await advanceBackgroundRendering(tab, deadline)
      if (web.isDestroyed()) throw new SystemReadError('not-found', '网页已关闭')
      if (documentId !== tab.state.documentId || navigationKey(url) !== navigationKey(web.getURL())) {
        if (pinnedDocument !== undefined) throw staleDocument()
        return {
          matched: false,
          tabId,
          documentId: tab.state.documentId,
          url: systemMetadataUrl(web.getURL()),
          documentProgress: documentProgress(tab),
        }
      }
    }
    return { matched, tabId, documentId, url: systemMetadataUrl(url), documentProgress: documentProgress(tab) }
  }

  const waitInTab = async (
    tab: Tab,
    owner: string,
    wait: BrowserWaitOptions,
    deadline: number,
    signal: AbortSignal,
    settling?: { documentId?: number },
  ): Promise<BrowserWaitResult> => {
    const since = Date.now()
    const limit = Math.min(deadline - 400, since + (wait.timeoutMs ?? browserWaitDefaultMs))
    const current = () => ({
      tabId: tab.state.id,
      documentId: tab.state.documentId,
      url: systemMetadataUrl(liveWeb(tab.view)?.getURL() || tab.state.url),
      documentProgress: documentProgress(tab),
      elapsedMs: Date.now() - since,
    })
    for (;;) {
      if (signal.aborted) throw new SystemReadError('cancelled', '用户已接管当前网页操作')
      if (!liveWeb(tab.view) || tab.state.owner !== owner)
        return { ...current(), status: 'interrupted', reason: 'tab-closed' }
      if (tab.state.error) return { ...current(), status: 'interrupted', reason: 'navigation-error' }
      if (tab.cdp.getPendingDialog()) return { ...current(), status: 'interrupted', reason: 'pending-dialog' }
      if (settling?.documentId !== undefined && settling.documentId !== tab.state.documentId)
        return { ...current(), status: 'interrupted', reason: 'document-changed' }
      if (Date.now() >= limit) return { ...current(), status: 'timed-out' }
      try {
        const { matched, ...observation } = await observeWait(
          tab,
          wait.condition,
          Math.min(limit, Date.now() + 2000),
          since,
          settling !== undefined,
        )
        if (
          matched &&
          liveWeb(tab.view) &&
          tab.state.owner === owner &&
          !tab.state.error &&
          (settling?.documentId === undefined || settling.documentId === observation.documentId) &&
          !tab.cdp.getPendingDialog()
        )
          return { ...observation, status: 'matched', elapsedMs: Date.now() - since }
      } catch (cause) {
        if (!(cause instanceof SystemReadError)) throw cause
        if (cause.details?.reason === 'stale-document')
          return { ...current(), status: 'interrupted', reason: 'document-changed' }
        if (cause.code === 'not-found' && !liveWeb(tab.view))
          return { ...current(), status: 'interrupted', reason: 'tab-closed' }
        if (cause.code !== 'timeout') throw cause
      }
      const remaining = limit - Date.now()
      if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, Math.min(settling ? 55 : 150, remaining)))
    }
  }

  const withDataRequestSignal = (tab: Tab, content: BrowserContentObservation): BrowserContentObservation =>
    tab.cdp.hasPendingDataRequests() ? { ...content, signals: [...content.signals, 'pending-data-request'] } : content

  const observedContent = async (tab: Tab, deadline: number): Promise<BrowserContentObservation> => {
    const unknown: BrowserContentObservation = { state: 'unknown', signals: [] }
    const web = liveWeb(tab.view)
    if (!web || tab.state.error || tab.cdp.getPendingDialog()) return unknown
    if (!tab.domReady && (tab.navigation.finishedAt === undefined || web.isLoadingMainFrame()))
      return { state: 'loading', signals: ['document-loading'] }
    if (!tab.navigation.committed) return unknown
    const documentId = tab.state.documentId
    const url = web.getURL()
    if (!url) return unknown
    const state = await runBrowserAgentPage(web, documentId, url, Math.min(deadline, Date.now() + 500), {
      type: 'contentState',
    }).catch(() => unknown)
    return tab.state.documentId === documentId ? withDataRequestSignal(tab, state) : unknown
  }

  const readTabWithAutoRetry = async (
    tab: Tab,
    owner: string,
    readOpts: BrowserReadOptions,
    opDeadline: number,
    signal: AbortSignal,
  ): Promise<BrowserAgentSnapshot> => {
    const web = tab.view.webContents
    const startedAt = Date.now()
    const assertSignal = () => {
      if (signal.aborted) throw new SystemReadError('cancelled', '用户已接管当前网页操作')
    }
    const executeReadOnce = async (readOpts: BrowserReadOptions, opDeadline: number): Promise<BrowserAgentSnapshot> => {
      assertSignal()
      if (!liveWeb(tab.view) || tab.state.owner !== owner) throw new SystemReadError('not-found', '网页已关闭')
      if (tab.state.error)
        throw new SystemReadError('not-loaded', '网页加载失败或进程已退出，请查看标签错误', {
          reason: 'navigation-error',
          ...documentProgress(tab),
          recovery: '检查浏览器标签错误，或调用 browser.reload 重试加载',
        })
      if (!tab.navigation.committed) throw readLoadingError(tab)
      const curDocId = tab.state.documentId
      const curUrl = web.getURL() || tab.state.url
      const pendingDialog = tab.cdp.getPendingDialog()
      const assertReadDocument = () => {
        assertSignal()
        if (
          web.isDestroyed() ||
          tab.state.owner !== owner ||
          tab.state.documentId !== curDocId ||
          navigationKey(web.getURL() || tab.state.url) !== navigationKey(curUrl)
        )
          throw new SystemReadError('stale-cursor', '网页文档已变化，请重新调用 browser.read', {
            reason: 'stale-document',
          })
      }
      if (readOpts.frameId && !readOpts.frameId.startsWith('frame:')) {
        if (readOpts.mode === 'article') throw new SystemReadError('not-supported', '阅读模式支持主文档和同源子帧')
        const elements = await tab.cdp.readCrossOriginFrame(opDeadline, readOpts.frameId)
        assertReadDocument()
        const viewport = await runBrowserAgentPage(web, curDocId, curUrl, opDeadline, { type: 'viewport' })
        assertReadDocument()
        syncTabLiveState(tab)
        return {
          tab: agentTabMetadata(tab.state),
          documentId: curDocId,
          title: tab.state.title.slice(0, 512),
          contentState: 'unknown',
          contentSignals: [],
          documentProgress: documentProgress(tab),
          coverage: { source: 'accessibility-tree' },
          text: '',
          elements,
          truncated: { text: false, elements: elements.length >= 150 },
          viewport,
          hasMoreBelow:
            viewport.scrollY + (viewport.visibleRect?.height ?? viewport.height) < viewport.scrollHeight - 4,
          totalElements: elements.length,
          ...(pendingDialog ? { pendingDialog } : {}),
        } satisfies BrowserAgentSnapshot
      }
      const pageDeadline =
        !tab.domReady && web.isLoadingMainFrame() ? Math.min(opDeadline, Date.now() + 1500) : opDeadline
      const result = await runBrowserAgentPage(web, curDocId, curUrl, pageDeadline, {
        type: 'read',
        options: readOpts,
      })
      assertReadDocument()
      let frames: BrowserAgentSnapshot['frames']
      if (!readOpts.frameId && curUrl) {
        try {
          const listed = await tab.cdp.listFrames(Math.min(opDeadline, Date.now() + 2000))
          if (listed.length) frames = listed
        } catch {
          // Do not block browser.read if DevTools occupies debugger.
        }
      }
      let nextResult = result
      if (readOpts.format === 'tree' && typeof result.tree === 'string' && frames?.some((f) => !f.sameOrigin)) {
        const crossSummary = frames
          .filter((f) => !f.sameOrigin)
          .slice(0, 6)
          .map((f) => `${f.id} (${f.url})`)
          .join(', ')
        const hint = `[cross-origin frames: ${crossSummary}; pass frameId to browser.read]`
        const joined = result.tree ? `${result.tree}\n${hint}` : hint
        nextResult = {
          ...result,
          tree: joined.slice(0, browserSnapshotLimits.text),
          truncated: {
            ...result.truncated,
            text: result.truncated.text || joined.length > browserSnapshotLimits.text,
          },
        }
      }
      assertReadDocument()
      syncTabLiveState(tab)
      const content = withDataRequestSignal(tab, {
        state: nextResult.contentState,
        signals: nextResult.contentSignals ?? [],
      })
      return {
        tab: agentTabMetadata(tab.state),
        documentId: curDocId,
        ...nextResult,
        documentProgress: documentProgress(tab),
        contentState: content.state,
        contentSignals: content.signals,
        ...(!tab.domReady && web.isLoadingMainFrame()
          ? { contentState: 'loading', contentSignals: ['document-loading'] }
          : {}),
        ...(frames ? { frames } : {}),
        ...(pendingDialog ? { pendingDialog } : {}),
      } satisfies BrowserAgentSnapshot
    }

    const hasCursor = typeof readOpts.cursor === 'string' && readOpts.cursor.length > 0
    if (!hasCursor && web.isLoadingMainFrame()) {
      await waitForMainFrameLoadQuiet(tab, Math.min(1500, Math.max(0, opDeadline - Date.now() - 500)), signal)
    }
    const maxAttempts = hasCursor ? 1 : 3
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        return await executeReadOnce(readOpts, opDeadline)
      } catch (cause) {
        if (cause instanceof SystemReadError && cause.code === 'timeout') {
          if (!web.isDestroyed() && !tab.domReady && web.isLoadingMainFrame()) throw readLoadingError(tab)
          throw new SystemReadError('timeout', '当前文档未在读取预算内生成快照', {
            phase: 'snapshot',
            reason: 'snapshot-timeout',
            elapsedMs: Date.now() - startedAt,
            recovery: '尝试读取 scope:"viewport" 或明确的 subtree',
          })
        }
        const isStaleDoc =
          cause instanceof SystemReadError &&
          cause.code === 'stale-cursor' &&
          cause.details?.reason === 'stale-document'
        if (!isStaleDoc || hasCursor || attempt >= maxAttempts - 1 || Date.now() + 200 >= opDeadline) {
          throw cause
        }
        await waitForMainFrameLoadQuiet(tab, Math.min(1000, Math.max(0, opDeadline - Date.now() - 200)), signal)
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
    }
    throw new SystemReadError('stale-cursor', '网页文档已变化，请重新调用 browser.read', {
      reason: 'stale-document',
    })
  }

  const snapshotUnavailable = (
    reason: Extract<BrowserReadAfterResult, { status: 'unavailable' }>['reason'],
    detail?: string,
  ): BrowserReadAfter => ({ readAfter: { status: 'unavailable', reason, ...(detail ? { detail } : {}) } })

  const readAfterOperation = async (
    tab: Tab,
    owner: string,
    requested: BrowserActionOptions['readAfter'],
    deadline: number,
    signal: AbortSignal,
    pinnedDocumentId?: number,
  ): Promise<BrowserReadAfter> => {
    if (!requested) return {}
    if (signal.aborted) return snapshotUnavailable('cancelled')
    if (!liveWeb(tab.view) || tab.state.owner !== owner) return snapshotUnavailable('tab-closed')
    if (tab.state.error) return snapshotUnavailable('navigation-error')
    if (tab.cdp.getPendingDialog()) return snapshotUnavailable('pending-dialog')
    if (pinnedDocumentId !== undefined && pinnedDocumentId !== tab.state.documentId)
      return snapshotUnavailable('document-changed')
    try {
      const opts = typeof requested === 'object' ? requested : {}
      let settle: 'settled' | 'timed-out' | 'skipped' = 'skipped'
      if (opts.settle !== false) {
        const stable = await waitInTab(
          tab,
          owner,
          { condition: { kind: 'domStable', quietMs: readAfterQuietMs }, timeoutMs: readAfterSettleMs },
          deadline,
          signal,
          { documentId: pinnedDocumentId },
        )
        if (stable.status === 'interrupted') return snapshotUnavailable(stable.reason)
        settle = stable.status === 'matched' ? 'settled' : 'timed-out'
      }
      const snapshot = await readTabWithAutoRetry(tab, owner, opts, deadline, signal)
      if (pinnedDocumentId !== undefined && snapshot.documentId !== pinnedDocumentId)
        return snapshotUnavailable('document-changed')
      return { snapshot, readAfter: { status: 'captured', settle } }
    } catch (cause) {
      if (signal.aborted) return snapshotUnavailable('cancelled')
      if (!liveWeb(tab.view) || tab.state.owner !== owner) return snapshotUnavailable('tab-closed')
      if (tab.state.error) return snapshotUnavailable('navigation-error')
      if (tab.cdp.getPendingDialog()) return snapshotUnavailable('pending-dialog')
      if (!(cause instanceof SystemReadError)) return snapshotUnavailable('read-error')
      const detail = cause.message.slice(0, 400)
      if (cause.details?.reason === 'document-loading') return snapshotUnavailable('document-loading', detail)
      if (cause.details?.reason === 'stale-document') return snapshotUnavailable('document-changed', detail)
      return snapshotUnavailable(cause.code === 'timeout' ? 'timeout' : 'read-error', detail)
    }
  }

  const finishNavigation = async (
    tab: Tab,
    owner: string,
    opts: BrowserNavigationOptions,
    deadline: number,
    signal: AbortSignal,
  ) => {
    const options = actionWaitOptions(opts)
    if (opts.readAfter && tab.domReady && !tab.cdp.getPendingDialog())
      await tab.cdp.ensureObserving(Math.min(deadline, Date.now() + 500)).catch(() => {})
    const wait = options ? await waitInTab(tab, owner, options, deadline, signal) : undefined
    let read = await readAfterOperation(
      tab,
      owner,
      opts.readAfter,
      Math.min(deadline, Date.now() + 15_000),
      signal,
      wait?.status === 'matched' ? wait.documentId : undefined,
    )
    const contentDocument = read.snapshot?.documentId ?? tab.state.documentId
    const content = read.snapshot
      ? { state: read.snapshot.contentState, signals: read.snapshot.contentSignals ?? [] }
      : await observedContent(tab, deadline)
    if (read.snapshot && read.snapshot.documentId !== tab.state.documentId)
      read = snapshotUnavailable('document-changed')
    if (signal.aborted) throw new SystemReadError('cancelled', '用户已接管当前网页操作')
    syncTabLiveState(tab)
    const stale = contentDocument !== tab.state.documentId
    return {
      ...agentTabMetadata(tab.state),
      documentProgress: documentProgress(tab),
      contentState: stale ? 'unknown' : content.state,
      contentSignals: stale ? [] : content.signals,
      ...(wait ? { wait } : {}),
      ...read,
    }
  }

  const executeTabOperation = async (
    tab: Tab,
    owner: string,
    operation: string,
    input: unknown[],
    deadline: number,
    signal: AbortSignal,
  ): Promise<unknown> => {
    const web = tab.view.webContents
    const assertSignal = () => {
      if (signal.aborted) throw new SystemReadError('cancelled', '用户已接管当前网页操作')
    }
    assertSignal()
    const { id: tabId, documentId } = tab.state
    const url = web.getURL() || tab.state.url
    const sameDocument = () =>
      !web.isDestroyed() &&
      tab.state.owner === owner &&
      tab.state.documentId === documentId &&
      navigationKey(web.getURL() || tab.state.url) === navigationKey(url)
    const assertDocument = (expected: unknown) => {
      if (web.isDestroyed()) throw new SystemReadError('not-found', '网页已关闭')
      if (expected !== documentId || !sameDocument())
        throw new SystemReadError('stale-cursor', '网页文档已变化，请重新调用 browser.read', {
          phase: 'target-resolution',
          reason: 'stale-document',
          recovery: '重新读取当前文档和控件 ID',
        })
    }

    if (operation === 'navigate' || operation === 'back' || operation === 'forward' || operation === 'reload') {
      const navOpts = (input[operation === 'navigate' ? 2 : 1] as BrowserNavigationOptions | undefined) ?? {}
      actionWaitOptions(navOpts)
      if (navOpts.waitFor) touchAgentKeepAlive(tab, Math.max(30_000, deadline - Date.now()))
      const canNavigate = !(
        (operation === 'back' && !web.navigationHistory.canGoBack()) ||
        (operation === 'forward' && !web.navigationHistory.canGoForward())
      )
      if (canNavigate) {
        const prevInPageAt = tab.inPageNavigatedAt
        if (operation === 'navigate') {
          const targetUrl = input[1] as string
          const trimmed = targetUrl.trim()
          const search = (snapshot ?? (await refresh())).settings.search
          assertSignal()
          tab.state.error = undefined
          if (trimmed && !isLikelyUrlInput(trimmed))
            void options
              .rpc('browser:search-query', [trimmed])
              .then(changed)
              .catch(() => {})
          void web.loadURL(browserUrl(targetUrl, search)).catch(() => {})
        } else {
          await command(tab, { type: operation })
        }
        await waitForNavigationSettle(tab, {
          prevDocId: documentId,
          prevUrl: url,
          prevInPageAt,
          waitUntil: navOpts.waitUntil,
          timeoutMs: navOpts.timeoutMs,
          deadline,
          signal,
          ...(operation === 'navigate' ? {} : { unchangedMs: 350 }),
        })
      }
      const result = await finishNavigation(tab, owner, navOpts, deadline, signal)
      return {
        ...result,
        navigated:
          tab.navigation.committed &&
          !tab.state.error &&
          (tab.state.documentId !== documentId || navigationKey(tab.state.url) !== navigationKey(url)),
        previousDocumentId: documentId,
      }
    }
    if (operation === 'activate') {
      emit({ type: 'open', tab: { ...tab.state } })
      return { activated: true, tabId }
    }
    if (operation === 'keepAlive') {
      await command(tab, { type: 'keep-alive', enabled: Boolean(input[1]) })
      return { tabId, keepAlive: Boolean(tab.state.keepAlive) }
    }
    if (operation === 'setViewport') {
      const viewport = await tab.cdp.setViewport(deadline, input[1] as BrowserViewportOverride | null)
      return { tabId, documentId: tab.state.documentId, viewport }
    }
    if (operation === 'handOff') {
      const payload = input[1] as { reason: string; actionHint?: string }
      tab.agentHandoff = payload
      tab.agentHandoffWidth = undefined
      tab.agentHandoffHeight = undefined
      clearAgentOverlay(tab, true)
      emit({ type: 'open', tab: { ...tab.state } })
      emit({ type: 'agent-handoff', owner, tabId, reason: payload.reason, actionHint: payload.actionHint })
      if (visible === tab) syncPersistentOverlays(tab)
      return { handedOff: true, tabId }
    }

    if (tab.state.error && operation !== 'read')
      throw new SystemReadError('not-loaded', '网页加载失败或进程已退出，请先检查标签状态')
    const pageDeadline = Math.min(deadline, Date.now() + 15_000)

    if (operation === 'dialog') {
      const action = input[1] as 'accept' | 'dismiss'
      const promptText = input[2] as string | undefined
      const handledDialog = await tab.cdp.handleDialog(pageDeadline, action === 'accept', promptText)
      return { tabId, handled: true, dialog: handledDialog }
    }

    if (operation === 'console.list') {
      await tab.cdp.ensureObserving(pageDeadline)
      const query = readRecord(input[1], ['level', 'cursor', 'offset', 'limit'])
      const level = query.level as string | undefined
      const items = tab.cdp.getConsoleLogs().filter((entry) => !level || entry.level === level)
      const { cursor, offset, limit } = query
      return clientReadList(items, { cursor, offset, limit }, `console.list:${tabId}`)
    }

    if (operation === 'network.list') {
      await tab.cdp.ensureObserving(pageDeadline)
      const query = readRecord(input[1], ['failedOnly', 'resourceType', 'cursor', 'offset', 'limit'])
      const failedOnly = query.failedOnly === true
      const resourceType = typeof query.resourceType === 'string' ? query.resourceType.toLowerCase() : undefined
      const items = tab.cdp.getNetworkLogs().filter((entry) => {
        if (failedOnly && !entry.failed) return false
        if (resourceType && entry.resourceType.toLowerCase() !== resourceType) return false
        return true
      })
      const { cursor, offset, limit } = query
      return clientReadList(items, { cursor, offset, limit }, `network.list:${tabId}`)
    }

    if (operation === 'read') {
      const readOpts = (input[1] as BrowserReadOptions | undefined) ?? {}
      return readTabWithAutoRetry(tab, owner, readOpts, pageDeadline, signal)
    }

    if (operation === 'query') {
      const target = input[1] as BrowserAgentSelectorTarget
      const opts = readRecord(input[2], ['limit', 'interactiveOnly'])
      const limit = readInteger(opts.limit, 20, 50, 1)
      const interactiveOnly = opts.interactiveOnly !== false
      if (web.isLoadingMainFrame()) {
        await waitForMainFrameLoadQuiet(tab, Math.min(1500, Math.max(0, pageDeadline - Date.now() - 500)), signal)
      }
      for (let attempt = 0; attempt < 3; attempt++) {
        assertSignal()
        const curDocId = tab.state.documentId
        const curUrl = web.getURL() || tab.state.url
        try {
          const matches = await runBrowserAgentPage(web, curDocId, curUrl, pageDeadline, {
            type: 'query',
            target,
            limit,
            interactiveOnly,
          })
          if (
            web.isDestroyed() ||
            tab.state.owner !== owner ||
            tab.state.documentId !== curDocId ||
            navigationKey(web.getURL() || tab.state.url) !== navigationKey(curUrl)
          ) {
            throw new SystemReadError('stale-cursor', '网页文档已变化，请重新调用 browser.read', {
              reason: 'stale-document',
            })
          }
          return { tabId, documentId: curDocId, matches }
        } catch (cause) {
          const isStaleDoc =
            cause instanceof SystemReadError &&
            cause.code === 'stale-cursor' &&
            cause.details?.reason === 'stale-document'
          if (!isStaleDoc || attempt >= 2 || Date.now() + 200 >= pageDeadline) throw cause
          await waitForMainFrameLoadQuiet(tab, Math.min(1000, Math.max(0, pageDeadline - Date.now() - 200)), signal)
          await new Promise((resolve) => setTimeout(resolve, 50))
        }
      }
    }

    if (operation === 'extract') {
      const spec = input[1] as BrowserExtractInput
      if (
        !spec.fields ||
        typeof spec.fields !== 'object' ||
        Array.isArray(spec.fields) ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(spec.fields))
      ) {
        throw new SystemReadError('invalid-input', 'extract 的 fields 必须是非空字段映射对象')
      }
      const fieldEntries = Object.entries(spec.fields)
      if (fieldEntries.length === 0 || fieldEntries.length > 20) {
        throw new SystemReadError('invalid-input', 'extract 的 fields 必须包含 1 到 20 个字段')
      }
      const validAttrs = new Set<string>(browserExtractAttributes)
      const normalizedFields: Record<string, BrowserExtractFieldSpec> = {}
      for (const [key, fieldSpec] of fieldEntries) {
        if (!key || key.length > 64 || ['__proto__', 'prototype', 'constructor'].includes(key)) {
          throw new SystemReadError('invalid-input', `extract 字段名无效：${key}`)
        }
        if (typeof fieldSpec === 'string') {
          if (!fieldSpec || fieldSpec.length > 2048) {
            throw new SystemReadError('invalid-input', `extract 字段 "${key}" 的 CSS 选择器无效`)
          }
          normalizedFields[key] = fieldSpec
          continue
        }
        if (
          !fieldSpec ||
          typeof fieldSpec !== 'object' ||
          Array.isArray(fieldSpec) ||
          ![Object.prototype, null].includes(Object.getPrototypeOf(fieldSpec))
        ) {
          throw new SystemReadError('invalid-input', `extract 字段 "${key}" 配置无效`)
        }
        for (const fk of Object.keys(fieldSpec)) {
          if (!['css', 'attr', 'all'].includes(fk)) {
            throw new SystemReadError('invalid-input', `extract 字段 "${key}" 包含未知属性：${fk}`)
          }
        }
        if (
          fieldSpec.css !== undefined &&
          (typeof fieldSpec.css !== 'string' || !fieldSpec.css || fieldSpec.css.length > 2048)
        ) {
          throw new SystemReadError('invalid-input', `extract 字段 "${key}" 的 css 无效`)
        }
        if (fieldSpec.attr !== undefined && !validAttrs.has(fieldSpec.attr)) {
          throw new SystemReadError(
            'invalid-input',
            `extract 字段 "${key}" 的 attr 必须是 ${browserExtractAttributes.join(' / ')}`,
          )
        }
        if (fieldSpec.all !== undefined && typeof fieldSpec.all !== 'boolean') {
          throw new SystemReadError('invalid-input', `extract 字段 "${key}" 的 all 必须是布尔值`)
        }
        normalizedFields[key] = {
          ...(fieldSpec.css !== undefined ? { css: fieldSpec.css } : {}),
          ...(fieldSpec.attr !== undefined ? { attr: fieldSpec.attr as BrowserExtractAttribute } : {}),
          ...(fieldSpec.all !== undefined ? { all: fieldSpec.all } : {}),
        }
      }
      const limit = readInteger(spec.limit, 50, 200, 1)
      const offset = readInteger(spec.offset, 0, Number.MAX_SAFE_INTEGER, 0)
      if (web.isLoadingMainFrame()) {
        await waitForMainFrameLoadQuiet(tab, Math.min(1500, Math.max(0, pageDeadline - Date.now() - 500)), signal)
      }
      for (let attempt = 0; attempt < 3; attempt++) {
        assertSignal()
        const curDocId = tab.state.documentId
        const curUrl = web.getURL() || tab.state.url
        try {
          const extracted = await runBrowserAgentPage(web, curDocId, curUrl, pageDeadline, {
            type: 'extract',
            itemCss: spec.itemCss,
            fields: normalizedFields,
            root: spec.root,
            limit,
            offset,
          })
          if (
            web.isDestroyed() ||
            tab.state.owner !== owner ||
            tab.state.documentId !== curDocId ||
            navigationKey(web.getURL() || tab.state.url) !== navigationKey(curUrl)
          ) {
            throw new SystemReadError('stale-cursor', '网页文档已变化，请重新调用 browser.read', {
              reason: 'stale-document',
            })
          }
          return { tabId, documentId: curDocId, ...extracted }
        } catch (cause) {
          const isStaleDoc =
            cause instanceof SystemReadError &&
            cause.code === 'stale-cursor' &&
            cause.details?.reason === 'stale-document'
          if (!isStaleDoc || attempt >= 2 || Date.now() + 200 >= pageDeadline) throw cause
          await waitForMainFrameLoadQuiet(tab, Math.min(1000, Math.max(0, pageDeadline - Date.now() - 200)), signal)
          await new Promise((resolve) => setTimeout(resolve, 50))
        }
      }
    }

    if (operation === 'waitFor') return observeWait(tab, normalizeBrowserWaitOptions(input).condition, pageDeadline)

    assertDocument(input[1])

    if (operation === 'find') {
      const text = input[2] as string
      const opts = input[3] as { next?: boolean; forward?: boolean } | undefined
      if (!text) {
        findInTab(tab, '')
        return { tabId, documentId, active: 0, matches: 0 }
      }
      return new Promise((resolve, reject) => {
        let requestId: number | undefined
        let cleanup = () => {}
        const fail = (cause: SystemReadError) => {
          cleanup()
          reject(cause)
        }
        const onFound = (_event: Electron.Event, result: FoundInPageResult) => {
          if (result.requestId !== requestId || !result.finalUpdate) return
          if (!sameDocument()) return fail(new SystemReadError('stale-cursor', '查找期间网页文档已变化'))
          if (tab.find?.requestId !== requestId) return fail(new SystemReadError('cancelled', '页内查找已被替换'))
          cleanup()
          resolve({
            tabId,
            documentId,
            active: Math.max(0, result.activeMatchOrdinal),
            matches: Math.max(0, result.matches),
          })
        }
        const canceled = () => fail(new SystemReadError('cancelled', '用户已接管当前网页操作'))
        const onClosed = () => fail(new SystemReadError('not-found', '网页已关闭'))
        const timer = setTimeout(
          () => fail(new SystemReadError('timeout', '尚未获取页内查找结果')),
          Math.min(5000, Math.max(1, pageDeadline - Date.now())),
        )
        cleanup = () => {
          clearTimeout(timer)
          signal.removeEventListener('abort', canceled)
          web.removeListener('found-in-page', onFound)
          web.removeListener('destroyed', onClosed)
        }
        signal.addEventListener('abort', canceled, { once: true })
        web.on('found-in-page', onFound)
        web.once('destroyed', onClosed)
        try {
          requestId = findInTab(tab, text, opts)
        } catch (cause) {
          cleanup()
          reject(cause)
        }
      })
    }

    if (operation === 'selectText') {
      const target = input[2] as BrowserAgentSelectorTarget
      const { x, y, rect, ...selected } = await runBrowserAgentPage(web, documentId, url, pageDeadline, {
        type: 'selectText',
        target,
      })
      assertDocument(documentId)
      if (x !== undefined && y !== undefined) pushAgentTarget(tab, 'selectText', { x, y, rect }, 'move')
      return { tabId, documentId, ...selected }
    }

    const pointForInput = async ({ x, y }: BrowserAgentPointTarget): Promise<BrowserAgentPointTarget> => {
      const viewport = await tab.cdp.withSession(pageDeadline, readVisualViewport)
      assertDocument(documentId)
      if (x < viewport.x || y < viewport.y || x >= viewport.x + viewport.width || y >= viewport.y + viewport.height)
        throw new SystemReadError('invalid-input', '操作坐标超出当前可见区域', {
          phase: 'target-resolution',
          reason: 'target-outside-viewport',
          recovery: '重新读取 viewport.visibleRect，或用截图 rect 原点加上图内像素坐标',
        })
      // CDP input starts at the visual viewport origin. DOM and screenshot coordinates use the layout viewport.
      return { x: x - viewport.x, y: y - viewport.y }
    }

    if (operation === 'closeOverlay') {
      const overlayId = input[2] as string
      const opts = input[3] as BrowserCloseOverlayOptions | undefined
      const limit = Math.min(pageDeadline, Date.now() + (opts?.timeoutMs ?? 2800))
      const attempts: BrowserOverlayCloseMethod[] = []
      const inspect = async (inspectionDeadline: number) => {
        assertSignal()
        assertDocument(documentId)
        if (tab.cdp.getPendingDialog())
          throw new SystemReadError('not-loaded', '请先用 browser.dialog 处理当前原生弹窗', {
            reason: 'pending-dialog',
          })
        const result = await runBrowserAgentPage(web, documentId, url, inspectionDeadline, {
          type: 'overlay',
          overlayId,
        })
        assertSignal()
        assertDocument(documentId)
        return result
      }
      let current = await inspect(limit)
      const wasOpen = Boolean(current.overlay || current.closing)
      const observeClose = async (until: number) => {
        while ((current.overlay || current.closing) && Date.now() + 80 < until) {
          await new Promise((resolve) => setTimeout(resolve, 60))
          current = await inspect(limit)
        }
      }
      const pointForMethod = (method: BrowserOverlayCloseMethod, state: typeof current) => {
        if (!state.overlay || state.closing || state.coveredByAnother) return undefined
        if (method === 'control') return state.closePoint
        if (method === 'backdrop') return state.overlay.backdropPoint
        return state.triggerPoint
      }
      const tryMethod = async (method: BrowserOverlayCloseMethod) => {
        if (Date.now() + 150 >= limit || !current.overlay || current.coveredByAnother) return false
        if (method !== 'escape' && !pointForMethod(method, current)) return false
        const delivered =
          method === 'escape'
            ? await withCdpInput(tab, () =>
                tab.cdp.dispatchKeyChord(limit, 'Escape', async () => {
                  current = await inspect(limit)
                  return Boolean(current.overlay && !current.closing && !current.coveredByAnother)
                }),
              )
            : await withCdpInput(tab, () =>
                tab.cdp.withEmulatedFocus(limit, async (send) => {
                  const viewport = await readVisualViewport(send)
                  current = await inspect(limit)
                  const point = pointForMethod(method, current)
                  if (
                    !point ||
                    point.x < viewport.x ||
                    point.y < viewport.y ||
                    point.x >= viewport.x + viewport.width ||
                    point.y >= viewport.y + viewport.height
                  )
                    return false
                  pushAgentTarget(tab, 'closeOverlay', { x: point.x - viewport.x, y: point.y - viewport.y }, 'click')
                  await tab.cdp.clickWithSend(send, point.x - viewport.x, point.y - viewport.y, false)
                  return true
                }),
              )
        if (!delivered) return false
        attempts.push(method)
        await advanceBackgroundRendering(tab, Math.min(limit, Date.now() + 250))
        await observeClose(Math.min(limit, Date.now() + 480))
        return true
      }

      if (current.closing) await observeClose(limit)
      for (const method of ['control', 'escape', 'backdrop', 'trigger'] as const) {
        if (!current.overlay || current.closing || current.coveredByAnother) break
        const { expanded = 0, nested = 0 } = current
        const delivered = await tryMethod(method)
        if (current.closing) await observeClose(limit)
        if (method === 'escape' && delivered && ((current.expanded ?? 0) < expanded || (current.nested ?? 0) < nested))
          await tryMethod('escape')
      }
      if (attempts.length) await observeClose(limit)
      const status = current.overlay || current.closing ? 'still-open' : wasOpen ? 'closed' : 'already-closed'
      const read = await readAfterOperation(tab, owner, opts?.readAfter, pageDeadline, signal, documentId)
      return {
        tabId,
        documentId,
        overlayId,
        status,
        attempts,
        ...(current.overlay ? { overlay: current.overlay } : {}),
        ...read,
      } satisfies BrowserCloseOverlayResult
    }

    const resolvePoint = async (
      target: BrowserAgentTarget,
      allowHiddenFile = false,
      intent: 'click' | 'input' | 'file' = allowHiddenFile ? 'file' : 'click',
    ) => {
      if (isPointTarget(target)) return { point: target, input: await pointForInput(target) }
      const axId = getCrossOriginId(target)
      if (axId) {
        const box = await tab.cdp.resolveCrossOriginBox(pageDeadline, axId)
        if (!box) throw new SystemReadError('stale-cursor', '子帧控件已失效，请重新读取')
        if (box.rect.width <= 0 || box.rect.height <= 0)
          throw new SystemReadError('not-loaded', '子帧控件在可见区域外，请先滚动到目标')
        const point = { x: box.x, y: box.y }
        return {
          point,
          input: await pointForInput(point),
          backendDOMNodeId: box.backendDOMNodeId,
          sessionId: box.sessionId,
        }
      }
      const meta = await runBrowserAgentPage(web, documentId, url, pageDeadline, {
        type: 'resolve',
        target,
        allowHiddenFile,
        ...(allowHiddenFile ? { fileMarker: randomUUID() } : {}),
        intent,
      })
      const point = { x: meta.x, y: meta.y }
      return { point, input: await pointForInput(point), meta }
    }

    const sampleUi = async (probe?: BrowserUiProbe, limit = deadline) => {
      const curDocument = tab.state.documentId
      if (
        signal.aborted ||
        Date.now() >= limit ||
        !liveWeb(tab.view) ||
        tab.state.owner !== owner ||
        tab.state.error ||
        !tab.navigation.committed ||
        tab.cdp.getPendingDialog()
      )
        return undefined
      const state = await runBrowserAgentPage(
        web,
        curDocument,
        web.getURL() || tab.state.url,
        Math.min(limit, Date.now() + 350),
        { type: 'uiState', ...(curDocument === documentId ? probe : {}) },
      ).catch(() => undefined)
      return state && tab.state.documentId === curDocument ? { state, documentId: curDocument } : undefined
    }

    const withPopupTracking = async (
      run: (before?: BrowserUiState) => Promise<
        | (Pick<BrowserActionReceipt, 'scroll'> & {
            delivery?: BrowserActionReceipt['delivery']
            mayNavigate?: boolean
            enter?: boolean
          })
        | void
      >,
      opts?: BrowserActionOptions & {
        settleNavigation?: boolean
        observeClick?: boolean
        observeHover?: boolean
        probe?: BrowserUiProbe
      },
    ): Promise<BrowserActionReceipt> => {
      const waitOptions = actionWaitOptions(opts)
      if (waitOptions) touchAgentKeepAlive(tab, Math.max(30_000, deadline - Date.now()))
      const collector: Array<{ tabId: string; url: string }> = []
      const beforeInPageAt = tab.inPageNavigatedAt
      const hadDialog = Boolean(tab.cdp.getPendingDialog())
      const beforeUi = await sampleUi(opts?.probe, pageDeadline)
      assertSignal()
      assertDocument(documentId)
      tab.popupCollector = collector
      try {
        const actionStartedAt = Date.now()
        const extra = (await run(beforeUi?.state)) ?? {}
        if (opts?.observeHover && sameDocument()) await advanceBackgroundRendering(tab, pageDeadline)
        const wait = waitOptions ? await waitInTab(tab, owner, waitOptions, deadline, signal) : undefined
        const routeRequestSince = opts?.observeClick || extra.enter ? actionStartedAt : undefined
        const routeDeadline = Math.min(pageDeadline, actionStartedAt + routeNavigationObservationMs)
        const observeNavigation = (unchangedMs: number) =>
          waitForNavigationSettle(tab, {
            prevDocId: documentId,
            prevUrl: url,
            prevInPageAt: beforeInPageAt,
            waitUntil: 'domcontentloaded',
            timeoutMs: routeRequestSince === undefined ? Math.max(2500, unchangedMs) : routeNavigationObservationMs,
            deadline: routeRequestSince === undefined ? pageDeadline : routeDeadline,
            signal,
            unchangedMs,
            routeRequestSince,
          })
        if (!wait && opts?.settleNavigation && !collector.length && !tab.cdp.getPendingDialog() && !web.isDestroyed()) {
          const observationMs = extra.mayNavigate
            ? 3000
            : extra.enter
              ? 700
              : opts.observeClick
                ? clickNavigationObservationMs
                : 80
          await observeNavigation(observationMs)
        }
        if (!wait && opts?.observeHover && beforeUi) {
          const hoverDeadline = Math.min(pageDeadline, Date.now() + 700)
          while (!signal.aborted && sameDocument() && !tab.cdp.getPendingDialog() && Date.now() < hoverDeadline) {
            const sample = await sampleUi(opts.probe, hoverDeadline)
            if (sample && hasHoverReveal(beforeUi.state, sample.state)) break
            if (sample && sample.state.expandedCount > beforeUi.state.expandedCount)
              await advanceBackgroundRendering(tab, hoverDeadline)
            const remaining = hoverDeadline - Date.now()
            if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, Math.min(40, remaining)))
          }
        }
        const captureAfterAction = () =>
          readAfterOperation(
            tab,
            owner,
            opts?.readAfter,
            Math.min(deadline, Date.now() + 10_000),
            signal,
            wait?.status === 'matched' ? wait.documentId : undefined,
          )
        let read = await captureAfterAction()
        if (
          !wait &&
          opts?.readAfter &&
          read.snapshot?.documentId === documentId &&
          sameDocument() &&
          routeRequestSince !== undefined &&
          Date.now() < routeDeadline &&
          !collector.length &&
          !tab.cdp.getPendingDialog() &&
          tab.cdp.hasRouteDataRequestSince(routeRequestSince, url)
        ) {
          await observeNavigation(0)
          if (!sameDocument()) read = await captureAfterAction()
        }
        const contentDocument = read.snapshot?.documentId ?? tab.state.documentId
        const content = read.snapshot
          ? { state: read.snapshot.contentState, signals: read.snapshot.contentSignals ?? [] }
          : await observedContent(tab, deadline)
        const finalUi = await sampleUi(opts?.probe)
        assertSignal()
        syncTabLiveState(tab)
        const afterDocument = tab.state.documentId
        const navigated =
          tab.navigation.committed &&
          !tab.state.error &&
          (afterDocument !== documentId || navigationKey(tab.state.url) !== navigationKey(url))
        const navigationPending =
          !navigated &&
          !tab.state.error &&
          ((!tab.navigation.committed && afterDocument !== documentId) ||
            (routeRequestSince !== undefined && tab.cdp.hasRouteDataRequestSince(routeRequestSince, url, true)))
        const dialog = tab.cdp.getPendingDialog()
        const ui = finalUi?.documentId === afterDocument && !dialog ? finalUi.state : undefined
        if (read.snapshot && read.snapshot.documentId !== afterDocument) read = snapshotUnavailable('document-changed')
        const effect = ui && beforeUi?.documentId === afterDocument ? uiEffect(beforeUi.state, ui) : undefined
        const observed = effect || navigated || navigationPending || Boolean(dialog) !== hadDialog || collector.length
        const delivery = extra.delivery ?? (observed ? 'delivered_verified' : 'delivered_unverified')
        const overlays =
          ui?.overlays ?? read.snapshot?.overlays?.map(({ text: _text, elementIds: _ids, ...summary }) => summary)
        let hint: string | undefined
        const beforeViewport = beforeUi?.state.visibleRect
        const afterViewport = finalUi?.documentId === afterDocument ? finalUi.state.visibleRect : undefined
        const blockingOverlay = overlays?.find((overlay) => overlay.blocksPage)
        if (navigated && blockingOverlay) {
          hint = '页面已跳转，网页弹层仍遮挡正文。'
          if (blockingOverlay.id) hint += '可将弹层 ID 传给 browser.closeOverlay 并检查关闭结果。'
        } else if (wait?.status === 'timed-out') {
          hint = '等待预算已用完。请先读取当前网页或调整条件，再决定是否继续操作。'
        } else if (navigationPending) {
          hint = '正在等待导航或路由请求完成。'
        } else if (extra.mayNavigate && !navigated && !wait && !collector.length && !dialog && !tab.state.error) {
          hint = '操作已发送，尚未观察到导航。可用 browser.waitFor 的 url 条件确认目标网址。'
        } else if (delivery === 'delivered_unverified') {
          hint = '操作已发送。可用 waitFor 验证预期变化，或读取当前网页。'
        }
        publish(tab)
        return {
          tabId,
          documentId: afterDocument,
          delivery,
          url: systemMetadataUrl(tab.state.url),
          title: tab.state.title.slice(0, 512),
          loading: tab.state.loading,
          documentProgress: documentProgress(tab),
          contentState: dialog || contentDocument !== afterDocument ? 'unknown' : content.state,
          contentSignals: dialog || contentDocument !== afterDocument ? [] : content.signals,
          navigated,
          ...(navigationPending ? { navigationPending } : {}),
          ...(wait ? { wait } : {}),
          ...(afterDocument !== documentId ? { previousDocumentId: documentId } : {}),
          ...(collector.length ? { openedTabs: collector } : {}),
          ...(dialog ? { dialog } : {}),
          ...(extra.scroll ? { scroll: extra.scroll } : {}),
          ...(beforeViewport && afterViewport && !samePixelGeometry(beforeViewport, afterViewport)
            ? { viewportChange: { before: beforeViewport, after: afterViewport } }
            : {}),
          ...(effect ? { effect } : {}),
          ...(ui?.focus ? { focus: ui.focus } : {}),
          ...(ui?.activeDescendant ? { activeDescendant: ui.activeDescendant } : {}),
          ...(overlays?.length ? { overlays } : {}),
          ...(hint ? { hint } : {}),
          ...read,
        }
      } finally {
        if (tab.popupCollector === collector) tab.popupCollector = undefined
      }
    }

    if (operation === 'click' || operation === 'dblclick' || operation === 'hover') {
      const target = input[2] as BrowserAgentTarget
      const opts = (input[3] as BrowserClickOptions | undefined) ?? {}
      const hover = operation === 'hover'
      actionWaitOptions(opts)
      const hoverTarget = hover ? await resolvePoint(target) : undefined
      return withPopupTracking(
        async () => {
          const resolved = hoverTarget ?? (await resolvePoint(target))
          assertSignal()
          assertDocument(documentId)
          const visualRect = resolved.meta?.rect
            ? {
                x: resolved.meta.rect.x + (resolved.input.x - resolved.point.x),
                y: resolved.meta.rect.y + (resolved.input.y - resolved.point.y),
                width: resolved.meta.rect.width,
                height: resolved.meta.rect.height,
              }
            : undefined
          pushAgentTarget(
            tab,
            operation,
            { x: resolved.input.x, y: resolved.input.y, rect: visualRect },
            hover ? 'hover' : operation === 'dblclick' ? 'dblclick' : 'click',
          )
          if (hover) {
            await withCdpInput(tab, () => tab.cdp.dispatchHover(pageDeadline, resolved.input.x, resolved.input.y))
          } else {
            const elementId = resolved.meta?.elementId
            await withCdpInput(tab, () =>
              tab.cdp.dispatchClick(pageDeadline, resolved.input.x, resolved.input.y, {
                button: opts.button,
                clickCount: operation === 'dblclick' ? 2 : opts.clickCount,
                modifiers: opts.modifiers,
                verifyTarget: elementId
                  ? async (send) => {
                      const viewport = await readVisualViewport(send)
                      assertSignal()
                      assertDocument(documentId)
                      await runBrowserAgentPage(web, documentId, url, pageDeadline, {
                        type: 'verifyPointer',
                        target: elementId,
                        point: { x: resolved.input.x + viewport.x, y: resolved.input.y + viewport.y },
                      })
                      assertSignal()
                      assertDocument(documentId)
                    }
                  : undefined,
              }),
            )
            return {
              mayNavigate: resolved.meta?.mayNavigate && !opts.modifiers?.length && (opts.button ?? 'left') === 'left',
            }
          }
        },
        {
          ...opts,
          settleNavigation: !hover,
          observeClick: !hover,
          observeHover: hover,
          probe: {
            subject: hoverTarget?.meta?.elementId ?? target,
            ...(hoverTarget ? { hoverPoint: hoverTarget.point } : {}),
          },
        },
      )
    }

    if (operation === 'drag') {
      const fromTarget = input[2] as BrowserAgentTarget
      const toTarget = input[3] as BrowserAgentTarget
      return withPopupTracking(async () => {
        const from = await resolvePoint(fromTarget)
        const to = await resolvePoint(toTarget)
        assertSignal()
        pushAgentTarget(
          tab,
          'drag',
          { x: to.input.x, y: to.input.y, from: { x: from.input.x, y: from.input.y } },
          'drag',
        )
        await withCdpInput(tab, () =>
          tab.cdp.dispatchDrag(pageDeadline, from.input.x, from.input.y, to.input.x, to.input.y),
        )
      })
    }

    if (operation === 'input') {
      const target = input[2] as BrowserAgentTarget
      const text = input[3] as string
      const opts = (input[4] as (BrowserActionOptions & { mode?: 'replace' | 'append' | 'type' }) | undefined) ?? {}
      const mode = opts.mode ?? 'replace'
      return withPopupTracking(async () => {
        const axId = getCrossOriginId(target)
        if (isPointTarget(target) || axId) {
          const resolved = await resolvePoint(target, false, 'input')
          pushAgentTarget(tab, 'input', { x: resolved.input.x, y: resolved.input.y }, 'input')
          await withCdpInput(tab, async () => {
            if (resolved.backendDOMNodeId)
              await tab.cdp.focusBackendNode(pageDeadline, resolved.backendDOMNodeId, resolved.sessionId)
            else await tab.cdp.dispatchClick(pageDeadline, resolved.input.x, resolved.input.y)
            await tab.cdp.insertText(pageDeadline, text, mode)
          })
          return
        }
        const prepared = await runBrowserAgentPage(web, documentId, url, pageDeadline, {
          type: 'prepareInput',
          target,
          mode,
          text,
        })
        assertSignal()
        pushAgentTarget(tab, 'input', { x: prepared.x, y: prepared.y, rect: prepared.rect }, 'input')
        if (!prepared.fallbackApplied) {
          await withCdpInput(tab, () => tab.cdp.insertText(pageDeadline, text, mode))
        }
      }, opts)
    }

    if (operation === 'paste') {
      const target = input[2] as BrowserAgentTarget | null
      const payload = input[3] as { text: string; html?: string }
      const opts = input[4] as BrowserActionOptions | undefined
      return withPopupTracking(async () => {
        if (target && (isPointTarget(target) || getCrossOriginId(target))) {
          const resolved = await resolvePoint(target, false, 'input')
          pushAgentTarget(tab, 'paste', { x: resolved.input.x, y: resolved.input.y }, 'input')
          await withCdpInput(tab, async () => {
            if (resolved.backendDOMNodeId)
              await tab.cdp.focusBackendNode(pageDeadline, resolved.backendDOMNodeId, resolved.sessionId)
            else await tab.cdp.dispatchClick(pageDeadline, resolved.input.x, resolved.input.y)
            await tab.cdp.insertText(pageDeadline, payload.text, 'replace')
          })
          return
        }
        const domRes = await runBrowserAgentPage(web, documentId, url, pageDeadline, {
          type: 'pasteDom',
          target: target as BrowserAgentSelectorTarget | null,
          text: payload.text,
          html: payload.html,
        })
        if (domRes.x !== undefined && domRes.y !== undefined) {
          pushAgentTarget(tab, 'paste', { x: domRes.x, y: domRes.y, rect: domRes.rect }, 'input')
        }
        if (!domRes.handled) {
          await withCdpInput(tab, () => tab.cdp.insertText(pageDeadline, payload.text, 'replace'))
        }
      }, opts)
    }

    if (operation === 'press') {
      const target = input[2] as BrowserAgentTarget | null
      const key = input[3] as string
      const opts = input[4] as BrowserActionOptions | undefined
      const enter = /^(?:enter|return)$/i.test(key)
      return withPopupTracking(
        async (before) => {
          let beforeKey: ((send: CdpSend) => Promise<void>) | undefined
          if (target !== null) {
            const axId = getCrossOriginId(target)
            if (isPointTarget(target) || axId) {
              const resolved = await resolvePoint(target, false, 'click')
              pushAgentTarget(tab, 'press', { x: resolved.input.x, y: resolved.input.y }, 'move')
              beforeKey = async (send) => {
                if (resolved.backendDOMNodeId)
                  await tab.cdp.focusBackendNodeWithSend(send, resolved.backendDOMNodeId, resolved.sessionId)
                else await tab.cdp.clickWithSend(send, resolved.input.x, resolved.input.y)
              }
            } else {
              beforeKey = async () => {
                const focused = await runBrowserAgentPage(web, documentId, url, pageDeadline, {
                  type: 'focus',
                  target: target as BrowserAgentSelectorTarget,
                })
                if (focused?.x !== undefined && focused?.y !== undefined) {
                  pushAgentTarget(tab, 'press', { x: focused.x, y: focused.y, rect: focused.rect }, 'move')
                }
              }
            }
          }
          await withCdpInput(tab, () => tab.cdp.dispatchKeyChord(pageDeadline, key, beforeKey))
          return { enter, mayNavigate: before?.mayNavigateWithEnter }
        },
        {
          ...opts,
          settleNavigation: true,
          probe: { ...(target !== null ? { subject: target } : {}), observeEnter: enter && !opts?.waitFor },
        },
      )
    }

    if (operation === 'select') {
      const target = input[2] as BrowserAgentSelectorTarget
      const option = input[3] as BrowserSelectOption
      const opts = input[4] as BrowserActionOptions | undefined
      if (isPointTarget(target) || getCrossOriginId(target)) {
        throw new SystemReadError('invalid-input', 'select 请传入主文档或同源帧的原生下拉控件选择器')
      }
      return withPopupTracking(
        async () => {
          const selected = await runBrowserAgentPage(web, documentId, url, pageDeadline, {
            type: 'select',
            target,
            option,
          })
          if (selected.x !== undefined && selected.y !== undefined) {
            pushAgentTarget(tab, 'select', { x: selected.x, y: selected.y, rect: selected.rect }, 'click')
          }
          return { delivery: selected.changed ? 'delivered_verified' : 'not_needed' }
        },
        { ...opts, settleNavigation: true },
      )
    }

    if (operation === 'scroll') {
      const scrollInput = input[2] as BrowserScrollInput
      const opts = typeof scrollInput === 'number' ? { deltaY: scrollInput } : scrollInput
      const deltaX = opts.deltaX ?? 0
      const deltaY = opts.deltaY ?? 0
      if (isPointTarget(opts.target)) {
        const point = await pointForInput(opts.target)
        assertSignal()
        pushAgentTarget(tab, 'scroll', { x: point.x, y: point.y }, 'scroll')
        await withCdpInput(tab, () => tab.cdp.dispatchWheel(pageDeadline, point.x, point.y, deltaX, deltaY))
        return { tabId, documentId, delivery: 'delivered_unverified' } satisfies BrowserActionReceipt
      }
      pushAgentTarget(tab, 'scroll', undefined, 'scroll')
      await advanceBackgroundRendering(tab, pageDeadline)
      assertSignal()
      assertDocument(documentId)
      const { changed, ...scroll } = await runBrowserAgentPage(web, documentId, url, pageDeadline, {
        type: 'scroll',
        deltaX,
        deltaY,
        to: opts.to,
        target: opts.target,
      })
      if (!changed || !sameDocument())
        return { tabId, documentId, delivery: changed ? 'delivered_verified' : 'not_needed', scroll }
      await advanceBackgroundRendering(tab, pageDeadline)
      const settled = await runBrowserAgentPage(web, documentId, url, pageDeadline, {
        type: 'scroll',
        deltaX: 0,
        deltaY: 0,
        target: opts.target,
      }).catch(() => undefined)
      return {
        tabId,
        documentId,
        delivery: 'delivered_verified',
        scroll: settled ? { x: settled.x, y: settled.y } : scroll,
      }
    }

    if (operation === 'scrollIntoView') {
      const target = input[2] as BrowserAgentSelectorTarget
      if (getCrossOriginId(target))
        throw new SystemReadError('not-supported', 'scrollIntoView 支持主文档和同源子帧中的目标')
      await advanceBackgroundRendering(tab, pageDeadline)
      assertSignal()
      assertDocument(documentId)
      const { changed, ...result } = await runBrowserAgentPage(web, documentId, url, pageDeadline, {
        type: 'scrollIntoView',
        target,
        options: input[3] as BrowserScrollIntoViewOptions | undefined,
      })
      assertSignal()
      assertDocument(documentId)
      if (result.rect) {
        pushAgentTarget(
          tab,
          'scrollIntoView',
          { x: result.rect.x + result.rect.width / 2, y: result.rect.y + result.rect.height / 2, rect: result.rect },
          'move',
        )
      }
      return {
        tabId,
        documentId,
        delivery: changed ? 'delivered_verified' : 'not_needed',
        ...result,
      } satisfies BrowserActionReceipt
    }

    if (operation === 'upload') {
      const target = input[2] as BrowserAgentTarget
      const prepared = input[3] as BrowserPreparedUploadFile[]
      if (!Array.isArray(prepared) || !prepared.length) throw new SystemReadError('invalid-input', '缺少待上传文件')
      const dir = path.join(tmpdir(), `pi-meme-upload-${randomUUID()}`)
      await mkdir(dir, { recursive: true, mode: 0o700 })
      tab.uploadTempDirs.push(dir)
      const tempPaths: string[] = []
      const usedNames = new Set<string>()
      for (const file of prepared) {
        let base = path.basename(file.name) || 'upload.bin'
        if (usedNames.has(base)) base = `${tempPaths.length}-${base}`
        usedNames.add(base)
        const dest = path.join(dir, base)
        await writeFile(dest, Buffer.from(file.dataBase64, 'base64'), { mode: 0o600 })
        tempPaths.push(dest)
      }
      return withPopupTracking(async () => {
        const resolved = await resolvePoint(target, true)
        pushAgentTarget(tab, 'upload', { x: resolved.input.x, y: resolved.input.y }, 'click')
        if (resolved.meta?.isFileInput && resolved.meta.fileSelector) {
          const marker = resolved.meta.fileSelector
          try {
            const applied = await tab.cdp.setFilesOnMarker(pageDeadline, marker, tempPaths)
            if (!applied) throw new SystemReadError('not-found', '未能定位到文件输入控件')
          } finally {
            await runBrowserAgentPage(web, documentId, url, pageDeadline, {
              type: 'clearFileMarker',
              marker,
            }).catch(() => {})
          }
          return
        }
        await withCdpInput(tab, () =>
          tab.cdp.withInterceptedFileChooser(pageDeadline, tempPaths, () =>
            tab.cdp.dispatchClick(pageDeadline, resolved.input.x, resolved.input.y),
          ),
        )
      })
    }

    if (operation === 'evaluate' || operation === 'fetch') {
      if (operation === 'evaluate') {
        const expression = input[2] as string
        const value = await tab.cdp.evaluateInMainWorld(pageDeadline, expression, input[3])
        return { tabId, documentId, result: value }
      }
      const fetchUrl = input[2] as string
      const opts =
        (input[3] as
          { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number } | undefined) ?? {}
      const parsed = URL.parse(fetchUrl, url)
      if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) {
        throw new SystemReadError('invalid-input', 'fetch 仅支持 HTTP(S) 或同源相对路径')
      }
      const timeoutMs = Math.min(20_000, Math.max(100, opts.timeoutMs ?? 10_000))
      const fetchExpr = `async (args) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), args.timeoutMs);
        try {
          const res = await window.fetch(args.url, {
            method: args.method || 'GET',
            headers: args.headers,
            body: args.body,
            signal: controller.signal,
          });
          const headers = {};
          res.headers.forEach((v, k) => {
            if (k.toLowerCase() !== 'set-cookie') headers[k] = v;
          });
          const raw = await res.text();
          const maxChars = 32000;
          return {
            ok: res.ok,
            status: res.status,
            statusText: res.statusText,
            url: res.url,
            headers,
            body: raw.slice(0, maxChars),
            truncated: raw.length > maxChars,
          };
        } finally {
          clearTimeout(timer);
        }
      }`
      const fetchResult = (await tab.cdp.evaluateInMainWorld(
        Math.max(pageDeadline, Date.now() + timeoutMs + 2000),
        fetchExpr,
        {
          url: fetchUrl,
          method: opts.method ?? 'GET',
          headers: opts.headers,
          body: opts.body,
          timeoutMs,
        },
      )) as {
        ok: boolean
        status: number
        statusText: string
        url: string
        headers: Record<string, string>
        body: string
        truncated: boolean
      }
      return {
        ...fetchResult,
        url: systemMetadataUrl(String(fetchResult?.url ?? '')),
      }
    }

    throw new SystemReadError('not-supported', `未知的网页操作：${operation}`)
  }

  ipcMain.handle('browser:call', async (event, method: string, args: unknown[]) => {
    trusted(event)
    if (!Array.isArray(args)) throw new Error('浏览器调用参数无效')
    switch (method) {
      case 'stopAgent': {
        const [owner, tabId] = args as [string, string]
        const tab = tabs.get(tabId)
        if (tab && tab.state.owner === owner) {
          abortAllAgentOps(tab, true)
        }
        return
      }
      case 'resolveHandOff': {
        const [owner, tabId] = args as [string, string]
        const tab = tabs.get(tabId)
        if (tab && tab.state.owner === owner) {
          tab.agentHandoff = undefined
          emit({ type: 'agent-handoff-clear', owner, tabId })
          syncPersistentOverlays(tab, { instantHide: true })
        }
        return
      }
      case 'agentState': {
        const [owner, tabId] = args as [string, string]
        const tab = tabs.get(tabId)
        if (!tab || tab.state.owner !== owner) return { activity: null, handoff: null }
        return {
          activity: tab.agentActivity ?? null,
          handoff: tab.agentHandoff ?? null,
        }
      }
      case 'agent': {
        const [owner, operation, input, requestedDeadline] = args
        if (typeof owner !== 'string' || typeof operation !== 'string' || !Array.isArray(input))
          throw new Error('网页操作参数无效')
        const name = `browser.${operation}`
        const definition = agentDefinitions.get(name)
        const structured =
          Boolean(definition) ||
          browserClientReadNames.includes(name) ||
          ['screenshot', 'open', 'navigate', 'close', 'list'].includes(operation)
        try {
          if (
            requestedDeadline !== undefined &&
            (typeof requestedDeadline !== 'number' || !Number.isFinite(requestedDeadline))
          )
            throw new SystemReadError('invalid-input', '网页操作截止时间无效')
          const deadline = Math.min(
            typeof requestedDeadline === 'number' ? requestedDeadline : Infinity,
            Date.now() + (browserOperationsWithWait.has(name) ? 55_000 : 28_000),
          )
          const assertDeadline = () => {
            if (Date.now() >= deadline) throw new SystemReadError('timeout', '网页操作已过期')
          }
          assertDeadline()
          if (definition && operation !== 'upload' && operation !== 'downloads.saveToWorkspace') {
            const inputSchema = operation === 'waitFor' ? browserWaitInputSchemaForArgs(input) : definition.inputSchema
            validateReadArguments(inputSchema, input, {
              operation: name,
              parameters: definition.parameters,
              examples: definition.examples,
            })
          }
          if (operation === 'open') {
            validateReadArguments(browserOpenInputSchema, input, {
              operation: 'browser.open',
              parameters: '[url,{waitUntil?,timeoutMs?,waitFor?,readAfter?}?]',
              examples: ['["https://example.com"]', '["https://example.com",{"readAfter":{"format":"tree"}}]'],
            })
          }
          if (operation === 'navigate') {
            validateReadArguments(browserNavigateInputSchema, input, {
              operation: 'browser.navigate',
              parameters: '[tabId,url,{waitUntil?,timeoutMs?,waitFor?,readAfter?}?]',
              examples: ['["tab-1","https://example.com"]', '["tab-1","https://example.com",{"readAfter":true}]'],
            })
          }
          if (
            [
              'settings.get',
              'history.list',
              'downloads.list',
              'downloads.get',
              'permissions.list',
              'data.status',
            ].includes(operation)
          ) {
            const profile = await refresh()
            const scope = { kind: 'client-browser-profile', shared: true }
            if (operation === 'settings.get') {
              const { downloadDirectory, ...settings } = profile.settings
              return { scope, settings, hasDownloadDirectory: Boolean(downloadDirectory) }
            }
            if (operation === 'data.status')
              return {
                scope,
                historyCount: profile.history.length,
                downloadCount: profile.downloads.length,
                permissionCount: profile.permissions.length,
                activeDownloads: activeDownloads.size,
                cacheBytes: await guestSession.getCacheSize(),
                websiteStorage: 'not-inspected',
                cookies: 'not-inspected',
              }
            const download = (item: BrowserSnapshot['downloads'][number]) => ({
              id: item.id,
              url: systemMetadataUrl(item.url),
              name: item.name,
              received: item.received,
              total: item.total,
              state: item.state,
              createdAt: item.createdAt,
            })
            if (operation === 'downloads.get') {
              if (typeof input[0] !== 'string') throw new SystemReadError('invalid-input', '下载标识无效')
              const item = profile.downloads.find((item) => item.id === input[0])
              if (!item) throw new SystemReadError('not-found', '下载记录不存在')
              return { scope, download: download(item) }
            }
            const query = clientReadPage(input[0]).query.toLowerCase()
            const items =
              operation === 'history.list'
                ? profile.history.map(({ id, url, title, visitedAt, visitCount }) => ({
                    id,
                    url: systemMetadataUrl(url),
                    title,
                    visitedAt,
                    visitCount,
                  }))
                : operation === 'downloads.list'
                  ? profile.downloads.map(download)
                  : profile.permissions.map((item) => ({ ...item, origin: systemMetadataUrl(item.origin) }))
            return {
              scope,
              ...clientReadList(
                items.filter((item) => JSON.stringify(item).toLowerCase().includes(query)),
                input[0],
                operation,
              ),
            }
          }
          if (operation === 'downloads.saveToWorkspace') {
            if (typeof input[0] !== 'string') throw new SystemReadError('invalid-input', '下载标识无效')
            const item = (await refresh()).downloads.find((value) => value.id === input[0])
            if (!item) throw new SystemReadError('not-found', '下载记录不存在')
            if (item.state !== 'completed' || !path.isAbsolute(item.path))
              throw new SystemReadError('not-loaded', '文件尚未下载完成')
            const statInfo = await lstat(item.path).catch(() => undefined)
            if (!statInfo || statInfo.isSymbolicLink() || !statInfo.isFile())
              throw new SystemReadError('not-found', '已下载的文件不存在或不可读取')
            if (statInfo.size > 16 * 1024 * 1024)
              throw new SystemReadError('invalid-input', '下载文件超过 16 MiB 保存上限')
            const handle = await open(item.path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
            try {
              const buf = Buffer.alloc(statInfo.size)
              let offset = 0
              while (offset < buf.length) {
                const { bytesRead } = await handle.read(buf, offset, buf.length - offset, offset)
                if (!bytesRead) break
                offset += bytesRead
              }
              return { name: item.name, size: offset, dataBase64: buf.subarray(0, offset).toString('base64') }
            } finally {
              await handle.close()
            }
          }
          if (operation === 'annotations.image') {
            if (typeof input[0] !== 'string') throw new SystemReadError('invalid-input', '批注标识无效')
            return await options.rpc('browser:annotation-image', [owner, input[0]])
          }
          if (['list', 'workspace', 'annotations.list', 'annotations.get'].includes(operation)) {
            const workspace = await options.rpc<BrowserWorkspaceMetadata>('browser:peek-workspace', [owner])
            const tabMetadata = (item: BrowserTab): BrowserAgentTabSummary => {
              const live = tabs.get(item.id)
              return live?.state.owner === owner
                ? {
                    ...agentTabMetadata(live.state),
                    active: live === visible,
                    visible: live === visible && live.view.getVisible(),
                    documentProgress: documentProgress(live),
                  }
                : { ...agentTabMetadata(item), active: false, visible: false }
            }
            if (operation === 'list') return workspace.tabs.map(tabMetadata)
            if (operation === 'workspace')
              return {
                tabs: workspace.tabs.map(tabMetadata),
                annotationCount: workspace.annotations.length,
                editor: workspace.editor
                  ? {
                      id: workspace.editor.id,
                      tabId: workspace.editor.tabId,
                      kind: workspace.editor.kind,
                      hasImage: workspace.editor.hasImage,
                      hasComment: Boolean(workspace.editor.comment),
                    }
                  : undefined,
              }
            if (operation === 'annotations.list')
              return clientReadList(
                workspace.annotations.map((item) => ({
                  id: item.id,
                  tabId: item.tabId,
                  documentId: item.documentId,
                  kind: item.kind,
                  title: item.title,
                  url: systemMetadataUrl(item.url),
                  capturedAt: item.capturedAt,
                  comment: item.comment.slice(0, 500),
                  hasImage: item.hasImage,
                })),
                input[0],
                `${operation}:${owner}`,
              )
            if (typeof input[0] !== 'string') throw new SystemReadError('invalid-input', '批注标识无效')
            const item = workspace.annotations.find((item) => item.id === input[0])
            if (!item) throw new SystemReadError('not-found', '当前会话中不存在此批注')
            const record = {
              ...item,
              url: systemMetadataUrl(item.url),
              frameUrl: item.frameUrl ? systemMetadataUrl(item.frameUrl) : undefined,
            }
            const query = readRecord(input[1], ['offset', 'limit', 'revision'])
            return { id: item.id, format: 'application/json', ...readText(JSON.stringify(record), query) }
          }
          if (operation === 'open') {
            const navOpts = (input[1] as BrowserNavigationOptions | undefined) ?? {}
            actionWaitOptions(navOpts)
            const workspace = await options.rpc<BrowserWorkspace>('browser:workspace', [owner])
            assertDeadline()
            const created = await makeTab(owner, randomUUID(), input[0] as string, { deferLoad: true })
            await options.rpc('browser:save-workspace', [owner, { ...workspace, tabs: [...workspace.tabs, created] }])
            const opened = tabs.get(created.id)
            if (opened) {
              touchAgentKeepAlive(opened, navOpts.waitFor ? Math.max(30_000, deadline - Date.now()) : undefined)
              const controller = new AbortController()
              const opId = randomUUID()
              opened.agentOps.set(opId, { id: opId, operation: 'open', controller, isWrite: true, visual: true })
              if (opened.agentGraceTimer) {
                clearTimeout(opened.agentGraceTimer)
                opened.agentGraceTimer = undefined
              }
              opened.agentActivity = {
                active: true,
                phase: 'active',
                operation: 'open',
                label: operationLabel('open'),
                seq: ++opened.agentSeq,
                taskTitle: opened.agentTaskTitle,
              }
              emitAgentActivity(opened)
              if (visible === opened) syncPersistentOverlays(opened)
              try {
                const prevDocId = opened.state.documentId
                const prevUrl = opened.state.url
                const prevInPageAt = opened.inPageNavigatedAt
                void liveWeb(opened.view)
                  ?.loadURL(opened.state.url)
                  .catch(() => {})
                await waitForNavigationSettle(opened, {
                  prevDocId,
                  prevUrl,
                  prevInPageAt,
                  waitUntil: navOpts.waitUntil,
                  timeoutMs: navOpts.timeoutMs,
                  deadline,
                  signal: controller.signal,
                })
                emit({ type: 'tab', tab: { ...opened.state } })
                return await finishNavigation(opened, owner, navOpts, deadline, controller.signal)
              } finally {
                opened.agentOps.delete(opId)
                if (!hasVisualAgentOp(opened) && opened.agentActivity?.active) {
                  if (opened.agentOwnerRunning && !opened.agentHandoff) {
                    opened.agentActivity = {
                      ...opened.agentActivity,
                      active: true,
                      phase: 'thinking',
                      gesture: undefined,
                    }
                    emitAgentActivity(opened)
                    opened.agentGraceTimer = setTimeout(() => {
                      opened.agentGraceTimer = undefined
                      if (!hasVisualAgentOp(opened)) clearAgentOverlay(opened, false)
                    }, 8000)
                  } else {
                    clearAgentOverlay(opened, false)
                  }
                }
              }
            }
            emit({ type: 'tab', tab: created })
            return agentTabMetadata(created)
          }
          if (typeof input[0] !== 'string') throw new SystemReadError('invalid-input', '网页标签标识无效')
          const tab = tabs.get(input[0])
          const web = tab ? liveWeb(tab.view) : undefined
          if (!tab || tab.state.owner !== owner || !web)
            throw new SystemReadError('not-found', '网页未加载、已关闭或不属于此会话')
          if (operation === 'close') {
            const workspace = await options.rpc<BrowserWorkspace>('browser:workspace', [owner])
            assertDeadline()
            await options.rpc('browser:save-workspace', [
              owner,
              { ...workspace, tabs: workspace.tabs.filter((item) => item.id !== tab.state.id) },
            ])
            if (visible === tab) {
              visible = undefined
              closeOverlays()
              hidePersistentOverlays()
            }
            attachedWindow?.contentView.removeChildView(tab.view)
            cleanupTab(tab)
            web.close()
            tabs.delete(tab.state.id)
            emit({ type: 'tab-closed', owner, id: tab.state.id })
            return { closed: true }
          }
          if (operation === 'screenshot') {
            validateReadArguments(browserScreenshotInputSchema, input, { parameters: browserScreenshotParameters })
            const shotOpId = randomUUID()
            const shotController = new AbortController()
            tab.agentOps.set(shotOpId, {
              id: shotOpId,
              operation: 'screenshot',
              controller: shotController,
              isWrite: false,
              visual: true,
            })
            if (tab.agentGraceTimer) {
              clearTimeout(tab.agentGraceTimer)
              tab.agentGraceTimer = undefined
            }
            if (tab.enabled) await setEnabled(tab, false)
            tab.agentActivity = {
              ...(tab.agentActivity ?? { active: true }),
              active: true,
              phase: 'active',
              operation: 'screenshot',
              label: operationLabel('screenshot'),
              gesture: undefined,
              seq: ++tab.agentSeq,
              taskTitle: tab.agentTaskTitle,
            }
            emitAgentActivity(tab)
            if (visible === tab) syncPersistentOverlays(tab)
            try {
              return await captureAgentScreenshot(
                tab,
                owner,
                input[1] as BrowserScreenshotOptions | undefined,
                deadline,
              )
            } finally {
              tab.agentOps.delete(shotOpId)
              if (!hasVisualAgentOp(tab) && tab.agentActivity?.active) {
                if (tab.agentOwnerRunning && !tab.agentHandoff) {
                  tab.agentActivity = {
                    ...tab.agentActivity,
                    active: true,
                    phase: 'thinking',
                    gesture: undefined,
                  }
                  emitAgentActivity(tab)
                  tab.agentGraceTimer = setTimeout(() => {
                    tab.agentGraceTimer = undefined
                    if (!hasVisualAgentOp(tab)) clearAgentOverlay(tab, false)
                  }, 8000)
                } else {
                  clearAgentOverlay(tab, false)
                }
              }
            }
          }

          touchAgentKeepAlive(tab, operation === 'batch' ? Math.max(30_000, deadline - Date.now()) : undefined)
          const isWrite = operation === 'navigate' || Boolean(definition?.write)
          const isVisual = isVisualAgentOperation(operation)
          const opId = randomUUID()
          const controller = new AbortController()
          tab.agentOps.set(opId, { id: opId, operation, controller, isWrite, visual: isVisual })
          if (isVisual) {
            if (tab.agentGraceTimer) {
              clearTimeout(tab.agentGraceTimer)
              tab.agentGraceTimer = undefined
            }
            if (tab.agentHandoff) {
              tab.agentHandoff = undefined
              emit({ type: 'agent-handoff-clear', owner, tabId: tab.state.id })
            }
            if (tab.enabled) await setEnabled(tab, false)
            tab.agentActivity = {
              ...(tab.agentActivity ?? { active: true }),
              active: true,
              phase: 'active',
              operation,
              label: operationLabel(operation),
              gesture: undefined,
              seq: ++tab.agentSeq,
              taskTitle: tab.agentTaskTitle,
            }
            emitAgentActivity(tab)
            if (visible === tab) syncPersistentOverlays(tab)
          }
          try {
            if (operation === 'batch') {
              const steps = input[1] as BrowserBatchStep[]
              const opts =
                (input[2] as { stopOnError?: boolean; readAfter?: BrowserActionOptions['readAfter'] } | undefined) ?? {}
              const stopOnError = opts.stopOnError !== false
              const results: BrowserBatchResult[] = []
              let stoppedReason: string | undefined
              let expectedDoc = tab.state.documentId
              for (const step of steps) {
                if (step.op === 'waitFor') validateWaitCondition(step.condition)
                if (step.op === 'click') actionWaitOptions(step.options)
              }

              for (let index = 0; index < Math.min(steps.length, browserBatchMaxSteps); index++) {
                if (controller.signal.aborted) {
                  stoppedReason = 'user-aborted'
                  break
                }
                const step = steps[index]
                const currentDoc = tab.state.documentId
                if (Date.now() >= deadline) {
                  stoppedReason = 'deadline-exceeded'
                  break
                }
                if (
                  currentDoc !== expectedDoc &&
                  !['waitFor', 'navigate', 'back', 'forward', 'reload', 'dialog'].includes(step.op)
                ) {
                  stoppedReason = 'document-changed'
                  break
                }
                if (tab.cdp.getPendingDialog() && step.op !== 'dialog') {
                  stoppedReason = 'pending-dialog'
                  break
                }
                try {
                  let stepResult: unknown
                  if (isVisualAgentOperation(step.op)) {
                    pushAgentTarget(tab, step.op, undefined, undefined)
                  }
                  if (step.op === 'navigate' || step.op === 'back' || step.op === 'forward' || step.op === 'reload') {
                    stepResult = await executeTabOperation(
                      tab,
                      owner,
                      step.op,
                      step.op === 'navigate' ? [tab.state.id, step.url] : [tab.state.id],
                      deadline,
                      controller.signal,
                    )
                    expectedDoc = tab.state.documentId
                  } else if (step.op === 'dialog') {
                    stepResult = await executeTabOperation(
                      tab,
                      owner,
                      'dialog',
                      [tab.state.id, step.action, step.promptText],
                      deadline,
                      controller.signal,
                    )
                  } else if (step.op === 'waitFor') {
                    const wait = await waitInTab(tab, owner, step, deadline, controller.signal)
                    if (wait.status !== 'matched') {
                      results.push({
                        index,
                        op: step.op,
                        ok: false,
                        result: wait,
                        error: wait.status === 'timed-out' ? '等待条件超时' : '等待已中断',
                      })
                      if (wait.status === 'interrupted' || stopOnError) {
                        stoppedReason = wait.status === 'interrupted' ? wait.reason : 'wait-timed-out'
                        break
                      }
                      continue
                    }
                    expectedDoc = wait.documentId
                    stepResult = wait
                  } else {
                    const stepArgs: Record<string, unknown[]> = {
                      click: [
                        tab.state.id,
                        currentDoc,
                        (step as Extract<BrowserBatchStep, { op: 'click' }>).target,
                        (step as Extract<BrowserBatchStep, { op: 'click' }>).options,
                      ],
                      dblclick: [
                        tab.state.id,
                        currentDoc,
                        (step as Extract<BrowserBatchStep, { op: 'dblclick' }>).target,
                      ],
                      hover: [tab.state.id, currentDoc, (step as Extract<BrowserBatchStep, { op: 'hover' }>).target],
                      drag: [
                        tab.state.id,
                        currentDoc,
                        (step as Extract<BrowserBatchStep, { op: 'drag' }>).from,
                        (step as Extract<BrowserBatchStep, { op: 'drag' }>).to,
                      ],
                      input: [
                        tab.state.id,
                        currentDoc,
                        (step as Extract<BrowserBatchStep, { op: 'input' }>).target,
                        (step as Extract<BrowserBatchStep, { op: 'input' }>).text,
                        { mode: (step as Extract<BrowserBatchStep, { op: 'input' }>).mode },
                      ],
                      paste: [
                        tab.state.id,
                        currentDoc,
                        (step as Extract<BrowserBatchStep, { op: 'paste' }>).target ?? null,
                        {
                          text: (step as Extract<BrowserBatchStep, { op: 'paste' }>).text,
                          html: (step as Extract<BrowserBatchStep, { op: 'paste' }>).html,
                        },
                      ],
                      press: [
                        tab.state.id,
                        currentDoc,
                        (step as Extract<BrowserBatchStep, { op: 'press' }>).target ?? null,
                        (step as Extract<BrowserBatchStep, { op: 'press' }>).key,
                      ],
                      select: [
                        tab.state.id,
                        currentDoc,
                        (step as Extract<BrowserBatchStep, { op: 'select' }>).target,
                        (step as Extract<BrowserBatchStep, { op: 'select' }>).selection,
                      ],
                      scroll: [
                        tab.state.id,
                        currentDoc,
                        (step as Extract<BrowserBatchStep, { op: 'scroll' }>).delta !== undefined
                          ? (step as Extract<BrowserBatchStep, { op: 'scroll' }>).delta
                          : {
                              deltaX: (step as Extract<BrowserBatchStep, { op: 'scroll' }>).deltaX,
                              deltaY: (step as Extract<BrowserBatchStep, { op: 'scroll' }>).deltaY,
                              target: (step as Extract<BrowserBatchStep, { op: 'scroll' }>).target,
                              to: (step as Extract<BrowserBatchStep, { op: 'scroll' }>).to,
                            },
                      ],
                      scrollIntoView: [
                        tab.state.id,
                        currentDoc,
                        (step as Extract<BrowserBatchStep, { op: 'scrollIntoView' }>).target,
                        (step as Extract<BrowserBatchStep, { op: 'scrollIntoView' }>).options,
                      ],
                      closeOverlay: [
                        tab.state.id,
                        currentDoc,
                        (step as Extract<BrowserBatchStep, { op: 'closeOverlay' }>).overlayId,
                        (step as Extract<BrowserBatchStep, { op: 'closeOverlay' }>).options,
                      ],
                    }
                    stepResult = await executeTabOperation(
                      tab,
                      owner,
                      step.op,
                      stepArgs[step.op],
                      deadline,
                      controller.signal,
                    )
                  }
                  if (step.op === 'closeOverlay' && (stepResult as BrowserCloseOverlayResult).status === 'still-open') {
                    results.push({ index, op: step.op, ok: false, result: stepResult, error: '网页弹层仍处于打开状态' })
                    if (stopOnError) {
                      stoppedReason = 'overlay-still-open'
                      break
                    }
                    continue
                  }
                  const wait = (stepResult as BrowserActionReceipt | undefined)?.wait
                  if (wait && wait.status !== 'matched') {
                    results.push({
                      index,
                      op: step.op,
                      ok: false,
                      result: stepResult,
                      error: wait.status === 'timed-out' ? '等待条件超时' : '等待已中断',
                    })
                    if (wait.status === 'interrupted' || stopOnError) {
                      stoppedReason = wait.status === 'interrupted' ? wait.reason : 'wait-timed-out'
                      break
                    }
                    continue
                  }
                  if (wait) expectedDoc = wait.documentId
                  results.push({ index, op: step.op, ok: true, result: stepResult })
                } catch (cause) {
                  const message = cause instanceof Error ? cause.message : String(cause)
                  results.push({
                    index,
                    op: step.op,
                    ok: false,
                    error: message,
                    ...(cause instanceof SystemReadError ? { errorCode: cause.code, errorDetails: cause.details } : {}),
                  })
                  if (controller.signal.aborted || (cause instanceof SystemReadError && cause.code === 'cancelled')) {
                    stoppedReason = 'user-aborted'
                    break
                  }
                  if (stopOnError) {
                    stoppedReason = 'step-error'
                    break
                  }
                }
              }

              const read = await readAfterOperation(
                tab,
                owner,
                opts.readAfter,
                Math.min(deadline, Date.now() + 15_000),
                controller.signal,
              )
              return {
                tabId: tab.state.id,
                completedSteps: results.length,
                totalSteps: steps.length,
                results,
                ...(stoppedReason ? { stoppedReason } : {}),
                ...read,
              }
            }
            return await executeTabOperation(tab, owner, operation, input, deadline, controller.signal)
          } finally {
            tab.agentOps.delete(opId)
            if (isVisual) {
              const remainingVisual = [...tab.agentOps.values()].filter((entry) => entry.visual)
              if (remainingVisual.length > 0) {
                const latest = remainingVisual[remainingVisual.length - 1]
                tab.agentActivity = {
                  ...(tab.agentActivity ?? { active: true }),
                  active: true,
                  phase: 'active',
                  operation: latest.operation,
                  label: operationLabel(latest.operation),
                  gesture: undefined,
                }
                emitAgentActivity(tab)
                if (visible === tab) syncPersistentOverlays(tab)
              } else if (tab.agentHandoff) {
                clearAgentOverlay(tab, true)
                if (visible === tab) syncPersistentOverlays(tab)
              } else if (tab.agentOwnerRunning && tab.agentActivity?.active) {
                tab.agentActivity = {
                  ...(tab.agentActivity ?? { active: true }),
                  active: true,
                  phase: 'thinking',
                  gesture: undefined,
                }
                emitAgentActivity(tab)
                if (tab.agentGraceTimer) clearTimeout(tab.agentGraceTimer)
                tab.agentGraceTimer = setTimeout(() => {
                  tab.agentGraceTimer = undefined
                  if (!hasVisualAgentOp(tab)) clearAgentOverlay(tab, false)
                }, 8000)
              } else {
                clearAgentOverlay(tab, false)
              }
            }
          }
        } catch (cause) {
          if (!structured) throw cause
          return {
            type: 'browser-agent-read-error',
            errorCode: cause instanceof SystemReadError ? cause.code : 'internal-error',
            error: cause instanceof SystemReadError ? cause.message : '网页操作失败，请核对目标与浏览器状态',
            errorDetails: cause instanceof SystemReadError ? cause.details : undefined,
          }
        }
      }
      case 'snapshot':
        return refresh()
      case 'settings-page':
        emit({ type: 'settings' })
        return
      case 'settings':
        snapshot = await options.rpc('browser:settings', args)
        changed()
        return snapshot
      case 'permission':
        snapshot = await options.rpc('browser:permission', args)
        changed()
        return snapshot
      case 'workspace': {
        const owner = String(args[0])
        const config = snapshot ?? (await refresh())
        if (!visitedWorkspaces.has(owner) && !config.settings.restore)
          await options.rpc('browser:save-workspace', [owner, { tabs: [], annotations: [] }])
        visitedWorkspaces.add(owner)
        return options.rpc('browser:workspace', [owner])
      }
      case 'saveWorkspace':
        return options.rpc('browser:save-workspace', args)
      case 'rebind': {
        await options.rpc('browser:rebind', args)
        const from = String(args[0])
        const to = String(args[1])
        const meta = ownerAgentMeta.get(from)
        if (meta) {
          ownerAgentMeta.set(to, meta)
          ownerAgentMeta.delete(from)
        }
        for (const tab of tabs.values()) if (tab.state.owner === from) tab.state.owner = to
        return
      }
      case 'create':
        return makeTab(String(args[0]), String(args[1]), args[2] === undefined ? undefined : String(args[2]))
      case 'close': {
        const tab = tabs.get(String(args[0]))
        if (tab) {
          if (visible === tab) {
            visible = undefined
            closeOverlays()
            hidePersistentOverlays()
          }
          attachedWindow?.contentView.removeChildView(tab.view)
          cleanupTab(tab)
          liveWeb(tab.view)?.close()
          tabs.delete(tab.state.id)
        }
        return
      }
      case 'present': {
        const tab = tabs.get(String(args[0]))
        if (!tab) return null
        const bounds = args[1] as BrowserRect | null
        if (!bounds) {
          const capturePreview = visible === tab && args[4] !== false
          tab.bounds = undefined
          if (visible === tab) {
            closeOverlays()
            hidePersistentOverlays()
            visible = undefined
          }
          if (isKeepAliveEffective(tab)) {
            syncTabHosting(tab)
          } else {
            tab.view.webContents.setBackgroundThrottling(args[4] !== false)
            detachTabView(tab)
          }
          return capturePreview ? preview(tab) : null
        }
        if (
          ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) ||
          bounds.width < 1 ||
          bounds.height < 1
        )
          throw new Error('网页视图边界无效')
        const previousVisible = visible && visible !== tab ? visible : undefined
        if (visible !== tab) {
          closeOverlays()
          visible = tab
        }
        if (previousVisible) syncTabHosting(previousVisible)
        // Convert the host panel's CSS pixels to Electron DIPs, rounding each edge once.
        const rect = layoutRectInView(bounds, event.sender.getZoomFactor())
        const x = Math.round(rect.x)
        const y = Math.round(rect.y)
        tab.bounds = {
          x,
          y,
          width: Math.max(1, Math.round(rect.x + rect.width) - x),
          height: Math.max(1, Math.round(rect.y + rect.height) - y),
        }
        tab.lastViewport = {
          width: tab.bounds.width,
          height: tab.bounds.height,
        }
        lastPanelViewport = { ...tab.lastViewport }
        tab.theme = args[2] === 'light' ? 'light' : 'dark'
        const colors = args[3] as ThemeColors | undefined
        if (colors !== undefined) {
          if (
            !colors ||
            typeof colors !== 'object' ||
            !(
              [
                'background',
                'surface',
                'elevated',
                'text',
                'muted',
                'border',
                'accent',
                'accentText',
                'success',
                'error',
              ] as const
            ).every((key) => typeof colors[key] === 'string' && colors[key].length <= 256)
          )
            throw new Error('浏览器主题颜色无效')
          tab.colors = colors
        }
        picker(tab, { colors: tab.colors })
        tab.view.setBounds(tab.bounds)
        tab.view.webContents.setBackgroundThrottling(!isKeepAliveEffective(tab))
        if (tab.state.error || tab.state.url === 'about:blank') {
          detachTabView(tab)
          closeOverlays()
          hidePersistentOverlays()
          return null
        }
        const parent = attachedWindow?.contentView
        if (parent && !parent.children.includes(tab.view)) parent.addChildView(tab.view)
        tab.view.setVisible(true)
        if (tab.enabled) {
          await showOverlay(tab, 'toolbar')
          if (tab.editor && tab.editorVisible) await showOverlay(tab, 'editor')
        }
        positionOverlays(tab)
        syncPersistentOverlays(tab)
        raiseOverlays(tab)
        return null
      }
      case 'preview': {
        const tab = tabs.get(String(args[0]))
        if (!tab) return null
        if (visible !== tab)
          await Promise.race([
            tab.view.webContents
              .executeJavaScript('new Promise((resolve) => requestAnimationFrame(resolve))')
              .catch(() => {}),
            new Promise((resolve) => setTimeout(resolve, 200)),
          ])
        return preview(tab)
      }
      case 'command': {
        const tab = tabs.get(String(args[0]))
        if (!tab) throw new Error('网页标签已关闭')
        return command(tab, args[1] as BrowserCommand)
      }
      case 'history':
        snapshot = await options.rpc('browser:history', args)
        changed()
        return snapshot
      case 'searchQuery':
        snapshot = await options.rpc('browser:search-query', args)
        changed()
        return snapshot
      case 'navigationHistory': {
        const tab = tabs.get(String(args[0]))
        if (!tab) return { index: -1, entries: [] }
        return {
          index: tab.view.webContents.navigationHistory.getActiveIndex(),
          entries: tab.view.webContents.navigationHistory
            .getAllEntries()
            .map((entry, index) => ({ index, title: entry.title, url: entry.url })),
        }
      }
      case 'suggest': {
        const config = snapshot ?? (await refresh())
        if (config.settings.searchSuggestions === false) return []
        const query = String(args[0] ?? '').trim()
        if (!query || query.length > 200 || isLikelyUrlInput(query)) return []
        const endpoint = {
          google: `https://suggestqueries.google.com/complete/search?client=chrome&hl=zh-CN&ie=utf-8&oe=utf-8&q=${encodeURIComponent(query)}`,
          bing: `https://api.bing.com/osjson.aspx?query=${encodeURIComponent(query)}`,
          duckduckgo: `https://duckduckgo.com/ac/?q=${encodeURIComponent(query)}&type=list`,
        }[config.settings.search]
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 2000)
        try {
          const response = await guestSession.fetch(endpoint, {
            signal: controller.signal,
            headers: { 'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8' },
          })
          if (!response.ok) return []
          const payload = (await response.json()) as unknown
          if (!Array.isArray(payload) || !Array.isArray(payload[1])) return []
          const texts = payload[1] as unknown[]
          const descriptions = Array.isArray(payload[2]) ? (payload[2] as unknown[]) : []
          const seen = new Set<string>()
          const items: BrowserSuggestion[] = []
          for (let index = 0; index < texts.length && items.length < 6; index++) {
            const rawText = texts[index]
            const text = typeof rawText === 'string' ? rawText.trim() : ''
            if (!text) continue
            const lower = text.toLocaleLowerCase()
            if (seen.has(lower)) continue
            seen.add(lower)
            const rawDescription = descriptions[index]
            const description =
              typeof rawDescription === 'string' && rawDescription.trim() ? rawDescription.trim() : undefined
            items.push(description ? { text, description } : { text })
          }
          return items
        } catch {
          return []
        } finally {
          clearTimeout(timer)
        }
      }
      case 'download': {
        const id = String(args[0])
        const action = args[1]
        if (action === 'cancel') {
          activeDownloads.get(id)?.cancel()
          return
        }
        const item = (await refresh()).downloads.find((value) => value.id === id)
        if (!item) throw new Error('下载记录不存在')
        if (action === 'remove') {
          if (activeDownloads.has(id)) throw new Error('请先取消下载')
          await options.rpc('browser:download', [id])
          changed()
          return
        }
        if (item.state !== 'completed' || !path.isAbsolute(item.path)) throw new Error('文件尚未下载完成')
        if (action === 'open') {
          const error = await shell.openPath(item.path)
          if (error) throw new Error(error)
        } else if (action === 'reveal') shell.showItemInFolder(item.path)
        else throw new Error('下载操作无效')
        return
      }
      case 'chooseDownloadDirectory': {
        const window = options.getWindow()
        if (!window) throw new Error('窗口已关闭')
        const result = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'createDirectory'] })
        return result.canceled ? null : result.filePaths[0]
      }
      case 'clear': {
        const parts = args[0] as string[]
        if (!Array.isArray(parts) || parts.some((part) => !['history', 'storage', 'cache', 'downloads'].includes(part)))
          throw new Error('清理选项无效')
        if (parts.includes('storage')) await guestSession.clearStorageData()
        if (parts.includes('cache')) await guestSession.clearCache()
        if (parts.includes('history')) await options.rpc('browser:history')
        if (parts.includes('downloads')) await options.rpc('browser:clear-downloads')
        await refresh()
        changed()
        return
      }
      case 'openLink': {
        const config = await refresh()
        const url = browserUrl(String(args[0]), config.settings.search)
        const target = isLocalBrowserUrl(url) ? config.settings.localLinks : config.settings.links
        if (target === 'external') {
          await shell.openExternal(url)
          return
        }
        const tab = await makeTab(String(args[1]), randomUUID(), url)
        emit({ type: 'open', tab })
        return
      }
      default:
        throw new Error('未知浏览器操作')
    }
  })
  void refresh().catch(console.error)
}
