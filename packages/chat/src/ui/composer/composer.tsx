import type { TaskMode, QueuedInput } from '@pi-meme/contracts/plan'
import { parseSwarmCommand } from '@pi-meme/contracts/swarm'
import * as React from 'react'
import type { ClipboardEvent, DragEvent, ReactNode } from 'react'
import { Lightbulb, X } from 'lucide-react'
import type { ChatBridge } from '@pi-meme/contracts/desktop'
import type { PiSlashCommand, PiState } from '@pi-meme/contracts/pi'
import type { ChatState } from '../model/types'
import { cn } from '@pi-meme/ui/lib/utils'
import type { ComposerAttachment } from './image-attachment'
import { useComposerFiles } from './use-composer-files'
import { ComposerEditor } from './composer-editor'
import type { ComposerDraftStore } from './composer-state'
import { ComposerToolbar } from './composer-toolbar'
import { ComposerAttachments } from './composer-attachments'
import { ComposerQueues } from './composer-queues'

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
  /** 已有对话后才提供压缩和命名。默认提供，避免未接线的调用方把命令藏掉。 */
  sessionStarted?: boolean
  sessionName?: string
  sessionNameSuggestion?: import('@pi-meme/ui/components/session-name-input').SessionNameSuggestion
  onRenameSession?: (name: string) => Promise<void>
  goalControl?: ReactNode
  goalBanner?: ReactNode
  recoveredInputs?: QueuedInput[]
  onRestoreQueuedInput?: (input: QueuedInput) => void
  sessionKey?: string
  editorKey?: string
  attachmentContextKey?: string
  uploadAttachment: ChatBridge['uploadAttachment']
  projectPath?: string
  loadProjectFiles?: ChatBridge['getProjectFiles']
  selectedSkills: PiSlashCommand[]
  onSkills: (skills: PiSlashCommand[]) => void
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
  paused?: boolean
  stopped?: boolean
  queuePaused?: boolean
  activeConfiguration?: import('@pi-meme/contracts/plan').MessageConfiguration
  activeMode?: TaskMode
  editingQueue?: boolean
  resumeLabel?: string
  onResume?: () => void
  onResumeQueue?: () => void
  recovery?: PiState['recovery']
  recovering?: boolean
  onRecover?: () => void
  onSteerQueueInput?: (id: string) => void
  onDeleteQueueInput?: (id: string) => void
  onEditQueueInput?: (id: string) => void
  running: boolean
  disabled: boolean
  editorDisabled?: boolean
  queueMode: 'steering' | 'followUp'
  onQueueMode: (mode: 'steering' | 'followUp') => void
  steeringMode?: PiState['steeringMode']
  followUpMode?: PiState['followUpMode']
  onSteeringMode: (mode: PiState['steeringMode']) => void
  onFollowUpMode: (mode: PiState['followUpMode']) => void
  queues: Pick<ChatState, 'steering' | 'followUp'>
  onSend: () => void
  onStop: () => void | Promise<void>
  onClearQueue: () => void
  commands: PiSlashCommand[]
  /** 扩展挂件、状态与占用展示由 desktop 组合后作为节点传入 */
  widgetsAbove: ReactNode
  widgetsBelow: ReactNode
  statusBadges: ReactNode
  focusVersion: number
  onError: (message: string) => void
  model: ReactNode
  access: ReactNode
  contextUsage: ReactNode
  editing: boolean
  onCancelEdit: () => void
}

export function Composer({
  mobile = false,
  renderMobilePlusMenu,
  placeholder,
  compact,
  composerStore,
  files: sharedFiles,
  mode,
  onMode,
  onPlanCommand,
  onGoalCommand,
  onCompact,
  sessionStarted,
  sessionName,
  sessionNameSuggestion,
  onRenameSession,
  goalControl,
  goalBanner,
  recoveredInputs,
  onRestoreQueuedInput,
  sessionKey,
  editorKey,
  attachmentContextKey,
  uploadAttachment,
  projectPath,
  loadProjectFiles,
  selectedSkills,
  onSkills,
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
  paused,
  stopped,
  queuePaused,
  activeConfiguration,
  activeMode,
  editingQueue,
  onResume,
  onResumeQueue,
  resumeLabel,
  recovery,
  recovering,
  onRecover,
  onSteerQueueInput,
  onDeleteQueueInput,
  onEditQueueInput,
  disabled,
  editorDisabled = disabled,
  queueMode,
  onQueueMode,
  steeringMode,
  followUpMode,
  onSteeringMode,
  onFollowUpMode,
  queues,
  onSend,
  onStop,
  onClearQueue,
  commands,
  widgetsAbove,
  widgetsBelow,
  statusBadges,
  focusVersion,
  onError,
  model,
  access,
  contextUsage,
  editing,
  onCancelEdit,
}: ComposerProps) {
  const [dragging, setDragging] = React.useState(false)
  const [stoppingSession, setStoppingSession] = React.useState<string | null>(null)
  const stoppingRequest = React.useRef<string | null>(null)
  const stopping = Boolean(sessionKey && stoppingSession === sessionKey)
  const stopNow = () => {
    if (!sessionKey || stoppingRequest.current === sessionKey) return
    const key = sessionKey
    stoppingRequest.current = key
    setStoppingSession(key)
    void Promise.resolve()
      .then(onStop)
      .catch((cause) => onError(String(cause)))
      .finally(() => {
        if (stoppingRequest.current === key) stoppingRequest.current = null
        setStoppingSession((current) => (current === key ? null : current))
      })
  }
  const ownedFiles = useComposerFiles({
    contextKey: JSON.stringify([attachmentContextKey, editing, editingQueue]),
    sessionKey,
    disabled: disabled || Boolean(sharedFiles),
    uploadAttachment,
    onAdd: onAddImages,
    onError,
  })
  const files = sharedFiles ?? ownedFiles
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const hasQueue = queues.steering.length > 0 || queues.followUp.length > 0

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
          paused: queuePaused,
          running,
          mode: activeMode ?? mode ?? 'default',
          activeConfiguration,
          disabled,
          onResume: onResumeQueue,
          onSteerQueueInput,
          onDeleteQueueInput,
          onEditQueueInput,
        }}
      />
      {!mobile && goalBanner}
      <form
        aria-label="消息输入"
        className={cn(
          'composer @container relative flex flex-col shadow-md transition-colors',
          mobile ? 'rounded-[26px] border border-[var(--surface-hairline)] px-3.5 pt-3 pb-2' : 'rounded-[20px] p-3',
          compact && !mobile && 'composer-compact',
          dragging && 'ring-2 ring-primary/40',
        )}
        style={{
          backgroundColor: mobile ? 'var(--composer-background-mobile)' : 'var(--composer-background)',
        }}
        onSubmit={(event) => {
          event.preventDefault()
          if (
            !disabled &&
            !recovering &&
            !stopping &&
            !files.isUploading() &&
            !agentPlugins?.saving &&
            (draft.trim() || selectedSkills.length || attachments.length)
          )
            onSend()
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

        {(editing || editingQueue) && (
          <div className="mb-2 flex items-center justify-between rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
            <span className="text-foreground">{editingQueue ? '正在编辑排队消息' : '正在编辑历史消息'}</span>
            <button
              type="button"
              disabled={disabled}
              onClick={cancelEdit}
              className="rounded px-2 py-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              取消编辑
            </button>
          </div>
        )}

        {recoveredInputs?.map((input) => (
          <button
            key={input.id}
            type="button"
            className="mb-1 rounded border border-border p-2 text-left text-xs"
            onClick={() => {
              files.cancel()
              onRestoreQueuedInput?.(input)
            }}
          >
            恢复{input.mode === 'plan' ? '计划' : ''}草稿：{input.text || '图片消息'}
            {input.images?.length ? `（${input.images.length} 张图片）` : ''}
          </button>
        ))}
        {mobile && (mode === 'plan' || selectedSkills.length > 0) && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            {mode === 'plan' && onMode && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onMode('default')}
                aria-label="关闭计划模式"
                className="inline-flex h-7 items-center gap-1 rounded-full bg-primary/15 px-2.5 text-xs font-medium text-primary transition-colors active:bg-primary/25 disabled:opacity-45"
              >
                <Lightbulb className="size-3.5 shrink-0" />
                <span>计划模式</span>
                <X className="size-3 shrink-0 opacity-80" />
              </button>
            )}
            {selectedSkills.map((skill) => (
              <button
                key={skill.name}
                type="button"
                disabled={disabled}
                onClick={() => onSkills(selectedSkills.filter((item) => item.name !== skill.name))}
                aria-label={`移除技能：${skill.name}`}
                className="inline-flex h-7 max-w-full items-center gap-1 rounded-full bg-secondary px-2.5 text-xs text-foreground transition-colors active:bg-secondary/70 disabled:opacity-45"
              >
                <span className="truncate">/{skill.name}</span>
                <X className="size-3 shrink-0 text-muted-foreground" />
              </button>
            ))}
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
        {files.uploading && (
          <p role="status" className="mb-2 text-xs text-muted-foreground">
            正在添加附件（剩余 {files.pending} 个）…
          </p>
        )}
        {parseSwarmCommand(draft)?.goal === '' && (
          <p className="mb-1.5 px-1 text-xs text-muted-foreground">输入 Swarm 目标后发送</p>
        )}
        <div className="composer-layout">
          <ComposerEditor
            mobile={mobile}
            placeholder={placeholder}
            composerStore={composerStore}
            disabled={editorDisabled}
            sessionKey={editorKey ?? sessionKey}
            agentPlugins={agentPlugins}
            mcp={mcp}
            onPlanCommand={onPlanCommand}
            onGoalCommand={onGoalCommand}
            onCompact={onCompact}
            sessionStarted={sessionStarted}
            sessionBusy={Boolean(running || paused)}
            onError={onError}
            sessionName={sessionName}
            sessionNameSuggestion={sessionNameSuggestion}
            onRenameSession={onRenameSession}
            projectPath={projectPath}
            loadProjectFiles={loadProjectFiles}
            selectedSkills={selectedSkills}
            onSkills={onSkills}
            draft={draft}
            onDraft={onDraft}
            hint={hint}
            onAcceptHint={onAcceptHint}
            onDismissHint={onDismissHint}
            commands={commands}
            focusVersion={focusVersion}
            onClearQueue={onClearQueue}
            hasQueue={hasQueue}
            onEscape={cancelEdit}
            paste={paste}
            dragging={dragging}
            editing={Boolean(editing || editingQueue)}
          />
          <div className="composer-below">{!mobile && widgetsBelow}</div>
          <ComposerToolbar
            mobile={mobile}
            renderMobilePlusMenu={renderMobilePlusMenu}
            compact={compact}
            goalControl={goalControl}
            mode={mode}
            onMode={onMode}
            running={running}
            paused={paused}
            stopped={stopped}
            queuePaused={queuePaused}
            stopping={stopping}
            resumeLabel={resumeLabel}
            editingQueue={editingQueue}
            onResume={onResume}
            recovery={recovery}
            recovering={recovering}
            onRecover={onRecover}
            disabled={disabled}
            sendDisabled={agentPlugins?.saving || (files.uploading && !running && !paused)}
            draft={files.uploading ? '' : draft}
            hasAttachments={!files.uploading && (attachments.length > 0 || selectedSkills.length > 0)}
            queueMode={queueMode}
            onQueueMode={onQueueMode}
            steeringMode={steeringMode}
            followUpMode={followUpMode}
            onSteeringMode={onSteeringMode}
            onFollowUpMode={onFollowUpMode}
            onStop={stopNow}
            onAddFiles={() => fileInputRef.current?.click()}
            model={model}
            access={access}
            contextUsage={contextUsage}
            editing={editing}
          />
        </div>
      </form>
    </>
  )
}
