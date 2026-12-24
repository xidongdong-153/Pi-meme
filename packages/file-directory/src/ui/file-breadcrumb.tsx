import { Fragment } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Copy,
  ExternalLink,
  FolderInput,
  ListTree,
  MessagesSquare,
  MoreHorizontal,
  PanelLeft,
  Quote,
  RefreshCw,
  Save,
  Search,
  SquareSplitHorizontal,
} from 'lucide-react'
import { Button } from '@pi-meme/ui/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pi-meme/ui/components/ui/dropdown-menu'
import { cn } from '@pi-meme/ui/lib/utils'
import type { TocHeading } from './markdown-utils'
import { isMacPlatform } from './file-find-bar'
import { FileOutlinePopover } from './file-outline'
import type { FilePathFormat } from './file-path-menu'
import { isMarkdownPath, tabDirty, type FileTabMode, type FileTabState } from './file-store'

export type FileBreadcrumbProps = {
  tab?: FileTabState
  canWrite: boolean
  hasAbsolutePath: boolean
  treeHidden: boolean
  narrowTree: boolean
  mobile?: boolean
  wideOutline: boolean
  outlineOpen: boolean
  headings: TocHeading[]
  activeHeadingId: string
  canGoBack: boolean
  canGoForward: boolean
  onGoBack: () => void
  onGoForward: () => void
  onToggleTree: () => void
  onToggleMode: (mode: FileTabMode) => void
  onToggleOutlineSidebar: () => void
  onNavigateHeading: (id: string) => void
  findOpen?: boolean
  onOpenFind?: () => void
  onReload: () => void
  onSave: () => void
  onCopyPath: (path: string, format: FilePathFormat) => void
  onQuoteDocument?: () => void
  onAskSideChatDocument?: () => void
  onOpenExternalFile?: (path: string) => void
  /** 是否允许 Markdown 文档内部并排（双编辑器组时传 false，避免出现四列）。 */
  allowDocSplit?: boolean
  groupSide?: 'left' | 'right'
  splitActive?: boolean
  canSplitRight?: boolean
  onSplitRight?: () => void
  onMoveToOtherGroup?: (path: string) => void
  onCopyToOtherGroup?: (path: string) => void
  onMergeIntoLeft?: () => void
  onCloseGroup?: () => void
}

export function FileBreadcrumb({
  tab,
  canWrite,
  hasAbsolutePath,
  treeHidden,
  narrowTree,
  mobile = false,
  wideOutline,
  outlineOpen,
  headings,
  activeHeadingId,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
  onToggleTree,
  onToggleMode,
  onToggleOutlineSidebar,
  onNavigateHeading,
  findOpen = false,
  onOpenFind,
  onReload,
  onSave,
  onCopyPath,
  onQuoteDocument,
  onAskSideChatDocument,
  onOpenExternalFile,
  allowDocSplit = true,
  groupSide = 'left',
  splitActive = false,
  canSplitRight = false,
  onSplitRight,
  onMoveToOtherGroup,
  onCopyToOtherGroup,
  onMergeIntoLeft,
  onCloseGroup,
}: FileBreadcrumbProps) {
  const path = tab?.path ?? ''
  const segments = path ? path.split('/').filter(Boolean) : []
  const markdown = isMarkdownPath(path)
  const dirty = tabDirty(tab)
  const isText = tab?.preview?.kind === 'text'
  const mode: FileTabMode = tab?.mode ?? 'preview'
  const allowSplit = Boolean(markdown && isText && canWrite && !narrowTree && !mobile && allowDocSplit)
  const effectiveMode: FileTabMode = mode === 'split' && !allowSplit ? 'edit' : mode
  const isPreviewMode = effectiveMode === 'preview'
  const showOutlineControl = Boolean(tab && isText && markdown && isPreviewMode && headings.length > 0)
  const iconBtnClass = mobile ? 'size-9' : 'size-6'
  const textBtnClass = mobile ? 'h-9 px-2.5 text-xs' : 'h-6 px-2 text-[11px]'

  return (
    <div
      className={cn(
        'flex shrink-0 items-center gap-1 border-b border-border/60 bg-background/80 px-2',
        mobile ? 'min-h-11 py-1' : 'min-h-7 py-0.5',
      )}
    >
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={narrowTree ? '打开文件目录' : treeHidden ? '展开文件目录' : '收起文件目录'}
        onClick={onToggleTree}
        className={cn(iconBtnClass, 'shrink-0 text-muted-foreground hover:text-foreground')}
      >
        <PanelLeft className="size-3.5" />
      </Button>

      {!mobile && (
        <div className="flex shrink-0 items-center">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="后退（Alt+←）"
            disabled={!canGoBack}
            onClick={onGoBack}
            className="size-6 text-muted-foreground hover:text-foreground disabled:opacity-35"
          >
            <ArrowLeft className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="前进（Alt+→）"
            disabled={!canGoForward}
            onClick={onGoForward}
            className="size-6 text-muted-foreground hover:text-foreground disabled:opacity-35"
          >
            <ArrowRight className="size-3.5" />
          </Button>
        </div>
      )}

      <nav
        aria-label="文件路径"
        className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden text-[11px] text-muted-foreground"
      >
        {segments.length ? (
          <ol className="flex min-w-0 items-center gap-0.5 overflow-hidden" title={path}>
            {segments.map((segment, index) => {
              const isLast = index === segments.length - 1
              return (
                <Fragment key={`${index}-${segment}`}>
                  {index > 0 && <ChevronRight className="size-3 shrink-0 opacity-55" />}
                  <li className={cn('truncate', isLast ? 'font-medium text-foreground' : 'min-w-[2ch] max-w-[10rem]')}>
                    {segment}
                  </li>
                </Fragment>
              )
            })}
          </ol>
        ) : (
          <span className="truncate">项目文件</span>
        )}
      </nav>

      <div className="flex shrink-0 items-center gap-0.5">
        {tab && isText && markdown && allowSplit ? (
          <div role="group" aria-label="视图模式" className="flex items-center rounded-md bg-secondary/50 p-0.5">
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={effectiveMode === 'preview'}
              onClick={() => onToggleMode('preview')}
              className={cn(
                'h-5 px-1.5 text-[11px]',
                effectiveMode === 'preview'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              预览
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={effectiveMode === 'split'}
              onClick={() => onToggleMode('split')}
              className={cn(
                'h-5 gap-1 px-1.5 text-[11px]',
                effectiveMode === 'split'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              并排
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={effectiveMode === 'edit'}
              onClick={() => onToggleMode('edit')}
              className={cn(
                'h-5 px-1.5 text-[11px]',
                effectiveMode === 'edit'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              编辑
            </Button>
          </div>
        ) : (
          tab &&
          isText &&
          (markdown || canWrite) && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onToggleMode(isPreviewMode ? 'edit' : 'preview')}
              className={cn(textBtnClass, 'text-muted-foreground hover:text-foreground')}
            >
              {isPreviewMode ? (canWrite ? '编辑' : '源码') : '预览'}
            </Button>
          )
        )}

        {showOutlineControl &&
          (wideOutline ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={outlineOpen ? '收起大纲' : '展开大纲'}
              aria-pressed={outlineOpen}
              onClick={onToggleOutlineSidebar}
              className={cn(
                iconBtnClass,
                outlineOpen ? 'bg-secondary/80 text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <ListTree className="size-3.5" />
            </Button>
          ) : (
            <FileOutlinePopover
              headings={headings}
              activeId={activeHeadingId}
              onNavigate={onNavigateHeading}
              trigger={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="文档大纲"
                  className={cn(iconBtnClass, 'text-muted-foreground hover:text-foreground')}
                >
                  <ListTree className="size-3.5" />
                </Button>
              }
            />
          ))}

        {isText && onOpenFind && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="在文件中查找"
            aria-pressed={findOpen}
            title={isMacPlatform() ? '在文件中查找 (⌘F)' : '在文件中查找 (Ctrl+F)'}
            onClick={onOpenFind}
            className={cn(
              iconBtnClass,
              findOpen ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Search className="size-3.5" />
          </Button>
        )}

        {tab && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="重新读取文件"
            disabled={tab.loading || tab.saving}
            onClick={onReload}
            className={cn(iconBtnClass, 'text-muted-foreground hover:text-foreground')}
          >
            <RefreshCw className={cn('size-3.5', tab.loading && 'animate-spin')} />
          </Button>
        )}

        {tab && canWrite && (!isPreviewMode || dirty) && (
          <Button
            size="sm"
            variant="ghost"
            disabled={!dirty || tab.saving}
            onClick={onSave}
            className={cn(textBtnClass, dirty && 'text-primary hover:text-primary')}
          >
            <Save className="size-3.5" />
            {tab.saving ? '保存中' : '保存'}
          </Button>
        )}

        {tab && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="更多文档操作"
                className={cn(iconBtnClass, 'text-muted-foreground hover:text-foreground')}
              >
                <MoreHorizontal className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              side="bottom"
              className="max-w-[min(20rem,var(--radix-dropdown-menu-content-available-width))]"
            >
              <p className="px-2.5 py-1.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">{path}</p>
              {!mobile &&
              ((splitActive && groupSide === 'right' && onMergeIntoLeft) ||
                (!splitActive && canSplitRight && onSplitRight) ||
                (splitActive && onMoveToOtherGroup) ||
                onCopyToOtherGroup) ? (
                <>
                  <DropdownMenuSeparator />
                  {splitActive && groupSide === 'right' && onMergeIntoLeft && (
                    <DropdownMenuItem onSelect={onMergeIntoLeft}>
                      <SquareSplitHorizontal className="size-4" />
                      合并到左侧
                    </DropdownMenuItem>
                  )}
                  {!splitActive && canSplitRight && onSplitRight && (
                    <DropdownMenuItem onSelect={onSplitRight}>
                      <SquareSplitHorizontal className="size-4" />
                      向右拆分
                    </DropdownMenuItem>
                  )}
                  {splitActive && onMoveToOtherGroup && (
                    <DropdownMenuItem onSelect={() => onMoveToOtherGroup(path)}>
                      <SquareSplitHorizontal className="size-4" />
                      移至{groupSide === 'left' ? '右侧' : '左侧'}组
                    </DropdownMenuItem>
                  )}
                  {onCopyToOtherGroup && (
                    <DropdownMenuItem onSelect={() => onCopyToOtherGroup(path)}>
                      <FolderInput className="size-4" />在{groupSide === 'left' ? '右侧' : '左侧'}组打开副本
                    </DropdownMenuItem>
                  )}
                </>
              ) : null}
              {(onQuoteDocument || onAskSideChatDocument) && (
                <>
                  <DropdownMenuSeparator />
                  {onQuoteDocument && (
                    <DropdownMenuItem onSelect={onQuoteDocument}>
                      <Quote className="size-3.5" />
                      在聊天中引用此文档
                    </DropdownMenuItem>
                  )}
                  {onAskSideChatDocument && (
                    <DropdownMenuItem onSelect={onAskSideChatDocument}>
                      <MessagesSquare className="size-3.5" />
                      在侧边聊天中导读
                    </DropdownMenuItem>
                  )}
                </>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={!hasAbsolutePath} onSelect={() => onCopyPath(path, 'absolute')}>
                <Copy className="size-3.5" />
                复制绝对路径
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onCopyPath(path, 'relative')}>
                <Copy className="size-3.5" />
                复制相对路径
              </DropdownMenuItem>
              {!mobile && splitActive && groupSide === 'right' && onCloseGroup && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={onCloseGroup}>关闭本组</DropdownMenuItem>
                </>
              )}
              {onOpenExternalFile && !tab.deletedOnDisk && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => onOpenExternalFile(path)}>
                    <ExternalLink className="size-3.5" />
                    在外部应用打开
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  )
}
