---
description: 'Desktop/Web、Host、Pi Worker 的进程关系，13 个核心包边界、内置模块与 Headless 插件体系'
status: implemented
paths:
  - 'pnpm-workspace.yaml'
  - 'apps/desktop/src/**'
  - 'apps/server/src/**'
  - 'apps/web/src/**'
  - 'apps/web/vite.config.ts'
  - 'packages/contracts/src/**'
  - 'packages/ui/**'
  - 'packages/client/src/**'
  - 'packages/pi-runtime/src/**'
  - 'packages/host/src/**'
  - 'packages/app-ui/src/**'
  - 'packages/conversation/src/**'
  - 'packages/workbench-tools/src/**'
  - 'packages/config/src/**'
  - 'packages/agent-capabilities/src/**'
  - 'packages/automation/src/**'
  - 'packages/browser/src/**'
  - 'packages/visualize/src/**'
  - 'plugins/core/src/**'
---

# 架构

Electron 是平台壳，Node Host 负责应用数据和执行调度。Desktop 与 Web 共用 React `app-ui`，通过相同 HTTP/WebSocket 协议连接 Host；Pi SDK 负责原生会话与扩展执行，外部插件由 [plugins/core](../plugins/core/)（`@pi-meme/plugins`）统一适配为 Headless 能力单元或声明式资源；依赖版本见 [pi-runtime](../packages/pi-runtime/package.json) 和 [plugins/core](../plugins/core/package.json)。

## 进程与调用

```mermaid
%%{init: {"theme": "dark"}}%%
flowchart TD
  Desktop["Desktop：Electron 窗口与本机操作"] --> App["app-ui：共享 React 界面"]
  Web["Web：浏览器入口"] --> App
  App --> Client["client：HTTP、WebSocket 与快照"]
  Client --> Entry["同源界面入口：Vite、Desktop 代理或 Host 静态页面"]
  Entry --> Host["唯一 Node Host：默认 3185"]
  Host --> Builtins["内置服务：静态装配"]
  Host --> Plugins["@pi-meme/plugins：Headless 扩展与资源"]
  Host --> Runtime["pi-runtime：Worker 协议与会话池"]
  Runtime --> Worker["会话 Worker：静态 Agent 工厂"]
  Worker --> Pi["Pi SDK：会话、工具与 JSONL"]
  Plugins --> Worker
```

入口证据：[Desktop main](../apps/desktop/src/main/main.ts)、[Server main](../apps/server/src/main.ts)、[Web main](../apps/web/src/main.tsx)、[Host 启动](../packages/host/src/server.ts)、[Worker 工厂](../packages/host/src/session-worker.ts)。

Host 使用 Hono、`@hono/node-server` 和 `ws`，由 [transport-app.ts](../packages/host/src/transport-app.ts) 注册路由，[transport-auth.ts](../packages/host/src/transport-auth.ts) 处理认证与来源检查，不替换全局 `Request`、`Response`。

### 本机 Host 复用与界面入口

[运行契约](../packages/contracts/src/host-runtime.ts) 统一默认端口 `3185` 与本机状态结构。[local-host.ts](../packages/host/src/local-host.ts) 先探测 `/api/status`，校验产品、状态字段、真实数据目录和持久 Host 身份；没有监听者才创建。并发创建依靠 `host.lock` 决定唯一写入者，其余入口等待并复用。状态只允许本机来源读取，不包含令牌或 Cookie。

Desktop 退出前等待本机启动完成。对于 `owned` 的 Host，主进程在关闭窗口前读取正在运行的会话数。Host 将模型执行、待答交互、活动目标与子任务按根会话去重，空闲时直接退出，有活动会话时等待用户确认。窗口同意关闭后，Desktop 释放界面代理并等待 Host 停机。`attached` 的独立 Server 由其启动方管理。macOS 安装版会识别旧版专用 Host 登录项，核对用户域、启动脚本和归属，按相同流程处理它管理的会话，并在窗口同意关闭后停用该项，防止自动重启。[退出确认](../apps/desktop/src/main/quit-confirmation.ts) · [本机进程管理](../packages/host/src/local-host.ts) · [Host 登录项](../apps/desktop/src/main/host-login-item.ts)

Server 入口发现兼容 Host 后输出地址并退出，不转移所有权。管理方退出后其他客户端只重连，不自动创建替代 Host。

开发态 Desktop 直接加载端口 `3181` 的 Vite，代理到端口 `3180` 的 Host；正式版加载随包界面，由 [frontend-server.ts](../packages/host/src/frontend-server.ts) 在端口 `2159` 提供同源 HTTP/WebSocket 代理，连接端口 `3185` 的 Host。该入口不持有数据锁、不装配业务服务、不创建会话 Worker，因此不是第二个 Host。已有 Server 没有 Web 静态资源时，也不影响 Desktop 加载自己的界面。Host 自身仍可为普通浏览器提供 Web 页面；静态资源逻辑共用 [frontend.ts](../packages/host/src/frontend.ts)，提供 `.mjs`/`.wasm` 等 MIME 映射并下发同源 CSP（`script-src 'self' 'wasm-unsafe-eval'` 附加 `importmap` SHA-256 哈希、`worker-src 'self'`、`media-src 'self' blob: https:`），配合 [vite.config.ts](../apps/web/vite.config.ts) 的 `worker: { format: 'es' }` 支撑同源 Shiki v4 ES Module Web Worker 与 WASM 静态托管运行。

主进程保留真实后端地址，Renderer 的 `HostConnection.url` 指向自己的同源界面入口。平台 IPC 只信任该 origin；远程登记与已保存连接管理通过已认证 HTTP 完成，停机和维护准备只走拥有方的私有进程通道。存储维护按所有权再次校验，见 [存储维护](storage.md#desktop-自定义目录)。

## 包职责与依赖方向

工作区收敛为 3 个应用、13 个 `packages/*` 核心包以及 `plugins/`：

| 目录                                                           | 职责                                                                                             |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| [apps/desktop](../apps/desktop/)                               | 窗口、本地 Host 子进程、平台 IPC、Desktop 入口与打包                                             |
| [apps/server](../apps/server/)                                 | 独立 Host 启动、环境变量、退出清理                                                               |
| [apps/web](../apps/web/)                                       | Web 登录、Vite 构建（含 ES Module Worker）与共享 React import map                                |
| [packages/contracts](../packages/contracts/)                   | HostApi、内部 Pi 类型、事件、资源、插件摘要与平台契约                                            |
| [packages/ui](../packages/ui/)                                 | 基础交互原语、ErrorBoundary、`cn`、tokens、Shiki v4 Worker 与 `src/assets` 静态资源              |
| [packages/client](../packages/client/)                         | HostApi 客户端、内部功能 Bridge、PluginClient、认证、事件与快照                                  |
| [packages/pi-runtime](../packages/pi-runtime/)                 | Pi SDK 装配、Worker 协议与通信、会话池、JSONL、历史与三平台沙箱底层                              |
| [packages/host](../packages/host/)                             | 数据目录写入锁、会话身份、操作分派、内置模块与外部插件装配                                       |
| [packages/app-ui](../packages/app-ui/)                         | 页面与布局组合、连接管理、设置页、插件管理页与右侧工具标签                                       |
| [packages/conversation](../packages/conversation/)             | 合并 `chat`、`workspace`、`history`、`interaction`（按 `server`/`agent`/`ui` 分层）              |
| [packages/workbench-tools](../packages/workbench-tools/)       | 合并 `file-directory`、`git`、`terminal` 及 `agent/system-tools.ts`                              |
| [packages/config](../packages/config/)                         | 合并 `settings`、`models`、`usage`、`context-window`                                             |
| [packages/agent-capabilities](../packages/agent-capabilities/) | 合并 `mcp`、`resources`、`image-generation`、`permissions`、`codemode`                           |
| [packages/automation](../packages/automation/)                 | 合并 `subagents`、`goals`、`schedules`、`activities`、`memory`                                   |
| [packages/browser](../packages/browser/)                       | 内置网页工具的 Host 存储、客户端协作与 `agent/browser-run.ts`                                    |
| [packages/visualize](../packages/visualize/)                   | 可视化版本、分支引用与预览运行时                                                                 |
| [plugins/core](../plugins/core/)                               | `@pi-meme/plugins`：SDK (`definePlugin`/`defineTool`)、Pi 适配器、TUI 过滤、清单/打包/加载与 CLI |

Host 与 app-ui 是组合根。基础包（`pi-runtime`、`client`、`ui`、`plugins/core`）和 `contracts` 不得反向依赖业务实现；业务包之间、插件之间不互导私有实现，通过契约、显式 Props 或声明的服务协作。UI 不导入 Server、Agent、Node、Electron 或 `@pi-meme/plugins/{pi,runtime,cli}/*`；Electron main 不实现聊天、配置、会话或插件生命周期。

[check-package-boundaries.mjs](../scripts/check-package-boundaries.mjs) 与 ESLint 共用包边界规则。检查覆盖静态导入、再导出、内联导入类型以及带字面量的 `import()` 和 `require()`，核对依赖声明与 UI 边界。动态拼接的模块路径需人工核对，见[护栏与反证](development.md#护栏与反证)。

## 状态转移与唯一写入点

每个窗口有自己的选中项、草稿和网络连接。打开同一份原生会话历史时，Host 按文件的规范路径复用运行时。两个窗口可以读取不同的消息页，但看到的是同一次执行、同一组待答请求和同一份会话权限。

根会话的 `PiState.executionPhase` 随 Host 事件和快照发送。`submitting` 从 Host 接纳提交开始，涵盖 Worker 启动和消息投递。新执行、压缩或重试开始后进入 `running`。结算、取消或启动失败后回到 `idle`。例如模型凭据预检失败时，Worker 会释放提交占用，Host 结算当前发送。[会话池](../packages/pi-runtime/src/session-pool.ts) · [执行阶段契约](../packages/contracts/src/pi.ts)

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> submitting: Host 接纳消息
  submitting --> running: Worker 开始执行
  submitting --> idle: 取消、失败或命令已完成
  idle --> running: Worker 开始后台执行
  running --> idle: 当前执行结算或断开
```

| 状态             | 唯一写入点                                                                                                                                            | 对外投影                                                                                                                                                                                                                                                                                                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 根执行与会话摘要 | `PiSessionPool.setExecutionPhase` 接纳当前执行的变化。每次运行持有自己的序号                                                                          | `projectSessionActivity` 组合根执行、Swarm 成员、暂停和待答请求，供侧栏、`sessions.list` 和 `sessions.get` 使用。待答提醒的已读状态另由 Host 查看服务保存。[会话摘要](../packages/contracts/src/sessions.ts)                                                                                                                                               |
| 任务进度         | Worker 的 `update_plan` 把一次成功的完整清单提交为原生工具结果。`taskId` 标识任务，`userEntryId` 标识本次更新所属轮次                                 | `projectTaskProgress` 用分支结果、运行区间和停止状态计算完成数与阶段。任务卡与 `taskProgress.list` 调用同一函数。[任务投影](../packages/contracts/src/task-progress.ts)                                                                                                                                                                                    |
| 会话权限         | `PiSessionPool.commitExecutionPolicy` 提交权限与任务模式。首次恢复从存储读取并归一化历史预设，修改前校验执行状态、沙箱和客户端提供的 `accessRevision` | 权限和任务模式在同一回执、事件和快照中使用同一修订。`/plan` 与权限预设解耦，在策略层保护写入。沙箱不可用时 `review` 降级逐条确认，`auto` 降级为 `review`（`downgradedFrom: 'auto'`）。新会话默认值由 `SettingsStore` 按变更字段保存。[权限契约](../packages/contracts/src/permissions.ts) · [会话权限存储](../packages/pi-runtime/src/permission-store.ts) |
| 远端连接         | SSH 由 `SshConnections.transition` 推进，HTTPS 由 `RemoteServices.httpsStatus` 接纳当前登记和当前结果。Host 发布 `status` 和 SSH `phase`              | `HostServiceRegistry` 单独记录本窗口的 `clientStatus`。一个窗口离线时，其他窗口仍能读取 Host 对远端的观察。[SSH 连接](../packages/host/src/ssh-connections.ts) · [远端服务](../packages/host/src/remote-services.ts) · [客户端连接](../packages/client/src/service-registry.ts)                                                                            |

前端从 Host 的权限回执和事件更新所选会话。方案面板和聊天卡片读取同一份聊天状态投影，撤销历史后按保留分支同步可见方案。[方案投影](../packages/conversation/src/ui/chat/model/plan-view.ts)

接口同步从契约开始。HTTP 接收方先验证 RPC 信封，客户端在使用回执前检查 Host 和请求标识。Host 与 Worker 共用启动参数、命令和回执定义，接收端检查权限、任务模式与暂停修订。缺少新阶段字段的旧 Host 使用既有执行标志投影，历史会话沿用原生条目。[RPC 契约](../packages/contracts/src/host.ts) · [Worker 协议](../packages/pi-runtime/src/worker/worker-protocol.ts)

服务目录和设置的读取支持取消。新一轮刷新会中止旧读取，旧结果失去更新当前视图的资格。写操作在接纳前可取消，已接纳的写入由 Host 结算，断开客户端后仍可用原请求标识查询或重试。后台任务运行期间，停止和继续通过各自的业务操作完成。[内部 RPC 幂等边界](host-api.md#内置界面的-rpc-回执) · [对话任务进度](sessions.md#对话任务进度)

## 内置能力与系统工具

[builtin-modules.ts](../packages/host/src/builtin-modules.ts) 静态装配内置服务模块；[平台选择](../packages/host/src/sandbox-platform.ts) 在 Windows、Linux 与 macOS 沙箱实现（位于 [packages/pi-runtime/src/sandbox/](../packages/pi-runtime/src/sandbox/)）中选一个。内置 UI 由 app-ui 直接组合，不读取外部插件启用记录。

| 业务包               | 内置模块入口                                                                                                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `conversation`       | `chat`、`workspace`、`history`、`interaction`：[packages/conversation/src/server/](../packages/conversation/src/server/)                                                              |
| `workbench-tools`    | `git`：[packages/workbench-tools/src/server/git/](../packages/workbench-tools/src/server/git/)；系统工具扩展 [system-tools.ts](../packages/workbench-tools/src/agent/system-tools.ts) |
| `config`             | `settings`、`models`、`usage`、`context-window`：[packages/config/src/server/](../packages/config/src/server/)                                                                        |
| `agent-capabilities` | `mcp`、`resources`、`image-generation`、`permissions`、`codemode`：[packages/agent-capabilities/src/server/](../packages/agent-capabilities/src/server/)                              |
| `automation`         | `subagents`、`goals`、`schedules`、`activities`、`memory`：[packages/automation/src/server/](../packages/automation/src/server/)                                                      |
| `browser`            | `browser`：[packages/browser/src/server/](../packages/browser/src/server/)；脚本工具 [browser-run.ts](../packages/browser/src/agent/browser-run.ts)                                   |
| `visualize`          | `visualize`：[packages/visualize/src/server/](../packages/visualize/src/server/)                                                                                                      |
| `pi-runtime` 沙箱    | `sandbox-macos` / `sandbox-linux` / `sandbox-windows`：[packages/pi-runtime/src/sandbox/](../packages/pi-runtime/src/sandbox/)                                                        |

Git 工作区 review 读取本地仓库；轮次差异使用会话及所属 Swarm 成员保存的 `edit/write` 前后快照，不覆盖任意命令造成的文件修改。轮次撤销通过正式 HostApi 写回文件。接口和权限见 [HostApi](host-api.md#git-查看与轮次撤销)，记录归属与撤销边界见[本轮文件变更](sessions.md#本轮文件变更)。

“系统插件”是插件管理页中的内置工具展示分类，元数据在 [builtin-tools.ts](../packages/app-ui/src/settings/builtin-tools.ts)，列出可视化、Git、文件、终端，始终启用。文件工作台与终端 UI 分别在 [file-directory](../packages/workbench-tools/src/ui/file-directory/)（详见[文件工作台](files.md)）和 [terminal](../packages/workbench-tools/src/ui/terminal/)；代码高亮通过 `packages/ui` 中的同源 Shiki v4 ES Module Web Worker（[shiki-worker-client.ts](../packages/ui/src/lib/shiki-worker-client.ts)、[shiki-worker.ts](../packages/ui/src/lib/shiki-worker.ts)）异步执行。底层文件操作与目录监听由 Host 的 [workspace-files.ts](../packages/host/src/workspace-files.ts) 和 [workspace-file-watcher.ts](../packages/host/src/workspace-file-watcher.ts) 提供，经 HostApi 与 `files` 实时控制事件推送给订阅客户端。

Agent 项目服务由 [activities](../packages/automation/src/server/activities/service.ts) 管理，Host 持有进程，不依赖会话 Worker 或右侧面板的生命周期。启动走内置 `manage_service` 工具；列表、日志和用户停止走正式 HostApi。受限服务复用 [AccessSandbox](../packages/pi-runtime/src/sdk/access-sandbox.ts)，不借用无 Agent 沙箱的用户终端。

外部插件由用户通过本地目录或 `.pim` 归档安装，由 [plugins/core](../plugins/core/) 校验并加载为统一的 `CapabilityUnit` 或声明式资源（themes/skills/assets）。内置初始化失败中止 Host；外部插件加载错误保留在诊断信息中，不阻断 Host 启动。

## 界面组合

[设置导航](../packages/app-ui/src/settings/settings-page.tsx) 由 app-ui 组合，按个人、Agent、系统分组提供设置（其中 `系统 → 浏览器` 在 Desktop 提供完整管理界面，Web 弹框仅显示不可用说明、移动端隐藏）；具体配置含义见[配置与安全](configuration.md)。插件、技能与规则及 MCP 服务收口到左侧栏“插件”统一页面中管理；插件页 [plugin-page.tsx](../packages/app-ui/src/settings/plugin-page.tsx) 通过 `PluginClient`（[plugin-client.ts](../packages/client/src/plugin-client.ts)）展示已安装插件、工具、命令、资源与诊断，支持从本地目录或 `.pim` 安装、启停、重载和卸载。

首页左侧栏常驻显示 `+ 新聊天`、`定时任务`、`插件`、已置顶与分组项目/会话列表及底部 `设置`。工具面板位置固定为 `right`，分栏模式在当前聊天右侧打开可关闭标签页；完整视图将当前会话与工具合并为顶栏标签，工具独占内容区，聊天保持挂载；标签和宽度按 Host、会话保存。活动工具仅在当前会话存在受管服务时出现在工具目录；停止最后一个服务后，已经打开的标签保留结果，关闭、切换或刷新后不恢复空标签。关闭标签不会停止服务。外部插件不再注册浏览器 UI 插槽、面板、业务页、导航、消息动作或输入框 `beforeSend` 钩子。

源码见 [workspace-panels.tsx](../packages/app-ui/src/layout/workspace-panels.tsx)、[use-app-navigation.ts](../packages/app-ui/src/layout/use-app-navigation.ts)。

## 协议与平台适配

正式接口 [HostApi](host-api.md) 使用稳定 `ProjectRef` / `SessionRef` 操作显式目标；App 内部 `/api/rpc` 和客户端选择继续服务内置界面。正式操作不读取或改变界面选择。

[PlatformAdapter](../packages/contracts/src/host.ts) 提供本机文件选择、连接配置、文件管理器/编辑器启动、内置浏览器控制（`browser` 字段，契约见 [browser.ts](../packages/contracts/src/browser.ts)）和主题导入导出等平台操作；Electron preload 只连接平台 channel。内置浏览器的主进程实现在 [apps/desktop/src/main/browser/](../apps/desktop/src/main/browser/)，外部网页选取与可信批注浮层分别使用独立 preload（[browser-guest.ts](../apps/desktop/src/preload/browser-guest.ts)、[browser-overlay.ts](../apps/desktop/src/preload/browser-overlay.ts)），Host 的 `/api/rpc` 对 `browser:*` 方法仅允许本机来源（[transport-app.ts](../packages/host/src/transport-app.ts)）。Remote 目录查询、会话和插件安装经 Host，不把远程路径交给本机文件选择器。

“在…打开”只在 macOS Desktop 的本机项目菜单中显示；Web（包括 localhost Host）和远程项目隐藏入口，不查询本机应用。判断使用服务的本机属性与客户端 `nativePlatformAvailable`，不能只看 `service.local`。顶栏与侧栏共用此限制，侧栏的“复制项目路径”不受影响。

[应用发现与打开](../apps/desktop/src/main/project-apps.ts) 在 Desktop 主进程通过 AppKit `NSWorkspace` 按 bundle ID 查询 VS Code、Cursor、Zed、Windsurf、Sublime Text，以及 IntelliJ IDEA、WebStorm、PyCharm、GoLand、PhpStorm、RubyMine、CLion、Rider、RustRover。只返回已安装且实际存在的候选应用，同产品的不同 edition 合并；不扫描磁盘、不依赖编辑器 CLI，也不保证识别未注册的便携应用。每次展开菜单刷新，进行中的查询合并，不永久缓存。

系统文件管理器沿用 `finder` ID，通过 Electron `shell.openPath` 使用默认目录处理程序。编辑器打开前重新解析安装位置，由主进程以参数数组调用 `/usr/bin/open -a`，不接受界面传入的启动命令或应用路径；未安装或启动失败明确报错，不自动改用其他编辑器。[平台 IPC](../apps/desktop/src/main/ipc/register.ts) 保留来源、本机连接及项目目录校验。[应用 ID 契约](../packages/contracts/src/desktop.ts) 同时供默认应用偏好校验使用，已有偏好无需迁移。

同一个 Host 是其 v3 数据目录的唯一写入者。[存储路径契约](../packages/contracts/src/storage-paths.ts)区分根目录的 SDK 配置、应用偏好与 `runtime/` 下的凭据、状态和缓存；Desktop、Web、SSH 和 Worker 不另选一套目录。原生 Pi 的配置和凭据不导入；其技能仅作为 Host 发现的只读来源。目录选择、旧布局边界和换根见[数据目录与存储](storage.md)。

技能发现由 Host 的 [SkillCatalog](../packages/agent-capabilities/src/server/resources/skill-catalog.ts) 负责。设置页浏览和休眠会话补全使用只读清单；执行时才创建启用技能的只读快照。[SDK 会话服务](../packages/pi-runtime/src/sdk/session-services.ts)将 Host 资源注入 Pi，不再让 Worker 独立扫描另一份技能。会话 Worker 按执行会话独立创建，持有固定资源快照；JSONL 仍由 Pi SDK 保存。

具体规则分别见 [会话与协作](sessions.md)、[配置与安全](configuration.md)、[插件开发](plugins.md)、[资源快照](skills-and-extensions.md#聊天中的技能)。Pi 和 Host 二进制随应用发布，不通过插件热更新升级。
