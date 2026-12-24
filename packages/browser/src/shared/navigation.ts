import type { BrowserSettings } from '@pi-meme/contracts/browser'
import { systemMetadataUrl } from '@pi-meme/contracts/system-client-reads'

export function browserUrl(input: string, search: BrowserSettings['search'] = 'bing') {
  const text = input.trim()
  if (!text || text === 'about:blank') return 'about:blank'
  if (/^[a-z][\w+.-]*:/i.test(text) && !/^(?:localhost|[\w.-]+\.\w+):\d/i.test(text)) {
    const url = new URL(text)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
      throw new Error('网址须使用 HTTP 或 HTTPS，且不能包含用户名和密码')
    return url.href
  }
  if (/^(?:localhost|127(?:\.\d+){3}|\[::1\])(?::\d+)?(?:[/?#]|$)/i.test(text)) return new URL(`http://${text}`).href
  if (/^[^\s/][^\s./]*\.[^\s/]+(?:[/?#]|$)/.test(text)) return new URL(`https://${text}`).href
  const engines = {
    bing: 'https://www.bing.com/search?q=',
    google: 'https://www.google.com/search?q=',
    duckduckgo: 'https://duckduckgo.com/?q=',
  }
  return engines[search] + encodeURIComponent(text)
}
export function isLikelyUrlInput(input: string): boolean {
  const text = input.trim()
  if (!text || text === 'about:blank') return false
  if (/^[a-z][\w+.-]*:\S*/i.test(text) && !/\s/.test(text) && !/^(?:localhost|[\w.-]+\.\w+):\d/i.test(text)) return true
  if (/^(?:localhost|127(?:\.\d+){3}|\[::1\])(?::\d+)?(?:[/?#]|$)/i.test(text)) return true
  if (/^[^\s/][^\s./]*\.[^\s/]+(?:[/?#]|$)/.test(text)) return true
  return false
}
export function searchEngineLabel(search: BrowserSettings['search'] = 'bing'): string {
  return { bing: 'Bing', google: 'Google', duckduckgo: 'DuckDuckGo' }[search]
}
export function isLocalBrowserUrl(value: string) {
  try {
    return (
      ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname) ||
      /^127\.\d+\.\d+\.\d+$/.test(new URL(value).hostname)
    )
  } catch {
    return false
  }
}
export type BrowserSiteDisplay = {
  valid: boolean
  host: string
  title: string
  subtitle: string
  tooltip?: string
  removeLabel: string
}
function sanitizeHttpUrl(raw: string): { host: string; pathname: string; display: string; safeHref: string } | null {
  const trimmed = raw.trim()
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  const safeHref = systemMetadataUrl(trimmed)
  if (!safeHref) return null
  const safe = new URL(safeHref)
  if (!safe.host) return null
  const pathname = safe.pathname.replace(/\/+$/, '')
  return { host: safe.host, pathname, display: pathname ? `${safe.host}${pathname}` : safe.host, safeHref }
}
export function formatBrowserSite(item: { url: unknown; title: unknown }): BrowserSiteDisplay {
  const site = typeof item.url === 'string' ? sanitizeHttpUrl(item.url) : null
  if (!site) {
    return {
      valid: false,
      host: '',
      title: '无效链接',
      subtitle: '',
      tooltip: undefined,
      removeLabel: '从历史中移除无效链接',
    }
  }
  const rawTitle = typeof item.title === 'string' ? item.title.trim() : ''
  const title = !rawTitle
    ? site.host
    : /^https?:\/\//i.test(rawTitle)
      ? (sanitizeHttpUrl(rawTitle)?.display ?? site.host)
      : rawTitle
  const candidate = title === site.host ? site.pathname : site.display
  const subtitle = candidate && candidate !== title ? candidate : ''
  const tooltip = title !== site.display && title !== site.safeHref ? `${title}\n${site.safeHref}` : site.safeHref
  return {
    valid: true,
    host: site.host,
    title,
    subtitle,
    tooltip,
    removeLabel: `从历史中移除：${title}`,
  }
}
