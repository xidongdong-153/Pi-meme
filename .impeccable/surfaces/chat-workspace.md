---
version: 1
slug: "chat-workspace"
primary_target: "packages/app-ui/src/layout/workspace-panels.tsx"
related_targets: ["packages/app-ui/src/layout/workspace-sidebar.tsx", "packages/app-ui/src/layout/page-header.tsx"]
---

## Scope

`Operate` + `Read` 模式：承载 Pi meme 桌面端主工作台的核心对话画布、常驻左侧全局导航栏、一体化新会话输入外框，以及分栏与完整视图两种工作模式切换。独立 Web `< 768px` 移动端模式由 [mobile-web.md](mobile-web.md) 单独约束。

## Direction & Layout Contract

- **三层稳定壳层**：左侧常驻导航栏（`+ 新聊天`、`定时任务`、`插件`、置顶/项目/会话分组列表、底部 `设置`）、统一顶栏 `PageHeader`（含 macOS 交通灯留白与 `no-drag` 交互区）和中央对话画布保持外框稳定；切换一级页面、会话或设置弹框时不销毁底栏偏好或重新挂载输入实例。
- **双工作模式**：分栏模式下左侧导航、主聊天与右侧工具面板并排共存；完整视图将当前会话与已打开工具合并为顶栏标签（`聊天` 固定首位不可越过），右上角仅保留「退出完整视图」。
- **阅读与输入居中对齐**：对话正文与输入框共用 `.chat-content-column`（居中、最大宽度 `48rem`）；桌面新会话将项目/工作区选择槽与输入框收口进统一圆角外框 `.composer-workspace-shell`，进入正式会话后保持底部输入框实例不重挂。
- **行内实体与附件**：输入框与用户消息气泡统一渲染无底色行内实体（Skill、Plugin、MCP、`@文件`、`/swarm`、文件引用）；附件区收紧为紧凑单行卡片与彩色类型徽章；正文与附件图片仅呈现纯圆角缩略图，不附卡片底色或文件名底栏。
- **侧栏字阶与层级（目标契约，详见 [DESIGN.md](../../DESIGN.md#typography)）**：遵循「内容为主、容器退后」与「图文同重（`strokeWidth 1.5–1.75`、图标与同行文字亮度及 hover 态同步）」——主导航 `L2 (13px / 400)`、`min-h-8`、`size-3.5`（`14px`）图标；分组标题 `L0 (11px / 500)`、`muted-foreground/80`、右侧操作图标 `12px`（`size-3`）；项目名与文件夹图标作为容器退为 `L1 (12px / 400)`、`muted-foreground`（禁用 `font-semibold` 压过会话），文件夹与右侧 `⋮`/`+` 图标收敛为 `12–13px`（`size-3` / `size-[13px]`）；会话名升为 `L2 (13px / 400)`、`foreground`、相对项目名左缩进 `16–20px`、`min-h-[30px]`；右侧相对时间与项目名同级（`L1 12px / tabular-nums / muted-foreground/75`）。输入框工具栏与补全浮层对齐 `L1/L2` 与 `h-7/h-8`。
- **间距契约（4px 阶梯，详见 [DESIGN.md](../../DESIGN.md#layout)）**：桌面阅读列 `.chat-content-column` 最小侧留白 `16px`；跨轮次大分区 `24px`、过程→回复及常规块间 `16px`、工作过程内部 `4–8px`、图标↔文字 `4px`（输入卡 `12px` / 紧凑 `8px`）；侧栏外边距 `8px`、分组标题上距 `16–20px` 下距 `4–6px`、行 `px-2`、主导航图标↔文字 `8px`。遵循单一责任人原则，避免消息外层与轮次层重复叠加留白；右侧绝对定位提示（如 `Tab`）使用 `.ui-clear-end-tab` 避让，不随 `--theme-space-scale` 压缩。

## States & Guardrails

- **聚焦态克制**：主输入框、一体化工作区外框及历史消息行内编辑框统一使用柔和聚焦语义 Token，不使用强对比度 `--ring` 外框；保留文件拖入高亮状态。
- **即时反馈与保留**：点击会话即刻反馈选中态，重复点击当前目标不重播入场动画；切换项目或创建新会话复用当前草稿（文本与可序列化引用持久保存），切回历史会话优先恢复已有缓存并校验 Host 快照。
- **异步与减少动态效果**：首次加载使用延迟等待提示，避免快速响应闪出转圈；隐藏或退场浮层与旧内容设置 `inert` 与 `aria-hidden`；系统或应用开启减少动态效果时关闭过渡与拖拽 FLIP，退回纯指示线。
- **侧栏拖拽重排**：置顶、项目与会话列表支持垂直磁吸拖拽重排与方向键排序，配 `aria-live="polite"` 位置播报；禁止在平级切换中使用左右滑动隐喻或父子叠加动画。

## Source Authorities

- **产品与设计契约**：[PRODUCT.md](../../PRODUCT.md)、[DESIGN.md](../../DESIGN.md)
- **交互与动效细则**：[docs/ui-experience.md](../../docs/ui-experience.md)、[docs/sessions.md](../../docs/sessions.md)
- **相关源码**：`packages/app-ui/src/layout/workspace-content.tsx`、`packages/app-ui/src/app.tsx`、`packages/conversation/src/ui/chat/composer/composer.tsx`、`packages/conversation/src/ui/chat/conversation/conversation.tsx`、`packages/app-ui/src/layout/use-navigation-motion.ts`
