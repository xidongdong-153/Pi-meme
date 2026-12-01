import { mcpMention, mcpReferences, type McpReference, type McpSelection } from '@pi-meme/contracts/mcp'

/** 编辑器使用字符偏移定位选中的标记，提交时转成同一服务和修订的出现序号。 */
export type DraftMcpMention = McpReference & { start: number }

export function editMcpMentions(mentions: DraftMcpMention[], from: number, to: number, inserted: number) {
  const delta = inserted - (to - from)
  return mentions.flatMap((mention) => {
    if (mention.start >= to) return [{ ...mention, start: mention.start + delta }]
    return mention.start + mcpMention(mention).length <= from ? [mention] : []
  })
}

/** 非编辑器来源（设置页、插件事务等）只能保留原有选择，不能从新正文创建选择。 */
export function moveMcpMentions(mentions: DraftMcpMention[], before: string, after: string) {
  if (!mentions.length || before === after) return mentions
  let from = 0
  let oldEnd = before.length
  let newEnd = after.length
  while (from < oldEnd && from < newEnd && before[from] === after[from]) from++
  while (oldEnd > from && newEnd > from && before[oldEnd - 1] === after[newEnd - 1]) {
    oldEnd--
    newEnd--
  }
  return editMcpMentions(mentions, from, oldEnd, newEnd - from)
}

function markerPositions(draft: string) {
  const positions = new Map<string, number[]>()
  for (const { text, start } of mcpReferences(draft)) {
    const matches = positions.get(text)
    if (matches) matches.push(start)
    else positions.set(text, [start])
  }
  return positions
}

export function selectedMcpReferences(draft: string, mentions?: readonly DraftMcpMention[]): McpSelection[] {
  if (!mentions?.length) return []
  const positions = markerPositions(draft)
  return mentions.flatMap((mention) => {
    const occurrence = positions.get(mcpMention(mention))?.indexOf(mention.start) ?? -1
    return occurrence >= 0 ? [{ name: mention.name, revision: mention.revision, occurrence }] : []
  })
}

/** 有多处完全相同的标记时，只有元数据指出的那一处能恢复成可用引用。 */
export function restoreMcpMentions(draft: string, references?: readonly McpSelection[]): DraftMcpMention[] {
  if (!references?.length) return []
  const positions = markerPositions(draft)
  const mentions = references.flatMap(({ name, revision, occurrence }) => {
    const matches = positions.get(mcpMention({ name, revision }))
    const start = occurrence === undefined ? (matches?.length === 1 ? matches[0] : undefined) : matches?.[occurrence]
    return start === undefined ? [] : [{ name, revision, start }]
  })
  return mentions.sort((a, b) => a.start - b.start)
}
