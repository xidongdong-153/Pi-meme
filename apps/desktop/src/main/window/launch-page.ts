import type { LaunchWindowColors } from './launch-theme'

const HEX_COLOR = /^#[\da-f]{6}$/i

function safeColor(value: string, fallback: string) {
  return HEX_COLOR.test(value) ? value : fallback
}

function spinnerLines() {
  const lines: string[] = []
  for (let index = 0; index < 12; index += 1) {
    const opacity = Math.max(1 - 0.08 * index, 0.2).toFixed(2)
    lines.push(`<line y1="-5.5" y2="-10" opacity="${opacity}" transform="rotate(${-30 * index})" />`)
  }
  return lines.join('')
}

/** 窗口秒出时展示的零脚本同色加载壳，待本机 Host 就绪后无缝切入主界面。 */
export function createLaunchPageUrl(colors: LaunchWindowColors): string {
  const background = safeColor(colors.background, colors.appearance === 'light' ? '#faf9f5' : '#08080a')
  const text = safeColor(colors.text, colors.appearance === 'light' ? '#1d201e' : '#d4d7dc')
  const muted = safeColor(colors.muted, colors.appearance === 'light' ? '#535a55' : '#858b94')
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>Pi meme</title><style>html,body{margin:0;height:100%;overflow:hidden;background:${background};color:${text};font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text',sans-serif}body{display:flex;align-items:center;justify-content:center}body::before{content:'';position:fixed;inset:0 138px auto 0;height:36px;-webkit-app-region:drag}.spinner{width:24px;height:24px;color:${muted};animation:boot-in 180ms ease-out 160ms both,boot-spin .8s steps(12) infinite}.spinner line{stroke:currentColor;stroke-width:2;stroke-linecap:round}@keyframes boot-in{from{opacity:0}to{opacity:1}}@keyframes boot-spin{to{transform:rotate(360deg)}}@media (prefers-reduced-motion:reduce){.spinner{animation:none;opacity:.72}}</style></head><body><svg class="spinner" viewBox="0 0 24 24" role="progressbar" aria-label="正在启动 Pi meme"><g transform="translate(12 12)">${spinnerLines()}</g></svg></body></html>`
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`
}
