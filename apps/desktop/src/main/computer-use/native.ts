import type {
  AppInfo,
  ClickButton,
  CuaDriverLike,
  ScrollBy,
  ScrollDirection,
  StatePredicate,
  UnknownReason,
  VerificationStatus,
  WindowElement,
  WindowInfo,
  WindowStateOutput,
} from '@trycua/cua-driver'
import type {
  ComputerBatchStep,
  ComputerClickOptions,
  ComputerClickTarget,
  ComputerDeliveryMode,
  ComputerMouseButton,
  ComputerPoint,
  ComputerScrollDirection,
  ComputerScrollUnit,
  ComputerSnapshotOptions,
  ComputerVerifyExpectation,
  ComputerWindowFrame,
} from '@pi-meme/contracts/computer-use'
import { SystemReadError } from '@pi-meme/contracts/system-read'
import {
  actionResultRefusalError,
  buildErrorDetails,
  computerPlatformName,
  formatActionResult,
  formatToolResult,
  loadCuaSdk,
  normalizeDriverError,
  sanitizeJsonValue,
  type CuaSdk,
} from './driver'
import type { AgentCursorEvent } from './agent-cursor-overlay'

export type AppProcess = { pid: number }
export type TargetApp = {
  id: string
  name: string
  processes: AppProcess[]
  running: boolean
  bundleId?: string
  launchPath?: string
}
export type WindowTarget = {
  appId: string
  pid: number
  windowId: bigint
  windowIdStr: string
  appName: string
  title: string
  isOnScreen: boolean
  minimized?: boolean
  bounds: { x: number; y: number; width: number; height: number }
  screenshotScale?: number
  screenshotWidth?: number
  screenshotHeight?: number
}
export type SnapshotTarget = {
  appId: string
  pid: number
  windowId: bigint
  windowIdStr: string
}
export type ElementTokenTarget = {
  appId: string
  pid: number
  windowId: bigint
  windowIdStr: string
  label?: string
  role?: string
  frame?: { x: number; y: number; width: number; height: number }
}
export type ComputerTargets = {
  windows: Map<string, WindowTarget>
  tokens: Map<string, ElementTokenTarget>
  snapshots: Map<string, SnapshotTarget>
}

const maxScreenshotBytes = 8 * 1024 * 1024
const maxJsonBudgetBytes = 44 * 1024
const maxCachedTokens = 16_384
const maxCachedSnapshots = 256
const maxElementTextChars = 240
const tokenPattern = /\bs[0-9a-f]+:\d+\b/g
const markdownRowPattern = /^\s*(?:[+~]\s+)?\[(\d+)\](?:\s+([^\s"[\]]+))?(?:\s+"([^"]*)")?/gm
const selectWindowHint = '重新用 computer.windows 读取该应用的窗口并选择窗口 ID'
const batchObservationTruncationHint =
  '批量操作已完成，但后置快照超出预算，请调用 computer.snapshot（可传 since:"latest" 或 query）查看最新状态'

function attachOptionalScreenshot(
  payload: Record<string, unknown>,
  image: { mimeType?: string; dataBase64?: string } | undefined,
  fallbackMimeType?: string,
): Record<string, unknown> {
  const mimeType = image?.mimeType || fallbackMimeType
  if (
    !image?.dataBase64 ||
    !mimeType ||
    !/^image\/(?:png|jpeg|webp)$/.test(mimeType) ||
    Buffer.byteLength(image.dataBase64, 'base64') > maxScreenshotBytes
  ) {
    return payload
  }
  return {
    type: 'image',
    mimeType,
    data: image.dataBase64,
    meta: payload,
  }
}

function stripAppExtension(name: string): string {
  return name.trim().replace(/\.(?:app|exe)$/i, '')
}

function normalizeAppId(info: AppInfo): string {
  const bundle = info.bundleId?.trim()
  if (bundle) return bundle
  const launchPath = info.launchPath?.trim()
  if (launchPath) return launchPath
  return stripAppExtension(info.name).toLowerCase() || info.name.trim().toLowerCase()
}

function targetError(
  code: 'invalid-input' | 'not-found' | 'stale-cursor',
  message: string,
  nativeCode: string,
  recovery = selectWindowHint,
) {
  return new SystemReadError(
    code,
    message,
    buildErrorDetails({ nativeCode, phase: 'target', delivery: 'not_delivered', retry: 'safe', recovery }),
  )
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function rememberWindowScreenshotMetrics(win: WindowTarget, state: WindowStateOutput) {
  if (isPositiveFinite(state.screenshotScale)) win.screenshotScale = state.screenshotScale
  if (isPositiveFinite(state.screenshotWidth)) win.screenshotWidth = state.screenshotWidth
  if (isPositiveFinite(state.screenshotHeight)) win.screenshotHeight = state.screenshotHeight
}

function forgetTokens(targets: ComputerTargets, appId: string, pid?: number) {
  for (const [token, info] of targets.tokens) {
    if (info.appId === appId && (pid === undefined || info.pid === pid)) {
      targets.tokens.delete(token)
    }
  }
  if (targets.snapshots) {
    for (const [snapshotId, info] of targets.snapshots) {
      if (info.appId === appId && (pid === undefined || info.pid === pid)) {
        targets.snapshots.delete(snapshotId)
      }
    }
  }
}

function rememberToken(targets: ComputerTargets, token: string, entry: ElementTokenTarget) {
  targets.tokens.delete(token)
  targets.tokens.set(token, entry)
  while (targets.tokens.size > maxCachedTokens) {
    const oldest = targets.tokens.keys().next().value
    if (oldest === undefined) break
    targets.tokens.delete(oldest)
  }
}

function rememberSnapshot(targets: ComputerTargets, snapshotId: string, entry: SnapshotTarget) {
  if (!targets.snapshots) return
  targets.snapshots.delete(snapshotId)
  targets.snapshots.set(snapshotId, entry)
  while (targets.snapshots.size > maxCachedSnapshots) {
    const oldest = targets.snapshots.keys().next().value
    if (oldest === undefined) break
    targets.snapshots.delete(oldest)
  }
}

function rememberSnapshotTokens(state: WindowStateOutput, win: WindowTarget, targets: ComputerTargets) {
  rememberWindowScreenshotMetrics(win, state)
  if (state.snapshotId) {
    const oldSnapshotIds: string[] = []
    if (targets.snapshots) {
      for (const [snapshotId, info] of targets.snapshots) {
        if (info.appId === win.appId && info.windowIdStr === win.windowIdStr && snapshotId !== state.snapshotId) {
          oldSnapshotIds.push(snapshotId)
        }
      }
      for (const oldId of oldSnapshotIds) {
        targets.snapshots.delete(oldId)
      }
    }
    const hasDifferentOldSnapshot = oldSnapshotIds.length > 0
    for (const [token, info] of targets.tokens) {
      if (info.appId !== win.appId || info.windowIdStr !== win.windowIdStr) continue
      if (token.startsWith(`${state.snapshotId}:`)) continue
      const tokenSnapshotMatch = /^(s[0-9a-f]+):\d+$/.exec(token)
      if (hasDifferentOldSnapshot || (tokenSnapshotMatch && tokenSnapshotMatch[1] !== state.snapshotId)) {
        targets.tokens.delete(token)
      }
    }
    rememberSnapshot(targets, state.snapshotId, {
      appId: win.appId,
      pid: win.pid,
      windowId: win.windowId,
      windowIdStr: win.windowIdStr,
    })
  }
  if (state.elements?.length) {
    for (const element of state.elements) {
      if (element.elementToken) {
        const frame =
          element.frame &&
          Number.isFinite(element.frame.x) &&
          Number.isFinite(element.frame.y) &&
          Number.isFinite(element.frame.w) &&
          Number.isFinite(element.frame.h)
            ? { x: element.frame.x, y: element.frame.y, width: element.frame.w, height: element.frame.h }
            : undefined
        rememberToken(targets, element.elementToken, {
          appId: win.appId,
          pid: win.pid,
          windowId: win.windowId,
          windowIdStr: win.windowIdStr,
          label: element.label ?? element.valueDescription,
          role: element.role,
          ...(frame ? { frame } : {}),
        })
      }
    }
  }
  for (const text of [state.treeMarkdown, state.treeDiff]) {
    if (!text) continue
    if (state.snapshotId) {
      for (const match of text.matchAll(markdownRowPattern)) {
        const token = `${state.snapshotId}:${match[1]!}`
        if (!targets.tokens.has(token)) {
          const role = match[2]
          const label = match[3]
          rememberToken(targets, token, {
            appId: win.appId,
            pid: win.pid,
            windowId: win.windowId,
            windowIdStr: win.windowIdStr,
            ...(role ? { role } : {}),
            ...(label ? { label } : {}),
          })
        }
      }
    }
    for (const match of text.matchAll(tokenPattern)) {
      const token = match[0]
      if (!targets.tokens.has(token)) {
        rememberToken(targets, token, {
          appId: win.appId,
          pid: win.pid,
          windowId: win.windowId,
          windowIdStr: win.windowIdStr,
        })
      }
    }
  }
}

function resolveElementToken(targets: ComputerTargets, target: TargetApp, ref: string): ElementTokenTarget {
  const cached = targets.tokens.get(ref)
  if (cached) {
    if (cached.appId === target.id) return cached
    throw targetError(
      'stale-cursor',
      '控件引用已失效或不属于本轮授权应用',
      'stale_token',
      '重新调用 computer.snapshot 读取控件并获取最新 element_token',
    )
  }
  const match = /^(s[0-9a-f]+):\d+$/.exec(ref)
  if (match && targets.snapshots) {
    const snap = targets.snapshots.get(match[1]!)
    if (snap && snap.appId === target.id) {
      return {
        appId: snap.appId,
        pid: snap.pid,
        windowId: snap.windowId,
        windowIdStr: snap.windowIdStr,
      }
    }
  }
  throw targetError(
    'stale-cursor',
    '控件引用已失效或不属于本轮授权应用',
    'stale_token',
    '重新调用 computer.snapshot 读取控件并获取最新 element_token',
  )
}

function jsonBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), 'utf8')
}

export async function listInstalledApps(
  driver: CuaDriverLike,
  options: { runningOnly?: boolean } | undefined,
  signal: AbortSignal,
) {
  const sdk = await loadCuaSdk()
  let output: { apps: AppInfo[] }
  try {
    output = await driver.listApps(sdk.ListAppsInput.new({}), { signal })
  } catch (cause) {
    throw normalizeDriverError(cause, sdk, 'observation', signal)
  }
  const filtered = options?.runningOnly ? output.apps.filter((item) => item.running) : output.apps
  const sorted = [...filtered].sort((left, right) => {
    if (left.active !== right.active) return left.active ? -1 : 1
    if (left.running !== right.running) return left.running ? -1 : 1
    return left.name.localeCompare(right.name)
  })
  const items = sorted.map((item) => ({
    appId: normalizeAppId(item),
    name: stripAppExtension(item.name) || item.name,
    ...(item.running && item.pid > 0 ? { pid: item.pid } : {}),
    running: item.running,
    active: item.active,
    ...(item.launchPath ? { launchPath: item.launchPath } : {}),
  }))
  if (jsonBytes(items) <= maxJsonBudgetBytes) return items

  const compact = items.map((item) => {
    if (item.running) return item
    const { launchPath: _dropped, ...rest } = item
    return rest
  })
  if (jsonBytes(compact) <= maxJsonBudgetBytes) return compact

  const bounded: typeof compact = []
  let total = 2
  for (const item of compact) {
    const size = jsonBytes(item) + 1
    if (total + size > maxJsonBudgetBytes) break
    bounded.push(item)
    total += size
  }
  return bounded
}

function groupByAppId(apps: AppInfo[]): Map<string, AppInfo[]> {
  const groups = new Map<string, AppInfo[]>()
  for (const item of apps) {
    const id = normalizeAppId(item)
    const list = groups.get(id)
    if (list) list.push(item)
    else groups.set(id, [item])
  }
  return groups
}

function buildTargetApp(id: string, group: AppInfo[]): TargetApp {
  const pids = new Set<number>()
  let preferredName = ''
  let bundleId: string | undefined
  let launchPath: string | undefined
  for (const entry of group) {
    if (entry.running && entry.pid > 0) pids.add(entry.pid)
    if (!preferredName || (entry.running && entry.name)) preferredName = entry.name
    if (!bundleId && entry.bundleId?.trim()) bundleId = entry.bundleId.trim()
    if (!launchPath && entry.launchPath?.trim()) launchPath = entry.launchPath.trim()
  }
  const processes = [...pids].map((pid) => ({ pid }))
  return {
    id,
    name: stripAppExtension(preferredName) || preferredName || id,
    processes,
    running: processes.length > 0,
    ...(bundleId ? { bundleId } : {}),
    ...(launchPath ? { launchPath } : {}),
  }
}

export async function resolveApp(driver: CuaDriverLike, name: unknown, signal: AbortSignal): Promise<TargetApp> {
  if (typeof name !== 'string' || !name.trim() || name.length > 180 || /[\p{Cc}\p{Cf}]/u.test(name)) {
    throw new SystemReadError('invalid-input', '请指定本机应用名称或应用标识（appId）')
  }
  const query = name.trim()
  const queryLower = query.toLowerCase()
  const queryStrippedLower = stripAppExtension(query).toLowerCase()
  const sdk = await loadCuaSdk()
  let apps: AppInfo[]
  try {
    apps = (await driver.listApps(sdk.ListAppsInput.new({}), { signal })).apps
  } catch (cause) {
    throw normalizeDriverError(cause, sdk, 'target', signal)
  }

  const pickSingle = (candidates: AppInfo[]): TargetApp | undefined => {
    if (candidates.length === 0) return undefined
    const groups = groupByAppId(candidates)
    if (groups.size === 1) {
      const [id, entries] = [...groups.entries()][0]!
      return buildTargetApp(id, entries)
    }
    const runningGroups = [...groups.entries()].filter(([, entries]) => entries.some((entry) => entry.running))
    if (runningGroups.length === 1) {
      const [id, entries] = runningGroups[0]!
      return buildTargetApp(id, entries)
    }
    throw targetError(
      'invalid-input',
      `应用名称“${query}”匹配到多个本机应用，请使用 computer.apps 返回的精确 appId`,
      'ambiguous_target',
      '先调用 computer.apps 查看精确的 appId 再指定目标',
    )
  }

  const strategies: Array<() => AppInfo[]> = [
    () => apps.filter((item) => item.bundleId?.trim() === query),
    () => apps.filter((item) => item.bundleId?.trim().toLowerCase() === queryLower),
    () =>
      apps.filter((item) => {
        const lp = item.launchPath?.trim()
        if (!lp) return false
        return computerPlatformName() === 'win32' ? lp.toLowerCase() === queryLower : lp === query
      }),
    () => apps.filter((item) => normalizeAppId(item) === query),
    () => apps.filter((item) => stripAppExtension(item.name) === stripAppExtension(query)),
    () => apps.filter((item) => stripAppExtension(item.name).toLowerCase() === queryStrippedLower),
  ]

  for (const strategy of strategies) {
    const matched = pickSingle(strategy())
    if (matched) return matched
  }

  throw targetError('not-found', `找不到指定的本机应用：${query}`, 'app_not_found', '先调用 computer.apps 查看本机应用')
}

function mapButton(sdk: CuaSdk, button: ComputerMouseButton | undefined): ClickButton | undefined {
  if (!button) return undefined
  if (button === 'right') return sdk.ClickButton.Right
  if (button === 'middle') return sdk.ClickButton.Middle
  return sdk.ClickButton.Left
}

function mapDelivery(sdk: CuaSdk, delivery: ComputerDeliveryMode | undefined) {
  return delivery === 'foreground' ? sdk.InputDeliveryMode.Foreground : sdk.InputDeliveryMode.Background
}

function mapScrollDirection(sdk: CuaSdk, direction: ComputerScrollDirection): ScrollDirection {
  switch (direction) {
    case 'up':
      return sdk.ScrollDirection.Up
    case 'down':
      return sdk.ScrollDirection.Down
    case 'left':
      return sdk.ScrollDirection.Left
    case 'right':
      return sdk.ScrollDirection.Right
  }
}

function mapScrollBy(sdk: CuaSdk, by: ComputerScrollUnit | undefined): ScrollBy | undefined {
  if (by === 'page') return sdk.ScrollBy.Page
  if (by === 'line') return sdk.ScrollBy.Line
  return undefined
}

function parseKeyAndModifiers(keyInput: string, explicitModifiers?: string[]): { key: string; modifiers: string[] } {
  const trimmed = keyInput.trim()
  if (!trimmed) throw new SystemReadError('invalid-input', '按键不能为空')
  const modifiers: string[] = []
  const addModifier = (mod: string) => {
    const clean = mod.trim()
    if (clean && !modifiers.includes(clean)) modifiers.push(clean)
  }
  if (explicitModifiers) {
    for (const mod of explicitModifiers) addModifier(mod)
  }
  if (trimmed === '+') return { key: '+', modifiers }
  let mainKey = trimmed
  if (trimmed.includes('+')) {
    if (trimmed.endsWith('++')) {
      const prefix = trimmed.slice(0, -2)
      for (const part of prefix.split('+')) addModifier(part)
      mainKey = '+'
    } else {
      const parts = trimmed.split('+').filter((part) => part.length > 0)
      if (parts.length >= 2) {
        for (const part of parts.slice(0, -1)) addModifier(part)
        mainKey = parts[parts.length - 1]!
      }
    }
  }
  return { key: mainKey, modifiers }
}

function truncateElementField(value: string): { text: string; truncated: boolean } {
  if (value.length <= maxElementTextChars) return { text: value, truncated: false }
  return {
    text: `${value.slice(0, maxElementTextChars)}…（已截断，共 ${value.length} 字符）`,
    truncated: true,
  }
}

function serializeElement(element: WindowElement): Record<string, unknown> {
  const label = element.label ? truncateElementField(element.label) : undefined
  const value = element.value !== undefined ? truncateElementField(element.value) : undefined
  const valueDescription = element.valueDescription ? truncateElementField(element.valueDescription) : undefined
  const valueTruncated = Boolean(value?.truncated || valueDescription?.truncated)

  return {
    elementIndex: Number(element.elementIndex),
    role: element.role,
    depth: element.depth,
    ...(element.elementToken ? { elementToken: element.elementToken } : {}),
    ...(label ? { label: label.text, ...(label.truncated ? { labelTruncated: true } : {}) } : {}),
    ...(value ? { value: value.text } : {}),
    ...(valueDescription ? { valueDescription: valueDescription.text } : {}),
    ...(valueTruncated ? { valueTruncated: true } : {}),
    ...(element.enabled !== undefined ? { enabled: element.enabled } : {}),
    ...(element.selected !== undefined ? { selected: element.selected } : {}),
    ...(element.isPassword !== undefined ? { isPassword: element.isPassword } : {}),
    ...(element.inWebContent !== undefined ? { inWebContent: element.inWebContent } : {}),
    ...(element.actions?.length ? { actions: element.actions } : {}),
    ...(element.customActions?.length
      ? { customActions: element.customActions.map((item) => ({ name: item.name, raw: item.raw })) }
      : {}),
    ...(element.parentIndex !== undefined ? { parentIndex: Number(element.parentIndex) } : {}),
    ...(element.frame ? { frame: { ...element.frame } } : {}),
    ...(element.min !== undefined ? { min: element.min } : {}),
    ...(element.max !== undefined ? { max: element.max } : {}),
    ...(element.url ? { url: element.url } : {}),
  }
}

function serializeSnapshot(
  state: WindowStateOutput,
  target: TargetApp,
  win: WindowTarget,
  requestedTreeFormat: ComputerSnapshotOptions['treeFormat'],
): Record<string, unknown> {
  const serializedElements = state.elements?.map(serializeElement)
  const includeElements = requestedTreeFormat !== 'markdown' && serializedElements !== undefined
  const includeMarkdown = requestedTreeFormat !== 'elements' && Boolean(state.treeMarkdown)

  const base: Record<string, unknown> = {
    app: target.name,
    windowId: win.windowIdStr,
    coordinateSpace: {
      windowBounds: 'screen',
      elementFrame: 'accessibility',
      pixelActions: 'window-screenshot-pixels',
    },
    ...(state.snapshotId ? { snapshot_id: state.snapshotId } : {}),
    ...(state.windowTitle ? { windowTitle: state.windowTitle } : {}),
    ...(state.treeFormat ? { treeFormat: state.treeFormat } : {}),
    ...(state.since ? { since: state.since } : {}),
    ...(state.sinceStatus ? { sinceStatus: state.sinceStatus } : {}),
    ...(state.treeDiff ? { treeDiff: state.treeDiff } : {}),
    ...(state.truncated !== undefined ? { truncated: state.truncated } : {}),
    ...(state.truncationReason ? { truncationReason: state.truncationReason } : {}),
    ...(state.truncationHint ? { truncationHint: state.truncationHint } : {}),
    ...(state.degraded !== undefined ? { degraded: state.degraded } : {}),
    ...(state.degradedReason ? { degradedReason: state.degradedReason } : {}),
    ...(state.elementCount !== undefined ? { elementCount: Number(state.elementCount) } : {}),
    ...(state.totalElementCount !== undefined ? { totalElementCount: Number(state.totalElementCount) } : {}),
    ...(state.returnedElementCount !== undefined ? { returnedElementCount: Number(state.returnedElementCount) } : {}),
    ...(state.filteredElementCount !== undefined ? { filteredElementCount: Number(state.filteredElementCount) } : {}),
    ...(state.elementsComplete !== undefined ? { elementsComplete: state.elementsComplete } : {}),
    ...(state.windowBounds ? { windowBounds: { ...state.windowBounds } } : {}),
    ...(state.images?.length
      ? {
          screenshot: {
            coordinateSpace: 'window-screenshot-pixels',
            ...(state.screenshotWidth !== undefined ? { width: state.screenshotWidth } : {}),
            ...(state.screenshotHeight !== undefined ? { height: state.screenshotHeight } : {}),
            ...(state.screenshotScale !== undefined ? { scale: state.screenshotScale } : {}),
            mimeType: state.screenshotMimeType ?? state.images[0]!.mimeType,
          },
        }
      : {}),
  }

  const candidate: Record<string, unknown> = {
    ...base,
    ...(includeMarkdown && state.treeMarkdown ? { treeMarkdown: state.treeMarkdown } : {}),
    ...(includeElements && serializedElements ? { elements: serializedElements } : {}),
  }
  if (jsonBytes(candidate) <= maxJsonBudgetBytes) return candidate

  if (includeElements && includeMarkdown) {
    const elementsOnly: Record<string, unknown> = { ...base, elements: serializedElements }
    if (jsonBytes(elementsOnly) <= maxJsonBudgetBytes) return elementsOnly
  }

  if (includeElements && serializedElements) {
    const trimmed: Record<string, unknown>[] = []
    const shell = {
      ...base,
      truncated: true,
      truncationHint: '控件过多已按文本预算截断，请传 query 或 maxElements 缩小范围',
    }
    let used = jsonBytes(shell) + 16
    for (const entry of serializedElements) {
      const size = jsonBytes(entry) + 1
      if (used + size > maxJsonBudgetBytes) break
      trimmed.push(entry)
      used += size
    }
    return { ...shell, elements: trimmed, returnedElementCount: trimmed.length }
  }

  if (typeof candidate.treeMarkdown === 'string') {
    const shell = {
      ...base,
      truncated: true,
      truncationHint: '控件树文本超过预算已截断，请传 query 或 maxElements 缩小范围',
    }
    const remaining = Math.max(512, maxJsonBudgetBytes - jsonBytes(shell) - 64)
    let text = candidate.treeMarkdown.slice(0, remaining)
    while (text.length > 256 && jsonBytes({ ...shell, treeMarkdown: text }) > maxJsonBudgetBytes) {
      text = text.slice(0, Math.floor(text.length * 0.8))
    }
    return { ...shell, treeMarkdown: text }
  }

  if (typeof candidate.treeDiff === 'string') {
    const shell = {
      ...base,
      truncated: true,
      truncationHint: '增量变更文本超过预算已截断，请传 query 重新读取',
    }
    let diff = candidate.treeDiff.slice(0, Math.max(512, maxJsonBudgetBytes - jsonBytes(shell) - 64))
    while (diff.length > 256 && jsonBytes({ ...shell, treeDiff: diff }) > maxJsonBudgetBytes) {
      diff = diff.slice(0, Math.floor(diff.length * 0.8))
    }
    return { ...shell, treeDiff: diff }
  }

  return base
}

function mapVerificationStatus(status: VerificationStatus): 'passed' | 'failed' | 'unknown' {
  if (status === 0) return 'passed'
  if (status === 1) return 'failed'
  return 'unknown'
}

const unknownReasonLabels: Record<UnknownReason, string> = {
  0: 'invalid_predicate',
  1: 'unsupported_predicate',
  2: 'untrusted_source',
  3: 'multi_match',
  4: 'target_missing',
  5: 'observation_unavailable',
  6: 'stability_unproven',
}

function canUseNativeVerifyState(expectations: ComputerVerifyExpectation[]): boolean {
  for (const item of expectations) {
    if (item.window) {
      if (
        item.window.titleContains !== undefined ||
        item.window.titleEquals !== undefined ||
        item.window.focused !== undefined ||
        item.window.minimized !== undefined ||
        item.window.visible !== undefined
      ) {
        return false
      }
    }
    if (item.element) {
      if (
        item.element.labelEquals !== undefined ||
        item.element.valueContains !== undefined ||
        item.element.exists === false
      ) {
        return false
      }
    }
    if (!item.window && !item.element) return false
  }
  return true
}

function toStatePredicates(sdk: CuaSdk, expectations: ComputerVerifyExpectation[]): StatePredicate[] {
  return expectations.map((item) =>
    sdk.StatePredicate.new({
      ...(item.window ? { window: sdk.WindowPredicate.new({ exists: true }) } : {}),
      ...(item.element
        ? {
            element: sdk.ElementPredicate.new({
              selector: sdk.ElementSelector.new({
                ...(item.element.role !== undefined ? { role: item.element.role } : {}),
                ...(item.element.labelContains !== undefined ? { labelContains: item.element.labelContains } : {}),
              }),
              ...(item.element.exists !== undefined ? { exists: item.element.exists } : {}),
              ...(item.element.valueEquals !== undefined ? { valueEquals: item.element.valueEquals } : {}),
              ...(item.element.enabled !== undefined ? { enabled: item.element.enabled } : {}),
              ...(item.element.selected !== undefined ? { selected: item.element.selected } : {}),
            }),
          }
        : {}),
    }),
  )
}

function normalizeRole(role: string): string {
  return role
    .trim()
    .toLowerCase()
    .replace(/^ax(?=[a-z])/, '')
}

function rolesMatch(actual: string, expected: string): boolean {
  const a = actual.trim().toLowerCase()
  const e = expected.trim().toLowerCase()
  return a === e || normalizeRole(a) === normalizeRole(e)
}

function evaluateExtendedPredicate(
  item: ComputerVerifyExpectation,
  index: number,
  windowInfo: WindowInfo | undefined,
  appActive: boolean | undefined,
  elements: WindowElement[] | undefined,
): { index: number; passed: boolean; status: 'passed' | 'failed'; detail: string } {
  const failures: string[] = []
  if (item.window) {
    if (!windowInfo) {
      failures.push('目标窗口不存在')
    } else {
      if (item.window.titleContains !== undefined && !windowInfo.title.includes(item.window.titleContains)) {
        failures.push(`窗口标题不包含“${item.window.titleContains}”`)
      }
      if (item.window.titleEquals !== undefined && windowInfo.title !== item.window.titleEquals) {
        failures.push(`窗口标题不等于“${item.window.titleEquals}”`)
      }
      if (item.window.minimized !== undefined && Boolean(windowInfo.minimized) !== item.window.minimized) {
        failures.push(`窗口最小化状态为 ${Boolean(windowInfo.minimized)}`)
      }
      if (item.window.visible !== undefined && windowInfo.isOnScreen !== item.window.visible) {
        failures.push(`窗口可见状态为 ${windowInfo.isOnScreen}`)
      }
      if (item.window.focused !== undefined) {
        if (appActive === undefined) failures.push('无法确认应用活跃状态')
        else if (appActive !== item.window.focused) failures.push(`应用活跃状态为 ${appActive}`)
      }
    }
  }
  if (item.element) {
    const spec = item.element
    const matches = (elements ?? []).filter((el) => {
      if (spec.role !== undefined && !rolesMatch(el.role, spec.role)) return false
      const label = el.label ?? ''
      if (spec.labelContains !== undefined && !label.includes(spec.labelContains)) return false
      if (spec.labelEquals !== undefined && label !== spec.labelEquals) return false
      return true
    })
    if (spec.exists === false) {
      if (matches.length > 0) failures.push(`仍存在 ${matches.length} 个匹配控件`)
    } else if (matches.length === 0) {
      failures.push('未找到匹配的控件')
    } else {
      const satisfied = matches.some((el) => {
        if (spec.valueEquals !== undefined && (el.value ?? '') !== spec.valueEquals) return false
        if (spec.valueContains !== undefined && !(el.value ?? '').includes(spec.valueContains)) return false
        if (spec.enabled !== undefined && Boolean(el.enabled) !== spec.enabled) return false
        if (spec.selected !== undefined && Boolean(el.selected) !== spec.selected) return false
        return true
      })
      if (!satisfied) failures.push('匹配控件的属性未满足断言')
    }
  }
  const passed = failures.length === 0
  return {
    index,
    passed,
    status: passed ? 'passed' : 'failed',
    detail: passed ? '断言已满足' : failures.join('；'),
  }
}

async function waitDelay(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return
  await new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new SystemReadError('cancelled', '电脑操作已停止'))
    let timer: ReturnType<typeof setTimeout>
    const onAbort = () => {
      clearTimeout(timer)
      reject(new SystemReadError('cancelled', '电脑操作已停止'))
    }
    timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function buildBringToFrontPayload(pid: number, windowId?: bigint): string {
  if (windowId === undefined) return JSON.stringify({ pid })
  return `{"pid":${pid},"window_id":${windowId.toString()}}`
}

type ParsedBatchStep =
  | { tool: 'click'; target: ComputerClickTarget; options: ComputerClickOptions }
  | { tool: 'setValue'; ref: string; text: string }
  | { tool: 'type'; text: string }
  | { tool: 'press'; key: string; options: { modifiers?: string[]; focus?: boolean } }
  | {
      tool: 'scroll'
      direction: ComputerScrollDirection
      options: { x?: number; y?: number; amount?: number; by?: ComputerScrollUnit; delivery?: ComputerDeliveryMode }
    }
  | {
      tool: 'drag'
      from: ComputerPoint
      to: ComputerPoint
      options: { button?: ComputerMouseButton; durationMs?: number; steps?: number; modifiers?: string[] }
    }
  | { tool: 'menu'; path: string[]; options: { delivery?: ComputerDeliveryMode } }
  | { tool: 'windowFrame'; frame: ComputerWindowFrame }

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function rejectUnknownKeys(args: Record<string, unknown>, allowed: readonly string[], stepNum: number, label: string) {
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) {
      throw new SystemReadError('invalid-input', `第 ${stepNum} 步 ${label} 包含未知参数：${key}`)
    }
  }
}

function optionalString(value: unknown, stepNum: number, field: string, requireNonEmpty = false): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || (requireNonEmpty && value.length === 0)) {
    throw new SystemReadError(
      'invalid-input',
      `第 ${stepNum} 步参数 ${field} 必须为${requireNonEmpty ? '非空' : ''}字符串`,
    )
  }
  return value
}

function optionalBoolean(value: unknown, stepNum: number, field: string): boolean | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'boolean') {
    throw new SystemReadError('invalid-input', `第 ${stepNum} 步参数 ${field} 必须为布尔值`)
  }
  return value
}

function optionalFiniteNumber(value: unknown, stepNum: number, field: string): number | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new SystemReadError('invalid-input', `第 ${stepNum} 步参数 ${field} 必须为有效数字`)
  }
  return value
}

function optionalIntRange(
  value: unknown,
  stepNum: number,
  field: string,
  min: number,
  max: number,
): number | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value) || value < min || value > max) {
    throw new SystemReadError('invalid-input', `第 ${stepNum} 步参数 ${field} 必须为 ${min} 到 ${max} 之间的整数`)
  }
  return value
}

function optionalEnum<T extends string | number>(
  value: unknown,
  allowed: readonly T[],
  stepNum: number,
  field: string,
): T | undefined {
  if (value === undefined) return undefined
  if (!allowed.includes(value as T)) {
    throw new SystemReadError('invalid-input', `第 ${stepNum} 步参数 ${field} 取值无效`)
  }
  return value as T
}

function optionalStringList(value: unknown, stepNum: number, field: string, trimCheck: boolean): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length === 0) {
    throw new SystemReadError('invalid-input', `第 ${stepNum} 步参数 ${field} 必须为非空字符串数组`)
  }
  for (const item of value) {
    if (typeof item !== 'string' || (trimCheck ? !item.trim() : item.length === 0)) {
      throw new SystemReadError('invalid-input', `第 ${stepNum} 步参数 ${field} 包含无效条目`)
    }
  }
  return value as string[]
}

function parseBatchStep(step: ComputerBatchStep, index: number, windowIdStr: string): ParsedBatchStep {
  const stepNum = index + 1
  if (!isPlainRecord(step.args)) {
    throw new SystemReadError('invalid-input', `第 ${stepNum} 步缺少有效参数对象`)
  }
  const args = step.args
  switch (step.tool) {
    case 'click': {
      rejectUnknownKeys(args, ['ref', 'x', 'y', 'captureId', 'button', 'count', 'delivery'], stepNum, 'click')
      const ref = optionalString(args.ref, stepNum, 'ref', true)
      const x = optionalFiniteNumber(args.x, stepNum, 'x')
      const y = optionalFiniteNumber(args.y, stepNum, 'y')
      const captureId = optionalString(args.captureId, stepNum, 'captureId', true)
      const button = optionalEnum(args.button, ['left', 'right', 'middle'] as const, stepNum, 'button')
      const count = optionalEnum(args.count, [1, 2, 3] as const, stepNum, 'count')
      const delivery = optionalEnum(args.delivery, ['background', 'foreground'] as const, stepNum, 'delivery')
      if (ref !== undefined && (x !== undefined || y !== undefined || captureId !== undefined)) {
        throw new SystemReadError('invalid-input', `第 ${stepNum} 步 click 不能同时提供 ref 和坐标参数`)
      }
      if ((x !== undefined) !== (y !== undefined)) {
        throw new SystemReadError('invalid-input', `第 ${stepNum} 步 click 必须同时提供 x 和 y`)
      }
      let target: ComputerClickTarget
      if (ref) {
        target = ref
      } else if (x !== undefined && y !== undefined) {
        target = { x, y, windowId: windowIdStr, ...(captureId ? { captureId } : {}) }
      } else {
        throw new SystemReadError('invalid-input', `第 ${stepNum} 步 click 缺少 ref 或坐标 x/y`)
      }
      return {
        tool: 'click',
        target,
        options: {
          windowId: windowIdStr,
          ...(button !== undefined ? { button } : {}),
          ...(count !== undefined ? { count } : {}),
          ...(delivery !== undefined ? { delivery } : {}),
        },
      }
    }
    case 'setValue': {
      rejectUnknownKeys(args, ['ref', 'text'], stepNum, 'setValue')
      const ref = optionalString(args.ref, stepNum, 'ref', true)
      const text = optionalString(args.text, stepNum, 'text')
      if (!ref || text === undefined) {
        throw new SystemReadError('invalid-input', `第 ${stepNum} 步 setValue 缺少 ref 或 text`)
      }
      return { tool: 'setValue', ref, text }
    }
    case 'type': {
      rejectUnknownKeys(args, ['text'], stepNum, 'type')
      const text = optionalString(args.text, stepNum, 'text', true)
      if (!text) {
        throw new SystemReadError('invalid-input', `第 ${stepNum} 步 type 缺少 text`)
      }
      return { tool: 'type', text }
    }
    case 'press': {
      rejectUnknownKeys(args, ['key', 'modifiers', 'focus'], stepNum, 'press')
      const key = optionalString(args.key, stepNum, 'key', true)
      if (!key?.trim()) {
        throw new SystemReadError('invalid-input', `第 ${stepNum} 步 press 缺少 key`)
      }
      const modifiers = optionalStringList(args.modifiers, stepNum, 'modifiers', true)
      const focus = optionalBoolean(args.focus, stepNum, 'focus')
      return {
        tool: 'press',
        key,
        options: {
          ...(modifiers ? { modifiers } : {}),
          ...(focus !== undefined ? { focus } : {}),
        },
      }
    }
    case 'scroll': {
      rejectUnknownKeys(args, ['direction', 'x', 'y', 'amount', 'by', 'delivery'], stepNum, 'scroll')
      const direction = optionalEnum(args.direction, ['up', 'down', 'left', 'right'] as const, stepNum, 'direction')
      if (!direction) {
        throw new SystemReadError('invalid-input', `第 ${stepNum} 步 scroll 缺少有效 direction`)
      }
      const x = optionalFiniteNumber(args.x, stepNum, 'x')
      const y = optionalFiniteNumber(args.y, stepNum, 'y')
      const amount = optionalIntRange(args.amount, stepNum, 'amount', 1, 50)
      const by = optionalEnum(args.by, ['line', 'page'] as const, stepNum, 'by')
      const delivery = optionalEnum(args.delivery, ['background', 'foreground'] as const, stepNum, 'delivery')
      return {
        tool: 'scroll',
        direction,
        options: {
          ...(x !== undefined ? { x } : {}),
          ...(y !== undefined ? { y } : {}),
          ...(amount !== undefined ? { amount } : {}),
          ...(by !== undefined ? { by } : {}),
          ...(delivery !== undefined ? { delivery } : {}),
        },
      }
    }
    case 'drag': {
      rejectUnknownKeys(args, ['from', 'to', 'button', 'durationMs', 'steps', 'modifiers'], stepNum, 'drag')
      if (!isPlainRecord(args.from)) {
        throw new SystemReadError('invalid-input', `第 ${stepNum} 步参数 from 必须为坐标对象`)
      }
      if (!isPlainRecord(args.to)) {
        throw new SystemReadError('invalid-input', `第 ${stepNum} 步参数 to 必须为坐标对象`)
      }
      rejectUnknownKeys(args.from, ['x', 'y'], stepNum, 'drag.from')
      rejectUnknownKeys(args.to, ['x', 'y'], stepNum, 'drag.to')
      const fromX = optionalFiniteNumber(args.from.x, stepNum, 'from.x')
      const fromY = optionalFiniteNumber(args.from.y, stepNum, 'from.y')
      const toX = optionalFiniteNumber(args.to.x, stepNum, 'to.x')
      const toY = optionalFiniteNumber(args.to.y, stepNum, 'to.y')
      if (fromX === undefined || fromY === undefined || toX === undefined || toY === undefined) {
        throw new SystemReadError('invalid-input', `第 ${stepNum} 步 drag 缺少有效起点或终点坐标`)
      }
      const button = optionalEnum(args.button, ['left', 'right', 'middle'] as const, stepNum, 'button')
      const durationMs = optionalIntRange(args.durationMs, stepNum, 'durationMs', 1, 10_000)
      const steps = optionalIntRange(args.steps, stepNum, 'steps', 1, 200)
      const modifiers = optionalStringList(args.modifiers, stepNum, 'modifiers', true)
      return {
        tool: 'drag',
        from: { x: fromX, y: fromY },
        to: { x: toX, y: toY },
        options: {
          ...(button !== undefined ? { button } : {}),
          ...(durationMs !== undefined ? { durationMs } : {}),
          ...(steps !== undefined ? { steps } : {}),
          ...(modifiers ? { modifiers } : {}),
        },
      }
    }
    case 'menu': {
      rejectUnknownKeys(args, ['path', 'delivery'], stepNum, 'menu')
      const path = optionalStringList(args.path, stepNum, 'path', false)
      if (!path) {
        throw new SystemReadError('invalid-input', `第 ${stepNum} 步 menu 缺少有效 path`)
      }
      const delivery = optionalEnum(args.delivery, ['background', 'foreground'] as const, stepNum, 'delivery')
      return { tool: 'menu', path, options: { ...(delivery !== undefined ? { delivery } : {}) } }
    }
    case 'windowFrame': {
      rejectUnknownKeys(args, ['x', 'y', 'width', 'height'], stepNum, 'windowFrame')
      const x = optionalFiniteNumber(args.x, stepNum, 'x')
      const y = optionalFiniteNumber(args.y, stepNum, 'y')
      const width = optionalFiniteNumber(args.width, stepNum, 'width')
      const height = optionalFiniteNumber(args.height, stepNum, 'height')
      if (
        x === undefined ||
        y === undefined ||
        width === undefined ||
        height === undefined ||
        width < 1 ||
        height < 1
      ) {
        throw new SystemReadError('invalid-input', `第 ${stepNum} 步 windowFrame 缺少有效窗口尺寸`)
      }
      return { tool: 'windowFrame', frame: { x, y, width, height } }
    }
    default:
      throw new SystemReadError('not-supported', `批量操作不支持的步骤类型：${step.tool}`)
  }
}

function clampToWindowBounds(win: WindowTarget, x: number, y: number): { x: number; y: number } {
  const minX = Number.isFinite(win.bounds.x) ? win.bounds.x : 0
  const minY = Number.isFinite(win.bounds.y) ? win.bounds.y : 0
  const width = Number.isFinite(win.bounds.width) ? Math.max(1, win.bounds.width) : 1
  const height = Number.isFinite(win.bounds.height) ? Math.max(1, win.bounds.height) : 1
  const safeX = Number.isFinite(x) ? x : minX + width / 2
  const safeY = Number.isFinite(y) ? y : minY + height / 2
  return {
    x: Math.min(minX + width - 1, Math.max(minX, safeX)),
    y: Math.min(minY + height - 1, Math.max(minY, safeY)),
  }
}

function resolveWindowPoint(win: WindowTarget, x: number, y: number): { x: number; y: number } {
  const scale = isPositiveFinite(win.screenshotScale) ? win.screenshotScale : 1
  const ratioX = isPositiveFinite(win.screenshotWidth) ? win.bounds.width / win.screenshotWidth : 1 / scale
  const ratioY = isPositiveFinite(win.screenshotHeight) ? win.bounds.height / win.screenshotHeight : 1 / scale
  const minX = Number.isFinite(win.bounds.x) ? win.bounds.x : 0
  const minY = Number.isFinite(win.bounds.y) ? win.bounds.y : 0
  const localX = Number.isFinite(x) ? x * ratioX : 0
  const localY = Number.isFinite(y) ? y * ratioY : 0
  return clampToWindowBounds(win, minX + localX, minY + localY)
}

function windowCenter(win: WindowTarget): { x: number; y: number } {
  const minX = Number.isFinite(win.bounds.x) ? win.bounds.x : 0
  const minY = Number.isFinite(win.bounds.y) ? win.bounds.y : 0
  const width = Number.isFinite(win.bounds.width) ? Math.max(1, win.bounds.width) : 1
  const height = Number.isFinite(win.bounds.height) ? Math.max(1, win.bounds.height) : 1
  return clampToWindowBounds(win, minX + width / 2, minY + height / 2)
}

function resolveElementTargetRect(
  win: WindowTarget,
  frame: { x: number; y: number; width: number; height: number },
): { x: number; y: number; width: number; height: number } | undefined {
  if (
    !Number.isFinite(frame.x) ||
    !Number.isFinite(frame.y) ||
    !Number.isFinite(frame.width) ||
    !Number.isFinite(frame.height) ||
    frame.width <= 0 ||
    frame.height <= 0
  ) {
    return undefined
  }
  const cx = frame.x + frame.width / 2
  const cy = frame.y + frame.height / 2
  const inWindowScreenBounds =
    cx >= win.bounds.x &&
    cx <= win.bounds.x + win.bounds.width &&
    cy >= win.bounds.y &&
    cy <= win.bounds.y + win.bounds.height
  if (inWindowScreenBounds) return frame
  return {
    x: win.bounds.x + frame.x,
    y: win.bounds.y + frame.y,
    width: frame.width,
    height: frame.height,
  }
}

function elementFrameCenter(
  win: WindowTarget,
  frame: { x: number; y: number; width: number; height: number },
): { x: number; y: number } {
  const resolved = resolveElementTargetRect(win, frame)
  if (!resolved) return windowCenter(win)
  return clampToWindowBounds(win, resolved.x + resolved.width / 2, resolved.y + resolved.height / 2)
}

export async function operate(
  driver: CuaDriverLike,
  sessionName: string,
  operation: string,
  args: unknown[],
  target: TargetApp | undefined,
  targets: ComputerTargets,
  signal: AbortSignal,
  deadline: number,
  onCursorEvent?: (event: AgentCursorEvent) => void,
): Promise<unknown> {
  signal.throwIfAborted()
  if (Date.now() >= deadline) {
    throw new SystemReadError(
      'timeout',
      '电脑操作已过期',
      buildErrorDetails({ phase: 'target', delivery: 'not_delivered' }),
    )
  }

  if (operation === 'computer.apps') {
    return listInstalledApps(driver, args[0] as { runningOnly?: boolean } | undefined, signal)
  }

  if (!target) {
    throw new SystemReadError('invalid-input', '缺少已授权的目标应用')
  }

  const sdk = await loadCuaSdk()
  const emitCursor = (event: AgentCursorEvent) => {
    if (!onCursorEvent) return
    if (!Number.isFinite(event.x) || !Number.isFinite(event.y)) return
    try {
      onCursorEvent(event)
    } catch {
      /* 光标提示回调异常不阻断主操作。 */
    }
  }

  const listTargetWindows = async (onScreenOnly?: boolean): Promise<WindowTarget[]> => {
    if (target.processes.length === 0) return []
    const pidSet = new Set(target.processes.map((proc) => proc.pid))
    let rawWindows: WindowInfo[]
    try {
      if (target.processes.length === 1) {
        rawWindows = (
          await driver.listWindows(
            sdk.ListWindowsInput.new({
              pid: target.processes[0]!.pid,
              ...(onScreenOnly !== undefined ? { onScreenOnly } : {}),
            }),
            { signal },
          )
        ).windows
      } else {
        rawWindows = (
          await driver.listWindows(
            sdk.ListWindowsInput.new({
              ...(onScreenOnly !== undefined ? { onScreenOnly } : {}),
            }),
            { signal },
          )
        ).windows
      }
    } catch (cause) {
      throw normalizeDriverError(cause, sdk, 'target', signal)
    }
    const matched: WindowTarget[] = []
    for (const item of rawWindows) {
      if (item.kind === 'window_sharing_indicator') continue
      if (item.pid === undefined || !pidSet.has(item.pid)) continue
      const windowIdStr = item.windowId.toString()
      const existing = targets.windows.get(windowIdStr)
      const winTarget: WindowTarget = {
        appId: target.id,
        pid: item.pid,
        windowId: item.windowId,
        windowIdStr,
        appName: item.appName,
        title: item.title,
        isOnScreen: item.isOnScreen,
        minimized: item.minimized,
        bounds: { ...item.bounds },
        ...(existing?.screenshotScale !== undefined ? { screenshotScale: existing.screenshotScale } : {}),
        ...(existing?.screenshotWidth !== undefined ? { screenshotWidth: existing.screenshotWidth } : {}),
        ...(existing?.screenshotHeight !== undefined ? { screenshotHeight: existing.screenshotHeight } : {}),
      }
      targets.windows.set(windowIdStr, winTarget)
      matched.push(winTarget)
    }
    return matched
  }

  const selectWindow = async (windowIdArg?: string): Promise<WindowTarget> => {
    if (target.processes.length === 0) {
      throw targetError('not-found', '目标应用未运行', 'app_not_found', '先使用 computer.launch 打开应用')
    }
    const windows = await listTargetWindows()
    if (windowIdArg) {
      const found = windows.find((item) => item.windowIdStr === windowIdArg)
      if (!found) {
        throw targetError('not-found', '该应用的目标窗口不存在或已关闭', 'window_not_found')
      }
      return found
    }
    if (windows.length === 0) {
      throw targetError('not-found', '该应用当前没有可用窗口', 'window_not_found')
    }
    if (windows.length > 1) {
      const visible = windows.filter((item) => item.isOnScreen && !item.minimized)
      if (visible.length === 1) return visible[0]!
      throw targetError('invalid-input', '该应用有多个窗口，请指定窗口 ID', 'ambiguous_target')
    }
    return windows[0]!
  }

  const readSnapshot = async (opts: ComputerSnapshotOptions) => {
    const win = await selectWindow(opts.windowId)
    const requestFormat = opts.treeFormat ?? 'markdown'
    let state: WindowStateOutput
    try {
      state = await driver.getWindowState(
        sdk.GetWindowStateInput.new({
          pid: win.pid,
          windowId: win.windowId,
          session: sessionName,
          includeAccessibilityTree: true,
          includeScreenshot: opts.includeScreenshot === true,
          ...(opts.query !== undefined ? { query: opts.query } : {}),
          ...(opts.since !== undefined ? { since: opts.since } : {}),
          ...(opts.maxElements !== undefined ? { maxElements: opts.maxElements } : {}),
          ...(opts.maxDepth !== undefined ? { maxDepth: opts.maxDepth } : {}),
          ...(opts.maxImageDimension !== undefined ? { maxImageDimension: opts.maxImageDimension } : {}),
          ...(opts.timeoutMs !== undefined ? { timeoutMs: Math.max(100, Math.min(30_000, opts.timeoutMs)) } : {}),
          treeFormat: requestFormat,
        }),
        { signal },
      )
    } catch (cause) {
      throw normalizeDriverError(cause, sdk, 'observation', signal)
    }
    rememberSnapshotTokens(state, win, targets)
    const snapshot = serializeSnapshot(state, target, win, requestFormat)
    return opts.includeScreenshot === true
      ? attachOptionalScreenshot(snapshot, state.images?.[0], state.screenshotMimeType)
      : snapshot
  }

  const executeClick = async (clickTarget: ComputerClickTarget, opts: ComputerClickOptions | undefined) => {
    const deliveryMode = mapDelivery(sdk, opts?.delivery)
    const button = mapButton(sdk, opts?.button)
    if (typeof clickTarget === 'string') {
      const tokenInfo = resolveElementToken(targets, target, clickTarget)
      if (opts?.windowId && opts.windowId !== tokenInfo.windowIdStr) {
        throw targetError('invalid-input', '指定的 windowId 与控件引用所属窗口不一致', 'invalid_arguments')
      }
      const win = await selectWindow(tokenInfo.windowIdStr)
      const cursorPoint = tokenInfo.frame ? elementFrameCenter(win, tokenInfo.frame) : windowCenter(win)
      const cursorTargetRect = tokenInfo.frame ? resolveElementTargetRect(win, tokenInfo.frame) : undefined
      emitCursor({
        ...cursorPoint,
        ...(cursorTargetRect ? { targetRect: cursorTargetRect } : {}),
        kind: 'click',
        appName: target.name,
        ...(tokenInfo.label ? { label: tokenInfo.label } : {}),
      })
      let result
      try {
        result = await driver.click(
          sdk.ClickInput.new({
            target: sdk.ActionTarget.Window.new({ pid: win.pid, windowId: win.windowId }),
            position: sdk.ClickPosition.Element.new({ elementToken: clickTarget }),
            deliveryMode,
            session: sessionName,
            ...(button !== undefined ? { button } : {}),
            ...(opts?.count !== undefined ? { count: opts.count } : {}),
          }),
          { signal },
        )
      } catch (cause) {
        throw normalizeDriverError(cause, sdk, 'action', signal)
      }
      if (result.effect === sdk.ActionEffect.Refused) {
        throw actionResultRefusalError(result, 'action')
      }
      return formatActionResult(result, {
        ...(tokenInfo.label ? { label: tokenInfo.label } : {}),
        ...(tokenInfo.role ? { role: tokenInfo.role } : {}),
        windowId: win.windowIdStr,
      })
    }

    const win = await selectWindow(clickTarget.windowId)
    const cursorPoint = resolveWindowPoint(win, clickTarget.x, clickTarget.y)
    emitCursor({
      ...cursorPoint,
      kind: 'click',
      appName: target.name,
      label: '点击',
    })
    const position = clickTarget.captureId
      ? sdk.ClickPosition.CapturedCoordinates.new({
          x: clickTarget.x,
          y: clickTarget.y,
          captureId: clickTarget.captureId,
        })
      : sdk.ClickPosition.Coordinates.new({ x: clickTarget.x, y: clickTarget.y })
    let result
    try {
      result = await driver.click(
        sdk.ClickInput.new({
          target: sdk.ActionTarget.Window.new({ pid: win.pid, windowId: win.windowId }),
          position,
          deliveryMode,
          session: sessionName,
          ...(button !== undefined ? { button } : {}),
          ...(opts?.count !== undefined ? { count: opts.count } : {}),
        }),
        { signal },
      )
    } catch (cause) {
      throw normalizeDriverError(cause, sdk, 'action', signal)
    }
    if (result.effect === sdk.ActionEffect.Refused) {
      throw actionResultRefusalError(result, 'action')
    }
    return formatActionResult(result, { windowId: win.windowIdStr, x: clickTarget.x, y: clickTarget.y })
  }

  const executeSetValue = async (ref: string, text: string, opts: { windowId?: string } | undefined) => {
    const tokenInfo = resolveElementToken(targets, target, ref)
    if (opts?.windowId && opts.windowId !== tokenInfo.windowIdStr) {
      throw targetError('invalid-input', '指定的 windowId 与控件引用所属窗口不一致', 'invalid_arguments')
    }
    const win = await selectWindow(tokenInfo.windowIdStr)
    const cursorPoint = tokenInfo.frame ? elementFrameCenter(win, tokenInfo.frame) : windowCenter(win)
    const cursorTargetRect = tokenInfo.frame ? resolveElementTargetRect(win, tokenInfo.frame) : undefined
    emitCursor({
      ...cursorPoint,
      ...(cursorTargetRect ? { targetRect: cursorTargetRect } : {}),
      kind: 'type',
      appName: target.name,
      label: tokenInfo.label ?? '输入',
    })
    const payload = JSON.stringify({
      session: sessionName,
      pid: win.pid,
      window_id: Number(win.windowId),
      element_token: ref,
      value: text,
    })
    let toolResult
    try {
      toolResult = await driver.callTool('set_value', payload, { signal })
    } catch (cause) {
      throw normalizeDriverError(cause, sdk, 'action', signal)
    }
    return formatToolResult(toolResult, 'action', {
      ...(tokenInfo.label ? { label: tokenInfo.label } : {}),
      ...(tokenInfo.role ? { role: tokenInfo.role } : {}),
      windowId: win.windowIdStr,
    })
  }

  const executeType = async (windowIdArg: string, text: string) => {
    const win = await selectWindow(windowIdArg)
    emitCursor({
      ...windowCenter(win),
      kind: 'type',
      appName: target.name,
      label: '输入',
    })
    let toolResult
    try {
      toolResult = await driver.typeText(
        sdk.TypeTextInput.new({
          text,
          target: sdk.ActionTarget.Window.new({ pid: win.pid, windowId: win.windowId }),
          session: sessionName,
        }),
        { signal },
      )
    } catch (cause) {
      throw normalizeDriverError(cause, sdk, 'action', signal)
    }
    return formatToolResult(toolResult, 'action', { windowId: win.windowIdStr })
  }

  const executePress = async (
    windowIdArg: string,
    keyInput: string,
    opts: { modifiers?: string[]; focus?: boolean } | undefined,
  ) => {
    const win = await selectWindow(windowIdArg)
    if (opts?.focus === true) {
      let focusResult
      try {
        focusResult = await driver.callTool('bring_to_front', buildBringToFrontPayload(win.pid, win.windowId), {
          signal,
        })
      } catch (cause) {
        throw normalizeDriverError(cause, sdk, 'focus', signal)
      }
      formatToolResult(focusResult, 'focus', { windowId: win.windowIdStr })
    }
    const { key, modifiers } = parseKeyAndModifiers(keyInput, opts?.modifiers)
    const actionTarget = sdk.ActionTarget.Window.new({ pid: win.pid, windowId: win.windowId })
    emitCursor({
      ...windowCenter(win),
      kind: 'action',
      appName: target.name,
      label: keyInput.trim(),
    })
    let toolResult
    try {
      if (modifiers.length > 0) {
        toolResult = await driver.hotkey(
          sdk.HotkeyInput.new({ keys: [...modifiers, key], target: actionTarget, session: sessionName }),
          { signal },
        )
      } else {
        toolResult = await driver.pressKey(sdk.PressKeyInput.new({ key, target: actionTarget, session: sessionName }), {
          signal,
        })
      }
    } catch (cause) {
      throw normalizeDriverError(cause, sdk, 'action', signal)
    }
    return formatToolResult(toolResult, 'action', { windowId: win.windowIdStr })
  }

  const executeScroll = async (
    windowIdArg: string,
    direction: ComputerScrollDirection,
    opts:
      | {
          x?: number
          y?: number
          amount?: number
          by?: ComputerScrollUnit
          delivery?: ComputerDeliveryMode
        }
      | undefined,
  ) => {
    const win = await selectWindow(windowIdArg)
    const defaultWidth = isPositiveFinite(win.screenshotWidth) ? win.screenshotWidth : win.bounds.width
    const defaultHeight = isPositiveFinite(win.screenshotHeight) ? win.screenshotHeight : win.bounds.height
    const x = opts?.x ?? Math.max(1, Math.round(defaultWidth / 2))
    const y = opts?.y ?? Math.max(1, Math.round(defaultHeight / 2))
    const center = windowCenter(win)
    const resolvedPoint = resolveWindowPoint(win, x, y)
    emitCursor({
      x: opts?.x !== undefined ? resolvedPoint.x : center.x,
      y: opts?.y !== undefined ? resolvedPoint.y : center.y,
      kind: 'scroll',
      appName: target.name,
      label: `滚动 ${direction}`,
    })
    let toolResult
    try {
      toolResult = await driver.scroll(
        sdk.ScrollInput.new({
          x,
          y,
          direction: mapScrollDirection(sdk, direction),
          target: sdk.ActionTarget.Window.new({ pid: win.pid, windowId: win.windowId }),
          session: sessionName,
          ...(opts?.by ? { by: mapScrollBy(sdk, opts.by) } : {}),
          ...(opts?.amount !== undefined ? { amount: BigInt(Math.min(50, Math.max(1, Math.trunc(opts.amount)))) } : {}),
          deliveryMode: mapDelivery(sdk, opts?.delivery),
        }),
        { signal },
      )
    } catch (cause) {
      throw normalizeDriverError(cause, sdk, 'action', signal)
    }
    return formatToolResult(toolResult, 'action', { windowId: win.windowIdStr, x, y })
  }

  const executeDrag = async (
    windowIdArg: string,
    from: ComputerPoint,
    to: ComputerPoint,
    opts:
      | {
          button?: ComputerMouseButton
          durationMs?: number
          steps?: number
          modifiers?: string[]
        }
      | undefined,
  ) => {
    const win = await selectWindow(windowIdArg)
    const button = mapButton(sdk, opts?.button)
    emitCursor({
      ...resolveWindowPoint(win, to.x, to.y),
      from: resolveWindowPoint(win, from.x, from.y),
      kind: 'drag',
      appName: target.name,
      label: '拖拽',
    })
    let toolResult
    try {
      toolResult = await driver.drag(
        sdk.DragInput.new({
          fromX: from.x,
          fromY: from.y,
          toX: to.x,
          toY: to.y,
          target: sdk.ActionTarget.Window.new({ pid: win.pid, windowId: win.windowId }),
          session: sessionName,
          ...(button !== undefined ? { button } : {}),
          ...(opts?.durationMs !== undefined ? { durationMs: BigInt(opts.durationMs) } : {}),
          ...(opts?.steps !== undefined ? { steps: BigInt(opts.steps) } : {}),
          ...(opts?.modifiers?.length ? { modifier: opts.modifiers } : {}),
        }),
        { signal },
      )
    } catch (cause) {
      throw normalizeDriverError(cause, sdk, 'action', signal)
    }
    return formatToolResult(toolResult, 'action', { windowId: win.windowIdStr })
  }

  const executeMenu = async (
    windowIdArg: string,
    menuPath: string[],
    opts: { delivery?: ComputerDeliveryMode } | undefined,
  ) => {
    const win = await selectWindow(windowIdArg)
    emitCursor({
      ...windowCenter(win),
      kind: 'action',
      appName: target.name,
      label: menuPath[menuPath.length - 1] ?? '菜单',
    })
    let toolResult
    try {
      toolResult = await driver.invokeMenu(
        sdk.InvokeMenuInput.new({
          pid: win.pid,
          windowId: win.windowId,
          path: menuPath,
          deliveryMode: mapDelivery(sdk, opts?.delivery),
          session: sessionName,
        }),
        { signal },
      )
    } catch (cause) {
      throw normalizeDriverError(cause, sdk, 'action', signal)
    }
    return formatToolResult(toolResult, 'action', { windowId: win.windowIdStr, path: menuPath })
  }

  const executeWindowFrame = async (windowIdArg: string, frame: ComputerWindowFrame) => {
    const win = await selectWindow(windowIdArg)
    const center = windowCenter(win)
    const targetX = frame.x + frame.width / 2
    const targetY = frame.y + frame.height / 2
    emitCursor({
      x: Number.isFinite(targetX) ? targetX : center.x,
      y: Number.isFinite(targetY) ? targetY : center.y,
      kind: 'action',
      appName: target.name,
      label: '调整窗口',
    })
    let toolResult
    try {
      toolResult = await driver.setWindowFrame(
        sdk.SetWindowFrameInput.new({
          pid: win.pid,
          windowId: win.windowId,
          x: frame.x,
          y: frame.y,
          width: frame.width,
          height: frame.height,
          session: sessionName,
        }),
        { signal },
      )
    } catch (cause) {
      throw normalizeDriverError(cause, sdk, 'action', signal)
    }
    return formatToolResult(toolResult, 'action', { windowId: win.windowIdStr })
  }

  switch (operation) {
    case 'computer.windows': {
      const opts = args[1] as { onScreenOnly?: boolean } | undefined
      const windows = await listTargetWindows(opts?.onScreenOnly)
      return windows.map((win) => ({
        id: win.windowIdStr,
        title: win.title,
        isOnScreen: win.isOnScreen,
        ...(win.minimized !== undefined ? { minimized: win.minimized } : {}),
        bounds: { ...win.bounds },
      }))
    }

    case 'computer.snapshot': {
      const input = args[1] as string | ComputerSnapshotOptions | undefined
      const opts: ComputerSnapshotOptions = typeof input === 'string' ? { windowId: input } : (input ?? {})
      return readSnapshot(opts)
    }

    case 'computer.screenshot': {
      const win = await selectWindow(String(args[1]))
      const opts = args[2] as { maxImageDimension?: number } | undefined
      let state: WindowStateOutput
      try {
        state = await driver.getWindowState(
          sdk.GetWindowStateInput.new({
            pid: win.pid,
            windowId: win.windowId,
            session: sessionName,
            includeAccessibilityTree: false,
            includeScreenshot: true,
            ...(opts?.maxImageDimension !== undefined ? { maxImageDimension: opts.maxImageDimension } : {}),
          }),
          { signal },
        )
      } catch (cause) {
        throw normalizeDriverError(cause, sdk, 'observation', signal)
      }
      rememberWindowScreenshotMetrics(win, state)
      const image = state.images?.[0]
      const mimeType = image?.mimeType || state.screenshotMimeType
      if (
        !image?.dataBase64 ||
        !mimeType ||
        !/^image\/(?:png|jpeg|webp)$/.test(mimeType) ||
        Buffer.byteLength(image.dataBase64, 'base64') > maxScreenshotBytes
      ) {
        throw new SystemReadError('invalid-input', '窗口截图过大或格式无效')
      }
      return {
        type: 'image',
        mimeType,
        data: image.dataBase64,
        meta: {
          windowId: win.windowIdStr,
          coordinateSpace: 'window-screenshot-pixels',
          windowBounds: state.windowBounds ? { ...state.windowBounds } : { ...win.bounds },
          ...(state.screenshotWidth !== undefined ? { width: state.screenshotWidth } : {}),
          ...(state.screenshotHeight !== undefined ? { height: state.screenshotHeight } : {}),
          ...(state.screenshotScale !== undefined ? { scale: state.screenshotScale } : {}),
          ...(state.snapshotId ? { snapshotId: state.snapshotId } : {}),
        },
      }
    }

    case 'computer.verify': {
      const win = await selectWindow(String(args[1]))
      const expectations = args[2] as ComputerVerifyExpectation[]
      const opts = args[3] as { timeoutMs?: number; stableSamples?: number; includeScreenshot?: boolean } | undefined

      if (canUseNativeVerifyState(expectations)) {
        const predicates = toStatePredicates(sdk, expectations)
        const remainingMs = Math.max(0, deadline - Date.now() - 500)
        const clampedTimeoutMs = Math.min(10_000, remainingMs, Math.max(0, Math.trunc(opts?.timeoutMs ?? 5_000)))
        let toolResult
        try {
          toolResult = await driver.verifyState(
            sdk.VerifyStateInput.new({
              pid: BigInt(win.pid),
              windowId: win.windowId,
              expect: predicates,
              session: sessionName,
              timeoutMs: BigInt(clampedTimeoutMs),
              ...(opts?.stableSamples !== undefined
                ? { stableSamples: BigInt(Math.min(5, Math.max(1, Math.trunc(opts.stableSamples)))) }
                : {}),
              ...(opts?.includeScreenshot !== undefined ? { includeScreenshot: opts.includeScreenshot } : {}),
            }),
            { signal },
          )
        } catch (cause) {
          throw normalizeDriverError(cause, sdk, 'observation', signal)
        }
        let formatted: Record<string, unknown>
        if (toolResult.verification) {
          const v = toolResult.verification
          formatted = {
            status: mapVerificationStatus(v.status),
            stable: v.stable,
            elapsedMs: Number(v.elapsedMs),
            samples: Number(v.samples),
            predicates: v.predicates.map((p) => ({
              index: Number(p.index),
              status: mapVerificationStatus(p.status),
              passed: p.status === sdk.VerificationStatus.Satisfied,
              ...(p.unknownReason !== undefined ? { reason: unknownReasonLabels[p.unknownReason] ?? 'unknown' } : {}),
              ...(p.observedJson ? { detail: p.observedJson } : {}),
            })),
          }
        } else {
          formatted = formatToolResult(toolResult, 'observation', { windowId: win.windowIdStr })
        }
        return opts?.includeScreenshot === true
          ? attachOptionalScreenshot(formatted, toolResult.images?.[0])
          : formatted
      }

      const startedAt = Date.now()
      const maxWait = Math.min(opts?.timeoutMs ?? 5_000, Math.max(0, deadline - startedAt - 500))
      const requiredStable = Math.min(10, Math.max(1, opts?.stableSamples ?? 2))
      const needsElements = expectations.some((item) => Boolean(item.element))
      const needsFocus = expectations.some((item) => item.window?.focused !== undefined)
      let samples = 0
      let consecutive = 0
      let latestPredicates: ReturnType<typeof evaluateExtendedPredicate>[] = []
      let lastWindow: WindowInfo | undefined
      let verifyResult: Record<string, unknown>
      const verifySessionName = `${sessionName}-verify`
      let verifySessionUsed = false

      try {
        for (;;) {
          signal.throwIfAborted()
          samples++
          let currentWindow: WindowInfo | undefined
          let appActive: boolean | undefined
          let elements: WindowElement[] | undefined
          try {
            const listed = await driver.listWindows(sdk.ListWindowsInput.new({ pid: win.pid }), { signal })
            currentWindow = listed.windows.find(
              (item) => item.kind !== 'window_sharing_indicator' && item.windowId === win.windowId,
            )
            lastWindow = currentWindow
            if (needsFocus) {
              const appsOutput = await driver.listApps(sdk.ListAppsInput.new({}), { signal })
              appActive = appsOutput.apps.some((item) => item.pid === win.pid && item.active)
            }
            if (needsElements && currentWindow) {
              verifySessionUsed = true
              const state = await driver.getWindowState(
                sdk.GetWindowStateInput.new({
                  pid: win.pid,
                  windowId: win.windowId,
                  session: verifySessionName,
                  includeAccessibilityTree: true,
                  includeScreenshot: false,
                  treeFormat: 'elements',
                }),
                { signal },
              )
              elements = state.elements
            }
          } catch (cause) {
            throw normalizeDriverError(cause, sdk, 'observation', signal)
          }

          latestPredicates = expectations.map((item, idx) =>
            evaluateExtendedPredicate(item, idx, currentWindow, appActive, elements),
          )
          const allPassed = latestPredicates.every((entry) => entry.passed)
          consecutive = allPassed ? consecutive + 1 : 0
          const elapsedMs = Date.now() - startedAt
          if (consecutive >= requiredStable) {
            verifyResult = { status: 'passed', stable: true, elapsedMs, samples, predicates: latestPredicates }
            break
          }
          if (elapsedMs >= maxWait) {
            verifyResult = {
              status: allPassed ? 'timed_out' : 'failed',
              stable: false,
              elapsedMs,
              samples,
              predicates: latestPredicates,
            }
            break
          }
          await waitDelay(Math.min(200, maxWait - elapsedMs), signal)
        }
      } finally {
        if (verifySessionUsed) {
          await driver.endSession(sdk.EndSessionInput.new({ session: verifySessionName })).catch(() => {})
        }
      }

      if (opts?.includeScreenshot === true && lastWindow) {
        try {
          const state = await driver.getWindowState(
            sdk.GetWindowStateInput.new({
              pid: win.pid,
              windowId: win.windowId,
              session: sessionName,
              includeAccessibilityTree: false,
              includeScreenshot: true,
            }),
            { signal },
          )
          return attachOptionalScreenshot(verifyResult, state.images?.[0], state.screenshotMimeType)
        } catch {
          /* 附带截图抓取失败不影响校验结果返回。 */
        }
      }
      return verifyResult
    }

    case 'computer.launch': {
      const opts = args[1] as { activate?: boolean; urls?: string[] } | undefined
      const payload: Record<string, unknown> = {}
      if (computerPlatformName() === 'win32') {
        if (target.bundleId?.includes('!')) payload.aumid = target.bundleId
        else if (target.launchPath) payload.launch_path = target.launchPath
        else if (target.bundleId) payload.bundle_id = target.bundleId
        else payload.name = target.name
      } else {
        if (target.bundleId) payload.bundle_id = target.bundleId
        else if (target.launchPath) payload.name = target.launchPath
        else payload.name = target.name
      }
      if (opts?.urls?.length) payload.urls = opts.urls

      forgetTokens(targets, target.id)
      let toolResult
      try {
        toolResult = await driver.callTool('launch_app', JSON.stringify(payload), { signal })
      } catch (cause) {
        throw normalizeDriverError(cause, sdk, 'action', signal)
      }
      const formatted = formatToolResult(toolResult, 'action', { appId: target.id, name: target.name })
      if (opts?.activate === true) {
        const pid = typeof formatted.pid === 'number' && formatted.pid > 0 ? formatted.pid : target.processes[0]?.pid
        if (pid) {
          const launchedWindows = Array.isArray(formatted.windows) ? formatted.windows : []
          const firstWindow = launchedWindows[0] as { window_id?: number | string } | undefined
          const firstWindowId =
            firstWindow?.window_id !== undefined && /^\d+$/.test(String(firstWindow.window_id))
              ? BigInt(String(firstWindow.window_id))
              : undefined
          try {
            const bringResult = await driver.callTool('bring_to_front', buildBringToFrontPayload(pid, firstWindowId), {
              signal,
            })
            if (!bringResult.isError) formatted.activated = true
          } catch {
            /* 应用已启动成功，前台激活失败不推翻启动结果。 */
          }
        }
      }
      return sanitizeJsonValue(formatted)
    }

    case 'computer.click':
      return executeClick(args[1] as ComputerClickTarget, args[2] as ComputerClickOptions | undefined)

    case 'computer.setValue':
      return executeSetValue(String(args[1]), String(args[2]), args[3] as { windowId?: string } | undefined)

    case 'computer.type':
      return executeType(String(args[1]), String(args[2]))

    case 'computer.press':
      return executePress(
        String(args[1]),
        String(args[2]),
        args[3] as { modifiers?: string[]; focus?: boolean } | undefined,
      )

    case 'computer.scroll':
      return executeScroll(
        String(args[1]),
        args[2] as ComputerScrollDirection,
        args[3] as
          | { x?: number; y?: number; amount?: number; by?: ComputerScrollUnit; delivery?: ComputerDeliveryMode }
          | undefined,
      )

    case 'computer.drag':
      return executeDrag(
        String(args[1]),
        args[2] as ComputerPoint,
        args[3] as ComputerPoint,
        args[4] as
          { button?: ComputerMouseButton; durationMs?: number; steps?: number; modifiers?: string[] } | undefined,
      )

    case 'computer.menu':
      return executeMenu(
        String(args[1]),
        args[2] as string[],
        args[3] as { delivery?: ComputerDeliveryMode } | undefined,
      )

    case 'computer.windowFrame':
      return executeWindowFrame(String(args[1]), args[2] as ComputerWindowFrame)

    case 'computer.batch': {
      const win = await selectWindow(String(args[1]))
      const steps = args[2] as ComputerBatchStep[]
      const opts = args[3] as { observe?: boolean } | undefined
      const parsedSteps = steps.map((step, index) => parseBatchStep(step, index, win.windowIdStr))
      const completed: Array<{ index: number; tool: string; result: unknown }> = []

      for (let index = 0; index < parsedSteps.length; index++) {
        signal.throwIfAborted()
        const step = parsedSteps[index]!
        if (Date.now() >= deadline) {
          return {
            ok: false,
            completed: completed.length,
            total: parsedSteps.length,
            steps: completed,
            error: {
              stepIndex: index,
              tool: step.tool,
              code: 'timeout',
              message: '批量操作超时，后续步骤未执行',
              details: buildErrorDetails({ phase: 'action', delivery: 'not_delivered' }),
            },
          }
        }
        try {
          let stepResult: unknown
          switch (step.tool) {
            case 'click':
              stepResult = await executeClick(step.target, step.options)
              break
            case 'setValue':
              stepResult = await executeSetValue(step.ref, step.text, { windowId: win.windowIdStr })
              break
            case 'type':
              stepResult = await executeType(win.windowIdStr, step.text)
              break
            case 'press':
              stepResult = await executePress(win.windowIdStr, step.key, step.options)
              break
            case 'scroll':
              stepResult = await executeScroll(win.windowIdStr, step.direction, step.options)
              break
            case 'drag':
              stepResult = await executeDrag(win.windowIdStr, step.from, step.to, step.options)
              break
            case 'menu':
              stepResult = await executeMenu(win.windowIdStr, step.path, step.options)
              break
            case 'windowFrame':
              stepResult = await executeWindowFrame(win.windowIdStr, step.frame)
              break
          }
          completed.push({ index, tool: step.tool, result: stepResult })
        } catch (cause) {
          if (signal.aborted) throw normalizeDriverError(cause, sdk, 'action', signal)
          const normalized = normalizeDriverError(cause, sdk, 'action', signal)
          return {
            ok: false,
            completed: completed.length,
            total: parsedSteps.length,
            steps: completed,
            error: {
              stepIndex: index,
              tool: step.tool,
              code: normalized.code,
              message: normalized.message,
              ...(normalized.details ? { details: normalized.details } : {}),
            },
          }
        }
      }

      let observation: Record<string, unknown> | undefined
      let observationError: string | undefined
      if (opts?.observe !== false && Date.now() < deadline) {
        try {
          observation = await readSnapshot({ windowId: win.windowIdStr, since: 'latest' })
        } catch (cause) {
          if (signal.aborted) throw normalizeDriverError(cause, sdk, 'observation', signal)
          observationError = cause instanceof Error ? cause.message : '操作后观察窗口状态失败'
        }
      }

      const response: Record<string, unknown> = {
        ok: true,
        completed: completed.length,
        total: parsedSteps.length,
        steps: completed,
        ...(observation ? { observation } : {}),
        ...(observationError ? { observationError } : {}),
      }
      if (jsonBytes(response) <= maxJsonBudgetBytes) return response

      const compactBase: Record<string, unknown> = {
        ok: true,
        completed: completed.length,
        total: parsedSteps.length,
        steps: completed.map(({ index, tool }) => ({ index, tool, ok: true })),
        ...(observationError ? { observationError } : {}),
      }
      if (observation) {
        const withObservation = { ...compactBase, observation }
        if (jsonBytes(withObservation) <= maxJsonBudgetBytes) return withObservation
        return {
          ...compactBase,
          observationTruncated: true,
          truncationHint: batchObservationTruncationHint,
        }
      }
      return compactBase
    }

    default:
      throw new SystemReadError('not-supported', '未知的电脑操作')
  }
}
