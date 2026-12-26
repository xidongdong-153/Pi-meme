<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="packages/ui/src/assets/files/brand/pi-dev-dark-128x128.png" />
  <img src="packages/ui/src/assets/files/brand/pi-dev-light-128x128.png" width="96" height="96" alt="Pi meme" />
</picture>

# Pi meme

**本地优先的 AI 编码工作台，在同一个窗口里完成规划、编码、预览、协作与回溯。**

[下载安装](https://github.com/xidongdong-153/Pi-meme/releases) · [快速开始](docs/getting-started.md#下载使用) · [远程部署](docs/remote.md) · [插件开发](docs/plugins.md) · [全部文档](docs/index.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-dark.png" />
  <img src="docs/assets/hero-light.png" alt="Pi meme 工作台预览" width="100%" />
</picture>

基于 [Pi](https://github.com/earendil-works/pi) 构建，内置运行环境，开箱即用。Electron Desktop、独立 Web（含移动端精简模式）、HTTPS / SSH 远程 Host 与本机常驻 MCP 共用同一 Node Host 与同一套 HTTP/WebSocket 协议。

## 核心能力

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/files.md"><img src="docs/assets/feature-files.png" alt="文件工作台与左右双编辑器组对照" width="100%" /></a>
      <br />
      <strong><a href="docs/files.md">文件工作台与双栏对照</a></strong><br />
      多 Tab 与左右双编辑器组拆分对照，百余种语言语法高亮、Markdown 完整渲染（KaTeX / Mermaid / Alert）与划词直接引用。
    </td>
    <td width="50%" valign="top">
      <a href="docs/browser.md"><img src="docs/assets/feature-browser.png" alt="Desktop 内置浏览器与网页批注" width="100%" /></a>
      <br />
      <strong><a href="docs/browser.md">内置浏览器与网页批注</a></strong><br />
      Desktop 原生分栏预览、全局多配置（Profile）隔离与本机加密密码库，支持点选元素或框选截图批注，直接发给 Agent 修改。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/sessions.md#swarm-蜂群协作"><img src="docs/assets/feature-swarm.png" alt="Swarm 多成员蜂群协作面板" width="100%" /></a>
      <br />
      <strong><a href="docs/sessions.md#swarm-蜂群协作">Swarm 蜂群协作</a></strong><br />
      用 <code>/swarm</code> 发起多 Agent 协作，在同一面板管理工作组、蜂巢关系图、消息板与任务交付，支持等待中续派与中断重试。
    </td>
    <td width="50%" valign="top">
      <a href="docs/visualize.md"><img src="docs/assets/feature-visualize.png" alt="对话内交互式可视化" width="100%" /></a>
      <br />
      <strong><a href="docs/visualize.md">对话内交互式可视化</a></strong><br />
      渲染图表、交互模拟与 UI 预览，在沙箱 iframe 中实时调参，支持 PNG 与离线 HTML 导出。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/context-window.md"><img src="docs/assets/feature-context-window.png" alt="会话上下文窗口透视" width="100%" /></a>
      <br />
      <strong><a href="docs/context-window.md">上下文窗口透视</a></strong><br />
      以 Treemap 分类地图实时查看主会话与 Swarm 成员的 Token 构成、提示词缓存命中率与分项估算。
    </td>
    <td width="50%" valign="top">
      <a href="docs/schedules.md"><img src="docs/assets/feature-schedules.png" alt="定时任务与自动化" width="100%" /></a>
      <br />
      <strong><a href="docs/schedules.md">定时任务与自动化</a></strong><br />
      支持用对话创建任务，由 Host 按时区自动执行周报、巡检与待办回顾，随时回看完整聊天记录。
    </td>
  </tr>
</table>

| 更多能力         | 说明                                                                                                                  | 文档                                                                           |
| ---------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| **规划与执行**   | `/plan` 先调研对齐唯一计划卡再执行，`/goal` 推进长程目标；支持 Ultra 思考、插话/排队/分叉、侧边临时聊天与本轮变更撤销 | [会话与协作](docs/sessions.md)                                                 |
| **记忆与工作区** | 按项目自动沉淀记忆并支持手工锁定；同屏整合 Git 变更审查、终端与 Host 托管的项目服务活动                               | [记忆](docs/memory.md) · [配置与安全](docs/configuration.md)                   |
| **外观与个性化** | 明暗双模式、内置与 JSON 自定义主题、分模式代码配色混搭、本机字体枚举、对比度与减少动态效果调节                        | [配置与安全](docs/configuration.md) · [设计系统](DESIGN.md)                    |
| **多端与扩展**   | HTTPS / SSH 远程 Host、移动端精简 Web、本机常驻 MCP，以及 `@pi-meme/plugins` Headless 插件与声明式资源                | [Remote](docs/remote.md) · [MCP](apps/mcp/README.md) · [插件](docs/plugins.md) |

## 开始使用

安装包已内置运行时与 Pi SDK，无需安装 Node.js、pnpm 或 Pi CLI。

| 平台                 | 下载包                                           | 说明                         |
| -------------------- | ------------------------------------------------ | ---------------------------- |
| **macOS 桌面端**     | `pi-meme-desktop-<版本>-macos-arm64.zip`         | Apple Silicon                |
| **Windows 桌面端**   | `pi-meme-desktop-<版本>-windows-x64.zip`         | Windows x64                  |
| **macOS Host + Web** | `pi-meme-host-<版本>-macos-arm64.tar.gz`         | 访问 `http://127.0.0.1:3185` |
| **Linux Host + Web** | `pi-meme-host-<版本>-linux-x64.tar.gz`           | Linux x64 / WSL2             |
| **Docker**           | `pi-meme-host-<版本>-docker-linux-<架构>.tar.gz` | `linux/amd64`、`linux/arm64` |

1. 从 [Releases](https://github.com/xidongdong-153/Pi-meme/releases) 下载对应包与 `SHA256SUMS`，[校验后启动](docs/getting-started.md#下载使用)。
2. 打开 **设置 → Agent → 模型**，配置服务商与模型。
3. 选择项目发送任务；需要先对齐方案时使用 `/plan`。

<details>
<summary>平台要求与首次打开说明</summary>

- **支持范围**：macOS 15 arm64、Ubuntu 24.04 x64、Windows x64；Linux ARM64 使用 Docker。暂无 Intel Mac 与 Windows arm64 包。
- **macOS**：默认 ad-hoc 签名、未公证，首次拦截见[macOS 首次打开](docs/getting-started.md#macos-首次打开)。
- **Windows**：需 Git for Windows，解压整包运行 `Pi meme.exe`（未签名）；受限沙箱需已更新的 Windows 11 原生 PSEC，详见[安装说明](docs/getting-started.md#安装-windows-desktop)与[Windows 隔离](docs/configuration.md#windows-隔离)。
- **Linux / WSL2**：需 Git、bash 与 `bubblewrap`。
- **远程 Host**：支持 [HTTPS / SSH 连接](docs/remote.md)，项目与数据保留在远端。

</details>

## 数据与安全

- **本地优先**：所属 Host 默认使用 `~/.pi/meme`（v3 布局）。模型、MCP 等配置可直接编辑，凭据加密保存在 `runtime/auth/`。新版不自动迁移旧目录，也不改写原生 Pi 的 `~/.pi/agent`（[存储说明](docs/storage.md)）。
- **系统级沙箱**：默认**工作区写入**，可选只读或完全权限；Plan 始终强制本地只读，沙箱不可用时直接报错，不自动降级（[权限与沙箱](docs/configuration.md#权限与沙箱)）。
- **浏览器隐私隔离**：Desktop 内置浏览器密码库加密存于 Electron `userData`，不经 Host API 或 Agent 工具暴露；可视化预览在禁网沙箱 iframe 中运行。
- **Headless 插件边界**：外部插件统一由 `@pi-meme/plugins` 加载为 Headless 能力单元（`definePlugin` / `defineTool` 或原生 Pi 扩展）与声明式资源（`themes` / `skills` / `assets`），不包含旧版外部浏览器 UI 插槽或双路 JS 沙箱；Plan 与受限模式不加载外部插件 Agent 与 MCP。

## 从源码运行

需要 **Node.js ≥ 22.19.0**（推荐 `24.14.0`）与 **pnpm 10.29.1**。

```bash
pnpm install --frozen-lockfile
pnpm start
```

开发 Web 入口是 `http://127.0.0.1:3181`，Host 端口是 `3180`。`pnpm start` 默认使用独立目录 `~/.pi/meme-dev`；需要更换开发目录时设置 `PI_MEME_DEV_HOME`。

本机 MCP 客户端可通过 `pnpm start:mcp` 连接桌面版，或用 `pnpm start:mcp --dev` 连接开发 Host。启动输出会给出可导入的私有客户端配置路径。[本机 MCP 快速运行](apps/mcp/README.md#快速运行)

<details>
<summary>分别启动 Host 与 Web</summary>

```bash
# 终端 1
pnpm start:server

# 终端 2
pnpm start:web
```

更多环境与构建说明见[源码开发](docs/getting-started.md#源码开发)。

</details>

## 文档与开发

| 主题       | 入口                                                                                           |
| ---------- | ---------------------------------------------------------------------------------------------- |
| 架构与开发 | [开发指南](docs/development.md) · [系统架构](docs/architecture.md)                             |
| 技能与插件 | [技能与资源](docs/skills-and-extensions.md) · [App 插件开发](docs/plugins.md)                  |
| 外部集成   | [HostApi](docs/host-api.md) · [MCP App](apps/mcp/README.md) · [移动端 Web](docs/mobile-web.md) |
| 验证与发布 | [测试与验证](docs/testing.md) · [版本发布](docs/releasing.md) · [AGENTS.md](AGENTS.md)         |

完整索引见 [docs/index.md](docs/index.md)。反馈 [Issue](https://github.com/xidongdong-153/Pi-meme/issues) 请附版本、系统架构、复现步骤与报错，切勿包含凭据或完整数据目录。

## 许可

自有代码采用 [MIT License](LICENSE)。Agent 能力基于 [Pi](https://github.com/earendil-works/pi)，其余第三方许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
