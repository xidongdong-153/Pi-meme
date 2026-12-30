import type { PiProjectGroup } from '@pi-meme/contracts/sessions'

export function ProjectDetails({ project }: { project: Pick<PiProjectGroup, 'cwd' | 'sessionCount'> }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 text-chrome-base [&>dt]:text-chrome-sm [&>dt]:text-muted-foreground [&>dd]:min-w-0">
      <dt>项目路径</dt>
      <dd className="select-text [overflow-wrap:anywhere]">{project.cwd}</dd>
      <dt>会话数</dt>
      <dd className="tabular-nums">{project.sessionCount}</dd>
    </dl>
  )
}
