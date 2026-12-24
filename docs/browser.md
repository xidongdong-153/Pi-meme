---
description: 'Desktop 右侧工具面板内置浏览器、网页批注和本机浏览数据的使用与实现'
status: implemented
paths:
  - packages/browser/**
  - packages/contracts/src/browser.ts
  - packages/contracts/src/browser-agent.ts
  - packages/contracts/src/browser-annotations.ts
  - apps/desktop/src/main/browser/**
  - apps/desktop/src/preload/browser-guest.ts
  - apps/desktop/src/preload/browser-overlay.ts
---

# 内置浏览器

在单侧栏架构下，Desktop 的右侧工具面板提供统一的新标签页启动台。具备本机浏览器能力（`browserPlatform && onOpenWebPage`）时，新标签页顶部渲染 [BrowserOmnibox](../packages/browser/src/ui/browser-omnibox.tsx) 集成输入框（占位符「输入网址、搜索或打开工具」），可直接输入网址或搜索词原地打开网页，也可输入工具名打开内置工具与插件；下方展示「打开」工具卡片与「常访与最近」快捷站点。未提供本机浏览器能力时（如独立 Web），新标签页保留原有「查找工具和插件」搜索表单。

每个网页在右侧工具栏有独立标签（面板 ID 为 `builtin:browser:<tabId>`），加载中显示旋转状态，支持鼠标中键关闭与右键菜单。浏览器顶部提供前进与后退（支持长按或右键打开历史堆栈列表）、刷新与停止切换、加载进度条、协议与本机服务状态图标、地址与联想输入框、悬停链接预览、一键复制网址、缩放重置胶囊、活跃下载指示器与批注；查找、缩放、区域批注、后台常驻切换、历史与下载入口在「更多」菜单。错误页面显示居中卡片，支持重新加载或转到系统浏览器打开。网页可以与聊天分栏，也可以切换到现有完整视图。

网页按 Host 与聊天身份保存。同窗口切换聊天、收起工具区和刷新应用主界面时复用仍存活的网页实例，保留输入和页面状态。普通隐藏标签会先调用 `setVisible(false)` 再从主窗口 `contentView` 移除（防止 Electron 在导航期间给隐藏视图抢占原生焦点）；开启「后台常驻运行」或在 Agent 操作保活窗口期内（`agentKeepAliveUntil`，30 秒滑动窗口，带 `waitFor` 时延长至操作 deadline）的标签会关闭后台节流并停泊到主窗口可视区外的离屏坐标（`-20000, -20000`），在完整视图对话下也能保持动效帧推进。同一台电脑的网页共享独立的浏览器登录状态；浏览器配置不会随聊天切换到远端 Host。Web 可以显示已发送的网页批注，暂不提供原生网页视图。

主窗口缩放时即使 CSS 边界不变，[browser-panel.tsx](../packages/browser/src/ui/browser-panel.tsx) 也会监听 `window.devicePixelRatio` 变化以触发原生视图重新定位；展开菜单、地址栏联想或历史堆栈时冻结缩放预览（`freezePreview`），避免不截图的显隐更新使正在生成的预览失效。

## 地址栏联想

浏览器地址栏与新标签页输入框共用关联查询能力。输入文字后按优先级合并展示：默认直达项（访问网址或使用当前搜索引擎搜索；新标签页精确输入工具名时优先打开同名工具）、已打开网页标签切换、本地曾搜词（支持单条移除）、按访问频次与时间加权的本地历史记录，以及当前默认搜索引擎的在线补全建议（补全部分加粗显示）。

输入法合成期间不误触发提交；`↑`/`↓` 可在候选中切换，`Tab` 可将历史或补全词填回输入框，`Enter` 执行所选项目，`Esc` 首次收起下拉、再次按 `Esc` 还原当前网址并将焦点交回网页。输入词切换后即时清除上一轮未匹配的在线候选，避免误点旧建议。

本地地址（`localhost`、回环 IP）、完整 URL 与关闭搜索建议开关时不会发送外部联想请求。

## 查找与缩放

从「更多 → 在页面中查找」打开独立查找栏，地址栏保留。网页或浏览器工具栏获得焦点时，按 `Cmd+F`（Windows/Linux 为 `Ctrl+F`）也可打开。输入文字后显示当前匹配序号与总数；无结果时显示「无匹配」。按 `Enter` 查找下一项，`Shift+Enter` 查找上一项；`Esc` 或关闭按钮清除高亮并将焦点交回网页。页面导航后关闭查找栏。

「更多」菜单中的缩放按钮每次调整 10 个百分点，范围为 25% 至 300%；点击百分比恢复 100%。连续点击立即更新百分比，网页预览随后刷新；到达边界后禁用对应按钮。

macOS 上可在网页区域用触控板双指张开或合拢（`setVisualZoomLevelLimits(1, 3)`），在站点允许的范围内临时放大当前可见区域。缩放菜单的百分比表示网页排版缩放。

网页或浏览器工具栏获得焦点时，按 `Cmd+L`（Windows/Linux 为 `Ctrl+L`）选中完整网址。编辑地址时按 `Esc` 恢复当前网址；空地址不会触发导航。

## 网页批注

点击「批注」，再点击网页元素。浮动输入框填写评论，展开属性面板可查看采集到的元素样式，并选择元素截图、当前视口截图或不附截图。点击保存按钮或按 `Cmd+Enter`（Windows/Linux 为 `Ctrl+Enter`）加入聊天草稿。点击页面上的编号标记可编辑或删除已有批注。

「区域批注」通过拖动选框创建截图批注。普通元素、开放 Shadow DOM 和同源 iframe 支持元素采集；跨域 iframe、Canvas、封闭 Shadow DOM 和 PDF 使用截图方式提供上下文。

底部工具条支持拖动、框选区域、隐藏标记点、按住 `Space` 查看原始页面、丢弃批注、发送和退出。有未保存的批注时，「发送」先保存当前批注再调用聊天发送。退出批注模式、关闭网页标签不会删除已经加入聊天的批注。

输入框将网页批注收为「N 条批注」标签。点击标签可展开查看缩略图、元素标签和评论，并编辑或删除单条批注；标签上的关闭按钮移除当前草稿中的全部网页批注。已发送消息仍展示批注卡片。

批注记录网址、标题、采集时间、元素摘要、评论和可选截图。页面跳转后，批注仍是采集当时的快照；旧页面标记不会直接应用到新文档。元素截图裁剪到当前可见区域，不是整页长截图。

发送使用已有聊天提交入口。批注转换为结构化文字和 Pi 图片，随原生会话 JSONL 保存，严格按以下顺序序列化（详见 [image-attachment.ts](../packages/chat/src/ui/composer/image-attachment.ts)）：

`正文 → fileReferences → browserAnnotations → chat-attachments`

历史回看（[message-text.ts](../packages/chat/src/ui/model/message-text.ts)）、排队消息编辑（[restore-queued-input.ts](../packages/chat/src/ui/composer/restore-queued-input.ts)）与用户消息「撤销到此处」回填（[restore-user-message.ts](../packages/chat/src/ui/composer/restore-user-message.ts) 的 `restoreUserMessageDraft`）严格按逆序剥离：`chat-attachments → browserAnnotations → fileReferences`。远端会话接收图片内容，不接收本机截图路径。单独发送批注且无文字和文件引用时，会补充「请分析所附的网页批注。」作为消息正文。

存在尚未保存的浏览器草稿时，窗口关闭、存储维护与受控离开会通过 `browserUnstored` 守卫提示并阻止继续，见 [app.tsx](../packages/app-ui/src/app.tsx)。

## 设置与浏览数据

设置弹框（[settings-page.tsx](../packages/app-ui/src/settings/settings-page.tsx)）在「系统」分组提供「浏览器」条目。未提供 `browserPlatform` 的桌面/Web 弹框中仍可见该条目，但只展示不可用说明（已发送的网页批注仍可在聊天中查看）；移动端 Web 会按 `isMobileSettingsSectionAvailable('browser', showBrowser)` 隐藏该条目。

从浏览器「更多」菜单点击「历史记录」「下载记录」或快捷跳转清理弹窗时，[app.tsx](../packages/app-ui/src/app.tsx) 通过 `browserSettingsTarget`（`'general' | 'history' | 'downloads' | 'clear'`）定位对应子页；关闭设置弹框或切换至其他设置分组时自动复位为 `'general'`，避免下次打开停留在旧子页。

在「设置 → 系统 → 浏览器」管理以下选项（默认值见 [store.ts](../packages/browser/src/server/store.ts)）：

- 网页链接打开位置默认为系统浏览器（`links: 'external'`）；本地网址打开位置默认为内置浏览器（`localLinks: 'internal'`）。
- 默认搜索引擎为 Bing（`search: 'bing'`），可改为 Google 或 DuckDuckGo。
- 默认开启地址栏搜索建议（`searchSuggestions: true`），可关闭；本地地址与完整网址不会发送外部联想请求。
- 默认隐藏网址路径（`fullUrl: false`），编辑地址时显示完整 URL。
- 默认附带元素截图（`screenshots: 'element'`）；可改为 `viewport` 或 `none`，每条批注可单独调整。
- Desktop 进程重启后默认恢复网页地址与批注草稿（`restore: true`）；恢复的网页在选中时重新加载，不恢复未提交的网页表单。
- 下载位置默认是系统下载目录（`downloadDirectory: ''`），默认询问保存位置（`askDownload: true`）；关闭询问后，同名文件使用递增编号保存。
- 网站权限默认询问（`ask`），可按来源单独设置为 `allow` / `deny`（涵盖 `media`、`geolocation`、`clipboard-read`、`notifications`、`fullscreen`）。摄像头和麦克风还需要 macOS 的系统授权（用途说明声明在 [forge.config.ts](../apps/desktop/forge.config.ts)）。
- 完全权限下默认允许 Agent 使用 `browser.evaluate` 与 `browser.fetch`（无需单独开关）。

历史记录支持搜索、重新打开和删除。下载记录支持查看进度、取消、打开文件、在 Finder 显示和删除记录。清理缓存、Cookie/网站存储、历史和下载记录分别选择；清理历史记录会同步清空本地曾搜词记录。删除下载记录不删除文件；清理网站数据不删除聊天批注或应用认证。

## Agent 网页操作

Agent 可读当前会话的网页正文、控件、弹层和加载状态，也可检索元素、提取结构化字段，查看控制台与脱敏网络请求。树模式保留表头、行、单元格和网页提供的控件选中态。快照返回当前焦点及网页通过 `aria-activedescendant` 指定的活跃项。打开的弹层在树中呈现一次。`scope: "full"` 读取当前已挂载的 DOM。部分站点滚动后才挂载正文，`coverage.next` 给出继续读取的入口。

用 `browser.read` 的 `{mode: "article"}` 读取正文 Markdown。阅读模式会尝试带上相邻题头、署名、发布日期、标签和摘要，也可用 `root` 只读指定章节。输出保留链接、列表、代码块、表格和图片。用 `maxChars` 缩小单次返回，可将 `nextCursor` 作为下一次的 `cursor` 续读。

标签列表的 `selected` 对应会话面板选中的网页标签，`visible` 描述网页是否显示在面板内。工作区摘要提供 `selectedTabId`。客户端档案读取清单（`browserClientReadNames`，统一标为 `group: 'profile'`）与交互能力协商标志（`browserInteractionFeature = 'browser-interaction'`）分别定义在 [system-client-reads.ts](../packages/contracts/src/system-client-reads.ts) 和 [browser-agent.ts](../packages/contracts/src/browser-agent.ts)。

Agent 截图默认返回视口或元素的可见部分，按 1:1 CSS 像素输出。`fullPage: true` 截取整页，临时隐藏固定在视口上的控件，并把 sticky 元素放回文档流。`{target, fullElement: true}` 截取完整元素矩形。三种截图均保留滚动位置。视口截图的 `meta.rect` 与坐标输入共用视口坐标，长截图的 `meta.rect` 使用文档坐标，需减去 `meta.scroll` 后再判断是否进入 `meta.visibleRect`。`browser.setViewport` 可临时指定标签的宽高、像素比和移动布局。

打开网页后可从 `documentProgress` 查看导航阶段和已耗时，从 `contentState` 查看当时的主内容状态。`readAfter` 默认短暂等待内容 DOM 和浮层有限动画稳定。`contentSignals` 也会报告已捕获的后台请求等活动。站点有异步内容时，在 `waitFor` 中指定目标文字或控件，首屏下方的内容可用 `visible` 或 `attached` 等待。操作前后的可见 CSS 视口发生变化时，回执会附上 `viewportChange`。

完全权限下可操作鼠标、键盘、输入与粘贴、滚动、下拉选项、页内查找、选择文本，以及通过 Host `browserFiles` 桥接完成工作区内文件上传（`browser.upload`，单文件 ≤ 16 MiB、单次总计 ≤ 32 MiB、最多 10 个）与下载文件保存至工作区（`browser.downloads.saveToWorkspace`，≤ 16 MiB）。遇到固定栏遮挡时，可从错误中查看遮挡元素，再用 `browser.scrollIntoView` 将目标滚至视口中央。弹层可用 `browser.closeOverlay` 按 ID 关闭并核对结果。遇到登录、验证码、2FA 或网站权限确认时，调用 `browser.handOff` 切出该标签并发出 `agent-handoff` 提示，工具本身立即返回 `{ handedOff: true, tabId }`。网页操作绑定发起对话的 Desktop 和会话，工具栏显示操作状态和「接管」入口。参数、权限与超时边界见 [Host 内置工具](host-system-tools.md#desktop-网页)。

Desktop 中的 `localhost` 指当前电脑，远端开发服务需要可访问地址。

## 实现与存储

```mermaid
%%{init: {"theme": "dark"}}%%
flowchart TD
    UI[app-ui 标签与输入框] --> Adapter[PlatformAdapter.browser]
    Adapter --> Native[Electron 网页与可信浮层]
    Native --> Page[独立 Chromium Session]
    UI --> Local[本机 Host 浏览器存储]
    Native -->|元素快照| UI
    UI -->|文字与图片| Target[目标 Host 与 Pi 会话]
```

业务包是 [packages/browser](../packages/browser/)（内置模块 ID `@pi-meme/browser`，在 [builtin-modules.ts](../packages/host/src/builtin-modules.ts) 静态装配，在 [reserved.ts](../packages/plugin-sdk/src/reserved.ts) 预留）。平台契约在 [browser.ts](../packages/contracts/src/browser.ts)，Agent 契约在 [browser-agent.ts](../packages/contracts/src/browser-agent.ts)，Electron 接线在 [browser-runtime.ts](../apps/desktop/src/main/browser/browser-runtime.ts)、[browser-debugger.ts](../apps/desktop/src/main/browser/browser-debugger.ts)、[browser-agent-page.ts](../apps/desktop/src/main/browser/browser-agent-page.ts) 与 [browser-agent-article.ts](../apps/desktop/src/main/browser/browser-agent-article.ts)。

本机 Host 是浏览器业务数据的唯一写入者。模块目录 `runtime/state/modules/%40pi-meme%2Fbrowser/` 保存设置、权限、历史（含访问频次与站点图标）、最近曾搜词、下载记录和按聊天分片的工作区；截图以内容哈希单独保存，原子替换草稿后删除无引用图片。

Chromium 使用 `persist:pi-meme-browser-v1` 分区，其 Cookie、网站存储和缓存位于 Electron `userData` 的对应分区目录。在线搜索建议由 Electron 主进程通过该分区的 `fetch` 发起，自动复用浏览器网络与系统代理设置。该分区与应用认证用的内存 Session 分开，开发版与正式版继续使用不同 `userData`。Host 数据目录迁移会包含浏览器模块数据；Chromium 分区仍属于当前 Desktop。

评论框与工具条是可信原生视图，使用专用 [browser-overlay.ts](../apps/desktop/src/preload/browser-overlay.ts) preload；外部网页使用 [browser-guest.ts](../apps/desktop/src/preload/browser-guest.ts) preload，只连接有限的选取通道，不能调用 `piPlatform`、执行任意平台脚本或读取评论输入。两者均在 [forge.config.ts](../apps/desktop/forge.config.ts) 注册为独立 preload 构建入口。平台 IPC 校验主窗口、主框架、来源和网页文档代次。Host 的 `/api/rpc` 对所有 `browser:*` 方法仅接受本机来源（非本机返回 HTTP 403「内置浏览器仅允许在本机服务调用」，见 [transport-app.ts](../packages/host/src/transport-app.ts)）。

## 验证

保留的测试框架见[测试](testing.md)。聊天隔离、批注与图片保存、消息往返、异步切换、保存失败恢复、IPC 来源和站点权限，以及原生视图定位、浮层焦点、系统授权与网站兼容性需要 Desktop 开发态人工验证。
