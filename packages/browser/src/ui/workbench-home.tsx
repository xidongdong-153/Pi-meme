import { useMemo, useState, type RefObject } from 'react'
import { ArrowUpRight, BookMarked, ChevronRight, Compass, History, Import, Plus, RotateCcw } from 'lucide-react'
import type { BrowserPlatform, BrowserSnapshot, BrowserWorkspace } from '@pi-meme/contracts/browser'
import { Button } from '@pi-meme/ui/components/ui/button'
import { BrowserFavicon, BrowserOmnibox } from './browser-omnibox'
import type { BookmarkView } from './workbench-bookmarks'

function siteName(url: string) {
  return URL.canParse(url) ? new URL(url).host : url
}

export function WorkbenchHome({
  platform,
  snapshot,
  workspace,
  input,
  onOpen,
  onSelect,
  onBookmarks,
  onHistory,
  onError,
}: {
  platform: BrowserPlatform
  snapshot: BrowserSnapshot
  workspace: BrowserWorkspace
  input: RefObject<HTMLInputElement | null>
  onOpen: (url: string, restore?: boolean) => void
  onSelect: (id: string) => void
  onBookmarks: (view: BookmarkView) => void
  onHistory: () => void
  onError: (message: string) => void
}) {
  const [query, setQuery] = useState('')
  const bookmarks = workspace.bookmarks ?? []
  const closed = workspace.recentlyClosed ?? []
  const { frequent, favicons } = useMemo(() => {
    const bySite = new Map<string, BrowserSnapshot['history'][number]>()
    const favicons = new Map<string, string>()
    for (const item of snapshot.history) {
      const host = siteName(item.url)
      if (item.favicon && !favicons.has(host)) favicons.set(host, item.favicon)
      const previous = bySite.get(host)
      if (!previous || (item.visitCount ?? 1) > (previous.visitCount ?? 1)) bySite.set(host, item)
    }
    return {
      frequent: [...bySite.values()].sort((a, b) => (b.visitCount ?? 1) - (a.visitCount ?? 1)).slice(0, 6),
      favicons,
    }
  }, [snapshot.history])
  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[48rem] space-y-8 px-6 pb-12 pt-[clamp(3rem,13vh,10rem)]">
        <div className="space-y-5">
          <div className="flex items-center justify-center gap-2.5">
            <Compass className="size-6 text-primary" strokeWidth={1.65} />
            <h1 className="text-xl font-semibold tracking-tight">浏览器工作台</h1>
          </div>
          <BrowserOmnibox
            variant="hero"
            platform={platform}
            inputRef={input}
            autoFocus
            value={query}
            onChange={setQuery}
            history={snapshot.history}
            bookmarks={bookmarks}
            openTabs={workspace.tabs}
            searchQueries={snapshot.searchQueries}
            searchSuggestionsEnabled={snapshot.settings.searchSuggestions}
            searchEngine={snapshot.settings.search}
            onSwitchTab={onSelect}
            onSubmitUrl={onOpen}
            placeholder="输入网址、搜索网页或查找书签"
            onRemoveSearchQuery={(value) =>
              void platform.searchQuery({ remove: value }).catch((cause) => onError(String(cause)))
            }
          />
        </div>
        {frequent.length ? (
          <section aria-label="常访网站" className="flex flex-wrap justify-center gap-x-2 gap-y-3">
            {frequent.map((site) => (
              <button
                type="button"
                key={site.id}
                title={`${site.title}\n${site.url}`}
                className="group flex w-24 cursor-pointer flex-col items-center gap-2 rounded-xl px-1 py-2 text-xs hover:bg-secondary/60"
                onClick={() => onOpen(site.url)}
              >
                <span className="grid size-10 place-items-center rounded-[14px] border border-border/50 bg-card shadow-xs transition-colors group-hover:border-border">
                  <BrowserFavicon src={site.favicon} className="size-5" />
                </span>
                <span className="max-w-full truncate">{siteName(site.url)}</span>
              </button>
            ))}
          </section>
        ) : null}
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-[13px] font-medium">
              <BookMarked className="size-3.5 text-muted-foreground" />
              书签
            </h2>
            <div className="flex items-center gap-1 text-muted-foreground">
              <Button variant="ghost" size="xs" onClick={() => onBookmarks({ type: 'edit' })}>
                <Plus />
                添加书签
              </Button>
              {bookmarks.length ? (
                <Button variant="ghost" size="xs" onClick={() => onBookmarks({ type: 'library' })}>
                  全部 {bookmarks.length}
                  <ChevronRight />
                </Button>
              ) : null}
            </div>
          </div>
          {bookmarks.length ? (
            <div className="grid grid-cols-1 gap-2 @min-[30rem]:grid-cols-2 @min-[44rem]:grid-cols-3">
              {bookmarks.slice(0, 9).map((item) => (
                <button
                  key={item.url}
                  type="button"
                  title={item.url}
                  onClick={() => onOpen(item.url)}
                  className="group flex min-w-0 cursor-pointer items-center gap-3 rounded-xl border border-border/60 bg-card/60 px-3 py-2.5 text-left transition-colors hover:border-border hover:bg-secondary/75"
                >
                  <BrowserFavicon src={favicons.get(siteName(item.url))} className="size-4" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium">{item.title || siteName(item.url)}</span>
                    <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                      {item.folder || siteName(item.url)}
                    </span>
                  </span>
                  <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
                </button>
              ))}
            </div>
          ) : (
            <button
              type="button"
              className="group flex w-full cursor-pointer items-center gap-3 rounded-xl border border-dashed border-border bg-secondary/25 p-4 text-left transition-colors hover:bg-secondary/60"
              onClick={() => onBookmarks({ type: 'import' })}
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-border/50 bg-background text-muted-foreground">
                <Import className="size-4" />
              </span>
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="block text-[13px] font-medium">导入 Chrome 书签</span>
                <span className="block text-xs text-muted-foreground">选择 HTML 文件，预览书签与目录</span>
              </span>
              <ChevronRight className="size-4 text-muted-foreground group-hover:text-foreground" />
            </button>
          )}
        </section>
        {closed.length || snapshot.history.length ? (
          <section className="space-y-1.5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-[13px] font-medium">
                {closed.length ? (
                  <RotateCcw className="size-3.5 text-muted-foreground" />
                ) : (
                  <History className="size-3.5 text-muted-foreground" />
                )}
                {closed.length ? '最近关闭' : '最近访问'}
              </h2>
              <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={onHistory}>
                历史记录
                <ChevronRight />
              </Button>
            </div>
            {(closed.length ? closed : snapshot.history).slice(0, 5).map((item) => (
              <button
                key={item.url}
                type="button"
                title={item.url}
                onClick={() => onOpen(item.url, closed.length > 0)}
                className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-left text-xs hover:bg-secondary/70"
              >
                <BrowserFavicon src={favicons.get(siteName(item.url))} className="size-3.5" />
                <span className="min-w-0 flex-1 truncate">{item.title || item.url}</span>
                <span className="max-w-[40%] truncate text-[11px] text-muted-foreground">{siteName(item.url)}</span>
              </button>
            ))}
          </section>
        ) : null}
      </div>
    </div>
  )
}
