---
description: 'Pi meme Headless 插件（definePlugin / 原生 Pi 扩展）、声明式资源插件、TUI 排除边界与 CLI 打包'
status: implemented
paths:
  - 'plugins/core/src/**'
  - 'packages/contracts/src/plugins.ts'
  - 'packages/client/src/plugin-client.ts'
  - 'packages/app-ui/src/settings/plugin-page.tsx'
  - 'packages/app-ui/src/settings/builtin-tools.ts'
  - 'pi/skills/plugin-creator/**'
---

# 插件开发

> 旧版 SDK 3、Chord、`packages/plugin-sdk`、`packages/plugin-runtime`、`packages/plugin-devkit`、`trusted`/`restricted` 双路 JS 沙箱以及外部浏览器 React UI 插槽/面板/业务页/导航/消息动作/`beforeSend` 钩子已完整移除。

当前插件体系由 [plugins/core](../plugins/core/)（`@pi-meme/plugins`）统一实现，支持两种插件形态：

1. **Headless 代码插件**：使用 `@pi-meme/plugins/sdk/plugin` 的 `definePlugin` / `defineTool`，或直接导出原生 Pi 扩展工厂 `(pi: ExtensionAPI) => void | Promise<void>`。
2. **声明式资源插件**：无需代码入口，在 `package.json#piMeme.resources` 中声明 `themes`、`skills`、`assets`。

混合插件可以同时声明 `piMeme.entry` 和 `piMeme.resources`。

## 管理入口

设置页左侧栏「插件」页面（[plugin-page.tsx](../packages/app-ui/src/settings/plugin-page.tsx)）分“个人”和“系统”展示：

- **系统插件**：内置工具展示分类（可视化、Git、文件、终端），元数据位于 [builtin-tools.ts](../packages/app-ui/src/settings/builtin-tools.ts)，始终启用。
- **个人插件**：通过 [PluginClient](../packages/client/src/plugin-client.ts)（`list` / `install` / `uninstall` / `setEnabled` / `reload` / `onChange`）管理已安装的插件目录或 `.pim` 归档，展示名称、ID、版本、描述、启用状态、安装路径、工具、命令、资源清单和诊断告警/错误。契约见 [plugins.ts](../packages/contracts/src/plugins.ts)。
- 系统技能 [plugin-creator](../pi/skills/plugin-creator/SKILL.md) 提供创建、校验与打包指引及模板。

## `package.json#piMeme` 清单

`package.json` 使用 `"type": "module"`，至少声明 `piMeme.entry` 或一项非空 `piMeme.resources`。校验逻辑见 [manifest.ts](../plugins/core/src/runtime/manifest.ts)。

| 字段                      | 类型       | 说明                                                              |
| ------------------------- | ---------- | ----------------------------------------------------------------- |
| `name`                    | `string`   | 合法 npm 包名，作为插件 `id`                                      |
| `version`                 | `string`   | 语义版本号（SemVer）                                              |
| `piMeme.name`             | `string`   | 可选显示名称（默认回退到 `name`）                                 |
| `piMeme.description`      | `string`   | 可选显示描述（默认回退到 `description`）                          |
| `piMeme.entry`            | `string`   | 包内相对路径的 `.ts`/`.mts`/`.js`/`.mjs`/`.cjs` 文件              |
| `piMeme.strictHeadless`   | `boolean`  | 默认 `false`；设为 `true` 时调用被动 TUI 注册方法将在加载阶段报错 |
| `piMeme.resources.themes` | `string[]` | 主题 JSON 文件相对路径（单文件 ≤ 2 MiB）                          |
| `piMeme.resources.skills` | `string[]` | 技能 `.md` 文件或包含 `SKILL.md` 的目录相对路径（单文件 ≤ 2 MiB） |
| `piMeme.resources.assets` | `string[]` | 静态资源文件或目录相对路径（单文件 ≤ 16 MiB）                     |

所有路径禁止绝对路径、`..`、`.`、通配符、控制字符和软链接；数组内禁止重复项。

### 声明式资源插件示例

```json
{
  "name": "@example/my-theme",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "深色配色、背景图片与自定义字体。",
  "scripts": {
    "validate": "tsx ../core/src/cli/main.ts validate .",
    "pack": "tsx ../core/src/cli/main.ts pack . dist/plugin.pim"
  },
  "piMeme": {
    "name": "自定义主题",
    "resources": {
      "themes": ["themes/my-theme.json"],
      "assets": ["assets/background.png"]
    }
  }
}
```

## 编写代码插件

### `definePlugin` 与 `defineTool`

从 `@pi-meme/plugins/sdk/plugin`（[plugin.ts](../plugins/core/src/sdk/plugin.ts)）导入 `definePlugin` 和 `defineTool`：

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
  },
})
```

### 原生 Pi Headless 扩展

也可以直接导出 Pi `ExtensionFactory`：`(pi: ExtensionAPI) => void | Promise<void>`。适配器 [adapter.ts](../plugins/core/src/pi/adapter.ts) 会统一归一化为 `CapabilityUnit`（[capability.ts](../plugins/core/src/sdk/capability.ts)），自动剥离工具定义上的 `renderShell`、`renderCall`、`renderResult` 并记录 `info` 诊断 `tool-renderers-stripped`。

## TUI 排除边界

Headless 过滤层在 [tui-filter.ts](../plugins/core/src/pi/tui-filter.ts) 和 [adapter.ts](../plugins/core/src/pi/adapter.ts) 中强制执行：

| 类别                | API                                                                                                                                                                | 行为                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| 交互/接管型终端 API | `ctx.ui.custom`、`ctx.ui.onTerminalInput`、`ctx.ui.setEditorComponent`、`ctx.ui.addAutocompleteProvider`                                                           | 立即抛出 `UnsupportedTuiCapabilityError`（阶段 `runtime`）                                           |
| 被动终端注册方法    | `pi.registerShortcut`、`pi.registerMessageRenderer`、`pi.registerEntryRenderer`、`pi.registerToolRenderer`、`pi.registerMarkdownTransformer`                       | 默认 no-op 并记录 `warning` 诊断 `tui-registration-ignored`；`strictHeadless: true` 时在加载阶段报错 |
| 装饰型终端 UI API   | `ctx.ui.setFooter`、`setHeader`、`setWorkingMessage`、`setWorkingVisible`、`setWorkingIndicator`、`setHiddenThinkingLabel`、`setToolsExpanded`、函数型 `setWidget` | no-op 并按方法名告警一次，记录 `warning` 诊断 `tui-chrome-ignored`                                   |
| 可桥接基础交互      | `select`、`confirm`、`input`、`editor`、`notify`、`setStatus`、`setTitle`、`setEditorText`、`pasteToEditor`、字符串数组形式 `setWidget`                            | 若宿主提供 `HeadlessUiBridge` 则透传，否则返回安全默认值/no-op                                       |
| 只读与主题桩        | `ctx.ui.theme`、`getEditorText`、`getEditorComponent`、`getAllThemes`、`getTheme`、`getToolsExpanded`、`setTheme`                                                  | 返回无 ANSI 纯文本桩或稳定默认值                                                                     |

错误类型定义见 [errors.ts](../plugins/core/src/sdk/errors.ts)。

## CLI 校验与打包

轻量 CLI 位于 [main.ts](../plugins/core/src/cli/main.ts)，支持 `validate` 和 `pack` 两个命令：

```bash
pnpm exec tsx plugins/core/src/cli/main.ts validate <插件目录>
pnpm exec tsx plugins/core/src/cli/main.ts pack <插件目录> <输出.pim路径>
```

`.pim` 是 gzip 压缩的 JSON 归档（格式标识 `pi-meme-plugin`），仅包含 `package.json`、入口根路径、声明的资源以及可选的 `README.md`/`LICENSE`/`LICENSE.md`，排除 `node_modules` 和隐藏文件；解压总大小上限 `32 MiB`。打包与解包逻辑见 [package.ts](../plugins/core/src/runtime/package.ts)。

浏览器代码禁止导入 `@pi-meme/plugins/pi/*`、`@pi-meme/plugins/runtime/*` 和 `@pi-meme/plugins/cli/*`（由 [check-package-boundaries.mjs](../scripts/check-package-boundaries.mjs) 强校验）。
