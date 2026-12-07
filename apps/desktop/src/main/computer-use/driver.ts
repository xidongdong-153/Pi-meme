import { app } from 'electron'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type {
  ActionCommit,
  ActionDeliveryMode,
  ActionEffect,
  ActionEscalationReason,
  ActionEscalationTarget,
  ActionEvidenceKind,
  ActionResult,
  ActionRoute,
  CuaDriverLike,
  ToolResult,
} from '@trycua/cua-driver'
import { SystemReadError, type ReadErrorCode, type SystemReadErrorDetails } from '@pi-meme/contracts/system-read'

export type CuaSdk = typeof import('@trycua/cua-driver')
export type ComputerPhase = 'target' | 'focus' | 'observation' | 'action'

export function isComputerUseSupportedPlatform(): boolean {
  return (
    (process.platform === 'darwin' || process.platform === 'win32') &&
    (process.arch === 'arm64' || process.arch === 'x64')
  )
}

export function computerPlatformName(): 'darwin' | 'win32' {
  return process.platform === 'win32' ? 'win32' : 'darwin'
}

let sdkPromise: Promise<CuaSdk> | undefined
let driverInstance: CuaDriverLike | undefined
let driverInitPromise: Promise<CuaDriverLike> | undefined
const activeSessions = new Set<string>()

function resolveCuaSdkSpecifier(): string {
  if (!app.isPackaged) return '@trycua/cua-driver'
  // 打包后 @trycua 与 @ubjs 均解包至 app.asar.unpacked；必须从真实磁盘 URL 导入，
  // 否则 @ubjs/node 的 resolveLibPath 会返回含 app.asar 的虚拟路径导致 dlopen 返回 ENOTDIR。
  const unpackedEntry = path.join(
    process.resourcesPath,
    'app.asar.unpacked',
    'node_modules',
    '@trycua',
    'cua-driver',
    'dist',
    'index.js',
  )
  if (!existsSync(unpackedEntry)) {
    throw new SystemReadError(
      'not-loaded',
      '本机电脑操控驱动文件缺失，请重新安装或重新打包应用',
      buildErrorDetails({
        nativeCode: 'driver_missing',
        phase: 'target',
        delivery: 'not_delivered',
        recovery: '缺少解包后的 @trycua/cua-driver 运行时文件',
      }),
    )
  }
  return pathToFileURL(unpackedEntry).href
}

export async function loadCuaSdk(): Promise<CuaSdk> {
  if (!sdkPromise) {
    const specifier = resolveCuaSdkSpecifier()
    const pending =
      specifier === '@trycua/cua-driver'
        ? import('@trycua/cua-driver')
        : (import(/* @vite-ignore */ specifier) as Promise<CuaSdk>)
    sdkPromise = pending.catch((cause) => {
      sdkPromise = undefined
      console.error('[computer-use] 加载 @trycua/cua-driver 失败:', cause)
      if (cause instanceof SystemReadError) throw cause
      const rawMessage = cause instanceof Error ? cause.message : String(cause)
      const code = cause && typeof cause === 'object' && 'code' in cause ? String(cause.code) : 'driver_load_failed'
      throw new SystemReadError(
        'not-loaded',
        '本机电脑操控驱动加载失败，请检查安装包完整性后重试',
        buildErrorDetails({
          nativeCode: code,
          phase: 'target',
          delivery: 'not_delivered',
          recovery: sanitizeMessage(rawMessage, '无法加载 @trycua/cua-driver 原生动态库'),
        }),
      )
    })
  }
  return sdkPromise
}

export async function acquireDriver(): Promise<CuaDriverLike> {
  if (driverInstance) return driverInstance
  if (!driverInitPromise) {
    driverInitPromise = (async () => {
      const sdk = await loadCuaSdk()
      try {
        const created = sdk.CuaDriver.create({ embedded: true, claudeCodeCompatibility: false })
        driverInstance = created
        return created
      } catch (cause) {
        throw normalizeDriverError(cause, sdk, 'target')
      } finally {
        driverInitPromise = undefined
      }
    })()
  }
  return driverInitPromise
}

export async function setSessionAgentCursor(
  sessionName: string,
  enabled: boolean,
  signal?: AbortSignal,
): Promise<boolean> {
  if (!driverInstance || !activeSessions.has(sessionName)) return false
  const sdk = await loadCuaSdk()
  try {
    const result = await driverInstance.setAgentCursorEnabled(
      sdk.SetAgentCursorEnabledInput.new({ session: sessionName, enabled }),
      signal ? { signal } : undefined,
    )
    return !result.isError
  } catch (cause) {
    if (signal?.aborted) throw normalizeDriverError(cause, sdk, 'target', signal)
    return false
  }
}

export async function startRunSession(
  sessionName: string,
  options?: { agentCursor?: boolean },
  signal?: AbortSignal,
): Promise<{ nativeCursorAvailable: boolean }> {
  const [sdk, driver] = await Promise.all([loadCuaSdk(), acquireDriver()])
  try {
    await driver.startSession(
      sdk.StartSessionInput.new({
        session: sessionName,
        cursorBadge: sdk.CursorBadgeSelection.new({ showSessionLabel: true }),
      }),
      signal ? { signal } : undefined,
    )
    activeSessions.add(sessionName)
  } catch (cause) {
    throw normalizeDriverError(cause, sdk, 'target', signal)
  }
  const nativeCursorAvailable = await setSessionAgentCursor(sessionName, options?.agentCursor ?? true, signal)
  return { nativeCursorAvailable }
}

export async function endRunSession(sessionName: string): Promise<void> {
  if (!activeSessions.delete(sessionName) || !driverInstance || !sdkPromise) return
  try {
    const sdk = await sdkPromise
    await driverInstance.endSession(sdk.EndSessionInput.new({ session: sessionName }))
  } catch {
    /* 结束会话清理阶段的错误忽略，避免影响主流程退出。 */
  }
}

export async function releaseDriver(): Promise<void> {
  const instance = driverInstance
  const pending = driverInitPromise
  driverInstance = undefined
  driverInitPromise = undefined
  const sessions = new Set(activeSessions)
  activeSessions.clear()
  const target = instance ?? (pending ? await pending.catch(() => undefined) : undefined)
  if (!target) return
  for (const sessionName of activeSessions) sessions.add(sessionName)
  activeSessions.clear()
  if (sessions.size > 0 && sdkPromise) {
    try {
      const sdk = await sdkPromise
      await Promise.allSettled(
        [...sessions].map((sessionName) => target.endSession(sdk.EndSessionInput.new({ session: sessionName }))),
      )
    } catch {
      /* 关闭阶段的会话清理异常不向上传播。 */
    }
  }
  try {
    await target.shutdown()
  } catch {
    /* 关闭阶段的异常不向上传播。 */
  }
  try {
    if ('uniffiDestroy' in target && typeof target.uniffiDestroy === 'function') {
      ;(target as { uniffiDestroy: () => void }).uniffiDestroy()
    }
  } catch {
    /* 原生句柄销毁异常不向上传播。 */
  }
}

const effectNames: Record<ActionEffect, string> = {
  0: 'confirmed',
  1: 'partial',
  2: 'unverifiable',
  3: 'suspected_noop',
  4: 'refused',
}

const routeNames: Record<ActionRoute, string> = {
  0: 'accessibility',
  1: 'synthetic_events',
  2: 'global_input',
  3: 'system_api',
  4: 'dom',
  5: 'trusted_input',
}

const deliveryModeNames: Record<ActionDeliveryMode, string> = {
  0: 'background',
  1: 'foreground',
  2: 'not_applicable',
  3: 'unknown',
}

const commitNames: Record<ActionCommit, string> = {
  0: 'committed',
  1: 'not_committed',
  2: 'unproven',
}

const evidenceKindNames: Record<ActionEvidenceKind, string> = {
  0: 'value_readback',
  1: 'window_change',
}

const escalationTargetNames: Record<ActionEscalationTarget, string> = {
  0: 'pixel',
  1: 'foreground',
  2: 'page',
  3: 'session',
}

const escalationReasonNames: Record<ActionEscalationReason, string> = {
  0: 'route_unavailable',
  1: 'delivery_failed',
  2: 'effect_unconfirmed',
  3: 'suspected_noop',
  4: 'permission_required',
}

function truncateText(value: string, max: number): string {
  const trimmed = value.trim()
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed
}

function sanitizeMessage(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const firstParagraph = value.split(/\r?\n\s*at\s+/u)[0]?.trim()
  if (!firstParagraph) return fallback
  return truncateText(firstParagraph, 350)
}

export function buildErrorDetails(raw: {
  nativeCode?: string
  phase?: ComputerPhase
  reason?: string
  delivery?: SystemReadErrorDetails['delivery']
  retry?: SystemReadErrorDetails['retry']
  recovery?: string
}): SystemReadErrorDetails {
  const details: SystemReadErrorDetails = {}
  if (raw.nativeCode?.trim()) details.nativeCode = truncateText(raw.nativeCode, 100)
  if (raw.phase) details.phase = raw.phase
  if (raw.reason?.trim()) details.reason = truncateText(raw.reason, 100)
  if (raw.delivery) details.delivery = raw.delivery
  if (raw.retry) details.retry = raw.retry
  if (raw.recovery?.trim()) details.recovery = truncateText(raw.recovery, 450)
  return details
}

const exactErrorCodes = new Map<string, ReadErrorCode>([
  ['app_not_found', 'not-found'],
  ['window_not_found', 'not-found'],
  ['element_not_found', 'not-found'],
  ['target_not_found', 'not-found'],
  ['menu_not_found', 'not-found'],
  ['menu_item_not_found', 'not-found'],
  ['capture_not_found', 'not-found'],
  ['bring_to_front_pid_not_found', 'not-found'],
  ['not_found', 'not-found'],
  ['stale_token', 'stale-cursor'],
  ['stale_element', 'stale-cursor'],
  ['stale_ref', 'stale-cursor'],
  ['stale_snapshot', 'stale-cursor'],
  ['snapshot_not_found', 'stale-cursor'],
  ['unknown_snapshot', 'stale-cursor'],
  ['capture_expired', 'stale-cursor'],
  ['capture_stale', 'stale-cursor'],
  ['capture_generation_mismatch', 'stale-cursor'],
  ['permission_denied', 'permission-denied'],
  ['perm_denied', 'permission-denied'],
  ['accessibility_denied', 'permission-denied'],
  ['screen_recording_denied', 'permission-denied'],
  ['automation_consent_required', 'permission-denied'],
  ['authorization_denied', 'permission-denied'],
  ['authorization_refused', 'permission-denied'],
  ['permission_required', 'permission-denied'],
  ['background_unavailable', 'not-supported'],
  ['action_not_supported', 'not-supported'],
  ['unsupported', 'not-supported'],
  ['unsupported_target', 'not-supported'],
  ['unsupported_platform', 'not-supported'],
  ['policy_denied', 'not-supported'],
  ['not_supported', 'not-supported'],
  ['file_name_needs_rename', 'not-supported'],
  ['invalid_arguments', 'invalid-input'],
  ['invalid_args', 'invalid-input'],
  ['invalid_input', 'invalid-input'],
  ['ambiguous_target', 'invalid-input'],
  ['invalid_predicate', 'invalid-input'],
  ['multi_match', 'invalid-input'],
  ['timeout', 'timeout'],
  ['timed_out', 'timeout'],
  ['deadline_exceeded', 'timeout'],
  ['cancelled', 'cancelled'],
  ['canceled', 'cancelled'],
  ['aborted', 'cancelled'],
  ['interrupted', 'cancelled'],
  ['action_interrupted', 'cancelled'],
  ['not_available', 'not-loaded'],
  ['not_ready', 'not-loaded'],
  ['focus_verification', 'not-loaded'],
  ['bring_to_front_pid_not_application', 'not-loaded'],
  ['window_minimized', 'not-loaded'],
  ['window_not_visible', 'not-loaded'],
])

export function mapNativeErrorCode(code: string | undefined): ReadErrorCode {
  if (!code) return 'internal-error'
  const normalized = code.trim().toLowerCase()
  const exact = exactErrorCodes.get(normalized)
  if (exact) return exact
  if (normalized.includes('not_found') || normalized.includes('missing')) return 'not-found'
  if (normalized.includes('stale') || normalized.includes('expired')) return 'stale-cursor'
  if (normalized.includes('perm') || normalized.includes('consent') || normalized.includes('auth')) {
    return 'permission-denied'
  }
  if (normalized.includes('timeout') || normalized.includes('timed_out')) return 'timeout'
  if (normalized.includes('cancel') || normalized.includes('abort') || normalized.includes('interrupt')) {
    return 'cancelled'
  }
  if (normalized.includes('invalid') || normalized.includes('ambiguous')) return 'invalid-input'
  if (normalized.includes('unsupported') || normalized.includes('unavailable') || normalized.includes('denied')) {
    return 'not-supported'
  }
  return 'internal-error'
}

function defaultRecoveryForCode(nativeCode: string | undefined): string | undefined {
  const code = nativeCode?.trim().toLowerCase() ?? ''
  if (code === 'background_unavailable') {
    return '当前窗口不支持后台投递；若任务允许激活窗口，可显式传入 delivery:"foreground" 后重试'
  }
  if (code.includes('stale') || code.includes('snapshot') || code.includes('expired')) {
    return '重新调用 computer.snapshot 获取最新 element_token 或窗口快照'
  }
  if (code.includes('window_not_found') || code === 'ambiguous_target') {
    return '重新调用 computer.windows 读取该应用的窗口并选择窗口 ID'
  }
  if (code.includes('app_not_found')) {
    return '先调用 computer.apps 确认应用标识，或使用 computer.launch 启动应用'
  }
  if (code.includes('menu')) {
    return '核对应用原生菜单层级路径后重试，必要时传 delivery:"foreground"'
  }
  if (code.includes('perm') || code.includes('consent')) {
    return '请在系统设置中检查本应用的辅助功能、屏幕录制或自动化权限'
  }
  return undefined
}

function isDefinitelyNotDelivered(code: string | undefined): boolean {
  const normalized = code?.trim().toLowerCase() ?? ''
  return (
    normalized === 'background_unavailable' ||
    normalized.includes('not_found') ||
    normalized.includes('stale') ||
    normalized.includes('invalid') ||
    normalized.includes('ambiguous') ||
    normalized.includes('perm') ||
    normalized.includes('consent') ||
    normalized.includes('denied') ||
    normalized.includes('unsupported') ||
    normalized.includes('unavailable')
  )
}

export function actionResultRefusalError(
  result: ActionResult,
  phase: ComputerPhase,
  fallbackMessage?: string,
): SystemReadError {
  const nativeCode = result.error?.code || 'action_refused'
  const readCode = mapNativeErrorCode(nativeCode)
  const message = sanitizeMessage(result.summary ?? fallbackMessage, '本机操作被拒绝执行')
  const recovery = result.hint ?? result.error?.hint ?? defaultRecoveryForCode(nativeCode)
  return new SystemReadError(
    readCode,
    message,
    buildErrorDetails({
      nativeCode,
      phase,
      reason: nativeCode === 'background_unavailable' ? 'background_unavailable' : undefined,
      delivery: 'not_delivered',
      retry: 'safe',
      recovery,
    }),
  )
}

export function normalizeDriverError(
  cause: unknown,
  sdk: CuaSdk | undefined,
  phase: ComputerPhase,
  signal?: AbortSignal,
): SystemReadError {
  if (cause instanceof SystemReadError) return cause
  if (signal?.aborted || (cause instanceof Error && cause.name === 'AbortError')) {
    const uncertain = phase === 'action' || phase === 'focus'
    return new SystemReadError(
      'cancelled',
      '电脑操作已停止',
      buildErrorDetails({
        phase,
        delivery: uncertain ? 'delivery_uncertain' : 'not_delivered',
        retry: uncertain ? 'unsafe' : undefined,
        recovery: uncertain ? '操作已中断，请先回读界面确认当前状态' : undefined,
      }),
    )
  }
  if (sdk && cause != null && typeof cause === 'object' && sdk.DriverError.instanceOf(cause)) {
    const { DriverError_Tags, ActionCompletion } = sdk
    switch (cause.tag) {
      case DriverError_Tags.ActionInterrupted: {
        const completion = cause.inner.completion
        const delivery: SystemReadErrorDetails['delivery'] =
          completion === ActionCompletion.NotStarted
            ? 'not_delivered'
            : completion === ActionCompletion.Completed
              ? 'delivered_verified'
              : 'delivery_uncertain'
        const uncertain = delivery === 'delivery_uncertain'
        return new SystemReadError(
          'cancelled',
          sanitizeMessage(cause.inner.reason, '电脑操作已中断'),
          buildErrorDetails({
            nativeCode: 'action_interrupted',
            phase,
            delivery,
            retry: delivery === 'not_delivered' ? 'safe' : uncertain ? 'unsafe' : undefined,
            recovery: uncertain ? '操作已被中断且状态未知，请先回读界面确认当前状态' : undefined,
          }),
        )
      }
      case DriverError_Tags.Tool: {
        const { errorCode, message, tool } = cause.inner
        const nativeCode = errorCode || tool || 'tool_error'
        const readCode = mapNativeErrorCode(errorCode)
        const notDelivered = phase !== 'action' && phase !== 'focus' ? true : isDefinitelyNotDelivered(errorCode)
        return new SystemReadError(
          readCode,
          sanitizeMessage(message, '本机操作失败'),
          buildErrorDetails({
            nativeCode,
            phase,
            reason: errorCode === 'background_unavailable' ? 'background_unavailable' : undefined,
            delivery: notDelivered ? 'not_delivered' : 'delivery_uncertain',
            retry: notDelivered ? 'safe' : 'unsafe',
            recovery:
              defaultRecoveryForCode(errorCode) ??
              (notDelivered ? undefined : '先使用 computer.snapshot 或 computer.verify 回读界面状态'),
          }),
        )
      }
      case DriverError_Tags.InvalidArguments:
        return new SystemReadError(
          'invalid-input',
          sanitizeMessage(cause.inner.reason, '电脑操作参数无效'),
          buildErrorDetails({ nativeCode: 'invalid_arguments', phase, delivery: 'not_delivered', retry: 'safe' }),
        )
      case DriverError_Tags.Configuration:
        return new SystemReadError(
          'not-supported',
          sanitizeMessage(cause.inner.reason, '本机电脑操控驱动配置不可用'),
          buildErrorDetails({ nativeCode: 'configuration', phase, delivery: 'not_delivered' }),
        )
      case DriverError_Tags.Transport: {
        const uncertain = phase === 'action' || phase === 'focus'
        return new SystemReadError(
          'disconnected',
          '本机电脑操控驱动通信异常',
          buildErrorDetails({
            nativeCode: 'transport',
            phase,
            delivery: uncertain ? 'delivery_uncertain' : 'not_delivered',
            retry: uncertain ? 'unsafe' : undefined,
            recovery: uncertain ? '驱动通信中断，请先回读界面确认当前状态' : '请重试操作',
          }),
        )
      }
      case DriverError_Tags.Protocol: {
        const uncertain = phase === 'action' || phase === 'focus'
        return new SystemReadError(
          'internal-error',
          '本机电脑操控驱动协议异常',
          buildErrorDetails({
            nativeCode: 'protocol',
            phase,
            delivery: uncertain ? 'delivery_uncertain' : 'not_delivered',
            retry: uncertain ? 'unsafe' : undefined,
            recovery: uncertain ? '请先回读界面确认当前状态' : undefined,
          }),
        )
      }
      case DriverError_Tags.Shutdown:
        return new SystemReadError(
          'cancelled',
          '本机电脑操控驱动已关闭',
          buildErrorDetails({ nativeCode: 'shutdown', phase, delivery: 'not_delivered' }),
        )
      case DriverError_Tags.RuntimeAlreadyExists:
        return new SystemReadError(
          'not-loaded',
          '本机电脑操控驱动实例冲突，请稍后重试',
          buildErrorDetails({ nativeCode: 'runtime_already_exists', phase, delivery: 'not_delivered' }),
        )
      case DriverError_Tags.Worker:
      case DriverError_Tags.Remote: {
        const uncertain = phase === 'action' || phase === 'focus'
        return new SystemReadError(
          'internal-error',
          '本机电脑操控执行异常',
          buildErrorDetails({
            nativeCode: cause.tag.toLowerCase(),
            phase,
            delivery: uncertain ? 'delivery_uncertain' : 'not_delivered',
            retry: uncertain ? 'unsafe' : undefined,
            recovery: uncertain ? '请先回读界面确认当前状态' : undefined,
          }),
        )
      }
    }
  }
  const uncertain = phase === 'action' || phase === 'focus'
  return new SystemReadError(
    'internal-error',
    '本机电脑操作执行失败，请检查电脑操控设置后重试',
    buildErrorDetails({
      phase,
      ...(uncertain
        ? { delivery: 'delivery_uncertain', retry: 'unsafe', recovery: '请先回读界面确认当前状态' }
        : { delivery: 'not_delivered' }),
    }),
  )
}

export function sanitizeJsonValue(value: unknown): unknown {
  if (typeof value === 'bigint') {
    const asNumber = Number(value)
    return Number.isSafeInteger(asNumber) ? asNumber : value.toString()
  }
  if (Array.isArray(value)) return value.map((item) => sanitizeJsonValue(item))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value)) {
      if (entry !== undefined) out[key] = sanitizeJsonValue(entry)
    }
    return out
  }
  return value
}

function parseJsonSafe(raw: string | undefined): unknown {
  if (!raw?.trim()) return undefined
  try {
    return sanitizeJsonValue(JSON.parse(raw))
  } catch {
    return undefined
  }
}

export function formatActionResult(
  result: ActionResult,
  resolvedTarget?: Record<string, unknown>,
): Record<string, unknown> {
  const formatted: Record<string, unknown> = {
    effect: effectNames[result.effect] ?? 'unverifiable',
    route: routeNames[result.route] ?? 'accessibility',
  }
  if (result.delivery) {
    formatted.delivery = {
      mode: deliveryModeNames[result.delivery.mode] ?? 'unknown',
      ...(result.delivery.deliveredCount !== undefined ? { deliveredCount: result.delivery.deliveredCount } : {}),
    }
  }
  if (result.committed !== undefined) {
    formatted.committed = commitNames[result.committed] ?? 'unproven'
  }
  if (result.evidence?.length) {
    formatted.evidence = result.evidence.map((entry) => ({
      kind: evidenceKindNames[entry.kind] ?? 'value_readback',
      ...(entry.detail ? { detail: entry.detail } : {}),
    }))
  }
  if (result.escalation) {
    formatted.escalation = {
      target: escalationTargetNames[result.escalation.target] ?? 'foreground',
      reason: escalationReasonNames[result.escalation.reason] ?? 'effect_unconfirmed',
    }
  }
  if (result.summary) formatted.summary = result.summary
  if (result.error) {
    formatted.error = {
      code: result.error.code,
      ...(result.error.hint ? { hint: result.error.hint } : {}),
    }
  }
  if (result.hint) formatted.hint = result.hint
  if (result.nextCall) {
    formatted.nextCall = {
      tool: result.nextCall.tool,
      arguments: parseJsonSafe(result.nextCall.arguments) ?? result.nextCall.arguments,
    }
  }
  if (resolvedTarget && Object.keys(resolvedTarget).length > 0) {
    formatted.resolvedTarget = sanitizeJsonValue(resolvedTarget)
  }
  return formatted
}

export function formatToolResult(
  result: ToolResult,
  phase: ComputerPhase,
  resolvedTarget?: Record<string, unknown>,
): Record<string, unknown> {
  if (result.action?.effect === 4) {
    throw actionResultRefusalError(result.action, phase, result.text)
  }
  const structured = parseJsonSafe(result.structuredJson)
  const structuredObj =
    structured && typeof structured === 'object' && !Array.isArray(structured)
      ? (structured as Record<string, unknown>)
      : undefined

  if (result.isError) {
    const structuredCode = typeof structuredObj?.code === 'string' ? structuredObj.code : undefined
    const structuredHint = typeof structuredObj?.hint === 'string' ? structuredObj.hint : undefined
    const nativeCode = result.errorCode ?? structuredCode ?? 'tool_error'
    const readCode = mapNativeErrorCode(nativeCode)
    const notDelivered = phase !== 'action' && phase !== 'focus' ? true : isDefinitelyNotDelivered(nativeCode)
    throw new SystemReadError(
      readCode,
      sanitizeMessage(result.text, '本机操作失败'),
      buildErrorDetails({
        nativeCode,
        phase,
        reason: nativeCode === 'background_unavailable' ? 'background_unavailable' : undefined,
        delivery: notDelivered ? 'not_delivered' : 'delivery_uncertain',
        retry: notDelivered ? 'safe' : 'unsafe',
        recovery:
          structuredHint ??
          defaultRecoveryForCode(nativeCode) ??
          (notDelivered ? undefined : '先使用 computer.snapshot 或 computer.verify 回读界面状态'),
      }),
    )
  }

  if (result.action) {
    const formatted = formatActionResult(result.action, resolvedTarget)
    if (!formatted.summary && result.text.trim()) {
      formatted.summary = truncateText(result.text, 500)
    }
    if (structuredObj && formatted.committed === undefined && typeof structuredObj.committed === 'string') {
      formatted.committed = structuredObj.committed
    }
    return formatted
  }

  if (structuredObj) {
    return {
      ...structuredObj,
      ...(result.text.trim() && !structuredObj.summary ? { summary: truncateText(result.text, 500) } : {}),
      ...(resolvedTarget && Object.keys(resolvedTarget).length > 0
        ? { resolvedTarget: sanitizeJsonValue(resolvedTarget) }
        : {}),
    }
  }

  return {
    ok: true,
    ...(result.text.trim() ? { summary: truncateText(result.text, 500) } : {}),
    ...(resolvedTarget && Object.keys(resolvedTarget).length > 0
      ? { resolvedTarget: sanitizeJsonValue(resolvedTarget) }
      : {}),
  }
}
