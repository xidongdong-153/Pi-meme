import { Link2 } from 'lucide-react'
import type { ResourceItem, ResourceOrigin } from '@pi-meme/contracts/resources'
import { badgeVariants } from './ui/badge'
import { cn } from '../lib/utils'

export const skillOriginLabels = {
  builtin: '内置',
  'project-pi': '项目 (.pi)',
  'project-agents': '项目 (.agents)',
  'meme-user': '我的',
  'pi-agent': 'Pi 原生',
  'user-agents': '通用 (.agents)',
  'app-plugin': '插件',
} satisfies Record<ResourceOrigin, string>

export function SkillOriginBadge({ origin, symlink }: Pick<ResourceItem, 'origin' | 'symlink'>) {
  return (
    <span
      className={cn(
        badgeVariants({ variant: 'outline' }),
        'shrink-0 gap-1 px-1.5 py-0 text-[0.625rem] font-medium text-muted-foreground',
      )}
      title={symlink?.isSymlink ? (symlink.targetPath ?? '软链接') : undefined}
    >
      {symlink?.isSymlink && (
        <>
          <Link2 aria-hidden="true" className="size-3" />
          <span className="sr-only">软链接 · </span>
        </>
      )}
      {skillOriginLabels[origin]}
    </span>
  )
}
