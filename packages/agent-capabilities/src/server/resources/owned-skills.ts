import { lstat, mkdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import type { WalkedSkill } from './skill-walker'

export const relativePath = (root: string, value: string) => path.relative(root, value).split(path.sep).join('/')

export function isInside(root: string, file: string) {
  const relative = path.relative(root, file)
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

export async function optionalStat(file: string) {
  try {
    return await lstat(file)
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw cause
  }
}

/** 只允许写入本机 skills 实体目录的直接后代；绑定到物理父目录，绝不沿分类目录链接写回。 */
export async function ownedSkillPath(dataRoot: string, skillsRoot: string, target: string, createRoot = false) {
  if (!isInside(skillsRoot, target) || path.relative(skillsRoot, target) === '')
    throw new Error('操作目标不属于我的技能')
  const canonicalRoot = await realpath(dataRoot)
  const root = path.join(canonicalRoot, path.relative(dataRoot, skillsRoot))
  if (createRoot)
    await mkdir(root, { mode: 0o700 }).catch((cause: NodeJS.ErrnoException) => {
      if (cause.code !== 'EEXIST') throw cause
    })
  const parts = path.relative(skillsRoot, target).split(path.sep)
  let directory = root
  for (const part of parts) {
    const info = await lstat(directory)
    if (!info.isDirectory()) throw new Error('不能经由链接写入或卸载技能，请前往链接源操作')
    directory = path.join(directory, part)
  }
  if (path.relative(await realpath(path.dirname(directory)), path.dirname(directory)) !== '')
    throw new Error('技能所在目录已变化')
  return { target: directory, root }
}

export type LocalSkillAccess = { editable: boolean; removal?: { path: string; link: boolean } }
export async function localSkillAccess(
  dataRoot: string,
  skillsRoot: string,
  skill: WalkedSkill,
): Promise<LocalSkillAccess> {
  if (!isInside(skillsRoot, skill.source) || path.relative(skillsRoot, skill.source) === '') return { editable: false }
  if (!skill.symlink?.isSymlink)
    return skill.physicalKey
      ? { editable: !skill.loadError, removal: { path: skill.source, link: false } }
      : { editable: false }
  for (const logical of new Set([skill.source, skill.filePath])) {
    try {
      const { target } = await ownedSkillPath(dataRoot, skillsRoot, logical)
      if ((await optionalStat(target))?.isSymbolicLink())
        return { editable: false, removal: { path: logical, link: true } }
    } catch {
      /* 祖先为链接时不可在外部目标内解绑条目。 */
    }
  }
  return { editable: false }
}
