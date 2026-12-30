import { useEffect, useId, useState } from 'react'
import { Lock, Shield, ShieldAlert } from 'lucide-react'
import { permissionPresetChoices } from '@pi-meme/ui/lib/permission-preset-choices'
import {
  defaultPermissionPreset,
  isPermissionPreset,
  type PermissionPreset,
  type PermissionPresetSource,
  type SandboxCapability,
} from '@pi-meme/contracts/permissions'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
} from '@pi-meme/ui/components/ui/select'
import { CrossfadeText } from '@pi-meme/ui/components/crossfade-text'
import { useDelayedFlag } from '@pi-meme/ui/lib/use-delayed-flag'
import { cn } from '@pi-meme/ui/lib/utils'

const icons = { review: Lock, auto: Shield, turbo: ShieldAlert } as const

const choices = permissionPresetChoices.map((choice) => ({ ...choice, icon: icons[choice.preset] }))

const SOURCE_LABELS: Record<PermissionPresetSource, string> = {
  host: '来自设置',
  project: '来自项目',
  session: '当前会话',
}

const CLEAR_BTN_RESERVE = ['清除', '清除中…'] as const

export function PermissionPresetSelector({
  mobile = false,
  preset = defaultPermissionPreset,
  presetSource,
  downgradedFrom,
  busy,
  busyReason,
  supported,
  sandboxCapability,
  onChange,
  compact = false,
  sessionRuleCount,
  onClearSessionRules,
}: {
  mobile?: boolean
  preset?: PermissionPreset
  presetSource?: PermissionPresetSource
  downgradedFrom?: PermissionPreset
  busy: boolean
  busyReason?: string
  supported: boolean
  sandboxCapability?: SandboxCapability
  onChange: (preset: PermissionPreset) => void
  compact?: boolean
  sessionRuleCount?: number
  onClearSessionRules?: () => Promise<void> | void
}) {
  const [clearingRules, setClearingRules] = useState(false)
  const [clearError, setClearError] = useState('')
  const [optimistic, setOptimistic] = useState<{ target: PermissionPreset; from: PermissionPreset } | null>(null)
  if (optimistic && preset !== optimistic.from) {
    setOptimistic(null)
  }
  useEffect(() => {
    if (!optimistic || busy) return
    const timer = window.setTimeout(setOptimistic, 600, null)
    return () => window.clearTimeout(timer)
  }, [optimistic, busy])
  const effectivePreset = optimistic && preset === optimistic.from ? optimistic.target : preset
  const statusId = useId()
  const selected = choices.find((choice) => choice.preset === effectivePreset) ?? choices[0]!
  const Icon = selected.icon
  const disabled = busy
  const showDisabled = useDelayedFlag(disabled)
  const sandboxUnavailable = sandboxCapability ? sandboxCapability.supported === false : !supported
  const showDowngradedNotice = downgradedFrom === 'auto' && effectivePreset === 'review'
  const downgradedNotice = showDowngradedNotice ? '「自动」已降级为「请求审查」（OS 沙箱不可用）' : undefined
  const sandboxNotice = sandboxUnavailable
    ? sandboxCapability?.reason
      ? `沙箱不可用 · 逐条确认（${sandboxCapability.reason}）`
      : '沙箱不可用 · 逐条确认'
    : undefined
  const disabledReason = (busy && busyReason) || (busy ? '会话忙，空闲后可切换权限' : undefined)
  const shortLabel = selected.shortLabel
  const useShortLabel = mobile || compact
  const hasSessionRules = typeof sessionRuleCount === 'number' && sessionRuleCount > 0
  const triggerTitle = [
    selected.label,
    presetSource ? SOURCE_LABELS[presetSource] : undefined,
    downgradedNotice,
    sandboxNotice,
  ]
    .filter(Boolean)
    .join(' · ')

  async function handleClearSessionRules() {
    if (!onClearSessionRules || clearingRules) return
    setClearingRules(true)
    setClearError('')
    try {
      await onClearSessionRules()
    } catch (cause) {
      setClearError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setClearingRules(false)
    }
  }

  return (
    <div className="inline-flex min-w-0 items-center gap-1">
      <Select
        value={effectivePreset}
        disabled={disabled}
        onValueChange={(value) => {
          if (disabled || !isPermissionPreset(value) || value === effectivePreset) return
          if (value === 'auto' && sandboxUnavailable) return
          setOptimistic({ target: value, from: preset })
          onChange(value)
        }}
      >
        <SelectTrigger
          aria-label={`Agent 权限，${selected.label}${downgradedNotice ? `，${downgradedNotice}` : ''}${sandboxUnavailable ? '，沙箱不可用，逐条确认' : ''}`}
          aria-describedby={disabledReason ? statusId : undefined}
          title={triggerTitle}
          iconClassName={useShortLabel ? 'hidden' : 'hidden size-3 @min-[500px]:block'}
          className={cn(
            'w-auto max-w-full shrink-0 cursor-pointer justify-center gap-1 border-0 bg-transparent text-muted-foreground shadow-none transition-colors enabled:hover:bg-muted/70 enabled:hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-muted/70 data-[state=open]:text-foreground disabled:cursor-pointer disabled:opacity-100',
            showDisabled && 'cursor-not-allowed opacity-50 disabled:cursor-not-allowed disabled:opacity-50',
            mobile ? 'min-h-9 rounded-lg px-2 text-xs' : 'h-6 rounded-md px-2 text-[length:var(--text-chrome-sm)]',
          )}
        >
          <Icon aria-hidden className="size-3.5 shrink-0" />
          {useShortLabel || shortLabel === selected.label ? (
            <span>{shortLabel}</span>
          ) : (
            <>
              <span className="@min-[500px]:hidden">{shortLabel}</span>
              <span className="hidden @min-[500px]:inline">{selected.label}</span>
            </>
          )}
        </SelectTrigger>
        <SelectContent
          side="top"
          align={mobile ? 'center' : 'start'}
          className={cn(
            'rounded-xl border-border/80 p-1 shadow-xl',
            mobile ? 'w-[min(calc(100vw-28px),340px)] max-w-[calc(100vw-24px)]' : 'w-[292px]',
          )}
        >
          <SelectGroup>
            <SelectLabel className="px-2 py-1 text-[length:var(--text-chrome-xs)] font-medium text-muted-foreground">
              Agent 权限
            </SelectLabel>
            {sandboxUnavailable && (
              <div
                title={sandboxCapability?.reason || '沙箱不可用 · 逐条确认'}
                className="mx-1 mb-1 flex min-w-0 items-center gap-1 rounded-lg border border-[color-mix(in_srgb,var(--warning)_30%,transparent)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] px-2 py-1 text-[length:var(--text-chrome-xs)] text-foreground"
              >
                <ShieldAlert aria-hidden="true" className="size-3.5 shrink-0 text-[var(--warning)]" />
                <span className="min-w-0 truncate whitespace-nowrap">
                  沙箱不可用 · 逐条确认
                  {sandboxCapability?.reason ? `（${sandboxCapability.reason}）` : ''}
                </span>
              </div>
            )}
            {showDowngradedNotice && (
              <div
                role="status"
                title="因 OS 沙箱不可用，「自动」已自动降级为「请求审查」。"
                className="mx-1 mb-1 truncate whitespace-nowrap rounded-lg border border-border/70 bg-secondary/50 px-2 py-1 text-[length:var(--text-chrome-xs)] text-muted-foreground"
              >
                沙箱不可用，「自动」已降级。
              </div>
            )}
            {choices.map((choice) => {
              const autoUnavailable = choice.preset === 'auto' && sandboxUnavailable
              const showSourceBadge = !autoUnavailable && choice.preset === effectivePreset && Boolean(presetSource)
              return (
                <SelectItem
                  key={choice.preset}
                  value={choice.preset}
                  textValue={choice.label}
                  disabled={disabled || autoUnavailable}
                  className="min-h-11 min-w-0 rounded-lg px-2 py-1 [&>span:first-child]:block [&>span:first-child]:min-w-0 [&>span:first-child]:flex-1 [&>span:first-child]:overflow-hidden"
                >
                  <span className="flex min-w-0 items-start gap-2">
                    <choice.icon aria-hidden className="mt-1 size-3.5 shrink-0" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex min-w-0 items-center gap-1 whitespace-nowrap">
                        <span className="truncate whitespace-nowrap text-[length:var(--text-chrome-base)] leading-snug text-foreground">
                          {choice.label}
                        </span>
                        {autoUnavailable && (
                          <span className="shrink-0 whitespace-nowrap rounded bg-secondary px-1 py-0.5 text-[10px] leading-none text-muted-foreground">
                            需可用沙箱
                          </span>
                        )}
                        {showSourceBadge && presetSource && (
                          <span className="shrink-0 whitespace-nowrap rounded bg-secondary px-1 py-0.5 text-[10px] leading-none text-muted-foreground">
                            {SOURCE_LABELS[presetSource]}
                          </span>
                        )}
                      </span>
                      <span
                        title={choice.description}
                        className="truncate whitespace-nowrap text-[length:var(--text-chrome-xs)] leading-snug text-muted-foreground"
                      >
                        {choice.description}
                      </span>
                    </span>
                  </span>
                </SelectItem>
              )
            })}
          </SelectGroup>
          {hasSessionRules && (
            <>
              <SelectSeparator className="my-1" />
              <div
                className="flex flex-col gap-1 px-2 py-1"
                onPointerDown={(event) => event.stopPropagation()}
                onKeyDown={(event) => event.stopPropagation()}
              >
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <span className="truncate whitespace-nowrap text-[length:var(--text-chrome-xs)] text-muted-foreground tabular-nums">
                    已允许 {sessionRuleCount} 项
                  </span>
                  <button
                    type="button"
                    disabled={clearingRules || !onClearSessionRules}
                    onClick={() => void handleClearSessionRules()}
                    className={cn(
                      'inline-flex shrink-0 cursor-pointer items-center rounded-md px-2 text-[length:var(--text-chrome-xs)] text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
                      mobile ? 'min-h-9' : 'h-6',
                    )}
                  >
                    <CrossfadeText reserve={CLEAR_BTN_RESERVE} textClassName="whitespace-nowrap">
                      {clearingRules ? '清除中…' : '清除'}
                    </CrossfadeText>
                  </button>
                </div>
                {clearError && (
                  <p
                    role="alert"
                    title={`清除失败：${clearError}`}
                    className="truncate whitespace-nowrap text-[length:var(--text-chrome-xs)] text-[var(--destructive)]"
                  >
                    清除失败：{clearError}
                  </p>
                )}
              </div>
            </>
          )}
        </SelectContent>
      </Select>
      <span id={statusId} role="status" className="sr-only">
        {disabledReason}
      </span>
    </div>
  )
}
