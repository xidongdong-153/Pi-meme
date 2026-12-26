import { fileIconSprite, resolveFileIcon } from '@pi-meme/ui/assets/file-icons'
import { fileReferenceBasename } from '@pi-meme/contracts/file-references'
import { composerReferences } from './completion-query'
import { createEditorToken } from './editor-plugin-tokens'
import { createEditorInlineToken, createEditorTokenSvgIcon } from './editor-token-style'
import { fileReferenceDetails } from '../content/file-reference'

/** 文件引用仍保存为带引号的完整路径，编辑器只改变其显示。 */
export function fileReferenceNodes(text: string): Node[] {
  const nodes: Node[] = []
  let offset = 0
  for (const reference of composerReferences(text)) {
    if (reference.start > offset) nodes.push(document.createTextNode(text.slice(offset, reference.start)))
    if (reference.mcp) {
      const token = createEditorToken('mcp', reference.text, reference.mcp)
      nodes.push(token)
      offset = reference.end
      continue
    }
    const file = fileReferenceDetails(reference.path)
    const icon = createEditorTokenSvgIcon({ viewBox: '0 0 16 16', extraClassName: 'pi-file-icon' })
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use')
    use.setAttribute('href', `${fileIconSprite}#${resolveFileIcon(file.iconPath, file.directory)}`)
    icon.append(use)
    const token = createEditorInlineToken({
      ariaLabel: file.label,
      icon,
      label: fileReferenceBasename(reference.path),
      title: reference.path,
    })
    token.dataset.fileToken = reference.text
    nodes.push(token)
    offset = reference.end
  }
  if (offset < text.length) nodes.push(document.createTextNode(text.slice(offset)))
  return nodes
}
