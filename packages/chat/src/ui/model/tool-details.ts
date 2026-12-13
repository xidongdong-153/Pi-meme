import type { PiImage } from '@pi-meme/contracts/pi'
import type { ActivityItem } from './types'

export type ToolKind =
  'command' | 'read' | 'write' | 'edit' | 'search' | 'image' | 'image-generation' | 'computer' | 'generic'

const commandExecutionNames = new Set([
  'bash',
  'powershell',
  'exec_command',
  'execute_command',
  'run_command',
  'run_terminal_cmd',
  'run_terminal_command',
])

export function isCommandExecution(item: ActivityItem): boolean {
  if (item.type === 'thinking' || item.type === 'narration') return false
  const name =
    (item.name ?? '')
      .toLowerCase()
      .split(/__|[.:/]/u)
      .at(-1) ?? ''
  return commandExecutionNames.has(name)
}

function isImagePath(pathStr: string): boolean {
  if (!pathStr) return false
  return /\.(?:png|jpe?g|gif|webp|svg|bmp|ico)$/i.test(pathStr)
}

function getBasename(pathStr: string): string {
  if (!pathStr) return ''
  const normalized = pathStr.replace(/\\/g, '/')
  const parts = normalized.split('/')
  return parts[parts.length - 1] || pathStr
}

type FileChangeStats = { insertions: number; deletions: number; created?: boolean }
const fileStats = new WeakMap<object, { patch: string; stats: FileChangeStats }>()

export function fileChangeStats(result: unknown): FileChangeStats | undefined {
  if (!result || typeof result !== 'object') return
  const value = result as Record<string, unknown>
  const details =
    value.details && typeof value.details === 'object' ? (value.details as Record<string, unknown>) : value
  if (typeof details.patch !== 'string') return
  const created = typeof details.created === 'boolean' ? details.created : undefined
  const cached = fileStats.get(details)
  if (cached?.patch === details.patch && cached.stats.created === created) return cached.stats
  let insertions = 0
  let deletions = 0
  for (const line of details.patch.split('\n')) {
    if (line.startsWith('+') && !line.startsWith('+++')) insertions++
    if (line.startsWith('-') && !line.startsWith('---')) deletions++
  }
  const stats = { insertions, deletions, created }
  fileStats.set(details, { patch: details.patch, stats })
  return stats
}

export function extractFilePatch(result: unknown): string | null {
  if (result && typeof result === 'object') {
    const value = result as Record<string, unknown>
    const details =
      value.details && typeof value.details === 'object' ? (value.details as Record<string, unknown>) : value
    if (typeof details.patch === 'string' && details.patch.trim()) return details.patch
  }
  return extractDiff(result)
}

export function extractDiff(result: unknown): string | null {
  if (!result) return null
  if (typeof result === 'string') {
    if (result.includes('@@') && (result.includes('\n+') || result.includes('\n-'))) {
      return result.trim()
    }
    return null
  }
  if (typeof result === 'object') {
    const rec = result as Record<string, unknown>
    if (typeof rec.diff === 'string' && rec.diff.trim()) return rec.diff.trim()
    if (typeof rec.patch === 'string' && rec.patch.trim()) return rec.patch.trim()
    if (rec.details && typeof rec.details === 'object') {
      const details = rec.details as Record<string, unknown>
      if (typeof details.diff === 'string' && details.diff.trim()) return details.diff.trim()
      if (typeof details.patch === 'string' && details.patch.trim()) return details.patch.trim()
    }
  }
  return null
}

const resultImages = new WeakMap<unknown[], PiImage[]>()
const noImages: PiImage[] = []

export function extractImages(result: unknown): PiImage[] {
  const content = Array.isArray(result) ? result : objectRecord(result)?.content
  if (!Array.isArray(content)) return noImages
  const cached = resultImages.get(content)
  if (cached) return cached
  // 历史窗口可能只带 previewRef 和空 data，保留原图块供打开时读取。
  const images = content.filter(
    (block): block is PiImage =>
      block?.type === 'image' && typeof block.data === 'string' && typeof block.mimeType === 'string',
  )
  resultImages.set(content, images)
  return images
}

/** 与 formatDetailValue 的空文本规则一致，折叠行无需串行化完整输出。 */
export function hasDetailValue(value: unknown): boolean {
  if (value == null || value === '') return false
  const content = Array.isArray(value) ? value : objectRecord(value)?.content
  if (!Array.isArray(content)) return true
  let emptyPart = false
  for (const block of content) {
    const text = typeof block === 'string' ? block : block?.text
    if (typeof text !== 'string') {
      if (block?.type === 'image') continue
      return true
    }
    // 两个空文本块之间仍有换行符。
    if (text || emptyPart) return true
    emptyPart = true
  }
  return false
}

export function formatDetailValue(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'object') {
    const rec = (Array.isArray(value) ? { content: value } : value) as Record<string, unknown>
    if (Array.isArray(rec.content)) {
      const parts: string[] = []
      for (const b of rec.content) {
        if (typeof b === 'string') parts.push(b)
        else if (b && typeof b === 'object' && 'text' in b && typeof b.text === 'string') {
          parts.push(b.text)
        } else if (b && typeof b === 'object' && 'type' in b && b.type === 'image') {
          continue
        } else {
          parts.push(JSON.stringify(b, null, 2))
        }
      }
      return parts.join('\n')
    }
    return JSON.stringify(value, null, 2)
  }
  return String(value)
}

export type ComputerToolInfo = {
  operation: string
  action: string
  app: string
  windowId?: string
  query?: string
  since?: string
  ref?: string
  coordinates?: { x: number; y: number; captureId?: string }
  dragTo?: { x: number; y: number }
  text?: string
  key?: string
  modifiers?: string[]
  delivery?: string
  button?: string
  count?: number
  direction?: string
  amount?: number
  scrollBy?: string
  menuPath?: string[]
  stepsCount?: number
  stepTools?: string[]
  expectCount?: number
  frame?: { x: number; y: number; width: number; height: number }
  isWrite: boolean
}

const computerWriteActions = new Set([
  'launch',
  'click',
  'setValue',
  'type',
  'press',
  'scroll',
  'drag',
  'menu',
  'windowFrame',
  'batch',
])

const computerDirectionLabels: Record<string, string> = {
  up: '上',
  down: '下',
  left: '左',
  right: '右',
}

function objectRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
}

function resultString(value: unknown) {
  return typeof value === 'string' && value ? value : undefined
}

function finiteNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items = value.filter((item): item is string => typeof item === 'string' && item.length > 0)
  return items.length > 0 ? items : undefined
}

function parsePoint(value: unknown): { x: number; y: number; captureId?: string } | undefined {
  const rec = objectRecord(value)
  if (!rec) return undefined
  const x = finiteNumber(rec.x)
  const y = finiteNumber(rec.y)
  if (x === undefined || y === undefined) return undefined
  const captureId = resultString(rec.captureId)
  return captureId ? { x, y, captureId } : { x, y }
}

function parseFrame(value: unknown): { x: number; y: number; width: number; height: number } | undefined {
  const rec = objectRecord(value)
  if (!rec) return undefined
  const x = finiteNumber(rec.x)
  const y = finiteNumber(rec.y)
  const width = finiteNumber(rec.width)
  const height = finiteNumber(rec.height)
  if (x === undefined || y === undefined || width === undefined || height === undefined) return undefined
  return { x, y, width, height }
}

function formatKeyCombo(key: string | undefined, modifiers: string[] | undefined): string | undefined {
  if (!key) return undefined
  if (!modifiers?.length) return key
  return [...modifiers, key].join('+')
}

export function parseComputerTool(item: ActivityItem): ComputerToolInfo | undefined {
  if (item.type === 'thinking' || item.type === 'narration') return
  const name = (item.name || '').toLowerCase()
  if (name !== 'system_read' && name !== 'system_write') return
  const args = item.args as Record<string, unknown> | undefined
  const operation = typeof args?.operation === 'string' ? args.operation : ''
  if (!operation.startsWith('computer.')) return
  const action = operation.slice('computer.'.length)
  const opArgs = Array.isArray(args?.args) ? args.args : []
  const app = action === 'apps' ? '' : typeof opArgs[0] === 'string' ? opArgs[0] : ''
  const second = resultString(opArgs[1])
  const third = typeof opArgs[2] === 'string' ? opArgs[2] : undefined

  const snapshotOptions = action === 'snapshot' ? objectRecord(opArgs[1]) : undefined
  const clickTargetObj = action === 'click' ? objectRecord(opArgs[1]) : undefined
  const clickOptions = action === 'click' ? objectRecord(opArgs[2]) : undefined
  const setValueOptions = action === 'setValue' ? objectRecord(opArgs[3]) : undefined
  const pressOptions = action === 'press' ? objectRecord(opArgs[3]) : undefined
  const scrollOptions = action === 'scroll' ? objectRecord(opArgs[3]) : undefined
  const dragOptions = action === 'drag' ? objectRecord(opArgs[4]) : undefined
  const menuOptions = action === 'menu' ? objectRecord(opArgs[3]) : undefined

  const windowId =
    action === 'snapshot'
      ? (second ?? resultString(snapshotOptions?.windowId))
      : action === 'screenshot' ||
          action === 'verify' ||
          action === 'type' ||
          action === 'press' ||
          action === 'scroll' ||
          action === 'drag' ||
          action === 'menu' ||
          action === 'windowFrame' ||
          action === 'batch'
        ? second
        : action === 'click'
          ? (resultString(clickTargetObj?.windowId) ?? resultString(clickOptions?.windowId))
          : action === 'setValue'
            ? resultString(setValueOptions?.windowId)
            : undefined

  const coordinates =
    action === 'click'
      ? parsePoint(clickTargetObj)
      : action === 'scroll'
        ? parsePoint(scrollOptions)
        : action === 'drag'
          ? parsePoint(opArgs[2])
          : undefined

  const dragTo = action === 'drag' ? parsePoint(opArgs[3]) : undefined

  const batchSteps = action === 'batch' && Array.isArray(opArgs[2]) ? opArgs[2] : undefined
  const stepTools = batchSteps
    ?.map((step) => resultString(objectRecord(step)?.tool))
    .filter((tool): tool is string => Boolean(tool))

  return {
    operation,
    action,
    app,
    windowId,
    query: resultString(snapshotOptions?.query),
    since: resultString(snapshotOptions?.since),
    ref: action === 'click' || action === 'setValue' ? second : undefined,
    coordinates,
    dragTo: dragTo ? { x: dragTo.x, y: dragTo.y } : undefined,
    text: action === 'setValue' || action === 'type' ? third : undefined,
    key: action === 'press' ? third : undefined,
    modifiers: stringArray(pressOptions?.modifiers ?? dragOptions?.modifiers),
    delivery: resultString(clickOptions?.delivery ?? scrollOptions?.delivery ?? menuOptions?.delivery),
    button: resultString(clickOptions?.button ?? dragOptions?.button),
    count: finiteNumber(clickOptions?.count),
    direction: action === 'scroll' ? resultString(opArgs[2]) : undefined,
    amount: finiteNumber(scrollOptions?.amount),
    scrollBy: resultString(scrollOptions?.by),
    menuPath: action === 'menu' ? stringArray(opArgs[2]) : undefined,
    stepsCount: batchSteps?.length,
    stepTools: stepTools?.length ? stepTools : undefined,
    expectCount: action === 'verify' && Array.isArray(opArgs[2]) ? opArgs[2].length : undefined,
    frame: action === 'windowFrame' ? parseFrame(opArgs[2]) : undefined,
    isWrite: computerWriteActions.has(action),
  }
}

function normalizeEffect(value: unknown): string | undefined {
  return resultString(value)
}

function normalizeCommitted(value: unknown): string | undefined {
  return resultString(value)
}

export type ComputerBatchStepResult = {
  index: number
  tool: string
  ok?: boolean
  effect?: string
  result?: Record<string, unknown>
}

export type ComputerBatchResult = {
  ok?: boolean
  completed?: number
  total?: number
  steps: ComputerBatchStepResult[]
  observation?: Record<string, unknown>
  observationError?: string
  observationTruncated?: boolean
  errorStepIndex?: number
  errorStepTool?: string
}

function parseBatchSteps(value: unknown): ComputerBatchStepResult[] {
  if (!Array.isArray(value)) return []
  const steps: ComputerBatchStepResult[] = []
  for (let idx = 0; idx < value.length; idx++) {
    const item = objectRecord(value[idx])
    if (!item) continue
    const tool = resultString(item.tool)
    if (!tool) continue
    const index = finiteNumber(item.index) ?? idx
    const stepResult = objectRecord(item.result)
    const stepEffect = normalizeEffect(item.effect ?? stepResult?.effect)
    steps.push({
      index,
      tool,
      ...(typeof item.ok === 'boolean' ? { ok: item.ok } : {}),
      ...(stepEffect ? { effect: stepEffect } : {}),
      ...(stepResult ? { result: stepResult } : {}),
    })
  }
  return steps
}

export function parseComputerResult(result: unknown) {
  const rawText = formatDetailValue(result)
  let parsed: unknown = result
  if (rawText) {
    try {
      parsed = JSON.parse(rawText)
    } catch {
      parsed = rawText
    }
  }
  const record = objectRecord(parsed)
  const err = objectRecord(record?.error)
  const details = objectRecord(err?.details)
  const resolvedTarget = objectRecord(record?.resolvedTarget)
  const deliveryObj = objectRecord(record?.delivery)
  const deliveryStr = resultString(details?.delivery ?? record?.delivery)
  const deliveryMode = resultString(deliveryObj?.mode)
  const effect = normalizeEffect(record?.effect)
  const route = resultString(record?.route)
  const hint = resultString(record?.hint ?? err?.hint)
  const summary = resultString(record?.summary)
  const committed = normalizeCommitted(record?.committed)
  const errorMessage = resultString(err?.message) ?? (effect === 'refused' ? (summary ?? hint) : undefined)
  const errorStepIndex = finiteNumber(err?.stepIndex)
  const errorStepTool = resultString(err?.tool)
  const observation = objectRecord(record?.observation)
  const observationError = resultString(record?.observationError)
  const observationTruncated =
    typeof record?.observationTruncated === 'boolean' ? record.observationTruncated : undefined
  const hasBatchFields =
    record !== undefined &&
    (typeof record.completed === 'number' ||
      typeof record.total === 'number' ||
      Array.isArray(record.steps) ||
      observation !== undefined ||
      observationError !== undefined ||
      observationTruncated !== undefined ||
      errorStepIndex !== undefined)
  const batch: ComputerBatchResult | undefined = hasBatchFields
    ? {
        ok: typeof record.ok === 'boolean' ? record.ok : undefined,
        completed: finiteNumber(record.completed),
        total: finiteNumber(record.total),
        steps: parseBatchSteps(record.steps),
        observation,
        observationError,
        observationTruncated,
        errorStepIndex,
        errorStepTool,
      }
    : undefined
  return {
    parsed,
    rawText,
    effect,
    route,
    delivery: deliveryStr ?? deliveryMode,
    deliveryMode,
    deliveredCount: finiteNumber(deliveryObj?.deliveredCount),
    retry: resultString(details?.retry),
    hint,
    summary,
    committed,
    target: resultString(resolvedTarget?.name ?? resolvedTarget?.label),
    batch,
    error: err
      ? {
          code: resultString(err.code),
          message: errorMessage,
          nativeCode: resultString(details?.nativeCode),
          phase: resultString(details?.phase),
          recovery: resultString(details?.recovery ?? err.hint ?? record?.hint),
        }
      : undefined,
  }
}

function computerSummary(info: ComputerToolInfo, result: unknown): string {
  const app = info.app || '应用'
  if (info.isWrite && result) {
    const { effect, delivery, error, batch } = parseComputerResult(result)
    if (
      info.action === 'batch' &&
      batch?.ok === false &&
      typeof batch.completed === 'number' &&
      typeof batch.total === 'number'
    ) {
      return typeof batch.errorStepIndex === 'number'
        ? `已在 ${app} 中完成 ${batch.completed}/${batch.total} 步（第 ${batch.errorStepIndex + 1} 步失败）`
        : `已在 ${app} 中完成 ${batch.completed}/${batch.total} 步（执行失败）`
    }
    if (error || effect === 'refused') return `${app} 的操作失败`
    if (effect === 'partial') return `${app} 的操作部分完成`
    if (effect === 'unverifiable' || effect === 'suspected_noop' || delivery === 'delivery_uncertain') {
      return `${app} 的操作结果待确认`
    }
    if (delivery === 'not_delivered') return `${app} 的操作未送达`
  }
  switch (info.action) {
    case 'apps': {
      const { parsed } = parseComputerResult(result)
      const count = Array.isArray(parsed) ? parsed.length : undefined
      return count !== undefined ? `已查看 ${count} 个本机应用` : '已查看本机应用列表'
    }
    case 'windows': {
      const { parsed } = parseComputerResult(result)
      const count = Array.isArray(parsed) ? parsed.length : undefined
      return count !== undefined ? `已查看 ${app} 的 ${count} 个窗口` : `已查看 ${app} 的窗口`
    }
    case 'snapshot': {
      if (info.since) return `已查看 ${app} 的界面变更`
      if (info.query) return `已在 ${app} 中检索 “${info.query}”`
      return `已读取 ${app} 的窗口控件`
    }
    case 'screenshot':
      return `已截取 ${app} 的窗口`
    case 'verify': {
      const status = resultString(objectRecord(parseComputerResult(result).parsed)?.status)
      if (status === 'passed') return `已校验 ${app} 状态（通过）`
      if (status === 'failed' || status === 'timed_out') return `校验 ${app} 状态未通过`
      if (status === 'unknown') return `校验 ${app} 状态未知`
      return `已校验 ${app} 的窗口状态`
    }
    case 'launch':
      return `已打开 ${app}`
    case 'click':
      if (info.coordinates && !info.ref) {
        return `已点击 ${app} (${Math.round(info.coordinates.x)}, ${Math.round(info.coordinates.y)})`
      }
      return `已点击 ${app} 中的控件`
    case 'setValue':
      return `已在 ${app} 中填写内容`
    case 'type':
      return `已向 ${app} 输入文本`
    case 'press': {
      const combo = formatKeyCombo(info.key, info.modifiers)
      return combo ? `已向 ${app} 发送按键 ${combo}` : `已向 ${app} 发送按键`
    }
    case 'scroll': {
      const dir = info.direction ? computerDirectionLabels[info.direction] : undefined
      return dir ? `已在 ${app} 中向${dir}滚动` : `已滚动 ${app} 的窗口`
    }
    case 'drag':
      return `已在 ${app} 中完成拖拽`
    case 'menu':
      return info.menuPath?.length ? `已触发 ${app} 菜单 ${info.menuPath.join(' › ')}` : `已触发 ${app} 的菜单项`
    case 'windowFrame':
      return `已调整 ${app} 的窗口位置`
    case 'batch': {
      const { batch } = parseComputerResult(result)
      const count = batch?.completed ?? info.stepsCount
      return count ? `已在 ${app} 中批量执行 ${count} 步操作` : `已批量操作 ${app}`
    }
    default:
      return info.app ? `已操作 ${info.app}` : '已操作电脑'
  }
}

const systemOperationLabels: Record<string, string> = {
  capabilities: '查看工具目录',
  'capabilities.describe': '查看工具用法',
  'results.read': '继续读取工具结果',
  'browser.list': '查看网页标签',
  'browser.open': '打开网页',
  'browser.navigate': '导航到网页',
  'browser.back': '返回上一页',
  'browser.forward': '前进到下一页',
  'browser.reload': '重新加载网页',
  'browser.close': '关闭网页',
  'browser.read': '读取网页',
  'browser.query': '查找网页控件',
  'browser.extract': '提取网页数据',
  'browser.waitFor': '等待网页条件',
  'browser.screenshot': '截取网页',
  'browser.hover': '悬停网页控件',
  'browser.click': '点击网页控件',
  'browser.dblclick': '双击网页控件',
  'browser.scroll': '滚动网页',
  'browser.input': '填写网页内容',
  'browser.press': '向网页发送按键',
  'browser.batch': '批量操作网页',
  'browser.setViewport': '调整网页视口',
}

type ToolMeta = {
  kind: ToolKind | 'thinking'
  summary: string
  fullPath?: string
  systemOperation?: string
}

const completedToolMeta = new WeakMap<ActivityItem, ToolMeta>()

/** 投影按不可变活动复用，同一调用更新结果或状态时会得到新对象。 */
export function parseToolMeta(item: ActivityItem): ToolMeta {
  if (item.status === 'running') return describeTool(item)
  const cached = completedToolMeta.get(item)
  if (cached) return cached
  const meta = describeTool(item)
  completedToolMeta.set(item, meta)
  return meta
}

function describeTool(item: ActivityItem): ToolMeta {
  if (item.type === 'thinking') {
    return {
      kind: 'thinking',
      summary: '思考过程',
    }
  }

  if (item.type === 'narration') {
    return {
      kind: 'generic',
      summary: item.text,
    }
  }

  const name = (item.name || '').toLowerCase()
  const args = item.args as Record<string, unknown> | undefined

  if (name === 'request_user_input') return { kind: 'generic', summary: '已向用户提问' }
  if (name === 'read_model_guide') return { kind: 'read', summary: '已读取模型调用指南' }
  const computer = parseComputerTool(item)
  if (computer) {
    return {
      kind: 'computer',
      summary: computerSummary(computer, item.result),
    }
  }
  if ((name === 'system_read' || name === 'system_write') && typeof args?.operation === 'string') {
    const operation = args.operation
    const summary = Object.hasOwn(systemOperationLabels, operation)
      ? systemOperationLabels[operation]
      : operation.startsWith('browser.')
        ? `使用 ${operation}`
        : undefined
    if (summary) {
      return { kind: extractImages(item.result).length ? 'image' : 'generic', summary, systemOperation: operation }
    }
  }
  if (name === 'image_gen') {
    const editing = Boolean(
      (Array.isArray(args?.referenced_image_paths) && args.referenced_image_paths.length) ||
      args?.num_last_images_to_include,
    )
    const result = item.result as { details?: { artifact?: { path?: string } } } | undefined
    return {
      kind: 'image-generation',
      summary: editing ? '已编辑图片' : '已生成图片',
      fullPath: result?.details?.artifact?.path,
    }
  }

  // 1. 命令类
  if (
    isCommandExecution(item) ||
    item.command ||
    name.includes('bash') ||
    name.includes('terminal') ||
    name.includes('exec') ||
    name.includes('cmd')
  ) {
    const rawCmd =
      item.command ||
      (typeof args?.command === 'string'
        ? args.command
        : typeof args?.CommandLine === 'string'
          ? args.CommandLine
          : typeof args?.cmd === 'string'
            ? args.cmd
            : '')
    const firstLine = rawCmd.split('\n', 1)[0]?.trim() || ''
    return {
      kind: 'command',
      summary: firstLine ? `已运行 ${firstLine}` : '运行了命令',
    }
  }

  // 2. 搜索类
  if (name.includes('search') || name.includes('grep') || name.includes('find')) {
    const query =
      typeof args?.query === 'string'
        ? args.query
        : typeof args?.pattern === 'string'
          ? args.pattern
          : typeof args?.search === 'string'
            ? args.search
            : ''
    const target =
      typeof args?.path === 'string'
        ? getBasename(args.path)
        : typeof args?.AbsolutePath === 'string'
          ? getBasename(args.AbsolutePath)
          : typeof args?.domain === 'string'
            ? args.domain
            : '代码'
    return {
      kind: 'search',
      summary: query ? `已在 ${target} 中搜索 “${query}”` : '已在代码中搜索',
    }
  }

  // 3. 图像查看
  const resultImages = extractImages(item.result)
  const isImageTool = name.includes('image') || name.includes('img') || name.includes('screenshot')
  const readPathVal =
    typeof args?.path === 'string'
      ? args.path
      : typeof args?.file === 'string'
        ? args.file
        : typeof args?.filePath === 'string'
          ? args.filePath
          : typeof args?.AbsolutePath === 'string'
            ? args.AbsolutePath
            : ''
  if (isImageTool || resultImages.length > 0 || isImagePath(readPathVal)) {
    const count = resultImages.length
    return {
      kind: 'image',
      summary: count > 0 ? `已查看 ${count} 张图像` : '查看图像',
      fullPath: readPathVal,
    }
  }

  // 4. 读取文件
  if (name.includes('read') || name.includes('view') || name.includes('cat')) {
    const filename = getBasename(readPathVal)
    return {
      kind: 'read',
      summary: filename ? `已读取 ${filename}` : '已读取文件',
      fullPath: readPathVal,
    }
  }

  // 5. 编辑文件
  if (name.includes('edit') || name.includes('patch') || name.includes('replace')) {
    const pathVal =
      typeof args?.path === 'string'
        ? args.path
        : typeof args?.file === 'string'
          ? args.file
          : typeof args?.filePath === 'string'
            ? args.filePath
            : typeof args?.TargetFile === 'string'
              ? args.TargetFile
              : ''
    const filename = getBasename(pathVal)
    return {
      kind: 'edit',
      summary: filename ? `已编辑 ${filename}` : '已编辑文件',
      fullPath: pathVal,
    }
  }

  // 5. 写入/创建文件
  if (name.includes('write') || name.includes('create')) {
    const pathVal =
      typeof args?.path === 'string'
        ? args.path
        : typeof args?.file === 'string'
          ? args.file
          : typeof args?.filePath === 'string'
            ? args.filePath
            : typeof args?.TargetFile === 'string'
              ? args.TargetFile
              : ''
    const filename = getBasename(pathVal)
    const overwritten = fileChangeStats(item.result)?.created === false
    return {
      kind: overwritten ? 'edit' : 'write',
      summary: filename ? `${overwritten ? '已编辑' : '已创建'} ${filename}` : '已写入文件',
      fullPath: pathVal,
    }
  }

  // 6. 通用工具
  return {
    kind: 'generic',
    summary: item.name ? `已执行 ${item.name}` : '执行了工具',
  }
}
