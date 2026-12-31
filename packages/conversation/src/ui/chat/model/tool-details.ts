import type { PiImage } from '@pi-meme/contracts/pi'
import type { ActivityItem } from './types'

export type ToolKind = 'command' | 'read' | 'write' | 'edit' | 'search' | 'image' | 'image-generation' | 'generic'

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

function objectRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
}

const systemOperationLabels: Record<string, string> = {
  capabilities: '查看工具目录',
  'capabilities.describe': '查看工具用法',
  'results.read': '续读工具结果',
  'browser.workspace': '查看浏览器工作区',
  'browser.list': '查看网页标签',
  'browser.open': '打开网页',
  'browser.navigate': '访问网页',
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
  'browser.drag': '拖拽网页控件',
  'browser.scroll': '滚动网页',
  'browser.scrollIntoView': '滚动到目标控件',
  'browser.input': '填写网页内容',
  'browser.paste': '粘贴网页内容',
  'browser.select': '选择网页选项',
  'browser.press': '发送按键',
  'browser.closeOverlay': '关闭页面浮层',
  'browser.dialog': '处理网页弹窗',
  'browser.upload': '上传文件到网页',
  'browser.evaluate': '执行页面脚本',
  'browser.fetch': '请求网页接口',
  'browser.batch': '批量操作网页',
  'browser.setViewport': '调整网页视口',
  'browser.handOff': '交还浏览器标签',
  'browser.cleanup': '清理浏览器标签',
}

const systemOperationDomains: Record<string, string> = {
  projects: '项目',
  sessions: '会话',
  schedules: '定时任务',
  memories: '记忆',
  settings: '设置',
  plugins: '插件',
  skills: '技能',
  mcp: 'MCP',
  files: '文件',
  git: 'Git',
}

function formatSystemOperationSummary(name: string, operation: string): string {
  if (Object.hasOwn(systemOperationLabels, operation)) return systemOperationLabels[operation]!
  if (operation.startsWith('browser.')) return `操作网页 ${operation.slice('browser.'.length)}`
  const domainKey = operation.split('.')[0] ?? ''
  const domain = Object.hasOwn(systemOperationDomains, domainKey) ? systemOperationDomains[domainKey]! : '工作台'
  return `${name === 'system_read' ? '读取' : '操作'}${domain}`
}

const maxToolSummaryLength = 72
const maxFocusLabelLength = 60
const redundantCommandPrefixPattern = /^(?:正在|已)\s*/u
const leadingCdPattern = /^cd(?:\s+(?:"(?:\\.|[^"])*"|'(?:\\.|[^'])*'|(?:\\.|[^\s;&])+))?\s*(?:&&|;)\s*/u
const trailingHeredocPattern = /\s*<<-?\s*(?:"[^"]*"|'[^']*'|[\w.-]+)\s*$/u
const specialReadNames = new Set(['read_skill', 'read_tool_output', 'read_visualization'])

function truncateText(text: string, maxLength: number, preferWordBoundary = false): string {
  const chars = Array.from(text)
  if (chars.length <= maxLength) return text
  const limit = maxLength - 1
  if (preferWordBoundary) {
    const minCut = Math.floor(limit * 0.75)
    for (let i = limit; i >= minCut; i--) {
      if (chars[i] === ' ') {
        const sliced = chars.slice(0, i).join('').trimEnd()
        if (sliced) return `${sliced}…`
        break
      }
    }
  }
  return `${chars.slice(0, limit).join('').trimEnd()}…`
}

function normalizeSingleLine(value: unknown, maxLength?: number, preferWordBoundary = false): string | undefined {
  if (typeof value !== 'string') return undefined
  const collapsed = value.replace(/\s+/gu, ' ').trim()
  if (!collapsed) return undefined
  return maxLength ? truncateText(collapsed, maxLength, preferWordBoundary) : collapsed
}

function normalizeToolSummary(value: unknown): string | undefined {
  let summary = normalizeSingleLine(value)
  if (!summary) return undefined
  summary = summary.replace(/[。．.]+$/u, '').trim()
  for (let i = 0; i < 2; i++) {
    const next = summary.replace(redundantCommandPrefixPattern, '').trim()
    if (next === summary) break
    summary = next
  }
  summary = summary.replace(/[。．.]+$/u, '').trim()
  if (!summary) return undefined
  return truncateText(summary, maxToolSummaryLength)
}

function cleanCommandFirstLine(rawCmd: string): string {
  let cmd = rawCmd.split(/\r?\n/, 1)[0]?.trim() || ''
  if (!cmd) return ''
  while (leadingCdPattern.test(cmd)) {
    const next = cmd.replace(leadingCdPattern, '').trim()
    if (!next) break
    cmd = next
  }
  const withoutHeredoc = cmd.replace(trailingHeredocPattern, '').trim()
  if (withoutHeredoc) cmd = withoutHeredoc
  cmd = cmd.replace(/\s+/gu, ' ').trim()
  return truncateText(cmd, maxToolSummaryLength, true)
}

export function isUpdateFocusTool(item: ActivityItem): boolean {
  if (item.type === 'thinking' || item.type === 'narration') return false
  return (item.name ?? '').toLowerCase() === 'update_focus'
}

export function extractFocusLabel(item: ActivityItem): string | undefined {
  if (item.type === 'thinking' || item.type === 'narration' || !isUpdateFocusTool(item)) return undefined
  const resultDetails = objectRecord(objectRecord(item.result)?.details)
  const raw =
    typeof resultDetails?.focus === 'string'
      ? resultDetails.focus
      : typeof objectRecord(item.args)?.focus === 'string'
        ? objectRecord(item.args)!.focus
        : undefined
  const normalized = normalizeSingleLine(raw)
  if (!normalized) return undefined
  const cleaned = normalized.replace(/[。．.]+$/u, '').trim()
  if (!cleaned) return undefined
  return truncateText(cleaned, maxFocusLabelLength)
}

export function isToolPendingDisplay(item: ActivityItem): boolean {
  if (item.type === 'thinking' || item.type === 'narration' || item.argsStreaming !== true) return false
  if (isUpdateFocusTool(item)) return true
  const name = (item.name ?? '').toLowerCase()
  const args = objectRecord(item.args)
  if (name === 'codemode' || name === 'browser_run') {
    return !(normalizeToolSummary(args?.toolSummary) && args?.code !== undefined)
  }
  if (isCommandExecution(item)) {
    return !(normalizeToolSummary(args?.toolSummary) && args?.command !== undefined)
  }
  return false
}

export function isSpecialReadTool(item: ActivityItem): boolean {
  if (item.type === 'thinking' || item.type === 'narration') return false
  return specialReadNames.has((item.name ?? '').toLowerCase())
}

function formatShortPath(pathStr: string): string {
  if (!pathStr) return ''
  const normalized = pathStr.replace(/\\/g, '/')
  const isRelative =
    !normalized.startsWith('/') &&
    !normalized.startsWith('~') &&
    !/^[A-Za-z]:\//.test(normalized) &&
    !normalized.startsWith('../')
  if (isRelative && normalized.length <= 32 && normalized.split('/').length <= 3) return normalized
  return getBasename(normalized)
}

function formatReadRange(args: Record<string, unknown> | undefined): string | undefined {
  const offset =
    typeof args?.offset === 'number' && Number.isFinite(args.offset) && args.offset >= 1
      ? Math.floor(args.offset)
      : undefined
  const limit =
    typeof args?.limit === 'number' && Number.isFinite(args.limit) && args.limit >= 1
      ? Math.floor(args.limit)
      : undefined
  if (offset !== undefined && limit !== undefined) return `L${offset}–${offset + limit - 1}`
  if (offset !== undefined) return `L${offset}+`
  if (limit !== undefined) return `前 ${limit} 行`
  return undefined
}

function formatToolOutputHint(args: Record<string, unknown> | undefined): string | undefined {
  const offset =
    typeof args?.offset === 'number' && Number.isFinite(args.offset) && args.offset >= 0
      ? Math.floor(args.offset)
      : undefined
  const limit =
    typeof args?.limit === 'number' && Number.isFinite(args.limit) && args.limit >= 1
      ? Math.floor(args.limit)
      : undefined
  if (offset !== undefined && limit !== undefined) return `${offset}–${offset + limit}`
  if (offset !== undefined) return `偏移 ${offset}`
  if (limit !== undefined) return `限 ${limit}`
  const ref = normalizeSingleLine(args?.ref)
  if (ref) return ref.length > 8 ? `${ref.slice(0, 8)}…` : ref
  return undefined
}

function extractVisualizationLabel(
  item: Extract<ActivityItem, { type?: 'tool' }>,
  args: Record<string, unknown> | undefined,
): string | undefined {
  const resultRec = objectRecord(item.result)
  const structured = objectRecord(resultRec?.structuredContent)
  const visualizationDetail = objectRecord(objectRecord(resultRec?.details)?.visualization)
  const title =
    normalizeSingleLine(structured?.title, 36) ??
    normalizeSingleLine(visualizationDetail?.title, 36) ??
    normalizeSingleLine(args?.title, 36)
  if (title) return title
  const ref = objectRecord(args?.reference)
  const rawId = normalizeSingleLine(ref?.id) ?? normalizeSingleLine(args?.id)
  if (!rawId) return undefined
  return truncateText(rawId, 20)
}

export type ToolMeta = {
  kind: ToolKind | 'thinking'
  summary: string
  fullPath?: string
  systemOperation?: string
  /** 命令/脚本是否直接使用模型提供的 toolSummary（避免运行态重复拼「正在运行」） */
  hasToolSummary?: boolean
  /** 非纯路径的内置读取工具（read_skill / read_tool_output / read_visualization）允许展开查看参数或回执 */
  isSpecialRead?: boolean
  /** read 工具带 offset/limit 时的轻量行范围元信息（如 "L1–80"） */
  readRange?: string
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
  const args = objectRecord(item.args)

  if (name === 'update_focus') {
    const focus = extractFocusLabel(item)
    return { kind: 'generic', summary: focus ? `更新阶段：${focus}` : '更新阶段' }
  }
  if (name === 'request_user_input') return { kind: 'generic', summary: '向用户提问' }
  if (name === 'read_model_guide') return { kind: 'read', summary: '读取模型调用指南' }
  if (name === 'read_skill') {
    const details = objectRecord(objectRecord(item.result)?.details)
    const skillName = normalizeSingleLine(args?.name, 48) ?? normalizeSingleLine(details?.name, 48)
    const skillPath = typeof details?.path === 'string' ? details.path : undefined
    return {
      kind: 'read',
      summary: skillName ? `读取技能 ${skillName}` : '读取技能',
      fullPath: skillPath,
      isSpecialRead: true,
    }
  }
  if (name === 'read_tool_output') {
    const hint = formatToolOutputHint(args)
    return {
      kind: 'read',
      summary: hint ? `续读工具结果（${hint}）` : '续读工具结果',
      isSpecialRead: true,
    }
  }
  if (name === 'read_visualization') {
    const label = extractVisualizationLabel(item, args)
    return {
      kind: 'read',
      summary: label ? `读取可视化 ${label}` : '读取可视化',
      isSpecialRead: true,
    }
  }
  if (name === 'tool_search') {
    const query =
      normalizeSingleLine(args?.query, 36) ??
      normalizeSingleLine(args?.pattern, 36) ??
      normalizeSingleLine(args?.search, 36)
    return {
      kind: 'search',
      summary: query ? `查找工具 “${query}”` : '查找工具',
    }
  }
  if (name === 'find') {
    const pattern =
      normalizeSingleLine(args?.pattern, 36) ??
      normalizeSingleLine(args?.query, 36) ??
      normalizeSingleLine(args?.name, 36)
    const rawPath =
      typeof args?.path === 'string'
        ? args.path
        : typeof args?.AbsolutePath === 'string'
          ? args.AbsolutePath
          : undefined
    const target = rawPath ? formatShortPath(rawPath) : '当前目录'
    return {
      kind: 'search',
      summary: pattern ? `在 ${target} 中查找 “${pattern}”` : '查找文件',
      ...(rawPath ? { fullPath: rawPath } : {}),
    }
  }
  if (name === 'ls') {
    const rawPath =
      typeof args?.path === 'string'
        ? args.path
        : typeof args?.directory === 'string'
          ? args.directory
          : typeof args?.AbsolutePath === 'string'
            ? args.AbsolutePath
            : ''
    const shortPath = formatShortPath(rawPath)
    return {
      kind: 'read',
      summary: shortPath ? `查看目录 ${shortPath}` : '查看目录',
      ...(rawPath ? { fullPath: rawPath } : {}),
    }
  }
  if (name === 'codemode') {
    const toolSummary = normalizeToolSummary(args?.toolSummary)
    return toolSummary
      ? { kind: 'generic', summary: toolSummary, hasToolSummary: true }
      : { kind: 'generic', summary: '运行脚本' }
  }
  if (name === 'browser_run') {
    const toolSummary = normalizeToolSummary(args?.toolSummary)
    return toolSummary
      ? { kind: 'generic', summary: toolSummary, hasToolSummary: true }
      : { kind: 'generic', summary: '运行浏览器脚本' }
  }
  if (name === 'enable_browser') {
    return {
      kind: 'generic',
      summary: args?.topic === 'script' ? '加载浏览器脚本指引' : '加载浏览器指引',
    }
  }
  if (name === 'manage_service') {
    const action = typeof args?.action === 'string' ? args.action : ''
    const serviceName = normalizeSingleLine(args?.name ?? args?.service ?? args?.id, 36)
    const summary =
      action === 'list'
        ? '查看项目服务'
        : action === 'start'
          ? serviceName
            ? `启动服务 ${serviceName}`
            : '启动项目服务'
          : action === 'stop'
            ? '停止项目服务'
            : action === 'logs'
              ? '查看服务日志'
              : '管理项目服务'
    return { kind: 'generic', summary }
  }
  if (name === 'save_visualization') {
    const title = extractVisualizationLabel(item, args)
    return {
      kind: 'generic',
      summary: title ? `保存可视化 ${title}` : '保存可视化',
    }
  }
  if (name === 'save_plan') {
    const resultDetails = objectRecord(objectRecord(item.result)?.details)
    const title = normalizeSingleLine(args?.title, 36) ?? normalizeSingleLine(resultDetails?.title, 36)
    return {
      kind: 'generic',
      summary: title ? `保存计划 ${title}` : '保存计划',
    }
  }
  if (name === 'update_plan') {
    return { kind: 'generic', summary: '更新任务进度' }
  }
  if (name === 'get_goal') {
    return { kind: 'read', summary: '读取目标' }
  }
  if (name === 'update_goal') {
    const status = typeof args?.status === 'string' ? args.status : ''
    const summary =
      status === 'complete'
        ? '完成目标'
        : status === 'paused'
          ? '暂停目标'
          : status === 'blocked'
            ? '标记目标受阻'
            : '更新目标进展'
    return { kind: 'generic', summary }
  }
  if (name === 'system_read' || name === 'system_write') {
    const operation = typeof args?.operation === 'string' ? args.operation : ''
    const summary = operation
      ? formatSystemOperationSummary(name, operation)
      : name === 'system_read'
        ? '读取工作台'
        : '操作工作台'
    return {
      kind: extractImages(item.result).length ? 'image' : 'generic',
      summary,
      ...(operation ? { systemOperation: operation } : {}),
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
      summary: editing ? '编辑图片' : '生成图片',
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
    const toolSummary = normalizeToolSummary(args?.toolSummary)
    if (toolSummary) {
      return {
        kind: 'command',
        summary: toolSummary,
        hasToolSummary: true,
      }
    }
    const rawCmd =
      item.command ||
      (typeof args?.command === 'string'
        ? args.command
        : typeof args?.CommandLine === 'string'
          ? args.CommandLine
          : typeof args?.cmd === 'string'
            ? args.cmd
            : '')
    const cleaned = cleanCommandFirstLine(rawCmd)
    return {
      kind: 'command',
      summary: cleaned ? `运行 ${cleaned}` : '运行命令',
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
      summary: query ? `在 ${target} 中搜索 “${query}”` : '搜索代码',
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
      summary: count > 0 ? `查看 ${count} 张图片` : '查看图片',
      fullPath: readPathVal,
    }
  }

  // 4. 读取文件
  if (name.includes('read') || name.includes('view') || name.includes('cat')) {
    const filename = formatShortPath(readPathVal)
    const readRange = formatReadRange(args)
    const rangeSuffix = readRange ? ` #${readRange}` : ''
    return {
      kind: 'read',
      summary: filename ? `读取 ${filename}${rangeSuffix}` : `读取文件${rangeSuffix}`,
      fullPath: readPathVal,
      ...(readRange ? { readRange } : {}),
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
    const filename = formatShortPath(pathVal)
    return {
      kind: 'edit',
      summary: filename ? `编辑 ${filename}` : '编辑文件',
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
    const filename = formatShortPath(pathVal)
    const overwritten = fileChangeStats(item.result)?.created === false
    return {
      kind: overwritten ? 'edit' : 'write',
      summary: filename ? `${overwritten ? '编辑' : '创建'} ${filename}` : '写入文件',
      fullPath: pathVal,
    }
  }

  // 6. 通用工具
  return {
    kind: 'generic',
    summary: item.name ? `执行 ${item.name}` : '执行工具',
  }
}
