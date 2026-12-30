import { fileIconSprite, resolveFileIcon } from '@pi-meme/ui/assets/file-icons'
import {
  fileReferenceBasename,
  fileReferenceLocationLabel,
  formatFileReferenceFullLabel,
  type FileCodeReference,
} from '@pi-meme/contracts/file-references'
import { readEditorText } from './rich-draft'

export function fileRefIconHref(path: string): string {
  const cleaned = path.replace(/\/$/, '')
  return `${fileIconSprite}#${resolveFileIcon(cleaned, path.endsWith('/'))}`
}

export function createFileRefEditorToken(ref: FileCodeReference, options?: { flash?: boolean }): HTMLSpanElement {
  const token = document.createElement('span')
  token.setAttribute('contenteditable', 'false')
  token.setAttribute('data-file-ref-id', ref.id)
  token.setAttribute(
    'data-file-ref-label',
    `${fileReferenceBasename(ref.path)} ${fileReferenceLocationLabel(ref)}`.trim(),
  )
  token.setAttribute('aria-label', `已引用代码：${formatFileReferenceFullLabel(ref)}`)
  token.setAttribute('role', 'button')
  token.setAttribute('tabindex', '-1')
  token.title = formatFileReferenceFullLabel(ref)
  token.className = 'composer-file-ref-pill'
  if (options?.flash) token.dataset.fileRefFlash = 'true'

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('class', 'pi-file-icon size-[1em] shrink-0')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use')
  use.setAttribute('href', fileRefIconHref(ref.path))
  svg.append(use)

  const text = document.createElement('span')
  text.className = 'composer-file-ref-text'

  const name = document.createElement('span')
  name.className = 'composer-file-ref-name'
  name.textContent = fileReferenceBasename(ref.path)
  text.append(name)

  const location = fileReferenceLocationLabel(ref)
  if (location) {
    const loc = document.createElement('span')
    const isHeadingLocation = ref.startLine === undefined && Boolean(ref.headingId)
    loc.className = isHeadingLocation ? 'composer-file-ref-loc composer-file-ref-loc-heading' : 'composer-file-ref-loc'
    loc.textContent = location
    text.append(loc)
  }

  const remove = document.createElement('span')
  remove.setAttribute('data-file-ref-remove', ref.id)
  remove.setAttribute('aria-hidden', 'true')
  remove.className = 'composer-file-ref-remove'
  remove.textContent = '×'
  token.append(svg, text, remove)

  return token
}

export function editorFileRefPositions(editor: HTMLElement): Map<string, number> {
  const positions = new Map<string, number>()
  for (const token of editor.querySelectorAll<HTMLElement>('[data-file-ref-id]')) {
    const id = token.dataset.fileRefId
    if (!id) continue
    const range = document.createRange()
    range.selectNodeContents(editor)
    range.setEndBefore(token)
    positions.set(id, readEditorText(range.cloneContents()).length)
  }
  return positions
}

/** 统一换算：draft 字符偏移 → 编辑器逻辑偏移（每个 pluginToken/fileRefToken 逻辑占长 1）。 */
export function draftOffsetToLogicalOffset(
  draftLength: number,
  pluginAnchors: Readonly<Record<string, number>>,
  fileReferenceAnchors: Readonly<Record<string, number>>,
  draftOffset: number,
  options?: { afterAnchorsAtOffset?: boolean },
): number {
  const clamped = Math.max(0, Math.min(draftLength, draftOffset))
  const all = [...Object.values(pluginAnchors), ...Object.values(fileReferenceAnchors)]
  let shift = 0
  for (const anchor of all) {
    if (options?.afterAnchorsAtOffset ? anchor <= clamped : anchor < clamped) shift += 1
  }
  return clamped + shift
}

/** 统一换算：编辑器逻辑偏移 → draft 字符偏移。 */
export function logicalOffsetToDraftOffset(
  draftLength: number,
  pluginAnchors: Readonly<Record<string, number>>,
  fileReferenceAnchors: Readonly<Record<string, number>>,
  logicalOffset: number,
): number {
  const sorted = [...Object.values(pluginAnchors), ...Object.values(fileReferenceAnchors)].sort((a, b) => a - b)
  let offset = logicalOffset
  for (const anchor of sorted) {
    if (anchor < offset) offset -= 1
    else break
  }
  return Math.max(0, Math.min(draftLength, offset))
}

/** 对齐正文改写后发生偏移的引用锚点，避免落入 skillMarker 之前/错位。 */
export function clampAnchorOffset(offset: number, draftLength: number): number {
  if (!Number.isFinite(offset)) return draftLength
  return Math.max(0, Math.min(draftLength, Math.trunc(offset)))
}
