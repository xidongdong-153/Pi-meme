# v0.1.18

启用 v3 存储布局，默认数据根改为 ~/.pi/meme，分离配置与凭据并支持多源技能。移除旧布局自动迁移、原生 Pi 导入向导以及旧数据根的控制状态、请求和协作导入器。

Desktop 新增一级「浏览器」工作台：支持本机多档案独立持久分区、标签固定与关闭恢复、书签目录与 Chrome HTML 导入，以及按档案的历史、搜索、下载和网站权限，重启后恢复上次档案与选中页。Agent 网页操作改用任务身份，browser.open 默认后台打开，新增 browser.taskStatus 与 browser.finishTask，browser.handOff 等待用户明确交还；受控前台网页叠加原生遮罩、动作光标和控制栏，人工接管期间暂停协作档案浏览器工具。同步修复主窗口缩放后内置浏览器偏移与超出容器的问题。

Pi SDK 升级至 1.10.0。pi-runtime 改为按需加载工具、技能和 Swarm，并支持长结果续读；按模型能力调整工具声明，保留聊天原文，并按会话、分支、权限和任务模式校验续读引用。Codemode 统一模型指南读取与分发，修复打包缺失与路径错误。Host 新增项目规则与技能审计及每周只读报告。

Swarm 按交付结果组织蜂巢并支持等待中续派、恢复摘要和中断任务单项重试，移除成员并发与在列人数上限，保留成员对话在新增工具时的手动展开状态。聊天侧重做任务进度界面（5 态步骤与汇总头），分离任务控制与消息提交并支持编辑重发 Swarm 消息，增量渲染会话活动并按需加载详情和图片缩略图，紧凑显示变更卡片并省略长路径中段。文件面板补全 Markdown 渲染（KaTeX 公式、Mermaid 图表、GitHub Alerts、Frontmatter 卡片、TOC 大纲、工作区相对路径图片与链接跳转）和常见文件语法高亮。代码块语法高亮扩充至百余种语言并支持别名归一与按需动态加载，Markdown 表格按内容分配列宽并自动换行，Git 差异高亮跟随应用浅色/深色外观。

移除记忆存储与自动学习限额，同时改进记忆失效原因区分、失效快照自动刷新与停止任务误报问题。另修复新会话首条消息接纳顺序、定时任务模型字段限定、同标签页连接冲突、上下文用量估算、关闭临时侧聊访问失效会话、侧栏图标对齐与输入框引用展示等问题。

注意：本版包含多项不兼容变更。默认数据根改为 ~/.pi/meme，不自动迁移旧数据，请先备份旧数据再从空目录启动；Codemode 调用 system_read、manage_service 和 read_visualization 改为直接返回结构化结果，旧脚本需移除 JSON.parse；memory.configure 不再接受 dailyTokenBudget，memory.status 不再返回预算字段，学习任务不再使用 budget-paused 状态；技能导入仅接受单一来源并拒绝未声明字段，复制时不可同时传入 replace；WorkspaceHandlerContext 移除 afterDelete，改为 prepareDelete；Host 控制请求需按 HostApi 方法签名传递幂等键；移除 importLegacyControlState、importLegacyRequests 和 migrateLegacyCollaborationJson 导出。Desktop 与远程 Host 请同步升级。
