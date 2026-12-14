import type { BrowserBookmark, BrowserTab, BrowserWorkspace } from '@pi-meme/contracts/browser'
import {
  bookmarkFolderLimit,
  bookmarkTitleLimit,
  bookmarkUrlLimit,
  browserBookmarkLimit,
  recentlyClosedLimit,
} from '@pi-meme/contracts/browser-profiles'

function checkedBookmarks(items: BrowserBookmark[] | undefined, limit: number) {
  if (items === undefined) return undefined
  if (!Array.isArray(items) || items.length > limit) throw new Error(`书签或最近关闭记录无效，最多 ${limit} 条`)
  return items.map((item) => {
    if (
      !item ||
      typeof item.url !== 'string' ||
      item.url.length > bookmarkUrlLimit ||
      typeof item.title !== 'string' ||
      item.title.length > bookmarkTitleLimit ||
      (item.folder !== undefined && (typeof item.folder !== 'string' || item.folder.length > bookmarkFolderLimit))
    )
      throw new Error('书签或最近关闭记录无效或过长')
    const url = URL.parse(item.url)
    if (!url || !/^https?:\/\//i.test(item.url) || url.href.length > bookmarkUrlLimit || url.username || url.password)
      throw new Error('书签网址须使用 HTTP 或 HTTPS，且不能包含用户名和密码')
    return { url: url.href, title: item.title, ...(item.folder ? { folder: item.folder } : {}) }
  })
}

export function personalWorkspaceFields(
  value: Pick<BrowserWorkspace, 'tabs' | 'selectedTabId' | 'bookmarks' | 'recentlyClosed'>,
) {
  return {
    bookmarks: checkedBookmarks(value.bookmarks, browserBookmarkLimit),
    recentlyClosed: checkedBookmarks(value.recentlyClosed, recentlyClosedLimit),
    selectedTabId: value.tabs.some((tab) => tab.id === value.selectedTabId) ? value.selectedTabId : '',
  }
}

export function workspaceTab({ pinned, ...tab }: BrowserTab, personal: boolean): BrowserTab {
  return personal && pinned === true ? { ...tab, pinned } : tab
}
