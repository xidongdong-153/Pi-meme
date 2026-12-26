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
