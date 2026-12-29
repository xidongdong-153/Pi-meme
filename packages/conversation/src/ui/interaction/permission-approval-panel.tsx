import * as React from 'react'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  FilePenLine,
  FileText,
  Globe,
  Plug,
  Puzzle,
  Shield,
  ShieldAlert,
  SquareTerminal,
  Wrench,
} from 'lucide-react'
import type {
  PermissionApprovalDecision,
  PiPermissionApprovalRequest,
  PiPermissionApprovalResponse,
} from '@pi-meme/contracts/permission-approval'
import type { PermissionResourceKind } from '@pi-meme/contracts/permissions'
import { Button } from '@pi-meme/ui/components/ui/button'
import { ErrorLine } from '@pi-meme/ui/components/error-line'
import { cn } from '@pi-meme/ui/lib/utils'
import { RetainedDisclosure, DisclosureDetails } from '../chat/conversation/retained-disclosure'
import { composingKey } from './interaction-queue'

export type PermissionApprovalRequestItem = PiPermissionApprovalRequest & {
  id: string
  sourceName?: string
}

export type PermissionApprovalPanelProps = {
  request: PermissionApprovalRequestItem
  queueIndex?: number
  queueTotal?: number
  mobile?: boolean
  onRespond: (id: string, response: PiPermissionApprovalResponse) => Promise<void> | void
}

const resourceIcons: Record<PermissionResourceKind, React.ComponentType<{ className?: string }>> = {
  command: SquareTerminal,
  unsandboxed: ShieldAlert,
  read_file: FileText,
  write_file: FilePenLine,
  mcp: Plug,
  plugin: Puzzle,
  browser: Globe,
  url: Globe,
  system_tool: Wrench,
}

const tailDangerPattern =
  /\|\s*(?:sh|bash|zsh|pwsh|powershell|python\d*|node|perl|ruby)\b|>>?\s*[/~]|[;&]\s*(?:rm|sudo|curl|wget|nc|scp|rsync|chmod|chown|dd|mkfs)\b/i

function isMultilineOrLong(preview: string): boolean {
  return preview.includes('\n') || preview.length > 120
}

function firstLinePreview(preview: string): string {
  const line = preview.split(/\r?\n/, 1)[0] ?? ''
  return line.length > 120 ? `${line.slice(0, 120)}…` : line
}

function hasTailDanger(preview: string): boolean {
  if (!isMultilineOrLong(preview)) return false
  const firstLine = preview.split(/\r?\n/, 1)[0] ?? ''
  const rest = preview.slice(firstLine.length)
  return tailDangerPattern.test(rest)
}

type OptionSpec = {
  key: '1' | '2' | '3' | '4'
  decision: PermissionApprovalDecision
  label: React.ReactNode
  disabled: boolean
  disabledReason?: string
}

export function PermissionApprovalPanel(props: PermissionApprovalPanelProps) {
  return <PermissionApprovalPanelContent key={props.request.id} {...props} />
}

function PermissionApprovalPanelContent({
  request,
  queueIndex,
  queueTotal,
  mobile = false,
  onRespond,
}: PermissionApprovalPanelProps) {
  const [selected, setSelected] = React.useState<PermissionApprovalDecision>('allow-once')
  const [instruction, setInstruction] = React.useState('')
  const [expanded, setExpanded] = React.useState(false)
  const [copyState, setCopyState] = React.useState<'idle' | 'copied' | 'failed'>('idle')
  const [submitting, setSubmitting] = React.useState(false)
  const [error, setError] = React.useState('')
  const submissionRef = React.useRef(false)
  const shouldFocusInputRef = React.useRef(false)
  const optionRefs = React.useRef<Partial<Record<PermissionApprovalDecision, HTMLButtonElement | null>>>({})
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)
  const headingId = React.useId()
  const previewDetailsId = React.useId()

  const isHighRisk = request.riskLevel === 'high' || request.riskLevel === 'critical'
  const showWarningBar = Boolean(request.requiresUnsandboxed || request.sensitiveTainted)
  const collapsiblePreview = isMultilineOrLong(request.targetPreview)
  const tailDanger = hasTailDanger(request.targetPreview)
  const showQueueBadge = typeof queueTotal === 'number' && queueTotal > 1
  const queueLabel = showQueueBadge ? `${(queueIndex ?? 0) + 1}/${queueTotal}` : undefined

  const candidateLabel = request.candidateRule?.displayLabel
  const hasCandidateRule = Boolean(request.candidateRule && candidateLabel)
  const sessionAllowed = request.allowedScopes.session && hasCandidateRule
  const globalAllowed = request.allowedScopes.global && hasCandidateRule
  const sessionDisabledReason = request.allowedScopes.session
    ? hasCandidateRule
      ? undefined
      : '当前操作不支持保存为会话规则'
    : (request.allowedScopes.sessionDisabledReason ?? '当前操作不支持本对话始终允许')
  const globalDisabledReason = request.allowedScopes.global
    ? hasCandidateRule
      ? undefined
      : '当前操作不支持保存为全局规则'
    : (request.allowedScopes.globalDisabledReason ?? '当前操作不支持全局始终允许')

  const options: OptionSpec[] = [
    {
      key: '1',
      decision: 'allow-once',
      label: '是，仅允许这一次',
      disabled: false,
    },
    {
      key: '2',
      decision: 'allow-session',
      label: hasCandidateRule ? (
        <>
          是，并在此对话中始终允许
          <strong className="font-semibold">“{candidateLabel}”</strong>
        </>
      ) : (
        '是，并在此对话中始终允许'
      ),
      disabled: !sessionAllowed,
      disabledReason: !sessionAllowed ? sessionDisabledReason : undefined,
    },
    {
      key: '3',
      decision: 'allow-global',
      label: hasCandidateRule ? (
        <>
          是，并始终允许
          <strong className="font-semibold">“{candidateLabel}”</strong>
        </>
      ) : (
        '是，并始终允许'
      ),
      disabled: !globalAllowed,
      disabledReason: !globalAllowed ? globalDisabledReason : undefined,
    },
    {
      key: '4',
      decision: 'deny',
      label: (
        <>
          <span>否</span>
          <span className="text-muted-foreground font-normal">（告诉智能体接下来该做什么）</span>
        </>
      ),
      disabled: false,
    },
  ]

  React.useEffect(() => {
    if (copyState !== 'copied') return
    const timer = window.setTimeout(setCopyState, 2000, 'idle')
    return () => window.clearTimeout(timer)
  }, [copyState])

  React.useEffect(() => {
    if (selected === 'deny' && shouldFocusInputRef.current && !mobile) {
      shouldFocusInputRef.current = false
      textareaRef.current?.focus()
    }
  }, [selected, mobile])

  function selectOption(decision: PermissionApprovalDecision, focusInput = false) {
    const spec = options.find((item) => item.decision === decision)
    if (!spec || spec.disabled || submitting) return
    setSelected(decision)
    setError('')
    if (decision === 'deny' && focusInput && !mobile) {
      if (selected === 'deny') textareaRef.current?.focus()
      else shouldFocusInputRef.current = true
    } else {
      shouldFocusInputRef.current = false
    }
  }

  async function respond(response: PiPermissionApprovalResponse) {
    if (submissionRef.current) return
    submissionRef.current = true
    setSubmitting(true)
    setError('')
    try {
      await onRespond(request.id, response)
    } catch (cause) {
      submissionRef.current = false
      setSubmitting(false)
      setError(`提交失败：${cause instanceof Error ? cause.message : String(cause)}`)
    }
  }

  function submitSelection() {
    if (submitting) return
    const active = options.find((item) => item.decision === selected)
    if (!active || active.disabled) return
    if (selected === 'deny') {
      const trimmed = instruction.trim()
      void respond(trimmed ? { permissionDecision: 'deny', instruction: trimmed } : { permissionDecision: 'deny' })
      return
    }
    void respond({ permissionDecision: selected })
  }

  function moveSelection(currentIndex: number, step: 1 | -1) {
    const count = options.length
    for (let offset = 1; offset <= count; offset++) {
      const next = options[(currentIndex + step * offset + count) % count]!
      if (!next.disabled) {
        selectOption(next.decision, false)
        optionRefs.current[next.decision]?.focus()
        return
      }
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(request.targetPreview)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }

  const ResourceIcon = resourceIcons[request.resourceKind] ?? Shield
  const warningText = request.requiresUnsandboxed
    ? '将在沙箱外运行，可直接访问宿主机文件与网络'
    : request.sensitiveTainted
      ? '本轮已读取敏感信息，请确认本次外发是否安全'
      : undefined
  const showMetaStrip =
    isHighRisk || Boolean(request.requiresUnsandboxed) || showQueueBadge || Boolean(request.sourceName)
  const previewHeaderNeeded = collapsiblePreview || copyState === 'failed'

  return (
    <section
      role="region"
      aria-labelledby={headingId}
      aria-busy={submitting}
      className={cn(
        'permission-approval-panel flex min-w-0 flex-col overflow-hidden mb-[var(--space-2)]',
        'rounded-[calc(var(--radius)*2.5)] border border-[color-mix(in_srgb,var(--foreground)_14%,var(--background))]',
        'bg-[color-mix(in_srgb,var(--foreground)_8%,var(--background))] text-foreground',
        'text-[var(--text-ui)] leading-5',
      )}
      onKeyDown={(event) => {
        if (submitting || composingKey({ isComposing: event.nativeEvent.isComposing, keyCode: event.keyCode })) return
        if (event.key === 'Escape') {
          event.preventDefault()
          void respond({ cancelled: true })
          return
        }
        if (event.ctrlKey || event.metaKey || event.altKey) return
        const target = event.target instanceof HTMLElement ? event.target : null
        const inEditable = Boolean(target?.closest('input, textarea, [contenteditable="true"]'))
        if (inEditable) {
          if (!mobile && event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            submitSelection()
          }
          return
        }
        if (/^[1-4]$/.test(event.key)) {
          const spec = options[Number(event.key) - 1]
          if (!spec || spec.disabled) return
          event.preventDefault()
          selectOption(spec.decision, spec.decision === 'deny')
          if (spec.decision !== 'deny' || mobile) optionRefs.current[spec.decision]?.focus()
          return
        }
        if (!mobile && event.key === 'Enter' && !target?.closest('[data-permission-action="true"]')) {
          event.preventDefault()
          submitSelection()
        }
      }}
    >
      <div className="flex min-w-0 flex-col gap-[var(--space-2)] p-[var(--space-4)] pb-[var(--space-3)]">
        <header className="flex min-w-0 items-start justify-between gap-[var(--space-2)]">
          <div className="flex min-w-0 items-center gap-[var(--space-2)]">
            <span
              aria-hidden="true"
              className={cn(
                'inline-flex size-4 shrink-0 items-center justify-center',
                isHighRisk
                  ? 'text-[var(--destructive)]'
                  : request.requiresUnsandboxed || request.sensitiveTainted
                    ? 'text-[var(--warning)]'
                    : 'text-foreground',
              )}
            >
              <ResourceIcon className="size-4" />
            </span>
            <h2 id={headingId} className="min-w-0 text-[var(--text-ui)] font-semibold leading-5 break-words">
              {request.title}
            </h2>
          </div>
          {showMetaStrip && (
            <div className="flex shrink-0 items-center gap-[var(--space-1)]">
              {request.sourceName && (
                <span className="max-w-32 truncate rounded-full bg-secondary px-2 py-0.5 text-xs text-muted-foreground">
                  {request.sourceName}
                </span>
              )}
              {request.requiresUnsandboxed && (
                <span className="rounded-full bg-[color-mix(in_srgb,var(--warning)_14%,transparent)] px-2 py-0.5 text-xs font-medium text-[var(--warning)] whitespace-nowrap">
                  沙箱外
                </span>
              )}
              {isHighRisk && (
                <span className="rounded-full bg-[color-mix(in_srgb,var(--destructive)_14%,transparent)] px-2 py-0.5 text-xs font-medium text-[var(--destructive)] whitespace-nowrap">
                  {request.riskLevel === 'critical' ? '极高风险' : '高风险'}
                </span>
              )}
              {queueLabel && (
                <span
                  role="status"
                  aria-label={`第 ${queueIndex !== undefined ? queueIndex + 1 : 1} 项，共 ${queueTotal} 项待审批`}
                  className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground whitespace-nowrap"
                >
                  {queueLabel}
                </span>
              )}
            </div>
          )}
        </header>

        {showWarningBar && warningText && (
          <p
            role="note"
            className="flex min-w-0 items-center gap-[var(--space-1)] rounded-[calc(var(--radius)*1)] bg-[color-mix(in_srgb,var(--warning)_12%,transparent)] px-[var(--space-2)] py-[var(--space-1)] text-xs leading-4 text-[var(--warning)]"
          >
            <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="min-w-0 break-words">{warningText}</span>
          </p>
        )}

        {request.targetPreview && (
          <div className="min-w-0 overflow-hidden rounded-[calc(var(--radius)*1)] border border-[color-mix(in_srgb,var(--foreground)_10%,transparent)] bg-[color-mix(in_srgb,var(--background)_45%,var(--foreground)_6%)]">
            {collapsiblePreview ? (
              <>
                <div className="flex min-w-0 items-center gap-[var(--space-1)] px-[var(--space-3)] py-[var(--space-2)]">
                  <code className="min-w-0 flex-1 truncate font-mono text-[var(--code-size)] leading-5 text-foreground select-text">
                    {firstLinePreview(request.targetPreview)}
                  </code>
                  {tailDanger && (
                    <span
                      title="后续行包含敏感管道、重定向或高危指令"
                      className="shrink-0 rounded-full bg-[color-mix(in_srgb,var(--warning)_14%,transparent)] px-2 py-0.5 text-xs font-medium text-[var(--warning)] whitespace-nowrap"
                    >
                      尾部含高危操作
                    </span>
                  )}
                  <button
                    type="button"
                    data-permission-action="true"
                    aria-label={copyState === 'copied' ? '已复制命令' : '复制命令'}
                    className={cn(
                      'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-[calc(var(--radius)*0.75)] text-muted-foreground transition-colors hover:bg-[color-mix(in_srgb,var(--foreground)_8%,transparent)] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      mobile ? 'size-9' : 'size-7',
                    )}
                    onClick={() => void handleCopy()}
                  >
                    {copyState === 'copied' ? (
                      <Check aria-hidden="true" className="size-3.5" />
                    ) : (
                      <Copy aria-hidden="true" className="size-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    data-permission-action="true"
                    aria-expanded={expanded}
                    aria-controls={previewDetailsId}
                    aria-label={expanded ? '收起完整命令' : '展开完整命令'}
                    className={cn(
                      'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-[calc(var(--radius)*0.75)] text-muted-foreground transition-colors hover:bg-[color-mix(in_srgb,var(--foreground)_8%,transparent)] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      mobile ? 'size-9' : 'size-7',
                    )}
                    onClick={() => setExpanded((value) => !value)}
                  >
                    <ChevronDown
                      aria-hidden="true"
                      className={cn(
                        'size-3.5 transition-transform duration-[240ms] [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
                        expanded ? 'rotate-180' : 'rotate-0',
                      )}
                    />
                  </button>
                </div>
                <RetainedDisclosure
                  open={expanded}
                  id={previewDetailsId}
                  aria-hidden={!expanded}
                  inert={!expanded}
                  className={cn(
                    'grid transition-[grid-template-rows,opacity] duration-[240ms] [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
                    expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
                  )}
                >
                  <DisclosureDetails>
                    {() => (
                      <pre className="max-h-44 overflow-auto overscroll-contain border-t border-[color-mix(in_srgb,var(--foreground)_10%,transparent)] px-[var(--space-3)] py-[var(--space-2)] font-mono text-[var(--code-size)] leading-5 text-foreground whitespace-pre-wrap [overflow-wrap:anywhere] select-text">
                        {request.targetPreview}
                      </pre>
                    )}
                  </DisclosureDetails>
                </RetainedDisclosure>
              </>
            ) : (
              <div className="flex min-w-0 items-center px-[var(--space-3)] py-[var(--space-2)]">
                <code className="min-w-0 flex-1 overflow-x-auto font-mono text-[var(--code-size)] leading-5 text-foreground whitespace-nowrap select-text">
                  {request.targetPreview}
                </code>
              </div>
            )}
            {previewHeaderNeeded && copyState === 'failed' && (
              <p role="alert" className="px-[var(--space-3)] pb-[var(--space-2)] text-xs text-[var(--destructive)]">
                复制失败，请重试
              </p>
            )}
          </div>
        )}

        <div role="radiogroup" aria-labelledby={headingId} className="flex flex-col gap-[var(--space-1)]">
          {options.map((option, index) => {
            const isSelected = selected === option.decision && !option.disabled
            return (
              <div key={option.decision} className="flex flex-col">
                <button
                  ref={(element) => {
                    optionRefs.current[option.decision] = element
                  }}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  aria-disabled={option.disabled || submitting ? true : undefined}
                  disabled={option.disabled || submitting}
                  tabIndex={isSelected ? 0 : -1}
                  className={cn(
                    'flex w-full items-start gap-[var(--space-2)] rounded-[calc(var(--radius)*1.25)] border px-[var(--space-2)] py-[var(--space-2)] text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    mobile ? 'min-h-11' : 'min-h-9',
                    option.disabled
                      ? 'border-transparent opacity-50 cursor-not-allowed'
                      : isSelected
                        ? 'border-[color-mix(in_srgb,var(--foreground)_16%,transparent)] bg-[color-mix(in_srgb,var(--foreground)_7%,transparent)] cursor-pointer'
                        : 'border-transparent hover:bg-[color-mix(in_srgb,var(--foreground)_5%,transparent)] cursor-pointer',
                    submitting && !option.disabled && 'cursor-default opacity-70',
                  )}
                  onClick={() => selectOption(option.decision, option.decision === 'deny')}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
                      event.preventDefault()
                      moveSelection(index, 1)
                    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
                      event.preventDefault()
                      moveSelection(index, -1)
                    } else if (event.key === 'Home') {
                      event.preventDefault()
                      const first = options.find((item) => !item.disabled)
                      if (first) {
                        selectOption(first.decision, false)
                        optionRefs.current[first.decision]?.focus()
                      }
                    } else if (event.key === 'End') {
                      event.preventDefault()
                      const last = [...options].reverse().find((item) => !item.disabled)
                      if (last) {
                        selectOption(last.decision, false)
                        optionRefs.current[last.decision]?.focus()
                      }
                    }
                  }}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'mt-[1px] inline-grid size-5 shrink-0 place-items-center rounded-[calc(var(--radius)*0.625)] border text-xs tabular-nums leading-none',
                      isSelected
                        ? 'border-[color-mix(in_srgb,var(--foreground)_22%,transparent)] bg-[color-mix(in_srgb,var(--foreground)_10%,transparent)] text-foreground'
                        : 'border-[color-mix(in_srgb,var(--foreground)_12%,transparent)] bg-[color-mix(in_srgb,var(--foreground)_5%,transparent)] text-muted-foreground',
                    )}
                  >
                    {option.key}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-[var(--space-1)]">
                    <span className="min-w-0 text-[var(--text-ui)] font-medium leading-5 break-words">
                      {option.label}
                    </span>
                    {option.disabledReason && (
                      <span className="text-xs leading-4 text-muted-foreground">{option.disabledReason}</span>
                    )}
                  </span>
                </button>
                {option.decision === 'deny' && (
                  <RetainedDisclosure
                    open={selected === 'deny'}
                    aria-hidden={selected !== 'deny'}
                    inert={selected !== 'deny'}
                    className={cn(
                      'grid transition-[grid-template-rows,opacity] duration-[240ms] [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
                      selected === 'deny' ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
                    )}
                  >
                    <DisclosureDetails>
                      {() => (
                        <div className="pt-[var(--space-1)] pl-7">
                          <div
                            className={cn(
                              'flex min-h-10 items-center rounded-[calc(var(--radius)*1.25)] border border-[color-mix(in_srgb,var(--foreground)_16%,transparent)] bg-[color-mix(in_srgb,var(--background)_45%,transparent)] px-[var(--space-3)] py-[var(--space-2)] transition-[border-color,box-shadow,background-color] duration-150',
                              'has-[textarea:focus]:border-[var(--composer-focus-border,var(--border))] has-[textarea:focus]:bg-[var(--composer-background-focus,var(--background))] has-[textarea:focus]:shadow-[var(--composer-focus-shadow,none)]',
                            )}
                          >
                            <textarea
                              ref={textareaRef}
                              aria-label="拒绝原因或后续指示"
                              placeholder="告诉智能体接下来该做什么（可选，留空直接拒绝）"
                              value={instruction}
                              disabled={submitting}
                              rows={1}
                              onChange={(event) => setInstruction(event.target.value)}
                              className={cn(
                                'w-full min-w-0 max-h-28 flex-1 resize-none border-0 bg-transparent p-0 text-foreground outline-none placeholder:text-muted-foreground [field-sizing:content]',
                                mobile ? 'text-base leading-6' : 'text-[var(--text-ui)] leading-5',
                              )}
                            />
                          </div>
                        </div>
                      )}
                    </DisclosureDetails>
                  </RetainedDisclosure>
                )}
              </div>
            )
          })}
        </div>
      </div>

      <footer className="flex flex-col gap-[var(--space-2)] px-[var(--space-4)] pb-[var(--space-3)]">
        {error && <ErrorLine message={error} className="text-xs text-[var(--destructive)]" />}
        <div className="flex items-center justify-end gap-[var(--space-2)]">
          <Button
            type="button"
            variant="ghost"
            size={mobile ? 'default' : 'sm'}
            data-permission-action="true"
            disabled={submitting}
            onClick={() => void respond({ cancelled: true })}
            className={cn('rounded-full text-foreground', mobile ? 'min-h-9 min-w-9 px-4' : 'px-3')}
          >
            跳过
          </Button>
          <Button
            type="button"
            variant="default"
            size={mobile ? 'default' : 'sm'}
            data-permission-action="true"
            disabled={submitting}
            onClick={submitSelection}
            className={cn('rounded-full font-semibold', mobile ? 'min-h-9 min-w-9 px-4' : 'px-4')}
          >
            {submitting ? '提交中…' : '提交'}
            {!mobile && !submitting && (
              <span aria-hidden="true" className="ml-1 opacity-80">
                ↵
              </span>
            )}
          </Button>
        </div>
      </footer>
    </section>
  )
}
