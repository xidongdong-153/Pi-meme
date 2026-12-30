import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
} from 'react'
import { AlertTriangle, ExternalLink, PanelLeft, RefreshCw } from 'lucide-react'
import type { EditorView } from '@codemirror/view'
import type { WorkspaceRef } from '@pi-meme/contracts/app-host'
import { sameWorkspaceRoot, type FileCodeReference, type FileSelectionInput } from '@pi-meme/contracts/file-references'
import { Button } from '@pi-meme/ui/components/ui/button'
import { cn } from '@pi-meme/ui/lib/utils'
import { FileBreadcrumb } from './file-breadcrumb'
import { FileConflictDiffDialog } from './file-conflict-diff'
import { FileFindBar } from './file-find-bar'
import { FileMarkdown } from './file-markdown'
import { useFileFind, type FileFindMode } from './use-file-find'
import { absoluteFilePath, writePathToClipboard, type FilePathFormat } from './file-path-menu'
import type { FileEditorLineRange, FileEditorSelectionRange } from './file-editor'
import { FileSelectionMenu } from './file-selection-menu'
import {
  isMarkdownPath,
  projectGroupTabs,
  projectTabInGroup,
  tabDirty,
  workspaceRootKey,
  type FileStore,
  type FileTabMode,
  type FileTabState,
} from './file-store'
import { groupById, instanceEditorCacheKey, type GroupId } from './file-groups'
import { FileTabBar } from './file-tab-bar'
import { extractTocHeadings, parseFrontmatter } from './markdown-utils'

type FileFindController = ReturnType<typeof useFileFind>

const FileEditor = lazy(() => import('./file-editor').then((module) => ({ default: module.FileEditor })))

const GroupTextContent = memo(
  ({
    store,
    root,
    activeTab,
    activeMarkdown,
    effectiveMode,
    activeCanWrite,
    markdownImageCache,
    compactFind,
    findVisible,
    wideOutline,
    outlineOpen,
    navigateToHash,
    fileFind,
    findDocumentKey,
    editorViewRef,
    markdownContentRef,
    activeReferencedRanges,
    onReferenceLines,
    loadImage,
    openMarkdownLink,
    handleClearPendingNav,
    handleScrollTopChange,
    setOutlineOpen,
    setActiveHeadingId,
    handleToggleMarkdownTask,
    handleEditorEscapeFind,
    handleEditorDocChanged,
  }: {
    store: FileStore
    root: WorkspaceRef
    activeTab: FileTabState
    activeMarkdown: boolean
    effectiveMode: FileTabMode
    activeCanWrite: boolean
    markdownImageCache: Map<string, string>
    compactFind: boolean
    findVisible: boolean
    wideOutline: boolean
    outlineOpen: boolean
    navigateToHash?: { id: string; seq: number }
    fileFind: FileFindController
    findDocumentKey: string
    editorViewRef: RefObject<EditorView | null>
    markdownContentRef: MutableRefObject<HTMLDivElement | null>
    activeReferencedRanges: readonly FileEditorLineRange[]
    onReferenceLines?: (ranges: FileEditorSelectionRange[]) => void
    loadImage: (relativePath: string) => Promise<string>
    openMarkdownLink: (path: string, hash?: string) => void
    handleClearPendingNav: () => void
    handleScrollTopChange: (scrollTop: number) => void
    setOutlineOpen: Dispatch<SetStateAction<boolean>>
    setActiveHeadingId: Dispatch<SetStateAction<string>>
    handleToggleMarkdownTask: (lineNumber: number, checked: boolean) => void
    handleEditorEscapeFind: () => boolean
    handleEditorDocChanged: () => void
  }) => {
    const deferredDraft = useDeferredValue(activeTab.draft)
    const renderFindBar = () => (
      <FileFindBar
        open={fileFind.open}
        openSeq={fileFind.openSeq}
        adapter={fileFind.adapter}
        documentKey={findDocumentKey}
        contentLength={activeTab.draft.length}
        visible={findVisible}
        options={fileFind.options}
        onOptionsChange={fileFind.setOptions}
        snapshot={fileFind.snapshot}
        onSnapshotChange={fileFind.setSnapshot}
        onClose={fileFind.closeFind}
        controllerRef={fileFind.controllerRef}
      />
    )

    const editorCacheKey = instanceEditorCacheKey(workspaceRootKey(root), activeTab.instanceId)
    const editorNode = (
      <FileEditor
        path={activeTab.path}
        content={activeTab.draft}
        editable={effectiveMode === 'edit' && activeCanWrite}
        onChange={(value) => store.editTab(root, activeTab.path, value)}
        line={activeTab.pendingLine}
        lineSeq={activeTab.navSeq}
        endLine={activeTab.pendingEndLine}
        column={activeTab.pendingColumn}
        cacheKey={editorCacheKey}
        loadId={activeTab.loadId}
        scrollTop={activeTab.scrollTop}
        onScrollChange={handleScrollTopChange}
        onLineHandled={handleClearPendingNav}
        subscribeEvict={store.subscribeEvict}
        referencedRanges={activeReferencedRanges}
        onReferenceLines={onReferenceLines}
        editorViewRef={editorViewRef}
        onRequestFind={fileFind.openFind}
        onRequestFindStep={fileFind.stepFind}
        onRequestFindClose={handleEditorEscapeFind}
        onDocChanged={handleEditorDocChanged}
        findRulerPositions={fileFind.snapshot.rulerPositions}
        findOpen={fileFind.open}
      />
    )

    if (activeMarkdown && effectiveMode === 'preview') {
      return (
        <FileMarkdown
          filePath={activeTab.path}
          initialHash={activeTab.pendingHash}
          navigateToHash={navigateToHash}
          onHashHandled={handleClearPendingNav}
          loadImage={loadImage}
          imageCache={markdownImageCache}
          onOpenFile={openMarkdownLink}
          initialScrollTop={activeTab.scrollTop}
          onScrollTopChange={handleScrollTopChange}
          showOutlineSidebar={wideOutline && outlineOpen}
          onCloseOutlineSidebar={() => setOutlineOpen(false)}
          onActiveHeadingChange={setActiveHeadingId}
          canToggleTasks={activeCanWrite && !activeTab.externalConflict && !activeTab.deletedOnDisk}
          onToggleTask={handleToggleMarkdownTask}
          contentRef={markdownContentRef}
          overlay={!compactFind ? renderFindBar() : undefined}
        >
          {deferredDraft}
        </FileMarkdown>
      )
    }

    if (activeMarkdown && effectiveMode === 'split') {
      return (
        <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-r border-[var(--surface-hairline)]">
            {!compactFind && renderFindBar()}
            <Suspense
              fallback={
                <p role="status" className="ui-loading-delayed p-4 text-muted-foreground">
                  正在加载编辑器…
                </p>
              }
            >
              {editorNode}
            </Suspense>
          </div>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <FileMarkdown
              filePath={activeTab.path}
              initialHash={activeTab.pendingHash}
              navigateToHash={navigateToHash}
              onHashHandled={handleClearPendingNav}
              loadImage={loadImage}
              imageCache={markdownImageCache}
              onOpenFile={openMarkdownLink}
              showOutlineSidebar={false}
              onActiveHeadingChange={setActiveHeadingId}
              canToggleTasks={activeCanWrite && !activeTab.externalConflict && !activeTab.deletedOnDisk}
              onToggleTask={handleToggleMarkdownTask}
            >
              {deferredDraft}
            </FileMarkdown>
          </div>
        </div>
      )
    }

    return (
      <>
        {!compactFind && renderFindBar()}
        <Suspense
          fallback={
            <p role="status" className="ui-loading-delayed p-4 text-muted-foreground">
              正在加载编辑器…
            </p>
          }
        >
          {editorNode}
        </Suspense>
      </>
    )
  },
)

export type FileGroupPaneProps = {
  store: FileStore
  root: WorkspaceRef
  groupId: GroupId
  splitActive: boolean
  splitCollapsed?: boolean
  isActiveGroup: boolean
  panelVisible: boolean
  mobile: boolean
  narrowTree: boolean
  treeHidden: boolean
  containerWidth: number
  cwd: string
  fileReferences?: readonly FileCodeReference[]
  onQuoteToComposer?: (references: FileSelectionInput[]) => void
  onAskSideChat?: (references: FileSelectionInput[]) => void
  onOpenExternalFile?: (relativePath: string) => void | Promise<void>
  onNotify: (message: string) => void
  onRequestCloseTabs: (groupId: GroupId, paths: string[]) => void
  onRequestSplitRight: (initialPath?: string, onSplit?: () => void) => void
  onRequestCloseGroup: (groupId: GroupId) => void
  onRequestOpenQuickOpen: () => void
  onRequestOpenTree: () => void
  onFocusGroup: () => void
  onRegisterFindCloser?: (groupId: GroupId, close: (opts?: { restoreFocus?: boolean }) => void) => void
  onRegisterFindOpener?: (groupId: GroupId, open: () => void) => void
  onRevealInTree: (path: string) => void
  recentPaths: readonly string[]
  stateTabs: ReturnType<FileStore['state']>['tabs']
}

export const FileGroupPane = memo(
  ({
    store,
    root,
    groupId,
    splitActive,
    splitCollapsed = false,
    isActiveGroup,
    panelVisible,
    mobile,
    narrowTree,
    treeHidden,
    containerWidth,
    cwd,
    fileReferences,
    onQuoteToComposer,
    onAskSideChat,
    onOpenExternalFile,
    onNotify,
    onRequestCloseTabs,
    onRequestSplitRight,
    onRequestCloseGroup,
    onRequestOpenQuickOpen,
    onRequestOpenTree,
    onFocusGroup,
    onRegisterFindCloser,
    onRegisterFindOpener,
    onRevealInTree,
    recentPaths,
    stateTabs,
  }: FileGroupPaneProps) => {
    const group = groupById(store.state(root).groups, groupId)
    const groupTabs = useMemo(
      () =>
        projectGroupTabs(
          { tabs: stateTabs },
          group ?? { id: groupId, tabs: [], activePath: '', navHistory: [], navIndex: -1 },
        ),
      [stateTabs, group],
    )
    const activePath = group?.activePath ?? ''
    const activeTab = activePath ? projectTabInGroup({ tabs: stateTabs }, group, activePath) : undefined

    const rootId = useMemo(() => workspaceRootKey(root), [root])
    const markdownImageCache = useMemo(() => store.getMarkdownImageCache(root), [store, root])

    const contentAreaRef = useRef<HTMLDivElement>(null)
    const markdownContentRef = useRef<HTMLDivElement | null>(null)
    const editorViewRef = useRef<EditorView | null>(null)
    const [contentAreaWidth, setContentAreaWidth] = useState(0)
    const [outlineOpen, setOutlineOpen] = useState(true)
    const [activeHeadingId, setActiveHeadingId] = useState('')
    const [navigateToHash, setNavigateToHash] = useState<{ id: string; seq: number }>()
    const [docChangeSeq, setDocChangeSeq] = useState(0)
    const [conflictDiffOpen, setConflictDiffOpen] = useState(false)

    useEffect(() => {
      const el = contentAreaRef.current
      if (!el || typeof ResizeObserver === 'undefined') return
      let wasHidden = el.getBoundingClientRect().width === 0 || el.getBoundingClientRect().height === 0
      const observer = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect
        const w = Math.round(rect?.width ?? 0)
        const h = Math.round(rect?.height ?? 0)
        setContentAreaWidth(w)
        if (w > 0 && h > 0 && wasHidden) {
          wasHidden = false
          // 容器从折叠隐藏（display:none）恢复可见时，恢复当前组记忆的滚动位置
          requestAnimationFrame(() => {
            const paneEl = el.closest<HTMLElement>('[data-editor-group]')
            const g = paneEl?.getAttribute('data-editor-group')
            if (g !== 'left' && g !== 'right') return
            const grp = groupById(store.state(root).groups, g)
            const path = grp?.activePath
            const ref = path ? grp?.tabs.find((tab) => tab.path === path) : undefined
            const target = ref?.scrollTop ?? 0
            if (target > 0) {
              const scroller =
                el.querySelector<HTMLElement>('.cm-scroller') ?? el.querySelector<HTMLElement>('.file-markdown')
              if (scroller && Math.abs(scroller.scrollTop - target) > 1) scroller.scrollTop = target
            }
          })
        } else if (w === 0 || h === 0) {
          wasHidden = true
        }
      })
      observer.observe(el)
      return () => observer.disconnect()
    }, [store, root])

    // 重置组内临时视图状态（不同标签切换时不跨文档残留大纲选中态；文档级冲突弹窗关闭）
    useEffect(() => {
      setConflictDiffOpen(false)
    }, [activePath])
    useEffect(() => {
      if (!activeTab?.externalConflict && conflictDiffOpen) setConflictDiffOpen(false)
    }, [activeTab?.externalConflict, conflictDiffOpen])

    const activeMarkdown = activeTab ? isMarkdownPath(activeTab.path) : false
    const activeCanWrite = store.canWrite(store.state(root), activeTab?.path) && !activeTab?.deletedOnDisk
    const activeDirty = tabDirty(activeTab)
    const activeRevision =
      activeTab?.preview?.kind === 'text' && activeTab.preview.revision ? activeTab.preview.revision : undefined

    // 双开同一文档时：两组都保留完整编辑能力，但由 FileStore 共享 draft；
    // 为避免非焦点组被动全文替换时光标/选区跳动，非活动组在未获得交互时仍由 FileEditor 自带 savedScroll 保持滚动。
    const effectiveMode: FileTabMode = activeTab
      ? activeTab.mode === 'split' && (!allowDocSplitFor(splitActive) || narrowTree || mobile)
        ? 'edit'
        : activeTab.mode
      : 'preview'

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
        const inlineSnippet = activeDirty || activeTab.deletedOnDisk
        onQuoteToComposer(
          ranges.map((range) => ({
            root,
            path: activeTab.path,
            pathScope: 'workspace',
            source: 'code',
            startLine: range.startLine,
            endLine: range.endLine,
            snippet: range.text,
            ...(range.truncated ? { truncated: true } : {}),
            ...(activeRevision ? { revision: activeRevision } : {}),
            ...(inlineSnippet ? { dirty: true } : {}),
          })),
        )
      },
      [activeTab?.path, activeTab?.deletedOnDisk, activeRevision, activeDirty, root, onQuoteToComposer],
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

    const isTextTab = Boolean(activeTab && activeTab.preview?.kind === 'text')
    const isTabLoading = Boolean(activeTab && activeTab.loading && !activeTab.preview)
    const isReadingMarkdown = Boolean(isTextTab && activeMarkdown && effectiveMode === 'preview')
    const findMode: FileFindMode = !isTextTab ? 'none' : isReadingMarkdown ? 'dom' : 'editor'
    const findVisible = panelVisible && (isActiveGroup || !splitActive)
    const fileFind = useFileFind({
      mode: findMode,
      loading: isTabLoading,
      fileKey: activeTab ? `${rootId}:${groupId}:${activeTab.path}` : '',
      visible: findVisible,
      editorViewRef,
      domRootRef: markdownContentRef,
    })

    const openFind = useCallback(() => {
      if (fileFind.open) fileFind.controllerRef.current?.focusInput()
      else fileFind.openFind()
    }, [fileFind.open, fileFind.openFind, fileFind.controllerRef])

    useEffect(() => {
      onRegisterFindCloser?.(groupId, fileFind.closeFind)
    }, [onRegisterFindCloser, groupId, fileFind.closeFind])

    useEffect(() => {
      onRegisterFindOpener?.(groupId, openFind)
    }, [onRegisterFindOpener, groupId, openFind])

    // 非活动组不响应全局查找步进快捷键（useFileFind 的 handleDocumentFindKeyDown 内部检查 visible）。
    const handleEditorDocChanged = useCallback(() => setDocChangeSeq((seq) => seq + 1), [])
    const handleEditorEscapeFind = useCallback(() => fileFind.closeFind({ restoreFocus: true }), [fileFind.closeFind])
    const findPaneWidth =
      activeMarkdown && effectiveMode === 'split' ? Math.floor(contentAreaWidth / 2) : contentAreaWidth
    const compactFind = mobile || (findPaneWidth > 0 && findPaneWidth < 480)
    const findDocumentKey = `${activeTab?.path ?? ''}:${activeTab?.loadId ?? 0}:${activeTab?.syncVersion ?? 0}:${effectiveMode}:${docChangeSeq}:${activeTab?.draft.length ?? 0}`

    const wideOutline = !mobile && containerWidth >= 920
    const activeHeadings = useMemo(() => {
      if (!activeTab || !activeMarkdown || activeTab.preview?.kind !== 'text') return []
      const front = parseFrontmatter(activeTab.draft)
      return extractTocHeadings(front ? front.body : activeTab.draft)
    }, [activeTab, activeMarkdown])

    const handleToggleMode = useCallback(
      (mode: FileTabMode) => {
        if (!activeTab) return
        store.setTabMode(root, activeTab.path, mode, groupId)
      },
      [store, root, groupId, activeTab?.path],
    )

    const handleNavigateHeading = useCallback((id: string) => {
      setNavigateToHash((prev) => ({ id, seq: (prev?.seq ?? 0) + 1 }))
    }, [])

    const handleClearPendingNav = useCallback(() => {
      if (activeTab) store.clearPendingNavigation(root, activeTab.path, groupId, activeTab.navSeq)
    }, [store, root, groupId, activeTab?.path, activeTab?.navSeq])

    const handleScrollTopChange = useCallback(
      (scrollTop: number) => {
        if (activeTab) store.setGroupTabScrollTop(root, groupId, activeTab.path, scrollTop)
      },
      [store, root, groupId, activeTab?.path],
    )

    const openMarkdownLink = useCallback(
      (path: string, hash?: string) => {
        void store.openFileInGroup(root, groupId, path, { pinned: true, hash })
      },
      [store, root, groupId],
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

    const copyPath = useCallback(
      async (path: string, format: FilePathFormat) => {
        try {
          await writePathToClipboard(format === 'absolute' ? absoluteFilePath(cwd, path) : path)
        } catch {
          onNotify('复制失败，请检查剪贴板权限后重试。')
        }
      },
      [cwd, onNotify],
    )

    const copyText = useCallback(
      async (content: string) => {
        try {
          await writePathToClipboard(content)
        } catch {
          onNotify('复制失败，请检查剪贴板权限后重试。')
        }
      },
      [onNotify],
    )

    const handleOpenExternal = useCallback(
      (relativePath: string) => {
        if (!onOpenExternalFile) return
        void Promise.resolve(onOpenExternalFile(relativePath)).catch((cause) => {
          onNotify(`外部应用打开失败：${cause instanceof Error ? cause.message : String(cause)}`)
        })
      },
      [onOpenExternalFile, onNotify],
    )

    const handleToggleMarkdownTask = useCallback(
      (lineNumber: number, checked: boolean) => {
        if (!activeTab) return
        void store.toggleMarkdownTask(root, activeTab.path, lineNumber, checked)
      },
      [store, root, activeTab?.path],
    )

    const handleMoveToOtherGroup = useCallback(
      (path: string) => {
        onRequestSplitRight(undefined, () => store.moveTabToOtherGroup(root, groupId, path))
      },
      [onRequestSplitRight, store, root, groupId],
    )
    const handleCopyToOtherGroup = useCallback(
      (path: string) => {
        onRequestSplitRight(undefined, () => store.copyTabToOtherGroup(root, groupId, path))
      },
      [onRequestSplitRight, store, root, groupId],
    )

    const canSplitRight = !mobile
    const showTabBar = groupTabs.length > 0 || splitActive
    const showTreeToggle = (groupId === 'left' || (splitCollapsed && groupId === 'right')) && (treeHidden || narrowTree)
    const treeToggleLabel = narrowTree ? '打开文件目录' : '展开文件目录'
    const handleToggleTree = () => {
      if (narrowTree) onRequestOpenTree()
      else store.setTreeHidden(root, !store.state(root).treeHidden)
    }

    return (
      <div
        className={cn(
          'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background',
          splitActive && !isActiveGroup && 'group-inactive',
        )}
        data-editor-group={groupId}
        onPointerDownCapture={() => {
          if (!isActiveGroup) onFocusGroup()
        }}
      >
        {showTabBar ? (
          <FileTabBar
            tabs={groupTabs}
            activePath={activePath}
            hasAbsolutePath={Boolean(cwd)}
            mobile={mobile}
            showTreeToggle={showTreeToggle}
            treeToggleLabel={treeToggleLabel}
            onToggleTree={handleToggleTree}
            splitActive={splitActive}
            groupSide={groupId}
            canSplitRight={canSplitRight}
            onSplitRight={canSplitRight ? () => onRequestSplitRight(activePath || undefined) : undefined}
            onMoveTabToOtherGroup={canSplitRight ? handleMoveToOtherGroup : undefined}
            onCopyTabToOtherGroup={canSplitRight ? handleCopyToOtherGroup : undefined}
            onRequestCloseGroup={groupId === 'right' ? () => onRequestCloseGroup('right') : undefined}
            onActivate={(path) => store.activateTab(root, path, groupId)}
            onRequestClose={(paths) => onRequestCloseTabs(groupId, paths)}
            onRevealInTree={onRevealInTree}
            onCopyPath={(path, format) => void copyPath(path, format)}
            onReorder={(sourcePath, targetIndex) => store.reorderTab(root, sourcePath, targetIndex, { groupId })}
            onOpenExternalFile={onOpenExternalFile ? handleOpenExternal : undefined}
          />
        ) : (
          showTreeToggle && (
            <div className={cn('flex shrink-0 items-center px-2', mobile ? 'min-h-11 py-1' : 'h-9')}>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={treeToggleLabel}
                title={treeToggleLabel}
                onClick={handleToggleTree}
                className={cn('shrink-0 text-muted-foreground hover:text-foreground', mobile ? 'size-9' : 'size-7')}
              >
                <PanelLeft className="size-3.5" />
              </Button>
            </div>
          )
        )}

        {activeTab && (
          <FileBreadcrumb
            tab={activeTab}
            canWrite={activeCanWrite}
            hasAbsolutePath={Boolean(cwd)}
            narrowTree={narrowTree}
            mobile={mobile}
            wideOutline={wideOutline}
            outlineOpen={outlineOpen}
            headings={activeHeadings}
            activeHeadingId={activeHeadingId}
            canGoBack={store.canGoBack(store.state(root), groupId)}
            canGoForward={store.canGoForward(store.state(root), groupId)}
            onGoBack={() => void store.goBack(root, groupId)}
            onGoForward={() => void store.goForward(root, groupId)}
            onToggleMode={handleToggleMode}
            onToggleOutlineSidebar={() => setOutlineOpen((open) => !open)}
            onNavigateHeading={handleNavigateHeading}
            findOpen={fileFind.open}
            onOpenFind={isTextTab ? openFind : undefined}
            onReload={() => {
              if (activeTab) void store.reloadTab(root, activeTab.path)
            }}
            onSave={() => {
              if (activeTab) void store.saveTab(root, activeTab.path)
            }}
            onCopyPath={(path, format) => void copyPath(path, format)}
            onQuoteDocument={
              activeTab && !activeTab.deletedOnDisk && onQuoteToComposer
                ? () => onQuoteToComposer(buildWholeDocumentReference())
                : undefined
            }
            onAskSideChatDocument={
              activeTab && !activeTab.deletedOnDisk && onAskSideChat
                ? () => onAskSideChat(buildWholeDocumentReference())
                : undefined
            }
            onOpenExternalFile={onOpenExternalFile ? handleOpenExternal : undefined}
            allowDocSplit={!splitActive}
            groupSide={groupId}
            splitActive={splitActive}
            canSplitRight={canSplitRight}
            onSplitRight={canSplitRight ? () => onRequestSplitRight(activePath || undefined) : undefined}
            onMoveToOtherGroup={canSplitRight ? handleMoveToOtherGroup : undefined}
            onCopyToOtherGroup={canSplitRight ? handleCopyToOtherGroup : undefined}
            onMergeIntoLeft={groupId === 'right' ? () => store.mergeRightIntoLeft(root) : undefined}
            onCloseGroup={groupId === 'right' ? () => onRequestCloseGroup('right') : undefined}
          />
        )}

        {compactFind && (
          <FileFindBar
            open={fileFind.open && isTextTab}
            openSeq={fileFind.openSeq}
            adapter={fileFind.adapter}
            documentKey={findDocumentKey}
            contentLength={activeTab?.draft.length ?? 0}
            visible={findVisible}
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

        {activeTab?.externalConflict && (
          <div
            role="status"
            className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--surface-hairline)] bg-secondary/60 px-3 py-2 text-chrome-sm"
          >
            <span className="flex items-center gap-1 text-foreground">
              <AlertTriangle className="size-[13px] shrink-0 text-primary" />
              文件已被外部修改，本地仍有未保存改动。
            </span>
            <div className="flex items-center gap-1">
              {activeTab.externalConflict.preview.kind === 'text' && (
                <Button
                  size="sm"
                  variant="outline"
                  className={cn(mobile ? 'h-9' : 'h-6 px-2 text-chrome-xs')}
                  onClick={() => setConflictDiffOpen(true)}
                >
                  查看差异
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                className={cn(mobile ? 'h-9' : 'h-6 px-2 text-chrome-xs')}
                onClick={() => store.resolveExternalConflict(root, activeTab.path, 'reload')}
              >
                重新加载
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className={cn(mobile ? 'h-9' : 'h-6 px-2 text-chrome-xs')}
                onClick={() => store.resolveExternalConflict(root, activeTab.path, 'keep-local')}
              >
                保留本地
              </Button>
            </div>
          </div>
        )}

        {activeTab?.preview && activeTab.error && (
          <div
            role="alert"
            className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--surface-hairline)] bg-destructive/10 px-3 py-2 text-chrome-sm text-destructive"
          >
            <span className="min-w-0 flex-1 break-words">{activeTab.error}</span>
            {activeDirty && activeCanWrite && (
              <Button
                size="sm"
                variant="outline"
                disabled={activeTab.saving}
                className={cn(mobile ? 'h-9' : 'h-6 px-2 text-chrome-xs')}
                onClick={() => void store.saveTab(root, activeTab.path)}
              >
                重试保存
              </Button>
            )}
          </div>
        )}

        <div
          ref={contentAreaRef}
          className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
          onKeyDown={(event) => {
            if (!findVisible) return
            fileFind.handleDocumentFindKeyDown(event.nativeEvent)
          }}
        >
          {activeTab && activeTab.preview?.kind === 'text' && (
            <FileSelectionMenu
              containerRef={contentAreaRef}
              editorViewRef={editorViewRef}
              root={root}
              path={activeTab.path}
              revision={activeRevision}
              dirty={activeDirty || activeTab.deletedOnDisk}
              activeHeadingId={activeMarkdown ? activeHeadingId : undefined}
              enabled={findVisible && (!fileFind.open || isActiveGroup)}
              dismissKey={fileFind.dismissSelectionSeq}
              mobile={mobile}
              onQuoteToComposer={onQuoteToComposer}
              onAskSideChat={onAskSideChat}
              onCopyText={(text) => void copyText(text)}
            />
          )}

          {!activeTab ? (
            <GroupEmptyPane
              groupId={groupId}
              recentPaths={recentPaths}
              mobile={mobile}
              narrowTree={narrowTree}
              splitActive={splitActive}
              onOpenRecent={(path) => void store.openFileInGroup(root, groupId, path, { pinned: true })}
              onOpenTree={onRequestOpenTree}
              onOpenQuickOpen={onRequestOpenQuickOpen}
            />
          ) : activeTab.loading && !activeTab.preview ? (
            <p role="status" aria-busy="true" className="ui-loading-delayed p-4 text-muted-foreground">
              正在读取文件…
            </p>
          ) : activeTab.error && !activeTab.preview ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <AlertTriangle className="size-8 text-destructive/80" />
              <div className="flex flex-col gap-1">
                <p className="text-chrome-base font-medium text-foreground">无法读取文件</p>
                <p className="max-w-md break-words text-chrome-sm text-destructive">{activeTab.error}</p>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => void store.reloadTab(root, activeTab.path)}>
                  <RefreshCw className="size-3.5" />
                  重试
                </Button>
                <Button size="sm" variant="ghost" onClick={() => onRequestCloseTabs(groupId, [activeTab.path])}>
                  关闭标签
                </Button>
              </div>
            </div>
          ) : activeTab.preview?.kind === 'text' ? (
            <GroupTextContent
              store={store}
              root={root}
              activeTab={activeTab}
              activeMarkdown={activeMarkdown}
              effectiveMode={effectiveMode}
              activeCanWrite={activeCanWrite}
              markdownImageCache={markdownImageCache}
              compactFind={compactFind}
              findVisible={findVisible}
              wideOutline={wideOutline}
              outlineOpen={outlineOpen}
              navigateToHash={navigateToHash}
              fileFind={fileFind}
              findDocumentKey={findDocumentKey}
              editorViewRef={editorViewRef}
              markdownContentRef={markdownContentRef}
              activeReferencedRanges={activeReferencedRanges}
              onReferenceLines={onQuoteToComposer ? handleReferenceLines : undefined}
              loadImage={loadImage}
              openMarkdownLink={openMarkdownLink}
              handleClearPendingNav={handleClearPendingNav}
              handleScrollTopChange={handleScrollTopChange}
              setOutlineOpen={setOutlineOpen}
              setActiveHeadingId={setActiveHeadingId}
              handleToggleMarkdownTask={handleToggleMarkdownTask}
              handleEditorEscapeFind={handleEditorEscapeFind}
              handleEditorDocChanged={handleEditorDocChanged}
            />
          ) : activeTab.preview?.kind === 'image' ? (
            <GroupImagePreview src={activeTab.preview.dataUrl} size={activeTab.preview.size} />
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
            <p role="status" className="ui-loading-delayed p-4 text-muted-foreground">
              正在读取文件…
            </p>
          )}
        </div>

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
      </div>
    )
  },
)

function allowDocSplitFor(splitActive: boolean): boolean {
  return !splitActive
}

function GroupEmptyPane({
  recentPaths,
  mobile,
  narrowTree,
  splitActive,
  groupId,
  onOpenRecent,
  onOpenTree,
  onOpenQuickOpen,
}: {
  recentPaths: readonly string[]
  mobile: boolean
  narrowTree: boolean
  splitActive: boolean
  groupId: GroupId
  onOpenRecent: (path: string) => void
  onOpenTree: () => void
  onOpenQuickOpen: () => void
}) {
  return (
    <div
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto p-6"
      data-empty-group={groupId}
    >
      <div className="flex flex-col items-center gap-2 text-center text-muted-foreground">
        <p className="text-chrome-base text-foreground">
          {splitActive ? '从左侧目录选择文件，或点上方「快速打开」' : '从左侧目录选择文件开始浏览或编辑'}
        </p>
        <div className="mt-1 flex items-center gap-2">
          {narrowTree && (
            <Button size="sm" variant="outline" onClick={onOpenTree}>
              打开文件目录
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={onOpenQuickOpen}>
            快速打开
          </Button>
        </div>
      </div>

      {recentPaths.length > 0 && (
        <div className="flex w-full max-w-sm flex-col gap-2">
          <div className="flex items-center gap-1 px-1 text-chrome-xs font-medium text-muted-foreground">
            <span>最近打开</span>
          </div>
          <ul className="rounded-xl bg-card/45 p-1">
            {recentPaths.slice(0, 8).map((path) => (
              <li key={path}>
                <button
                  type="button"
                  onClick={() => onOpenRecent(path)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-lg px-3 text-left transition-colors hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring',
                    mobile ? 'min-h-11 py-2' : 'py-2',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-chrome-base text-foreground">{path.split('/').at(-1)}</span>
                    <span className="block truncate text-chrome-xs text-muted-foreground">{path}</span>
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

function GroupImagePreview({ src, size }: { src: string; size: number }) {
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
