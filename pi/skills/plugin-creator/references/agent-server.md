# Headless 插件与原生 Pi 扩展

所有代码插件均由 `plugins/core`（`@pi-meme/plugins`）统一加载为 `CapabilityUnit`，不再区分 `trusted` / `restricted` 双路 JS 沙箱，也不再提供独立的 Chord Server 或浏览器 UI 入口。

## 方式一：`definePlugin`（推荐）

从 `@pi-meme/plugins/sdk/plugin` 导入 `definePlugin` 和 `defineTool`，默认导出插件定义：

```ts
import { Type } from 'typebox'
import { definePlugin, defineTool } from '@pi-meme/plugins/sdk/plugin'

export default definePlugin({
  id: '@example/my-plugin',
  name: '示例插件',
  setup(ctx) {
    ctx.registerTool(
      defineTool({
        name: 'echo_text',
        label: '回显文本',
        description: '返回传入文本。',
        parameters: Type.Object({ text: Type.String() }),
        async execute(_toolCallId, params) {
          return {
            content: [{ type: 'text', text: params.text }],
            details: {},
          }
        },
      }),
    )

    ctx.registerCommand('hello', {
      description: '示例命令',
      async handler(args, cmdCtx) {
        cmdCtx.ui.notify(`收到：${args}`, 'info')
      },
    })
  },
})
```

`PluginSetupContext` 提供 Headless 能力（剔除了 TUI 专属注册方法）：

- 工具、命令与标志：`registerTool`、`registerCommand`、`registerFlag`、`getFlag`、`getActiveTools`、`getAllTools`、`setActiveTools`、`getCommands`
- 事件与会话：`on`、`events`、`sendMessage`、`sendUserMessage`、`appendEntry`、`appendUsage`、`setSessionName`、`getSessionName`、`setLabel`、`exec`、`getSettings`
- 模型与服务：`setModel`、`getThinkingLevel`、`setThinkingLevel`、`registerProvider`、`unregisterProvider`、`registerMcpServer`、`unregisterMcpServer`、`getMcpServers`、`registerVirtualModel`、`unregisterVirtualModel`
- 命名空间：`registerPendingNamespace`、`getPendingNamespaces`

类型定义见 [plugin.ts](../../../../plugins/core/src/sdk/plugin.ts) 与 [capability.ts](../../../../plugins/core/src/sdk/capability.ts)。

## 方式二：原生 Pi Headless 扩展

直接默认导出符合 Pi `ExtensionFactory` 签名的函数 `(pi: ExtensionAPI) => void | Promise<void>`：

```ts
import { Type } from 'typebox'
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: 'echo_text',
    label: '回显文本',
    description: '返回传入文本。',
    parameters: Type.Object({ text: Type.String() }),
    async execute(_toolCallId, params) {
      return {
        content: [{ type: 'text', text: params.text }],
        details: {},
      }
    },
  })
}
```

适配器 [adapter.ts](../../../../plugins/core/src/pi/adapter.ts) 会：

- 自动剥离工具定义中的终端渲染字段 `renderShell`、`renderCall`、`renderResult` 并记录 `info` 诊断 `tool-renderers-stripped`。
- 使用 `wrapHeadlessContext` 包装每次事件、命令、工具和虚拟模型路由的 `ctx.ui`。
- 按 TUI 排除策略处理终端注册方法（详见 [ui.md](ui.md)）。
