import { builtinCommandIcons } from '@pi-meme/assets/builtin'

export const swarmBadgeIconClassName = 'inline-block size-4 shrink-0 object-contain'

export function swarmCommandToken(text: string): { text: string; start: number; end: number } | null {
  const match = text.match(/^(\s*\/swarm(?:[ \t]|(?=\n)))/u)
  if (!match) return null
  return {
    text: match[1],
    start: 0,
    end: match[1].length,
  }
}

export function createSwarmEditorToken(rawText: string): HTMLSpanElement {
  const token = document.createElement('span')
  token.dataset.swarmToken = rawText
  token.setAttribute('contenteditable', 'false')
  token.setAttribute('aria-label', 'Swarm 模式')
  token.className =
    'inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-secondary/90 px-2 py-0.5 mr-1.5 text-[0.92em] font-medium leading-snug text-foreground align-[-0.1em] select-none'

  const icon = document.createElement('img')
  icon.src = builtinCommandIcons.swarm
  icon.alt = ''
  icon.draggable = false
  icon.className = swarmBadgeIconClassName

  token.append(icon, document.createTextNode('swarm'))
  return token
}
