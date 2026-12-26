# v0.2.0

简化界面为单常驻左侧栏，整合新聊天、定时任务、插件中心、项目与会话列表和底部设置，移除最左侧 AppRail、独立项目页与会话树面板。定时任务重构为居中全页视图并支持「用对话创建」（新增只读 schedules.draftFromPrompt 接口），插件、技能与规则和 MCP 服务整合为可搜索可折叠的「插件」中心，设置弹窗精简至 12 项。统一默认暗色主题与全局 4px 间距层级，减少冗余边框并优化冷启动首帧，接入零闪烁主题预读、四段启动淡入与桌面并行启动。同步重新设计 README 与产品截图。

收敛工作区目录架构并重构 Headless 插件体系，将 packages/ 从 38 个子包整合至 13 个高内聚包，插件基础设施归口至 plugins/core（@pi-meme/plugins）。支持 @pi-meme/plugins/sdk/plugin 的 definePlugin/defineTool、原生 Pi Headless 扩展与声明式资源插件（themes、skills、assets），落地统一 CapabilityUnit 注入与 TUI 能力分级过滤（强交互 Fail-fast，被动注册默认告警忽略且支持 strictHeadless）。

还原并全面升级右侧面板内置浏览器与网页批注，新增多配置分区隔离、密文密码库、书签与密码管理界面、QuickJS 沙箱 browser_run 编排及提示词渐进式披露。补充右侧标签受控标记、任务期间持续锁定、浏览器交接独立续接通道、输入框 @ 网页标签引用、右上角悬浮页内查找，以及 Agent 遮罩层呼吸光与弧线操作光标动效；修复常访与最近卡片超长链接撑开布局与参数暴露问题。

升级文件工作台为多 Tab 管理与沉浸式 Markdown 阅读，支持 Tab 拖拽排序、左右双编辑器组拆分对照、目录树联动与右键关闭、文件增删改和快速打开。新增工作区文件监听推送、脏冲突 Diff 对比、Markdown 任务勾选写回、安全 HTML 与媒体渲染、AI 划词联动及 VS Code 风格悬浮 Cmd+F 查找。升级代码高亮渲染并支持外观代码配色混搭，支持文件选中多标签引用并在输入框以行内标签展示（仅显示文件名），优化已删缓存留存与布局对齐。

优化聊天、侧栏与 Swarm 体验：将用户消息编辑重构为撤销并支持按需回退多轮文件更改；统一输入框与正文排版并实现双端一致的无底色行内实体渲染，附件区改为紧凑单行卡片与彩色类型徽章，会话图片仅渲染图像，输入框调整柔和聚焦高亮并新增下雪限定外观效果。侧栏升级磁吸拖拽排序，按主会话独立管理侧栏临时会话并保留 Tab，统一侧聊输入框宽度。Swarm 优化消息板 Markdown 与 CJK 强调及防遮挡布局，收敛交互至 Swarm UI 并隔离主会话后台同步回复，成员按活跃与已退休分组，适配主题色与半透明主题并修复 GIF 调色板解析。

注意：本版包含多项破坏性变更。旧版 @pi-meme/plugin-{sdk,runtime,devkit}、@earendil-works/chord、trusted/restricted 双轨子进程沙箱、外部浏览器 UI 插槽/业务页及 plugins/theme-landscape 已移除，不提供向后兼容与旧插件状态迁移，外部插件需按 @pi-meme/plugins/sdk/plugin 或原生 Pi Headless 扩展格式重新接入。packages/ 移除 23 个旧细粒度子包名（包括 @pi-meme/pi-adapter、@pi-meme/sandbox-{macos,linux,windows} 与 @pi-meme/windows-native）。移除电脑操作功能（computer-use 能力、所有 computer.* 系统操作、system:pending RPC 与 PlatformAdapter.computer）、资料空间（materials、imageLibrary、images.* 系统工具及 POST /api/images/upload）、独立项目页路由、会话树面板以及侧边聊天与临时会话的 Swarm 支持。内部 RPC pi:edit-and-prompt 与 ChatBridge.editAndPrompt 已移除，改为 pi:preview-undo 与 pi:undo-message。Desktop 与远程 Host 请同步升级。
