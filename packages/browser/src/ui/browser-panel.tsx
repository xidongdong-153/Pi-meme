import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  ChevronDown,
  ChevronUp,
  Code2,
  Download,
  ExternalLink,
  MoreHorizontal,
  MousePointer2,
  Pencil,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Settings,
  SquareDashed,
  Star,
  Trash2,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { Button } from '@pi-meme/ui/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pi-meme/ui/components/ui/dropdown-menu'
import { Switch } from '@pi-meme/ui/components/ui/switch'
import {
  defaultBrowserProfileId,
  type BrowserAnnotation,
  type BrowserCommand,
  type BrowserNavigationEntry,
  type BrowserPlatform,
  type BrowserProfileBucket,
  type BrowserSnapshot,
  type BrowserTab,
  type BrowserTabAgentState,
  type BrowserViewMode,
} from '@pi-meme/contracts/browser'
import type { ThemeColors } from '@pi-meme/contracts/settings'
import { useReducedMotion } from '@pi-meme/ui/lib/use-reduced-motion'
import { BrowserFavicon, BrowserOmnibox } from './browser-omnibox'

export { BrowserFavicon }

const overlayColorKeys = [
  'background',
  'surface',
  'elevated',
  'text',
  'muted',
  'border',
  'accent',
  'accentText',
  'success',
  'error',
] as const

export function BrowserPanel({
  platform,
  tab,
  openTabs = [],
  onSwitchTab,
  annotations,
  editor,
  viewMode = 'split',
  taskTitle,
  agentRunning = false,
  agentState,
  onCleanupAgentTabs,
  agentTabCount = 0,
  onSettings,
  saveError,
  onRetrySave,
}: {
  platform: BrowserPlatform
  tab: BrowserTab
  openTabs?: BrowserTab[]
  onSwitchTab?: (tabId: string) => void
  annotations: BrowserAnnotation[]
  editor?: BrowserAnnotation
  viewMode?: BrowserViewMode
  taskTitle?: string
  agentRunning?: boolean
  agentState?: BrowserTabAgentState
  onCleanupAgentTabs?: () => void
  agentTabCount?: number
  onSettings: (section?: 'general' | 'history' | 'downloads' | 'bookmarks' | 'clear') => void
  saveError?: string
  onRetrySave?: () => void
}) {
  const reducedMotion = useReducedMotion()
  const viewport = useRef<HTMLDivElement>(null)
  const addressInput = useRef<HTMLInputElement>(null)
  const findInput = useRef<HTMLInputElement>(null)
  const navGroupRef = useRef<HTMLDivElement>(null)
  const bookmarkRef = useRef<HTMLDivElement>(null)
  const findText = useRef('')
  const focusFindAfterMenu = useRef(false)
  const longPressTimer = useRef<number | undefined>(undefined)
  const longPressed = useRef(false)
  const currentTab = useRef(tab)
  currentTab.current = tab
  const currentAnnotations = useRef(annotations)
  currentAnnotations.current = annotations
  const currentViewMode = useRef(viewMode)
  currentViewMode.current = viewMode
  const currentAgentMeta = useRef({ owner: tab.owner, taskTitle, running: agentRunning, reducedMotion })
  currentAgentMeta.current = { owner: tab.owner, taskTitle, running: agentRunning, reducedMotion }

  const [snapshot, setSnapshot] = useState<BrowserSnapshot>()
  const [profileBucketState, setProfileBucketState] = useState<{
    profileId: string
    bucket: BrowserProfileBucket
  }>()
  const [address, setAddress] = useState(tab.url === 'about:blank' ? '' : tab.url)
  const [hoverUrl, setHoverUrl] = useState('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<string | null>(null)
  const [finding, setFinding] = useState(false)
  const [query, setQuery] = useState('')
  const [findResult, setFindResult] = useState<{ active: number; matches: number } | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [omniboxOpen, setOmniboxOpen] = useState(false)
  const [bookmarkOpen, setBookmarkOpen] = useState(false)
  const [bookmarkTitle, setBookmarkTitle] = useState('')
  const [bookmarkPinned, setBookmarkPinned] = useState(false)
  const [bookmarkSaving, setBookmarkSaving] = useState(false)
  const [navHistory, setNavHistory] = useState<{
    direction: 'back' | 'forward'
    entries: BrowserNavigationEntry[]
  } | null>(null)
  const [narrow, setNarrow] = useState(false)
  const zoom = tab.zoom ?? 1
  const [menuZoom, setMenuZoom] = useState(zoom)
  const currentZoom = useRef(zoom)
  const zoomRequest = useRef(0)
  const previewRequest = useRef(0)
  const menuRequest = useRef(0)
  const menuPreviewReady = useRef(false)
  const [annotating, setAnnotating] = useState(false)
  const [localAgentActive, setLocalAgentActive] = useState(false)
  const [localAgentLabel, setLocalAgentLabel] = useState('')
  const agentActive = agentState ? agentState.phase === 'active' || agentState.phase === 'thinking' : localAgentActive
  const agentLabel = agentState
    ? agentState.phase === 'idle'
      ? ''
      : agentState.label || agentState.reason || 'Agent 正在控制'
    : localAgentLabel

  const tabProfileId = tab.profileId ?? defaultBrowserProfileId
  const tabProfile = snapshot?.profiles.find((item) => item.id === tabProfileId)
  const showProfileBadge =
    Boolean(tabProfile) && ((snapshot?.profiles.length ?? 0) > 1 || tabProfileId !== defaultBrowserProfileId)
  const resolvedBucket: BrowserProfileBucket =
    profileBucketState?.profileId === tabProfileId
      ? profileBucketState.bucket
      : snapshot?.profileData?.[tabProfileId]
        ? snapshot.profileData[tabProfileId]
        : snapshot && snapshot.activeProfileId === tabProfileId
          ? {
              permissions: snapshot.permissions,
              history: snapshot.history,
              searchQueries: snapshot.searchQueries ?? [],
              downloads: snapshot.downloads,
              bookmarks: snapshot.bookmarks,
            }
          : { permissions: [], history: [], searchQueries: [], downloads: [], bookmarks: [] }
  const existingBookmark = resolvedBucket.bookmarks.find((item) => item.url === tab.url)
  const canBookmark = Boolean(platform.bookmarkSave) && !tab.error && /^https?:\/\//.test(tab.url)
  const recent = resolvedBucket.history.slice(0, 6)
  const activeDownloads = resolvedBucket.downloads.filter((item) => item.state === 'progressing').length

  useEffect(() => {
    if (!menuOpen) {
      currentZoom.current = zoom
      setMenuZoom(zoom)
    }
  }, [menuOpen, zoom])

  useEffect(() => {
    let cancelled = false
    const refresh = () => {
      void platform
        .snapshot()
        .then((value) => {
          if (!cancelled) setSnapshot(value)
        })
        .catch(() => {})
      if (platform.profileData) {
        void platform
          .profileData(tabProfileId)
          .then((bucket) => {
            if (!cancelled) setProfileBucketState({ profileId: bucket.profileId, bucket })
          })
          .catch(() => {})
      }
    }
    refresh()
    const release = platform.onEvent((event) => {
      if (event.type === 'changed') refresh()
    })
    return () => {
      cancelled = true
      release()
    }
  }, [platform, tabProfileId])

  useEffect(() => {
    if (!bookmarkOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (bookmarkRef.current?.contains(event.target as Node | null)) return
      setBookmarkOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setBookmarkOpen(false)
      }
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [bookmarkOpen])

  useEffect(() => setBookmarkOpen(false), [tab.id, tab.url])

  useEffect(() => setAddress(tab.url === 'about:blank' ? '' : tab.url), [tab.url])

  useEffect(() => {
    findText.current = ''
    setQuery('')
    setFindResult(null)
    setFinding(false)
    setHoverUrl('')
    setNavHistory(null)
    void platform.command(tab.id, { type: 'find', text: '' }).catch(() => {})
  }, [platform, tab.id, tab.documentId])

  useEffect(() => {
    if (agentState) return
    let cancelled = false
    setLocalAgentActive(false)
    setLocalAgentLabel('')
    void platform
      .agentState?.(tab.owner, tab.id)
      .then((state) => {
        if (cancelled || !state) return
        setLocalAgentActive(Boolean(state.activity?.active))
        setLocalAgentLabel(state.activity?.active ? state.activity.label || 'Agent 正在控制' : '')
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [platform, tab.owner, tab.id, agentState])

  useEffect(() => {
    if (finding && !menuOpen) {
      findInput.current?.focus()
      findInput.current?.select()
    }
  }, [finding, menuOpen])

  useEffect(() => {
    const element = viewport.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < 380))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const release = platform.onEvent((event) => {
      if (event.type === 'target-url' && event.tabId === tab.id) setHoverUrl(event.url)
      if (event.type === 'annotation-mode' && event.tabId === tab.id) setAnnotating(event.enabled)
      if (event.type === 'agent-activity' && event.owner === tab.owner && event.tabId === tab.id) {
        setLocalAgentActive(event.active)
        setLocalAgentLabel(event.active ? event.label || 'Agent 正在控制' : '')
      }
      if (event.type === 'agent-handoff' && event.owner === tab.owner && event.tabId === tab.id) {
        setLocalAgentActive(false)
        setLocalAgentLabel(event.reason)
      }
      if (event.type === 'agent-handoff-clear' && event.owner === tab.owner && event.tabId === tab.id)
        setLocalAgentLabel('')
      if (event.type === 'find-result' && event.tabId === tab.id && event.text === findText.current)
        setFindResult({ active: event.active, matches: event.matches })
      if (event.type === 'browser-shortcut' && event.tabId === tab.id) {
        if (event.action === 'find') {
          setFinding(true)
          findInput.current?.focus()
          findInput.current?.select()
        } else if (event.action === 'address') {
          addressInput.current?.focus()
          addressInput.current?.select()
        } else {
          setFinding(false)
          findText.current = ''
          setQuery('')
          setFindResult(null)
          void platform.command(tab.id, { type: 'find', text: '' }).catch(() => {})
          void platform.command(tab.id, { type: 'focus' }).catch(() => {})
        }
      }
    })
    return release
  }, [platform, tab.id])

  useEffect(() => {
    if (!navHistory) return
    const onPointerDown = (event: PointerEvent) => {
      if (navGroupRef.current?.contains(event.target as Node | null)) return
      setNavHistory(null)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setNavHistory(null)
      }
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [navHistory])

  const command = async (value: BrowserCommand) => {
    try {
      setError('')
      await platform.command(tab.id, value)
    } catch (cause) {
      setError(String(cause))
    }
  }
  const menuCommand = (value: BrowserCommand) => {
    window.setTimeout(() => void command(value), 200)
  }

  const updatePreview = useCallback(async (image: string | null, request: number) => {
    if (!image) return false
    const loaded = new Image()
    loaded.src = image
    try {
      await loaded.decode()
    } catch {
      return false
    }
    if (previewRequest.current !== request) return false
    setPreview(image)
    return true
  }, [])

  const changeMenuOpen = (open: boolean) => {
    const request = ++menuRequest.current
    if (!open) {
      menuPreviewReady.current = false
      setMenuOpen(false)
      return
    }
    const imageRequest = ++previewRequest.current
    void platform
      .preview(tab.id)
      .then((image) => updatePreview(image, imageRequest))
      .then((ready) => {
        if (menuRequest.current !== request) return
        menuPreviewReady.current = ready
        requestAnimationFrame(() => {
          if (menuRequest.current === request) setMenuOpen(true)
        })
      })
      .catch((cause) => {
        if (menuRequest.current !== request) return
        setError(String(cause))
        setMenuOpen(true)
      })
  }

  const handleOmniboxOpenChange = useCallback(
    (open: boolean) => {
      setOmniboxOpen(open)
      if (!open) return
      const imageRequest = ++previewRequest.current
      void platform
        .preview(tab.id)
        .then((image) => updatePreview(image, imageRequest))
        .catch(() => {})
    },
    [platform, tab.id, updatePreview],
  )

  const openNavHistory = async (direction: 'back' | 'forward') => {
    const imageRequest = ++previewRequest.current
    const [image, stack] = await Promise.all([
      platform.preview(tab.id).catch(() => null),
      platform.navigationHistory(tab.id).catch(() => ({ index: -1, entries: [] })),
    ])
    await updatePreview(image, imageRequest)
    if (stack.index < 0 || !stack.entries.length) return
    const entries =
      direction === 'back' ? stack.entries.slice(0, stack.index).reverse() : stack.entries.slice(stack.index + 1)
    if (entries.length) setNavHistory({ direction, entries })
  }

  const startLongPress = (direction: 'back' | 'forward', enabled: boolean) => {
    longPressed.current = false
    window.clearTimeout(longPressTimer.current)
    if (!enabled) return
    longPressTimer.current = window.setTimeout(() => {
      longPressed.current = true
      void openNavHistory(direction)
    }, 400)
  }

  const cancelLongPress = () => {
    window.clearTimeout(longPressTimer.current)
  }

  const openBookmarkPopover = async () => {
    if (bookmarkOpen) {
      setBookmarkOpen(false)
      return
    }
    const imageRequest = ++previewRequest.current
    void platform
      .preview(tab.id)
      .then((image) => updatePreview(image, imageRequest))
      .catch(() => {})
    setBookmarkTitle(existingBookmark?.title ?? (tab.title && tab.title !== '新网页' ? tab.title : tab.url))
    setBookmarkPinned(Boolean(existingBookmark?.pinned))
    setBookmarkOpen(true)
  }

  const saveCurrentBookmark = async () => {
    if (!platform.bookmarkSave) return
    setBookmarkSaving(true)
    setError('')
    try {
      const next = await platform.bookmarkSave(
        {
          id: existingBookmark?.id,
          title: bookmarkTitle.trim() || tab.title || tab.url,
          url: tab.url,
          favicon: tab.favicon,
          pinned: bookmarkPinned,
        },
        tabProfileId,
      )
      setSnapshot(next)
      if (platform.profileData) {
        const bucket = await platform.profileData(tabProfileId)
        setProfileBucketState({ profileId: bucket.profileId, bucket })
      }
      setBookmarkOpen(false)
    } catch (cause) {
      setError(String(cause))
    } finally {
      setBookmarkSaving(false)
    }
  }

  const removeCurrentBookmark = async () => {
    if (!platform.bookmarkRemove || !existingBookmark) return
    setBookmarkSaving(true)
    setError('')
    try {
      const next = await platform.bookmarkRemove(existingBookmark.id, tabProfileId)
      setSnapshot(next)
      if (platform.profileData) {
        const bucket = await platform.profileData(tabProfileId)
        setProfileBucketState({ profileId: bucket.profileId, bucket })
      }
      setBookmarkOpen(false)
    } catch (cause) {
      setError(String(cause))
    } finally {
      setBookmarkSaving(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    let frame = 0
    let last = ''
    const measure = () => {
      frame = requestAnimationFrame(measure)
      const element = viewport.current
      if (!element || cancelled) return
      const box = element.getBoundingClientRect()
      const blocked = !!document.querySelector(
        '[role="dialog"][data-state="open"], [role="alertdialog"], [data-radix-popper-content-wrapper], [data-browser-popover="open"]',
      )
      const visible = box.width > 0 && box.height > 0 && !element.closest('[inert]') && !document.hidden && !blocked
      const bounds = visible ? { x: box.x, y: box.y, width: box.width, height: box.height } : null
      const root = document.documentElement
      const theme = root.dataset.appearance === 'light' ? 'light' : 'dark'
      let computed: CSSStyleDeclaration | undefined
      const colors = Object.fromEntries(
        overlayColorKeys.map((key) => [
          key,
          root.style.getPropertyValue(`--color-${key}`) ||
            (computed ??= getComputedStyle(root)).getPropertyValue(`--color-${key}`),
        ]),
      ) as ThemeColors
      // 主窗口缩放时 CSS 边界可能不变，像素比只用于触发重新定位。
      const pixelRatio = visible ? window.devicePixelRatio : null
      const next = JSON.stringify([bounds, pixelRatio, theme, colors, currentTab.current.error, currentTab.current.url])
      if (last !== next) {
        last = next
        // 不截图的显隐更新不能使正在生成的缩放预览失效。
        const freezePreview = menuPreviewReady.current || omniboxOpen || bookmarkOpen || Boolean(navHistory)
        const request = !bounds && !freezePreview ? ++previewRequest.current : previewRequest.current
        void platform
          .present(tab.id, bounds, theme, colors, !freezePreview)
          .then((image) => {
            if (!cancelled && image) void updatePreview(image, request)
          })
          .catch((cause) => {
            if (!cancelled) setError(String(cause))
          })
      }
    }
    void platform
      .create(tab.owner, tab.id, tab.url, currentTab.current.profileId)
      .then(() => {
        if (cancelled) return
        frame = requestAnimationFrame(measure)
        void platform.command(tab.id, { type: 'annotation-state' }).catch(() => {})
        void platform.command(tab.id, { type: 'view-mode', mode: currentViewMode.current }).catch(() => {})
        void platform.command(tab.id, { type: 'markers', annotations: currentAnnotations.current }).catch(() => {})
        void platform.command(tab.id, { type: 'agent-meta', ...currentAgentMeta.current }).catch(() => {})
        if (currentTab.current.keepAlive)
          void platform.command(tab.id, { type: 'keep-alive', enabled: true }).catch(() => {})
        if (editor) void platform.command(tab.id, { type: 'annotate', enabled: true })
      })
      .catch((cause) => {
        if (!cancelled) setError(String(cause))
      })
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      void platform.present(tab.id, null).catch(() => {})
    }
  }, [platform, tab.id, tab.owner, omniboxOpen, bookmarkOpen, navHistory, updatePreview])

  useEffect(() => {
    void platform.command(tab.id, { type: 'view-mode', mode: viewMode }).catch(() => {})
  }, [platform, tab.id, viewMode])

  useEffect(() => {
    void platform.command(tab.id, { type: 'markers', annotations }).catch(() => {})
  }, [platform, tab.id, annotations])

  useEffect(() => {
    void platform
      .command(tab.id, { type: 'agent-meta', owner: tab.owner, taskTitle, running: agentRunning, reducedMotion })
      .catch(() => {})
  }, [platform, tab.id, tab.owner, taskTitle, agentRunning, reducedMotion])

  const changeZoom = async (value: number) => {
    const next = Math.round(Math.max(0.25, Math.min(3, value)) * 100) / 100
    const request = ++zoomRequest.current
    const imageRequest = ++previewRequest.current
    currentZoom.current = next
    setMenuZoom(next)
    try {
      setError('')
      await platform.command(tab.id, { type: 'zoom', value: next })
      if (zoomRequest.current !== request) return
      await updatePreview(await platform.preview(tab.id), imageRequest)
    } catch (cause) {
      if (zoomRequest.current !== request) return
      currentZoom.current = currentTab.current.zoom ?? 1
      setMenuZoom(currentZoom.current)
      setError(String(cause))
    }
  }

  const closeFind = () => {
    setFinding(false)
    findText.current = ''
    setQuery('')
    setFindResult(null)
    void command({ type: 'find', text: '' })
    void command({ type: 'focus' })
  }

  const find = (text: string, next = false, forward = true) => {
    findText.current = text
    setQuery(text)
    if (!next) setFindResult(null)
    void command({ type: 'find', text, next, forward })
  }

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.altKey) return
        if (navHistory && event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          setNavHistory(null)
          return
        }
        if ((event.metaKey || event.ctrlKey) && !event.shiftKey) {
          if (event.key.toLowerCase() === 'f') {
            event.preventDefault()
            setFinding(true)
            findInput.current?.focus()
            findInput.current?.select()
          } else if (event.key.toLowerCase() === 'l') {
            event.preventDefault()
            addressInput.current?.focus()
            addressInput.current?.select()
          }
        }
      }}
    >
      <div className="relative flex h-12 shrink-0 items-center gap-1.5 border-b border-border bg-background px-2 no-drag">
        <div ref={navGroupRef} className="relative flex h-8 shrink-0 items-center rounded-full bg-secondary/80 px-0.5">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="后退"
            aria-description="长按或右键查看历史"
            className="rounded-full hover:bg-transparent hover:opacity-75"
            disabled={!tab.canGoBack}
            onPointerDown={() => startLongPress('back', tab.canGoBack)}
            onPointerUp={cancelLongPress}
            onPointerLeave={cancelLongPress}
            onPointerCancel={cancelLongPress}
            onContextMenu={(event) => {
              if (!tab.canGoBack) return
              event.preventDefault()
              void openNavHistory('back')
            }}
            onClick={() => {
              if (longPressed.current) {
                longPressed.current = false
                return
              }
              void command({ type: 'back' })
            }}
          >
            <ArrowLeft className="size-4" />
          </Button>
          <span className={narrow && !tab.canGoForward ? 'hidden' : 'inline-flex'}>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="前进"
              aria-description="长按或右键查看历史"
              className="rounded-full hover:bg-transparent hover:opacity-75"
              disabled={!tab.canGoForward}
              onPointerDown={() => startLongPress('forward', tab.canGoForward)}
              onPointerUp={cancelLongPress}
              onPointerLeave={cancelLongPress}
              onPointerCancel={cancelLongPress}
              onContextMenu={(event) => {
                if (!tab.canGoForward) return
                event.preventDefault()
                void openNavHistory('forward')
              }}
              onClick={() => {
                if (longPressed.current) {
                  longPressed.current = false
                  return
                }
                void command({ type: 'forward' })
              }}
            >
              <ArrowRight className="size-4" />
            </Button>
          </span>
          <span className="mx-0.5 h-4 w-px bg-border" />
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={tab.loading ? '停止加载' : '刷新'}
            className="rounded-full hover:bg-transparent hover:opacity-75"
            onClick={() => void command({ type: tab.loading ? 'stop' : 'reload' })}
          >
            {tab.loading ? <X className="size-3.5" /> : <RefreshCw className="size-3.5" />}
          </Button>

          {navHistory ? (
            <div
              role="menu"
              data-browser-popover="open"
              aria-label={navHistory.direction === 'back' ? '后退历史' : '前进历史'}
              className="absolute left-0 top-10 z-50 max-h-72 w-64 overflow-y-auto rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-xl"
            >
              {navHistory.entries.map((entry) => (
                <button
                  key={`${entry.index}:${entry.url}`}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setNavHistory(null)
                    void command({ type: 'go-to-index', index: entry.index })
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-secondary"
                >
                  <BrowserFavicon className="size-3.5 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-foreground">{entry.title || entry.url}</p>
                    <p className="truncate text-[10px] text-muted-foreground">{entry.url}</p>
                  </div>
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <Button
          size="sm"
          variant="ghost"
          className={`h-8 shrink-0 rounded-full ${narrow ? 'px-2' : 'px-3'} ${annotating ? 'bg-primary/15 text-primary' : 'bg-secondary/80'}`}
          aria-label={agentActive ? 'Agent 控制期间暂不可批注，请先接管' : '选择元素批注'}
          aria-pressed={annotating}
          disabled={tab.url === 'about:blank' || !!tab.error || agentActive}
          title={agentActive ? 'Agent 正在控制网页，请先点击「接管」' : undefined}
          onClick={() => void command({ type: 'annotate', enabled: !annotating })}
        >
          <MousePointer2 className="size-4" />
          {narrow ? null : '批注'}
        </Button>

        {showProfileBadge && tabProfile ? (
          <span
            aria-label={`当前标签配置：${tabProfile.name}`}
            title={`此标签所属配置：${tabProfile.name}（只读）`}
            className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border border-border/60 bg-secondary/50 px-2 text-[11px] text-muted-foreground"
          >
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: tabProfile.color || '#64748b' }}
            />
            {narrow ? null : <span className="max-w-16 truncate">{tabProfile.name}</span>}
          </span>
        ) : null}

        <BrowserOmnibox
          variant="toolbar"
          platform={platform}
          profileId={tabProfileId}
          value={address}
          onChange={setAddress}
          currentUrl={tab.url}
          hoverUrl={hoverUrl}
          fullUrl={snapshot?.settings.fullUrl ?? false}
          zoom={zoom}
          onResetZoom={() => void changeZoom(1)}
          searchEngine={snapshot?.settings.search}
          searchSuggestionsEnabled={snapshot?.settings.searchSuggestions !== false}
          bookmarks={resolvedBucket.bookmarks}
          history={resolvedBucket.history}
          searchQueries={resolvedBucket.searchQueries}
          openTabs={openTabs}
          currentTabId={tab.id}
          placeholder="搜索或输入网址"
          inputRef={addressInput}
          onSubmitUrl={(input) => void command({ type: 'navigate', url: input })}
          onSwitchTab={onSwitchTab}
          onRemoveSearchQuery={(q) => void platform.searchQuery({ remove: q }, tabProfileId)}
          onEscapeToPage={() => void command({ type: 'focus' })}
          onDropdownOpenChange={handleOmniboxOpenChange}
        />

        {canBookmark ? (
          <div ref={bookmarkRef} className="relative shrink-0">
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={existingBookmark ? '编辑或取消收藏书签' : '收藏到书签'}
              aria-expanded={bookmarkOpen}
              aria-pressed={Boolean(existingBookmark)}
              onClick={() => void openBookmarkPopover()}
              className="shrink-0 rounded-full bg-secondary/80"
            >
              <Star
                className={
                  existingBookmark ? 'size-3.5 fill-amber-400 text-amber-400' : 'size-3.5 text-muted-foreground'
                }
              />
            </Button>
            {bookmarkOpen ? (
              <form
                role="dialog"
                aria-label={existingBookmark ? '编辑书签' : '收藏网页'}
                data-browser-popover="open"
                onSubmit={(event) => {
                  event.preventDefault()
                  void saveCurrentBookmark()
                }}
                className="absolute right-0 top-10 z-50 w-72 space-y-3 rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-xl"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium">{existingBookmark ? '编辑书签' : '添加到书签'}</span>
                  {tabProfile ? (
                    <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                      <span
                        aria-hidden="true"
                        className="size-1.5 rounded-full"
                        style={{ backgroundColor: tabProfile.color || '#64748b' }}
                      />
                      {tabProfile.name}
                    </span>
                  ) : null}
                </div>
                <input
                  autoFocus
                  aria-label="书签名称"
                  placeholder="书签名称"
                  value={bookmarkTitle}
                  onChange={(event) => setBookmarkTitle(event.target.value)}
                  className="h-8 w-full rounded-lg border border-border bg-secondary/50 px-2.5 text-xs text-foreground outline-none focus-visible:border-ring"
                />
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span>固定到新标签页</span>
                  <Switch
                    checked={bookmarkPinned}
                    disabled={bookmarkSaving}
                    onChange={setBookmarkPinned}
                    label="固定到新标签页"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  {existingBookmark && platform.bookmarkRemove ? (
                    <Button
                      size="sm"
                      type="button"
                      variant="ghost"
                      disabled={bookmarkSaving}
                      onClick={() => void removeCurrentBookmark()}
                      className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                    >
                      取消收藏
                    </Button>
                  ) : (
                    <span />
                  )}
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      type="button"
                      variant="outline"
                      disabled={bookmarkSaving}
                      onClick={() => setBookmarkOpen(false)}
                      className="h-7 px-2.5 text-xs"
                    >
                      取消
                    </Button>
                    <Button size="sm" type="submit" disabled={bookmarkSaving} className="h-7 px-2.5 text-xs">
                      {existingBookmark ? '保存' : '收藏'}
                    </Button>
                  </div>
                </div>
              </form>
            ) : null}
          </div>
        ) : null}

        {activeDownloads > 0 ? (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={`正在下载 ${activeDownloads} 个文件`}
            onClick={() => onSettings('downloads')}
            className="relative shrink-0 rounded-full bg-secondary/80 text-primary"
          >
            <Download className="size-4 animate-pulse motion-reduce:animate-none" />
            <span className="absolute -right-0.5 -top-0.5 inline-flex size-3.5 items-center justify-center rounded-full bg-primary text-[9px] font-semibold text-primary-foreground tabular-nums">
              {activeDownloads}
            </span>
          </Button>
        ) : null}

        <DropdownMenu open={menuOpen} onOpenChange={changeMenuOpen}>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              className="shrink-0 rounded-full bg-secondary/80"
              aria-label="更多浏览器操作"
            >
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            side="bottom"
            className="w-64"
            onCloseAutoFocus={(event) => {
              if (!focusFindAfterMenu.current) return
              event.preventDefault()
              focusFindAfterMenu.current = false
              if (document.activeElement !== findInput.current) {
                findInput.current?.focus()
                findInput.current?.select()
              }
            }}
          >
            <DropdownMenuItem
              onSelect={() => {
                focusFindAfterMenu.current = true
                setFinding(true)
              }}
            >
              <Search />
              在页面中查找
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <div className="flex items-center justify-between gap-1 px-2.5 py-1.5 text-xs">
              <span>缩放</span>
              <div className="flex items-center rounded-lg border border-border">
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="缩小"
                  disabled={menuZoom <= 0.25}
                  onClick={() => void changeZoom(currentZoom.current - 0.1)}
                >
                  <ZoomOut className="size-3" />
                </Button>
                <button
                  className="min-w-10 text-center tabular-nums"
                  type="button"
                  aria-label={`当前缩放 ${Math.round(menuZoom * 100)}%，重置缩放`}
                  onClick={() => void changeZoom(1)}
                >
                  {Math.round(menuZoom * 100)}%
                </button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="放大"
                  disabled={menuZoom >= 3}
                  onClick={() => void changeZoom(currentZoom.current + 0.1)}
                >
                  <ZoomIn className="size-3" />
                </Button>
              </div>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => menuCommand({ type: 'screenshot' })}>
              <Camera />
              截取屏幕截图
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={agentActive}
              onSelect={() => menuCommand({ type: 'annotate', enabled: true, region: true })}
            >
              <SquareDashed />
              区域批注
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={agentActive || !editor || editor.tabId !== tab.id}
              onSelect={() => {
                if (editor) menuCommand({ type: 'restore-editor', annotation: editor })
              }}
            >
              <Pencil />
              继续未完成批注
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void command({ type: 'keep-alive', enabled: !tab.keepAlive })}>
              {tab.keepAlive ? <PinOff /> : <Pin />}
              {tab.keepAlive ? '取消后台常驻' : '后台常驻运行'}
            </DropdownMenuItem>
            {tab.audible || tab.muted ? (
              <DropdownMenuItem onSelect={() => void command({ type: 'mute', muted: !tab.muted })}>
                {tab.muted ? <Volume2 /> : <VolumeX />}
                {tab.muted ? '取消静音' : '静音此标签'}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={() => menuCommand({ type: 'devtools' })}>
              <Code2 />
              打开 DevTools
            </DropdownMenuItem>
            {onCleanupAgentTabs ? (
              <DropdownMenuItem disabled={agentTabCount === 0} onSelect={onCleanupAgentTabs}>
                <Trash2 />
                {agentTabCount > 0 ? `清理 Agent 临时标签（${agentTabCount}）` : '无可清理的 Agent 标签'}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={() => void command({ type: 'external' })}>
              <ExternalLink />
              在系统浏览器打开
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onSettings('bookmarks')}>书签</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onSettings('downloads')}>下载记录</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onSettings('history')}>历史记录</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onSettings('clear')}>清理浏览数据</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onSettings('general')}>
              <Settings />
              浏览器设置
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {tab.loading ? (
          <div
            role="progressbar"
            aria-label="网页正在加载"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden bg-primary/15"
          >
            <div className="h-full w-2/5 animate-pulse rounded-full bg-primary motion-reduce:w-full motion-reduce:animate-none" />
          </div>
        ) : null}
      </div>

      {finding ? (
        <div
          role="search"
          aria-label="页内查找"
          className="flex h-11 shrink-0 items-center gap-1 border-b border-border bg-background px-2 no-drag"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.stopPropagation()
              closeFind()
            }
          }}
        >
          <Search className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            ref={findInput}
            aria-label="在页面中查找"
            placeholder="在页面中查找"
            value={query}
            maxLength={1000}
            className="h-8 min-w-0 flex-1 rounded-md bg-secondary/80 px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
            onChange={(event) => find(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                if (query) find(query, true, !event.shiftKey)
              }
            }}
          />
          <span
            role="status"
            className={`shrink-0 text-xs tabular-nums ${query && findResult?.matches === 0 ? 'text-destructive' : 'text-muted-foreground'}`}
          >
            {!query
              ? ''
              : !findResult
                ? '查找中…'
                : findResult.matches
                  ? `${findResult.active}/${findResult.matches}`
                  : '无匹配'}
          </span>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="上一个匹配"
            aria-keyshortcuts="Shift+Enter"
            disabled={!query || !findResult?.matches}
            onClick={() => find(query, true, false)}
          >
            <ChevronUp className="size-3.5" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="下一个匹配"
            aria-keyshortcuts="Enter"
            disabled={!query || !findResult?.matches}
            onClick={() => find(query, true)}
          >
            <ChevronDown className="size-3.5" />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label="关闭查找" aria-keyshortcuts="Escape" onClick={closeFind}>
            <X className="size-3.5" />
          </Button>
        </div>
      ) : null}

      {saveError ? (
        <div role="alert" className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-destructive">
          <span>{saveError}</span>
          <Button size="sm" variant="outline" onClick={onRetrySave}>
            重试保存
          </Button>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="shrink-0 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      ) : null}

      <span role="status" aria-live="polite" className="sr-only">
        {agentLabel}
      </span>

      <div ref={viewport} className="relative min-h-0 flex-1 bg-background">
        {preview && !tab.error && tab.url !== 'about:blank' ? (
          <img alt="网页预览" src={preview} className="pointer-events-none absolute inset-0 size-full object-fill" />
        ) : null}
        {tab.error ? (
          <div className="flex h-full flex-col items-center justify-center p-6">
            <div className="w-full max-w-sm rounded-2xl border border-border/60 bg-card/80 p-6 text-center shadow-sm">
              <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                <AlertCircle className="size-5" />
              </div>
              <h3 className="text-sm font-medium text-foreground">无法访问此页面</h3>
              <p role="alert" className="mt-1.5 break-all text-xs leading-relaxed text-muted-foreground">
                {tab.error}
              </p>
              <div className="mt-5 flex items-center justify-center gap-2">
                <Button size="sm" variant="default" onClick={() => void command({ type: 'reload' })}>
                  <RefreshCw className="size-3.5" />
                  重新加载
                </Button>
                {/^https?:/.test(tab.url) ? (
                  <Button size="sm" variant="outline" onClick={() => void command({ type: 'external' })}>
                    <ExternalLink className="size-3.5" />
                    在系统浏览器打开
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        ) : tab.url === 'about:blank' ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-muted-foreground">
            <Search className="size-9" />
            <p className="text-sm">输入网址，开始浏览</p>
            <p className="text-xs">选中网页元素后，可添加批注并加入当前对话。</p>
            {recent.length ? (
              <div className="mt-4 w-full max-w-md space-y-2 text-left">
                <h3 className="text-xs">最近访问</h3>
                {recent.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-description={item.title ? item.url : undefined}
                    onClick={() => void command({ type: 'navigate', url: item.url })}
                    className="flex w-full items-center gap-2 truncate rounded-lg bg-secondary/50 px-3 py-2 text-left text-xs hover:bg-secondary"
                  >
                    <BrowserFavicon src={item.favicon} className="size-3.5" />
                    <span className="truncate">{item.title || item.url}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
