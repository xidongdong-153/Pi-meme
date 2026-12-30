import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import {
  Bot,
  Check,
  ChevronDown,
  Code2,
  Copy,
  Download,
  Grid2X2,
  History,
  Layers,
  LoaderCircle,
  MessageCircle,
  MessageSquarePlus,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  Sparkles,
  Star,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { Button } from '@pi-meme/ui/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@pi-meme/ui/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pi-meme/ui/components/ui/dropdown-menu'
import { useReorderableTabs } from '@pi-meme/ui/lib/use-reorderable-tabs'
import { BrowserFavicon, BrowserOmnibox } from '@pi-meme/browser/ui/browser-omnibox'
import { formatBrowserSite, isLocalBrowserUrl } from '@pi-meme/browser/shared/navigation'
import {
  defaultBrowserProfileId,
  type BrowserPlatform,
  type BrowserSnapshot,
  type BrowserTab,
  type BrowserTabAgentState,
} from '@pi-meme/contracts/browser'
import type { UiContributionProps, UiPanel, UiTarget } from './panel-types'
import { PageHeader, PageHeaderNavigation, PageHeaderSidebar } from './page-header'
import type { SidebarLayout } from './use-sidebar-layout'
import {
  SidebarToggle,
  useSidebarContainer,
  useWorkspaceSidebar,
  WorkspaceSidebar,
  type WorkspaceSidebarState,
} from './workspace-sidebar'
import { useShortcutHandlers } from '../shortcuts/shortcut-provider'
import {
  chatTabId,
  closePanel,
  defaultPanelLayout,
  openPanel,
  panelStorageKey,
  readPanelLayout,
  reorderPanelTabs,
  sanitizePanelLayout,
  sideChatTabId,
  toolsTabId,
  type PanelLayoutState,
} from './panel-layout'

import { RetainedToolPanels, type PanelOpenRequest } from './retained-tool-panels'
import { resolvePanelAvailability, type PanelDataFacts } from './panel-availability'
import { usePaneMotion } from './pane-motion'
import { ResizeHandle } from './resize-handle'
import type { WorkspaceView } from './use-workspace-view'

const emptyBrowserPanels: string[] = []
const emptyBrowserTabs: BrowserTab[] = []
const emptyBrowserAgentStates: Record<string, BrowserTabAgentState> = {}
const tabIconClassName =
  'flex size-3.5 shrink-0 items-center justify-center [&_img]:size-3.5 [&_img]:object-contain [&_svg]:size-3.5'

export function WorkspacePanels({
  panels,
  onOpenWebPage,
  browserPlatform,
  browserTabs = emptyBrowserTabs,
  browserAgentStates = emptyBrowserAgentStates,
  onCleanupAgentTabs,
  onBrowserSettings,
  onClosePanel,
  browserPanelIds = emptyBrowserPanels,
  chatAnnotationCount = 0,
  chatFileReferenceCount = 0,
  swarmStatus,
  focusComposerRequest,
  activity,
  dataFacts = {},
  onDataRetry,
  onToolsVisibilityChange,
  onSystemSnapshot,
  props,
  session,
  sessionTitle = '聊天',
  terminalCwd,
  onFocusComposer,
  requestPanel,
  onPanelRequestHandled,
  errors = {},
  requestRight,
  requestRightToken,
  onRightRequestHandled,
  sidebar,
  sidebarLayout,
  visible = true,
  activeView = 'chat',
  subpage,
  subpageHeader,
  nativeWindow = false,
  back,
  forward,
  onSearch,
  workspaceView,
  header,
  onPlugins,
  onNewSession,
  shortcutEnabled = true,
  sideChat,
  sideChatActive,
  closingPanelIds,
  onOpenSideChat,
  onSideChatContainer,
  onSideChatVisibilityChange,
  onChatVisibilityChange,
  exitFullWidthRequest,
  expandRightRequest,
  closePanelRequest,
  onClosePanelRequestHandled,
  children,
}: {
  onOpenWebPage?: (url: string, profileId?: string) => void
  browserPlatform?: BrowserPlatform
  browserTabs?: BrowserTab[]
  browserAgentStates?: Record<string, BrowserTabAgentState>
  onCleanupAgentTabs?: () => void
  onBrowserSettings?: (section?: 'general' | 'history' | 'downloads' | 'bookmarks' | 'clear') => void
  onClosePanel?: (id: string) => void | boolean | Promise<void | boolean>
  browserPanelIds?: string[]
  chatAnnotationCount?: number
  chatFileReferenceCount?: number
  swarmStatus?: { active: boolean; runningCount: number; allTasksDone: boolean }
  focusComposerRequest?: number
  panels: UiPanel[]
  activity?: { count: number; known: boolean }
  dataFacts?: PanelDataFacts
  onDataRetry?: () => void
  onToolsVisibilityChange?: (visible: boolean) => void
  onSystemSnapshot?: (snapshot: { sessionId: string; layout: PanelLayoutState } | null) => void
  props: UiContributionProps
  session: string
  sessionTitle?: string
  terminalCwd?: string
  onFocusComposer?: () => void
  errors?: Record<string, string>
  requestPanel?: {
    id: string
    revision: number
    target: UiTarget
    intent?: UiContributionProps['panelOpenIntent']
  } | null
  onPanelRequestHandled?: (revision: number) => void
  requestRight?: string
  requestRightToken?: string
  onRightRequestHandled?: () => void
  sidebar: ReactNode
  sidebarLayout: SidebarLayout
  visible?: boolean
  activeView?: 'chat' | 'subpage'
  subpage?: ReactNode
  subpageHeader?: ReactNode
  nativeWindow?: boolean
  back?: { label: string; onClick: () => void; disabled?: boolean }
  forward?: { label: string; onClick: () => void; disabled?: boolean }
  onSearch?: () => void
  workspaceView: WorkspaceView
  header: (sidebar: WorkspaceSidebarState, workspaceTabs?: (menu?: ReactNode) => ReactNode) => ReactNode
  onNewSession?: () => void
  onPlugins?: () => void
  shortcutEnabled?: boolean
  sideChat?: ReactNode
  sideChatActive?: boolean
  closingPanelIds?: string[]
  onOpenSideChat?: () => void | boolean | Promise<void | boolean>
  onSideChatContainer?: (element: HTMLDivElement | null) => void
  onSideChatVisibilityChange?: (visible: boolean) => void
  onChatVisibilityChange?: (visible: boolean) => void
  exitFullWidthRequest?: number
  expandRightRequest?: { width: number; revision: number } | null
  closePanelRequest?: { id: string; revision: number } | null
  onClosePanelRequestHandled?: (revision: number) => void
  children: ReactNode
}) {
  const { open: sidebarOpen, width: sidebarWidth, change: onSidebar } = sidebarLayout
  const storageKey = panelStorageKey(props.target.hostId, session)
  const storageKeyRef = useRef(storageKey)
  storageKeyRef.current = storageKey
  const sessionStatesRef = useRef(new Map<string, { layout: PanelLayoutState; toolActive: boolean }>())
  const closingTargetHoldersRef = useRef(new Set<{ current: string }>())
  const readLayoutFor = (key: string): PanelLayoutState | undefined => {
    try {
      const raw = window.localStorage.getItem(key)
      if (raw === null) return undefined
      // 损坏或旧版本存档按“无存档”处理，避免用默认布局覆盖原记录。
      if ((JSON.parse(raw) as { version?: unknown }).version !== 2) return undefined
      return readPanelLayout(raw)
    } catch {
      return undefined
    }
  }
  const reconcileSideChatState = (
    base: { layout: PanelLayoutState; toolActive: boolean },
    isSideChatActive: boolean,
    isUnified: boolean,
  ) => {
    const hasTab = base.layout.tabs.includes(sideChatTabId)
    if (isSideChatActive) {
      if (hasTab) return base
      return {
        layout: { ...openPanel(base.layout, sideChatTabId), open: isUnified ? base.layout.open : true },
        toolActive: isUnified ? true : base.toolActive,
      }
    }
    if (!hasTab) return base
    const nextLayout = closePanel(base.layout, sideChatTabId)
    return {
      layout: { ...nextLayout, open: isUnified ? base.layout.open : nextLayout.tabs.length > 0 },
      toolActive: nextLayout.tabs.length === 0 ? false : base.toolActive,
    }
  }
  const { unified, change: setUnified } = workspaceView
  const [state, updateState] = useState(() => {
    const saved = readLayoutFor(storageKey)
    const base = { layout: saved ?? defaultPanelLayout(), toolActive: saved?.toolActive ?? false }
    const resolved = reconcileSideChatState(base, Boolean(sideChatActive), unified)
    sessionStatesRef.current.set(storageKey, resolved)
    return {
      storageKey,
      openRequests: {} as Record<string, PanelOpenRequest>,
      inherited: false,
      layout: resolved.layout,
      toolActive: resolved.toolActive,
    }
  })
  const toolActive = state.toolActive
  const setToolActive = useCallback((action: boolean | ((prev: boolean) => boolean)) => {
    updateState((value) => ({
      ...value,
      toolActive: typeof action === 'function' ? action(value.toolActive) : action,
    }))
  }, [])
  const [search, setSearch] = useState('')
  const [browserSnapshot, setBrowserSnapshot] = useState<BrowserSnapshot>()
  const [openError, setOpenError] = useState('')
  const openRevision = useRef(0)
  const handledRequest = useRef<number | undefined>(undefined)
  const handledRightRequest = useRef<string | undefined>(undefined)
  const [internalClosingTabs, setInternalClosingTabs] = useState<Record<string, string[]>>({})
  const isClosingTab = useCallback(
    (id: string) => Boolean(internalClosingTabs[storageKey]?.includes(id)) || Boolean(closingPanelIds?.includes(id)),
    [internalClosingTabs, storageKey, closingPanelIds],
  )
  if (state.storageKey !== storageKey) {
    sessionStatesRef.current.set(state.storageKey, { layout: state.layout, toolActive: state.toolActive })
    const remembered = sessionStatesRef.current.get(storageKey)
    const saved = remembered ? undefined : readLayoutFor(storageKey)
    const base = remembered ?? { layout: saved ?? defaultPanelLayout(), toolActive: saved?.toolActive ?? false }
    const resolved = reconcileSideChatState(base, Boolean(sideChatActive), unified)
    sessionStatesRef.current.set(storageKey, resolved)
    updateState({
      storageKey,
      openRequests: {},
      inherited: false,
      layout: resolved.layout,
      toolActive: resolved.toolActive,
    })
    setSearch('')
    setOpenError('')
  }
  useEffect(() => {
    const bind = (event: Event) => {
      const detail = (event as CustomEvent<{ hostId: string; from: string; to: string }>).detail
      if (detail.hostId !== props.target.hostId) return
      const from = panelStorageKey(detail.hostId, detail.from)
      const to = panelStorageKey(detail.hostId, detail.to)
      if (from === to) return
      const rememberedFrom = sessionStatesRef.current.get(from)
      if (rememberedFrom) {
        sessionStatesRef.current.delete(from)
        if (!sessionStatesRef.current.has(to)) sessionStatesRef.current.set(to, rememberedFrom)
      }
      for (const holder of closingTargetHoldersRef.current) {
        if (holder.current === from) holder.current = to
      }
      setInternalClosingTabs((prev) => {
        if (!(from in prev)) return prev
        const next = { ...prev }
        next[to] = [...new Set([...(next[to] ?? []), ...next[from]])]
        delete next[from]
        return next
      })
      updateState((value) => {
        if (value.storageKey !== from) return value
        try {
          const saved = localStorage.getItem(to)
          if (saved !== null) {
            let nextLayout = readPanelLayout(saved)
            let nextToolActive = nextLayout.toolActive ?? false
            if (value.layout.tabs.includes(sideChatTabId) && !nextLayout.tabs.includes(sideChatTabId)) {
              const sideChatWasActive = value.layout.active === sideChatTabId
              nextLayout = {
                ...nextLayout,
                tabs: [...nextLayout.tabs, sideChatTabId],
                active: sideChatWasActive ? sideChatTabId : nextLayout.active,
                open: sideChatWasActive ? value.layout.open : nextLayout.open,
              }
              if (sideChatWasActive && value.toolActive) nextToolActive = true
            }
            sessionStatesRef.current.set(to, { layout: nextLayout, toolActive: nextToolActive })
            return { ...value, storageKey: to, layout: nextLayout, openRequests: {}, toolActive: nextToolActive }
          }
          localStorage.setItem(
            to,
            JSON.stringify(sanitizePanelLayout({ ...value.layout, toolActive: value.toolActive })),
          )
        } catch {
          /* 保留内存中的状态。 */
        }
        sessionStatesRef.current.set(to, { layout: value.layout, toolActive: value.toolActive })
        return { ...value, storageKey: to }
      })
    }
    const remove = (event: Event) => {
      const detail = (event as CustomEvent<{ hostId: string; sessionIds: string[] }>).detail
      if (detail.hostId !== props.target.hostId || !Array.isArray(detail.sessionIds)) return
      const removedKeys: string[] = []
      for (const sessionId of detail.sessionIds) {
        if (!sessionId) continue
        const key = panelStorageKey(detail.hostId, sessionId)
        removedKeys.push(key)
        sessionStatesRef.current.delete(key)
        try {
          window.localStorage.removeItem(key)
        } catch {
          /* 存储不可用不阻止内存清理。 */
        }
      }
      if (removedKeys.length) {
        setInternalClosingTabs((prev) => {
          let changed = false
          const next = { ...prev }
          for (const key of removedKeys) {
            if (key in next) {
              delete next[key]
              changed = true
            }
          }
          return changed ? next : prev
        })
      }
    }
    window.addEventListener('pi-meme:workspace-bound', bind)
    window.addEventListener('pi-meme:sessions-deleted', remove)
    window.addEventListener('pi-meme:workspace-discarded', remove)
    return () => {
      window.removeEventListener('pi-meme:workspace-bound', bind)
      window.removeEventListener('pi-meme:sessions-deleted', remove)
      window.removeEventListener('pi-meme:workspace-discarded', remove)
    }
  }, [props.target.hostId])
  useEffect(() => {
    if (!browserPlatform) {
      setBrowserSnapshot(undefined)
      return
    }
    let cancelled = false
    const refresh = () => {
      void browserPlatform
        .snapshot()
        .then((value) => {
          if (!cancelled) setBrowserSnapshot(value)
        })
        .catch(() => {})
    }
    refresh()
    const release = browserPlatform.onEvent((event) => {
      if (event.type === 'changed') refresh()
    })
    return () => {
      cancelled = true
      release()
    }
  }, [browserPlatform])
  const layout = state.layout
  useEffect(() => {
    onSystemSnapshot?.({ sessionId: session, layout: { ...layout, tabs: [...layout.tabs], toolActive } })
    return () => onSystemSnapshot?.(null)
  }, [onSystemSnapshot, session, layout, toolActive])
  const setLayout = useCallback((update: (value: PanelLayoutState) => PanelLayoutState) => {
    updateState((value) => ({ ...value, inherited: false, layout: update(value.layout) }))
  }, [])
  const { container, width: containerWidth } = useSidebarContainer()
  const launcherFocus = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const focused = launcherFocus.current
    if (!focused || focused.isConnected) return
    launcherFocus.current = null
    if (document.activeElement === document.body)
      container.current
        ?.querySelector<HTMLInputElement>(
          'input[aria-label="输入网址、搜索或打开工具"], input[aria-label="查找工具和插件"]',
        )
        ?.focus()
  })
  const tabList = useRef<HTMLDivElement>(null)
  const chatTabRef = useRef<HTMLDivElement>(null)
  const tabButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map())
  const pendingKeyboardFocusRef = useRef<string | null>(null)
  const [pinnedAnnouncement, setPinnedAnnouncement] = useState('')
  useEffect(() => {
    if (state.storageKey !== storageKey) return
    sessionStatesRef.current.set(storageKey, { layout, toolActive })
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(sanitizePanelLayout({ ...layout, toolActive })))
    } catch {
      /* 浏览器禁用存储时仍可使用标签页。 */
    }
  }, [state.storageKey, storageKey, layout, toolActive])
  const available = panels.filter((panel) => resolvePanelAvailability(panel, props.target, dataFacts).canRetain)
  const open = useCallback(
    (id: string, intent: PanelOpenRequest['intent'] = 'manual') => {
      if (id !== toolsTabId && id !== sideChatTabId) {
        const panel = panels.find((entry) => entry.id === id)
        const availability = panel && resolvePanelAvailability(panel, props.target, dataFacts)
        if (!availability || !(intent === 'launcher' ? availability.launcherVisible : availability.canExplicitOpen)) {
          setOpenError('此工具当前不可用。')
          return false
        }
      }
      setSearch('')
      setOpenError('')
      setToolActive(true)
      const request = { intent, revision: ++openRevision.current }
      updateState((value) => ({
        ...value,
        inherited: false,
        openRequests: { ...value.openRequests, [id]: request },
        layout: { ...openPanel(value.layout, id), open: unified ? value.layout.open : true },
      }))
      return true
    },
    [unified, panels, props.target, dataFacts],
  )
  useEffect(() => {
    if (!requestRight) {
      handledRightRequest.current = undefined
      return
    }
    const token = requestRightToken ?? requestRight
    if (handledRightRequest.current === token) return
    handledRightRequest.current = token
    open(requestRight, 'manual')
    onRightRequestHandled?.()
  }, [requestRight, requestRightToken, open, onRightRequestHandled])
  useEffect(() => {
    if (!requestPanel) {
      handledRequest.current = undefined
      return
    }
    if (handledRequest.current === requestPanel.revision) return
    handledRequest.current = requestPanel.revision
    const matches =
      requestPanel.target.hostId === props.target.hostId &&
      requestPanel.target.session?.sessionId === props.target.session?.sessionId &&
      requestPanel.target.project?.projectId === props.target.project?.projectId
    if (matches) {
      const opened = open(requestPanel.id, requestPanel.intent ?? 'manual')
      if (opened && !unified && requestPanel.id.startsWith('builtin:file:')) setUnified(true)
    }
    // 过期目标、撤权和未知面板均是终态，不能让旧请求永久阻塞后续打开。
    onPanelRequestHandled?.(requestPanel.revision)
  }, [requestPanel, open, props.target, onPanelRequestHandled, unified, setUnified])
  const handledCloseRequest = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (!closePanelRequest) {
      handledCloseRequest.current = undefined
      return
    }
    if (handledCloseRequest.current === closePanelRequest.revision) return
    handledCloseRequest.current = closePanelRequest.revision
    setLayout((value) => (value.tabs.includes(closePanelRequest.id) ? closePanel(value, closePanelRequest.id) : value))
    onClosePanelRequestHandled?.(closePanelRequest.revision)
  }, [closePanelRequest, setLayout, onClosePanelRequestHandled])
  const previousSideChatRef = useRef({ storageKey, active: Boolean(sideChatActive) })
  useEffect(() => {
    const previous = previousSideChatRef.current
    const nextActive = Boolean(sideChatActive)
    previousSideChatRef.current = { storageKey, active: nextActive }
    if (previous.storageKey !== storageKey) return
    if (previous.active && !nextActive) {
      setInternalClosingTabs((prev) => {
        const existing = prev[storageKey]
        if (!existing?.includes(sideChatTabId)) return prev
        const filtered = existing.filter((item) => item !== sideChatTabId)
        const next = { ...prev }
        if (filtered.length) next[storageKey] = filtered
        else delete next[storageKey]
        return next
      })
      updateState((value) => {
        if (value.storageKey !== storageKey || !value.layout.tabs.includes(sideChatTabId)) return value
        const nextLayout = closePanel(value.layout, sideChatTabId)
        return {
          ...value,
          inherited: false,
          layout: { ...nextLayout, open: unified ? value.layout.open : nextLayout.tabs.length > 0 },
          toolActive: nextLayout.tabs.length === 0 ? false : value.toolActive,
        }
      })
    } else if (!previous.active && nextActive) {
      updateState((value) => {
        if (value.storageKey !== storageKey || value.layout.tabs.includes(sideChatTabId)) return value
        return {
          ...value,
          inherited: false,
          layout: { ...openPanel(value.layout, sideChatTabId), open: unified ? value.layout.open : true },
          toolActive: unified ? true : value.toolActive,
        }
      })
    }
  }, [storageKey, sideChatActive, unified])
  useEffect(() => {
    tabList.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [layout.active, layout.open, unified, toolActive])
  const visibleTabs = layout.tabs.filter(
    (id) => id === toolsTabId || id === sideChatTabId || available.some((panel) => panel.id === id),
  )
  const tabs = unified || visibleTabs.length ? visibleTabs : [toolsTabId]
  const active = tabs.includes(layout.active) ? layout.active : tabs[0]
  const getTabLabel = useCallback(
    (id: string) => {
      const panel = available.find((entry) => entry.id === id)
      const isSideChat = id === sideChatTabId
      const directory = id === 'builtin:terminal' ? terminalCwd : undefined
      return directory || (isSideChat ? (panel?.title ?? '侧边聊天') : (panel?.title ?? '新标签页'))
    },
    [available, terminalCwd],
  )
  const handleReorder = useCallback(
    (sourceId: string, targetIndex: number) => {
      setPinnedAnnouncement('')
      setLayout((value) => reorderPanelTabs(value, sourceId, targetIndex, visibleTabs))
      if (pendingKeyboardFocusRef.current === sourceId) {
        pendingKeyboardFocusRef.current = null
        requestAnimationFrame(() => {
          const btn = tabButtonRefs.current.get(sourceId)
          btn?.focus()
          btn?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        })
      }
    },
    [setLayout, visibleTabs],
  )
  const reorder = useReorderableTabs({
    items: tabs,
    pinnedCount: unified ? 1 : 0,
    pinnedBoundaryRef: unified ? chatTabRef : undefined,
    scrollContainerRef: tabList,
    disabled: tabs.length <= 1,
    isItemDisabled: isClosingTab,
    getItemLabel: getTabLabel,
    onReorder: handleReorder,
  })
  const liveAnnouncement = pinnedAnnouncement || reorder.announcement
  const selected = available.find((panel) => panel.id === active)
  const activeTool = toolActive && tabs.includes(layout.active)
  const isSubpage = activeView === 'subpage'
  const showTool = !isSubpage && unified && activeTool
  useEffect(() => {
    onChatVisibilityChange?.(!isSubpage && !showTool)
    return () => onChatVisibilityChange?.(false)
  }, [isSubpage, showTool, onChatVisibilityChange])
  const toolsVisible =
    !isSubpage && (unified ? showTool : layout.open) && !selected && active !== sideChatTabId && props.visible !== false
  useEffect(() => {
    const update = () => onToolsVisibilityChange?.(toolsVisible && !document.hidden)
    update()
    document.addEventListener('visibilitychange', update)
    return () => {
      document.removeEventListener('visibilitychange', update)
      onToolsVisibilityChange?.(false)
    }
  }, [toolsVisible, onToolsVisibilityChange])
  const sideChatVisible = !isSubpage && active === sideChatTabId && (unified ? showTool : layout.open)
  useEffect(() => {
    onSideChatVisibilityChange?.(sideChatVisible)
  }, [sideChatVisible, onSideChatVisibilityChange])
  const selectTab = (id: string) => {
    setToolActive(id !== 'chat')
    if (id !== 'chat') setLayout((value) => ({ ...value, active: id }))
  }
  const closeTab = (id: string) => {
    if (isClosingTab(id)) return
    const targetHolder = { current: storageKey }
    const restoreFocus = tabList.current?.contains(document.activeElement)
    const clearClosing = () => {
      closingTargetHoldersRef.current.delete(targetHolder)
      const targetKey = targetHolder.current
      setInternalClosingTabs((prev) => {
        const existing = prev[targetKey]
        if (!existing?.includes(id)) return prev
        const filtered = existing.filter((item) => item !== id)
        const next = { ...prev }
        if (filtered.length) next[targetKey] = filtered
        else delete next[targetKey]
        return next
      })
    }

    const finalize = () => {
      const targetKey = targetHolder.current
      clearClosing()
      const remembered = sessionStatesRef.current.get(targetKey)
      if (remembered?.layout.tabs.includes(id)) {
        const nextLayout = closePanel(remembered.layout, id)
        sessionStatesRef.current.set(targetKey, {
          layout: { ...nextLayout, open: unified ? remembered.layout.open : nextLayout.tabs.length > 0 },
          toolActive: nextLayout.tabs.length === 0 ? false : remembered.toolActive,
        })
      }
      updateState((value) => {
        if (value.storageKey !== targetKey || !value.layout.tabs.includes(id)) return value
        const openRequests = { ...value.openRequests }
        delete openRequests[id]
        const nextLayout = closePanel(value.layout, id)
        const nextVisibleTabs = nextLayout.tabs.filter(
          (tabId) => tabId === toolsTabId || tabId === sideChatTabId || available.some((panel) => panel.id === tabId),
        )
        const nextTabs = unified || nextVisibleTabs.length ? nextVisibleTabs : [toolsTabId]
        const nextToolActive = nextTabs.length === 1 && nextTabs[0] === toolsTabId ? false : value.toolActive
        return {
          ...value,
          inherited: false,
          openRequests,
          layout: {
            ...nextLayout,
            open: unified ? value.layout.open : nextLayout.tabs.length > 0,
          },
          toolActive: nextToolActive,
        }
      })
      if (restoreFocus && storageKeyRef.current === targetKey) {
        requestAnimationFrame(() => {
          tabList.current?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus()
        })
      }
    }

    if (!onClosePanel) {
      finalize()
      return
    }

    closingTargetHoldersRef.current.add(targetHolder)
    setInternalClosingTabs((prev) => {
      const targetKey = targetHolder.current
      const existing = prev[targetKey] ?? []
      if (existing.includes(id)) return prev
      return { ...prev, [targetKey]: [...existing, id] }
    })
    try {
      const outcome = onClosePanel(id)
      if (outcome && typeof (outcome as Promise<unknown>).then === 'function') {
        ;(outcome as Promise<void | boolean>)
          .then((success) => {
            if (success === false) clearClosing()
            else finalize()
          })
          .catch(() => {
            clearClosing()
          })
      } else if (outcome === false) {
        clearClosing()
      } else {
        finalize()
      }
    } catch {
      clearClosing()
    }
  }
  const previousUnified = useRef(unified)
  useLayoutEffect(() => {
    if (previousUnified.current === unified) return
    previousUnified.current = unified
    // 顶栏、快捷键和设置共用切换行为；首次恢复时保留已选工具。
    if (!unified && activeTool) setLayout((value) => ({ ...value, open: true }))
    setToolActive(false)
  }, [unified, activeTool, setLayout, setToolActive])
  useEffect(() => {
    if (!exitFullWidthRequest) return
    if (unified && showTool) {
      setToolActive(false)
      tabList.current?.querySelector<HTMLButtonElement>('[role="tab"]')?.focus()
    }
  }, [exitFullWidthRequest])
  const workspaceWidth = Math.max(0, containerWidth - (sidebarOpen ? sidebarWidth : 0))
  const maxWidth = Math.max(0, workspaceWidth - Math.min(480, containerWidth * 0.6))
  const lastExpandRequestRevision = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (!expandRightRequest) return
    if (lastExpandRequestRevision.current === expandRightRequest.revision) return
    lastExpandRequestRevision.current = expandRightRequest.revision
    if (unified || isSubpage || !layout.open) return
    const clamped = Math.max(280, Math.min(1200, Math.round(expandRightRequest.width), Math.round(maxWidth)))
    if (clamped <= layout.width) return
    setLayout((value) => ({ ...value, open: true, width: clamped }))
  }, [expandRightRequest, unified, isSubpage, layout.open, layout.width, maxWidth, setLayout])
  const rightWidth = Math.min(layout.width, maxWidth)
  const bothPanesFit = containerWidth - sidebarWidth >= 480 + 280
  useEffect(() => {
    if (visible && !isSubpage && !unified && layout.open && sidebarOpen && !bothPanesFit) onSidebar(false, sidebarWidth)
  }, [visible, isSubpage, layout.open, sidebarOpen, bothPanesFit, sidebarWidth, onSidebar, unified])
  const browserIdsKey = browserPanelIds.join(',')
  useEffect(() => {
    if (!browserPanelIds.length) return
    setLayout((value) => {
      const missing = browserPanelIds.filter((id) => !value.tabs.includes(id))
      return missing.length
        ? { ...value, tabs: [...value.tabs, ...missing], active: value.active || missing[0] }
        : value
    })
  }, [browserIdsKey, storageKey, setLayout])
  const pendingFocus = useRef(false)
  useEffect(() => {
    if (!focusComposerRequest) return
    pendingFocus.current = true
    if (unified && showTool) setToolActive(false)
  }, [focusComposerRequest])
  useEffect(() => {
    if (!pendingFocus.current || isSubpage || (unified && showTool)) return
    pendingFocus.current = false
    onFocusComposer?.()
  }, [focusComposerRequest, isSubpage, unified, showTool, onFocusComposer])
  const changeSidebar = useCallback(
    (open: boolean, width: number) => {
      if (!isSubpage && !unified && open && containerWidth - width < 480 + 280)
        setLayout((value) => ({ ...value, open: false }))
      onSidebar(open, width)
    },
    [isSubpage, unified, containerWidth, onSidebar, setLayout],
  )
  const workspaceSidebar = useWorkspaceSidebar({
    layout: { ...sidebarLayout, change: changeSidebar },
    containerWidth,
    visible,
    shortcutEnabled: shortcutEnabled || isSubpage,
  })
  const { pane: leftPane } = workspaceSidebar
  const rightPane = usePaneMotion(!isSubpage && (layout.open || unified), rightWidth, workspaceSidebar.reducedMotion)
  const containerRef = useRef(containerWidth)
  // 只在窗口尺寸变化时取消过渡。折叠左栏也会改变右栏上限，不能因此把左栏宽度动画关掉。
  useLayoutEffect(() => {
    if (containerRef.current === containerWidth) return
    containerRef.current = containerWidth
    rightPane.jump()
  }, [containerWidth, rightPane.jump])
  const toggleFullView = () => setUnified(!unified)
  const toggleRight = () => setLayout((value) => ({ ...value, open: !value.open }))
  const rightSidebarLabel = layout.open ? '收起右侧栏' : '展开右侧栏'

  useShortcutHandlers(
    {
      toggleFullView,
      toggleTools: () => {
        if (unified) {
          if (!showTool && !tabs.length) open(toolsTabId)
          else setToolActive(!showTool)
        } else toggleRight()
      },
      focusComposer: onFocusComposer
        ? () => {
            setToolActive(false)
            requestAnimationFrame(onFocusComposer)
          }
        : undefined,
    },
    shortcutEnabled && !isSubpage,
  )
  const handleOpenSideChat = () => {
    onOpenSideChat?.()
    open(sideChatTabId)
  }

  const normalizedSearch = search.trim().toLocaleLowerCase()
  const matchesSearch = (title: string) => title.toLocaleLowerCase().includes(normalizedSearch)
  const webHeroEnabled = Boolean(browserPlatform && onOpenWebPage)
  const sideChatLauncherVisible = Boolean(onOpenSideChat) && (webHeroEnabled || matchesSearch('侧边聊天'))
  const visiblePanels = available.filter(
    (panel) => panel.id !== sideChatTabId && resolvePanelAvailability(panel, props.target, dataFacts).launcherVisible,
  )
  const filtered = webHeroEnabled ? visiblePanels : visiblePanels.filter((panel) => matchesSearch(panel.title))
  const launcherTools = useMemo(
    () => [
      ...(onOpenSideChat ? [{ id: sideChatTabId, title: '侧边聊天', icon: <MessageSquarePlus /> }] : []),
      ...visiblePanels.map((panel) => ({ id: panel.id, title: panel.title, icon: panel.icon })),
    ],
    [onOpenSideChat, visiblePanels],
  )
  const frequentSites = useMemo(() => {
    if (!webHeroEnabled || !browserSnapshot?.history.length) return []
    const now = Date.now()
    const score = (entry: BrowserSnapshot['history'][number]) => {
      const local = isLocalBrowserUrl(entry.url) ? 25 : 0
      const count = typeof entry.visitCount === 'number' && Number.isFinite(entry.visitCount) ? entry.visitCount : 1
      const ts = Date.parse(entry.visitedAt)
      const age = Number.isFinite(ts) ? Math.max(1, (now - ts) / 3_600_000) : Number.POSITIVE_INFINITY
      return local + count * 8 + 60 / age
    }
    return [...browserSnapshot.history].sort((a, b) => score(b) - score(a)).slice(0, 6)
  }, [webHeroEnabled, browserSnapshot?.history])
  const bookmarkSites = useMemo(() => {
    if (!webHeroEnabled || !browserSnapshot?.bookmarks?.length) return []
    const pinned = browserSnapshot.bookmarks.filter((item) => item.pinned)
    const others = browserSnapshot.bookmarks.filter((item) => !item.pinned)
    return [...pinned, ...others].slice(0, 12)
  }, [webHeroEnabled, browserSnapshot?.bookmarks])
  const browserProfiles = browserSnapshot?.profiles ?? []
  const activeProfileId = browserSnapshot?.activeProfileId ?? defaultBrowserProfileId
  const activeProfile = browserProfiles.find((item) => item.id === activeProfileId)
  const toolErrors = [
    ...new Set([
      ...Object.values(errors),
      ...Object.values(dataFacts).flatMap((fact) => (fact?.status === 'error' && fact.error ? [fact.error] : [])),
      ...(openError ? [openError] : []),
    ]),
  ]
  const directMotion = workspaceSidebar.directMotion || rightPane.dragging || rightPane.instant
  const overscroll = leftPane.overscroll ? 'sidebar' : rightPane.overscroll ? 'right' : undefined
  const shellStyle = {
    '--workspace-sidebar-width': `${leftPane.presented}px`,
    '--workspace-right-width': isSubpage ? '0px' : `${rightPane.presented}px`,
  } as CSSProperties

  const agentTabCount = browserTabs.filter((item) => item.openedBy === 'agent').length
  const renderTabs = (menu?: ReactNode) => (
    <div className={unified ? 'flex min-w-0 flex-1 items-center gap-1' : 'contents'}>
      <div
        ref={tabList}
        role="tablist"
        aria-label={unified ? '工作区标签' : '右侧栏标签'}
        className="relative flex min-w-0 items-center gap-1 overflow-x-auto no-drag"
        style={{ scrollbarWidth: 'none' }}
        onKeyDown={(event) => {
          if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
          const orderedTabs = reorder.orderedItems
          const navigationTabs = unified ? [chatTabId, ...orderedTabs] : orderedTabs
          const index = navigationTabs.indexOf(unified && !showTool ? chatTabId : active)
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? navigationTabs.length - 1
                : (index + (event.key === 'ArrowRight' ? 1 : -1) + navigationTabs.length) % navigationTabs.length
          event.preventDefault()
          selectTab(navigationTabs[next])
          tabList.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
        }}
      >
        {unified && (
          <div
            ref={chatTabRef}
            {...reorder.pinnedBoundaryProps}
            className={`group flex shrink-0 items-center rounded-lg ${!showTool ? 'bg-background/80 text-foreground shadow-xs' : 'text-muted-foreground hover:bg-background/40'}`}
          >
            <button
              type="button"
              role="tab"
              id="workspace-chat-tab"
              aria-selected={!showTool}
              aria-controls="chat-workspace"
              tabIndex={!showTool ? 0 : -1}
              onClick={() => selectTab(chatTabId)}
              onKeyDown={(event) => {
                if (
                  event.ctrlKey &&
                  event.shiftKey &&
                  !event.altKey &&
                  !event.metaKey &&
                  ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
                ) {
                  event.preventDefault()
                  event.stopPropagation()
                  setPinnedAnnouncement('会话标签页已固定在首位，无法移动')
                }
              }}
              className="flex h-7 w-40 max-w-60 items-center gap-1 pl-2 pr-1 text-xs"
            >
              <span aria-hidden="true" data-tab-pinned-icon="" className={tabIconClassName}>
                <MessageCircle />
              </span>
              <span className="min-w-0 flex-1 truncate">{sessionTitle}</span>
              {showTool && chatAnnotationCount + chatFileReferenceCount > 0 && (
                <span
                  aria-label={[
                    chatAnnotationCount > 0 ? `${chatAnnotationCount} 条待发送批注` : '',
                    chatFileReferenceCount > 0 ? `${chatFileReferenceCount} 处待发送引用` : '',
                  ]
                    .filter(Boolean)
                    .join('，')}
                  className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-primary/15 px-1 text-[10px] font-semibold tabular-nums text-primary"
                >
                  {chatAnnotationCount + chatFileReferenceCount}
                </span>
              )}
            </button>
            {menu}
          </div>
        )}
        {reorder.orderedItems.map((id) => {
          const panel = available.find((entry) => entry.id === id)
          const isSideChat = id === sideChatTabId
          const directory = id === 'builtin:terminal' ? terminalCwd : undefined
          const title = directory || (isSideChat ? (panel?.title ?? '侧边聊天') : (panel?.title ?? '新标签页'))
          const browserTab = id.startsWith('builtin:browser:')
          const browserId = browserTab ? id.slice(16) : undefined
          const browserTabItem = browserId ? browserTabs.find((item) => item.id === browserId) : undefined
          const browserTabProfile =
            browserTabItem?.profileId && browserTabItem.profileId !== defaultBrowserProfileId
              ? browserProfiles.find((profile) => profile.id === browserTabItem.profileId)
              : undefined
          const agentState = browserId ? browserAgentStates[browserId] : undefined
          const agentPhase = agentState?.phase ?? 'idle'
          const agentOpened = browserTabItem?.openedBy === 'agent'
          const agentBorderClass =
            agentPhase === 'active' || agentPhase === 'thinking'
              ? 'border-primary/45'
              : agentPhase === 'handoff'
                ? 'border-warning/50'
                : ''
          const closing = isClosingTab(id)
          const icon = panel?.icon ?? (isSideChat ? <MessageSquarePlus /> : <Grid2X2 />)
          const itemProps = reorder.getItemProps(id)
          const tabChip = (
            <div
              key={id}
              ref={(el) => reorder.setItemRef(id, el)}
              data-tab-dragging={itemProps['data-tab-dragging']}
              data-tab-detent={itemProps['data-tab-detent']}
              data-tab-settled={itemProps['data-tab-settled']}
              onClickCapture={itemProps.onClickCapture}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  event.preventDefault()
                  closeTab(id)
                }
              }}
              className={`group flex min-w-0 shrink-0 items-center ${browserTab ? 'rounded-xl border border-transparent' : 'rounded-md'} ${active === id && (!unified || showTool) ? (browserTab ? `${agentBorderClass || 'border-border/60'} bg-secondary/80 text-foreground shadow-xs` : 'bg-background/80 text-foreground shadow-xs') : `${agentBorderClass} text-muted-foreground hover:bg-background/40`}`}
            >
              <button
                ref={(el) => {
                  if (el) tabButtonRefs.current.set(id, el)
                  else tabButtonRefs.current.delete(id)
                }}
                type="button"
                role="tab"
                aria-selected={active === id && (!unified || showTool)}
                aria-posinset={itemProps['aria-posinset']}
                aria-setsize={itemProps['aria-setsize']}
                id={`workspace-tool-tab-${id}`}
                aria-controls="right-tool-content"
                tabIndex={active === id && (!unified || showTool) ? 0 : -1}
                onPointerDown={itemProps.onPointerDown}
                onKeyDown={(event) => {
                  if (
                    event.ctrlKey &&
                    event.shiftKey &&
                    !event.altKey &&
                    !event.metaKey &&
                    ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
                  ) {
                    setPinnedAnnouncement('')
                    pendingKeyboardFocusRef.current = id
                  }
                  itemProps.onKeyDown(event)
                }}
                onClick={() => selectTab(id)}
                className={`flex h-7 min-w-0 items-center gap-1 pl-2 pr-1 text-xs ${browserTab || directory ? 'min-w-28 max-w-56' : unified ? 'min-w-20 max-w-36' : ''}`}
              >
                <span aria-hidden="true" className={tabIconClassName}>
                  {icon}
                </span>
                {browserTabProfile ? (
                  <span
                    role="img"
                    aria-label={`配置：${browserTabProfile.name}`}
                    title={`配置：${browserTabProfile.name}`}
                    className="size-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: browserTabProfile.color || '#64748b' }}
                  />
                ) : null}
                <span className={`${directory ? 'max-w-48' : 'max-w-28'} min-w-0 truncate`}>{title}</span>
                {browserTabItem?.keepAlive ? (
                  <Pin aria-label="后台常驻运行中" className="size-2.5 shrink-0 text-primary" />
                ) : null}
                {browserTab &&
                  (agentPhase === 'active' || agentPhase === 'thinking' ? (
                    <span
                      role="img"
                      aria-label="Agent 正在操作此网页"
                      title={agentState?.label || 'Agent 正在操作此网页'}
                      className="size-1.5 shrink-0 rounded-full bg-primary animate-pulse motion-reduce:animate-none"
                    />
                  ) : agentPhase === 'handoff' ? (
                    <span
                      aria-label="等待人工操作后继续"
                      title={agentState?.reason || agentState?.label || '等待人工操作后继续'}
                      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[10px] font-medium text-warning"
                    >
                      <span aria-hidden="true" className="size-1.5 rounded-full bg-warning" />
                      待接管
                    </span>
                  ) : agentPhase === 'user-takeover' ? (
                    <span
                      role="img"
                      aria-label="已由你接管，可交还 Agent"
                      title="已由你接管，可交还 Agent"
                      className="size-1.5 shrink-0 rounded-full bg-muted-foreground/80"
                    />
                  ) : agentOpened ? (
                    <span title="Agent 打开的标签" className="inline-flex shrink-0 items-center">
                      <Bot aria-label="Agent 打开的标签" className="size-2.5 text-muted-foreground/80" />
                    </span>
                  ) : null)}
                {id === 'builtin:swarm' && swarmStatus?.active && (
                  <span
                    className="inline-flex shrink-0 items-center gap-1 text-[10px] font-medium text-muted-foreground tabular-nums"
                    title={swarmStatus.allTasksDone ? 'Swarm 任务已完成，仍在监听消息板' : 'Swarm 运行中'}
                    aria-label={swarmStatus.allTasksDone ? '任务已完成，待关闭' : '运行中'}
                  >
                    <span
                      aria-hidden="true"
                      className={`size-1.5 rounded-full ${swarmStatus.allTasksDone ? 'bg-warning' : 'bg-primary'}`}
                    />
                    {swarmStatus.runningCount > 0 && <span>{swarmStatus.runningCount}</span>}
                  </span>
                )}
              </button>
              {browserTab && browserId && browserPlatform && (browserTabItem?.audible || browserTabItem?.muted) ? (
                <button
                  type="button"
                  data-tab-no-drag="true"
                  aria-label={browserTabItem.muted ? `取消静音：${title}` : `静音：${title}`}
                  title={browserTabItem.muted ? '取消静音' : '静音此标签'}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation()
                    void browserPlatform.command(browserId, { type: 'mute', muted: !browserTabItem.muted })
                  }}
                  className="inline-flex items-center rounded p-1 text-muted-foreground transition-colors hover:bg-background/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {browserTabItem.muted ? (
                    <VolumeX className="size-3 text-muted-foreground" />
                  ) : (
                    <Volume2 className="size-3 text-primary" />
                  )}
                </button>
              ) : null}
              <button
                type="button"
                data-tab-no-drag="true"
                aria-label={closing ? `正在关闭标签页：${title}` : `关闭标签页：${title}`}
                disabled={closing}
                aria-busy={closing || undefined}
                className={`mr-1 inline-flex items-center rounded p-1 text-muted-foreground transition-opacity duration-200 ease-out hover:bg-background/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed ${closing ? 'opacity-100 pointer-events-auto text-muted-foreground/60' : browserTab ? 'opacity-70 hover:opacity-100' : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto'}`}
                onClick={(event) => {
                  event.stopPropagation()
                  closeTab(id)
                }}
              >
                {closing ? <LoaderCircle className="size-3 animate-spin" /> : <X className="size-3" />}
              </button>
            </div>
          )
          if (browserTab) {
            return (
              <ContextMenu key={id}>
                <ContextMenuTrigger asChild>{tabChip}</ContextMenuTrigger>
                <ContextMenuContent className="max-w-72">
                  <p className="truncate px-2 py-1 text-xs text-muted-foreground">
                    {browserTabItem?.title || browserTabItem?.url || title}
                  </p>
                  {browserId && browserPlatform ? (
                    <>
                      <ContextMenuSeparator />
                      <ContextMenuItem
                        onSelect={() =>
                          void browserPlatform.command(browserId, {
                            type: 'mute',
                            muted: !browserTabItem?.muted,
                          })
                        }
                      >
                        {browserTabItem?.muted ? <Volume2 /> : <VolumeX />}
                        {browserTabItem?.muted ? '取消静音' : '静音此标签'}
                      </ContextMenuItem>
                      <ContextMenuItem
                        onSelect={() =>
                          void browserPlatform.command(browserId, {
                            type: 'keep-alive',
                            enabled: !browserTabItem?.keepAlive,
                          })
                        }
                      >
                        {browserTabItem?.keepAlive ? <PinOff /> : <Pin />}
                        {browserTabItem?.keepAlive ? '取消后台常驻' : '后台常驻运行'}
                      </ContextMenuItem>
                      <ContextMenuItem
                        disabled={!browserTabItem?.url || browserTabItem.url === 'about:blank'}
                        onSelect={() => {
                          if (browserTabItem?.url) void navigator.clipboard.writeText(browserTabItem.url)
                        }}
                      >
                        <Copy />
                        复制链接
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => void browserPlatform.command(browserId, { type: 'devtools' })}>
                        <Code2 />
                        打开 DevTools
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                    </>
                  ) : null}
                  {onCleanupAgentTabs ? (
                    <ContextMenuItem disabled={agentTabCount === 0} onSelect={onCleanupAgentTabs}>
                      <Trash2 />
                      {agentTabCount > 0 ? `清理 Agent 临时标签（${agentTabCount}）` : '无可清理的 Agent 标签'}
                    </ContextMenuItem>
                  ) : null}
                  <ContextMenuItem onSelect={() => closeTab(id)}>关闭标签页</ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            )
          }
          if (!directory) return tabChip
          return (
            <ContextMenu key={id}>
              <ContextMenuTrigger asChild>{tabChip}</ContextMenuTrigger>
              <ContextMenuContent className="max-w-72">
                <p className="px-2 py-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">{directory}</p>
                <ContextMenuItem onSelect={() => closeTab(id)}>关闭标签页</ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          )
        })}
        {reorder.dropIndicator.visible && (
          <div aria-hidden="true" className="ui-tab-drop-indicator" style={{ left: reorder.dropIndicator.left }} />
        )}
      </div>
      <span role="status" aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </span>
      <div
        className={`flex items-center gap-1 shrink-0 no-drag ${unified ? '[&>button]:size-6 [&>button>svg]:size-3.5' : ''}`}
      >
        <HeaderButton label="新标签页" onClick={() => open(toolsTabId)}>
          <Plus />
        </HeaderButton>
      </div>
    </div>
  )

  return (
    <div
      data-view={!isSubpage && unified ? 'unified' : 'split'}
      data-motion={directMotion ? 'direct' : 'slide'}
      data-pane-sidebar={sidebarOpen ? 'open' : 'closed'}
      data-pane-right={!isSubpage && (unified || layout.open) ? 'open' : 'closed'}
      data-overscroll={overscroll}
      style={shellStyle}
      className="workspace-panes flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[var(--color-surface)]"
    >
      <PageHeader>
        {isSubpage ? (
          <div className="flex h-full min-w-0 flex-1 items-center overflow-hidden bg-transparent window-drag">
            <PageHeaderSidebar open={sidebarOpen}>
              <PageHeaderNavigation nativeWindow={nativeWindow} back={back} forward={forward} />
              <div className="no-drag flex items-center gap-1">
                {onSearch && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="搜索聊天"
                    onClick={onSearch}
                    className="size-7 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <Search className="size-3.5" />
                  </Button>
                )}
                <SidebarToggle sidebar={workspaceSidebar} />
              </div>
            </PageHeaderSidebar>
            <div className="flex h-full min-w-0 flex-1 items-center pl-4 pr-3">{subpageHeader}</div>
          </div>
        ) : (
          <>
            <div className="workspace-main-header flex h-full min-w-0 overflow-hidden bg-transparent window-drag">
              {header(workspaceSidebar, unified ? renderTabs : undefined)}
            </div>
            {!unified && rightPane.mounted && (
              <div
                className="right-pane relative flex h-full shrink-0 overflow-hidden bg-transparent window-drag"
                style={{ width: 'var(--workspace-right-width)' }}
                data-testid="right-panel-header"
              >
                {/* 与下方右侧栏左边缘严格对齐的短竖向分割线，折叠时隐藏 */}
                {layout.open && (
                  <div className="absolute left-0 top-1/2 -translate-y-1/2 h-4 w-px bg-[var(--surface-hairline)] shrink-0" />
                )}
                {/* 内容靠右钉住。栏宽拉开时从左侧露出，而不是等宽度到位后整组冒出来。 */}
                <div
                  className="pane-clip flex h-full w-full items-center justify-between gap-2 px-3"
                  style={{ width: rightPane.dragging ? '100%' : rightWidth }}
                >
                  {renderTabs()}
                </div>
              </div>
            )}
            <div className="absolute inset-y-0 right-3 z-10 flex items-center no-drag">
              <HeaderButton
                label={unified ? '退出完整视图' : '进入完整视图'}
                pressed={unified}
                onClick={toggleFullView}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  style={{ width: 14, height: 14 }}
                >
                  <path d={unified ? 'M14 3v7h7M3 14h7v7' : 'M14 3h7v7M3 14v7h7'} />
                </svg>
              </HeaderButton>
              {!unified && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={toggleRight}
                  aria-label={rightSidebarLabel}
                  aria-description={activity?.count ? `本会话有 ${activity.count} 个活动服务` : undefined}
                  aria-expanded={layout.open}
                  aria-controls="workspace-right-sidebar"
                  className="relative size-7 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  {layout.open ? <PanelRightClose className="size-4" /> : <PanelRightOpen className="size-4" />}
                  {activity?.count ? (
                    <span
                      aria-hidden="true"
                      className="absolute -right-1 -top-1 min-w-3.5 rounded-full bg-primary px-0.5 text-[9px] leading-3.5 text-primary-foreground tabular-nums"
                    >
                      {activity.count}
                    </span>
                  ) : null}
                </Button>
              )}
            </div>
          </>
        )}
      </PageHeader>

      {/* 顶部栏下方：单一常驻左侧栏 + 右侧圆角主画布 */}
      <div ref={container} className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <WorkspaceSidebar sidebar={workspaceSidebar} label="会话导航">
          {sidebar}
        </WorkspaceSidebar>
        <div className="content-frame relative bg-background">
          {isSubpage && subpage}
          <div
            id="chat-workspace"
            role={!isSubpage && unified ? 'tabpanel' : undefined}
            aria-labelledby={!isSubpage && unified ? 'workspace-chat-tab' : undefined}
            aria-hidden={isSubpage || showTool}
            inert={isSubpage || showTool}
            style={{ display: isSubpage || showTool ? 'none' : undefined }}
            className="theme-workspace flex min-h-0 min-w-0 flex-1 flex-col bg-background"
          >
            {children}
          </div>
          <div
            className="right-pane relative flex min-w-0 shrink-0 border-l border-[var(--surface-hairline)]"
            style={{
              width: unified ? undefined : 'var(--workspace-right-width)',
              flex: unified ? 1 : undefined,
              display: isSubpage || !rightPane.mounted || (unified && !showTool) ? 'none' : undefined,
              borderLeft: unified ? 'none' : undefined,
            }}
          >
            {!unified && layout.open && (
              <ResizeHandle
                side="right"
                width={rightPane.presented}
                min={Math.min(280, maxWidth)}
                max={maxWidth}
                onDragStart={rightPane.beginDrag}
                onDrag={rightPane.dragTo}
                onDragCancel={rightPane.cancelDrag}
                onDragEnd={(result) => {
                  rightPane.endDrag(result)
                  setLayout((value) =>
                    result.collapse ? { ...value, open: false } : { ...value, open: true, width: result.width },
                  )
                }}
              />
            )}
            <aside
              id="workspace-right-sidebar"
              data-reveal-stage="content"
              aria-label="右侧栏"
              aria-hidden={unified ? !showTool : !layout.open}
              inert={unified ? !showTool : !layout.open}
              className="flex min-h-0 w-full flex-col overflow-hidden bg-card/40"
              onKeyDown={(event) => {
                if (
                  event.key !== 'Escape' ||
                  event.defaultPrevented ||
                  (event.target as HTMLElement).closest('[role="dialog"]')
                )
                  return
                event.stopPropagation()
                if (unified) {
                  setToolActive(false)
                  tabList.current?.querySelector<HTMLButtonElement>('[role="tab"]')?.focus()
                } else setLayout((value) => ({ ...value, open: false }))
              }}
            >
              <div
                id="right-tool-content"
                role="tabpanel"
                aria-label={
                  unified ? undefined : active === sideChatTabId ? '侧边聊天' : (selected?.title ?? '新标签页')
                }
                className="pane-clip flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden @container"
                style={{ width: unified || rightPane.dragging ? '100%' : rightWidth }}
                aria-labelledby={unified ? `workspace-tool-tab-${active}` : undefined}
              >
                {tabs.includes(sideChatTabId) && sideChat ? (
                  <div
                    ref={onSideChatContainer}
                    hidden={active !== sideChatTabId}
                    className={
                      active === sideChatTabId ? 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden' : 'hidden'
                    }
                  >
                    {sideChat}
                  </div>
                ) : null}
                <RetainedToolPanels
                  session={storageKey}
                  panels={available.filter((panel) => panel.id !== sideChatTabId)}
                  tabs={layout.tabs}
                  active={active}
                  visible={unified ? showTool : layout.open}
                  contribution={props}
                  openRequests={state.openRequests}
                />
                {!selected && active !== sideChatTabId ? (
                  <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-6 @min-[40rem]:px-8 @min-[40rem]:pt-[12vh]">
                    <div className="mx-auto w-full max-w-2xl space-y-6">
                      {webHeroEnabled && browserPlatform?.profileSelect && browserProfiles.length > 0 ? (
                        <div className="flex items-center justify-end">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                aria-label="切换默认浏览器配置"
                                className="inline-flex h-7 items-center gap-1 rounded-full border border-border/60 bg-secondary/50 px-2 text-xs text-foreground transition-colors hover:bg-secondary cursor-pointer"
                              >
                                <span
                                  aria-hidden="true"
                                  className="size-2 shrink-0 rounded-full"
                                  style={{ backgroundColor: activeProfile?.color || '#64748b' }}
                                />
                                <span className="max-w-32 truncate">{activeProfile?.name || '默认配置'}</span>
                                <ChevronDown className="size-3 text-muted-foreground" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" side="bottom" className="w-56">
                              <p className="px-2 py-1 text-chrome-xs text-muted-foreground">
                                全局默认配置（新标签使用）
                              </p>
                              {browserProfiles.map((profile) => {
                                const selected = profile.id === activeProfileId
                                return (
                                  <DropdownMenuItem
                                    key={profile.id}
                                    onSelect={() => {
                                      if (!selected) void browserPlatform.profileSelect?.(profile.id)
                                    }}
                                  >
                                    <span
                                      aria-hidden="true"
                                      className="size-2 shrink-0 rounded-full"
                                      style={{ backgroundColor: profile.color || '#64748b' }}
                                    />
                                    <span className="min-w-0 flex-1 truncate">{profile.name}</span>
                                    {selected ? <Check className="size-3.5 text-primary" /> : null}
                                  </DropdownMenuItem>
                                )
                              })}
                              <DropdownMenuSeparator />
                              <p className="px-2 py-1 text-chrome-xs text-muted-foreground">以指定配置新建标签</p>
                              {browserProfiles.map((profile) => (
                                <DropdownMenuItem
                                  key={`new:${profile.id}`}
                                  onSelect={() => onOpenWebPage?.('about:blank', profile.id)}
                                >
                                  <Plus className="size-3.5 text-muted-foreground" />
                                  <span
                                    aria-hidden="true"
                                    className="size-2 shrink-0 rounded-full"
                                    style={{ backgroundColor: profile.color || '#64748b' }}
                                  />
                                  <span className="min-w-0 flex-1 truncate">{profile.name}</span>
                                </DropdownMenuItem>
                              ))}
                              {onBrowserSettings ? (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem onSelect={() => onBrowserSettings('general')}>
                                    <Settings />
                                    管理配置
                                  </DropdownMenuItem>
                                </>
                              ) : null}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      ) : null}
                      <div>
                        {webHeroEnabled ? (
                          <BrowserOmnibox
                            variant="hero"
                            platform={browserPlatform}
                            profileId={activeProfileId}
                            value={search}
                            onChange={setSearch}
                            searchEngine={browserSnapshot?.settings.search}
                            searchSuggestionsEnabled={browserSnapshot?.settings.searchSuggestions !== false}
                            bookmarks={browserSnapshot?.bookmarks}
                            history={browserSnapshot?.history}
                            searchQueries={browserSnapshot?.searchQueries}
                            openTabs={browserTabs}
                            tools={launcherTools}
                            placeholder="输入网址、搜索或打开工具"
                            autoFocus
                            onSubmitUrl={(input) => {
                              setSearch('')
                              onOpenWebPage?.(input, activeProfileId)
                            }}
                            onSwitchTab={(tabId) => {
                              setSearch('')
                              open(`builtin:browser:${tabId}`)
                            }}
                            onSelectTool={(toolId) => {
                              setSearch('')
                              if (toolId === sideChatTabId) handleOpenSideChat()
                              else open(toolId, 'launcher')
                            }}
                            onRemoveSearchQuery={(query) =>
                              void browserPlatform?.searchQuery({ remove: query }, activeProfileId)
                            }
                          />
                        ) : (
                          <form
                            onSubmit={(event) => {
                              event.preventDefault()
                              const firstId = sideChatLauncherVisible ? sideChatTabId : filtered[0]?.id
                              if (!firstId) return
                              setSearch('')
                              if (firstId === sideChatTabId) handleOpenSideChat()
                              else open(firstId, 'launcher')
                            }}
                          >
                            <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full border border-border/60 bg-secondary/55 px-4 text-sm text-muted-foreground shadow-xs focus-within:border-ring/60 focus-within:bg-secondary/80">
                              <Search className="size-4 shrink-0 text-muted-foreground" />
                              <input
                                autoFocus
                                aria-label="查找工具和插件"
                                placeholder="查找工具和插件"
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
                              />
                              {search ? (
                                <button
                                  type="button"
                                  aria-label="清空输入"
                                  onClick={() => setSearch('')}
                                  className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
                                >
                                  <X className="size-3" />
                                </button>
                              ) : null}
                            </label>
                          </form>
                        )}
                      </div>

                      <div>
                        <div className="mb-2 flex items-center justify-between">
                          <h2 className="text-xs font-medium text-muted-foreground">打开</h2>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label="更多启动台操作"
                                className="size-7 rounded-full text-muted-foreground hover:text-foreground"
                              >
                                <MoreHorizontal className="size-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" side="bottom" className="w-44">
                              <DropdownMenuItem disabled={!onNewSession} onSelect={onNewSession}>
                                <Sparkles />
                                新会话
                              </DropdownMenuItem>
                              <DropdownMenuItem disabled={!onPlugins} onSelect={onPlugins}>
                                <Layers />
                                扩展中心
                              </DropdownMenuItem>
                              {onBrowserSettings ? (
                                <>
                                  <DropdownMenuSeparator />
                                  {onCleanupAgentTabs && browserTabs.length > 0 ? (
                                    <DropdownMenuItem disabled={agentTabCount === 0} onSelect={onCleanupAgentTabs}>
                                      <Trash2 />
                                      {agentTabCount > 0
                                        ? `清理 Agent 临时标签（${agentTabCount}）`
                                        : '无可清理的 Agent 标签'}
                                    </DropdownMenuItem>
                                  ) : null}
                                  <DropdownMenuItem onSelect={() => onBrowserSettings('bookmarks')}>
                                    <Star />
                                    书签
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => onBrowserSettings('history')}>
                                    <History />
                                    历史记录
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => onBrowserSettings('downloads')}>
                                    <Download />
                                    下载记录
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => onBrowserSettings('general')}>
                                    <Settings />
                                    浏览器设置
                                  </DropdownMenuItem>
                                </>
                              ) : null}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>

                        <div
                          className="grid grid-cols-2 gap-3 @min-[36rem]:grid-cols-4"
                          onFocusCapture={(event) => {
                            launcherFocus.current = event.target as HTMLElement
                          }}
                        >
                          {sideChatLauncherVisible && (
                            <button
                              type="button"
                              onClick={handleOpenSideChat}
                              className="group flex min-h-20 min-w-0 flex-col items-start justify-between gap-3 rounded-xl border border-border/40 bg-secondary/40 p-4 text-left text-sm text-foreground transition-colors hover:bg-secondary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                            >
                              <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground group-hover:text-foreground [&>svg]:size-4">
                                <MessageSquarePlus />
                              </span>
                              <span className="w-full truncate text-xs font-medium">侧边聊天</span>
                            </button>
                          )}
                          {filtered.map((panel) => (
                            <button
                              key={panel.id}
                              type="button"
                              onClick={() => open(panel.id, 'launcher')}
                              className="group flex min-h-20 min-w-0 flex-col items-start justify-between gap-3 rounded-xl border border-border/40 bg-secondary/40 p-4 text-left text-sm text-foreground transition-colors hover:bg-secondary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                            >
                              <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground group-hover:text-foreground [&>svg]:size-4 [&>img]:size-4 [&>img]:object-contain">
                                {panel.icon}
                              </span>
                              <span className="w-full truncate text-xs font-medium">{panel.title}</span>
                            </button>
                          ))}
                        </div>
                        {!filtered.length && !sideChatLauncherVisible && !toolErrors.length && (
                          <p className="py-4 text-xs text-muted-foreground">
                            {normalizedSearch ? '没有匹配的工具。' : '当前聊天暂无可用工具。'}
                          </p>
                        )}
                      </div>

                      {bookmarkSites.length > 0 ? (
                        <div>
                          <div className="mb-2 flex items-center justify-between">
                            <h2 className="text-xs font-medium text-muted-foreground">已收藏 / 固定站点</h2>
                            {onBrowserSettings ? (
                              <button
                                type="button"
                                onClick={() => onBrowserSettings('bookmarks')}
                                className="text-chrome-xs text-muted-foreground hover:text-foreground cursor-pointer"
                              >
                                管理
                              </button>
                            ) : null}
                          </div>
                          <div className="grid grid-cols-1 gap-2 @min-[28rem]:grid-cols-2 @min-[42rem]:grid-cols-3">
                            {bookmarkSites.map((item) => {
                              const site = formatBrowserSite(item)
                              return (
                                <div
                                  key={item.id}
                                  className="group relative flex min-w-0 items-stretch rounded-xl border border-border/50 bg-secondary/40 transition-colors hover:bg-secondary/70 motion-reduce:transition-none"
                                >
                                  <button
                                    type="button"
                                    disabled={!site.valid}
                                    title={site.tooltip}
                                    onClick={() => {
                                      if (site.valid) onOpenWebPage?.(item.url, activeProfileId)
                                    }}
                                    className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-3 py-2 ui-clear-end-fullscreen text-left cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  >
                                    <BrowserFavicon
                                      src={site.valid ? item.favicon : undefined}
                                      className="size-4 shrink-0 text-muted-foreground"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <p className="flex items-center gap-1 truncate text-xs font-medium leading-4 text-foreground">
                                        {item.pinned ? (
                                          <Pin aria-label="已固定" className="size-2.5 shrink-0 text-amber-400" />
                                        ) : null}
                                        <span className="truncate">{site.title}</span>
                                      </p>
                                      {site.subtitle ? (
                                        <p className="truncate text-chrome-xs leading-4 text-muted-foreground">
                                          {site.subtitle}
                                        </p>
                                      ) : null}
                                    </div>
                                  </button>
                                  <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1 opacity-0 pointer-events-none transition-opacity group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto motion-reduce:transition-none">
                                    {browserPlatform?.bookmarkSave ? (
                                      <button
                                        type="button"
                                        aria-label={item.pinned ? `取消固定：${site.title}` : `固定：${site.title}`}
                                        title={item.pinned ? '取消固定' : '固定到新标签页'}
                                        onClick={(event) => {
                                          event.stopPropagation()
                                          void browserPlatform.bookmarkSave!(
                                            { ...item, pinned: !item.pinned },
                                            activeProfileId,
                                          )
                                        }}
                                        className="inline-flex size-5 items-center justify-center rounded-md text-muted-foreground cursor-pointer hover:bg-background/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                      >
                                        {item.pinned ? <PinOff className="size-3" /> : <Pin className="size-3" />}
                                      </button>
                                    ) : null}
                                    {browserPlatform?.bookmarkRemove ? (
                                      <button
                                        type="button"
                                        aria-label={`移除书签：${site.title}`}
                                        onClick={(event) => {
                                          event.stopPropagation()
                                          void browserPlatform.bookmarkRemove!(item.id, activeProfileId)
                                        }}
                                        className="inline-flex size-5 items-center justify-center rounded-md text-muted-foreground cursor-pointer hover:bg-background/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                      >
                                        <X className="size-3" />
                                      </button>
                                    ) : null}
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      ) : null}

                      {frequentSites.length > 0 ? (
                        <div>
                          <h2 className="mb-2 text-xs font-medium text-muted-foreground">常访与最近</h2>
                          <div className="grid grid-cols-1 gap-2 @min-[28rem]:grid-cols-2 @min-[42rem]:grid-cols-3">
                            {frequentSites.map((item) => {
                              const site = formatBrowserSite(item)
                              return (
                                <div
                                  key={item.id}
                                  className="group relative flex min-w-0 items-stretch rounded-xl border border-border/40 bg-secondary/35 transition-colors hover:bg-secondary/65 motion-reduce:transition-none"
                                >
                                  <button
                                    type="button"
                                    disabled={!site.valid}
                                    title={site.tooltip}
                                    onClick={() => {
                                      if (site.valid) onOpenWebPage?.(item.url, activeProfileId)
                                    }}
                                    className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-3 py-2 pr-[2rem] text-left cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  >
                                    <BrowserFavicon
                                      src={site.valid ? item.favicon : undefined}
                                      className="size-4 shrink-0 text-muted-foreground"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <p className="truncate text-xs font-medium leading-4 text-foreground">
                                        {site.title}
                                      </p>
                                      {site.subtitle ? (
                                        <p className="truncate text-chrome-xs leading-4 text-muted-foreground">
                                          {site.subtitle}
                                        </p>
                                      ) : null}
                                    </div>
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={site.removeLabel}
                                    onClick={(event) => {
                                      event.stopPropagation()
                                      void browserPlatform?.history(item.id, activeProfileId)
                                    }}
                                    className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded-md text-muted-foreground opacity-0 pointer-events-none transition-opacity cursor-pointer hover:bg-background/70 hover:text-foreground group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
                                  >
                                    <X className="size-3" />
                                  </button>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      ) : null}

                      {toolErrors.length > 0 && (
                        <div role="alert" className="mt-3 flex items-start gap-2 text-xs text-destructive">
                          <p className="min-w-0 flex-1 break-words">{toolErrors.join('；')}</p>
                          {onDataRetry && (
                            <button
                              type="button"
                              className="shrink-0 rounded underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              onClick={() => {
                                setOpenError('')
                                onDataRetry?.()
                              }}
                            >
                              重试
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            </aside>
          </div>
        </div>
      </div>
    </div>
  )
}

function HeaderButton({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string
  pressed?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className="flex size-7 shrink-0 items-center justify-center rounded-lg aria-pressed:bg-background/80 aria-pressed:text-foreground text-muted-foreground hover:bg-secondary hover:text-foreground no-drag [&>svg]:size-4"
    >
      {children}
    </button>
  )
}
