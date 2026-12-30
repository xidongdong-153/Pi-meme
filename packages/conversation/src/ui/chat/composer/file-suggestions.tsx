import type { ProjectFile } from '@pi-meme/contracts/desktop'
import { ChevronRight, File, Folder, Globe } from 'lucide-react'
import { cn } from '@pi-meme/ui/lib/utils'
import { useSuggestionPlacement } from './use-suggestion-placement'

export type ComposerBrowserTab = {
  id: string
  title: string
  url: string
  favicon?: string
}

export function FileSuggestions({
  matches,
  browserTabs = [],
  showFiles = true,
  query,
  loading,
  error,
  suggestionIndex,
  onComplete,
  onCompleteBrowserTab,
  onDirectory,
}: {
  matches: ProjectFile[]
  browserTabs?: ComposerBrowserTab[]
  showFiles?: boolean
  query: string
  loading: boolean
  error?: string
  suggestionIndex: number
  onComplete: (file: ProjectFile, drill?: boolean) => void
  onCompleteBrowserTab?: (tab: ComposerBrowserTab) => void
  onDirectory: (value: string) => void
}) {
  const { ref, placement, maxHeight } = useSuggestionPlacement()
  const slash = query.lastIndexOf('/')
  const directory = slash < 0 ? '' : query.slice(0, slash + 1)
  const segments = directory.split('/').filter(Boolean)
  const tabCount = browserTabs.length
  return (
    <div
      ref={ref}
      className={cn(
        'absolute left-0 right-0 z-30 rounded-xl border border-border/80 bg-popover p-1 shadow-lg',
        placement === 'bottom' ? 'top-full mt-2' : 'bottom-full mb-2',
      )}
      style={maxHeight ? { maxHeight } : undefined}
    >
      <div
        id="composer-suggestions"
        role="listbox"
        aria-label={tabCount > 0 ? '网页标签与文件' : '文件与文件夹'}
        className="max-h-[min(280px,45vh)] overflow-y-auto overscroll-contain"
        style={maxHeight ? { maxHeight: Math.max(100, Math.min(maxHeight, 280) - 8) } : undefined}
      >
        {tabCount > 0 && onCompleteBrowserTab ? (
          <div
            role="group"
            aria-label="当前会话网页标签"
            className={cn(showFiles && 'mb-1 border-b border-border/50 pb-1')}
          >
            <div className="px-2 py-1 text-[length:var(--text-chrome-xs)] font-medium text-muted-foreground">
              当前会话网页标签
            </div>
            {browserTabs.map((tab, index) => {
              let host = tab.url
              try {
                const parsed = new URL(tab.url)
                host = `${parsed.host}${parsed.pathname === '/' ? '' : parsed.pathname}`
              } catch {
                // ignore
              }
              return (
                <div key={tab.id} className={cn('flex rounded-lg', index === suggestionIndex && 'bg-secondary')}>
                  <button
                    id={`composer-option-${index}`}
                    type="button"
                    tabIndex={-1}
                    role="option"
                    aria-label={`网页标签：${tab.title || tab.url}`}
                    aria-selected={index === suggestionIndex}
                    title={tab.url}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onCompleteBrowserTab(tab)}
                    className="flex min-h-7 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1 text-left text-[length:var(--text-chrome-sm)] hover:bg-secondary/60"
                  >
                    <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
                      {tab.favicon ? (
                        <img src={tab.favicon} alt="" className="size-3.5 rounded-sm object-contain" />
                      ) : (
                        <Globe className="size-3.5 text-muted-foreground" />
                      )}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-nowrap items-center gap-2 overflow-hidden whitespace-nowrap">
                      <span className="min-w-0 shrink truncate whitespace-nowrap">{tab.title || host}</span>
                      <span className="min-w-0 truncate whitespace-nowrap text-[length:var(--text-chrome-xs)] text-muted-foreground">
                        {host}
                      </span>
                    </span>
                  </button>
                </div>
              )
            })}
          </div>
        ) : null}
        {showFiles ? (
          <div role="group" aria-label="文件与文件夹">
            <div className="flex flex-nowrap items-center gap-1 overflow-x-auto px-2 py-1 text-[length:var(--text-chrome-xs)] font-medium text-muted-foreground">
              <span className="shrink-0 whitespace-nowrap">文件与文件夹</span>
              {directory && (
                <nav
                  aria-label="文件目录"
                  className="flex min-w-0 flex-nowrap items-center gap-1 overflow-x-auto whitespace-nowrap"
                >
                  {['项目', ...segments].map((segment, index) => {
                    const path = segments.slice(0, index).join('/') + (index ? '/' : '')
                    return (
                      <button
                        key={index}
                        type="button"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => onDirectory(/\s/u.test(path) ? `@"${path}` : `@${path}`)}
                        className="shrink-0 whitespace-nowrap text-left font-normal hover:text-foreground"
                      >
                        / {segment}
                      </button>
                    )
                  })}
                </nav>
              )}
            </div>
            <div
              className="max-h-[min(240px,40vh)] overflow-y-auto overscroll-contain"
              style={maxHeight ? { maxHeight: Math.max(100, Math.min(maxHeight, 280) - 40) } : undefined}
            >
              {matches.map((file, index) => {
                const optionIndex = tabCount + index
                const folder = file.kind === 'directory'
                const name = file.path.slice(file.path.lastIndexOf('/') + 1)
                const parent = file.path.slice(0, file.path.lastIndexOf('/') + 1)
                return (
                  <div
                    key={file.path}
                    className={cn('flex rounded-lg', optionIndex === suggestionIndex && 'bg-secondary')}
                  >
                    <button
                      id={`composer-option-${optionIndex}`}
                      type="button"
                      tabIndex={-1}
                      role="option"
                      aria-label={file.path}
                      aria-selected={optionIndex === suggestionIndex}
                      title={file.path}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => onComplete(file)}
                      className="flex min-h-7 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1 text-left text-[length:var(--text-chrome-sm)] hover:bg-secondary/60"
                    >
                      <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
                        {folder ? (
                          <Folder className="size-3.5 text-muted-foreground" />
                        ) : (
                          <File className="size-3.5 text-muted-foreground" />
                        )}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-nowrap items-center gap-2 overflow-hidden whitespace-nowrap">
                        <span className="min-w-0 shrink-0 max-w-[70%] truncate whitespace-nowrap">
                          {name}
                          {folder ? '/' : ''}
                        </span>
                        {!directory && parent && (
                          <span className="min-w-0 truncate whitespace-nowrap text-[length:var(--text-chrome-xs)] text-muted-foreground">
                            {parent}
                          </span>
                        )}
                      </span>
                    </button>
                    {folder && (
                      <button
                        type="button"
                        tabIndex={-1}
                        aria-label={`进入目录 ${file.path}`}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => onComplete(file, true)}
                        className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 text-[length:var(--text-chrome-xs)] text-muted-foreground hover:bg-secondary/60"
                      >
                        <span
                          aria-hidden={optionIndex !== suggestionIndex}
                          className={cn(
                            'transition-opacity duration-100',
                            optionIndex === suggestionIndex ? 'opacity-100' : 'opacity-0',
                          )}
                        >
                          进入目录 Tab
                        </span>
                        <ChevronRight className="size-3.5 shrink-0" />
                      </button>
                    )}
                  </div>
                )
              })}
              {!matches.length && (
                <div role="status" className="px-2 py-1 text-[length:var(--text-chrome-xs)] text-muted-foreground">
                  {loading ? '正在查找文件…' : error || '没有匹配的文件'}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
