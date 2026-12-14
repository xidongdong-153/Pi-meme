import type { BrowserBookmark } from '@pi-meme/contracts/browser'
import {
  bookmarkFolderLimit,
  bookmarkTitleLimit,
  bookmarkUrlLimit,
  browserBookmarkLimit,
} from '@pi-meme/contracts/browser-profiles'

export function bookmarkUrl(input: string) {
  const text = input.trim()
  if (!/^https?:\/\//i.test(text) || !URL.canParse(text)) return
  const url = new URL(text)
  if (url.username || url.password || url.href.length > bookmarkUrlLimit) return
  return url.href
}

export type BookmarkPreview = {
  items: BrowserBookmark[]
  duplicates: number
  invalid: number
  overflow: number
  shortened: number
}

export async function previewBookmarks(file: File, existing: BrowserBookmark[]): Promise<BookmarkPreview> {
  if (file.size > 32 * 1024 * 1024) throw new Error('书签文件超过 32 MiB，请分批导入。')
  // template 的内容不会连接主文档，不执行脚本或加载导出文件里的远程资源。
  const template = document.createElement('template')
  template.innerHTML = await file.text()
  const seen = new Set(existing.map((item) => item.url))
  const folders = new Map<Element, string>()
  const preview: BookmarkPreview = { items: [], duplicates: 0, invalid: 0, overflow: 0, shortened: 0 }
  let heading = ''
  for (const node of template.content.querySelectorAll('dl, h3, a')) {
    if (node.localName === 'h3') {
      heading = node.textContent.trim()
      continue
    }
    const parent = node.parentElement?.closest('dl')
    const folder = parent ? folders.get(parent) : undefined
    if (node.localName === 'dl') {
      const path = [folder, heading].filter(Boolean).join(' / ')
      folders.set(node, path.slice(0, bookmarkFolderLimit + 1))
      heading = ''
      continue
    }
    heading = ''
    const url = bookmarkUrl(node.getAttribute('href') ?? '')
    if (!url) {
      preview.invalid++
      continue
    }
    if (seen.has(url)) {
      preview.duplicates++
      continue
    }
    seen.add(url)
    if (existing.length + preview.items.length >= browserBookmarkLimit) {
      preview.overflow++
      continue
    }
    const title = node.textContent.trim() || new URL(url).host
    if (title.length > bookmarkTitleLimit || (folder && folder.length > bookmarkFolderLimit)) preview.shortened++
    preview.items.push({
      url,
      title: title.slice(0, bookmarkTitleLimit),
      ...(folder ? { folder: folder.slice(0, bookmarkFolderLimit) } : {}),
    })
  }
  if (!preview.items.length && !preview.duplicates && !preview.invalid && !preview.overflow) {
    throw new Error('没有找到书签，请选择从 Chrome 书签管理器导出的 HTML 文件。')
  }
  return preview
}
