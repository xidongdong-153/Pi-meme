import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type {
  BrowserAnnotationMode,
  BrowserOverlayAction,
  BrowserOverlayAnnotationItem,
  BrowserOverlayPlatform,
  BrowserOverlayState,
  BrowserSettings,
} from '@pi-meme/contracts/browser'
import {
  annotationEmptyComment,
  annotationSourceLabel,
  annotationTargetLabel,
} from '@pi-meme/contracts/browser-annotations'
import { Button } from '@pi-meme/ui/components/ui/button'
import { cn } from '@pi-meme/ui/lib/utils'
import {
  ArrowDown,
  ArrowUp,
  Camera,
  CaseSensitive,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  GripVertical,
  Hand,
  KeyRound,
  LoaderCircle,
  MessageSquare,
  MoreHorizontal,
  MousePointer2,
  ShieldCheck,
  SlidersHorizontal,
  SquareDashed,
  Trash2,
  X,
} from 'lucide-react'
import { AgentAmbientOverlay } from './agent-ambient-overlay'
import { AgentCursorLayer } from './agent-cursor-layer'

const propertyNames: Record<string, string> = {
  color: '文本颜色',
  'background-color': '背景颜色',
  opacity: '透明度',
  'font-family': '字体',
  'font-size': '字号',
  'font-weight': '字重',
  padding: '内边距',
  'border-radius': '圆角',
  'border-color': '边框颜色',
  'border-width': '边框宽度',
}

const screenshotLabels: Record<BrowserSettings['screenshots'], string> = {
  element: '元素截图',
  viewport: '整页视口',
  none: '不附截图',
}

const colorProperties = new Set(['color', 'background-color', 'border-color'])

type ToolbarPanel = 'none' | 'list' | 'more'

export function BrowserOverlay({ platform }: { platform: BrowserOverlayPlatform }) {
  return <BrowserOverlayContent platform={platform} />
}

function BrowserOverlayContent({ platform }: { platform: BrowserOverlayPlatform }) {
  const [state, setState] = useState<BrowserOverlayState>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [panel, setPanel] = useState<ToolbarPanel>('none')
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [capturedFlash, setCapturedFlash] = useState(false)
  const [screenshotPickerOpen, setScreenshotPickerOpen] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [comment, setComment] = useState('')
  const commentRef = useRef<HTMLTextAreaElement>(null)
  const editorCardRef = useRef<HTMLDivElement>(null)
  const toolbarContainerRef = useRef<HTMLDivElement>(null)
  const toolbarPillRef = useRef<HTMLDivElement>(null)
  const requestedEditorHeight = useRef(0)
  const requestedToolbarSize = useRef({ width: 0, height: 0 })
  const drag = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null)
  const dragFrame = useRef(0)
  const spaceHeld = useRef(false)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    const release = platform.onState(setState)
    void platform
      .state()
      .then(setState)
      .catch((cause) => setError(String(cause)))
    return () => {
      release()
      cancelAnimationFrame(dragFrame.current)
      clearTimeout(flashTimer.current)
      clearTimeout(copyTimer.current)
    }
  }, [platform])

  useEffect(() => {
    document.documentElement.style.background = 'transparent'
    document.body.style.background = 'transparent'
    for (const element of [document.documentElement, document.body, document.getElementById('root')]) {
      if (element) Object.assign(element.style, { height: '100%', width: '100%', minWidth: '0', overflow: 'hidden' })
    }
    document.documentElement.style.colorScheme = state?.theme ?? 'dark'
    document.documentElement.dataset.appearance = state?.theme ?? 'dark'
    document.documentElement.dataset.reducedMotion = state?.reducedMotion ? 'true' : 'false'
    if (state?.colors)
      for (const [key, value] of Object.entries(state.colors))
        document.documentElement.style.setProperty(`--color-${key}`, value)
  }, [state?.theme, state?.colors, state?.reducedMotion])

  useEffect(() => {
    if (state?.kind !== 'toolbar') return
    const restoreOriginal = () => {
      if (spaceHeld.current) spaceHeld.current = false
      void platform.action({ type: 'original', pressed: false }).catch(() => {})
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (confirmDiscard) {
          setConfirmDiscard(false)
        } else if (panel !== 'none') {
          setPanel('none')
          void platform.action({ type: 'toolbar-menu', open: false }).catch(() => {})
        } else {
          void platform.action({ type: 'exit' }).catch((cause) => setError(String(cause)))
        }
        return
      }
      if ((event.code === 'Space' || event.key === ' ') && !event.repeat && panel === 'none') {
        const target = event.target as HTMLElement | null
        if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
        event.preventDefault()
        spaceHeld.current = true
        void platform.action({ type: 'original', pressed: true }).catch(() => {})
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if ((event.code === 'Space' || event.key === ' ') && spaceHeld.current) restoreOriginal()
    }
    window.addEventListener('blur', restoreOriginal)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('blur', restoreOriginal)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [platform, state?.kind, panel, confirmDiscard])

  useLayoutEffect(() => {
    if (state) void platform.action({ type: 'ready' }).catch((cause) => setError(String(cause)))
  }, [platform, state?.kind])

  useEffect(() => {
    if (state?.kind === 'toolbar' && state.count === 0) {
      setConfirmDiscard(false)
      if (panel === 'list') {
        setPanel('none')
        void platform.action({ type: 'toolbar-menu', open: false }).catch(() => {})
      }
    }
  }, [platform, state?.kind, state?.count, panel])

  useLayoutEffect(() => {
    requestedEditorHeight.current = 0
    setComment(state?.annotation?.comment ?? '')
    setScreenshotPickerOpen(false)
    setError('')
  }, [state?.annotation?.id])

  useLayoutEffect(() => {
    if (state?.kind !== 'editor') return
    const input = commentRef.current
    if (!input) return
    input.style.height = '0px'
    const nextHeight = Math.min(144, Math.max(48, input.scrollHeight))
    input.style.height = `${nextHeight}px`
  }, [comment, state?.annotation?.id, state?.kind, state?.expanded])

  useEffect(() => {
    if (state?.kind !== 'editor') return
    const card = editorCardRef.current
    if (!card) return
    const report = () => {
      const height = Math.max(112, Math.ceil(card.getBoundingClientRect().height + 8))
      if (requestedEditorHeight.current === height) return
      requestedEditorHeight.current = height
      void platform.action({ type: 'resize-editor', height }).catch(() => {})
    }
    report()
    const observer = new ResizeObserver(report)
    observer.observe(card)
    return () => observer.disconnect()
  }, [platform, state?.kind, state?.annotation?.id, state?.expanded, screenshotPickerOpen, error, state?.error])

  useLayoutEffect(() => {
    if (state?.kind !== 'toolbar') return
    const container = toolbarContainerRef.current
    if (!container) return
    const report = () => {
      const containerRect = container.getBoundingClientRect()
      const pillWidth = toolbarPillRef.current?.scrollWidth ?? 0
      const naturalWidth = Math.max(container.scrollWidth, containerRect.width, pillWidth)
      const naturalHeight = Math.max(container.scrollHeight, containerRect.height)
      const width = Math.max(200, Math.ceil(naturalWidth + 16))
      const height = Math.max(48, Math.ceil(naturalHeight + 12))
      if (requestedToolbarSize.current.width === width && requestedToolbarSize.current.height === height) return
      requestedToolbarSize.current = { width, height }
      void platform.action({ type: 'resize-toolbar', width, height }).catch(() => {})
    }
    report()
    const observer = new ResizeObserver(report)
    observer.observe(container)
    if (toolbarPillRef.current) observer.observe(toolbarPillRef.current)
    return () => observer.disconnect()
  }, [
    platform,
    state?.kind,
    state?.count,
    state?.mode,
    state?.viewMode,
    state?.original,
    state?.viewportWidth,
    panel,
    confirmDiscard,
    error,
  ])

  const runAction = async (value: BrowserOverlayAction) => {
    if (pending) return
    setPending(true)
    setError('')
    try {
      await platform.action(value)
    } catch (cause) {
      setError(String(cause))
    } finally {
      setPending(false)
    }
  }

  const togglePanel = (next: ToolbarPanel) => {
    const resolved = panel === next ? 'none' : next
    setConfirmDiscard(false)
    setPanel(resolved)
    void platform.action({ type: 'toolbar-menu', open: resolved !== 'none' }).catch(() => {})
  }

  const closePanel = () => {
    setConfirmDiscard(false)
    if (panel !== 'none') {
      setPanel('none')
      void platform.action({ type: 'toolbar-menu', open: false }).catch(() => {})
    }
  }

  const moveToolbar = (screenX: number, screenY: number) => {
    if (!drag.current) return
    const next = {
      type: 'move-toolbar' as const,
      x: drag.current.offsetX + screenX - drag.current.x,
      y: drag.current.offsetY + screenY - drag.current.y,
    }
    cancelAnimationFrame(dragFrame.current)
    dragFrame.current = requestAnimationFrame(
      () => void platform.action(next).catch((cause) => setError(String(cause))),
    )
  }

  if (!state) return null

  if (state.kind === 'agent') return <AgentOverlay platform={platform} state={state} />
  if (state.kind === 'handoff') return <HandoffOverlay platform={platform} state={state} />
  if (state.kind === 'password-prompt') return <PasswordPromptOverlay platform={platform} state={state} />
  if (state.kind === 'password-autofill') return <PasswordAutofillOverlay platform={platform} state={state} />
  if (state.kind === 'find') return <FindOverlay platform={platform} state={state} />

  if (state.kind === 'toolbar') {
    const viewportWidth = state.viewportWidth ?? 900
    const compact = viewportWidth < 580
    const listWidth = Math.max(240, Math.min(368, viewportWidth - 20))
    const currentItems = state.items.filter((item) => item.isCurrentPage)
    const otherItems = state.items.filter((item) => !item.isCurrentPage)
    const modeSwitch = (target: BrowserAnnotationMode) => {
      if (state.mode === target) return
      void runAction({ type: 'mode', mode: target })
    }
    const handleScreenshot = () => {
      void runAction({ type: 'screenshot' }).then(() => {
        setCapturedFlash(true)
        clearTimeout(flashTimer.current)
        flashTimer.current = setTimeout(setCapturedFlash, 900, false)
      })
    }

    if (state.original) {
      return (
        <div className="flex h-full w-full items-end justify-center bg-transparent p-1 text-foreground">
          <div
            ref={toolbarContainerRef}
            className="flex h-9 items-center gap-2 rounded-xl border border-border/70 bg-card/85 px-3 text-chrome-sm text-muted-foreground shadow-xl"
          >
            <Eye className="size-3.5 text-primary" />
            <span>正在查看原始页面，松开 Space 返回批注</span>
          </div>
        </div>
      )
    }

    return (
      <div className="flex h-full w-full flex-col items-center justify-end bg-transparent p-1 text-foreground">
        <div ref={toolbarContainerRef} className="flex w-max flex-col items-center gap-2">
          {panel === 'list' && state.count > 0 ? (
            <div
              role="region"
              aria-label="已收集批注清单"
              style={{ width: listWidth }}
              className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-xl"
            >
              <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2 text-chrome-sm">
                {confirmDiscard ? (
                  <>
                    <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                      清空当前会话全部 {state.count} 条批注？
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button size="xs" variant="ghost" onClick={() => setConfirmDiscard(false)}>
                        取消
                      </Button>
                      <Button
                        size="xs"
                        variant="destructive"
                        disabled={pending}
                        onClick={() => {
                          setConfirmDiscard(false)
                          closePanel()
                          void runAction({ type: 'discard' })
                        }}
                      >
                        确认清空
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <span className="font-medium text-foreground">已收集 {state.count} 条批注</span>
                    <button
                      type="button"
                      className="cursor-pointer rounded px-2 py-0.5 text-chrome-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-destructive"
                      onClick={() => setConfirmDiscard(true)}
                    >
                      清空全部
                    </button>
                  </>
                )}
              </div>
              <div className="max-h-64 overflow-y-auto py-1">
                {currentItems.length > 0 ? (
                  <div>
                    <div className="px-3 py-1 text-chrome-xs font-medium text-muted-foreground">
                      当前页面（{currentItems.length}）
                    </div>
                    <div className="divide-y divide-border/40">
                      {currentItems.map((item) => (
                        <ToolbarListItem
                          key={item.id}
                          item={item}
                          disabled={pending}
                          onFocus={() => {
                            closePanel()
                            void runAction({ type: 'focus-marker', id: item.id })
                          }}
                          onRemove={() => void runAction({ type: 'remove', id: item.id })}
                        />
                      ))}
                    </div>
                  </div>
                ) : null}
                {otherItems.length > 0 ? (
                  <div className={currentItems.length > 0 ? 'mt-1 border-t border-border/60 pt-1' : undefined}>
                    <div className="px-3 py-1 text-chrome-xs font-medium text-muted-foreground">
                      其他页面 / 标签（{otherItems.length}）
                    </div>
                    <div className="divide-y divide-border/40">
                      {otherItems.map((item) => (
                        <ToolbarListItem
                          key={item.id}
                          item={item}
                          disabled={pending}
                          onRemove={() => void runAction({ type: 'remove', id: item.id })}
                        />
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {panel === 'more' ? (
            <div
              role="menu"
              aria-label="更多批注操作"
              className="w-52 overflow-hidden rounded-xl border border-border/70 bg-card p-1 text-chrome-sm shadow-xl"
            >
              {compact ? (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-secondary"
                    onClick={() => {
                      closePanel()
                      handleScreenshot()
                    }}
                  >
                    <Camera className="size-3.5 text-muted-foreground" />
                    <span>整页截屏</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-secondary"
                    onClick={() => {
                      closePanel()
                      void runAction({ type: 'hide', hidden: !state.hidden })
                    }}
                  >
                    {state.hidden ? (
                      <Eye className="size-3.5 text-primary" />
                    ) : (
                      <EyeOff className="size-3.5 text-muted-foreground" />
                    )}
                    <span>{state.hidden ? '显示标记点' : '隐藏标记点'}</span>
                  </button>
                  {state.viewMode === 'unified' && state.count > 0 ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-secondary"
                      onClick={() => {
                        closePanel()
                        void runAction({ type: 'open-chat' })
                      }}
                    >
                      <MessageSquare className="size-3.5 text-muted-foreground" />
                      <span>去对话补充</span>
                    </button>
                  ) : null}
                  <div className="my-1 h-px bg-border/60" />
                </>
              ) : null}
              <button
                type="button"
                role="menuitem"
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-2 text-left hover:bg-secondary"
                onPointerDown={() => void platform.action({ type: 'original', pressed: true })}
                onPointerUp={() => void platform.action({ type: 'original', pressed: false })}
                onPointerCancel={() => void platform.action({ type: 'original', pressed: false })}
                onPointerLeave={() => void platform.action({ type: 'original', pressed: false })}
              >
                <span className="flex items-center gap-2">
                  <Eye className="size-3.5 text-muted-foreground" />
                  <span>按住查看原页面</span>
                </span>
                <kbd className="rounded border border-border/70 bg-secondary px-1 py-0.5 font-mono text-chrome-xs text-muted-foreground">
                  Space
                </kbd>
              </button>
            </div>
          ) : null}

          <div
            ref={toolbarPillRef}
            className="flex h-10 w-max items-center gap-1 rounded-xl border border-border/70 bg-card px-2 shadow-xl"
          >
            <button
              type="button"
              aria-label="拖动批注工具条"
              className="flex h-7 w-4 shrink-0 cursor-grab items-center justify-center text-muted-foreground active:cursor-grabbing"
              onPointerDown={(event) => {
                drag.current = {
                  x: event.screenX,
                  y: event.screenY,
                  offsetX: state.toolbarOffset.x,
                  offsetY: state.toolbarOffset.y,
                }
                event.currentTarget.setPointerCapture(event.pointerId)
              }}
              onPointerMove={(event) => moveToolbar(event.screenX, event.screenY)}
              onPointerUp={(event) => {
                moveToolbar(event.screenX, event.screenY)
                drag.current = null
              }}
              onPointerCancel={() => (drag.current = null)}
            >
              <GripVertical className="size-3.5" />
            </button>

            <div
              role="group"
              aria-label="选取模式"
              className="flex h-7 shrink-0 items-center rounded-lg bg-secondary/75 p-1"
            >
              <button
                type="button"
                aria-label="点选元素"
                aria-pressed={state.mode === 'element'}
                className={cn(
                  'flex h-6 cursor-pointer items-center gap-1 rounded-md px-2 text-chrome-sm font-medium transition-colors',
                  state.mode === 'element'
                    ? 'bg-primary/15 text-primary'
                    : 'text-muted-foreground hover:text-foreground',
                )}
                onClick={() => modeSwitch('element')}
              >
                <MousePointer2 className="size-3.5 shrink-0" />
                {compact ? null : <span>点选</span>}
              </button>
              <button
                type="button"
                aria-label="框选区域"
                aria-pressed={state.mode === 'region'}
                className={cn(
                  'flex h-6 cursor-pointer items-center gap-1 rounded-md px-2 text-chrome-sm font-medium transition-colors',
                  state.mode === 'region'
                    ? 'bg-primary/15 text-primary'
                    : 'text-muted-foreground hover:text-foreground',
                )}
                onClick={() => modeSwitch('region')}
              >
                <SquareDashed className="size-3.5 shrink-0" />
                {compact ? null : <span>框选</span>}
              </button>
            </div>

            <span className="mx-1 h-4 w-px shrink-0 bg-border/70" />

            {state.count > 0 ? (
              <button
                type="button"
                aria-expanded={panel === 'list'}
                aria-label={`查看已收集的 ${state.count} 条批注`}
                className={cn(
                  'flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 text-chrome-sm font-medium transition-colors tabular-nums',
                  panel === 'list' ? 'bg-primary/15 text-primary' : 'text-foreground hover:bg-secondary/80',
                )}
                onClick={() => togglePanel('list')}
              >
                <span className="whitespace-nowrap">已选 {state.count} 条</span>
                {panel === 'list' ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}
              </button>
            ) : (
              <span className="min-w-0 truncate px-2 text-chrome-sm text-muted-foreground">
                {state.mode === 'region' ? '拖动框选区域' : '点击页面元素'}
              </span>
            )}

            {!compact ? (
              <>
                <span className="mx-1 h-4 w-px shrink-0 bg-border/70" />
                <Button
                  size="icon-sm"
                  className="size-7 shrink-0 rounded-lg"
                  variant="ghost"
                  aria-label="整页截屏"
                  disabled={pending}
                  onClick={handleScreenshot}
                >
                  {capturedFlash ? <Check className="size-3.5 text-primary" /> : <Camera className="size-3.5" />}
                </Button>
                <Button
                  size="icon-sm"
                  className={cn('size-7 shrink-0 rounded-lg', state.hidden && 'bg-primary/15 text-primary')}
                  variant="ghost"
                  aria-label={state.hidden ? '显示标记点' : '隐藏标记点'}
                  aria-pressed={state.hidden}
                  onClick={() => void runAction({ type: 'hide', hidden: !state.hidden })}
                >
                  {state.hidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </Button>
              </>
            ) : null}

            <Button
              size="icon-sm"
              className={cn('size-7 shrink-0 rounded-lg', panel === 'more' && 'bg-secondary text-foreground')}
              variant="ghost"
              aria-label="更多批注操作"
              aria-expanded={panel === 'more'}
              onClick={() => togglePanel('more')}
            >
              <MoreHorizontal className="size-3.5" />
            </Button>

            <span className="mx-1 h-4 w-px shrink-0 bg-border/70" />

            {state.viewMode === 'unified' && state.count > 0 && !compact ? (
              <Button
                size="xs"
                variant="ghost"
                className="h-7 shrink-0 rounded-lg px-2 text-chrome-sm text-muted-foreground hover:text-foreground"
                disabled={pending}
                onClick={() => {
                  closePanel()
                  void runAction({ type: 'open-chat' })
                }}
              >
                去对话
              </Button>
            ) : null}

            <Button
              size="xs"
              className="h-7 shrink-0 rounded-lg px-2 text-chrome-sm"
              disabled={pending || (!state.count && !state.annotation)}
              onClick={() => {
                closePanel()
                void runAction({ type: 'submit' })
              }}
            >
              发送
            </Button>

            <Button
              size="icon-sm"
              className="size-7 shrink-0 rounded-lg text-muted-foreground hover:text-foreground"
              variant="ghost"
              aria-label="退出批注"
              onClick={() => {
                closePanel()
                void runAction({ type: 'exit' })
              }}
            >
              <X className="size-3.5" />
            </Button>
          </div>

          {error ? (
            <p
              role="alert"
              className="max-w-full truncate rounded-lg bg-card px-2 py-0.5 text-chrome-sm text-destructive"
            >
              {error}
            </p>
          ) : null}
        </div>
      </div>
    )
  }

  const annotation = state.annotation
  const properties = annotation?.kind === 'element' ? (annotation.styles ?? {}) : {}
  const activeError = error || state.error || ''
  const targetName = annotation ? annotationTargetLabel(annotation) : '区域选区'
  const dimensions = annotation ? `${Math.round(annotation.rect.width)}×${Math.round(annotation.rect.height)}` : ''
  const markerNumber = state.markerNumber ?? state.count + 1
  const hasComment = comment.trim().length > 0
  const saveLabel = state.editing ? '保存' : hasComment ? '添加' : '仅标记'
  const screenshotMode = state.screenshot

  const copyProperty = (key: string, value: string) => {
    if (!value) return
    void navigator.clipboard?.writeText(value).catch(() => {})
    setCopiedKey(key)
    clearTimeout(copyTimer.current)
    copyTimer.current = setTimeout(setCopiedKey, 1000, null)
  }

  return (
    <div className="h-full w-full bg-transparent p-1 text-foreground">
      <div
        ref={editorCardRef}
        className="flex flex-col overflow-hidden rounded-2xl border border-border/70 bg-card shadow-xl"
      >
        <div className="flex items-center gap-1 border-b border-border/50 px-3 py-2">
          <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 px-1 text-chrome-xs font-semibold tabular-nums text-primary">
            {markerNumber}
          </span>
          <span className="min-w-0 truncate font-mono text-chrome-sm text-foreground">{targetName}</span>
          {dimensions ? (
            <span className="shrink-0 text-chrome-xs tabular-nums text-muted-foreground">{dimensions}</span>
          ) : null}
          <span className="min-w-0 flex-1" />
          <button
            type="button"
            aria-label="切换批注截图方式"
            aria-expanded={screenshotPickerOpen}
            className={cn(
              'inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-chrome-xs transition-colors',
              screenshotPickerOpen
                ? 'bg-primary/15 text-primary'
                : 'bg-secondary/75 text-muted-foreground hover:text-foreground',
            )}
            onClick={() => setScreenshotPickerOpen((open) => !open)}
          >
            <Camera className="size-3 shrink-0" />
            <span>{screenshotLabels[screenshotMode]}</span>
          </button>
          {annotation?.kind === 'element' ? (
            <Button
              size="icon-sm"
              variant="ghost"
              className={cn('size-6 shrink-0 rounded-md', state.expanded && 'bg-primary/15 text-primary')}
              aria-label="查看元素属性"
              aria-expanded={state.expanded}
              onClick={() => void runAction({ type: 'expand', expanded: !state.expanded })}
            >
              <SlidersHorizontal className="size-3.5" />
            </Button>
          ) : null}
          <Button
            size="icon-sm"
            variant="ghost"
            className="size-6 shrink-0 rounded-md text-muted-foreground hover:text-foreground"
            aria-label="取消批注"
            onClick={() => void runAction({ type: 'cancel' })}
          >
            <X className="size-3.5" />
          </Button>
        </div>

        {screenshotPickerOpen ? (
          <div className="flex items-center justify-between gap-2 border-b border-border/50 bg-secondary/40 px-3 py-2 text-chrome-sm">
            <span className="shrink-0 text-muted-foreground">附带截图</span>
            <div
              role="group"
              aria-label="批注截图方式"
              className="flex items-center gap-1 rounded-lg bg-secondary/80 p-1"
            >
              {(['element', 'viewport', 'none'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={screenshotMode === option}
                  className={cn(
                    'cursor-pointer rounded-md px-2 py-0.5 text-chrome-xs font-medium transition-colors',
                    screenshotMode === option
                      ? 'bg-primary/15 text-primary'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                  onClick={() => {
                    setScreenshotPickerOpen(false)
                    void runAction({ type: 'include', screenshot: option })
                  }}
                >
                  {screenshotLabels[option]}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="px-3 pt-2 pb-2">
          <textarea
            ref={commentRef}
            aria-label="批注说明"
            value={comment}
            autoFocus
            rows={2}
            maxLength={16000}
            placeholder={state.editing ? '编辑批注说明…' : '补充说明（选填），或直接保存标记…'}
            className="min-h-12 w-full resize-none overflow-y-auto bg-transparent text-chrome-base leading-5 text-foreground outline-none placeholder:text-muted-foreground"
            onChange={(event) => {
              setComment(event.target.value)
              void platform
                .action({ type: 'comment', text: event.target.value })
                .catch((cause) => setError(String(cause)))
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault()
                if (screenshotPickerOpen) setScreenshotPickerOpen(false)
                else void runAction({ type: 'cancel' })
              } else if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                void runAction({ type: 'add' })
              }
            }}
          />
        </div>

        {state.expanded && annotation?.kind === 'element' ? (
          <div className="max-h-48 overflow-y-auto border-t border-border/60 bg-secondary/30 px-3 py-2 text-chrome-sm">
            {Object.entries(propertyNames).map(([key, label]) => {
              const value = properties[key] || ''
              return (
                <div
                  key={key}
                  className="flex items-center justify-between gap-2 border-b border-border/35 py-1 last:border-0"
                >
                  <span className="shrink-0 text-muted-foreground">{label}</span>
                  <button
                    type="button"
                    disabled={!value}
                    onClick={() => copyProperty(key, value)}
                    className="flex max-w-[58%] cursor-pointer items-center gap-1 truncate rounded-md border border-border/60 bg-card/70 px-1 py-0.5 font-mono text-chrome-xs text-foreground transition-colors hover:border-border disabled:cursor-default disabled:opacity-60"
                  >
                    {colorProperties.has(key) && value ? (
                      <span
                        className="size-2.5 shrink-0 rounded-full border border-border/80"
                        style={{ backgroundColor: value }}
                      />
                    ) : null}
                    <span className="truncate">{copiedKey === key ? '已复制' : value || '—'}</span>
                  </button>
                </div>
              )
            })}
          </div>
        ) : null}

        {activeError ? (
          <p role="alert" className="border-t border-border/40 px-3 py-2 text-chrome-sm text-destructive">
            {activeError}
          </p>
        ) : null}

        <div className="flex items-center justify-between gap-2 border-t border-border/50 px-3 py-2">
          {state.editing ? (
            <Button
              size="xs"
              variant="ghost"
              className="h-7 gap-1 rounded-lg px-2 text-chrome-sm text-muted-foreground hover:text-destructive"
              disabled={pending}
              onClick={() => void runAction({ type: 'remove' })}
            >
              <Trash2 className="size-3.5" />
              <span>删除</span>
            </Button>
          ) : (
            <span className="text-chrome-xs text-muted-foreground">⌘↵ 保存 · Esc 取消</span>
          )}
          <div className="flex items-center gap-1">
            <Button
              size="xs"
              variant="ghost"
              className="h-7 rounded-lg px-2 text-chrome-sm"
              disabled={pending}
              onClick={() => void runAction({ type: 'cancel' })}
            >
              取消
            </Button>
            <Button
              size="xs"
              variant={state.editing || hasComment ? 'default' : 'ghost'}
              className={cn(
                'h-7 gap-1 rounded-lg px-2 text-chrome-sm',
                !state.editing && !hasComment && 'bg-primary/15 text-primary hover:bg-primary/25',
              )}
              disabled={pending}
              onClick={() => void runAction({ type: 'add' })}
            >
              <Check className="size-3.5" />
              <span>{saveLabel}</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

function ToolbarListItem({
  item,
  disabled,
  onFocus,
  onRemove,
}: {
  item: BrowserOverlayAnnotationItem
  disabled: boolean
  onFocus?: () => void
  onRemove: () => void
}) {
  const target = annotationTargetLabel(item)
  const size = `${Math.round(item.rect.width)}×${Math.round(item.rect.height)}`
  const emptyText = annotationEmptyComment(item)
  const commentText = item.comment.trim()

  return (
    <div className="group flex items-start gap-2 px-3 py-2 hover:bg-secondary/45">
      <button
        type="button"
        disabled={disabled || !onFocus}
        onClick={onFocus}
        className={cn('min-w-0 flex-1 text-left', onFocus ? 'cursor-pointer' : 'cursor-default')}
      >
        <div className="flex items-center gap-1">
          <span className="inline-flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-full bg-primary/15 px-1 text-chrome-xs font-semibold tabular-nums text-primary">
            {item.markerNumber}
          </span>
          <span className="truncate font-mono text-chrome-xs text-foreground">{target}</span>
          <span className="shrink-0 text-chrome-xs tabular-nums text-muted-foreground">{size}</span>
          {item.hasImage ? <Camera className="size-3 shrink-0 text-muted-foreground" /> : null}
        </div>
        <p
          className={cn(
            'mt-1 line-clamp-2 text-chrome-sm leading-4',
            commentText ? 'text-foreground' : 'text-muted-foreground',
          )}
        >
          {commentText || emptyText}
        </p>
        {!item.isCurrentPage ? (
          <p className="mt-1 truncate text-chrome-xs text-muted-foreground">{annotationSourceLabel(item)}</p>
        ) : null}
      </button>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={`删除第 ${item.markerNumber} 条批注`}
        disabled={disabled}
        className="size-6 shrink-0 rounded-md text-muted-foreground opacity-70 hover:text-destructive hover:opacity-100"
        onClick={onRemove}
      >
        <Trash2 className="size-3.5" />
      </Button>
    </div>
  )
}

const agentCurve = 'cubic-bezier(0.22, 1, 0.36, 1)'

function clampOverlayValue(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function AgentOverlay({ platform, state }: { platform: BrowserOverlayPlatform; state: BrowserOverlayState }) {
  const agent = state.agent
  const isLight = state.theme === 'light'
  const reducedMotion = Boolean(state.reducedMotion)
  const active = Boolean(agent?.active)
  const vw = state.viewportWidth ?? (typeof window === 'undefined' ? 800 : window.innerWidth)
  const vh = state.viewportHeight ?? (typeof window === 'undefined' ? 600 : window.innerHeight)
  const compact = vw < 440

  const defaultX = compact
    ? Math.round(vw * 0.56)
    : Math.round(clampOverlayValue(vw * 0.78, 72, Math.max(72, vw - 148)))
  const defaultY = compact
    ? Math.round(clampOverlayValue(vh - 142, 64, Math.max(64, vh - 96)))
    : Math.round(clampOverlayValue(vh * 0.74, 72, Math.max(72, vh - 108)))

  const target = agent?.target
  const nextX = target ? clampOverlayValue(target.x, 6, Math.max(6, vw - 6)) : defaultX
  const nextY = target ? clampOverlayValue(target.y, 6, Math.max(6, vh - 6)) : defaultY
  const tabKey = `${state.owner}:${state.tabId}`

  const [takeoverPulse, setTakeoverPulse] = useState(false)
  const [pending, setPending] = useState(false)
  const [mountedVisible, setMountedVisible] = useState(false)
  const pulseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    const id = requestAnimationFrame(() => setMountedVisible(active))
    return () => cancelAnimationFrame(id)
  }, [active])

  useEffect(() => {
    return () => {
      clearTimeout(pulseTimer.current)
    }
  }, [])

  useEffect(() => {
    if (!active) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        void platform.action({ type: 'agent-takeover' }).catch(() => {})
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [platform, active])

  const triggerTakeoverPulse = () => {
    setTakeoverPulse(true)
    clearTimeout(pulseTimer.current)
    pulseTimer.current = setTimeout(setTakeoverPulse, 650, false)
  }

  const runOverlayAction = async (type: 'agent-takeover' | 'agent-abort-task') => {
    if (pending) return
    setPending(true)
    try {
      await platform.action({ type })
    } finally {
      setPending(false)
    }
  }

  const isThinking = agent?.phase === 'thinking'
  const captionLabel = agent?.label?.trim() || (isThinking ? '等待 Agent 下一步…' : '正在浏览网页')
  const showRect =
    active &&
    target?.rect &&
    target.rect.width > 2 &&
    target.rect.height > 2 &&
    (agent?.gesture === 'click' ||
      agent?.gesture === 'dblclick' ||
      agent?.gesture === 'hover' ||
      agent?.gesture === 'input' ||
      agent?.gesture === 'drag')

  const transitionStyle = reducedMotion ? 'none' : `opacity ${mountedVisible ? 240 : 180}ms ${agentCurve}`

  return (
    <div
      tabIndex={-1}
      className="relative h-full w-full overflow-hidden bg-transparent outline-none select-none"
      style={{ opacity: mountedVisible ? 1 : 0, transition: transitionStyle }}
      onKeyDown={(event) => {
        if (!active) return
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          void platform.action({ type: 'agent-takeover' }).catch(() => {})
          return
        }
        const target = event.target as HTMLElement | null
        if (target?.tagName === 'BUTTON' && (event.key === 'Enter' || event.key === ' ' || event.key === 'Tab')) return
        event.preventDefault()
        event.stopPropagation()
      }}
      onPointerDown={(event) => {
        if ((event.target as HTMLElement).closest('[data-agent-control-pill="true"]')) return
        event.preventDefault()
        event.stopPropagation()
        triggerTakeoverPulse()
      }}
      onWheel={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onContextMenu={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      {/* ego 风格环境辉光叠层：外框蓝光呼吸、底部暗角、边缘点阵微场、点阵涟漪与接管扫光 */}
      <AgentAmbientOverlay
        active={active}
        tabKey={tabKey}
        phase={agent?.phase}
        seq={agent?.seq ?? 0}
        gesture={agent?.gesture}
        targetX={nextX}
        targetY={nextY}
        isLight={isLight}
        reducedMotion={reducedMotion}
      />

      {/* 目标元素弱高亮框 */}
      {showRect && target?.rect ? (
        <div
          className="pointer-events-none fixed rounded-md"
          aria-hidden="true"
          style={{
            left: target.rect.x - 2,
            top: target.rect.y - 2,
            width: target.rect.width + 4,
            height: target.rect.height + 4,
            border: isLight ? '1.5px solid rgba(37, 99, 235, 0.55)' : '1.5px solid rgba(96, 165, 250, 0.62)',
            background: isLight ? 'rgba(59, 130, 246, 0.08)' : 'rgba(59, 130, 246, 0.12)',
            transition: reducedMotion ? 'none' : `opacity 180ms ${agentCurve}`,
          }}
        />
      ) : null}

      {/* Cua 风格灵动光标、尾迹、光晕、点击按压波纹与跟随动作胶囊 */}
      <AgentCursorLayer
        active={active}
        tabKey={tabKey}
        targetX={nextX}
        targetY={nextY}
        targetRect={target?.rect}
        from={target?.from}
        gesture={agent?.gesture}
        seq={agent?.seq ?? 0}
        label={captionLabel}
        isLight={isLight}
        reducedMotion={reducedMotion}
        viewportWidth={vw}
        viewportHeight={vh}
      />

      {/* 底部中央悬浮控制条（参考图 1/2，不占任何布局高度） */}
      <div className="pointer-events-none fixed inset-x-0 bottom-3.5 flex justify-center px-3">
        <div
          data-agent-control-pill="true"
          role="region"
          aria-label="Agent 浏览器控制"
          className="pointer-events-auto flex max-w-full items-center gap-2 rounded-2xl px-3 py-2"
          style={{
            background: isLight ? 'rgba(255, 255, 255, 0.86)' : 'rgba(17, 20, 26, 0.94)',
            color: isLight ? '#0f172a' : '#f1f5f9',
            border: isLight ? '1px solid rgba(15, 23, 42, 0.12)' : '1px solid rgba(255, 255, 255, 0.12)',
            boxShadow: isLight ? '0 10px 30px rgba(15, 23, 42, 0.16)' : '0 12px 32px rgba(0, 0, 0, 0.52)',
            ...(isLight
              ? { backdropFilter: 'blur(12px) saturate(1.4)', WebkitBackdropFilter: 'blur(12px) saturate(1.4)' }
              : {}),
          }}
        >
          <LoaderCircle
            className={cn(
              'size-4 shrink-0',
              isLight ? 'text-blue-600' : 'text-blue-400',
              !reducedMotion && 'animate-spin',
            )}
            aria-hidden="true"
          />

          {compact ? (
            <span
              className={cn(
                'truncate text-chrome-sm font-medium whitespace-nowrap',
                isLight ? 'text-blue-600' : 'text-blue-400',
              )}
            >
              {isThinking ? '等待下一步…' : 'Agent 正在控制'}
            </span>
          ) : (
            <div className="min-w-0 max-w-52 flex-1 leading-tight">
              <p className="truncate text-chrome-sm font-medium">{agent?.taskTitle?.trim() || '浏览器任务'}</p>
              <p className={cn('truncate text-chrome-xs font-medium', isLight ? 'text-blue-600' : 'text-blue-400')}>
                {agent?.label?.trim() || (isThinking ? '等待 Agent 下一步…' : 'Agent 正在控制')}
              </p>
            </div>
          )}

          <div className="flex shrink-0 items-center gap-1 pl-1">
            <button
              type="button"
              disabled={pending}
              onClick={() => void runOverlayAction('agent-takeover')}
              className={cn(
                'cursor-pointer whitespace-nowrap rounded-lg px-2 py-1 text-chrome-sm font-medium transition-colors disabled:opacity-60',
                isLight
                  ? 'bg-slate-900/6 text-slate-900 hover:bg-slate-900/12'
                  : 'bg-white/10 text-slate-100 hover:bg-white/16',
              )}
              style={{
                boxShadow: takeoverPulse
                  ? isLight
                    ? '0 0 0 2px rgba(37, 99, 235, 0.72)'
                    : '0 0 0 2px rgba(96, 165, 250, 0.85)'
                  : undefined,
                transition: reducedMotion ? 'none' : 'box-shadow 180ms ease, background-color 120ms ease',
              }}
            >
              接管
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => void runOverlayAction('agent-abort-task')}
              className={cn(
                'cursor-pointer whitespace-nowrap rounded-lg px-2 py-1 text-chrome-sm font-medium transition-colors disabled:opacity-60',
                isLight
                  ? 'bg-red-500/10 text-red-600 hover:bg-red-500/16'
                  : 'bg-red-500/14 text-red-400 hover:bg-red-500/22',
              )}
            >
              {compact ? '终止' : '终止任务'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function HandoffOverlay({ platform, state }: { platform: BrowserOverlayPlatform; state: BrowserOverlayState }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const requestedSize = useRef({ width: 0, height: 0 })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const isLight = state.theme === 'light'
  const handoff = state.handoff
  const takeover = !handoff ? state.takeover : undefined

  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) return
    const report = () => {
      const rect = container.getBoundingClientRect()
      const width = Math.max(220, Math.ceil(Math.max(container.scrollWidth, rect.width) + 16))
      const height = Math.max(48, Math.ceil(Math.max(container.scrollHeight, rect.height) + 12))
      if (requestedSize.current.width === width && requestedSize.current.height === height) return
      requestedSize.current = { width, height }
      void platform.action({ type: 'resize-toolbar', width, height }).catch(() => {})
    }
    report()
    const observer = new ResizeObserver(report)
    observer.observe(container)
    return () => observer.disconnect()
  }, [platform, handoff?.reason, handoff?.actionHint, takeover?.handoffId, error, state.viewportWidth])

  if (!handoff && !takeover) return null

  const runAction = (
    type: 'agent-handoff-resolve' | 'agent-handoff-dismiss' | 'agent-takeover-resume' | 'agent-takeover-keep',
  ) => {
    if (pending) return
    setPending(true)
    setError('')
    void platform
      .action({ type })
      .catch((cause) => setError(String(cause)))
      .finally(() => setPending(false))
  }

  return (
    <div className="flex h-full w-full items-end justify-center bg-transparent p-2">
      <div
        ref={containerRef}
        role="region"
        aria-label={handoff ? '等待人工接管网页' : '已由你接管网页'}
        className="flex max-w-full flex-col gap-1 rounded-2xl px-4 py-2"
        style={{
          background: isLight ? 'rgba(255, 255, 255, 0.9)' : 'rgba(17, 20, 26, 0.95)',
          color: isLight ? '#0f172a' : '#f1f5f9',
          border: handoff
            ? isLight
              ? '1px solid rgba(217, 119, 6, 0.35)'
              : '1px solid rgba(251, 191, 36, 0.4)'
            : isLight
              ? '1px solid rgba(15, 23, 42, 0.14)'
              : '1px solid rgba(255, 255, 255, 0.16)',
          boxShadow: isLight ? '0 10px 30px rgba(15, 23, 42, 0.16)' : '0 12px 32px rgba(0, 0, 0, 0.52)',
          ...(isLight
            ? { backdropFilter: 'blur(12px) saturate(1.4)', WebkitBackdropFilter: 'blur(12px) saturate(1.4)' }
            : {}),
        }}
      >
        <div className="flex items-center gap-3">
          <Hand
            className={cn(
              'size-4 shrink-0',
              handoff ? (isLight ? 'text-amber-600' : 'text-amber-400') : isLight ? 'text-slate-600' : 'text-slate-300',
            )}
            aria-hidden="true"
          />
          {handoff ? (
            <>
              <div className="flex min-w-0 max-w-72 flex-1 flex-col gap-1 leading-snug">
                <p className="truncate text-chrome-sm font-medium">{handoff.reason}</p>
                {handoff.actionHint ? (
                  <p className={cn('line-clamp-2 text-chrome-xs', isLight ? 'text-slate-600' : 'text-slate-400')}>
                    {handoff.actionHint}
                  </p>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => runAction('agent-handoff-dismiss')}
                  className={cn(
                    'shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-3 py-2 text-chrome-sm font-medium transition-colors disabled:opacity-60',
                    isLight
                      ? 'bg-slate-900/6 text-slate-800 hover:bg-slate-900/12'
                      : 'bg-white/10 text-slate-200 hover:bg-white/16',
                  )}
                >
                  仅我接管
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => runAction('agent-handoff-resolve')}
                  className={cn(
                    'shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-3 py-2 text-chrome-sm font-medium text-white transition-colors disabled:opacity-60',
                    isLight ? 'bg-blue-600 hover:bg-blue-700' : 'bg-blue-500 hover:bg-blue-400',
                  )}
                >
                  已完成，继续
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="min-w-0 flex-1 truncate text-chrome-sm font-medium">已由你接管 · 完成后可交还 Agent</p>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => runAction('agent-takeover-keep')}
                  className={cn(
                    'shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-3 py-2 text-chrome-sm font-medium transition-colors disabled:opacity-60',
                    isLight
                      ? 'bg-slate-900/6 text-slate-800 hover:bg-slate-900/12'
                      : 'bg-white/10 text-slate-200 hover:bg-white/16',
                  )}
                >
                  保持我控制
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => runAction('agent-takeover-resume')}
                  className={cn(
                    'shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-3 py-2 text-chrome-sm font-medium text-white transition-colors disabled:opacity-60',
                    isLight ? 'bg-blue-600 hover:bg-blue-700' : 'bg-blue-500 hover:bg-blue-400',
                  )}
                >
                  交还 Agent 继续
                </button>
              </div>
            </>
          )}
        </div>
        {error ? (
          <p role="alert" className={cn('truncate text-chrome-xs', isLight ? 'text-red-600' : 'text-red-400')}>
            {error}
          </p>
        ) : null}
      </div>
    </div>
  )
}

function PasswordPromptOverlay({ platform, state }: { platform: BrowserOverlayPlatform; state: BrowserOverlayState }) {
  const prompt = state.passwordPrompt
  const cardRef = useRef<HTMLDivElement>(null)
  const requestedSize = useRef({ width: 0, height: 0 })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const isLight = state.theme === 'light'

  useEffect(() => {
    setError('')
    setPending(false)
  }, [prompt?.promptId])

  useEffect(() => {
    if (!prompt) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        void platform.action({ type: 'password-prompt-dismiss', promptId: prompt.promptId }).catch(() => {})
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [platform, prompt])

  useLayoutEffect(() => {
    const card = cardRef.current
    if (!card || !prompt) return
    const report = () => {
      const rect = card.getBoundingClientRect()
      const width = Math.min(1600, Math.max(260, Math.ceil(Math.max(card.scrollWidth, rect.width) + 12)))
      const height = Math.min(900, Math.max(88, Math.ceil(Math.max(card.scrollHeight, rect.height) + 12)))
      if (requestedSize.current.width === width && requestedSize.current.height === height) return
      requestedSize.current = { width, height }
      void platform.action({ type: 'resize-toolbar', width, height }).catch(() => {})
    }
    report()
    const observer = new ResizeObserver(report)
    observer.observe(card)
    return () => observer.disconnect()
  }, [platform, prompt?.promptId, prompt?.origin, prompt?.username, prompt?.mode, error])

  if (!prompt) return null

  const isUpdate = prompt.mode === 'update'
  const runAction = (type: 'password-prompt-save' | 'password-prompt-dismiss' | 'password-prompt-never') => {
    if (pending) return
    setPending(true)
    setError('')
    void platform
      .action({ type, promptId: prompt.promptId })
      .catch((cause) => setError(String(cause)))
      .finally(() => setPending(false))
  }

  return (
    <div className="flex h-full w-full items-start justify-end bg-transparent p-2 text-foreground">
      <div
        ref={cardRef}
        role="dialog"
        aria-label={isUpdate ? '更新此站点密码？' : '保存此站点密码？'}
        className="flex w-[328px] flex-col gap-2 rounded-2xl p-3"
        style={{
          background: isLight ? 'rgba(255, 255, 255, 0.96)' : 'rgba(17, 20, 26, 0.97)',
          color: isLight ? '#0f172a' : '#f1f5f9',
          border: isLight ? '1px solid rgba(15, 23, 42, 0.14)' : '1px solid rgba(255, 255, 255, 0.14)',
          boxShadow: isLight ? '0 10px 30px rgba(15, 23, 42, 0.16)' : '0 12px 32px rgba(0, 0, 0, 0.52)',
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                'flex size-7 shrink-0 items-center justify-center rounded-lg',
                isLight ? 'bg-blue-500/12 text-blue-600' : 'bg-blue-500/18 text-blue-400',
              )}
              aria-hidden="true"
            >
              <KeyRound className="size-3.5" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-chrome-sm font-semibold">
                {isUpdate ? '更新此站点密码？' : '保存此站点密码？'}
              </p>
              <p className={cn('truncate text-chrome-xs', isLight ? 'text-slate-600' : 'text-slate-400')}>
                {prompt.origin}
              </p>
            </div>
          </div>
          <Button
            size="icon-sm"
            variant="ghost"
            className="size-6 shrink-0 rounded-md text-muted-foreground hover:text-foreground"
            aria-label="本次不保存"
            disabled={pending}
            onClick={() => runAction('password-prompt-dismiss')}
          >
            <X className="size-3.5" />
          </Button>
        </div>

        <div
          className={cn(
            'flex flex-col gap-1 rounded-xl px-3 py-2 text-chrome-sm',
            isLight ? 'bg-slate-900/5 text-slate-800' : 'bg-white/6 text-slate-200',
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className={cn('shrink-0 text-chrome-xs', isLight ? 'text-slate-500' : 'text-slate-400')}>账号</span>
            <span className="truncate font-mono text-chrome-xs">{prompt.username || '未检测到用户名'}</span>
          </div>
          <div
            className={cn(
              'flex items-center gap-1 text-chrome-xs leading-snug',
              isLight ? 'text-slate-600' : 'text-slate-400',
            )}
          >
            <ShieldCheck className="size-3.5 shrink-0 text-emerald-500" aria-hidden="true" />
            <span>将使用系统安全存储加密保存在当前浏览器配置中</span>
          </div>
        </div>

        {error ? (
          <p role="alert" className={cn('break-words text-chrome-xs', isLight ? 'text-red-600' : 'text-red-400')}>
            {error}
          </p>
        ) : null}

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={() => runAction('password-prompt-never')}
            className={cn(
              'shrink-0 cursor-pointer rounded-lg px-2 py-1 text-chrome-xs font-medium transition-colors disabled:opacity-60',
              isLight
                ? 'text-slate-600 hover:bg-slate-900/6 hover:text-slate-900'
                : 'text-slate-400 hover:bg-white/8 hover:text-slate-100',
            )}
          >
            永不保存
          </button>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={pending}
              onClick={() => runAction('password-prompt-dismiss')}
              className={cn(
                'shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-3 py-1 text-chrome-sm font-medium transition-colors disabled:opacity-60',
                isLight
                  ? 'bg-slate-900/6 text-slate-800 hover:bg-slate-900/12'
                  : 'bg-white/10 text-slate-200 hover:bg-white/16',
              )}
            >
              本次不保存
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => runAction('password-prompt-save')}
              className={cn(
                'shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-3 py-1 text-chrome-sm font-medium text-white transition-colors disabled:opacity-60',
                isLight ? 'bg-blue-600 hover:bg-blue-700' : 'bg-blue-500 hover:bg-blue-400',
              )}
            >
              {isUpdate ? '更新' : '保存'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function PasswordAutofillOverlay({
  platform,
  state,
}: {
  platform: BrowserOverlayPlatform
  state: BrowserOverlayState
}) {
  const autofill = state.passwordAutofill
  const cardRef = useRef<HTMLDivElement>(null)
  const requestedSize = useRef({ width: 0, height: 0 })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const isLight = state.theme === 'light'

  useEffect(() => {
    setError('')
    setPending(false)
  }, [autofill?.requestId])

  useEffect(() => {
    if (!autofill) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        void platform.action({ type: 'password-autofill-dismiss', requestId: autofill.requestId }).catch(() => {})
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [platform, autofill])

  const cardWidth = autofill ? Math.max(228, Math.min(340, Math.round(autofill.rect.width || 260))) : 260

  useLayoutEffect(() => {
    const card = cardRef.current
    if (!card || !autofill) return
    const report = () => {
      const rect = card.getBoundingClientRect()
      const width = Math.min(1600, Math.max(220, Math.ceil(Math.max(card.scrollWidth, rect.width) + 8)))
      const height = Math.min(900, Math.max(56, Math.ceil(Math.max(card.scrollHeight, rect.height) + 8)))
      if (requestedSize.current.width === width && requestedSize.current.height === height) return
      requestedSize.current = { width, height }
      void platform.action({ type: 'resize-toolbar', width, height }).catch(() => {})
    }
    report()
    const observer = new ResizeObserver(report)
    observer.observe(card)
    return () => observer.disconnect()
  }, [platform, autofill?.requestId, autofill?.candidates.length, cardWidth, error])

  if (!autofill) return null

  const selectCandidate = (id: string) => {
    if (pending) return
    setPending(true)
    setError('')
    void platform
      .action({ type: 'password-autofill-select', requestId: autofill.requestId, id })
      .catch((cause) => setError(String(cause)))
      .finally(() => setPending(false))
  }

  const dismiss = () => {
    void platform.action({ type: 'password-autofill-dismiss', requestId: autofill.requestId }).catch(() => {})
  }

  return (
    <div className="flex h-full w-full items-start justify-start bg-transparent p-1 text-foreground">
      <div
        ref={cardRef}
        role="region"
        aria-label="自动填充已保存的密码"
        style={{
          width: cardWidth,
          background: isLight ? 'rgba(255, 255, 255, 0.96)' : 'rgba(17, 20, 26, 0.97)',
          color: isLight ? '#0f172a' : '#f1f5f9',
          border: isLight ? '1px solid rgba(15, 23, 42, 0.14)' : '1px solid rgba(255, 255, 255, 0.14)',
          boxShadow: isLight ? '0 10px 28px rgba(15, 23, 42, 0.16)' : '0 12px 30px rgba(0, 0, 0, 0.52)',
        }}
        className="overflow-hidden rounded-xl"
      >
        <div
          className={cn(
            'flex items-center justify-between gap-2 border-b px-3 py-2',
            isLight ? 'border-slate-900/10' : 'border-white/10',
          )}
        >
          <span
            className={cn(
              'flex min-w-0 items-center gap-1 text-chrome-xs',
              isLight ? 'text-slate-600' : 'text-slate-400',
            )}
          >
            <KeyRound className="size-3 shrink-0" aria-hidden="true" />
            <span className="truncate font-medium">选择账号填充</span>
          </span>
          <button
            type="button"
            aria-label="关闭填充建议"
            onClick={dismiss}
            className={cn(
              'flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors',
              isLight
                ? 'text-slate-500 hover:bg-slate-900/8 hover:text-slate-900'
                : 'text-slate-400 hover:bg-white/10 hover:text-slate-100',
            )}
          >
            <X className="size-3" />
          </button>
        </div>

        <div className="max-h-52 overflow-y-auto p-1">
          {autofill.candidates.length ? (
            autofill.candidates.map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                disabled={pending}
                onClick={() => selectCandidate(candidate.id)}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-left transition-colors disabled:opacity-60',
                  isLight
                    ? 'hover:bg-slate-900/6 focus-visible:bg-slate-900/8'
                    : 'hover:bg-white/8 focus-visible:bg-white/10',
                )}
              >
                <KeyRound
                  className={cn('size-3.5 shrink-0', isLight ? 'text-blue-600' : 'text-blue-400')}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-chrome-sm font-medium">{candidate.username || '未设置用户名'}</p>
                  <p className={cn('truncate text-chrome-xs', isLight ? 'text-slate-500' : 'text-slate-400')}>
                    {candidate.origin}
                  </p>
                </div>
              </button>
            ))
          ) : (
            <p className={cn('px-2 py-2 text-center text-chrome-xs', isLight ? 'text-slate-500' : 'text-slate-400')}>
              暂无可填充账号
            </p>
          )}
        </div>

        {error ? (
          <p
            role="alert"
            className={cn(
              'border-t px-3 py-2 text-chrome-xs',
              isLight ? 'border-slate-900/10 text-red-600' : 'border-white/10 text-red-400',
            )}
          >
            {error}
          </p>
        ) : null}
      </div>
    </div>
  )
}

function isImeComposingEvent(event: {
  nativeEvent?: { isComposing?: boolean }
  isComposing?: boolean
  keyCode?: number
}): boolean {
  return Boolean(event.nativeEvent?.isComposing || event.isComposing || event.keyCode === 229)
}

function isMacBrowserPlatform(): boolean {
  if (typeof navigator === 'undefined') return false
  return /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent)
}

function FindOverlay({ platform, state }: { platform: BrowserOverlayPlatform; state: BrowserOverlayState }) {
  const findState = state.find
  const inputRef = useRef<HTMLInputElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const composingRef = useRef(false)
  const pendingQueriesRef = useRef<string[]>([])
  const lastFocusSeqRef = useRef(-1)
  const requestedSizeRef = useRef({ width: 0, height: 0 })
  const [query, setQuery] = useState(findState?.text ?? '')
  const [matchCase, setMatchCase] = useState(Boolean(findState?.matchCase))
  const isMac = isMacBrowserPlatform()
  const reducedMotion = Boolean(state.reducedMotion)

  const viewportWidth = state.viewportWidth ?? 900
  // 与外层 pt-2 pr-3.5 pb-4 pl-3 的透明阴影留白保持一致，视觉贴齐右上角 top-2 right-3.5。
  const paddingX = 26
  const paddingY = 24
  const maxCardWidth = Math.max(174, viewportWidth - paddingX)
  const cardWidth = Math.min(424, maxCardWidth)
  const compactCounter = cardWidth < 352
  const ultraCompact = cardWidth < 260

  // 避免异步 IPC 回显覆盖用户输入中的新文字；仅在无挂起回显或外部重置时同步。
  useEffect(() => {
    if (!findState) return
    if (composingRef.current) return
    const pending = pendingQueriesRef.current
    const idx = pending.indexOf(findState.text)
    if (idx !== -1) {
      pendingQueriesRef.current = pending.slice(idx + 1)
      return
    }
    if (pending.length === 0) {
      setQuery(findState.text)
      setMatchCase(Boolean(findState.matchCase))
    }
  }, [findState?.text, findState?.matchCase])

  useEffect(() => {
    if (!findState) return
    if (findState.focusSeq === lastFocusSeqRef.current) return
    lastFocusSeqRef.current = findState.focusSeq
    requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
  }, [findState?.focusSeq])

  useLayoutEffect(() => {
    const card = cardRef.current
    if (!card || !findState?.open) return
    const report = () => {
      const rect = card.getBoundingClientRect()
      if (rect.height <= 0) return
      // 宽度由 state.viewportWidth 确定性推导，避免 WebContentsView 初始隐藏或窄视口时
      // 读取到被压缩后的 rect.width 而形成缩小死锁。
      const width = Math.min(1600, Math.max(200, Math.ceil(cardWidth + paddingX)))
      const measuredHeight = Math.max(card.offsetHeight, Math.ceil(rect.height))
      const height = Math.min(900, Math.max(66, measuredHeight + paddingY))
      if (requestedSizeRef.current.width === width && requestedSizeRef.current.height === height) return
      requestedSizeRef.current = { width, height }
      void platform.action({ type: 'resize-toolbar', width, height }).catch(() => {})
    }
    report()
    const observer = new ResizeObserver(report)
    observer.observe(card)
    return () => observer.disconnect()
  }, [platform, findState?.open, cardWidth, paddingX, paddingY])

  const sendQuery = (nextText: string, nextMatchCase = matchCase) => {
    pendingQueriesRef.current.push(nextText)
    void platform.action({ type: 'find-query', text: nextText, matchCase: nextMatchCase }).catch(() => {})
  }

  const toggleMatchCase = () => {
    const next = !matchCase
    setMatchCase(next)
    if (query) sendQuery(query, next)
    else void platform.action({ type: 'find-query', text: '', matchCase: next }).catch(() => {})
    inputRef.current?.focus()
  }

  const step = (forward: boolean) => {
    if (!query) return
    void platform.action({ type: 'find-step', forward }).catch(() => {})
  }

  const close = () => {
    pendingQueriesRef.current = []
    void platform.action({ type: 'find-close' }).catch(() => {})
  }

  const actionsRef = useRef({ toggleMatchCase, step, close })
  actionsRef.current = { toggleMatchCase, step, close }

  useEffect(() => {
    if (!findState?.open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (composingRef.current || isImeComposingEvent(event)) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        actionsRef.current.close()
        return
      }
      const mod = event.ctrlKey || event.metaKey
      const lowerKey = event.key.toLowerCase()
      if (mod && !event.shiftKey && !event.altKey && lowerKey === 'f') {
        event.preventDefault()
        event.stopPropagation()
        inputRef.current?.focus()
        inputRef.current?.select()
        return
      }
      if ((mod && !event.altKey && lowerKey === 'g') || event.key === 'F3') {
        event.preventDefault()
        event.stopPropagation()
        actionsRef.current.step(!event.shiftKey)
        return
      }
      const isMatchCaseShortcut = isMac
        ? event.altKey && event.metaKey && !event.ctrlKey && !event.shiftKey && event.code === 'KeyC'
        : event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.code === 'KeyC'
      if (isMatchCaseShortcut) {
        event.preventDefault()
        event.stopPropagation()
        actionsRef.current.toggleMatchCase()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [findState?.open, isMac])

  if (!findState || !findState.open) return null

  const hasQuery = query.length > 0
  const syncedQuery = findState.text === query && findState.matchCase === matchCase
  const searching = hasQuery && (!syncedQuery || Boolean(findState.searching))
  const matches = syncedQuery ? findState.matches : 0
  const active = syncedQuery ? findState.active : 0
  const hasMatches = matches > 0
  const noResults = hasQuery && !searching && !hasMatches
  const statusText = !hasQuery
    ? ''
    : searching
      ? '查找中…'
      : hasMatches
        ? compactCounter
          ? `${active}/${matches}`
          : `第 ${active} 项，共 ${matches} 项`
        : '无结果'

  const actionBtnClass = cn('shrink-0 text-muted-foreground hover:text-foreground', ultraCompact ? 'size-5' : 'size-6')

  return (
    <div className="flex h-full w-full items-start justify-end bg-transparent pt-2 pr-3 pb-4 pl-3 text-popover-foreground">
      <div
        ref={cardRef}
        data-browser-find-bar="true"
        role="search"
        aria-label="在页面中查找"
        style={{ width: cardWidth, ...(reducedMotion ? { animation: 'none' } : {}) }}
        className={cn(
          'file-find-floating flex items-center overflow-hidden rounded-xl border border-border/80 bg-popover/95 py-2 text-popover-foreground shadow-lg backdrop-blur-sm',
          ultraCompact ? 'gap-1 px-2' : 'gap-1 px-2',
        )}
      >
        <div className="relative flex min-w-0 flex-1 items-center rounded-md border border-input bg-background/90 transition-colors focus-within:border-ring focus-within:ring-1 focus-within:ring-ring/35">
          <input
            ref={inputRef}
            type="text"
            aria-label="在页面中查找"
            placeholder="在页面中查找"
            spellCheck={false}
            autoComplete="off"
            maxLength={1000}
            value={query}
            onCompositionStart={() => {
              composingRef.current = true
            }}
            onCompositionEnd={(event) => {
              composingRef.current = false
              const committed = event.currentTarget.value
              setQuery(committed)
              sendQuery(committed, matchCase)
            }}
            onChange={(event) => {
              const next = event.target.value
              setQuery(next)
              if (!composingRef.current) sendQuery(next, matchCase)
            }}
            onKeyDown={(event) => {
              if (composingRef.current || isImeComposingEvent(event)) return
              if (event.key === 'Enter') {
                event.preventDefault()
                event.stopPropagation()
                step(!event.shiftKey)
              }
            }}
            className="h-[26px] min-w-0 flex-1 bg-transparent pr-7 pl-2 text-chrome-sm text-foreground placeholder:text-muted-foreground/75 focus:outline-none"
          />
          <button
            type="button"
            aria-label="区分大小写"
            aria-pressed={matchCase}
            title={isMac ? '区分大小写 (⌥⌘C)' : '区分大小写 (Alt+C)'}
            onClick={toggleMatchCase}
            className={cn(
              'absolute right-0.5 inline-flex size-[22px] cursor-pointer items-center justify-center rounded border border-transparent transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
              matchCase
                ? 'border-primary/35 bg-primary/18 text-primary'
                : 'text-muted-foreground hover:bg-secondary/80 hover:text-foreground',
            )}
          >
            <CaseSensitive className="size-3.5" />
          </button>
        </div>

        <span
          role="status"
          aria-live="polite"
          className={cn(
            'shrink-0 select-none whitespace-nowrap text-right text-chrome-xs tabular-nums',
            ultraCompact
              ? statusText
                ? 'min-w-0 px-1'
                : 'min-w-0 px-0'
              : compactCounter
                ? 'min-w-[2.5rem] px-1'
                : 'min-w-[5.5rem] px-1',
            noResults ? 'font-medium text-destructive' : 'text-muted-foreground',
          )}
        >
          {statusText}
        </span>

        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="上一个匹配项"
          aria-keyshortcuts="Shift+Enter"
          title="上一个匹配项 (⇧Enter)"
          disabled={!hasQuery || !hasMatches}
          onClick={() => step(false)}
          className={actionBtnClass}
        >
          <ArrowUp className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="下一个匹配项"
          aria-keyshortcuts="Enter"
          title="下一个匹配项 (Enter)"
          disabled={!hasQuery || !hasMatches}
          onClick={() => step(true)}
          className={actionBtnClass}
        >
          <ArrowDown className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="关闭查找"
          aria-keyshortcuts="Escape"
          title="关闭 (Esc)"
          onClick={close}
          className={actionBtnClass}
        >
          <X className="size-3.5" />
        </Button>
      </div>
    </div>
  )
}
