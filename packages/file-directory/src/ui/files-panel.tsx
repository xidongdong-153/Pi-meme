import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import {
  AlertTriangle,
  ChevronRight,
  ChevronsDownUp,
  Clock,
  Copy,
  ExternalLink,
  FilePlus,
  FileWarning,
  FolderPlus,
  LocateFixed,
  PanelLeft,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import type { EditorView } from '@codemirror/view'
import type { FileEntry, WorkspaceRef } from '@pi-meme/contracts/app-host'
import { sameWorkspaceRoot, type FileCodeReference, type FileSelectionInput } from '@pi-meme/contracts/file-references'
import type { UiContributionProps } from '@pi-meme/plugin-sdk/ui'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Input } from '@pi-meme/ui/components/ui/input'
import { FileIcon } from '@pi-meme/ui/components/file-icon'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@pi-meme/ui/components/ui/dialog'
import { cn } from '@pi-meme/ui/lib/utils'
import { FileBreadcrumb } from './file-breadcrumb'
import { FileConflictDiffDialog } from './file-conflict-diff'
import { FileFindBar } from './file-find-bar'
import { FileMarkdown } from './file-markdown'
import { useFileFind, type FileFindMode } from './use-file-find'
import {
  absoluteFilePath,
  FileListPathMenu,
  type FileNodeKind,
  type FilePathFormat,
  writePathToClipboard,
} from './file-path-menu'
import { FileQuickOpen } from './file-quick-open'
import type { FileEditorLineRange, FileEditorSelectionRange } from './file-editor'
import { FileSelectionMenu } from './file-selection-menu'
import {
  activeTabOf,
  ancestorDirectories,
  isMarkdownPath,
  tabDirty,
  workspaceRootKey,
  type FileStore,
  type FileTabMode,
} from './file-store'
import { FileTabBar } from './file-tab-bar'
import { MAX_TREE_WIDTH, MIN_TREE_WIDTH } from './file-workspace-storage'
import { extractTocHeadings, parseFrontmatter } from './markdown-utils'

const FileEditor = lazy(() => import('./file-editor').then((module) => ({ default: module.FileEditor })))

export type { FileSelectionInput }

export type FilesPanelProps = Pick<UiContributionProps, 'target'> & {
  store: FileStore
  cwd: string
  visible?: boolean
  mobile?: boolean
  fullWidth?: boolean
  fileReferences?: readonly FileCodeReference[]
  onToggleFullWidth?: () => void
  onRequestExitFullWidth?: () => void
  onQuoteToComposer?: (references: FileSelectionInput[]) => void
  onAskSideChat?: (references: FileSelectionInput[]) => void
  onOpenExternalFile?: (relativePath: string) => void | Promise<void>
}

export function FilesPanel({
  store,
  target,
  cwd,
  visible = true,
  mobile = false,
  fullWidth = false,
  fileReferences,
  onToggleFullWidth,
  onRequestExitFullWidth,
  onQuoteToComposer,
  onAskSideChat,
  onOpenExternalFile,
}: FilesPanelProps) {
  const hostId = target.session?.hostId ?? target.project?.hostId ?? target.hostId
  const sessionId = target.session?.sessionId
  const projectId = target.project?.projectId
  const root = useMemo(
    () => (sessionId ? { hostId, sessionId } : projectId ? { hostId, projectId } : undefined),
    [hostId, sessionId, projectId],
  )
  if (!root) return <p className="p-5 text-sm text-muted-foreground">请选择项目或会话。</p>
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
      onToggleFullWidth={onToggleFullWidth}
      onRequestExitFullWidth={onRequestExitFullWidth}
      onQuoteToComposer={onQuoteToComposer}
      onAskSideChat={onAskSideChat}
      onOpenExternalFile={onOpenExternalFile}
    />
  )
}

function baseName(path: string): string {
  const index = path.lastIndexOf('/')
  return index >= 0 ? path.slice(index + 1) : path
}

function isInsideInteractiveOverlay(target: EventTarget | null): boolean {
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

function Browser({
  store,
  root,
  cwd,
  visible,
  mobile,
  fullWidth,
  fileReferences,
  onToggleFullWidth,
  onRequestExitFullWidth,
  onQuoteToComposer,
  onAskSideChat,
  onOpenExternalFile,
}: {
  store: FileStore
  root: WorkspaceRef
  cwd: string
  visible: boolean
  mobile: boolean
  fullWidth: boolean
  fileReferences?: readonly FileCodeReference[]
  onToggleFullWidth?: () => void
  onRequestExitFullWidth?: () => void
  onQuoteToComposer?: (references: FileSelectionInput[]) => void
  onAskSideChat?: (references: FileSelectionInput[]) => void
  onOpenExternalFile?: (relativePath: string) => void | Promise<void>
}) {
  const state = useSyncExternalStore(store.subscribe, () => store.state(root))
  const activeTab = activeTabOf(state)
  const rootId = useMemo(() => workspaceRootKey(root), [root])

  const panelRef = useRef<HTMLElement>(null)
  const treeRef = useRef<HTMLElement>(null)
  const treeSearchInputRef = useRef<HTMLInputElement>(null)
  const contentAreaRef = useRef<HTMLDivElement>(null)
  const markdownContentRef = useRef<HTMLDivElement | null>(null)
  const editorViewRef = useRef<EditorView | null>(null)
  const drag = useRef<{ x: number; width: number } | null>(null)
  const prevVisibleRef = useRef(visible)

  const [containerWidth, setContainerWidth] = useState(0)
  const [contentAreaWidth, setContentAreaWidth] = useState(0)
  const [resizing, setResizing] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [outlineOpen, setOutlineOpen] = useState(true)
  const [activeHeadingId, setActiveHeadingId] = useState('')
  const [navigateToHash, setNavigateToHash] = useState<{ id: string; seq: number }>()
  const [copyNotice, setCopyNotice] = useState<{ message: string }>()
  const [pendingClosePaths, setPendingClosePaths] = useState<string[]>()
  const [closingSaveBusy, setClosingSaveBusy] = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)
  const [docChangeSeq, setDocChangeSeq] = useState(0)
  const [crudDialog, setCrudDialog] = useState<CrudDialogState>()
  const [crudInput, setCrudInput] = useState('')
  const [crudError, setCrudError] = useState('')
  const [crudBusy, setCrudBusy] = useState(false)
  const [conflictDiffOpen, setConflictDiffOpen] = useState(false)
  const lastSeenAutoUpdateRef = useRef<Set<string>>(new Set())
  const prevTreeShownRef = useRef(false)
  const lastAutoRevealedPathRef = useRef('')
  const suppressNextAutoRevealRef = useRef(false)
  const revealCancelRef = useRef<(() => void) | null>(null)

  useEffect(() => () => revealCancelRef.current?.(), [])

  // Observe panel & content area widths strictly via ResizeObserver (never window.innerWidth / matchMedia).
  useEffect(() => {
    const el = panelRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0
      setContainerWidth(Math.round(width))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const el = contentAreaRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0
      setContentAreaWidth(Math.round(width))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const narrowTree = mobile || (containerWidth > 0 && containerWidth < 640)
  const wideOutline = !mobile && containerWidth >= 920
  const isSearching = Boolean(state.query.trim())
  const treeShown = visible && !state.treeHidden && (!narrowTree || drawerOpen) && !isSearching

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

  const activeMarkdown = activeTab ? isMarkdownPath(activeTab.path) : false
  const activeCanWrite = store.canWrite(state)
  const activeDirty = tabDirty(activeTab)
  const activeRevision =
    activeTab?.preview?.kind === 'text' && activeTab.preview.revision ? activeTab.preview.revision : undefined

  const activeReferencedRanges = useMemo<FileEditorLineRange[]>(() => {
    if (!fileReferences?.length || !activeTab) return []
    const ranges: FileEditorLineRange[] = []
    for (const ref of fileReferences) {
      if ((ref.pathScope ?? 'workspace') !== 'workspace') continue
      if (ref.path !== activeTab.path) continue
      if (!sameWorkspaceRoot(ref.root, root)) continue
      if (ref.startLine === undefined) continue
      ranges.push({
        startLine: ref.startLine,
        endLine: ref.endLine !== undefined && ref.endLine >= ref.startLine ? ref.endLine : ref.startLine,
      })
    }
    return ranges
  }, [fileReferences, activeTab?.path, root])

  const handleReferenceLines = useCallback(
    (ranges: FileEditorSelectionRange[]) => {
      if (!activeTab || !onQuoteToComposer || !ranges.length) return
      const inputs: FileSelectionInput[] = ranges.map((range) => ({
        root,
        path: activeTab.path,
        pathScope: 'workspace',
        source: 'code',
        startLine: range.startLine,
        endLine: range.endLine,
        snippet: range.text,
        ...(range.truncated ? { truncated: true } : {}),
        ...(activeRevision ? { revision: activeRevision } : {}),
        ...(activeDirty ? { dirty: true } : {}),
      }))
      onQuoteToComposer(inputs)
    },
    [activeTab?.path, activeRevision, activeDirty, root, onQuoteToComposer],
  )

  const buildWholeDocumentReference = useCallback((): FileSelectionInput[] => {
    if (!activeTab) return []
    return [
      {
        root,
        path: activeTab.path,
        pathScope: 'workspace',
        source: activeMarkdown ? 'markdown' : 'file',
        ...(activeMarkdown && activeHeadingId ? { headingId: activeHeadingId } : {}),
        ...(activeRevision ? { revision: activeRevision } : {}),
        ...(activeDirty ? { dirty: true } : {}),
      },
    ]
  }, [activeTab?.path, activeMarkdown, activeHeadingId, activeRevision, activeDirty, root])
  const allowSplit = Boolean(
    activeMarkdown && activeTab?.preview?.kind === 'text' && activeCanWrite && !narrowTree && !mobile,
  )
  const effectiveMode: FileTabMode = activeTab
    ? activeTab.mode === 'split' && !allowSplit
      ? 'edit'
      : activeTab.mode
    : 'preview'
  const isTextTab = Boolean(
    activeTab && activeTab.preview?.kind === 'text' && !(activeTab.deletedOnDisk && !activeDirty),
  )
  const isTabLoading = Boolean(activeTab && activeTab.loading && !activeTab.preview)
  const isReadingMarkdown = Boolean(isTextTab && activeMarkdown && effectiveMode === 'preview')
  const findMode: FileFindMode = !isTextTab ? 'none' : isReadingMarkdown ? 'dom' : 'editor'
  const fileFind = useFileFind({
    mode: findMode,
    loading: isTabLoading,
    fileKey: activeTab ? `${rootId}:${activeTab.path}` : '',
    visible,
    editorViewRef,
    domRootRef: markdownContentRef,
  })
  const handleEditorDocChanged = useCallback(() => {
    setDocChangeSeq((seq) => seq + 1)
  }, [])
  const handleEditorEscapeFind = useCallback(() => fileFind.closeFind({ restoreFocus: true }), [fileFind.closeFind])
  const findPaneWidth =
    activeMarkdown && effectiveMode === 'split' ? Math.floor(contentAreaWidth / 2) : contentAreaWidth
  const compactFind = mobile || (findPaneWidth > 0 && findPaneWidth < 480)
  const findDocumentKey = `${activeTab?.path ?? ''}:${activeTab?.loadId ?? 0}:${activeTab?.syncVersion ?? 0}:${effectiveMode}:${docChangeSeq}:${activeTab?.draft.length ?? 0}`

  // Close narrow drawer automatically if panel grows wide.
  useEffect(() => {
    if (!narrowTree && drawerOpen) setDrawerOpen(false)
  }, [narrowTree, drawerOpen])

  // Load root directory & ensure restored active tab is loaded lazily.
  useEffect(() => {
    void store.loadDirectory(root)
    void store.ensureActiveLoaded(root)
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
  }, [store, root, treeShown, state.activePath])

  // Debounced filename search.
  useEffect(() => {
    const timer = setTimeout(() => {
      void store.search(root, state.query)
    }, 250)
    return () => clearTimeout(timer)
  }, [store, root, state.query])

  // Refresh active tab when panel transitions visible or window regains focus while visible.
  useEffect(() => {
    if (visible && !prevVisibleRef.current) {
      void store.refreshActiveIfChanged(root)
    }
    prevVisibleRef.current = visible
  }, [store, root, visible])

  useEffect(() => {
    if (!visible) return
    const onFocus = () => {
      void store.refreshActiveIfChanged(root)
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [store, root, visible])

  // Fallback keyboard handler when focus is on document.body (outside panelRef).
  useEffect(() => {
    if (!visible) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (pendingClosePaths !== undefined || quickOpen || crudDialog !== undefined) return
      if (
        document.querySelector('[role="dialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]')
      ) {
        return
      }

      if (document.activeElement !== document.body) return

      const mod = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()

      if (mod && !event.shiftKey && !event.altKey && key === 'f' && fullWidth && isTextTab) {
        event.preventDefault()
        event.stopPropagation()
        fileFind.openFind()
        return
      }

      if (fileFind.handleDocumentFindKeyDown(event)) {
        return
      }

      if (event.key !== 'Escape') return

      if (fileFind.open) {
        event.preventDefault()
        event.stopPropagation()
        fileFind.closeFind({ restoreFocus: true })
        return
      }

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
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    visible,
    narrowTree,
    drawerOpen,
    fullWidth,
    isTextTab,
    onRequestExitFullWidth,
    pendingClosePaths,
    quickOpen,
    fileFind.open,
    fileFind.openFind,
    fileFind.closeFind,
    fileFind.handleDocumentFindKeyDown,
    crudDialog,
  ])

  // Scoped keyboard shortcuts on the panel container (runs before outer <aside> onKeyDown).
  // Intentionally does NOT bind Cmd/Ctrl+W to avoid conflicting with browser/Electron close tab/window.
  const handlePanelKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      if (!visible) return
      const mod = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()

      if (mod && key === 's') {
        event.preventDefault()
        event.stopPropagation()
        const current = store.state(root)
        if (store.canWrite(current)) void store.save(root)
        return
      }

      if (mod && key === 'p' && !event.shiftKey) {
        event.preventDefault()
        event.stopPropagation()
        setQuickOpen(true)
        return
      }

      if (mod && !event.shiftKey && !event.altKey && key === 'f') {
        if (isInsideInteractiveOverlay(event.target) || isInsideInteractiveOverlay(document.activeElement)) return
        if (event.target === treeSearchInputRef.current) {
          event.preventDefault()
          event.stopPropagation()
          treeSearchInputRef.current?.select()
          return
        }
        if (isTextTab) {
          event.preventDefault()
          event.stopPropagation()
          fileFind.openFind()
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

      if (fileFind.handleDocumentFindKeyDown(event.nativeEvent)) {
        return
      }

      if (event.altKey && !mod && event.key === 'ArrowLeft') {
        if (store.canGoBack(store.state(root))) {
          event.preventDefault()
          event.stopPropagation()
          void store.goBack(root)
        }
        return
      }

      if (event.altKey && !mod && event.key === 'ArrowRight') {
        if (store.canGoForward(store.state(root))) {
          event.preventDefault()
          event.stopPropagation()
          void store.goForward(root)
        }
        return
      }

      if (event.key === 'Escape') {
        if (event.defaultPrevented) return
        if (pendingClosePaths !== undefined || quickOpen || crudDialog !== undefined) return
        if (isInsideInteractiveOverlay(event.target) || isInsideInteractiveOverlay(document.activeElement)) return

        if (fileFind.open) {
          event.preventDefault()
          event.stopPropagation()
          fileFind.closeFind({ restoreFocus: true })
          return
        }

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
      isTextTab,
      narrowTree,
      drawerOpen,
      fullWidth,
      onRequestExitFullWidth,
      pendingClosePaths,
      quickOpen,
      fileFind.open,
      fileFind.openFind,
      fileFind.closeFind,
      fileFind.handleDocumentFindKeyDown,
      crudDialog,
    ],
  )

  useEffect(() => {
    if (!copyNotice) return
    const timer = setTimeout(setCopyNotice, 2400, undefined)
    return () => clearTimeout(timer)
  }, [copyNotice])

  // Show a brief non-blocking "已更新" notice when a clean active tab is silently refreshed from disk.
  useEffect(() => {
    const path = activeTab?.path
    const ts = activeTab?.lastAutoUpdatedAt ?? 0
    if (!path || !ts) return
    const key = `${path}:${ts}`
    if (!lastSeenAutoUpdateRef.current.has(key)) {
      lastSeenAutoUpdateRef.current.add(key)
      setCopyNotice({ message: '已更新' })
    }
  }, [activeTab?.path, activeTab?.lastAutoUpdatedAt])

  // Close conflict diff dialog if conflict clears or active tab changes.
  useEffect(() => {
    if (!activeTab?.externalConflict && conflictDiffOpen) {
      setConflictDiffOpen(false)
    }
  }, [activeTab?.externalConflict, activeTab?.path, conflictDiffOpen])

  const copyPath = useCallback(
    async (path: string, format: FilePathFormat) => {
      try {
        await writePathToClipboard(format === 'absolute' ? absoluteFilePath(cwd, path) : path)
        setCopyNotice({ message: format === 'absolute' ? '已复制绝对路径' : '已复制相对路径' })
      } catch {
        setCopyNotice({ message: '复制失败，请检查剪贴板权限后重试。' })
      }
    },
    [cwd],
  )

  const copyText = useCallback(async (content: string) => {
    try {
      await writePathToClipboard(content)
      setCopyNotice({ message: '已复制到剪贴板' })
    } catch {
      setCopyNotice({ message: '复制失败，请检查剪贴板权限后重试。' })
    }
  }, [])

  const handleOpenExternal = useCallback(
    (relativePath: string) => {
      if (!onOpenExternalFile) return
      void Promise.resolve(onOpenExternalFile(relativePath)).catch((cause) => {
        setCopyNotice({ message: `外部应用打开失败：${cause instanceof Error ? cause.message : String(cause)}` })
      })
    },
    [onOpenExternalFile],
  )

  const loadImage = useCallback(
    async (relativePath: string): Promise<string> => {
      const result = await store.host.files.preview(root, relativePath)
      if (result.kind === 'image') return result.dataUrl
      if (result.kind === 'unsupported') {
        if (result.reason === 'too-large') throw new Error('图片超过 8 MiB 预览上限')
        throw new Error('该文件不是支持预览的图片格式')
      }
      throw new Error('目标文件不是图片')
    },
    [store, root],
  )

  const openTreeFile = useCallback(
    (path: string, activate = true) => {
      void store.openFile(root, path, { activate })
      if (activate && narrowTree) setDrawerOpen(false)
    },
    [store, root, narrowTree],
  )

  const handleToggleDirectory = useCallback(
    (path: string) => {
      store.toggleDirectory(root, path)
    },
    [store, root],
  )

  const openMarkdownLink = useCallback(
    (path: string, hash?: string) => {
      void store.openFile(root, path, { pinned: true, hash })
    },
    [store, root],
  )

  const handleRequestClose = useCallback(
    (paths: string[]) => {
      if (!paths.length) return
      const current = store.state(root)
      const dirtyTargets = paths.filter((p) => tabDirty(current.tabs.find((t) => t.path === p)))
      if (dirtyTargets.length > 0) {
        setPendingClosePaths(paths)
      } else {
        store.closeTabs(root, paths)
      }
    },
    [store, root],
  )

  const handleRevealInTree = useCallback(
    (path: string) => {
      if (!path) return
      const current = store.state(root)
      if (!treeShown && visible) {
        suppressNextAutoRevealRef.current = true
      }
      if (narrowTree) {
        setDrawerOpen(true)
      } else if (current.treeHidden) {
        store.setTreeHidden(root, false)
      }
      if (current.query) {
        store.update(root, { query: '' })
      }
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

  const handleToggleTree = useCallback(() => {
    if (narrowTree) {
      setDrawerOpen((open) => !open)
    } else {
      store.setTreeHidden(root, !store.state(root).treeHidden)
    }
  }, [store, root, narrowTree])

  const handleToggleMode = useCallback(
    (mode: FileTabMode) => {
      if (!activeTab) return
      store.setTabMode(root, activeTab.path, mode)
    },
    [store, root, activeTab],
  )

  const handleNavigateHeading = useCallback((id: string) => {
    setNavigateToHash((prev) => ({ id, seq: (prev?.seq ?? 0) + 1 }))
  }, [])

  const handleClearPendingNav = useCallback(() => {
    if (activeTab) store.clearPendingNavigation(root, activeTab.path)
  }, [store, root, activeTab])

  const handleScrollTopChange = useCallback(
    (scrollTop: number) => {
      if (activeTab) store.setTabScrollTop(root, activeTab.path, scrollTop)
    },
    [store, root, activeTab],
  )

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

  const handleToggleMarkdownTask = useCallback(
    (lineNumber: number, checked: boolean) => {
      if (!activeTab) return
      void store.toggleMarkdownTask(root, activeTab.path, lineNumber, checked)
    },
    [store, root, activeTab],
  )

  const canCreate = store.canCreate()
  const canRename = store.canRename()
  const canDelete = store.canDelete()

  const activeHeadings = useMemo(() => {
    if (!activeTab || !activeMarkdown || activeTab.preview?.kind !== 'text') return []
    const fm = parseFrontmatter(activeTab.draft)
    return extractTocHeadings(fm ? fm.body : activeTab.draft)
  }, [activeTab, activeMarkdown])

  const pendingDirtyTabs = useMemo(() => {
    if (!pendingClosePaths) return []
    return pendingClosePaths
      .map((p) => state.tabs.find((t) => t.path === p))
      .filter((t): t is NonNullable<typeof t> => tabDirty(t))
  }, [pendingClosePaths, state.tabs])

  const treeContent = (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden border-r border-border/70 bg-background">
      <div
        className={cn(
          'flex shrink-0 items-center justify-between gap-1 border-b border-border/70 px-2',
          mobile ? 'min-h-10 py-1' : 'h-9',
        )}
      >
        <span className="min-w-0 truncate pl-0.5 text-xs font-medium text-muted-foreground">目录</span>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="在目录中定位当前文件"
            title="在目录中定位当前文件"
            disabled={!state.activePath}
            onClick={() => handleRevealInTree(state.activePath)}
            className={cn(mobile ? 'size-9' : 'size-6')}
          >
            <LocateFixed className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="折叠全部目录"
            title="折叠全部目录"
            disabled={!state.expanded.length}
            onClick={() => store.collapseAllDirectories(root)}
            className={cn(mobile ? 'size-9' : 'size-6')}
          >
            <ChevronsDownUp className="size-3.5" />
          </Button>
          {canCreate && (
            <>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="新建文件"
                title="新建文件"
                onClick={() => openCreateDialog('file', '')}
                className={cn(mobile ? 'size-9' : 'size-6')}
              >
                <FilePlus className="size-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="新建文件夹"
                title="新建文件夹"
                onClick={() => openCreateDialog('directory', '')}
                className={cn(mobile ? 'size-9' : 'size-6')}
              >
                <FolderPlus className="size-3.5" />
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="刷新文件目录"
            title="刷新文件目录"
            onClick={() => void store.refresh(root)}
            className={cn(mobile ? 'size-9' : 'size-6')}
          >
            <RefreshCw className="size-3.5" />
          </Button>
          {narrowTree && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="关闭文件目录"
              title="关闭文件目录"
              onClick={() => setDrawerOpen(false)}
              className={cn(mobile ? 'size-9' : 'size-6')}
            >
              <X className="size-4" />
            </Button>
          )}
        </div>
      </div>
      <div className="shrink-0 border-b border-border/60 px-2 py-1.5">
        <div className="relative min-w-0">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={treeSearchInputRef}
            aria-label="搜索文件名"
            placeholder="搜索文件名"
            autoFocus={false}
            value={state.query}
            disabled={!store.capabilities?.fileOperations?.includes('search')}
            onChange={(event) => store.update(root, { query: event.target.value })}
            className={cn('w-full rounded-lg bg-secondary/40 pl-7', mobile ? 'h-10 text-base' : 'h-7 text-xs')}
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
        onCloseTab={(path) => handleRequestClose([path])}
        onNewFile={(dir) => openCreateDialog('file', dir)}
        onNewFolder={(dir) => openCreateDialog('directory', dir)}
        onRename={openRenameDialog}
        onDelete={openDeleteDialog}
        onOpenExternalFile={onOpenExternalFile ? handleOpenExternal : undefined}
      >
        {isSearching ? (
          <>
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
                  onClick={() => openTreeFile(entry.relativePath, true)}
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
                    'file-tree-row relative flex w-full items-center gap-2 px-3 text-left transition-colors hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring',
                    mobile ? 'min-h-11 py-2.5' : 'py-2',
                    isActive && 'bg-primary/15 font-medium text-foreground',
                  )}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-0 w-[2px] bg-primary"
                    />
                  )}
                  <FileIcon path={entry.name} className="shrink-0" />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <span className={cn('block', isDeleted && 'line-through text-muted-foreground')}>{entry.name}</span>
                    <span className="block text-[10px] text-muted-foreground">{entry.relativePath}</span>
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
              <p role="status" className="p-3 text-muted-foreground">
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
          </>
        ) : (
          <Directory
            store={store}
            root={root}
            path=""
            mobile={mobile}
            decoration={decoration}
            onOpenFile={openTreeFile}
            onToggleDirectory={handleToggleDirectory}
            depth={0}
          />
        )}
      </FileListPathMenu>
    </div>
  )

  return (
    <section
      ref={panelRef}
      aria-label="文件工作台"
      tabIndex={-1}
      onKeyDown={handlePanelKeyDown}
      className="files-workbench relative flex min-h-0 flex-1 flex-col text-xs focus:outline-none"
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
                className="absolute inset-y-0 right-0 z-10 w-2 translate-x-1/2 touch-none cursor-col-resize hover:bg-primary/20 focus-visible:bg-primary/20 focus-visible:outline-none"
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
              />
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

        {/* Right workbench pane: TabBar + Breadcrumb + FindBar + Notices + Active Document */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <FileTabBar
            tabs={state.tabs}
            activePath={state.activePath}
            hasAbsolutePath={Boolean(cwd)}
            mobile={mobile}
            onActivate={(path) => store.activateTab(root, path)}
            onRequestClose={handleRequestClose}
            onRevealInTree={handleRevealInTree}
            onCopyPath={(path, format) => void copyPath(path, format)}
            onReorder={(sourcePath, targetIndex) => store.reorderTab(root, sourcePath, targetIndex)}
            onOpenExternalFile={onOpenExternalFile ? handleOpenExternal : undefined}
          />

          <FileBreadcrumb
            tab={activeTab}
            canWrite={activeCanWrite}
            hasAbsolutePath={Boolean(cwd)}
            treeHidden={state.treeHidden}
            narrowTree={narrowTree}
            mobile={mobile}
            fullWidth={fullWidth}
            wideOutline={wideOutline}
            outlineOpen={outlineOpen}
            headings={activeHeadings}
            activeHeadingId={activeHeadingId}
            canGoBack={store.canGoBack(state)}
            canGoForward={store.canGoForward(state)}
            onGoBack={() => void store.goBack(root)}
            onGoForward={() => void store.goForward(root)}
            onToggleTree={handleToggleTree}
            onToggleMode={handleToggleMode}
            onToggleOutlineSidebar={() => setOutlineOpen((open) => !open)}
            onNavigateHeading={handleNavigateHeading}
            onToggleFullWidth={onToggleFullWidth}
            findOpen={fileFind.open}
            onOpenFind={
              isTextTab
                ? () => {
                    if (fileFind.open) fileFind.controllerRef.current?.focusInput()
                    else fileFind.openFind()
                  }
                : undefined
            }
            onReload={() => {
              if (activeTab) void store.reloadTab(root, activeTab.path)
            }}
            onSave={() => {
              if (activeTab) void store.saveTab(root, activeTab.path)
            }}
            onCopyPath={(path, format) => void copyPath(path, format)}
            onQuoteDocument={
              activeTab && onQuoteToComposer ? () => onQuoteToComposer(buildWholeDocumentReference()) : undefined
            }
            onAskSideChatDocument={
              activeTab && onAskSideChat ? () => onAskSideChat(buildWholeDocumentReference()) : undefined
            }
            onOpenExternalFile={onOpenExternalFile ? handleOpenExternal : undefined}
          />

          {compactFind && (
            <FileFindBar
              open={fileFind.open && isTextTab}
              openSeq={fileFind.openSeq}
              adapter={fileFind.adapter}
              documentKey={findDocumentKey}
              contentLength={activeTab?.draft.length ?? 0}
              visible={visible}
              compact
              mobile={mobile}
              options={fileFind.options}
              onOptionsChange={fileFind.setOptions}
              snapshot={fileFind.snapshot}
              onSnapshotChange={fileFind.setSnapshot}
              onClose={fileFind.closeFind}
              controllerRef={fileFind.controllerRef}
            />
          )}

          {copyNotice && (
            <p
              role="status"
              className="shrink-0 border-b border-border/50 bg-secondary/30 px-3 py-1 text-muted-foreground"
            >
              {copyNotice.message}
            </p>
          )}

          {state.error && (
            <p role="alert" className="shrink-0 break-words border-b border-border px-3 py-2 text-destructive">
              {state.error}
            </p>
          )}

          {/* External conflict non-blocking banner */}
          {activeTab?.externalConflict && (
            <div
              role="status"
              className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/60 px-3 py-1.5 text-xs"
            >
              <span className="flex items-center gap-1.5 text-foreground">
                <AlertTriangle className="size-3.5 shrink-0 text-primary" />
                文件已被外部修改，本地仍有未保存改动。
              </span>
              <div className="flex items-center gap-1.5">
                {activeTab.externalConflict.preview.kind === 'text' && (
                  <Button
                    size="sm"
                    variant="outline"
                    className={cn(mobile ? 'h-9' : 'h-6 px-2 text-[11px]')}
                    onClick={() => setConflictDiffOpen(true)}
                  >
                    查看差异
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  className={cn(mobile ? 'h-9' : 'h-6 px-2 text-[11px]')}
                  onClick={() => store.resolveExternalConflict(root, activeTab.path, 'reload')}
                >
                  重新加载
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className={cn(mobile ? 'h-9' : 'h-6 px-2 text-[11px]')}
                  onClick={() => store.resolveExternalConflict(root, activeTab.path, 'keep-local')}
                >
                  保留本地
                </Button>
              </div>
            </div>
          )}

          {/* Dirty tab deleted on disk banner */}
          {activeTab?.deletedOnDisk && activeDirty && (
            <div
              role="alert"
              className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-destructive/10 px-3 py-1.5 text-xs text-destructive"
            >
              <span className="flex items-center gap-1.5">
                <FileWarning className="size-3.5 shrink-0" />
                磁盘文件已删除（可复制内容或关闭标签）。
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  className={cn(mobile ? 'h-9' : 'h-6 px-2 text-[11px]')}
                  onClick={() => void copyText(activeTab.draft)}
                >
                  <Copy className="size-3" />
                  复制内容
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className={cn(mobile ? 'h-9' : 'h-6 px-2 text-[11px]')}
                  onClick={() => store.closeTab(root, activeTab.path)}
                >
                  关闭标签
                </Button>
              </div>
            </div>
          )}

          {/* Save or inline error banner when preview exists */}
          {activeTab?.preview && activeTab.error && (
            <div
              role="alert"
              className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-destructive/10 px-3 py-1.5 text-xs text-destructive"
            >
              <span className="min-w-0 flex-1 break-words">{activeTab.error}</span>
              {activeDirty && activeCanWrite && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={activeTab.saving}
                  className={cn(mobile ? 'h-9' : 'h-6 px-2 text-[11px]')}
                  onClick={() => void store.saveTab(root, activeTab.path)}
                >
                  重试保存
                </Button>
              )}
            </div>
          )}

          {/* Main content area */}
          <div ref={contentAreaRef} className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {activeTab && activeTab.preview?.kind === 'text' && (
              <FileSelectionMenu
                containerRef={contentAreaRef}
                editorViewRef={editorViewRef}
                root={root}
                path={activeTab.path}
                revision={activeRevision}
                dirty={activeDirty}
                activeHeadingId={activeMarkdown ? activeHeadingId : undefined}
                enabled={visible}
                dismissKey={fileFind.dismissSelectionSeq}
                mobile={mobile}
                onQuoteToComposer={onQuoteToComposer}
                onAskSideChat={onAskSideChat}
                onCopyText={(text) => void copyText(text)}
              />
            )}

            {!activeTab ? (
              <EmptyWorkbench
                recentPaths={state.recentPaths}
                mobile={mobile}
                narrowTree={narrowTree}
                onOpenRecent={(path) => void store.openFile(root, path, { pinned: true })}
                onOpenTree={() => setDrawerOpen(true)}
                onOpenQuickOpen={() => setQuickOpen(true)}
              />
            ) : activeTab.loading && !activeTab.preview ? (
              <p role="status" aria-busy="true" className="ui-loading-delayed p-5 text-muted-foreground">
                正在读取文件…
              </p>
            ) : activeTab.deletedOnDisk && !activeDirty ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
                <FileWarning className="size-8 text-muted-foreground" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-foreground">磁盘文件已删除</p>
                  <p className="max-w-md break-all text-xs text-muted-foreground">{activeTab.path}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => void store.reloadTab(root, activeTab.path)}>
                    重新检查
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => store.closeTab(root, activeTab.path)}>
                    关闭标签
                  </Button>
                </div>
              </div>
            ) : activeTab.error && !activeTab.preview ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
                <AlertTriangle className="size-8 text-destructive/80" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-foreground">无法读取文件</p>
                  <p className="max-w-md break-words text-xs text-destructive">{activeTab.error}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => void store.reloadTab(root, activeTab.path)}>
                    <RefreshCw className="size-3.5" />
                    重试
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => store.closeTab(root, activeTab.path)}>
                    关闭标签
                  </Button>
                </div>
              </div>
            ) : activeTab.preview?.kind === 'text' ? (
              activeMarkdown && effectiveMode === 'preview' ? (
                <FileMarkdown
                  filePath={activeTab.path}
                  initialHash={activeTab.pendingHash}
                  navigateToHash={navigateToHash}
                  onHashHandled={handleClearPendingNav}
                  loadImage={loadImage}
                  onOpenFile={openMarkdownLink}
                  initialScrollTop={activeTab.scrollTop}
                  onScrollTopChange={handleScrollTopChange}
                  showOutlineSidebar={wideOutline && outlineOpen}
                  onCloseOutlineSidebar={() => setOutlineOpen(false)}
                  onActiveHeadingChange={setActiveHeadingId}
                  canToggleTasks={activeCanWrite && !activeTab.externalConflict && !activeTab.deletedOnDisk}
                  onToggleTask={handleToggleMarkdownTask}
                  contentRef={markdownContentRef}
                  overlay={
                    !compactFind ? (
                      <FileFindBar
                        open={fileFind.open && isTextTab}
                        openSeq={fileFind.openSeq}
                        adapter={fileFind.adapter}
                        documentKey={findDocumentKey}
                        contentLength={activeTab.draft.length}
                        visible={visible}
                        options={fileFind.options}
                        onOptionsChange={fileFind.setOptions}
                        snapshot={fileFind.snapshot}
                        onSnapshotChange={fileFind.setSnapshot}
                        onClose={fileFind.closeFind}
                        controllerRef={fileFind.controllerRef}
                      />
                    ) : undefined
                  }
                >
                  {activeTab.draft}
                </FileMarkdown>
              ) : activeMarkdown && effectiveMode === 'split' ? (
                <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
                  <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-r border-border/70">
                    {!compactFind && (
                      <FileFindBar
                        open={fileFind.open && isTextTab}
                        openSeq={fileFind.openSeq}
                        adapter={fileFind.adapter}
                        documentKey={findDocumentKey}
                        contentLength={activeTab.draft.length}
                        visible={visible}
                        options={fileFind.options}
                        onOptionsChange={fileFind.setOptions}
                        snapshot={fileFind.snapshot}
                        onSnapshotChange={fileFind.setSnapshot}
                        onClose={fileFind.closeFind}
                        controllerRef={fileFind.controllerRef}
                      />
                    )}
                    <Suspense
                      fallback={
                        <p role="status" className="p-5 text-muted-foreground">
                          正在加载编辑器…
                        </p>
                      }
                    >
                      <FileEditor
                        path={activeTab.path}
                        content={activeTab.draft}
                        editable={activeCanWrite}
                        onChange={(value) => store.editTab(root, activeTab.path, value)}
                        line={activeTab.pendingLine}
                        endLine={activeTab.pendingEndLine}
                        column={activeTab.pendingColumn}
                        cacheKey={`${rootId}:${activeTab.path}`}
                        loadId={activeTab.loadId}
                        scrollTop={activeTab.scrollTop}
                        onScrollChange={handleScrollTopChange}
                        onLineHandled={handleClearPendingNav}
                        subscribeEvict={store.subscribeEvict}
                        referencedRanges={activeReferencedRanges}
                        onReferenceLines={onQuoteToComposer ? handleReferenceLines : undefined}
                        editorViewRef={editorViewRef}
                        onRequestFind={fileFind.openFind}
                        onRequestFindStep={fileFind.stepFind}
                        onRequestFindClose={handleEditorEscapeFind}
                        onDocChanged={handleEditorDocChanged}
                        findRulerPositions={fileFind.snapshot.rulerPositions}
                        findOpen={fileFind.open}
                      />
                    </Suspense>
                  </div>
                  <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                    <FileMarkdown
                      filePath={activeTab.path}
                      initialHash={activeTab.pendingHash}
                      navigateToHash={navigateToHash}
                      onHashHandled={handleClearPendingNav}
                      loadImage={loadImage}
                      onOpenFile={openMarkdownLink}
                      showOutlineSidebar={false}
                      onActiveHeadingChange={setActiveHeadingId}
                      canToggleTasks={activeCanWrite && !activeTab.externalConflict && !activeTab.deletedOnDisk}
                      onToggleTask={handleToggleMarkdownTask}
                    >
                      {activeTab.draft}
                    </FileMarkdown>
                  </div>
                </div>
              ) : (
                <>
                  {!compactFind && (
                    <FileFindBar
                      open={fileFind.open && isTextTab}
                      openSeq={fileFind.openSeq}
                      adapter={fileFind.adapter}
                      documentKey={findDocumentKey}
                      contentLength={activeTab.draft.length}
                      visible={visible}
                      options={fileFind.options}
                      onOptionsChange={fileFind.setOptions}
                      snapshot={fileFind.snapshot}
                      onSnapshotChange={fileFind.setSnapshot}
                      onClose={fileFind.closeFind}
                      controllerRef={fileFind.controllerRef}
                    />
                  )}
                  <Suspense
                    fallback={
                      <p role="status" className="p-5 text-muted-foreground">
                        正在加载编辑器…
                      </p>
                    }
                  >
                    <FileEditor
                      path={activeTab.path}
                      content={activeTab.draft}
                      editable={effectiveMode === 'edit' && activeCanWrite}
                      onChange={(value) => store.editTab(root, activeTab.path, value)}
                      line={activeTab.pendingLine}
                      endLine={activeTab.pendingEndLine}
                      column={activeTab.pendingColumn}
                      cacheKey={`${rootId}:${activeTab.path}`}
                      loadId={activeTab.loadId}
                      scrollTop={activeTab.scrollTop}
                      onScrollChange={handleScrollTopChange}
                      onLineHandled={handleClearPendingNav}
                      subscribeEvict={store.subscribeEvict}
                      referencedRanges={activeReferencedRanges}
                      onReferenceLines={onQuoteToComposer ? handleReferenceLines : undefined}
                      editorViewRef={editorViewRef}
                      onRequestFind={fileFind.openFind}
                      onRequestFindStep={fileFind.stepFind}
                      onRequestFindClose={handleEditorEscapeFind}
                      onDocChanged={handleEditorDocChanged}
                      findRulerPositions={fileFind.snapshot.rulerPositions}
                      findOpen={fileFind.open}
                    />
                  </Suspense>
                </>
              )
            ) : activeTab.preview?.kind === 'image' ? (
              <ImagePreview key={activeTab.path} src={activeTab.preview.dataUrl} size={activeTab.preview.size} />
            ) : activeTab.preview?.kind === 'unsupported' ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-muted-foreground">
                <p>
                  {activeTab.preview.reason === 'too-large'
                    ? '文件过大，文本上限为 1 MiB，图片上限为 8 MiB。'
                    : activeTab.preview.reason === 'encoding'
                      ? '文件不是有效的 UTF-8 文本，暂不支持预览。'
                      : '二进制文件暂不支持预览。'}
                </p>
                {onOpenExternalFile && (
                  <Button size="sm" variant="outline" onClick={() => handleOpenExternal(activeTab.path)}>
                    <ExternalLink className="size-3.5" />
                    在外部应用打开
                  </Button>
                )}
              </div>
            ) : (
              <p role="status" className="p-5 text-muted-foreground">
                正在读取文件…
              </p>
            )}
          </div>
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
        onSelectFile={(path) => void store.openFile(root, path, { pinned: true })}
      />

      {/* File CRUD Dialogs: Create / Rename / Delete */}
      <Dialog
        open={crudDialog !== undefined}
        onOpenChange={(open) => {
          if (!open && !crudBusy) setCrudDialog(undefined)
        }}
      >
        <DialogContent>
          {crudDialog?.kind === 'create' && (
            <>
              <DialogTitle>{crudDialog.entryKind === 'file' ? '新建文件' : '新建文件夹'}</DialogTitle>
              <DialogDescription>输入相对于工作区根目录的路径。</DialogDescription>
              <form
                className="space-y-3"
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
                  <p role="alert" className="text-xs text-destructive">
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
                className="space-y-3"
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
                  <p role="alert" className="text-xs text-destructive">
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
              <p className="rounded-md border border-border/70 bg-secondary/40 px-3 py-2 font-mono text-xs text-foreground [overflow-wrap:anywhere]">
                {crudDialog.path}
              </p>
              {crudError && (
                <p role="alert" className="text-xs text-destructive">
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

      {/* External conflict line-level diff dialog */}
      {activeTab?.externalConflict?.preview.kind === 'text' && (
        <FileConflictDiffDialog
          open={conflictDiffOpen}
          onOpenChange={setConflictDiffOpen}
          path={activeTab.path}
          diskContent={activeTab.externalConflict.preview.content.replace(/\r\n/g, '\n')}
          localContent={activeTab.draft}
          onAcceptDisk={() => store.resolveExternalConflict(root, activeTab.path, 'reload')}
          onKeepLocal={() => store.resolveExternalConflict(root, activeTab.path, 'keep-local')}
        />
      )}

      {/* Dirty tab close confirmation dialog */}
      <Dialog
        open={pendingClosePaths !== undefined}
        onOpenChange={(open) => {
          if (!open && !closingSaveBusy) setPendingClosePaths(undefined)
        }}
      >
        <DialogContent>
          <DialogTitle>
            {pendingDirtyTabs.length <= 1
              ? `是否保存对 ${baseName(pendingDirtyTabs[0]?.path ?? '')} 的修改？`
              : `有 ${pendingDirtyTabs.length} 个文件存在未保存修改`}
          </DialogTitle>
          <DialogDescription>
            {pendingDirtyTabs.length <= 1
              ? '关闭标签前可保存修改，或直接丢弃未保存内容。'
              : '关闭这些标签前可全部保存，或丢弃未保存内容。'}
          </DialogDescription>
          {pendingDirtyTabs.length > 1 && (
            <ul className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-border/60 bg-secondary/20 p-2 text-xs text-muted-foreground">
              {pendingDirtyTabs.map((tab) => (
                <li key={tab.path} className="truncate">
                  {tab.path}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" disabled={closingSaveBusy} onClick={() => setPendingClosePaths(undefined)}>
              取消
            </Button>
            <Button
              variant="outline"
              disabled={closingSaveBusy}
              onClick={() => {
                const paths = pendingClosePaths!
                setPendingClosePaths(undefined)
                store.closeTabs(root, paths)
              }}
            >
              丢弃修改
            </Button>
            <Button
              disabled={closingSaveBusy}
              onClick={async () => {
                const paths = pendingClosePaths!
                setClosingSaveBusy(true)
                try {
                  let allOk = true
                  for (const tab of pendingDirtyTabs) {
                    const ok = await store.saveTab(root, tab.path)
                    if (!ok) allOk = false
                  }
                  if (allOk) {
                    setPendingClosePaths(undefined)
                    store.closeTabs(root, paths)
                  }
                } finally {
                  setClosingSaveBusy(false)
                }
              }}
            >
              {closingSaveBusy ? '保存中…' : '保存并关闭'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  )
}

function EmptyWorkbench({
  recentPaths,
  mobile,
  narrowTree,
  onOpenRecent,
  onOpenTree,
  onOpenQuickOpen,
}: {
  recentPaths: string[]
  mobile: boolean
  narrowTree: boolean
  onOpenRecent: (path: string) => void
  onOpenTree: () => void
  onOpenQuickOpen: () => void
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-y-auto p-6">
      <div className="flex flex-col items-center gap-2 text-center text-muted-foreground">
        <FileIcon path="" directory expanded className="size-8 opacity-80" />
        <p className="text-sm text-foreground">从左侧目录选择文件开始浏览或编辑</p>
        <p className="text-xs text-muted-foreground">按 ⌘P / Ctrl+P 快速打开</p>
        <div className="mt-1 flex items-center gap-2">
          {narrowTree && (
            <Button size="sm" variant="outline" onClick={onOpenTree}>
              <PanelLeft className="size-3.5" />
              打开文件目录
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={onOpenQuickOpen}>
            <Search className="size-3.5" />
            快速打开
          </Button>
        </div>
      </div>

      {recentPaths.length > 0 && (
        <div className="w-full max-w-sm space-y-1.5">
          <div className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-muted-foreground">
            <Clock className="size-3" />
            <span>最近打开</span>
          </div>
          <ul className="divide-y divide-border/40 rounded-lg border border-border/60 bg-card/40">
            {recentPaths.map((path) => (
              <li key={path}>
                <button
                  type="button"
                  onClick={() => onOpenRecent(path)}
                  className={cn(
                    'flex w-full items-center gap-2 px-3 text-left transition-colors hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring',
                    mobile ? 'min-h-11 py-2' : 'py-2',
                  )}
                >
                  <FileIcon path={baseName(path)} className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs text-foreground">{baseName(path)}</span>
                    <span className="block truncate text-[10px] text-muted-foreground">{path}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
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
    onOpenFile: (path: string, activate?: boolean) => void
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
          onClick={() => {
            if (directory) {
              setVisited(true)
              onToggleDirectory(entry.relativePath)
            } else {
              onOpenFile(entry.relativePath, true)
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
            'file-tree-row relative flex w-full items-center gap-1.5 pr-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring',
            mobile ? 'min-h-11 py-2' : 'h-8',
            isActive ? 'bg-primary/15 font-medium text-foreground' : 'hover:bg-secondary/50',
          )}
        >
          {isActive && (
            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-[2px] bg-primary" />
          )}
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
  onOpenFile: (path: string, activate?: boolean) => void
  onToggleDirectory: (path: string) => void
  depth: number
}) {
  const entries = useSyncExternalStore(store.subscribe, () => store.state(root).entries[path])
  useEffect(() => {
    void store.loadDirectory(root, path)
  }, [store, root, path])
  if (!entries) return <p className="px-3 py-2 text-muted-foreground">正在读取目录…</p>
  return (
    <ul>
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

function ImagePreview({ src, size }: { src: string; size: number }) {
  const [actual, setActual] = useState(false)
  const [dimensions, setDimensions] = useState('')
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="file-image-stage flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
        <img
          src={src}
          alt="文件预览"
          className={actual ? 'max-w-none shrink-0' : 'max-h-full max-w-full object-contain'}
          onLoad={(event) => {
            const image = event.currentTarget
            setDimensions(`${image.naturalWidth} × ${image.naturalHeight}`)
          }}
        />
      </div>
      <div className="flex shrink-0 items-center justify-between border-t border-border px-3 py-2 text-muted-foreground">
        <span>
          {dimensions} · {(size / 1024).toFixed(1)} KiB
        </span>
        <Button size="sm" variant="ghost" onClick={() => setActual(!actual)}>
          {actual ? '适应窗口' : '实际大小'}
        </Button>
      </div>
    </div>
  )
}
