import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  BrowserBookmark,
  BrowserPlatform,
  BrowserSnapshot,
  BrowserTab,
  BrowserWorkspace,
} from '@pi-meme/contracts/browser'
import {
  bookmarkTitleLimit,
  personalBrowserOwner,
  personalTabLimit,
  recentlyClosedLimit,
} from '@pi-meme/contracts/browser-profiles'
import { browserUrl, isLikelyUrlInput } from '../shared/navigation'
import { bookmarkUrl } from './bookmark-import'

// 工作台离开时会卸载。快速返回或切回同一档案时，先等这份工作区最后一次写入结束。
const pendingWrites = new Map<string, Promise<void>>()
const failedWrites = new Map<string, { workspace: BrowserWorkspace; error: string }>()

export function hasUnsavedWorkbench() {
  return pendingWrites.size > 0 || failedWrites.size > 0
}

function removeTab(workspace: BrowserWorkspace, id: string): BrowserWorkspace {
  const index = workspace.tabs.findIndex((item) => item.id === id)
  const tab = workspace.tabs[index]
  if (!tab) return workspace
  const tabs = workspace.tabs.filter((item) => item.id !== id)
  const url = bookmarkUrl(tab.url)
  const recentlyClosed = url
    ? [
        { url, title: (tab.title || url).slice(0, bookmarkTitleLimit) },
        ...(workspace.recentlyClosed ?? []).filter((item) => item.url !== url),
      ].slice(0, recentlyClosedLimit)
    : workspace.recentlyClosed
  const selectedTabId =
    workspace.selectedTabId === id ? ((tabs[index] ?? tabs[index - 1])?.id ?? '') : workspace.selectedTabId
  return { ...workspace, tabs, recentlyClosed, selectedTabId }
}

export function usePersonalBrowser(platform: BrowserPlatform, profileId: string) {
  const owner = personalBrowserOwner(profileId)
  const [workspace, setWorkspace] = useState<BrowserWorkspace>()
  const current = useRef<BrowserWorkspace | undefined>(undefined)
  const [snapshot, setSnapshot] = useState<BrowserSnapshot>()
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const save = useCallback(
    (value: BrowserWorkspace) => {
      const next = (pendingWrites.get(owner) ?? Promise.resolve()).then(async () => {
        if (pendingWrites.get(owner) !== next) return
        try {
          await platform.saveWorkspace(owner, value)
          failedWrites.delete(owner)
          setSaveError('')
        } catch (cause) {
          const error = `工作台尚未保存，${String(cause)}`
          failedWrites.set(owner, { workspace: value, error })
          setSaveError(error)
        } finally {
          if (pendingWrites.get(owner) === next) pendingWrites.delete(owner)
        }
      })
      pendingWrites.set(owner, next)
    },
    [owner, platform],
  )

  const change = useCallback(
    (update: (value: BrowserWorkspace) => BrowserWorkspace, persist = true) => {
      if (!current.current) return
      const next = update(current.current)
      if (next === current.current) return
      current.current = next
      setWorkspace(next)
      if (persist) save(next)
    },
    [save],
  )

  useEffect(() => {
    let disposed = false
    let request = 0
    const refresh = () => {
      const id = ++request
      void platform
        .snapshot()
        .then((value) => {
          if (!disposed && request === id) setSnapshot(value)
        })
        .catch((cause) => {
          if (!disposed && request === id) setLoadError(String(cause))
        })
    }
    refresh()
    const unsubscribe = platform.onEvent((event) => {
      if (event.type === 'changed') refresh()
      if (event.type === 'tab-closed' && event.owner === owner) change((value) => removeTab(value, event.id))
      if ((event.type !== 'tab' && event.type !== 'open') || event.tab.owner !== owner) return
      const { tab } = event
      const previous = current.current?.tabs.find((item) => item.id === tab.id)
      if (!previous) {
        // 关闭后迟到的导航事件不能重新打开页面。只有明确的弹窗请求可新增标签。
        if (event.type !== 'open' || !current.current) return
        if (current.current.tabs.length >= personalTabLimit) {
          void platform.close(tab.id).catch((cause) => setError(String(cause)))
          setError(`此档案最多打开 ${personalTabLimit} 个标签页，请先关闭一个。`)
          return
        }
        change((value) => ({ ...value, selectedTabId: tab.id, tabs: [...value.tabs, tab] }))
        return
      }
      const persist =
        event.type === 'open' ||
        previous.url !== tab.url ||
        previous.title !== tab.title ||
        previous.favicon !== tab.favicon ||
        (tab.keepAlive !== undefined && previous.keepAlive !== tab.keepAlive) ||
        previous.zoom !== tab.zoom
      change(
        (value) => ({
          ...value,
          selectedTabId: event.type === 'open' ? tab.id : value.selectedTabId,
          tabs: value.tabs.map((item) =>
            item.id === tab.id ? { ...tab, pinned: item.pinned, keepAlive: tab.keepAlive ?? item.keepAlive } : item,
          ),
        }),
        persist,
      )
    })
    return () => {
      disposed = true
      unsubscribe()
    }
  }, [owner, platform, change, attempt])

  useEffect(() => {
    let disposed = false
    const load = async () => {
      await pendingWrites.get(owner)
      if (disposed || current.current) return
      const failed = failedWrites.get(owner)
      const value = failed?.workspace ?? (await platform.workspace(owner))
      if (disposed) return
      if (failed) setSaveError(failed.error)
      current.current = value
      setWorkspace(value)
      for (const tab of value.tabs) {
        if (!tab.keepAlive || tab.id === value.selectedTabId) continue
        void platform
          .create(owner, tab.id, tab.url)
          .then(() => {
            if (!disposed) return platform.command(tab.id, { type: 'keep-alive', enabled: true })
          })
          .catch((cause) => {
            if (!disposed) setError(String(cause))
          })
      }
    }
    void load().catch((cause) => {
      if (!disposed) setLoadError(String(cause))
    })
    return () => {
      disposed = true
    }
  }, [owner, platform, attempt])

  const select = useCallback(
    (id: string) => {
      change((value) => (value.selectedTabId === id ? value : { ...value, selectedTabId: id }))
    },
    [change],
  )
  const search = snapshot?.settings.search
  const open = useCallback(
    (input: string, restore = false) => {
      const value = current.current
      if (!value || !search) return false
      if (value.tabs.length >= personalTabLimit) {
        setError(`此档案最多打开 ${personalTabLimit} 个标签页，请先关闭一个。`)
        return false
      }
      try {
        const url = browserUrl(input, search)
        const parsed = new URL(url)
        if (parsed.username || parsed.password) throw new Error('网址不能包含用户名和密码')
        const id = crypto.randomUUID()
        const tab: BrowserTab = {
          id,
          owner,
          url,
          title: parsed.host || '新标签页',
          documentId: 0,
          loading: true,
          canGoBack: false,
          canGoForward: false,
        }
        // 选中后由 BrowserPanel 创建原生视图，和重启后按需恢复共用一条路径。
        change((previous) => ({
          ...previous,
          selectedTabId: id,
          tabs: [...previous.tabs, tab],
          recentlyClosed: restore
            ? previous.recentlyClosed?.filter((item) => item.url !== url)
            : previous.recentlyClosed,
        }))
        setError('')
        if (input.trim() && !isLikelyUrlInput(input) && url !== 'about:blank') {
          void platform.searchQuery(input.trim()).catch((cause) => setError(String(cause)))
        }
        return true
      } catch (cause) {
        setError(String(cause))
        return false
      }
    },
    [change, owner, platform, search],
  )

  const close = (id: string) => {
    void platform
      .close(id)
      .then(() => change((value) => removeTab(value, id)))
      .catch((cause) => setError(String(cause)))
  }
  const togglePin = (id: string) =>
    change((value) => {
      const tabs = value.tabs.map((item) => (item.id === id ? { ...item, pinned: !item.pinned } : item))
      return { ...value, tabs: tabs.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))) }
    })
  const setBookmarks = (bookmarks: BrowserBookmark[]) => change((value) => ({ ...value, bookmarks }))
  const clearClosed = (url?: string) =>
    change((value) => ({
      ...value,
      recentlyClosed: url ? value.recentlyClosed?.filter((item) => item.url !== url) : [],
    }))
  return {
    workspace,
    snapshot,
    open,
    select,
    close,
    togglePin,
    setBookmarks,
    clearClosed,
    loadError,
    saveError,
    error,
    setError,
    reload: () => {
      setLoadError('')
      setAttempt((value) => value + 1)
    },
    retrySave: () => {
      if (current.current) save(current.current)
    },
  }
}
