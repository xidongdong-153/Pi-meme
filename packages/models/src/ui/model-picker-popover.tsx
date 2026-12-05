import * as React from 'react'
import { Brain, Check, ChevronDown, ChevronLeft, ChevronRight, RotateCcw, Search, X, Zap } from 'lucide-react'
import {
  modelSessionThinkingLevels,
  modelThinkingLevels,
  resolveModelThinkingLevel,
  resolveSessionThinkingLevel,
  type PiModel,
  type SessionThinkingLevel,
  type ServiceTier,
} from '@pi-meme/contracts/pi'
import { Popover, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { Input } from '@pi-meme/ui/components/ui/input'
import { cn } from '@pi-meme/ui/lib/utils'
import { THINKING_LEVEL_LABELS } from './thinking-config'
import './model-picker-popover.css'

const ULTRA_DESCRIPTION = 'Ultra 使用最高可用思考强度和主动多代理协作，可能增加用量。'

type ParticleProfile = {
  count: number
  speedPxPerSec: number
  sizeScale: number
  glowBlur: number
}

// 思考强度从低到高递进的粒子流配置（开启 Fast 模式时每一个思考强度均生效）
const FAST_PARTICLE_PROFILES: Record<SessionThinkingLevel, ParticleProfile> = {
  off: { count: 4, speedPxPerSec: 26, sizeScale: 0.85, glowBlur: 3 },
  minimal: { count: 5, speedPxPerSec: 36, sizeScale: 0.88, glowBlur: 3.5 },
  low: { count: 6, speedPxPerSec: 54, sizeScale: 0.94, glowBlur: 4 },
  medium: { count: 8, speedPxPerSec: 78, sizeScale: 1, glowBlur: 4.5 },
  high: { count: 10, speedPxPerSec: 110, sizeScale: 1.05, glowBlur: 5 },
  xhigh: { count: 12, speedPxPerSec: 148, sizeScale: 1.08, glowBlur: 5.5 },
  max: { count: 14, speedPxPerSec: 190, sizeScale: 1.12, glowBlur: 6 },
  ultra: { count: 16, speedPxPerSec: 232, sizeScale: 1.15, glowBlur: 6.5 },
}

// Ultra 未开启 Fast 时的基础星尘流配置（同样向左流动，节奏更克制优雅）
const ULTRA_BASE_PARTICLE_PROFILE: ParticleProfile = {
  count: 12,
  speedPxPerSec: 108,
  sizeScale: 1.05,
  glowBlur: 5,
}

// [top%, baseSizePx, phase(0~1), speedScale, driftYPx, opacity]
const FLOW_PARTICLES: readonly (readonly [number, number, number, number, number, number])[] = [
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
  thinkingLevel?: SessionThinkingLevel
  /** 仅聊天输入框开放 Ultra；模型默认、定时任务等配置继续使用原生档位。 */
  allowUltra?: boolean
  serviceTier?: ServiceTier
  onSelectServiceTier?: (tier: ServiceTier) => void
  nextMessageSpeed?: boolean
  disabled: boolean
  busy?: boolean
  active?: boolean
  openModelsVersion?: number
  shortcutLabel?: string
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
  thinkingLevel = 'medium',
  serviceTier = 'inherit',
  nextMessageSpeed,
  onSelectServiceTier,
  allowUltra = false,
  disabled,
  busy = false,
  active = true,
  openModelsVersion,
  shortcutLabel,
  onSelectModel,
  onSelectThinkingLevel,
}: ModelPickerPopoverProps) {
  const [open, setOpen] = React.useState(false)
  const [view, setView] = React.useState<'thinking' | 'models'>('thinking')
  const [query, setQuery] = React.useState('')
  const [showSearch, setShowSearch] = React.useState(false)

  const [dragRatio, setDragRatio] = React.useState<number | null>(null)
  const isDragging = dragRatio !== null

  const selectedModel =
    models.find((model) => model.provider === currentModel?.provider && model.id === currentModel.id) ?? currentModel
  const supportsFastMode = Boolean(selectedModel?.supportsFastMode)
  const hasFastControl = Boolean(onSelectServiceTier && (supportsFastMode || serviceTier !== 'inherit'))
  const showFast = Boolean(
    onSelectServiceTier &&
    supportsFastMode &&
    (serviceTier === 'fast' || (serviceTier === 'inherit' && selectedModel?.defaultServiceTier === 'fast')),
  )
  const speedLabel = nextMessageSpeed ? '下一条消息的 Fast 模式' : 'Fast 模式'
  const speedDescriptionId = React.useId()
  const thinkingDescriptionId = React.useId()
  const activeLevels: readonly SessionThinkingLevel[] = allowUltra
    ? modelSessionThinkingLevels(selectedModel)
    : modelThinkingLevels(selectedModel)
  const openMobileModelList = mobile && activeLevels.length <= 1 && !hasFastControl
  const currentIndex = activeLevels.indexOf(
    allowUltra
      ? resolveSessionThinkingLevel(selectedModel, thinkingLevel)
      : resolveModelThinkingLevel(selectedModel, thinkingLevel),
  )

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
  const isMax = activeLevel === 'max'
  const isUltra = activeLevel === 'ultra'
  const offersUltra = activeLevels.includes('ultra')
  const showParticles = activeLevels.length > 1 && (showFast || isUltra)
  // 用离散档位比例估算轨道距离，避免拖拽期间每帧改写 animationDuration 引起抖动
  const activeStepRatio = activeLevels.length > 1 ? activeIndex / (activeLevels.length - 1) : 0.5
  const flowParticles = React.useMemo(() => {
    if (!showParticles) return []
    const profile = isUltra && !showFast ? ULTRA_BASE_PARTICLE_PROFILE : FAST_PARTICLE_PROFILES[activeLevel]
    const travelDistancePx = Math.max(24, activeStepRatio * 200)
    return FLOW_PARTICLES.slice(0, profile.count).map(([top, baseSize, phase, speedScale, driftY, opacity]) => {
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
  }, [showParticles, isUltra, showFast, activeLevel, activeStepRatio])

  const modelKey = (m: PiModel) => `${m.provider}:${m.id}`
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
    if (!track || !thumb || track.width <= 24) return
    const onThumb = event.clientX >= thumb.left && event.clientX <= thumb.right
    const gesture: SliderGesture = {
      pointerId: event.pointerId,
      left: track.left + 12,
      width: track.width - 24,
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

  // 默认级别重置
  const handleResetLevel = () => {
    onSelectThinkingLevel(resolveModelThinkingLevel(selectedModel, 'medium'))
  }

  // 快速模式二态开关（开 / 不开）
  const handleToggleFastMode = () => {
    if (disabled || busy || !onSelectServiceTier) return
    if (!supportsFastMode) {
      onSelectServiceTier('inherit')
      return
    }
    if (showFast) {
      onSelectServiceTier(selectedModel?.defaultServiceTier === 'fast' ? 'standard' : 'inherit')
    } else {
      onSelectServiceTier('fast')
    }
  }

  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const contentRef = React.useRef<HTMLDivElement>(null)
  const closedByOutsidePointer = React.useRef(false)
  React.useEffect(() => {
    if (!active || !open) return
    const ownerDocument = triggerRef.current?.ownerDocument
    if (!ownerDocument) return
    const dismissOutside = (event: PointerEvent) => {
      const path = event.composedPath()
      if (path.includes(triggerRef.current!) || path.includes(contentRef.current!)) return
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
      setOpen(true)
    }
  }, [active, openModelsVersion, disabled, busy])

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
              ? `${modelName}，思考强度 ${currentLevelLabel}${showFast ? '，Fast 已开启' : ''}，打开模型设置`
              : '选择模型与思考强度'
          }
          data-thinking-level={activeLevel}
          className={cn(
            'model-thinking-theme inline-flex min-w-0 max-w-full whitespace-nowrap items-center justify-center select-none cursor-pointer transition-colors rounded-full',
            mobile
              ? 'h-9 w-auto gap-1.5 px-2.5 text-[13px] font-normal bg-transparent text-foreground/85 hover:bg-secondary/60 active:bg-secondary/75'
              : 'bg-secondary/60 hover:bg-secondary text-foreground/90 hover:text-foreground size-7 p-0 @min-[500px]:h-7 @min-[500px]:w-auto @min-[500px]:px-2.5 @min-[500px]:text-xs @min-[500px]:font-normal @min-[500px]:gap-1.5',
            disabled && 'cursor-not-allowed opacity-60',
            open && 'bg-secondary text-foreground',
          )}
        >
          {!mobile && <Brain aria-hidden className="model-thinking-accent size-7 shrink-0 p-1.5 @min-[500px]:hidden" />}
          <div
            className={cn('min-w-0 items-center gap-1.5', mobile ? 'inline-flex' : 'hidden @min-[500px]:inline-flex')}
          >
            <div className={cn('flex min-w-0 items-center gap-1', mobile ? 'max-w-[175px]' : 'max-w-[160px]')}>
              <span className="min-w-0 truncate">{displayName}</span>
              {activeLevels.length > 1 && (
                <span className="model-thinking-accent min-w-[1.5em] text-center font-medium shrink-0 text-xs">
                  {currentLevelLabel}
                </span>
              )}
              {showFast &&
                (mobile ? (
                  <Zap aria-hidden className="size-3 shrink-0 fill-current text-amber-500" />
                ) : (
                  <span className="shrink-0 text-[0.6875rem] font-medium">Fast</span>
                ))}
            </div>
            {!mobile && <ChevronDown aria-hidden className="size-3 text-muted-foreground/80 shrink-0 ml-0.5" />}
          </div>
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
          'flex max-h-[min(24rem,var(--radix-popover-content-available-height,calc(100dvh-100px)))] max-w-[calc(100vw-24px)] flex-col rounded-2xl border-border/80 bg-popover p-3 shadow-xl select-none',
          mobile ? 'w-[min(calc(100vw-28px),340px)]' : 'w-64',
        )}
      >
        {view === 'thinking' ? (
          <div
            className="model-thinking-panel model-thinking-theme flex min-h-0 flex-col gap-2 overflow-y-auto overscroll-contain px-1 select-none"
            data-thinking-level={activeLevel}
            data-fast-mode={showFast ? 'on' : 'off'}
          >
            <button
              type="button"
              autoFocus
              onClick={() => setView('models')}
              aria-label={modelName ? `${modelName}，切换模型` : '选择模型'}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-lg bg-secondary/40 px-2 py-1.5 text-left font-mono text-xs leading-snug text-foreground hover:bg-secondary/70 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring',
                mobile && 'min-h-11 active:bg-secondary/60',
              )}
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">{displayName}</span>
              <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            </button>

            <div className="flex flex-wrap items-center justify-between gap-x-2 px-1">
              <span className="inline-flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                思考强度
                <span className="model-thinking-accent model-thinking-title font-semibold">{currentLevelLabel}</span>
              </span>
              {activeLevels.length > 1 && (
                <button
                  type="button"
                  onClick={handleResetLevel}
                  disabled={disabled || busy}
                  aria-label="恢复默认思考强度"
                  className={cn(
                    'inline-flex min-h-7 items-center gap-1 rounded-md px-1 text-xs text-muted-foreground transition-colors enabled:hover:bg-secondary/60 enabled:hover:text-foreground cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
                    mobile && 'min-h-9',
                  )}
                >
                  <RotateCcw aria-hidden className="size-3" />
                  恢复默认
                </button>
              )}
            </div>

            {/* 步进滑块 Stepper Slider：胶囊轨道与纯白小球 Thumb */}
            <div className="px-1 py-0.5">
              <div
                ref={trackRef}
                role="slider"
                aria-label="思考强度滑块"
                aria-valuemin={0}
                aria-valuemax={activeLevels.length - 1}
                aria-valuenow={activeIndex}
                aria-valuetext={currentLevelLabel}
                aria-describedby={isMax || offersUltra ? thinkingDescriptionId : undefined}
                aria-disabled={disabled || busy || activeLevels.length <= 1}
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
                  'relative flex items-center w-full cursor-pointer touch-none select-none outline-none focus-visible:ring-2 rounded-full',
                  mobile ? 'py-2.5' : 'py-1.5',
                )}
              >
                {/* 轨道层：高 24px，圆球两侧各留 12px。 */}
                <div className="relative h-6 w-full rounded-full bg-foreground/10 flex items-center">
                  {/* 填充条和圆球共用右边界，只对填充宽度做动画。 */}
                  <div
                    className={cn(
                      'absolute left-0 top-0 bottom-0 rounded-l-full',
                      activeLevels.length > 1 && 'model-thinking-track-fill',
                      isDragging
                        ? 'transition-none'
                        : 'transition-[width] duration-150 ease-out motion-reduce:transition-none',
                    )}
                    style={{
                      width: `calc(12px + ${activeRatio} * (100% - 24px))`,
                    }}
                  >
                    {isMax && <span aria-hidden="true" className="model-thinking-fill model-thinking-max-fill" />}
                    {isUltra && <span aria-hidden="true" className="model-thinking-fill model-thinking-ultra-fill" />}
                    {showParticles && (
                      <span aria-hidden="true" className="model-thinking-particle-layer">
                        {flowParticles.map((particle, index) => (
                          <span
                            key={index}
                            className="model-thinking-particle-lane"
                            style={
                              {
                                '--particle-duration': `${particle.duration}s`,
                                '--particle-delay': `${particle.delay}s`,
                              } as React.CSSProperties
                            }
                          >
                            <span
                              className="model-thinking-particle"
                              style={
                                {
                                  top: `${particle.top}%`,
                                  width: `${particle.size}px`,
                                  height: `${particle.size}px`,
                                  '--particle-duration': `${particle.duration}s`,
                                  '--particle-delay': `${particle.delay}s`,
                                  '--particle-drift-y': `${particle.driftY}px`,
                                  '--particle-opacity': particle.opacity,
                                  '--particle-glow-blur': `${particle.glowBlur}px`,
                                  '--particle-static-x': `${particle.staticX}%`,
                                } as React.CSSProperties
                              }
                            />
                          </span>
                        ))}
                      </span>
                    )}
                    <div
                      ref={thumbRef}
                      className="absolute -right-3 top-0 z-20 size-6 rounded-full bg-white shadow-[0_2px_5px_rgba(0,0,0,0.35),0_1px_2px_rgba(0,0,0,0.2)] pointer-events-none"
                    />
                  </div>

                  {/* 各档位刻度点（与滑块停靠中心完全重合） */}
                  {activeLevels.map((lvl, index) => {
                    const r = activeLevels.length > 1 ? index / (activeLevels.length - 1) : 0.5
                    const isPassed = index < activeIndex
                    return (
                      <div
                        key={lvl}
                        style={{
                          left: `calc(12px + ${r} * (100% - 24px))`,
                        }}
                        className={cn(
                          'absolute top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 size-1 rounded-full pointer-events-none transition-colors duration-150',
                          isPassed && showParticles ? 'opacity-0' : isPassed ? 'bg-white/80' : 'bg-foreground/25',
                        )}
                      />
                    )
                  })}
                </div>
              </div>
            </div>
            {(isMax || offersUltra) && (
              <p id={thinkingDescriptionId} className="px-1 text-xs leading-snug text-muted-foreground">
                {isMax && '最大是模型的原生最高档位。'}
                {offersUltra && ULTRA_DESCRIPTION}
              </p>
            )}
            {onSelectServiceTier && modelName && (
              <div className="flex flex-col gap-1 border-t border-border/60 pt-1">
                {supportsFastMode ? (
                  <>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={showFast}
                      aria-describedby={speedDescriptionId}
                      disabled={disabled || busy}
                      onClick={handleToggleFastMode}
                      data-fast-active={showFast ? 'true' : 'false'}
                      className={cn(
                        'model-thinking-fast-toggle flex min-h-7 w-full items-center gap-1.5 rounded-md px-1 text-left text-xs font-medium transition-colors cursor-pointer enabled:hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
                        mobile && 'min-h-11',
                      )}
                    >
                      <Zap aria-hidden className={cn('size-3.5 shrink-0', showFast && 'fill-current')} />
                      <span>{speedLabel}</span>
                      <span aria-hidden className="ml-auto shrink-0 font-normal text-muted-foreground">
                        {showFast ? '已开启' : '已关闭'}
                      </span>
                    </button>
                    <p id={speedDescriptionId} className="px-1 text-xs leading-snug text-muted-foreground">
                      优先处理，可能增加用量。
                    </p>
                  </>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-x-2 px-1 text-xs text-muted-foreground">
                    <span id={speedDescriptionId}>当前模型不支持 Fast</span>
                    {serviceTier !== 'inherit' && (
                      <button
                        type="button"
                        aria-label="恢复默认 Fast 设置"
                        aria-describedby={speedDescriptionId}
                        onClick={handleToggleFastMode}
                        disabled={disabled || busy}
                        className="min-h-7 rounded-md px-1 text-foreground enabled:hover:bg-secondary/60 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        恢复默认
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          /* 图 2：选择模型面板 */
          <div className="flex min-h-0 flex-col gap-2 select-none">
            {/* 顶栏：左侧返回箭头 + 标题层级（选择模型/默认/推荐模型集），右侧按需提供搜索开关 */}
            <div className="flex items-center gap-2 px-1 pb-1">
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <button
                  type="button"
                  autoFocus
                  onClick={() => setView('thinking')}
                  aria-label="返回模型设置"
                  className="text-muted-foreground hover:text-foreground p-1 -ml-1 rounded-md hover:bg-secondary/60 cursor-pointer shrink-0 transition-colors"
                >
                  <ChevronLeft className="size-4" />
                </button>
                <span className="min-w-0 text-xs font-semibold leading-tight text-foreground">选择模型</span>
              </div>
              {shortcutLabel && !mobile && (
                <kbd className="shrink-0 whitespace-nowrap text-[0.6875rem] text-muted-foreground">{shortcutLabel}</kbd>
              )}
              {choices.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowSearch((prev) => !prev)}
                  aria-label="搜索模型"
                  className={cn(
                    'text-muted-foreground hover:text-foreground p-1 rounded-md hover:bg-secondary/60 cursor-pointer shrink-0 transition-colors mt-0.5',
                    (showSearch || query) && 'text-foreground bg-secondary/60',
                  )}
                >
                  <Search className="size-3.5" />
                </button>
              )}
            </div>

            {openMobileModelList && modelName && (
              <div className="shrink-0 border-b border-border/60 px-1 pb-2 text-xs leading-snug">
                <p className="[overflow-wrap:anywhere]">
                  <span className="text-muted-foreground">当前模型 </span>
                  {modelName}
                </p>
                <p className="mt-0.5 text-muted-foreground">
                  思考强度 {currentLevelLabel}
                  {onSelectServiceTier && ' · Fast 不可用'}
                </p>
              </div>
            )}

            {/* 可选展开的紧凑搜索栏 */}
            {(showSearch || query) && (
              <div className="relative shrink-0 px-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label="搜索模型"
                  placeholder="搜索模型..."
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className={cn(
                    'rounded-md bg-secondary/30 pr-7 pl-7 focus-visible:ring-1 focus-visible:ring-ring',
                    mobile ? 'h-9 text-base' : 'h-7 text-xs',
                  )}
                  autoFocus={!mobile}
                />
                {query && (
                  <button
                    type="button"
                    aria-label="清空模型搜索"
                    onClick={() => setQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
            )}

            {/* 按供应商分组，模型名称保留完整后缀。 */}
            <div
              role="region"
              aria-label="可用模型"
              tabIndex={0}
              className="min-h-0 max-h-60 overflow-y-auto overscroll-contain space-y-0.5 px-0.5 outline-none rounded-lg"
            >
              {groups.map((group, groupIndex) => (
                <React.Fragment key={group.provider}>
                  <div
                    className={cn(
                      'px-2.5 pb-1 text-xs font-normal text-muted-foreground select-none',
                      groupIndex === 0 ? 'pt-1' : 'pt-2.5',
                    )}
                  >
                    {group.name}
                  </div>
                  {group.models.map((model) => {
                    const isSelected = currentModel && modelKey(model) === modelKey(currentModel)
                    const label = model.name || model.id
                    const showId = label !== model.id && (group.labelCounts.get(label) ?? 0) > 1
                    return (
                      <button
                        key={modelKey(model)}
                        type="button"
                        disabled={disabled || busy}
                        aria-current={isSelected || undefined}
                        onClick={() => {
                          setOpen(false)
                          onSelectModel(model)
                        }}
                        className={cn(
                          'flex w-full items-center justify-between gap-2 rounded-xl px-2.5 text-left text-sm leading-snug transition-colors cursor-pointer',
                          mobile ? 'min-h-[44px] py-2.5' : 'py-2',
                          isSelected
                            ? 'bg-secondary text-foreground font-medium'
                            : 'text-foreground/90 hover:bg-secondary/60 hover:text-foreground',
                        )}
                      >
                        <span className="min-w-0 pl-2 [overflow-wrap:anywhere]">
                          {label}
                          {showId && <span className="block text-xs text-muted-foreground">{model.id}</span>}
                        </span>
                        {isSelected && <Check aria-hidden className="size-3.5 shrink-0 text-foreground" />}
                      </button>
                    )
                  })}
                </React.Fragment>
              ))}
              {!groups.length && (
                <p role="status" className="px-3 py-6 text-center text-xs text-muted-foreground">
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
