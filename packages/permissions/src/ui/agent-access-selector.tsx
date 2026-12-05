import { useId, useState } from 'react'
import { Shield, ShieldAlert, ShieldCheck } from 'lucide-react'
import type { TaskMode } from '@pi-meme/contracts/plan'
import { agentAccessChoices } from '@pi-meme/ui/lib/agent-access-choices'
import {
  defaultAccessMode,
  effectiveAgentAccess,
  isAgentAccessMode,
  type AgentAccessMode,
} from '@pi-meme/contracts/agent-access'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
} from '@pi-meme/ui/components/ui/select'
import { cn } from '@pi-meme/ui/lib/utils'

import { FullAccessConfirmation } from './full-access-confirmation'

const icons = { 'read-only': Shield, 'workspace-write': ShieldCheck, 'full-access': ShieldAlert } as const

const choices = agentAccessChoices.map((choice) => ({ ...choice, icon: icons[choice.mode] }))

const shortLabels: Record<AgentAccessMode, string> = {
  'read-only': '只读',
  'workspace-write': '工作区',
  'full-access': '完全权限',
}

export function AgentAccessSelector({
  mobile = false,
  mode = defaultAccessMode,
  taskMode = 'default',
  busy,
  busyReason,
  supported,
  onChange,
  compact = false,
}: {
  mobile?: boolean
  mode?: AgentAccessMode
  taskMode?: TaskMode
  busy: boolean
  busyReason?: string
  supported: boolean
  onChange: (mode: AgentAccessMode) => void
  compact?: boolean
}) {
  const [confirming, setConfirming] = useState(false)
  const statusId = useId()
  const effectiveMode = effectiveAgentAccess(mode, taskMode)
  const selected = choices.find((choice) => choice.mode === effectiveMode)!
  const Icon = selected.icon
  const planning = taskMode === 'plan'
  const disabled = busy || planning
  let status: string | undefined
  if (planning) {
    status = busy ? '空闲并退出计划后可切换' : '退出计划后恢复原权限'
  } else if (busy) {
    status = '会话忙，空闲后可切换权限'
  }
  const disabledReason = (busy && busyReason) || status
  const shortLabel = shortLabels[effectiveMode]
  const useShortLabel = mobile || compact

  return (
    <>
      <div
        className={cn(
          'inline-flex min-w-0 items-center gap-1',
          disabled && compact && !mobile && 'max-w-24 flex-col items-start gap-0',
        )}
      >
        <Select
          value={effectiveMode}
          disabled={disabled}
          onValueChange={(value) => {
            if (disabled || !isAgentAccessMode(value) || value === mode) return
            if (value === 'full-access') setConfirming(true)
            else onChange(value)
          }}
        >
          <SelectTrigger
            aria-label={`Agent 访问权限，${selected.label}`}
            aria-describedby={disabledReason ? statusId : undefined}
            iconClassName={useShortLabel ? 'hidden' : 'hidden @min-[500px]:block'}
            className={cn(
              'w-auto max-w-full shrink-0 justify-center gap-1 border-0 py-0.5 text-xs shadow-none focus-visible:ring-2 focus-visible:ring-ring transition-colors cursor-pointer',
              mobile ? 'h-8 rounded-lg px-2' : 'h-7 rounded-full px-1.5 @min-[500px]:px-2',
              effectiveMode === 'full-access'
                ? 'text-[#e58a4e] bg-[#e58a4e]/10 hover:bg-[#e58a4e]/20'
                : 'text-muted-foreground hover:bg-secondary/40',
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
              <SelectLabel className="px-3 font-normal">Agent 访问权限</SelectLabel>
              {choices.map((choice) => (
                <SelectItem
                  key={choice.mode}
                  value={choice.mode}
                  textValue={choice.label}
                  disabled={disabled || (!supported && choice.mode !== 'full-access')}
                  className="rounded-xl py-2.5"
                >
                  <span className="flex gap-2">
                    <choice.icon aria-hidden className="mt-0.5 size-4 shrink-0" />
                    <span className="flex flex-col gap-1">
                      <span className="font-medium">{choice.label}</span>
                      <span className="text-xs text-muted-foreground">{choice.description}</span>
                    </span>
                  </span>
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <span
          id={statusId}
          role="status"
          className={
            disabledReason ? 'min-w-0 max-w-28 text-[0.6875rem] leading-tight text-muted-foreground' : 'sr-only'
          }
        >
          {disabledReason}
        </span>
      </div>
      <FullAccessConfirmation
        open={confirming && !disabled && mode !== 'full-access'}
        onOpenChange={setConfirming}
        onConfirm={() => {
          if (!disabled) onChange('full-access')
        }}
      />
    </>
  )
}
