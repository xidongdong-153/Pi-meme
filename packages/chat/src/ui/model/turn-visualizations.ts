import { validateVisualizationRef, type VisualizationRef } from '@pi-meme/contracts/visualize'
import type { ActivityItem } from './types'
import type { AgentActivitySegment } from './agent-collaboration'
import { sameItems } from './stable-turns'

type TurnSegment = AgentActivitySegment
type VisualizationSegment = { type: 'visualization'; reference: VisualizationRef }

type ActivitySegment = Extract<TurnSegment, { type: 'activity' }>

/** 只保留当前一轮的分组。追加工具时，保留未变组的数组引用，避免重新构造摘要与插件菜单。 */
export function createTurnSegmentProjector() {
  let previous = new Map<ActivityItem, ActivitySegment>()
  return (segments: TurnSegment[]) => {
    const next = new Map<ActivityItem, ActivitySegment>()
    const group = (items: ActivityItem[]): ActivitySegment => {
      const first = items[0]!
      const old = previous.get(first)
      const segment: ActivitySegment = old && sameItems(old.items, items) ? old : { type: 'activity', items }
      next.set(first, segment)
      return segment
    }
    const result = insertTurnVisualizations(segments, group)
    previous = next
    return result
  }
}

function insertTurnVisualizations(
  segments: TurnSegment[],
  group: (items: ActivityItem[]) => ActivitySegment,
): Array<TurnSegment | VisualizationSegment> {
  const result: Array<TurnSegment | VisualizationSegment> = []
  const seen = new Set<string>()
  for (const segment of segments) {
    if (segment.type !== 'activity') {
      result.push(segment)
      continue
    }
    let start = 0
    for (const [index, item] of segment.items.entries()) {
      if (
        item.type === 'thinking' ||
        item.type === 'narration' ||
        (!item.children?.length && item.name !== 'save_visualization')
      )
        continue
      const references = turnVisualizations(item).filter((reference) => {
        const key = `${reference.id}:${reference.revision}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      if (!references.length) continue
      result.push(group(segment.items.slice(start, index + 1)))
      start = index + 1
      result.push(...references.map((reference) => ({ type: 'visualization' as const, reference })))
    }
    if (start < segment.items.length) result.push(group(start ? segment.items.slice(start) : segment.items))
  }
  return result
}

const visualizations = new WeakMap<ActivityItem, VisualizationRef[]>()
function turnVisualizations(activity: ActivityItem): VisualizationRef[] {
  const cached = visualizations.get(activity)
  if (cached) return cached
  const references = new Map<string, VisualizationRef>()
  const visit = (items: readonly ActivityItem[]) => {
    for (const item of items) {
      if (item.type === 'thinking' || item.type === 'narration') continue
      if (item.name === 'save_visualization' && item.status === 'success') {
        const result = item.result as { details?: { visualization?: Partial<VisualizationRef> } } | undefined
        const value = result?.details?.visualization
        const reference = value && { id: value.id, revision: value.revision }
        try {
          validateVisualizationRef(reference)
          references.set(`${reference.id}:${reference.revision}`, { id: reference.id, revision: reference.revision })
        } catch {
          // 无效结果不生成预览，工具详情仍保留原始结果。
        }
      }
      if (item.children) visit(item.children)
    }
  }
  visit([activity])
  const result = [...references.values()]
  visualizations.set(activity, result)
  return result
}
