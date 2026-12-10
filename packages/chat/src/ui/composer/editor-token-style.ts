export const editorInlineTokenClassName =
  'inline-flex max-w-full items-center gap-1 align-top rounded-sm px-0.5 text-blue-600 dark:text-blue-400 select-none transition-colors hover:bg-blue-500/10'

export const editorInlineTokenIconClassName = 'size-4 shrink-0 object-contain'

export const editorInlineTokenLabelClassName = 'min-w-0 [overflow-wrap:anywhere]'

export function createEditorInlineToken(options: {
  ariaLabel: string
  icon: HTMLElement | SVGSVGElement
  label: string
}): HTMLSpanElement {
  const token = document.createElement('span')
  token.setAttribute('contenteditable', 'false')
  token.setAttribute('aria-label', options.ariaLabel)
  token.className = editorInlineTokenClassName

  const text = document.createElement('span')
  text.className = editorInlineTokenLabelClassName
  text.textContent = options.label

  token.append(options.icon, text)
  return token
}

export function createEditorTokenImageIcon(src: string): HTMLImageElement {
  const icon = document.createElement('img')
  icon.src = src
  icon.alt = ''
  icon.draggable = false
  icon.className = editorInlineTokenIconClassName
  return icon
}

export function createEditorTokenSvgIcon(options: {
  viewBox: string
  strokeWidth?: string
  extraClassName?: string
}): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', options.viewBox)
  if (options.strokeWidth) {
    svg.setAttribute('fill', 'none')
    svg.setAttribute('stroke', 'currentColor')
    svg.setAttribute('stroke-width', options.strokeWidth)
    svg.setAttribute('stroke-linecap', 'round')
    svg.setAttribute('stroke-linejoin', 'round')
  }
  svg.setAttribute(
    'class',
    options.extraClassName
      ? `${options.extraClassName} ${editorInlineTokenIconClassName}`
      : editorInlineTokenIconClassName,
  )
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  return svg
}
