# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **主要用户**：长时间使用聊天、项目与工具面板完成软件开发任务的开发者。
- **核心场景**：在同一工作台内持续推进规划、多轮编码、代码审查、网页验证、可视化讲解与定时巡检，同时管理本机或远程项目与会话状态。
- **细分画像与边界**：`[待确认]`（仓库尚未定义职业层级、团队规模、单人 vs 团队协作偏好或明确的非目标用户范围）。

## Product Purpose

**Pi meme** 是基于 Pi SDK 构建的本地优先 AI 编码工作台，内置运行环境，开箱即用。它解决开发者在长会话 AI 编码中频繁割裂于终端、编辑器、浏览器、后台任务和对话上下文的问题，让规划、执行、验证、协作与历史回溯在同一个工作台闭环完成。

- **商业/开源目标与量化成功指标**：`[待确认]`（仓库仅声明自有代码采用 MIT 许可，未记录增长、留存或商业目标）。

## Positioning

- **同一唯一 Host，多端同构协议**：Electron Desktop、独立 Web（含 `< 768px` 移动端精简模式）、HTTPS / SSH 远程 Host 与本机常驻 MCP 共享同一个 Node Host 与同一套 HTTP/WebSocket 协议；Desktop 仅作平台壳，不另存一份聊天、配置或插件状态。
- **OS 沙箱与本地优先控制权**：模型凭据、会话 JSONL、配置与执行数据留在所属 Host；默认采用 `review`（请求审查）权限，受限模式启用操作系统原生沙箱，沙箱不可用时 `review` 降级为逐条确认、`auto` 禁用并可降级为 `review`，不把远端路径交给本机选择器。
- **对话与工作台原生一体化**：内置多 Tab 双编辑器组文件工作台、Desktop 原生浏览器与元素/区域截图批注、沙箱化可导出离线 HTML 的可视化、上下文窗口透视以及 Swarm 多 Agent 蜂群协作，避免依赖外部 UI 插件插槽或云端托管。

## Operating Context

- **交付与运行形态**（均基于同一 Web 前端 `packages/app-ui`）：
  - **Electron Desktop**：面向 macOS 15 arm64（Apple Silicon，默认 ad-hoc 签名、未公证）与 Windows 11 x64（需 Git for Windows；未签名 ZIP）。不提供 Intel Mac、Windows arm64 或 Linux 原生 Desktop 包。
  - **独立 Host + Web**：面向 macOS arm64、Ubuntu 24.04 x64 / WSL2（需 Git、bash、`bubblewrap`）；**Docker** 镜像支持 `linux/amd64` 与 `linux/arm64`。
  - **移动端 Web**：仅在独立 Web（非 Electron）且视口宽度 `< 768px` 时进入移动端精简对话模式（支持主屏 PWA `standalone`、边缘抽屉、工作产出 Sheet 与全页化设置）；Desktop 缩窄窗口不触发移动端模式。
  - **Remote Host**：支持 HTTPS 直连与由入口 Node Host 发起的 SSH 隧道（严格主机指纹校验、自动探测兼容已有 Host `~/.pi/meme` 或按发行版安装）；项目与数据保留在远端。
  - **本机 MCP App（`apps/mcp`）**：常驻 Streamable HTTP（默认 `127.0.0.1:4311/mcp`，也支持 stdio）供外部 MCP 客户端按授权范围操作项目、会话与任务；默认只读，写与项目登记需显式开启。
- **工作流与状态连续性**：长会话高频切换，要求草稿、滚动位置、已打开工具面板、右栏标签、布局偏好与跨端已读/待答状态持续稳定；支持分栏与完整视图两种工作模式，以及多个会话视图缓存与并发执行。
- **数据与离线边界**：同一个 Host 是其 v3 数据目录的唯一写入者（默认 `~/.pi/meme`，开发态 `~/.pi/meme-dev`，由锁文件协调唯一写入）；内置运行时与静态资源（无外网 CDN 依赖），模型调用、远程连接、网页浏览与链接预览按需联网。

## Capabilities and Constraints

- **已确认核心能力**：
  - **会话、规划与长程协作**：`/plan`（只读调研、唯一计划卡、实施/调整/跳过）、`/goal`（持久目标）、`/swarm`（多成员蜂群协作、工作组、消息板、时间线/关系图与 GIF 回放）、Ultra 思考策略、GPT Fast 速度切换、插话/排队/分叉、本轮文件变更撤销、侧边临时聊天、对话任务进度。
  - **内置工作台工具**：多 Tab 与左右双编辑器组文件工作台（编辑、文内搜索、快速打开、安全 Markdown 预览、工作区监听与冲突 Diff、划词与多标签引用）、Git 审查、终端、Host 托管的项目服务（活动）。
  - **Desktop 内置浏览器**：右侧网页标签、全局多配置（Profile）、地址栏联想、查找/缩放、元素与区域截图批注、本机加密密码库（对 Agent 物理隔离 + 文档污点锁）、Agent 双轨编排与人工接管续接。Web 端可查看已发送批注，不提供原生网页视图。
  - **可视化与透视**：对话/Plan 内嵌交互式图表、讲解、模拟与 UI 预览（支持离线 HTML 与 PNG 导出，预览 iframe 禁网隔离）；会话上下文窗口透视（分类地图、正文与请求历史）。
  - **自动化与记忆**：按 Host 时区执行的定时任务、默认关闭的项目/通用记忆与自动学习（仅针对合格的完全权限正式根会话）。
  - **外观与个性化**：明暗模式、内置与用户/插件 JSON 主题、分模式代码配色混搭、本机字体枚举与字形选择、字号与对比度调节、减少动态效果、可选输入框装饰效果、透明侧栏与工作区布局切换。
- **明确技术与安全约束**：
  - **三档权限体系**：`review`（请求审查，默认）、`auto`（自动，需可用 OS 沙箱）、`turbo`（完全权限，关闭 OS 沙箱但保留硬拒与显式 `Deny > Ask > Allow` 规则、浏览器上传单次确认及 `/plan` 审批暂停）；`/plan` 与权限预设解耦，在策略层对 `write`/`edit`/`manage_service` 启停施加单次确认保护；OS 沙箱不可用时 `review` 降级为逐条确认、`auto` 在 UI 中禁用且继承的 `auto` 降级为 `review`（`downgradedFrom: 'auto'`）。P1 沙箱隔离文件系统与凭据，出站网络由策略层与 `networkRules`（`read_url`/`execute_url`/`download_url`）控制；外部 JS/TS 代码插件仍仅在 `turbo` 下加载，MCP 与 `browser_run`/`system_write` 在三档均开放（`review`/`auto` 走交互确认，`turbo` 默认放行）。
  - **凭据与隐私隔离**：模型、MCP、生图与远程令牌加密存于 Host `runtime/auth/auth.json`；Desktop 内置浏览器密码库加密存于 Electron `userData`，不经 Host API 或 Agent 工具暴露；不自动迁移旧布局，不改写原生 Pi `~/.pi/agent`。
  - **插件与资源边界**：外部插件统一由 `@pi-meme/plugins`（`plugins/core`）加载为 Headless 能力单元（`definePlugin` / `defineTool` 或原生 Pi 扩展）与声明式资源（`package.json#piMeme.resources` 的 `themes`、`skills`、`assets`）。主题为纯 JSON 加包内素材，不执行 JS 或任意 CSS；不保留旧版 SDK 2/3、Chord、双路 JS 沙箱或外部浏览器 UI 插槽/面板/业务页；Headless 适配层对交互/接管型终端 API 立即报错。
  - **无云端同步**：记忆、布局、浏览器数据、快捷键与会话均归属本地或对应 Host/浏览器来源，不提供跨设备账号云同步。
- **待确认事项**：
  - `[待确认]` 对外文案中历史遗留的插件表述一致性（`README.md` 仍提及旧版 App SDK 3 / Chord，需以现行文档与代码架构为准另行核对）。
  - `[待确认]` 长期多设备同步或云端协作规划。
  - `[待确认]` 界面多语言（i18n / 英文界面）与 RTL 支持计划。

## Brand Commitments

- **品牌名称**：`Pi meme`（代码与仓库标识 `pi-meme`）。
- **核心调性**：轻松、克制，品牌图标可以带一点俏皮；高频操作优先响应快、文字清晰、位置稳定。
- **品牌资产**：深/浅色品牌图标位于 `packages/ui/src/assets/files/brand/`；自有代码采用 MIT 许可。
- **完整声音规范**：`[待确认]`（仓库尚未定义细化的品牌文案手册、语气禁用词或对外营销口径）。

## Evidence on Hand

- **核心文档与规范**：`README.md`、`AGENTS.md`、`docs/index.md`、`docs/architecture.md`、`docs/getting-started.md`、`docs/configuration.md`、`docs/ui-experience.md`、`docs/mobile-web.md`、`docs/sessions.md`、`docs/files.md`、`docs/browser.md`、`docs/visualize.md`、`docs/context-window.md`、`docs/memory.md`、`docs/schedules.md`、`docs/remote.md`、`docs/storage.md`、`docs/plugins.md`、`apps/mcp/README.md`。
- **界面截图与品牌资产**：`docs/assets/hero-dark.png`、`docs/assets/hero-light.png`、`docs/assets/feature-browser.png`、`docs/assets/feature-context-window.png`、`docs/assets/feature-schedules.png`、`docs/assets/feature-visualize.png`、`packages/ui/src/assets/files/`（含 `brand/pi-dev-dark-128x128.png`、`brand/pi-dev-light-128x128.png`）。
- **主题与外观源码事实源**：`packages/ui/src/tokens.css`、`packages/config/src/shared/settings/themes.ts`、`packages/ui/src/lib/syntax-themes.ts`。
- **明确缺失、不得编造的内容**：仓库中无客户证言、商业定价表、竞品基准跑分、用户留存/活跃数据、第三方品牌背书或独立营销案例。

## Product Principles

1. **本地优先与显式归属**：数据、凭据与执行属于明确的 Host 与稳定引用（`ProjectRef` / `SessionRef`）；切换窗口、项目或远端服务不隐式改变目标与归属。
2. **安全默认，显式边界**：默认请求审查（`review`），高风险与越界操作显式询问确认；沙箱不可用时明确标识降级状态（`review` 逐条确认、`auto` 禁用或降级），配置失败直接说明原因，不吞错误、不伪造空状态或成功结果。
3. **响应即时，状态稳定**：高频操作立即给予确定反馈，不锁住菜单，不因切换、加载或修饰而丢失草稿、阅读位置与已保留的工作区实例。
4. **结构自解释，克制不喧哗**：界面与操作靠清晰命名、层级和反馈表达，把视觉注意力留给代码、对话与任务内容，不堆叠冗余装饰与无意义说明。
5. **同构降维，互不污染**：Desktop、独立 Web 与移动端 Web 共享同一业务契约与核心流程，按运行环境显式收口差异，桌面行为不被窄视口误触发。

## Accessibility & Inclusion

- **已确认支持**：
  - 语义与辅助技术：图标按钮提供明确 `aria-label`；iframe 提供 `title`；异步等待提供 `aria-busy` 与 `role="status"`；隐藏或退场区域设置 `inert` 与 `aria-hidden`；拖拽重排支持键盘操作与 `aria-live="polite"` 播报。
  - 动效偏好：尊重系统 `prefers-reduced-motion: reduce` 与应用内「减少动态效果」开关（注：可选输入框装饰效果「下雪限定」默认关闭，当前需通过其独立开关手动关闭，尚未自动联动减少动态效果）。
  - 键盘与输入法：提供可改绑快捷键手册及编辑/查找/文件工作台作用域快捷键；中文输入法（IME）组合期间不误触发发送、补全或快捷键。
  - 触控与移动端包容：移动端 Web 保持足够触控热区、避免输入聚焦自动缩放、为无 Hover 场景提供常驻或显式操作入口，并禁止在抽屉/弹层中自动聚焦搜索框遮挡列表。
  - 视觉个性化：提供对比度调节与多套浅/深色主题及代码配色混搭；默认浅色代码配色声明经过 WCAG AA 校准。
- **正式无障碍标准等级**：`[待确认]`（除默认浅色代码配色声明 WCAG AA 外，仓库尚未对全应用声明统一的 WCAG AA/AAA 认证目标）。
- **语言与区域**：当前文档、界面与协作规范以简体中文为主；多语言/英文界面与 RTL 支持范围 `[待确认]`。
