import { useState, type ReactNode } from 'react'
import {
  Copy,
  ExternalLink,
  FilePlus,
  FolderInput,
  FolderPlus,
  Pencil,
  SquareSplitHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@pi-meme/ui/components/ui/context-menu'

export type FilePathFormat = 'absolute' | 'relative'
export type FileNodeKind = 'file' | 'directory'

export function absoluteFilePath(cwd: string, relativePath: string) {
  const separator = /^(?:[a-z]:[\\/]|\\\\)/i.test(cwd) ? '\\' : '/'
  const root = cwd.replaceAll('/', separator)
  return `${root}${root.endsWith(separator) ? '' : separator}${relativePath.replaceAll('/', separator)}`
}

export async function writePathToClipboard(path: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(path)
    return
  }

  // HTTP 下的浏览器可能只在原生 copy 事件中提供剪贴板。
  let copied = false
  const onCopy = (event: ClipboardEvent) => {
    if (!event.clipboardData) return
    event.clipboardData.setData('text/plain', path)
    event.preventDefault()
    copied = true
  }
  document.addEventListener('copy', onCopy)
  try {
    if (!document.execCommand('copy') || !copied) throw new Error('剪贴板不可用')
  } finally {
    document.removeEventListener('copy', onCopy)
  }
}

function parentDirectoryOf(relativePath: string): string {
  const index = relativePath.lastIndexOf('/')
  return index >= 0 ? relativePath.slice(0, index) : ''
}

export function FileListPathMenu({
  children,
  onCopy,
  hasAbsolutePath,
  canCreate = false,
  canRename = false,
  canDelete = false,
  openPathSet,
  onCloseTab,
  onNewFile,
  onNewFolder,
  onRename,
  onDelete,
  onOpenExternalFile,
  onOpenInRight,
  onOpenInOtherGroup,
}: {
  children: ReactNode
  onCopy: (path: string, format: FilePathFormat) => void
  hasAbsolutePath: boolean
  canCreate?: boolean
  canRename?: boolean
  canDelete?: boolean
  openPathSet?: Set<string>
  onCloseTab?: (path: string) => void
  onNewFile?: (parentDir: string) => void
  onNewFolder?: (parentDir: string) => void
  onRename?: (path: string, kind: FileNodeKind) => void
  onDelete?: (path: string, kind: FileNodeKind) => void
  onOpenExternalFile?: (path: string) => void
  onOpenInRight?: (path: string) => void
  onOpenInOtherGroup?: (path: string) => void
}) {
  const [target, setTarget] = useState<{ path: string; kind: FileNodeKind }>()

  function resolveTarget(node: EventTarget | null): { path: string; kind: FileNodeKind } | undefined {
    if (!(node instanceof Element)) return undefined
    const el = node.closest<HTMLElement>('[data-file-path]')
    const path = el?.dataset.filePath
    if (!path) return undefined
    const kind: FileNodeKind = el.dataset.fileKind === 'directory' ? 'directory' : 'file'
    return { path, kind }
  }

  const createParentDir = target ? (target.kind === 'directory' ? target.path : parentDirectoryOf(target.path)) : ''

  return (
    <ContextMenu>
      <ContextMenuTrigger
        asChild
        onContextMenu={(event) => {
          const resolved = resolveTarget(event.target)
          setTarget(resolved)
          if (!resolved && !canCreate) event.preventDefault()
        }}
        onPointerDown={(event) => {
          if (event.pointerType !== 'mouse') setTarget(resolveTarget(event.target))
        }}
      >
        <div className="min-h-0 flex-1 overflow-auto py-1">{children}</div>
      </ContextMenuTrigger>
      {(target || canCreate) && (
        <ContextMenuContent className="max-w-[min(20rem,var(--radix-context-menu-content-available-width))]">
          {target && (
            <p className="px-2 py-2 text-chrome-xs text-muted-foreground [overflow-wrap:anywhere]">{target.path}</p>
          )}
          {target && target.kind === 'file' && openPathSet?.has(target.path) && onCloseTab && (
            <>
              <ContextMenuItem onSelect={() => onCloseTab(target.path)}>
                <X className="size-[13px]" />
                关闭对应标签页
              </ContextMenuItem>
              <ContextMenuSeparator />
            </>
          )}
          {canCreate && (onNewFile || onNewFolder) && (
            <>
              {onNewFile && (
                <ContextMenuItem onSelect={() => onNewFile(createParentDir)}>
                  <FilePlus className="size-[13px]" />
                  新建文件
                </ContextMenuItem>
              )}
              {onNewFolder && (
                <ContextMenuItem onSelect={() => onNewFolder(createParentDir)}>
                  <FolderPlus className="size-[13px]" />
                  新建文件夹
                </ContextMenuItem>
              )}
              {target && <ContextMenuSeparator />}
            </>
          )}
          {target && canRename && onRename && (
            <ContextMenuItem onSelect={() => onRename(target.path, target.kind)}>
              <Pencil className="size-[13px]" />
              重命名
            </ContextMenuItem>
          )}
          {target && canDelete && onDelete && (
            <ContextMenuItem
              onSelect={() => onDelete(target.path, target.kind)}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="size-[13px]" />
              删除
            </ContextMenuItem>
          )}
          {target && (canRename || canDelete) && <ContextMenuSeparator />}
          {target && (
            <>
              <ContextMenuItem disabled={!hasAbsolutePath} onSelect={() => onCopy(target.path, 'absolute')}>
                <Copy className="size-[13px]" />
                复制绝对路径
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => onCopy(target.path, 'relative')}>
                <Copy className="size-[13px]" />
                复制相对路径
              </ContextMenuItem>
            </>
          )}
          {target && target.kind === 'file' && (onOpenInRight || onOpenInOtherGroup) && (
            <>
              <ContextMenuSeparator />
              {onOpenInRight && (
                <ContextMenuItem onSelect={() => onOpenInRight(target.path)}>
                  <SquareSplitHorizontal className="size-[13px]" />
                  在右侧打开
                </ContextMenuItem>
              )}
              {onOpenInOtherGroup && (
                <ContextMenuItem onSelect={() => onOpenInOtherGroup(target.path)}>
                  <FolderInput className="size-[13px]" />
                  在另一组打开
                </ContextMenuItem>
              )}
            </>
          )}
          {target && target.kind === 'file' && onOpenExternalFile && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem onSelect={() => onOpenExternalFile(target.path)}>
                <ExternalLink className="size-[13px]" />
                在外部应用打开
              </ContextMenuItem>
            </>
          )}
        </ContextMenuContent>
      )}
    </ContextMenu>
  )
}
