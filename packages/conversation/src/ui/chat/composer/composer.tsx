import type { TaskMode, QueuedInput } from '@pi-meme/contracts/plan'
import * as React from 'react'
import type { ClipboardEvent, DragEvent, ReactNode, RefObject } from 'react'
import { Undo2, X } from 'lucide-react'
import { builtinCommandIcons } from '@pi-meme/ui/assets/builtin'
import {
  fileReferenceBasename,
  fileReferenceLocationLabel,
  formatFileReferenceFullLabel,
  type FileCodeReference,
} from '@pi-meme/contracts/file-references'
import { FileIcon } from '@pi-meme/ui/components/file-icon'
import type { ChatBridge } from '@pi-meme/contracts/desktop'
import type { PiSlashCommand } from '@pi-meme/contracts/pi'
import type { ChatState } from '../model/types'
import { cn } from '@pi-meme/ui/lib/utils'
import { useDelayedFlag } from '@pi-meme/ui/lib/use-delayed-flag'
import type { ComposerAttachment } from './image-attachment'
import { useComposerFiles } from './use-composer-files'
import { ComposerEditor } from './composer-editor'
import type { ComposerBrowserTab } from './file-suggestions'
import type { ComposerDraftStore } from './composer-state'
import { ComposerToolbar } from './composer-toolbar'
import type { TaskControl } from './task-control'
import { ComposerAttachments } from './composer-attachments'
import { ComposerQueues } from './composer-queues'
import { ComposerSnowfallCap, ComposerSnowfallFrost } from './composer-snowfall'
import type { ComposerGoalToken } from './editor-plan-goal-tokens'

export type { ComposerGoalToken, ComposerGoalTokenStatus } from './editor-plan-goal-tokens'
export type ComposerGoalPopoverAnchor = { getBoundingClientRect: () => DOMRect }
export type ComposerPlanToken = { onDismissDraft?: () => void }

export type AgentPluginOption = {
  id: string
  name: string
  description?: string
  iconUrl?: string
}

export type ComposerAgentPlugins = {
  options: AgentPluginOption[]
  selected: AgentPluginOption[]
  mentions: AgentPluginOption[]
  select: (id: string) => Promise<boolean>
  loading: boolean
  saving: boolean
  disabledReason?: string
  change: (ids: string[]) => Promise<boolean>
}

export type ComposerProps = {
  mobile?: boolean
  renderMobilePlusMenu?: (actions: { onAddFiles: () => void; close: (onClosed?: () => void) => void }) => ReactNode
  placeholder?: string
  compact?: boolean
  composerStore?: ComposerDraftStore
  files?: ReturnType<typeof useComposerFiles>
  mode?: TaskMode
  onMode?: (mode: TaskMode) => void
  onPlanCommand?: (text: string) => void
  onGoalCommand?: (text: string) => void
  onCompact?: () => void
  swarmEnabled?: boolean
  /** 已有对话后才提供压缩和命名。默认提供，避免未接线的调用方把命令藏掉。 */
  sessionStarted?: boolean
  sessionName?: string
  sessionNameSuggestion?: import('@pi-meme/ui/components/session-name-input').SessionNameSuggestion
  onRenameSession?: (name: string) => Promise<void>
  planToken?: ComposerPlanToken
  goalToken?: ComposerGoalToken
  /** 按锚点渲染 GoalPopover（由上层组合根注入，避免 conversation 反向依赖 automation）。 */
  renderGoalPopover?: (anchorRef: RefObject<ComposerGoalPopoverAnchor>) => ReactNode
  recoveredInputs?: QueuedInput[]
  onRestoreQueuedInput?: (input: QueuedInput) => void
  sessionKey?: string
  editorKey?: string
  attachmentContextKey?: string
  uploadAttachment: ChatBridge['uploadAttachment']
  projectPath?: string
  loadProjectFiles?: ChatBridge['getProjectFiles']
  browserTabs?: ComposerBrowserTab[]
  selectedSkills: PiSlashCommand[]
  onSkills: (skills: PiSlashCommand[]) => void
  fileReferences?: FileCodeReference[]
  fileReferenceAnchors?: Record<string, number>
  onRemoveFileReference?: (id: string) => void
  onOpenFileReference?: (ref: FileCodeReference) => void
  agentPlugins?: ComposerAgentPlugins
  mcp?: {
    load: import('@pi-meme/contracts/mcp').McpBridge['getMcpCatalog']
    check: import('@pi-meme/contracts/mcp').McpBridge['checkMcpService']
    sessionKey?: string
    available: boolean
    openSettings: (target: import('@pi-meme/contracts/mcp').McpTarget) => void
  }
  draft: string
  onDraft: (value: string) => void
  /** 空草稿时显示的下一步提示。Tab 填入草稿，不发送。 */
  hint?: string
  onAcceptHint?: () => void
  onDismissHint?: () => void
  attachments: ComposerAttachment[]
  onAddImages: (images: ComposerAttachment[]) => void
  onRemoveImage: (id: string) => void
  taskControl?: TaskControl
  queuesMessage: boolean
  queuePaused?: boolean
  activeConfiguration?: import('@pi-meme/contracts/plan').MessageConfiguration
  activeMode?: TaskMode
  editingQueue?: boolean
  onResumeQueue?: () => void
  onSteerQueueInput?: (id: string) => void
  onDeleteQueueInput?: (id: string) => void
  onEditQueueInput?: (id: string) => void
  running: boolean
  disabled: boolean
  editorDisabled?: boolean
  queues: Pick<ChatState, 'steering' | 'followUp'>
  onSend: () => void
  onClearQueue: () => void
  commands: PiSlashCommand[]
  onOpenCommands: () => void
  /** 扩展挂件、状态与占用展示由 desktop 组合后作为节点传入 */
  widgetsAbove: ReactNode
  widgetsBelow: ReactNode
  statusBadges: ReactNode
  focusVersion: number
  onError: (message: string) => void
  model: ReactNode
  access: ReactNode
  contextUsage: ReactNode
  onCancelEdit: () => void
  snowfall?: boolean
  snowfallCap?: boolean
}

export function Composer({
  mobile = false,
  renderMobilePlusMenu,
  placeholder,
  compact,
  composerStore,
  files: sharedFiles,
  mode,
  onPlanCommand,
  onGoalCommand,
  onCompact,
  swarmEnabled = true,
  sessionStarted,
  sessionName,
  sessionNameSuggestion,
  onRenameSession,
  planToken,
  goalToken,
  renderGoalPopover,
  recoveredInputs,
  onRestoreQueuedInput,
  sessionKey,
  editorKey,
  attachmentContextKey,
  uploadAttachment,
  projectPath,
  loadProjectFiles,
  browserTabs,
  selectedSkills,
  onSkills,
  fileReferences = [],
  fileReferenceAnchors = {},
  onRemoveFileReference,
  onOpenFileReference,
  agentPlugins,
  mcp,
  draft,
  onDraft,
  hint,
  onAcceptHint,
  onDismissHint,
  attachments,
  onAddImages,
  onRemoveImage,
  running,
  taskControl,
  queuesMessage,
  queuePaused,
  activeConfiguration,
  activeMode,
  editingQueue,
  onResumeQueue,
  onSteerQueueInput,
  onDeleteQueueInput,
  onEditQueueInput,
  disabled,
  editorDisabled = disabled,
  queues,
  onSend,
  onClearQueue,
  commands,
  onOpenCommands,
  widgetsAbove,
  widgetsBelow,
  statusBadges,
  focusVersion,
  onError,
  model,
  access,
  contextUsage,
  onCancelEdit,
  snowfall = false,
  snowfallCap = true,
}: ComposerProps) {
  const [dragging, setDragging] = React.useState(false)
  const ownedFiles = useComposerFiles({
    contextKey: JSON.stringify([attachmentContextKey, editingQueue]),
    sessionKey,
    disabled: disabled || Boolean(sharedFiles),
    uploadAttachment,
    onAdd: onAddImages,
    onError,
  })
  const files = sharedFiles ?? ownedFiles
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const hasQueue = queues.steering.length > 0 || queues.followUp.length > 0
  const hasContent = Boolean(draft.trim() || selectedSkills.length || fileReferences.length || attachments.length)
  const submitBlocked = disabled || Boolean(taskControl?.pending) || files.uploading || Boolean(agentPlugins?.saving)
  const canSubmit = !submitBlocked && hasContent
  const showSubmitBlocked = useDelayedFlag(submitBlocked)
  const canVisuallySubmit = hasContent && !showSubmitBlocked

  function cancelEdit() {
    files.cancel()
    onCancelEdit()
  }

  function paste(event: ClipboardEvent<HTMLDivElement>) {
    const images = Array.from(event.clipboardData.items)
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null)
    if (!images.length) return
    event.preventDefault()
    void files.addFiles(images)
  }

  function drop(event: DragEvent<HTMLFormElement>) {
    event.preventDefault()
    setDragging(false)
    void files.addFiles(Array.from(event.dataTransfer.files))
  }

  return (
    <>
      <ComposerQueues
        {...{
          queues,
          queuePaused,
          running,
          mode: activeMode ?? mode ?? 'default',
          activeConfiguration,
          disabled: disabled || Boolean(taskControl?.pending),
          onResumeQueue,
          onSteerQueueInput,
          onDeleteQueueInput,
          onEditQueueInput,
        }}
      />
      <form
        aria-label="消息输入"
        className={cn(
          'composer @container relative flex flex-col',
          mobile
            ? 'composer-mobile rounded-[26px] border border-[var(--surface-hairline)] px-4 py-3 shadow-md'
            : 'rounded-xl border border-border/75 p-2 shadow-xs',
          compact && !mobile && 'composer-compact',
          dragging && 'composer-dragging ring-2 ring-primary/40',
        )}
        onSubmit={(event) => {
          event.preventDefault()
          if (canSubmit && !files.isUploading()) onSend()
        }}
        onDragEnter={(event) => {
          if (!disabled && event.dataTransfer.types.includes('Files')) setDragging(true)
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
        }}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('Files')) event.preventDefault()
        }}
        onDrop={drop}
      >
        {snowfall && snowfallCap && <ComposerSnowfallCap />}
        {snowfall && snowfallCap && <ComposerSnowfallFrost />}
        {/* 隐藏的附件文件选择器 */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          disabled={disabled}
          className="hidden"
          onChange={(event) => {
            if (event.target.files?.length) {
              void files.addFiles(Array.from(event.target.files))
              event.target.value = ''
            }
          }}
        />

        {widgetsAbove}
        {!mobile && statusBadges}

        {editingQueue && (
          <div className="mb-1 flex h-7 items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-2 text-[length:var(--text-chrome-sm)]">
            <span className="truncate text-foreground">正在编辑排队消息</span>
            <button
              type="button"
              disabled={disabled}
              onClick={cancelEdit}
              aria-label="取消编辑排队消息"
              title="取消编辑排队消息"
              className="inline-flex size-5 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <X className="size-3" aria-hidden="true" />
            </button>
          </div>
        )}

        {recoveredInputs?.map((input) => (
          <div key={input.id} className="mb-1 flex items-center gap-2 rounded border border-border px-2 py-1 text-xs">
            <span className="min-w-0 flex-1 truncate">
              {input.mode === 'plan' ? '计划草稿' : '草稿'}：{input.text || '图片消息'}
              {input.images?.length ? `（${input.images.length} 张图片）` : ''}
            </span>
            <button
              type="button"
              aria-label="恢复排队草稿"
              title="恢复排队草稿"
              disabled={disabled || editingQueue}
              className="inline-flex size-6 items-center justify-center rounded-md hover:bg-secondary disabled:opacity-40"
              onClick={() => {
                files.cancel()
                onRestoreQueuedInput?.(input)
              }}
            >
              <Undo2 className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        ))}
        {mobile &&
          (Boolean(planToken) ||
            goalToken?.status === 'draft' ||
            selectedSkills.length > 0 ||
            fileReferences.length > 0) && (
            <div className="mb-2 flex flex-wrap items-center gap-2">
              {planToken && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => planToken.onDismissDraft?.()}
                  aria-label="关闭计划模式"
                  title="关闭计划模式"
                  className="inline-flex h-7 max-w-full items-center gap-1 rounded-full bg-secondary px-3 text-xs text-foreground transition-colors active:bg-secondary/70 disabled:opacity-45"
                >
                  <img
                    src={builtinCommandIcons.plan}
                    alt=""
                    draggable={false}
                    className="size-3.5 shrink-0 object-contain"
                  />
                  <span className="truncate">/plan</span>
                  <X className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                </button>
              )}
              {goalToken?.status === 'draft' && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => goalToken.onDismissDraft?.()}
                  aria-label="取消创建目标"
                  title="取消创建目标"
                  className="inline-flex h-7 max-w-full items-center gap-1 rounded-full bg-secondary px-3 text-xs text-foreground transition-colors active:bg-secondary/70 disabled:opacity-45"
                >
                  <img
                    src={builtinCommandIcons.goal}
                    alt=""
                    draggable={false}
                    className="size-3.5 shrink-0 object-contain"
                  />
                  <span className="truncate">/goal</span>
                  <X className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                </button>
              )}
              {selectedSkills.map((skill) => (
                <button
                  key={skill.name}
                  type="button"
                  disabled={disabled}
                  onClick={() => onSkills(selectedSkills.filter((item) => item.name !== skill.name))}
                  aria-label={`移除技能：${skill.name}`}
                  className="inline-flex h-7 max-w-full items-center gap-1 rounded-full bg-secondary px-3 text-xs text-foreground transition-colors active:bg-secondary/70 disabled:opacity-45"
                >
                  <span className="truncate">/{skill.name}</span>
                  <X className="size-3 shrink-0 text-muted-foreground" />
                </button>
              ))}
              {fileReferences.map((ref) => {
                const location = fileReferenceLocationLabel(ref)
                const isHeadingLocation = ref.startLine === undefined && Boolean(ref.headingId)
                return (
                  <span
                    key={ref.id}
                    className="composer-file-ref-pill composer-file-ref-pill-stacked"
                    title={formatFileReferenceFullLabel(ref)}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenFileReference?.(ref)}
                      aria-label={`打开代码引用：${formatFileReferenceFullLabel(ref)}`}
                      className="inline-flex min-w-0 flex-initial items-center gap-1 overflow-hidden"
                    >
                      <FileIcon path={ref.path} className="size-3.5 shrink-0" />
                      <span className="composer-file-ref-text">
                        <span className="composer-file-ref-name">{fileReferenceBasename(ref.path)}</span>
                        {location && (
                          <span
                            className={cn(
                              'composer-file-ref-loc',
                              isHeadingLocation && 'composer-file-ref-loc-heading',
                            )}
                          >
                            {location}
                          </span>
                        )}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() =>
                        composerStore ? composerStore.removeFileReference(ref.id) : onRemoveFileReference?.(ref.id)
                      }
                      aria-label={`移除代码引用：${formatFileReferenceFullLabel(ref)}`}
                      className="inline-flex size-4 shrink-0 items-center justify-center rounded-full opacity-75 active:opacity-100"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                )
              })}
            </div>
          )}
        <ComposerAttachments
          attachments={attachments}
          onRemoveImage={onRemoveImage}
          onAnnotationChange={(id, comment) =>
            composerStore?.setAttachments((items) =>
              items.map((item) =>
                item.id === id && item.browserAnnotation
                  ? { ...item, browserAnnotation: { ...item.browserAnnotation, comment } }
                  : item,
              ),
            )
          }
          disabled={disabled}
          uploads={files.uploads}
          onCancelUpload={files.cancelUpload}
        />
        <div className={cn('composer-layout', !mobile && !compact && 'px-1 pb-1')}>
          <ComposerEditor
            mobile={mobile}
            placeholder={placeholder}
            composerStore={composerStore}
            disabled={editorDisabled}
            sessionKey={editorKey ?? sessionKey}
            agentPlugins={agentPlugins}
            mcp={mcp}
            planToken={planToken}
            goalToken={goalToken}
            renderGoalPopover={renderGoalPopover}
            onPlanCommand={onPlanCommand}
            onGoalCommand={onGoalCommand}
            onCompact={onCompact}
            swarmEnabled={swarmEnabled}
            sessionStarted={sessionStarted}
            sessionBusy={queuesMessage}
            onError={onError}
            sessionName={sessionName}
            sessionNameSuggestion={sessionNameSuggestion}
            onRenameSession={onRenameSession}
            projectPath={projectPath}
            loadProjectFiles={loadProjectFiles}
            browserTabs={browserTabs}
            selectedSkills={selectedSkills}
            onSkills={onSkills}
            fileReferences={fileReferences}
            fileReferenceAnchors={fileReferenceAnchors}
            onRemoveFileReference={onRemoveFileReference}
            onOpenFileReference={onOpenFileReference}
            draft={draft}
            onDraft={onDraft}
            hint={hint}
            onAcceptHint={onAcceptHint}
            onDismissHint={onDismissHint}
            commands={commands}
            onOpenCommands={onOpenCommands}
            focusVersion={focusVersion}
            onClearQueue={onClearQueue}
            hasQueue={hasQueue}
            onEscape={cancelEdit}
            paste={paste}
            dragging={dragging}
            editing={editingQueue}
          />
          <div className="composer-below">{!mobile && widgetsBelow}</div>
          <ComposerToolbar
            mobile={mobile}
            renderMobilePlusMenu={renderMobilePlusMenu}
            compact={compact}
            taskControl={taskControl}
            submission={editingQueue ? 'save' : queuesMessage ? 'queue' : 'send'}
            disabled={disabled}
            canSubmit={canSubmit}
            canVisuallySubmit={canVisuallySubmit}
            onAddFiles={() => fileInputRef.current?.click()}
            model={model}
            access={access}
            contextUsage={contextUsage}
          />
        </div>
      </form>
    </>
  )
}
