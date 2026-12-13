import type { ActivityItem, RenderSegment } from './types'
import { parseComputerTool, parseToolMeta, type ToolKind } from './tool-details'
import { getThinkingLabel } from './thinking-labels'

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
  computer: '操作电脑',
  generic: '使用工具',
  thinking: '思考',
}

function activityAction(item: ActivityItem): string {
  const meta = parseToolMeta(item)
  if (item.type !== 'thinking' && item.type !== 'narration') {
    if (item.name === 'request_user_input') return '向你提问'
    if (item.name === 'codemode') return '执行脚本'
  }
  if (meta.systemOperation) return meta.summary
  if (meta.kind === 'computer') {
    return parseComputerTool(item)?.isWrite ? '操作电脑' : '查看电脑'
  }
  if (meta.kind === 'image-generation' && meta.summary === '已编辑图片') return '编辑图片'
  return activityActions[meta.kind]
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
  actions: Set<string>
  kinds: Set<ToolKind | 'thinking'>
  failed?: ActivityItem
}
const completedByItems = new WeakMap<ActivityItem[], CompletedActions>()

/** 复用不可变的子工具列表。摘要只展示前三种操作，第四种用于判断是否省略。 */
function completedActions(items: ActivityItem[]): CompletedActions {
  const cached = completedByItems.get(items)
  if (cached) return cached
  const actions = new Set<string>()
  const kinds = new Set<ToolKind | 'thinking'>()
  let failed: ActivityItem | undefined
  for (const item of items) {
    if (item.type === 'thinking' || item.type === 'narration') continue
    if (item.status === 'error') failed = item
    if (item.children?.length) {
      const children = completedActions(item.children)
      failed = children.failed ?? failed
      for (const kind of children.kinds) kinds.add(kind)
      for (const action of children.actions) {
        if (actions.size === 4) break
        actions.add(action)
      }
      continue
    }
    const meta = parseToolMeta(item)
    kinds.add(meta.kind)
    if (item.status === 'error' || actions.size === 4) continue
    const action = activityAction(item)
    actions.add(meta.kind === 'image-generation' && item.status !== 'success' ? `尝试${action}` : action)
  }
  const result = { actions, kinds, failed }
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
    if (!item) return { summary: '正在处理…', kind, status: 'running' }
    if (item.status === 'running') {
      const waiting = item.type !== 'thinking' && item.name === 'request_user_input'
      return {
        summary: item.type === 'thinking' ? '正在思考…' : runningActivityLabel([item]),
        kind,
        status: waiting ? 'waiting' : 'running',
      }
    }
    if (item.status === 'error') return { summary: `${activityAction(item)}失败`, kind, status: 'error' }
    return {
      summary: item.type === 'thinking' ? '思考过程' : `已${activityAction(item)}`,
      kind,
      status: 'complete',
    }
  }

  const { actions, kinds, failed } = completedActions(items)

  const kind =
    kinds.size === 0
      ? 'thinking'
      : kinds.size === 1
        ? [...kinds][0]!
        : kinds.has('edit') || kinds.has('write')
          ? 'edit'
          : 'generic'
  const parts = [...actions]
  if (parts.length === 0) {
    return {
      summary: failed ? `${activityAction(failed)}失败` : '思考过程',
      kind,
      status: failed ? 'error' : 'complete',
    }
  }
  const target = ['文件', '图片', '电脑', '网页'].find((value) => parts.every((part) => part.endsWith(value)))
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
    if (item.status === 'running') {
      if (item.type === 'thinking') return getThinkingLabel(item.id)
      if (item.name === 'request_user_input') return '等待你的回答…'
      const meta = parseToolMeta(item)
      if (meta.systemOperation) return `正在${meta.summary}…`
      if (meta.kind === 'image-generation') return meta.summary === '已编辑图片' ? '正在编辑图片…' : '正在生成图片…'
      if (meta.kind === 'command')
        return meta.summary.startsWith('已运行 ') ? `${meta.summary.replace(/^已运行/u, '正在运行')}…` : '正在运行命令…'
      if (meta.kind === 'image')
        return meta.fullPath ? `${meta.summary.replace('已查看', '正在查看')}…` : '正在查看图像…'
      if (meta.kind === 'read') return `${meta.summary.replace('已读取', '正在读取')}…`
      if (meta.kind === 'edit') return `${meta.summary.replace('已编辑', '正在编辑').replace('已修改', '正在修改')}…`
      if (meta.kind === 'write') return `${meta.summary.replace('已创建', '正在创建')}…`
      if (meta.kind === 'search') return `${meta.summary.replace(/^已在/u, '正在')}…`
      if (meta.kind === 'computer')
        return `${meta.summary.replace(/^已(?:在|向)?/u, (m) => (m === '已' ? '正在' : `正在${m.slice(1)}`))}…`
      return item.name ? `正在执行 ${item.name}…` : '正在执行工具…'
    }
  }
  return '正在处理…'
}
