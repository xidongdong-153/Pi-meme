import { useMemo, useState, type FormEvent } from 'react'
import { ArrowLeft, Plus, Trash2, X } from 'lucide-react'
import {
  permissionActions,
  permissionResourceKinds,
  validatePermissionRuleInput,
  type PermissionAction,
  type PermissionResourceKind,
  type PermissionRule,
  type PermissionRuleMatchMode,
} from '@pi-meme/contracts/permissions'
import { Button } from '@pi-meme/ui/components/ui/button'
import { CrossfadeText } from '@pi-meme/ui/components/crossfade-text'
import { Input } from '@pi-meme/ui/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@pi-meme/ui/components/ui/select'
import { ErrorLine } from '@pi-meme/ui/components/error-line'
import { SettingsCard, settingsControlClassName } from '@pi-meme/ui/components/settings'
import { cn } from '@pi-meme/ui/lib/utils'

export type ToolRuleKind = Exclude<PermissionResourceKind, 'url'>
export type ToolRuleMatchMode = PermissionRuleMatchMode

export type ToolRuleDraft = {
  action: PermissionAction
  kind: ToolRuleKind
  target: string
  matchMode: ToolRuleMatchMode
  note?: string
}

export type ToolRulesViewProps = {
  mobile?: boolean
  rules: readonly PermissionRule[]
  loading?: boolean
  saving?: boolean
  error?: string
  onBack: () => void
  onAddRule: (rule: ToolRuleDraft) => Promise<void> | void
  onRemoveRule: (id: string) => Promise<void> | void
  onRetry?: () => void
}

const TOOL_RULE_KINDS = permissionResourceKinds.filter((kind): kind is ToolRuleKind => kind !== 'url')
const MATCH_MODES: readonly ToolRuleMatchMode[] = ['exact', 'prefix', 'glob', 'regex']

const ACTION_LABELS: Record<PermissionAction, string> = {
  deny: '拒绝',
  ask: '询问',
  allow: '允许',
}

const KIND_LABELS: Record<ToolRuleKind, string> = {
  command: '命令',
  read_file: '读取文件',
  write_file: '写入文件',
  mcp: 'MCP 工具',
  plugin: '插件',
  browser: '浏览器',
  system_tool: '系统工具',
  unsandboxed: '沙箱外命令（高级）',
}

const MATCH_MODE_LABELS: Record<PermissionRuleMatchMode, string> = {
  exact: '精确',
  prefix: '前缀',
  glob: '通配',
  regex: '正则匹配',
}

const ACTION_PLACEHOLDERS: Record<ToolRuleKind, string> = {
  command: '例如 git push 或 pnpm test',
  read_file: '例如 **/.env* 或 ~/.ssh/**',
  write_file: '例如 .git/hooks/**',
  mcp: '例如 github:* 或 github:create_pr',
  plugin: '例如 my-plugin:*',
  browser: '例如 upload 或 navigate:https://example.com',
  system_tool: '例如 system_write:schedules.*',
  unsandboxed: '精确命令，例如 docker ps',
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

function validateToolRuleDraft(draft: ToolRuleDraft): string | undefined {
  const result = validatePermissionRuleInput({
    action: draft.action,
    kind: draft.kind,
    target: draft.target,
    matchMode: draft.matchMode,
    note: draft.note,
  })
  return result.ok ? undefined : result.error
}

export function ToolRulesView({
  mobile = false,
  rules,
  loading = false,
  saving = false,
  error = '',
  onBack,
  onAddRule,
  onRemoveRule,
  onRetry,
}: ToolRulesViewProps) {
  const [actionFilter, setActionFilter] = useState<'all' | PermissionAction>('all')
  const [kindFilter, setKindFilter] = useState<'all' | ToolRuleKind>('all')
  const [formOpen, setFormOpen] = useState(false)
  const [action, setAction] = useState<PermissionAction>('deny')
  const [kind, setKind] = useState<ToolRuleKind>('command')
  const [matchMode, setMatchMode] = useState<ToolRuleMatchMode>('exact')
  const [target, setTarget] = useState('')
  const [note, setNote] = useState('')
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [removeError, setRemoveError] = useState('')

  const filteredRules = useMemo(() => {
    return rules
      .filter((rule) => actionFilter === 'all' || rule.action === actionFilter)
      .filter((rule) => kindFilter === 'all' || rule.kind === kindFilter)
      .slice()
      .sort((a, b) => ACTION_ORDER[a.action] - ACTION_ORDER[b.action] || b.createdAt - a.createdAt)
  }, [rules, actionFilter, kindFilter])

  const busy = saving || submitting || removingId !== null

  const draftError = target.length > 0 ? validateToolRuleDraft({ action, kind, target, matchMode, note }) : undefined

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const nextDraft: ToolRuleDraft = {
      action,
      kind,
      matchMode,
      target: target.trim(),
      ...(note.trim() ? { note: note.trim() } : {}),
    }
    const invalid = validateToolRuleDraft(nextDraft)
    if (invalid) {
      setFormError(invalid)
      return
    }
    setFormError('')
    setSubmitting(true)
    try {
      await onAddRule(nextDraft)
      setTarget('')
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
          <span className="truncate font-medium text-foreground">工具权限</span>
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

      <p className="text-xs leading-relaxed text-muted-foreground">
        按「拒绝 &gt; 询问 &gt; 允许」优先级裁决文件、终端、MCP、插件与系统工具调用。规则作用于当前主机全局。
      </p>

      {formOpen && (
        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="flex min-w-0 flex-col gap-3 rounded-xl border border-border/70 bg-card/50 p-4"
        >
          <div className="grid min-w-0 gap-3 sm:grid-cols-3">
            <label className="flex min-w-0 flex-col gap-1 text-xs">
              <span className="font-medium text-foreground">动作</span>
              <Select value={action} onValueChange={(next) => setAction(next as PermissionAction)} disabled={busy}>
                <SelectTrigger
                  aria-label="规则动作"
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
              <span className="font-medium text-foreground">资源类别</span>
              <Select value={kind} onValueChange={(next) => setKind(next as ToolRuleKind)} disabled={busy}>
                <SelectTrigger
                  aria-label="资源类别"
                  className={cn(settingsControlClassName, mobile ? 'min-h-11 text-sm' : 'h-8 text-xs')}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent side="bottom" align="start">
                  {TOOL_RULE_KINDS.map((entry) => (
                    <SelectItem key={entry} value={entry} className={cn(mobile ? 'min-h-11 text-sm' : 'text-xs')}>
                      {KIND_LABELS[entry]}（{entry}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <label className="flex min-w-0 flex-col gap-1 text-xs">
              <span className="font-medium text-foreground">匹配方式</span>
              <Select
                value={matchMode}
                onValueChange={(next) => setMatchMode(next as ToolRuleMatchMode)}
                disabled={busy}
              >
                <SelectTrigger
                  aria-label="匹配方式"
                  className={cn(settingsControlClassName, mobile ? 'min-h-11 text-sm' : 'h-8 text-xs')}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent side="bottom" align="start">
                  {MATCH_MODES.map((entry) => (
                    <SelectItem key={entry} value={entry} className={cn(mobile ? 'min-h-11 text-sm' : 'text-xs')}>
                      {MATCH_MODE_LABELS[entry]}（{entry}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          </div>

          <label className="flex min-w-0 flex-col gap-1 text-xs">
            <span className="font-medium text-foreground">目标规则</span>
            <Input
              aria-label="目标规则"
              autoFocus={false}
              value={target}
              disabled={busy}
              aria-invalid={Boolean(draftError || formError)}
              onChange={(event) => {
                setTarget(event.target.value)
                if (formError) setFormError('')
              }}
              placeholder={matchMode === 'regex' ? '例如 ^git\\s+push\\b' : ACTION_PLACEHOLDERS[kind]}
              className={cn('font-mono', mobile ? 'min-h-11 text-base' : 'h-9 text-[var(--code-size)]')}
            />
          </label>

          <label className="flex min-w-0 flex-col gap-1 text-xs">
            <span className="font-medium text-muted-foreground">备注（可选）</span>
            <Input
              aria-label="规则备注"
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
              disabled={busy || Boolean(draftError) || !target.trim()}
              className={cn('rounded-full', mobile ? 'min-h-9 px-4' : 'h-8 px-4')}
            >
              <CrossfadeText reserve={['保存中…', '保存规则']}>{submitting ? '保存中…' : '保存规则'}</CrossfadeText>
            </Button>
          </div>
        </form>
      )}

      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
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

        <Select value={kindFilter} onValueChange={(next) => setKindFilter(next as 'all' | ToolRuleKind)}>
          <SelectTrigger
            aria-label="按资源类别筛选"
            className={cn(settingsControlClassName, 'w-auto min-w-[8rem] shrink-0 bg-secondary/50 px-3')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent side="bottom" align="end">
            <SelectItem value="all" className={cn(mobile ? 'min-h-11 text-sm' : 'text-xs')}>
              全部类别
            </SelectItem>
            {TOOL_RULE_KINDS.map((entry) => (
              <SelectItem key={entry} value={entry} className={cn(mobile ? 'min-h-11 text-sm' : 'text-xs')}>
                {KIND_LABELS[entry]}（{entry}）
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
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
            正在读取工具权限规则…
          </p>
        ) : filteredRules.length === 0 ? (
          <p role="status" className="px-4 py-6 text-center text-xs text-muted-foreground">
            {rules.length === 0 ? '尚未配置工具权限规则。' : '没有符合筛选条件的规则。'}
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
                  <span className="shrink-0 font-medium text-foreground">{KIND_LABELS[rule.kind]}</span>
                  <span className="shrink-0 rounded-md bg-secondary px-2 py-0.5 text-chrome-xs text-muted-foreground">
                    {MATCH_MODE_LABELS[rule.matchMode]}
                  </span>
                  <span className="shrink-0 text-chrome-xs text-muted-foreground">
                    {rule.source === 'approval' ? '审批生成' : '手动'}
                  </span>
                </div>
                <code className="break-all font-mono text-[var(--code-size)] leading-relaxed text-foreground select-text [overflow-wrap:anywhere]">
                  {rule.target}
                </code>
                {rule.note && (
                  <p className="break-words text-chrome-xs text-muted-foreground [overflow-wrap:anywhere]">
                    {rule.note}
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label={`删除规则：${ACTION_LABELS[rule.action]} ${rule.kind} ${rule.target}`}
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
