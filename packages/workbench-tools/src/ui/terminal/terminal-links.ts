import { WebLinksAddon } from '@xterm/addon-web-links'
import type { Terminal } from '@xterm/xterm'

export function attachTerminalLinks(terminal: Terminal) {
  const mac = /Mac|Darwin|iPhone|iPad|iPod/i.test(navigator.userAgent)
  const activate = (event: MouseEvent, uri: string) => {
    if (event.button !== 0 || !(mac ? event.metaKey : event.ctrlKey) || terminal.hasSelection()) return
    if (!/^https?:\/\//i.test(uri)) return
    window.open(uri, '_blank', 'noopener,noreferrer')
  }

  terminal.options.linkHandler = { activate }
  terminal.loadAddon(new WebLinksAddon(activate))
}
