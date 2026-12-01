---
description: 'Pi 会话与 Worker 生命周期、极简模式、思考强度与 Ultra、输入队列、持续子代理、Plan 与 Goal'
status: implemented
paths:
  - 'packages/pi-runtime/src/session-pool.ts'
  - 'packages/pi-runtime/src/sdk/session.ts'
  - 'packages/pi-runtime/src/sdk/context-files.ts'
  - 'packages/pi-adapter/src/session-worker.ts'
  - 'packages/pi-runtime/src/agent-conversation.ts'
  - 'packages/pi-runtime/src/safe-session-fork.ts'
  - 'packages/pi-runtime/src/session-thinking.ts'
  - 'packages/contracts/src/pi.ts'
  - 'packages/models/src/ui/model-picker-popover.tsx'
  - 'packages/app-ui/src/app.tsx'
  - 'packages/app-ui/src/session/side-chat-session.tsx'
  - 'packages/pi-runtime/src/extensions/plan-mode.ts'
  - 'packages/subagents/**'
  - 'packages/host/src/collaboration-bridge.ts'
  - 'packages/contracts/src/collaboration.ts'
  - 'packages/contracts/src/plan.ts'
  - 'packages/contracts/src/goal.ts'
  - 'packages/goals/**'
  - 'packages/activities/**'
  - 'packages/contracts/src/service-activity.ts'
  - 'packages/chat/src/ui/composer/**'
  - 'packages/app-ui/src/panels/subagents-panel.tsx'
  - 'packages/app-ui/src/panels/plan-panel.tsx'
  - 'packages/app-ui/src/panels/plan-card.tsx'
  - 'packages/app-ui/src/panels/plan-decision.tsx'
  - 'packages/app-ui/src/panels/side-chat-panel.tsx'
  - 'packages/app-ui/src/session/composer-drafts.ts'
  - 'packages/workspace/**'
  - 'packages/history/**'
  - 'packages/host/src/memory-coordinator.ts'
  - 'packages/memory/src/agent/entry.ts'
---

# 会话与协作

Desktop 和 Web 使用同一 Host 会话实现。Pi SDK 负责原生 JSONL、恢复、分支与压缩；内置历史模块只索引、查询、导出和展示，不提供任意存储替换。源码入口是 [会话池](../packages/pi-runtime/src/session-pool.ts)、[SDK 会话](../packages/pi-runtime/src/sdk/session.ts) 和 [历史模块](../packages/history/src/)。

## 极简模式

在新聊天输入框中，点击附件「＋」右侧的羽毛可切换模式。灰色线框表示普通模式，填色表示极简模式。悬停或用 Tab 聚焦可查看提示，聚焦后按空格或 Enter 也能切换。主聊天与侧边聊天均在首条消息发送后锁定模式。要改用另一种模式，请新建聊天。[输入框工具栏](../packages/chat/src/ui/composer/composer-toolbar.tsx)

极简模式默认提供以下 Pi 基础工具。访问权限独立选择，完全权限的消息还可以点选 MCP 服务。

| 访问权限               | 模型可以调用的工具              |
| ---------------------- | ------------------------------- |
| 本地只读               | `read`、`bash`                  |
| 工作区内修改、完全权限 | `read`、`bash`、`edit`、`write` |

表中的 `bash` 在 Windows Host 上为 `powershell`。命令和文件操作仍受所选权限约束，例如本地只读时，通过命令写入项目文件也会被沙箱拒绝。[权限与沙箱](configuration.md#权限与沙箱)

Host 与项目指令沿用设置页的生效顺序。记忆和输入建议按各自开关生效，符合条件的新会话会自动命名。[指令优先级](configuration.md#指令资源与主题) · [记忆设置](memory.md)

输入 `$` 选择技能，或输入 `/` 选择技能与 MCP 服务。发送时，所选技能的正文进入该条用户消息。所选 MCP 只在处理这条消息时提供可见工具，下一条需要再选。打开或关闭候选列表不会向模型注入目录，粘贴 MCP 引用文字也不会授予调用权限。插话改变 MCP 选择时，先完成正在执行的工具批次，再使用新消息的选择。[聊天中的技能](skills-and-extensions.md#聊天中的技能) · [MCP 权限](configuration.md#mcp-配置与授权)

可使用 `/compact` 压缩上下文、`/name` 重命名会话。Host 工具、通用 `codemode`、Agent 插件、提示模板、Plan、Goal、Ultra 和子代理由普通聊天提供。[Worker 装配](../packages/pi-adapter/src/session-worker.ts)

刷新主聊天时，未发送的草稿会恢复极简开关和访问权限。已保存的极简会话在 Pi JSONL 中有 `pi-meme.minimal-mode` 自定义条目，Host 重启后据此恢复，旧会话按普通模式打开。要核对实际请求，发送后点击输入框的上下文圆环，选择「查看上下文窗口」，即可检查主请求的系统提示、工具定义和输入 token。[会话历史投影](../packages/pi-runtime/src/history-projection.ts) · [会话上下文窗口](context-window.md)

## 会话与 Worker 生命周期

正式控制接口创建会话时立即保存稳定 `SessionRef`，首次写入 Pi JSONL 后再绑定文件路径；空会话也有独立身份。内部 `sessionKey` 是当前进程的映射，不能代替持久目标。协议见 [HostApi](host-api.md)。

新建会话、选择历史或切换页面先读取本地投影，首次发送才创建或恢复所属 Worker。每个执行会话持有独立 Worker，切换页面后该 Worker 继续处理已发送消息。打开历史后启动 Worker 时，扩展收到 `session_start` 的 `resume` 事件。当前 Host 新建的分支首次启动 Worker 时，扩展收到 `fork` 及来源会话文件。

会话完成后，侧栏用蓝点标记未读回复；打开该会话并在前台查看聊天正文后清除。停留设置页、完整视图的工具标签、编辑态或后台窗口时不会标为已读。Host 按正式会话身份保存回复版本和交互请求的查看记录，Desktop、Web 与不同浏览器地址共享同一状态；任一端查看后广播刷新其他端，断线重连后重新读取。客户端不再使用 localStorage 的已读记录或基线。

查看确认绑定正文已呈现的原生回复 entry ID 与内容修订，不使用客户端时间；运行中不确认完成回复。旧回复确认不能清除新回复：若提交的完成 token 已过期，Host 拒绝并要求重新读取。Host 先原子保存 `state/session-attention.json`，成功后广播 `sessions-changed`；失败保留原已读状态。列表携带已读记录修订，客户端拒绝早于已确认写入的快照。

首次启用 Host 共享已读时，将当时已有完成回复初始化为已读，因此升级前尚未查看的回复蓝点会清除；已有待答交互保留提醒。初始化只执行一次，重启、接入新设备和清除浏览器数据不会重新初始化。损坏或不可读取的状态文件会报错，不静默重置。会话成功删除时，查看记录随持久清理流程删除。

会话或所属子 Agent 等待提问、确认等交互时，侧栏显示“需要用户输入”，提醒显示期间隐藏会话行的置顶按钮。查看实际展示的交互卡片后，各端清除该次侧栏提醒；仍排队未展示的提问和新请求继续提醒。查看记录使用真实来源、执行代次和请求 ID，不会提交或取消交互，聊天中的交互卡片和等待状态继续保留；回答、取消或超时后结束等待。实现见 [Host 查看服务](../packages/host/src/session-attention.ts)、[持久查看记录](../packages/workspace/src/server/session-attention-store.ts) 和 [客户端查看上报](../packages/workspace/src/ui/use-session-attention.ts)。

界面保留最近 20 个会话的视图缓存，切回时先显示已有正文和草稿，定位到最新消息，再校验 Host 快照。新建时立即显示空白草稿并允许输入文字；Host 确认正式身份前禁止发送和配置写入，创建失败保留草稿供重试。切换完成的快照同时返回正式会话身份，界面无需再请求解析一次。

界面首屏请求最近 60 条消息，页首向前扩展至完整用户轮次。更早记录使用原生 entry ID 分页读取；刷新保留已展开的起点，起点被历史编辑移除后回到最近记录。不带分页参数的内部快照和正式 HostApi 仍返回完整投影。界面历史沿当前分支保留压缩前的消息和各次压缩记录；压缩只缩短模型上下文，不截断可翻阅历史。当前分支的正文替换与省略继续生效，不混入其他分支。单会话身份解析不扫描全部历史；命令按资源修订复用，资源变更后失效，插件策略读取不等待纯技能扫描。

主聊天区域保留最近 3 个会话的实际面板。切换到已缓存会话时可以立即阅读、滚动和复制；Host 确认前不能发送、编辑或分叉。同步失败保留缓存正文，点击“重试同步”重新确认；已删除会话不再保留。隐藏面板通过 React `Activity` 停止订阅、滚动观察和计时器，输入框与 Host 事件订阅仍只有一套。

原生历史的消息偏移和有效分支映射保存在 `cache/session-history/`，消息正文仍从原始 JSONL 按页读取。首次打开需要建立索引；文件未变化时可跨 Host 重启复用。Host 已确认的普通追加可以更新索引尾部；分支、编辑、压缩、文件替换或旧版格式不满足增量条件时重新投影或走完整读取。索引可以删除和重建，不改写原生历史。后台预取只保留一个待执行任务，点击读取优先。

界面读取使用 `SessionWindow.details = 'deferred'`，先返回消息窗口、必要状态和当前页的模型变化；会话树与附件目录在打开对应面板时读取完整快照。`historyRevision` 防止迟到详情覆盖已变化的历史，`historyDetails` 区分完整详情和省略详情。Worker 在返回窗口快照前完成消息分页，分页结果不覆盖 Host 的完整历史副本。

Worker 在 Host 分配事件序号前，以最多 50ms 合并同一内容块的文本、思考和工具参数增量；达到 32KiB、内容块切换或出现语义事件时立即提交。计时从首个增量开始，后续字符不会推迟提交。前端可见会话按帧更新，后台已缓存会话每 250ms 合并更新，消息完成和交互边界立即提交。暂停、权限、错误和工具执行结果不合并。

浏览器 Network 中普通 `/api/rpc` 响应的 `Server-Timing` 包含 `host`（Host 处理）与 `serialize`（JSON 序列化）耗时，单位为毫秒；不包含网络传输、压缩或界面渲染时间。

```mermaid
stateDiagram-v2
  [*] --> Dormant: 新建或读取历史
  Dormant --> Starting: 首次发送
  Starting --> Running: 恢复原生会话并发送
  Starting --> Dormant: 启动失败或取消
  Running --> Ready: agent_settled 或停止完成
  Ready --> Running: 再次发送
  Ready --> Dormant: Worker 回收或安全切换
```

图中状态描述 Worker 生命周期，不是公开 `AppSession.status` 的枚举。`agent_end` 不表示已经空闲，`agent_settled` 才结束执行。旧 Worker 事件按 generation 隔离，过期启动结果释放；停止响应和结束事件只处理一次。

普通会话的 Worker 在创建时固定技能资源快照与外部插件代次。资源变更发布新修订后，相关任务和未答交互结束才退役旧 Worker；新一轮读取新修订。纯 Agent 插件版本可共存，共享 Server 组切换需等待所属调用和租约释放，详见 [插件生命周期](plugins.md#释放与更新)。

模型配置修改保留空闲检查、恢复状态捕获、写文件、重连和恢复顺序。失败保留会话身份、正文和已保存配置。打开历史会话、分叉或重连时，原模型不可用则按新会话的默认顺序选择替代模型。输入框上方会显示原模型和当前替代项。原生思考强度回退使用该模型的设置或全局默认值，并按模型能力调整；已选择的 Ultra 在回退模型支持推理时保留，否则降为关闭。没有可用模型时需要先配置模型。模型与命令缓存随重连失效。

## 思考强度与 Ultra

模型原生 `ThinkingLevel` 为 `off/minimal/low/medium/high/xhigh/max`，实际可用档位由模型能力决定。会话使用 `SessionThinkingLevel`，在原生档位之外增加 `ultra`；只有已知支持非关闭推理档位的模型才开放 Ultra。Ultra 发给 Pi SDK 和提供商前转换成该模型**最高可用原生档位**，不会把 `ultra` 当作 provider effort。例如最高支持 `xhigh` 的模型使用 `xhigh`，不支持 `max` 时不会强行发送 `max`。Max 仍是模型原生档位。

Ultra 同时为根会话提供主动并行委派提示：有合适的独立工作且协作工具可用时，尽早分派、审阅并整合结果；简单或紧密耦合的任务仍可直接完成。它不改变权限、Plan 限制、子代理容量或一层深度上限，也不授权覆盖子代理默认模型与原生思考强度。子代理只继承原生档位，具体默认与覆盖规则见[持续子代理](#持续子代理)。

主聊天和侧边聊天在普通模式下开放 Ultra。极简模式、模型默认值、子代理默认值和定时任务配置使用模型原生档位。复用模型选择器但未开放 Ultra 的入口，会将已有会话选择映射回原生档位显示。会话策略独立保存在当前 JSONL 分支的检查点中；恢复和分支回退读取该分支状态，派生子代理时剥离根会话的 Ultra 策略与对应提示。

来源：[档位契约与映射](../packages/contracts/src/pi.ts)、[会话策略与委派提示](../packages/pi-runtime/src/session-thinking.ts)、[SDK 会话](../packages/pi-runtime/src/sdk/session.ts)、[模型选择器](../packages/models/src/ui/model-picker-popover.tsx) 和[安全分支](../packages/pi-runtime/src/safe-session-fork.ts)。

## GPT 速度

在主聊天或侧边聊天中打开模型选择器，点击思考滑块左上角的闪电即可开关 Fast。关闭时，默认使用 Fast 的模型切到「标准」，其他模型恢复「跟随默认」。速度与思考强度分开保存。Fast 请求优先处理，可能增加 API 费用或订阅用量。

| 选择     | OpenAI API 与已声明能力的兼容网关                                   | Codex 订阅                                    |
| -------- | ------------------------------------------------------------------- | --------------------------------------------- |
| 跟随默认 | 保留模型或网关的请求配置；未配置时省略 `service_tier`，由服务端决定 | 模型目录默认 Fast 时发送 `priority`，其余省略 |
| 标准     | 发送 `service_tier: "default"`                                      | 省略 `service_tier`，覆盖模型默认 Fast        |
| Fast     | 发送 `service_tier: "priority"`                                     | 发送 `service_tier: "priority"`               |

选择按会话、分支和服务商下的模型 ID 记忆。切回同一模型时会恢复上次选择，切回「跟随默认」也会保存。新聊天从「跟随默认」开始。普通会话分叉继承分叉点的选择，派生子代理使用自己的配置。运行中切档作用于下一条输入，排队消息保留提交时的速度。速度不同的消息须单独执行。

上下文窗口的「速度」可查看用户选择、发出的请求字段和服务端报告的档位。服务端未报告时显示「未报告」。Codex 订阅返回的 `auto` 或 `default` 无法确认实际处理档位。[OpenAI Fast 模式](https://developers.openai.com/api/docs/guides/fast-mode)

## 记忆与会话来源

[内置记忆](memory.md)默认关闭。自动学习只接纳普通任务、完全权限、正式根会话的新用户轮次；临时会话、子代理、定时执行和内部续行不作为来源。Host 在轮次开始时签发票据，并在真实 `agent_settled` 后读取当前分支新增的原生条目，不扫描已有历史回填；复制或分叉旧消息不会自动取得新学习授权。

普通会话为每次模型请求临时读取已启用的记忆，发给 provider 前检查记忆代次与作用域修订，不追加到 Pi JSONL，也不改写指令文件。关闭、删除、清空能撤销后续使用及未提交任务，已获准的模型请求和已有聊天内容仍保留。

历史编辑会撤销旧来源；会话删除先持久暂停来源，再按真实删除结果清理或恢复。失去来源支持的自动条目撤销，用户手工锁定条目保留。来源信息包含 `SessionRef`、原生 `entryId` 和内容修订，不能用客户端时间或数组下标代替。详见 [来源与恢复](memory.md#来源删除与恢复)。

## 当前活动：项目服务

Agent 通过内置 `manage_service` 工具启动常驻项目服务，例如 `pnpm run start:web`。工具提供 `start`、`list`、`logs`、`stop`；构建、测试等短命令使用 Windows 的 `powershell` 或 macOS/Linux 的 `bash`。启动命令须前台运行，不使用后台运行、`nohup` 或 daemon；不接管已有 PID。`start` 可传正整数 `timeout`，单位为秒；不传则持续运行，超时后停止整棵进程树。

服务归属正式根会话，子 Agent 启动的服务也显示在根会话，并标明来源。Host 从真实 Worker 校验来源、有效权限和任务模式，受限服务仍使用原工作区的 AccessSandbox 授权。本地只读与 Plan 仅可读取服务列表和日志，不能启动或停止服务。

右侧工具目录在有启动中、运行中或停止中服务时显示“活动”及数量。面板可复制命令、查看只读日志和直接停止服务；停止调用 Host 控制接口，不发送聊天消息或启动模型轮次。最后一个服务结束后入口隐藏，已经打开的标签保留结果；关闭、切换或刷新后不恢复空标签。

Agent 本轮结束、停止响应、Worker 回收、切换会话、关闭工具标签和刷新页面都不停止已移交 Host 的服务。用户明确停止或 Host 正常退出才清理；删除会话前先停止所属服务，失败则不删除。应用内切换 Git 分支、维护存储或降低相关权限前，需要先处理活动服务。新分叉不继承旧会话的服务。

停止先请求进程组退出，超时后强制清理；确认清理完成才显示已停止。进程存活只表示“运行中”，不代表 HTTP 已就绪。断线保留最后快照并标记状态待确认，重连后重新读取。远程 Host 的回环地址只能代表 Host 本机，不提供端口转发。

运行记录和日志保留在 Host 内存，不在重启后恢复服务。日志尾部有大小上限，不持续发送给模型。受管执行支持 macOS、Linux/WSL 和 Windows 11 x64。Windows 通过随包原生程序在创建进程时加入 Job，禁止 breakaway，控制管道断开或 Job 最后一个句柄关闭时终止关联进程；完全权限服务停止时先尝试 `CTRL_BREAK`，三秒后强制终止。受限服务使用 PSEC，并直接终止其 Job；文件与网络边界见 [Windows 隔离](configuration.md#windows-隔离)。其他平台被强制终止、系统崩溃或程序主动脱离管理时，不保证没有残留进程；应用不会按保存的旧 PID 盲目终止其他进程。

实现见 [活动服务](../packages/activities/src/server/service.ts)、[Agent 工具](../packages/activities/src/agent/entry.ts)、[活动面板](../packages/activities/src/ui/activity-panel.tsx) 和 [活动契约](../packages/contracts/src/service-activity.ts)。

## 对话中的正文与活动

聊天按正文分段显示，同一段内连续发生的思考和工具调用合并为一条活动摘要。顶部计时是整轮工作过程的折叠开关，包含中间正文、思考和工具调用。运行时展开，整轮结束时自动收起，最终回复保留在外面；历史轮次默认收起，可手动展开查看。分段使用现有轮次数据，不修改 Pi JSONL。

每条活动摘要默认折叠。展开后，外层列表随内容撑开，所有条目沿左侧细线缩进排列，随对话滚动。思考过程、执行命令、工具输出和文件差异各有高度上限，超出时在对应详情内滚动。流式更新保留手动选择；总开关收起时保留各活动的展开状态，再次展开可继续查看。查看过程或活动时暂停主消息流的自动跟随，可用回到底部按钮恢复。

总开关与父活动组使用 240ms 的高度和透明度过渡，收起时保留已展开的内容节点。活动摘要展开时显示向下箭头，折叠时可通过悬停或键盘聚焦查看箭头。当前运行的父活动摘要复用思考文字从左到右的扫光，以重复光带连续循环，图标复用思考呼吸动画，暂停、等待回答和完成后停止；减少动态效果设置会关闭动画。

助手消息的复制和分叉操作只出现在每条用户输入对应的最终回复下方，整轮结束后显示。子代理状态切开的中间正文和正在生成的正文均不显示消息操作；查看后续运行时，历史轮次的最终回复仍保留操作。

父摘要显示累计活动，图标与颜色不随单次工具开始或结束切换，不另加处理状态行。提问工具显示等待回答，失败调用在折叠时保留失败标记。点击含失败的摘要会展开对应工具详情。耗时仍按整轮统计并扣除暂停区间。实现见 [活动分段](../packages/chat/src/ui/model/activity-summary.ts)、[轮次渲染](../packages/chat/src/ui/conversation/assistant-turn.tsx) 和 [活动详情](../packages/chat/src/ui/conversation/activity-group.tsx)。

## 本轮文件变更

运行中，输入框上方显示本轮文件数和新增、删除行数；悬停或聚焦后显示文件列表。结束后，回复下方保留变更卡片，默认列出 3 个文件；“查看变更”打开右侧变更面板，点击文件可直接查看该文件的差异。活动中的编辑和创建条目显示行数，悬停时以红绿区分；新建文件尾部显示蓝点，覆盖已有文件显示“已编辑”。成功且有差异记录的条目可点击或通过 Enter、空格展开，显示文件名、增删统计、行号、语法高亮和复制 Diff 按钮；长内容在 256px 高度内滚动。

记录本会话及所属子代理的 `edit`、`write`，包括 codemode 内的嵌套调用，不包含命令或其他工具产生的修改。子代理保留自己的记录，并将差异合并到派发任务时主会话的原生用户消息 entry ID；续派与排队任务分别保存派发时的归属。主、子代理的记录统一由 Host 排队保存，同一文件显示本轮首次修改前与最后写入后的净差异。快照保存在会话 JSONL 旁的 `<会话文件>.changes/`，不加入模型上下文，删除会话时一并清理。旧会话没有保存的快照无法补建，旧子代理快照也不追溯合并；新分叉不复制源会话的撤销记录。

“撤销”恢复本轮首次修改前的内容，新建文件会被删除，不修改 Git 暂存区。只读权限和运行中的任务不能撤销；文件存在后续修改、路径变化，或本轮两次写入之间被其他操作修改时，拒绝整轮撤销。撤销结果保存在 Host，重新打开会话后仍显示已撤销。

## 输入、插话与队列

每条输入保存自己的 `mode`，包含发送、插话、排队、撤回和失败重试；后续队列项不跟随界面当前的规划开关变化。运行时插话、队列新增与编辑要求使用当前任务模式；旧持久队列的模式若不匹配，暂停并保留原输入，需编辑或移除后继续。空闲会话的插话与后续输入统一经过主发送入口，切换模式前仍检查任务树与后台服务。停止后仅剩暂停标志、没有排队输入或活动子任务时，可以手动切换权限或模式。结构见 [QueuedInput](../packages/contracts/src/plan.ts)，输入实现见 [composer](../packages/chat/src/ui/composer/)。

正式 API 的投递方式是 `start`、`queue`、`steer`；运行中拒绝 `start`，队列与回执规则见 [HostApi 提交](host-api.md#提交与回执)。网络断线只恢复连接和快照，不自动重发 prompt。Host 重启将未完成提交标记为中断，不重放模型调用。

模型连接失败且自动重试结束后，输入框为空、没有附件或技能引用时，右下角显示“恢复当前任务”；错误行不增加操作。恢复请求等待期间不能重复提交，空输入按 Enter 不恢复。有草稿时仍显示发送，恢复不清空草稿。存在未结束 Goal 时仍使用目标状态条的恢复，普通恢复入口隐藏，Host 也拒绝该操作，避免绕过目标暂停和用量限制。

恢复只接受当前分支最新可重试错误的原生 entry ID，通过内部 `pi:recover` 控制接口继续原会话，不新增用户消息、不重发原始任务。Pi `context_edit` 省略尾部失败助手消息，保留此前成功回复和工具结果；聊天与会话树隐藏已省略的错误，原始 JSONL 记录保留用于记账。重新打开会话仍采用省略后的上下文。恢复沿用失败轮次的任务模式和当前访问权限，不自动修改输入框的模式选择；若当前模式与失败轮次不同，必须先手动切回对应模式才能恢复。中断中的文本可能重新生成，执行结果不确定的外部操作仍需先核对。

实现见 [恢复判定](../packages/pi-runtime/src/sdk/recovery.ts)、[SDK 会话](../packages/pi-runtime/src/sdk/session.ts) 和 [输入框按钮](../packages/chat/src/ui/composer/composer-toolbar.tsx)。

## 编辑用户消息

点击用户消息的“编辑”后重新发送，会覆盖这条输入，并删除它原来的回复及后续对话，再从编辑位置生成回复。原会话身份和编辑位置之前的上下文保持不变，不保留可切换的消息版本。取消编辑不修改会话记录。运行中和暂停后也可进入编辑；进入或取消编辑不停止原任务。编辑框底部可选择模型与思考强度，发送时先停止旧执行及子任务，再按所选配置重发；成功后后续消息沿用该配置。未投递的旧队列移入当前窗口的待恢复列表，不自动发送。“从这段回复新建会话”仍用于创建独立会话，不属于消息编辑。

点击“停止当前任务”后，未执行队列保留。主输入框调整的模型或思考强度先暂存；清空输入后点击“继续当前任务”，按所选配置继续已有对话，保留历史，不重新覆盖原用户消息。有草稿时发送新的消息。需要替换原输入时，使用消息的“编辑”入口；覆盖只修改对话历史，不撤销工具已经产生的文件修改。

实现见 [SDK 会话](../packages/pi-runtime/src/sdk/session.ts) 与 [聊天输入状态](../packages/chat/src/ui/use-chat-session.ts)。

## 上下文窗口

聊天右侧工具目录的“上下文窗口”默认显示主会话。通过面板顶部的“子代理”可查看该代理实际请求的用量、分类地图、400 格、原文、回复与历史曲线。输入框上下文圆环提供直达入口；旧会话没有采集记录时不补造历史。采集独立于面板是否展开，窗口容量来自本次模型目录，正文默认仅内存保留；数据含义、临时会话隔离及可选归档见[会话上下文窗口](context-window.md)。

## 草稿与历史搜索

Desktop 和 Web 将文字草稿、已选技能引用和队列模式保存到当前界面的 `localStorage`，按 Host 与正式会话 ID 隔离。刷新页面后恢复；发送请求尚未确认时保留原草稿，成功后清理，等待期间输入的新草稿不被清理。实现见 [composer-drafts.ts](../packages/app-ui/src/session/composer-drafts.ts)。

图片只保留在窗口内，不写入 `localStorage`；存在未保存图片、浏览器禁用存储或空间不足时，离开页面会要求确认。草稿是未加密的浏览器本地数据，不跨设备同步；清理网站数据也会清理草稿。

侧栏搜索可按服务和项目筛选。标题即时匹配，正文输入停顿 250ms 后在所属 Host 检索，只返回命中摘要，不把完整历史传到界面。每次请求最多 100 个会话，每个请求最多并行读取 4 个文件；界面分批请求，结果每次展开 100 条。

正文搜索包含会话文件中保存的用户与助手消息及分支正文，不搜索思考、工具输出和图片。打开结果进入该会话，不自动切换到命中的旧分支。单个 Host 搜索失败时保留其他 Host 的结果并显示错误；关闭搜索或更改查询后不再采用旧响应。入口见 [历史检索](../packages/history/src/server/session-search.ts) 和 [搜索窗口](../packages/workspace/src/ui/sidebar/session-search-dialog.tsx)。

## 侧边临时聊天

右侧工具列表提供“侧边聊天”入口。首次打开时，临时聊天绑定当前会话的项目或 Worktree，并继承模型、思考强度、Agent 插件选择和访问权限。它使用独立消息上下文，之后切换主会话不会改变已绑定的目标；侧边聊天不进入历史、最近会话或搜索。

收起右侧栏、切换工具或切换主会话不会删除侧边聊天，也不会中断后台执行。关闭侧边聊天标签时，Host 停止所属任务并清理临时数据；关闭失败时标签保留，界面允许重试。

客户端在断线宽限期内重连可以恢复临时会话；超过宽限期后 Host 清理该会话。Host 启动时清理上次运行遗留的临时会话目录。

## 持续子代理

子代理由 [coordinator.ts](../packages/subagents/src/server/coordinator.ts) 管理身份、父子树、容量、邮箱与调度。[Host 协作桥](../packages/host/src/collaboration-bridge.ts) 校验真实 Worker 身份，不接受客户端伪造工具调用。每个子任务有独立 Worker 和 Pi JSONL，共享父任务工作目录。

| 工具              | 行为                                                                 |
| ----------------- | -------------------------------------------------------------------- |
| `spawn_agent`     | 创建子身份与首次任务；`task_name` 用职责明确的 snake_case 短名       |
| `send_message`    | 投递阶段反馈；等待反馈的原任务在原会话继续，已结束任务只保存到邮箱   |
| `followup_task`   | 保留 agentId 和 JSONL；空闲时开启新 runId，运行中按顺序排队          |
| `interrupt_agent` | 中断目标任务，保留身份供后续使用                                     |
| `list_agents`     | 查询任务树与状态，不消费邮箱                                         |
| `wait_agent`      | 等待并读取消息与结果；结果写入 Pi JSONL 后确认已读                   |
| `finish_agent`    | 子代理确认整个委派任务完成后提交最终报告；回复结束后向委派方交付结果 |

工具参数见 [Agent 入口](../packages/subagents/src/agent/entry.ts) 和 [协作契约](../packages/contracts/src/collaboration.ts)。当前上限为 4 个活动子 Agent、仅一层子代理、16 个子身份；等待子任务仍占活动容量。旧角色定义与启用字段保留兼容，不是使用协作工具的前提。

同一任务内使用 `send_message` 反馈、`wait_agent` 等待，收到消息后继续执行；多轮协作保留原 task、runId 和原生会话。普通回复只结束本次模型输出，子任务继续等待反馈；未主动向委派方发送的阶段正文会自动反馈一次。只有调用 `finish_agent` 且本次回复结束，才标记任务完成并提交最终结果。需要验收的任务先等待确认；仍有未读反馈或活动下级任务时拒绝完成。`followup_task` 用于派发下一项任务。

父代理调用 `wait_agent` 时，如果直接子代理已停止生成、尚未调用 `finish_agent`，且没有待处理反馈、暂停或清理等阻塞，立即返回 `feedbackRequired`，无需等待超时；没有更高优先级消息时，`wakeReason` 为 `feedback_required`。父代理应检查阶段回复，通过 `send_message` 提交修改意见或要求完成收尾。即使已有下一项任务排队，当前任务也必须先完成；重复等待不会推动它。委派时应将禁止工具的要求限定为文件、网络等业务动作，保留协作报告与收尾能力；明确禁止 `finish_agent` 的冲突需要澄清，不能自动标记完成。

发送和等待均支持 agentId、完整 taskPath、下级或同级任务短名；短名重合时优先下级，跨层使用完整路径。子代理可等待委派方或主代理的消息，祖先任务结束不会代替消息唤醒。等待超时不完成任务；暂停期间保存反馈，恢复后继续原任务。停止和中断后的迟到消息不会重新启动任务。

同一条反馈只通过等待结果或普通消息投递接收一次。已经开始普通投递的反馈不再复制到 `wait_agent.messages`，等待结果的 `notifiedBy` 记录发送方；正文随普通消息写入原会话。历史中的等待结果也参与消息去重。

在“设置 → Agent → 子代理”配置默认模型和默认思考强度，选择后自动保存到当前 Host。两项独立设置，未配置时继承主会话派发任务时的模型和实际原生思考档位，再按子模型能力调整；根会话选择 Ultra 时先转换为根模型的最高可用原生档位，不继承 Ultra 策略。用户明确指定的单次配置优先于默认值。`spawn_agent` 和 `followup_task` 的 `model`、`thinking_level` 均支持省略或传 `null`，两者都表示使用默认继承规则；接口要求填写所有字段时传 `null`，不要为满足 schema 擅自指定模型或档位。设置仅影响之后新建或续派的任务，运行中及已排队任务保留原配置；发送反馈不会切换模型。指定模型不可用时拒绝派发，不自动回退。只有主会话可以创建和续派一级子代理；旧多层记录保留读取、中断和清理能力，不能续派二级任务。

子任务继承父级有效权限、工作区、任务模式、外部 Agent 选择和资源快照；权限不超过父级上限，不能更换目录取得新写入范围。排队、暂停后恢复和复用身份时，在实际启动及提交提示词前重新核对父级当前权限；受限子任务不加载外部 Agent 或 MCP。默认 `fork_turns=all` 从最新闭合历史取安全分支，父历史只作为模型背景，委派消息指定当前子任务；`none` 使用新上下文。分支与来源边界见 [safe-session-fork.ts](../packages/pi-runtime/src/safe-session-fork.ts) 和 [agent-conversation.ts](../packages/pi-runtime/src/agent-conversation.ts)。

```mermaid
sequenceDiagram
  participant Parent as 父 Worker
  participant Host as Host 协调器
  participant Child as 子 Worker
  participant UI as 根会话界面
  Parent->>Host: spawn_agent
  Host->>Child: 创建继承权限与模式的 Pi 会话
  Child-->>Host: 状态、结果与待答问题
  Host-->>UI: 更新任务树和交互快照
  Parent->>Host: wait_agent
  Host-->>Parent: 结果邮箱
  Parent->>Host: 结果写入 JSONL 后确认已读
  Parent->>Host: followup_task
  Host->>Child: 同一身份开始下一轮
```

每轮根任务更新 `rootTaskId/epoch`，事件还携带 runId 和执行代次。普通来源消息也在安全边界写入 JSONL 后按 messageId 确认；进入投递队列不等于落盘或已读。每个父子 Worker 分别持有外部插件租约。主任务停止和 Host 退出取消后代及未启动任务；插件切换等待相关执行与租约，不为切换取消任务。

协作身份、邮箱和计划元数据按根分片保存到 `state/collaboration/`（旧版本为 `collaboration.json`），子会话继续保存在 `data/sessions/` 下。Host 重启恢复身份与历史，将原未完成任务记为中断，不自行续跑。

从一段回复新建会话时，只复制这段记录里出现过的已结束子代理：新身份、新会话文件，任务路径保持不变，原会话继续使用原来的子代理。复制进来的那次运行不再在主对话合成第二条状态。子代理仍在运行或排队时不能新建。活动服务不随分叉继承。

## 子代理的界面与交互

主会话只显示子任务完成等简短阶段，普通对话和会话树过滤内部报告、身份及控制消息。自动续跑使用隐藏 custom message，不新增用户 JSONL 节点或改写草稿。子身份也从普通最近会话与项目计数中排除。

[右侧子代理面板](../packages/app-ui/src/panels/subagents-panel.tsx) 按已开启与已结束分组，后代按层级缩进。详情按持久 `conversationOrigin` 边界展示子任务自己的消息、思考、工具、错误与后续轮次，不展示模型继承的父历史，不改变根会话选择，也不提供编辑、分支或输入。

旧子会话通过原生 header 的 `parentSession` 和共同 entry IDs 恢复边界；无法确认时明确报错，不猜测裁剪或改写 JSONL。子任务提问进入根快照，回答按实际源 sessionKey、agentId 和执行代次处理，避免误答其他子任务。

## 规划模式与计划文件

输入 `/plan`、`/计划` 或 `/计划模式` 激活输入区的计划标记。纯命令只切换后续输入的模式，带正文时发送计划任务；关闭标记返回执行模式。权限或模式切换必须等待主任务及子任务树结束，包括等待、排队、暂停待启动与清理任务；存在比目标权限更高的后台服务时先停止服务。检查失败保留原状态，不改变正在运行的轮次。解析规则见 [normalizePlanMessage](../packages/contracts/src/plan.ts)。

规划模式保留内置读取、搜索、协作、提问与保存计划。命令在只读沙箱运行，文件修改由沙箱拦截，不再使用命令字符串黑名单；行为指令仍禁止实施和外部写入。codemode 可编排可用内置工具，每个嵌套调用仍经过同一权限检查。实现见 [plan-mode.ts](../packages/pi-runtime/src/extensions/plan-mode.ts)。

Plan 始终使用本地只读有效权限，即使会话选择完全权限；权限选择器显示只读，退出后恢复原选择。Plan 不导入或初始化任何插件 Agent，不发现外部工具、不连接 MCP，也不根据 MCP 注解提供例外；保存的插件选择仍保留。沙箱不可用时不能进入或执行 Plan，历史与设置仍可使用。

命令可以使用私有临时目录，Host 可保存聊天、计划、可视化与必要元数据；这些入口不接受任意输出路径。文件只读不提供网络隔离或秘密文件读取隔离，不保证上传和远端接口无副作用。子代理继承父级上限，不能向普通模式子任务派发消息绕过限制。权限边界见 [权限与沙箱](configuration.md#权限与沙箱)。

```mermaid
%%{init: {"theme": "dark"}}%%
flowchart TD
  Input["规划输入"] --> Research["默认执行只读调研"]
  Research --> Wait["子任务结束并读取结果"]
  Wait --> Save["根 Agent 保存计划"]
  Save --> Card["对话内计划节选"]
  Card --> Full["按需在侧栏打开全文"]
  Card --> Decision["底部实施、调整或跳过"]
  Decision -->|实施| Run["校验计划修订和权限后发送"]
  Decision -->|调整| Research
  Decision -->|跳过| Draft["保留草稿和模式，恢复普通输入框"]
```

只有规划模式根 Agent 可保存计划，子任务或其队列未结束、结果未读时拒绝保存。每个会话只维护一份当前方案，普通输入和“调整要求”都更新该方案。需要独立方案时新建会话。界面不显示版本号，内部修订用于拒绝过期引用。

正文在 `data/plans/<sessionId>/<id>.md`，当前状态和候选元数据在 `state/collaboration/plans.json`。`save_plan` 返回「计划已提交」时，Host 已写入候选正文。直接调用在原生工具结果中记录完整方案，`codemode` 内调用在子调用结束时将完整结果写入该分支的嵌套交互条目。两种记录落盘后都触发 Host 确认，发布 `plan_state_changed` 并将卡片定位到发起保存的回复。同一脚本可以继续提交下一版。刷新和重启沿当前原生分支恢复最后一次成功保存的方案，压缩后的模型消息不是恢复依据。旧索引中的孤立文件继续保留，但不展示、不实施。分叉继承分叉点之前的方案内容，并使用新会话自己的文档身份。

```mermaid
%%{init: {"theme": "dark"}}%%
flowchart LR
  A[候选正文及元数据] --> B[原生工具结果落盘]
  B --> C[当前分支计划状态]
  D[历史编辑提交] --> E[投影保留分支]
  E --> C
  C --> F[唯一卡片、侧栏和实施入口]
```

保存后不自动打开侧栏。唯一卡片位于最新保存方案的回复处，只显示节选，提供保存 Markdown、复制全文和侧栏打开。卡片、侧栏和实施读取同一份当前正文。底部“实施此计划？”复用模型与思考强度选项；Host 校验计划归属和内部修订，读取实际保存的正文，不信任客户端提交的计划正文。

进入历史消息编辑时，临时隐藏编辑点之后的方案并隐藏实施入口；取消编辑恢复原展示。新用户消息落盘且历史替换提交后，恢复编辑点之前最后一份有效方案；此前没有方案则清空。提交前失败恢复原历史和方案，提交后模型失败不恢复已被撤销的内容。编辑时同时移除该消息自己的隐藏计划上下文。所有窗口接收完整替换状态，清空后的迟到事件不能重新添加旧方案。

实施保留已有草稿，不自动附带未发送内容；沿用执行权限，只读权限需要先选择允许修改的权限。跳过或关闭仅恢复普通输入框，不发送消息、不切换模式，同一内部修订不重复询问；方案更新或回退后可重新确认。调整文字随会话草稿保存，临时隐藏、刷新及提交失败不会丢失。正在调研、切换、编辑或等待交互时不提供实施操作。实现见 [plan-decision.tsx](../packages/app-ui/src/panels/plan-decision.tsx)。

## 对话任务进度

“设置 → 常规 → 会话 → 任务进度”默认开启。Desktop 和 Web 共享当前执行 Host 的设置，每轮开始时取值。关闭后已有清单仍可展开。普通任务和规划任务都可使用 `update_plan`，正式实施方案仍通过 `save_plan` 保存。

模型以 `{ steps: [{ id, title, status, reason? }], taskId? }` 提交完整清单。步骤 ID 唯一，最多一项进行中。状态为 `pending`、`in_progress`、`completed` 或 `blocked`，仅受阻项可带原因。同一轮的调用沿用同一任务。跨轮续做时，首次调用带回原 `taskId`。新任务省略它，使用发起任务的原生用户消息 entry ID。无效更新返回错误，保留上次有效进度。

正常续做时，模型从原生 `update_plan` 调用读取步骤，从成功结果读取 `taskId`。主会话也可以用 `taskProgress.list` 查回当前分支已保存的清单。发生压缩时，如果保留的调用和结果不足以还原当时最后一次成功更新，Worker 会在压缩摘要后补入那份清单。此后工具更新追加在对话末尾，重新打开会话时仍按原压缩点恢复。

成功的原生工具结果保存完整清单。同一 `toolCallId` 在同一用户轮次重放相同清单时复用原回执，参数冲突会报错。对话汇总当前分支每个任务的最新成功结果，在对应轮次显示卡片。任务完成后自动折叠，中断时保留最后成功提交的步骤。刷新、恢复、编辑与分叉使用各自保留的历史。

`taskProgress.list` 和卡片共享 `phase`、`completed` 与可选的 `focusStepId`。阶段包括 `running`、`paused`、`interrupted`、`blocked`、`completed` 和 `historical`。点击继续后，Worker 将本次运行区间关联到原生用户条目。另发一条无关消息时，上个任务保留自己的步骤和阶段。列表翻页使用包含任务投影的修订，途中状态变动时从首页重新读取。[共享任务投影](../packages/contracts/src/task-progress.ts) · [Host 读取入口](../packages/host/src/session-read-operations.ts)

## 持久目标 Goal

在输入框选择 `/goal`、`/目标` 或 `/目标模式`，填写目标后发送。纯命令只打开目标标记或已有目标详情，不创建目标或调用模型；`/goal <正文>` 直接创建并执行。图片和技能使用现有附件入口。创建标记与 Plan 一样，悬停或键盘聚焦时显示关闭按钮，点击取消创建并保留草稿，不弹出说明窗口。

已有目标显示在输入框上方的独立状态条，包含状态、目标摘要、用量和累计执行时间；右侧可以清除、暂停或恢复、展开详情。新目标仅从主输入框的 `/` 菜单创建。会话运行或已有未完成目标时不能创建新目标。

Goal 绑定正式 `SessionRef`，每个会话只有一个当前目标；未完成目标需要编辑或清除后才能替换。它独立于 `TaskMode`，执行使用普通模式。Desktop 和 Web 共用 Host 调度；切换聊天或关闭 Web 页面不会停止已开始的目标，Host 退出会停止执行。

| 命令           | 行为                             |
| -------------- | -------------------------------- |
| `/goal pause`  | 暂停目标并停止当前轮和后代任务   |
| `/goal resume` | 检查执行条件后恢复目标           |
| `/goal edit`   | 暂停后打开目标正文编辑           |
| `/goal clear`  | 停止并清除当前目标，保留会话记录 |

详情显示状态、累计 Token、累计执行时间、最近进展和停止原因。编辑目标保留已用 Token 与执行时间。进入 Plan、停止会话或提交历史消息编辑时暂停目标；退出 Plan 和新分支均不自动启动目标。Host 重启核对原生会话中的用量后保留暂停状态，需要手动恢复。

```mermaid
flowchart TD
  Input["用户提交目标"] --> Host["Host 保存 state/goals.json"]
  Host --> Worker["Worker 执行普通任务"]
  Worker --> Settle["agent_settled 与用量核对"]
  Settle --> Gate{"目标活跃且执行空闲"}
  Gate -->|是| Continue["隐藏 continuation"]
  Continue --> Worker
  Gate -->|否| Wait["等待队列、交互或用户控制"]
```

状态为 `active`、`paused`、`blocked`、`usage_limited`、`complete`。用户队列、待答交互、重试和子代理协作唤醒优先于 Goal 续跑。同一真实阻塞连续三轮才进入 `blocked`；连续三轮没有实质执行也会停止并显示原因。

执行持久目标的根 Agent 可按需通过 `get_goal` 刷新状态，并通过 `update_goal` 记录进展或提交完成证据；已有目标快照时不必每轮读取。普通对话、子代理和非执行状态不提供目标工具，过期目标提示不会进入下一轮模型上下文。完成前需要逐项核对原目标，Host 同时检查子任务、未读结果、交互、工具和用户队列。

目标元数据保存在数据目录的 `state/goals.json`，图片与执行正文由 Pi JSONL 保存；首轮输入尚未成功写入原生会话时，目标存储暂存输入，恢复后重试首轮，确认原生记录后移除暂存。用量沿用 Pi 的 `totalTokens`，包括缓存、目标所属子代理、上下文压缩和有用量的失败调用；按原生记录去重。服务商未提供有效用量时，标记统计不完整；已知用量继续累计。

实现入口是 [目标服务](../packages/goals/src/server/service.ts)、[目标工具](../packages/goals/src/agent/entry.ts) 和 [目标详情](../packages/goals/src/ui/goal-control.tsx)。
