import type { MessageActionAnchor } from '@pi-meme/ui/components/plugin-message-actions'
import type { ActivityItem } from './types'
import { formatDetailValue, parseToolMeta } from './tool-details'

// 独立行和组摘要的展示文本不同（如系统工具的 JSON 排版），分别按活动快照复用。
const summaryAnchors = new WeakMap<ActivityItem, MessageActionAnchor>()
const detailAnchors = new WeakMap<ActivityItem, MessageActionAnchor>()

/** 只为已落盘的结果构造引用，在匹配到插件操作后才取完整文本。 */
export function toolMessageActionAnchor(item: ActivityItem, readText?: () => string): MessageActionAnchor | undefined {
  if (item.type === 'thinking' || item.type === 'narration' || item.status === 'running' || !item.sourceEntry) return
  const anchors = readText ? detailAnchors : summaryAnchors
  const cached = anchors.get(item)
  if (cached) return cached
  let text: string | undefined
  const anchor: MessageActionAnchor = {
    role: 'tool',
    entries: [{ ...item.sourceEntry }],
    get displayedText() {
      return (text ??= readText ? readText() : item.output || formatDetailValue(item.result ?? item.args))
    },
    state: item.status === 'error' ? 'error' : 'complete',
    source: item.source ? { ...item.source } : undefined,
    toolCallId: item.id,
    toolName: item.name ?? item.source?.toolName,
    label: parseToolMeta(item).summary,
  }
  anchors.set(item, anchor)
  return anchor
}
