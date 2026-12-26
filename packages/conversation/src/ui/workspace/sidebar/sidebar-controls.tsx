import { useId, useRef, type ReactNode } from 'react'
import { ArrowDownUp, ChevronRight, Folder, List, PanelLeft, SlidersHorizontal } from 'lucide-react'
import type { SidebarPreferences, SidebarPreferencesPatch } from '@pi-meme/contracts/settings'
import * as Dropdown from '@pi-meme/ui/components/ui/dropdown-menu'
import { useReorderableList, type ReorderableListItemProps } from '@pi-meme/ui/lib/use-reorderable-list'
import { cn } from '@pi-meme/ui/lib/utils'
import { reorderSidebarItems } from './sidebar-model'

export function SidebarSection({
  id,
  title,
  collapsed,
  onToggle,
  actions,
  persistentActions,
  alwaysShowChevron = false,
  children,
}: {
  id: 'pinned' | 'projects' | 'recents'
  title: string
  collapsed: boolean
  onToggle: () => void
  actions?: ReactNode
  persistentActions?: ReactNode
  alwaysShowChevron?: boolean
  children: ReactNode
}) {
  const contentId = useId()
  return (
    <section data-sidebar-section={id} className="min-w-0">
      <div className="group/section-header flex min-h-6 items-center gap-1 pl-2 pr-1 pb-1">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-controls={contentId}
          className="flex min-w-0 flex-1 items-center gap-1 text-left text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded cursor-pointer"
        >
          <span className="truncate">{title}</span>
          <span
            className={cn(
              'inline-flex size-3 shrink-0 items-center justify-center transition-[opacity,rotate] duration-150 ease-out motion-reduce:transition-none',
              collapsed
                ? 'opacity-80 group-hover/section-header:opacity-100'
                : alwaysShowChevron
                  ? 'rotate-90 opacity-70 group-hover/section-header:opacity-100'
                  : 'rotate-90 opacity-0 group-hover/section-header:opacity-100 group-has-[:focus-visible]/section-header:opacity-100',
            )}
          >
            <ChevronRight aria-hidden="true" className="block size-3" />
          </span>
        </button>
        {(actions || persistentActions) && (
          <div className="flex shrink-0 items-center gap-1">
            {actions && (
              <div
                data-sidebar-section-actions
                className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity duration-150 ease-out motion-reduce:transition-none group-hover/section-header:opacity-100 group-has-[:focus-visible]/section-header:opacity-100 group-has-[[data-state=open]]/section-header:opacity-100"
              >
                {actions}
              </div>
            )}
            {persistentActions && (
              <div data-sidebar-section-persistent-actions className="flex shrink-0 items-center gap-1">
                {persistentActions}
              </div>
            )}
          </div>
        )}
      </div>
      <div
        id={contentId}
        inert={collapsed}
        aria-hidden={collapsed || undefined}
        data-sidebar-collapse={collapsed ? 'closed' : 'open'}
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none',
          collapsed ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100',
        )}
      >
        <div className="min-h-0 overflow-hidden">{children}</div>
      </div>
    </section>
  )
}
export function SidebarPreferencesMenu({
  preferences,
  onChange,
  disabled = false,
}: {
  preferences: SidebarPreferences
  onChange: (patch: SidebarPreferencesPatch) => void
  disabled?: boolean
}) {
  return (
    <Dropdown.DropdownMenu>
      <Dropdown.DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="侧边栏显示选项"
          disabled={disabled}
          className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground data-[state=open]:bg-secondary data-[state=open]:text-foreground transition-colors duration-150 ease-out motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-40"
        >
          <SlidersHorizontal className="size-3.5" />
        </button>
      </Dropdown.DropdownMenuTrigger>
      <Dropdown.DropdownMenuContent
        align="end"
        sideOffset={6}
        collisionPadding={4}
        className="w-56 min-w-56 rounded-2xl p-1"
      >
        <Dropdown.DropdownMenuSub>
          <Dropdown.DropdownMenuSubTrigger className="min-h-7 gap-2 rounded-xl py-1 text-sm data-[state=open]:bg-secondary">
            <PanelLeft />
            整理侧边栏
          </Dropdown.DropdownMenuSubTrigger>
          <Dropdown.DropdownMenuSubContent sideOffset={12} alignOffset={-4} className="w-45 min-w-45 rounded-2xl p-1">
            <Dropdown.DropdownMenuRadioGroup
              value={preferences.groupMode}
              onValueChange={(value) => {
                if (value === 'projects' || value === 'merged') onChange({ groupMode: value })
              }}
            >
              <Dropdown.DropdownMenuRadioItem value="projects" className="min-h-7 gap-2 rounded-xl py-1 text-sm">
                <Folder />
                分项目显示
              </Dropdown.DropdownMenuRadioItem>
              <Dropdown.DropdownMenuRadioItem value="merged" className="min-h-7 gap-2 rounded-xl py-1 text-sm">
                <List />
                合并显示
              </Dropdown.DropdownMenuRadioItem>
            </Dropdown.DropdownMenuRadioGroup>
          </Dropdown.DropdownMenuSubContent>
        </Dropdown.DropdownMenuSub>
        <Dropdown.DropdownMenuSub>
          <Dropdown.DropdownMenuSubTrigger className="min-h-7 gap-2 rounded-xl py-1 text-sm data-[state=open]:bg-secondary">
            <ArrowDownUp />
            聊天排序方式
          </Dropdown.DropdownMenuSubTrigger>
          <Dropdown.DropdownMenuSubContent sideOffset={12} alignOffset={-4} className="w-45 min-w-45 rounded-2xl p-1">
            <Dropdown.DropdownMenuRadioGroup
              value={preferences.sortMode}
              onValueChange={(value) => {
                if (value === 'recent' || value === 'manual') onChange({ sortMode: value })
              }}
            >
              <Dropdown.DropdownMenuRadioItem value="recent" className="min-h-7 rounded-xl py-1 text-sm">
                最近更新
              </Dropdown.DropdownMenuRadioItem>
              <Dropdown.DropdownMenuRadioItem value="manual" className="min-h-7 rounded-xl py-1 text-sm">
                手动排序
              </Dropdown.DropdownMenuRadioItem>
            </Dropdown.DropdownMenuRadioGroup>
            <p className="px-2 py-1 text-xs text-muted-foreground">可排序项支持拖动或方向键上下移动。</p>
          </Dropdown.DropdownMenuSubContent>
        </Dropdown.DropdownMenuSub>
      </Dropdown.DropdownMenuContent>
    </Dropdown.DropdownMenu>
  )
}
export type SidebarDragProps = Pick<
  ReorderableListItemProps,
  'onPointerDown' | 'onClickCapture' | 'onKeyDown' | 'data-list-sortable'
>

export function SidebarSortableList<T>({
  entries,
  getKey,
  allKeys,
  enabled,
  getLabel,
  onReorder,
  className,
  renderItem,
  footer,
}: {
  entries: readonly T[]
  getKey: (entry: T) => string
  allKeys: string[]
  enabled: boolean
  getLabel?: (entry: T) => string
  onReorder: (nextAllKeys: string[]) => void
  className?: string
  renderItem: (entry: T, dragProps: SidebarDragProps) => ReactNode
  footer?: ReactNode
}) {
  const listContainerRef = useRef<HTMLDivElement>(null)
  const itemElementsRef = useRef<Map<string, HTMLElement>>(new Map())
  const visibleKeys = entries.map(getKey)
  const entryByKey = new Map(entries.map((entry, index) => [visibleKeys[index]!, entry]))

  const reorder = useReorderableList<string>({
    items: visibleKeys,
    listContainerRef,
    disabled: !enabled,
    getItemLabel: getLabel
      ? (key) => {
          const entry = entryByKey.get(key)
          return entry ? getLabel(entry) : ''
        }
      : undefined,
    onReorder: (sourceKey, targetVisibleIndex) => {
      const targetKey = visibleKeys[targetVisibleIndex]
      if (targetKey === undefined || targetKey === sourceKey) return
      const next = reorderSidebarItems(allKeys, sourceKey, targetKey)
      if (next !== allKeys) onReorder(next)
    },
  })

  return (
    <div ref={listContainerRef} className={cn('relative flex flex-col gap-1', className)}>
      {reorder.orderedItems.map((entryKey) => {
        const entry = entryByKey.get(entryKey)
        if (!entry) return null
        const itemProps = reorder.getItemProps(entryKey)
        const dragProps: SidebarDragProps = {
          onPointerDown: itemProps.onPointerDown,
          onClickCapture: itemProps.onClickCapture,
          onKeyDown: (event) => {
            const trigger = event.target instanceof HTMLElement ? event.target : null
            itemProps.onKeyDown(event)
            if (event.defaultPrevented && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
              window.requestAnimationFrame(() => {
                const wrapper = itemElementsRef.current.get(entryKey)
                wrapper?.scrollIntoView?.({ block: 'nearest' })
                if (trigger && wrapper?.contains(trigger) && document.activeElement !== trigger) {
                  trigger.focus({ preventScroll: true })
                }
              })
            }
          },
          'data-list-sortable': itemProps['data-list-sortable'],
        }
        return (
          <div
            key={entryKey}
            ref={(el) => {
              reorder.setItemRef(entryKey, el)
              if (el) itemElementsRef.current.set(entryKey, el)
              else itemElementsRef.current.delete(entryKey)
            }}
            data-sidebar-item-key={entryKey}
            data-list-dragging={itemProps['data-list-dragging']}
            data-list-detent={itemProps['data-list-detent']}
            data-list-settled={itemProps['data-list-settled']}
            onClickCapture={itemProps.onClickCapture}
            className="relative min-w-0 rounded-lg"
          >
            {renderItem(entry, dragProps)}
          </div>
        )
      })}
      {reorder.dropIndicator.visible && (
        <div aria-hidden="true" className="ui-list-drop-indicator" style={{ top: reorder.dropIndicator.top }} />
      )}
      <span role="status" aria-live="polite" className="sr-only">
        {reorder.announcement}
      </span>
      {footer}
    </div>
  )
}
