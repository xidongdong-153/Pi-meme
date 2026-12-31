import * as React from 'react'
import { PluginToolCard } from '@pi-meme/ui/components/plugin-tool-card'
import type { ActivityItem } from '../model/types'
import { cn } from '@pi-meme/ui/lib/utils'
import type { ToolPermissionTrace } from '@pi-meme/contracts/permission-approval'
import {
  BookOpen,
  ChevronDown,
  Images,
  Pencil,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  SquareTerminal,
  Wrench,
} from 'lucide-react'
import {
  extractDiff,
  extractFilePatch,
  extractImages,
  fileChangeStats,
  formatDetailValue,
  hasDetailValue,
  isCommandExecution,
  parseToolMeta,
} from '../model/tool-details'
import { FileToolDiff } from './file-tool-diff'
import { ToolDiff } from './tool-diff'
import { ImageThumbnail } from '../content/message-image'
import { MessageImageViewer } from '../content/message-image-viewer'
import { ToolExecutionDetails } from './tool-execution-details'
import { DisclosureDetails, RetainedDisclosure } from './retained-disclosure'
import { deferOffscreenLayout } from './offscreen-layout'
import { ActivityDuration } from './activity-duration'

const MemoFileToolDiff = React.memo(FileToolDiff)
const NestedToolActivity = React.memo(NestedToolActivityContent)
export const ToolActivityRow = React.memo(ToolActivityRowContent)

const permissionShieldWrapperClassName = 'inline-flex size-[1.4em] shrink-0 items-center justify-center'

function renderPermissionShield(trace: ToolPermissionTrace | undefined) {
  if (!trace) return null
  if (trace.outcome === 'denied-policy' || trace.outcome === 'denied-user') {
    const label = trace.summary || (trace.outcome === 'denied-user' ? '已由用户拒绝或跳过' : '已被安全策略拒绝')
    return (
      <span
        role="img"
        title={label}
        aria-label={label}
        className={cn(permissionShieldWrapperClassName, 'text-[var(--destructive)]')}
      >
        <ShieldOff aria-hidden="true" className="size-3.5" />
      </span>
    )
  }
  const highRisk = trace.riskLevel === 'high' || trace.riskLevel === 'critical'
  const approvedOutsideOrHighRisk =
    (trace.outcome === 'approved-once' || trace.outcome === 'approved-rule') &&
    (trace.unsandboxedBypass || !trace.sandboxed || highRisk)
  if (approvedOutsideOrHighRisk || trace.unsandboxedBypass) {
    const label =
      trace.summary || (trace.unsandboxedBypass || !trace.sandboxed ? '人工批准 · 沙箱外执行' : '人工批准 · 高危操作')
    return (
      <span
        role="img"
        title={label}
        aria-label={label}
        className={cn(permissionShieldWrapperClassName, 'text-[var(--warning)]')}
      >
        <ShieldAlert aria-hidden="true" className="size-3.5" />
      </span>
    )
  }
  if (trace.sandboxed) {
    const label =
      trace.summary ||
      (trace.outcome === 'approved-once' || trace.outcome === 'approved-rule'
        ? '人工批准 · 沙箱内执行'
        : '沙箱内安全执行')
    return (
      <span
        role="img"
        title={label}
        aria-label={label}
        className={cn(permissionShieldWrapperClassName, 'text-muted-foreground')}
      >
        <ShieldCheck aria-hidden="true" className="size-3.5" />
      </span>
    )
  }
  return null
}

function ToolActivityRowContent({
  item,
  open,
  onToggle,
  isLive = true,
  isPaused = false,
  className,
  actions,
}: {
  item: ToolItem
  open: boolean
  onToggle: () => void
  isLive?: boolean
  isPaused?: boolean
  className?: string
  actions?: React.ReactNode
}) {
  const isRunning = isLive && item.status === 'running'
  const isError = item.status === 'error'

  const details = React.useMemo(() => describeToolDetails(item, isRunning), [item, isRunning])
  const { meta, waitStatus, hasToolDetails } = details
  const fileChange = React.useMemo(
    () =>
      !isRunning && !isError && (meta.kind === 'edit' || meta.kind === 'write')
        ? fileChangeStats(item.result)
        : undefined,
    [isRunning, isError, meta.kind, item.result],
  )
  const summary = meta.summary
  const IconComponent = {
    command: SquareTerminal,
    read: BookOpen,
    write: Pencil,
    edit: Pencil,
    image: Images,
    'image-generation': Images,
    search: Search,
    generic: Wrench,
    thinking: Sparkles,
  }[meta.kind]

  const hasDetail = hasToolDetails || details.showFullPath || Boolean(details.readRange)
  const detailsId = React.useId()
  const detailLabel =
    meta.fullPath || meta.systemOperation || details.isImageMedia ? summary : (item.name ?? '未知工具')
  const outcomeLabel = isError ? '失败' : waitStatus
  const detailAriaLabel = `工具详情：${detailLabel}${outcomeLabel ? `，${outcomeLabel}` : ''}${fileChange?.created ? '，新建文件' : ''}`
  const permissionShield = renderPermissionShield(item.permissionTrace)
  const showCommandDuration = isCommandExecution(item)

  return (
    <div
      ref={isRunning ? undefined : deferOffscreenLayout}
      className={cn('conversation-event min-w-0 select-none', className)}
    >
      <div className="flex min-w-0 items-center gap-1">
        <div
          role={hasDetail ? 'button' : undefined}
          aria-label={hasDetail ? detailAriaLabel : undefined}
          aria-expanded={hasDetail ? open : undefined}
          aria-controls={hasDetail ? detailsId : undefined}
          tabIndex={hasDetail ? 0 : undefined}
          onClick={() => hasDetail && onToggle()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              if (hasDetail) onToggle()
            }
          }}
          className={cn(
            'conversation-activity-toggle group/tool-toggle flex min-h-6 w-fit max-w-full min-w-0 items-center gap-2 rounded pr-1 cursor-pointer transition-colors',
            'text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            !hasDetail && 'cursor-default',
          )}
        >
          <span aria-hidden="true" className="inline-flex size-[1.4em] shrink-0 items-center justify-center">
            <IconComponent className="size-[1.15em] text-muted-foreground group-hover/tool-toggle:text-foreground" />
          </span>

          <span className="min-w-0 truncate">
            {summary}
            {outcomeLabel ? ` · ${outcomeLabel}` : ''}
          </span>

          {fileChange && (
            <span className="inline-flex shrink-0 gap-1 font-mono text-xs tabular-nums">
              <span className="text-[var(--color-success)]/85 group-hover/tool-toggle:text-[var(--color-success)] group-focus-visible/tool-toggle:text-[var(--color-success)]">
                +{fileChange.insertions}
              </span>
              <span className="text-destructive/85 group-hover/tool-toggle:text-destructive group-focus-visible/tool-toggle:text-destructive">
                −{fileChange.deletions}
              </span>
            </span>
          )}
          {fileChange?.created && !summary.startsWith('创建 ') && (
            <span className="shrink-0 text-xs text-muted-foreground">新建</span>
          )}

          {permissionShield}

          {showCommandDuration && (
            <ActivityDuration
              startedAt={item.startedAt}
              durationMs={item.durationMs}
              isRunning={isRunning}
              isPaused={isPaused}
              label="命令用时"
            />
          )}
          {hasDetail && (
            <span
              aria-hidden="true"
              className={cn(
                'inline-flex size-[1.4em] shrink-0 items-center justify-center text-xs text-muted-foreground/60 transition-[color,rotate] duration-200 ease-out motion-reduce:transition-none group-hover/tool-toggle:text-foreground group-focus-visible/tool-toggle:text-foreground',
                open ? 'rotate-0 opacity-100' : '-rotate-90',
              )}
            >
              <ChevronDown className="size-3.5" />
            </span>
          )}
        </div>
        {actions}
      </div>

      {hasDetail && (
        <RetainedDisclosure
          open={open}
          id={detailsId}
          aria-hidden={!open}
          inert={!open}
          className={cn(
            'grid transition-[grid-template-rows,opacity] duration-[240ms] ease-out motion-reduce:transition-none',
            open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
          )}
        >
          <DisclosureDetails>
            {() => (
              <ToolActivityDetails
                item={item}
                details={details}
                isLive={isLive}
                isRunning={isRunning}
                isPaused={isPaused}
              />
            )}
          </DisclosureDetails>
        </RetainedDisclosure>
      )}
    </div>
  )
}

type ToolItem = Extract<ActivityItem, { type?: 'tool' }>

const READ_SUMMARY_MAX_LINES = 12
const READ_SUMMARY_MAX_CHARS = 1200
const codemodeOutputHeaderPattern =
  /^(?:Script completed|Script failed)\nWall time (\d+(?:\.\d+)?) seconds\nOutput:\n\n?/

function executionCommand(item: ToolItem): string {
  if (item.command) return item.command
  const args = item.args as Record<string, unknown> | undefined
  if (typeof args?.command === 'string') return args.command
  if (typeof args?.CommandLine === 'string') return args.CommandLine
  if (typeof args?.cmd === 'string') return args.cmd
  return ''
}

function parseCodemodeOutput(text: string): { output: string; wallTime?: string } {
  const match = codemodeOutputHeaderPattern.exec(text)
  if (!match) return { output: text }
  return { output: text.slice(match[0].length), wallTime: `${match[1]}s` }
}

function summarizeReadText(text: string): string {
  if (!text) return ''
  const lines = text.split('\n')
  const byLines = lines.length > READ_SUMMARY_MAX_LINES
  let preview = byLines ? lines.slice(0, READ_SUMMARY_MAX_LINES).join('\n') : text
  let truncated = byLines
  if (preview.length > READ_SUMMARY_MAX_CHARS) {
    preview = preview.slice(0, READ_SUMMARY_MAX_CHARS)
    truncated = true
  }
  if (!truncated) return text
  const omittedLines = Math.max(0, lines.length - preview.split('\n').length)
  return omittedLines > 0
    ? `${preview}\n…（内容摘要，已省略后续 ${omittedLines} 行）`
    : `${preview}\n…（内容摘要，已截断，原文共 ${text.length} 字符）`
}

function describeToolDetails(item: ToolItem, isRunning: boolean) {
  const meta = parseToolMeta(item)
  const isError = item.status === 'error'
  const isFileMutation = meta.kind === 'edit' || meta.kind === 'write'
  const filePatch = isFileMutation && !isError && !isRunning ? extractFilePatch(item.result) : null
  const images = extractImages(item.result)
  const hasImages = images.length > 0
  const isImage = meta.kind === 'image'
  const isImageMedia = isImage || meta.kind === 'image-generation'
  const showFullPath = !filePatch && Boolean(meta.fullPath) && !isImageMedia && !hasImages
  const isStandardFileRead = meta.kind === 'read' && !meta.isSpecialRead && Boolean(meta.fullPath)
  const readRange = meta.readRange
  const script =
    item.name === 'codemode' &&
    item.args &&
    typeof item.args === 'object' &&
    'code' in item.args &&
    typeof item.args.code === 'string'
      ? item.args.code
      : undefined
  const isExecution = meta.kind === 'command' || script !== undefined
  const executionCode = isExecution ? (script ?? executionCommand(item)) : undefined
  const outputOmitted = isExecution && !isError && !isRunning && item.output === undefined && item.result === undefined
  const detailValue = isExecution || isImage || isError ? item.result : (item.result ?? item.args)
  const readOutput = () => {
    const output = item.output ?? formatDetailValue(detailValue)
    const isBrowserWait = meta.systemOperation === 'browser.waitFor'
    if (!meta.systemOperation || !(isError || hasImages || isBrowserWait)) return { rawText: output }
    try {
      const value = JSON.parse(output) as { status?: string } | null
      const status = isBrowserWait ? value?.status : undefined
      return {
        rawText: JSON.stringify(value, null, 2),
        waitStatus:
          status === 'matched'
            ? '已满足'
            : status === 'timed-out'
              ? '超时'
              : status === 'interrupted'
                ? '中断'
                : undefined,
      }
    } catch {
      return { rawText: output }
    }
  }
  const hasToolDetails =
    hasImages ||
    isError ||
    (isFileMutation
      ? Boolean(filePatch)
      : Boolean(
          (isExecution && (!outputOmitted || Boolean(executionCode))) ||
          item.children?.length ||
          item.source ||
          hasDetailValue(item.output ?? detailValue) ||
          extractDiff(item.result),
        ))
  const wait = meta.systemOperation === 'browser.waitFor' ? readOutput() : undefined
  return {
    meta,
    script,
    executionCode,
    outputOmitted,
    images,
    filePatch,
    isExecution,
    isImageMedia,
    isStandardFileRead,
    readRange,
    showFullPath,
    hasToolDetails,
    waitStatus: wait?.waitStatus,
    readText: () => (wait ?? readOutput()).rawText,
  }
}

function ToolActivityDetails({
  item,
  details,
  isLive,
  isRunning,
  isPaused,
}: {
  item: ToolItem
  details: ReturnType<typeof describeToolDetails>
  isLive: boolean
  isRunning: boolean
  isPaused: boolean
}) {
  const {
    meta,
    filePatch,
    images,
    isExecution,
    isImageMedia,
    isStandardFileRead,
    readRange,
    showFullPath,
    script,
    executionCode,
    outputOmitted,
    hasToolDetails,
  } = details
  const isError = item.status === 'error'
  const hasImages = images.length > 0
  const [previewIndex, setPreviewIndex] = React.useState<number | null>()
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  if (previewIndex != null && !images.length) setPreviewIndex(null)
  const rawText = React.useMemo(
    () => (hasToolDetails && !filePatch ? details.readText() : ''),
    [details, hasToolDetails, filePatch],
  )
  const codemodeOutput = React.useMemo(
    () => (script !== undefined ? parseCodemodeOutput(rawText) : undefined),
    [script, rawText],
  )
  const displayText = React.useMemo(
    () => (isStandardFileRead && !isError ? summarizeReadText(rawText) : rawText),
    [isStandardFileRead, isError, rawText],
  )
  const diff = React.useMemo(
    () => (isExecution || filePatch ? null : extractDiff(item.result)),
    [isExecution, filePatch, item.result],
  )
  const diffContent = React.useMemo(() => (diff ? <ToolDiff diff={diff} /> : undefined), [diff])
  const imageOnly =
    isImageMedia &&
    hasImages &&
    (!meta.systemOperation || !rawText) &&
    !isExecution &&
    !diff &&
    !item.children?.length &&
    !item.source
  const singleFilename = meta.fullPath?.split(/[\\/]/).pop()
  const imagePreviews = hasImages && (
    <>
      <div className="mt-2 mb-1 flex flex-wrap items-start gap-2.5">
        {images.map((image, index) => (
          <ImageThumbnail
            key={index}
            image={image}
            label={images.length > 1 ? `工具输出图片 ${index + 1}` : '工具输出图片'}
            filename={(images.length === 1 && singleFilename) || `image-${index + 1}`}
            variant={images.length > 1 ? 'gallery' : 'default'}
            className="m-0"
            onPreview={(trigger) => {
              triggerRef.current = trigger
              setPreviewIndex(index)
            }}
          />
        ))}
      </div>
      {previewIndex !== undefined && (
        <MessageImageViewer
          images={images}
          activeIndex={previewIndex}
          onActiveIndexChange={setPreviewIndex}
          triggerRef={triggerRef}
          filename={(images.length === 1 && singleFilename) || `image-${(previewIndex ?? 0) + 1}`}
        />
      )}
    </>
  )

  return (
    <>
      {showFullPath && (
        <p className="my-1 pl-6 font-mono text-xs whitespace-pre-wrap text-muted-foreground select-text [overflow-wrap:anywhere]">
          {meta.fullPath}
        </p>
      )}
      {readRange && (
        <p className="my-1 pl-6 font-mono text-xs text-muted-foreground/80 select-text">读取范围：{readRange}</p>
      )}
      {imagePreviews}
      {filePatch ? (
        <MemoFileToolDiff patch={filePatch} path={meta.fullPath} />
      ) : hasToolDetails ? (
        <div className="min-w-0">
          {(!imageOnly || isError) && (!outputOmitted || Boolean(executionCode)) && (
            <ToolExecutionDetails
              code={executionCode}
              output={isExecution ? (codemodeOutput ? codemodeOutput.output : rawText) : diff || displayText}
              isScript={script !== undefined}
              headerMeta={codemodeOutput?.wallTime}
              omitOutput={outputOmitted}
              isRunning={isRunning}
              isPaused={isPaused}
              isError={isError}
            >
              {diffContent}
            </ToolExecutionDetails>
          )}
          {Boolean(item.children?.length) && (
            <div className="mt-1.5 mb-0.5 ml-2.5 flex flex-col gap-1 border-l border-border/60 pl-3">
              {item.children!.map((child) => (
                <NestedToolActivity key={child.id} tool={child} isLive={isLive} isPaused={isPaused} />
              ))}
            </div>
          )}
          {!isError && <PluginToolCard tool={item} {...item.source} />}
        </div>
      ) : null}
    </>
  )
}

function NestedToolActivityContent({
  tool,
  isLive,
  isPaused,
}: {
  tool: import('../model/types').ToolRun
  isLive: boolean
  isPaused: boolean
}) {
  const [open, setOpen] = React.useState(false)
  const toggle = React.useCallback(() => setOpen((previous) => !previous), [])
  return (
    <div data-parent-tool={tool.parentToolCallId}>
      <ToolActivityRow item={tool} open={open} onToggle={toggle} isLive={isLive} isPaused={isPaused} />
    </div>
  )
}
