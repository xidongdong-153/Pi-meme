import { randomBytes, randomUUID } from 'node:crypto'
import { link, lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { z } from 'zod'

const clientConfig = z.object({
  mcpServers: z.object({
    'pi-meme': z.object({
      type: z.literal('http'),
      url: z.string(),
      headers: z.object({ Authorization: z.string().regex(/^Bearer [a-f0-9]{64}$/) }),
    }),
  }),
})

export async function localClientConfig(directory: string, url: string) {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const parent = await lstat(directory)
  const uid = process.getuid?.()
  if (!parent.isDirectory() || (uid !== undefined && (parent.uid !== uid || (parent.mode & 0o022) !== 0))) {
    throw new Error(`请为 MCP 选择当前用户拥有且只有本人可写的目录：${directory}`)
  }
  const { hostname, port } = new URL(url)
  const fileHost = hostname === '[::1]' ? 'ipv6-loopback' : hostname
  const file = path.join(directory, `${fileHost}-${port || '80'}.json`)
  async function readToken() {
    const stat = await lstat(file)
    if (!stat.isFile() || stat.size > 8192 || (uid !== undefined && (stat.uid !== uid || (stat.mode & 0o077) !== 0))) {
      throw new Error(`MCP 客户端配置须为当前用户私有的小型普通文件：${file}`)
    }
    const content = await readFile(file, 'utf8')
    try {
      const server = clientConfig.parse(JSON.parse(content)).mcpServers['pi-meme']
      if (server.url === url) return server.headers.Authorization.slice('Bearer '.length)
    } catch {
      // JSON 解析错误可能包含带令牌的原文。
    }
    throw new Error(`本机 MCP 客户端配置无效或地址不符，请检查 ${file}`)
  }
  try {
    return { file, token: await readToken() }
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause
  }
  const token = randomBytes(32).toString('hex')
  const config = { mcpServers: { 'pi-meme': { type: 'http', url, headers: { Authorization: `Bearer ${token}` } } } }
  const temporary = path.join(directory, `.${randomUUID()}.tmp`)
  try {
    await writeFile(temporary, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
    // 发布完整文件。并发启动时保留先创建的凭据。
    try {
      await link(temporary, file)
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== 'EEXIST') throw cause
      return { file, token: await readToken() }
    }
    return { file, token }
  } finally {
    await rm(temporary, { force: true })
  }
}
