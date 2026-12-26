import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { ChevronDown, Copy, Download, FolderOpen, RefreshCw, ExternalLink, Search, X } from 'lucide-react'
import type { FilePreview, SessionRef } from '@pi-meme/contracts/app-host'
import type { DesktopBridge, ProjectApp } from '@pi-meme/contracts/desktop'
import { FileFindBar, isMacPlatform } from '@pi-meme/workbench-tools/ui/file-directory/file-find-bar'
import { FileMarkdown } from '@pi-meme/workbench-tools/ui/file-directory/file-markdown'
import { isNotFoundError } from '@pi-meme/workbench-tools/ui/file-directory/file-store'
import {
  useFileFind,
  type FileEditorView,
  type FileFindMode,
} from '@pi-meme/workbench-tools/ui/file-directory/use-file-find'
import { Button } from '@pi-meme/ui/components/ui/button'
import { FileIcon } from '@pi-meme/ui/components/file-icon'
import { cn } from '@pi-meme/ui/lib/utils'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@pi-meme/ui/components/ui/dropdown-menu'

const FileEditor = lazy(() =>
  import('@pi-meme/workbench-tools/ui/file-directory/file-editor').then((module) => ({ default: module.FileEditor })),
)
function noop() {}
const MAX_LINKED_PREVIEW_CACHE = 16
const linkedPreviewCache = new Map<string, FilePreview>()

export function linkedPreviewCacheKey(session: SessionRef, path: string): string {
  return `${session.hostId}:${session.sessionId}:${path}`
}

export function getCachedLinkedPreview(session: SessionRef, path: string): FilePreview | undefined {
  return linkedPreviewCache.get(linkedPreviewCacheKey(session, path))
}

export function setCachedLinkedPreview(session: SessionRef, path: string, preview: FilePreview): void {
  const key = linkedPreviewCacheKey(session, path)
  if (linkedPreviewCache.has(key)) linkedPreviewCache.delete(key)
  linkedPreviewCache.set(key, preview)
  while (linkedPreviewCache.size > MAX_LINKED_PREVIEW_CACHE) {
    const oldest = linkedPreviewCache.keys().next().value
    if (oldest === undefined) break
    linkedPreviewCache.delete(oldest)
  }
}

export function evictLinkedPreviewCache(keyOrPrefix: string, isPrefix = false): void {
  if (!isPrefix) {
    linkedPreviewCache.delete(keyOrPrefix)
    return
  }
  for (const key of linkedPreviewCache.keys()) {
    if (key.startsWith(keyOrPrefix)) linkedPreviewCache.delete(key)
  }
}

export type LinkedFileTab = {
  id: string
  path: string
  session: SessionRef
  line?: number
  column?: number
  hash?: string
  hashSeq?: number
}

export function LinkedFilePanel({
  tab,
  load,
  bridge,
  local,
  visible = true,
  fullWidth = false,
  mobile = false,
  onOpenFile,
  onCloseMissing,
}: {
  tab: LinkedFileTab
  load: (session: SessionRef, path: string) => Promise<FilePreview>
  bridge: Pick<DesktopBridge, 'getProjectApps' | 'openProject'>
  local: boolean
  visible?: boolean
  fullWidth?: boolean
  mobile?: boolean
  onOpenFile?: (session: SessionRef, path: string, hash?: string) => void
  onCloseMissing?: () => void
}) {
  const cacheKey = linkedPreviewCacheKey(tab.session, tab.path)
  const [preview, setPreview] = useState<FilePreview | undefined>(() => linkedPreviewCache.get(cacheKey))
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(() => linkedPreviewCache.get(cacheKey) === undefined)
  const [refreshing, setRefreshing] = useState(false)
  const [deletedOnDisk, setDeletedOnDisk] = useState(false)
  const [reload, setReload] = useState(0)
  const [contentVersion, setContentVersion] = useState(0)
  const [source, setSource] = useState(Boolean(tab.line))
  const [apps, setApps] = useState<ProjectApp[]>([])
  const [appsLoading, setAppsLoading] = useState(false)
  const [opening, setOpening] = useState(false)
  const [actionError, setActionError] = useState('')
  const [contentWidth, setContentWidth] = useState(0)
  const [docChangeSeq, setDocChangeSeq] = useState(0)
  const contentRef = useRef<HTMLDivElement>(null)
  const markdownContentRef = useRef<HTMLDivElement | null>(null)
  const editorViewRef = useRef<FileEditorView | null>(null)
  const loadedTargetRef = useRef<string>(linkedPreviewCache.get(cacheKey) !== undefined ? cacheKey : '')
  const previewRef = useRef(preview)
  previewRef.current = preview
  const onCloseMissingRef = useRef(onCloseMissing)
  onCloseMissingRef.current = onCloseMissing
  const filename = tab.path.split(/[\\/]/).at(-1) || tab.path
  const directory = /^(.*[\\/])[^\\/]*$/.exec(tab.path)?.[1] ?? './'
  const markdown = /\.(?:md|markdown|mdx)$/i.test(filename)
  const isText = preview?.kind === 'text' && !loading && !error
  const isMarkdownPreview = Boolean(isText && markdown && !source)
  const findMode: FileFindMode = !isText ? 'none' : isMarkdownPreview ? 'dom' : 'editor'
  const fileFind = useFileFind({
    mode: findMode,
    loading,
    fileKey: tab.path,
    visible,
    editorViewRef,
    domRootRef: markdownContentRef,
  })
  const handleEditorDocChanged = useCallback(() => {
    setDocChangeSeq((seq) => seq + 1)
  }, [])
  const handleEditorEscapeFind = useCallback(() => fileFind.closeFind({ restoreFocus: true }), [fileFind.closeFind])
  const compactFind = mobile || (contentWidth > 0 && contentWidth < 480)
  const findDocumentKey = `${tab.path}:${contentVersion}:${source ? 'src' : 'md'}:${docChangeSeq}:${preview?.kind === 'text' ? preview.content.length : 0}`

  useEffect(() => {
    const el = contentRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0
      setContentWidth(Math.round(width))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Fallback keyboard handler when focus falls to document.body in unified/fullWidth mode.
  useEffect(() => {
    if (!visible) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (document.activeElement !== document.body) return
      if (
        document.querySelector('[role="dialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]')
      ) {
        return
      }
      const mod = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()
      if (mod && !event.shiftKey && !event.altKey && key === 'f' && fullWidth && isText) {
        event.preventDefault()
        event.stopPropagation()
        fileFind.openFind()
        return
      }
      if (fileFind.handleDocumentFindKeyDown(event)) return
      if (event.key === 'Escape' && fileFind.open) {
        event.preventDefault()
        event.stopPropagation()
        fileFind.closeFind({ restoreFocus: true })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    visible,
    fullWidth,
    isText,
    fileFind.open,
    fileFind.openFind,
    fileFind.closeFind,
    fileFind.handleDocumentFindKeyDown,
  ])

  const handlePanelKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      if (!visible) return
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('[role="dialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]')) {
        return
      }
      const mod = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()
      if (mod && !event.shiftKey && !event.altKey && key === 'f' && isText) {
        event.preventDefault()
        event.stopPropagation()
        fileFind.openFind()
        return
      }
      if (fileFind.handleDocumentFindKeyDown(event.nativeEvent)) return
      if (event.key === 'Escape' && !event.defaultPrevented && fileFind.open) {
        event.preventDefault()
        event.stopPropagation()
        fileFind.closeFind({ restoreFocus: true })
      }
    },
    [visible, isText, fileFind.open, fileFind.openFind, fileFind.closeFind, fileFind.handleDocumentFindKeyDown],
  )
  const windowsDrive = /^([a-z]:)[\\/]/i.exec(tab.path)?.[1]
  const markdownFilePath = windowsDrive
    ? tab.path.slice(windowsDrive.length).replace(/\\/g, '/')
    : tab.path.replace(/\\/g, '/')
  const isPosixAbsolute = !windowsDrive && markdownFilePath.startsWith('/')
  const resolveTargetPath = useCallback(
    (resolvedPath: string) =>
      windowsDrive
        ? `${windowsDrive}/${resolvedPath.replace(/^\/+/, '')}`
        : isPosixAbsolute
          ? `/${resolvedPath.replace(/^\/+/, '')}`
          : resolvedPath,
    [windowsDrive, isPosixAbsolute],
  )
  const loadImage = useCallback(
    async (resolvedPath: string): Promise<string> => {
      const result = await load(tab.session, resolveTargetPath(resolvedPath))
      if (result.kind === 'image') return result.dataUrl
      if (result.kind === 'unsupported') {
        throw new Error(result.reason === 'too-large' ? '图片超过 8 MiB 预览上限' : '该文件不是支持预览的图片格式')
      }
      throw new Error('目标文件不是图片')
    },
    [load, tab.session, resolveTargetPath],
  )
  const handleOpenFile = useCallback(
    (resolvedPath: string, hash?: string) => {
      onOpenFile?.(tab.session, resolveTargetPath(resolvedPath), hash)
    },
    [onOpenFile, tab.session, resolveTargetPath],
  )
  const navigateToHash = useMemo(
    () => (tab.hash ? { id: tab.hash, seq: tab.hashSeq ?? 0 } : undefined),
    [tab.hash, tab.hashSeq],
  )
  useEffect(() => {
    setActionError('')
  }, [cacheKey])

  useEffect(() => {
    if (!actionError) return
    const timer = setTimeout(setActionError, 4000, '')
    return () => clearTimeout(timer)
  }, [actionError])

  useEffect(() => {
    let active = true
    const cached = linkedPreviewCache.get(cacheKey)
    const isSameTarget = loadedTargetRef.current === cacheKey
    const hasExisting = isSameTarget && previewRef.current !== undefined

    if (!isSameTarget) {
      loadedTargetRef.current = cacheKey
      setDeletedOnDisk(false)
      setError('')
      if (cached) {
        setPreview(cached)
        setLoading(false)
        setRefreshing(false)
        // Cached preview is immediately available on remount (e.g. mobile sheet); skip redundant initial fetch.
        if (reload === 0)
          return () => {
            active = false
          }
      } else {
        setPreview(undefined)
        setLoading(true)
      }
    }

    if (hasExisting || cached) {
      setRefreshing(true)
    } else {
      setLoading(true)
      setError('')
    }

    void load(tab.session, tab.path)
      .then(
        (value) => {
          if (!active) return
          setCachedLinkedPreview(tab.session, tab.path, value)
          const changed = previewRef.current !== value
          setPreview(value)
          setDeletedOnDisk(false)
          setError('')
          if (changed) setContentVersion((v) => v + 1)
        },
        (cause) => {
          if (!active) return
          if (isNotFoundError(cause)) {
            if (previewRef.current !== undefined || cached !== undefined) {
              setDeletedOnDisk(true)
              setError('')
            } else {
              onCloseMissingRef.current?.()
            }
            return
          }
          const message = cause instanceof Error ? cause.message : String(cause)
          if (previewRef.current !== undefined || cached !== undefined) {
            setActionError(message)
          } else {
            setError(message)
          }
        },
      )
      .finally(() => {
        if (!active) return
        setLoading(false)
        setRefreshing(false)
      })
    return () => {
      active = false
    }
  }, [load, tab.session, tab.path, cacheKey, reload])
  useEffect(() => {
    if (tab.line) setSource(true)
  }, [tab.line, tab.column])
  const openIn = async (app: ProjectApp, folder = false) => {
    setOpening(true)
    setActionError('')
    try {
      await bridge.openProject(app.id, folder ? directory : tab.path)
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setOpening(false)
    }
  }
  const download = () => {
    if (!preview || preview.kind === 'unsupported') return
    const url =
      preview.kind === 'image'
        ? preview.dataUrl
        : URL.createObjectURL(new Blob([preview.content], { type: 'text/plain;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.click()
    if (preview.kind === 'text') setTimeout(URL.revokeObjectURL, 1000, url)
  }
  return (
    <section
      aria-label={`文件预览：${filename}`}
      onKeyDown={handlePanelKeyDown}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b border-border/60 px-3 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 text-xs">
          <FileIcon path={tab.path} />
          <span className={cn('truncate', deletedOnDisk && 'line-through text-muted-foreground')}>{tab.path}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {markdown && (
            <Button size="sm" variant="ghost" onClick={() => setSource(!source)}>
              {source ? '预览' : '源码'}
            </Button>
          )}
          {isText && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="在文件中查找"
              aria-pressed={fileFind.open}
              title={isMacPlatform() ? '在文件中查找 (⌘F)' : '在文件中查找 (Ctrl+F)'}
              onClick={() => {
                if (fileFind.open) fileFind.controllerRef.current?.focusInput()
                else fileFind.openFind()
              }}
              className={cn(fileFind.open && 'bg-secondary text-foreground')}
            >
              <Search className="size-3.5" />
            </Button>
          )}
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="重新读取文件"
            disabled={loading || refreshing}
            onClick={() => setReload((value) => value + 1)}
          >
            <RefreshCw className={cn('size-3.5', (loading || refreshing) && 'animate-spin')} />
          </Button>
          <DropdownMenu
            onOpenChange={(open) => {
              if (!open || !local || deletedOnDisk) return
              setAppsLoading(true)
              void bridge
                .getProjectApps()
                .then(setApps, (cause) => setActionError(cause instanceof Error ? cause.message : String(cause)))
                .finally(() => setAppsLoading(false))
            }}
          >
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" disabled={opening}>
                打开方式 <ChevronDown className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              side="bottom"
              sideOffset={8}
              className="max-w-[min(24rem,var(--radix-dropdown-menu-content-available-width))]"
            >
              <p className="select-text px-2.5 py-1.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                {tab.path}
              </p>
              {!deletedOnDisk && appsLoading ? <DropdownMenuItem disabled>正在读取应用…</DropdownMenuItem> : null}
              {!deletedOnDisk &&
                local &&
                apps
                  .filter((app) => app.id !== 'finder')
                  .map((app) => (
                    <DropdownMenuItem key={app.id} onSelect={() => void openIn(app)}>
                      <ExternalLink />
                      {app.name}
                    </DropdownMenuItem>
                  ))}
              {!deletedOnDisk && local && apps.some((app) => app.id === 'finder') ? (
                <DropdownMenuItem
                  onSelect={() =>
                    void openIn(
                      apps.find((app) => app.id === 'finder')!,
                      true,
                    )
                  }
                >
                  <FolderOpen />
                  打开所在文件夹
                </DropdownMenuItem>
              ) : null}
              {!deletedOnDisk && local && apps.length ? <DropdownMenuSeparator /> : null}
              <DropdownMenuItem
                onSelect={() => {
                  void navigator.clipboard.writeText(tab.path).catch(() => setActionError('复制失败'))
                }}
              >
                <Copy />
                复制路径
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!preview || preview.kind === 'unsupported'} onSelect={download}>
                <Download />
                下载文件
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {compactFind && isText && (
        <FileFindBar
          open={fileFind.open}
          openSeq={fileFind.openSeq}
          adapter={fileFind.adapter}
          documentKey={findDocumentKey}
          contentLength={preview?.kind === 'text' ? preview.content.length : 0}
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
      {actionError ? (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-destructive/10 px-3 py-1.5 text-xs text-destructive"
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
      ) : null}
      <div ref={contentRef} className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {loading && !preview ? (
          <p role="status" className="ui-loading-delayed p-5 text-sm text-muted-foreground">
            正在读取文件…
          </p>
        ) : error && !preview ? (
          <p role="alert" className="p-5 text-sm text-destructive">
            {error}
          </p>
        ) : preview?.kind === 'text' ? (
          markdown && !source ? (
            <FileMarkdown
              filePath={markdownFilePath}
              initialHash={tab.hash}
              navigateToHash={navigateToHash}
              loadImage={loadImage}
              onOpenFile={onOpenFile ? handleOpenFile : undefined}
              contentRef={markdownContentRef}
              overlay={
                !compactFind ? (
                  <FileFindBar
                    open={fileFind.open}
                    openSeq={fileFind.openSeq}
                    adapter={fileFind.adapter}
                    documentKey={findDocumentKey}
                    contentLength={preview.content.length}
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
              {preview.content}
            </FileMarkdown>
          ) : (
            <>
              {!compactFind && (
                <FileFindBar
                  open={fileFind.open}
                  openSeq={fileFind.openSeq}
                  adapter={fileFind.adapter}
                  documentKey={findDocumentKey}
                  contentLength={preview.content.length}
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
                fallback={<p className="ui-loading-delayed p-5 text-sm text-muted-foreground">正在加载代码…</p>}
              >
                <FileEditor
                  path={tab.path}
                  content={preview.content}
                  editable={false}
                  onChange={noop}
                  line={tab.line}
                  column={tab.column}
                  cacheKey={cacheKey}
                  loadId={contentVersion}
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
        ) : preview?.kind === 'image' ? (
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
            <img src={preview.dataUrl} alt={filename} className="max-h-full max-w-full object-contain" />
          </div>
        ) : preview?.kind === 'unsupported' ? (
          <p className="p-5 text-sm text-muted-foreground">
            {preview.reason === 'too-large' ? '文件超过预览上限：文本 1 MiB，图片 8 MiB。' : '此文件格式暂不支持预览。'}
          </p>
        ) : null}
      </div>
    </section>
  )
}
