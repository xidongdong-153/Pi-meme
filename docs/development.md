---
description: '功能修改位置、代码约定、护栏与反证、UI 原语、静态资源和 Git 提交规范'
status: implemented
paths:
  - 'package.json'
  - 'tsconfig.json'
  - 'eslint.config.mjs'
  - 'prettier.config.js'
  - 'scripts/check-package-boundaries.mjs'
  - 'packages/contracts/src/app-host.ts'
  - 'packages/contracts/src/resources.ts'
  - 'packages/client/src/app-host-client.ts'
  - 'packages/agent-capabilities/src/server/resources/skill-import.ts'
  - 'packages/host/src/service.ts'
  - 'packages/conversation/src/server/workspace/handlers.ts'
  - 'scripts/sync-file-icons.mts'
  - 'scripts/copy-pi-runtime.mjs'
  - 'scripts/prepare-node-pty.mjs'
  - 'apps/desktop/forge.config.ts'
  - 'apps/desktop/dev/**'
  - 'packages/conversation/src/ui/chat/**'
  - 'packages/ui/src/**'
  - 'packages/app-ui/src/**'
  - 'packages/workbench-tools/src/ui/file-directory/file-editor.tsx'
  - 'packages/workbench-tools/src/ui/file-directory/shiki-cm-extension.ts'
  - 'packages/workbench-tools/src/ui/file-directory/file-markdown.tsx'
  - 'packages/host/src/frontend.ts'
  - 'apps/web/vite.config.ts'
  - 'apps/desktop/index.html'
  - 'packages/ui/src/assets/**'
  - 'apps/desktop/src/main/dock-icon.ts'
---

# 开发指南

先按 [快速开始](getting-started.md) 安装依赖。本文命令均在仓库根目录执行；项目长期规则见 [AGENTS.md](../AGENTS.md)，进程与依赖方向见 [架构](architecture.md)。

## Git 提交规范

后续所有 Git 提交遵循 [Conventional Commits 1.0.0](https://www.conventionalcommits.org/zh-hans/v1.0.0/)，包括发布版本、回退、合并和 squash 产生的提交。标题格式：

```text
<type>[可选 scope][可选 !]: <描述>
```

`type` 使用小写英文，冒号使用英文半角字符，冒号后留一个空格。`scope` 可省略；填写时使用实际包或模块名称，例如 `chat`、`host`、`desktop`、`git`，发布版本使用 `release`。描述和正文默认使用中文，写清具体变化，不写 emoji 或“更新代码”等空泛描述。

本项目使用以下类型；除 `feat` 和 `fix` 外，其余类型是项目约定：

| 类型       | 用途                           |
| ---------- | ------------------------------ |
| `feat`     | 新增功能                       |
| `fix`      | 修复错误                       |
| `docs`     | 只修改文档、注释或 Agent 规则  |
| `refactor` | 重构实现，不新增功能或修复错误 |
| `perf`     | 性能优化                       |
| `test`     | 调整测试基础设施               |
| `style`    | 只调整代码格式，不改变行为     |
| `build`    | 构建、打包或依赖调整           |
| `ci`       | CI workflow 与相关配置         |
| `chore`    | 版本号、工具维护等其他改动     |
| `revert`   | 回退已有提交                   |

示例：

```text
feat(git): 支持查看暂存区差异
fix(chat): 修复切换会话后草稿丢失
docs: 补充 Git 提交规范
chore(release): 发布 0.1.0
```

正文和脚注按需填写，与上一部分之间留一个空行。破坏性变更必须在冒号前加 `!`，或使用大写脚注 `BREAKING CHANGE: <说明>`；说明不兼容内容，涉及迁移时写清迁移方式。回退提交使用 `revert`，正文记录被回退的 commit 和原因。合并提交也需填写符合规范的标题，不直接沿用 Git 默认标题。

每次提交只包含同一目的的改动；独立修改拆分提交，同一功能所需的代码和文档可一起提交。提交前按本文的[验证入口](#代码约定与验证入口)完成对应检查，并通过 `git diff --cached` 核对暂存内容，避免混入已有无关修改。Agent 执行 `git commit`、`git push`、`git merge` 前须展示改动摘要并获得用户明确确认；提交确认同时展示完整的拟用提交信息。

## 修改位置

| 任务                                    | 目录或文件                                                                                                                                                                                                      |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 输入框、补全、附件与输入队列            | [packages/conversation/src/ui/chat/composer](../packages/conversation/src/ui/chat/composer/)                                                                                                                    |
| 对话、消息操作与工具卡片                | [packages/conversation/src/ui/chat/conversation](../packages/conversation/src/ui/chat/conversation/)                                                                                                            |
| Markdown、消息投影和聊天状态            | [content](../packages/conversation/src/ui/chat/content/)、[model](../packages/conversation/src/ui/chat/model/)                                                                                                  |
| 项目、会话索引与侧栏                    | [packages/conversation/src](../packages/conversation/src)                                                                                                                                                       |
| 原生会话历史、导出与分支树              | [packages/conversation/src](../packages/conversation/src)                                                                                                                                                       |
| 设置导航、独立技能/插件页、右侧工具标签 | [packages/app-ui/src](../packages/app-ui/src/)                                                                                                                                                                  |
| 默认主题、暗色色板与全局样式变量        | [themes.ts](../packages/config/src/shared/settings/themes.ts)、[tokens.css](../packages/ui/src/tokens.css)，视觉契约见 [DESIGN.md](../DESIGN.md)，同步范围见[指令、资源与主题](configuration.md#指令资源与主题) |
| 内置图片、应用图标与 Dock 图标          | [packages/ui/src/assets/files](../packages/ui/src/assets/files/)                                                                                                                                                |
| 公共类型与正式控制接口                  | [packages/contracts/src](../packages/contracts/src/)                                                                                                                                                            |
| 协议、认证、路由与内置装配              | [packages/host/src](../packages/host/src/)                                                                                                                                                                      |
| Electron 窗口、preload 和平台 IPC       | [apps/desktop/src](../apps/desktop/src/)                                                                                                                                                                        |
| 新的外部 App 插件                       | [DevKit](../plugins/core/src/cli/main.ts)，用法见 [插件开发](plugins.md)                                                                                                                                        |

业务包按实际需要创建 `src/server`、`src/agent`、`src/ui` 和 `src/shared`，不创建空层。新增功能先确认是内置能力还是可独立安装、移除的 App 插件。

内置界面图片、应用图标和 Dock 图标只放在 [packages/ui/src/assets/files](../packages/ui/src/assets/files/)。目录按用途分开：`brand`、`agents`、`system-plugins`、`system-skills`、`desktop/dock`、`desktop/icons`。界面从 [builtin.ts](../packages/ui/src/assets/builtin.ts) 按固定文件名读取，每张图都写成字面量 `new URL`，不要拼路径，否则打包不会带上文件；Forge 用 `desktop/icons/pi-dev-dark`（不带扩展名）作为应用图标，并把 `desktop/dock` 拷到打包产物的 `Resources/dock`。换图时覆盖同名文件，不改引用。Swarm 成员头像在 `agentAvatars` 里的顺序就是 `data-variant`，不要调换。插件自己的 `assets/` 留在插件包内，不放进这个目录。

文件目录和搜索结果使用 [FileIcon](../packages/ui/src/components/file-icon.tsx)，内置 [Catppuccin vscode-icons v1.26.0](https://github.com/catppuccin/vscode-icons/tree/b6915da9f6889b683a110aa747de96c2820a537d) 的 SVG 图标与官方名称映射。资源在 `packages/ui/src/assets/files/file-icons/`，运行时不请求外网；明暗模式分别使用 Latte 和 Mocha 配色。先匹配文件名，再匹配最长扩展名；目录按名称匹配并区分展开状态，未知类型使用默认图标。更新时修改 [sync-file-icons.mts](../scripts/sync-file-icons.mts) 中的固定提交，再运行 `pnpm exec tsx scripts/sync-file-icons.mts`。MIT 许可保存在同目录，并由发布脚本收录。

聊天消息和输入区共用 [global.css](../packages/app-ui/src/global.css) 的 `.chat-content-column`，按聊天面板宽度居中，最大宽度为 `48rem`。桌面端 `.chat-surface` 与 `.composer-dock` 统一字号阶梯：正文、用户气泡与输入区默认为 `13px`（`max(12px, calc(var(--text-ui) - 1px))`，随界面字号 `uiSize` 等比缩放），侧栏、工具栏与代码块顶栏为 `12px`，聊天内代码正文为 `max(11.5px, calc(var(--code-size) - 1px))`，并与移动端样式隔离。输入框聚焦态在 [tokens.css](../packages/ui/src/tokens.css) 与 [composer.css](../packages/conversation/src/ui/chat/composer/composer.css) 中定义柔和语义 token（`--composer-focus-border`、`--composer-background-focus`、`--composer-focus-shadow`、`--composer-shell-focus-shadow`），替代强 `--ring` 边框高亮，统一应用于主输入框、新会话一体化工作区外框、侧聊输入框、历史消息行内编辑框与 Swarm 输入框，同时保留拖拽高亮（`.composer-dragging`）与减少动态效果适配。

输入框与用户消息气泡共用无底色行内实体渲染（[editor-token-style.ts](../packages/conversation/src/ui/chat/composer/editor-token-style.ts)、[user-message-content.tsx](../packages/conversation/src/ui/chat/conversation/user-message-content.tsx)），双端一致展示 Skill、Plugin（通过 [pi.ts](../packages/contracts/src/pi.ts) 的 `pi-meme.plugin-mentions` custom entry 持久化，不污染模型 prompt）、MCP、`@文件`、`/swarm` 及文件选中多标签引用（[file-references.ts](../packages/contracts/src/file-references.ts)、[editor-file-ref-tokens.ts](../packages/conversation/src/ui/chat/composer/editor-file-ref-tokens.ts)），资源强调色 `--chat-token-resource` 随 `data-appearance` 切换。输入框附件区使用紧凑单行卡片与彩色类型徽章（[composer-attachments.tsx](../packages/conversation/src/ui/chat/composer/composer-attachments.tsx)、[attachment-display.ts](../packages/conversation/src/ui/chat/composer/attachment-display.ts)），图片显示紧凑缩略图并标注超限（>8 MiB）与上传进度；会话消息中的图片附件与内联图（[message-image.tsx](../packages/conversation/src/ui/chat/content/message-image.tsx)、[user-message-attachments.tsx](../packages/conversation/src/ui/chat/conversation/user-message-attachments.tsx)）仅渲染图像本身，不额外包裹文件名底栏，点击后进入放大预览。

代码高亮由 `@pi-meme/ui` 统一语言识别（[code-language.ts](../packages/ui/src/lib/code-language.ts)）、按需语言加载（[shiki-langs.ts](../packages/ui/src/lib/shiki-langs.ts)）与 10 套代码配色跨明暗混搭（[syntax-themes.ts](../packages/ui/src/lib/syntax-themes.ts)、[use-app-appearance.ts](../packages/ui/src/lib/use-app-appearance.ts)），并透传斜体与字重等字形样式；同明暗保持透明底色兼容壁纸，跨明暗自动注入可读表面底色。文件编辑器（[file-editor.tsx](../packages/workbench-tools/src/ui/file-directory/file-editor.tsx)）保留 CodeMirror 6 容器与交互，使用同源 Shiki v4 ES Module Web Worker（[shiki-worker-client.ts](../packages/ui/src/lib/shiki-worker-client.ts)、[shiki-worker.ts](../packages/ui/src/lib/shiki-worker.ts)）配合 [shiki-cm-extension.ts](../packages/workbench-tools/src/ui/file-directory/shiki-cm-extension.ts) 异步精染、升级版 Lezer 兜底与 [indent-guides-extension.ts](../packages/workbench-tools/src/ui/file-directory/indent-guides-extension.ts) 1px 缩进参考线，支持大文件／压缩文件熔断降级与增量重算。聊天代码块（[code-block.tsx](../packages/ui/src/components/code-block.tsx)，聊天侧 [code-block.tsx](../packages/conversation/src/ui/chat/content/code-block.tsx) 重导出）、冲突 Diff（[file-conflict-diff.tsx](../packages/workbench-tools/src/ui/file-directory/file-conflict-diff.tsx)）、Git Diff（[git-diff-viewer.tsx](../packages/workbench-tools/src/ui/git/git-diff-viewer.tsx)）与工具 Diff（[file-tool-diff.tsx](../packages/conversation/src/ui/chat/conversation/file-tool-diff.tsx)）共用按需懒加载的主线程 Shiki 单例 [use-highlighter.ts](../packages/ui/src/lib/use-highlighter.ts)，均跟随外观 `data-code-theme`；代码块默认展开，支持折叠、复制与全屏查看，长行与宽表格在各自容器内横向滚动。Worker 构建由 [apps/web/vite.config.ts](../apps/web/vite.config.ts) 统一配置 `worker: { format: 'es' }`（Desktop 渲染层通过 [vite.renderer.config.mts](../apps/desktop/vite.renderer.config.mts) 复用），[packages/host/src/frontend.ts](../packages/host/src/frontend.ts) 静态托管 CSP 放行 `worker-src 'self'` 及 `https:` 图片与音视频，[apps/desktop/index.html](../apps/desktop/index.html) 同步放行 `https:` 图片与音视频。

Markdown 渲染由 `@pi-meme/ui` 提供共享安全富文档管线：[markdown-html.ts](../packages/ui/src/lib/markdown-html.ts) 组合 `rehype-raw` 与白名单 `rehype-sanitize`，为标题和锚点统一添加 `user-content-` 前缀以防 DOM Clobbering，并保留 KaTeX、GFM 任务列表与脚注；后置插件 [markdown-table-layout.ts](../packages/ui/src/lib/markdown-table-layout.ts) 区分 HTML 布局表与数据表并判定紧凑／常规列宽。文件预览 [FileMarkdown](../packages/workbench-tools/src/ui/file-directory/file-markdown.tsx) 启用完整安全 HTML 与媒体渲染（见 [文件工作台](files.md)）；聊天 [MarkdownContent](../packages/conversation/src/ui/chat/content/markdown-content.tsx)（组件映射在 [markdown-components.tsx](../packages/conversation/src/ui/chat/content/markdown-components.tsx)）与历史 [HistoryMarkdown](../packages/conversation/src/ui/history/history-markdown.tsx) 保持关闭 raw HTML，共用后置 `rehypeMarkdownTableLayout` 与 `rehype-katex`。

产品语境与边界见 [PRODUCT.md](../PRODUCT.md)，视觉 Token 与设计系统契约见 [DESIGN.md](../DESIGN.md)。前端导航、Tab、面板和异步加载遵循 [UI 体验与动效](ui-experience.md)，复用切换参数、等待反馈和减少动态效果规则。独立 Web 在窄视口下的移动端精简壳层与维护约束见 [移动端 Web](mobile-web.md)。

## 代码约定与验证入口

文件名用 kebab-case，组件和类型用 PascalCase，函数与变量用 camelCase，Hook 以 `use` 开头。组件 Props 留在组件文件。共享聊天类型在 [model/types.ts](../packages/conversation/src/ui/chat/model/types.ts)，基础交互使用 [UI 原语](../packages/ui/src/components/ui/)，类名通过 [cn](../packages/ui/src/lib/utils.ts) 组合。文件图标使用 `FileIcon`，其他图标使用 `lucide-react`。

[Prettier](../prettier.config.js)、[ESLint](../eslint.config.mjs) 与 [tsconfig](../tsconfig.json) 保存格式、Lint 和类型配置。

- 日常修改：按[日常验证](testing.md#日常验证)执行适用的静态检查，再沿用户真实操作路径检查行为；不新增或维护测试文件，检查结果不替代真实行为证据。
- 分发与验收：按[版本发布](releasing.md)构建 Host 或 Desktop 包、验证产物与自动发布版本。

源码 Desktop 由 Forge 启动。换根或清理缓存时，[开发启动器](../apps/desktop/dev/launch-electron.mjs)保留正在提供界面的 Vite 服务，使用原参数重新打开 Electron。正常退出桌面也会结束这次开发启动。安装版不经过开发启动器。

Desktop 与 Server 直接构建内置模块和[静态 Worker](../packages/host/src/session-worker.ts)。Desktop 的 Pi SDK 与原生运行时复制见 [copy-pi-runtime.mjs](../scripts/copy-pi-runtime.mjs)，PTY 准备见 [prepare-node-pty.mjs](../scripts/prepare-node-pty.mjs)。构建目录 `dist/`、`.vite/`、`out/` 不提交。

## 护栏与反证

检查列的包名对应 `pnpm --filter @pi-meme/<包名> type-check`，ESLint 用 `pnpm exec eslint <文件>`。

| 规则                                               | 执行机制                                                                                                                                                  | 检查                            | 违例与诊断                                                                         |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------- |
| [包依赖方向](architecture.md#包职责与依赖方向)     | CLI 和 ESLint 共用[边界检查器](../scripts/check-package-boundaries.mjs)                                                                                   | `pnpm check-boundaries`、ESLint | UI 在类型中引入 `node:fs`、memory 导入 git 实现均报越界，提示改用浏览器 API 或契约 |
| [JSON 控制幂等键](host-api.md#幂等操作)            | [HostControlMutationMethod](../packages/contracts/src/app-host.ts) 约束 `hostControlMutations` 和客户端 [call](../packages/client/src/app-host-client.ts) | client、contracts               | `sessions.markUnread` 漏键 TS2345，漏登记 TS1360                                   |
| [技能来源互斥](skills-and-extensions.md#host-接口) | [ResourceImportInput](../packages/contracts/src/resources.ts) 与 [parseSkillImport](../packages/agent-capabilities/src/server/resources/skill-import.ts)  | client、`resources:import`      | 无来源、双来源、`from + replace` 均报 TS2345，RPC 拒绝，`files + replace` 可用     |
| Host 持有删除上下文                                | [Host](../packages/host/src/service.ts) 的 `prepareDelete` 返回[当次收尾函数](../packages/conversation/src/server/workspace/handlers.ts)                  | host、workspace                 | 返回旧对象报 TS2322，读取 Workspace 的 `afterDelete` 报 TS2339                     |
| 生产源码禁显式 `any`                               | [pi-meme/no-explicit-any](../eslint.config.mjs)                                                                                                           | ESLint                          | `any` 参数和 `as any` 均提示用契约、类型推导或收窄 `unknown`                       |
