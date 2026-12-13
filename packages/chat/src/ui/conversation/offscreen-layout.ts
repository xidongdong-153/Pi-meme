let measurements: ResizeObserver | undefined

/** 首次按实际内容排版，之后由浏览器记住尺寸。长 Markdown 和折叠行不能共用一个估算高度。 */
export function deferOffscreenLayout(element: HTMLDivElement | null) {
  if (!element || typeof ResizeObserver === 'undefined' || !('contentVisibility' in element.style)) return
  measurements ??= new ResizeObserver((entries, observer) => {
    for (const { target, contentRect } of entries) {
      if (!(target instanceof HTMLElement) || !target.isConnected || !contentRect.height) continue
      observer.unobserve(target)
      target.style.containIntrinsicBlockSize = `auto ${contentRect.height}px`
      target.style.contentVisibility = 'auto'
    }
  })
  measurements.observe(element)
  return () => {
    measurements?.unobserve(element)
    element.style.contentVisibility = ''
    element.style.containIntrinsicBlockSize = ''
  }
}
