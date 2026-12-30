import { useMemo, useState } from 'react'
import { RotateCcw, Server, ShieldAlert } from 'lucide-react'
import { permissionPresetChoices } from '@pi-meme/ui/lib/permission-preset-choices'
import {
  defaultHostPermissionPreferences,
  isPermissionPreset,
  narrowPermissionPreset,
  permissionPresetRank,
  type HostPermissionPreferences,
  type NetworkAccessRule,
  type PermissionPreset,
  type PermissionRule,
  type ProjectPermissionOverrideRecord,
  type SandboxCapability,
} from '@pi-meme/contracts/permissions'
import { Button } from '@pi-meme/ui/components/ui/button'
import { CollapsibleSection } from '@pi-meme/ui/components/ui/collapsible'
import { Select, SelectContent, SelectItem, SelectTrigger } from '@pi-meme/ui/components/ui/select'
import { CrossfadeText } from '@pi-meme/ui/components/crossfade-text'
import { ErrorLine } from '@pi-meme/ui/components/error-line'
import { SettingsCard, SettingsGroup, SettingsRow, settingsControlClassName } from '@pi-meme/ui/components/settings'
import { cn } from '@pi-meme/ui/lib/utils'

import { NetworkRulesView, type NetworkRuleDraft } from './network-rules-view'
import { ToolRulesView, type ToolRuleDraft } from './tool-rules-view'

const labels = permissionPresetChoices.map((choice) => choice.label)

const MAX_PRESET_CHOICES: readonly { value: PermissionPreset; label: string; description: string }[] = [
  { value: 'turbo', label: '不限（完全权限）', description: '允许切换至任意档位。' },
  { value: 'auto', label: '自动', description: '禁止升级至完全权限。' },
  { value: 'review', label: '请求审查', description: '强制保持请求审查。' },
]

const MAX_PRESET_LABELS = MAX_PRESET_CHOICES.map((choice) => choice.label)
const PROJECT_OVERRIDE_LABELS = ['继承全局', ...labels]

export type ProjectPermissionItem = {
  cwd: string
  name?: string
}

type SubView = 'main' | 'tool-rules' | 'network-rules'

function projectDisplayName(cwd: string, explicitName?: string): string {
  if (explicitName?.trim()) return explicitName.trim()
  const parts = cwd.replace(/[\\/]+$/, '').split(/[\\/]/)
  return parts.at(-1) || cwd
}

function PresetSelect({
  ariaLabel,
  value,
  maxPreset,
  sandboxUnavailable = false,
  loading,
  disabled,
  mobile,
  onSelect,
}: {
  ariaLabel: string
  value: PermissionPreset
  maxPreset?: PermissionPreset
  sandboxUnavailable?: boolean
  loading: boolean
  disabled: boolean
  mobile: boolean
  onSelect: (preset: PermissionPreset) => void
}) {
  const selected = permissionPresetChoices.find((choice) => choice.preset === value) ?? permissionPresetChoices[0]!
  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (!isPermissionPreset(next) || next === value) return
        if (next === 'auto' && sandboxUnavailable) return
        onSelect(next)
      }}
    >
      <SelectTrigger
        aria-label={ariaLabel}
        className={cn(
          settingsControlClassName,
          'w-auto min-w-[7.5rem] shrink-0 bg-secondary/60 px-3',
          mobile && 'min-h-9',
        )}
      >
        <CrossfadeText reserve={labels} textClassName="truncate">
          {loading ? '读取中…' : selected.label}
        </CrossfadeText>
      </SelectTrigger>
      <SelectContent
        side="bottom"
        align="end"
        className={cn(
          'rounded-xl border-border/80 p-1 shadow-xl',
          mobile ? 'w-[min(calc(100vw-32px),320px)]' : 'w-[280px]',
        )}
      >
        {permissionPresetChoices.map((choice) => {
          const exceedsMax =
            maxPreset !== undefined && permissionPresetRank(choice.preset) > permissionPresetRank(maxPreset)
          const autoUnavailable = choice.preset === 'auto' && sandboxUnavailable
          return (
            <SelectItem
              key={choice.preset}
              value={choice.preset}
              textValue={choice.label}
              disabled={exceedsMax || autoUnavailable}
              className={cn(
                'min-w-0 rounded-lg px-2 py-1 [&>span:first-child]:block [&>span:first-child]:min-w-0 [&>span:first-child]:flex-1 [&>span:first-child]:overflow-hidden',
                mobile && 'min-h-11',
              )}
            >
              <span className="flex min-w-0 flex-col">
                <span className="flex min-w-0 items-center gap-1 whitespace-nowrap">
                  <span className="truncate whitespace-nowrap text-[length:var(--text-chrome-base)] leading-snug text-foreground">
                    {choice.label}
                  </span>
                  {exceedsMax && (
                    <span className="shrink-0 whitespace-nowrap rounded bg-secondary px-1 py-0.5 text-[10px] leading-none text-muted-foreground">
                      超出上限
                    </span>
                  )}
                  {!exceedsMax && autoUnavailable && (
                    <span className="shrink-0 whitespace-nowrap rounded bg-secondary px-1 py-0.5 text-[10px] leading-none text-muted-foreground">
                      需可用沙箱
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
            </SelectItem>
          )
        })}
      </SelectContent>
    </Select>
  )
}

export function PermissionsSettings({
  mobile = false,
  value,
  loading = false,
  supported,
  reason,
  sandboxCapability,
  isLocalHost = true,
  hostLabel,
  busy = false,
  saving = false,
  rules = [],
  networkRules = [],
  rulesLoading = false,
  rulesSaving = false,
  rulesError = '',
  projectOverrides = [],
  projects = [],
  projectOverridesLoading = false,
  projectOverridesError = '',
  onSave,
  onAddRule,
  onRemoveRule,
  onAddNetworkRule,
  onRemoveNetworkRule,
  onReloadRules,
  onSetProjectOverride,
  onReloadProjectOverrides,
}: {
  mobile?: boolean
  value?: HostPermissionPreferences
  loading?: boolean
  supported: boolean
  reason?: string
  sandboxCapability?: SandboxCapability
  isLocalHost?: boolean
  hostLabel?: string
  busy?: boolean
  saving?: boolean
  rules?: readonly PermissionRule[]
  networkRules?: readonly NetworkAccessRule[]
  rulesLoading?: boolean
  rulesSaving?: boolean
  rulesError?: string
  projectOverrides?: readonly ProjectPermissionOverrideRecord[]
  projects?: readonly ProjectPermissionItem[]
  projectOverridesLoading?: boolean
  projectOverridesError?: string
  onSave: (permissions: HostPermissionPreferences) => void
  onAddRule?: (rule: ToolRuleDraft) => Promise<void> | void
  onRemoveRule?: (id: string) => Promise<void> | void
  onAddNetworkRule?: (rule: NetworkRuleDraft) => Promise<void> | void
  onRemoveNetworkRule?: (id: string) => Promise<void> | void
  onReloadRules?: () => void
  onSetProjectOverride?: (cwd: string, preset: PermissionPreset | 'inherit') => Promise<void> | void
  onReloadProjectOverrides?: () => void
}) {
  const [subView, setSubView] = useState<SubView>('main')
  const [advancedOpen, setAdvancedOpen] = useState(true)
  const [updatingProjectCwd, setUpdatingProjectCwd] = useState<string | null>(null)
  const [projectActionError, setProjectActionError] = useState('')

  const permissions: HostPermissionPreferences = value ?? { ...defaultHostPermissionPreferences }
  const disabled = loading || busy || saving
  const sandboxUnavailable = sandboxCapability ? sandboxCapability.supported === false : !supported
  const sandboxReason =
    sandboxCapability?.reason ?? reason ?? '当前设备无法使用受限沙箱，未命中显式允许的命令将在执行前逐条确认。'

  const effectiveMaxPreset: PermissionPreset = permissions.maxPreset ?? 'turbo'

  const mergedProjects = useMemo(() => {
    const map = new Map<string, { cwd: string; name?: string; override?: PermissionPreset }>()
    for (const project of projects) {
      if (!project.cwd) continue
      map.set(project.cwd, { cwd: project.cwd, name: project.name })
    }
    for (const entry of projectOverrides) {
      if (!entry.cwd) continue
      const existing = map.get(entry.cwd)
      map.set(entry.cwd, {
        cwd: entry.cwd,
        name: existing?.name,
        override: entry.preset,
      })
    }
    return Array.from(map.values())
  }, [projects, projectOverrides])

  const commitHost = (field: 'localPreset' | 'remotePreset', preset: PermissionPreset) => {
    onSave({ ...permissions, [field]: preset })
  }

  const commitMaxPreset = (nextMax: PermissionPreset) => {
    const nextLocal = narrowPermissionPreset(permissions.localPreset, nextMax)
    onSave({
      ...permissions,
      localPreset: nextLocal,
      maxPreset: nextMax,
    })
  }

  async function commitProjectOverride(cwd: string, preset: PermissionPreset | 'inherit') {
    if (!onSetProjectOverride || updatingProjectCwd !== null) return
    setProjectActionError('')
    setUpdatingProjectCwd(cwd)
    try {
      await onSetProjectOverride(cwd, preset)
    } catch (cause) {
      setProjectActionError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setUpdatingProjectCwd(null)
    }
  }

  if (subView === 'tool-rules') {
    return (
      <ToolRulesView
        mobile={mobile}
        rules={rules}
        loading={rulesLoading}
        saving={rulesSaving}
        error={rulesError}
        onBack={() => setSubView('main')}
        onAddRule={async (rule) => {
          if (!onAddRule) throw new Error('当前环境尚未接入规则写入能力')
          await onAddRule(rule)
        }}
        onRemoveRule={async (id) => {
          if (!onRemoveRule) throw new Error('当前环境尚未接入规则写入能力')
          await onRemoveRule(id)
        }}
        onRetry={onReloadRules}
      />
    )
  }

  if (subView === 'network-rules') {
    return (
      <NetworkRulesView
        mobile={mobile}
        rules={networkRules}
        loading={rulesLoading}
        saving={rulesSaving}
        error={rulesError}
        onBack={() => setSubView('main')}
        onAddRule={async (rule) => {
          if (!onAddNetworkRule) throw new Error('当前环境尚未接入网络规则写入能力')
          await onAddNetworkRule(rule)
        }}
        onRemoveRule={async (id) => {
          if (!onRemoveNetworkRule) throw new Error('当前环境尚未接入网络规则写入能力')
          await onRemoveNetworkRule(id)
        }}
        onRetry={onReloadRules}
      />
    )
  }

  return (
    <div className="m-0 flex min-w-0 flex-col gap-6 p-0">
      <div className="flex min-w-0 flex-col gap-2">
        <p className="text-xs leading-relaxed text-muted-foreground">控制智能体无需请求批准即可访问和运行的内容。</p>
        {!isLocalHost && (
          <div className="inline-flex w-fit max-w-full items-center gap-2 rounded-full border border-border/70 bg-secondary/50 px-3 py-1 text-xs text-foreground">
            <Server aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">正在配置远程主机：{hostLabel || '远程主机'}</span>
          </div>
        )}
      </div>

      {!loading && sandboxUnavailable && (
        <div
          role="status"
          className="flex min-w-0 items-start gap-2 rounded-xl border border-[color-mix(in_srgb,var(--warning)_35%,transparent)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] px-4 py-3 text-xs leading-relaxed"
        >
          <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--warning)]" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-medium text-foreground">沙箱不可用 · 逐条确认</p>
            <p className="break-words text-muted-foreground [overflow-wrap:anywhere]">{sandboxReason}</p>
          </div>
        </div>
      )}

      <SettingsGroup title="权限">
        <p className="text-xs leading-relaxed text-muted-foreground">
          {isLocalHost
            ? '配置智能体在本地和 远程 对话中可以执行的操作。'
            : '配置此主机新建会话的默认权限与最高权限上限。'}
        </p>
        <SettingsCard>
          {isLocalHost ? (
            <>
              <SettingsRow className="flex-nowrap">
                <div className="min-w-0 flex-1 basis-52">
                  <p className="font-medium text-foreground">此计算机</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">控制智能体可以执行的操作。</p>
                </div>
                <PresetSelect
                  ariaLabel="此计算机默认权限"
                  value={permissions.localPreset}
                  maxPreset={permissions.maxPreset}
                  sandboxUnavailable={sandboxUnavailable}
                  loading={loading}
                  disabled={disabled}
                  mobile={mobile}
                  onSelect={(next) => commitHost('localPreset', next)}
                />
              </SettingsRow>
              <SettingsRow className="flex-nowrap">
                <div className="min-w-0 flex-1 basis-52">
                  <p className="font-medium text-foreground">远程</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">控制 远程 对话的权限。</p>
                </div>
                <PresetSelect
                  ariaLabel="远程默认权限"
                  value={permissions.remotePreset}
                  loading={loading}
                  disabled={disabled}
                  mobile={mobile}
                  onSelect={(next) => commitHost('remotePreset', next)}
                />
              </SettingsRow>
            </>
          ) : (
            <>
              <SettingsRow className="flex-nowrap">
                <div className="min-w-0 flex-1 basis-52">
                  <p className="font-medium text-foreground">此主机默认权限</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                    控制此主机上新建会话默认可以执行的操作。
                  </p>
                </div>
                <PresetSelect
                  ariaLabel="此主机默认权限"
                  value={permissions.localPreset}
                  maxPreset={permissions.maxPreset}
                  sandboxUnavailable={sandboxUnavailable}
                  loading={loading}
                  disabled={disabled}
                  mobile={mobile}
                  onSelect={(next) => commitHost('localPreset', next)}
                />
              </SettingsRow>
              <SettingsRow className="flex-nowrap">
                <div className="min-w-0 flex-1 basis-52">
                  <p className="font-medium text-foreground">允许最高权限上限</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                    限制任何客户端或远程请求在此主机上可获得的最高权限。
                  </p>
                </div>
                <Select
                  value={effectiveMaxPreset}
                  disabled={disabled}
                  onValueChange={(next) => {
                    if (!isPermissionPreset(next) || next === effectiveMaxPreset) return
                    commitMaxPreset(next)
                  }}
                >
                  <SelectTrigger
                    aria-label="允许最高权限上限"
                    className={cn(
                      settingsControlClassName,
                      'w-auto min-w-[7.5rem] shrink-0 bg-secondary/60 px-3',
                      mobile && 'min-h-9',
                    )}
                  >
                    <CrossfadeText reserve={MAX_PRESET_LABELS} textClassName="truncate">
                      {MAX_PRESET_CHOICES.find((choice) => choice.value === effectiveMaxPreset)?.label ??
                        '不限（完全权限）'}
                    </CrossfadeText>
                  </SelectTrigger>
                  <SelectContent
                    side="bottom"
                    align="end"
                    className={cn(
                      'rounded-xl border-border/80 p-1 shadow-xl',
                      mobile ? 'w-[min(calc(100vw-32px),320px)]' : 'w-[264px]',
                    )}
                  >
                    {MAX_PRESET_CHOICES.map((choice) => (
                      <SelectItem
                        key={choice.value}
                        value={choice.value}
                        textValue={choice.label}
                        className={cn(
                          'min-w-0 rounded-lg px-2 py-1 [&>span:first-child]:block [&>span:first-child]:min-w-0 [&>span:first-child]:flex-1 [&>span:first-child]:overflow-hidden',
                          mobile && 'min-h-11',
                        )}
                      >
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate whitespace-nowrap text-[length:var(--text-chrome-base)] leading-snug text-foreground">
                            {choice.label}
                          </span>
                          <span
                            title={choice.description}
                            className="truncate whitespace-nowrap text-[length:var(--text-chrome-xs)] leading-snug text-muted-foreground"
                          >
                            {choice.description}
                          </span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </SettingsRow>
            </>
          )}

          <div className={cn('py-2', mobile ? 'px-0' : 'px-4')}>
            <CollapsibleSection
              variant="plain"
              title="高级"
              open={advancedOpen}
              onOpenChange={setAdvancedOpen}
              triggerClassName={cn('text-xs font-medium text-muted-foreground', mobile && 'min-h-9')}
              contentClassName="gap-0 divide-y divide-border/40 py-0"
            >
              <SettingsRow className="flex-nowrap px-0 py-3">
                <div className="min-w-0 flex-1 basis-52">
                  <div className="flex min-w-0 items-center gap-2">
                    <p className="font-medium text-foreground">工具权限</p>
                    <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-secondary px-2 text-[11px] font-medium text-muted-foreground tabular-nums">
                      {rules.length}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                    修改文件、终端和 MCP 工具的权限。
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setSubView('tool-rules')}
                  className={cn('shrink-0 rounded-full', mobile ? 'min-h-9 px-4' : 'h-8 px-4')}
                >
                  打开
                </Button>
              </SettingsRow>
              <SettingsRow className="flex-nowrap px-0 py-3">
                <div className="min-w-0 flex-1 basis-52">
                  <div className="flex min-w-0 items-center gap-2">
                    <p className="font-medium text-foreground">网络访问规则</p>
                    <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-secondary px-2 text-[11px] font-medium text-muted-foreground tabular-nums">
                      {networkRules.length}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                    配置内置网页读取与浏览器访问的 URL 规则。
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setSubView('network-rules')}
                  className={cn('shrink-0 rounded-full', mobile ? 'min-h-9 px-4' : 'h-8 px-4')}
                >
                  打开
                </Button>
              </SettingsRow>
            </CollapsibleSection>
          </div>
        </SettingsCard>
      </SettingsGroup>

      <SettingsGroup title="项目档位覆盖">
        <p className="text-xs leading-relaxed text-muted-foreground">
          为特定项目单独设置默认权限档位（保存在主机数据目录，不写入项目仓库）。
        </p>
        {(projectOverridesError || projectActionError) && (
          <ErrorLine
            message={projectActionError || projectOverridesError}
            className="text-xs"
            onDismiss={projectActionError ? () => setProjectActionError('') : undefined}
            actions={
              onReloadProjectOverrides && !projectActionError ? (
                <Button type="button" variant="outline" size="xs" onClick={onReloadProjectOverrides}>
                  重试
                </Button>
              ) : undefined
            }
          />
        )}
        <SettingsCard aria-busy={projectOverridesLoading}>
          {projectOverridesLoading && mergedProjects.length === 0 ? (
            <p role="status" className="px-4 py-6 text-center text-xs text-muted-foreground">
              正在读取项目权限覆写…
            </p>
          ) : mergedProjects.length === 0 ? (
            <p role="status" className="px-4 py-6 text-center text-xs text-muted-foreground">
              暂无已知项目或项目级权限覆写。
            </p>
          ) : (
            mergedProjects.map((project) => {
              const currentValue: PermissionPreset | 'inherit' = project.override ?? 'inherit'
              const isOverridden = project.override !== undefined
              const rowDisabled = disabled || updatingProjectCwd !== null || !onSetProjectOverride
              return (
                <SettingsRow key={project.cwd} className="gap-3">
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="truncate font-medium text-foreground">
                      {projectDisplayName(project.cwd, project.name)}
                    </p>
                    <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
                      {project.cwd}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {isOverridden && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={rowDisabled}
                        aria-label={`恢复 ${projectDisplayName(project.cwd, project.name)} 为继承全局`}
                        onClick={() => void commitProjectOverride(project.cwd, 'inherit')}
                        className={cn(
                          'shrink-0 text-muted-foreground hover:text-foreground',
                          mobile ? 'min-h-9 px-3 text-xs' : 'h-8 px-2 text-xs',
                        )}
                      >
                        <RotateCcw aria-hidden="true" className="size-3.5" />
                        继承全局
                      </Button>
                    )}
                    <Select
                      value={currentValue}
                      disabled={rowDisabled}
                      onValueChange={(next) => {
                        if (next === currentValue) return
                        if (next === 'inherit') {
                          void commitProjectOverride(project.cwd, 'inherit')
                          return
                        }
                        if (!isPermissionPreset(next)) return
                        if (next === 'auto' && sandboxUnavailable) return
                        void commitProjectOverride(project.cwd, next)
                      }}
                    >
                      <SelectTrigger
                        aria-label={`${projectDisplayName(project.cwd, project.name)} 权限档位`}
                        className={cn(
                          settingsControlClassName,
                          'w-auto min-w-[7rem] shrink-0 bg-secondary/60 px-3',
                          mobile && 'min-h-9',
                        )}
                      >
                        <CrossfadeText reserve={PROJECT_OVERRIDE_LABELS} textClassName="truncate">
                          {currentValue === 'inherit'
                            ? '继承全局'
                            : (permissionPresetChoices.find((choice) => choice.preset === currentValue)?.label ??
                              '继承全局')}
                        </CrossfadeText>
                      </SelectTrigger>
                      <SelectContent
                        side="bottom"
                        align="end"
                        className={cn(
                          'rounded-xl border-border/80 p-1 shadow-xl',
                          mobile ? 'w-[min(calc(100vw-32px),300px)]' : 'w-[280px]',
                        )}
                      >
                        <SelectItem
                          value="inherit"
                          textValue="继承全局"
                          className={cn(
                            'min-w-0 rounded-lg px-2 py-1 [&>span:first-child]:block [&>span:first-child]:min-w-0 [&>span:first-child]:flex-1 [&>span:first-child]:overflow-hidden',
                            mobile && 'min-h-11',
                          )}
                        >
                          <span className="flex min-w-0 flex-col">
                            <span className="truncate whitespace-nowrap text-[length:var(--text-chrome-base)] leading-snug text-foreground">
                              继承全局
                            </span>
                            <span className="truncate whitespace-nowrap text-[length:var(--text-chrome-xs)] leading-snug text-muted-foreground">
                              跟随主机默认。
                            </span>
                          </span>
                        </SelectItem>
                        {permissionPresetChoices.map((choice) => {
                          const exceedsMax =
                            permissions.maxPreset !== undefined &&
                            permissionPresetRank(choice.preset) > permissionPresetRank(permissions.maxPreset)
                          const autoUnavailable = choice.preset === 'auto' && sandboxUnavailable
                          return (
                            <SelectItem
                              key={choice.preset}
                              value={choice.preset}
                              textValue={choice.label}
                              disabled={exceedsMax || autoUnavailable}
                              className={cn(
                                'min-w-0 rounded-lg px-2 py-1 [&>span:first-child]:block [&>span:first-child]:min-w-0 [&>span:first-child]:flex-1 [&>span:first-child]:overflow-hidden',
                                mobile && 'min-h-11',
                              )}
                            >
                              <span className="flex min-w-0 flex-col">
                                <span className="flex min-w-0 items-center gap-1 whitespace-nowrap">
                                  <span className="truncate whitespace-nowrap text-[length:var(--text-chrome-base)] leading-snug text-foreground">
                                    {choice.label}
                                  </span>
                                  {exceedsMax && (
                                    <span className="shrink-0 whitespace-nowrap rounded bg-secondary px-1 py-0.5 text-[10px] leading-none text-muted-foreground">
                                      超出上限
                                    </span>
                                  )}
                                  {!exceedsMax && autoUnavailable && (
                                    <span className="shrink-0 whitespace-nowrap rounded bg-secondary px-1 py-0.5 text-[10px] leading-none text-muted-foreground">
                                      需可用沙箱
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
                            </SelectItem>
                          )
                        })}
                      </SelectContent>
                    </Select>
                  </div>
                </SettingsRow>
              )
            })
          )}
        </SettingsCard>
      </SettingsGroup>
    </div>
  )
}
