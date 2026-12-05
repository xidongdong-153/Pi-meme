export function removeCodeMirrorTitles(root: HTMLElement): () => void {
  const removeTitle = (element: Element) => {
    const title = element.getAttribute('title')
    if (title === null) return
    if (title.trim() && !element.hasAttribute('aria-label') && !element.hasAttribute('aria-labelledby')) {
      element.setAttribute('aria-label', title)
    }
    if (element.matches('.cm-foldGutter span')) {
      // CodeMirror uses this glyph for a folded line, regardless of the label's language.
      element.classList.toggle('is-folded', element.textContent === '›')
    }
    element.removeAttribute('title')
  }
  const removeTitles = (element: Element) => {
    removeTitle(element)
    for (const child of element.querySelectorAll('[title]')) removeTitle(child)
  }
  removeTitles(root)
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'attributes' && mutation.target instanceof Element && root.contains(mutation.target)) {
        removeTitle(mutation.target)
      }
      for (const node of mutation.addedNodes) {
        if (node instanceof Element && root.contains(node)) removeTitles(node)
      }
    }
  })
  observer.observe(root, { attributes: true, attributeFilter: ['title'], childList: true, subtree: true })
  return () => observer.disconnect()
}
