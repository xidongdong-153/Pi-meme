# AGENTS.md

本文件适用于在此仓库工作的开发 Agent。

## 项目

pi-meme 是本地 Pi Coding Agent 的桌面客户端，外加可独立部署的 Host 和浏览器入口。Electron 只做平台壳；应用数据和执行调度在 Node Host。Desktop 与 Web 共用 React `app-ui`，走同一套 HTTP/WebSocket 协议。Pi 负责原生会话与扩展执行，外部插件由 `plugins/core`（`@pi-meme/plugins`）统一加载为 Headless 能力单元或声明式资源。

项目文档从 [docs/index.md](docs/index.md) 按主题进入。

macOS 打包用 Node.js 24.14.0：Node.js 26 下 Forge 可能退出码为 0 但没有生成 `.app`，要检查产物，不能只看退出码。

## 命令

在仓库根目录执行，pnpm 版本和脚本见 [package.json](package.json)。[源码启动](docs/getting-started.md#源码开发)与[打包发布](docs/releasing.md)按平台操作。

- `pnpm lint` 和 `pnpm format` 仅供 CI 或明确的全仓检查使用。
- `pnpm release` 会推送已提交的当前分支和版本 Tag，触发构建并自动公开 Release。

## Git 提交

- 所有提交遵循 [Conventional Commits 1.0.0 与项目提交规范](docs/development.md#git-提交规范)。
- 每次提交只包含同一目的的改动，不混入已有无关修改；提交前核对暂存差异，提交信息必须对应实际改动。
- 执行 `git commit`、`git push`、`git merge` 前，必须先展示改动摘要并获得用户明确确认；提交确认同时展示拟用提交信息。未确认时只保留工作区或暂存区改动。

## 验证与测试

代码任务收尾按顺序执行一轮 `pnpm type-check`、`pnpm exec eslint <变更文件>`、`pnpm exec prettier --check <变更文件>`，前一项通过后再执行下一项；失败修复后重跑受影响的检查。类型检查保留全仓，Lint 和 Format 只传本任务修改且仍存在的适用文件，包含新增和暂存文件，不包含已有无关改动或已删除路径。只修本次引入的问题。仅修改文档时检查格式、链接和来源路径，不运行类型检查或应用构建。

不新增任何测试文件，包括单元、集成、契约、快照、E2E 和守门脚本。既有测试不扩张、不维护、不修红灯，也不作为交付闸门或完成证据；未经点名不整批删除。没有测试不能成为缩小交付范围的理由。

实现验收看用户真实路径，由未参与编写的接手者主动构造反例并记录实际行为。结论必须写明 oracle 对应的真实路径、实际 Hacker 和可追溯的操作输出；作者自审、测试全绿、检查或构建成功均不能代替。缺少真实证据时标“未验”。会话持久化、存储迁移、凭据、认证和权限变更须针对相应边界核对，不扩大为全仓测试。无损重构或切割按可证明的等价性标准处理。

文档编写与功能验收分开：只核对来源、链接和格式，不安排或代写验收回执，交付标“未验（本轮仅编写文档）”。报告实际改动、已做检查和待确认项，不把文档同步写成功能已验。

当前业务测试用例及专用夹具已清空，框架、配置、依赖、选测入口和 CI 保留。空清单下显式选择合法范围只显示跳过，不启动运行器或构建；无参数 `pnpm test` 返回帮助并失败。历史入口、CI 现状及真实路径规则见[验证与测试基础设施](docs/testing.md)。验收步骤按需查阅 [pi-meme-real-paths](.agents/skills/pi-meme-real-paths/SKILL.md)。

未经用户明确要求相应验收，不自动运行全量测试、E2E、打包或产物验收；修改窗口、preload、IPC、打包接线或测试基础设施也不例外。单项验收只覆盖指定功能或平台，不扩大到完整流程。普通 Agent 任务不运行或等待完整验收，发布范围见[版本发布](docs/releasing.md)。

arm64 应用在 `apps/desktop/out/Pi meme-darwin-arm64/Pi meme.app`。`dist/`、`.vite/`、`out/`、`.vitest/` 不提交。

## 架构

进程与入口见[架构](docs/architecture.md#进程与调用)，包边界与类型检查见[护栏与反证](docs/development.md#护栏与反证)。

- `packages/contracts` 是 HostApi、事件、资源与平台契约。基础包和契约不得反向依赖业务实现。
- `packages/host` 与 `packages/app-ui` 是组合根。业务包之间不互导私有实现，走契约、显式 Props 或声明的服务。
- UI 不导入 Server、Agent、Node 或 Electron。Electron main 不实现聊天、配置、会话或插件生命周期。
- 跨包导入写 `@pi-meme/<包名>/<具体文件>`，不要新增批量导出的 `index.ts`。包内用相对路径。

内置模块由 `packages/host/src/builtin-modules.ts` 静态装配，模块清单与平台选择见[架构](docs/architecture.md#内置能力与系统工具)。内置初始化失败会中止 Host。工作区包含 13 个 `packages/*` 包（`contracts`、`ui`、`client`、`pi-runtime`、`host`、`app-ui`、`conversation`、`workbench-tools`、`config`、`agent-capabilities`、`automation`、`browser`、`visualize`）和 `plugins/`（`plugins/core` 作为 `@pi-meme/plugins`）。外部插件支持 `@pi-meme/plugins/sdk/plugin`（`definePlugin` / `defineTool`）、原生 Pi Headless 扩展与声明式资源（`package.json#piMeme.resources` 的 `themes`/`skills`/`assets`），不保留旧版 SDK 2/3、Chord、`trusted`/`restricted` 双路 JS 沙箱或外部浏览器 UI 插槽/面板/业务页。

同一个 Host 是其数据目录的唯一写入者。会话 Worker 按执行会话独立创建，持有固定资源快照；JSONL 由 Pi SDK 保存。正式 HostApi 用稳定 `ProjectRef` / `SessionRef` 操作显式目标，不读写界面选择。App 内部 `/api/rpc` 继续服务内置界面。`PlatformAdapter`（`packages/contracts`）承载本机文件选择、Finder/编辑器等平台操作；Electron preload 只连接平台 channel。远程路径不要交给本机文件选择器。

## 改代码时容易踩的约定

- 命名、组件 Props 和交互原语遵循[代码约定](docs/development.md#代码约定与验证入口)。产品语境与视觉设计系统见 [PRODUCT.md](PRODUCT.md) 与 [DESIGN.md](DESIGN.md)；顶栏、导航、Tab、面板、加载与 Popover 遵循 [UI 体验与动效](docs/ui-experience.md)。
- 新增或修改内置系统能力时，按 [Host 内置工具](docs/host-system-tools.md) 接入 Agent 读取与操作；复用 Host 业务服务，登记参数、作用范围和读写权限，客户端操作绑定发起客户端。
- Pi meme 自有 API（HostApi、HTTP 路由、请求与响应字段、能力名、运行握手及文档）默认不加 `v1`/`v2`、`apiVersion`、`protocolVersion` 等版本标记；演进时优先按具体能力判断。确需版本化时，先说明兼容对象、迁移路径和旧客户端行为。第三方协议、插件 SDK 与持久化格式按各自契约处理。
- 新功能先判断是内置能力还是可独立安装的 App 插件。业务包按需建 `src/server`、`src/agent`、`src/ui`、`src/shared`，不建空层。
- 外部插件的安装、启停、重载与卸载由 Host 通过 `@pi-meme/plugins` 管理。Headless 适配层对交互/接管型终端 API（`ctx.ui.custom`、`onTerminalInput`、`setEditorComponent`、`addAutocompleteProvider`）立即报错 fail-fast，对被动注册方法默认告警并忽略（`strictHeadless: true` 时在加载阶段报错）。消息引用使用 Pi 原生 entry ID，不能用时间戳或数组下标代替。
