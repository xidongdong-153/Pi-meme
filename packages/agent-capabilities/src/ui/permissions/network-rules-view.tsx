import { useMemo, useState, type FormEvent } from 'react'
import { ArrowLeft, Plus, Trash2, X } from 'lucide-react'
import {
  networkUrlActions,
  permissionActions,
  validateNetworkAccessRuleInput,
  type NetworkAccessRule,
  type NetworkUrlAction,
  type PermissionAction,
} from '@pi-meme/contracts/permissions'
import { Button } from '@pi-meme/ui/components/ui/button'
import { CrossfadeText } from '@pi-meme/ui/components/crossfade-text'
import { Input } from '@pi-meme/ui/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@pi-meme/ui/components/ui/select'
import { ErrorLine } from '@pi-meme/ui/components/error-line'
import { SettingsCard, settingsControlClassName } from '@pi-meme/ui/components/settings'
import { cn } from '@pi-meme/ui/lib/utils'

export type NetworkRuleDraft = {
  action: PermissionAction
  urlAction: NetworkUrlAction
  pattern: string
  note?: string
}

export type NetworkRulesViewProps = {
  mobile?: boolean
  rules: readonly NetworkAccessRule[]
  loading?: boolean
  saving?: boolean
  error?: string
  onBack: () => void
  onAddRule: (rule: NetworkRuleDraft) => Promise<void> | void
  onRemoveRule: (id: string) => Promise<void> | void
  onRetry?: () => void
}

const URL_ACTIONS: readonly NetworkUrlAction[] = networkUrlActions

const ACTION_LABELS: Record<PermissionAction, string> = {
  deny: '拒绝',
  ask: '询问',
  allow: '允许',
}

const URL_ACTION_LABELS: Record<NetworkUrlAction, string> = {
  read_url: '读取网页（read_url）',
  execute_url: '交互访问（execute_url）',
  download_url: '下载文件（download_url）',
}

const ACTION_ORDER: Record<PermissionAction, number> = {
  deny: 0,
  ask: 1,
  allow: 2,
}

const ACTION_BADGE_CLASS: Record<PermissionAction, string> = {
  deny: 'border-[color-mix(in_srgb,var(--destructive)_35%,transparent)] bg-[color-mix(in_srgb,var(--destructive)_12%,transparent)] text-[var(--destructive)]',
  ask: 'border-[color-mix(in_srgb,var(--warning)_35%,transparent)] bg-[color-mix(in_srgb,var(--warning)_12%,transparent)] text-[var(--warning)]',
  allow:
    'border-[color-mix(in_srgb,var(--primary)_35%,transparent)] bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[var(--primary)]',
}

const DISPLAY_ACTION_FILTERS: readonly ('all' | PermissionAction)[] = ['all', 'deny', 'ask', 'allow']

function validateNetworkRuleDraft(draft: NetworkRuleDraft): string | undefined {
  const result = validateNetworkAccessRuleInput({
    action: draft.action,
    urlAction: draft.urlAction,
    pattern: draft.pattern,
    note: draft.note,
  })
  return result.ok ? undefined : result.error
}

export function NetworkRulesView({
  mobile = false,
  rules,
  loading = false,
  saving = false,
  error = '',
  onBack,
  onAddRule,
  onRemoveRule,
  onRetry,
}: NetworkRulesViewProps) {
  const [actionFilter, setActionFilter] = useState<'all' | PermissionAction>('all')
  const [formOpen, setFormOpen] = useState(false)
  const [action, setAction] = useState<PermissionAction>('allow')
  const [urlAction, setUrlAction] = useState<NetworkUrlAction>('read_url')
  const [pattern, setPattern] = useState('')
  const [note, setNote] = useState('')
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [removeError, setRemoveError] = useState('')

  const filteredRules = useMemo(() => {
    return rules
      .filter((rule) => actionFilter === 'all' || rule.action === actionFilter)
      .slice()
      .sort((a, b) => ACTION_ORDER[a.action] - ACTION_ORDER[b.action] || b.createdAt - a.createdAt)
  }, [rules, actionFilter])

  const busy = saving || submitting || removingId !== null
  const draftError = pattern.length > 0 ? validateNetworkRuleDraft({ action, urlAction, pattern, note }) : undefined

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const nextDraft: NetworkRuleDraft = {
      action,
      urlAction,
      pattern: pattern.trim(),
      ...(note.trim() ? { note: note.trim() } : {}),
    }
    const invalid = validateNetworkRuleDraft(nextDraft)
    if (invalid) {
      setFormError(invalid)
      return
    }
    setFormError('')
    setSubmitting(true)
    try {
      await onAddRule(nextDraft)
      setPattern('')
      setNote('')
      setFormOpen(false)
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleRemove(id: string) {
    if (busy) return
    setRemoveError('')
    setRemovingId(id)
    try {
      await onRemoveRule(id)
    } catch (cause) {
      setRemoveError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setRemovingId(null)
    }
  }

  return (
    <div className="m-0 flex min-w-0 flex-col gap-4 p-0">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <nav aria-label="权限设置面包屑" className="flex min-w-0 items-center gap-2 text-xs">
          <button
            type="button"
            onClick={onBack}
            aria-label="返回权限设置"
            className={cn(
              'inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 text-muted-foreground transition-colors hover:bg-secondary/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              mobile ? 'min-h-9' : 'h-7',
            )}
          >
            <ArrowLeft aria-hidden="true" className="size-3.5 shrink-0" />
            <span>权限</span>
          </button>
          <span aria-hidden="true" className="text-muted-foreground/60">
            /
          </span>
          <span className="truncate font-medium text-foreground">网络访问规则</span>
          <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-secondary px-2 text-chrome-xs font-medium text-muted-foreground tabular-nums">
            {rules.length}
          </span>
        </nav>
        <Button
          type="button"
          variant={formOpen ? 'secondary' : 'default'}
          size="sm"
          disabled={loading}
          onClick={() => {
            setFormError('')
            setFormOpen((open) => !open)
          }}
          className={cn('shrink-0 rounded-full', mobile ? 'min-h-9 px-4 text-xs' : 'h-8 px-3 text-xs')}
        >
          {formOpen ? (
            <>
              <X aria-hidden="true" className="size-3.5" />
              收起表单
            </>
          ) : (
            <>
              <Plus aria-hidden="true" className="size-3.5" />
              添加规则
            </>
          )}
        </Button>
      </div>

      <p className="rounded-lg border border-border/60 bg-secondary/35 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
        仅作用于内置网页读取与内置浏览器访问，不拦截终端命令的直接网络连接。
      </p>

      {formOpen && (
        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="flex min-w-0 flex-col gap-3 rounded-xl border border-border/70 bg-card/50 p-4"
        >
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label className="flex min-w-0 flex-col gap-1 text-xs">
              <span className="font-medium text-foreground">动作</span>
              <Select value={action} onValueChange={(next) => setAction(next as PermissionAction)} disabled={busy}>
                <SelectTrigger
                  aria-label="网络规则动作"
                  className={cn(settingsControlClassName, mobile ? 'min-h-11 text-sm' : 'h-8 text-xs')}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent side="bottom" align="start">
                  {permissionActions.map((entry) => (
                    <SelectItem key={entry} value={entry} className={cn(mobile ? 'min-h-11 text-sm' : 'text-xs')}>
                      {ACTION_LABELS[entry]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <label className="flex min-w-0 flex-col gap-1 text-xs">
              <span className="font-medium text-foreground">访问类型</span>
              <Select
                value={urlAction}
                onValueChange={(next) => setUrlAction(next as NetworkUrlAction)}
                disabled={busy}
              >
                <SelectTrigger
                  aria-label="访问类型"
                  className={cn(settingsControlClassName, mobile ? 'min-h-11 text-sm' : 'h-8 text-xs')}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent side="bottom" align="start">
                  {URL_ACTIONS.map((entry) => (
                    <SelectItem key={entry} value={entry} className={cn(mobile ? 'min-h-11 text-sm' : 'text-xs')}>
                      {URL_ACTION_LABELS[entry]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          </div>

          <label className="flex min-w-0 flex-col gap-1 text-xs">
            <span className="font-medium text-foreground">URL 或域名模式</span>
            <Input
              aria-label="URL 或域名模式"
              autoFocus={false}
              value={pattern}
              disabled={busy}
              aria-invalid={Boolean(draftError || formError)}
              onChange={(event) => {
                setPattern(event.target.value)
                if (formError) setFormError('')
              }}
              placeholder="例如 https://docs.example.com/* 或 http://localhost:3000/*"
              className={cn('font-mono', mobile ? 'min-h-11 text-base' : 'h-9 text-[var(--code-size)]')}
            />
          </label>

          <label className="flex min-w-0 flex-col gap-1 text-xs">
            <span className="font-medium text-muted-foreground">备注（可选）</span>
            <Input
              aria-label="网络规则备注"
              autoFocus={false}
              value={note}
              disabled={busy}
              onChange={(event) => setNote(event.target.value)}
              placeholder="简要记录添加原因"
              className={cn(mobile ? 'min-h-11 text-base' : 'h-8 text-xs')}
            />
          </label>

          {(formError || draftError) && <ErrorLine message={formError || draftError || ''} className="text-xs" />}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={submitting}
              onClick={() => {
                setFormError('')
                setFormOpen(false)
              }}
              className={cn(mobile ? 'min-h-9 px-4' : 'h-8 px-3')}
            >
              取消
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={busy || Boolean(draftError) || !pattern.trim()}
              className={cn('rounded-full', mobile ? 'min-h-9 px-4' : 'h-8 px-4')}
            >
              <CrossfadeText reserve={['保存中…', '保存规则']}>{submitting ? '保存中…' : '保存规则'}</CrossfadeText>
            </Button>
          </div>
        </form>
      )}

      <div role="group" aria-label="按动作筛选" className="flex flex-wrap items-center gap-1">
        {DISPLAY_ACTION_FILTERS.map((filter) => {
          const active = actionFilter === filter
          return (
            <button
              key={filter}
              type="button"
              aria-pressed={active}
              onClick={() => setActionFilter(filter)}
              className={cn(
                'cursor-pointer rounded-full px-3 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                mobile ? 'min-h-9' : 'h-7',
                active
                  ? 'bg-foreground/10 text-foreground'
                  : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
              )}
            >
              {filter === 'all' ? '全部' : ACTION_LABELS[filter]}
            </button>
          )
        })}
      </div>

      {error && (
        <ErrorLine
          message={error}
          className="text-xs"
          actions={
            onRetry && (
              <Button type="button" variant="outline" size="xs" onClick={onRetry}>
                重试
              </Button>
            )
          }
        />
      )}
      {removeError && <ErrorLine message={removeError} onDismiss={() => setRemoveError('')} className="text-xs" />}

      <SettingsCard aria-busy={loading}>
        {loading && rules.length === 0 ? (
          <p role="status" className="px-4 py-6 text-center text-xs text-muted-foreground">
            正在读取网络访问规则…
          </p>
        ) : filteredRules.length === 0 ? (
          <p role="status" className="px-4 py-6 text-center text-xs text-muted-foreground">
            {rules.length === 0 ? '尚未配置网络访问规则。' : '没有符合筛选条件的规则。'}
          </p>
        ) : (
          filteredRules.map((rule) => (
            <div
              key={rule.id}
              className={cn(
                'flex min-w-0 items-start justify-between gap-3 px-4 py-3 text-xs',
                mobile && 'min-h-11 px-0',
              )}
            >
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      'inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-chrome-xs font-medium',
                      ACTION_BADGE_CLASS[rule.action],
                    )}
                  >
                    {ACTION_LABELS[rule.action]}
                  </span>
                  <span className="shrink-0 font-medium text-foreground">{rule.urlAction}</span>
                  <span className="shrink-0 text-chrome-xs text-muted-foreground">
                    {rule.source === 'approval' ? '审批生成' : '手动'}
                  </span>
                </div>
                <code className="break-all font-mono text-[var(--code-size)] leading-relaxed text-foreground select-text [overflow-wrap:anywhere]">
                  {rule.pattern}
                </code>
                {rule.note && (
                  <p className="break-words text-chrome-xs text-muted-foreground [overflow-wrap:anywhere]">
                    {rule.note}
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label={`删除网络规则：${ACTION_LABELS[rule.action]} ${rule.urlAction} ${rule.pattern}`}
                disabled={busy}
                onClick={() => void handleRemove(rule.id)}
                className={cn(
                  'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-[var(--destructive)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40',
                  mobile ? 'min-h-9 min-w-9' : 'size-8',
                )}
              >
                <Trash2 aria-hidden="true" className="size-4" />
              </button>
            </div>
          ))
        )}
      </SettingsCard>
    </div>
  )
}
