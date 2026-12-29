import { useId, useState } from 'react'
import { Lock, RotateCcw, Shield, ShieldAlert } from 'lucide-react'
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
import { cn } from '@pi-meme/ui/lib/utils'

import { FullAccessConfirmation } from './full-access-confirmation'

const icons = { review: Lock, auto: Shield, turbo: ShieldAlert } as const

const choices = permissionPresetChoices.map((choice) => ({ ...choice, icon: icons[choice.preset] }))

const SOURCE_LABELS: Record<PermissionPresetSource, string> = {
  host: '继承自设置',
  project: '继承自项目',
  session: '当前会话覆写',
}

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
  onResetPreset,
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
  onResetPreset?: () => Promise<void> | void
  compact?: boolean
  sessionRuleCount?: number
  onClearSessionRules?: () => Promise<void> | void
}) {
  const [confirming, setConfirming] = useState(false)
  const [clearingRules, setClearingRules] = useState(false)
  const [clearError, setClearError] = useState('')
  const [resettingPreset, setResettingPreset] = useState(false)
  const [resetError, setResetError] = useState('')
  const statusId = useId()
  const selected = choices.find((choice) => choice.preset === preset) ?? choices[0]!
  const Icon = selected.icon
  const disabled = busy
  const sandboxUnavailable = sandboxCapability ? sandboxCapability.supported === false : !supported
  const showDowngradedNotice = downgradedFrom === 'auto' && preset === 'review'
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
  const showResetPreset = presetSource === 'session' && Boolean(onResetPreset)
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

  async function handleResetPreset() {
    if (!onResetPreset || resettingPreset) return
    setResettingPreset(true)
    setResetError('')
    try {
      await onResetPreset()
    } catch (cause) {
      setResetError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setResettingPreset(false)
    }
  }

  return (
    <>
      <div className="inline-flex min-w-0 items-center gap-1">
        <Select
          value={preset}
          disabled={disabled}
          onValueChange={(value) => {
            if (disabled || !isPermissionPreset(value) || value === preset) return
            if (value === 'auto' && sandboxUnavailable) return
            if (value === 'turbo') setConfirming(true)
            else onChange(value)
          }}
        >
          <SelectTrigger
            aria-label={`Agent 权限，${selected.label}${downgradedNotice ? `，${downgradedNotice}` : ''}${sandboxUnavailable ? '，沙箱不可用，逐条确认' : ''}`}
            aria-describedby={disabledReason ? statusId : undefined}
            title={triggerTitle}
            iconClassName={useShortLabel ? 'hidden' : 'hidden @min-[500px]:block'}
            className={cn(
              'w-auto max-w-full shrink-0 cursor-pointer justify-center gap-1 border-0 py-0.5 text-xs shadow-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
              mobile ? 'min-h-9 rounded-lg px-2' : 'h-6 rounded-md px-2',
              preset === 'turbo'
                ? 'bg-[color-mix(in_srgb,var(--warning)_12%,transparent)] text-[var(--warning)] enabled:hover:bg-[color-mix(in_srgb,var(--warning)_18%,transparent)]'
                : 'bg-transparent text-muted-foreground enabled:hover:bg-secondary/60 enabled:hover:text-foreground data-[state=open]:bg-secondary/60 data-[state=open]:text-foreground',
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
              'rounded-2xl border-border/80 shadow-xl',
              mobile ? 'w-[min(calc(100vw-28px),340px)] max-w-[calc(100vw-24px)]' : 'w-[360px]',
            )}
          >
            <SelectGroup>
              <div className="flex items-center justify-between gap-2 px-3 py-1">
                <SelectLabel className="p-0 font-normal">Agent 权限</SelectLabel>
                {presetSource && (
                  <span className="shrink-0 text-[11px] text-muted-foreground">{SOURCE_LABELS[presetSource]}</span>
                )}
              </div>
              {sandboxUnavailable && (
                <div className="mx-2 mb-1 flex items-start gap-2 rounded-lg border border-[color-mix(in_srgb,var(--warning)_30%,transparent)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] px-2 py-1 text-[11px] leading-snug text-foreground">
                  <ShieldAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-[var(--warning)]" />
                  <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                    <strong className="font-medium">沙箱不可用 · 逐条确认</strong>
                    {sandboxCapability?.reason && (
                      <span className="block text-muted-foreground">{sandboxCapability.reason}</span>
                    )}
                  </span>
                </div>
              )}
              {showDowngradedNotice && (
                <div
                  role="status"
                  className="mx-2 mb-1 rounded-lg border border-border/70 bg-secondary/50 px-2 py-1 text-[11px] leading-snug text-muted-foreground"
                >
                  因 OS 沙箱不可用，「自动」已自动降级为「请求审查」。
                </div>
              )}
              {choices.map((choice) => {
                const autoUnavailable = choice.preset === 'auto' && sandboxUnavailable
                return (
                  <SelectItem
                    key={choice.preset}
                    value={choice.preset}
                    textValue={choice.label}
                    disabled={disabled || autoUnavailable}
                    className={cn('rounded-xl py-2', mobile && 'min-h-11')}
                  >
                    <span className="flex gap-2">
                      <choice.icon aria-hidden className="mt-0.5 size-4 shrink-0" />
                      <span className="flex flex-col gap-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{choice.label}</span>
                          {autoUnavailable && (
                            <span className="text-[11px] font-normal text-muted-foreground">需要可用的 OS 沙箱</span>
                          )}
                          {!autoUnavailable &&
                            choice.preset === preset &&
                            presetSource &&
                            presetSource !== 'session' && (
                              <span className="text-[11px] font-normal text-muted-foreground">
                                {SOURCE_LABELS[presetSource]}
                              </span>
                            )}
                        </span>
                        <span className="text-xs text-muted-foreground">{choice.description}</span>
                      </span>
                    </span>
                  </SelectItem>
                )
              })}
            </SelectGroup>
            {(showResetPreset || hasSessionRules) && (
              <>
                <SelectSeparator />
                <div
                  className="flex flex-col gap-2 px-3 py-2"
                  onPointerDown={(event) => event.stopPropagation()}
                  onKeyDown={(event) => event.stopPropagation()}
                >
                  {showResetPreset && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground whitespace-nowrap">当前为会话临时覆写</span>
                      <button
                        type="button"
                        disabled={resettingPreset || disabled}
                        onClick={() => void handleResetPreset()}
                        className={cn(
                          'inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
                          mobile ? 'min-h-9' : 'min-h-7',
                        )}
                      >
                        <RotateCcw aria-hidden="true" className="size-3.5" />
                        {resettingPreset ? '恢复中…' : '恢复默认'}
                      </button>
                    </div>
                  )}
                  {resetError && (
                    <p role="alert" className="break-words text-xs text-[var(--destructive)]">
                      恢复失败：{resetError}
                    </p>
                  )}
                  {hasSessionRules && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                        本对话已允许 {sessionRuleCount} 项
                      </span>
                      <button
                        type="button"
                        disabled={clearingRules || !onClearSessionRules}
                        onClick={() => void handleClearSessionRules()}
                        className={cn(
                          'shrink-0 cursor-pointer rounded-md px-2 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
                          mobile ? 'min-h-9' : 'min-h-7',
                        )}
                      >
                        {clearingRules ? '清除中…' : '清除本对话允许规则'}
                      </button>
                    </div>
                  )}
                  {clearError && (
                    <p role="alert" className="break-words text-xs text-[var(--destructive)]">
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
      <FullAccessConfirmation
        open={confirming && !disabled && preset !== 'turbo'}
        onOpenChange={setConfirming}
        onConfirm={() => {
          if (!disabled) onChange('turbo')
        }}
      />
    </>
  )
}
