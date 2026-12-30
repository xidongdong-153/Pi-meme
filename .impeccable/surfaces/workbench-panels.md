---
version: 1
slug: "workbench-panels"
primary_target: "packages/app-ui/src/layout/retained-tool-panels.tsx"
related_targets: ["packages/app-ui/src/panels/subagents-panel.tsx", "packages/browser/src/ui/browser-panel.tsx"]
---

## Scope

`Operate` 模式：承载右侧工具栏与完整视图标签下的全部保留型内置工作台面板，包括文件工作台、变更（Git 与轮次差异）、终端、受管活动、Swarm 协作、上下文窗口、侧边临时聊天、Desktop 内置浏览器与对话内可视化。

## Direction & Layout Contract

- **标签栏统一秩序**：右侧栏工具标签与完整视图顶栏标签共用水平磁吸拖拽重排（`Ctrl+Shift+ArrowLeft/Right/Home/End` 键盘支持），仅在当前栏内重排，不支持跨区域拖拽停靠；新标签页启动台在具备本机浏览器能力时集成地址/工具输入，否则保留工具查找入口。
- **入口显隐与保留解耦**：上下文窗口、变更、计划、活动、来源与可视化入口按当前会话实际数据动态显隐；已打开或恢复的标签在数据归零、短暂断线或加载失败时保留实例与最后确认内容，并呈现空态或带重试的错误提示。
- **关键面板约束**：
  - **文件工作台**：多 Tab 累加打开、左右双编辑器组对照（可用宽度低于阈值时自动折叠并保留隐藏组状态）、目录树联动、文内查找、安全 Markdown 预览与划词引用至主/侧聊；刻意不绑定 `Mod+W`。
  - **Swarm 面板**：成员按「协调者 / 活跃 / 可折叠已停用」分组排序；消息板使用兼容 CJK 标点强调的共享 Markdown 并保留 `#帖号` / `@提及` 跳转，底部悬浮按钮显示时自动增加列表底部留白防遮挡。
  - **侧边临时聊天**：底部输入区复用主聊天的 `.chat-surface.composer-dock` 与 `.chat-content-column` 宽约束及柔和聚焦态，保持输入宽度一致。
  - **Desktop 内置浏览器**：独立标签与配置色点、单主状态位（呼吸点/待接管/来源微标）、按需出现的静音按钮、独立查找栏与可信批注浮层；外部网页不获得平台脚本权限，密码库对 Agent 物理隔离。
  - **可视化预览**：宿主提供唯一标题、设计参数、调整反馈与 PNG/离线 HTML 导出栏，沙箱 iframe 仅接收运行时资产并禁网隔离，片段不重复标题栏或导出按钮。

## States & Guardrails

- **实例保活与输入隔离**：切换会话或收起右侧栏时保留已打开面板的 DOM、编辑草稿、滚动位置与存活终端附着；隐藏视图必须禁止接收键盘输入与抢焦点。
- **无障碍与键盘友好**：拖拽重排与分隔条提供键盘操作、`aria-live` 播报及 `role="separator"`；iframe 必须携带明确 `title`；划词浮窗等可操作预览经 Portal 防裁切渲染并遵循 Popover 显式展开方向约束。
- **外部插件边界**：右侧工具面板仅由内置能力与 `app-ui` 组合装配，不提供外部插件注册 UI 面板、插槽或业务页面的入口。
- **字阶与控件契约（目标契约，详见 [DESIGN.md](../../DESIGN.md#typography)）**：面板头与 Tab 统一 `L1 (12px)`，列表主项 `L2 (13px)`，元信息/次要操作 `L1 (12px)`，徽章微标 `L0 (11px)`；图标遵守图文同重（`L1 → 12–13px`、`L2 → 14px`、`strokeWidth 1.5–1.75`，与同行文字同步亮度及交互态），桌面工具按钮与表单控件统一对齐 `h-8`（紧凑 `h-7`/`h-6`），数字/行号/计数使用 `tabular-nums`。
- **间距契约（4px 阶梯，详见 [DESIGN.md](../../DESIGN.md#layout)）**：面板头统一 `h-10 px-3 gap-2`（紧凑容器 `12px`），内容区统一 `p-4`（列表/编辑器型 `p-0`）；卡片/组间 `16px`，内部紧凑卡片 `12px`，标题↔说明 `4px`（行内）或 `8px`（独立头），图标↔文字 `4px`（主图标 `8px`）。所有面板遵循单一责任人原则，不在外壳与子列表重复叠加 `p-*`；Swarm 消息板悬浮按钮安全底部留白 `.swarm-board-list-padded` 不受 `--theme-space-scale` 压缩。

## Source Authorities

- **产品与设计契约**：[PRODUCT.md](../../PRODUCT.md)、[DESIGN.md](../../DESIGN.md)
- **交互与专题文档**：[docs/ui-experience.md](../../docs/ui-experience.md)、[docs/files.md](../../docs/files.md)、[docs/browser.md](../../docs/browser.md)、[docs/visualize.md](../../docs/visualize.md)、[docs/context-window.md](../../docs/context-window.md)
- **相关源码**：`packages/workbench-tools/src/ui/file-directory/files-panel.tsx`、`packages/workbench-tools/src/ui/git/git-panel.tsx`、`packages/workbench-tools/src/ui/terminal/entry.tsx`、`packages/app-ui/src/panels/context-window-tool.tsx`、`packages/app-ui/src/panels/side-chat-panel.tsx`、`packages/visualize/src/ui/visualization-preview.tsx`
