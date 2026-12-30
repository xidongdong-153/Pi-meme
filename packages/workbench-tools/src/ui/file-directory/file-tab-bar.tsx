import { useCallback, useEffect, useMemo, useRef, useState, type WheelEvent } from 'react'
import {
  ChevronDown,
  Copy,
  ExternalLink,
  FolderInput,
  FolderSearch,
  PanelLeft,
  SquareSplitHorizontal,
  X,
} from 'lucide-react'
import { Button } from '@pi-meme/ui/components/ui/button'
import { FileIcon } from '@pi-meme/ui/components/file-icon'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@pi-meme/ui/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pi-meme/ui/components/ui/dropdown-menu'
import { useReorderableTabs } from '@pi-meme/ui/lib/use-reorderable-tabs'
import { cn } from '@pi-meme/ui/lib/utils'
import type { FilePathFormat } from './file-path-menu'
import { tabDirty, type FileTabState } from './file-store'

function baseName(path: string): string {
  const index = path.lastIndexOf('/')
  return index >= 0 ? path.slice(index + 1) : path
}

function parentDir(path: string): string {
  const index = path.lastIndexOf('/')
  return index >= 0 ? path.slice(0, index) : ''
}

/**
 * For tabs sharing the same basename, compute the shortest distinguishing parent suffix.
 */
function computeDisambiguators(tabs: FileTabState[]): Map<string, string> {
  const groups = new Map<string, string[]>()
  for (const tab of tabs) {
    const name = baseName(tab.path)
    const list = groups.get(name)
    if (list) list.push(tab.path)
    else groups.set(name, [tab.path])
  }

  const labels = new Map<string, string>()
  for (const paths of groups.values()) {
    if (paths.length < 2) continue
    const segmentsList = paths.map((p) => parentDir(p).split('/').filter(Boolean))
    for (let i = 0; i < paths.length; i += 1) {
      const own = segmentsList[i]
      if (!own.length) {
        labels.set(paths[i], '.')
        continue
      }
      let depth = 1
      let candidate = own.slice(-depth).join('/')
      while (depth < own.length) {
        const collision = segmentsList.some((other, j) => j !== i && other.slice(-depth).join('/') === candidate)
        if (!collision) break
        depth += 1
        candidate = own.slice(-depth).join('/')
      }
      labels.set(paths[i], candidate)
    }
  }
  return labels
}

export type FileTabBarProps = {
  tabs: FileTabState[]
  activePath: string
  hasAbsolutePath: boolean
  mobile?: boolean
  showTreeToggle?: boolean
  treeToggleLabel?: string
  onToggleTree?: () => void
  /** 当前已拆分为左右两组。 */
  splitActive?: boolean
  /** 当前组在左右分组中的位置（用于文案「移至左侧/右侧」）。 */
  groupSide?: 'left' | 'right'
  canSplitRight?: boolean
  onSplitRight?: () => void
  onMoveTabToOtherGroup?: (path: string) => void
  onCopyTabToOtherGroup?: (path: string) => void
  onRequestCloseGroup?: () => void
  onActivate: (path: string) => void
  onRequestClose: (paths: string[]) => void
  onRevealInTree: (path: string) => void
  onCopyPath: (path: string, format: FilePathFormat) => void
  onReorder?: (sourcePath: string, targetIndex: number) => void
  onOpenExternalFile?: (path: string) => void
}

export function FileTabBar({
  tabs,
  activePath,
  hasAbsolutePath,
  mobile = false,
  showTreeToggle = false,
  treeToggleLabel,
  onToggleTree,
  splitActive = false,
  groupSide = 'left',
  canSplitRight = false,
  onSplitRight,
  onMoveTabToOtherGroup,
  onCopyTabToOtherGroup,
  onRequestCloseGroup,
  onActivate,
  onRequestClose,
  onRevealInTree,
  onCopyPath,
  onReorder,
  onOpenExternalFile,
}: FileTabBarProps) {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const tabRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const [overflow, setOverflow] = useState({ left: false, right: false })
  const [menuOpen, setMenuOpen] = useState(false)

  const disambiguators = useMemo(() => computeDisambiguators(tabs), [tabs])
  const tabPaths = useMemo(() => tabs.map((tab) => tab.path), [tabs])
  const tabsByPath = useMemo(() => {
    const map = new Map<string, FileTabState>()
    for (const tab of tabs) map.set(tab.path, tab)
    return map
  }, [tabs])

  const getItemLabel = useCallback(
    (path: string) => {
      const name = baseName(path)
      const disambiguator = disambiguators.get(path)
      return disambiguator ? `${name} (${disambiguator})` : name
    },
    [disambiguators],
  )

  const handleReorder = useCallback(
    (sourcePath: string, targetIndex: number) => {
      onReorder?.(sourcePath, targetIndex)
    },
    [onReorder],
  )

  const reorder = useReorderableTabs({
    items: tabPaths,
    pinnedCount: 0,
    scrollContainerRef: scrollerRef,
    disabled: !onReorder,
    getItemLabel,
    onReorder: handleReorder,
  })

  const renderedTabs = useMemo(() => {
    const list: FileTabState[] = []
    for (const path of reorder.orderedItems) {
      const tab = tabsByPath.get(path)
      if (tab) list.push(tab)
    }
    return list
  }, [reorder.orderedItems, tabsByPath])

  const updateOverflow = useCallback(() => {
    const el = scrollerRef.current
    if (!el) return
    const left = el.scrollLeft > 1
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setOverflow((prev) => (prev.left === left && prev.right === right ? prev : { left, right }))
  }, [])

  useEffect(() => {
    if (!activePath || reorder.isDragging) return
    const node = tabRefs.current.get(activePath)
    if (!node) return
    node.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const raf = requestAnimationFrame(updateOverflow)
    return () => cancelAnimationFrame(raf)
  }, [activePath, tabs.length, reorder.isDragging, updateOverflow])

  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    updateOverflow()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(updateOverflow)
    observer.observe(el)
    return () => observer.disconnect()
  }, [tabs.length, updateOverflow])

  useEffect(() => {
    const raf = requestAnimationFrame(updateOverflow)
    return () => cancelAnimationFrame(raf)
  }, [tabPaths, updateOverflow])

  const handleWheel = (event: WheelEvent<HTMLDivElement>) => {
    const el = scrollerRef.current
    if (!el) return
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      if (el.scrollWidth > el.clientWidth) {
        el.scrollLeft += event.deltaY
      }
    }
  }

  const cleanTabPaths = tabs.filter((tab) => !tabDirty(tab)).map((tab) => tab.path)
  const allTabPaths = tabs.map((tab) => tab.path)
  const otherSideLabel = groupSide === 'left' ? '右侧' : '左侧'
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
  const splitShortcut = isMac ? '⌘\\' : 'Ctrl+\\'
  const showSplitButton = Boolean(!splitActive && !mobile && onSplitRight && canSplitRight)

  return (
    <div
      className={cn(
        'file-tab-bar flex shrink-0 items-center gap-1 bg-background px-2',
        mobile ? 'min-h-11 py-1' : 'h-9',
      )}
      data-editor-group-bar={groupSide}
    >
      {showTreeToggle && onToggleTree && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={treeToggleLabel ?? '展开文件目录'}
          title={treeToggleLabel ?? '展开文件目录'}
          onClick={onToggleTree}
          className={cn('shrink-0 text-muted-foreground hover:text-foreground', mobile ? 'size-9' : 'size-7')}
        >
          <PanelLeft className="size-3.5" />
        </Button>
      )}
      <div
        ref={scrollerRef}
        role="tablist"
        aria-label="已打开文件标签"
        data-fade-left={overflow.left ? 'true' : undefined}
        data-fade-right={overflow.right ? 'true' : undefined}
        onWheel={handleWheel}
        onScroll={updateOverflow}
        className="file-tab-scroller relative flex h-full min-w-0 flex-1 items-center gap-1 overflow-x-auto"
      >
        {renderedTabs.map((tab, index) => {
          const active = tab.path === activePath
          const dirty = tabDirty(tab)
          const name = baseName(tab.path)
          const disambiguator = disambiguators.get(tab.path)
          const otherPaths = renderedTabs.filter((item) => item.path !== tab.path).map((item) => item.path)
          const rightPaths = renderedTabs.slice(index + 1).map((item) => item.path)
          const itemProps = reorder.getItemProps(tab.path)

          return (
            <ContextMenu key={tab.path}>
              <ContextMenuTrigger asChild>
                <div
                  {...itemProps}
                  ref={(el) => {
                    if (el) tabRefs.current.set(tab.path, el)
                    else tabRefs.current.delete(tab.path)
                    reorder.setItemRef(tab.path, el)
                  }}
                  role="tab"
                  aria-roledescription="可排序标签"
                  aria-selected={active}
                  title={tab.path}
                  tabIndex={active ? 0 : -1}
                  onClick={() => onActivate(tab.path)}
                  onMouseDown={(event) => {
                    if (event.button === 1) event.preventDefault()
                  }}
                  onAuxClick={(event) => {
                    if (event.button === 1) {
                      event.preventDefault()
                      onRequestClose([tab.path])
                    }
                  }}
                  onKeyDown={(event) => {
                    // 跨组移动标签：Mac ⌘⇧←/→（左组仅→，右组仅←），Windows/Linux Ctrl+Alt+Shift+←/→（避让 useReorderableTabs 的 Ctrl+Shift+←/→）
                    if (splitActive && onMoveTabToOtherGroup) {
                      const expectedKey = groupSide === 'left' ? 'ArrowRight' : 'ArrowLeft'
                      const isMoveCombo = isMac
                        ? event.metaKey && !event.ctrlKey && !event.altKey && event.shiftKey
                        : event.ctrlKey && !event.metaKey && event.altKey && event.shiftKey
                      if (isMoveCombo && event.key === expectedKey) {
                        event.preventDefault()
                        event.stopPropagation()
                        const targetPath = activePath || tab.path
                        onMoveTabToOtherGroup(targetPath)
                        return
                      }
                    }
                    itemProps.onKeyDown(event)
                    if (event.defaultPrevented) return
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      onActivate(tab.path)
                    } else if (event.key === 'ArrowRight') {
                      event.preventDefault()
                      const next = renderedTabs[(index + 1) % renderedTabs.length]
                      if (next) {
                        onActivate(next.path)
                        tabRefs.current.get(next.path)?.focus()
                      }
                    } else if (event.key === 'ArrowLeft') {
                      event.preventDefault()
                      const prev = renderedTabs[(index - 1 + renderedTabs.length) % renderedTabs.length]
                      if (prev) {
                        onActivate(prev.path)
                        tabRefs.current.get(prev.path)?.focus()
                      }
                    }
                  }}
                  className={cn(
                    'file-tab group relative flex shrink-0 cursor-pointer select-none items-center gap-1 rounded-md px-2 text-chrome-sm transition-colors duration-120 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring',
                    mobile ? 'min-h-9 py-1' : 'h-7',
                    active
                      ? 'bg-secondary/80 text-foreground'
                      : 'text-muted-foreground hover:bg-secondary/45 hover:text-foreground',
                  )}
                >
                  <FileIcon path={name} className="size-3.5 shrink-0" />
                  <span
                    className={cn('max-w-[11rem] truncate', tab.deletedOnDisk && 'line-through text-muted-foreground')}
                  >
                    {name}
                  </span>
                  {disambiguator && (
                    <span className="max-w-[7rem] truncate text-chrome-xs text-muted-foreground/80">
                      {disambiguator}
                    </span>
                  )}
                  <button
                    type="button"
                    data-tab-no-drag="true"
                    aria-label={`关闭 ${name}`}
                    onClick={(event) => {
                      event.stopPropagation()
                      onRequestClose([tab.path])
                    }}
                    className={cn(
                      'file-tab-close relative ml-1 inline-flex shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                      mobile ? 'size-9 -mr-1' : 'size-5',
                    )}
                  >
                    {dirty && (
                      <span
                        aria-label="未保存"
                        className="size-2 rounded-full bg-primary transition-opacity group-hover:opacity-0 group-focus-within:opacity-0"
                      />
                    )}
                    <X
                      className={cn(
                        'size-3 transition-opacity',
                        dirty && 'absolute opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
                        !mobile &&
                          !dirty &&
                          !active &&
                          'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
                      )}
                    />
                  </button>
                </div>
              </ContextMenuTrigger>
              <ContextMenuContent className="min-w-52">
                <ContextMenuItem onSelect={() => onRequestClose([tab.path])}>关闭</ContextMenuItem>
                <ContextMenuItem disabled={!otherPaths.length} onSelect={() => onRequestClose(otherPaths)}>
                  关闭其他
                </ContextMenuItem>
                <ContextMenuItem disabled={!rightPaths.length} onSelect={() => onRequestClose(rightPaths)}>
                  关闭右侧标签页
                </ContextMenuItem>
                <ContextMenuItem disabled={!cleanTabPaths.length} onSelect={() => onRequestClose(cleanTabPaths)}>
                  关闭已保存
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => onRequestClose(allTabPaths)}>全部关闭</ContextMenuItem>
                {!mobile &&
                  ((!splitActive && onSplitRight && canSplitRight) ||
                    (splitActive && onMoveTabToOtherGroup) ||
                    onCopyTabToOtherGroup ||
                    (splitActive && groupSide === 'right' && onRequestCloseGroup)) && (
                    <>
                      <ContextMenuSeparator />
                      {!splitActive && onSplitRight && canSplitRight && (
                        <ContextMenuItem onSelect={() => onSplitRight()}>
                          <SquareSplitHorizontal className="size-[13px]" />
                          <span className="flex-1">向右拆分</span>
                          <span className="ml-3 text-chrome-xs tabular-nums text-muted-foreground">
                            {splitShortcut}
                          </span>
                        </ContextMenuItem>
                      )}
                      {splitActive && onMoveTabToOtherGroup && (
                        <ContextMenuItem onSelect={() => onMoveTabToOtherGroup(tab.path)}>
                          <SquareSplitHorizontal className="size-[13px]" />
                          移至{otherSideLabel}组
                        </ContextMenuItem>
                      )}
                      {onCopyTabToOtherGroup && (
                        <ContextMenuItem onSelect={() => onCopyTabToOtherGroup(tab.path)}>
                          <FolderInput className="size-[13px]" />在{otherSideLabel}组打开副本
                        </ContextMenuItem>
                      )}
                      {splitActive && groupSide === 'right' && onRequestCloseGroup && (
                        <ContextMenuItem onSelect={() => onRequestCloseGroup()}>关闭本组</ContextMenuItem>
                      )}
                    </>
                  )}
                <ContextMenuSeparator />
                <ContextMenuItem disabled={tab.deletedOnDisk} onSelect={() => onRevealInTree(tab.path)}>
                  <FolderSearch className="size-[13px]" />
                  在目录中定位
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => onCopyPath(tab.path, 'relative')}>
                  <Copy className="size-[13px]" />
                  复制相对路径
                </ContextMenuItem>
                <ContextMenuItem disabled={!hasAbsolutePath} onSelect={() => onCopyPath(tab.path, 'absolute')}>
                  <Copy className="size-[13px]" />
                  复制绝对路径
                </ContextMenuItem>
                {onOpenExternalFile && !tab.deletedOnDisk && (
                  <>
                    <ContextMenuSeparator />
                    <ContextMenuItem onSelect={() => onOpenExternalFile(tab.path)}>
                      <ExternalLink className="size-[13px]" />
                      在外部应用打开
                    </ContextMenuItem>
                  </>
                )}
              </ContextMenuContent>
            </ContextMenu>
          )
        })}
        {reorder.dropIndicator.visible && (
          <span aria-hidden="true" className="ui-tab-drop-indicator" style={{ left: reorder.dropIndicator.left }} />
        )}
      </div>
      <div role="status" aria-live="polite" className="sr-only">
        {reorder.announcement}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {showSplitButton && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="向右拆分编辑器"
            title={`向右拆分编辑器（${splitShortcut}）`}
            onClick={() => onSplitRight?.()}
            className={cn('text-muted-foreground hover:text-foreground', mobile ? 'size-9' : 'size-7')}
          >
            <SquareSplitHorizontal className="size-[13px]" />
          </Button>
        )}
        {tabs.length > 0 && (
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`已打开文件（${tabs.length}）`}
                className={cn(
                  'gap-1 px-2 text-chrome-sm text-muted-foreground hover:text-foreground',
                  mobile ? 'min-h-9 min-w-9' : 'h-7',
                )}
              >
                <span className="tabular-nums">{tabs.length}</span>
                <ChevronDown className="size-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="bottom" className="max-h-80 w-72 overflow-y-auto">
              <div className="flex items-center justify-between gap-2 px-2 py-1 text-chrome-xs font-medium text-muted-foreground">
                <span className="truncate tabular-nums">已打开文件（{tabs.length}）</span>
                <div className="flex shrink-0 items-center gap-2">
                  {cleanTabPaths.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false)
                        onRequestClose(cleanTabPaths)
                      }}
                      className="text-primary hover:underline"
                    >
                      关闭已保存
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false)
                      onRequestClose(allTabPaths)
                    }}
                    className="text-muted-foreground hover:text-foreground hover:underline"
                  >
                    全部关闭
                  </button>
                </div>
              </div>
              <DropdownMenuSeparator />
              {tabs.map((tab) => {
                const name = baseName(tab.path)
                const dir = parentDir(tab.path)
                const dirty = tabDirty(tab)
                const active = tab.path === activePath
                return (
                  <DropdownMenuItem
                    key={tab.path}
                    onSelect={() => onActivate(tab.path)}
                    className={cn('flex items-center gap-2 pr-1', active && 'bg-secondary/70 font-medium')}
                  >
                    <FileIcon path={name} className="size-3.5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div
                        className={cn(
                          'truncate text-chrome-sm',
                          tab.deletedOnDisk && 'line-through text-muted-foreground',
                        )}
                      >
                        {name}
                      </div>
                      {dir && <div className="truncate text-chrome-xs text-muted-foreground">{dir}</div>}
                    </div>
                    {dirty && <span aria-label="未保存" className="size-1.5 shrink-0 rounded-full bg-primary" />}
                    <button
                      type="button"
                      aria-label={`关闭 ${name}`}
                      onClick={(event) => {
                        event.stopPropagation()
                        onRequestClose([tab.path])
                      }}
                      className="inline-flex size-6 shrink-0 items-center justify-center rounded hover:bg-secondary text-muted-foreground hover:text-foreground"
                    >
                      <X className="size-3" />
                    </button>
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  )
}
