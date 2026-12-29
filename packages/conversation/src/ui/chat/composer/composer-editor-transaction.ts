import type { FileCodeReference } from '@pi-meme/contracts/file-references'
import { fileReferenceBasename, fileReferenceLocationLabel } from '@pi-meme/contracts/file-references'
import type { ComposerInline } from '@pi-meme/contracts/composer'
import type { AgentPluginOption } from './composer'
import type { ComposerDraftData, ComposerDraftState } from './composer-state'
import { composerDocument } from './composer-document'
import { createEditorToken, editorPluginPositions } from './editor-plugin-tokens'
import { createFileRefEditorToken, editorFileRefPositions } from './editor-file-ref-tokens'
import { editorSelection, readEditorText, setEditorSelection } from './rich-draft'
import { fileReferenceNodes } from './editor-file-tokens'
import { createSwarmEditorToken, swarmCommandTokens } from './editor-swarm-token'
import {
  createGoalEditorToken,
  createPlanEditorToken,
  formatGoalTokenTitle,
  type ComposerGoalToken,
  type ComposerModeTokens,
} from './editor-plan-goal-tokens'
import { composerReferences } from './completion-query'

type Selection = { anchor: number; focus: number }
type EditorInline =
  | ComposerInline
  | { kind: 'plan' }
  | { kind: 'goal'; goal: ComposerGoalToken }
  | { kind: 'file'; text: string }
  | { kind: 'swarm'; text: string }
  | { kind: 'file-ref'; id: string; ref: FileCodeReference }

/** 将引用锚点对齐到 @"path" / /swarm 等内联原子 Token 边界外，确保 units() 与 editorMatchesDraft() 严格一致。 */
function alignFileRefOffset(draft: string, rawOffset: number, swarmEnabled = true): number {
  const clamped = Math.max(0, Math.min(draft.length, rawOffset))
  const ranges = [
    ...composerReferences(draft).map((reference) => ({ start: reference.start, end: reference.end })),
    ...(swarmEnabled ? swarmCommandTokens(draft).map((token) => ({ start: token.start, end: token.end })) : []),
  ]
  for (const range of ranges) {
    if (clamped > range.start && clamped < range.end) {
      return clamped - range.start <= range.end - clamped ? range.start : range.end
    }
  }
  return clamped
}

function units(value: ComposerDraftData, swarmEnabled = true, modeTokens?: ComposerModeTokens) {
  const head: EditorInline[] = []
  if (modeTokens?.plan) head.push({ kind: 'plan' })
  if (modeTokens?.goal) head.push({ kind: 'goal', goal: modeTokens.goal })
  const base: EditorInline[] = composerDocument(value).flatMap<EditorInline>((part) => {
    if (part.kind !== 'text') return [part]
    const result: EditorInline[] = []
    const textUnits = (text: string) => Array.from(text, (text): EditorInline => ({ kind: 'text', text }))
    const inlineTokens = [
      ...(swarmEnabled ? swarmCommandTokens(part.text).map((token) => ({ kind: 'swarm' as const, ...token })) : []),
      ...composerReferences(part.text).map((reference) => ({
        kind: 'file' as const,
        text: reference.text,
        start: reference.start,
        end: reference.end,
      })),
    ].sort((left, right) => left.start - right.start)
    let offset = 0
    for (const token of inlineTokens) {
      if (token.start < offset) continue
      result.push(...textUnits(part.text.slice(offset, token.start)), { kind: token.kind, text: token.text })
      offset = token.end
    }
    return [...result, ...textUnits(part.text.slice(offset))]
  })
  if (!value.fileReferences.length) return [...head, ...base]
  const byOffset = new Map<number, FileCodeReference[]>()
  for (const ref of value.fileReferences) {
    const offset = alignFileRefOffset(
      value.draft,
      value.fileReferenceAnchors[ref.id] ?? value.draft.length,
      swarmEnabled,
    )
    const list = byOffset.get(offset)
    if (list) list.push(ref)
    else byOffset.set(offset, [ref])
  }
  const merged: EditorInline[] = []
  let draftOffset = 0
  const emitFileRefs = (at: number) => {
    const refs = byOffset.get(at)
    if (!refs) return
    byOffset.delete(at)
    for (const ref of refs) merged.push({ kind: 'file-ref', id: ref.id, ref })
  }
  for (const part of base) {
    if (part.kind === 'agent-plugin') {
      merged.push(part)
      continue
    }
    emitFileRefs(draftOffset)
    merged.push(part)
    if (part.kind === 'text' || part.kind === 'file' || part.kind === 'swarm') draftOffset += part.text.length
    else draftOffset += 1
  }
  emitFileRefs(draftOffset)
  for (const refs of byOffset.values()) {
    for (const ref of refs) merged.push({ kind: 'file-ref', id: ref.id, ref })
  }
  return [...head, ...merged]
}
function key(part: EditorInline) {
  if (part.kind === 'plan') return JSON.stringify(['plan'])
  if (part.kind === 'goal') {
    return JSON.stringify([
      'goal',
      part.goal.status === 'draft' ? 'draft' : part.goal.id,
      part.goal.status,
      part.goal.objective ?? '',
      Boolean(part.goal.open),
    ])
  }
  if (part.kind === 'file-ref') {
    return JSON.stringify([
      'file-ref',
      part.id,
      part.ref.path,
      part.ref.startLine,
      part.ref.endLine,
      part.ref.headingId,
      part.ref.side,
      part.ref.dirty,
      part.ref.revision,
    ])
  }
  return JSON.stringify(part)
}
function length(parts: EditorInline[]) {
  return parts.reduce(
    (size, part) =>
      size +
      (part.kind === 'plan' || part.kind === 'goal'
        ? 0
        : part.kind === 'text' || part.kind === 'file' || part.kind === 'swarm'
          ? part.text.length
          : 1),
    0,
  )
}
function nodes(parts: EditorInline[], value: ComposerDraftData, plugins: AgentPluginOption[]) {
  const result: Node[] = []
  for (const part of parts) {
    if (part.kind === 'plan') {
      result.push(createPlanEditorToken())
    } else if (part.kind === 'goal') {
      result.push(createGoalEditorToken(part.goal))
    } else if (part.kind === 'text') {
      const previous = result.at(-1)
      if (previous?.nodeType === Node.TEXT_NODE) previous.textContent += part.text
      else result.push(document.createTextNode(part.text))
    } else if (part.kind === 'swarm') {
      result.push(createSwarmEditorToken(part.text))
    } else if (part.kind === 'file') {
      result.push(...fileReferenceNodes(part.text))
    } else if (part.kind === 'file-ref') {
      result.push(createFileRefEditorToken(part.ref))
    } else if (part.kind === 'agent-plugin') {
      const plugin = plugins.find((entry) => entry.id === part.id)
      result.push(createEditorToken('plugin', part.id, plugin?.name ?? part.name, plugin?.iconUrl))
    } else {
      const skill = value.selectedSkills.find(
        (entry) => entry.resourceId === part.id && entry.resourceRevision === part.revision,
      )
      const token = createEditorToken(
        'skill',
        part.id || part.name,
        skill?.displayName ?? part.name.replace(/^skill:/, ''),
      )
      token.dataset.skillRevision = part.revision
      result.push(token)
    }
  }
  return result
}
export function editorDraftNodes(
  value: ComposerDraftData,
  plugins: AgentPluginOption[],
  swarmEnabled = true,
  modeTokens?: ComposerModeTokens,
) {
  const parts = units(value, swarmEnabled, modeTokens)
  const result = nodes(parts, value, plugins)
  // 头部仅含 contenteditable="false" 的 plan/goal 原子节点时，追加空文本节点供光标落位，避免 Chromium 失焦。
  if (result.length > 0 && parts.every((part) => part.kind === 'plan' || part.kind === 'goal')) {
    result.push(document.createTextNode(''))
  }
  return result
}
export function editorMatchesDraft(
  element: HTMLElement,
  value: ComposerDraftData,
  swarmEnabled = true,
  modeTokens?: ComposerModeTokens,
) {
  if (readEditorText(element) !== value.draft) return false
  const planNodes = [...element.querySelectorAll<HTMLElement>('[data-plan-token]')]
  const expectedPlan = Boolean(modeTokens?.plan)
  if (planNodes.length !== (expectedPlan ? 1 : 0)) return false
  if (expectedPlan && (planNodes[0]?.dataset.planToken !== 'plan' || element.childNodes[0] !== planNodes[0]))
    return false
  const goalNodes = [...element.querySelectorAll<HTMLElement>('[data-goal-token]')]
  const expectedGoal = modeTokens?.goal
  if (goalNodes.length !== (expectedGoal ? 1 : 0)) return false
  if (expectedGoal) {
    const goalNode = goalNodes[0]
    const expectedId = expectedGoal.status === 'draft' ? 'draft' : expectedGoal.id
    const expectedHeadIndex = expectedPlan ? 1 : 0
    if (
      !goalNode ||
      element.childNodes[expectedHeadIndex] !== goalNode ||
      goalNode.dataset.goalToken !== expectedId ||
      goalNode.dataset.goalStatus !== expectedGoal.status ||
      goalNode.title !== formatGoalTokenTitle(expectedGoal) ||
      (expectedGoal.status !== 'draft' && goalNode.getAttribute('aria-expanded') !== String(Boolean(expectedGoal.open)))
    )
      return false
  }
  const files = [...element.querySelectorAll<HTMLElement>('[data-file-token]')]
  const references = composerReferences(value.draft)
  if (
    files.length !== references.length ||
    files.some((token, index) => token.dataset.fileToken !== references[index].text)
  )
    return false
  const swarms = [...element.querySelectorAll<HTMLElement>('[data-swarm-token]')]
  const expectedSwarms = swarmEnabled
    ? swarmCommandTokens(value.draft).filter(
        (token) => !references.some((reference) => reference.start <= token.start && reference.end > token.start),
      )
    : []
  if (
    swarms.length !== expectedSwarms.length ||
    swarms.some((token, index) => token.dataset.swarmToken !== expectedSwarms[index].text)
  )
    return false
  const skills = [...element.querySelectorAll<HTMLElement>('[data-skill-token]')]
  if (
    skills.length !== value.selectedSkills.length ||
    skills.some(
      (token, index) =>
        token.dataset.skillToken !== (value.selectedSkills[index].resourceId ?? value.selectedSkills[index].name) ||
        token.dataset.skillRevision !== (value.selectedSkills[index].resourceRevision ?? ''),
    )
  )
    return false
  const fileRefNodes = [...element.querySelectorAll<HTMLElement>('[data-file-ref-id]')]
  if (fileRefNodes.length !== value.fileReferences.length) return false
  const fileRefPositions = editorFileRefPositions(element)
  if (
    fileRefPositions.size !== value.fileReferences.length ||
    value.fileReferences.some((ref) => {
      const node = fileRefNodes.find((item) => item.dataset.fileRefId === ref.id)
      const expectedLabel = `${fileReferenceBasename(ref.path)} ${fileReferenceLocationLabel(ref)}`.trim()
      const expectedOffset = alignFileRefOffset(
        value.draft,
        value.fileReferenceAnchors[ref.id] ?? value.draft.length,
        swarmEnabled,
      )
      return !node || node.dataset.fileRefLabel !== expectedLabel || fileRefPositions.get(ref.id) !== expectedOffset
    })
  )
    return false
  const anchors = editorPluginPositions(element)
  return (
    anchors.size === value.pluginMentions.length &&
    value.pluginMentions.every((id) => anchors.get(id) === (value.pluginAnchors[id] ?? 0))
  )
}

/** 仅供已通过 CAS 的 SDK 事务调用；一次原生命令形成一个浏览器编辑事务。 */
export function applyEditorTransaction(
  element: HTMLElement,
  before: ComposerDraftState,
  next: ComposerDraftData,
  plugins: AgentPluginOption[],
  requested?: Selection,
  swarmEnabled = true,
  modeTokens?: ComposerModeTokens,
): Selection | null {
  if (!editorMatchesDraft(element, before, swarmEnabled, modeTokens))
    throw new Error('编辑器尚未同步当前草稿，请重新读取后操作')
  const old = units(before, swarmEnabled, modeTokens)
  const updated = units(next, swarmEnabled, modeTokens)
  let start = 0
  while (start < old.length && start < updated.length && key(old[start]) === key(updated[start])) start++
  let oldEnd = old.length
  let newEnd = updated.length
  while (oldEnd > start && newEnd > start && key(old[oldEnd - 1]) === key(updated[newEnd - 1])) {
    oldEnd--
    newEnd--
  }
  const previous = editorSelection(element)
  if (start === oldEnd && start === newEnd) {
    const focus = document.activeElement
    if (requested) setEditorSelection(element, requested)
    if (focus instanceof HTMLElement && focus !== element && focus.isConnected) focus.focus({ preventScroll: true })
    return requested ?? previous ?? before.selection
  }
  const focus = document.activeElement
  const selection = window.getSelection()
  const outside =
    selection?.anchorNode && selection.focusNode
      ? {
          anchor: selection.anchorNode,
          anchorOffset: selection.anchorOffset,
          focus: selection.focusNode,
          focusOffset: selection.focusOffset,
        }
      : null
  const from = length(old.slice(0, start))
  const to = length(old.slice(0, oldEnd))
  const inserted = updated.slice(start, newEnd)
  const insertedLength = length(inserted)
  const move = (offset: number) =>
    offset <= from ? offset : offset >= to ? offset + insertedLength - (to - from) : from + insertedLength
  const original = previous ?? before.selection
  const restored = requested ?? (original ? { anchor: move(original.anchor), focus: move(original.focus) } : null)
  try {
    element.focus({ preventScroll: true })
    setEditorSelection(element, { anchor: from, focus: to })
    let applied: boolean
    if (inserted.every((part) => part.kind === 'text')) {
      applied = document.execCommand(
        'insertText',
        false,
        inserted.map((part) => (part.kind === 'text' ? part.text : '')).join(''),
      )
    } else {
      const container = document.createElement('div')
      container.append(...nodes(inserted, next, plugins))
      applied = document.execCommand('insertHTML', false, container.innerHTML)
    }
    if (!applied) throw new Error('浏览器未执行输入框编辑事务')
  } finally {
    if (restored && (previous || requested || focus === element)) setEditorSelection(element, restored)
    else if (outside?.anchor.isConnected && outside.focus.isConnected)
      selection?.setBaseAndExtent(outside.anchor, outside.anchorOffset, outside.focus, outside.focusOffset)
    if (focus instanceof HTMLElement && focus !== element && focus.isConnected) focus.focus({ preventScroll: true })
  }
  return restored
}
