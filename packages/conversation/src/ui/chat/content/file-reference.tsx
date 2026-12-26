import type { ReactNode } from 'react'
import { builtinCommandIcons } from '@pi-meme/ui/assets/builtin'
import { findSwarmCommandTokens } from '@pi-meme/contracts/swarm'
import { FileIcon } from '@pi-meme/ui/components/file-icon'
import { composerReferences } from '../composer/completion-query'
import {
  editorResourceIcon,
  inlineTokenCommandClassName,
  inlineTokenIconClassName,
  inlineTokenLabelClassName,
  inlineTokenResourceClassName,
} from '../composer/editor-token-style'

export const fileReferenceClassName = inlineTokenResourceClassName
export const fileReferenceIconClassName = inlineTokenIconClassName

export function fileReferenceDetails(path: string) {
  const directory = path.endsWith('/')
  const iconPath = path.replace(/\/$/, '')
  return {
    directory,
    iconPath,
    label: `${directory ? '已选择文件夹' : '已选择文件'}：${path}`,
  }
}

export function FileReferences({ text }: { text: string }) {
  const parts: ReactNode[] = []
  const items = [
    ...composerReferences(text).map((reference) => ({
      kind: 'reference' as const,
      start: reference.start,
      end: reference.end,
      reference,
    })),
    ...findSwarmCommandTokens(text).map((token) => ({ kind: 'swarm' as const, start: token.start, end: token.end })),
  ].sort((left, right) => left.start - right.start)

  let offset = 0
  for (const item of items) {
    if (item.start < offset) continue
    if (item.kind === 'swarm') {
      parts.push(
        text.slice(offset, item.start),
        <span key={`swarm-${item.start}`} aria-label="Swarm 模式" className={inlineTokenCommandClassName}>
          <img src={builtinCommandIcons.swarm} alt="" draggable={false} className={inlineTokenIconClassName} />
          <span className={inlineTokenLabelClassName}>swarm</span>
        </span>,
      )
      offset = item.end
      continue
    }
    const { reference } = item
    if (reference.mcp) {
      const icon = editorResourceIcon('mcp', reference.mcp)
      parts.push(
        text.slice(offset, reference.start),
        <span key={reference.start} aria-label={icon.ariaLabel} className={inlineTokenResourceClassName}>
          <svg
            aria-hidden="true"
            className={inlineTokenIconClassName}
            viewBox={icon.viewBox}
            fill="none"
            stroke="currentColor"
            strokeWidth={icon.strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={icon.path} />
          </svg>
          <span className={inlineTokenLabelClassName}>{reference.mcp}</span>
        </span>,
      )
      offset = reference.end
      continue
    }
    const file = fileReferenceDetails(reference.path)
    parts.push(
      text.slice(offset, reference.start),
      <span key={reference.start} aria-label={file.label} className={fileReferenceClassName}>
        <FileIcon path={file.iconPath} directory={file.directory} className={fileReferenceIconClassName} />
        <span className={inlineTokenLabelClassName}>{reference.path}</span>
      </span>,
    )
    offset = reference.end
  }
  parts.push(text.slice(offset))
  return parts
}
