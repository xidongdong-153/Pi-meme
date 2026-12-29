---
description: 'Agent 操作 Host 内置工具的入口、权限、客户端路由与接入方式'
status: implemented
paths:
  - packages/host/src/system-operations.ts
  - packages/host/src/project-audit.ts
  - packages/host/src/system-client-bridge.ts
  - packages/workbench-tools/src/agent/system-tools.ts
  - packages/app-ui/src/session/use-system-client.ts
  - packages/contracts/src/browser-agent.ts
  - packages/host/src/memory-system.ts
  - packages/browser/src/agent/browser-run.ts
  - packages/pi-runtime/src/extensions/browser-disclosure.ts
---

# Host 内置工具与 Agent

Agent 使用 `system_read` 和 `system_write` 操作工作台。先调用 `system_read({operation: "capabilities", args: []})` 获取分页操作目录（支持 `domain`、`group`、`scope`、`write`、`query` 筛选）；有 `nextCursor` 时保持筛选继续读取。再用 `capabilities.describe([operationName])`（或最多 10 个名称的数组）查询单项输入 schema、示例、公共输出、范围、限制及续读方式。目录区分 `available` 与 `allowed`；参数校验失败时 `invalid-input` 会返回具体字段路径、允许形态与用法示例；业务失败不会转换为成功空结果，读取错误返回 `{error:{code,message}}`。完整业务与设置入口的对应关系见 [Agent 读取覆盖](agent-read-coverage.md)。

工作台内置工具统一在 [permissions.ts](../packages/contracts/src/permissions.ts) 的 `builtinAgentToolRequirements` 登记为 `review`，不再增加第二套权限开关。`system_write` 与 `browser_run` 在全部三档权限（`review` 请求审查、`auto` 自动、`turbo` 完全权限）下均开放：`review`/`auto` 由策略引擎触发交互确认（`ask`），`turbo` 默认放行但仍保留硬拒与显式 `Deny > Ask > Allow` 规则。只读工具可查询 Host 的内置资源，包括终端输出。

`write`、`edit`、`image_gen` 与 `manage_service` 的启停在 `review`/`auto` 沙箱内运行；`/plan` 与权限预设解耦，在策略层对 `write`、`edit` 与 `manage_service` 的 `start`/`stop` 施加写入保护（强制单次询问确认且禁用会话/全局授权范围）。计划、可视化与聊天元数据由固定 Host 入口保存，不接受任意落盘路径。MCP 在全部三档均允许装配（`review`/`auto` 默认询问，`turbo` 默认放行）；外部 JS/TS 代码插件仅在 `turbo` 下加载。`mcp.get` 只读取 Host 配置摘要。

## 操作目录

Codemode 中 `await tools.system_read({operation,args})` 直接得到公开 JSON 值或图片块，可先筛选、汇总再返回。原先对成功结果调用 `JSON.parse` 的脚本应移除这一步。图片用 `image()` 展示，超长结果按 `continuation` 续读，返回的 JSON 文本片段仍需拼合解析。失败抛出带错误信息的异常。`system_write` 在成功分支返回 `structuredContent`（失败分支不附带 `structuredContent`，避免触发 codemode 静默吞错）。

以运行时 `capabilities` 为准，目录按修订分页，默认 50 项、最多 100 项。`args` 按参数顺序传数组，省略的会话目标默认为当前执行根会话。显式 `SessionRef` 使用 `{hostId, sessionId}`，项目工作区可使用 `{hostId, projectId}`。不能传界面选择或路径冒充身份。

按主题查阅[终端](#终端)、[定时任务](#定时任务)、[Desktop 网页](#desktop-网页)、[后台活动的生命周期](host-api.md#agent-项目服务)和[项目与会话](#项目与会话管理)。例如用 `system_read({operation: "capabilities", args: [{domain: "terminal"}]})` 查终端操作，再用 `system_read({operation: "capabilities.describe", args: ["terminal.read"]})` 查参数。下表列出其他能力的读写条件。

| 能力         | 读取                                                                                                       | 修改                                                                                                        |
| ------------ | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 可视化       | `visualizations.list`、`visualizations.read`、`visualizations.previewState`                                | `visualizations.export`；创建与保存版本沿用 `save_visualization`                                            |
| 上下文窗口   | `contextWindow.list`、`get`、`item`、`reply`、`piece`、`image`                                             | 只读；默认摘要，正文和图片显式分页读取                                                                      |
| 文件         | `files.list`、`read`、`preview`、`search`                                                                  | `files.write`，需文件修订                                                                                   |
| Git 与计划   | `git.availability`、`git.snapshot`、`git.diff`、`plans.list`                                               | Git 现有专用入口保持原权限                                                                                  |
| 任务进度     | `taskProgress.list` 分页读取当前分支的任务与步骤                                                           | 内置 `update_plan` 向当前执行会话提交完整清单，普通和 Plan 模式均可使用                                     |
| 个人资料     | `profile.get`、`profile.avatar`                                                                            | `profile.save`，需修订                                                                                      |
| 外观         | `appearance.get`                                                                                           | `appearance.save`，需修订，仅发起客户端                                                                     |
| MCP          | `mcp.get`                                                                                                  | `mcp.save`、`mcp.delete`，需配置修订                                                                        |
| 指令与资源   | `instructions.get`、`resources.list`、`commands.list`                                                      | `instructions.save`，需指令修订                                                                             |
| 插件默认选择 | `plugins.defaults`                                                                                         | `plugins.setDefaults`，仍走插件校验                                                                         |
| 记忆         | `memory.status`、`memory.list`、`memory.search`、`memory.get`                                              | `memory.remember`、`memory.update`、`memory.forget`；响应用户明确请求，不提供主开关或全 Host 清空           |
| 用量与模型   | `usage.get`、`models.list`                                                                                 | 模型凭据不通过此目录返回                                                                                    |
| Swarm        | `swarm.status`、`swarm.readBoard`                                                                          | `swarm.create`、`swarm.post`、`swarm.manage`。协作执行中也可使用专用 Swarm 工具                             |
| Agent 与目标 | `agents.list`、`goals.get`                                                                                 | 沿用已登记的执行读取和目标工具                                                                              |
| Desktop 网页 | `browser.list/read/query/extract/waitFor/screenshot/console.list/network.list` 及 `browserClientReadNames` | `browser.open/navigate/close/upload/downloads.saveToWorkspace` 等写操作，详见 [Desktop 网页](#desktop-网页) |

短名称沿用该行前缀，例如文件的 `read` 完整名称为 `files.read`。

### 终端

`terminal.list([{cursor?,offset?,limit?,revision?}?])` 分页返回有权读取的终端 ID、所属会话或项目、目录、尺寸和退出状态。`terminal.read` 的参数为 `[terminalId]`，返回当前屏幕及最多 1000 行滚动缓冲的纯文本和 `outputSequence`。终端输入完成不等于命令执行完成，需要再次读取输出；不会等待 shell 提示符后才返回。

`terminal.input` 参数为 `[terminalId, text]`，执行命令时显式包含换行。输入最多 64 KiB。关闭和输入具有执行副作用，均为写操作。界面关闭订阅不关闭 Host 进程；再次打开或刷新附着已有存活终端。Host 重启后进程不恢复。新建交互终端声明 `TERM=xterm-256color` 和 `COLORTERM=truecolor`，不继承 Host 日志的 `NO_COLOR` / `FORCE_COLOR` 开关；用户仍可在终端中显式设置这些变量。

### 定时任务

创建前读取 `schedules.schema` 和 `models.list`，不要猜模型 ID、时区或通知枚举。创建参数为 `[ScheduledTaskInput]`；读取、暂停等操作使用 `[{hostId,taskId}]`；更新为 `[{hostId,taskId}, ScheduledTaskInput]`。更新传完整输入。任务读取与执行不要求先进入定时任务页面。

### 图像素材

`images.list([{origin?,projectId?,query?,cursor?,limit?}?])` 默认只返回生成图，`origin` 可显式选择 `all`、`generated` 或 `uploaded`。来源筛选先于分页；更换来源或项目时重新开始分页。`images.get([id])` 读取单项信息，`images.read([id])` 返回保留真实 MIME 的图片 data URL 与字节数。生成图带来源会话、提示词与模型，上传图没有这些字段；不要替上传图猜造来源。

`images.import([{path,name?}])` 将当前 Host 的 `runtime/data/attachments/` 内已有 PNG、JPEG 或 WebP 收录为上传素材，单张最多 8 MiB。路径必须是该 Host 附件目录内的真实普通文件，不接受工作区外任意路径、符号链接、浏览器本机路径或 URL。导入不复制原文件，复用业务入库校验与幂等机制；改名、移除同样通过 HostApi 执行。移除只隐藏图库记录，保留聊天与原始文件，不表示进入回收站。

导入登记为 Host 范围写操作，在三档权限下均开放（`review`/`auto` 经策略引擎询问确认，`turbo` 默认放行）。界面上传另走已认证的 Host 级二进制接口，不以当前 Agent 任务权限替代客户端身份校验。`image-library-upload` 能力表示支持上传、真实来源筛选与联合条目协议；旧 Host 未声明时，不向它发送上传来源查询。

### 可视化

可视化涵盖图表、交互讲解、模拟与 UI 预览。`save_visualization/read_visualization` 沿用完整版本与分支访问规则；保存可选 `layout: 'regular' | 'wide'` 和 `libraries: ['echarts']`，扁平状态与控件限制保持不变。Host 保存产物通过会话范围的 `visualizations.list/read` 查询，不把保存初值当作当前浏览器状态。

| 操作                          | `args`                        | 结果与边界                                                                            |
| ----------------------------- | ----------------------------- | ------------------------------------------------------------------------------------- |
| `visualizations.previewState` | `[{id,revision}]`             | 只读 `{reference,state,source}`，source 为 `live/saved/initial`；不挂载面板或修改状态 |
| `visualizations.export`       | `[{id,revision},{format:'png' | 'html'}]`                                                                             | 在发起客户端下载当前状态的 PNG 或离线 HTML；返回下载已发起的元数据 |

两项均为 `scope: 'client'`，固定发起客户端并绑定当前执行会话。Host 先校验执行身份、临时会话归属和分支引用，再定向委托；参数不接受其他会话、客户端或路径，不按界面选择猜目标。`previewState` 的来源为 `initial` 时只表示没有可用的用户状态，不能当成用户操作证据。

PNG 需要该版本已挂载、就绪且可见的预览，否则返回 `not-loaded`，不自动打开面板；HTML 可用当前浏览器取得的状态和离线运行时生成。成功返回 `{status:'download-started',fileName,mimeType}`，不返回本机路径或承诺下载完成。`export` 是写操作（`review`/`auto` 询问确认，`turbo` 默认放行），`/plan` 下仍需遵守策略层写保护。

标题、放大、设计参数、反馈、PNG 复制/下载与 HTML 导出由宿主提供，iframe 只有状态、环境和声明的图表能力，没有业务、聊天、剪贴板或下载 API。图内选择不发起对话；用户提交宿主反馈才聊天。没有客户端、断线、不支持或执行过期时明确失败，不借其他窗口，不用默认状态冒充用户选择。先查能力目录；已支持当前 HostApi、但缺少 `visualize-runtime` 的 Host 只使用基础预览，不向它发送新增操作。改造前的 Host 须先升级才能连接。完整运行时和示例见 [可视化](visualize.md)。

### Swarm 蜂群协作

与同队成员合作时使用 `swarm`、`post_message`、`read_board`、`swarm_wait`。Host 根据当前 Worker 与执行批次绑定身份。同队操作仍按协调会话与成员的有效权限和任务模式执行。[协作工具](sessions.md#swarm-蜂群协作)

工作台公开 `swarm.status`、`swarm.readBoard` 读取当前执行团队和公开帖，也登记 `swarm.create`、`swarm.post`、`swarm.manage`。操作范围为 `session`，目标根据执行绑定确定。写操作需普通模式和完全权限。调用前用 `capabilities.describe` 读取入参、可用性及结果范围。界面与已认证客户端通过显式 `SessionRef` 调用 [HostApi](host-api.md#swarm-蜂群协作)。

### 项目审计

使用 `system_read({operation:"audit.project",args:[]})`，或传 `args:[{sessionLimit:12}]` 调整样本数（1 到 30）。范围绑定执行项目，当前会话优先，其余按创建时间倒序；临时会话和无项目会话只取本会话。排除仍关联定时任务的会话，已保存历史共用 64 MiB 读取预算，未读取的原因见 `sample.unavailable`。

[审计报告](../packages/host/src/project-audit.ts)依据执行时的指令和技能快照列出规则字节数、重复行位置及技能修订，结合当前资源目录检查同名覆盖。使用证据只统计抽样主会话的当前分支。重复纠错仅匹配不同原生消息中相同的提示性短句，提供会话和条目 ID 供人工核对。缺少记录表示未知。操作本身只读，不调用模型、不修改规则。周期运行可选[规则与技能周审](schedules.md#创建与管理)。

### 上下文窗口

`contextWindow.*` 使用 `[query-or-requestId, {hostId,sessionId,agentId?}?]`，缺省目标为执行所在的主会话。读取 Swarm 成员时使用主会话引用和成员的 `agentId`，后续正文读取沿用相同目标。`list/get` 返回请求摘要，`item/reply` 返回项目和 piece 元数据；只有 `piece/image` 显式读取正文或内联位图。列表最多100条、文本最多20000字符且序列化文本限48 KiB。所有方法都是会话范围只读操作，临时会话仍校验归属，不会打开或切换客户端面板。完整参数、估算与保留语义见[会话上下文窗口](context-window.md)。

### Git 可用性摘要

`git.availability([SessionRef?])` 只读查询该会话是否有可查看变更，正式 HostApi 需要 `git-availability` 子能力。返回工作区与当前会话分支的轮次差异两类独立结果，以及有内容的建议打开范围和修订；不包含文件正文或 patch。工作区只运行有超时与输出限制的 status，轮次只比较已保存的前后快照。非 Git 目录仍可有轮次记录；已撤销的轮次保留历史可读性。读取失败和不支持不表示工作区干净。

操作复用显式会话访问校验，不创建 Worker、不切换客户端选择。旧 Host 不支持新摘要时，客户端保留原有 Git 显式查看能力，不将未知的未加载历史判为空。

### 项目与会话管理

新操作复用正式 [HostApi 项目与会话管理](host-api.md#项目与会话管理)，使用稳定 Ref，读取和修改不切换客户端当前选择。写入通过 `system_write` 调用（`review`/`auto` 询问确认，`turbo` 默认放行），没有新增独立权限开关。

| 操作                     | `args`                                                                  |
| ------------------------ | ----------------------------------------------------------------------- |
| `projects.get`           | `[ProjectRef]`                                                          |
| `projects.create`        | `[{cwd,name?}]`，登记 Host 上已有绝对目录                               |
| `projects.rename`        | `[ProjectRef,name]`                                                     |
| `projects.setPinned`     | `[ProjectRef,pinned]`，`pinned` 必须为布尔值                            |
| `projects.deletePreview` | `[ProjectRef]`，读取会话数量、警告与删除清单修订                        |
| `projects.delete`        | `[ProjectRef,{revision}]`，使用预览修订删除项目及所属会话，保留工作目录 |
| `sessions.create`        | `[{project?:ProjectRef,name?,configuration?}]`，`[{}]` 创建独立新聊天   |
| `sessions.rename`        | `[name,SessionRef?]`                                                    |
| `sessions.setPinned`     | `[pinned,SessionRef?]`，`pinned` 必须为布尔值                           |
| `sessions.configure`     | `[{model?,thinkingLevel?,accessMode?,mode?,agentPlugins?},SessionRef]`  |
| `sessions.delete`        | `[SessionRef]`                                                          |

名称和置顶省略会话目标时使用执行根会话。配置与删除必须显式提供 `SessionRef`，项目操作必须提供 `ProjectRef`；从 `projects.list/sessions.list` 获取目标，不使用客户端选择或路径替代身份。运行中的会话拒绝配置修改，权限或任务模式变化与其他配置分开提交。模型 ID 先从 `models.list` 获取。

Agent 不能删除当前执行根会话或其所属项目，避免工具执行清理掉自身运行。删除其他会话复用持久清理流程；项目清单变化后旧修订会被拒绝。删除返回结果中的 `errors/warnings` 须如实处理，不将部分删除描述为全部成功。新聊天创建仅创建会话，不自动调用模型；机器人后续发消息使用正式 `sessions.submit`。

### 会话查看

`sessions.attention([SessionRef?])` 读取 Host 共享的查看状态，不清除提醒。`sessions.markRead([{completionToken?,inputRequestIds?}, SessionRef?])` 确认明确版本或请求。过期回复 token 会被拒绝，不能用旧确认清除新回复。`sessions.markUnread([SessionRef?])` 标记未读。两项均为会话范围写入（`review`/`auto` 询问确认，`turbo` 默认放行），省略目标时使用当前执行根会话，不读取界面选择、不回答交互。

### 完整读取与配置状态

会话读取新增 `sessions.snapshot/history/tree/entry/message/events/queue/interactions/stats/sources/image`，以及主机范围 `sessions.query/search`。历史只使用已有快照或保存 JSONL，不恢复冷会话、不写历史索引。条目与事件返回公共白名单投影，隐藏思考、原始 Pi/provider 对象和原始错误不返回。成员运行的消息、事件、邮件和保存计划版本分别通过 `agents.*`、`plans.history/get` 查询。读取保持原有运行、邮件和交互状态。

大目录使用 `files.listPage`，大 UTF-8 文件使用 `files.readPiece`。后者支持超过预览上限的文件，`offset/nextOffset` 为 UTF-8 字节偏移，须携带返回的文件修订续读。通用正文分片使用 JavaScript 字符串偏移；两者都拒绝字符中间偏移。超过最终 48 KiB 文本预算的结果使用返回的 `results.read` 参数续读完整 JSON，不用预览摘要替代正文。图片单独按真实 MIME 返回。

`settings.*`、`tools.execution`、`permissions.status`、`sandbox.status`、`models.*`、`imageGeneration.config`、`subagents.*`、`plugins.*`、`mcp.status/tools`、`usage.*`、`storage.*`、`host.*` 提供字段白名单。配置、捕获和有效状态分别返回；未捕获、未加载、禁用与未知状态不冒充空列表。不返回认证通知、地址中的凭据、headers/env/args、私钥或原始错误，也不为读取而认证、联网、重载插件或探测服务。

`resources.catalog` 可按 `origin` 筛选[七种技能来源](skills-and-extensions.md#七种技能来源)，区分祖先深度、链接与可卸载状态、加载错误、同根冲突和跨源覆盖。`resources.detail/readSkill/files/file` 按需读取详情、正文和包内文件；查看清单或文件不创建执行快照，也不授予修改源文件的权限。`instructions.configured/captured/effective` 区分保存指令和本轮来源，正文显式分片。具体参数及字段以 describe 和 [覆盖表](agent-read-coverage.md) 为准。

### 配置与修订

`profile.get` 返回资料摘要、`hasAvatar` 和内容修订，不携带头像 base64；`profile.avatar` 单独返回图片。`profile.save` 参数为 `[patch, revision]`。只允许 `name`、`username`、`email`、`avatarText`、`avatarData` 字符串字段，作用于当前 Host。资料事件触发已连接界面重新读取。

`appearance.get` 返回外观 Host 提供的外观及内容修订；`appearance.save` 参数仍为 `[patch, revision]`。可修改 `mode`、`uiSize`、`codeSize`、`reducedMotion` 及允许的 `shared / light / dark` 覆盖叶子。缺席字段不改，可选叶子的 `null` 表示删除并恢复主题继承；必填值、未知字段和非法值会被拒绝。内容字体的 `inherit` 是明确跟随界面字体，与删除覆盖不同。

保存复用外观 Host 的队列内修订校验和原子提交；客户端不得自行计算修订后无条件写回整份外观。冲突要求重新读取，不能覆盖并发修改。底层 `settings:appearance` 和 `settings:theme` 也必须携带修订，旧的无修订调用不会兼容降级。普通设置保存不能借 `appearance / themeId` 修改外观。内容恢复成原值时，内容修订也恢复成原值；它不是递增版本号。

外观由发起客户端选定的外观 Host 保存到 `app.json`。Desktop 多服务界面始终使用客户端本地 Host，切换远程服务不会改写远端外观；独立 Web 使用连接入口的 Host。共享同一外观 Host 的客户端读取同一份长期配置；提交后广播修订，事件和重新连接只触发读取。Host 配置进入写保护时，Agent 与界面写入同样拒绝，不能以旧缓存或默认值覆盖原文件。

`mcp.get` 返回配置修订、服务名称、启用状态、传输方式和授权状态，不返回环境变量、请求头、命令参数或凭据。它表示配置状态，不冒充实时连通性探测。修改 MCP 和指令后，当前执行仍使用原有资源快照；新会话或重新加载后采用新配置，工具调用中不强制重启自己的 Worker。

### 记忆

记忆默认关闭，入口为“设置 → Agent → 记忆”。每个会话或压缩窗口首次请求时锁定一份紧凑记忆快照，复用前发现失效时在本次请求中刷新。模型需要完整正文或更多条目时按需调用 `memory.search`、`memory.list` 或 `memory.get` 检索。`memory.status([])` 可读取 Host 记忆设置及当前项目任务；主开关关闭时，其余记忆正文读取被拒绝，认证设置页仍可管理已存内容。

`memory.list([{query?,cursor?,limit?:1..20}?])` 和 `memory.search([{query,cursor?,limit?:1..20}])` 只返回当前执行项目与通用记忆的有界摘要，搜索词最多 500 字符。`memory.get([memoryId])` 读取全文及最多 8 条来源；`memory.sources([memoryId,{cursor?,limit?,revision?}?])` 继续分页读取全部保留来源。不能借显式 ID 读取其他项目，目标不取界面选择。

写操作通过 `system_write` 调用（`review`/`auto` 询问确认，`turbo` 默认放行），响应用户明确的记住、纠正或忘记要求：

- `memory.remember([{title,content,scope?}])` 默认保存到当前项目；明确通用记忆使用 `scope: {kind: "global"}`，无项目会话必须显式指定范围。
- `memory.update([memoryId,{title,content,scope?},revision])` 使用条目修订，省略范围保留原范围；保存后手工锁定，自动学习不覆盖。
- `memory.forget([memoryId,revision])` 删除条目并撤销关联旧来源，保留原始聊天。已获准发出的上下文无法撤回。

Agent 不通过此目录修改记忆设置或清空整个 Host。管理 HostApi 另包含 `configure/create/update/remove/clear/stop/retry`，带修订及幂等键；记忆服务回执仅保留最近 256 条，不是永久防重放。完整范围、自动学习条件与费用见 [记忆](memory.md)。

### Desktop 网页

网页属于发起对话的 Desktop 和明确会话。读取、等待、控制台与网络观测复用已加载的标签，默认静默保留前台焦点。能力目录按客户端实际支持报告 `available`，Web 入口的 Desktop 网页操作不可用。Host 通过 [browser-agent.ts](../packages/contracts/src/browser-agent.ts) 中的非版本化能力名协商功能：`browser-interaction`、`browser-ownership`、`browser-handoff-resume`、`browser-batch-extended`、`browser-run`、`browser-profiles`、`browser-daily-chrome`（例如仅在 Host 声明 `browser-ownership` 后才注册 `browser.cleanup`）。浏览器档案只读集合 `browserClientReadNames`（统一带 `group: 'profile'`，支持可选 `profileId` 参数，默认读取全局 `activeProfileId` 并在 `scope.profileId` 回传）定义于 [system-client-reads.ts](../packages/contracts/src/system-client-reads.ts)，绝不暴露本机密文密码库。

写入（含 `browser.evaluate`、`browser.fetch` 与 `browser_run`）在全部三档权限下均开放（`review`/`auto` 经策略引擎询问确认，`turbo` 默认放行），无需额外浏览器开关；其中 `browser.upload` 始终保留 Host 级单次上传确认。客户端写操作按会话 `owner` 串行排队（`browser.downloads.saveToWorkspace` 免锁）。`browser.*` 操作失败（包括写操作抛出的 `SystemReadError`）会在 [system-tools.ts](../packages/workbench-tools/src/agent/system-tools.ts) 与 [worker-session.ts](../packages/pi-runtime/src/worker/worker-session.ts) 返回结构化 `{code, message, details}`。

| 操作                                                            | 参数                                                    | 返回与行为                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `browser.list`                                                  | `[]`                                                    | 列出会话的标签。`selected` 表示会话选中的网页标签，`visible` 表示网页当前显示在面板内，`openedBy` 与 `ownership` 标识来源与受控状态；兼容字段 `active` 仍标记前台标签。                                                                                                                                                     |
| `browser.read`                                                  | `[tabId,options?]`                                      | `auto` 优先读取当前已挂载的 DOM，超预算时读取视口。支持 `full`、`viewport`、`subtree`、`tree`、`json`、跨源 `{frameId, format: 'tree'}`，以及输出 Markdown 的 `mode: 'article'`。                                                                                                                                           |
| `browser.query`                                                 | `[tabId, target, {limit?,interactiveOnly?}?]`           | 按 `css`、`role`、`text` 检索匹配元素（支持 `within` 限定作用域，`text` 默认提升到最近可交互祖先并去重）并返回 `elementId`、`selector` 与坐标。                                                                                                                                                                             |
| `browser.extract`                                               | `[tabId,{itemCss,fields,root?,limit?,offset?}]`         | 字段可用子 CSS 选择器字符串，或 `{css?,attr?,all?}`。`{attr:"text"}` 读取当前项文本。结果的 `fieldDiagnostics` 按当前页统计 `unmatched` 和 `empty`。                                                                                                                                                                        |
| `browser.waitFor`                                               | `[tabId,{kind,...,timeoutMs?}]`                         | 默认等待 10 秒，上限 45 秒。旧的对象包裹和三项写法仍可使用。                                                                                                                                                                                                                                                                |
| `browser.screenshot`                                            | `[tabId,{documentId?,target?,fullPage?,fullElement?}?]` | 返回 1:1 CSS 像素 PNG。默认截取视口或目标的可见部分。整页模式暂时隐藏视口固定控件，并将 sticky 元素放回文档位置。                                                                                                                                                                                                           |
| `browser.console.list` / `network.list`                         | `[tabId,query?]`                                        | 分页读取 Electron 原生 `console-message` 与 `session.webRequest` 采集的控制台或脱敏网络日志（无需 attach CDP）。主动中止带 `canceled: true`。`failedOnly` 保留请求错误和 HTTP 4xx/5xx。                                                                                                                                     |
| `browser.open` / `navigate` / `close`                           | `[url,opts?]` / `[tabId,url,opts?]` / `[tabId]`         | 打开（可选 `profileId` 与 `intent`）、导航或关闭网页。默认等 `domcontentloaded`。`browser.close` 拒绝关闭 `openedBy !== 'agent'` 的用户标签（`permission-denied` + `reason: 'user-tab-protected'`）。                                                                                                                       |
| `browser.cleanup`                                               | `[{keepTabIds?}?]`                                      | 按 `browser-ownership` 协商。仅关闭当前会话中 `openedBy === 'agent'` 且不在 `keepTabIds` 中的标签，跳过 `userTakeover` 与 `agentHandoff` 标签，返回 `{closedTabIds, keptTabIds, workspaceSummary}`。                                                                                                                        |
| `browser.back` / `forward` / `reload` / `activate`              | `[tabId,opts?]` / `[tabId]`                             | 历史导航或刷新返回 `navigated`、`previousDocumentId`，支持 `waitFor`、`readAfter` 与 `intent`。`activate` 将标签切到前台。                                                                                                                                                                                                  |
| `browser.keepAlive`                                             | `[tabId, enabled]`                                      | 开启或关闭标签的持久后台常驻。常驻标签关闭后台节流并保留离屏视图（`-20000, -20000`），前台保持当前网页与焦点。                                                                                                                                                                                                              |
| `browser.click` / `dblclick` / `hover` / `drag`                 | `[tabId,documentId,target,...]`                         | 支持元素 ID、CSS、角色、文本及可见视口内的 CSS 坐标。点击、双击和悬停可传 `waitFor`、`readAfter` 与 `intent`。                                                                                                                                                                                                              |
| `browser.input` / `paste` / `press` / `select`                  | `[tabId,documentId,target,...]`                         | 输入模式接受 `replace`、`append`、`type`；按键、粘贴和下拉选项均校验文档代次与可见状态。                                                                                                                                                                                                                                    |
| `browser.scroll` / `scrollIntoView` / `closeOverlay` / `dialog` | `[tabId,...]`                                           | 滚动、将目标（含跨源 `ax:` 节点）滚至视口中央、按 ID 关闭弹层并报告尝试顺序，以及处理 `alert`/`confirm`/`prompt`/`beforeunload` 原生弹窗。                                                                                                                                                                                  |
| `browser.upload`                                                | `[tabId,documentId,target,paths]`                       | 经 Host `browserFiles.prepareUpload` 读取工作区内相对路径的普通文件并注入（单文件 ≤ 16 MiB、单次总计 ≤ 32 MiB、最多 10 个）；禁止越出工作区或私有文件。                                                                                                                                                                     |
| `browser.downloads.saveToWorkspace`                             | `[downloadId,relativePath]`                             | 经 Host `browserFiles.saveDownload` 将已完成的浏览器下载安全保存到当前会话工作区的指定相对路径（≤ 16 MiB）；校验路径不越出工作区。                                                                                                                                                                                          |
| `browser.batch`                                                 | `[tabId,steps,{stopOnError?,readAfter?}?]`              | 顺序执行最多 20 步，支持 `{op:"waitFor"}`、`assert`、`extract` 与 `switchToOpenedTab`（默认第一个 `index: 0`，切页并转移浮层与共享中止信号；不含 `screenshot` 子步）；默认遇错停止，`readAfter: true` 默认 `{format:'tree',scope:'viewport',settle:true}`。                                                                 |
| `browser.setViewport`                                           | `[tabId,{width,height,deviceScaleFactor?,mobile?}       | null]`                                                                                                                                                                                                                                                                                                                      | 固定标签 CSS 视口（240–2560）、像素比（1–3）和移动布局；传 `null` 恢复随面板尺寸变化。 |
| `browser.find` / `selectText`                                   | `[tabId,documentId,...]`                                | 页内查找返回匹配数与当前序号；`selectText` 选中主文档或同源帧文本（最多 4000 字符），不写入系统剪贴板。                                                                                                                                                                                                                     |
| `browser.evaluate` / `fetch`                                    | `[tabId, documentId, ...]`                              | 三档权限下均开放（`review`/`auto` 询问确认，`turbo` 默认放行）。`evaluate` 在主世界执行有界 JS 返回纯 JSON；`fetch` 复用页面登录态发起 HTTP(S)/相对路径请求（`timeoutMs` 100–20000，默认 10000）。已执行过密码自动填充的文档在完整主帧导航前被污点锁拒绝（`permission-denied` + `reason: 'credential-tainted-document'`）。 |
| `browser.handOff`                                               | `[tabId,{reason,actionHint?,resumeHint?}]`              | 遇到登录、验证码、2FA 或网站权限确认时切出标签、记录幂等 `handoffId` 并发出 `agent-handoff` 提示，立即返回 `{ handedOff: true, tabId, handoffId }`（不阻塞等待用户操作）。                                                                                                                                                  |

**受控 JS 编排工具 `browser_run`**（[browser-run.ts](../packages/browser/src/agent/browser-run.ts)）：在 [permissions.ts](../packages/contracts/src/permissions.ts) 的 `builtinAgentToolRequirements` 登记为 `review`。默认不激活，当客户端能力为 `interactive` 时，通过 `enable_browser({ topic: 'script' })`（[browser-disclosure.ts](../packages/pi-runtime/src/extensions/browser-disclosure.ts)）调用 `pi.setActiveTools` 动态激活；`review`/`auto` 调用前经策略引擎交互确认，`turbo` 默认放行（仍保留显式规则与上传单次确认）。底层复用 QuickJS-WASM `CodemodeSandbox`（堆上限 `128 MiB`、超时默认 `90s` / 上限 `180s`、单脚本 `maxOps = 40`、每会话最多 1 个在跑 Worker），以冻结 IIFE Prelude 暴露 `browser`（`list`/`open`/`use`/`cleanup`）与 `page`（自动追踪 `documentId` 与 `openedTabs`）API，所有请求经宿主 `__browserOp`（`spread: true`）转发至既有 `systemToolRequest`。一旦操作返回 `user-takeover`/`user-abort` 取消、调用 `page.handOff()` 或超过 `maxOps`，宿主在结果返回 VM 前直接终止 Worker（脚本内 `try/catch` 无法绕过）。文本输出合并截断至 48 KiB 并附操作统计与紧凑 `workspaceSummary`，`image()` 截图作为独立原生图片块返回（单张 ≤ 8 MiB，单脚本最多 4 张）。

Host 的 `browserFiles` 桥接实现在 [service.ts](../packages/host/src/service.ts) 与 [system-operations.ts](../packages/host/src/system-operations.ts)：上传使用 `O_NOFOLLOW` 和 `realpath` 检查，拒绝符号链接越界、非普通文件及 Host 私有路径；下载保存同样校验目标相对路径归属当前工作区。

使用 `capabilities.describe(["browser.batch", {format: "summary"}])` 读取常用步骤、等待写法和示例。完整 schema 可用 `format: "schema"`，超长输出按回执的 `continuation` 续读。

`readAfter` 默认短暂等待主内容 DOM 和可见浮层有限动画稳定；`documentProgress` 描述主文档导航阶段，`contentState` 与 `contentSignals` 描述主内容状态和活动信号。操作前后的可见 CSS 视口变化时，回执会附上 `viewportChange`。点击遇到遮挡时，`error.details.blocker` 给出命中元素信息，可用 `browser.scrollIntoView` 后重试。

等待条件支持 `url`、`domStable`、`selector`、`element`、`text`、`ready`、`loadState`、`networkIdle` 与 `download`。用户点击工具条「接管」会中止当前写操作并返回 `cancelled`。

同一文档中，节点及其操作身份未变时复用元素 ID。换文档、控件被替换或引用失效后重新读取。长截图采集已布局的网页画面，保留滚动位置；视口截图与坐标输入共用视口坐标，长截图的 `meta.rect` 使用文档坐标。

## 执行与客户端路由

```mermaid
%%{init: {"theme": "dark"}}%%
sequenceDiagram
    participant UI as 发起客户端
    participant Host as Node Host
    participant Worker as 会话 Worker
    participant Service as 内置业务服务
    UI->>Host: 提交输入，Host 绑定已认证客户端身份
    Host->>Worker: 执行会话与输入
    Worker->>Host: system_read / system_write
    Host->>Host: 校验执行代次、访问模式、操作名称
    alt Host 能力
        Host->>Service: 显式目标与幂等键
        Service-->>Host: 结构化结果
    else 客户端能力
        Host->>UI: 定向请求、会话身份、截止时间
        UI-->>Host: 同一客户端返回结果
    end
    Host-->>Worker: 结果或错误
```

Host 用执行身份校验运行代次、运行状态和取消信号。写入使用工具调用 ID 作为幂等键，外层与业务 API 使用不同命名空间，避免互相等待。Host 共享配置写入串行处理，并复用服务的修订校验。

客户端请求绑定提交时的 `clientId/connectionId/registrationId/documentGeneration`。同一文档重连时，先按新事件通道、文档内存凭据和递增连接序号重新注册，再读取能力和会话快照。Host 结束被替换的连接及其待回执操作。重载页面会创建新的文档代次，沿用 `clientId` 仍须符合连接归属校验。事件和回执均核对当前连接、注册和文档。读取 `client.state/navigation/panels`、`composer.*`、外观、快捷键、入口连接、SSH、平台能力与插件 UI 元数据时不跳页、不挂载面板、不发送草稿或执行插件钩子。输入框先取明确 ref 与数字修订；失效后重新读取。

支持等待条件的网页操作（`browserOperationsWithWait`）最多等待 60 秒，其他客户端请求最多等待 30 秒（[system-client-bridge.ts](../packages/host/src/system-client-bridge.ts) 另保留 `executionId` 分支的 90 秒上限）。`browser.handOff` 显式切出标签并发出 `agent-handoff` 提示后立即返回 `{ handedOff: true, tabId }`，不阻塞等待用户操作。断线、取消或超时不会转发给其他客户端，也不会自动重放点击、输入或配置修改。超时可能发生在客户端已经执行之后，错误会说明结果不确定；先读取现状再决定下一步。Desktop 浏览器新增工作区摘要、批注、档案设置、历史、下载和权限读取，摘要不恢复标签或保存工作区，历史查询不清空数据。执行 Host、外观 Host、本地浏览器档案与发起客户端分别报告，详见 [客户端覆盖](agent-read-coverage.md#发起客户端的覆盖与隔离)。

## 新增内置能力

1. 在对应业务包实现服务方法，UI 和 Agent 共用。Host 是数据的唯一写入者；UI 不导入 Node、Electron 或 Server 实现。
2. 在 `packages/host/src/system-operations.ts` 显式登记操作名称、中文说明、参数顺序、`write` 和 `scope`。优先调用正式 HostApi，不提供任意 RPC 名称或对象路径执行入口。
3. Host 专有服务接入 `packages/host/src/service.ts` 的明确分支。校验未知输入；共享配置带修订，写操作带幂等键，检查取消和过期执行。不要在正在执行的工具内调用等待全局空闲的接口。
4. 客户端操作在 `use-system-client.ts` 注册；平台方法通过契约和 preload 连接。注册名称表示客户端确实支持，不能由 Web 假装支持 Desktop。
5. 写操作完成后发送现有业务事件或 `system-changed`，界面从服务重新读取。会话删除通过持久清理记录解绑产物、终端和客户端引用。
6. 读取登记具体 `inputSchema/outputSchema/domain/limits`，执行时校验未知字段和范围，输出使用公共白名单。大型列表和正文使用分页或分片；超过预算由 `results.read` 保留完整 JSON，图片返回原生内容。未知异常规范化为安全错误码，不能把明文凭据、配置请求头、密码输入、原始错误或任意内部对象返回模型。写操作保留其幂等与失败语义。
7. 更新本页和 [读取覆盖表](agent-read-coverage.md)。读取链路不得创建 Worker、索引文件、执行资源快照或业务状态；初始化放在生命周期。交付由未实施该功能的 Hacker 用真实界面、Agent 与临时数据检查权限、过期和完整性，写明 oracle 与未验范围；静态检查不代替功能验收。

开发入口为 `pnpm start`；检查方式见 [测试](testing.md)。会话界面状态见 [UI 体验与动效](ui-experience.md#会话状态与工具保留)。后台截图通过同一 WebContents 的调试连接读取合成帧，并核对帧时间、滚动偏移和视口。截图保持当前显示的标签，观察到匹配帧或达到操作期限后停止帧采集。[Electron Debugger](https://www.electronjs.org/docs/latest/api/debugger) · [Page.startScreencast](https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-startScreencast)
