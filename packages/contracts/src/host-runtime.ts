export const defaultHostPort = 3185
export const defaultFrontendPort = 2159
export const defaultDevelopmentHostPort = 3180
export const defaultDevelopmentFrontendPort = 3181

export type LocalHostStatus = {
  product: 'pi-meme'
  hostId: string
  instanceId: string
  dataRoot: string
  owner: 'desktop' | 'server'
}

export function hostPort(value?: string, defaultPort = defaultHostPort) {
  if (value === undefined) return defaultPort
  if (!/^\d+$/.test(value) || Number(value) > 65535) throw new Error('PI_MEME_PORT 必须是 0 到 65535 的整数')
  return Number(value)
}

export function assertLocalHostUrl(value: string) {
  const url = new URL(value)
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new Error('共享本机服务必须使用不含路径和凭据的 loopback 地址')
  return url.origin
}

export function localHostUrl(port = defaultHostPort) {
  return `http://127.0.0.1:${port}`
}
