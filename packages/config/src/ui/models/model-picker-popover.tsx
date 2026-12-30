import * as React from 'react'
import { Brain, Check, ChevronLeft, ChevronRight, RotateCcw, Search, X, Zap } from 'lucide-react'
import {
  modelSessionThinkingLevels,
  modelThinkingLevels,
  resolveModelThinkingLevel,
  resolveSessionThinkingLevel,
  type PiModel,
  type SessionThinkingLevel,
  type ServiceTier,
  type ThinkingLevel,
} from '@pi-meme/contracts/pi'
import { Popover, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { Input } from '@pi-meme/ui/components/ui/input'
import { useDelayedFlag } from '@pi-meme/ui/lib/use-delayed-flag'
import { cn } from '@pi-meme/ui/lib/utils'
import { THINKING_LEVEL_LABELS } from './thinking-config'
import './model-picker-popover.css'

type SparkleProfile = {
  count: number
  speedPxPerSec: number
  sizeScale: number
  glowBlur: number
}

// 常规模式（未开启 Fast）下，思考强度从低到高递进的粒子流配置
const BASE_SPARKLE_PROFILES: Record<SessionThinkingLevel, SparkleProfile> = {
  off: { count: 3, speedPxPerSec: 20, sizeScale: 0.82, glowBlur: 2.5 },
  minimal: { count: 4, speedPxPerSec: 28, sizeScale: 0.88, glowBlur: 3 },
  low: { count: 5, speedPxPerSec: 38, sizeScale: 0.92, glowBlur: 3.5 },
  medium: { count: 7, speedPxPerSec: 52, sizeScale: 0.96, glowBlur: 4 },
  high: { count: 8, speedPxPerSec: 68, sizeScale: 1, glowBlur: 4.5 },
  xhigh: { count: 10, speedPxPerSec: 82, sizeScale: 1.02, glowBlur: 4.8 },
  max: { count: 11, speedPxPerSec: 96, sizeScale: 1.04, glowBlur: 5 },
  ultra: { count: 12, speedPxPerSec: 108, sizeScale: 1.05, glowBlur: 5 },
}

// Fast 开启时，粒子流更密集且流动速度随思考强度显著递进
const FAST_SPARKLE_PROFILES: Record<SessionThinkingLevel, SparkleProfile> = {
  off: { count: 4, speedPxPerSec: 26, sizeScale: 0.85, glowBlur: 3 },
  minimal: { count: 5, speedPxPerSec: 36, sizeScale: 0.88, glowBlur: 3.5 },
  low: { count: 6, speedPxPerSec: 54, sizeScale: 0.94, glowBlur: 4 },
  medium: { count: 8, speedPxPerSec: 78, sizeScale: 1, glowBlur: 4.5 },
  high: { count: 10, speedPxPerSec: 110, sizeScale: 1.05, glowBlur: 5 },
  xhigh: { count: 12, speedPxPerSec: 148, sizeScale: 1.08, glowBlur: 5.5 },
  max: { count: 14, speedPxPerSec: 190, sizeScale: 1.12, glowBlur: 6 },
  ultra: { count: 16, speedPxPerSec: 232, sizeScale: 1.15, glowBlur: 6.5 },
}

// [top%, baseSizePx, phase(0~1), speedScale, driftYPx, opacity]
const SPARKLE_SPECS: readonly (readonly [number, number, number, number, number, number])[] = [
  [30, 2.4, 0.12, 1.12, -1.6, 0.9],
  [68, 1.8, 0.58, 0.86, 1.8, 0.72],
  [46, 2.8, 0.34, 1.2, -1.2, 0.95],
  [78, 1.6, 0.81, 0.82, -1.4, 0.65],
  [22, 2.2, 0.47, 1.04, 1.5, 0.84],
  [58, 2.6, 0.93, 1.15, -1.8, 0.88],
  [36, 1.7, 0.23, 0.88, 1.6, 0.68],
  [72, 2.5, 0.69, 1.1, -1.5, 0.86],
  [24, 3.0, 0.05, 1.24, 1.2, 0.96],
  [52, 1.9, 0.41, 0.92, -2.0, 0.75],
  [82, 2.2, 0.18, 1.02, -1.2, 0.8],
  [38, 2.7, 0.76, 1.18, 1.7, 0.92],
  [64, 1.6, 0.29, 0.84, 1.4, 0.64],
  [18, 2.4, 0.88, 1.14, 1.8, 0.88],
  [48, 3.1, 0.63, 1.26, -1.6, 0.96],
  [74, 2.0, 0.09, 0.96, -1.8, 0.78],
  [28, 1.7, 0.52, 0.85, 1.5, 0.68],
  [60, 2.6, 0.97, 1.22, -1.3, 0.9],
]

const KNOWN_PROVIDER_LABELS: Record<string, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  deepseek: 'DeepSeek',
  ollama: 'Ollama',
  openrouter: 'OpenRouter',
  'github-copilot': 'GitHub Copilot',
}

function formatProviderName(provider?: string): string {
  if (!provider) return '默认'
  const normalized = provider.toLowerCase()
  if (KNOWN_PROVIDER_LABELS[normalized]) {
    return KNOWN_PROVIDER_LABELS[normalized]
  }
  return provider.charAt(0).toUpperCase() + provider.slice(1)
}

export type ModelPickerPopoverProps = {
  mobile?: boolean
  models: PiModel[]
  currentModel?: PiModel
  defaultModel?: PiModel | null
  thinkingLevel?: SessionThinkingLevel
  defaultThinkingLevel?: ThinkingLevel | null
  /** 仅聊天输入框开放 Ultra；模型默认、定时任务等配置继续使用原生档位。 */
  allowUltra?: boolean
  serviceTier?: ServiceTier
  onSelectServiceTier?: (tier: ServiceTier) => void
  onResetDefaults?: () => void
  onOpen?: () => void
  nextMessageSpeed?: boolean
  disabled: boolean
  busy?: boolean
  active?: boolean
  openModelsVersion?: number
  onSelectModel: (model: PiModel) => void
  onSelectThinkingLevel: (level: SessionThinkingLevel) => void
}

type SliderGesture = {
  pointerId: number
  left: number
  width: number
  offset: number
  startX: number
  dragging: boolean
}

export function ModelPickerPopover({
  mobile = false,
  models,
  currentModel,
  defaultModel,
  thinkingLevel = 'medium',
  defaultThinkingLevel,
  serviceTier = 'inherit',
  nextMessageSpeed,
  onSelectServiceTier,
  onResetDefaults,
  onOpen,
  allowUltra = false,
  disabled,
  busy = false,
  active = true,
  openModelsVersion,
  onSelectModel,
  onSelectThinkingLevel,
}: ModelPickerPopoverProps) {
  const [open, setOpen] = React.useState(false)
  const [view, setView] = React.useState<'thinking' | 'models'>('thinking')
  const [query, setQuery] = React.useState('')
  const [showSearch, setShowSearch] = React.useState(false)

  const [dragRatio, setDragRatio] = React.useState<number | null>(null)
  const isDragging = dragRatio !== null
  const showDisabled = useDelayedFlag(Boolean(disabled))

  const modelKey = (m: PiModel) => `${m.provider}:${m.id}`

  const selectedModel =
    models.find((model) => model.provider === currentModel?.provider && model.id === currentModel.id) ?? currentModel
  const resolvedDefaultModel = React.useMemo(() => {
    if (!defaultModel) return undefined
    return models.find((model) => model.provider === defaultModel.provider && model.id === defaultModel.id)
  }, [defaultModel, models])

  const supportsFastMode = Boolean(selectedModel?.supportsFastMode)
  const canToggleFast = Boolean(onSelectServiceTier && (supportsFastMode || serviceTier !== 'inherit'))
  const showFast = Boolean(
    onSelectServiceTier &&
    supportsFastMode &&
    (serviceTier === 'fast' || (serviceTier === 'inherit' && selectedModel?.defaultServiceTier === 'fast')),
  )

  const activeLevels: readonly SessionThinkingLevel[] = allowUltra
    ? modelSessionThinkingLevels(selectedModel)
    : modelThinkingLevels(selectedModel)
  const openMobileModelList = mobile && activeLevels.length <= 1 && !canToggleFast
  const resolvedCurrentLevel = allowUltra
    ? resolveSessionThinkingLevel(selectedModel, thinkingLevel)
    : resolveModelThinkingLevel(selectedModel, thinkingLevel)
  const currentIndex = Math.max(0, activeLevels.indexOf(resolvedCurrentLevel))

  // 离散步进比例
  const stepRatio = activeLevels.length > 1 ? currentIndex / (activeLevels.length - 1) : 0.5
  // 渲染时使用的实际比例（拖拽时连续跟随手指，松手吸附到档位）
  const activeRatio = dragRatio ?? stepRatio

  // 实时根据 activeRatio 计算当前高亮的档位索引（用于拖拽时上方文字和刻度实时高亮）
  const activeIndex =
    dragRatio !== null
      ? Math.max(0, Math.min(activeLevels.length - 1, Math.round(dragRatio * (activeLevels.length - 1))))
      : currentIndex

  const activeLevel = activeLevels[activeIndex] || thinkingLevel
  const currentLevelLabel = THINKING_LEVEL_LABELS[activeLevel] || '中'
  const isUltra = activeLevel === 'ultra'
  const showSparkles = activeLevels.length > 1 && (showFast || activeLevel !== 'off')

  // 用离散档位比例估算轨道距离，避免拖拽期间每帧改写 animationDuration 引起抖动
  const activeStepRatio = activeLevels.length > 1 ? activeIndex / (activeLevels.length - 1) : 0.5
  const sparkles = React.useMemo(() => {
    if (!showSparkles) return []
    const profile = showFast ? FAST_SPARKLE_PROFILES[activeLevel] : BASE_SPARKLE_PROFILES[activeLevel]
    const travelDistancePx = Math.max(24, activeStepRatio * 200)
    return SPARKLE_SPECS.slice(0, profile.count).map(([top, baseSize, phase, speedScale, driftY, opacity]) => {
      const duration = Number((travelDistancePx / (profile.speedPxPerSec * speedScale)).toFixed(2))
      const delay = Number((-phase * duration).toFixed(2))
      const size = Number((baseSize * profile.sizeScale).toFixed(2))
      const staticX = Math.round(10 + (1 - phase) * 76)
      return {
        top,
        size,
        duration,
        delay,
        driftY,
        opacity,
        glowBlur: profile.glowBlur,
        staticX,
      }
    })
  }, [showSparkles, showFast, activeLevel, activeStepRatio])

  const choices = React.useMemo(() => {
    if (!currentModel) return models
    if (!models.some((m) => modelKey(m) === modelKey(currentModel))) {
      return [currentModel, ...models]
    }
    return models
  }, [models, currentModel])

  const search = query.trim().toLocaleLowerCase()
  const groups = React.useMemo(() => {
    const map = new Map<string, PiModel[]>()
    for (const model of choices) {
      if (
        search &&
        ![model.name, model.id, model.provider].some((value) => value?.toLocaleLowerCase().includes(search))
      )
        continue
      const provider = model.provider || 'default'
      const list = map.get(provider)
      if (list) {
        list.push(model)
      } else {
        map.set(provider, [model])
      }
    }
    return Array.from(map.entries(), ([provider, items]) => {
      const labelCounts = new Map<string, number>()
      for (const model of items) {
        const label = model.name || model.id
        labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1)
      }
      return { provider, name: formatProviderName(provider), models: items, labelCounts }
    })
  }, [choices, search])

  const modelName = selectedModel?.name || currentModel?.name || selectedModel?.id
  const displayName = modelName || '选择模型'

  // 重置目标与是否已处于默认状态
  const resetTargetModel = resolvedDefaultModel ?? selectedModel
  const resetTargetThinking = resolveModelThinkingLevel(resetTargetModel, defaultThinkingLevel ?? 'medium')
  const isDefaultModel =
    !resolvedDefaultModel || (selectedModel !== undefined && modelKey(selectedModel) === modelKey(resolvedDefaultModel))
  const isDefaultThinking = activeLevels.length <= 1 || resolvedCurrentLevel === resetTargetThinking
  const isDefaultServiceTier = !onSelectServiceTier || serviceTier === 'inherit'
  const isAtDefault = isDefaultModel && isDefaultThinking && isDefaultServiceTier

  // 处理滑块拖动或点击
  const trackRef = React.useRef<HTMLDivElement>(null)
  const thumbRef = React.useRef<HTMLDivElement>(null)
  const gestureRef = React.useRef<SliderGesture | null>(null)

  const getPointerRatio = (clientX: number, gesture: SliderGesture) =>
    Math.max(0, Math.min(1, (clientX - gesture.left - gesture.offset) / gesture.width))

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || busy || activeLevels.length <= 1 || event.button !== 0 || gestureRef.current) return
    const track = trackRef.current?.getBoundingClientRect()
    const thumb = thumbRef.current?.getBoundingClientRect()
    const thumbInset = mobile ? 14 : 12
    const minTrackWidth = thumbInset * 2
    if (!track || !thumb || track.width <= minTrackWidth) return
    const onThumb = event.clientX >= thumb.left && event.clientX <= thumb.right
    const gesture: SliderGesture = {
      pointerId: event.pointerId,
      left: track.left + thumbInset,
      width: track.width - minTrackWidth,
      offset: onThumb ? event.clientX - (thumb.left + thumb.width / 2) : 0,
      startX: event.clientX,
      dragging: onThumb,
    }
    gestureRef.current = gesture
    event.preventDefault()
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    if (onThumb) setDragRatio(getPointerRatio(event.clientX, gesture))
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId || disabled || busy) return
    if (!gesture.dragging && Math.abs(event.clientX - gesture.startX) < 3) return
    gesture.dragging = true
    setDragRatio(getPointerRatio(event.clientX, gesture))
  }

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return
    gestureRef.current = null
    setDragRatio(null)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    if (disabled || busy || activeLevels.length <= 1) return
    const ratio = getPointerRatio(event.clientX, gesture)
    const targetIndex = Math.round(ratio * (activeLevels.length - 1))
    const nextLevel = activeLevels[targetIndex] || thinkingLevel
    if (nextLevel !== thinkingLevel) {
      onSelectThinkingLevel(nextLevel)
    }
  }

  const handlePointerCancel = (event: React.PointerEvent<HTMLDivElement>) => {
    if (gestureRef.current?.pointerId !== event.pointerId) return
    gestureRef.current = null
    setDragRatio(null)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled || busy || activeLevels.length <= 1) return
    let nextIndex = currentIndex
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault()
      nextIndex = Math.min(activeLevels.length - 1, currentIndex + 1)
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault()
      nextIndex = Math.max(0, currentIndex - 1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      nextIndex = 0
    } else if (event.key === 'End') {
      event.preventDefault()
      nextIndex = activeLevels.length - 1
    } else {
      return
    }
    const nextLevel = activeLevels[nextIndex]
    if (nextLevel && nextLevel !== thinkingLevel) {
      onSelectThinkingLevel(nextLevel)
    }
  }

  const handleResetDefaults = () => {
    if (disabled || busy || isAtDefault) return
    if (onResetDefaults) {
      onResetDefaults()
      return
    }
    if (resolvedDefaultModel && !isDefaultModel) {
      onSelectModel(resolvedDefaultModel)
    }
    if (resolvedCurrentLevel !== resetTargetThinking) {
      onSelectThinkingLevel(resetTargetThinking)
    }
    if (onSelectServiceTier && serviceTier !== 'inherit') {
      onSelectServiceTier('inherit')
    }
  }

  // 快速模式二态开关（开 / 关）
  const handleToggleFastMode = () => {
    if (disabled || busy || !onSelectServiceTier) return
    if (!supportsFastMode) {
      if (serviceTier !== 'inherit') onSelectServiceTier('inherit')
      return
    }
    if (showFast) {
      onSelectServiceTier(selectedModel?.defaultServiceTier === 'fast' ? 'standard' : 'inherit')
    } else {
      onSelectServiceTier('fast')
    }
  }

  const fastAriaLabel = !supportsFastMode
    ? serviceTier !== 'inherit'
      ? '恢复默认 Fast 设置'
      : '当前模型不支持 Fast 模式'
    : nextMessageSpeed
      ? showFast
        ? '关闭下一条消息的 Fast 模式'
        : '开启下一条消息的 Fast 模式'
      : showFast
        ? '关闭 Fast 模式'
        : '开启 Fast 模式'

  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const contentRef = React.useRef<HTMLDivElement>(null)
  const closedByOutsidePointer = React.useRef(false)
  React.useEffect(() => {
    if (!active || !open) return
    const ownerDocument = triggerRef.current?.ownerDocument
    if (!ownerDocument) return
    const dismissOutside = (event: PointerEvent) => {
      const path = event.composedPath()
      if (
        (triggerRef.current && path.includes(triggerRef.current)) ||
        (contentRef.current && path.includes(contentRef.current))
      )
        return
      closedByOutsidePointer.current = true
      gestureRef.current = null
      setDragRatio(null)
      setOpen(false)
    }
    ownerDocument.addEventListener('pointerdown', dismissOutside, true)
    return () => ownerDocument.removeEventListener('pointerdown', dismissOutside, true)
  }, [active, open])

  // 挂载时以当前版本为基线，避免重新挂载时重放历史打开请求。
  const handledOpenModelsVersion = React.useRef(openModelsVersion)
  React.useEffect(() => {
    const requested = openModelsVersion !== handledOpenModelsVersion.current
    handledOpenModelsVersion.current = openModelsVersion
    if (!active) {
      gestureRef.current = null
      setDragRatio(null)
      setOpen(false)
      return
    }
    if (requested && openModelsVersion && openModelsVersion > 0 && !disabled && !busy) {
      closedByOutsidePointer.current = false
      setView('models')
      setQuery('')
      setShowSearch(false)
      onOpen?.()
      setOpen(true)
    }
  }, [active, openModelsVersion, disabled, busy, onOpen])

  // 切页时连同 Portal 立即卸载，避免退场动画继续跟随已经隐藏的触发器定位。
  if (!active) return null

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        gestureRef.current = null
        setDragRatio(null)
        if (nextOpen) {
          closedByOutsidePointer.current = false
          setQuery('')
          setShowSearch(false)
          setView(openMobileModelList ? 'models' : 'thinking')
          onOpen?.()
        }
        setOpen(nextOpen)
      }}
    >
      <PopoverTrigger asChild>
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          aria-busy={busy || undefined}
          aria-label={
            modelName
              ? `${modelName}${activeLevels.length > 1 ? `，思考强度 ${currentLevelLabel}` : ''}${showFast ? '，Fast 已开启' : ''}，打开模型设置`
              : '选择模型与思考强度'
          }
          data-thinking-level={activeLevel}
          className={cn(
            'model-picker-trigger inline-flex min-w-0 max-w-full whitespace-nowrap items-center justify-center select-none cursor-pointer transition-colors',
            mobile
              ? 'h-9 w-auto gap-1 rounded-full bg-transparent px-3 text-[13px] font-normal text-foreground/85 hover:bg-secondary/60 active:bg-secondary/75'
              : 'size-6 rounded-md bg-transparent p-0 text-muted-foreground hover:bg-secondary/60 hover:text-foreground data-[state=open]:bg-secondary/60 data-[state=open]:text-foreground @min-[500px]:h-6 @min-[500px]:w-auto @min-[500px]:gap-1 @min-[500px]:px-2 @min-[500px]:text-[length:var(--text-chrome-sm)] @min-[500px]:font-normal',
            disabled && 'cursor-pointer',
            showDisabled && 'cursor-not-allowed opacity-60',
            open && mobile && 'bg-secondary text-foreground',
          )}
        >
          {mobile ? (
            <div className="flex min-w-0 max-w-[185px] items-center gap-1">
              {showFast && <Zap aria-hidden className="size-3.5 shrink-0 fill-current text-foreground" />}
              <span className="min-w-0 truncate">{displayName}</span>
              {activeLevels.length > 1 && (
                <span className="model-picker-trigger-accent shrink-0 text-xs text-muted-foreground/80">
                  {currentLevelLabel}
                </span>
              )}
            </div>
          ) : (
            <>
              <Brain
                aria-hidden
                className="model-picker-trigger-accent size-6 shrink-0 p-1 text-current @min-[500px]:hidden"
              />
              <div className="hidden min-w-0 max-w-[200px] items-center gap-1 @min-[500px]:inline-flex">
                {showFast && <Zap aria-hidden className="size-3 shrink-0 fill-current text-foreground" />}
                <span className="min-w-0 truncate">{displayName}</span>
                {activeLevels.length > 1 && (
                  <span className="model-picker-trigger-accent shrink-0 text-[length:var(--text-chrome-xs)] text-muted-foreground/80">
                    {currentLevelLabel}
                  </span>
                )}
              </div>
            </>
          )}
        </button>
      </PopoverTrigger>

      <PopoverContent
        ref={contentRef}
        onCloseAutoFocus={(event) => {
          if (closedByOutsidePointer.current || !triggerRef.current?.isConnected) event.preventDefault()
        }}
        side="top"
        align="end"
        sideOffset={8}
        collisionPadding={12}
        avoidCollisions={true}
        className={cn(
          'flex max-w-[calc(100vw-24px)] flex-col rounded-xl border-border/80 bg-popover p-2 shadow-xl select-none',
          mobile ? 'w-[min(calc(100vw-28px),340px)]' : 'w-[264px]',
        )}
      >
        {view === 'thinking' ? (
          <div
            className="model-picker-panel flex flex-col gap-2 select-none"
            data-thinking-level={activeLevel}
            data-fast-mode={showFast ? 'on' : 'off'}
          >
            {/* 顶栏三栏：左闪电开关、中思考等级与模型入口、右重置按钮 */}
            <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
              {onSelectServiceTier ? (
                <button
                  type="button"
                  role="switch"
                  aria-checked={showFast}
                  aria-label={fastAriaLabel}
                  disabled={disabled || busy || !canToggleFast}
                  onClick={handleToggleFastMode}
                  data-fast-active={showFast ? 'true' : 'false'}
                  className={cn(
                    'model-picker-fast-btn inline-flex shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors cursor-pointer enabled:hover:bg-secondary/70 enabled:hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-35',
                    mobile ? 'size-9' : 'size-7',
                  )}
                >
                  <Zap aria-hidden className={cn('size-3.5', showFast && 'fill-current')} />
                </button>
              ) : (
                <span aria-hidden className={mobile ? 'size-9 shrink-0' : 'size-7 shrink-0'} />
              )}

              <div className="flex min-w-0 flex-col items-center justify-center text-center">
                {activeLevels.length > 1 ? (
                  <>
                    <span className="model-picker-level-label text-[length:var(--text-chrome-base)] font-medium leading-tight">
                      {currentLevelLabel}
                    </span>
                    <button
                      type="button"
                      autoFocus
                      onClick={() => setView('models')}
                      aria-label={modelName ? `${modelName}，切换模型` : '选择模型'}
                      className={cn(
                        'inline-flex max-w-full items-center justify-center gap-1 rounded-md px-2 py-0.5 text-[length:var(--text-chrome-sm)] leading-tight text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        mobile && 'min-h-8 text-[13px]',
                      )}
                    >
                      <span className="min-w-0 truncate">{displayName}</span>
                      <ChevronRight aria-hidden className="size-3 shrink-0 opacity-75" />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setView('models')}
                    aria-label={modelName ? `${modelName}，切换模型` : '选择模型'}
                    className={cn(
                      'inline-flex max-w-full items-center justify-center gap-1 rounded-lg px-2 py-1 text-[length:var(--text-chrome-sm)] leading-tight text-foreground transition-colors hover:bg-secondary/60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      mobile && 'min-h-9',
                    )}
                  >
                    <span className="min-w-0 truncate">{displayName}</span>
                    <ChevronRight aria-hidden className="size-3 shrink-0 text-muted-foreground" />
                  </button>
                )}
              </div>

              <div className="model-picker-reset-wrap relative shrink-0">
                <button
                  type="button"
                  onClick={handleResetDefaults}
                  disabled={disabled || busy || isAtDefault}
                  aria-label="重置为默认"
                  className={cn(
                    'model-picker-reset-btn inline-flex items-center justify-center rounded-lg text-muted-foreground transition-colors cursor-pointer enabled:hover:bg-secondary/70 enabled:hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-35',
                    mobile ? 'size-9' : 'size-7',
                  )}
                >
                  <RotateCcw aria-hidden className="size-3.5" />
                </button>
                <span
                  aria-hidden="true"
                  className="model-picker-reset-hint pointer-events-none absolute right-0 bottom-full z-30 mb-1 whitespace-nowrap rounded-lg px-2 py-1 text-[length:var(--text-chrome-xs)] font-medium shadow-md"
                >
                  重置为默认
                </span>
              </div>
            </div>

            {/* 步进滑块：全圆角胶囊轨道 + 内嵌白球 Thumb */}
            {activeLevels.length > 1 && (
              <div>
                <div
                  ref={trackRef}
                  role="slider"
                  aria-label="思考强度滑块"
                  aria-valuemin={0}
                  aria-valuemax={activeLevels.length - 1}
                  aria-valuenow={activeIndex}
                  aria-valuetext={currentLevelLabel}
                  aria-disabled={disabled || busy}
                  tabIndex={0}
                  onKeyDown={handleKeyDown}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerCancel}
                  onLostPointerCapture={() => {
                    if (!gestureRef.current) return
                    gestureRef.current = null
                    setDragRatio(null)
                  }}
                  className={cn(
                    'relative flex w-full items-center cursor-pointer touch-none select-none outline-none focus-visible:ring-2 rounded-full',
                    mobile ? 'py-2' : 'py-1',
                  )}
                >
                  {/* 轨道层：桌面高 24px（中心距边 12px），移动高 28px（中心距边 14px） */}
                  <div
                    className={cn(
                      'model-picker-track relative flex w-full items-center rounded-full',
                      mobile ? 'h-7' : 'h-6',
                    )}
                  >
                    {/* 填充胶囊包裹内嵌白球 */}
                    <div
                      className={cn(
                        'model-picker-track-fill absolute left-0 top-0 bottom-0 rounded-full',
                        isDragging
                          ? 'transition-none'
                          : 'transition-[width] duration-150 ease-out motion-reduce:transition-none',
                      )}
                      style={{
                        width: mobile
                          ? `calc(28px + ${activeRatio} * (100% - 28px))`
                          : `calc(24px + ${activeRatio} * (100% - 24px))`,
                      }}
                    >
                      {isUltra && <span aria-hidden="true" className="model-picker-ultra-fill" />}
                      {showSparkles && (
                        <span aria-hidden="true" className="model-picker-sparkle-layer">
                          {sparkles.map((sparkle, index) => (
                            <span
                              key={index}
                              className="model-picker-sparkle-lane"
                              style={
                                {
                                  '--sparkle-duration': `${sparkle.duration}s`,
                                  '--sparkle-delay': `${sparkle.delay}s`,
                                } as React.CSSProperties
                              }
                            >
                              <span
                                className="model-picker-sparkle"
                                style={
                                  {
                                    top: `${sparkle.top}%`,
                                    width: `${sparkle.size}px`,
                                    height: `${sparkle.size}px`,
                                    '--sparkle-duration': `${sparkle.duration}s`,
                                    '--sparkle-delay': `${sparkle.delay}s`,
                                    '--sparkle-drift-y': `${sparkle.driftY}px`,
                                    '--sparkle-opacity': sparkle.opacity,
                                    '--sparkle-glow-blur': `${sparkle.glowBlur}px`,
                                    '--sparkle-static-x': `${sparkle.staticX}%`,
                                  } as React.CSSProperties
                                }
                              />
                            </span>
                          ))}
                        </span>
                      )}
                      <div
                        ref={thumbRef}
                        className={cn(
                          'pointer-events-none absolute right-1 top-1 z-20 rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,0.28),0_0_1px_rgba(0,0,0,0.12)]',
                          mobile ? 'size-5' : 'size-4',
                        )}
                      />
                    </div>

                    {/* 各档位刻度点（与圆球停靠中心完全重合） */}
                    {activeLevels.map((lvl, index) => {
                      const r = activeLevels.length > 1 ? index / (activeLevels.length - 1) : 0.5
                      const isCurrent = index === activeIndex
                      const isPassed = index < activeIndex
                      return (
                        <div
                          key={lvl}
                          style={{
                            left: mobile ? `calc(14px + ${r} * (100% - 28px))` : `calc(12px + ${r} * (100% - 24px))`,
                          }}
                          className={cn(
                            'pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 size-1 rounded-full transition-colors duration-150',
                            isCurrent || (isPassed && showSparkles)
                              ? 'opacity-0'
                              : isPassed
                                ? 'model-picker-dot-passed'
                                : 'model-picker-dot-remaining',
                          )}
                        />
                      )
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* 选择模型面板 */
          <div className="flex min-h-0 flex-col gap-1 select-none">
            <div className="flex min-h-6 items-center justify-between gap-2 px-1">
              <div className="flex min-w-0 flex-1 items-center gap-1">
                {!openMobileModelList && (
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setView('thinking')}
                    aria-label="返回模型设置"
                    className="-ml-1 shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ChevronLeft className="size-3.5" />
                  </button>
                )}
                <span className="min-w-0 truncate text-[length:var(--text-chrome-xs)] font-medium leading-tight text-muted-foreground">
                  选择模型
                </span>
              </div>
              {choices.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowSearch((prev) => !prev)}
                  aria-label="搜索模型"
                  className={cn(
                    'shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    (showSearch || query) && 'bg-secondary/60 text-foreground',
                  )}
                >
                  <Search className="size-3.5" />
                </button>
              )}
            </div>

            {(showSearch || query) && (
              <div className="relative shrink-0">
                <Search className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label="搜索模型"
                  placeholder="搜索模型..."
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className={cn(
                    'rounded-lg bg-secondary/30 pr-7 pl-7 focus-visible:ring-1 focus-visible:ring-ring',
                    mobile ? 'h-9 text-base' : 'h-7 text-[length:var(--text-chrome-sm)]',
                  )}
                  autoFocus={!mobile}
                />
                {query && (
                  <button
                    type="button"
                    aria-label="清空模型搜索"
                    onClick={() => setQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
            )}

            <div
              role="region"
              aria-label="可用模型"
              tabIndex={0}
              className="flex min-h-0 max-h-[min(17rem,var(--radix-popover-content-available-height,calc(100dvh-160px)))] flex-col gap-0 overflow-y-auto overscroll-contain outline-none"
            >
              {resolvedDefaultModel && !search && (
                <div className="mb-1 border-b border-border/60 pb-1">
                  <button
                    type="button"
                    disabled={disabled || busy}
                    onClick={() => {
                      setOpen(false)
                      onSelectModel(resolvedDefaultModel)
                    }}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left transition-colors cursor-pointer text-foreground hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                      mobile ? 'min-h-11' : 'min-h-7',
                    )}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <span className="shrink-0 whitespace-nowrap text-[length:var(--text-chrome-sm)] text-foreground">
                        默认
                      </span>
                      <span
                        title={resolvedDefaultModel.name || resolvedDefaultModel.id}
                        className="min-w-0 truncate whitespace-nowrap text-[length:var(--text-chrome-xs)] text-muted-foreground"
                      >
                        {resolvedDefaultModel.name || resolvedDefaultModel.id}
                      </span>
                    </span>
                  </button>
                </div>
              )}

              {groups.map((group, groupIndex) => (
                <React.Fragment key={group.provider}>
                  {groups.length > 1 && (
                    <>
                      {groupIndex > 0 && <div className="my-1 h-px bg-border/50" />}
                      <div className="px-2 py-1 text-[length:var(--text-chrome-xs)] font-medium text-muted-foreground/80 select-none">
                        {group.name}
                      </div>
                    </>
                  )}
                  {group.models.map((model) => {
                    const isSelected = Boolean(currentModel && modelKey(model) === modelKey(currentModel))
                    const label = model.name || model.id
                    const showId = label !== model.id && (group.labelCounts.get(label) ?? 0) > 1
                    const display = showId ? `${label} · ${model.id}` : label
                    return (
                      <button
                        key={modelKey(model)}
                        type="button"
                        disabled={disabled || busy}
                        aria-current={isSelected || undefined}
                        title={display}
                        onClick={() => {
                          setOpen(false)
                          onSelectModel(model)
                        }}
                        className={cn(
                          'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[length:var(--text-chrome-sm)] leading-snug transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                          mobile ? 'min-h-11' : 'min-h-7',
                          isSelected
                            ? 'bg-secondary text-foreground'
                            : 'text-foreground/90 hover:bg-secondary/60 hover:text-foreground',
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate whitespace-nowrap">
                          {label}
                          {showId && (
                            <span className="ml-1 text-[length:var(--text-chrome-xs)] text-muted-foreground">
                              · {model.id}
                            </span>
                          )}
                        </span>
                        {isSelected && <Check aria-hidden className="size-3.5 shrink-0 text-foreground" />}
                      </button>
                    )
                  })}
                </React.Fragment>
              ))}
              {!groups.length && (
                <p
                  role="status"
                  className="px-2 py-4 text-center text-[length:var(--text-chrome-xs)] text-muted-foreground"
                >
                  {search ? '没有匹配的模型' : '暂无可用模型'}
                </p>
              )}
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
