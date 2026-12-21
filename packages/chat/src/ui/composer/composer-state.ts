import {
  createFileCodeReference,
  fileReferenceDedupKey,
  MAX_COMPOSER_FILE_REFERENCES,
  type FileCodeReference,
  type FileSelectionInput,
} from '@pi-meme/contracts/file-references'
import type { PiSlashCommand } from '@pi-meme/contracts/pi'
import type { ComposerSelection } from '@pi-meme/plugin-sdk/composer'
import type { ComposerAttachment } from './image-attachment'
import { movePluginPositions } from './editor-plugin-tokens'
import { draftOffsetToLogicalOffset, logicalOffsetToDraftOffset } from './editor-file-ref-tokens'

type Update<T> = T | ((value: T) => T)
export type ComposerDraftData = {
  draft: string
  selectedSkills: PiSlashCommand[]
  pluginMentions: string[]
  pluginAnchors: Record<string, number>
  fileReferences: FileCodeReference[]
  fileReferenceAnchors: Record<string, number>
  attachments: ComposerAttachment[]
  queueMode: 'steering' | 'followUp'
}
export type ComposerDraftState = ComposerDraftData & {
  plan?: import('@pi-meme/contracts/plan').PlanAction
  revision: number
  selection: ComposerSelection | null
  selectionRevision: number
  composing: boolean
}

export type FileReferenceFeedback = {
  revision: number
  flashIds: string[]
  notice?: string
}

export type ComposerDraftAction =
  | { type: 'patch'; patch: Partial<ComposerDraftData> }
  | { type: 'composition'; composing: boolean }
  | { type: 'selection'; selection: { anchor: number; focus: number } | null }

export function composerDraftReducer(previous: ComposerDraftState, action: ComposerDraftAction): ComposerDraftState {
  if (action.type === 'composition')
    return previous.composing === action.composing ? previous : { ...previous, composing: action.composing }
  if (action.type === 'selection') {
    const selection = action.selection
    if (previous.selection?.anchor === selection?.anchor && previous.selection?.focus === selection?.focus)
      return previous
    const revision = previous.selectionRevision + 1
    return { ...previous, selectionRevision: revision, selection: selection && { ...selection, revision } }
  }
  const patch = action.patch
  if (Object.entries(patch).every(([key, value]) => previous[key as keyof ComposerDraftData] === value)) return previous
  let pluginAnchors = patch.pluginAnchors ?? previous.pluginAnchors
  let fileReferenceAnchors = patch.fileReferenceAnchors ?? previous.fileReferenceAnchors
  if (patch.draft !== undefined && patch.draft !== previous.draft) {
    if (!patch.pluginAnchors) {
      const positions = new Map(Object.entries(pluginAnchors))
      movePluginPositions(positions, previous.draft, patch.draft)
      pluginAnchors = Object.fromEntries(positions)
    }
    if (!patch.fileReferenceAnchors) {
      const positions = new Map(Object.entries(fileReferenceAnchors))
      movePluginPositions(positions, previous.draft, patch.draft)
      fileReferenceAnchors = Object.fromEntries(positions)
    }
  }
  const next = {
    ...previous,
    ...patch,
    pluginAnchors,
    fileReferenceAnchors,
    revision: previous.revision + 1,
  }
  next.pluginAnchors = Object.fromEntries([
    ...Object.entries(pluginAnchors).map(([id, offset]) => [id, Math.max(0, Math.min(offset, next.draft.length))]),
    ...next.pluginMentions.filter((id) => pluginAnchors[id] === undefined).map((id) => [id, 0]),
  ])
  const validRefIds = new Set(next.fileReferences.map((ref) => ref.id))
  next.fileReferenceAnchors = Object.fromEntries([
    ...Object.entries(fileReferenceAnchors)
      .filter(([id]) => validRefIds.has(id))
      .map(([id, offset]) => [id, Math.max(0, Math.min(offset, next.draft.length))]),
    ...next.fileReferences
      .filter((ref) => fileReferenceAnchors[ref.id] === undefined)
      .map((ref) => [ref.id, next.draft.length]),
  ])
  return next
}

export class ComposerDraftStore {
  private value: ComposerDraftState = {
    draft: '',
    selectedSkills: [],
    pluginMentions: [],
    pluginAnchors: {},
    fileReferences: [],
    fileReferenceAnchors: {},
    attachments: [],
    queueMode: 'followUp',
    revision: 0,
    selection: null,
    selectionRevision: 0,
    composing: false,
  }
  private readonly listeners = new Set<() => void>()
  private readonly feedbackListeners = new Set<() => void>()
  private feedback: FileReferenceFeedback = { revision: 0, flashIds: [] }
  private pendingFileRefs: Array<{ inputs: FileSelectionInput[]; focus: boolean }> = []
  private pendingFocusSelection: { anchor: number; focus: number } | null = null
  editor: {
    focus: (selection?: { anchor: number; focus: number }) => void
    applyEdit: (
      next: ComposerDraftData,
      selection?: { anchor: number; focus: number },
    ) => { anchor: number; focus: number } | null
  } | null = null
  getSnapshot = () => this.value
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  getFileRefFeedback = () => this.feedback
  subscribeFileRefFeedback = (listener: () => void) => {
    this.feedbackListeners.add(listener)
    return () => {
      this.feedbackListeners.delete(listener)
    }
  }
  private emitFileRefFeedback(flashIds: string[], notice?: string) {
    this.feedback = { revision: this.feedback.revision + 1, flashIds, notice }
    for (const listener of this.feedbackListeners) listener()
  }
  private publish(value: ComposerDraftState) {
    this.value = value
    for (const listener of this.listeners) listener()
  }
  dispatch = (action: ComposerDraftAction) => {
    const next = composerDraftReducer(this.value, action)
    if (next !== this.value) this.publish(next)
  }
  patch = (patch: Partial<ComposerDraftData>) => this.dispatch({ type: 'patch', patch })
  applyEdit = (patch: Partial<ComposerDraftData>, selection?: { anchor: number; focus: number }) => {
    if (this.value.composing) throw new Error('请先完成输入法组合输入')
    const current = this.value
    const nextSelection = this.editor?.applyEdit({ ...current, ...patch }, selection)
    this.patch(patch)
    if (selection || nextSelection) this.setSelection(selection ?? nextSelection!)
  }
  setDraft = (update: Update<string>) =>
    this.patch({ draft: typeof update === 'function' ? update(this.value.draft) : update })
  setSelectedSkills = (update: Update<PiSlashCommand[]>) =>
    this.patch({ selectedSkills: typeof update === 'function' ? update(this.value.selectedSkills) : update })
  setPluginMentions = (update: Update<string[]>) =>
    this.patch({ pluginMentions: typeof update === 'function' ? update(this.value.pluginMentions) : update })
  setFileReferences = (update: Update<FileCodeReference[]>) =>
    this.patch({ fileReferences: typeof update === 'function' ? update(this.value.fileReferences) : update })
  setFileReferenceAnchors = (fileReferenceAnchors: Record<string, number>) => {
    if (JSON.stringify(fileReferenceAnchors) !== JSON.stringify(this.value.fileReferenceAnchors))
      this.patch({ fileReferenceAnchors })
  }
  addFileReferences = (
    inputs: readonly FileSelectionInput[],
    options?: { focus?: boolean; anchor?: number },
  ): {
    added: FileCodeReference[]
    updated: FileCodeReference[]
    duplicateIds: string[]
    capped: boolean
    queued: boolean
  } => {
    if (!inputs.length) return { added: [], updated: [], duplicateIds: [], capped: false, queued: false }
    if (this.value.composing) {
      this.pendingFileRefs.push({ inputs: [...inputs], focus: Boolean(options?.focus) })
      return { added: [], updated: [], duplicateIds: [], capped: false, queued: true }
    }
    const current = this.value
    const nextRefs = [...current.fileReferences]
    const nextAnchors: Record<string, number> = { ...current.fileReferenceAnchors }
    const byKey = new Map<string, number>()
    nextRefs.forEach((ref, index) => byKey.set(fileReferenceDedupKey(ref), index))

    const rawAnchor =
      options?.anchor !== undefined
        ? Math.max(0, Math.min(current.draft.length, options.anchor))
        : current.selection
          ? logicalOffsetToDraftOffset(
              current.draft.length,
              current.pluginAnchors,
              current.fileReferenceAnchors,
              Math.max(current.selection.anchor, current.selection.focus),
            )
          : current.draft.length

    const added: FileCodeReference[] = []
    const updated: FileCodeReference[] = []
    const duplicateIds: string[] = []
    let capped = false

    for (const input of inputs) {
      const candidate = createFileCodeReference(input)
      const key = fileReferenceDedupKey(candidate)
      const existingIndex = byKey.get(key)
      if (existingIndex !== undefined) {
        const existing = nextRefs[existingIndex]!
        const changed =
          existing.snippet !== candidate.snippet ||
          existing.truncated !== candidate.truncated ||
          existing.revision !== candidate.revision ||
          existing.dirty !== candidate.dirty
        if (changed) {
          const refreshed: FileCodeReference = {
            ...candidate,
            id: existing.id,
            capturedAt: candidate.capturedAt,
          }
          nextRefs[existingIndex] = refreshed
          updated.push(refreshed)
        } else {
          duplicateIds.push(existing.id)
        }
        continue
      }
      if (nextRefs.length >= MAX_COMPOSER_FILE_REFERENCES) {
        capped = true
        continue
      }
      nextRefs.push(candidate)
      nextAnchors[candidate.id] = rawAnchor
      byKey.set(key, nextRefs.length - 1)
      added.push(candidate)
    }

    if (added.length || updated.length) {
      // 外部 + / 引用按钮（focus !== true）绝不调用 editor.focus() 或改写 window.getSelection()，避免清掉代码区选区。
      this.patch({ fileReferences: nextRefs, fileReferenceAnchors: nextAnchors })
      if (options?.focus) {
        const logical = draftOffsetToLogicalOffset(
          this.value.draft.length,
          this.value.pluginAnchors,
          this.value.fileReferenceAnchors,
          rawAnchor,
          { afterAnchorsAtOffset: true },
        )
        const targetSelection = { anchor: logical, focus: logical }
        // 交由 ComposerEditor 的 useLayoutEffect 在 replaceChildren 完成后再执行 focus/setEditorSelection，避免被旧 DOM 快照覆盖。
        this.pendingFocusSelection = targetSelection
        this.setSelection(targetSelection)
      }
    }

    const flashIds = [...updated.map((r) => r.id), ...duplicateIds]
    if (capped) {
      this.emitFileRefFeedback(flashIds, `最多支持同时引用 ${MAX_COMPOSER_FILE_REFERENCES} 处代码`)
    } else if (updated.length && !added.length) {
      this.emitFileRefFeedback(flashIds, '已刷新引用快照')
    } else if (duplicateIds.length && !added.length) {
      this.emitFileRefFeedback(flashIds, '已存在该引用')
    } else if (flashIds.length) {
      this.emitFileRefFeedback(flashIds)
    }

    return { added, updated, duplicateIds, capped, queued: false }
  }
  consumePendingFocusSelection = () => {
    const selection = this.pendingFocusSelection
    this.pendingFocusSelection = null
    return selection
  }
  flushPendingFileReferences = () => {
    if (this.value.composing || !this.pendingFileRefs.length) return
    const queued = this.pendingFileRefs
    this.pendingFileRefs = []
    let shouldFocus = false
    const merged: FileSelectionInput[] = []
    for (const item of queued) {
      merged.push(...item.inputs)
      if (item.focus) shouldFocus = true
    }
    this.addFileReferences(merged, { focus: shouldFocus })
  }
  removeFileReference = (id: string) => {
    if (!this.value.fileReferences.some((ref) => ref.id === id)) return
    const nextRefs = this.value.fileReferences.filter((ref) => ref.id !== id)
    const nextAnchors = { ...this.value.fileReferenceAnchors }
    delete nextAnchors[id]
    this.patch({ fileReferences: nextRefs, fileReferenceAnchors: nextAnchors })
  }
  setAttachments = (update: Update<ComposerAttachment[]>) =>
    this.patch({ attachments: typeof update === 'function' ? update(this.value.attachments) : update })
  setQueueMode = (update: Update<ComposerDraftData['queueMode']>) =>
    this.patch({ queueMode: typeof update === 'function' ? update(this.value.queueMode) : update })
  setPluginAnchors = (pluginAnchors: Record<string, number>) => {
    if (JSON.stringify(pluginAnchors) !== JSON.stringify(this.value.pluginAnchors)) this.patch({ pluginAnchors })
  }
  setComposing = (composing: boolean) => this.dispatch({ type: 'composition', composing })
  setSelection = (selection: { anchor: number; focus: number } | null) =>
    this.dispatch({ type: 'selection', selection })
}
