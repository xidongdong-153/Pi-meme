---
description: '文件工作台的多 Tab 与左右双编辑器组对照、目录树与文件增删改、代码高亮与文内搜索、Markdown 预览、工作区监听冲突对比与 AI 划词引用'
status: implemented
paths:
  - 'packages/workbench-tools/src/**'
  - 'packages/contracts/src/file-references.ts'
  - 'packages/host/src/workspace-files.ts'
  - 'packages/host/src/workspace-file-watcher.ts'
  - 'packages/app-ui/src/panels/files-panel-host.tsx'
  - 'packages/app-ui/src/panels/linked-file-panel.tsx'
  - 'packages/app-ui/src/panels/workspace-file-path.ts'
  - 'packages/ui/src/lib/markdown-html.ts'
  - 'packages/ui/src/lib/shiki-worker.ts'
  - 'packages/ui/src/lib/shiki-worker-client.ts'
  - 'packages/ui/src/lib/use-reorderable-tabs.ts'
  - 'packages/conversation/src/ui/chat/composer/editor-file-ref-tokens.ts'
---

# 文件工作台

文件工作台是内置工具面板 `builtin:files`（`location: 'right'`、`scope: 'session'`），在 Desktop、Web 与远程 Host 下共用同一套 [HostApi](host-api.md) 读写工作区文件。所有读写、搜索与监听操作均绑定显式 `WorkspaceRef`（`SessionRef` 或 `ProjectRef`），按 Host 与工作目录隔离，不把远端路径交给本机文件选择器。

## 入口与多 Tab 工作台

右侧工具栏打开“文件”即挂载 [FilesPanelHost](../packages/app-ui/src/panels/files-panel-host.tsx) 与 [FilesPanel](../packages/workbench-tools/src/ui/file-directory/files-panel.tsx)。在聊天或 Markdown 中点击文件链接时，[workspace-file-path.ts](../packages/app-ui/src/panels/workspace-file-path.ts) 会校验路径是否位于当前会话工作区内：工作区内路径自动切到 `builtin:files` 打开或激活对应标签页，并跳转到指定行号或 `#hash` 锚点；工作区外路径则在只读的独立 [LinkedFilePanel](../packages/app-ui/src/panels/linked-file-panel.tsx) 中预览（同样支持 Markdown/源码切换、图片预览与 `Mod+F` 文内查找）。

顶栏面包屑（[file-breadcrumb.tsx](../packages/workbench-tools/src/ui/file-directory/file-breadcrumb.tsx)）提供目录显隐切换、历史前进/后退（`Alt+←` / `Alt+→`，按组独立、每组最多保留 50 条）、Markdown 视图切换（预览 / 并排 / 编辑；其中「并排」为单文件内部源码与预览对照，对应枚举值仍为 `'split'`）、大纲开关、文内查找、刷新以及整篇文档引用、跨组操作与复制路径菜单；完整视图切换统一由会话顶栏按钮或 `Mod+Shift+F` 提供。面板宽度小于 `640px` 或处于移动端时，目录树自动折叠为抽屉；宽度达到 `920px` 且非移动端时，Markdown 大纲以固定侧栏展示，窄宽度下改用浮层。

多 Tab 与编辑器组状态由 [FileStore](../packages/workbench-tools/src/ui/file-directory/file-store.ts)、[FileTabBar](../packages/workbench-tools/src/ui/file-directory/file-tab-bar.tsx) 与 [file-workspace-storage.ts](../packages/workbench-tools/src/ui/file-directory/file-workspace-storage.ts) 管理：

- **点击即开独立标签**：不存在隐式预览槽（旧持久化数据中的 `pinned: false` 会归一化为普通标签），全局文档缓冲池最多同时保留 `24` 个不同路径、记录最近 `8` 个路径。同名文件自动补充父目录消歧，未保存标签显示圆点，磁盘已删除文件以删除线标识。
- **缓存与持久化**：正文内容对已保存的在线干净标签执行有界 LRU 缓存（文本按 `12 MiB` 字节预算、非活动干净图片最多保留 `6` 份；未保存脏标签与磁盘已删除缓存标签永不逐出，仅保留内存缓存而不落盘正文）。标签列表、左右编辑器组（`groups`）、活动组（`activeGroupId`）、分屏比例（`splitRatio`）、各组激活路径与视图模式（`preview` / `edit`；单组内部并排为 `split`）、滚动位置、展开目录、目录树宽度（`140–420px`，默认 `220px`）与显隐状态按 `WorkspaceRef` 持久化到 `localStorage`（前缀 `pi-meme:file-workspace:`，同时双写旧版 `tabs` / `activePath` 字段供旧客户端回退读取），并在会话 ID 迁移或删除时同步清理。
- **关闭与右键菜单**：支持中键关闭、关闭按钮及 `Enter`/`Space`/`ArrowLeft`/`ArrowRight` 键盘切换；存在未保存修改时弹出关闭确认（双开同一文件时，只有该路径在所有组均不再被引用才触发未保存确认），避免丢失内容。标签右键菜单提供关闭系列操作、跨组移动/副本打开、**在目录中定位**、复制路径及外部应用打开。右侧下拉列表可快速切换当前组已打开标签。有意不绑定 `Mod+W`，避免误关浏览器或桌面窗口。
- **拖拽重排**：文件标签栏复用 [useReorderableTabs](../packages/ui/src/lib/use-reorderable-tabs.ts) 支持指针拖拽重排、边界自动滚动、`Ctrl+Shift+ArrowLeft/Right/Home/End` 键盘重排与 `Escape` 取消；跨组移动通过右键菜单、面包屑「更多文档操作」或标签聚焦时的跨组快捷键完成：左组按向右、右组按向左（Mac `⌘⇧←/→`、Win/Linux `Ctrl+Alt+Shift+ArrowLeft/Right`，避免与非 Mac 组内重排快捷键冲突）。

## 左右双编辑器组对照

在 `builtin:files` 中可将目录树右侧的工作区拆成最多 **左右两个独立编辑器组**（[file-group-pane.tsx](../packages/workbench-tools/src/ui/file-directory/file-group-pane.tsx) 与 [preview-group-split.tsx](../packages/workbench-tools/src/ui/file-directory/preview-group-split.tsx)），共享同一棵目录树与同一份 `FileStore` 文档缓冲池。独立 `builtin:file:<json>`（`LinkedFilePanel`）与移动端抽屉保持单组。

- **入口**：
  - 单组时 `FileTabBar` 右端（`N⌄` 下拉左侧）显示「向右拆分」图标按钮，或按 `Mod+\`（Mac `⌘\`、Win/Linux `Ctrl+\`）；拆分后该主按钮隐藏，再按 `Mod+\` 在左右组间切换活动组。
  - 目录树右键文件提供「在右侧打开」（未拆分时先拆分）与「在另一组打开」；按住 `Alt` 点击目录树文件在右侧打开。
  - 聊天中的文件链接（`markdown-link.tsx` 与已发送消息引用标签）按住 `Alt` 点击或右键选择「在右侧组打开」，在另一组打开，便于左右对照；普通点击在当前活动组打开（即使另一组已打开同一路径，也各自保留自己的 Tab）。
  - 标签右键与面包屑「…」菜单提供「移至左/右侧组」（Move，保留原实例的撤销栈与滚动）和「在左/右侧组打开副本」（Copy，新实例，共享文档草稿）；双组时右组菜单提供「合并到左侧」与「关闭本组」。
- **共享文档池与实例隔离**：
  - 状态分两层：`state.tabs` 为按 `path` 唯一的共享文档缓冲（`draft`/`saved`/`preview`/`loadId` 等），`state.groups` 保存每组各自的标签引用（`instanceId`、组内 `viewMode`、独立 `scrollTop`、行跳转序号与组内历史栈）。
  - 编辑器 `cacheKey` 为 `${rootId}:${instanceId}`：`instanceId` 在创建与 Copy 时新生成，Move 与合并保留时不变，因此 Move 不丢撤销历史，而左右双开同一文件拥有各自独立的光标、滚动与撤销栈；在一侧编辑正文会实时同步到另一侧草稿（Markdown 预览通过 `useDeferredValue` 降低输入阻塞）。
  - 文件外部变更与窗口聚焦刷新覆盖两组当前激活的全部路径，LRU 与关闭守卫按全局引用计算，不会因一侧关闭而逐出另一侧仍在使用的编辑器状态。
- **宽度阈值与折叠**：
  - 主动拆分时，若预览区可用宽度（面板宽减去展开的目录树宽）不足 `480px`，优先请求外层右侧栏自动加宽（上限受窗口宽度约束，最大 `1200px`）；等待加宽后仍不足则拒绝拆分并提示「面板宽度过窄…」。
  - 已拆分后窗口或侧栏变窄，可用宽度低于 `380px` 时临时折叠为单组显示当前活动组（另一组 DOM 以 `hidden + inert` 保留状态），并显示顶部切换按钮；拉宽恢复到 `480px` 及以上自动还原双列。
  - 分隔条支持指针拖动（松手提交比例并持久化）、双击恢复 `0.5`、`ArrowLeft`/`ArrowRight` 每次调整 `2%`（按住 `Shift` 调整 `10%`）。
- **合并与关闭规则**：
  - 「合并到左侧」：右组标签按序并入左组末尾并按 `path` 去重（左组原有实例原位保留，右组独有条目连同其实例原样并入），激活右组原活动文件，**不弹未保存确认、不丢草稿**。
  - 「关闭本组」：关闭右组全部标签回到左组，仅对被全局不再引用且未保存的 dirty 文件汇总弹一次确认。
  - 右组最后一个标签被关闭时自动收起右组；左组被关空而右组非空时，右组自动提升为唯一左组（`instanceId` 不变）。
  - 快捷键：`Mod+\` 拆分/切换组，`Mod+Alt+←/→` 或 `F6` 切换活动组；组内后退/前进仍为 `Alt+←/→`。

## 目录树与文件增删改

侧栏采用两行顶栏设计：第一行显示“目录”标题与快捷图标（**在目录中定位当前文件**、**折叠全部目录**、**新建文件**、**新建文件夹**、**刷新**）；第二行为工作区文件名搜索框，调用 Host `files.search`（1–200 字符，跳过 `.git` 与 `node_modules`，每页最多扫描 2000 项、返回 100 条并按游标翻页，60 秒超时清理）。

目录树与多 Tab 状态双向联动：切换活动标签时自动展开祖先目录并高亮定位，文件节点与祖先目录同步标记已打开、未保存、外部冲突与磁盘已删除状态。目录树与空白区域右键菜单由 [file-path-menu.tsx](../packages/workbench-tools/src/ui/file-directory/file-path-menu.tsx) 提供，支持新建文件/文件夹、重命名、删除、关闭对应标签、在右侧/另一组打开（文件节点）、复制相对/绝对路径及本地外部打开。增删改与监听入口按 Host 声明的 `capabilities().fileOperations`（`preview`、`search`、`write`、`create`、`rename`、`delete`、`watch`）按需启用。

Host 侧文件操作实现见 [workspace-files.ts](../packages/host/src/workspace-files.ts)，完整接口定义见 [HostApi](host-api.md)：

| 项目           | 约束与实现                                                                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 路径与安全     | 规范化 `realpath` 并校验位于工作区且通过 `assertPublicHostPath`，禁止符号链接逃逸，禁止创建、重命名或删除 `.git` 根目录                                |
| 预览与列表上限 | 文本预览与写入上限 `1 MiB`（拒绝 NUL 字节与无效 UTF-8），图片预览上限 `8 MiB`（可生成缩略图），单目录列表上限 `10000` 项                               |
| 写入与并发     | 按规范路径串行加锁，基于内容 SHA-256 `revision` 做乐观并发校验；写入同目录临时文件 `.pi-meme-<uuid>.tmp` 后原子重命名，保留原有 UTF-8 BOM 与 CRLF 换行 |
| 删除保护       | 非空目录未传 `recursive: true` 时拒绝删除，UI 侧弹出明确递归删除确认                                                                                   |

## 编辑、代码高亮、文内搜索与快速打开

### 编辑器与代码高亮

代码与源码编辑由 [FileEditor](../packages/workbench-tools/src/ui/file-directory/file-editor.tsx) 基于 CodeMirror 6 实现。单个实例复用唯一 `EditorView` 与 LRU `EditorState` 缓存（最多 `24` 份），切换标签时保留撤销栈与滚动位置；只读与可编辑状态通过 `Compartment` 原地切换而不重建视图。编辑器支持 `Mod+S` 保存（携带 `idempotencyKey`）、行/列跳转与 `1200ms` 定位闪烁高亮；Markdown 在可写且宽屏非移动端环境下支持源码与预览并排的 `split` 分栏模式。

语法高亮采用 [shiki-cm-extension.ts](../packages/workbench-tools/src/ui/file-directory/shiki-cm-extension.ts) 与同源 Shiki v4 ES Module Web Worker（[shiki-worker.ts](../packages/ui/src/lib/shiki-worker.ts)、[shiki-worker-client.ts](../packages/ui/src/lib/shiki-worker-client.ts)）协同渲染，完整配色与架构说明见 [配置与快捷键](configuration.md) 与 [开发指南](development.md)：

- **Lezer 兜底与异步精染**：首屏先用匹配当前代码配色的 Lezer `HighlightStyle` 即时着彩；Worker 按需懒加载单门语言与当前代码配色（`shiki/core` + Oniguruma），按视口范围（上下 `100` 行 overscan）零拷贝回传 Style Interning 后的 Transferable 偏移三元组（`[colStart, colEnd, styleId]`），就绪后无缝接管高亮。主线程维护 `24` 份 L1 缓存（编辑防抖 `100ms`、滚动防抖 `24ms`），Worker 维护最多 `32` 份文档的 `200` 行 `GrammarState` 检查点，超过 `1500` 行的大文件启用 `30` 行乐观视口预热，并限制单行 `4000` 字符与单次 `500ms` 词法预算。
- **超长行与压缩文件熔断**：检测到不足 `5` 行且体积超过 `64 KiB`，或抽样前 `20` 行最大行长超 `4000` / 平均行长超 `500` 字符时，静默暂停 Shiki 精染并保持匹配当前配色的 Lezer 高亮兜底以保证流畅，不展示顶部提示横幅。
- **缩进参考线**：[indent-guides-extension.ts](../packages/workbench-tools/src/ui/file-directory/indent-guides-extension.ts) 采样前 `120` 行非空行自动识别 2/4 空格或 Tab 步长，用 `Decoration.line` 背景渐变绘制 `1px` 缩进线（最多 `24` 级）并高亮光标所在作用域，不插入额外 DOM 节点。

### 文内搜索与快速打开

按 `Mod+F` 在文本标签页打开 VS Code 风格悬浮搜索栏（[file-find-bar.tsx](../packages/workbench-tools/src/ui/file-directory/file-find-bar.tsx)、[use-file-find.ts](../packages/workbench-tools/src/ui/file-directory/use-file-find.ts)、[file-search-engine.ts](../packages/workbench-tools/src/ui/file-directory/file-search-engine.ts)）；在非文本标签页聚焦目录搜索框。

- **查找选项与快捷键**：打开时自动以单行短选区填充搜索词，多行选区自动启用选区查找。支持区分大小写（`⌥⌘C` / `Alt+C`）、全字匹配（`⌥⌘W` / `Alt+W`，遵循 Unicode 词边界）、正则表达式（`⌥⌘R` / `Alt+R`）与在选区中查找（`⌥⌘L` / `Alt+L`）；按 `Enter` / `Shift+Enter`、`Mod+G` / `Shift+Mod+G` 或 `F3` / `Shift+F3` 跳转上下匹配项，`Escape` 关闭并恢复编辑器折叠光标（避免误触发划词菜单）。输入法合成期间不触发快捷键；按正文长度自适应防抖（`≤100 KB` 为 `40ms`，超过为 `140ms`）。
- **双模式适配**：代码/编辑模式下走 [cm-find-extension.ts](../packages/workbench-tools/src/ui/file-directory/cm-find-extension.ts)（上限 `9999` 处匹配、`50ms` 时间预算），并在右侧滚动槽叠加 [FindOverviewRuler](../packages/workbench-tools/src/ui/file-directory/find-overview-ruler.tsx) 标尺；Markdown 预览模式下走 [dom-find-adapter.ts](../packages/workbench-tools/src/ui/file-directory/dom-find-adapter.ts)（上限 `2000` 处、`50ms` 预算），使用浏览器 CSS Custom Highlight API（`CSS.highlights`）按组件所有权隔离高亮，防止多面板相互覆盖。
- **快速打开**：在工作台内按 `Mod+P` 打开 [FileQuickOpen](../packages/workbench-tools/src/ui/file-directory/file-quick-open.tsx)，合并当前已打开标签、最近打开路径与 Host `files.search` 结果，支持子序列模糊匹配与 `ArrowUp`/`ArrowDown`/`Enter` 键盘选择。

## 沉浸式 Markdown 预览、安全渲染与任务写回

`.md` / `.markdown` / `.mdx` 文件默认进入沉浸式预览（[file-markdown.tsx](../packages/workbench-tools/src/ui/file-directory/file-markdown.tsx)、[file-markdown-blocks.tsx](../packages/workbench-tools/src/ui/file-directory/file-markdown-blocks.tsx)、[file-outline.tsx](../packages/workbench-tools/src/ui/file-directory/file-outline.tsx)、[markdown-utils.ts](../packages/workbench-tools/src/ui/file-directory/markdown-utils.ts)），支持 YAML Frontmatter 卡片、GitHub Alerts（`NOTE`、`TIP`、`IMPORTANT`、`WARNING`、`CAUTION`）、GFM 表格（经 [markdown-table-layout.ts](../packages/ui/src/lib/markdown-table-layout.ts) 区分布局表与数据表）、KaTeX 数学公式、Mermaid 图表、Shiki 代码块、标题大纲跟踪，以及文内 `#anchor` 与工作区相对路径 Markdown 链接跳转。

安全 HTML 与媒体渲染复用 `packages/ui` 共享的 [markdown-html.ts](../packages/ui/src/lib/markdown-html.ts) 管线（`rehype-raw` → 白名单 `rehype-sanitize` → 后置 `rehype-katex` 与表格布局插件，详见 [开发指南](development.md)）：

- **安全清洗与防 DOM Clobbering**：剥离 `script`、`style`、`iframe`、`object`、`embed`、`svg`、`math`、`canvas` 等危险或嵌入式标签；为标题与锚点 `id` 统一加 `user-content-` 前缀并在跳转匹配时剥离还原。
- **排版、徽章与尺寸**：保留安全的 `align`、`valign`、`dir` 属性与像素/百分比尺寸（`parseMediaDimensions`）；行内并排图片与链接内的徽章通过 `MarkdownInlineRowContext` 与 `MarkdownInsideAnchorContext` 自动去除外框并排展示。
- **工作区与外部媒体**：工作区相对路径图片经 Host `files.preview` 异步读取并缓存于 `imageCache`，点击打开 `ImageViewer` 灯箱；`<picture>` 会结合当前应用明暗外观匹配 `<source media="(prefers-color-scheme: ...)">`；外部 `https:`（及规范化升级的 `http:`）图片与 `<video>`/`<audio>` 可直接渲染并在加载失败时提供重试卡片；工作区本地 `<video>`/`<audio>` 当前以信息卡片提示暂不支持内联播放，无效或被拦截协议直接阻断。
- **任务列表勾选写回**：预览态点击 GFM 任务复选框时，`toggleMarkdownTaskAtLine` 仅翻转对应 1-based 源码行的勾选标记。若标签已存在本地未保存修改（如分栏编辑中），仅更新内存草稿；若为干净且可写标签，则乐观更新并立即以当前 `revision` 与 `idempotencyKey` 调用 `files.write` 持久化，失败时自动回滚（保存中、磁盘已删除或存在外部冲突时禁用写回）。

## 工作区监听与脏冲突 Diff

[FilesPanelHost](../packages/app-ui/src/panels/files-panel-host.tsx) 结合四种时机保持工作台与磁盘同步：切回 `builtin:files` 可见态、窗口聚焦或页面回到前台（`250ms` 去重）、当前会话 `executionPhase` 从 `running` 转为 `idle`，以及面板可见期间建立的实时文件监听订阅（仅在 Host 支持 `watch` 时启用，隐藏、卸载或切换会话时立即取消订阅；旧 Host 或网络异常时静默退回前三种校验）。

Host 侧 [workspace-file-watcher.ts](../packages/host/src/workspace-file-watcher.ts) 按规范 `cwd` 复用原生 `fs.watch(..., { recursive: true })`（不支持递归的平台降级为非递归监听），过滤 `.git`、`node_modules`、`dist`、`.vite`、`out`、`.vitest`、`.next`、`.turbo` 及原子写入临时文件（`.pi-meme-*.tmp`）；变更事件默认 `200ms` 防抖合批，单批超过 `64` 条路径或系统未返回文件名时合并为 `overflow: true` 推送 `files` 控制事件，并在客户端断开时自动释放其全部监听。

收到外部变更后，[FileStore](../packages/workbench-tools/src/ui/file-directory/file-store.ts) 静默刷新受影响的已展开目录，将非活动有缓存标签仅标记 `needsReload` 延迟校验而不清空缓存，对当前活动的干净标签保留滚动位置静默原地重载（不弹“已更新”横幅）。若已打开文件在磁盘被删除，有内存缓存的标签静默标为 `deletedOnDisk`（清除外部冲突横幅）并继续保留正文、图片与编辑器缓存供阅读与自由切换，干净标签原地只读、由用户自行关闭，脏标签支持通过 `files.create` 保存重建文件；无内存缓存的失效恢复标签或未打开的已删路径遇 `ENOENT` 时静默收敛，不报错、不阻断当前标签切换。若脏标签与磁盘 `revision` 分叉（或保存时命中外部修改冲突），本地草稿不会被覆盖，标签进入外部冲突状态。用户可打开 [FileConflictDiffDialog](../packages/workbench-tools/src/ui/file-directory/file-conflict-diff.tsx) 查看磁盘版本与本地修改的行级 Diff（前后缀裁剪 + 上限 `400,000` 格的 LCS 对比与大文件线性兜底，配合 Shiki 当前代码配色高亮），并选择**采用磁盘版本（丢弃本地）**或**保留本地修改**（接纳最新磁盘 `revision` 以便后续正常保存）。

## AI 划词与多标签引用

工作台支持将代码片段、Markdown 选区或整篇文档作为结构化引用直接送入主聊天输入框或桌面端侧边聊天：

- **划词浮动菜单**：[FileSelectionMenu](../packages/workbench-tools/src/ui/file-directory/file-selection-menu.tsx) 通过 `createPortal` 渲染于代码编辑器与 Markdown 预览之上（`200ms` 防抖，按视口 `8px` 边距防裁切夹紧；选区滚出容器自动隐藏，指针拖选期间不闪烁；按 `Escape` 或与查找栏、行号引用槽交互时自动让位）。提供**引用到输入框**（单选区显示 `#L起始-L结束`，多光标显示 `N 处`）、**发给侧边聊天**（桌面端）与**复制选中文本**。
- **行号槽快捷引用与整篇操作**：代码编辑器在可引用场景挂载 `+` 快捷引用槽（[file-editor.tsx](../packages/workbench-tools/src/ui/file-directory/file-editor.tsx)）：点击单行 `+` 引用该行（若位于当前选区内则引用整个选区），`Shift+点击` 引用自上次点击行至当前行的连续区间；已在输入框中引用的行区会在编辑器内保持高亮提示。面包屑“更多文档操作”菜单另提供整篇文档的引用与发给侧边聊天。
- **多标签引用契约与双向跳回**：契约定义见 [file-references.ts](../packages/contracts/src/file-references.ts)。每条 `FileCodeReference` 绑定 `root`（`WorkspaceRef`）、`path`、`pathScope`（`workspace` / `linked`）、`source`（`code` / `markdown` / `diff` / `file`）、可选行范围/`headingId`/`side`、选区快照 `snippet`（单条上限 `8 KiB` / `200` 行，行内预览上限 `20` 行）、`revision`、`dirty` 标记与客户端 UUID `id`。单次草稿最多携带 `32` 条引用；持久化到 `localStorage` 时将 `snippet` 总预算压缩在 `32 KiB` 内并优先保留未保存缓冲。引用在输入框中通过 [editor-file-ref-tokens.ts](../packages/conversation/src/ui/chat/composer/editor-file-ref-tokens.ts) 渲染为行内不可编辑标签，发送时序列化为消息末尾的 `代码引用（请按需读取）：` JSON 块（总上限 `512 KiB`）；已发送用户消息在 [user-message-content.tsx](../packages/conversation/src/ui/chat/conversation/user-message-content.tsx) 中还原为可点击标签，点击即可直接跳回工作台对应文件、行范围或标题锚点，完整会话实体流转见 [会话与协作](sessions.md)。

## 相关文档

- [HostApi](host-api.md)：`files.*` 命名空间、`fileOperations` 能力声明与 `files` 控制事件契约
- [配置与快捷键](configuration.md)：代码高亮配色混搭（`lightCodeTheme` / `darkCodeTheme`）与快捷键总览
- [开发指南](development.md)：共享 Shiki v4 Web Worker 高亮引擎与安全富文档 Markdown 管线约定
- [UI 体验与动效](ui-experience.md)：工具面板交互、标签拖拽重排与减少动态效果规范
- [会话与协作](sessions.md)：输入框与已发送消息中的文件引用标签及行内实体流转
- [架构](architecture.md)：工作区文件监听服务、Worker 托管与包边界
