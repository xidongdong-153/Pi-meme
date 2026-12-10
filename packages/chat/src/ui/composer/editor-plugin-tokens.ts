import { readEditorText } from './rich-draft'
import { createEditorInlineToken, createEditorTokenImageIcon, createEditorTokenSvgIcon } from './editor-token-style'

/** 插件位置只用于编辑器排版，不写入消息正文或持久化草稿。 */
export function movePluginPositions(positions: Map<string, number>, before: string, after: string) {
  if (before === after) return
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  let oldEnd = before.length
  let newEnd = after.length
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) {
    oldEnd--
    newEnd--
  }
  for (const [id, offset] of positions)
    positions.set(id, offset <= start ? offset : offset >= oldEnd ? offset + newEnd - oldEnd : newEnd)
}

export function editorPluginPositions(editor: HTMLElement) {
  const positions = new Map<string, number>()
  for (const token of editor.querySelectorAll<HTMLElement>('[data-plugin-token]')) {
    const range = document.createRange()
    range.selectNodeContents(editor)
    range.setEndBefore(token)
    positions.set(token.dataset.pluginToken!, readEditorText(range.cloneContents()).length)
  }
  return positions
}

export function adjacentPluginToken(editor: HTMLElement, backward: boolean): HTMLElement | undefined {
  const selection = window.getSelection()
  if (!selection?.isCollapsed || !selection.anchorNode || !editor.contains(selection.anchorNode)) return
  let node: Node = selection.anchorNode
  const offset = selection.anchorOffset
  let inspect = false
  if (node.nodeType === Node.TEXT_NODE) {
    if (backward ? offset > 0 : offset < (node.textContent?.length ?? 0)) return
  } else {
    const child = node.childNodes[backward ? offset - 1 : offset]
    if (child) {
      node = child
      inspect = true
    }
  }
  while (node !== editor) {
    if (inspect) {
      if (node instanceof HTMLElement && node.dataset.pluginToken !== undefined) return node
      if (node instanceof HTMLElement && node.dataset.skillToken !== undefined) return
      if (node.nodeType === Node.TEXT_NODE && node.textContent) return
      // Chromium 在空的原子节点后补 BR；它与空文本节点都不阻挡退格定位。
      if (node.nodeName === 'BR' && node !== node.parentNode?.lastChild) return
      const child = backward ? node.lastChild : node.firstChild
      if (child) {
        node = child
        continue
      }
    }
    const sibling = backward ? node.previousSibling : node.nextSibling
    if (sibling) {
      node = sibling
      inspect = true
    } else {
      if (!node.parentNode) return
      node = node.parentNode
      inspect = false
    }
  }
}

export function createEditorToken(kind: 'skill' | 'plugin' | 'mcp', id: string, name: string, iconUrl?: string) {
  let icon: HTMLElement | SVGSVGElement
  if (iconUrl) {
    icon = createEditorTokenImageIcon(iconUrl)
  } else {
    const svg = createEditorTokenSvgIcon({ viewBox: '0 0 24 24', strokeWidth: '1.8' })
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    path.setAttribute(
      'd',
      kind === 'mcp'
        ? 'M9 2h6v6H9zM2 16h6v6H2zM16 16h6v6h-6zM12 8v4M5 16v-4h14v4'
        : 'M12 3 3 8v10l9 5 9-5V8L12 3Zm0 10 9-5M12 13 3 8m9 5v10M7.5 5.5l9 5',
    )
    svg.append(path)
    icon = svg
  }
  const token = createEditorInlineToken({
    ariaLabel: kind === 'mcp' ? `MCP 服务 ${name}` : kind === 'skill' ? `已选择技能：${name}` : `插件：${name}`,
    icon,
    label: name,
  })
  token.dataset[kind === 'mcp' ? 'fileToken' : kind === 'skill' ? 'skillToken' : 'pluginToken'] = id
  return token
}
