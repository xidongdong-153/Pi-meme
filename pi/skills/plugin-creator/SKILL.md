---
name: plugin-creator
description: 创建或更新 pi-meme 插件，支持 @pi-meme/plugins definePlugin、原生 Pi Headless 扩展与声明式资源插件（themes/skills/assets），使用轻量 CLI 校验并打包 .pim。
metadata:
  display-name: Plugin Creator
  short-description: 创建、校验并打包 Headless 或资源插件
---

# Plugin Creator

在当前工作区创建或更新 pi-meme 插件，支持三种形态：

1. **Pi meme 插件**（推荐）：通过 `@pi-meme/plugins/sdk/plugin` 的 `definePlugin` 与 `defineTool` 编写 Headless 能力（工具、命令、事件钩子、MCP Server、Provider、Flag、虚拟模型等）。
2. **原生 Pi Headless 扩展**：直接导出 `(pi: ExtensionAPI) => void | Promise<void>`，由 `@pi-meme/plugins/pi/adapter` 自动适配并执行 TUI 过滤。
3. **声明式资源插件**：无代码入口，仅在 `package.json#piMeme.resources` 中声明 `themes`、`skills`、`assets`。

> 本架构已移除旧版 SDK 3、Chord、`plugin-sdk`/`plugin-runtime`/`plugin-devkit`、`.pi-meme-devkit/`、`trusted`/`restricted` 双路 JS 沙箱以及外部 UI 插槽、面板、业务页、导航和输入框 `beforeSend`。外部插件不再注入浏览器 React UI。

## 1. 确认目标与形态

- 默认源码位置是当前工作区 `plugins/<不含 scope 的包名>/`；用户指定目录时保留指定位置。新版本默认 `0.1.0`。
- 更新已有插件时先读取现有 `package.json` 和入口文件，保留包名，不覆盖无关文件。
- 只读或规划模式只给出文件方案，不写入文件、不运行打包命令。

按需读取参考文档：

| 当前任务                        | 读取资料                                                 |
| ------------------------------- | -------------------------------------------------------- |
| 编写 `package.json#piMeme` 清单 | [references/manifest.md](references/manifest.md)         |
| 编写 `definePlugin` / Pi 扩展   | [references/agent-server.md](references/agent-server.md) |
| Headless 环境与 TUI 排除边界    | [references/ui.md](references/ui.md)                     |
| 主题、包内技能与静态资源        | [references/resources.md](references/resources.md)       |

模板文件位于 [assets/templates/](assets/templates/)：

- `package.json.template`：`package.json#piMeme` 清单模板
- `plugin.ts.template`：`definePlugin` / `defineTool` 入口模板
- `pi-extension.ts.template`：原生 Pi Headless 扩展模板
- `skill.md.template`：包内技能 `SKILL.md` 模板
- `theme.json`：结构化主题模板

## 2. 创建插件文件

在目标目录创建 `package.json`（`"type": "module"`），并按需编写：

- 代码插件：声明 `piMeme.entry`（包内相对路径的 `.ts/.mts/.js/.mjs/.cjs`），可选 `piMeme.strictHeadless`（默认 `false`）。
- 资源插件：声明 `piMeme.resources`（`themes` / `skills` / `assets`），无需 `entry`。
- 混合插件：同时声明 `entry` 与 `resources`。

禁止声明绝对路径、`..`、通配符或软链接。不得把凭据写入源码、清单、日志或技能文件。

## 3. 校验与打包

在 pi-meme 仓库根目录使用轻量 CLI 校验和打包：

```bash
pnpm exec tsx plugins/core/src/cli/main.ts validate <插件目录>
pnpm exec tsx plugins/core/src/cli/main.ts pack <插件目录> <输出.pim路径>
```

也可以在插件目录 `package.json` 中配置脚本（假设插件位于 `plugins/<插件名>/`）：

```json
{
  "scripts": {
    "validate": "tsx ../core/src/cli/main.ts validate .",
    "pack": "tsx ../core/src/cli/main.ts pack . dist/plugin.pim"
  }
}
```

- `validate` 校验 `package.json#piMeme` 清单、入口文件存在性以及 `themes`/`skills`/`assets` 的路径、软链接、格式和体积限制。
- `pack` 再次校验后生成 gzip 压缩的 JSON 归档（`.pim`，格式标识 `pi-meme-plugin`），仅包含 `package.json`、入口根路径、声明的资源以及可选的 `README.md`/`LICENSE`/`LICENSE.md`，不包含 `node_modules` 或隐藏文件。解压总大小上限 32 MiB。

## 4. 交付

说明源码目录、`.pim` 路径、实际声明的入口和资源、已执行的校验输出，以及尚未验证的运行时行为。由用户在设置「插件」页选择本地目录或 `.pim` 文件安装、启停、重载或卸载；写入工作区或打包不会自动安装或启用插件。
