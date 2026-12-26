---
description: '前端切换、等待反馈与动效风格，适用于后续新增和修改的 UI'
status: implemented
paths:
  - packages/app-ui/src/layout/use-navigation-motion.ts
  - packages/app-ui/src/layout/workspace-panels.tsx
  - packages/app-ui/src/layout/panel-layout.ts
  - packages/app-ui/src/layout/page-header.tsx
  - packages/app-ui/src/panels/side-chat-panel.tsx
  - packages/app-ui/src/panels/swarm-members.tsx
  - packages/app-ui/src/panels/swarm-board.tsx
  - packages/app-ui/src/panels/swarm-board-post.tsx
  - packages/app-ui/src/panels/swarm-panel.css
  - packages/ui/src/components/ui/popover.tsx
  - packages/ui/src/components/fade-content.tsx
  - packages/ui/src/lib/use-reduced-motion.ts
  - packages/ui/src/lib/use-reorderable-tabs.ts
  - packages/ui/src/lib/use-reorderable-list.ts
  - packages/ui/src/tokens.css
  - packages/conversation/src/ui/workspace/sidebar/sidebar-controls.tsx
  - packages/conversation/src/ui/chat/composer/composer.css
  - packages/conversation/src/ui/chat/composer/composer-attachments.tsx
  - packages/conversation/src/ui/chat/composer/attachment-display.ts
  - packages/conversation/src/ui/chat/composer/composer-snowfall.tsx
  - packages/conversation/src/ui/chat/content/message-image.tsx
  - packages/conversation/src/ui/chat/content/markdown-cjk.ts
  - packages/workbench-tools/src/ui/file-directory/file-tab-bar.tsx
  - packages/workbench-tools/src/ui/file-directory/file-selection-menu.tsx
  - packages/workbench-tools/src/ui/file-directory/file-find-bar.tsx
---

# UI 体验与动效

Pi-meme 面向长时间使用聊天、项目和工具面板完成开发任务的用户。界面保持轻松、克制，品牌图标可以带一点俏皮。高频操作优先保证响应快、文字清晰、位置稳定。

本规范适用于后续新增和修改的导航、Tab、列表详情、面板与异步加载。现有接入范围见文末；未列出的页面按修改范围逐步采用，不代表全应用已经完成改造。产品语境（平台、约束与原则）见 [PRODUCT.md](../PRODUCT.md)，视觉 Token、色板、字阶、组件规格与 Do/Don't 契约见 [DESIGN.md](../DESIGN.md)；本文继续维护前端交互、状态保留与动效接入细节。独立 Web 在 `< 768px` 视口下使用的移动端精简对话模式与维护约束另见 [移动端 Web](mobile-web.md)。

## 切换与反馈

- 点击后立即更新选中态或等待状态，不等请求结束才反馈。数据就绪后立即显示，不为动画增加固定等待时间。
- 平级菜单不用左右滑动暗示前进或后退。一般内容可短淡入；设置分类直接呈现固定标题、说明和操作，只过渡依赖数据的文字与区域，避免整屏先消失再出现。
- 顶栏、导航轨、内容外框与背景保持稳定，只让发生变化的内容过渡。不要在父子层同时叠加入场动画。
- 同一目标重复点击、聊天流式输出、后台刷新不重复播放页面入场。快速连续切换直接响应最后一次选择，取消未完成动画，不排队、不锁住菜单。
- 草稿、输入框、滚动位置和已保留页面不能为了重播动画而重新挂载。需要保留实例时，监听目标变化触发动效，不给整个业务树换 `key`。
- 加载和刷新期间保留已有列表结构，加载提示和禁用只作用在触发操作上。首次没有数据时保留标题、工具栏和内容区域尺寸；等待图标和文字可延迟 160ms 出现，快速响应时不闪出转圈。已有数据、错误和操作反馈不能被这个延迟隐藏。
- 目标改变时不能把旧内容当成新内容继续操作。旧内容如需短暂保留，应设置 `inert` 和 `aria-hidden`；等待区域提供 `aria-busy`，等待文字使用 `role="status"`。
- 空状态仅在加载完成且确实没有数据时出现。加载失败显示具体原因和重试入口，不在失败后留下永久骨架屏。

## 会话状态与工具保留

会话共用唯一常驻左侧栏的开合与宽度，由客户端外层统一管理，同一窗口内跨页面（聊天、定时任务、插件中心、外部插件页面）与 Host 共享，并保存到客户端本地存储；切换页面、会话、进入新聊天和删除会话不重置这些布局偏好。窄窗口空间不足时自动收起左栏，点击顶栏展开按钮以浮层打开，不挤压正文。

完整视图／分栏模式可在“设置 → 外观 → 布局”中切换，也可使用聊天顶栏按钮或快捷键。完整视图下，右上角只显示“退出完整视图”，退出后恢复右侧栏开关。Desktop 将上次选择保存在 Electron 用户配置目录的 `workspace-view.json`，Web 按浏览器来源保存在本地。

左栏由 [WorkspaceSidebar](../packages/app-ui/src/layout/workspace-sidebar.tsx) 装配固定栏、浮层、拖拽与折叠按钮，内置页面（`定时任务`、`插件` 与外部插件页）直接挂在 [WorkspacePanels](../packages/app-ui/src/layout/workspace-panels.tsx) 的主内容区内，与左侧全局导航（`+ 新聊天`、`定时任务`、`插件`、会话与目录列表、底部 `设置`）共享同一壳层。浮层不改变保存的开合与宽度，关闭及退场时立即设置 `inert` 和 `aria-hidden`，保留滚动位置与表单状态。

右栏开合、宽度、工具标签、活动标签以及完整视图中显示聊天或工具的选择按 Host 与稳定会话 ID 保存。新聊天使用独立草稿身份，分栏时右栏默认关闭，不继承上一会话；草稿创建为正式会话后迁移右栏状态。不同设备各自保留布局。外观由窗口内唯一所有者通过外观 Host 保存到 `app.json`；Desktop 多服务界面切换 Host 时继续使用客户端本地 Host 的外观，独立 Web 使用连接入口的 Host。

外观修改立即预览，只有 Host 落盘确认后显示“已保存”。读取失败、保存失败和冲突保留可操作的错误与重试入口，不用旧响应覆盖新预览。切换主题保留显式字体与字形；临时预览、系统明暗变化和字体枚举不写配置。其他客户端的外观事件与重新连接只重新读取，未确认修改按冲突规则处理。

Desktop 正常关窗、退出、受控重新加载和存储维护使用同一准备屏障，保存期间暂时停止新的外观编辑。失败、超时或取消离开后恢复编辑；超时显示保存尚未确认，不能直接宣称保存失败或成功。普通关闭可明确选择放弃本次未确认修改；维护失败时保留 Host，不提供绕过保存的选项。原有文件、聊天、浏览器（`browserUnstored`）、插件页和指令离开守卫继续有效；外观保存成功不能替它们放行。独立 Web 的未确认修改使用浏览器原生离开提示，强关和崩溃不保证保存。

切换会话或收起右栏时，已打开的工具保留实例和 DOM；隐藏视图不接收键盘输入，不抢焦点。刷新界面后恢复布局与文件标签，并重新附着仍存活的 Host 终端。Host 重启不恢复终端进程。

工具目录根据会话数据提供入口。上下文窗口要求正式会话记录，以及主会话或其成员已有真实主请求摘要。变更入口需要工作区修改或当前分支的轮次差异。计划、活动、来源和可视化分别依赖自己的内容。用户可用 `/swarm` 准备协作目标，再从工具目录或回复底部的「打开 Swarm UI」入口打开 Swarm。文件、终端和侧边聊天可直接打开，文件实例在工具目录中按未打开项展示。

入口显隐和标签保留独立：数据归零只隐藏新入口，已打开或恢复的标签继续存在，内容更新为空态；加载、断线和读取失败保留同一目标最后确认的内容并显示必要错误与重试。首次未知不显示内容型入口，不能把失败当成空数据。确认插件卸载、撤权或代次替换时清理相关实例和订阅，不清理其他会话的普通保留视图。

变更入口使用轻量摘要，不通过挂载内容面板或读取完整差异判断。目录在前台时按事件、重新聚焦及约 10 秒兜底更新；完整内容由可见面板按需读取。入口打开时定位有内容的范围，消息操作定位指定轮次，恢复标签保留原选择。干净仓库仍可通过 Git 菜单的“查看变更”主动比较分支或提交。

切换会话时定位到最新消息，包括切回保留的面板；同一会话临时隐藏再显示时保留阅读位置。聊天阅读位置按会话保存在当前窗口的 `sessionStorage`，记录底部状态、消息锚点和偏移，供刷新界面时恢复；恢复较早的锚点时按需读取历史。会话删除事件清理关联布局和工具引用。

实现入口为 [WorkspacePanels](../packages/app-ui/src/layout/workspace-panels.tsx)、[RetainedToolPanels](../packages/app-ui/src/layout/retained-tool-panels.tsx)、[useSidebarLayout](../packages/app-ui/src/layout/use-sidebar-layout.ts)、[useWorkspaceView](../packages/app-ui/src/layout/use-workspace-view.ts) 和 [useConversationScroll](../packages/conversation/src/ui/chat/conversation/use-conversation-scroll.ts)。

## 拖拽重排（磁吸滑移）

标签栏与侧边栏列表的排序共享一套磁吸滑移（Magnetic Glide）无头交互引擎，基于 Pointer Events、`requestAnimationFrame` 与 WAAPI FLIP 让位实现，拖拽过程中仅更新视觉预览、不频繁改写状态存储，松手时一次性提交排序结果。两者均通过 [useReducedMotion](../packages/ui/src/lib/use-reduced-motion.ts) 监听系统 `prefers-reduced-motion: reduce` 与应用 `data-reduced-motion` 设置。

### 会话工具 Tab 与文件 Tab 拖拽重排

- 会话右侧工具标签（含完整视图顶栏标签）与文件工作台标签共用 [useReorderableTabs](../packages/ui/src/lib/use-reorderable-tabs.ts)。**拖拽仅在当前标签栏内水平重排顺序**，不改变工具面板“不支持跨区域或分栏拖拽停靠”的约束。
- 指针水平移动超过 4px 激活拖拽，跨槽交换带滞后阈值防抖，靠近滚动容器边缘自动平缓滚屏，按 `Escape` 取消并还原；键盘支持 `Ctrl+Shift+ArrowLeft/Right/Home/End` 重排，并通过 `aria-live="polite"` 朗读目标位置。
- **会话工具 Tab**（[WorkspacePanels](../packages/app-ui/src/layout/workspace-panels.tsx) 与 [panel-layout.ts](../packages/app-ui/src/layout/panel-layout.ts) 的 `reorderPanelTabs`）：松手后按当前会话持久化顺序。完整视图下「聊天」标签固定在首位（`pinnedCount: 1`），向左拖抵固定边界时触发弹性阻尼与边界提示，不越过聊天标签；正在关闭的标签禁止拖拽。
- **文件 Tab**（[FileTabBar](../packages/workbench-tools/src/ui/file-directory/file-tab-bar.tsx) 与 [file-store.ts](../packages/workbench-tools/src/ui/file-directory/file-store.ts)）：拖拽期间暂停激活标签的自动校滚，松手时一次性写回文件工作区标签顺序。
- **减少动态效果**：开启系统或应用「减少动态效果」时，关闭跟手位移、速度微倾、FLIP 让位和落位闪光动画，退回垂直插入指示线（drop indicator）指示目标位置并在松手后直接更新顺序。

### 左侧栏垂直拖拽排序

- 左侧栏列表统一通过 [useReorderableList](../packages/ui/src/lib/use-reorderable-list.ts) 与 [SidebarSortableList](../packages/conversation/src/ui/workspace/sidebar/sidebar-controls.tsx) 提供垂直磁吸滑移，覆盖置顶列表、项目列表、项目内会话列表、最近会话列表以及多服务侧栏（[multi-service-sidebar.tsx](../packages/app-ui/src/shell/multi-service-sidebar.tsx)）。
- 拖拽期间以 200ms 磁吸缓动（`cubic-bezier(0.22, 1, 0.36, 1)`）触发相邻项垂直 FLIP 让位，被拖项轻微缩放（`1.015`）并随拖动速度微倾；支持容器边缘自动滚动、`Escape` 取消、聚焦列表项直接按 `ArrowUp`/`ArrowDown` 键盘重排（无修饰键且不在忽略控件内）与 `aria-live` 播报。
- **减少动态效果**：开启系统或应用「减少动态效果」时，跳过跟手位移、缩放倾斜、FLIP 与落位闪光，仅以水平插入指示线定位并在松手后直接提交新顺序。

## 输入框、排版与工作台交互

### 输入区外框、聚焦态与附件卡片

- **桌面端排版与新会话一体化外框**：桌面端聊天区在 `.chat-surface` 内统一正文、气泡与输入区字号阶梯（兼容 `uiSize` 缩放并隔离移动端）。新会话桌面端将上方工作区选择槽与底部输入框包裹在统一的圆角外框 `.composer-workspace-shell` 中（[app.tsx](../packages/app-ui/src/app.tsx)）；进入正式会话或切换项目时保持底部输入框实例不重挂，只切换外框包装。
- **柔和聚焦态语义 Token**：[tokens.css](../packages/ui/src/tokens.css) 与 [composer.css](../packages/conversation/src/ui/chat/composer/composer.css) 通过 `--composer-background-focus`、`--composer-focus-border`、`--composer-focus-shadow` 和 `--composer-shell-focus-shadow` 为暗色与浅色主题提供柔和、微弱的聚焦高亮，不再使用强 `--ring` 边框。该聚焦语义统一作用于主聊天输入框、新会话工作区外框、侧边聊天输入框及 Swarm 发帖输入框，同时保留拖拽文件高亮（`.composer-dragging`）、移动端样式和减少动态效果过渡关闭。
- **侧边聊天同宽对齐**：[SideChatPanel](../packages/app-ui/src/panels/side-chat-panel.tsx) 底部输入区复用与主聊天相同的 `.chat-surface.composer-dock` 与 `.chat-content-column` 列宽约束与居中行为，使侧聊与主聊输入框宽度一致。
- **紧凑单行附件卡片与彩色类型徽章**：[ComposerAttachments](../packages/conversation/src/ui/chat/composer/composer-attachments.tsx) 与 [attachment-display.ts](../packages/conversation/src/ui/chat/composer/attachment-display.ts) 将图片缩略图与文件附件卡片统一收紧为 32px（`h-8`）单行高度，按扩展名归类展示 12 类彩色类型徽章（表格、文档、PDF、演示、压缩包、图片、音频、视频、代码、数据、文本、通用），并保留上传进度、超 8 MiB 图片预览提示及减少动态效果适配。

### 输入框下雪限定外观动效

- 「设置 → 外观」提供默认关闭的「下雪限定」开关（`appearance.snowfall`，同步写入 `root.dataset.snowfall` 并随外观设置持久化），开启后同时作用于主聊天与侧边聊天输入框。实现见 [composer-snowfall.tsx](../packages/conversation/src/ui/chat/composer/composer-snowfall.tsx) 与 [theme-settings.tsx](../packages/config/src/ui/settings/theme-settings.tsx)。
- `ComposerSnowfallCap` 在输入框顶边（桌面新会话一体化外框启用时挂在外框顶边，避免双层叠加）以 30fps Canvas 绘制雪花粒子飘落与薄雪堆积，页面隐藏（`document.hidden`）或离开视口（`IntersectionObserver`）时自动暂停循环。`ComposerSnowfallFrost` 在输入框右上与左下内角绘制冰霜结晶、霜雾与微粒星尘并在 25 秒内渐显，随浅色/深色外观切换配色。两层画布均标记 `pointer-events-none` 与 `aria-hidden="true"`，不遮挡操作。
- 该效果属于用户主动开启的限定装饰开关；当前实现依据「下雪限定」开关、页面可见性与视口可见性启停，尚未与「减少动态效果」设置联动自动关闭，需要静默画面时可在外观设置中直接关闭该开关。

### 文件工作台与 Swarm 右侧面板交互

- **文件工作台**：右侧文件面板支持多 Tab 累加打开（单击目录树或搜索结果直接新增标签、中键后台打开、右键多选关闭菜单、Tab 拖拽重排及目录树激活/未保存/冲突/删除状态联动）、Markdown 分栏编辑与实时预览、划词浮窗（[FileSelectionMenu](../packages/workbench-tools/src/ui/file-directory/file-selection-menu.tsx) 经 Portal 渲染至 `document.body`，结合容器与视口边界自动防裁切，支持一键引用到主聊天、发给侧边聊天与复制）以及悬浮文内搜索栏（[FileFindBar](../packages/workbench-tools/src/ui/file-directory/file-find-bar.tsx)，`Cmd/Ctrl+F` 唤起，支持大小写/全词/正则/选区检索及右侧滚动条匹配刻度标尺）。详细功能与文件读写机制见 [文件工作台](files.md)。
- **Swarm 右侧面板**：成员页（[SwarmMembers](../packages/app-ui/src/panels/swarm-members.tsx)）按「协调者」、「活跃」与可折叠的「已停用」（包含已停止与已移除成员）分组并按状态优先级排序；存在活跃成员且团队未关闭时默认收起「已停用」组，搜索、跳转定位已停用成员、无活跃成员或团队已关闭时自动展开，顶栏「成员」计数聚焦协调者与活跃成员。消息板（[SwarmBoard](../packages/app-ui/src/panels/swarm-board.tsx)、[SwarmBoardPost](../packages/app-ui/src/panels/swarm-board-post.tsx) 与 [swarm-panel.css](../packages/app-ui/src/panels/swarm-panel.css)）使用 [MarkdownContent](../packages/conversation/src/ui/chat/content/markdown-content.tsx) 与 [markdown-cjk.ts](../packages/conversation/src/ui/chat/content/markdown-cjk.ts) 渲染帖子正文（兼容中/日/韩文紧邻标点的强调语法，同时保留 `#帖号` 跳转与 `@提及` 行内标记）；当底部浮动「回到最新」或「发帖」按钮显示时，帖子列表自动追加底部留白（`.swarm-board-list-padded`）防止遮挡末条消息。

## Git 分支切换

仅新会话可在输入框上方的项目选择区域，通过原有设置入口选择 Git 分支；已有对话不提供分支选择，顶栏不新增分支按钮。切换或新建 Git 分支原地完成，点击目标后立即收起菜单，只更新分支和工作区数据。保留会话身份、输入框实例、草稿与工具布局，不进入会话切换等待页。重复点击当前分支直接收起菜单，不发起切换。失败时重新打开菜单并在操作处显示原因，保留原输入。

Host 在切换前校验分支、工作区改动、任务与活动服务；同一工作目录的操作继续串行。空闲 Worker 退役后，下一次发送在同一会话中读取新分支的资源，不创建新聊天。创建 Worktree 仍进入对应工作目录的新对话。

## 新聊天草稿

同一 Host、同一窗口保留一份新聊天草稿。点击新聊天或选择其他项目时复用该草稿；进入历史会话后，显示该会话自己的输入，再返回新聊天时恢复原草稿。顶部新聊天采用当前会话的项目，项目旁入口采用指定项目。

文字与可序列化引用按窗口保存，刷新后恢复；附件只在窗口内保留。首次提交成功后消费对应草稿，失败保留内容，迟到响应不得覆盖后来输入的内容。不同 Host 和窗口的草稿独立。

同目标已就绪时重复点击不重新创建会话、不重播正文入场。新聊天内切项目保持编辑器节点，项目准备信息只在项目控件附近延迟出现；输入仍可编辑，发送等待目标就绪。运行时会话标识继续用于请求、权限、插件与工具归属，不使用编辑器身份替代。

## 动效参数

| 场景               | 默认效果                                        | 时长  |
| ------------------ | ----------------------------------------------- | ----- |
| 导航悬停、文字颜色 | 颜色过渡                                        | 120ms |
| 导航选中底色       | 透明度 0.4 → 1，缩放 0.94 → 1；图标位置不动     | 160ms |
| 平级页面、分类内容 | 透明度 0.65 → 1，不平移                         | 180ms |
| 动态文本替换       | 旧文字淡出、新文字淡入，共用所在位置            | 180ms |
| 拖拽重排 FLIP 让位 | 磁吸滑移（Tab 水平 / 侧栏垂直），松手落位 190ms | 200ms |
| 异步区域展开       | 网格行从 0fr 到 1fr，同时淡入                   | 240ms |
| 异步等待提示       | 延迟 160ms 后淡入；完成立即移除                 | 120ms |
| 已有会话就绪       | 淡入，最多上移 6px                              | 200ms |
| 新会话品牌图标     | 轻微倾斜后回正                                  | 280ms |

内容和选中底色使用 `cubic-bezier(0.22, 1, 0.36, 1)`。以 `opacity` 和 `transform` 为主，不对整页使用 `transition: all`、模糊或大幅缩放。不使用弹跳、连环错峰入场和循环装饰动画。已有侧栏开合继续使用自己的布局过渡。

系统开启 `prefers-reduced-motion: reduce` 或应用开启“减少动态效果”时，新接入的切换关闭动画，保留选中态、焦点和等待说明。切换过程中开启该选项也应立即停止动画。

## 实现入口与接入范围

- 页面顶栏复用 [PageHeader 和 PageHeaderNavigation](../packages/app-ui/src/layout/page-header.tsx)。顶栏高度、交通灯留白和导航按钮样式只在该文件维护。页面操作通过子组件组合，交互区域标记 `no-drag`。
- 一级导航：[use-navigation-motion.ts](../packages/app-ui/src/layout/use-navigation-motion.ts) 在聊天、定时任务、统一 `插件` 中心及外部插件页面之间切换时，对可见 `.content-frame` 的直接子内容做淡入；不改变导航状态和页面生命周期。
- 局部内容入场：[FadeContent](../packages/ui/src/components/fade-content.tsx) 使用 `.ui-content-enter`，用于右侧栏 Tab 和启动画面。仅在原本就需要挂载的新内容上使用；不要包裹已有页面后再通过更换 `key` 重播动画。
- [设置弹框](../packages/app-ui/src/settings/settings-page.tsx) 覆盖在当前工作区上，打开、切换分类和关闭均保留底层页面与导航历史。宽屏使用可搜索的分类侧栏，窄屏从顶部选择分类。分类标题立即显示，依赖配置的操作在读取完成后启用。
- 动态文字：[CrossfadeText](../packages/ui/src/components/crossfade-text.tsx) 将新值立即提交，旧文字仅作短暂的视觉过渡并从辅助技术中隐藏。有限的可能文案可以用 `reserve` 预留尺寸；输入框不替换实例、不为重播动效更换 `key`。
- 异步内容：[RevealContent](../packages/ui/src/components/reveal-content.tsx) 常驻容器，在 `ready` 变化时展开，例如服务商、技能、MCP 列表和用量图表。固定标题与操作放在容器外，后台刷新保持 `ready`，不反复收起；隐藏区域使用 `inert` 和 `aria-hidden`。系统或应用减少动态效果时直接切换。
- 首次等待提示：`.ui-loading-delayed` 在 [tokens.css](../packages/ui/src/tokens.css) 中维护，目前用于项目空列表读取提示和定时任务的懒加载提示。它只延迟视觉提示，不延迟请求和数据提交。
- 会话切换：[WorkspaceContent](../packages/app-ui/src/layout/workspace-content.tsx) 继续独立处理旧内容隔离、等待和会话入场，不改为一级导航动效。

新增或修改导航、Tab、面板及加载状态时，复用现有过渡入口和参数，保持页面状态。需要不同效果时，在对应需求中说明是哪种空间关系或状态变化，不仅因为“想加动画”另建一套实现。

## 资料空间

资料空间复用 `SidebarWorkspace`，全部、图像与中央图片详情进入同一导航历史。首次访问后保留页面实例；隐藏时向公共侧栏和数据入口透传 `visible={false}`，暂停快捷键与订阅，不重置其他页面共用的侧栏偏好。详情按 Host、服务与稳定图片 ID 定位，列表刷新与重排不改变当前目标。

中央详情嵌入 [ImagePreviewStage](../packages/conversation/src/ui/chat/content/image-viewer.tsx)，默认不自动抢焦点，不使用模态焦点锁。聊天中的 `ImageViewer` 继续保留原有 Dialog、关闭后的焦点返回与键盘行为。

创建图像与基于此图复用目标 Host 的新聊天草稿和唯一输入框。跨 Host 先经过离开守卫，再由对应控制器准备图片附件；准备完成后追加创作意图与附件，保留已有草稿。入口只预填，不自动提交，也不在导航时触发生图计费。切页、切 Host 或准备失败后，迟到请求不改写另一目标的输入。

## 界面说明与详情

- 操作通过可见文字或图标表达，图标按钮保留明确的 `aria-label`。禁用原因、输入限制和操作失败放在相关状态、控件旁或能够打开的原菜单中。
- 列表可以省略长标题。完整名称、路径、来源和准确时间可从详情、菜单或可见内容读取。会话和项目通过[会话栏菜单](../packages/conversation/src/ui/workspace/sidebar/sidebar-menus.tsx)查看详情，图表的精确读数通过点击、键盘或相邻内容读取。
- 可操作的预览复用 [Popover](../packages/ui/src/components/ui/popover.tsx) 的面板样式和焦点行为。所有 Popover 显式指定展开方向，关闭动画结束前保留虚拟 Anchor。页面与分组用标题表明层级，iframe 用 `title` 提供内容的无障碍名称。

## 链接与图像预览

正文中的图片、图像链接和用户／助手图片附件仅渲染纯圆角图像缩略图本身，不附加文件名文字、外层卡片底色、“查看图像”标题或折叠按钮，点击查看大图；多张用户图片附件自动切换为更紧凑的缩略图规格（`attachment-compact`）。仅 Agent Loop 工作过程中的图片保留折叠入口，包括过程文本、工具输出和生成图集；历史工作过程沿用相同规则。图片加载失败时仍保留原因和重试入口。实现见 [MessageImage](../packages/conversation/src/ui/chat/content/message-image.tsx)、[AttachmentPreview](../packages/conversation/src/ui/chat/content/attachment-preview.tsx) 和 [UserMessageAttachments](../packages/conversation/src/ui/chat/conversation/user-message-attachments.tsx)。

Markdown 文件标签页的图片读取器绑定该标签保存的会话，相对图片路径以文档所在目录为基准；切换当前聊天不改变已打开文件的读取目标。图片读取失败保留具体原因和重试入口，读取成功后可点击缩略图查看原图。

网页链接的「预览链接」按钮打开预览，正文链接直接访问网页。Host 读取公开 HTTPS 页面的 HTML 头部，读到头部结束即停止下载。头部上限为 1 MiB，整个请求最多等待 12 秒。最多跟随三次重定向，每一跳重新校验公开地址并固定连接地址，相对封面与图标按最终页面地址及 `<base>` 解析。成功结果缓存五分钟，失败可在预览中重试，重试时重新请求。

系统 DNS 全部返回代理 Fake-IP（`198.18.0.0/15`）时，仅内置网页预览使用固定 `1.1.1.1` 的 Cloudflare HTTPS DNS 查询原域名，再校验并固定到真实公开地址；不会放行 Fake-IP 或私网地址，不携带用户 Cookie、令牌或凭据。受限插件仍沿用原有网络权限、DNS 校验和完整响应大小限制。实现见 [link-preview.ts](../packages/host/src/link-preview.ts)、[link-preview-network.ts](../packages/host/src/link-preview-network.ts) 和 [LinkedFilePanel](../packages/app-ui/src/panels/linked-file-panel.tsx)。

## 检查方式

沿实际页面的用户路径检查以下行为，并记录操作、观察结果和失败输出：

1. 依次切换左侧菜单，再返回首页；外框和顶栏不闪，内容过渡结束后文字清晰，输入草稿仍在。
2. 连续快速点击不同入口；最终选中项与内容一致，没有动画队列、残留透明度或旧页面遮挡。
3. 分别检查快速加载、慢加载、后台刷新和失败；快速加载不闪等待图标，慢加载有状态说明，刷新保留已有列表，失败可重试。
4. 开启系统或应用减少动态效果，再切换；动画关闭，导航、焦点和状态反馈仍可用。
5. 用键盘切换并检查 Tab 焦点；隐藏的页面不可聚焦，无横向溢出。浅色、深色主题使用同一套参数。

代码修改仍按[日常验证](testing.md#日常验证)执行适用的静态检查，不新增或维护测试文件。真实页面检查只覆盖实际操作过的路径，不等于打包或发布验收。
