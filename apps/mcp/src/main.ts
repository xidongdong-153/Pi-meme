import process from 'node:process'
import { parseArgs } from 'node:util'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { loadConfiguration } from './config'
import { HostRegistry } from './hosts'
import { startHttpServer } from './http-server'
import { createMcpServer } from './tools'

const help = `Pi meme 本机 MCP

pnpm start:mcp [--dev] [--port 4311] [--config 文件] [--transport http|stdio]

默认在 http://127.0.0.1:4311/mcp 常驻，连接 Pi meme 的本机 Host（3185）。
--dev 连接源码开发 Host（3180）。自定义 Host 地址使用 PI_MEME_HOST_URL。
HTTP 首次启动会生成私有客户端 JSON 并显示路径。重启同一地址会复用令牌。
指定 PI_MEME_MCP_TOKEN 可自行管理 HTTP 令牌。要求登录令牌的 Host 使用 PI_MEME_HOST_TOKEN。
默认只读。PI_MEME_MCP_ALLOW_WRITE=true 授权写入，项目登记另需 PI_MEME_MCP_ALLOW_PROJECT_REGISTRATION=true。
多个本机 Host 或项目限制使用 --config。Ctrl+C 关闭 MCP。
`

async function main() {
  const { values } = parseArgs({
    options: {
      config: { type: 'string' },
      dev: { type: 'boolean' },
      port: { type: 'string' },
      transport: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help) {
    process.stderr.write(help)
    return
  }
  const config = await loadConfiguration({
    file: values.config,
    transport: values.transport,
    port: values.port,
    dev: values.dev,
  })
  const registry = new HostRegistry(config)
  let closeTransport: () => Promise<void>
  try {
    if (config.transport === 'stdio') {
      const server = createMcpServer(registry)
      await server.connect(new StdioServerTransport())
      closeTransport = () => server.close()
    } else {
      const http = await startHttpServer(config, registry)
      closeTransport = () => http.dispose()
      console.error(`Pi meme MCP 已监听 ${http.url}（${registry.hasWrites ? '已授权写入' : '只读'}）`)
      if (http.clientFile) console.error(`客户端连接配置（含令牌）：${http.clientFile}`)
      else
        console.error(`客户端通过 Authorization 请求头使用 ${config.tokenEnv ?? 'PI_MEME_MCP_TOKEN'} 中的 Bearer 令牌`)
      console.error(`本机 Host 按调用连接：${config.hosts.map((host) => `${host.name} ${host.url}`).join('，')}`)
    }
  } catch (cause) {
    await registry.dispose()
    if ((cause as NodeJS.ErrnoException).code === 'EADDRINUSE')
      throw new Error(`MCP 端口 ${config.port} 已被占用。可用 --port 指定另一个本机端口`)
    throw cause
  }
  let closing: Promise<void> | undefined
  function stop() {
    closing ??= (async () => {
      try {
        await closeTransport()
      } finally {
        await registry.dispose()
      }
    })()
    return closing
  }
  function exit() {
    const deadline = setTimeout(() => process.exit(1), 10000)
    deadline.unref()
    void stop()
      .then(() => process.exit(0))
      .catch(() => {
        console.error('Pi meme MCP 关闭失败')
        process.exit(1)
      })
  }
  process.once('SIGINT', exit)
  process.once('SIGTERM', exit)
  if (config.transport === 'stdio') process.stdin.once('end', exit)
}

await main().catch((cause: unknown) => {
  console.error(cause instanceof Error ? cause.message : 'Pi meme MCP 启动失败')
  process.exitCode = 1
})
