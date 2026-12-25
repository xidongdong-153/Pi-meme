import { useSystemClient } from './session/use-system-client'
import { readSystemUiSnapshot } from './session/system-ui-snapshot'
import type { SidebarLayout } from './layout/use-sidebar-layout'
import { useReducedMotion } from './layout/pane-motion'
import { useScrollbarVisibility } from './layout/use-scrollbar-visibility'
import type { WorkspaceView } from './layout/use-workspace-view'
import { useVisualizations } from '@pi-meme/visualize/ui/use-visualizations'
import { handleVisualizationClientOperation } from '@pi-meme/visualize/ui/client-operations'
import { VisualizationRendererContext } from '@pi-meme/ui/components/visualization-renderer'
import {
  evictLinkedPreviewCache,
  getCachedLinkedPreview,
  LinkedFilePanel,
  linkedPreviewCacheKey,
  setCachedLinkedPreview,
  type LinkedFileTab,
} from './panels/linked-file-panel'
import { FileIcon } from '@pi-meme/ui/components/file-icon'
import { MarkdownLinkContext } from '@pi-meme/chat/ui/content/markdown-link'
import type { LinkPreview } from '@pi-meme/contracts/link-preview'
import { ImageGenerationSettings } from '@pi-meme/image-generation/ui/image-generation-settings'
import { RetainedConversations } from './session/retained-conversations'
import { HistoryDetails } from './session/history-details'
import { HistoryMarkdown } from '@pi-meme/history/ui/history-markdown'
import { MemorySettings } from '@pi-meme/memory/ui/memory-settings'
import { resolveModelThinkingLevel, type PiMessage } from '@pi-meme/contracts/pi'
import { explicitSessionName, sessionPreviewText } from '@pi-meme/contracts/sessions'
import type { BrowserPlatform } from '@pi-meme/contracts/browser'
import { BrowserFavicon } from '@pi-meme/browser/ui/browser-omnibox'
import { BrowserPanel } from '@pi-meme/browser/ui/browser-panel'
import { BrowserSettings } from '@pi-meme/browser/ui/browser-settings'
import {
  useBrowser,
  type BrowserHandoffClearEvent,
  type BrowserHandoffResumeEvent,
} from '@pi-meme/browser/ui/use-browser'
import { effectiveAgentAccess } from '@pi-meme/contracts/agent-access'
import { browserOwnershipFeature } from '@pi-meme/contracts/browser-agent'
import { annotationAttachment } from '@pi-meme/chat/ui/composer/image-attachment'
import { parseAnnotations } from '@pi-meme/contracts/browser-annotations'
import { useSchedules } from '@pi-meme/schedules/ui/use-schedules'
import { ScheduleLocationSelector } from './shell/schedule-location-selector'
import { ActivityPanel } from '@pi-meme/activities/ui/activity-panel'
import { useActivities } from '@pi-meme/activities/ui/activity-store'
import { GoalControl } from '@pi-meme/goals/ui/goal-control'
import { GitMenu } from '@pi-meme/git/ui/git-menu'
import { LocationSelector } from './shell/location-selector'
import { serviceAddress, serviceLabel, serviceStatus, type ServiceUI } from './shell/service-ui'
import { SwarmPanel } from './panels/subagents-panel'
import { useSwarmFeed } from './panels/swarm-data'
import { summarizeSwarmStatus } from './panels/swarm-status'
import { createResourceClient } from '@pi-meme/client/resource-client'
import { appendSkillInvocation, invokeSkillInNewSession } from './settings/invoke-skill'
import { AccessSettings } from '@pi-meme/permissions/ui/access-settings'
import { GeneralSettings } from '@pi-meme/settings/ui/general-settings'
import { ModelConfigSettings } from '@pi-meme/models/ui/model-config/model-config-settings'
import { AgentAccessSelector } from '@pi-meme/permissions/ui/agent-access-selector'
import { AppHeader } from './layout/app-header'
import { ProjectDialog } from './projects/project-dialog'
import { ForkNotice } from './layout/fork-notice'
import { WorkspaceContent } from './layout/workspace-content'
import { SideChatPanel } from './panels/side-chat-panel'
import { SideChatSession } from './session/side-chat-session'
import { useSideChats } from './session/use-side-chats'
import { SystemErrorStack, SystemErrorToast } from './layout/error-notice'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { Composer } from '@pi-meme/chat/ui/composer/composer'
import { ComposerSnowfallCap } from '@pi-meme/chat/ui/composer/composer-snowfall'
import { UndoMessageDialog } from '@pi-meme/chat/ui/conversation/undo-message-dialog'
import { MessageImageLoaderContext, useMessageImageLoader } from '@pi-meme/chat/ui/content/message-image'
import { Sidebar } from '@pi-meme/workspace/ui/sidebar/sidebar'
import { SidebarMenus } from '@pi-meme/workspace/ui/sidebar/sidebar-menus'
import { buildSidebarModel } from '@pi-meme/workspace/ui/sidebar/sidebar-model'
import { SessionSearchDialog } from '@pi-meme/workspace/ui/sidebar/session-search-dialog'
import { MobileChatShell } from './layout/mobile-chat-shell'
import type { MobilePrimaryNav } from './layout/mobile-session-drawer'
import { MobileWorkSheet, type MobileWorkSheetSection, type MobileWorkSheetTab } from './layout/mobile-work-sheet'
import { useMobileWeb } from './layout/use-mobile-web'
import { ModelPickerPopover } from '@pi-meme/models/ui/model-picker-popover'
import { ExtensionWidgets } from '@pi-meme/interaction/ui/extension-widgets'
import { ExtensionStatusBadges } from '@pi-meme/interaction/ui/extension-statuses'
import { ExtensionDialog } from '@pi-meme/interaction/ui/extension-dialog'
import { UserInputPanel } from '@pi-meme/interaction/ui/user-input-panel'
import { ExtensionNotices } from '@pi-meme/interaction/ui/extension-notices'
import { GitPanel } from '@pi-meme/git/ui/git-panel'
import type { FileCodeReference, FileSelectionInput } from '@pi-meme/contracts/file-references'
import { FileStore, isNotFoundError, type FileTabState } from '@pi-meme/file-directory/ui/file-store'
import { FilesPanelHost } from './panels/files-panel-host'
import { resolveWorkspaceRelativePath, splitPathHash } from './panels/workspace-file-path'
import { activate as activateTerminal } from '@pi-meme/terminal/ui/entry'
import { ProjectSelector } from '@pi-meme/workspace/ui/project-selector'
import { formatSessionTitle } from '@pi-meme/workspace/ui/sidebar/session-title'
import { useAppSession } from './session/use-app-session'
import { messageText } from '@pi-meme/chat/ui/model/message-text'
import { LiveTurnChanges } from '@pi-meme/chat/ui/conversation/turn-changes'
import { useTurnChanges } from './session/use-turn-changes'
import { useGitAvailability } from './session/use-git-availability'
import type { PanelDataFacts } from './layout/panel-availability'
import { ContextUsageRing, getContextUsageDisplay } from '@pi-meme/models/ui/context-usage-ring'
import { ContextWindowTool, useContextWindowApi, useSessionContextRequest } from './panels/context-window-tool'
import { useSettings } from '@pi-meme/settings/ui/use-settings'
import { AppearanceProvider, useAppearance, useOptionalAppearance } from '@pi-meme/settings/ui/appearance-provider'
import { PlanPanel } from './panels/plan-panel'
import { PlanCard } from './panels/plan-card'
import { PlanDecision } from './panels/plan-decision'
import { SourcesPanel } from './panels/sources-panel'
import { collectSources } from './panels/sources-data'
import type { PluginClient } from '@pi-meme/client/plugin-client'
import type { UiContributionProps, UiPluginDescriptor, UiPluginSlot, UiPanel, UiTarget } from '@pi-meme/plugin-sdk/ui'
import { freezeUiValue } from '@pi-meme/contracts/plugin-ui-data'
import { PluginRenderers } from './plugins/plugin-renderers'
import { beforeSendHookAvailable, UiPluginRegistry, pluginUiGranted } from './plugins/plugin-registry'
import { PluginUiConsent, PluginConsentDialog } from './plugins/plugin-ui-consent'
import { usePluginComposerController } from './plugins/plugin-composer-adapter'
import { useAppNavigation } from './layout/use-app-navigation'
import { useNavigationMotion } from './layout/use-navigation-motion'
import { PluginWorkspacePage, pluginRouteForEntry, rememberPluginRoute } from './layout/plugin-workspace-page'
import type { RegisteredNavigation } from '@pi-meme/plugin-sdk/navigation'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@pi-meme/ui/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { PluginSlot } from './plugins/plugin-slot'
import { WorkspacePanels } from './layout/workspace-panels'
import {
  sessionUiTarget,
  panelAvailable,
  sideChatTabId,
  historyPanelsAvailable,
  type PanelLayoutState,
} from './layout/panel-layout'
import { useAgentPluginSelection } from './plugins/use-agent-plugin-selection'
import { builtinCommandIcons } from '@pi-meme/assets/builtin'
import {
  Activity,
  Blocks,
  Check,
  FileDiff,
  Folder,
  Globe,
  Hand,
  Lightbulb,
  LoaderCircle,
  Paperclip,
  PieChart,
  Sparkles,
  TerminalSquare,
  NotebookPen,
  GitFork,
  Undo2,
} from 'lucide-react'
import type { HostApi, AppSession, FilePreview, SessionRef, WorkspaceRef } from '@pi-meme/contracts/app-host'
import type { PlatformAdapter } from '@pi-meme/contracts/host'
import type { SystemClientRequest, SystemClientExecutionContext } from '@pi-meme/contracts/system-tools'
import { CustomizationPage } from './plugins/customization-page'
import { PluginPage } from './settings/plugin-page'
import { resolveMobileSettingsSection, SettingsDialog, type SettingsSection } from './settings/settings-page'
import { WorkspaceViewSettings } from './settings/workspace-view-settings'
import { SkillPage } from './settings/skill-page'
import { useUserProfile } from './settings/user-profile'
import { loadPluginUI } from './plugins/load-plugin-ui'
import type { DesktopBridge, ProjectApp, WorkspaceDeletionResult } from '@pi-meme/contracts/desktop'
import { useShortcutHandlers, useShortcuts } from './shortcuts/shortcut-provider'
import { ShortcutHelpDialog } from './shortcuts/shortcut-help-dialog'
import { ShortcutSettings } from './shortcuts/shortcut-settings'
import { HostSettings } from './settings/host-settings'
import { SubagentDefaultsSettings } from '@pi-meme/subagents/ui/subagent-defaults-settings'
import { McpSettings, type McpSettingsLocation } from '@pi-meme/mcp/ui/mcp-settings'
import { BuiltinProviders } from '@pi-meme/models/ui/builtin-providers'
import { SettingsPage as SettingsContent } from '@pi-meme/settings/ui/settings-page'
import { InstructionSettings } from '@pi-meme/settings/ui/instruction-settings'
import { isReservedPluginId } from '@pi-meme/plugin-sdk/reserved'
import { ProfileSettings } from '@pi-meme/usage/ui/profile-settings'
import { AccountSettings } from './settings/account-settings'
import { SchedulesPage } from '@pi-meme/schedules/ui/schedules-page'

export function App(props: ComponentProps<typeof AppContent>) {
  useScrollbarVisibility()
  const appearance = useOptionalAppearance()
  if (appearance) return <AppContent {...props} />
  return (
    <AppearanceProvider bridge={props.bridge}>
      <AppContent {...props} />
    </AppearanceProvider>
  )
}

function AppContent({
  bridge,
  desktopUpdates,
  host,
  plugins,
  call,
  browser: browserPlatform,
  nativeWindow = false,
  localPlatform = false,
  hostId,
  hostAddress,
  hostLocal = false,
  onHostConnection,
  hostConnections,
  serviceUI,
  sidebarLayout,
  workspaceView,
  onBootComplete,
}: {
  serviceUI?: ServiceUI
  sidebarLayout: SidebarLayout
  workspaceView: WorkspaceView
  bridge: DesktopBridge
  desktopUpdates?: DesktopBridge['desktopUpdates']
  host: HostApi
  plugins: PluginClient
  call: <T>(method: string, args?: unknown[]) => Promise<T>
  browser?: BrowserPlatform
  nativeWindow?: boolean
  localPlatform?: boolean
  hostId?: string
  hostAddress?: string
  hostLocal?: boolean
  onHostConnection: () => void
  hostConnections?: ComponentProps<typeof HostSettings>['connections']
  /** 当前服务的聊天主界面已经可以显示，或连接失败需要把界面交还用户。 */
  onBootComplete?: () => void
}) {
  const mobileWeb = useMobileWeb(nativeWindow)
  const browserUnstored = useRef<() => boolean>(() => false)
  const systemPanelSnapshot = useRef<{ sessionId: string; layout: PanelLayoutState } | null>(null)
  const receiveSystemPanelSnapshot = useCallback((snapshot: { sessionId: string; layout: PanelLayoutState } | null) => {
    systemPanelSnapshot.current = snapshot
  }, [])
  const userProfile = useUserProfile(bridge)
  const shortcuts = useShortcuts()
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false)
  const [sessionSearchOpen, setSessionSearchOpen] = useState(false)
  const [openModelsVersion, setOpenModelsVersion] = useState(0)
  const openShortcutHelp = () => setShortcutHelpOpen(true)
  const resources = useMemo(() => createResourceClient(call, plugins.onChange), [call, plugins])
  const [registry] = useState(() => new UiPluginRegistry(host, loadPluginUI, plugins))
  const [pluginConsent] = useState(() => new PluginUiConsent())
  useSyncExternalStore(registry.subscribe, registry.getVersion, registry.getVersion)
  useEffect(() => {
    registry.setConfirmation(pluginConsent.request, (id) => pluginConsent.cancel(id))
    return () => pluginConsent.cancel()
  }, [registry, pluginConsent])
  const [pluginDescriptors, setPluginDescriptors] = useState<UiPluginDescriptor[]>([])
  const fileStore = useMemo(() => new FileStore(host), [host])
  const [exitFullWidthRequest, setExitFullWidthRequest] = useState(0)
  const [expandRightRequest, setExpandRightRequest] = useState<{ width: number; revision: number } | null>(null)
  const handleRequestExpandRight = useCallback((targetOuterWidth: number) => {
    setExpandRightRequest((prev) => ({ width: targetOuterWidth, revision: (prev?.revision ?? 0) + 1 }))
  }, [])
  const [closePanelRequests, setClosePanelRequests] = useState<{ id: string; revision: number }[]>([])
  const closePanelSeqRef = useRef(0)
  const [closeFilesGuard, setCloseFilesGuard] = useState<{
    ref: WorkspaceRef
    dirtyTabs: FileTabState[]
    saving: boolean
    error: string
    resolve: (allow: boolean) => void
  } | null>(null)
  const closeFilesGuardRef = useRef(closeFilesGuard)
  closeFilesGuardRef.current = closeFilesGuard
  const contextApi = useContextWindowApi(host)
  const [fileTabs, setFileTabs] = useState<LinkedFileTab[]>(() => {
    const tabs = new Map<string, LinkedFileTab>()
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith('pi-meme:panels:v2:')) continue
        const layout = JSON.parse(localStorage.getItem(key) ?? 'null')
        if (!Array.isArray(layout?.tabs)) continue
        for (const id of layout.tabs) {
          if (typeof id !== 'string' || !id.startsWith('builtin:file:')) continue
          const ref = JSON.parse(id.slice('builtin:file:'.length))
          if (
            Array.isArray(ref) &&
            ref.length === 3 &&
            ref.every((part) => typeof part === 'string') &&
            ref[0] === hostId
          )
            tabs.set(id, { id, path: ref[2], session: { hostId: ref[0], sessionId: ref[1] } })
        }
      }
    } catch {
      /* 损坏的标签存档不阻止打开工作台。 */
    }
    return [...tabs.values()]
  })
  const loadLinkedFile = useCallback(
    (session: SessionRef, path: string) => call<FilePreview>('chat:file-preview', [session, path]),
    [call],
  )
  const fileTabsRef = useRef(fileTabs)
  fileTabsRef.current = fileTabs
  const dismissMissingLinkedFile = useCallback((tab: LinkedFileTab) => {
    evictLinkedPreviewCache(linkedPreviewCacheKey(tab.session, tab.path))
    setFileTabs((tabs) => tabs.filter((item) => item.id !== tab.id))
    closePanelSeqRef.current += 1
    const revision = closePanelSeqRef.current
    setClosePanelRequests((prev) =>
      prev.some((item) => item.id === tab.id) ? prev : [...prev, { id: tab.id, revision }],
    )
  }, [])
  const [terminalPanel, setTerminalPanel] = useState<UiPanel>()
  const [systemRequest, setSystemRequest] = useState<{
    id: string
    revision: number
    target: UiTarget
    intent?: 'manual' | 'message'
  }>()
  useEffect(() => () => fileStore.dispose(), [fileStore])
  useEffect(() => {
    const effectiveHostId = hostId ?? hostAddress
    const onWorkspaceBound = (event: Event) => {
      const detail = (event as CustomEvent<{ hostId: string; from: string; to: string }>).detail
      if (!detail?.hostId || !detail.from || !detail.to || detail.from === detail.to) return
      if (effectiveHostId && detail.hostId !== effectiveHostId) return
      fileStore.migrateSession(detail.hostId, detail.from, detail.to)
    }
    const onSessionsDeleted = (event: Event) => {
      const detail = (event as CustomEvent<{ hostId: string; sessionIds: string[] }>).detail
      if (!detail?.hostId || !Array.isArray(detail.sessionIds)) return
      if (effectiveHostId && detail.hostId !== effectiveHostId) return
      for (const sessionId of detail.sessionIds) {
        if (sessionId) {
          fileStore.clearSession(detail.hostId, sessionId)
          evictLinkedPreviewCache(`${detail.hostId}:${sessionId}:`, true)
        }
      }
    }
    window.addEventListener('pi-meme:workspace-bound', onWorkspaceBound)
    window.addEventListener('pi-meme:sessions-deleted', onSessionsDeleted)
    return () => {
      window.removeEventListener('pi-meme:workspace-bound', onWorkspaceBound)
      window.removeEventListener('pi-meme:sessions-deleted', onSessionsDeleted)
    }
  }, [fileStore, hostId, hostAddress])
  useEffect(() => {
    let stopped = false
    let dispose: (() => void | Promise<void>) | undefined
    void activateTerminal({
      host,
      panels: {
        register: (panel) => {
          if (!stopped) setTerminalPanel(panel)
          return () => {
            if (!stopped) setTerminalPanel(undefined)
          }
        },
        open: () => {},
      },
    })
      .then((release) => {
        if (stopped) void release()
        else dispose = release
      })
      .catch((cause) => {
        if (!stopped)
          setTerminalPanel({
            id: 'builtin:terminal',
            title: '终端',
            icon: <TerminalSquare />,
            location: 'right',
            scope: 'session',
            render: () => (
              <p role="alert" className="p-4 text-sm text-destructive">
                无法加载终端：{String(cause)}
              </p>
            ),
          })
      })
    return () => {
      stopped = true
      void dispose?.()
    }
  }, [host])
  const [planRequest, setPlanRequest] = useState<{ sessionKey?: string; id: string; revision: number }>()
  const [composerFocusRequest, setComposerFocusRequest] = useState(0)
  const [agentRequest, setAgentRequest] = useState<{ sessionKey: string; agentId: string; revision: number }>()
  const agentRequestRevision = useRef(0)
  const conversationPlugins = useMemo(
    () =>
      pluginDescriptors.map((plugin) => ({
        id: plugin.id,
        name: plugin.display?.name ?? plugin.id,
        iconUrl: plugin.iconUrl,
      })),
    [pluginDescriptors],
  )
  const chat = useAppSession(bridge, {
    host,
    hostId: hostId ?? hostAddress,
    foreground: serviceUI?.active ?? true,
    onSwarmStarted: openSwarm,
    resolvePluginName: (id) => {
      const plugin = pluginDescriptors.find((entry) => entry.id === id)
      return plugin?.display?.name ?? plugin?.id
    },
  })
  const navigateSession = (work: () => Promise<boolean>) => (serviceUI ? serviceUI.onNavigate(work) : work())
  const newSession = (cwd?: string) =>
    navigateSession(() => (cwd === undefined ? chat.newSession() : chat.newSessionInProject(cwd)))
  const switchSession = (sessionPath: string) => navigateSession(() => chat.switchSession(sessionPath))
  const generationMetrics = useMemo(
    () => ({
      subscribe: chat.chatStream.subscribe,
      getSnapshot: () => chat.chatStream.getSnapshot().generationMetrics,
    }),
    [chat.chatStream],
  )
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      if (fileStore.hasDirty() || chat.hasUnstoredDraft() || browserUnstored.current()) event.preventDefault()
    }
    window.addEventListener('beforeunload', unload)
    return () => window.removeEventListener('beforeunload', unload)
  }, [fileStore, chat.hasUnstoredDraft])
  const active = serviceUI?.active ?? true
  const currentService = serviceUI?.services.find((service) => service.id === serviceUI.serviceId)
  const remoteOffline = Boolean(currentService && !currentService.local && currentService.clientStatus !== 'connected')
  const scheduleState = useSchedules(
    host,
    currentService
      ? currentService.clientStatus === 'connected'
      : chat.connection.status !== 'disconnected' && chat.connection.status !== 'connecting',
  )
  const cwd = chat.connection.cwd
  const appearance = useAppearance()
  const settings = useSettings(bridge, true, false)
  useEffect(
    () =>
      plugins.onChange(() => {
        void settings.refresh()
        void appearance.refresh()
      }),
    [plugins, settings.refresh, appearance.refresh],
  )
  const pluginPanels = useSyncExternalStore(registry.subscribe, registry.getPanels, registry.getPanels)
  const panelRequest = useSyncExternalStore(registry.subscribe, registry.getPanelRequest, registry.getPanelRequest)
  const refreshPlugins = useCallback(async () => {
    setPluginDescriptors(await plugins.list())
    await chat.refreshUiPlugins()
  }, [plugins, chat.refreshUiPlugins])
  useEffect(() => {
    const refresh = () => void refreshPlugins().catch((cause) => chat.setError(`无法读取插件列表：${String(cause)}`))
    refresh()
    const off = plugins.onChange(refresh)
    return off
  }, [plugins, refreshPlugins, chat.setError])
  useEffect(() => {
    if (chat.navigationBusy) return
    const installed = new Map(pluginDescriptors.map((plugin) => [plugin.id, plugin]))
    const descriptors = (chat.uiPlugins ?? pluginDescriptors).map((snapshot) => {
      const current = installed.get(snapshot.id)
      if (!current || !current.enabled || current.grantChanging || !current.grant?.trusted.ui)
        return { ...snapshot, enabled: false }
      if (current.generation === snapshot.generation) return { ...current, ui: snapshot.ui, enabled: snapshot.enabled }
      return current
    })
    void registry.synchronize(descriptors)
  }, [registry, pluginDescriptors, chat.uiPlugins, chat.navigationBusy])
  useEffect(
    () => () => {
      void registry.dispose()
    },
    [registry],
  )
  useEffect(
    () =>
      resources.onChange(() => {
        void chat.refreshSnapshot()
      }),
    [resources, chat.refreshSnapshot],
  )
  // 按运行时会话缓存已解析的 AppSession：回到看过的会话立即有目标，首次进入仍等解析完成。
  const [resolvedSessions, setResolvedSessions] = useState<Record<string, AppSession>>({})
  const runtimeSessionKey = chat.connection.sessionKey
  useEffect(() => {
    let current = true
    if (!runtimeSessionKey) return
    void (chat.appSession ? Promise.resolve(chat.appSession) : bridge.resolveAppSession(runtimeSessionKey))
      .then((value) => {
        if (!current) return
        window.dispatchEvent(
          new CustomEvent('pi-meme:workspace-bound', {
            detail: {
              hostId: value.hostId,
              from: runtimeSessionKey,
              to: value.sessionId,
            },
          }),
        )
        chat.bindDraftSession(runtimeSessionKey, value.sessionId)
        setResolvedSessions((sessions) => {
          const next = { ...sessions, [runtimeSessionKey]: value }
          const keys = Object.keys(next)
          for (const key of keys.slice(0, Math.max(0, keys.length - 20))) delete next[key]
          return next
        })
      })
      .catch((cause) => {
        if (!current) return
        chat.setError(String(cause))
        // 解析失败时移除该会话的目标，避免右栏和插件作用域指向已失效会话。
        setResolvedSessions((sessions) => {
          if (!(runtimeSessionKey in sessions)) return sessions
          const next = { ...sessions }
          delete next[runtimeSessionKey]
          return next
        })
      })
    return () => {
      current = false
    }
  }, [bridge, runtimeSessionKey, chat.appSession, chat.bindDraftSession, chat.setError])
  const appSession = chat.appSession ?? (runtimeSessionKey ? resolvedSessions[runtimeSessionKey] : undefined)
  const currentWorkspaceSession = appSession?.sessionId ?? chat.workspaceUiKey
  const currentScopePersisted = Boolean(
    chat.chat.messages.length ||
    chat.chat.live ||
    chat.chat.running ||
    chat.pendingPrompt ||
    chat.connection.sessionFile ||
    appSession?.sessionFile,
  )
  const sideChats = useSideChats({
    bridge,
    hostId: hostId ?? appSession?.hostId ?? hostAddress,
    currentScopeKey: currentWorkspaceSession,
    currentSourceSessionKey: runtimeSessionKey,
    currentScopePersisted,
    currentScopeSettled: !chat.loading && !chat.switching,
  })
  const currentSideChat = sideChats.current
  const currentSideChatBridge = currentSideChat?.sessionKey
    ? sideChats.getBridge(currentSideChat.sessionKey)
    : undefined
  const [sideChatTarget, setSideChatTarget] = useState<HTMLDivElement | null>(null)
  const [sideChatVisible, setSideChatVisible] = useState(false)
  const [focusedSideChatKey, setFocusedSideChatKey] = useState<string | null>(null)
  const focusedSideChatKeyRef = useRef<string | null>(null)
  const clearSideChatFocus = useCallback(() => {
    focusedSideChatKeyRef.current = null
    setFocusedSideChatKey(null)
  }, [])
  const sideChatFocused = Boolean(
    focusedSideChatKey && currentSideChat?.sessionKey && focusedSideChatKey === currentSideChat.sessionKey,
  )
  const activities = useActivities(host, appSession)
  const turnChanges = useTurnChanges(
    host,
    appSession,
    chat.chat,
    active && !remoteOffline,
    bridge.onEvent,
    runtimeSessionKey,
  )
  const [changeSelection, setChangeSelection] = useState<{
    sessionId: string
    entryId: string
    path?: string
    revision: number
  }>()
  const [mobileWorkSheetOpen, setMobileWorkSheetOpen] = useState(false)
  const mobileSwarmDraftFocus = useRef(false)
  const [mobileWorkSheetTab, setMobileWorkSheetTab] = useState<MobileWorkSheetTab>('plan')
  const [mobileLinkedFile, setMobileLinkedFile] = useState<LinkedFileTab | null>(null)
  const [mobileWorkspaceFile, setMobileWorkspaceFile] = useState<{
    hostId: string
    sessionId: string
    label: string
  } | null>(null)
  const latestUserEntry = chat.chat.messages.findLast((message) => message.role === 'user')?.sourceEntry?.id
  const liveChanges = turnChanges.turns.find((turn) => turn.entryId === latestUserEntry)
  const viewChanges = (entryId: string, path?: string) => {
    if (!appSession) return
    setChangeSelection({ sessionId: appSession.sessionId, entryId, path, revision: Date.now() })
    if (mobileWeb) {
      setMobileWorkSheetTab('changes')
      setMobileWorkSheetOpen(true)
      return
    }
    setSystemRequest({
      id: 'builtin:git',
      revision: Date.now(),
      target: sessionUiTarget(appSession.hostId, appSession),
      intent: 'message',
    })
  }
  const loadConversationImage = useMessageImageLoader(host.files, appSession, host.sessions)
  const agentPluginSelection = useAgentPluginSelection({
    host,
    session: appSession,
    plugins: pluginDescriptors,
    resources,
    cwd,
    pluginMentions: chat.pluginMentions,
    onPluginMentions: chat.setPluginMentions,
    busy: Boolean(chat.busy || chat.chat.paused || chat.chat.queuePaused),
    accessMode: chat.connection.accessMode,
    taskMode: chat.mode,
    onChanged: chat.refreshSnapshot,
    onError: chat.setError,
  })
  const agentPlugins = agentPluginSelection.ids
  const [instructionsDirty, setInstructionsDirty] = useState(false)
  const [instructionsSaving, setInstructionsSaving] = useState(false)
  const [memoryDirty, setMemoryDirty] = useState(false)
  const [memorySaving, setMemorySaving] = useState(false)
  const [memoryDiscardVersion, setMemoryDiscardVersion] = useState(0)
  const discardMemory = useCallback(() => {
    setMemoryDirty(false)
    setMemoryDiscardVersion((value) => value + 1)
  }, [])
  const [storageMaintaining, setStorageMaintaining] = useState(false)
  const [dirtyPage, setDirtyPage] = useState<{ pluginId: string; generation: number; routeInstance: string } | null>(
    null,
  )
  const [pluginPageError, setPluginPageError] = useState('')
  const discardPluginPage = () => {
    if (dirtyPage)
      void registry
        .setPageDirty(dirtyPage.pluginId, dirtyPage.generation, dirtyPage.routeInstance, false)
        .catch((cause) => chat.setError(String(cause)))
    setDirtyPage(null)
    setPluginPageError('')
  }
  const navigation = useAppNavigation({
    pageDirty: Boolean(dirtyPage) || instructionsDirty,
    settingsDirty: memoryDirty,
    saving: instructionsSaving || memorySaving || storageMaintaining,
    onDiscardPage: () => {
      discardPluginPage()
      setInstructionsDirty(false)
    },
    onDiscardSettings: discardMemory,
  })
  const route = navigation.route
  const view = useMemo(
    () => (navigation.settings.open ? { kind: 'settings' as const, section: navigation.settings.section } : route),
    [navigation.settings, route],
  )
  const navigationMotion = useNavigationMotion(
    route.kind === 'plugin' ? `plugin:${route.pluginId}` : route.kind,
    active,
  )
  useEffect(() => pluginConsent.cancel(), [pluginConsent, route])
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      if (dirtyPage || instructionsDirty || instructionsSaving || memoryDirty || memorySaving || storageMaintaining)
        event.preventDefault()
    }
    window.addEventListener('beforeunload', unload)
    return () => window.removeEventListener('beforeunload', unload)
  }, [dirtyPage, instructionsDirty, instructionsSaving, memoryDirty, memorySaving, storageMaintaining])
  const settingsOpen = navigation.settings.open
  const customizationOpen = route.kind === 'customization'
  const chatOpen = route.kind === 'chat'
  const chatVisible = chatOpen && !settingsOpen
  const contextState = useSessionContextRequest(host, contextApi, appSession, active && chatVisible)
  const contextRequest = contextState.request
  const subagents = useMemo(
    () => chat.chat.agents?.filter((agent) => agent.parentAgentId && agent.rootSessionKey === runtimeSessionKey) ?? [],
    [chat.chat.agents, runtimeSessionKey],
  )
  const [toolsVisible, setToolsVisible] = useState(false)
  const [undoTarget, setUndoTarget] = useState<Extract<PiMessage, { role: 'user' }> | null>(null)
  useEffect(() => {
    setUndoTarget(null)
  }, [chat.connection.sessionKey])
  const gitAvailability = useGitAvailability({
    host,
    session: appSession,
    enabled: active && chatVisible && (toolsVisible || (mobileWeb && mobileWorkSheetOpen)) && !remoteOffline,
    revision: JSON.stringify([chat.refreshToken, chat.chat.historyRevision]),
    targetKey: JSON.stringify([cwd, chat.connection.generation, chat.chat.historyRevision]),
    onEvent: bridge.onEvent,
    sessionKey: runtimeSessionKey,
    knownTurns: turnChanges.turns,
  })
  const [chatPaneVisible, setChatPaneVisible] = useState(false)
  useEffect(() => {
    chat.setReadVisible(active && (mobileWeb ? !settingsOpen : chatVisible && chatPaneVisible))
    return () => chat.setReadVisible(false)
  }, [chatVisible, active, chatPaneVisible, mobileWeb, settingsOpen, chat.setReadVisible])
  const [mcpLocation, setMcpLocation] = useState<McpSettingsLocation>()
  const [browserSettingsTarget, setBrowserSettingsTarget] = useState<
    'general' | 'history' | 'downloads' | 'bookmarks' | 'clear'
  >('general')
  const [composerBrowserTabs, setComposerBrowserTabs] = useState<
    Array<{ id: string; title: string; url: string; favicon?: string }>
  >([])
  useEffect(() => {
    if (!settingsOpen || navigation.settings.section !== 'browser') setBrowserSettingsTarget('general')
  }, [settingsOpen, navigation.settings.section])
  const openMcpSettings = (location: McpSettingsLocation) => {
    setMcpLocation(location)
    navigation.open({ kind: 'customization', section: 'mcp' })
  }
  const settingsReturnFocus = useRef<HTMLElement | null>(null)
  const confirmationReturnFocus = useRef<HTMLElement | null>(null)
  function openSettings(
    section: SettingsSection = 'general',
    browserTarget?: 'general' | 'history' | 'downloads' | 'bookmarks' | 'clear',
  ) {
    if (!settingsOpen) {
      const focused = document.activeElement
      const triggerId = focused?.closest('[role="menu"]')?.getAttribute('aria-labelledby')
      settingsReturnFocus.current = triggerId
        ? document.getElementById(triggerId)
        : focused instanceof HTMLElement && focused !== document.body
          ? focused
          : null
    }
    setMcpLocation(undefined)
    setBrowserSettingsTarget(section === 'browser' ? (browserTarget ?? 'general') : 'general')
    navigation.openSettings(section)
  }
  function returnFromSettings() {
    const opener = settingsReturnFocus.current
    const target =
      opener?.isConnected && opener.getClientRects().length && !opener.closest('[inert]')
        ? opener
        : navigationMotion.current?.querySelector<HTMLElement>('[data-settings-trigger]:not([inert] *)')
    target?.focus({ preventScroll: true })
  }
  const pluginPages = useSyncExternalStore(registry.subscribe, registry.getPages, registry.getPages)
  const pluginNavigation = useSyncExternalStore(registry.subscribe, registry.getNavigation, registry.getNavigation)
  const pluginPageRequest = useSyncExternalStore(registry.subscribe, registry.getPageRequest, registry.getPageRequest)
  const pluginBackRequest = useSyncExternalStore(registry.subscribe, registry.getBackRequest, registry.getBackRequest)
  const beforeSendHooks = useSyncExternalStore(
    registry.subscribe,
    registry.getBeforeSendHooks,
    registry.getBeforeSendHooks,
  )
  const pluginTarget = useMemo(
    () => sessionUiTarget(hostId ?? appSession?.hostId ?? '', appSession),
    [hostId, appSession],
  )
  const publicPluginTarget = useMemo(() => freezeUiValue(structuredClone(pluginTarget)), [pluginTarget])
  const pluginProps: UiContributionProps = useMemo(
    () => ({
      host,
      target: publicPluginTarget,
      // 实时插件快照在实际贡献/面板叶子订阅，避免每次用量更新重绘整个工作台。
      snapshot: null,
    }),
    [host, publicPluginTarget],
  )
  const authorizationRevision = JSON.stringify(
    pluginDescriptors.map((plugin) => [
      plugin.id,
      plugin.generation,
      plugin.grant?.revision,
      plugin.grantChanging,
      plugin.policyHash,
    ]),
  )
  const requiredBeforeSendHooks = useMemo(
    () =>
      pluginDescriptors.flatMap((plugin) => {
        const projectPlugin = chat.uiPlugins?.find((entry) => entry.id === plugin.id)
        if (!plugin.enabled || !projectPlugin?.enabled || !pluginUiGranted(plugin, 'composer.before-send')) return []
        return (plugin.permissions?.beforeSend ?? [])
          .filter((id) => plugin.grant?.beforeSend.includes(id))
          .map((hookId) => ({ pluginId: plugin.id, hookId, generation: plugin.generation }))
      }),
    [pluginDescriptors, chat.uiPlugins],
  )
  const pluginComposer = usePluginComposerController({
    chat,
    hostId,
    session: appSession,
    visible: active && chatVisible,
    agentPlugins: agentPluginSelection,
    hooks: beforeSendHooks,
    requiredHooks: requiredBeforeSendHooks,
    authorizationRevision,
    canProcess: (hook) =>
      beforeSendHookAvailable(
        hook,
        pluginDescriptors.find((entry) => entry.id === hook.pluginId),
        chat.uiPlugins?.find((entry) => entry.id === hook.pluginId),
      ),
  })
  const pluginComposerAdapterRef = useRef(pluginComposer.adapter)
  pluginComposerAdapterRef.current = pluginComposer.adapter
  const handleSideChatFocusState = useCallback(
    (sessionKey: string, focused: boolean) => {
      if (focused) {
        focusedSideChatKeyRef.current = sessionKey
        setFocusedSideChatKey(sessionKey)
      } else if (focusedSideChatKeyRef.current === sessionKey) {
        focusedSideChatKeyRef.current = null
        setFocusedSideChatKey(null)
        registry.setComposerController(pluginComposerAdapterRef.current)
      }
    },
    [registry],
  )
  useEffect(() => {
    registry.setComposerController(pluginComposer.adapter)
    registry.setChatVisible(active && chatVisible)
    return () => registry.setComposerController(null)
  }, [registry, pluginComposer.adapter, active, chatVisible])
  useEffect(() => registry.dataSource.attach(chat.chatStream), [registry, chat.chatStream])
  useEffect(() => {
    registry.dataSource.setEnvironment({
      target: pluginTarget,
      connection: { status: chat.connection.status },
      view:
        route.kind === 'plugin'
          ? { kind: 'plugin', pluginId: route.pluginId, pageId: route.pageId, target: route.target }
          : { kind: 'chat' },
      session:
        chat.state && appSession
          ? {
              status: chat.connection.status,
              running: chat.chat.running,
              agentPlugins,
              selectedPlugins: agentPlugins,
              effectivePlugins: chat.state.pluginPolicy?.effectivePlugins,
              unavailablePlugins: chat.state.pluginPolicy?.unavailablePlugins,
              capabilities: chat.state.pluginPolicy?.capabilities,
              policyRevision: chat.state.pluginPolicy?.policyRevision,
              deniedReasons: chat.state.pluginPolicy
                ? Object.fromEntries(
                    chat.state.pluginPolicy.unavailablePlugins.map((plugin) => [plugin.id, plugin.reason]),
                  )
                : undefined,
              usage: chat.sessionStats
                ? {
                    input: chat.sessionStats.tokens.input,
                    output: chat.sessionStats.tokens.output,
                    total: chat.sessionStats.tokens.total,
                    estimated: false,
                  }
                : undefined,
              requestedMode: chat.mode,
              effectiveMode: chat.chat.activeMode ?? chat.mode,
              mode: chat.mode,
              accessMode: chat.connection.accessMode,
              requestedAccess: chat.connection.accessMode,
              effectiveAccess:
                (chat.chat.activeMode ?? chat.mode) === 'plan' ? 'read-only' : chat.connection.accessMode,
              model: chat.state.model,
              thinkingLevel: chat.state.thinkingLevel,
              queue: { steering: chat.chat.steering.length, followUp: chat.chat.followUp.length },
              paused: chat.chat.paused,
              queuePaused: chat.chat.queuePaused,
            }
          : null,
    })
  }, [
    registry,
    pluginTarget,
    route,
    chat.connection.status,
    chat.connection.accessMode,
    chat.state,
    appSession,
    agentPlugins,
    chat.mode,
    chat.chat.activeMode,
    chat.chat.running,
    chat.chat.paused,
    chat.chat.queuePaused,
    chat.chat.steering.length,
    chat.chat.followUp.length,
    chat.sessionStats,
  ])
  const lastBackRequest = useRef(0)
  useEffect(() => {
    if (pluginBackRequest === lastBackRequest.current) return
    lastBackRequest.current = pluginBackRequest
    navigation.back()
  }, [pluginBackRequest])
  useEffect(() => {
    if (!pluginPageRequest) return
    navigation.open({
      kind: 'plugin',
      pluginId: pluginPageRequest.pluginId,
      pageId: pluginPageRequest.pageId,
      target: pluginPageRequest.target,
      params: pluginPageRequest.params,
    })
    registry.consumePageRequest(pluginPageRequest.revision)
  }, [pluginPageRequest, registry])
  useEffect(() => {
    navigation.prune(
      (entry) =>
        entry.kind !== 'plugin' ||
        pluginPages.some(
          (page) => page.pluginId === entry.pluginId && page.id === entry.pageId && entry.target.hostId === hostId,
        ),
    )
  }, [pluginPages, hostId])
  function openPlugin(entry: RegisteredNavigation) {
    const next = pluginRouteForEntry(entry, pluginPages, pluginProps.target)
    if (next) navigation.open(next)
    else chat.setError('插件页面需要对应项目或会话，请先在聊天中选择目标。')
  }
  const pluginRoute = route.kind === 'plugin' ? route : undefined
  const currentPluginPage = pluginRoute
    ? pluginPages.find((page) => page.pluginId === pluginRoute.pluginId && page.id === pluginRoute.pageId)
    : undefined
  const currentPluginNavigation = pluginRoute
    ? pluginNavigation.find((entry) => entry.pluginId === pluginRoute.pluginId)
    : undefined
  const currentPluginHost = useMemo(
    () =>
      currentPluginPage
        ? (signal: AbortSignal) => {
            const scoped = registry.getPageHost(currentPluginPage, signal)
            if (!scoped) throw new Error('plugin-retired：插件页面已退役')
            return scoped
          }
        : undefined,
    [registry, currentPluginPage],
  )
  const pluginPageInstance =
    currentPluginPage && pluginRoute
      ? JSON.stringify([
          currentPluginPage.pluginId,
          currentPluginPage.generation,
          currentPluginPage.id,
          pluginRoute.target.hostId,
          pluginRoute.target.project?.projectId,
          pluginRoute.target.session?.sessionId,
        ])
      : ''
  const currentPluginPageInstance = useRef(pluginPageInstance)
  currentPluginPageInstance.current = pluginPageInstance
  useEffect(() => {
    if (
      dirtyPage &&
      !pluginPages.some((page) => page.pluginId === dirtyPage.pluginId && page.generation === dirtyPage.generation)
    ) {
      setDirtyPage(null)
      setPluginPageError('')
    }
  }, [pluginPages, dirtyPage])
  useEffect(() => {
    if (
      systemRequest &&
      (systemRequest.target.hostId !== pluginProps.target.hostId ||
        systemRequest.target.session?.sessionId !== pluginProps.target.session?.sessionId ||
        systemRequest.target.project?.projectId !== pluginProps.target.project?.projectId)
    )
      setSystemRequest(undefined)
  }, [systemRequest, pluginProps.target])
  const extra = (slot: UiPluginSlot, props: Record<string, unknown> = {}) => (
    <PluginSlot registry={registry} slot={slot} props={{ ...pluginProps, ...props }} />
  )
  const workspacePickerReturnFocus = useRef<HTMLElement | null>(null)
  const [workspacePickerOpen, setWorkspacePickerOpen] = useState(false)
  const [creatingProject, setCreatingProject] = useState(false)
  const creatingSkillSession = useRef(false)
  const assertRestartAllowed = () => {
    if (fileStore.hasDirty() || instructionsDirty || instructionsSaving || memoryDirty || memorySaving || dirtyPage)
      throw new Error('仍有未保存的文件、设置或页面，请先保存后再维护存储')
    if (browserUnstored.current()) throw new Error('浏览器草稿尚未保存，请先重试保存后再维护存储')
    if (chat.hasDraftInput()) throw new Error('仍有未发送的草稿或附件，请先处理后再维护存储')
  }
  const restartGuard = useRef(assertRestartAllowed)
  restartGuard.current = assertRestartAllowed
  useEffect(
    () => appearance.registerMaintenanceGuard(() => restartGuard.current()),
    [appearance.registerMaintenanceGuard],
  )
  async function beforeDeactivate(options?: { switchingHost?: boolean }) {
    if (instructionsSaving || memorySaving || storageMaintaining) return false
    if (browserUnstored.current()) {
      chat.setError('浏览器草稿尚未保存，请先重试保存')
      return false
    }
    const filesDirty = options?.switchingHost !== false && fileStore.hasDirty()
    if (!dirtyPage && !instructionsDirty && !memoryDirty && !filesDirty) return true
    const hasOtherDirty = Boolean(dirtyPage || instructionsDirty || memoryDirty)
    const accepted = await pluginConsent.request({
      pluginId: dirtyPage?.pluginId ?? (filesDirty && !hasOtherDirty ? '文件工作台' : '应用设置'),
      title: filesDirty && !hasOtherDirty ? '切换前存在未保存的文件' : '切换前放弃未保存的更改？',
      description:
        filesDirty && !hasOtherDirty
          ? '当前服务存在未保存的文件修改。切换服务后这些修改不会自动保存，是否继续切换？'
          : filesDirty
            ? '当前有未保存的文件修改、页面或设置更改。切换后页面与设置修改将丢弃，文件修改也不会自动保存。'
            : '当前页面或设置有未保存更改。切换会话或服务后，这些修改不会自动恢复。',
    })
    if (accepted) {
      discardPluginPage()
      setInstructionsDirty(false)
      discardMemory()
    }
    return accepted
  }
  const collectDirtyTabsForSessionPaths = (sessionPaths: string[]) => {
    const resolvedHostId = hostId ?? appSession?.hostId ?? hostAddress ?? ''
    if (!resolvedHostId || sessionPaths.length === 0) return []
    const pathSet = new Set(sessionPaths)
    const knownSessions = chat.sessions
      ? [
          ...chat.sessions.recents,
          ...chat.sessions.projects.flatMap((group) => group.sessions),
          ...(chat.sessions.standaloneSessions ?? []),
        ]
      : []
    const sessionIds = new Set<string>()
    for (const entry of knownSessions) {
      if (pathSet.has(entry.path) && entry.id) sessionIds.add(entry.id)
    }
    if (chat.connection.sessionFile && pathSet.has(chat.connection.sessionFile)) {
      if (appSession?.sessionId) sessionIds.add(appSession.sessionId)
      if (runtimeSessionKey) sessionIds.add(runtimeSessionKey)
    }
    const dirtyTabs: FileTabState[] = []
    for (const sessionId of sessionIds) {
      dirtyTabs.push(...fileStore.getDirtyTabs({ hostId: resolvedHostId, sessionId }))
    }
    return dirtyTabs
  }
  const confirmDeleteSessions = async (sessionPaths: string[]) => {
    const dirtyTabs = collectDirtyTabsForSessionPaths(sessionPaths)
    if (dirtyTabs.length === 0) return true
    const previewNames = dirtyTabs
      .slice(0, 3)
      .map((tab) => tab.path)
      .join('、')
    const suffix = dirtyTabs.length > 3 ? ` 等 ${dirtyTabs.length} 个文件` : ''
    return pluginConsent.request({
      pluginId: '文件工作台',
      title: '删除包含未保存文件的会话？',
      description: `该会话仍有未保存的文件修改（${previewNames}${suffix}）。确认删除将同时丢弃这些未保存的修改。`,
    })
  }
  const handleMenuDeleted = async (result: WorkspaceDeletionResult) => {
    const resolvedHostId = hostId ?? appSession?.hostId ?? hostAddress
    if (resolvedHostId) {
      for (const key of result.deletedKeys) {
        if (key) fileStore.clearSession(resolvedHostId, key)
      }
    }
    if (result.deletedKeys.length) sideChats.clearScopes(result.deletedKeys)
    await chat.applyMenuDeletion(result)
  }
  const guardedMenuBridge = {
    ...bridge,
    deleteSession: async (sessionPath: string) => {
      if (!(await confirmDeleteSessions([sessionPath]))) {
        return { deletedPaths: [], deletedKeys: [], errors: [] }
      }
      return bridge.deleteSession(sessionPath)
    },
    removeProject: async (targetCwd: string, sessionPaths: string[]) => {
      if (!(await confirmDeleteSessions(sessionPaths))) {
        return { deletedPaths: [], deletedKeys: [], errors: [] }
      }
      return bridge.removeProject(targetCwd, sessionPaths)
    },
  }
  useEffect(() => {
    serviceUI?.onController(serviceUI.serviceId, {
      ...chat,
      activeNav: route.kind,
      activePluginId: route.kind === 'plugin' ? route.pluginId : undefined,
      schedulesUnread: scheduleState.tasks.some((task) => task.unreadCount > 0),
      pluginNavigation,
      openSettings: () => openSettings('general'),
      openSchedules: () => navigation.open({ kind: 'schedules' }),
      openPlugins: () => navigation.open({ kind: 'customization' }),
      openPluginPage: (pluginId: string) => {
        const entry = pluginNavigation.find((item) => item.pluginId === pluginId)
        if (entry) openPlugin(entry)
      },
      openChat: navigation.home,
      assertRestartAllowed,
      assertRemoveAllowed: () => {
        if (
          instructionsSaving ||
          memorySaving ||
          chat.navigationBusy ||
          chat.undoing ||
          chat.modelSaving ||
          chat.sendingAttachments.length
        )
          throw new Error('正在保存、提交或切换，请完成后再移除连接')
        if (fileStore.hasDirty() || instructionsDirty || memoryDirty || dirtyPage)
          throw new Error('仍有未保存的文件、设置或插件页面，请先保存或放弃修改后再移除连接')
        if (chat.hasDraftInput()) throw new Error('仍有未发送的草稿或附件，请先处理后再移除连接')
      },
      openProjectDialog: () => setCreatingProject(true),
      beforeDeactivate,
      confirmDeleteSessions,
    })
  })
  const [preferredApp, setPreferredApp] = useState<ProjectApp['id']>('finder')
  const openLinkedFileTab = useCallback(
    async (
      session: SessionRef,
      path: string,
      opts?: { line?: number; column?: number; hash?: string },
    ): Promise<void> => {
      const id = `builtin:file:${JSON.stringify([session.hostId, session.sessionId, path])}`
      const alreadyOpen = mobileWeb ? false : fileTabsRef.current.some((item) => item.id === id)
      if (!alreadyOpen && !getCachedLinkedPreview(session, path)) {
        try {
          const preview = await loadLinkedFile(session, path)
          setCachedLinkedPreview(session, path, preview)
        } catch (cause) {
          if (isNotFoundError(cause)) return
        }
      }
      if (mobileWeb) {
        setMobileWorkspaceFile(null)
        setMobileLinkedFile((prev) => ({
          id,
          path,
          session,
          line: opts?.line,
          column: opts?.column,
          ...(opts?.hash ? { hash: opts.hash, hashSeq: prev && prev.id === id ? (prev.hashSeq ?? 0) + 1 : 1 } : {}),
        }))
        setMobileWorkSheetTab('file')
        setMobileWorkSheetOpen(true)
        return
      }
      setFileTabs((tabs) => {
        const existing = tabs.find((item) => item.id === id)
        const next: LinkedFileTab = {
          id,
          path,
          session,
          line: opts?.line,
          column: opts?.column,
          ...(opts?.hash ? { hash: opts.hash, hashSeq: existing ? (existing.hashSeq ?? 0) + 1 : 1 } : {}),
        }
        return existing ? tabs.map((item) => (item.id === id ? next : item)) : [...tabs, next]
      })
      setSystemRequest({ id, revision: Date.now(), target: pluginProps.target })
    },
    [loadLinkedFile, mobileWeb, pluginProps.target],
  )
  const openFileReference = useCallback(
    async (reference: FileCodeReference, options?: { targetGroup?: 'other' | 'right' }) => {
      if (reference.pathScope === 'linked') {
        const session: SessionRef | undefined =
          'sessionId' in reference.root
            ? { hostId: reference.root.hostId, sessionId: reference.root.sessionId }
            : appSession
        if (!session) return
        await openLinkedFileTab(session, reference.path, { line: reference.startLine })
        return
      }
      // 新聊天创建为正式会话后，引用对象仍携带旧的 ProjectRef；同 Host 下切到当前可见的 session 桶打开。
      if (
        'sessionId' in reference.root &&
        appSession &&
        (reference.root.hostId !== appSession.hostId || reference.root.sessionId !== appSession.sessionId)
      ) {
        const session: SessionRef = { hostId: reference.root.hostId, sessionId: reference.root.sessionId }
        await openLinkedFileTab(session, reference.path, { line: reference.startLine })
        return
      }
      const root: WorkspaceRef =
        appSession && !('sessionId' in reference.root) && reference.root.hostId === appSession.hostId
          ? { hostId: appSession.hostId, sessionId: appSession.sessionId }
          : reference.root
      const stateBefore = fileStore.state(root)
      const tg = options?.targetGroup
      const resolvedTargetGroup = !tg
        ? undefined
        : tg === 'other'
          ? stateBefore.activeGroupId === 'left'
            ? 'right'
            : 'left'
          : tg
      const opened = await fileStore.openFile(root, reference.path, {
        pinned: true,
        activate: true,
        line: reference.startLine,
        endLine: reference.endLine,
        hash: reference.headingId,
        ...(resolvedTargetGroup ? { targetGroup: resolvedTargetGroup } : {}),
      })
      if (!opened) return
      if (mobileWeb) {
        const session = 'sessionId' in root ? { hostId: root.hostId, sessionId: root.sessionId } : appSession
        if (!session) return
        setMobileLinkedFile(null)
        setMobileWorkspaceFile({
          hostId: session.hostId,
          sessionId: session.sessionId,
          label: reference.path.split('/').at(-1) || '文件',
        })
        setMobileWorkSheetTab('file')
        setMobileWorkSheetOpen(true)
        return
      }
      setSystemRequest({ id: 'builtin:files', revision: Date.now(), target: pluginProps.target })
    },
    [appSession, fileStore, mobileWeb, openLinkedFileTab, pluginProps.target],
  )
  const markdownLinks = useMemo(
    () => ({
      loadPreview: (url: string) => call<LinkPreview>('chat:link-preview', [url]),
      openFileReference: (reference: FileCodeReference, options?: { targetGroup?: 'other' | 'right' }) => {
        void openFileReference(reference, options)
      },
      openFile: async (
        path: string,
        location?: {
          line?: string
          column?: string
          hash?: string
          session?: SessionRef
          targetGroup?: 'active' | 'other' | 'left' | 'right'
        },
      ) => {
        const session = location?.session ?? appSession
        if (!session) throw new Error('当前内容没有可用的会话文件读取器')
        const { path: cleanPath, hash: pathHash } = splitPathHash(path)
        const hash = location?.hash ?? pathHash
        const line = location?.line ? Number(location.line) : undefined
        const column = location?.column ? Number(location.column) : undefined
        const workspaceCwd = appSession?.cwd ?? cwd
        const isCurrentSession =
          Boolean(appSession) && session.hostId === appSession!.hostId && session.sessionId === appSession!.sessionId
        const relativePath =
          isCurrentSession && workspaceCwd ? resolveWorkspaceRelativePath(cleanPath, workspaceCwd) : null

        if (relativePath !== null) {
          const stateBefore = fileStore.state(session)
          const tg = location?.targetGroup
          const resolvedTargetGroup =
            !tg || tg === 'active'
              ? undefined
              : tg === 'other'
                ? stateBefore.activeGroupId === 'left'
                  ? 'right'
                  : 'left'
                : tg
          const opened = await fileStore.openFile(
            { hostId: session.hostId, sessionId: session.sessionId },
            relativePath,
            {
              pinned: true,
              line,
              column,
              hash,
              ...(resolvedTargetGroup ? { targetGroup: resolvedTargetGroup } : {}),
            },
          )
          if (!opened) return
          if (mobileWeb) {
            setMobileLinkedFile(null)
            setMobileWorkspaceFile({
              hostId: session.hostId,
              sessionId: session.sessionId,
              label: relativePath.split('/').at(-1) || '文件',
            })
            setMobileWorkSheetTab('file')
            setMobileWorkSheetOpen(true)
            return
          }
          setSystemRequest({ id: 'builtin:files', revision: Date.now(), target: pluginProps.target })
          return
        }

        await openLinkedFileTab(session, cleanPath, { line, column, hash })
      },
    }),
    [call, appSession, cwd, fileStore, pluginProps.target, mobileWeb, openFileReference, openLinkedFileTab],
  )
  const openLinkedFile = useCallback(
    (session: SessionRef, path: string, hash?: string) => {
      void openLinkedFileTab(session, path, { hash })
    },
    [openLinkedFileTab],
  )
  const handleQuoteToComposer = useCallback(
    (references: FileSelectionInput[]) => {
      if (!references.length) return
      // focus: false 保留代码区选区与滚动位置，避免触发 selectionchange 清空选区。
      chat.addFileReferences(references, { focus: false })
    },
    [chat.addFileReferences],
  )
  const handleAskSideChat = useCallback(
    (references: FileSelectionInput[]) => {
      if (!references.length) return
      sideChats.ask(references)
      setSystemRequest({ id: sideChatTabId, revision: Date.now(), target: pluginProps.target })
    },
    [sideChats.ask, pluginProps.target],
  )
  const platformOpenFile =
    hostLocal && localPlatform ? (window as Window & { piPlatform?: PlatformAdapter }).piPlatform?.openFile : undefined
  const handleOpenExternalFile = useMemo(
    () =>
      platformOpenFile
        ? (relativePath: string) => platformOpenFile({ cwd: appSession?.cwd ?? cwd, relativePath })
        : undefined,
    [platformOpenFile, appSession?.cwd, cwd],
  )
  const ready = chat.connection.status === 'ready' || chat.connection.status === 'idle'
  const swarmFeed = useSwarmFeed({
    api: chat.swarmSupported ? host.swarm : undefined,
    events: host.events,
    session: appSession,
    connected: ready && !remoteOffline,
    visible: active && Boolean(appSession),
  })
  const swarmStatus = useMemo(() => summarizeSwarmStatus(swarmFeed.snapshot), [swarmFeed.snapshot])
  const swarmAgentIds = useMemo(() => {
    const ids = swarmFeed.snapshot?.members.flatMap((member) => (member.agentId ? [member.agentId] : []))
    return ids?.length ? new Set(ids) : undefined
  }, [swarmFeed.snapshot?.members])
  const bootComplete = !chat.loading && (ready || chat.connection.status === 'disconnected' || Boolean(chat.error))
  useEffect(() => {
    if (active && bootComplete) onBootComplete?.()
  }, [active, bootComplete, onBootComplete])
  const project =
    chat.connection.workspaceKind === 'standalone'
      ? '不在项目中工作'
      : (chat.connection.sourceProjectCwd ?? chat.connection.cwd)
        ? (chat.connection.sourceProjectCwd ?? chat.connection.cwd).split(/[\\/]/).filter(Boolean).at(-1) || '选择项目'
        : 'Pi meme'
  const first = chat.chat.messages.find((message) => message.role === 'user')
  const status =
    remoteOffline && currentService
      ? serviceStatus(currentService)
      : chat.chat.running
        ? '正在运行'
        : ready
          ? '已连接'
          : chat.connection.status === 'connecting'
            ? '连接中'
            : '未连接'

  // 分叉来源使用会话元数据里的 parentSession 路径，按路径查标题，避免同名混淆。
  const sessionList = chat.sessions
    ? [
        ...chat.sessions.recents,
        ...chat.sessions.projects.flatMap((group) => group.sessions),
        ...(chat.sessions.standaloneSessions ?? []),
      ]
    : []
  const activeSummary = sessionList.find((session) => session.path === chat.sessions?.activeSessionPath)
  const savedPreview =
    activeSummary &&
    (activeSummary.id === chat.connection.sessionKey || activeSummary.path === chat.connection.sessionFile)
      ? activeSummary.firstMessage
      : undefined
  const titlePreview = useMemo(
    () => (savedPreview ? sessionPreviewText(savedPreview) : messageText(first).trim()),
    [savedPreview, first],
  )
  const sessionName = explicitSessionName(chat.state?.sessionName, titlePreview)
  const title =
    ready || chat.connection.sessionKey
      ? sessionName || titlePreview.split('\n', 1)[0].slice(0, 32) || '新会话'
      : status
  const hasConversation = Boolean(
    chat.chat.messages.length || chat.chat.live || chat.chat.running || chat.pendingPrompt,
  )
  // 新聊天预览出现时，侧栏摘要可能仍属于上一个会话。
  const showWorkspaceSlot = !hasConversation && (chat.isNewChat || !activeSummary?.messageCount)
  const sourcePath = activeSummary?.parentSessionPath
  const sourceSummary = sourcePath ? sessionList.find((session) => session.path === sourcePath) : undefined
  const forkedFrom =
    sourcePath && sourceSummary
      ? { path: sourcePath, title: formatSessionTitle(sourceSummary) }
      : sourcePath
        ? { path: sourcePath, title: sourcePath.split(/[\\/]/).pop() || '来源会话' }
        : undefined
  const forkSourcePath = chat.forkNotice?.sourcePath
  const forkSourceSummary = forkSourcePath ? sessionList.find((session) => session.path === forkSourcePath) : undefined
  const forkSourceTitle = forkSourcePath
    ? forkSourceSummary
      ? formatSessionTitle(forkSourceSummary)
      : forkSourcePath.split(/[\\/]/).pop() || '来源会话'
    : undefined

  useEffect(() => {
    if (settings.snapshot?.settings.preferredProjectApp) setPreferredApp(settings.snapshot.settings.preferredProjectApp)
  }, [settings.snapshot?.settings.preferredProjectApp])

  useEffect(() => {
    if (active)
      document.title = customizationOpen
        ? '插件'
        : route.kind === 'schedules'
          ? '定时任务'
          : chat.extensionTitle || title
  }, [chat.extensionTitle, title, active, route.kind, customizationOpen])

  const projectSelector = (
    <ProjectSelector
      {...{
        mobile: mobileWeb,
        cwd: chat.connection.sourceProjectCwd ?? chat.connection.cwd,
        kind: chat.connection.workspaceKind,
        open: workspacePickerOpen,
        onOpenChange: (open) => {
          if (open) workspacePickerReturnFocus.current = null
          setWorkspacePickerOpen(open)
        },
        returnFocus: workspacePickerReturnFocus.current,
        disabledReason: chat.workspaceDisabledReason,
        loadProjects: bridge.getProjects,
        onSelect: chat.selectWorkspace,
        onAdd: chat.chooseDirectory,
        onError: chat.setError,
      }}
    />
  )
  const interaction = chat.extensionDialogs[0]
  const currentPlan = chat.planDocuments[0]
  if (
    planRequest &&
    (!currentPlan || planRequest.id !== currentPlan.id || planRequest.sessionKey !== chat.connection.sessionKey)
  )
    setPlanRequest(undefined)
  const interactionSourceName =
    interaction?.source?.agentId && interaction.source.rootSessionKey !== interaction.sessionKey
      ? interaction.source.name
      : undefined
  const cannotRestoreDraft = Boolean(chat.draft || chat.fileReferences.length || chat.attachments.length)
  const pluginComposerStatus = (
    <div className="space-y-2 text-xs text-muted-foreground">
      {pluginComposer.availabilityReason && <p role="status">{pluginComposer.availabilityReason}</p>}
      {Boolean(pluginComposer.view?.processors.length) && (
        <p role="status">
          发送前处理：{pluginComposer.view?.processors.map((processor) => processor.title).join('、')}
          {pluginComposer.view?.submissionState === 'preparing' ? ' · 正在处理…' : ''}
        </p>
      )}
      {pluginComposer.view?.failure && (
        <div role="alert" className="rounded-lg border border-border p-2">
          <p>
            {pluginComposer.view.failure.title}：{pluginComposer.view.failure.reason}
          </p>
          <div className="mt-1 flex flex-wrap gap-1">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void pluginComposer.retry().catch((cause) => chat.setError(String(cause)))}
            >
              重试
            </Button>
            <Button size="sm" variant="ghost" onClick={chat.focusDraft}>
              查看草稿
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                const view = pluginComposer.view
                const failure = view?.failure
                if (!view || !failure) return
                const signal = pluginComposer.getFailureSignal(failure.attemptId)
                if (!signal || signal.aborted) return
                void pluginConsent
                  .request({
                    pluginId: failure.pluginId,
                    title: '仅本次跳过发送前处理？',
                    description: `跳过 ${failure.title}，不改变长期授权。目标：${JSON.stringify({ target: view.ref.target, session: view.ref.session, context: view.ref.context })}。草稿或目标变化后，本次许可失效。`,
                    signal,
                  })
                  .then((accepted) => (accepted ? pluginComposer.skip(failure.attemptId) : undefined))
                  .catch((cause) => chat.setError(String(cause)))
              }}
            >
              仅本次跳过
            </Button>
          </div>
        </div>
      )}
      {chat.failedDrafts.length > 0 && cannotRestoreDraft && (
        <p role="status">请先处理当前草稿，再恢复发送失败的草稿。</p>
      )}
      {chat.failedDrafts.map((draft, index) => (
        <div key={index} className="flex items-center justify-between gap-2 rounded-lg border border-border p-2">
          <span className="truncate">发送失败的待恢复草稿：{draft.draft.slice(0, 80) || '附件'}</span>
          <Button
            size="sm"
            variant="outline"
            disabled={cannotRestoreDraft}
            aria-label="恢复草稿"
            title="恢复草稿"
            onClick={() => chat.restoreFailedDraft(index)}
          >
            <Undo2 className="size-4" aria-hidden="true" />
          </Button>
        </div>
      ))}
    </div>
  )
  const mobileComposerPlaceholder = mobileWeb
    ? hasConversation
      ? '继续对话…'
      : chat.connection.workspaceKind === 'standalone' || !chat.connection.cwd
        ? '给 Pi meme 发消息…'
        : `在“${project}”中发消息…`
    : undefined
  const mobileAccessControl = mobileWeb ? (
    <AgentAccessSelector
      key={`mobile:${chat.connection.sessionKey}`}
      mobile
      mode={chat.connection.accessMode}
      taskMode={chat.mode}
      busy={chat.accessBusy}
      supported={chat.connection.restrictedAccessSupported === true}
      onChange={(mode) => void chat.setAccessMode(mode)}
    />
  ) : null
  const mobileContextUsage = mobileWeb ? getContextUsageDisplay(chat.sessionStats, contextRequest) : undefined
  const mobileSkillCommands = useMemo(
    () => chat.commands.filter((command) => command.source === 'skill' || command.name).slice(0, 12),
    [chat.commands],
  )
  const mobilePlanDisabled =
    !ready || chat.inputDisabled || chat.busy || chat.editingQueue !== null || chat.goal?.status === 'active'
  const swarmStartDisabled = !ready || remoteOffline || chat.inputDisabled || !chat.canStartSwarm
  function prepareSwarm() {
    if (swarmStartDisabled || !chat.activateSwarm()) return
    if (mobileWeb) {
      mobileSwarmDraftFocus.current = true
      setMobileWorkSheetOpen(false)
    } else setComposerFocusRequest((value) => value + 1)
  }
  const composerProps: ComponentProps<typeof Composer> = {
    mobile: mobileWeb,
    renderMobilePlusMenu: mobileWeb
      ? ({ onAddFiles, close }) => (
          <div className="space-y-1 text-sm">
            <button
              type="button"
              onClick={onAddFiles}
              className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-left text-foreground transition-colors active:bg-secondary"
            >
              <Paperclip className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">添加图片和文件</span>
                <span className="block text-xs text-muted-foreground">从相册或本地文件上传</span>
              </span>
            </button>

            <button
              type="button"
              disabled={mobilePlanDisabled}
              onClick={() => {
                chat.changeMode(chat.mode === 'plan' ? 'default' : 'plan')
                close()
              }}
              className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-left text-foreground transition-colors active:bg-secondary disabled:opacity-45"
            >
              <Lightbulb
                className={
                  chat.mode === 'plan' ? 'size-4 shrink-0 text-primary' : 'size-4 shrink-0 text-muted-foreground'
                }
              />
              <span className="min-w-0 flex-1 font-medium">计划模式</span>
              <span
                className={
                  chat.mode === 'plan'
                    ? 'rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium text-primary'
                    : 'text-xs text-muted-foreground'
                }
              >
                {chat.mode === 'plan' ? '已开启' : '未开启'}
              </span>
            </button>

            {chat.swarmSupported && (
              <button
                type="button"
                disabled={swarmStartDisabled}
                onClick={() => {
                  if (!swarmStartDisabled && chat.activateSwarm()) close(chat.focusDraft)
                }}
                className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-left text-foreground transition-colors active:bg-secondary disabled:opacity-45"
              >
                <img
                  src={builtinCommandIcons.swarm}
                  alt=""
                  draggable={false}
                  className="size-4 shrink-0 object-contain"
                />
                <span className="min-w-0 flex-1 font-medium">发起 Swarm</span>
              </button>
            )}

            <div className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl px-3">
              <span className="text-sm font-medium text-foreground">访问权限</span>
              {mobileAccessControl}
            </div>

            {mobileSkillCommands.length > 0 && (
              <div className="border-t border-border/50 pt-1.5">
                <div className="flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-muted-foreground">
                  <Sparkles className="size-3.5" />
                  <span>选择技能</span>
                </div>
                <div className="max-h-36 space-y-0.5 overflow-y-auto">
                  {mobileSkillCommands.map((skill) => {
                    const selected = chat.selectedSkills.some((item) => item.name === skill.name)
                    return (
                      <button
                        key={skill.name}
                        type="button"
                        onClick={() => {
                          chat.setSelectedSkills(
                            selected
                              ? chat.selectedSkills.filter((item) => item.name !== skill.name)
                              : [...chat.selectedSkills, skill],
                          )
                          close()
                        }}
                        className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl px-3 text-left text-sm text-foreground/90 transition-colors active:bg-secondary"
                      >
                        <span className="min-w-0 truncate">/{skill.name}</span>
                        {selected && <Check className="size-4 shrink-0 text-primary" />}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {hasConversation && (
              <div className="flex min-h-[44px] items-center justify-between gap-2 border-t border-border/50 px-3 pt-1.5">
                <button
                  type="button"
                  onClick={() => {
                    close()
                    setMobileWorkSheetTab('context')
                    setMobileWorkSheetOpen(true)
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2.5 py-1.5 text-left text-sm text-foreground active:opacity-75"
                >
                  <PieChart className="size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">
                    上下文用量{mobileContextUsage ? ` · ${mobileContextUsage.label}` : ''}
                  </span>
                </button>
                {!chat.inputDisabled && (
                  <button
                    type="button"
                    onClick={() => {
                      close()
                      void chat.compactNow()
                    }}
                    className="h-8 shrink-0 rounded-full border border-border/80 px-3 text-xs font-medium text-foreground transition-colors active:bg-secondary"
                  >
                    压缩
                  </button>
                )}
              </div>
            )}
          </div>
        )
      : undefined,
    placeholder: mobileComposerPlaceholder,
    compact: interaction?.method === 'questions',
    mode: chat.mode,
    onMode: chat.changeMode,
    onPlanCommand: chat.inputDisabled ? undefined : chat.activatePlan,
    onGoalCommand: chat.goalsSupported && !chat.inputDisabled ? chat.activateGoal : undefined,
    onCompact: chat.inputDisabled ? undefined : () => void chat.compactNow(),
    sessionStarted: chat.chat.messages.length > 0 || chat.chat.live !== null,
    sessionName,
    sessionNameSuggestion: chat.connection.sessionKey
      ? { path: chat.connection.sessionKey, load: bridge.suggestSessionName }
      : undefined,
    onRenameSession: async (name) => {
      if (!chat.chat.messages.length && !chat.chat.live) throw new Error('当前还是新会话，开始对话后才能重命名')
      const path = chat.connection.sessionKey
      if (!path) throw new Error('当前没有可重命名的会话')
      await bridge.renameSession(path, name)
      await chat.refreshMenu().catch((cause) => chat.setError(String(cause)))
    },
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
    editorKey: chat.isNewChat ? 'new-chat' : chat.connection.sessionKey,
    attachmentContextKey: JSON.stringify([chat.editingQueue]),
    composerStore: chat.composerStore,
    files: chat.composerFiles,
    uploadAttachment: bridge.uploadAttachment,
    projectPath: chat.connection.cwd,
    loadProjectFiles: chat.inputDisabled ? undefined : bridge.getProjectFiles,
    browserTabs: browserPlatform && !chat.inputDisabled ? composerBrowserTabs : undefined,
    access: (
      <AgentAccessSelector
        key={chat.connection.sessionKey}
        {...{
          mode: chat.connection.accessMode,
          taskMode: chat.mode,
          busy: chat.accessBusy,
          supported: chat.connection.restrictedAccessSupported === true,
          onChange: (mode) => void chat.setAccessMode(mode),
          compact: interaction?.method === 'questions',
        }}
      />
    ),
    selectedSkills: chat.selectedSkills,
    onSkills: chat.setSelectedSkills,
    fileReferences: chat.fileReferences,
    fileReferenceAnchors: chat.fileReferenceAnchors,
    onRemoveFileReference: chat.removeFileReference,
    onOpenFileReference: (ref: FileCodeReference) => void openFileReference(ref),
    agentPlugins: agentPluginSelection,
    mcp: {
      load: bridge.getMcpCatalog,
      check: bridge.checkMcpService,
      sessionKey: chat.connection.sessionKey,
      available: chat.connection.accessMode === 'full-access' && chat.mode === 'default',
      openSettings: openMcpSettings,
    },
    draft: chat.draft,
    onDraft: chat.setDraft,
    hint: settings.snapshot?.settings.showComposerHint !== false ? chat.composerHint : undefined,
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
    disabled: !ready || chat.inputDisabled || chat.savingQueue,
    editorDisabled: !chat.draftEditable || chat.savingQueue,
    queues: { steering: chat.chat.steering, followUp: chat.chat.followUp },
    onSend: () => void chat.send(),
    onClearQueue: () => void chat.clearQueue(),
    onCancelEdit: chat.cancelEdit,
    commands: chat.commands,
    onOpenCommands: chat.refreshCommands,
    widgetsAbove: (
      <>
        {currentService && !currentService.local && (
          <div role="status" className="flex min-w-0 items-center gap-1.5 px-2 py-1 text-xs text-muted-foreground">
            <Globe aria-hidden="true" className="size-3 shrink-0 text-primary" />
            <div className="min-w-0 flex-1">
              <p className="truncate">
                远程 · {serviceLabel(currentService)} · {currentService.transport === 'ssh' ? 'SSH' : 'HTTPS'} ·{' '}
                {serviceStatus(currentService)}
              </p>
              {(currentService.error ?? currentService.clientError) && (
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {currentService.error ?? currentService.clientError}
                </p>
              )}
            </div>
            {remoteOffline && (
              <Button size="sm" variant="ghost" onClick={() => openSettings('host')}>
                管理连接
              </Button>
            )}
          </div>
        )}
        {remoteOffline && (
          <p className="px-2 pb-1 text-xs text-muted-foreground">
            连接已断开，草稿已保留。恢复连接后可发送消息，远程任务可能仍在运行。
          </p>
        )}
        <ExtensionWidgets {...{ widgets: chat.extensionWidgets, placement: 'aboveEditor' }} />
        {pluginComposerStatus}
        {extra('composer')}
      </>
    ),
    widgetsBelow: (
      <>
        <ExtensionWidgets {...{ widgets: chat.extensionWidgets, placement: 'belowEditor' }} />
        {extra('composer-actions')}
      </>
    ),
    statusBadges: (
      <>
        <ExtensionStatusBadges {...{ statuses: chat.extensionStatuses }} />
        {extra('status')}
      </>
    ),
    focusVersion: chat.draftFocusVersion,
    onError: chat.setError,
    contextUsage:
      settings.snapshot?.settings.showContextUsage !== false ? (
        <ContextUsageRing
          context={contextRequest}
          stats={chat.sessionStats}
          generationMetrics={generationMetrics}
          onOpenContext={contextState.fact.value ? () => openTool('builtin:context-window') : undefined}
        />
      ) : null,
    model: (
      <ModelPickerPopover
        mobile={mobileWeb}
        allowUltra
        {...{
          models: chat.models,
          currentModel: chat.selectedConfiguration.model,
          defaultModel: chat.defaultModel,
          thinkingLevel: chat.selectedConfiguration.thinkingLevel,
          defaultThinkingLevel: chat.defaultThinkingLevel,
          serviceTier: chat.selectedConfiguration.serviceTier,
          nextMessageSpeed: chat.chat.running || chat.chat.paused || chat.chat.queuePaused,
          onSelectServiceTier: chat.selectServiceTier,
          onResetDefaults: chat.resetModelDefaults,
          onOpen: chat.refreshModelDefaults,
          disabled: chat.modelPickerDisabled,
          busy: chat.modelSaving,
          active: active && (mobileWeb || chatVisible),
          openModelsVersion,
          onSelectModel: (model) => void chat.selectModel(model),
          onSelectThinkingLevel: (level) => void chat.selectThinkingLevel(level),
        }}
      />
    ),
  }

  const modelFallback = chat.state?.modelFallback
  const snowfallEnabled = Boolean(appearance.snapshot?.settings.appearance?.snowfall)
  const showDesktopWorkspaceShell = showWorkspaceSlot && !mobileWeb
  const composer = (
    <div data-testid="composer-area">
      {modelFallback && (
        <p role="status" className="break-words px-3 pb-2 text-xs text-muted-foreground">
          {modelFallback.previous.provider}/{modelFallback.previous.id} 已不可用。
          {modelFallback.replacement
            ? `当前使用 ${modelFallback.replacement.provider}/${modelFallback.replacement.id}。`
            : '请在设置中配置可用模型。'}
        </p>
      )}
      {!mobileWeb && chat.chat.running && liveChanges && <LiveTurnChanges changes={liveChanges} onView={viewChanges} />}
      {!mobileWeb && turnChanges.error && (
        <p role="status" className="px-3 pb-2 text-xs text-destructive">
          {turnChanges.error}
        </p>
      )}
      {showWorkspaceSlot && chat.workspaceDisabledReason && (
        <p role="status" className="px-3 pb-2 text-xs text-muted-foreground">
          {chat.workspaceDisabledReason}
        </p>
      )}
      <div
        className={
          showDesktopWorkspaceShell
            ? 'composer-workspace-shell relative rounded-[14px] border border-border/70 shadow-xs'
            : undefined
        }
        style={
          showDesktopWorkspaceShell
            ? { backgroundColor: 'color-mix(in srgb, var(--background), var(--foreground) 2.5%)' }
            : undefined
        }
      >
        {showDesktopWorkspaceShell && snowfallEnabled && <ComposerSnowfallCap />}
        <div
          data-testid="workspace-card"
          style={
            showWorkspaceSlot && mobileWeb
              ? { backgroundColor: 'color-mix(in srgb, var(--background), var(--foreground) 5.5%)' }
              : undefined
          }
          className={
            showWorkspaceSlot
              ? mobileWeb
                ? 'no-scrollbar relative mx-3.5 -mb-2.5 flex h-11 min-w-0 items-center justify-between gap-1 overflow-x-auto rounded-t-[18px] border border-b-0 border-[var(--surface-hairline)] px-2.5 pb-2.5'
                : 'flex h-8 min-w-0 items-center justify-between gap-1 px-2'
              : 'hidden'
          }
        >
          <div className="flex min-w-0 flex-1 items-center gap-1">
            {projectSelector}
            {mobileWeb && (
              <>
                <button
                  type="button"
                  disabled={mobilePlanDisabled}
                  aria-pressed={chat.mode === 'plan'}
                  onClick={() => chat.changeMode(chat.mode === 'plan' ? 'default' : 'plan')}
                  className={
                    chat.mode === 'plan'
                      ? 'inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-primary/15 px-2 text-xs font-medium text-primary transition-colors active:bg-primary/25 disabled:opacity-45'
                      : 'inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs text-muted-foreground transition-colors active:bg-secondary/70 disabled:opacity-45'
                  }
                >
                  <Lightbulb className="size-3.5 shrink-0" />
                  <span>计划</span>
                </button>
                {mobileAccessControl}
                {mobileSkillCommands.length > 0 && (
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className={
                          chat.selectedSkills.length > 0
                            ? 'inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-secondary px-2 text-xs font-medium text-foreground transition-colors active:bg-secondary/70'
                            : 'inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs text-muted-foreground transition-colors active:bg-secondary/70'
                        }
                      >
                        <Sparkles className="size-3.5 shrink-0" />
                        <span>{chat.selectedSkills.length > 0 ? `技能 · ${chat.selectedSkills.length}` : '技能'}</span>
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      side="top"
                      align="end"
                      sideOffset={8}
                      className="w-[min(calc(100vw-32px),260px)] max-h-60 overflow-y-auto rounded-2xl border-border/80 bg-popover p-1.5 shadow-xl"
                    >
                      <div className="space-y-0.5">
                        {mobileSkillCommands.map((skill) => {
                          const selected = chat.selectedSkills.some((item) => item.name === skill.name)
                          return (
                            <button
                              key={skill.name}
                              type="button"
                              onClick={() =>
                                chat.setSelectedSkills(
                                  selected
                                    ? chat.selectedSkills.filter((item) => item.name !== skill.name)
                                    : [...chat.selectedSkills, skill],
                                )
                              }
                              className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl px-2.5 text-left text-sm text-foreground/90 active:bg-secondary"
                            >
                              <span className="truncate">/{skill.name}</span>
                              {selected && <Check className="size-4 shrink-0 text-primary" />}
                            </button>
                          )
                        })}
                      </div>
                    </PopoverContent>
                  </Popover>
                )}
              </>
            )}
            {chat.retryNewChat && (
              <button
                type="button"
                onClick={() => void chat.retryNewChat?.()}
                className="shrink-0 text-xs text-destructive underline"
              >
                重试准备项目
              </button>
            )}
            {chat.isNewChat && chat.synchronizing && !chat.workspaceDisabledReason && (
              <span role="status" className="ui-loading-delayed truncate text-xs text-muted-foreground">
                正在准备项目…
              </span>
            )}
            {!mobileWeb && serviceUI && (
              <LocationSelector
                services={serviceUI.services}
                serviceId={serviceUI.serviceId}
                disabledReason={chat.workspaceDisabledReason}
                onSelect={serviceUI.onLocation}
                onError={chat.setError}
              />
            )}
          </div>
          {!mobileWeb &&
            chat.isNewChat &&
            showWorkspaceSlot &&
            chat.connection.workspaceKind !== 'standalone' &&
            chat.connection.cwd && (
              <GitMenu
                bridge={bridge}
                sessionKey={chat.connection.sessionKey}
                refreshToken={chat.refreshToken}
                disabledReason={chat.workspaceDisabledReason}
                onSwitch={chat.switchGitBranch}
                onCreateBranch={chat.createGitBranch}
                onCreateWorktree={chat.createGitWorktree}
                onReview={() => openTool('builtin:git')}
              />
            )}
        </div>
        <div className="relative z-10">
          {interaction?.method === 'questions' && (
            <UserInputPanel
              key={interaction.id}
              request={interaction}
              sourceName={interactionSourceName}
              onRespond={chat.answerExtensionDialog}
              draft={chat.getQuestionDraft(interaction.id)}
              onDraft={(draft) => chat.saveQuestionDraft(interaction.id, draft)}
            />
          )}
          <MessageImageLoaderContext value={loadConversationImage}>
            {currentPlan && chat.mode === 'plan' ? (
              <PlanDecision
                key={`${hostId ?? hostAddress}:${currentPlan.id}:${currentPlan.revision}`}
                document={currentPlan}
                hostId={hostId ?? hostAddress ?? 'local'}
                visible={!chat.busy && !chat.navigationBusy && !interaction}
                draft={chat.planDraft}
                onDraftChange={chat.setPlanDraft}
                readOnly={chat.connection.accessMode === 'read-only'}
                model={composerProps.model}
                access={composerProps.access}
                onSubmit={chat.submitPlan}
                onSkip={(text) => {
                  if (text.trim()) chat.setDraft((draft) => [draft.trimEnd(), text].filter(Boolean).join('\n\n'))
                  chat.focusDraft()
                }}
              >
                <Composer {...composerProps} snowfall={snowfallEnabled} snowfallCap={!showDesktopWorkspaceShell} />
              </PlanDecision>
            ) : (
              <Composer {...composerProps} snowfall={snowfallEnabled} snowfallCap={!showDesktopWorkspaceShell} />
            )}
          </MessageImageLoaderContext>
        </div>
      </div>
      {chat.workspaceNotice && (
        <p role="status" className="px-3 text-xs text-muted-foreground">
          {chat.workspaceNotice}
        </p>
      )}
    </div>
  )

  const sidebar = serviceUI?.sidebar ?? (
    <Sidebar
      {...{
        menuBridge: guardedMenuBridge,
        canOpenProject: localPlatform,
        sidebarSettingsBridge: bridge,
        serviceId: hostId ?? 'local',
        searchEnabled: chatVisible && !serviceUI,
        searchOpen: sessionSearchOpen,
        onSearchOpenChange: setSessionSearchOpen,
        searchShortcutLabel: shortcuts.getShortcutLabel('searchSessions'),
        searchHistory: bridge.searchSessions,
        onSelectProject: (cwd) => {
          void chat.selectLocation({ kind: 'project', cwd })
          navigation.home()
        },
        onMenuChanged: chat.refreshMenu,
        onMenuDeleted: handleMenuDeleted,
        projectName: project,
        cwd: chat.connection.sourceProjectCwd ?? chat.connection.cwd,
        ready,
        status,
        sessionsSnapshot: chat.sessions,
        sessionsLoading: chat.sessionsLoading,
        activeSessionId: chat.sessions?.activeSessionId,
        activeSessionPath: chat.sessions?.activeSessionPath,
        switchingToPath: chat.switchingToPath,
        activeNav: route.kind,
        activePluginId: route.kind === 'plugin' ? route.pluginId : undefined,
        schedulesUnread: scheduleState.tasks.some((task) => task.unreadCount > 0),
        pluginNavigation,
        onDirectory: () => setCreatingProject(true),
        onNewSession: () => {
          void newSession().then((ok) => {
            if (ok) navigation.home()
          })
        },
        onNewSessionInProject: (targetCwd) => {
          void newSession(targetCwd).then((ok) => {
            if (ok) navigation.home()
          })
        },
        onSwitchSession: (sessionPath) => {
          void switchSession(sessionPath).then((ok) => {
            if (ok) navigation.home()
          })
        },
        onSchedules: () => navigation.open({ kind: 'schedules' }),
        onPlugins: () => navigation.open({ kind: 'customization' }),
        onPlugin: (pluginId: string) => {
          const entry = pluginNavigation.find((item) => item.pluginId === pluginId)
          if (entry) openPlugin(entry)
        },
        onTogglePin: (targetPath) => void chat.togglePin(targetPath),
        onMarkUnread: (sessionPath) => {
          const snapshot = chat.sessions
          const targetSession = snapshot
            ? [
                ...snapshot.recents,
                ...(snapshot.standaloneSessions ?? []),
                ...snapshot.projects.flatMap((item) => item.sessions),
              ].find((item) => item.path === sessionPath)
            : undefined
          const ref =
            targetSession?.attention?.session ??
            (hostId && targetSession?.id ? { hostId, sessionId: targetSession.id } : undefined)
          if (!ref) return
          void bridge.markSessionUnread(ref).catch((cause) => chat.setError(String(cause)))
        },
        onPrefetchSession: (sessionPath) => void bridge.prefetchSession(sessionPath).catch(() => {}),
        onSettings: () => openSettings('general'),
      }}
    />
  )
  const operationError = chat.error || settings.error
  const systemErrorItems = [
    ...chat.extensionNotices
      .filter((notice) => notice.type === 'error')
      .reverse()
      .map((notice) => ({
        id: `extension-notice-${notice.id}`,
        message: notice.message,
        onOpenSettings: () => openSettings('general'),
        onDismiss: () => chat.dismissNotice(notice.id),
      })),
    ...(chat.extensionError?.message
      ? [
          {
            id: 'extension-error',
            message: chat.extensionError.message,
            extension: chat.extensionError.extension,
            onOpenSettings: () => openSettings('general'),
            onDismiss: chat.dismissExtensionError,
          },
        ]
      : []),
    ...(operationError
      ? [
          {
            id: 'operation-error',
            message: operationError,
            onOpenSettings: () => {
              chat.setError('')
              settings.dismissError()
              openSettings('general')
            },
            onDismiss: () => {
              chat.setError('')
              settings.dismissError()
            },
          },
        ]
      : []),
  ]
  const [pendingHandoffResumes, setPendingHandoffResumes] = useState<
    Array<BrowserHandoffResumeEvent & { reason: string }>
  >([])
  const consumedHandoffIds = useRef(new Set<string>())
  const inFlightHandoffIds = useRef(new Set<string>())
  const browserResolveHandOffRef = useRef<
    (tabId: string, handoffId?: string, resumeControl?: boolean) => Promise<void>
  >(async () => {})
  const handoffRuntimeRef = useRef({
    browserOwner: '',
    ready: false,
    remoteOffline: false,
    hasSession: false,
    busy: false,
    editingQueue: false,
    hasInteraction: false,
    effectiveAccess: 'read-only' as ReturnType<typeof effectiveAgentAccess>,
    submitBrowserFeedback: async (_text: string) => false,
  })
  const formatHandoffResumeMessage = (event: BrowserHandoffResumeEvent) => {
    const pageLabel = event.title
      ? `${event.title} (${event.url}, tabId: ${event.activeTabId})`
      : `${event.url} (tabId: ${event.activeTabId})`
    const prefix = event.source === 'takeover' ? '我已完成手动接管并交还控制权' : '我已完成网页人工操作'
    const hint = event.resumeHint ? ` 提示：${event.resumeHint}` : ''
    return `${prefix}，当前页面：${pageLabel}，请重新读取页面状态后继续。${hint}`
  }
  const checkHandoffResumeGate = (event: BrowserHandoffResumeEvent): 'consumed' | string | null => {
    if (consumedHandoffIds.current.has(event.handoffId)) return 'consumed'
    const runtime = handoffRuntimeRef.current
    if (event.owner !== runtime.browserOwner) return '当前不在该网页所属会话'
    if (!runtime.ready || runtime.remoteOffline || !runtime.hasSession) return '服务未连接或会话未就绪'
    if (runtime.busy) return '当前会话正在运行或同步中'
    if (runtime.editingQueue) return '正在编辑排队消息'
    if (runtime.hasInteraction) return '有待处理的交互问答'
    if (runtime.effectiveAccess !== 'full-access') return '当前会话不是完全权限模式'
    return null
  }
  const executeHandoffResume = useCallback(async (event: BrowserHandoffResumeEvent) => {
    if (inFlightHandoffIds.current.has(event.handoffId)) return
    const gate = checkHandoffResumeGate(event)
    if (gate === 'consumed') return
    if (gate) {
      setPendingHandoffResumes((items) =>
        items.some((item) => item.handoffId === event.handoffId)
          ? items.map((item) => (item.handoffId === event.handoffId ? { ...event, reason: gate } : item))
          : [...items, { ...event, reason: gate }],
      )
      return
    }
    inFlightHandoffIds.current.add(event.handoffId)
    try {
      const sent = await handoffRuntimeRef.current.submitBrowserFeedback(formatHandoffResumeMessage(event))
      if (sent) {
        consumedHandoffIds.current.add(event.handoffId)
        setPendingHandoffResumes((items) => items.filter((item) => item.handoffId !== event.handoffId))
        await browserResolveHandOffRef.current(event.tabId, event.handoffId, true)
      } else {
        setPendingHandoffResumes((items) =>
          items.some((item) => item.handoffId === event.handoffId)
            ? items.map((item) =>
                item.handoffId === event.handoffId ? { ...event, reason: '发送被前置守卫或会话状态拦截' } : item,
              )
            : [...items, { ...event, reason: '发送被前置守卫或会话状态拦截' }],
        )
      }
    } catch (cause) {
      setPendingHandoffResumes((items) =>
        items.some((item) => item.handoffId === event.handoffId)
          ? items.map((item) =>
              item.handoffId === event.handoffId ? { ...event, reason: `续接发送失败：${String(cause)}` } : item,
            )
          : [...items, { ...event, reason: `续接发送失败：${String(cause)}` }],
      )
    } finally {
      inFlightHandoffIds.current.delete(event.handoffId)
    }
  }, [])
  const dismissHandoffResume = useCallback((event: BrowserHandoffResumeEvent) => {
    consumedHandoffIds.current.add(event.handoffId)
    setPendingHandoffResumes((items) => items.filter((item) => item.handoffId !== event.handoffId))
    void browserResolveHandOffRef.current(event.tabId, event.handoffId)
  }, [])
  const clearHandoffResume = useCallback((event: BrowserHandoffClearEvent) => {
    if (event.handoffId) {
      consumedHandoffIds.current.add(event.handoffId)
      setPendingHandoffResumes((items) => items.filter((item) => item.handoffId !== event.handoffId))
      return
    }
    setPendingHandoffResumes((items) => {
      const removed = items.filter((item) => item.owner === event.owner && item.tabId === event.tabId)
      if (!removed.length) return items
      for (const item of removed) consumedHandoffIds.current.add(item.handoffId)
      return items.filter((item) => !(item.owner === event.owner && item.tabId === event.tabId))
    })
  }, [])
  const activeBrowserOwnerForBanner = JSON.stringify([
    hostId ?? hostAddress ?? '',
    appSession?.sessionId ?? chat.workspaceUiKey,
  ])
  const visibleHandoffResumes = pendingHandoffResumes.filter((item) => item.owner === activeBrowserOwnerForBanner)
  const conversation = (
    <WorkspaceContent
      mobile={mobileWeb}
      hasConversation={hasConversation}
      connection={chat.connection}
      ready={ready}
      hasConnected={chat.hasConnected || Boolean(chat.connection.sessionKey)}
      switching={chat.contentLoading}
      synchronizing={chat.synchronizing}
      isNewChat={chat.isNewChat}
      retrySwitch={chat.retrySwitch}
      active={serviceUI?.active ?? true}
      composer={composer}
      conversation={
        <RetainedConversations
          mobile={mobileWeb}
          hostId={hostId ?? hostAddress ?? 'local'}
          active={active && hasConversation}
          getCachedChat={chat.cachedChat}
          {...{
            chat: chat.chat,
            stream: chat.chatStream,
            pendingPrompt: chat.pendingPrompt,
            scrollToBottomVersion: chat.scrollToBottomVersion,
            onLoadOlder: chat.loadOlderMessages,
            historyLoading: chat.historyLoading,
            historyError: chat.historyError,
            canUndoMessages: chat.canUndoMessages,
            canForkReplies: !chat.busy && !chat.navigationBusy,
            onUndoMessage: setUndoTarget,
            onForkReply: (timestamp) => void chat.forkReply(timestamp),
            onCopyError: chat.setError,
            onOpenAgent: openAgent,
            onOpenSwarmPanel: chat.swarmSupported || subagents.length > 0 ? openSwarmPanel : undefined,
            swarmAgentIds,
            sessionKey: chat.connection.sessionKey,
            models: chat.models,
            plugins: conversationPlugins,
            loadImage: loadConversationImage,
            cwd: appSession?.cwd ?? cwd,
            fileSession: appSession,
            turnChanges: turnChanges.turns,
            onViewChanges: viewChanges,
            onUndoChanges: turnChanges.undo,
            changesDisabled:
              chat.busy || chat.navigationBusy || remoteOffline || chat.connection.accessMode === 'read-only',
            renderPlan: (document) => (
              <PlanCard
                document={document}
                onOpen={
                  mobileWeb
                    ? () => {
                        setMobileWorkSheetTab('plan')
                        setMobileWorkSheetOpen(true)
                      }
                    : () => {
                        setPlanRequest({
                          id: document.id,
                          revision: document.revision,
                          sessionKey: chat.connection.sessionKey,
                        })
                      }
                }
              />
            ),
          }}
        />
      }
      onForkReply={(timestamp) => void chat.forkReply(timestamp)}
      onCopyError={chat.setError}
      onSettings={() => openSettings('general')}
      onSelectProject={(trigger) => {
        if (workspacePickerOpen && workspacePickerReturnFocus.current === trigger) {
          setWorkspacePickerOpen(false)
        } else {
          workspacePickerReturnFocus.current = trigger ?? null
          setWorkspacePickerOpen(true)
        }
      }}
      projectSelectorOpen={workspacePickerOpen}
      notice={
        <SystemErrorToast>
          <SystemErrorStack contained items={systemErrorItems} />
          <ExtensionNotices
            contained
            notices={chat.extensionNotices.filter((notice) => notice.type !== 'error')}
            onDismiss={chat.dismissNotice}
          />
        </SystemErrorToast>
      }
    >
      <ForkNotice
        forking={chat.forking}
        sourcePath={chat.forkNotice?.sourcePath}
        sourceTitle={forkSourceTitle}
        onOpenSource={(path) => void chat.openForkSource(path)}
        onDismiss={chat.dismissForkNotice}
      />
      {visibleHandoffResumes.length > 0 ? (
        <div
          role="region"
          aria-label="待发送的网页续接提示"
          className="absolute top-14 left-1/2 z-40 flex w-[min(92%,36rem)] -translate-x-1/2 flex-col gap-2"
        >
          {visibleHandoffResumes.map((item) => (
            <div
              key={item.handoffId}
              className="flex flex-wrap items-center gap-2 rounded-xl border border-warning/40 bg-card px-3.5 py-2.5 text-xs shadow-xl"
            >
              <Hand aria-hidden="true" className="size-3.5 shrink-0 text-warning" />
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="truncate font-medium text-foreground">网页操作待续接：{item.title || item.url}</p>
                <p className="truncate text-[11px] text-muted-foreground">{item.reason}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  size="xs"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() => dismissHandoffResume(item)}
                >
                  忽略
                </Button>
                <Button size="xs" className="h-7 px-2.5 text-xs" onClick={() => void executeHandoffResume(item)}>
                  发送续接
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </WorkspaceContent>
  )
  const sources = useMemo(
    () =>
      collectSources({
        branchAttachments: chat.chat.branchAttachments,
        steering: chat.chat.steering,
        followUp: chat.chat.followUp,
        sending: chat.sendingAttachments,
        draft: chat.attachments,
        failed: chat.failedDrafts.flatMap((d) => d.attachments),
      }),
    [
      chat.chat.branchAttachments,
      chat.chat.steering,
      chat.chat.followUp,
      chat.sendingAttachments,
      chat.attachments,
      chat.failedDrafts,
    ],
  )
  function openTool(id: string) {
    setSystemRequest({ id, revision: Date.now(), target: pluginProps.target })
  }
  function openSwarm(session: SessionRef, revision = Date.now(), agentId?: string) {
    if (!active || !chatVisible) return
    const target = pluginProps.target
    if (!target.session || session.hostId !== target.session.hostId || session.sessionId !== target.session.sessionId)
      return
    setAgentRequest(agentId && runtimeSessionKey ? { sessionKey: runtimeSessionKey, agentId, revision } : undefined)
    if (mobileWeb) {
      setMobileWorkSheetTab('swarm')
      setMobileWorkSheetOpen(true)
      return
    }
    setSystemRequest({ id: 'builtin:swarm', revision, target, intent: agentId ? 'message' : 'manual' })
  }
  function openAgent(agentId: string) {
    const session = pluginProps.target.session
    if (!runtimeSessionKey || !session) return
    const revision = Math.max(Date.now(), agentRequestRevision.current + 1)
    agentRequestRevision.current = revision
    openSwarm(session, revision, agentId)
  }
  function openSwarmPanel() {
    const session = pluginProps.target.session
    if (!session) return
    const revision = Math.max(Date.now(), agentRequestRevision.current + 1)
    agentRequestRevision.current = revision
    openSwarm(session, revision)
  }
  const historyPanels = historyPanelsAvailable(chat.chat, chat.historyDetailsDeferred, sources.length)
  const hasHistory = (chat.chat.totalMessages ?? 0) > 0 || chat.chat.messages.length > 0
  const visualize = useVisualizations({
    host,
    session: hasHistory ? appSession : undefined,
    revision: `${chat.chat.messages.length}:${chat.chat.sessionEntries?.leafId ?? ''}`,
    openPanel: () => openTool('builtin:visualize'),
    onSubmit: (text, context) => chat.submitVisualization(text, context),
  })
  const historyKnown = chat.chat.totalMessages !== undefined || (!chat.loading && !chat.historyDetailsDeferred)
  const dataFacts: PanelDataFacts = {
    history: {
      status: hasHistory || historyKnown ? 'ready' : 'loading',
      value: hasHistory || (historyKnown ? false : undefined),
    },
    historyTree: { status: chat.loading && !historyPanels.tree ? 'loading' : 'ready', value: historyPanels.tree },
    contextRequests: contextState.fact,
    changes: gitAvailability.fact,
    activities: {
      status:
        activities.state.error || !activities.state.connected ? 'error' : activities.state.known ? 'ready' : 'loading',
      value: activities.state.known ? activities.count > 0 : undefined,
      error: activities.state.error || (!activities.state.connected ? '服务未连接' : undefined),
    },
    agents: { status: 'ready', value: subagents.length > 0 },
    plans: { status: 'ready', value: chat.planDocuments.length > 0 },
    sources: { status: 'ready', value: historyPanels.sources },
    visualizations: { status: visualize.status, value: visualize.available, error: visualize.error },
  }
  const retryPanelData = useCallback(() => {
    gitAvailability.retry()
    contextState.retry()
    visualize.retry()
    if (appSession) void activities.store.refresh(appSession)
    void chat.refreshSnapshot()
  }, [gitAvailability.retry, contextState.retry, visualize.retry, appSession, activities.store, chat.refreshSnapshot])
  const browserOwner = JSON.stringify([hostId ?? hostAddress ?? '', appSession?.sessionId ?? chat.workspaceUiKey])
  const browserCurrentOwner = useRef(browserOwner)
  browserCurrentOwner.current = browserOwner
  const activeBrowserPlatform = runtimeSessionKey && !appSession ? undefined : browserPlatform
  const reducedMotion = useReducedMotion()
  const agentOwnerRunning = Boolean(
    chat.chat.running ||
    chat.chat.executionPhase === 'submitting' ||
    chat.chat.executionPhase === 'running' ||
    chat.chat.paused ||
    chat.chat.compacting?.active ||
    chat.chat.retry ||
    chat.chat.goal?.status === 'active' ||
    interaction,
  )
  useEffect(() => {
    if (!activeBrowserPlatform?.agentMeta || chat.loading || chat.switching || chat.contentLoading) return
    void activeBrowserPlatform
      .agentMeta(browserOwner, { taskTitle: title, running: agentOwnerRunning, reducedMotion })
      .catch(() => {})
  }, [
    activeBrowserPlatform,
    browserOwner,
    title,
    agentOwnerRunning,
    reducedMotion,
    chat.loading,
    chat.switching,
    chat.contentLoading,
  ])
  const browser = useBrowser({
    platform: activeBrowserPlatform,
    owner: browserOwner,
    active: active && chatVisible,
    onDiscard: () => chat.composerStore.setAttachments((items) => items.filter((item) => !item.browserAnnotation)),
    onAnnotationRemove: (id) =>
      chat.composerStore.setAttachments((items) => items.filter((item) => item.browserAnnotation?.id !== id)),
    onAnnotation: (annotation) => {
      const sent = chat.chat.messages.some((message) => {
        if (message.role !== 'user') return false
        const content = 'content' in message ? message.content : ''
        const text =
          typeof content === 'string'
            ? content
            : content
                .filter((part) => part.type === 'text')
                .map((part) => part.text)
                .join('')
        return parseAnnotations(text, []).annotations.some((item) => item.id === annotation.id)
      })
      if (sent) return
      chat.composerStore.setAttachments((items) =>
        items.some((item) => item.id === annotation.id)
          ? items.map((item) => (item.id === annotation.id ? annotationAttachment(annotation) : item))
          : [...items, annotationAttachment(annotation)],
      )
    },
    onFocusChat: () => setComposerFocusRequest((value) => value + 1),
    onSubmit: () => {
      navigation.home()
      setComposerFocusRequest((value) => value + 1)
      requestAnimationFrame(() => {
        if (browserCurrentOwner.current === browserOwner) void chat.send()
      })
    },
    onSettings: () => openSettings('browser'),
    onOpen: (id) => {
      navigation.home()
      openTool(id)
    },
    onAbortTask: (owner) => {
      if (owner !== browserCurrentOwner.current) return
      if (chat.taskControl?.action === 'stop') {
        chat.taskControl.run()
        return
      }
      if (appSession && (chat.chat.running || chat.chat.paused)) {
        void host.sessions
          .stopTask(appSession, { idempotencyKey: crypto.randomUUID() })
          .catch((cause) => chat.setError(String(cause)))
      }
    },
    onHandoffResume: (event) => {
      void executeHandoffResume(event)
    },
    onHandoffClear: (event) => {
      clearHandoffResume(event)
    },
    onQuoteToChat: (event) => {
      if (event.owner !== browserCurrentOwner.current) return
      const quoted = event.text.trim()
      if (!quoted) return
      const quoteLines = quoted
        .split(/\r?\n/)
        .map((line) => `> ${line}`)
        .join('\n')
      const source = event.title && event.title !== '新网页' ? `${event.title}（${event.url}）` : event.url
      const block = `${quoteLines}\n> — 来源：${source}\n\n`
      const currentDraft = chat.composerStore.getSnapshot().draft
      const separator = currentDraft && !currentDraft.endsWith('\n') ? '\n\n' : ''
      chat.composerStore.patch({ draft: `${currentDraft}${separator}${block}` })
      navigation.home()
      setComposerFocusRequest((value) => value + 1)
    },
  })
  useEffect(() => {
    if (!browserPlatform) {
      setComposerBrowserTabs((prev) => (prev.length ? [] : prev))
      return
    }
    setComposerBrowserTabs(
      browser.tabs.map((tab) => ({ id: tab.id, title: tab.title, url: tab.url, favicon: tab.favicon })),
    )
  }, [browserPlatform, browser.tabs])
  browserResolveHandOffRef.current = browser.resolveHandOff
  handoffRuntimeRef.current = {
    browserOwner,
    ready,
    remoteOffline,
    hasSession: Boolean(appSession),
    busy: Boolean(
      chat.chat.running ||
      chat.chat.paused ||
      chat.chat.queuePaused ||
      chat.chat.compacting?.active ||
      chat.busy ||
      chat.navigationBusy ||
      chat.synchronizing,
    ),
    editingQueue: Boolean(chat.editingQueue),
    hasInteraction: Boolean(interaction),
    effectiveAccess: chat.connection.accessMode
      ? effectiveAgentAccess(chat.connection.accessMode, chat.chat.activeMode ?? chat.mode)
      : 'read-only',
    submitBrowserFeedback: chat.submitBrowserFeedback,
  }
  const agentBrowserTabCount = browser.tabs.filter((tab) => tab.openedBy === 'agent').length
  const cleanupAgentBrowserTabs = browserPlatform?.cleanupAgentTabs
    ? () => {
        void browser.cleanupAgentTabs()
      }
    : undefined
  browserUnstored.current = browser.hasUnstored
  useEffect(() => {
    if (!browser.ready) return
    const attachments = [
      ...chat.attachments,
      ...chat.sendingAttachments,
      ...chat.failedDrafts.flatMap((item) => item.attachments),
    ]
    const annotations = attachments
      .flatMap((item) => (item.browserAnnotation ? [item.browserAnnotation] : []))
      .filter((item, index, all) => all.findIndex((other) => other.id === item.id) === index)
    browser.syncAnnotations(annotations)
  }, [browser.ready, browser.syncAnnotations, chat.attachments, chat.sendingAttachments, chat.failedDrafts])
  useEffect(() => {
    if (!browserPlatform || !active || !chatVisible) return
    const follow = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (!(link instanceof HTMLAnchorElement) || link.hasAttribute('download') || !/^https?:/.test(link.href)) return
      if (link.origin === window.location.origin && link.pathname.startsWith('/api/')) return
      event.preventDefault()
      event.stopPropagation()
      void browserPlatform.openLink(link.href, browserOwner).catch((cause) => chat.setError(String(cause)))
    }
    document.addEventListener('click', follow, true)
    return () => document.removeEventListener('click', follow, true)
  }, [browserPlatform, browserOwner, active, chatVisible, chat.setError])
  const panels: UiPanel[] = [
    ...(contextApi
      ? [
          {
            id: 'builtin:context-window',
            requirements: ['history', 'contextRequests'] as const,
            title: '上下文窗口',
            icon: <Blocks />,
            location: 'right' as const,
            scope: 'session' as const,
            render: (props: UiContributionProps) =>
              props.target.session ? (
                <ContextWindowTool
                  key={JSON.stringify([props.target.session.hostId, props.target.session.sessionId])}
                  host={host}
                  api={contextApi}
                  session={props.target.session}
                  agents={subagents}
                  capturedAgents={contextState.subagents}
                  visible={props.visible === true}
                  reducedMotion={appearance.snapshot?.settings.appearance?.reducedMotion === 'on'}
                  sessionName={appSession?.name}
                />
              ) : null,
          },
        ]
      : []),
    ...(host.visualizations
      ? [
          {
            id: 'builtin:visualize',
            requirements: ['visualizations'] as const,
            title: '可视化',
            icon: <NotebookPen />,
            location: 'right' as const,
            scope: 'session' as const,
            render: () => visualize.panel,
          },
        ]
      : []),
    ...fileTabs.map((tab): UiPanel => ({
      id: tab.id,
      launcher: 'hidden',
      title: tab.path.split(/[\\/]/).at(-1) || tab.path,
      icon: <FileIcon path={tab.path} />,
      location: 'right',
      scope: 'app',
      render: (props) => (
        <LinkedFilePanel
          tab={tab}
          load={loadLinkedFile}
          bridge={bridge}
          local={Boolean(hostLocal && localPlatform)}
          visible={props.visible === true}
          fullWidth={workspaceView.unified}
          onOpenFile={openLinkedFile}
          onCloseMissing={() => dismissMissingLinkedFile(tab)}
        />
      ),
    })),
    ...browser.tabs.map((tab) => ({
      id: `builtin:browser:${tab.id}`,
      launcher: 'hidden' as const,
      title: tab.title || '新网页',
      icon: tab.loading ? (
        <LoaderCircle className="size-3.5 animate-spin" />
      ) : (
        <BrowserFavicon key={tab.favicon} src={tab.favicon} />
      ),
      location: 'right' as const,
      scope: 'app' as const,
      render: () =>
        browserPlatform ? (
          <BrowserPanel
            platform={browserPlatform}
            saveError={browser.error}
            onRetrySave={browser.retrySave}
            tab={tab}
            openTabs={browser.tabs}
            onSwitchTab={(tabId) => openTool(`builtin:browser:${tabId}`)}
            annotations={browser.workspace?.annotations ?? []}
            editor={browser.workspace?.editor}
            viewMode={workspaceView.unified ? 'unified' : 'split'}
            taskTitle={title}
            agentRunning={agentOwnerRunning}
            agentState={browser.agentStates[tab.id]}
            onCleanupAgentTabs={cleanupAgentBrowserTabs}
            agentTabCount={agentBrowserTabCount}
            onSettings={(section = 'general') => openSettings('browser', section)}
          />
        ) : null,
    })),
    {
      id: 'builtin:activities',
      requirements: ['activities'],
      title: activities.count ? `活动 · ${activities.count}` : '活动',
      icon: <Activity />,
      location: 'right',
      scope: 'session',
      render: (props) =>
        props.target.session ? (
          <ActivityPanel
            key={`${props.target.session.hostId}:${props.target.session.sessionId}`}
            store={activities.store}
            session={props.target.session}
            local={hostLocal}
            hostAddress={hostAddress}
          />
        ) : null,
    },
    {
      id: 'builtin:git',
      requirements: ['changes'],
      title: '变更',
      icon: <FileDiff />,
      location: 'right',
      scope: 'session',
      render: (props) =>
        props.target.session ? (
          <GitPanel
            visible={props.visible}
            key={JSON.stringify(props.target.session)}
            cwd={appSession?.cwd ?? cwd}
            projectKey={`${props.target.session.hostId}:${appSession?.cwd ?? cwd}`}
            bridge={{
              review: (query) => host.git.review(props.target.session!, query),
              file: (input) => host.git.reviewFile(props.target.session!, input),
              options: (input) => host.git.reviewOptions(props.target.session!, input),
              turnFile: (entryId, path) => host.git.turnFile(props.target.session!, entryId, path),
              turnSummary: async (entryId) => (await host.git.turnChangeSummaries(props.target.session!, [entryId]))[0],
            }}
            onOpenFile={
              hostLocal
                ? async (path) => {
                    const apps = await bridge.getProjectApps()
                    const editor =
                      apps.find((app) => app.id === preferredApp && app.id !== 'finder') ??
                      apps.find((app) => app.id !== 'finder')
                    if (!editor) throw new Error('未找到已安装的编辑器，请先安装编辑器。')
                    await bridge.openProject(editor.id, path)
                  }
                : undefined
            }
            refreshToken={chat.refreshToken}
            openRequest={
              props.panelOpenIntent === 'launcher' &&
              props.panelOpenRevision !== undefined &&
              gitAvailability.snapshot?.suggestedOpen
                ? { revision: props.panelOpenRevision, ...gitAvailability.snapshot.suggestedOpen }
                : undefined
            }
            selectedEntryId={
              props.panelOpenIntent === 'message' && changeSelection?.sessionId === props.target.session.sessionId
                ? changeSelection.entryId
                : undefined
            }
            turnChanges={turnChanges.turns.find(
              (turn) =>
                turn.entryId ===
                (changeSelection?.sessionId === props.target.session!.sessionId
                  ? changeSelection.entryId
                  : latestUserEntry),
            )}
            previousTurnChanges={turnChanges.turns.find((turn) => {
              const entries = chat.chat.messages.flatMap((message) =>
                message.role === 'user' && message.sourceEntry ? [message.sourceEntry.id] : [],
              )
              const current =
                changeSelection?.sessionId === props.target.session!.sessionId
                  ? changeSelection.entryId
                  : latestUserEntry
              return turn.entryId === entries[entries.indexOf(current ?? '') - 1]
            })}
            selectedPath={
              props.panelOpenIntent === 'message' && changeSelection?.sessionId === props.target.session.sessionId
                ? changeSelection.path
                : undefined
            }
            selectionRevision={
              props.panelOpenIntent === 'message' && changeSelection?.sessionId === props.target.session.sessionId
                ? changeSelection.revision
                : 0
            }
          />
        ) : null,
    },
    {
      id: 'builtin:files',
      title: '文件',
      icon: <Folder />,
      location: 'right',
      scope: 'session',
      render: (props) => (
        <FilesPanelHost
          host={host}
          store={fileStore}
          target={props.target}
          cwd={appSession?.cwd ?? cwd}
          visible={props.visible === true}
          mobile={mobileWeb}
          fullWidth={workspaceView.unified}
          onRequestExitFullWidth={() => {
            if (workspaceView.unified) setExitFullWidthRequest((value) => value + 1)
          }}
          fileReferences={chat.fileReferences}
          onQuoteToComposer={handleQuoteToComposer}
          onAskSideChat={!mobileWeb ? handleAskSideChat : undefined}
          onOpenExternalFile={handleOpenExternalFile}
          onRequestExpandRight={handleRequestExpandRight}
          executionPhase={chat.chat.executionPhase ?? (chat.chat.running ? 'running' : 'idle')}
        />
      ),
    },
    terminalPanel ?? {
      id: 'builtin:terminal',
      title: '终端',
      icon: <TerminalSquare />,
      location: 'right',
      scope: 'session',
      render: () => (
        <p role="status" className="p-4 text-sm text-muted-foreground">
          正在读取终端配置…
        </p>
      ),
    },
    {
      id: 'builtin:swarm',
      title: 'Swarm',
      icon: <img src={builtinCommandIcons.swarm} alt="" draggable={false} className="size-4 object-contain" />,
      location: 'right',
      scope: 'session',
      launcher: chat.swarmSupported || subagents.length > 0 ? 'auto' : 'hidden',
      render: (props) => (
        <SwarmPanel
          bridge={bridge}
          sessionKey={runtimeSessionKey}
          openRequest={agentRequest?.sessionKey === runtimeSessionKey ? agentRequest : undefined}
          files={host.files}
          fileSession={props.target.session}
          swarm={chat.swarmSupported ? host.swarm : undefined}
          feed={swarmFeed}
          capabilityPending={chat.swarmSupported === undefined}
          taskRetrySupported={chat.swarmTaskRetrySupported}
          models={host.models}
          events={host.events}
          gitAvailability={host.git.availability}
          connected={ready && !remoteOffline}
          visible={props.visible}
          onStartSwarm={chat.swarmSupported && !swarmStartDisabled ? prepareSwarm : undefined}
        />
      ),
    },
    {
      id: 'builtin:plan',
      requirements: ['plans'],
      title: '计划',
      icon: <NotebookPen />,
      location: 'right',
      scope: 'session',
      render: () => <PlanPanel documents={chat.planDocuments} />,
    },
    {
      id: 'builtin:sources',
      requirements: ['sources'],
      title: '来源',
      icon: <GitFork />,
      location: 'right',
      scope: 'session',
      render: (props) =>
        props.target.session ? (
          <MessageImageLoaderContext value={loadConversationImage}>
            <HistoryDetails load={chat.loadHistoryDetails}>
              <SourcesPanel sources={sources} />
            </HistoryDetails>
          </MessageImageLoaderContext>
        ) : null,
    },
    ...pluginPanels,
  ]
  const [visualizationClientSupport, setVisualizationClientSupport] = useState<{ host: HostApi; hostId: string }>()
  const [browserOwnershipSupport, setBrowserOwnershipSupport] = useState<{ host: HostApi; hostId: string }>()
  useEffect(() => {
    let active = true
    setVisualizationClientSupport(undefined)
    setBrowserOwnershipSupport(undefined)
    if (ready && hostId) {
      void host.capabilities().then(
        (capabilities) => {
          if (!active || capabilities.hostId !== hostId) return
          if (host.visualizations && capabilities.features.includes('visualize-runtime'))
            setVisualizationClientSupport({ host, hostId })
          if (capabilities.features.includes(browserOwnershipFeature)) setBrowserOwnershipSupport({ host, hostId })
        },
        () => {
          // 能力尚未确认时只注册已有客户端操作，保留旧 Host 兼容性。
        },
      )
    }
    return () => {
      active = false
    }
  }, [host, hostId, ready])
  const handleVisualization = useCallback(
    (request: SystemClientRequest, context: SystemClientExecutionContext) =>
      handleVisualizationClientOperation(host, request, context),
    [host],
  )
  useSystemClient(
    bridge,
    browserPlatform,
    hostId,
    appearance.bridge,
    (request) =>
      readSystemUiSnapshot(
        {
          hostId,
          session: appSession ? { hostId: appSession.hostId, sessionId: appSession.sessionId } : undefined,
          active,
          route: view,
          canBack: settingsOpen || navigation.canBack,
          canForward: !settingsOpen && navigation.canForward,
          dirty: instructionsDirty || memoryDirty || Boolean(dirtyPage) || fileStore.hasDirty(),
          saving: instructionsSaving || memorySaving || storageMaintaining,
          composer: registry.getComposerSnapshot,
          panels,
          panelSnapshot: systemPanelSnapshot.current,
          shortcuts,
          services: serviceUI?.services ?? [],
          ssh: serviceUI?.clientReads?.ssh,
          pages: pluginPages,
          navigation: pluginNavigation,
          messageActions: registry.getMessageActions(),
        },
        request,
      ),
    appearance.getSystemSnapshot,
    ready && visualizationClientSupport?.host === host && visualizationClientSupport.hostId === hostId
      ? handleVisualization
      : undefined,
    ready && browserOwnershipSupport?.host === host && browserOwnershipSupport.hostId === hostId,
  )
  async function invokeSystemSkill(name: string, prompt?: string) {
    if (creatingSkillSession.current) return false
    creatingSkillSession.current = true
    try {
      if (!serviceUI && !(await beforeDeactivate())) return false
      if (!(await navigateSession(() => invokeSkillInNewSession(chat, bridge.getCommands, name, prompt)))) return false
      navigation.showActiveSession()
      return true
    } finally {
      creatingSkillSession.current = false
    }
  }
  const chatShortcutsAvailable = active && chatVisible && !interaction

  useShortcutHandlers(
    {
      openSettings: () => openSettings('general'),
      openShortcutHelp,
      newChat:
        chatShortcutsAvailable && !chat.navigationDisabledReason && !chat.editingQueue && !fileStore.hasDirty()
          ? async () => {
              await newSession()
            }
          : undefined,
      searchSessions: chatShortcutsAvailable ? (serviceUI?.onSearch ?? (() => setSessionSearchOpen(true))) : undefined,
      pauseTask:
        chatShortcutsAvailable && !sideChatFocused && !chat.navigationBusy && chat.taskControl?.action === 'stop'
          ? chat.taskControl.run
          : undefined,
      togglePlanMode:
        chatShortcutsAvailable &&
        !sideChatFocused &&
        !chat.busy &&
        !chat.editingQueue &&
        !chat.savingQueue &&
        chat.goal?.status !== 'active'
          ? () => chat.changeMode(chat.mode === 'plan' ? 'default' : 'plan')
          : undefined,
      openModelPicker:
        chatShortcutsAvailable && !sideChatFocused && !chat.modelPickerDisabled && !chat.modelSaving
          ? () => setOpenModelsVersion((version) => version + 1)
          : undefined,
      openFiles:
        chatShortcutsAvailable &&
        !sideChatFocused &&
        panels.some((panel) => panel.id === 'builtin:files' && panelAvailable(panel, pluginProps.target))
          ? () => openTool('builtin:files')
          : undefined,
      openTerminal:
        chatShortcutsAvailable &&
        !sideChatFocused &&
        panels.some((panel) => panel.id === 'builtin:terminal' && panelAvailable(panel, pluginProps.target))
          ? () => openTool('builtin:terminal')
          : undefined,
    },
    active,
  )
  const mobileDrawerModel = useMemo(
    () =>
      serviceUI?.sidebarModel ??
      buildSidebarModel(chat.sessions ? [{ serviceId: hostId ?? 'local', snapshot: chat.sessions }] : [], {
        groupMode: 'projects',
        sortMode: 'recent',
        collapsed: { pinned: false, projects: false, recents: false },
        orders: {},
      }),
    [serviceUI?.sidebarModel, chat.sessions, hostId],
  )
  const mobileDisconnectedServices = useMemo(
    () =>
      new Set(
        (serviceUI?.services ?? [])
          .filter((service) => !service.local && service.clientStatus !== 'connected')
          .map((service) => service.id),
      ),
    [serviceUI?.services],
  )
  const mobileSearchHistory = useMemo(
    () =>
      !serviceUI
        ? (_serviceId: string, query: string, paths: string[]) => bridge.searchSessions(query, paths)
        : undefined,
    [serviceUI, bridge],
  )
  const appearanceMode = appearance.snapshot?.settings.appearance?.mode ?? 'system'
  const showBrowserSettings = Boolean(browserPlatform)
  const mobileSettingsSection = resolveMobileSettingsSection(navigation.settings.section, showBrowserSettings)

  const renderSettingsContent = (section: SettingsSection) => {
    if (section === 'shortcuts') return <ShortcutSettings />
    if (section === 'memory')
      return (
        <MemorySettings
          mobile={mobileWeb}
          key={hostId}
          host={host}
          connected={
            currentService
              ? currentService.clientStatus === 'connected'
              : chat.connection.status !== 'disconnected' && chat.connection.status !== 'connecting'
          }
          hostLabel={
            currentService ? serviceLabel(currentService) : hostLocal ? '此计算机' : (hostAddress ?? '当前服务')
          }
          currentProjectId={appSession?.project?.projectId}
          models={chat.models}
          onModels={() => openSettings('models')}
          onDirty={setMemoryDirty}
          onSaving={setMemorySaving}
          discardVersion={memoryDiscardVersion}
          renderSource={(message) => <HistoryMarkdown>{message.text}</HistoryMarkdown>}
          onOpenSourceSession={async (source) => {
            const sourceSession = await host.sessions.get(source.session)
            if (!sourceSession.sessionFile) throw new Error('来源会话当前无法打开')
            if (!serviceUI && !(await beforeDeactivate())) return
            if (await switchSession(sourceSession.sessionFile)) navigation.showActiveSession()
          }}
        />
      )
    const contentProps: Omit<ComponentProps<typeof SettingsContent>, 'section'> = {
      mobile: mobileWeb,
      bridge,
      snapshot: settings.snapshot,
      piVersion: chat.connection.piVersion,
      desktopUpdates,
      hostId,
      hostLocal,
      hostLabel: currentService?.name || (hostAddress ? serviceAddress(hostAddress) : '当前服务'),
      hostConnected: currentService
        ? currentService.clientStatus === 'connected'
        : chat.connection.status !== 'disconnected' && chat.connection.status !== 'connecting',
      error: settings.error,
      onMaintaining: setStorageMaintaining,
      onBeforeRestart: async () => {
        if (serviceUI) serviceUI.beforeRestart()
        else assertRestartAllowed()
        await appearance.flushAppearance()
      },
      accessSettings: (
        <AccessSettings
          value={settings.snapshot?.settings.defaultAccessMode}
          loading={!settings.snapshot}
          supported={Boolean(chat.connection.restrictedAccessSupported)}
          reason={chat.connection.restrictedAccessReason}
          busy={chat.busy}
          saving={settings.saving}
          onSave={(mode) => void settings.saveAccessMode(mode)}
        />
      ),
      onOperation: appearance.onOperation,
      onEditor: (value) => void settings.saveEditor(value),
      onPreview: appearance.previewAppearance,
      onFlush: appearance.flushAppearance,
      loadFonts: settings.getInstalledFonts,
      onImport: () => void settings.importTheme(),
      onExport: (theme) => void settings.exportTheme(theme),
      onReload: () => void settings.reload(),
      onOpenDirectory: () => void settings.openDirectory(),
    }

    if (section === 'browser')
      return (
        <BrowserSettings
          platform={browserPlatform}
          onOpen={(url, profileId) => void browser.create(url, profileId)}
          initialSection={browserSettingsTarget === 'clear' ? 'general' : browserSettingsTarget}
          openClear={browserSettingsTarget === 'clear'}
        />
      )
    if (section === 'host' && serviceUI) return serviceUI.remoteSettings
    if (section === 'host')
      return (
        <HostSettings
          address={hostAddress}
          local={hostLocal}
          onConnect={onHostConnection}
          connections={hostConnections}
        />
      )
    if (section === 'general') {
      return (
        <div className="space-y-6">
          <GeneralSettings
            mobile={mobileWeb}
            accessSettings={contentProps.accessSettings}
            settings={settings.snapshot?.settings}
            onEditor={contentProps.onEditor}
            bridge={bridge}
            onBeforeRestart={contentProps.onBeforeRestart}
            onMaintaining={setInstructionsSaving}
          />
          {settings.snapshot?.errors.map((message) => (
            <p key={message} role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
              {message}
            </p>
          ))}
          {settings.error && (
            <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
              {settings.error}
            </p>
          )}
        </div>
      )
    }
    if (section === 'about' || section === 'appearance')
      return (
        <>
          {section === 'appearance' && !mobileWeb && <WorkspaceViewSettings workspaceView={workspaceView} />}
          <SettingsContent
            section={section}
            {...contentProps}
            {...(section === 'appearance'
              ? {
                  snapshot: appearance.snapshot,
                  error: appearance.error,
                  onOperation: appearance.onOperation,
                  status: appearance.status,
                  frozen: appearance.frozen,
                  onRetry: () => void appearance.retryAppearance(),
                  onAdoptLatest: appearance.adoptLatestAppearance,
                  onPreview: appearance.previewAppearance,
                  onFlush: appearance.flushAppearance,
                  loadFonts: appearance.getInstalledFonts,
                  onImport: () => void appearance.importTheme(),
                  onExport: (theme) => void appearance.exportTheme(theme),
                  onReload: () => void appearance.reload(),
                  onOpenDirectory: () => void appearance.openDirectory(),
                }
              : {})}
          />
        </>
      )
    if (section === 'subagents')
      return (
        <SubagentDefaultsSettings
          models={chat.models}
          value={settings.subagentDefaults}
          loading={!settings.snapshot}
          connected={!remoteOffline}
          pending={settings.subagentPending}
          status={settings.subagentStatus}
          failed={settings.subagentFailed}
          onSave={settings.saveSubagentDefaults}
          onModels={() => openSettings('models')}
        />
      )
    if (section === 'image-generation')
      return (
        <ImageGenerationSettings
          api={host.imageGeneration}
          hostLabel={
            currentService ? serviceLabel(currentService) : hostLocal ? '此计算机' : (hostAddress ?? '当前设备')
          }
        />
      )
    if (section === 'models')
      return (
        <ModelConfigSettings {...{ mobile: mobileWeb, busy: chat.modelPickerDisabled, bridge, models: chat.models }} />
      )
    if (section === 'account')
      return (
        <AccountSettings
          profile={userProfile.profile}
          loading={userProfile.loading}
          updateProfile={userProfile.updateProfile}
        />
      )
    if (section === 'profile') return <ProfileSettings {...{ loadUsage: bridge.getUsageStats }} />
    return null
  }

  const activeMobileWorkspaceFile =
    mobileWorkspaceFile &&
    appSession &&
    mobileWorkspaceFile.hostId === appSession.hostId &&
    mobileWorkspaceFile.sessionId === appSession.sessionId
      ? mobileWorkspaceFile
      : null
  const activeMobileLinkedFile =
    !activeMobileWorkspaceFile &&
    mobileLinkedFile &&
    (!appSession ||
      (mobileLinkedFile.session.hostId === appSession.hostId &&
        mobileLinkedFile.session.sessionId === appSession.sessionId))
      ? mobileLinkedFile
      : null

  const mobileWorkSections: MobileWorkSheetSection[] = mobileWeb
    ? [
        ...(chat.planDocuments.length > 0
          ? [
              {
                id: 'plan' as const,
                label: '计划',
                badge: chat.planDocuments.length,
                content: <PlanPanel documents={chat.planDocuments} />,
              },
            ]
          : []),
        ...(appSession && (turnChanges.turns.length > 0 || gitAvailability.fact.value)
          ? [
              {
                id: 'changes' as const,
                label: '变更',
                badge: turnChanges.turns.length || undefined,
                content: (
                  <GitPanel
                    mobile
                    visible={mobileWorkSheetOpen && mobileWorkSheetTab === 'changes'}
                    key={JSON.stringify(appSession)}
                    cwd={appSession.cwd ?? cwd}
                    projectKey={`${appSession.hostId}:${appSession.cwd ?? cwd}`}
                    bridge={{
                      review: (query) => host.git.review(appSession, query),
                      file: (input) => host.git.reviewFile(appSession, input),
                      options: (input) => host.git.reviewOptions(appSession, input),
                      turnFile: (entryId, path) => host.git.turnFile(appSession, entryId, path),
                      turnSummary: async (entryId) => (await host.git.turnChangeSummaries(appSession, [entryId]))[0],
                    }}
                    refreshToken={chat.refreshToken}
                    selectedEntryId={
                      changeSelection?.sessionId === appSession.sessionId ? changeSelection.entryId : undefined
                    }
                    selectedPath={
                      changeSelection?.sessionId === appSession.sessionId ? changeSelection.path : undefined
                    }
                    selectionRevision={
                      changeSelection?.sessionId === appSession.sessionId ? changeSelection.revision : undefined
                    }
                  />
                ),
              },
            ]
          : []),
        ...(chat.swarmSupported || subagents.length > 0
          ? [
              {
                id: 'swarm' as const,
                label: 'Swarm',
                badge: swarmStatus.active ? swarmStatus.runningCount || subagents.length || 1 : subagents.length,
                content: (visible: boolean) => (
                  <SwarmPanel
                    key={appSession?.sessionId ?? runtimeSessionKey}
                    bridge={bridge}
                    files={host.files}
                    fileSession={appSession}
                    sessionKey={runtimeSessionKey}
                    swarm={chat.swarmSupported ? host.swarm : undefined}
                    feed={swarmFeed}
                    capabilityPending={chat.swarmSupported === undefined}
                    taskRetrySupported={chat.swarmTaskRetrySupported}
                    models={host.models}
                    events={host.events}
                    gitAvailability={host.git.availability}
                    connected={ready && !remoteOffline}
                    visible={visible}
                    onStartSwarm={chat.swarmSupported && !swarmStartDisabled ? prepareSwarm : undefined}
                    openRequest={agentRequest?.sessionKey === runtimeSessionKey ? agentRequest : undefined}
                  />
                ),
              },
            ]
          : []),
        ...(sources.length > 0
          ? [
              {
                id: 'sources' as const,
                label: '来源',
                badge: sources.length,
                content: <SourcesPanel sources={sources} />,
              },
            ]
          : []),
        ...(activeMobileWorkspaceFile
          ? [
              {
                id: 'file' as const,
                label: activeMobileWorkspaceFile.label,
                content: (
                  <FilesPanelHost
                    host={host}
                    store={fileStore}
                    target={pluginProps.target}
                    cwd={appSession?.cwd ?? cwd}
                    visible={mobileWorkSheetOpen && mobileWorkSheetTab === 'file'}
                    mobile
                    fileReferences={chat.fileReferences}
                    onQuoteToComposer={handleQuoteToComposer}
                    executionPhase={chat.chat.executionPhase ?? (chat.chat.running ? 'running' : 'idle')}
                  />
                ),
              },
            ]
          : activeMobileLinkedFile
            ? [
                {
                  id: 'file' as const,
                  label: activeMobileLinkedFile.path.split(/[\\/]/).at(-1) || '文件',
                  content: (
                    <LinkedFilePanel
                      tab={activeMobileLinkedFile}
                      load={loadLinkedFile}
                      bridge={bridge}
                      local={false}
                      visible
                      mobile
                      onOpenFile={openLinkedFile}
                      onCloseMissing={() => {
                        evictLinkedPreviewCache(
                          linkedPreviewCacheKey(activeMobileLinkedFile.session, activeMobileLinkedFile.path),
                        )
                        setMobileLinkedFile((prev) => (prev?.id === activeMobileLinkedFile.id ? null : prev))
                      }}
                    />
                  ),
                },
              ]
            : []),
        ...(appSession && contextApi && contextState.fact.value
          ? [
              {
                id: 'context' as const,
                label: '上下文',
                content: (
                  <ContextWindowTool
                    key={JSON.stringify([appSession.hostId, appSession.sessionId])}
                    host={host}
                    api={contextApi}
                    session={appSession}
                    agents={subagents}
                    capturedAgents={contextState.subagents}
                    visible={mobileWorkSheetOpen && mobileWorkSheetTab === 'context'}
                    reducedMotion={appearance.snapshot?.settings.appearance?.reducedMotion === 'on'}
                    sessionName={appSession.name}
                  />
                ),
              },
            ]
          : []),
      ]
    : []

  const mobileWorkBadge =
    (chat.planDocuments.length > 0 ? 1 : 0) + turnChanges.turns.length + sources.length + subagents.length
  const schedulesUnread = scheduleState.tasks.some((task) => task.unreadCount > 0)
  const navigateMobilePrimary = (nav: MobilePrimaryNav) => {
    if (nav === 'chat') {
      navigation.home()
      return
    }
    if (nav === 'schedules') {
      navigation.open({ kind: 'schedules' })
      return
    }
    if (nav === 'customization') {
      navigation.open({ kind: 'customization' })
    }
  }

  if (!active) return null

  const pluginPageIds = new Set(pluginNavigation.map((entry) => entry.pluginId))
  const renderCustomizationHub = () => (
    <CustomizationPage
      initialSection={route.kind === 'customization' ? (route.section ?? 'plugins') : 'plugins'}
      pluginsCount={pluginDescriptors.filter((plugin) => !plugin.builtin && !isReservedPluginId(plugin.id)).length}
      skillsCount={chat.commands.filter((command) => command.source === 'skill').length}
      renderPlugins={(searchQuery) => (
        <PluginPage
          client={plugins}
          plugins={pluginDescriptors}
          errors={registry.errors()}
          view="settings"
          embedded
          searchQuery={searchQuery}
          pluginPageIds={pluginPageIds}
          onOpenPluginPage={(pluginId) => {
            const entry = pluginNavigation.find((item) => item.pluginId === pluginId)
            if (entry) openPlugin(entry)
          }}
          onChanged={async () => {
            await refreshPlugins()
            await chat.refreshSnapshot()
          }}
          onCreate={() => invokeSystemSkill('plugin-creator', '帮我创建一个插件')}
          onOpenSystem={
            appSession && !mobileWeb
              ? (id) => {
                  navigation.home()
                  setSystemRequest({
                    id:
                      id === '@pi-meme/git'
                        ? 'builtin:git'
                        : id === '@pi-meme/file-directory'
                          ? 'builtin:files'
                          : 'builtin:terminal',
                    revision: Date.now(),
                    target: pluginProps.target,
                  })
                }
              : undefined
          }
          renderSettings={(id) => <PluginSlot registry={registry} pluginId={id} slot="settings" props={pluginProps} />}
        />
      )}
      renderSkillsAndRules={(searchQuery) => (
        <div className="space-y-8">
          <SkillPage
            client={resources}
            cwd={cwd}
            commands={chat.commands}
            skillUsages={chat.chat.skillUsages}
            resourceSnapshot={chat.state?.resourceSnapshot}
            view="settings"
            embedded
            searchQuery={searchQuery}
            onChanged={chat.refreshSnapshot}
            onUse={(command) => {
              chat.setSelectedSkills([...chat.selectedSkills, command])
              chat.setDraft(appendSkillInvocation(chat.draft))
              chat.focusDraft()
              navigation.home()
            }}
            onCreate={() => invokeSystemSkill('skill-creator')}
          />
          <div className="border-t border-border/50 pt-6">
            <h3 className="mb-4 text-xs font-semibold text-muted-foreground">用户与系统指令</h3>
            <InstructionSettings
              mobile={mobileWeb}
              bridge={bridge}
              cwd={chat.connection.cwd}
              busy={chat.busy || chat.connection.status === 'connecting'}
              onDirty={setInstructionsDirty}
              onSaving={setInstructionsSaving}
            />
          </div>
        </div>
      )}
      renderMcp={(searchQuery) => (
        <McpSettings
          embedded
          searchQuery={searchQuery}
          key={`${hostId}:${mcpLocation?.sessionKey ?? chat.connection.sessionKey}:${mcpLocation?.name ?? ''}`}
          bridge={bridge}
          sessionKey={
            mcpLocation?.sessionKey ??
            (chat.connection.workspaceKind === 'standalone' ? undefined : chat.connection.sessionKey)
          }
          projectLabel={!mcpLocation && chat.connection.workspaceKind !== 'standalone' ? project : undefined}
          initial={mcpLocation}
          renderProvider={(providerId, onConnected) => (
            <BuiltinProviders bridge={bridge} disabled={false} providerId={providerId} onConnected={onConnected} />
          )}
        />
      )}
    />
  )

  const renderMobileShell = (options: {
    activeNav: MobilePrimaryNav
    subpageTitle?: string
    subpageContent?: ReactNode
  }) => (
    <MobileChatShell
      hasConversation={hasConversation}
      isStandalone={chat.connection.workspaceKind === 'standalone' || !chat.connection.cwd}
      projectName={project}
      title={title}
      connectionStatus={status}
      connected={ready && !remoteOffline}
      disconnectedBanner={
        remoteOffline
          ? '远程连接已断开，请恢复连接后继续'
          : !ready && chat.connection.status === 'disconnected'
            ? '连接已断开，请检查网络后重试'
            : undefined
      }
      onRetryConnection={chat.retrySwitch ? () => void chat.retrySwitch?.() : () => void chat.refreshSnapshot()}
      onForegroundResume={() => void chat.refreshSnapshot()}
      drawerModel={mobileDrawerModel}
      sessionsLoading={chat.sessionsLoading}
      activeServiceId={serviceUI?.serviceId ?? hostId ?? 'local'}
      activeSessionId={chat.sessions?.activeSessionId}
      activeSessionPath={chat.switchingToPath ?? chat.sessions?.activeSessionPath}
      activeProjectCwd={chat.connection.sourceProjectCwd ?? chat.connection.cwd}
      disconnectedServiceIds={mobileDisconnectedServices}
      profile={userProfile.profile}
      profileLoading={userProfile.showPlaceholder}
      appearanceMode={appearanceMode}
      onChangeAppearanceMode={(mode) => appearance.onOperation({ type: 'patch', patch: { mode } })}
      pinnedKeys={serviceUI?.pinnedKeys ?? chat.sessions?.pinnedPaths ?? []}
      multiServiceActions={Boolean(serviceUI?.onToggleServicePin)}
      onNewSession={() => {
        if (!chatOpen || settingsOpen) navigation.home()
        void newSession()
      }}
      onNewSessionInProject={(serviceId, targetCwd) => {
        if (!chatOpen || settingsOpen) navigation.home()
        if (serviceUI?.onNewServiceSessionInProject) void serviceUI.onNewServiceSessionInProject(serviceId, targetCwd)
        else void newSession(targetCwd)
      }}
      onSwitchSession={(serviceId, sessionPath) => {
        if (!chatOpen || settingsOpen) navigation.home()
        if (serviceUI?.onSwitchServiceSession) void serviceUI.onSwitchServiceSession(serviceId, sessionPath)
        else void switchSession(sessionPath)
      }}
      onSearch={serviceUI ? serviceUI.onSearch : () => setSessionSearchOpen(true)}
      onTogglePin={(serviceId, targetPath) => {
        if (serviceUI?.onToggleServicePin) void serviceUI.onToggleServicePin(serviceId, targetPath)
        else void chat.togglePin(targetPath)
      }}
      onRenameSession={async (serviceId, sessionPath, name) => {
        if (serviceUI?.onRenameServiceSession) {
          await serviceUI.onRenameServiceSession(serviceId, sessionPath, name)
        } else {
          await bridge.renameSession(sessionPath, name)
          await chat.refreshMenu()
        }
      }}
      onDeleteSession={async (serviceId, sessionPath) => {
        if (serviceUI?.onDeleteServiceSession) {
          await serviceUI.onDeleteServiceSession(serviceId, sessionPath)
        } else {
          if (!(await confirmDeleteSessions([sessionPath]))) return
          const result = await bridge.deleteSession(sessionPath)
          await handleMenuDeleted(result)
        }
      }}
      onRenameProject={async (serviceId, targetCwd, name) => {
        if (serviceUI?.onRenameServiceProject) {
          await serviceUI.onRenameServiceProject(serviceId, targetCwd, name)
        } else {
          await bridge.renameProject(targetCwd, name)
          await chat.refreshMenu()
        }
      }}
      loadUsageStats={bridge.getUsageStats}
      workSheetOpen={mobileWorkSheetOpen}
      onCloseWorkSheet={() => setMobileWorkSheetOpen(false)}
      workSheetBadge={mobileWorkBadge}
      onOpenWorkSheet={() => {
        const firstTab = mobileWorkSections[0]?.id ?? 'context'
        if (!mobileWorkSections.some((item) => item.id === mobileWorkSheetTab)) {
          setMobileWorkSheetTab(firstTab)
        }
        setMobileWorkSheetOpen(true)
      }}
      activeNav={options.activeNav}
      schedulesUnread={schedulesUnread}
      onNavigatePrimary={navigateMobilePrimary}
      subpageTitle={options.subpageTitle}
      subpageContent={options.subpageContent}
      settingsOpen={settingsOpen}
      settingsSection={mobileSettingsSection}
      settingsSaving={instructionsSaving || memorySaving || storageMaintaining}
      showBrowserSettings={showBrowserSettings}
      onOpenSettings={openSettings}
      onCloseSettings={navigation.closeSettings}
      serviceSwitchSlot={
        serviceUI && serviceUI.services.length > 1 ? (
          <LocationSelector
            services={serviceUI.services}
            serviceId={serviceUI.serviceId}
            disabledReason={chat.workspaceDisabledReason}
            onSelect={serviceUI.onLocation}
            onError={chat.setError}
          />
        ) : undefined
      }
      settingsContent={
        <section
          id="settings-content"
          aria-label="设置内容"
          tabIndex={-1}
          className="mobile-settings-page min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain px-4 pt-3 pb-[max(2rem,env(safe-area-inset-bottom))] outline-none"
        >
          <div className="min-w-0 space-y-6 text-sm">{renderSettingsContent(mobileSettingsSection)}</div>
        </section>
      }
    >
      <div
        className="contents"
        onFocusCapture={() => {
          clearSideChatFocus()
          registry.setComposerController(pluginComposer.adapter)
        }}
      >
        {conversation}
      </div>
    </MobileChatShell>
  )

  const mobileShellBody =
    !settingsOpen && route.kind === 'schedules'
      ? renderMobileShell({
          activeNav: 'schedules',
          subpageTitle: '定时任务',
          subpageContent: (
            <SchedulesPage
              host={host}
              state={scheduleState}
              selectedId={route.taskId}
              onSelect={(taskId) => navigation.replace({ kind: 'schedules', taskId })}
              locationLabel={
                currentService ? serviceLabel(currentService) : hostLocal ? '此计算机' : (hostAddress ?? '当前设备')
              }
              location={
                <ScheduleLocationSelector
                  services={serviceUI?.services ?? []}
                  serviceId={serviceUI?.serviceId}
                  label={
                    currentService ? serviceLabel(currentService) : hostLocal ? '此计算机' : (hostAddress ?? '当前设备')
                  }
                  onSelect={(id) => serviceUI?.onSchedules(id)}
                />
              }
              defaults={{
                model: chat.state?.model ?? chat.models[0] ?? { provider: '', id: '' },
                thinkingLevel: resolveModelThinkingLevel(chat.state?.model, chat.state?.thinkingLevel ?? 'medium'),
                accessMode: settings.snapshot?.settings.defaultAccessMode ?? 'workspace-write',
                agentPlugins: [...agentPlugins],
                mode: 'default',
              }}
              plugins={pluginDescriptors
                .filter((plugin) => plugin.enabled && plugin.capabilities?.agent)
                .map((plugin) => ({ id: plugin.id, name: plugin.display?.name ?? plugin.id }))}
              renderAccessSelector={(configuration, onChange) => (
                <AgentAccessSelector
                  mobile
                  mode={configuration.accessMode}
                  taskMode={configuration.mode}
                  busy={false}
                  supported={Boolean(chat.connection.restrictedAccessSupported)}
                  onChange={(accessMode) => onChange({ ...configuration, accessMode })}
                />
              )}
              renderModelPicker={(configuration, onChange) => (
                <ModelPickerPopover
                  mobile
                  models={chat.models}
                  currentModel={
                    chat.models.find(
                      (model) => model.provider === configuration.model.provider && model.id === configuration.model.id,
                    ) ?? configuration.model
                  }
                  defaultModel={chat.defaultModel}
                  thinkingLevel={configuration.thinkingLevel}
                  defaultThinkingLevel={chat.defaultThinkingLevel}
                  onOpen={chat.refreshModelDefaults}
                  onResetDefaults={() => {
                    const targetModel =
                      (chat.defaultModel &&
                        chat.models.find(
                          (model) =>
                            model.provider === chat.defaultModel!.provider && model.id === chat.defaultModel!.id,
                        )) ||
                      configuration.model
                    onChange({
                      ...configuration,
                      model: targetModel,
                      thinkingLevel: resolveModelThinkingLevel(targetModel, chat.defaultThinkingLevel ?? 'medium'),
                    })
                  }}
                  disabled={false}
                  onSelectModel={(model) =>
                    onChange({
                      ...configuration,
                      model,
                      thinkingLevel: resolveModelThinkingLevel(model, configuration.thinkingLevel),
                    })
                  }
                  onSelectThinkingLevel={(thinkingLevel) =>
                    onChange({
                      ...configuration,
                      thinkingLevel: resolveModelThinkingLevel(configuration.model, thinkingLevel),
                    })
                  }
                />
              )}
              onOpenSession={async (ref) => {
                const session = await host.sessions.get(ref)
                if (!session.sessionFile) throw new Error('聊天尚未保存，请等待本次运行开始后重试')
                if (await switchSession(session.sessionFile)) navigation.home()
              }}
            />
          ),
        })
      : !settingsOpen && route.kind === 'customization'
        ? renderMobileShell({
            activeNav: 'customization',
            subpageTitle: '插件',
            subpageContent: renderCustomizationHub(),
          })
        : renderMobileShell({ activeNav: 'chat' })

  const mobileContent = mobileWeb ? (
    <PluginRenderers registry={registry} props={pluginProps}>
      <main
        data-active-service={serviceUI?.serviceId ?? 'local'}
        className="theme-app flex h-dvh w-dvw flex-col overflow-hidden bg-background text-foreground select-none"
      >
        {mobileShellBody}

        {scheduleState.notice && (
          <div
            role="status"
            className="fixed inset-x-4 bottom-20 z-50 flex items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-sm shadow-xl"
          >
            <button
              type="button"
              className="min-w-0 flex-1 truncate text-left"
              onClick={() => {
                navigation.open({ kind: 'schedules', taskId: scheduleState.notice!.taskId })
                scheduleState.dismissNotice()
              }}
            >
              {scheduleState.notice.text}
            </button>
            <button
              type="button"
              aria-label="关闭任务提醒"
              className="shrink-0 text-xs text-muted-foreground active:text-foreground"
              onClick={scheduleState.dismissNotice}
            >
              关闭
            </button>
          </div>
        )}

        <MobileWorkSheet
          open={mobileWorkSheetOpen}
          onOpenChange={setMobileWorkSheetOpen}
          onCloseAutoFocus={(event) => {
            if (!mobileSwarmDraftFocus.current) return
            mobileSwarmDraftFocus.current = false
            event.preventDefault()
            chat.focusDraft()
          }}
          activeTab={mobileWorkSheetTab}
          onTabChange={setMobileWorkSheetTab}
          sections={mobileWorkSections}
        />

        <PluginConsentDialog consent={pluginConsent} />

        <Dialog
          open={navigation.confirmation}
          onOpenChange={(open) => {
            if (!open) navigation.cancelLeave()
          }}
        >
          <DialogContent className="w-[min(calc(100vw-32px),360px)] rounded-2xl p-5">
            <DialogTitle>放弃未保存的更改？</DialogTitle>
            <DialogDescription>离开后，当前未保存的修改将被丢弃。</DialogDescription>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={navigation.cancelLeave}>
                继续编辑
              </Button>
              <Button onClick={navigation.discardAndLeave}>放弃修改并离开</Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* 扩展交互请求弹窗（如权限审批/确认框） */}
        {interaction && interaction.method !== 'questions' && (
          <ExtensionDialog
            key={interaction.id}
            {...{
              request: interaction,
              sourceName: interactionSourceName,
              onRespond: chat.answerExtensionDialog,
            }}
          />
        )}

        {!serviceUI && (
          <SessionSearchDialog
            searchHistory={mobileSearchHistory}
            open={sessionSearchOpen}
            onOpenChange={setSessionSearchOpen}
            entries={mobileDrawerModel.sessions}
            onSelect={(entry) => {
              setSessionSearchOpen(false)
              void switchSession(entry.session.path)
            }}
          />
        )}
        <UndoMessageDialog
          open={Boolean(undoTarget)}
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
      </main>
    </PluginRenderers>
  ) : null

  const desktopSubpageHeader =
    route.kind === 'schedules' ? (
      <span className="text-sm font-medium text-foreground">定时任务</span>
    ) : customizationOpen ? (
      <span className="text-sm font-medium text-foreground">插件</span>
    ) : pluginRoute ? (
      <span className="truncate text-sm font-medium text-foreground">
        {currentPluginNavigation?.title ?? '插件页面'}
      </span>
    ) : undefined

  const desktopSubpage =
    route.kind === 'schedules' ? (
      <SchedulesPage
        host={host}
        state={scheduleState}
        selectedId={route.taskId}
        onSelect={(taskId) => navigation.replace({ kind: 'schedules', taskId })}
        locationLabel={
          currentService ? serviceLabel(currentService) : hostLocal ? '此计算机' : (hostAddress ?? '当前设备')
        }
        location={
          <ScheduleLocationSelector
            services={serviceUI?.services ?? []}
            serviceId={serviceUI?.serviceId}
            label={currentService ? serviceLabel(currentService) : hostLocal ? '此计算机' : '当前设备'}
            onSelect={(id) => serviceUI?.onSchedules(id)}
          />
        }
        defaults={{
          model: chat.state?.model ?? chat.models[0] ?? { provider: '', id: '' },
          thinkingLevel: resolveModelThinkingLevel(chat.state?.model, chat.state?.thinkingLevel ?? 'medium'),
          accessMode: settings.snapshot?.settings.defaultAccessMode ?? 'workspace-write',
          agentPlugins: [...agentPlugins],
          mode: 'default',
        }}
        plugins={pluginDescriptors
          .filter((plugin) => plugin.enabled && plugin.capabilities?.agent)
          .map((plugin) => ({ id: plugin.id, name: plugin.display?.name ?? plugin.id }))}
        renderAccessSelector={(configuration, onChange) => (
          <AgentAccessSelector
            mode={configuration.accessMode}
            taskMode={configuration.mode}
            busy={false}
            supported={Boolean(chat.connection.restrictedAccessSupported)}
            onChange={(accessMode) => onChange({ ...configuration, accessMode })}
          />
        )}
        renderModelPicker={(configuration, onChange) => (
          <ModelPickerPopover
            models={chat.models}
            currentModel={
              chat.models.find(
                (model) => model.provider === configuration.model.provider && model.id === configuration.model.id,
              ) ?? configuration.model
            }
            defaultModel={chat.defaultModel}
            thinkingLevel={configuration.thinkingLevel}
            defaultThinkingLevel={chat.defaultThinkingLevel}
            onOpen={chat.refreshModelDefaults}
            onResetDefaults={() => {
              const targetModel =
                (chat.defaultModel &&
                  chat.models.find(
                    (model) => model.provider === chat.defaultModel!.provider && model.id === chat.defaultModel!.id,
                  )) ||
                configuration.model
              onChange({
                ...configuration,
                model: targetModel,
                thinkingLevel: resolveModelThinkingLevel(targetModel, chat.defaultThinkingLevel ?? 'medium'),
              })
            }}
            disabled={false}
            onSelectModel={(model) =>
              onChange({
                ...configuration,
                model,
                thinkingLevel: resolveModelThinkingLevel(model, configuration.thinkingLevel),
              })
            }
            onSelectThinkingLevel={(thinkingLevel) =>
              onChange({
                ...configuration,
                thinkingLevel: resolveModelThinkingLevel(configuration.model, thinkingLevel),
              })
            }
          />
        )}
        onOpenSession={async (ref) => {
          const session = await host.sessions.get(ref)
          if (!session.sessionFile) throw new Error('聊天尚未保存，请等待本次运行开始后重试')
          if (await switchSession(session.sessionFile)) navigation.home()
        }}
      />
    ) : customizationOpen ? (
      renderCustomizationHub()
    ) : pluginRoute && currentPluginPage && currentPluginNavigation && currentPluginHost ? (
      <PluginWorkspacePage
        route={pluginRoute}
        page={currentPluginPage}
        navigation={currentPluginNavigation}
        pages={pluginPages}
        host={currentPluginHost}
        onOpen={navigation.open}
        onParams={(params) => {
          const next = { ...pluginRoute, params }
          rememberPluginRoute(next)
          navigation.replace(next)
        }}
        onDirty={(dirty) => {
          if (dirty)
            setDirtyPage({
              pluginId: currentPluginPage.pluginId,
              generation: currentPluginPage.generation,
              routeInstance: pluginPageInstance,
            })
          else {
            setDirtyPage((value) => (value?.routeInstance === pluginPageInstance ? null : value))
            if (currentPluginPageInstance.current === pluginPageInstance) setPluginPageError('')
          }
          void registry
            .setPageDirty(currentPluginPage.pluginId, currentPluginPage.generation, pluginPageInstance, dirty)
            .catch((cause) => {
              if (currentPluginPageInstance.current === pluginPageInstance) setPluginPageError(String(cause))
            })
        }}
        onManage={() => navigation.open({ kind: 'customization', section: 'plugins' })}
        unavailableReason={pluginPageError || registry.getEditingError(currentPluginPage.pluginId)}
      />
    ) : undefined

  const content = mobileContent ?? (
    <PluginRenderers registry={registry} props={pluginProps}>
      <main
        ref={navigationMotion}
        onFocusCapture={(event) => {
          if (!navigation.confirmation && event.target instanceof HTMLElement)
            confirmationReturnFocus.current = event.target
        }}
        data-active-service={serviceUI?.serviceId ?? 'local'}
        className="theme-app flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground select-none"
      >
        <div className="flex flex-1 min-h-0 flex-col" inert={settingsOpen}>
          {sideChats.sessions.map((entry) => {
            const sessionKey = entry.sessionKey!
            const scopedBridge = sideChats.getBridge(sessionKey)
            if (!scopedBridge) return null
            const isCurrentSideChat = entry.scopeKey === currentSideChat?.scopeKey
            return (
              <SideChatSession
                key={sessionKey}
                bridge={scopedBridge}
                host={host}
                hostId={hostId ?? hostAddress ?? 'local'}
                target={active && chatOpen && sideChatVisible && isCurrentSideChat ? sideChatTarget : null}
                resources={resources}
                registry={registry}
                consent={pluginConsent}
                plugins={pluginDescriptors}
                hooks={beforeSendHooks}
                authorizationRevision={authorizationRevision}
                initialDraft={entry.draft}
                initialReferences={entry.references}
                appendDraft={entry.appendDraft}
                onOpenFileReference={(ref) => void openFileReference(ref)}
                showComposerHint={settings.snapshot?.settings.showComposerHint !== false}
                showContextUsage={settings.snapshot?.settings.showContextUsage !== false}
                snowfall={snowfallEnabled}
                closing={entry.closing}
                closeError={entry.closeError}
                onOpenMcpSettings={openMcpSettings}
                onRetryClose={() => void sideChats.close(entry.scopeKey)}
                onLeaveComposer={() => {}}
                onFocusState={(focused) => handleSideChatFocusState(sessionKey, focused)}
              />
            )
          })}
          <WorkspacePanels
            sessionTitle={title}
            chatAnnotationCount={chat.attachments.filter((item) => Boolean(item.browserAnnotation)).length}
            chatFileReferenceCount={chat.fileReferences.length}
            dataFacts={dataFacts}
            onDataRetry={retryPanelData}
            onToolsVisibilityChange={setToolsVisible}
            onSystemSnapshot={receiveSystemPanelSnapshot}
            onOpenWebPage={
              browserPlatform && browser.ready
                ? (url: string, profileId?: string) => void browser.create(url, profileId)
                : undefined
            }
            browserPlatform={browserPlatform}
            browserTabs={browser.tabs}
            browserAgentStates={browser.agentStates}
            onCleanupAgentTabs={cleanupAgentBrowserTabs}
            onBrowserSettings={(section = 'general') => openSettings('browser', section)}
            browserPanelIds={browser.tabs.map((tab) => `builtin:browser:${tab.id}`)}
            onClosePanel={(id) => {
              if (id.startsWith('builtin:file:')) {
                const closing = fileTabsRef.current.find((tab) => tab.id === id)
                if (closing) evictLinkedPreviewCache(linkedPreviewCacheKey(closing.session, closing.path))
                setFileTabs((tabs) => tabs.filter((tab) => tab.id !== id))
              }
              if (id === sideChatTabId) return sideChats.close(currentSideChat?.scopeKey ?? currentWorkspaceSession)
              if (id.startsWith('builtin:browser:')) {
                void browser.close(id.slice(16))
                return
              }
              if (id === 'builtin:files') {
                const ref: WorkspaceRef | undefined = pluginProps.target.session ?? pluginProps.target.project
                if (!ref || !fileStore.hasDirty(ref)) return true
                const dirtyTabs = fileStore.getDirtyTabs(ref)
                if (dirtyTabs.length === 0) return true
                if (closeFilesGuardRef.current) return false
                return new Promise<boolean>((resolve) => {
                  setCloseFilesGuard({ ref, dirtyTabs, saving: false, error: '', resolve })
                })
              }
            }}
            sideChatActive={Boolean(currentSideChat?.open)}
            sideChat={
              currentSideChatBridge ? (
                <></>
              ) : (
                <SideChatPanel
                  closing={Boolean(currentSideChat?.closing)}
                  closeError={currentSideChat?.closeError ?? ''}
                  onRetryClose={() => void sideChats.close(currentSideChat?.scopeKey ?? currentWorkspaceSession)}
                  notice={
                    currentSideChat?.creationError ? (
                      <div role="alert" className="flex items-center gap-2 px-3 py-2 text-xs text-destructive">
                        <span className="min-w-0 flex-1">{currentSideChat.creationError}</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => sideChats.open(currentSideChat.scopeKey, runtimeSessionKey)}
                        >
                          重试
                        </Button>
                      </div>
                    ) : undefined
                  }
                  composer={
                    <textarea
                      aria-label="侧边聊天草稿"
                      autoFocus
                      placeholder="输入消息…"
                      value={currentSideChat?.draft ?? ''}
                      disabled={Boolean(currentSideChat?.closing) || Boolean(currentSideChat?.closeError)}
                      onChange={(event) => sideChats.setDraft(event.target.value, currentSideChat?.scopeKey)}
                      className="composer-surface min-h-20 w-full resize-none rounded-xl border border-border/75 p-3 text-sm outline-none shadow-xs"
                    />
                  }
                />
              )
            }
            onOpenSideChat={() =>
              sideChats.open(currentSideChat?.scopeKey ?? currentWorkspaceSession, runtimeSessionKey)
            }
            onSideChatContainer={setSideChatTarget}
            onSideChatVisibilityChange={setSideChatVisible}
            closingPanelIds={currentSideChat?.closing ? [sideChatTabId] : undefined}
            focusComposerRequest={composerFocusRequest}
            onFocusComposer={
              !sideChatFocused && !chat.inputDisabled ? () => chat.composerStore.editor?.focus() : undefined
            }
            shortcutEnabled={chatVisible && chatShortcutsAvailable}
            panels={panels}
            swarmStatus={
              swarmStatus.active
                ? {
                    active: true,
                    runningCount: swarmStatus.runningCount,
                    allTasksDone: swarmStatus.allTasksDone,
                  }
                : undefined
            }
            activity={{
              count: activities.count,
              known:
                activities.state.known &&
                activities.state.connected &&
                !activities.state.loading &&
                !activities.state.error,
            }}
            errors={registry.errors()}
            props={{ ...pluginProps, visible: active }}
            session={currentWorkspaceSession}
            terminalCwd={appSession?.cwd ?? cwd}
            sidebar={sidebar}
            sidebarLayout={sidebarLayout}
            visible={active && !settingsOpen}
            activeView={chatOpen ? 'chat' : 'subpage'}
            subpage={desktopSubpage}
            subpageHeader={desktopSubpageHeader}
            nativeWindow={nativeWindow}
            back={{ label: '返回上一页', onClick: navigation.back, disabled: !navigation.canBack }}
            forward={{ label: '前进到下一页', onClick: navigation.forward, disabled: !navigation.canForward }}
            onSearch={serviceUI?.onSearch ?? (() => setSessionSearchOpen(true))}
            requestPanel={systemRequest ?? panelRequest}
            onPanelRequestHandled={(revision) => {
              if (systemRequest) setSystemRequest(undefined)
              else registry.consumePanelRequest(revision)
            }}
            requestRight={planRequest && planRequest.sessionKey === runtimeSessionKey ? 'builtin:plan' : undefined}
            requestRightToken={planRequest ? `${planRequest.id}:${planRequest.revision}` : undefined}
            onRightRequestHandled={() => setPlanRequest(undefined)}
            workspaceView={workspaceView}
            exitFullWidthRequest={exitFullWidthRequest}
            expandRightRequest={expandRightRequest}
            closePanelRequest={closePanelRequests[0] ?? null}
            onClosePanelRequestHandled={(revision) => {
              setClosePanelRequests((prev) => prev.filter((item) => item.revision !== revision))
            }}
            onChatVisibilityChange={setChatPaneVisible}
            onNewSession={() => void newSession()}
            onPlugins={() => navigation.open({ kind: 'customization' })}
            header={(sidebarState, workspaceTabs) => (
              <SidebarMenus
                bridge={guardedMenuBridge}
                pinnedPaths={chat.sessions?.pinnedPaths ?? []}
                onNewSession={(cwd) => void newSession(cwd)}
                onTogglePin={(path) => void chat.togglePin(path)}
                onChanged={chat.refreshMenu}
                onDeleted={handleMenuDeleted}
                canOpenProject={localPlatform}
                disabledReason={remoteOffline ? '远程未连接，请先恢复连接' : undefined}
              >
                <AppHeader
                  workspaceTabs={workspaceTabs}
                  nativeWindow={nativeWindow}
                  back={{ label: '返回上一页', onClick: navigation.back, disabled: !navigation.canBack }}
                  forward={{ label: '前进到下一页', onClick: navigation.forward, disabled: !navigation.canForward }}
                  onSearch={serviceUI?.onSearch ?? (() => setSessionSearchOpen(true))}
                  canOpenProject={localPlatform}
                  loadProjectApps={bridge.getProjectApps}
                  sidebar={sidebarState}
                  busy={Boolean(chat.workspaceDisabledReason)}
                  cwd={chat.connection.cwd}
                  directoryDisabledReason={chat.workspaceDisabledReason}
                  onDirectory={(trigger) => {
                    workspacePickerReturnFocus.current = trigger ?? null
                    setWorkspacePickerOpen(true)
                  }}
                  project={project}
                  title={title}
                  sessionName={sessionName}
                  session={activeSummary}
                  canRenameSession={ready && !chat.workspaceDisabledReason}
                  onOpenProject={(app) => void bridge.openProject(app).catch((cause) => chat.setError(String(cause)))}
                  preferredApp={preferredApp}
                  onPreferredApp={(app) => {
                    setPreferredApp(app)
                    void bridge.setPreferredProjectApp(app).catch((cause) => chat.setError(String(cause)))
                  }}
                  forkedFrom={forkedFrom}
                  onOpenForkSource={(path) => void chat.openForkSource(path)}
                />
              </SidebarMenus>
            )}
          >
            <div
              className="contents"
              onFocusCapture={() => {
                clearSideChatFocus()
                registry.setComposerController(pluginComposer.adapter)
              }}
            >
              {conversation}
            </div>
          </WorkspacePanels>
        </div>

        {scheduleState.notice && (
          <div
            role="status"
            className="fixed bottom-5 right-5 z-50 flex max-w-sm items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-sm shadow-xl"
          >
            <button
              type="button"
              className="min-w-0 truncate text-left"
              onClick={() => {
                navigation.open({ kind: 'schedules', taskId: scheduleState.notice!.taskId })
                scheduleState.dismissNotice()
              }}
            >
              {scheduleState.notice.text}
            </button>
            <button
              type="button"
              aria-label="关闭任务提醒"
              className="text-muted-foreground hover:text-foreground"
              onClick={scheduleState.dismissNotice}
            >
              关闭
            </button>
          </div>
        )}

        <SettingsDialog
          open={settingsOpen}
          sectionId={navigation.settings.section}
          saving={instructionsSaving || memorySaving || storageMaintaining}
          onDismiss={navigation.closeSettings}
          onReturnFocus={returnFromSettings}
          onNavigate={openSettings}
          renderContent={renderSettingsContent}
        />

        <ShortcutHelpDialog
          open={shortcutHelpOpen}
          onOpenChange={setShortcutHelpOpen}
          onEdit={() => openSettings('shortcuts')}
        />
        <PluginConsentDialog consent={pluginConsent} />
        <Dialog
          open={navigation.confirmation}
          onOpenChange={(open) => {
            if (!open) navigation.cancelLeave()
          }}
        >
          <DialogContent
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              const opener = confirmationReturnFocus.current
              if (
                opener?.isConnected &&
                opener.getClientRects().length &&
                !opener.closest('[role="dialog"][data-state="closed"], [inert]')
              ) {
                opener.focus({ preventScroll: true })
              } else if (settingsOpen) {
                document.getElementById('settings-content')?.focus({ preventScroll: true })
              }
            }}
          >
            <DialogTitle>放弃未保存的更改？</DialogTitle>
            <DialogDescription>离开后，当前未保存的修改将被丢弃。</DialogDescription>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={navigation.cancelLeave}>
                继续编辑
              </Button>
              <Button onClick={navigation.discardAndLeave}>放弃修改并离开</Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* 扩展交互请求弹窗 */}
        {interaction && interaction.method !== 'questions' && (
          <ExtensionDialog
            key={interaction.id}
            {...{
              request: interaction,
              sourceName: interactionSourceName,
              onRespond: chat.answerExtensionDialog,
            }}
          />
        )}

        {creatingProject && (
          <ProjectDialog
            pickDirectory={bridge.pickProjectDirectory}
            onDismiss={() => setCreatingProject(false)}
            onCreate={async (input) => {
              const registered = await host.projects.register(input, { idempotencyKey: window.crypto.randomUUID() })
              void chat.refreshMenu().catch(() => {})
              void chat.selectWorkspace({ kind: 'project', cwd: registered.cwd }).catch((cause) => {
                chat.setError(`项目已创建，切换失败：${String(cause)}`)
              })
            }}
          />
        )}
        <UndoMessageDialog
          open={Boolean(undoTarget)}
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
      </main>
    </PluginRenderers>
  )
  const dismissCloseFilesGuard = (allow: boolean) => {
    const current = closeFilesGuardRef.current
    if (!current || current.saving) return
    setCloseFilesGuard(null)
    current.resolve(allow)
  }
  const discardAndCloseFiles = () => {
    const current = closeFilesGuardRef.current
    if (!current || current.saving) return
    fileStore.discardDirty(current.ref)
    setCloseFilesGuard(null)
    current.resolve(true)
  }
  const saveAllAndCloseFiles = async () => {
    const current = closeFilesGuardRef.current
    if (!current || current.saving) return
    setCloseFilesGuard((prev) => (prev ? { ...prev, saving: true, error: '' } : null))
    try {
      const ok = await fileStore.saveAllDirty(current.ref)
      if (ok) {
        setCloseFilesGuard(null)
        current.resolve(true)
      } else {
        const remaining = fileStore.getDirtyTabs(current.ref)
        setCloseFilesGuard((prev) =>
          prev
            ? {
                ...prev,
                dirtyTabs: remaining.length ? remaining : prev.dirtyTabs,
                saving: false,
                error: '部分文件保存失败，请检查文件状态后重试，或选择丢弃修改。',
              }
            : null,
        )
      }
    } catch (cause) {
      setCloseFilesGuard((prev) =>
        prev
          ? {
              ...prev,
              saving: false,
              error: `保存失败：${cause instanceof Error ? cause.message : String(cause)}`,
            }
          : null,
      )
    }
  }
  return (
    <VisualizationRendererContext.Provider value={visualize.render}>
      <MarkdownLinkContext value={markdownLinks}>
        {content}
        <Dialog
          open={Boolean(closeFilesGuard)}
          onOpenChange={(open) => {
            if (!open) dismissCloseFilesGuard(false)
          }}
        >
          <DialogContent>
            <DialogTitle>关闭文件面板前保存修改？</DialogTitle>
            <DialogDescription>
              {closeFilesGuard
                ? `当前会话有 ${closeFilesGuard.dirtyTabs.length} 个文件存在未保存修改：${closeFilesGuard.dirtyTabs
                    .slice(0, 3)
                    .map((tab) => tab.path)
                    .join(
                      '、',
                    )}${closeFilesGuard.dirtyTabs.length > 3 ? ` 等 ${closeFilesGuard.dirtyTabs.length} 个文件` : ''}。`
                : ''}
            </DialogDescription>
            {closeFilesGuard?.error ? (
              <p role="alert" className="text-xs text-destructive">
                {closeFilesGuard.error}
              </p>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="outline"
                disabled={Boolean(closeFilesGuard?.saving)}
                onClick={() => dismissCloseFilesGuard(false)}
              >
                取消
              </Button>
              <Button variant="destructive" disabled={Boolean(closeFilesGuard?.saving)} onClick={discardAndCloseFiles}>
                丢弃并关闭
              </Button>
              <Button disabled={Boolean(closeFilesGuard?.saving)} onClick={() => void saveAllAndCloseFiles()}>
                {closeFilesGuard?.saving ? '正在保存…' : '全部保存并关闭'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </MarkdownLinkContext>
    </VisualizationRendererContext.Provider>
  )
}
