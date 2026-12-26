import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { cn } from '@pi-meme/ui/lib/utils'
import { clampSplitRatio, MAX_SPLIT_RATIO, MIN_SPLIT_RATIO, type GroupId } from './file-groups'

/** 可用宽度低于此阈值时折叠为单组展示（另一组状态完整保留）。 */
export const SPLIT_COLLAPSE_WIDTH = 380
/** 已折叠时恢复到双列所需的滞回阈值，避免宽度抖动反复切换。 */
export const SPLIT_RESTORE_WIDTH = 480
/** 单侧编辑器组的最小可读宽度。 */
export const GROUP_MIN_WIDTH = 200

export type PreviewGroupSplitProps = {
  splitActive: boolean
  ratio: number
  onRatioChange: (ratio: number) => void
  mobile: boolean
  activeGroupId: GroupId
  onActiveGroupFallback: (id: GroupId) => void
  renderLeft: () => ReactNode
  renderRight: () => ReactNode
  onCollapsedChange?: (collapsed: boolean) => void
}

/**
 * 左右编辑器组容器。左右子树固定 key 且层级恒定，在 split / collapsed 间切换只改 CSS display/flex，
 * 绝不卸载 FileGroupPane / EditorView，确保 undo、光标、DOM 与滚动位置原样保留。
 */
export function PreviewGroupSplit({
  splitActive,
  ratio,
  onRatioChange,
  mobile,
  activeGroupId,
  onActiveGroupFallback,
  renderLeft,
  renderRight,
  onCollapsedChange,
}: PreviewGroupSplitProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [liveRatio, setLiveRatio] = useState<number | null>(null)
  const [collapsed, setCollapsed] = useState(false)
  const collapsedRef = useRef(false)

  const applyCollapsed = useCallback(
    (next: boolean) => {
      if (collapsedRef.current === next) return
      collapsedRef.current = next
      setCollapsed(next)
      onCollapsedChange?.(next)
    },
    [onCollapsedChange],
  )

  // 在 ResizeObserver 同一回调内同步计算滞回状态，避免宽度已变而 collapsed 晚一帧更新。
  useEffect(() => {
    const el = containerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const update = (rawWidth: number) => {
      const w = Math.round(rawWidth)
      setWidth(w)
      if (!splitActive || mobile || w <= 0) {
        applyCollapsed(false)
      } else if (!collapsedRef.current && w < SPLIT_COLLAPSE_WIDTH) {
        applyCollapsed(true)
      } else if (collapsedRef.current && w >= SPLIT_RESTORE_WIDTH) {
        applyCollapsed(false)
      }
    }
    const observer = new ResizeObserver((entries) => {
      update(entries[0]?.contentRect.width ?? el.getBoundingClientRect().width)
    })
    observer.observe(el)
    update(el.getBoundingClientRect().width)
    return () => observer.disconnect()
  }, [splitActive, mobile, applyCollapsed])

  const isCollapsed = splitActive && !mobile && collapsed
  const effectiveRatio = liveRatio ?? clampSplitRatio(ratio)

  const dragRef = useRef<{ pointerId: number; startX: number; startRatio: number } | null>(null)
  const [dragging, setDragging] = useState(false)

  const clampByPixel = useCallback((nextRatio: number, totalWidth: number) => {
    if (totalWidth <= 0) return clampSplitRatio(nextRatio)
    const minR = Math.max(MIN_SPLIT_RATIO, Math.min(GROUP_MIN_WIDTH / totalWidth, 0.45))
    const maxR = Math.min(MAX_SPLIT_RATIO, Math.max(1 - GROUP_MIN_WIDTH / totalWidth, 0.55))
    return Math.min(maxR, Math.max(minR, clampSplitRatio(nextRatio)))
  }, [])

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || isCollapsed) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startRatio: effectiveRatio }
    setDragging(true)
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    const el = containerRef.current
    if (!drag || !el || drag.pointerId !== event.pointerId) return
    const totalWidth = el.getBoundingClientRect().width
    if (totalWidth <= 0) return
    setLiveRatio(clampByPixel(drag.startRatio + (event.clientX - drag.startX) / totalWidth, totalWidth))
  }

  const finishDrag = (event: React.PointerEvent<HTMLDivElement>, commit: boolean) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    if (commit) {
      const totalWidth = containerRef.current?.getBoundingClientRect().width ?? width
      onRatioChange(clampByPixel(drag.startRatio + (event.clientX - drag.startX) / Math.max(1, totalWidth), totalWidth))
    }
    setLiveRatio(null)
  }

  const handleSashKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const totalWidth = containerRef.current?.getBoundingClientRect().width ?? width
    const step = event.shiftKey ? 0.1 : 0.02
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      event.stopPropagation()
      const delta = event.key === 'ArrowLeft' ? -step : step
      onRatioChange(clampByPixel(effectiveRatio + delta, totalWidth))
    } else if (event.key === 'Home') {
      event.preventDefault()
      onRatioChange(0.5)
    }
  }

  // 折叠态切换按钮固定占据同一 DOM 节点，仅用 hidden + display 控制显隐（同样不引起兄弟节点重挂载）。
  const leftHiddenByCollapse = isCollapsed && activeGroupId !== 'left'
  const rightHiddenByCollapse = isCollapsed && activeGroupId !== 'right'

  const leftStyle: CSSProperties = isCollapsed
    ? { display: leftHiddenByCollapse ? 'none' : 'flex', flex: '1 1 0', minWidth: 0 }
    : { display: 'flex', flex: `0 0 ${(effectiveRatio * 100).toFixed(3)}%`, minWidth: 0 }
  const rightStyle: CSSProperties = isCollapsed
    ? { display: rightHiddenByCollapse ? 'none' : 'flex', flex: '1 1 0', minWidth: 0 }
    : { display: 'flex', flex: '1 1 0', minWidth: 0 }

  return (
    <div
      ref={containerRef}
      className={cn('flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden', dragging && 'select-none')}
      data-split-mode={!splitActive ? 'single' : isCollapsed ? 'collapsed' : 'split'}
    >
      <div
        hidden={!isCollapsed}
        inert={!isCollapsed}
        style={isCollapsed ? undefined : { display: 'none' }}
        className="flex shrink-0 items-center justify-end gap-1 border-b border-[var(--surface-hairline)] bg-card/45 px-2 py-1 text-[11px]"
      >
        <span className="mr-auto text-muted-foreground">面板较窄，已临时折叠为单组（拉宽后自动恢复左右布局）</span>
        <CollapsedGroupSwitcher activeGroupId={activeGroupId} onSwitch={onActiveGroupFallback} />
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <div
          key="left"
          hidden={leftHiddenByCollapse}
          inert={leftHiddenByCollapse}
          style={splitActive ? leftStyle : { display: 'flex', flex: '1 1 0', minWidth: 0 }}
          className="min-h-0 min-w-0 flex-col overflow-hidden"
        >
          {renderLeft()}
        </div>

        {splitActive && !isCollapsed && (
          <div
            key="sash"
            role="separator"
            aria-label="调整左右编辑器组宽度"
            aria-orientation="vertical"
            aria-valuemin={Math.round(MIN_SPLIT_RATIO * 100)}
            aria-valuemax={Math.round(MAX_SPLIT_RATIO * 100)}
            aria-valuenow={Math.round(effectiveRatio * 100)}
            tabIndex={0}
            title="拖动调整左右比例，双击恢复均分"
            onDoubleClick={() => onRatioChange(0.5)}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={(event) => finishDrag(event, true)}
            onPointerCancel={(event) => finishDrag(event, false)}
            onLostPointerCapture={(event) => {
              if (dragRef.current?.pointerId === event.pointerId) finishDrag(event, true)
            }}
            onKeyDown={handleSashKeyDown}
            className={cn(
              "relative z-10 w-px shrink-0 cursor-col-resize touch-none bg-[var(--surface-hairline)] transition-colors after:absolute after:inset-y-0 after:-inset-x-1 after:content-[''] hover:bg-primary/50 focus-visible:bg-primary focus-visible:outline-none",
              dragging && 'bg-primary/60',
            )}
          />
        )}

        <div
          key="right"
          hidden={!splitActive || rightHiddenByCollapse}
          inert={!splitActive || rightHiddenByCollapse}
          style={splitActive ? rightStyle : { display: 'none' }}
          className="min-h-0 min-w-0 flex-col overflow-hidden"
        >
          {renderRight()}
        </div>
      </div>
    </div>
  )
}

function CollapsedGroupSwitcher({
  activeGroupId,
  onSwitch,
}: {
  activeGroupId: GroupId
  onSwitch: (id: GroupId) => void
}) {
  return (
    <div role="group" aria-label="切换编辑器组" className="flex items-center gap-1 rounded-md bg-secondary/45 p-1">
      <button
        type="button"
        onClick={() => onSwitch('left')}
        className={cn(
          'rounded px-2 py-1 text-[11px]',
          activeGroupId === 'left' ? 'bg-secondary font-medium text-foreground' : 'text-muted-foreground',
        )}
      >
        左侧组
      </button>
      <button
        type="button"
        onClick={() => onSwitch('right')}
        className={cn(
          'rounded px-2 py-1 text-[11px]',
          activeGroupId === 'right' ? 'bg-secondary font-medium text-foreground' : 'text-muted-foreground',
        )}
      >
        右侧组
      </button>
    </div>
  )
}
