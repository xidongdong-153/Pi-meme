---
version: 1
slug: "mobile-web"
primary_target: "packages/app-ui/src/layout/mobile-chat-shell.tsx"
related_targets: ["packages/app-ui/src/layout/use-mobile-web.ts", "packages/app-ui/src/layout/mobile-work-sheet.tsx"]
---

## Scope

`Operate` + `Read` 模式：仅面向手机浏览器与主屏 PWA 访问独立 Web（`apps/web`）的精简对话模式，触发条件为 `nativeWindow === false` 且视口满足 `(max-width: 767px)`。Electron Desktop 缩窄窗口绝不进入此表面。

## Direction & Layout Contract

- **同构降维结构**：由「无硬边 52px 顶栏（叠加顶部安全区） + 左侧边缘滑出抽屉（`min(85vw, 320px)`） + 全宽对话流 + 统一吸底悬浮输入卡 + 可拖拽工作产出 Sheet + 全页化设置与一级子页」构成，隐藏重度桌面多栏工作台并保留核心 Agent 闭环。
- **手势与返回栈**：单哨兵 `history.pushState` / `popstate` 接管手机返回键与边缘侧滑，按 `MobileWorkSheet → MobileSessionDrawer → 全页设置 → 一级子页` 顺序逐层收起；左边缘 `26px` 右滑呼出抽屉（避开代码块、表格、滑块、肩条与输入框）；产出 Sheet 上拉至 `92dvh` 全屏、下拉收至 `74dvh` 或关闭。
- **输入卡与动作收口**：输入卡固定吸底并适配 `env(safe-area-inset-bottom)` 与软键盘可视高度；新会话首页在输入卡上方呈嵌套肩条（项目、计划快切、权限、技能），对话开始后自动退场；左侧 `+` 菜单统一收口附件、计划模式、发起 Swarm、访问权限、技能与上下文用量。
- **全宽阅读与轻量产出**：对话流全宽保留左右 `16px` 内边距；代码块与表格容器内横向滚动并支持一键全屏阅读；工作产出 Sheet 动态呈现「计划 / 变更 / Swarm / 来源 / 文件 / 上下文」Tab，Git 变更强制单栏 Unified Diff。
- **间距契约（4px 阶梯，详见 [DESIGN.md](../../DESIGN.md#layout)）**：页边距统一 `16px`（`px-4`），大分区 `24px`，卡片/常规组间 `16px`，卡片内 `16px`（输入卡 `16/12px`），行内标题↔副说明 `4px`、标签↔控件 `8px`、图标↔文字 `4px`。触控热区（`>= 36px` 按钮、`>= 44px` 列表行）通过 `min-h` 保障，禁用 `py-3.5` 等非 4px 分数档拼凑；搜索框等复合输入用 Flex 布局避让图标与清除按钮，不依赖缩放后的 `pl-*`/`pr-*`。

## States & Guardrails

- **严格桌面隔离**：共享业务组件仅通过可选 `mobile?: boolean` 分支切换行为，严禁底层组件读取 `window.innerWidth` 或 `matchMedia`；移动端 CSS 覆写必须收口于 `[data-mobile-web]` 作用域下，不污染桌面 `sidebarLayout` / `workspaceView` 偏好。
- **无 Hover 与触控友好**：用户与 AI 消息渲染常驻触控操作栏，不得仅依赖 Hover 显隐；保持可触控热区（按钮 `>= 36×36px`，列表行 `>= 44px`）。
- **输入法与 iOS 防缩放**：移动端可见 `<input>`、`textarea` 与 `contenteditable` 编辑区字号必须 `>= 16px`；抽屉/弹层搜索框必须 `autoFocus={false}` 防止软键盘遮挡列表；`ComposerEditor` 在移动端保持 `Enter` 换行而非提交。桌面端新增的 Chrome 紧凑字阶（`L1/L2`）与 `h-8` 控件高度（详见 [DESIGN.md](../../DESIGN.md#typography)）不得覆写 `[data-mobile-web]` 的 `>= 16px` 输入字号及 `>= 36px` / `>= 44px` 触控热区。
- **前后台与断点切换**：切回前台或网络恢复时静默刷新快照；宽度跨 `767px <-> 768px` 时无缝在全页设置与设置弹框间承接，会话状态与草稿不丢失；关闭抽屉立即设置 `inert` 与 `aria-hidden`。

## Source Authorities

- **产品与设计契约**：[PRODUCT.md](../../PRODUCT.md)、[DESIGN.md](../../DESIGN.md)
- **移动端与交互文档**：[docs/mobile-web.md](../../docs/mobile-web.md)、[docs/ui-experience.md](../../docs/ui-experience.md)
- **相关源码**：`packages/app-ui/src/layout/mobile-session-drawer.tsx`、`packages/app-ui/src/global.css`、`apps/web/index.html`、`apps/web/public/site.webmanifest`
