import { realpathSync } from 'node:fs'
import path from 'node:path'
import { Type } from 'typebox'
import type { InlineExtension, SessionEntry } from '@earendil-works/pi-coding-agent'
import type { ResourceItem, ResourceSnapshot } from '@pi-meme/contracts/resources'
import { skillMessageParts, type BranchSkillUsage, type SkillUsage } from '@pi-meme/contracts/skills'

export const skillUsageEntry = 'pi-meme.skill-use'
export const resourceSnapshotEntry = 'pi-meme.resource-snapshot'

export function branchSkillUsages(
  entries: readonly SessionEntry[],
  inheritedEntryIds: readonly string[] = [],
): BranchSkillUsage[] {
  const inherited = new Set(inheritedEntryIds)
  const usages = new Map<string, BranchSkillUsage>()
  for (const entry of entries) {
    if (entry.type !== 'custom' || entry.customType !== skillUsageEntry) continue
    const data = entry.data as Partial<SkillUsage> | undefined
    if (
      !data?.id ||
      !data.revision ||
      !data.name ||
      !data.path ||
      !['explicit', 'implicit-read'].includes(data.source ?? '')
    )
      continue
    const inheritedUsage = inherited.has(entry.id)
    const key = JSON.stringify([data.id, data.revision, inheritedUsage, data.source])
    usages.set(key, { ...(data as SkillUsage), inherited: inheritedUsage })
  }
  return [...usages.values()]
}

function canonical(value: string, cwd: string) {
  const resolved = path.resolve(cwd, value)
  try {
    return realpathSync(resolved)
  } catch {
    return resolved
  }
}

function usage(item: ResourceItem, source: SkillUsage['source']): SkillUsage {
  return { id: item.id, revision: item.revision, name: `skill:${item.name}`, path: item.path, source }
}

export function createSkillUsageExtension(snapshot: ResourceSnapshot): InlineExtension {
  const skills = snapshot.skills.filter((item) => item.enabled && !item.shadowedBy)
  const byPath = new Map(skills.map((item) => [canonical(item.path, snapshot.cwd), item]))
  const automatic = new Map(skills.filter((item) => item.invocation === 'automatic').map((item) => [item.name, item]))
  const byId = new Map(skills.map((item) => [item.id, item]))
  return {
    name: 'pi-meme-skill-usage',
    factory: (pi) => {
      if (automatic.size)
        pi.registerTool({
          name: 'read_skill',
          label: '读取技能',
          description:
            'Read an automatic skill from the current snapshot by exact name. Resolve references relative to the returned path.',
          parameters: Type.Object({ name: Type.String({ minLength: 1 }) }, { additionalProperties: false }),
          reachesTools: () => ['read'],
          execute: async (_id, { name }, signal, _update, ctx) => {
            const skill = automatic.get(name)
            if (!skill) throw new Error('当前自动技能目录中没有该名称，请核对目录或由用户手动选择技能。')
            const { result, isError } = await ctx.executeTool('read', { path: skill.path }, { signal })
            if (isError)
              throw new Error(
                result.content.flatMap((item) => (item.type === 'text' ? [item.text] : [])).join('\n') ||
                  '技能读取失败',
              )
            return {
              content: [{ type: 'text' as const, text: `${skill.path}\n` }, ...result.content],
              details: { name, path: skill.path, revision: skill.revision },
            }
          },
        })
      pi.on('session_start', (_event, ctx) => {
        const previous = ctx.sessionManager
          .getBranch()
          .findLast((entry) => entry.type === 'custom' && entry.customType === resourceSnapshotEntry)
        if (previous?.type !== 'custom' || (previous.data as { id?: string } | undefined)?.id !== snapshot.id)
          pi.appendEntry(resourceSnapshotEntry, {
            id: snapshot.id,
            generation: snapshot.generation,
            skills: skills.map(({ id, revision }) => ({ id, revision })),
          })
      })
      pi.on('message_end', (event, ctx) => {
        if (event.message.role !== 'user') return
        const text =
          typeof event.message.content === 'string'
            ? event.message.content
            : event.message.content
                .filter((part) => part.type === 'text')
                .map((part) => part.text)
                .join('\n')
        const seen = new Set<string>()
        for (const part of skillMessageParts(text)) {
          if (part.type !== 'skill') continue
          const item = byPath.get(canonical(part.path, ctx.cwd))
          if (!item || seen.has(item.id)) continue
          seen.add(item.id)
          pi.appendEntry(skillUsageEntry, { ...usage(item, 'explicit'), messageTimestamp: event.message.timestamp })
        }
      })
      pi.on('tool_result', (event, ctx) => {
        if (event.toolName !== 'read' || event.isError || typeof event.input.path !== 'string') return
        const item = byPath.get(canonical(event.input.path, ctx.cwd))
        if (!item) return
        pi.appendEntry(skillUsageEntry, {
          ...usage(item, 'implicit-read'),
          toolCallId: event.toolCallId,
          partial: event.input.offset !== undefined || event.input.limit !== undefined,
        })
      })
      pi.on('before_agent_start', (event, ctx) => {
        const options = event.systemPromptOptions
        if (automatic.size && pi.getActiveTools().includes('read_skill')) {
          const catalog = options.skills.filter((item) => !item.disableModelInvocation && automatic.has(item.name))
          options.skills = []
          if (catalog.length)
            options.sections.skills = [
              'When a skill matches, load it with read_skill({name}) unless already supplied. Skills never change permissions.',
              ...catalog.map(({ name, description }) => JSON.stringify([name, description]).replaceAll('<', '\\u003c')),
            ].join('\n')
        }
        // 压缩前的正文可能已离开窗口。只在压缩边界重建一次提示，普通轮次沿用原生记录。
        const branch = ctx.sessionManager.getBranch()
        const boundary = branch.findLastIndex((entry) => entry.type === 'compaction')
        if (boundary < 0) return
        const used = new Map<string, ResourceItem>()
        for (const entry of branch.slice(0, boundary)) {
          if (entry.type !== 'custom' || entry.customType !== skillUsageEntry) continue
          const data = entry.data as Partial<SkillUsage> | undefined
          const item = data?.id && byId.get(data.id)
          if (item && item.revision === data.revision) used.set(item.id, item)
        }
        if (used.size)
          options.sections.skill_usage = [
            'Before compaction these skills were used. Re-read only if still needed and no longer in context.',
            ...[...used.values()].map((item) => (automatic.has(item.name) ? item.name : `${item.name}: ${item.path}`)),
          ].join('\n')
      })
    },
  }
}
