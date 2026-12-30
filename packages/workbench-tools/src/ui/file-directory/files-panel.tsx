import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import {
  AlertTriangle,
  ChevronRight,
  ChevronsDownUp,
  FilePlus,
  FolderPlus,
  LocateFixed,
  MoreHorizontal,
  PanelLeft,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import type { FileEntry, ProjectRef, SessionRef, WorkspaceRef } from '@pi-meme/contracts/app-host'
import type { FileCodeReference, FileSelectionInput } from '@pi-meme/contracts/file-references'
import { Button } from '@pi-meme/ui/components/ui/button'
import { CrossfadeText } from '@pi-meme/ui/components/crossfade-text'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pi-meme/ui/components/ui/dropdown-menu'
import { Input } from '@pi-meme/ui/components/ui/input'
import { FileIcon } from '@pi-meme/ui/components/file-icon'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@pi-meme/ui/components/ui/dialog'
import { cn } from '@pi-meme/ui/lib/utils'
import { FileQuickOpen } from './file-quick-open'
import { ancestorDirectories, tabDirty, workspaceRootKey, type FileStore } from './file-store'
import { groupById, otherGroupId, type GroupId } from './file-groups'
import { FileGroupPane } from './file-group-pane'
import { PreviewGroupSplit } from './preview-group-split'
import {
  absoluteFilePath,
  FileListPathMenu,
  type FileNodeKind,
  type FilePathFormat,
  writePathToClipboard,
} from './file-path-menu'
import { MAX_TREE_WIDTH, MIN_TREE_WIDTH } from './file-workspace-storage'

export type { FileSelectionInput }

export type FilesPanelTarget = {
  hostId: string
  project?: ProjectRef
  session?: SessionRef
}

export type FilesPanelProps = {
  target: FilesPanelTarget
  store: FileStore
  cwd: string
  visible?: boolean
  mobile?: boolean
  fullWidth?: boolean
  fileReferences?: readonly FileCodeReference[]
  onRequestExitFullWidth?: () => void
  onQuoteToComposer?: (references: FileSelectionInput[]) => void
  onAskSideChat?: (references: FileSelectionInput[]) => void
  onOpenExternalFile?: (relativePath: string) => void | Promise<void>
  /** 请求外层右侧栏加宽到指定像素（用于左右分屏空间不足时自动扩宽）。 */
  onRequestExpandRight?: (targetOuterWidth: number) => void
}

export function FilesPanel({
  store,
  target,
  cwd,
  visible = true,
  mobile = false,
  fullWidth = false,
  fileReferences,
  onRequestExitFullWidth,
  onQuoteToComposer,
  onAskSideChat,
  onOpenExternalFile,
  onRequestExpandRight,
}: FilesPanelProps) {
  const hostId = target.session?.hostId ?? target.project?.hostId ?? target.hostId
  const sessionId = target.session?.sessionId
  const projectId = target.project?.projectId
  const root = useMemo(
    () => (sessionId ? { hostId, sessionId } : projectId ? { hostId, projectId } : undefined),
    [hostId, sessionId, projectId],
  )
  if (!root) return <p className="p-4 text-chrome-base text-muted-foreground">请选择项目或会话。</p>
  return (
    <Browser
      key={workspaceRootKey(root)}
      store={store}
      root={root}
      cwd={cwd}
      visible={visible}
      mobile={mobile}
      fullWidth={fullWidth}
      fileReferences={fileReferences}
      onRequestExitFullWidth={onRequestExitFullWidth}
      onQuoteToComposer={onQuoteToComposer}
      onAskSideChat={onAskSideChat}
      onOpenExternalFile={onOpenExternalFile}
      onRequestExpandRight={onRequestExpandRight}
    />
  )
}

function baseName(path: string): string {
  const index = path.lastIndexOf('/')
  return index >= 0 ? path.slice(index + 1) : path
}

function isInsideInteractiveOverlayLocal(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return Boolean(
    target.closest('[role="dialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]'),
  )
}

export type TreeDecoration = {
  activePath: string
  expandedSet: Set<string>
  openPathSet: Set<string>
  dirtyPathSet: Set<string>
  deletedPathSet: Set<string>
  conflictPathSet: Set<string>
  openAncestorSet: Set<string>
  dirtyAncestorSet: Set<string>
  conflictAncestorSet: Set<string>
}

function fileItemAriaLabel(
  path: string,
  opts: { isActive: boolean; isOpen: boolean; isDirty: boolean; isDeleted: boolean; isConflict: boolean },
): string {
  const tags: string[] = []
  if (opts.isConflict) tags.push('外部冲突')
  if (opts.isDirty) tags.push('未保存')
  if (opts.isDeleted) tags.push('磁盘已删除')
  if (opts.isOpen && !opts.isActive) tags.push('已打开')
  return `打开文件：${path}${tags.length ? `（${tags.join('，')}）` : ''}`
}

function directoryItemAriaLabel(
  path: string,
  expanded: boolean,
  opts: { hasConflictDescendant: boolean; hasDirtyDescendant: boolean; hasOpenDescendant: boolean },
): string {
  const tags: string[] = []
  if (!expanded) {
    if (opts.hasConflictDescendant) tags.push('含冲突文件')
    if (opts.hasDirtyDescendant) tags.push('含未保存文件')
    if (opts.hasOpenDescendant) tags.push('含已打开文件')
  }
  return `目录：${path}${tags.length ? `（${tags.join('，')}）` : ''}`
}

function FileTreeStatusIndicator({
  isConflict,
  isDirty,
  isOpen,
  isActive,
}: {
  isConflict: boolean
  isDirty: boolean
  isOpen: boolean
  isActive: boolean
}) {
  if (isConflict) {
    return <AlertTriangle aria-hidden="true" className="size-3 shrink-0 text-primary" />
  }
  if (isDirty) {
    return <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-primary" />
  }
  if (isOpen && !isActive) {
    return <span aria-hidden="true" className="size-1 shrink-0 rounded-full bg-muted-foreground/55" />
  }
  return null
}

function FolderAggregateIndicator({
  hasConflict,
  hasDirty,
  hasOpen,
}: {
  hasConflict: boolean
  hasDirty: boolean
  hasOpen: boolean
}) {
  if (hasConflict) {
    return <AlertTriangle aria-hidden="true" className="size-3 shrink-0 text-primary" />
  }
  if (hasDirty) {
    return <span aria-hidden="true" className="size-[5px] shrink-0 rounded-full bg-primary" />
  }
  if (hasOpen) {
    return <span aria-hidden="true" className="size-1 shrink-0 rounded-full bg-muted-foreground/45" />
  }
  return null
}

function scrollTreeNodeIntoView(treeEl: HTMLElement | null, targetPath: string): void {
  if (!treeEl) return
  const buttons = treeEl.querySelectorAll<HTMLElement>('[data-file-path]')
  for (const button of buttons) {
    if (button.dataset.filePath === targetPath) {
      button.scrollIntoView({ block: 'nearest' })
      break
    }
  }
}

function scheduleScrollToFile(
  treeElRef: { current: HTMLElement | null },
  targetPath: string,
  isCancelled: () => boolean,
): () => void {
  let rafId = 0
  let timerId: ReturnType<typeof setTimeout> | undefined
  rafId = requestAnimationFrame(() => {
    rafId = 0
    if (isCancelled()) return
    scrollTreeNodeIntoView(treeElRef.current, targetPath)
  })
  const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (!reducedMotion) {
    timerId = setTimeout(() => {
      timerId = undefined
      if (isCancelled()) return
      scrollTreeNodeIntoView(treeElRef.current, targetPath)
    }, 220)
  }
  return () => {
    if (rafId) cancelAnimationFrame(rafId)
    if (timerId !== undefined) clearTimeout(timerId)
  }
}

type CrudDialogState =
  | { kind: 'create'; entryKind: FileNodeKind; parentDir: string }
  | { kind: 'rename'; path: string; entryKind: FileNodeKind }
  | { kind: 'delete'; path: string; entryKind: FileNodeKind }

/** 主动拆分所需的预览区最小可用宽度（px），不含目录树宽度。 */
const SPLIT_MIN_AVAILABLE_WIDTH = 480
/** 单次拆分尝试的宽限期（等待外层右侧栏展开动画完成），超时仍不足则拒绝并提示。 */
const SPLIT_EXPAND_GRACE_MS = 450

type PendingCloseRequest = { kind: 'tabs'; groupId: GroupId; paths: string[] } | { kind: 'close-right-group' }

function Browser({
  store,
  root,
  cwd,
  visible,
  mobile,
  fullWidth,
  fileReferences,
  onRequestExitFullWidth,
  onQuoteToComposer,
  onAskSideChat,
  onOpenExternalFile,
  onRequestExpandRight,
}: {
  store: FileStore
  root: WorkspaceRef
  cwd: string
  visible: boolean
  mobile: boolean
  fullWidth: boolean
  fileReferences?: readonly FileCodeReference[]
  onRequestExitFullWidth?: () => void
  onQuoteToComposer?: (references: FileSelectionInput[]) => void
  onAskSideChat?: (references: FileSelectionInput[]) => void
  onOpenExternalFile?: (relativePath: string) => void | Promise<void>
  onRequestExpandRight?: (targetOuterWidth: number) => void
}) {
  const state = useSyncExternalStore(store.subscribe, () => store.state(root))
  const panelRef = useRef<HTMLElement>(null)
  const treeRef = useRef<HTMLElement>(null)
  const treeSearchInputRef = useRef<HTMLInputElement>(null)
  const workbenchRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; width: number } | null>(null)
  const splitRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const findClosersRef = useRef(new Map<GroupId, (opts?: { restoreFocus?: boolean }) => void>())
  const findOpenersRef = useRef(new Map<GroupId, () => void>())

  const [containerWidth, setContainerWidth] = useState(0)
  const [resizing, setResizing] = useState(false)
  const [splitCollapsed, setSplitCollapsed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [pendingClose, setPendingClose] = useState<PendingCloseRequest>()
  const [closingSaveBusy, setClosingSaveBusy] = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)
  const [crudDialog, setCrudDialog] = useState<CrudDialogState>()
  const [crudInput, setCrudInput] = useState('')
  const [crudError, setCrudError] = useState('')
  const [crudBusy, setCrudBusy] = useState(false)
  const prevTreeShownRef = useRef(false)
  const lastAutoRevealedPathRef = useRef('')
  const suppressNextAutoRevealRef = useRef(false)
  const revealCancelRef = useRef<(() => void) | null>(null)

  useEffect(() => () => revealCancelRef.current?.(), [])
  useEffect(
    () => () => {
      if (splitRetryTimerRef.current) clearTimeout(splitRetryTimerRef.current)
    },
    [],
  )

  useEffect(() => {
    const el = panelRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      setContainerWidth(Math.round(entries[0]?.contentRect.width ?? 0))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const narrowTree = mobile || (containerWidth > 0 && containerWidth < 640)
  const isSearching = Boolean(state.query.trim())
  const treeShown = visible && !state.treeHidden && (!narrowTree || drawerOpen) && !isSearching
  const splitActive = state.groups.length === 2

  const tabFlagsKey = state.tabs
    .map((tab) => `${tab.path}\0${tabDirty(tab) ? 1 : 0}${tab.deletedOnDisk ? 1 : 0}${tab.externalConflict ? 1 : 0}`)
    .join('\n')

  const decoration = useMemo<TreeDecoration>(() => {
    const expandedSet = new Set(state.expanded)
    const openPathSet = new Set<string>()
    const dirtyPathSet = new Set<string>()
    const deletedPathSet = new Set<string>()
    const conflictPathSet = new Set<string>()
    const openAncestorSet = new Set<string>()
    const dirtyAncestorSet = new Set<string>()
    const conflictAncestorSet = new Set<string>()

    if (tabFlagsKey) {
      for (const row of tabFlagsKey.split('\n')) {
        const sep = row.indexOf('\0')
        if (sep < 0) continue
        const path = row.slice(0, sep)
        const flags = row.slice(sep + 1)
        const isDirty = flags[0] === '1'
        const isDeleted = flags[1] === '1'
        const hasConflict = flags[2] === '1'

        openPathSet.add(path)
        if (isDirty) dirtyPathSet.add(path)
        if (isDeleted) deletedPathSet.add(path)
        if (hasConflict) conflictPathSet.add(path)

        for (const dir of ancestorDirectories(path)) {
          openAncestorSet.add(dir)
          if (isDirty) dirtyAncestorSet.add(dir)
          if (hasConflict) conflictAncestorSet.add(dir)
        }
      }
    }

    return {
      activePath: state.activePath,
      expandedSet,
      openPathSet,
      dirtyPathSet,
      deletedPathSet,
      conflictPathSet,
      openAncestorSet,
      dirtyAncestorSet,
      conflictAncestorSet,
    }
  }, [state.activePath, state.expanded, tabFlagsKey])

  // Close narrow drawer automatically if panel grows wide.
  useEffect(() => {
    if (!narrowTree && drawerOpen) setDrawerOpen(false)
  }, [narrowTree, drawerOpen])

  // Load root directory & ensure restored active tabs (both groups) are loaded lazily.
  useEffect(() => {
    void store.loadDirectory(root)
    void store.ensureActiveLoaded(root)
    void store.ensureGroupActiveLoaded(root, 'right')
  }, [store, root])

  // Auto-reveal active tab in directory tree without stealing keyboard focus.
  useEffect(() => {
    const becameShown = treeShown && !prevTreeShownRef.current
    prevTreeShownRef.current = treeShown

    if (!treeShown) return
    if (suppressNextAutoRevealRef.current) {
      suppressNextAutoRevealRef.current = false
      return
    }
    const activePath = state.activePath
    if (!activePath) {
      lastAutoRevealedPathRef.current = ''
      return
    }
    const doc = state.tabs.find((tab) => tab.path === activePath)
    if (doc?.deletedOnDisk) return
    if (!becameShown && lastAutoRevealedPathRef.current === activePath) return

    lastAutoRevealedPathRef.current = activePath
    revealCancelRef.current?.()
    let cancelled = false
    let cancelScroll: (() => void) | undefined
    revealCancelRef.current = () => {
      cancelled = true
      cancelScroll?.()
    }

    void store.revealInTree(root, activePath).then(() => {
      if (cancelled) return
      cancelScroll = scheduleScrollToFile(treeRef, activePath, () => cancelled)
    })

    return () => {
      cancelled = true
      cancelScroll?.()
    }
  }, [store, root, treeShown, state.activePath, state.tabs])

  // Debounced filename search.
  useEffect(() => {
    const timer = setTimeout(() => {
      void store.search(root, state.query)
    }, 250)
    return () => clearTimeout(timer)
  }, [store, root, state.query])

  useEffect(() => {
    if (!actionError) return
    const timer = setTimeout(setActionError, 5000, '')
    return () => clearTimeout(timer)
  }, [actionError])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(setNotice, 3500, '')
    return () => clearTimeout(timer)
  }, [notice])

  const showNotice = useCallback((message: string) => setNotice(message), [])

  /** 预览可用宽度 = 右侧工作台总宽（不含目录树）。 */
  const availablePreviewWidth = useCallback(() => {
    const el = workbenchRef.current ?? panelRef.current
    if (!el) return 0
    return Math.round(el.getBoundingClientRect().width)
  }, [])

  /** 尝试向右拆分（或检查当前分屏可用空间）；空间不足时优先请求外层右侧栏加宽，宽限后仍不足则拒绝。 */
  const trySplitRight = useCallback(
    (initialPath?: string, onSplit?: () => void): boolean => {
      if (mobile) {
        showNotice('移动端模式下不支持左右分屏')
        return false
      }
      const current = store.state(root)
      if (current.groups.length === 2) {
        if (onSplit) {
          onSplit()
        } else {
          store.setActiveGroup(root, 'right')
          if (initialPath) void store.openFileInGroup(root, 'right', initialPath, { targetGroup: 'right' })
        }
        return true
      }

      const executeSplit = () => {
        if (onSplit) {
          onSplit()
        } else {
          store.splitRight(root, { initialPath })
        }
      }

      const measure = () => {
        const el = workbenchRef.current
        return el ? Math.round(el.getBoundingClientRect().width) : availablePreviewWidth()
      }
      let avail = measure()
      // 若尚未测量到 DOM 尺寸，用面板宽度扣除目录树估算
      if (avail <= 0) {
        const panelW = panelRef.current?.getBoundingClientRect().width ?? containerWidth
        avail = Math.round(panelW - (!narrowTree && !current.treeHidden ? current.treeWidth : 0))
      }

      if (avail >= SPLIT_MIN_AVAILABLE_WIDTH) {
        executeSplit()
        return true
      }

      // 先收起左侧目录树释放空间（仅当目录树占宽明显且收起后即可满足时，作为温和退让；默认优先请求外层加宽）
      const treeWidthNow = !narrowTree && !current.treeHidden ? current.treeWidth : 0
      if (onRequestExpandRight) {
        const outerEl = panelRef.current
        // 外层目标宽度 = 当前外层宽度 + 缺口 + 余量
        const deficit = SPLIT_MIN_AVAILABLE_WIDTH - avail + 40
        const targetOuter = Math.round((outerEl?.getBoundingClientRect().width ?? containerWidth) + deficit)
        onRequestExpandRight(targetOuter)
        if (splitRetryTimerRef.current) clearTimeout(splitRetryTimerRef.current)
        splitRetryTimerRef.current = setTimeout(() => {
          splitRetryTimerRef.current = null
          const afterState = store.state(root)
          const afterEl = workbenchRef.current
          const afterAvail = afterEl
            ? Math.round(afterEl.getBoundingClientRect().width)
            : (panelRef.current?.getBoundingClientRect().width ?? containerWidth) -
              (!narrowTree && !afterState.treeHidden ? afterState.treeWidth : 0)
          if (afterAvail >= SPLIT_MIN_AVAILABLE_WIDTH) {
            executeSplit()
          } else if (
            !narrowTree &&
            !afterState.treeHidden &&
            afterAvail + afterState.treeWidth >= SPLIT_MIN_AVAILABLE_WIDTH
          ) {
            store.setTreeHidden(root, true)
            executeSplit()
          } else {
            showNotice('面板宽度过窄，无法左右分屏。请拉宽右侧栏或收起左侧目录后重试。')
          }
        }, SPLIT_EXPAND_GRACE_MS)
        showNotice('正在加宽右侧栏以容纳左右分屏…')
        return false
      }

      // 无外层加宽回调（如嵌入式全宽面板）：若收起目录树可满足，临时收起目录树再拆
      if (treeWidthNow > 0 && avail + treeWidthNow >= SPLIT_MIN_AVAILABLE_WIDTH) {
        store.setTreeHidden(root, true)
        executeSplit()
        return true
      }

      showNotice('面板宽度过窄，无法左右分屏。请拉宽右侧面板后重试。')
      return false
    },
    [mobile, narrowTree, availablePreviewWidth, onRequestExpandRight, containerWidth, store, root, showNotice],
  )

  const handleSplitRightShortcut = useCallback(() => {
    const current = store.state(root)
    if (current.groups.length === 2) {
      // 已拆分时 Mod+\ 切换活动组
      store.setActiveGroup(root, otherGroupId(current.activeGroupId))
      return
    }
    const active = current.activePath
    trySplitRight(active || undefined)
  }, [store, root, trySplitRight])

  const handleRequestCloseGroup = useCallback(
    (groupId: GroupId) => {
      if (groupId === 'left') return
      const current = store.state(root)
      const right = groupById(current.groups, 'right')
      if (!right) return
      const paths = right.tabs.map((tab) => tab.path)
      const needConfirm = store.dirtyPathsRequiringConfirmation(root, 'right', paths)
      if (needConfirm.length > 0) {
        setPendingClose({ kind: 'close-right-group' })
      } else {
        store.closeRightGroup(root)
      }
    },
    [store, root],
  )

  const handleRequestCloseTabs = useCallback(
    (groupId: GroupId, paths: string[]) => {
      if (!paths.length) return
      // 若关闭的是当前组最后一个标签且存在右组，会先触发自动收起/合并，同样按全局引用归零计算 dirty 确认
      const dirtyPaths = store.dirtyPathsRequiringConfirmation(root, groupId, paths)
      if (dirtyPaths.length > 0) {
        setPendingClose({ kind: 'tabs', groupId, paths })
      } else {
        store.closeTabsInGroup(root, groupId, paths)
      }
    },
    [store, root],
  )

  const pendingClosePaths = useMemo<string[]>(() => {
    if (!pendingClose) return []
    if (pendingClose.kind === 'close-right-group') {
      const right = groupById(store.state(root).groups, 'right')
      return right ? right.tabs.map((tab) => tab.path) : []
    }
    return pendingClose.paths
  }, [pendingClose, store, root, state])

  const pendingCloseGroupId: GroupId = pendingClose?.kind === 'tabs' ? pendingClose.groupId : 'right'
  const pendingDirtyTabs = useMemo(() => {
    if (!pendingClose) return []
    const current = store.state(root)
    const dirtySet = new Set(store.dirtyPathsRequiringConfirmation(root, pendingCloseGroupId, pendingClosePaths))
    return current.tabs.filter((tab) => dirtySet.has(tab.path) && tabDirty(tab))
  }, [pendingClose, store, root, pendingCloseGroupId, pendingClosePaths, state])

  const executePendingClose = useCallback(() => {
    if (!pendingClose) return
    if (pendingClose.kind === 'close-right-group') store.closeRightGroup(root)
    else store.closeTabsInGroup(root, pendingClose.groupId, pendingClose.paths)
    setPendingClose(undefined)
  }, [pendingClose, store, root])

  const copyPath = useCallback(
    async (path: string, format: FilePathFormat) => {
      try {
        await writePathToClipboard(format === 'absolute' ? absoluteFilePath(cwd, path) : path)
      } catch {
        setActionError('复制失败，请检查剪贴板权限后重试。')
      }
    },
    [cwd],
  )

  const handleOpenExternal = useCallback(
    (relativePath: string) => {
      if (!onOpenExternalFile) return
      void Promise.resolve(onOpenExternalFile(relativePath)).catch((cause) => {
        setActionError(`外部应用打开失败：${cause instanceof Error ? cause.message : String(cause)}`)
      })
    },
    [onOpenExternalFile],
  )

  const openTreeFile = useCallback(
    (path: string, activate = true, targetGroup?: 'active' | 'other' | GroupId) => {
      void store.openFile(root, path, { activate, ...(targetGroup ? { targetGroup } : {}) })
      if (activate && narrowTree) setDrawerOpen(false)
    },
    [store, root, narrowTree],
  )

  const handleCloseTabFromTree = useCallback(
    (path: string) => {
      const current = store.state(root)
      const activeGroup = groupById(current.groups, current.activeGroupId)
      if (activeGroup?.tabs.some((tab) => tab.path === path)) {
        handleRequestCloseTabs(activeGroup.id, [path])
        return
      }
      const containingGroup = current.groups.find((group) => group.tabs.some((tab) => tab.path === path))
      if (containingGroup) {
        handleRequestCloseTabs(containingGroup.id, [path])
      }
    },
    [store, root, handleRequestCloseTabs],
  )

  const handleTreeItemClick = useCallback(
    (event: ReactMouseEvent, path: string) => {
      if (event.altKey && !mobile) {
        event.preventDefault()
        trySplitRight(path, () => {
          void store.openFile(root, path, { targetGroup: 'right', pinned: true })
        })
      } else {
        void store.openFile(root, path, { pinned: true, targetGroup: 'active' })
      }
    },
    [mobile, trySplitRight, store, root],
  )

  const handleOpenInRightFromMenu = useCallback(
    (path: string) => {
      trySplitRight(path, () => {
        void store.openFile(root, path, { targetGroup: 'right', pinned: true })
      })
    },
    [trySplitRight, store, root],
  )

  const handleOpenInOtherGroupFromMenu = useCallback(
    (path: string) => {
      trySplitRight(path, () => {
        void store.openFile(root, path, { targetGroup: 'other', pinned: true })
      })
    },
    [trySplitRight, store, root],
  )

  const handleToggleDirectory = useCallback(
    (path: string) => {
      store.toggleDirectory(root, path)
    },
    [store, root],
  )

  const handleRevealInTree = useCallback(
    (path: string) => {
      if (!path) return
      const current = store.state(root)
      if (current.tabs.find((tab) => tab.path === path)?.deletedOnDisk) return
      if (!treeShown && visible) suppressNextAutoRevealRef.current = true
      if (narrowTree) setDrawerOpen(true)
      else if (current.treeHidden) store.setTreeHidden(root, false)
      if (current.query) store.update(root, { query: '' })
      lastAutoRevealedPathRef.current = path
      revealCancelRef.current?.()
      let cancelled = false
      let cancelScroll: (() => void) | undefined
      revealCancelRef.current = () => {
        cancelled = true
        cancelScroll?.()
      }
      void store.revealInTree(root, path).then(() => {
        if (cancelled) return
        cancelScroll = scheduleScrollToFile(treeRef, path, () => cancelled)
      })
    },
    [store, root, narrowTree, treeShown, visible],
  )

  // Focus active group's editor / find target when switching groups via shortcut
  const focusGroupContainer = useCallback((groupId: GroupId) => {
    const el = panelRef.current?.querySelector<HTMLElement>(`[data-editor-group="${groupId}"]`)
    if (!el) return
    const cm = el.querySelector<HTMLElement>('.cm-content')
    if (cm) {
      cm.focus({ preventScroll: true })
      if (el.contains(document.activeElement)) return
    }
    const scrollable = el.querySelector<HTMLElement>('[data-markdown-content], .markdown-body')
    if (scrollable) {
      scrollable.focus?.({ preventScroll: true })
      if (el.contains(document.activeElement)) return
    }
    el.setAttribute('tabindex', '-1')
    el.focus({ preventScroll: true })
  }, [])

  const handleRegisterFindCloser = useCallback(
    (groupId: GroupId, close: (opts?: { restoreFocus?: boolean }) => void) => {
      findClosersRef.current.set(groupId, close)
    },
    [],
  )

  const handleRegisterFindOpener = useCallback((groupId: GroupId, open: () => void) => {
    findOpenersRef.current.set(groupId, open)
  }, [])

  // Scoped keyboard shortcuts on the panel container (runs before outer <aside> onKeyDown).
  // Intentionally does NOT bind Cmd/Ctrl+W to avoid conflicting with browser/Electron close tab/window.
  const handlePanelKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      if (!visible) return
      if (isComposingEvent(event.nativeEvent)) return
      const mod = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()
      const current = store.state(root)
      const gid = current.activeGroupId
      const activeGroup = groupById(current.groups, gid)

      // F6 在左右编辑器组间循环切换
      if (event.key === 'F6' && !mod && !event.altKey && !event.shiftKey) {
        if (current.groups.length === 2) {
          event.preventDefault()
          event.stopPropagation()
          const next = otherGroupId(gid)
          store.setActiveGroup(root, next)
          focusGroupContainer(next)
        }
        return
      }

      // Mod+\ ：未拆分时向右拆分当前活动文件；已拆分时切换活动组
      if (mod && !event.shiftKey && !event.altKey && (event.key === '\\' || event.code === 'Backslash')) {
        event.preventDefault()
        event.stopPropagation()
        handleSplitRightShortcut()
        return
      }

      // Mod+Alt+ArrowLeft / ArrowRight：切换活动编辑器组（不含 Shift，避让非 Mac 跨组移动快捷键）
      if (mod && event.altKey && !event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        if (current.groups.length === 2) {
          event.preventDefault()
          event.stopPropagation()
          const next: GroupId = event.key === 'ArrowLeft' ? 'left' : 'right'
          store.setActiveGroup(root, next)
          focusGroupContainer(next)
          return
        }
      }

      if (mod && !event.shiftKey && !event.altKey && key === 's') {
        event.preventDefault()
        event.stopPropagation()
        const activePath = activeGroup?.activePath
        if (activePath && store.canWrite(current, activePath)) void store.saveTab(root, activePath)
        return
      }

      if (mod && key === 'p' && !event.shiftKey && !event.altKey) {
        event.preventDefault()
        event.stopPropagation()
        setQuickOpen(true)
        return
      }

      if (mod && !event.shiftKey && !event.altKey && key === 'f') {
        if (isInsideInteractiveOverlayLocal(event.target) || isInsideInteractiveOverlayLocal(document.activeElement))
          return
        if (event.target === treeSearchInputRef.current) {
          event.preventDefault()
          event.stopPropagation()
          treeSearchInputRef.current?.select()
          return
        }
        const activePath = activeGroup?.activePath
        const activeDoc = activePath ? current.tabs.find((tab) => tab.path === activePath) : undefined
        const isText = activeDoc?.preview?.kind === 'text'
        if (isText) {
          event.preventDefault()
          event.stopPropagation()
          findOpenersRef.current.get(gid)?.()
          return
        }
        if (store.capabilities?.fileOperations?.includes('search') && treeSearchInputRef.current) {
          event.preventDefault()
          event.stopPropagation()
          treeSearchInputRef.current.focus()
          treeSearchInputRef.current.select()
        }
        return
      }

      if (event.altKey && !mod && !event.shiftKey && event.key === 'ArrowLeft') {
        if (store.canGoBack(current, gid)) {
          event.preventDefault()
          event.stopPropagation()
          void store.goBack(root, gid)
        }
        return
      }

      if (event.altKey && !mod && !event.shiftKey && event.key === 'ArrowRight') {
        if (store.canGoForward(current, gid)) {
          event.preventDefault()
          event.stopPropagation()
          void store.goForward(root, gid)
        }
        return
      }

      if (event.key === 'Escape') {
        if (event.defaultPrevented) return
        if (pendingClose !== undefined || quickOpen || crudDialog !== undefined) return
        if (isInsideInteractiveOverlayLocal(event.target) || isInsideInteractiveOverlayLocal(document.activeElement))
          return

        // 仅关闭当前活动组的查找条
        const closer = findClosersRef.current.get(gid)
        closer?.({ restoreFocus: true })

        if (narrowTree && drawerOpen) {
          event.preventDefault()
          event.stopPropagation()
          setDrawerOpen(false)
          return
        }

        if (fullWidth && onRequestExitFullWidth) {
          event.preventDefault()
          event.stopPropagation()
          onRequestExitFullWidth()
        }
      }
    },
    [
      store,
      root,
      visible,
      narrowTree,
      drawerOpen,
      fullWidth,
      onRequestExitFullWidth,
      pendingClose,
      quickOpen,
      crudDialog,
      focusGroupContainer,
      handleSplitRightShortcut,
    ],
  )

  // Fallback keyboard handler when focus is on document.body (outside panelRef).
  useEffect(() => {
    if (!visible) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isComposingEvent(event)) return
      if (pendingClose !== undefined || quickOpen || crudDialog !== undefined) return
      if (
        document.querySelector('[role="dialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]')
      ) {
        return
      }
      if (document.activeElement !== document.body) return

      const mod = event.ctrlKey || event.metaKey
      const current = store.state(root)
      if (event.key === 'F6' && !mod && !event.altKey && !event.shiftKey && current.groups.length === 2) {
        event.preventDefault()
        event.stopPropagation()
        const next = otherGroupId(current.activeGroupId)
        store.setActiveGroup(root, next)
        focusGroupContainer(next)
        return
      }
      if (mod && !event.shiftKey && !event.altKey && (event.key === '\\' || event.code === 'Backslash')) {
        event.preventDefault()
        event.stopPropagation()
        handleSplitRightShortcut()
        return
      }
      if (
        mod &&
        event.altKey &&
        !event.shiftKey &&
        (event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
        current.groups.length === 2
      ) {
        event.preventDefault()
        event.stopPropagation()
        const next: GroupId = event.key === 'ArrowLeft' ? 'left' : 'right'
        store.setActiveGroup(root, next)
        focusGroupContainer(next)
        return
      }
      if (event.key === 'Escape') {
        const closer = findClosersRef.current.get(current.activeGroupId)
        closer?.({ restoreFocus: true })
        if (narrowTree && drawerOpen) {
          event.preventDefault()
          setDrawerOpen(false)
          return
        }
        if (fullWidth && onRequestExitFullWidth) {
          event.preventDefault()
          onRequestExitFullWidth()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    visible,
    narrowTree,
    drawerOpen,
    fullWidth,
    onRequestExitFullWidth,
    pendingClose,
    quickOpen,
    crudDialog,
    store,
    root,
    focusGroupContainer,
    handleSplitRightShortcut,
  ])

  const openCreateDialog = useCallback((entryKind: FileNodeKind, parentDir: string) => {
    setCrudError('')
    setCrudInput(parentDir ? `${parentDir}/` : '')
    setCrudDialog({ kind: 'create', entryKind, parentDir })
  }, [])

  const openRenameDialog = useCallback((path: string, entryKind: FileNodeKind) => {
    setCrudError('')
    setCrudInput(path)
    setCrudDialog({ kind: 'rename', path, entryKind })
  }, [])

  const openDeleteDialog = useCallback((path: string, entryKind: FileNodeKind) => {
    setCrudError('')
    setCrudInput('')
    setCrudDialog({ kind: 'delete', path, entryKind })
  }, [])

  const submitCrudDialog = async () => {
    if (!crudDialog || crudBusy) return
    setCrudBusy(true)
    setCrudError('')
    try {
      if (crudDialog.kind === 'create') {
        const targetPath = crudInput.trim()
        if (!targetPath) {
          setCrudError('请输入路径名称')
          return
        }
        await store.createEntry(root, { relativePath: targetPath, kind: crudDialog.entryKind })
        setCrudDialog(undefined)
      } else if (crudDialog.kind === 'rename') {
        const nextPath = crudInput.trim()
        if (!nextPath) {
          setCrudError('请输入新路径')
          return
        }
        await store.renameEntry(root, crudDialog.path, nextPath)
        setCrudDialog(undefined)
      } else if (crudDialog.kind === 'delete') {
        await store.deleteEntry(root, crudDialog.path, true)
        setCrudDialog(undefined)
      }
    } catch (cause) {
      setCrudError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setCrudBusy(false)
    }
  }

  const canCreate = store.canCreate()
  const canRename = store.canRename()
  const canDelete = store.canDelete()

  const treeContent = (
    <div
      className={cn(
        'flex min-h-0 flex-1 flex-col overflow-hidden',
        narrowTree ? 'bg-card' : 'border-r border-[var(--surface-hairline)] bg-card/45',
      )}
    >
      <div className={cn('flex shrink-0 items-center justify-between gap-1 px-2', mobile ? 'min-h-10 py-1' : 'h-9')}>
        <div className="flex min-w-0 items-center gap-1">
          {!narrowTree && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="收起文件目录"
              title="收起文件目录"
              onClick={() => store.setTreeHidden(root, true)}
              className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
            >
              <PanelLeft className="size-3.5" />
            </Button>
          )}
          <span
            className={cn('min-w-0 truncate text-chrome-sm font-medium text-muted-foreground', narrowTree && 'pl-1')}
          >
            目录
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {canCreate && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="新建"
                  title="新建"
                  className={cn('text-muted-foreground hover:text-foreground', mobile ? 'size-9' : 'size-7')}
                >
                  <Plus className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" side="bottom">
                <DropdownMenuItem onSelect={() => openCreateDialog('file', '')}>
                  <FilePlus className="size-[13px]" />
                  新建文件
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => openCreateDialog('directory', '')}>
                  <FolderPlus className="size-[13px]" />
                  新建文件夹
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="更多目录操作"
                title="更多目录操作"
                className={cn('text-muted-foreground hover:text-foreground', mobile ? 'size-9' : 'size-7')}
              >
                <MoreHorizontal className="size-[13px]" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="bottom">
              <DropdownMenuItem disabled={!state.activePath} onSelect={() => handleRevealInTree(state.activePath)}>
                <LocateFixed className="size-[13px]" />
                在目录中定位当前文件
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!state.expanded.length} onSelect={() => store.collapseAllDirectories(root)}>
                <ChevronsDownUp className="size-[13px]" />
                折叠全部目录
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void store.refresh(root)}>
                <RefreshCw className="size-[13px]" />
                刷新文件目录
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {narrowTree && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="关闭文件目录"
              title="关闭文件目录"
              onClick={() => setDrawerOpen(false)}
              className={cn('text-muted-foreground hover:text-foreground', mobile ? 'size-9' : 'size-7')}
            >
              <X className="size-3.5" />
            </Button>
          )}
        </div>
      </div>
      <div className="shrink-0 px-2 pb-2">
        <div className="relative min-w-0">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={treeSearchInputRef}
            aria-label="搜索文件名"
            placeholder="搜索文件名"
            autoFocus={false}
            value={state.query}
            disabled={!store.capabilities?.fileOperations?.includes('search')}
            onChange={(event) => store.update(root, { query: event.target.value })}
            className={cn(
              'w-full rounded-md border-transparent bg-secondary/45 pl-7 shadow-none enabled:hover:border-transparent enabled:hover:bg-secondary/65 focus-visible:border-ring focus-visible:bg-background focus-visible:ring-1 focus-visible:ring-ring/60',
              mobile ? 'h-10 text-base' : 'h-7 text-chrome-sm',
            )}
          />
        </div>
      </div>
      <FileListPathMenu
        onCopy={copyPath}
        hasAbsolutePath={Boolean(cwd)}
        canCreate={canCreate}
        canRename={canRename}
        canDelete={canDelete}
        openPathSet={decoration.openPathSet}
        onCloseTab={handleCloseTabFromTree}
        onNewFile={(dir) => openCreateDialog('file', dir)}
        onNewFolder={(dir) => openCreateDialog('directory', dir)}
        onRename={openRenameDialog}
        onDelete={openDeleteDialog}
        onOpenExternalFile={onOpenExternalFile ? handleOpenExternal : undefined}
        onOpenInRight={!mobile ? handleOpenInRightFromMenu : undefined}
        onOpenInOtherGroup={!mobile ? handleOpenInOtherGroupFromMenu : undefined}
      >
        {isSearching ? (
          <div className="px-2">
            {state.matches.map((entry) => {
              const isActive = decoration.activePath === entry.relativePath
              const isOpen = decoration.openPathSet.has(entry.relativePath)
              const isDirty = decoration.dirtyPathSet.has(entry.relativePath)
              const isDeleted = decoration.deletedPathSet.has(entry.relativePath)
              const isConflict = decoration.conflictPathSet.has(entry.relativePath)
              return (
                <button
                  key={entry.relativePath}
                  data-file-path={entry.relativePath}
                  data-file-kind={entry.kind}
                  type="button"
                  aria-current={isActive ? 'true' : undefined}
                  aria-label={fileItemAriaLabel(entry.relativePath, {
                    isActive,
                    isOpen,
                    isDirty,
                    isDeleted,
                    isConflict,
                  })}
                  onClick={(event) => {
                    if (event.altKey && !mobile) {
                      handleTreeItemClick(event, entry.relativePath)
                    } else {
                      openTreeFile(entry.relativePath, true, 'active')
                    }
                    if (activateNarrowClose(narrowTree)) setDrawerOpen(false)
                  }}
                  onMouseDown={(event) => {
                    if (event.button === 1) event.preventDefault()
                  }}
                  onAuxClick={(event) => {
                    if (event.button === 1) {
                      event.preventDefault()
                      openTreeFile(entry.relativePath, false)
                    }
                  }}
                  className={cn(
                    'file-tree-row relative flex w-full items-center gap-2 rounded-md px-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring',
                    mobile ? 'min-h-11 py-2' : 'py-2',
                    isActive ? 'bg-secondary/80 text-foreground' : 'text-foreground/85 hover:bg-secondary/45',
                  )}
                >
                  <FileIcon path={entry.name} className="shrink-0" />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <span className={cn('block text-chrome-base', isDeleted && 'line-through text-muted-foreground')}>
                      {entry.name}
                    </span>
                    <span className="block text-chrome-xs text-muted-foreground">{entry.relativePath}</span>
                  </span>
                  <FileTreeStatusIndicator
                    isConflict={isConflict}
                    isDirty={isDirty}
                    isOpen={isOpen}
                    isActive={isActive}
                  />
                </button>
              )
            })}
            {state.searching && (
              <p role="status" className="ui-loading-delayed p-3 text-muted-foreground">
                正在搜索…
              </p>
            )}
            {!state.searching && !state.matches.length && <p className="p-3 text-muted-foreground">没有匹配的文件。</p>}
            {state.nextCursor && (
              <Button
                size="sm"
                variant="ghost"
                disabled={state.searching}
                onClick={() => void store.search(root, state.query, true)}
              >
                加载更多
              </Button>
            )}
          </div>
        ) : (
          <Directory
            store={store}
            root={root}
            path=""
            mobile={mobile}
            decoration={decoration}
            onOpenFile={(path, activate, ev) => {
              if (ev && ev.altKey && !mobile) handleTreeItemClick(ev, path)
              else openTreeFile(path, activate ?? true, 'active')
              if (activate !== false && narrowTree) setDrawerOpen(false)
            }}
            onToggleDirectory={handleToggleDirectory}
            depth={0}
          />
        )}
      </FileListPathMenu>
    </div>
  )

  const renderGroup = (id: GroupId) => (
    <FileGroupPane
      store={store}
      root={root}
      groupId={id}
      splitActive={splitActive}
      splitCollapsed={splitCollapsed}
      isActiveGroup={state.activeGroupId === id}
      panelVisible={visible}
      mobile={mobile}
      narrowTree={narrowTree}
      treeHidden={state.treeHidden}
      containerWidth={containerWidth}
      cwd={cwd}
      fileReferences={fileReferences}
      onQuoteToComposer={onQuoteToComposer}
      onAskSideChat={onAskSideChat}
      onOpenExternalFile={onOpenExternalFile}
      onNotify={showNotice}
      onRequestCloseTabs={handleRequestCloseTabs}
      onRequestSplitRight={(initialPath, onSplit) => trySplitRight(initialPath, onSplit)}
      onRequestCloseGroup={handleRequestCloseGroup}
      onRequestOpenQuickOpen={() => setQuickOpen(true)}
      onRequestOpenTree={() => (narrowTree ? setDrawerOpen(true) : store.setTreeHidden(root, false))}
      onFocusGroup={() => {
        if (state.activeGroupId !== id) store.setActiveGroup(root, id)
      }}
      onRegisterFindCloser={handleRegisterFindCloser}
      onRegisterFindOpener={handleRegisterFindOpener}
      onRevealInTree={handleRevealInTree}
      recentPaths={state.recentPaths}
      stateTabs={state.tabs}
    />
  )

  return (
    <section
      ref={panelRef}
      aria-label="文件工作台"
      tabIndex={-1}
      onKeyDown={handlePanelKeyDown}
      className="files-workbench relative flex min-h-0 flex-1 flex-col text-chrome-sm focus:outline-none"
    >
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Wide-mode docked directory tree */}
        {!narrowTree && (
          <aside
            ref={treeRef}
            aria-label="文件目录"
            aria-hidden={state.treeHidden}
            inert={state.treeHidden}
            style={{ width: state.treeHidden ? 0 : state.treeWidth }}
            className={cn(
              'relative flex min-w-0 max-w-[60%] shrink-0 flex-col',
              !resizing && 'transition-[width] duration-200 ease-out motion-reduce:transition-none',
            )}
          >
            {treeContent}
            {!state.treeHidden && (
              <div
                role="separator"
                aria-label="调整文件目录宽度"
                aria-orientation="vertical"
                aria-valuemin={MIN_TREE_WIDTH}
                aria-valuemax={MAX_TREE_WIDTH}
                aria-valuenow={state.treeWidth}
                tabIndex={0}
                className="group absolute inset-y-0 right-0 z-10 w-2 translate-x-1/2 touch-none cursor-col-resize focus-visible:outline-none"
                onPointerDown={(event) => {
                  if (event.button !== 0) return
                  event.preventDefault()
                  event.currentTarget.setPointerCapture(event.pointerId)
                  drag.current = { x: event.clientX, width: treeRef.current!.getBoundingClientRect().width }
                  setResizing(true)
                }}
                onPointerMove={(event) => {
                  if (!drag.current) return
                  const max = Math.min(MAX_TREE_WIDTH, (treeRef.current?.parentElement?.clientWidth ?? 800) * 0.6)
                  const nextWidth = Math.min(
                    max,
                    Math.max(MIN_TREE_WIDTH, drag.current.width + event.clientX - drag.current.x),
                  )
                  store.setTreeWidth(root, nextWidth)
                }}
                onPointerUp={(event) => {
                  if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                    event.currentTarget.releasePointerCapture(event.pointerId)
                  }
                  drag.current = null
                  setResizing(false)
                }}
                onLostPointerCapture={() => {
                  drag.current = null
                  setResizing(false)
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
                  event.preventDefault()
                  const max = Math.min(MAX_TREE_WIDTH, (treeRef.current?.parentElement?.clientWidth ?? 800) * 0.6)
                  const next = Math.min(
                    max,
                    Math.max(MIN_TREE_WIDTH, state.treeWidth + (event.key === 'ArrowRight' ? 16 : -16)),
                  )
                  store.setTreeWidth(root, next)
                }}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'pointer-events-none mx-auto block h-full w-[2px] bg-transparent transition-colors group-hover:bg-primary/45 group-focus-visible:bg-primary/60',
                    resizing && 'bg-primary/60',
                  )}
                />
              </div>
            )}
          </aside>
        )}

        {/* Narrow-mode overlay directory drawer */}
        {narrowTree && (
          <div
            aria-hidden={!drawerOpen}
            inert={!drawerOpen}
            className={cn(
              'absolute inset-0 z-20 flex transition-opacity duration-180 motion-reduce:transition-none',
              drawerOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0',
            )}
          >
            <aside
              ref={treeRef}
              aria-label="文件目录"
              className="flex h-full w-[min(82%,280px)] max-w-full shrink-0 flex-col shadow-lg"
            >
              {treeContent}
            </aside>
            <button
              type="button"
              aria-label="关闭文件目录"
              tabIndex={-1}
              onClick={() => setDrawerOpen(false)}
              className="min-w-0 flex-1 bg-background/55 backdrop-blur-[1px]"
            />
          </div>
        )}

        {/* Right workbench: single or split editor groups */}
        <div
          ref={workbenchRef}
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
          data-file-workbench="true"
        >
          {actionError && (
            <div
              role="alert"
              className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--surface-hairline)] bg-destructive/10 px-3 py-2 text-chrome-sm text-destructive"
            >
              <span className="min-w-0 flex-1 break-words">{actionError}</span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="关闭错误提示"
                onClick={() => setActionError('')}
                className="size-5 shrink-0 text-destructive hover:text-destructive"
              >
                <X className="size-3" />
              </Button>
            </div>
          )}

          {notice && (
            <div
              role="status"
              aria-live="polite"
              className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--surface-hairline)] bg-secondary/70 px-3 py-2 text-chrome-sm text-foreground"
            >
              <span className="min-w-0 flex-1 break-words">{notice}</span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="关闭提示"
                onClick={() => setNotice('')}
                className="size-5 shrink-0 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" />
              </Button>
            </div>
          )}

          {state.error && (
            <p
              role="alert"
              className="shrink-0 break-words border-b border-[var(--surface-hairline)] px-3 py-2 text-destructive"
            >
              {state.error}
            </p>
          )}

          <PreviewGroupSplit
            splitActive={splitActive}
            ratio={state.splitRatio}
            onRatioChange={(next) => store.setSplitRatio(root, next)}
            mobile={mobile}
            activeGroupId={state.activeGroupId}
            onActiveGroupFallback={(id) => store.setActiveGroup(root, id)}
            onCollapsedChange={setSplitCollapsed}
            renderLeft={() => renderGroup('left')}
            renderRight={() => renderGroup('right')}
          />
        </div>
      </div>

      {/* Quick Open (Cmd/Ctrl+P) */}
      <FileQuickOpen
        open={quickOpen}
        onOpenChange={setQuickOpen}
        store={store}
        root={root}
        tabs={state.tabs}
        recentPaths={state.recentPaths}
        mobile={mobile}
        onSelectFile={(path) => void store.openFile(root, path, { pinned: true, targetGroup: 'active' })}
      />

      {/* File CRUD Dialogs: Create / Rename / Delete */}
      <Dialog
        open={crudDialog !== undefined}
        onOpenChange={(open) => {
          if (!open && !crudBusy) setCrudDialog(undefined)
        }}
      >
        <DialogContent size={crudDialog?.kind === 'delete' ? 'confirm' : 'default'}>
          {crudDialog?.kind === 'create' && (
            <>
              <DialogTitle>{crudDialog.entryKind === 'file' ? '新建文件' : '新建文件夹'}</DialogTitle>
              <DialogDescription>输入相对于工作区根目录的路径。</DialogDescription>
              <form
                className="flex flex-col gap-3"
                onSubmit={(event) => {
                  event.preventDefault()
                  void submitCrudDialog()
                }}
              >
                <Input
                  aria-label="文件路径"
                  placeholder={crudDialog.entryKind === 'file' ? '例如：docs/notes.md' : '例如：src/utils'}
                  autoFocus={!mobile}
                  value={crudInput}
                  onChange={(event) => setCrudInput(event.target.value)}
                  className={cn(mobile && 'h-10 text-base')}
                />
                {crudError && (
                  <p role="alert" className="text-chrome-sm text-destructive">
                    {crudError}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="ghost" disabled={crudBusy} onClick={() => setCrudDialog(undefined)}>
                    取消
                  </Button>
                  <Button type="submit" disabled={crudBusy || !crudInput.trim()}>
                    {crudBusy ? '创建中…' : '创建'}
                  </Button>
                </div>
              </form>
            </>
          )}
          {crudDialog?.kind === 'rename' && (
            <>
              <DialogTitle>重命名{crudDialog.entryKind === 'directory' ? '文件夹' : '文件'}</DialogTitle>
              <DialogDescription>原路径：{crudDialog.path}</DialogDescription>
              <form
                className="flex flex-col gap-3"
                onSubmit={(event) => {
                  event.preventDefault()
                  void submitCrudDialog()
                }}
              >
                <Input
                  aria-label="新路径"
                  autoFocus={!mobile}
                  value={crudInput}
                  onChange={(event) => setCrudInput(event.target.value)}
                  className={cn(mobile && 'h-10 text-base')}
                />
                {crudError && (
                  <p role="alert" className="text-chrome-sm text-destructive">
                    {crudError}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="ghost" disabled={crudBusy} onClick={() => setCrudDialog(undefined)}>
                    取消
                  </Button>
                  <Button
                    type="submit"
                    disabled={crudBusy || !crudInput.trim() || crudInput.trim() === crudDialog.path}
                  >
                    {crudBusy ? '重命名中…' : '确认重命名'}
                  </Button>
                </div>
              </form>
            </>
          )}
          {crudDialog?.kind === 'delete' && (
            <>
              <DialogTitle>确认删除{crudDialog.entryKind === 'directory' ? '文件夹' : '文件'}</DialogTitle>
              <DialogDescription>此操作将从磁盘永久删除以下路径，且无法撤销：</DialogDescription>
              <p className="rounded-md border border-border/70 bg-secondary/40 px-3 py-2 font-mono text-chrome-base text-foreground [overflow-wrap:anywhere]">
                {crudDialog.path}
              </p>
              {crudError && (
                <p role="alert" className="text-chrome-sm text-destructive">
                  {crudError}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <Button variant="ghost" disabled={crudBusy} onClick={() => setCrudDialog(undefined)}>
                  取消
                </Button>
                <Button variant="destructive" disabled={crudBusy} onClick={() => void submitCrudDialog()}>
                  {crudBusy ? '删除中…' : '永久删除'}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Dirty tab close confirmation dialog */}
      <Dialog
        open={pendingClose !== undefined}
        onOpenChange={(open) => {
          if (!open && !closingSaveBusy) setPendingClose(undefined)
        }}
      >
        <DialogContent size="confirm">
          <DialogTitle>
            {pendingDirtyTabs.length <= 1
              ? `是否保存对 ${baseName(pendingDirtyTabs[0]?.path ?? '')} 的修改？`
              : `有 ${pendingDirtyTabs.length} 个文件存在未保存修改`}
          </DialogTitle>
          <DialogDescription>
            {pendingClose?.kind === 'close-right-group'
              ? '关闭本组前，以下不再被其他编辑器组引用的文件存在未保存修改。'
              : pendingDirtyTabs.length <= 1
                ? '关闭标签前可保存修改，或直接丢弃未保存内容。'
                : '关闭这些标签前可全部保存，或丢弃未保存内容。'}
          </DialogDescription>
          {pendingDirtyTabs.length > 1 && (
            <ul className="flex max-h-36 flex-col gap-1 overflow-y-auto rounded-md border border-border/60 bg-secondary/20 p-2 text-chrome-sm text-muted-foreground">
              {pendingDirtyTabs.map((tab) => (
                <li key={tab.path} className="truncate">
                  {tab.path}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" disabled={closingSaveBusy} onClick={() => setPendingClose(undefined)}>
              取消
            </Button>
            <Button
              variant="outline"
              disabled={closingSaveBusy}
              onClick={() => {
                store.discardDirtyPaths(
                  root,
                  pendingDirtyTabs.map((tab) => tab.path),
                )
                executePendingClose()
              }}
            >
              丢弃修改
            </Button>
            <Button
              disabled={closingSaveBusy}
              onClick={async () => {
                setClosingSaveBusy(true)
                try {
                  let allOk = true
                  for (const tab of pendingDirtyTabs) {
                    const ok = await store.saveTab(root, tab.path)
                    if (!ok) allOk = false
                  }
                  if (allOk) executePendingClose()
                } finally {
                  setClosingSaveBusy(false)
                }
              }}
            >
              <CrossfadeText reserve={['保存中…', '保存并关闭']}>
                {closingSaveBusy ? '保存中…' : '保存并关闭'}
              </CrossfadeText>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  )
}

function activateNarrowClose(narrowTree: boolean): boolean {
  return narrowTree
}

function isComposingEvent(event: { isComposing?: boolean; keyCode?: number }): boolean {
  return Boolean(event.isComposing || event.keyCode === 229)
}

const Entry = memo(
  ({
    store,
    root,
    entry,
    mobile,
    expanded,
    isActive,
    isOpen,
    isDirty,
    isDeleted,
    isConflict,
    hasOpenDescendant,
    hasDirtyDescendant,
    hasConflictDescendant,
    decoration,
    onOpenFile,
    onToggleDirectory,
    depth,
  }: {
    store: FileStore
    root: WorkspaceRef
    entry: FileEntry
    mobile: boolean
    expanded: boolean
    isActive: boolean
    isOpen: boolean
    isDirty: boolean
    isDeleted: boolean
    isConflict: boolean
    hasOpenDescendant: boolean
    hasDirtyDescendant: boolean
    hasConflictDescendant: boolean
    decoration?: TreeDecoration
    onOpenFile: (path: string, activate?: boolean, event?: ReactMouseEvent) => void
    onToggleDirectory: (path: string) => void
    depth: number
  }) => {
    const directory = entry.kind === 'directory'
    const [visited, setVisited] = useState(expanded)
    if (expanded && !visited) setVisited(true)

    return (
      <li>
        <button
          type="button"
          data-file-path={entry.relativePath}
          data-file-kind={entry.kind}
          aria-label={
            directory
              ? directoryItemAriaLabel(entry.relativePath, expanded, {
                  hasConflictDescendant,
                  hasDirtyDescendant,
                  hasOpenDescendant,
                })
              : fileItemAriaLabel(entry.relativePath, { isActive, isOpen, isDirty, isDeleted, isConflict })
          }
          aria-expanded={directory ? expanded : undefined}
          aria-current={isActive ? 'true' : undefined}
          onClick={(event) => {
            if (directory) {
              setVisited(true)
              onToggleDirectory(entry.relativePath)
            } else {
              onOpenFile(entry.relativePath, true, event)
            }
          }}
          onMouseDown={(event) => {
            if (!directory && event.button === 1) event.preventDefault()
          }}
          onAuxClick={(event) => {
            if (!directory && event.button === 1) {
              event.preventDefault()
              onOpenFile(entry.relativePath, false)
            }
          }}
          style={{ paddingLeft: 8 + depth * 12 }}
          className={cn(
            'file-tree-row relative flex w-full items-center gap-1 rounded-md pr-2 text-left text-chrome-base transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring',
            mobile ? 'min-h-11 py-2' : 'h-8',
            isActive ? 'bg-secondary/80 text-foreground' : 'text-foreground/85 hover:bg-secondary/45',
          )}
        >
          {directory ? (
            <ChevronRight
              className={cn(
                'size-3 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none',
                expanded && 'rotate-90',
              )}
            />
          ) : (
            <span className="w-3 shrink-0" />
          )}
          <FileIcon path={entry.name} directory={directory} expanded={expanded} className="shrink-0" />
          <span
            className={cn('min-w-0 flex-1 truncate', !directory && isDeleted && 'line-through text-muted-foreground')}
          >
            {entry.name}
          </span>
          {directory
            ? !expanded && (
                <FolderAggregateIndicator
                  hasConflict={hasConflictDescendant}
                  hasDirty={hasDirtyDescendant}
                  hasOpen={hasOpenDescendant}
                />
              )
            : (isConflict || isDirty || (isOpen && !isActive)) && (
                <FileTreeStatusIndicator
                  isConflict={isConflict}
                  isDirty={isDirty}
                  isOpen={isOpen}
                  isActive={isActive}
                />
              )}
        </button>
        {directory && decoration && (
          <div
            aria-hidden={!expanded}
            inert={!expanded}
            className={cn(
              'grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none',
              expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
            )}
          >
            <div className="min-h-0 overflow-hidden">
              {(visited || expanded) && (
                <Directory
                  store={store}
                  root={root}
                  path={entry.relativePath}
                  mobile={mobile}
                  decoration={decoration}
                  onOpenFile={onOpenFile}
                  onToggleDirectory={onToggleDirectory}
                  depth={depth + 1}
                />
              )}
            </div>
          </div>
        )}
      </li>
    )
  },
)

function Directory({
  store,
  root,
  path,
  mobile,
  decoration,
  onOpenFile,
  onToggleDirectory,
  depth,
}: {
  store: FileStore
  root: WorkspaceRef
  path: string
  mobile: boolean
  decoration: TreeDecoration
  onOpenFile: (path: string, activate?: boolean, event?: ReactMouseEvent) => void
  onToggleDirectory: (path: string) => void
  depth: number
}) {
  const entries = useSyncExternalStore(store.subscribe, () => store.state(root).entries[path])
  useEffect(() => {
    void store.loadDirectory(root, path)
  }, [store, root, path])
  if (!entries) return <p className="ui-loading-delayed px-3 py-2 text-muted-foreground">正在读取目录…</p>
  return (
    <ul className={depth === 0 ? 'px-2' : undefined}>
      {entries.map((entry) => {
        const isDir = entry.kind === 'directory'
        const expanded = isDir && decoration.expandedSet.has(entry.relativePath)
        return (
          <Entry
            key={entry.relativePath}
            store={store}
            root={root}
            entry={entry}
            mobile={mobile}
            expanded={expanded}
            isActive={!isDir && decoration.activePath === entry.relativePath}
            isOpen={!isDir && decoration.openPathSet.has(entry.relativePath)}
            isDirty={!isDir && decoration.dirtyPathSet.has(entry.relativePath)}
            isDeleted={!isDir && decoration.deletedPathSet.has(entry.relativePath)}
            isConflict={!isDir && decoration.conflictPathSet.has(entry.relativePath)}
            hasOpenDescendant={isDir && decoration.openAncestorSet.has(entry.relativePath)}
            hasDirtyDescendant={isDir && decoration.dirtyAncestorSet.has(entry.relativePath)}
            hasConflictDescendant={isDir && decoration.conflictAncestorSet.has(entry.relativePath)}
            decoration={isDir ? decoration : undefined}
            onOpenFile={onOpenFile}
            onToggleDirectory={onToggleDirectory}
            depth={depth}
          />
        )
      })}
    </ul>
  )
}
