import * as React from 'react'
import { PluginToolCard } from '@pi-meme/ui/components/plugin-tool-card'
import { PluginMessageActions } from '@pi-meme/ui/components/plugin-message-actions'
import type { ActivityItem } from '../model/types'
import { cn } from '@pi-meme/ui/lib/utils'
import { BookOpen, ChevronDown, Images, Monitor, Pencil, Search, Sparkles, SquareTerminal, Wrench } from 'lucide-react'
import {
  extractDiff,
  extractFilePatch,
  extractImages,
  fileChangeStats,
  formatDetailValue,
  isCommandExecution,
  parseComputerTool,
  parseToolMeta,
} from '../model/tool-details'
import { FileToolDiff } from './file-tool-diff'
import { runningActivityLabel } from '../model/activity-summary'
import { ToolDiff } from './tool-diff'
import { ImageThumbnail } from '../content/message-image'
import { imageSource } from '@pi-meme/ui/components/image-viewer'
import { toolMessageActionAnchor } from '../model/tool-message-action-anchor'
import { ToolExecutionDetails } from './tool-execution-details'
import { ComputerToolDetails } from './computer-tool-details'
import { RetainedDisclosure } from './retained-disclosure'
import { ActivityDuration } from './activity-duration'

const MemoFileToolDiff = React.memo(FileToolDiff)
const NestedToolActivity = React.memo(NestedToolActivityContent)
export const ToolActivityRow = React.memo(ToolActivityRowContent)

function ToolActivityRowContent({
  item,
  open,
  onToggle,
  isLive = true,
  isPaused = false,
  className,
  actions,
}: {
  item: Extract<ActivityItem, { type?: 'tool' }>
  open: boolean
  onToggle: () => void
  isLive?: boolean
  isPaused?: boolean
  className?: string
  actions?: React.ReactNode
}) {
  const isRunning = isLive && item.status === 'running'
  const isError = item.status === 'error'

  const meta = React.useMemo(() => parseToolMeta(item), [item])
  const computerInfo = React.useMemo(() => parseComputerTool(item), [item])
  const fileChange = React.useMemo(
    () =>
      !isRunning && !isError && (meta.kind === 'edit' || meta.kind === 'write')
        ? fileChangeStats(item.result)
        : undefined,
    [isRunning, isError, meta.kind, item.result],
  )
  const summary = isRunning && !isPaused ? runningActivityLabel([item]).replace(/…$/, '') : meta.summary
  const IconComponent = {
    command: SquareTerminal,
    read: BookOpen,
    write: Pencil,
    edit: Pencil,
    image: Images,
    'image-generation': Images,
    search: Search,
    computer: Monitor,
    generic: Wrench,
    thinking: Sparkles,
  }[meta.kind]

  const isFileMutation = meta.kind === 'edit' || meta.kind === 'write'
  const filePatch = React.useMemo(
    () => (isFileMutation && !isError && !isRunning ? extractFilePatch(item.result) : null),
    [isFileMutation, isError, isRunning, item.result],
  )
  const [hasOpened, setHasOpened] = React.useState(open)
  if (open && !hasOpened) setHasOpened(true)
  const diff = React.useMemo(() => extractDiff(item.result), [item.result])
  const images = React.useMemo(() => extractImages(item.result), [item.result])
  const hasImages = images.length > 0
  const isImage = meta.kind === 'image'
  const script =
    item.name === 'codemode' &&
    item.args &&
    typeof item.args === 'object' &&
    'code' in item.args &&
    typeof item.args.code === 'string'
      ? item.args.code
      : undefined
  const args = item.args as Record<string, unknown> | undefined
  const command =
    item.command ||
    (typeof args?.command === 'string'
      ? args.command
      : typeof args?.CommandLine === 'string'
        ? args.CommandLine
        : typeof args?.cmd === 'string'
          ? args.cmd
          : '')
  const isExecution = meta.kind === 'command' || script !== undefined
  const detailValue = isExecution || isImage || isError ? item.result : (item.result ?? item.args)
  const { rawText, waitStatus } = React.useMemo(() => {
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
  }, [item.output, detailValue, meta.systemOperation, isError, hasImages])
  const actionAnchor = React.useMemo(() => toolMessageActionAnchor(item, rawText), [item, rawText])
  const diffContent = React.useMemo(
    () => (!isExecution && diff ? <ToolDiff diff={diff} /> : undefined),
    [isExecution, diff],
  )
  const hasToolDetails =
    hasImages ||
    computerInfo !== undefined ||
    isError ||
    (isFileMutation
      ? Boolean(filePatch)
      : meta.kind !== 'read' && Boolean(isExecution || diff || rawText || item.children?.length || item.source))
  const hasDetail = hasToolDetails || Boolean(meta.fullPath)
  const detailsId = React.useId()
  const imageOnly =
    isImage &&
    hasImages &&
    (!meta.systemOperation || !rawText) &&
    !isExecution &&
    !diff &&
    !item.children?.length &&
    !item.source
  const detailLabel = meta.fullPath || meta.systemOperation ? summary : (item.name ?? '未知工具')
  const outcomeLabel = isError ? '失败' : waitStatus
  const detailAriaLabel = `工具详情：${detailLabel}${outcomeLabel ? `，${outcomeLabel}` : ''}${fileChange?.created ? '，新建文件' : ''}`

  const imagePreviews = hasImages && (
    <div className="flex flex-wrap">
      {images.map((image, index) => (
        <ImageThumbnail
          key={index}
          src={imageSource({ type: 'image', ...image })}
          label="工具输出图片"
          filename={meta.fullPath?.split(/[\\/]/).pop() || `image-${index + 1}`}
          remote={false}
        />
      ))}
    </div>
  )

  return (
    <div className={cn('conversation-event min-w-0 select-none', className)}>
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
            'conversation-activity-toggle group/tool-toggle flex min-h-6 w-fit max-w-full items-start gap-2 pr-1 rounded cursor-pointer transition-colors',
            'text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            !hasDetail && 'cursor-default',
          )}
        >
          <span
            aria-hidden="true"
            className="mt-[0.16em] inline-flex size-[1.4em] shrink-0 items-center justify-center"
          >
            <IconComponent className="size-[1.15em] text-muted-foreground group-hover/tool-toggle:text-foreground" />
          </span>

          <span className="min-w-0 truncate">
            {isError ? summary.replace(/^已/u, '') : summary}
            {outcomeLabel ? ` · ${outcomeLabel}` : ''}
          </span>

          {fileChange && (
            <span className="inline-flex shrink-0 gap-1 font-mono tabular-nums">
              <span className="group-hover/tool-toggle:text-emerald-600 group-focus-visible/tool-toggle:text-emerald-600 dark:group-hover/tool-toggle:text-emerald-400 dark:group-focus-visible/tool-toggle:text-emerald-400">
                +{fileChange.insertions}
              </span>
              <span className="group-hover/tool-toggle:text-rose-600 group-focus-visible/tool-toggle:text-rose-600 dark:group-hover/tool-toggle:text-rose-400 dark:group-focus-visible/tool-toggle:text-rose-400">
                −{fileChange.deletions}
              </span>
            </span>
          )}
          {fileChange?.created && !summary.startsWith('已创建 ') && (
            <span className="shrink-0 text-xs text-muted-foreground">新建</span>
          )}

          {isCommandExecution(item) && (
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
                'mt-[0.16em] inline-flex size-[1.4em] shrink-0 items-center justify-center text-muted-foreground/70 transition-[rotate] duration-200 ease-out motion-reduce:transition-none',
                open ? 'rotate-0 opacity-100' : '-rotate-90',
              )}
            >
              <ChevronDown className="size-3.5" />
            </span>
          )}
        </div>
        {actions === undefined ? actionAnchor && <PluginMessageActions {...actionAnchor} /> : actions}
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
          <div className="min-h-0 overflow-hidden">
            {!filePatch && meta.fullPath && (
              <p className="my-1 pl-6 font-mono text-xs whitespace-pre-wrap text-muted-foreground select-text [overflow-wrap:anywhere]">
                {meta.fullPath}
              </p>
            )}
            {imagePreviews}
            {filePatch ? (
              hasOpened && <MemoFileToolDiff patch={filePatch} path={meta.fullPath} />
            ) : hasToolDetails ? (
              <div className="min-w-0">
                {computerInfo ? (
                  <ComputerToolDetails
                    info={computerInfo}
                    result={item.result}
                    isRunning={isRunning}
                    isPaused={isPaused}
                    isError={isError}
                    hasImages={hasImages}
                  />
                ) : (
                  (!imageOnly || isError) && (
                    <ToolExecutionDetails
                      code={isExecution ? (script ?? command) : undefined}
                      output={isExecution ? rawText : diff || rawText}
                      isScript={script !== undefined}
                      isRunning={isRunning}
                      isPaused={isPaused}
                      isError={isError}
                    >
                      {diffContent}
                    </ToolExecutionDetails>
                  )
                )}
                {item.children?.map((child) => (
                  <NestedToolActivity
                    key={child.id}
                    tool={child}
                    isLive={isLive}
                    isPaused={isPaused}
                    parentOpen={open}
                  />
                ))}
                {!isError && <PluginToolCard tool={item} {...item.source} />}
              </div>
            ) : null}
          </div>
        </RetainedDisclosure>
      )}
    </div>
  )
}

function NestedToolActivityContent({
  tool,
  isLive,
  isPaused,
  parentOpen,
}: {
  tool: import('../model/types').ToolRun
  isLive: boolean
  isPaused: boolean
  parentOpen: boolean
}) {
  const [open, setOpen] = React.useState(false)
  const toggle = React.useCallback(() => setOpen((previous) => !previous), [])
  if (!parentOpen && open) setOpen(false)
  return (
    <div className="mt-1" data-parent-tool={tool.parentToolCallId}>
      <ToolActivityRow item={tool} open={open} onToggle={toggle} isLive={isLive} isPaused={isPaused} />
    </div>
  )
}
