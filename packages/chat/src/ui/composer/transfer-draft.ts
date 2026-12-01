import type { PiSlashCommand } from '@pi-meme/contracts/pi'
import { skillMarker } from '@pi-meme/contracts/skills'
import type { ComposerSnapshot } from '../use-chat-session'
import { selectedMcpReferences, restoreMcpMentions } from './mcp-draft'

export function transferDraft(composer: ComposerSnapshot, commands: PiSlashCommand[], minimalMode?: boolean) {
  const available = new Map(
    commands
      .filter((command) => command.source === 'skill')
      .map((command) => [`${command.resourceId}:${command.resourceRevision}`, command]),
  )
  const selectedSkills: PiSlashCommand[] = []
  let index = 0
  let removedSkills = false
  const draft = composer.draft.replaceAll(skillMarker, () => {
    const skill = composer.selectedSkills[index++]
    if (!skill) return ''
    const next =
      skill.resourceId && skill.resourceRevision
        ? available.get(`${skill.resourceId}:${skill.resourceRevision}`)
        : undefined
    if (next) {
      selectedSkills.push(next)
      return skillMarker
    }
    removedSkills = true
    return `$${skill.name.replace(/^skill:/, '')}`
  })
  return {
    composer: {
      ...composer,
      draft,
      selectedSkills,
      mcpMentions: restoreMcpMentions(draft, selectedMcpReferences(composer.draft, composer.mcpMentions)),
      ...(minimalMode && { goalDraft: undefined, pluginMentions: [], pluginAnchors: {} }),
    },
    removedSkills,
  }
}
