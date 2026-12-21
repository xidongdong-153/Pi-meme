import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import { Undo2 } from 'lucide-react'
import type { HostApi } from '@pi-meme/contracts/app-host'
import type { DesktopBridge } from '@pi-meme/contracts/desktop'
import type { FileCodeReference, FileSelectionInput } from '@pi-meme/contracts/file-references'
import type { PiMessage } from '@pi-meme/contracts/pi'
import type { ResourceClient } from '@pi-meme/client/resource-client'
import type { UiPluginDescriptor } from '@pi-meme/plugin-sdk/ui'
import type { RegisteredBeforeSendHook } from '@pi-meme/plugin-sdk/composer'
import { Composer } from '@pi-meme/chat/ui/composer/composer'
import { Conversation } from '@pi-meme/chat/ui/conversation/conversation'
import { UndoMessageDialog } from '@pi-meme/chat/ui/conversation/undo-message-dialog'
import { MessageImageLoaderContext, useMessageImageLoader } from '@pi-meme/chat/ui/content/message-image'
import { GoalControl } from '@pi-meme/goals/ui/goal-control'
import { ExtensionDialog } from '@pi-meme/interaction/ui/extension-dialog'
import { ExtensionStatusBadges } from '@pi-meme/interaction/ui/extension-statuses'
import { ExtensionWidgets } from '@pi-meme/interaction/ui/extension-widgets'
import { UserInputPanel } from '@pi-meme/interaction/ui/user-input-panel'
import { ModelPickerPopover } from '@pi-meme/models/ui/model-picker-popover'
import { ContextUsageRing } from '@pi-meme/models/ui/context-usage-ring'
import { AgentAccessSelector } from '@pi-meme/permissions/ui/agent-access-selector'
import { Button } from '@pi-meme/ui/components/ui/button'
import { sessionUiTarget } from '../layout/panel-layout'
import { PlanCard } from '../panels/plan-card'
import { PlanDecision } from '../panels/plan-decision'
import { PlanPanel } from '../panels/plan-panel'
import { SideChatPanel } from '../panels/side-chat-panel'
import { SwarmPanel } from '../panels/subagents-panel'
import { useAgentPluginSelection } from '../plugins/use-agent-plugin-selection'
import { usePluginComposerController } from '../plugins/plugin-composer-adapter'
import { beforeSendHookAvailable, pluginUiGranted, type UiPluginRegistry } from '../plugins/plugin-registry'
import { PluginRenderers } from '../plugins/plugin-renderers'
import { PluginSlot } from '../plugins/plugin-slot'
import type { PluginUiConsent } from '../plugins/plugin-ui-consent'
import { useAppSession } from './use-app-session'
import { useShortcutHandlers } from '../shortcuts/shortcut-provider'

/** 控制器位于工作区稳定层，面板隐藏或卸载时仍保留临时聊天状态。 */
export function SideChatSession({
  bridge,
  host,
  hostId,
  target,
  resources,
  registry,
  consent,
  plugins,
  hooks,
  authorizationRevision,
  initialDraft,
  initialReferences,
  appendDraft,
  onOpenFileReference,
  showComposerHint,
  showContextUsage,
  closing,
  closeError,
  onRetryClose,
  onLeaveComposer,
  onFocusState,
  onOpenMcpSettings,
}: {
  bridge: DesktopBridge
  host: HostApi
  hostId: string
  target: HTMLElement | null
  resources: ResourceClient
  registry: UiPluginRegistry
  consent: PluginUiConsent
  plugins: UiPluginDescriptor[]
  hooks: readonly RegisteredBeforeSendHook[]
  authorizationRevision: string
  initialDraft: string
  initialReferences?: FileSelectionInput[]
  appendDraft?: { references: FileSelectionInput[]; seq: number }
  onOpenFileReference?: (reference: FileCodeReference) => void
  showComposerHint: boolean
  showContextUsage: boolean
  closing: boolean
  closeError: string
  onRetryClose: () => void
  onLeaveComposer: () => void
  onFocusState: (focused: boolean) => void
  onOpenMcpSettings: (location: import('@pi-meme/mcp/ui/mcp-settings').McpSettingsLocation) => void
}) {
  const [view, setView] = useState<'chat' | 'plan' | 'swarm'>('chat')
  const [agentRequest, setAgentRequest] = useState<{ sessionKey: string; agentId: string; revision: number }>()
  const conversationPlugins = useMemo(
    () =>
      plugins.map((plugin) => ({
        id: plugin.id,
        name: plugin.display?.name ?? plugin.id,
        iconUrl: plugin.iconUrl,
      })),
    [plugins],
  )
  const chat = useAppSession(bridge, {
    host,
    hostId,
    workspaceEnabled: false,
    persistDrafts: false,
    resolvePluginName: (id) => {
      const plugin = plugins.find((entry) => entry.id === id)
      return plugin?.display?.name ?? plugin?.id
    },
    onSwarmStarted: () => {
      if (target && !closing) {
        setAgentRequest(undefined)
        setView('swarm')
      }
    },
  })
  const session = chat.appSession
  const agentRequestRevision = useRef(0)
  const [focused, setFocused] = useState(false)
  const [openModelsVersion, setOpenModelsVersion] = useState(0)
  const [dismissedPlan, setDismissedPlan] = useState('')
  const [undoTarget, setUndoTarget] = useState<Extract<PiMessage, { role: 'user' }> | null>(null)
  useEffect(() => {
    setUndoTarget(null)
  }, [chat.connection.sessionKey])
  const generationMetrics = useMemo(
    () => ({
      subscribe: chat.chatStream.subscribe,
      getSnapshot: () => chat.chatStream.getSnapshot().generationMetrics,
    }),
    [chat.chatStream],
  )
  const interaction = chat.extensionDialogs[0]
  const currentPlan = chat.planDocuments[0]
  const ready = chat.connection.status === 'idle' || chat.connection.status === 'ready'
  const locked = closing || Boolean(closeError)
  const canStartSwarm = chat.swarmSupported && ready && !locked && !chat.inputDisabled && chat.canStartSwarm
  function prepareSwarm() {
    if (canStartSwarm && chat.activateSwarm()) {
      setView('chat')
      chat.focusDraft()
    }
  }
  const focusDraft = useRef(chat.focusDraft)
  const leaveComposer = useRef(onLeaveComposer)
  const reportFocus = useRef(onFocusState)
  leaveComposer.current = onLeaveComposer
  reportFocus.current = onFocusState
  useEffect(
    () => () => {
      reportFocus.current(false)
      leaveComposer.current()
    },
    [],
  )
  useEffect(() => {
    if (!target) {
      setFocused(false)
      reportFocus.current(false)
      leaveComposer.current()
    }
  }, [target])
  const restoredDraft = useRef(false)
  const lastAppendedSeq = useRef(0)
  focusDraft.current = chat.focusDraft
  useEffect(() => {
    if (restoredDraft.current || chat.loading || !chat.connection.sessionKey) return
    restoredDraft.current = true
    if (initialDraft) chat.setDraft(initialDraft)
    if (initialReferences?.length) chat.addFileReferences(initialReferences, { focus: false })
  }, [chat.loading, chat.connection.sessionKey, chat.setDraft, chat.addFileReferences, initialDraft, initialReferences])
  useEffect(() => {
    if (!appendDraft || appendDraft.seq === lastAppendedSeq.current) return
    if (chat.loading || !chat.connection.sessionKey) return
    lastAppendedSeq.current = appendDraft.seq
    if (appendDraft.references.length) chat.addFileReferences(appendDraft.references, { focus: true })
    setView('chat')
    if (!chat.inputDisabled && !locked) focusDraft.current()
  }, [appendDraft, chat.loading, chat.connection.sessionKey, chat.addFileReferences, chat.inputDisabled, locked])
  useEffect(() => {
    if (target && ready && !chat.inputDisabled && !locked) focusDraft.current()
  }, [target, ready, chat.inputDisabled, locked])

  const selection = useAgentPluginSelection({
    host,
    session,
    plugins,
    resources,
    cwd: chat.connection.cwd,
    pluginMentions: chat.pluginMentions,
    onPluginMentions: chat.setPluginMentions,
    busy: Boolean(locked || chat.busy || chat.chat.paused || chat.chat.queuePaused),
    accessMode: chat.connection.accessMode,
    taskMode: chat.mode,
    onChanged: chat.refreshSnapshot,
    onError: chat.setError,
  })
  const requiredHooks = useMemo(
    () =>
      plugins.flatMap((plugin) => {
        const projectPlugin = chat.uiPlugins?.find((entry) => entry.id === plugin.id)
        if (!plugin.enabled || !projectPlugin?.enabled || !pluginUiGranted(plugin, 'composer.before-send')) return []
        return (plugin.permissions?.beforeSend ?? [])
          .filter((id) => plugin.grant?.beforeSend.includes(id))
          .map((hookId) => ({ pluginId: plugin.id, hookId, generation: plugin.generation }))
      }),
    [plugins, chat.uiPlugins],
  )
  const composerIntegration = usePluginComposerController({
    chat,
    hostId,
    session,
    visible: Boolean(target) && !locked,
    agentPlugins: selection,
    hooks,
    requiredHooks,
    authorizationRevision,
    canProcess: (hook) =>
      beforeSendHookAvailable(
        hook,
        plugins.find((entry) => entry.id === hook.pluginId),
        chat.uiPlugins?.find((entry) => entry.id === hook.pluginId),
      ),
  })
  const uiTarget = useMemo(() => sessionUiTarget(hostId, session), [hostId, session])
  const pluginProps = useMemo(() => ({ host, target: uiTarget, snapshot: null }), [host, uiTarget])
  const loadImage = useMessageImageLoader(host.files, session, host.sessions)
  useShortcutHandlers(
    {
      pauseTask: () => {
        if (!locked && chat.taskControl?.action === 'stop') chat.taskControl.run()
      },
      togglePlanMode: () => {
        if (!locked && !chat.busy && !chat.editingQueue && !chat.savingQueue && chat.goal?.status !== 'active')
          chat.changeMode(chat.mode === 'plan' ? 'default' : 'plan')
      },
      openModelPicker: () => {
        if (!locked && !chat.modelPickerDisabled && !chat.modelSaving) setOpenModelsVersion((version) => version + 1)
      },
      focusComposer: () => {
        if (!locked && !chat.inputDisabled) chat.focusDraft()
      },
    },
    Boolean(target) && focused,
  )
  const model = (
    <ModelPickerPopover
      allowUltra
      models={chat.models}
      currentModel={chat.selectedConfiguration.model}
      defaultModel={chat.defaultModel}
      thinkingLevel={chat.selectedConfiguration.thinkingLevel}
      defaultThinkingLevel={chat.defaultThinkingLevel}
      serviceTier={chat.selectedConfiguration.serviceTier}
      nextMessageSpeed={chat.chat.running || chat.chat.paused || chat.chat.queuePaused}
      onSelectServiceTier={chat.selectServiceTier}
      onResetDefaults={chat.resetModelDefaults}
      onOpen={chat.refreshModelDefaults}
      disabled={chat.modelPickerDisabled || locked}
      busy={chat.modelSaving}
      active={Boolean(target)}
      openModelsVersion={openModelsVersion}
      onSelectModel={(value) => void chat.selectModel(value)}
      onSelectThinkingLevel={(value) => void chat.selectThinkingLevel(value)}
    />
  )
  const access = (
    <AgentAccessSelector
      key={chat.connection.sessionKey}
      mode={chat.connection.accessMode}
      taskMode={chat.mode}
      busy={chat.accessBusy || locked}
      busyReason={closing ? '侧聊正在关闭' : closeError ? '关闭侧聊失败，请重试关闭' : undefined}
      supported={chat.connection.restrictedAccessSupported === true}
      onChange={(value) => void chat.setAccessMode(value)}
    />
  )
  const composerProps: ComponentProps<typeof Composer> = {
    mode: chat.mode,
    onMode: chat.changeMode,
    onPlanCommand: chat.inputDisabled || locked ? undefined : chat.activatePlan,
    onGoalCommand: chat.goalsSupported && !chat.inputDisabled && !locked ? chat.activateGoal : undefined,
    onCompact: chat.inputDisabled || locked ? undefined : () => void chat.compactNow(),
    sessionStarted: chat.chat.messages.length > 0 || chat.chat.live !== null,
    [chat.goalDraft ? 'goalControl' : 'goalBanner']: chat.goalsSupported ? (
      <GoalControl
        goal={chat.goalDraft ? undefined : chat.goal}
        draft={chat.goalDraft}
        onDraft={chat.setGoalDraft}
        open={chat.goalOpen}
        onOpen={chat.setGoalOpen}
        editing={chat.goalEditing}
        running={chat.chat.running}
        onAction={chat.goalAction}
        onSave={chat.saveGoal}
        onError={chat.setError}
      />
    ) : undefined,
    recoveredInputs: chat.recoveredInputs,
    onRestoreQueuedInput: chat.restoreQueuedInput,
    sessionKey: chat.connection.sessionKey,
    attachmentContextKey: JSON.stringify([chat.editingQueue]),
    composerStore: chat.composerStore,
    files: chat.composerFiles,
    uploadAttachment: bridge.uploadAttachment,
    projectPath: chat.connection.cwd,
    loadProjectFiles: chat.inputDisabled || locked ? undefined : bridge.getProjectFiles,
    access,
    selectedSkills: chat.selectedSkills,
    onSkills: chat.setSelectedSkills,
    fileReferences: chat.fileReferences,
    fileReferenceAnchors: chat.fileReferenceAnchors,
    onRemoveFileReference: chat.removeFileReference,
    onOpenFileReference,
    agentPlugins: selection,
    mcp: {
      load: bridge.getMcpCatalog,
      check: bridge.checkMcpService,
      sessionKey: chat.connection.sessionKey,
      available: chat.connection.accessMode === 'full-access' && chat.mode === 'default',
      openSettings: onOpenMcpSettings,
    },
    draft: chat.draft,
    onDraft: chat.setDraft,
    hint: showComposerHint ? chat.composerHint : undefined,
    onAcceptHint: chat.acceptComposerHint,
    onDismissHint: chat.dismissComposerHint,
    attachments: chat.attachments,
    onAddImages: (images) => chat.setAttachments((value) => [...value, ...images]),
    onRemoveImage: (id) => chat.setAttachments((value) => value.filter((image) => image.id !== id)),
    running: chat.chat.running,
    taskControl: chat.taskControl,
    queuesMessage: chat.queuesMessage,
    queuePaused: chat.chat.queuePaused,
    activeMode: chat.chat.activeMode,
    activeConfiguration: chat.activeConfiguration,
    editingQueue: chat.editingQueue !== null,
    onResumeQueue: () => void chat.resumeQueue(),
    onSteerQueueInput: (id) => void chat.steerQueueInput(id),
    onDeleteQueueInput: (id) => void chat.deleteQueueInput(id),
    onEditQueueInput: (id) => void chat.editQueueInput(id),
    disabled: !ready || chat.inputDisabled || chat.savingQueue || locked,
    editorDisabled: !chat.draftEditable || chat.savingQueue || locked,
    queues: { steering: chat.chat.steering, followUp: chat.chat.followUp },
    onSend: () => void chat.send(),
    onClearQueue: () => void chat.clearQueue(),
    onCancelEdit: chat.cancelEdit,
    commands: chat.commands,
    onOpenCommands: chat.refreshCommands,
    widgetsAbove: (
      <>
        <ExtensionWidgets widgets={chat.extensionWidgets} placement="aboveEditor" />
        <PluginSlot registry={registry} slot="composer" props={pluginProps} />
      </>
    ),
    widgetsBelow: (
      <>
        <ExtensionWidgets widgets={chat.extensionWidgets} placement="belowEditor" />
        <PluginSlot registry={registry} slot="composer-actions" props={pluginProps} />
      </>
    ),
    statusBadges: (
      <>
        <ExtensionStatusBadges statuses={chat.extensionStatuses} />
        <PluginSlot registry={registry} slot="status" props={pluginProps} />
      </>
    ),
    focusVersion: chat.draftFocusVersion,
    onError: chat.setError,
    contextUsage: showContextUsage ? (
      <ContextUsageRing stats={chat.sessionStats} generationMetrics={generationMetrics} />
    ) : null,
    model,
  }
  const hasSwarm =
    chat.swarmSupported ||
    chat.chat.agents?.some((agent) => agent.parentAgentId && agent.rootSessionKey === chat.connection.sessionKey)
  const conversation = (
    <Conversation
      chat={chat.chat}
      stream={chat.chatStream}
      pendingPrompt={chat.pendingPrompt}
      scrollToBottomVersion={chat.scrollToBottomVersion}
      onLoadOlder={chat.loadOlderMessages}
      historyLoading={chat.historyLoading}
      historyError={chat.historyError}
      canUndoMessages={chat.canUndoMessages && !locked}
      canForkReplies={false}
      onUndoMessage={setUndoTarget}
      onForkReply={() => {}}
      onCopyError={chat.setError}
      onOpenAgent={(agentId) => {
        if (!chat.connection.sessionKey) return
        const revision = ++agentRequestRevision.current
        setAgentRequest({ sessionKey: chat.connection.sessionKey, agentId, revision })
        setView('swarm')
      }}
      onOpenSwarmPanel={hasSwarm ? () => setView('swarm') : undefined}
      sessionKey={chat.connection.sessionKey}
      models={chat.models}
      plugins={conversationPlugins}
      loadImage={loadImage}
      cwd={session?.cwd ?? chat.connection.cwd}
      fileSession={session}
      renderPlan={(document) => <PlanCard document={document} onOpen={() => setView('plan')} />}
    />
  )
  const input = (
    <>
      {interaction?.method === 'questions' && (
        <UserInputPanel
          key={interaction.id}
          request={interaction}
          sourceName={interaction.source?.name}
          onRespond={chat.answerExtensionDialog}
          draft={chat.getQuestionDraft(interaction.id)}
          onDraft={(draft) => chat.saveQuestionDraft(interaction.id, draft)}
        />
      )}
      {currentPlan && chat.mode === 'plan' ? (
        <PlanDecision
          key={`${hostId}:${currentPlan.id}:${currentPlan.revision}`}
          document={currentPlan}
          hostId={hostId}
          persistDismissal={false}
          initiallyDismissed={dismissedPlan === `${currentPlan.id}:${currentPlan.revision}`}
          onDismiss={() => setDismissedPlan(`${currentPlan.id}:${currentPlan.revision}`)}
          visible={!chat.busy && !chat.navigationBusy && !interaction && !locked}
          draft={chat.planDraft}
          onDraftChange={chat.setPlanDraft}
          readOnly={chat.connection.accessMode === 'read-only'}
          model={model}
          access={access}
          onSubmit={chat.submitPlan}
          onSkip={(text) => {
            if (text.trim()) chat.setDraft((draft) => [draft.trimEnd(), text].filter(Boolean).join('\n\n'))
            chat.focusDraft()
          }}
        >
          <Composer {...composerProps} />
        </PlanDecision>
      ) : (
        <Composer {...composerProps} />
      )}
    </>
  )
  const hasConversation = Boolean(
    chat.chat.messages.length || chat.chat.live || chat.chat.running || chat.pendingPrompt,
  )
  const notice = (
    <>
      {(currentPlan || hasSwarm || view !== 'chat') && (
        <div className="flex shrink-0 items-center gap-1 px-2 py-1">
          {view !== 'chat' && (
            <Button size="sm" variant="ghost" onClick={() => setView('chat')}>
              返回聊天
            </Button>
          )}
          {currentPlan && view !== 'plan' && (
            <Button size="sm" variant="ghost" onClick={() => setView('plan')}>
              计划
            </Button>
          )}
          {hasSwarm && view !== 'swarm' && (
            <Button size="sm" variant="ghost" onClick={() => setView('swarm')}>
              Swarm
            </Button>
          )}
        </div>
      )}
      {(chat.error || chat.extensionError?.message || composerIntegration.availabilityReason) && (
        <p role="alert" className="px-3 py-2 text-xs text-destructive">
          {chat.error || chat.extensionError?.message || composerIntegration.availabilityReason}
        </p>
      )}
      {composerIntegration.view?.failure && (
        <div role="alert" className="px-3 py-2 text-xs text-destructive">
          {composerIntegration.view.failure.title}：{composerIntegration.view.failure.reason}
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" onClick={() => void composerIntegration.retry()}>
              重试
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                const failure = composerIntegration.view?.failure
                if (!failure) return
                const signal = composerIntegration.getFailureSignal(failure.attemptId)
                if (!signal || signal.aborted) return
                void consent
                  .request({
                    pluginId: failure.pluginId,
                    title: '仅本次跳过发送前处理？',
                    description: `跳过 ${failure.title}，不改变长期授权。草稿或目标变化后，本次许可失效。`,
                    signal,
                  })
                  .then((accepted) => (accepted ? composerIntegration.skip(failure.attemptId) : undefined))
                  .catch((cause) => chat.setError(String(cause)))
              }}
            >
              仅本次跳过
            </Button>
          </div>
        </div>
      )}
      {chat.failedDrafts.map((draft, index) => (
        <div key={index} className="flex items-center gap-2 px-3 text-xs">
          <span className="min-w-0 flex-1 truncate">发送失败：{draft.draft.slice(0, 80) || '附件'}</span>
          <Button
            size="sm"
            variant="ghost"
            disabled={Boolean(chat.draft || chat.fileReferences.length || chat.attachments.length)}
            aria-label="恢复草稿"
            title="恢复草稿"
            onClick={() => chat.restoreFailedDraft(index)}
          >
            <Undo2 className="size-4" aria-hidden="true" />
          </Button>
        </div>
      ))}
    </>
  )
  if (!target) return null
  return createPortal(
    <PluginRenderers registry={registry} props={pluginProps}>
      <MessageImageLoaderContext value={loadImage}>
        <div
          className="flex h-full min-h-0 flex-1 flex-col"
          onFocusCapture={() => {
            setFocused(true)
            onFocusState(true)
            registry.setComposerController(composerIntegration.adapter)
          }}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              setFocused(false)
              onFocusState(false)
              onLeaveComposer()
            }
          }}
        >
          <SideChatPanel
            hasConversation={hasConversation || view !== 'chat'}
            conversation={
              view === 'plan' ? (
                <PlanPanel documents={chat.planDocuments} />
              ) : view === 'swarm' ? (
                <SwarmPanel
                  bridge={bridge}
                  sessionKey={chat.connection.sessionKey}
                  openRequest={agentRequest?.sessionKey === chat.connection.sessionKey ? agentRequest : undefined}
                  files={host.files}
                  fileSession={session ?? undefined}
                  swarm={chat.swarmSupported ? host.swarm : undefined}
                  capabilityPending={chat.swarmSupported === undefined}
                  taskRetrySupported={chat.swarmTaskRetrySupported}
                  models={host.models}
                  events={host.events}
                  gitAvailability={host.git.availability}
                  connected={ready}
                  visible={Boolean(target) && !closing}
                  onStartSwarm={canStartSwarm ? prepareSwarm : undefined}
                />
              ) : (
                conversation
              )
            }
            composer={view === 'chat' ? input : undefined}
            closing={closing}
            closeError={closeError}
            onRetryClose={onRetryClose}
            notice={notice}
          />
          {!locked && interaction && interaction.method !== 'questions' && (
            <ExtensionDialog
              key={interaction.id}
              request={interaction}
              sourceName={interaction.source?.name}
              onRespond={chat.answerExtensionDialog}
            />
          )}
          <UndoMessageDialog
            open={!locked && Boolean(undoTarget)}
            sessionKey={chat.connection.sessionKey ?? ''}
            message={undoTarget}
            running={chat.chat.running}
            previewUndoMessage={chat.previewUndoMessage}
            onConfirm={chat.undoMessage}
            onAfterConfirm={chat.focusDraft}
            onOpenChange={(open) => {
              if (!open) setUndoTarget(null)
            }}
          />
        </div>
      </MessageImageLoaderContext>
    </PluginRenderers>,
    target,
  )
}
