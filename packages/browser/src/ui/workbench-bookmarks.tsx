import { useId, useMemo, useRef, useState } from 'react'
import { Bookmark, Folder, Import, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import type { BrowserBookmark } from '@pi-meme/contracts/browser'
import {
  bookmarkFolderLimit,
  bookmarkTitleLimit,
  bookmarkUrlLimit,
  browserBookmarkLimit,
} from '@pi-meme/contracts/browser-profiles'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@pi-meme/ui/components/ui/dialog'
import { FormField } from '@pi-meme/ui/components/ui/form-field'
import { Input } from '@pi-meme/ui/components/ui/input'
import { bookmarkUrl, previewBookmarks, type BookmarkPreview } from './bookmark-import'

export type BookmarkView = { type: 'library' } | { type: 'import' } | { type: 'edit'; item?: BrowserBookmark }

function BookmarkEditor({
  item,
  bookmarks,
  folders,
  onSave,
  onCancel,
}: {
  item?: BrowserBookmark
  bookmarks: BrowserBookmark[]
  folders: string[]
  onSave: (items: BrowserBookmark[]) => void
  onCancel: () => void
}) {
  const [name, setName] = useState(item?.title.slice(0, bookmarkTitleLimit) ?? '')
  const [address, setAddress] = useState(item?.url ?? '')
  const [folder, setFolder] = useState(item?.folder ?? '')
  const [error, setError] = useState('')
  const listId = useId()
  const index = bookmarks.findIndex((bookmark) => bookmark.url === item?.url)
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        const url = bookmarkUrl(address)
        if (!url) return setError('请填写完整的 HTTP 或 HTTPS 网址，不含用户名和密码。')
        if (bookmarks.some((entry, i) => entry.url === url && i !== index))
          return setError('这个网址已保存在当前档案中。')
        if (index < 0 && bookmarks.length >= browserBookmarkLimit)
          return setError(`已达到 ${browserBookmarkLimit} 条书签上限。`)
        const entry = {
          title: name.trim() || new URL(url).host,
          url,
          ...(folder.trim() ? { folder: folder.trim() } : {}),
        }
        onSave(index < 0 ? [entry, ...bookmarks] : bookmarks.map((bookmark, i) => (i === index ? entry : bookmark)))
      }}
    >
      <DialogHeader>
        <DialogTitle>{index < 0 ? '添加书签' : '编辑书签'}</DialogTitle>
      </DialogHeader>
      <FormField label="名称">
        <Input
          value={name}
          placeholder="默认使用网站名称"
          onChange={(event) => setName(event.target.value)}
          maxLength={bookmarkTitleLimit}
        />
      </FormField>
      <FormField label="网址">
        <Input
          value={address}
          required
          placeholder="https://"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setAddress(event.target.value)}
          maxLength={bookmarkUrlLimit}
        />
      </FormField>
      <FormField label="目录">
        <Input
          list={listId}
          placeholder="选择已有目录或输入新目录"
          value={folder}
          maxLength={bookmarkFolderLimit}
          onChange={(event) => setFolder(event.target.value)}
        />
        <datalist id={listId}>
          {folders.map((path) => (
            <option key={path} value={path} />
          ))}
        </datalist>
      </FormField>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
      <DialogFooter>
        {index >= 0 ? (
          <Button
            variant="ghost"
            size="sm"
            className="mr-auto text-destructive"
            onClick={() => onSave(bookmarks.filter((_, i) => i !== index))}
          >
            <Trash2 />
            移除书签
          </Button>
        ) : null}
        <Button variant="outline" size="sm" onClick={onCancel}>
          取消
        </Button>
        <Button type="submit" size="sm">
          保存
        </Button>
      </DialogFooter>
    </form>
  )
}

function BookmarkRows({
  items,
  onOpen,
  onEdit,
}: {
  items: BrowserBookmark[]
  onOpen?: (url: string) => void
  onEdit?: (item: BrowserBookmark) => void
}) {
  const [limit, setLimit] = useState(60)
  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-lg border border-border/60">
      {items.length ? (
        <ul className="divide-y divide-border/50">
          {items.slice(0, limit).map((item) => {
            const content = (
              <>
                <Bookmark className="size-3.5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">{item.title}</p>
                  <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{item.url}</p>
                </div>
                {item.folder ? (
                  <span
                    title={item.folder}
                    className="flex max-w-[32%] items-center gap-1 text-[11px] text-muted-foreground"
                  >
                    <Folder className="size-3 shrink-0" />
                    <span className="truncate">{item.folder}</span>
                  </span>
                ) : null}
              </>
            )
            return (
              <li key={item.url} className="flex items-center gap-2 pr-2">
                {onOpen ? (
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md px-3 py-2 text-left hover:bg-secondary focus-visible:outline-ring"
                    title={item.url}
                    onClick={() => onOpen(item.url)}
                  >
                    {content}
                  </button>
                ) : (
                  <div className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2" title={item.url}>
                    {content}
                  </div>
                )}
                {onEdit ? (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`编辑书签 ${item.title}`}
                    title="编辑书签"
                    className="text-muted-foreground"
                    onClick={() => onEdit(item)}
                  >
                    <Pencil />
                  </Button>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="p-10 text-center text-xs text-muted-foreground">没有匹配的书签</p>
      )}
      {items.length > limit ? (
        <Button
          size="sm"
          variant="ghost"
          className="w-full text-muted-foreground"
          onClick={() => setLimit((count) => count + 60)}
        >
          显示更多
        </Button>
      ) : null}
    </div>
  )
}

function ImportBookmarks({
  bookmarks,
  profileName,
  onSave,
  onCancel,
}: {
  bookmarks: BrowserBookmark[]
  profileName: string
  onSave: (items: BrowserBookmark[]) => void
  onCancel: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<BookmarkPreview>()
  const [fileName, setFileName] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const read = async (file: File) => {
    setLoading(true)
    setError('')
    setPreview(undefined)
    setFileName(file.name)
    try {
      setPreview(await previewBookmarks(file, bookmarks))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>导入 Chrome 书签</DialogTitle>
      </DialogHeader>
      <input
        ref={input}
        type="file"
        accept=".html,.htm,text/html"
        aria-label="选择 Chrome 书签 HTML 文件"
        className="hidden"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void read(file)
        }}
      />
      <div className="flex items-center gap-3 rounded-xl bg-secondary/55 p-3.5">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="truncate text-[13px] font-medium">{fileName || '从 Chrome 书签管理器导出 HTML 文件'}</p>
          <p className="text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
            导入到「{profileName}」，保留目录并按网址去重。
          </p>
        </div>
        <Button size="sm" variant="outline" disabled={loading} onClick={() => input.current?.click()}>
          {loading ? '正在读取…' : fileName ? '重新选择' : '选择文件'}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
      {preview ? (
        <>
          <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">待导入 {preview.items.length} 条</span>
            <span>重复 {preview.duplicates} 条</span>
            <span>无效 {preview.invalid} 条</span>
            {preview.shortened ? <span>将缩短 {preview.shortened} 条过长的名称或目录</span> : null}
            {preview.overflow ? (
              <span className="text-destructive">超出档案容量，将跳过 {preview.overflow} 条</span>
            ) : null}
          </div>
          {preview.items.length ? <BookmarkRows items={preview.items} /> : null}
        </>
      ) : null}
      <DialogFooter>
        <Button variant="outline" size="sm" onClick={onCancel}>
          取消
        </Button>
        <Button
          size="sm"
          disabled={!preview?.items.length}
          onClick={() => {
            if (preview) onSave([...bookmarks, ...preview.items])
          }}
        >
          确认导入
        </Button>
      </DialogFooter>
    </>
  )
}

export function WorkbenchBookmarks({
  initial,
  profileName,
  bookmarks,
  onChange,
  onOpen,
  onClose,
}: {
  initial: BookmarkView
  profileName: string
  bookmarks: BrowserBookmark[]
  onChange: (bookmarks: BrowserBookmark[]) => void
  onOpen: (url: string) => void
  onClose: () => void
}) {
  const [view, setView] = useState(initial)
  const [filter, setFilter] = useState('')
  const [folder, setFolder] = useState('')
  const folders = useMemo(
    () => [...new Set(bookmarks.flatMap((entry) => (entry.folder ? [entry.folder] : [])))].sort(),
    [bookmarks],
  )
  const query = filter.trim().toLowerCase()
  const items = useMemo(
    () =>
      bookmarks.filter(
        (entry) =>
          (!folder || folder === entry.folder) &&
          (!query || [entry.url, entry.title, entry.folder].some((text) => text?.toLowerCase().includes(query))),
      ),
    [bookmarks, folder, query],
  )
  const back = () => {
    if (initial.type === 'library') setView(initial)
    else onClose()
  }
  const save = (next: BrowserBookmark[]) => {
    onChange(next)
    setFolder('')
    setFilter('')
    if (view.type === 'import') setView({ type: 'library' })
    else back()
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className={
          view.type === 'edit'
            ? 'max-w-md overflow-y-auto'
            : 'flex max-h-[min(75vh,42rem)] w-[min(44rem,94vw)] max-w-none flex-col'
        }
      >
        {view.type === 'edit' ? (
          <BookmarkEditor item={view.item} folders={folders} bookmarks={bookmarks} onSave={save} onCancel={back} />
        ) : view.type === 'import' ? (
          <ImportBookmarks bookmarks={bookmarks} profileName={profileName} onSave={save} onCancel={back} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="truncate">书签 · {profileName}</DialogTitle>
            </DialogHeader>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-0 flex-1 basis-40">
                <Search className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground" />
                <Input
                  className="h-8 pl-8 text-xs"
                  type="search"
                  aria-label="搜索书签"
                  placeholder="搜索书签或目录"
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                />
              </div>
              {folders.length ? (
                <select
                  aria-label="筛选书签目录"
                  className="h-8 max-w-36 cursor-pointer rounded-md border border-border bg-background px-2 text-xs"
                  value={folder}
                  onChange={(event) => setFolder(event.target.value)}
                >
                  <option value="">全部目录</option>
                  {folders.map((path) => (
                    <option key={path} value={path}>
                      {path}
                    </option>
                  ))}
                </select>
              ) : null}
              <Button variant="outline" size="sm" onClick={() => setView({ type: 'import' })}>
                <Import />
                导入 Chrome 书签
              </Button>
              <Button size="sm" onClick={() => setView({ type: 'edit' })}>
                <Plus />
                添加书签
              </Button>
            </div>
            {bookmarks.length ? (
              <BookmarkRows items={items} onOpen={onOpen} onEdit={(item) => setView({ type: 'edit', item })} />
            ) : (
              <p className="p-10 text-center text-xs text-muted-foreground">还没有书签</p>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
