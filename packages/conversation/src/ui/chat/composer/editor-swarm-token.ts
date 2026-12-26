import { builtinCommandIcons } from '@pi-meme/ui/assets/builtin'
import { findSwarmCommandTokens, type SwarmCommandMatch } from '@pi-meme/contracts/swarm'
import { createEditorInlineToken, createEditorTokenImageIcon } from './editor-token-style'

export function swarmCommandTokens(text: string): SwarmCommandMatch[] {
  return findSwarmCommandTokens(text, { requireTrailingWhitespace: true })
}

export function createSwarmEditorToken(rawText: string): HTMLSpanElement {
  const token = createEditorInlineToken({
    ariaLabel: 'Swarm 模式',
    icon: createEditorTokenImageIcon(builtinCommandIcons.swarm),
    label: 'swarm',
    tone: 'command',
  })
  token.dataset.swarmToken = rawText
  return token
}
