import type { ActivityItem, RenderSegment } from './types'
import {
  extractFocusLabel,
  isToolPendingDisplay,
  isUpdateFocusTool,
  parseToolMeta,
  type ToolKind,
} from './tool-details'
import { getThinkingLabel } from './thinking-labels'

export type FocusActivityGroup = { id: string; focus?: string; items: ActivityItem[] }
export type GroupedActivitiesByFocus = { grouped: boolean; groups: FocusActivityGroup[] }

export function groupAdjacentActivities(items: ActivityItem[], finalText = '', finalTextId?: string): RenderSegment[] {
  if (items.length && !finalText && !items.some((item) => item.type === 'narration')) {
    return [{ type: 'activity', items }]
  }
  const groups: RenderSegment[] = []
  const appendText = (text: string, id?: string) => {
    if (!text.trim()) return
    const previous = groups.at(-1)
    if (previous?.type === 'text') previous.text += `\n\n${text}`
    else groups.push({ type: 'text', ...(id ? { id } : {}), text })
  }
  for (const item of items) {
    if (item.type === 'narration') {
      appendText(item.text, item.id)
      continue
    }
    const previous = groups.at(-1)
    if (previous?.type === 'activity') previous.items.push(item)
    else groups.push({ type: 'activity', items: [item] })
  }
  appendText(finalText, finalTextId)
  return groups
}

export function groupActivitiesByFocus(items: ActivityItem[]): GroupedActivitiesByFocus {
  const groups: FocusActivityGroup[] = []
  const fallbackItems: ActivityItem[] = []
  let hasValidFocus = false
  let current: FocusActivityGroup | undefined

  const pushItem = (item: ActivityItem) => {
    fallbackItems.push(item)
    if (!current) {
      current = { id: item.id, items: [] }
      groups.push(current)
    }
    current.items.push(item)
  }

  for (const item of items) {
    if (isToolPendingDisplay(item)) continue
    if (isUpdateFocusTool(item) && item.status !== 'error') {
      const focus = extractFocusLabel(item)
      if (!focus) continue
      hasValidFocus = true
      if (current?.focus === focus) continue
      if (current && current.items.length === 0) {
        groups.pop()
        const previous = groups.at(-1)
        if (previous?.focus === focus) {
          current = previous
          continue
        }
      }
      current = { id: item.id, focus, items: [] }
      groups.push(current)
      continue
    }
    pushItem(item)
  }

  if (!hasValidFocus) {
    return {
      grouped: false,
      groups: fallbackItems.length ? [{ id: fallbackItems[0]!.id, items: fallbackItems }] : [],
    }
  }

  return {
    grouped: true,
    groups: groups.filter((group) => group.items.length > 0),
  }
}

export function formatDurationChinese(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs < 1000) return ''
  const totalSeconds = Math.round(durationMs / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60

  if (hours > 0) {
    const minPart = minutes > 0 ? `${minutes}分 ` : ''
    return `${hours}小时 ${minPart}${seconds}秒`
  }
  if (minutes > 0) {
    const secPart = seconds > 0 ? `${seconds}秒` : ''
    return `${minutes}分 ${secPart}`
  }
  return `${seconds}秒`
}

const activityActions: Record<ToolKind | 'thinking', string> = {
  command: '运行命令',
  read: '读取文件',
  write: '创建文件',
  edit: '编辑文件',
  image: '查看图片',
  'image-generation': '生成图片',
  search: '搜索内容',
  generic: '使用工具',
  thinking: '思考',
}

function activityAction(item: ActivityItem): string {
  const meta = parseToolMeta(item)
  if (item.type !== 'thinking' && item.type !== 'narration') {
    const name = (item.name ?? '').toLowerCase()
    if (name === 'request_user_input') return '向你提问'
    if (name === 'tool_search') return '查找工具'
    if (name === 'find') return '查找文件'
    if (name === 'ls') return '查看目录'
    if (name === 'codemode') return '运行脚本'
    if (name === 'browser_run') return '运行浏览器脚本'
    if (name === 'enable_browser') return '加载浏览器指引'
    if (name === 'manage_service') return '管理项目服务'
    if (name === 'save_visualization') return '保存可视化'
    if (name === 'save_plan') return '保存计划'
    if (name === 'update_plan') return '更新任务进度'
    if (name === 'get_goal') return '读取目标'
    if (name === 'update_goal') return '更新目标进展'
    if (name === 'read_skill') return '读取技能'
    if (name === 'read_tool_output') return '续读工具结果'
    if (name === 'read_visualization') return '读取可视化'
    if (name === 'update_focus') return '更新阶段'
  }
  if (meta.systemOperation) return meta.summary
  if (meta.kind === 'image-generation' && meta.summary === '编辑图片') return '编辑图片'
  return activityActions[meta.kind]
}

function formatActionWithCount(action: string, count: number): string {
  if (count <= 1) return action
  switch (action) {
    case '运行命令':
      return `运行 ${count} 条命令`
    case '读取文件':
      return `读取 ${count} 个文件`
    case '创建文件':
      return `创建 ${count} 个文件`
    case '编辑文件':
      return `编辑 ${count} 个文件`
    case '查看图片':
      return `查看 ${count} 张图片`
    case '生成图片':
      return `生成 ${count} 张图片`
    case '编辑图片':
      return `编辑 ${count} 张图片`
    case '尝试生成图片':
      return `尝试生成 ${count} 张图片`
    case '尝试编辑图片':
      return `尝试编辑 ${count} 张图片`
    case '搜索内容':
      return `搜索 ${count} 次`
    case '查找工具':
      return `查找 ${count} 次工具`
    case '查找文件':
      return `查找 ${count} 次文件`
    case '查看目录':
      return `查看 ${count} 个目录`
    case '运行脚本':
      return `运行 ${count} 个脚本`
    case '运行浏览器脚本':
      return `运行 ${count} 个浏览器脚本`
    case '加载浏览器指引':
      return `加载 ${count} 次浏览器指引`
    case '管理项目服务':
      return `管理 ${count} 次项目服务`
    case '保存可视化':
      return `保存 ${count} 个可视化`
    case '保存计划':
      return `保存 ${count} 份计划`
    case '更新任务进度':
      return `更新 ${count} 次任务进度`
    case '读取目标':
      return `读取 ${count} 次目标`
    case '更新目标进展':
      return `更新 ${count} 次目标进展`
    case '读取技能':
      return `读取 ${count} 个技能`
    case '续读工具结果':
      return `续读 ${count} 次工具结果`
    case '读取可视化':
      return `读取 ${count} 个可视化`
    case '使用工具':
      return `使用 ${count} 次工具`
    case '向你提问':
      return `向你提问 ${count} 次`
    default:
      return `${action} ${count} 次`
  }
}

function latestFocusLabel(items: ActivityItem[]): string | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!
    if (isToolPendingDisplay(item)) continue
    if (isUpdateFocusTool(item) && item.status !== 'error') {
      const focus = extractFocusLabel(item)
      if (focus) return focus
    }
    if (item.type !== 'thinking' && item.type !== 'narration' && item.children?.length) {
      const nested = latestFocusLabel(item.children)
      if (nested) return nested
    }
  }
  return undefined
}

const currentByItems = new WeakMap<ActivityItem[], ActivityItem>()

/** 与先序遍历后取最后一项相同，倒序查到运行中的工具即可停止。 */
export function currentActivity(items: ActivityItem[]): ActivityItem | undefined {
  const cached = currentByItems.get(items)
  if (cached) return cached
  let tool: ActivityItem | undefined
  let thinking: ActivityItem | undefined
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!
    if (item.type === 'narration') continue
    if (isToolPendingDisplay(item)) continue
    if (isUpdateFocusTool(item) && item.status !== 'error') continue
    if (item.type === 'thinking') {
      thinking ??= item
    } else {
      const child = item.children?.length ? currentActivity(item.children) : undefined
      if (child?.status === 'running') {
        currentByItems.set(items, child)
        return child
      }
      tool ??= child ?? item
    }
    if (item.status === 'running') {
      currentByItems.set(items, item)
      return item
    }
  }
  const current = tool ?? thinking
  if (current) currentByItems.set(items, current)
  return current
}

type CompletedActions = {
  counts: Map<string, number>
  kinds: Set<ToolKind | 'thinking'>
  hasFocus: boolean
  failed?: ActivityItem
}
const completedByItems = new WeakMap<ActivityItem[], CompletedActions>()

/** 复用不可变的子工具列表，统计每类操作的体量计数并忽略未失败的 update_focus。 */
function completedActions(items: ActivityItem[]): CompletedActions {
  const cached = completedByItems.get(items)
  if (cached) return cached
  const counts = new Map<string, number>()
  const kinds = new Set<ToolKind | 'thinking'>()
  let hasFocus = false
  let failed: ActivityItem | undefined
  for (const item of items) {
    if (item.type === 'thinking' || item.type === 'narration') continue
    if (isToolPendingDisplay(item)) continue
    if (isUpdateFocusTool(item) && item.status !== 'error') {
      if (extractFocusLabel(item)) hasFocus = true
      continue
    }
    if (item.status === 'error') failed = item
    if (item.children?.length) {
      const children = completedActions(item.children)
      failed = children.failed ?? failed
      if (children.hasFocus) hasFocus = true
      for (const kind of children.kinds) kinds.add(kind)
      for (const [action, count] of children.counts) {
        counts.set(action, (counts.get(action) ?? 0) + count)
      }
      continue
    }
    const meta = parseToolMeta(item)
    kinds.add(meta.kind)
    if (item.status === 'error') continue
    const action = activityAction(item)
    const key = meta.kind === 'image-generation' && item.status !== 'success' ? `尝试${action}` : action
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const result = { counts, kinds, hasFocus, failed }
  completedByItems.set(items, result)
  return result
}

export function summarizeActivities(
  items: ActivityItem[],
  isLive = false,
  isPaused = false,
): {
  summary: string
  kind: ToolKind | 'thinking'
  status: 'running' | 'waiting' | 'paused' | 'error' | 'complete'
} {
  if (isLive) {
    const item = currentActivity(items)
    const kind = item ? parseToolMeta(item).kind : 'thinking'
    if (isPaused) return { summary: '已暂停，等待继续', kind, status: 'paused' }
    const waiting = item?.status === 'running' && item.type !== 'thinking' && item.name === 'request_user_input'
    if (waiting) {
      return { summary: runningActivityLabel([item]), kind, status: 'waiting' }
    }
    const focus = latestFocusLabel(items)
    if (focus) {
      return {
        summary: focus,
        kind,
        status: item?.status === 'error' ? 'error' : item?.status === 'running' ? 'running' : 'complete',
      }
    }
    if (!item) return { summary: '正在处理…', kind, status: 'running' }
    if (item.status === 'running') {
      return {
        summary: item.type === 'thinking' ? '正在思考…' : runningActivityLabel([item]),
        kind,
        status: 'running',
      }
    }
    if (item.status === 'error') return { summary: `${activityAction(item)}失败`, kind, status: 'error' }
    return {
      summary: item.type === 'thinking' ? '思考过程' : `已${activityAction(item)}`,
      kind,
      status: 'complete',
    }
  }

  const { counts, kinds, hasFocus, failed } = completedActions(items)

  const kind =
    kinds.size === 0
      ? 'thinking'
      : kinds.size === 1
        ? [...kinds][0]!
        : kinds.has('edit') || kinds.has('write')
          ? 'edit'
          : 'generic'
  const entries = [...counts.entries()]
  if (entries.length === 0) {
    return {
      summary: failed ? `${activityAction(failed)}失败` : '思考过程',
      kind,
      status: failed ? 'error' : 'complete',
    }
  }
  const parts = entries.map(([action, count]) => (hasFocus ? action : formatActionWithCount(action, count)))
  const hasCount = parts.some((part) => /\d/u.test(part))
  const target = hasCount
    ? undefined
    : ['文件', '图片', '网页'].find((value) => parts.every((part) => part.endsWith(value)))
  const phrases = target ? parts.map((part) => part.slice(0, -target.length)) : parts
  const summary =
    parts.length > 3
      ? `已完成${parts.slice(0, 3).join('、')}等操作`
      : `已${phrases.length === 1 ? phrases[0] : `${phrases.slice(0, -1).join('、')}并${phrases.at(-1)}`}${target ?? ''}`
  return {
    summary: failed ? `${summary}，部分操作失败` : summary,
    kind,
    status: failed ? 'error' : 'complete',
  }
}

export function runningActivityLabel(items: ActivityItem[]): string {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!
    if (item.type === 'narration') continue
    if (isToolPendingDisplay(item)) continue
    if (isUpdateFocusTool(item) && item.status !== 'error') continue
    if (item.status === 'running') {
      if (item.type === 'thinking') return getThinkingLabel(item.id)
      if (item.name === 'request_user_input') return '等待你的回答…'
      const meta = parseToolMeta(item)
      if (meta.hasToolSummary) return `正在${meta.summary}…`
      if (meta.systemOperation) return `正在${meta.summary}…`
      if (meta.kind === 'image-generation') return meta.summary === '编辑图片' ? '正在编辑图片…' : '正在生成图片…'
      if (meta.kind === 'command')
        return meta.summary.startsWith('运行 ') ? `正在运行 ${meta.summary.slice('运行 '.length)}…` : '正在运行命令…'
      if (meta.kind === 'image') return meta.summary.startsWith('查看 ') ? `正在${meta.summary}…` : '正在查看图片…'
      if (meta.kind === 'read' || meta.kind === 'edit' || meta.kind === 'write') return `正在${meta.summary}…`
      if (meta.kind === 'search')
        return meta.summary.startsWith('在 ') ? `正在${meta.summary.slice(1)}…` : `正在${meta.summary}…`
      if (item.name === 'system_read' || item.name === 'system_write') return `正在${meta.summary}…`
      if (
        item.name === 'codemode' ||
        item.name === 'browser_run' ||
        item.name === 'enable_browser' ||
        item.name === 'manage_service' ||
        item.name === 'save_visualization' ||
        item.name === 'save_plan' ||
        item.name === 'update_plan' ||
        item.name === 'update_goal'
      ) {
        return `正在${meta.summary}…`
      }
      return item.name ? `正在执行 ${item.name}…` : '正在执行工具…'
    }
  }
  return '正在处理…'
}
