import { ipcRenderer, webFrame } from 'electron'
import type { BrowserAnnotation, BrowserRect } from '@pi-meme/contracts/browser'
import type { ThemeColors } from '@pi-meme/contracts/settings'

ipcRenderer.on('browser:agent-page', async ({ ports }, code: unknown) => {
  const [port] = ports
  if (!port || typeof code !== 'string') return
  try {
    // Run against the committed frame even while its subresources are loading.
    port.postMessage(await webFrame.executeJavaScriptInIsolatedWorld(998, [{ code }]))
  } catch {
    port.postMessage(undefined)
  } finally {
    port.close()
  }
})

// M4 密码捕获与显式自动填充：严格限定在主帧隔离世界运行，绝不上报 origin，仅通过主进程下发的一次性通道填充。
if (window === window.top) {
  const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  const otpAutocompletePattern = /\bone-time-code\b/i
  const otpHintPattern =
    /\b(?:otp|2fa|totp|mfa|verification[\s_-]*code|one[\s_-]*time[\s_-]*(?:password|code))\b|验证码|动态口令/i
  const usernameHintPattern =
    /\b(?:user(?:name)?|e-?mail|login|account|phone|mobile|identifier)\b|账号|用户名|邮箱|手机/i
  const usernameInputTypes = new Set(['text', 'email', 'tel', 'search', ''])

  let lastAutofillAnchor: HTMLInputElement | undefined
  let suppressCaptureUntil = 0
  let suppressFocusQueryUntil = 0

  const isVisibleInput = (input: HTMLInputElement): boolean => {
    if (input.disabled || input.readOnly) return false
    const box = input.getBoundingClientRect()
    return box.width >= 20 && box.height >= 12
  }

  const isOtpInput = (input: HTMLInputElement): boolean => {
    const autocomplete = input.getAttribute('autocomplete') ?? ''
    if (otpAutocompletePattern.test(autocomplete)) return true
    const hints = `${input.name} ${input.id} ${input.getAttribute('aria-label') ?? ''} ${input.placeholder}`
    return otpHintPattern.test(hints)
  }

  const isEligiblePasswordInput = (input: HTMLInputElement): boolean =>
    input.type === 'password' && !isOtpInput(input) && !input.disabled && !input.readOnly

  const isEligibleUsernameInput = (input: HTMLInputElement): boolean => {
    if (input.type === 'password' || !usernameInputTypes.has(input.type)) return false
    if (input.disabled || input.readOnly || isOtpInput(input)) return false
    return true
  }

  const scopeForInput = (input: HTMLInputElement): ParentNode => input.form ?? document

  const findPasswordInputs = (scope: ParentNode): HTMLInputElement[] =>
    [...scope.querySelectorAll('input[type="password"]')].filter(
      (node): node is HTMLInputElement => node instanceof HTMLInputElement && isEligiblePasswordInput(node),
    )

  const findUsernameInput = (scope: ParentNode, passwordInput: HTMLInputElement): HTMLInputElement | undefined => {
    const allInputs = [...scope.querySelectorAll('input')].filter(
      (node): node is HTMLInputElement => node instanceof HTMLInputElement && isEligibleUsernameInput(node),
    )
    const before = allInputs.filter(
      (candidate) =>
        isVisibleInput(candidate) &&
        Boolean(candidate.compareDocumentPosition(passwordInput) & Node.DOCUMENT_POSITION_FOLLOWING),
    )
    const pool = before.length ? before : allInputs.filter(isVisibleInput)
    if (!pool.length) return undefined

    const byAutocomplete = [...pool]
      .reverse()
      .find((candidate) => /\b(?:username|email)\b/i.test(candidate.getAttribute('autocomplete') ?? ''))
    if (byAutocomplete) return byAutocomplete

    const byEmailType = [...pool].reverse().find((candidate) => candidate.type === 'email')
    if (byEmailType) return byEmailType

    const byHint = [...pool].reverse().find((candidate) => {
      const hints = `${candidate.name} ${candidate.id} ${candidate.getAttribute('aria-label') ?? ''} ${candidate.placeholder}`
      return usernameHintPattern.test(hints)
    })
    if (byHint) return byHint

    return before.length ? before[before.length - 1] : undefined
  }

  const pickPasswordInput = (scope: ParentNode, preferred?: HTMLInputElement): HTMLInputElement | undefined => {
    if (preferred && preferred.isConnected && isEligiblePasswordInput(preferred) && preferred.value) {
      return preferred
    }
    const candidates = findPasswordInputs(scope).filter((input) => Boolean(input.value))
    if (!candidates.length) return undefined
    const newPassword = [...candidates]
      .reverse()
      .find((input) => /\bnew-password\b/i.test(input.getAttribute('autocomplete') ?? ''))
    if (newPassword) return newPassword
    const currentPassword = candidates.find((input) =>
      /\bcurrent-password\b/i.test(input.getAttribute('autocomplete') ?? ''),
    )
    return currentPassword ?? candidates[candidates.length - 1]
  }

  const captureFromScope = (scope: ParentNode, submitted: boolean, preferred?: HTMLInputElement) => {
    if (Date.now() < suppressCaptureUntil) return
    const passwordInput = pickPasswordInput(scope, preferred)
    if (!passwordInput || !passwordInput.value) return
    const usernameInput = findUsernameInput(passwordInput.form ?? scope, passwordInput)
    const username = usernameInput?.value.trim() ?? ''
    ipcRenderer.send('browser:password-capture', {
      username,
      password: passwordInput.value,
      submitted,
    })
  }

  const rectOf = (el: Element): BrowserRect => {
    const box = el.getBoundingClientRect()
    return { x: box.x, y: box.y, width: box.width, height: box.height }
  }

  const isLoginFocusTarget = (target: EventTarget | null): target is HTMLInputElement => {
    if (!(target instanceof HTMLInputElement)) return false
    if (!isVisibleInput(target) || isOtpInput(target)) return false
    if (target.type === 'password') return true
    if (!isEligibleUsernameInput(target)) return false
    const scope = scopeForInput(target)
    return findPasswordInputs(scope).some(isVisibleInput)
  }

  const setControlledValue = (input: HTMLInputElement, value: string) => {
    if (nativeValueSetter) nativeValueSetter.call(input, value)
    else input.value = value
    if (input.value !== value) input.value = value
    const inputEvent =
      typeof InputEvent === 'function'
        ? new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText', data: value })
        : new Event('input', { bubbles: true })
    input.dispatchEvent(inputEvent)
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }

  document.addEventListener(
    'submit',
    (event) => {
      if (event.target instanceof HTMLFormElement) {
        captureFromScope(event.target, true)
      }
    },
    true,
  )

  document.addEventListener(
    'change',
    (event) => {
      if (event.target instanceof HTMLInputElement && isEligiblePasswordInput(event.target)) {
        captureFromScope(scopeForInput(event.target), false, event.target)
      }
    },
    true,
  )

  document.addEventListener(
    'blur',
    (event) => {
      if (event.target instanceof HTMLInputElement && isEligiblePasswordInput(event.target)) {
        captureFromScope(scopeForInput(event.target), false, event.target)
      }
    },
    true,
  )

  document.addEventListener(
    'focusin',
    (event) => {
      if (!event.isTrusted) return
      if (isLoginFocusTarget(event.target)) {
        lastAutofillAnchor = event.target
        if (Date.now() < suppressFocusQueryUntil) return
        ipcRenderer.send('browser:password-focus', { rect: rectOf(event.target) })
      } else {
        ipcRenderer.send('browser:password-blur')
      }
    },
    true,
  )

  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') {
        ipcRenderer.send('browser:password-blur')
      }
    },
    true,
  )

  window.addEventListener(
    'scroll',
    () => {
      ipcRenderer.send('browser:password-blur')
    },
    { passive: true, capture: true },
  )

  ipcRenderer.on('browser:password-fill', (_event, payload: unknown) => {
    if (!payload || typeof payload !== 'object') return
    const { username, password } = payload as { username?: unknown; password?: unknown }
    if (typeof username !== 'string' || typeof password !== 'string' || !password) return

    const anchor = lastAutofillAnchor && lastAutofillAnchor.isConnected ? lastAutofillAnchor : undefined
    const scope = anchor ? scopeForInput(anchor) : document
    const passwordInput =
      anchor && isEligiblePasswordInput(anchor)
        ? anchor
        : (findPasswordInputs(scope).find(isVisibleInput) ?? findPasswordInputs(document).find(isVisibleInput))
    if (!passwordInput) return
    const usernameInput =
      anchor && isEligibleUsernameInput(anchor) ? anchor : findUsernameInput(passwordInput.form ?? scope, passwordInput)

    suppressCaptureUntil = Date.now() + 400
    suppressFocusQueryUntil = Date.now() + 500
    if (usernameInput && username && !usernameInput.disabled && !usernameInput.readOnly) {
      setControlledValue(usernameInput, username)
    }
    if (!passwordInput.disabled && !passwordInput.readOnly) {
      setControlledValue(passwordInput, password)
    }
    const focusTarget = anchor && !anchor.disabled && !anchor.readOnly ? anchor : passwordInput
    if (!focusTarget.disabled && !focusTarget.readOnly) {
      focusTarget.focus({ preventScroll: true })
    }
  })
}

type PickerAnnotation = BrowserAnnotation & { markerNumber?: number }
type PickerState = {
  enabled?: boolean
  region?: boolean
  annotations?: PickerAnnotation[]
  hidden?: boolean
  original?: boolean
  reset?: boolean
  documentId?: number
  highlightId?: string | null
  editing?: boolean
  nextNumber?: number
  scrollToId?: string
  colors?: ThemeColors
}

const defaultPalette = {
  accent: '#52a896',
  accentText: '#0e0f11',
  background: '#0e0f11',
  surface: '#141619',
  text: '#d4d7dc',
  muted: '#858b94',
  border: '#272b30',
}

window.addEventListener('DOMContentLoaded', () => {
  const root = document.createElement('div')
  root.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none'
  const shadow = root.attachShadow({ mode: 'closed' })

  const highlight = document.createElement('div')
  highlight.style.cssText = 'position:fixed;box-sizing:border-box;pointer-events:none;display:none'

  const tagPill = document.createElement('div')
  tagPill.style.cssText =
    'position:fixed;pointer-events:none;display:none;z-index:3;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:2px 7px;border-radius:7px;font:500 11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;box-shadow:0 4px 12px rgba(0,0,0,0.24)'

  const previewPill = document.createElement('div')
  previewPill.style.cssText =
    'position:fixed;pointer-events:none;display:none;z-index:4;max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:4px 9px;border-radius:8px;font:500 12px/1.35 -apple-system,BlinkMacSystemFont,"SF Pro Text",sans-serif;box-shadow:0 4px 14px rgba(0,0,0,0.28)'

  const markers = document.createElement('div')
  markers.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2'

  const selection = document.createElement('div')
  selection.style.cssText = 'position:fixed;inset:0;cursor:crosshair;pointer-events:none;z-index:1'

  shadow.append(highlight, markers, selection, tagPill, previewPill)
  document.documentElement.append(root)

  let palette = { ...defaultPalette }
  let documentId = -1
  let enabled = false
  let region = false
  let hidden = false
  let original = false
  let spaceHeld = false
  let nextNumber = 1
  let annotations: PickerAnnotation[] = []
  let dragging: { x: number; y: number } | undefined
  let selected: Element | undefined
  let selectedRegion: { box: BrowserRect; scrollX: number; scrollY: number } | undefined
  let editing = false
  let highlightedId: string | undefined
  let highlightedBox: BrowserRect | undefined
  let highlightedRadius: string | undefined

  const rect = (box: DOMRect): BrowserRect => ({ x: box.x, y: box.y, width: box.width, height: box.height })
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
  const visualBounds = () => {
    const viewport = window.visualViewport
    const x = viewport?.offsetLeft ?? 0
    const y = viewport?.offsetTop ?? 0
    return {
      x,
      y,
      right: x + (viewport?.width ?? innerWidth),
      bottom: y + (viewport?.height ?? innerHeight),
      scale: viewport?.scale ?? 1,
    }
  }
  const reportSelection = (box: BrowserRect) => ipcRenderer.send('browser:selection-position', box, visualBounds())

  const applyPalette = () => {
    tagPill.style.background = palette.surface
    tagPill.style.color = palette.text
    tagPill.style.border = `1px solid ${palette.border}`
    previewPill.style.background = palette.surface
    previewPill.style.color = palette.text
    previewPill.style.border = `1px solid ${palette.border}`
  }
  applyPalette()

  const hideTag = () => {
    tagPill.style.display = 'none'
  }
  const hidePreview = () => {
    previewPill.style.display = 'none'
  }

  const showTag = (box: BrowserRect, label: string, position: 'top' | 'bottom-right' = 'top') => {
    if (!label || hidden || original) {
      hideTag()
      return
    }
    tagPill.textContent = label
    tagPill.style.display = 'block'
    const width = tagPill.offsetWidth || 120
    const height = tagPill.offsetHeight || 20
    const { x, y, right, bottom } = visualBounds()
    const left = position === 'bottom-right' ? box.x + box.width - width : box.x
    const top =
      position === 'bottom-right' ? box.y + box.height + 6 : box.y >= y + height + 8 ? box.y - height - 6 : box.y + 6
    tagPill.style.left = `${clamp(left, x + 6, right - width - 6)}px`
    tagPill.style.top = `${clamp(top, y + 6, bottom - height - 6)}px`
  }

  const showPreview = (anchorX: number, anchorY: number, label: string) => {
    if (!label || hidden || original) {
      hidePreview()
      return
    }
    previewPill.textContent = label
    previewPill.style.display = 'block'
    const width = previewPill.offsetWidth || 160
    const height = previewPill.offsetHeight || 26
    const { x, y, right, bottom } = visualBounds()
    const top = anchorY >= y + height + 10 ? anchorY - height - 8 : anchorY + 30
    previewPill.style.left = `${clamp(anchorX, x + 8, right - width - 8)}px`
    previewPill.style.top = `${clamp(top, y + 8, bottom - height - 8)}px`
  }

  const draw = (box?: BrowserRect, radius?: string, dashed = false) => {
    const visible = Boolean(box && !hidden && !original)
    highlight.style.display = visible ? 'block' : 'none'
    if (!box) {
      hideTag()
      return
    }
    Object.assign(highlight.style, {
      left: `${box.x}px`,
      top: `${box.y}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
      border: `2px ${dashed ? 'dashed' : 'solid'} ${palette.accent}`,
      background: `color-mix(in srgb, ${palette.accent} 12%, transparent)`,
      borderRadius: radius || '4px',
    })
  }

  const elementAt = (x: number, y: number) => {
    root.style.display = 'none'
    let element = document.elementFromPoint(x, y)
    root.style.display = ''
    let localX = x
    let localY = y
    while (element?.tagName === 'IFRAME') {
      const frame = element as HTMLIFrameElement
      try {
        const frameDocument = frame.contentDocument
        if (!frameDocument) break
        const frameBox = element.getBoundingClientRect()
        localX -= frameBox.x
        localY -= frameBox.y
        const nested = frameDocument.elementFromPoint(localX, localY)
        if (!nested) break
        element = nested
      } catch {
        break
      }
    }
    while (element?.shadowRoot) {
      const next = element.shadowRoot.elementFromPoint(localX, localY)
      if (!next || next === element) break
      element = next
    }
    return element
  }

  const selectorFor = (element: Element) => {
    const ownerDocument = element.ownerDocument
    if (element.getRootNode() !== ownerDocument) return undefined
    if (element.id) {
      const idSelector = `#${CSS.escape(element.id)}`
      try {
        if (ownerDocument.querySelectorAll(idSelector).length === 1) return idSelector
      } catch {
        /* 忽略非法 id 兜底走结构路径。 */
      }
    }
    const parts: string[] = []
    let node: Element | null = element
    let anchored = false
    while (node && node !== ownerDocument.documentElement && parts.length < 64) {
      if (node !== element && node.id) {
        const idSelector = `#${CSS.escape(node.id)}`
        try {
          if (ownerDocument.querySelectorAll(idSelector).length === 1) {
            parts.unshift(idSelector)
            anchored = true
            break
          }
        } catch {
          /* 继续向上寻找可靠锚点。 */
        }
      }
      const parent: Element | null = node.parentElement
      if (!parent) break
      const index = [...parent.children].indexOf(node) + 1
      if (index < 1) break
      parts.unshift(`${CSS.escape(node.tagName.toLowerCase())}:nth-child(${index})`)
      node = parent
    }
    if (!parts.length) return undefined
    const candidate = anchored
      ? parts.join(' > ')
      : node === ownerDocument.documentElement
        ? `html > ${parts.join(' > ')}`
        : undefined
    if (!candidate || candidate.length > 7800) return undefined
    try {
      return ownerDocument.querySelectorAll(candidate).length === 1 ? candidate : undefined
    } catch {
      return undefined
    }
  }

  const topRect = (element: Element): BrowserRect => {
    const box = rect(element.getBoundingClientRect())
    let ownerWindow = element.ownerDocument.defaultView
    while (ownerWindow && ownerWindow !== window) {
      const frame: Element | null = ownerWindow.frameElement
      if (!frame) break
      const frameBox = frame.getBoundingClientRect()
      box.x += frameBox.x
      box.y += frameBox.y
      ownerWindow = frame.ownerDocument.defaultView
    }
    return box
  }

  const framesFor = (element: Element) => {
    const frames: string[] = []
    let ownerWindow = element.ownerDocument.defaultView
    while (ownerWindow && ownerWindow !== window) {
      const frame: Element | null = ownerWindow.frameElement
      const selector = frame && selectorFor(frame)
      if (!frame || !selector) return []
      frames.unshift(selector)
      ownerWindow = frame.ownerDocument.defaultView
    }
    return frames
  }

  const elementTagLabel = (element: Element, box: BrowserRect) => {
    const tag = element.tagName.toLowerCase()
    const id = element.id && element.id.length <= 24 ? `#${element.id}` : ''
    return `${tag}${id} · ${Math.round(box.width)}×${Math.round(box.height)}`
  }

  /* eslint-disable unicorn/prefer-dom-node-text-content -- 批注只采集可见文本，排除隐藏节点。 */
  const describe = (element: Element | undefined, box: BrowserRect, kind: 'element' | 'region') => {
    const sensitive = element?.closest('input,textarea,[contenteditable="true"]')
    const style = element ? getComputedStyle(element) : undefined
    return {
      documentId,
      kind,
      rect: box,
      selector: element ? selectorFor(element) : undefined,
      frameSelectors: element ? framesFor(element) : undefined,
      frameUrl: element?.ownerDocument.URL,
      tag: element?.tagName.toLowerCase(),
      role: element?.getAttribute('role') ?? undefined,
      name: sensitive ? undefined : element?.getAttribute('aria-label')?.slice(0, 1000),
      text: sensitive
        ? ''
        : ((element && 'innerText' in element ? String(element.innerText) : element?.textContent)?.slice(0, 8000) ??
          ''),
      styles: style
        ? Object.fromEntries(
            [
              'display',
              'position',
              'font-size',
              'font-family',
              'font-weight',
              'color',
              'background-color',
              'opacity',
              'padding',
              'margin',
              'gap',
              'border-radius',
              'border-color',
              'border-width',
            ].map((key) => [key, style.getPropertyValue(key)]),
          )
        : undefined,
      viewport: { width: innerWidth, height: innerHeight, scale: devicePixelRatio, scrollX, scrollY },
    }
  }
  /* eslint-enable unicorn/prefer-dom-node-text-content */

  const resolveAnnotationTarget = (item: PickerAnnotation) => {
    let element: Element | undefined
    let fallback = false
    let box: BrowserRect = {
      ...item.rect,
      x: item.rect.x + item.viewport.scrollX - scrollX,
      y: item.rect.y + item.viewport.scrollY - scrollY,
    }
    if (item.selector) {
      try {
        let ownerDocument: Document | null = document
        for (const frameSelector of item.frameSelectors ?? []) {
          const frame: Element | null = ownerDocument?.querySelector(frameSelector) ?? null
          ownerDocument = frame?.tagName === 'IFRAME' ? (frame as HTMLIFrameElement).contentDocument : null
        }
        const matches = ownerDocument?.querySelectorAll(item.selector)
        if (matches && matches.length === 1) {
          element = matches[0]
          box = topRect(element)
        } else {
          fallback = true
        }
      } catch {
        fallback = true
      }
    }
    return { box, element, fallback }
  }

  const inViewport = (box: BrowserRect) => {
    const { x, y, right, bottom } = visualBounds()
    return box.x + box.width > x && box.x < right && box.y + box.height > y && box.y < bottom
  }

  const placeAnchor = (box: BrowserRect, placed: Array<{ x: number; y: number }>) => {
    const viewport = visualBounds()
    const minX = viewport.x + 6
    const minY = viewport.y + 6
    let x = clamp(box.x, minX, viewport.right - 32)
    let y = clamp(box.y >= viewport.y + 30 ? box.y - 26 : box.y + 4, minY, viewport.bottom - 30)
    for (let attempt = 0; attempt < 24; attempt++) {
      const collides = placed.some((point) => Math.hypot(point.x - x, point.y - y) < 20)
      if (!collides) break
      if (x + 26 <= viewport.right - 30) x += 26
      else {
        x = clamp(box.x, minX, viewport.right - 32)
        y = clamp(y + 26, minY, viewport.bottom - 30)
      }
    }
    placed.push({ x, y })
    return { x, y }
  }

  const update = () => {
    if (selected) {
      if (selected.isConnected) {
        const box = topRect(selected)
        draw(box, getComputedStyle(selected).borderRadius, true)
        hideTag()
        reportSelection(box)
      }
    } else if (selectedRegion) {
      const box = {
        ...selectedRegion.box,
        x: selectedRegion.box.x + selectedRegion.scrollX - scrollX,
        y: selectedRegion.box.y + selectedRegion.scrollY - scrollY,
      }
      draw(box, '4px', true)
      hideTag()
      reportSelection(box)
    }
    highlightedBox = undefined
    highlightedRadius = undefined
    hidePreview()
    markers.replaceChildren()
    if (!enabled || hidden || original) return

    const placed: Array<{ x: number; y: number }> = []
    annotations.forEach((item, index) => {
      const { box, fallback } = resolveAnnotationTarget(item)
      if (item.id === highlightedId) {
        highlightedBox = box
        highlightedRadius = item.styles?.['border-radius']
        draw(box, highlightedRadius, false)
        reportSelection(box)
      }
      if (!inViewport(box)) return
      const number = item.markerNumber ?? index + 1
      const anchor = placeAnchor(box, placed)
      const isHighlighted = item.id === highlightedId
      const marker = document.createElement('button')
      marker.type = 'button'
      marker.textContent = String(number)
      marker.setAttribute('aria-label', `编辑第 ${number} 条批注`)
      marker.style.cssText = [
        'position:fixed',
        `left:${anchor.x}px`,
        `top:${anchor.y}px`,
        `background:${palette.accent}`,
        `color:${palette.accentText}`,
        'font:600 12px/1 -apple-system,BlinkMacSystemFont,"SF Pro Text",sans-serif',
        'font-variant-numeric:tabular-nums',
        `border:${fallback ? `1.5px dashed ${palette.background}` : `1.5px solid ${palette.background}`}`,
        'border-radius:12px 12px 12px 3px',
        'min-width:24px',
        'height:24px',
        'padding:0 6px',
        'display:inline-flex',
        'align-items:center',
        'justify-content:center',
        'cursor:pointer',
        `box-shadow:${isHighlighted ? `0 0 0 2px ${palette.accent}, 0 3px 10px rgba(0,0,0,0.34)` : '0 2px 6px rgba(0,0,0,0.28)'}`,
        `transform:${isHighlighted ? 'scale(1.08)' : 'none'}`,
        `pointer-events:${enabled ? 'auto' : 'none'}`,
      ].join(';')
      marker.addEventListener('click', (event) => {
        event.stopPropagation()
        ipcRenderer.send('browser:marker-click', item.id)
      })
      marker.addEventListener('pointerenter', () => {
        if (!editing) draw(box, item.styles?.['border-radius'], false)
        const targetName = item.kind === 'element' && item.tag ? `<${item.tag}>` : '区域选区'
        const summary = item.comment.trim() || `${targetName}（仅标记）`
        const suffix = fallback ? ' · 位置可能已变动' : ''
        showPreview(anchor.x, anchor.y, `${number} · ${summary}${suffix}`)
      })
      marker.addEventListener('pointerleave', () => {
        hidePreview()
        if (!editing) draw(highlightedBox, highlightedRadius, false)
      })
      markers.append(marker)
    })

    const draftBox = selected?.isConnected
      ? topRect(selected)
      : selectedRegion
        ? {
            ...selectedRegion.box,
            x: selectedRegion.box.x + selectedRegion.scrollX - scrollX,
            y: selectedRegion.box.y + selectedRegion.scrollY - scrollY,
          }
        : undefined
    if (draftBox && inViewport(draftBox)) {
      const anchor = placeAnchor(draftBox, placed)
      const marker = document.createElement('div')
      marker.textContent = String(nextNumber)
      marker.style.cssText = [
        'position:fixed',
        `left:${anchor.x}px`,
        `top:${anchor.y}px`,
        `background:color-mix(in srgb, ${palette.accent} 24%, ${palette.surface})`,
        `color:${palette.accent}`,
        'font:600 12px/1 -apple-system,BlinkMacSystemFont,"SF Pro Text",sans-serif',
        'font-variant-numeric:tabular-nums',
        `border:1.5px dashed ${palette.accent}`,
        'border-radius:12px 12px 12px 3px',
        'min-width:24px',
        'height:24px',
        'padding:0 6px',
        'display:inline-flex',
        'align-items:center',
        'justify-content:center',
        'box-shadow:0 2px 8px rgba(0,0,0,0.24)',
        'pointer-events:none',
      ].join(';')
      markers.append(marker)
    }
  }

  const scrollToAnnotation = (id: string) => {
    const item = annotations.find((entry) => entry.id === id)
    if (!item) return
    const { element } = resolveAnnotationTarget(item)
    if (element && 'scrollIntoView' in element) {
      element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' })
    } else {
      window.scrollTo({
        left: Math.max(0, item.rect.x + item.viewport.scrollX - innerWidth / 2 + item.rect.width / 2),
        top: Math.max(0, item.rect.y + item.viewport.scrollY - innerHeight / 2 + item.rect.height / 2),
        behavior: 'smooth',
      })
    }
    requestAnimationFrame(() => {
      update()
      window.setTimeout(update, 260)
    })
  }

  const releaseSpace = () => {
    if (!spaceHeld) return
    spaceHeld = false
    ipcRenderer.send('browser:original-toggle', false)
  }

  selection.addEventListener('pointermove', (event) => {
    if (!enabled || original) return
    if (dragging) {
      const box = {
        x: Math.min(dragging.x, event.clientX),
        y: Math.min(dragging.y, event.clientY),
        width: Math.abs(event.clientX - dragging.x),
        height: Math.abs(event.clientY - dragging.y),
      }
      draw(box, '4px', true)
      showTag(box, `${Math.round(box.width)} × ${Math.round(box.height)}`, 'bottom-right')
    } else if (!editing && !region) {
      const element = elementAt(event.clientX, event.clientY)
      if (element) {
        const box = topRect(element)
        draw(box, getComputedStyle(element).borderRadius, false)
        showTag(box, elementTagLabel(element, box), 'top')
      } else {
        draw()
      }
    }
  })

  selection.addEventListener('pointerleave', () => {
    if (!editing && !dragging) draw()
  })

  selection.addEventListener('pointerdown', (event) => {
    if (!event.isTrusted || !enabled || original || event.button !== 0) return
    event.preventDefault()
    if (region) {
      dragging = { x: event.clientX, y: event.clientY }
      selection.setPointerCapture(event.pointerId)
    } else {
      const element = elementAt(event.clientX, event.clientY)
      if (
        editing &&
        (!element || element === selected || element === document.body || element === document.documentElement)
      ) {
        ipcRenderer.send('browser:selection-dismiss')
        return
      }
      if (!element) return
      const box = topRect(element)
      const kind = ['IFRAME', 'CANVAS', 'EMBED', 'OBJECT'].includes(element.tagName) ? 'region' : 'element'
      selected = element
      selectedRegion = undefined
      highlightedId = undefined
      editing = true
      ipcRenderer.send('browser:selected', describe(element, box, kind), visualBounds())
      update()
    }
  })

  selection.addEventListener('pointerup', (event) => {
    if (!event.isTrusted || !dragging) return
    const box = {
      x: Math.min(dragging.x, event.clientX),
      y: Math.min(dragging.y, event.clientY),
      width: Math.abs(event.clientX - dragging.x),
      height: Math.abs(event.clientY - dragging.y),
    }
    dragging = undefined
    if (box.width >= 8 && box.height >= 8) {
      selected = undefined
      selectedRegion = { box, scrollX, scrollY }
      highlightedId = undefined
      editing = true
      ipcRenderer.send('browser:selected', describe(undefined, box, 'region'), visualBounds())
      update()
    } else {
      draw()
      if (editing) ipcRenderer.send('browser:selection-dismiss')
    }
  })

  selection.addEventListener(
    'wheel',
    (event) => {
      if (enabled && !original && !(process.platform === 'darwin' && event.ctrlKey)) {
        event.preventDefault()
        window.scrollBy({ left: event.deltaX, top: event.deltaY, behavior: 'instant' })
      }
    },
    { passive: false },
  )

  window.addEventListener('scroll', update, { passive: true, capture: true })
  window.addEventListener('resize', update)
  window.visualViewport?.addEventListener('scroll', update)
  window.visualViewport?.addEventListener('resize', update)
  window.addEventListener('blur', releaseSpace)
  window.addEventListener('keydown', (event) => {
    if (!enabled) return
    if (event.key === 'Escape') {
      event.preventDefault()
      if (editing) ipcRenderer.send('browser:selection-cancel')
      else ipcRenderer.send('browser:picker-exit')
      return
    }
    if ((event.code === 'Space' || event.key === ' ') && !editing && !dragging && !event.repeat) {
      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return
      event.preventDefault()
      spaceHeld = true
      ipcRenderer.send('browser:original-toggle', true)
    }
  })
  window.addEventListener('keyup', (event) => {
    if (event.code === 'Space' || event.key === ' ') releaseSpace()
  })

  ipcRenderer.on('browser:picker', (_event, state: PickerState) => {
    if (state.colors) {
      palette = {
        accent: state.colors.accent || defaultPalette.accent,
        accentText: state.colors.accentText || defaultPalette.accentText,
        background: state.colors.background || defaultPalette.background,
        surface: state.colors.surface || defaultPalette.surface,
        text: state.colors.text || defaultPalette.text,
        muted: state.colors.muted || defaultPalette.muted,
        border: state.colors.border || defaultPalette.border,
      }
      applyPalette()
    }
    if (state.documentId !== undefined) documentId = state.documentId
    if (state.enabled !== undefined) enabled = state.enabled
    if (state.region !== undefined) region = state.region
    if (state.nextNumber !== undefined) nextNumber = state.nextNumber
    if (state.annotations) annotations = state.annotations
    if (state.highlightId !== undefined) {
      highlightedId = state.highlightId ?? undefined
      if (highlightedId) {
        selected = undefined
        selectedRegion = undefined
      }
    }
    if (state.editing !== undefined) editing = state.editing
    if (state.hidden !== undefined) hidden = state.hidden
    if (state.original !== undefined) {
      original = state.original
      if (!original) spaceHeld = false
    }
    if (state.reset) {
      selected = undefined
      selectedRegion = undefined
      highlightedId = undefined
      editing = false
      draw()
    }
    selection.style.pointerEvents = enabled && !original ? 'auto' : 'none'
    selection.style.cursor = region ? 'crosshair' : 'default'
    if (!enabled || original) draw()
    update()
    if (state.scrollToId) scrollToAnnotation(state.scrollToId)
  })
})
