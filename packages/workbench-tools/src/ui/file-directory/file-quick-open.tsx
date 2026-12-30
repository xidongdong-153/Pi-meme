import { useEffect, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import type { FileEntry, WorkspaceRef } from '@pi-meme/contracts/app-host'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@pi-meme/ui/components/ui/dialog'
import { Input } from '@pi-meme/ui/components/ui/input'
import { FileIcon } from '@pi-meme/ui/components/file-icon'
import { cn } from '@pi-meme/ui/lib/utils'
import type { FileStore, FileTabState } from './file-store'

type QuickOpenItem = {
  path: string
  source: 'open' | 'recent' | 'search'
}

function baseName(path: string): string {
  const index = path.lastIndexOf('/')
  return index >= 0 ? path.slice(index + 1) : path
}

function fuzzyMatch(path: string, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const target = path.toLowerCase()
  if (target.includes(q)) return true
  let qi = 0
  for (let i = 0; i < target.length && qi < q.length; i += 1) {
    if (target[i] === q[qi]) qi += 1
  }
  return qi === q.length
}

export type FileQuickOpenProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  store: FileStore
  root: WorkspaceRef
  tabs: FileTabState[]
  recentPaths: string[]
  mobile?: boolean
  onSelectFile: (path: string) => void
}

export function FileQuickOpen({
  open,
  onOpenChange,
  store,
  root,
  tabs,
  recentPaths,
  mobile = false,
  onSelectFile,
}: FileQuickOpenProps) {
  const [query, setQuery] = useState('')
  const [remoteEntries, setRemoteEntries] = useState<FileEntry[]>([])
  const [searching, setSearching] = useState(false)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const reqIdRef = useRef(0)

  useEffect(() => {
    if (!open) {
      setQuery('')
      setRemoteEntries([])
      setSearching(false)
      setSelectedIndex(0)
      return
    }
    if (!mobile) {
      requestAnimationFrame(() => inputRef.current?.focus())
    }
  }, [open, mobile])

  useEffect(() => {
    if (!open) return
    const trimmed = query.trim()
    if (!trimmed) {
      setRemoteEntries([])
      setSearching(false)
      return
    }
    if (!store.capabilities?.fileOperations?.includes('search')) return

    const reqId = reqIdRef.current + 1
    reqIdRef.current = reqId
    setSearching(true)

    const timer = setTimeout(() => {
      void store.host.files
        .search(root, { query: trimmed })
        .then((result) => {
          if (reqIdRef.current === reqId) setRemoteEntries(result.entries)
        })
        .catch(() => {
          if (reqIdRef.current === reqId) setRemoteEntries([])
        })
        .finally(() => {
          if (reqIdRef.current === reqId) setSearching(false)
        })
    }, 150)

    return () => clearTimeout(timer)
  }, [open, query, store, root])

  const items = useMemo<QuickOpenItem[]>(() => {
    const seen = new Set<string>()
    const result: QuickOpenItem[] = []

    for (const tab of tabs) {
      if (seen.has(tab.path) || !fuzzyMatch(tab.path, query)) continue
      seen.add(tab.path)
      result.push({ path: tab.path, source: 'open' })
    }
    for (const path of recentPaths) {
      if (seen.has(path) || !fuzzyMatch(path, query)) continue
      seen.add(path)
      result.push({ path, source: 'recent' })
    }
    if (query.trim()) {
      for (const entry of remoteEntries) {
        if (entry.kind !== 'file' || seen.has(entry.relativePath)) continue
        seen.add(entry.relativePath)
        result.push({ path: entry.relativePath, source: 'search' })
      }
    }
    return result
  }, [tabs, recentPaths, remoteEntries, query])

  useEffect(() => {
    setSelectedIndex((prev) => (items.length === 0 ? 0 : Math.min(prev, items.length - 1)))
  }, [items.length])

  const confirm = (item: QuickOpenItem | undefined) => {
    if (!item) return
    onOpenChange(false)
    onSelectFile(item.path)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg gap-2 p-3">
        <DialogTitle className="sr-only">快速打开文件</DialogTitle>
        <DialogDescription className="sr-only">搜索并打开工作区中的文件</DialogDescription>
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground" />
          <Input
            ref={inputRef}
            aria-label="快速打开文件"
            placeholder="输入文件名或路径快速打开…"
            autoFocus={false}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setSelectedIndex(0)
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setSelectedIndex((prev) => (items.length ? (prev + 1) % items.length : 0))
              } else if (event.key === 'ArrowUp') {
                event.preventDefault()
                setSelectedIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0))
              } else if (event.key === 'Enter') {
                event.preventDefault()
                confirm(items[selectedIndex])
              }
            }}
            className={cn('pl-8', mobile ? 'h-10 text-base' : 'h-8 text-chrome-base')}
          />
        </div>

        <div
          role="listbox"
          aria-label="匹配的文件"
          className="max-h-72 overflow-y-auto rounded-md border border-border/60 bg-background/60"
        >
          {items.length > 0 ? (
            items.map((item, idx) => {
              const selected = idx === selectedIndex
              const name = baseName(item.path)
              return (
                <button
                  key={item.path}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => confirm(item)}
                  className={cn(
                    'flex w-full items-center gap-2 px-3 text-left transition-colors',
                    mobile ? 'min-h-11 py-2' : 'py-2',
                    selected ? 'bg-primary/15 text-foreground' : 'hover:bg-secondary/50',
                  )}
                >
                  <FileIcon path={name} className="size-3.5 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-chrome-base font-medium text-foreground">{name}</span>
                    <span className="block truncate text-chrome-xs text-muted-foreground">{item.path}</span>
                  </span>
                  <span className="shrink-0 text-chrome-xs text-muted-foreground">
                    {item.source === 'open' ? '已打开' : item.source === 'recent' ? '最近' : ''}
                  </span>
                </button>
              )
            })
          ) : searching ? (
            <p role="status" className="ui-loading-delayed p-4 text-center text-chrome-sm text-muted-foreground">
              正在搜索工作区文件…
            </p>
          ) : (
            <p className="p-4 text-center text-chrome-sm text-muted-foreground">
              {query.trim() ? '没有匹配的文件。' : '输入文件名开始搜索。'}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
