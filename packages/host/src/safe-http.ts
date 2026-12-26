import { Resolver } from 'node:dns/promises'
import https from 'node:https'
import { isIP } from 'node:net'
import ipaddr from 'ipaddr.js'
import { htmlHeadEnd } from './html-head'

export type NetworkAddress = { address: string; family: 4 | 6 }

export type SafeHttpRequest = {
  url: string
  method: string
  headers?: Record<string, string>
  body?: string
}

export type SafeHttpResponse = {
  status: number
  headers: Record<string, string>
  body: string
}

export type SafeHttpOptions = {
  htmlHeadOnly?: boolean
  resolveAddresses?: (hostname: string, signal: AbortSignal) => Promise<NetworkAddress[]>
  maxBytes?: number
  timeoutMs?: number
  maxConcurrent?: number
  allowMethods?: readonly string[]
}

const forbiddenRequestHeader =
  /^(?:host|connection|upgrade|proxy-.*|cookie|set-cookie|origin|referer|forwarded|x-forwarded-.*|transfer-encoding|content-length|authorization|x-api-key|accept-encoding)$/i

const strippedResponseHeader = /^(?:set-cookie|authorization|proxy-.*|connection|transfer-encoding)$/i

export function isPublicNetworkAddress(value: string): boolean {
  try {
    const address = ipaddr.parse(value)
    if (address.range() !== 'unicast') return false
    if (address.kind() === 'ipv6') {
      const v6 = address as ipaddr.IPv6
      return (
        v6.match(ipaddr.parseCIDR('2000::/3') as [ipaddr.IPv6, number]) &&
        !v6.match(ipaddr.parseCIDR('2001::/23') as [ipaddr.IPv6, number])
      )
    }
    const v4 = address as ipaddr.IPv4
    return !['192.0.0.0/24', '192.88.99.0/24'].some((range) =>
      v4.match(ipaddr.parseCIDR(range) as [ipaddr.IPv4, number]),
    )
  } catch {
    return false
  }
}

export async function resolveNetworkAddresses(hostname: string, signal: AbortSignal): Promise<NetworkAddress[]> {
  const resolver = new Resolver({ timeout: 5000, tries: 1 })
  const abortDns = () => resolver.cancel()
  signal.throwIfAborted()
  signal.addEventListener('abort', abortDns, { once: true })
  try {
    const [v4, v6] = await Promise.allSettled([resolver.resolve4(hostname), resolver.resolve6(hostname)])
    signal.throwIfAborted()
    return [
      ...(v4.status === 'fulfilled' ? v4.value.map((address) => ({ address, family: 4 as const })) : []),
      ...(v6.status === 'fulfilled' ? v6.value.map((address) => ({ address, family: 6 as const })) : []),
    ]
  } finally {
    signal.removeEventListener('abort', abortDns)
  }
}

/** 仅允许访问 DNS 解析为公开地址的 HTTPS 域名，并固定实际连接 IP 以防范 SSRF 和 DNS 重绑定。 */
export function createSafeHttpClient(options: SafeHttpOptions = {}) {
  let pending = 0
  const maxConcurrent = options.maxConcurrent ?? 4
  const maxBytes = options.maxBytes ?? 1048576
  const timeoutMs = options.timeoutMs ?? 30000

  return {
    async request(input: SafeHttpRequest, cancellation: AbortSignal): Promise<SafeHttpResponse> {
      if (
        !input ||
        typeof input.url !== 'string' ||
        typeof input.method !== 'string' ||
        (input.body !== undefined && typeof input.body !== 'string') ||
        (input.headers !== undefined &&
          (!input.headers || typeof input.headers !== 'object' || Array.isArray(input.headers)))
      ) {
        throw new Error('invalid-input: 网络请求格式无效')
      }
      if (pending >= maxConcurrent) throw new Error('permission-denied: 网络请求过多')
      const signal = AbortSignal.any([cancellation, AbortSignal.timeout(timeoutMs)])
      signal.throwIfAborted()
      const method = String(input.method).toUpperCase()
      if (options.allowMethods && !options.allowMethods.includes(method)) {
        throw new Error(`permission-denied: 不允许的网络方法 ${method}`)
      }
      if (Buffer.byteLength(input.body ?? '') > 262144) throw new Error('payload-too-large: 请求正文过大')
      if (Buffer.byteLength(JSON.stringify(input.headers ?? {})) > 16384)
        throw new Error('payload-too-large: 请求头过大')
      const headers: Record<string, string> = { 'accept-encoding': 'identity' }
      for (const [name, value] of Object.entries(input.headers ?? {})) {
        if (forbiddenRequestHeader.test(name)) throw new Error('permission-denied: 请求包含禁止设置的头')
        if (typeof value !== 'string' || /[\r\n]/.test(value)) throw new Error('invalid-input: 请求头无效')
        headers[name] = value
      }
      let url: URL
      try {
        url = new URL(input.url)
      } catch {
        throw new Error('invalid-input: 网络 URL 无效')
      }
      if (
        input.url.length > 8192 ||
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        isIP(url.hostname.replace(/^\[|\]$/g, ''))
      ) {
        throw new Error('network-origin-denied: 网络目标未授权')
      }
      pending++
      try {
        const addresses = await (options.resolveAddresses ?? resolveNetworkAddresses)(url.hostname, signal)
        signal.throwIfAborted()
        if (!addresses.length || addresses.some((v) => !isPublicNetworkAddress(v.address))) {
          throw new Error('network-address-denied: DNS 包含非公开地址')
        }
        const pinned = addresses[0]
        return await new Promise<SafeHttpResponse>((resolve, reject) => {
          const agent = new https.Agent({ keepAlive: false, proxyEnv: {} })
          const request = https.request(
            url,
            {
              method,
              headers,
              signal,
              agent,
              family: pinned.family,
              maxHeaderSize: 16384,
              lookup: (_hostname, _options, callback) => callback(null, pinned.address, pinned.family),
            },
            (response) => {
              if (response.headers['content-encoding'] && response.headers['content-encoding'] !== 'identity') {
                response.destroy()
                agent.destroy()
                reject(new Error('invalid-output: 不支持压缩网络响应'))
                return
              }
              let size = 0
              const chunks: Buffer[] = []
              const htmlHeadOnly =
                options.htmlHeadOnly &&
                /^(?:text\/html|application\/xhtml\+xml)\b/i.test(response.headers['content-type'] ?? '')
              const decoder = new TextDecoder()
              let head = ''
              let completed = false
              const complete = (body: string) => {
                if (completed) return
                completed = true
                const clean: Record<string, string> = {}
                for (const [key, value] of Object.entries(response.headers)) {
                  if (value !== undefined && !strippedResponseHeader.test(key)) {
                    clean[key] = Array.isArray(value) ? value.join(', ') : value
                  }
                }
                resolve({ status: response.statusCode ?? 0, headers: clean, body })
                agent.destroy()
              }
              response.on('data', (chunk: Buffer) => {
                if (completed) return
                const remaining = maxBytes - size
                size += chunk.length
                if (htmlHeadOnly) {
                  head += decoder.decode(chunk.subarray(0, remaining), { stream: true })
                  const end = htmlHeadEnd(head)
                  if (end !== undefined) {
                    complete(head.slice(0, end))
                    response.destroy()
                    return
                  }
                } else if (size <= maxBytes) {
                  chunks.push(chunk)
                }
                if (size > maxBytes) response.destroy(new Error('payload-too-large: 网络响应过大'))
              })
              response.once('error', (cause) => {
                agent.destroy()
                reject(cause)
              })
              response.once('end', () => {
                complete(htmlHeadOnly ? head + decoder.decode() : Buffer.concat(chunks).toString('utf8'))
              })
            },
          )
          request.on('socket', (socket) => {
            socket.once('secureConnect', () => {
              if (
                !socket.remoteAddress ||
                ipaddr.parse(socket.remoteAddress).toNormalizedString() !==
                  ipaddr.parse(pinned.address).toNormalizedString()
              ) {
                request.destroy(new Error('network-address-denied: 连接地址与批准 DNS 不一致'))
              }
            })
          })
          request.once('error', (cause) => {
            agent.destroy()
            reject(cause)
          })
          request.end(input.body)
        })
      } finally {
        pending--
      }
    },
  }
}
