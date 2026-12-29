---
description: 'Pi 会话与 Worker 生命周期、思考强度与 Ultra、输入队列、Swarm、Plan 与 Goal'
status: implemented
paths:
  - 'packages/pi-runtime/src/session-pool.ts'
  - 'packages/pi-runtime/src/sdk/session.ts'
  - 'packages/pi-runtime/src/sdk/message-projection.ts'
  - 'packages/pi-runtime/src/sdk/agent-guidance.ts'
  - 'packages/pi-runtime/src/turn-change-store.ts'
  - 'packages/pi-runtime/src/extensions/tool-output.ts'
  - 'packages/automation/src/agent/subagents/swarm-status.ts'
  - 'packages/pi-runtime/src/agent-conversation.ts'
  - 'packages/pi-runtime/src/safe-session-fork.ts'
  - 'packages/pi-runtime/src/session-thinking.ts'
  - 'packages/contracts/src/pi.ts'
  - 'packages/contracts/src/file-references.ts'
  - 'packages/config/src/ui/models/model-picker-popover.tsx'
  - 'packages/app-ui/src/app.tsx'
  - 'packages/app-ui/src/session/side-chat-session.tsx'
  - 'packages/pi-runtime/src/extensions/plan-mode.ts'
  - 'packages/automation/src/**'
  - 'packages/host/src/collaboration-bridge.ts'
  - 'packages/contracts/src/collaboration.ts'
  - 'packages/contracts/src/plan.ts'
  - 'packages/contracts/src/goal.ts'
  - 'packages/automation/src/**'
  - 'packages/automation/src/**'
  - 'packages/contracts/src/service-activity.ts'
  - 'packages/conversation/src/ui/chat/composer/**'
  - 'packages/conversation/src/ui/chat/conversation/user-message-content.tsx'
  - 'packages/conversation/src/ui/chat/model/swarm-turns.ts'
  - 'packages/app-ui/src/panels/subagents-panel.tsx'
  - 'packages/app-ui/src/panels/swarm-status.ts'
  - 'packages/app-ui/src/panels/swarm-members.tsx'
  - 'packages/app-ui/src/panels/swarm-board-post.tsx'
  - 'packages/app-ui/src/panels/swarm-graphs.tsx'
  - 'packages/contracts/src/swarm.ts'
  - 'packages/app-ui/src/panels/plan-panel.tsx'
  - 'packages/app-ui/src/panels/plan-card.tsx'
  - 'packages/app-ui/src/panels/plan-decision.tsx'
  - 'packages/app-ui/src/panels/side-chat-panel.tsx'
  - 'packages/app-ui/src/session/composer-drafts.ts'
  - 'packages/conversation/src/**'
  - 'packages/conversation/src/**'
  - 'packages/host/src/memory-coordinator.ts'
  - 'packages/automation/src/agent/memory/entry.ts'
---

# 会话与协作

Desktop 和 Web 使用同一 Host 会话实现。Pi SDK 负责原生 JSONL、恢复、分支与压缩；内置历史模块只索引、查询、导出和展示，不提供任意存储替换。源码入口是 [会话池](../packages/pi-runtime/src/session-pool.ts)、[SDK 会话](../packages/pi-runtime/src/sdk/session.ts) 和 [历史模块](../packages/conversation/src)。

## 会话与 Worker 生命周期

正式控制接口创建会话时立即保存稳定 `SessionRef`，首次写入 Pi JSONL 后再绑定文件路径；空会话也有独立身份。内部 `sessionKey` 是当前进程的映射，不能代替持久目标。协议见 [HostApi](host-api.md)。

新建会话、选择历史或切换页面先读取本地投影，首次发送才创建或恢复所属 Worker。每个执行会话持有独立 Worker，切换页面后该 Worker 继续处理已发送消息。打开历史后启动 Worker 时，扩展收到 `session_start` 的 `resume` 事件。当前 Host 新建的分支首次启动 Worker 时，扩展收到 `fork` 及来源会话文件。

会话完成后，侧栏用蓝点标记未读回复；打开该会话并在前台查看聊天正文后清除。停留设置页、完整视图的工具标签或后台窗口时不会标为已读。Host 按正式会话身份保存回复版本和交互请求的查看记录，Desktop、Web 与不同浏览器地址共享同一状态；任一端查看后广播刷新其他端，断线重连后重新读取。客户端不再使用 localStorage 的已读记录或基线。

查看确认绑定正文已呈现的原生回复 entry ID 与内容修订，不使用客户端时间；运行中不确认完成回复。旧回复确认不能清除新回复：若提交的完成 token 已过期，Host 拒绝并要求重新读取。Host 先原子保存 `runtime/state/session-attention.json`，成功后广播 `sessions-changed`；失败保留原已读状态。列表携带已读记录修订，客户端拒绝早于已确认写入的快照。

首次启用 Host 共享已读时，将当时已有完成回复初始化为已读，因此升级前尚未查看的回复蓝点会清除；已有待答交互保留提醒。初始化只执行一次，重启、接入新设备和清除浏览器数据不会重新初始化。损坏或不可读取的状态文件会报错，不静默重置。会话成功删除时，查看记录随持久清理流程删除。

会话或所属 Swarm 成员等待提问、确认等交互时，侧栏显示“需要用户输入”，提醒显示期间隐藏会话行的置顶按钮。查看实际展示的交互卡片后，各端清除该次侧栏提醒；仍排队未展示的提问和新请求继续提醒。查看记录使用真实来源、执行代次和请求 ID，不会提交或取消交互，聊天中的交互卡片和等待状态继续保留；回答、取消或超时后结束等待。实现见 [Host 查看服务](../packages/host/src/session-attention.ts)、[持久查看记录](../packages/conversation/src/server/workspace/session-attention-store.ts) 和 [客户端查看上报](../packages/conversation/src/ui/workspace/use-session-attention.ts)。

界面保留最近 20 个会话的视图缓存，切回时先显示已有正文和草稿，定位到最新消息，再校验 Host 快照。新建时立即显示空白草稿并允许输入文字；Host 确认正式身份前禁止发送和配置写入，创建失败保留草稿供重试。切换完成的快照同时返回正式会话身份，界面无需再请求解析一次。

界面首屏请求最近 60 条消息，页首向前扩展至完整用户轮次。更早记录使用原生 entry ID 分页读取；刷新保留已展开的起点，起点被历史撤销移除后回到最近记录。不带分页参数的内部快照和正式 HostApi 仍返回完整投影。界面历史沿当前分支保留压缩前的消息和各次压缩记录；压缩只缩短模型上下文，不截断可翻阅历史。当前分支的正文替换与省略继续生效，不混入其他分支。单会话身份解析不扫描全部历史；命令按资源修订复用，资源变更后失效，插件策略读取不等待纯技能扫描。

主聊天区域保留最近 3 个会话的实际面板。切换到已缓存会话时可以立即阅读、滚动和复制；Host 确认前不能发送、撤销或分叉。同步失败保留缓存正文，点击“重试同步”重新确认；已删除会话不再保留。隐藏面板通过 React `Activity` 停止订阅、滚动观察和计时器，输入框与 Host 事件订阅仍只有一套。

原生历史的消息偏移和有效分支映射保存在 `runtime/cache/session-history/`，消息正文仍从原始 JSONL 按页读取。首次打开需要建立索引；文件未变化时可跨 Host 重启复用。Host 已确认的普通追加可以更新索引尾部；分支、撤销、压缩、文件替换或旧版格式不满足增量条件时重新投影或走完整读取。索引可以删除和重建，不改写原生历史。后台预取只保留一个待执行任务，点击读取优先。

界面读取使用 `SessionWindow.details = 'deferred'`，先返回消息窗口、必要状态和当前页的模型变化；附件目录在打开对应面板时读取完整快照。`historyRevision` 防止迟到详情覆盖已变化的历史，`historyDetails` 区分完整详情和省略详情。Worker 在返回窗口快照前完成消息分页，分页结果不覆盖 Host 的完整历史副本。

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

Worker 创建时固定技能资源快照与外部插件代次。资源变更发布新修订后，相关任务和未答交互结束才退役旧 Worker；新一轮读取新修订。纯 Agent 插件版本可共存，共享 Server 组切换需等待所属调用和租约释放，详见 [插件生命周期](plugins.md#释放与更新)。

模型配置修改保留空闲检查、恢复状态捕获、写文件、重连和恢复顺序。失败保留会话身份、正文和已保存配置。打开历史会话、分叉或重连时，原模型不可用则按新会话的默认顺序选择替代模型。输入框上方会显示原模型和当前替代项。原生思考强度回退使用该模型的设置或全局默认值，并按模型能力调整；已选择的 Ultra 在回退模型支持推理时保留，否则降为关闭。没有可用模型时需要先配置模型。模型与命令缓存随重连失效。

## 提示与工具按需加载

[运行时](../packages/pi-runtime/src/sdk/agent-guidance.ts)保留项目指令和自定义系统提示。模型支持推理且本轮已开启时，项目服务和可视化工具通过 `tool_search` 按名称加载，也可在 Codemode 中用 `describeTool` 查询后调用。关闭思考或模型不支持推理时，这几项会直接声明，并提供简短操作指引。纯文本模型另有文本观察提示。权限、Plan 和插件准入不随推理能力放宽。

Codemode 默认仅内联脚本工具的命名空间，参数通过 `searchTools`、`describeTool` 和 `describeNamespace` 查询。显式配置 `codemode.inlineBudget` 或 `mode: "only"` 时遵循 Pi 配置。脚本调用 `manage_service`、`read_visualization` 和 [`system_read`](host-system-tools.md#操作目录) 直接得到结构化结果，旧脚本应移除对这些返回值的 `JSON.parse`。

[长输出处理](../packages/pi-runtime/src/extensions/tool-output.ts)在工具回合结束时保留原文，向当前分支追加一次模型可见的摘要。成功的命令、文件读取、搜索和 Codemode 纯文本结果超过 8192 个 UTF-16 单元时，模型收到首尾片段、缺口和续读引用。错误、图像、交互产物与已有分页的系统工具保留原处理。`read_tool_output({ref,offset,limit})` 默认每页 3072 单元，脚本取 `text` 并沿用 `nextOffset`。续读范围以 Pi 工具原先返回的内容为准。若工具自身已截断，按尾部的原始提示获取剩余部分。引用只在原会话对应分支、相同有效权限与任务模式下可读，后续替换或删除使引用失效。聊天仍显示原文，[上下文窗口](context-window.md)展示实际请求。

## 思考强度与 Ultra

模型原生 `ThinkingLevel` 为 `off/minimal/low/medium/high/xhigh/max`，实际可用档位由模型能力决定。会话使用 `SessionThinkingLevel`，在原生档位之外增加 `ultra`；只有已知支持非关闭推理档位的模型才开放 Ultra。Ultra 发给 Pi SDK 和提供商前转换成该模型**最高可用原生档位**，不会把 `ultra` 当作 provider effort。例如最高支持 `xhigh` 的模型使用 `xhigh`，不支持 `max` 时不会强行发送 `max`。Max 仍是模型原生档位。

Ultra 鼓励协调者及早通过 Swarm 分派适合并行的工作，再审阅并整合结果。简单或紧密耦合的任务可以直接处理。成员使用原生思考档位，派工继续遵守权限、模式和模型选择规则。[Swarm 蜂群协作](#swarm-蜂群协作)

主聊天和侧边聊天的模型选择器开放 Ultra；模型默认值、Swarm 成员默认值和定时任务配置仍只接受原生档位。复用模型选择器但未开放 Ultra 的入口，会将已有会话选择映射回原生档位显示。会话策略独立保存在当前 JSONL 分支的检查点中；恢复和分支回退读取该分支状态，启动成员任务时仅继承根会话的原生思考档位。

来源：[档位契约与映射](../packages/contracts/src/pi.ts)、[会话策略与委派提示](../packages/pi-runtime/src/session-thinking.ts)、[SDK 会话](../packages/pi-runtime/src/sdk/session.ts)、[模型选择器](../packages/config/src/ui/models/model-picker-popover.tsx) 和[安全分支](../packages/pi-runtime/src/safe-session-fork.ts)。

## GPT 速度

在主聊天或侧边聊天中打开模型选择器，点击思考滑块左上角的闪电即可开关 Fast。关闭时，默认使用 Fast 的模型切到「标准」，其他模型恢复「跟随默认」。速度与思考强度分开保存。Fast 请求优先处理，可能增加 API 费用或订阅用量。

| 选择     | OpenAI API 与已声明能力的兼容网关                                   | Codex 订阅                                    |
| -------- | ------------------------------------------------------------------- | --------------------------------------------- |
| 跟随默认 | 保留模型或网关的请求配置；未配置时省略 `service_tier`，由服务端决定 | 模型目录默认 Fast 时发送 `priority`，其余省略 |
| 标准     | 发送 `service_tier: "default"`                                      | 省略 `service_tier`，覆盖模型默认 Fast        |
| Fast     | 发送 `service_tier: "priority"`                                     | 发送 `service_tier: "priority"`               |

选择按会话、分支和服务商下的模型 ID 记忆。切回同一模型时会恢复上次选择，切回「跟随默认」也会保存。新聊天从「跟随默认」开始。普通会话分叉继承分叉点的选择，Swarm 成员使用自己的配置。运行中切档作用于下一条输入，排队消息保留提交时的速度。速度不同的消息须单独执行。

上下文窗口的「速度」可查看用户选择、发出的请求字段和服务端报告的档位。服务端未报告时显示「未报告」。Codex 订阅返回的 `auto` 或 `default` 无法确认实际处理档位。[OpenAI Fast 模式](https://developers.openai.com/api/docs/guides/fast-mode)

## 记忆与会话来源

[内置记忆](memory.md)默认关闭。自动学习只接纳普通任务、`turbo`（完全权限）、正式根会话的新用户轮次；临时会话、Swarm 成员、定时执行和内部续行不作为来源。Host 在轮次开始时签发票据，并在真实 `agent_settled` 后读取当前分支新增的原生条目，不扫描已有历史回填；复制或分叉旧消息不会自动取得新学习授权。

记忆按会话或压缩窗口锁定紧凑快照并在模型请求时临时注入，发给 provider 前按记忆代次、主开关及已注入条目的修订做准入校验，不追加到 Pi JSONL，也不改写指令文件。关闭、删除、清空或修改已注入条目能阻止旧快照继续发送并撤销未提交任务，已获准的模型请求和已有聊天内容仍保留。

历史撤销会撤销旧来源；会话删除先持久暂停来源，再按真实删除结果清理或恢复。失去来源支持的自动条目撤销，用户手工锁定条目保留。来源信息包含 `SessionRef`、原生 `entryId` 和内容修订，不能用客户端时间或数组下标代替。详见 [来源与恢复](memory.md#来源删除与恢复)。

## 当前活动：项目服务

Agent 通过内置 `manage_service` 工具启动常驻项目服务，例如 `pnpm run start:web`。工具提供 `start`、`list`、`logs`、`stop`；构建、测试等短命令使用 Windows 的 `powershell` 或 macOS/Linux 的 `bash`。启动命令须前台运行，不使用后台运行、`nohup` 或 daemon；不接管已有 PID。`start` 可传正整数 `timeout`，单位为秒；不传则持续运行，超时后停止整棵进程树。

服务归属正式根会话，Swarm 成员启动的服务也显示在根会话，并标明来源。Host 从真实 Worker 校验来源、有效权限和任务模式，沙箱模式（`review`/`auto`）下的受管服务仍使用原工作区的 `AccessSandbox` 授权。`/plan` 下 `manage_service` 的 `list`/`logs` 可读，`start`/`stop` 受策略层写保护约束，每次均需确认且不开放会话/全局范围授权。

右侧工具目录在有启动中、运行中或停止中服务时显示“活动”及数量。面板可复制命令、查看只读日志和直接停止服务；停止调用 Host 控制接口，不发送聊天消息或启动模型轮次。最后一个服务结束后入口隐藏，已经打开的标签保留结果；关闭、切换或刷新后不恢复空标签。

Agent 本轮结束、停止响应、Worker 回收、切换会话、关闭工具标签和刷新页面都不停止已移交 Host 的服务。用户明确停止或 Host 正常退出才清理；删除会话前先停止所属服务，失败则不删除。应用内切换 Git 分支、维护存储或降低相关权限前，需要先处理活动服务。新分叉不继承旧会话的服务。

停止先请求进程组退出，超时后强制清理；确认清理完成才显示已停止。进程存活只表示“运行中”，不代表 HTTP 已就绪。断线保留最后快照并标记状态待确认，重连后重新读取。远程 Host 的回环地址只能代表 Host 本机，不提供端口转发。

运行记录和日志保留在 Host 内存，不在重启后恢复服务。日志尾部有大小上限，不持续发送给模型。受管执行支持 macOS、Linux/WSL 和 Windows 11 x64。Windows 通过随包原生程序在创建进程时加入 Job，禁止 breakaway，控制管道断开或 Job 最后一个句柄关闭时终止关联进程；完全权限服务停止时先尝试 `CTRL_BREAK`，三秒后强制终止。受限服务使用 PSEC，并直接终止其 Job；文件与网络边界见 [Windows 隔离](configuration.md#windows-隔离)。其他平台被强制终止、系统崩溃或程序主动脱离管理时，不保证没有残留进程；应用不会按保存的旧 PID 盲目终止其他进程。

实现见 [活动服务](../packages/automation/src/server/activities/service.ts)、[Agent 工具](../packages/automation/src/agent/activities/entry.ts)、[活动面板](../packages/automation/src/ui/activities/activity-panel.tsx) 和 [活动契约](../packages/contracts/src/service-activity.ts)。

## 对话中的正文与活动

聊天按正文分段显示，同一段内连续发生的思考和工具调用合并为一条活动摘要。顶部计时是整轮工作过程的折叠开关，包含中间正文、思考和工具调用。运行时展开，整轮结束时自动收起，最终回复保留在外面；历史轮次默认收起，可手动展开查看。分段使用现有轮次数据，不修改 Pi JSONL。

每条活动摘要默认折叠。展开后，外层列表随内容撑开，所有条目沿左侧细线缩进排列，随对话滚动。思考过程、执行命令、工具输出和文件差异各有高度上限，超出时在对应详情内滚动。流式更新保留手动选择；总开关收起时保留各活动的展开状态，再次展开可继续查看。查看过程或活动时暂停主消息流的自动跟随，可用回到底部按钮恢复。

总开关与父活动组使用 240ms 的高度和透明度过渡，收起时保留已展开的内容节点。活动摘要展开时显示向下箭头，折叠时可通过悬停或键盘聚焦查看箭头。当前运行的父活动摘要复用思考文字从左到右的扫光，以重复光带连续循环，图标复用思考呼吸动画，暂停、等待回答和完成后停止；减少动态效果设置会关闭动画。

助手消息的复制和分叉操作只出现在每条用户输入对应的最终回复下方，整轮结束后显示。成员状态行切开的中间正文和正在生成的正文均不显示消息操作。查看后续运行时，历史轮次的最终回复仍保留操作。

父摘要显示累计活动，图标与颜色不随单次工具开始或结束切换，不另加处理状态行。提问工具显示等待回答，失败调用在折叠时保留失败标记。点击含失败的摘要会展开对应工具详情。耗时仍按整轮统计并扣除暂停区间。实现见 [活动分段](../packages/conversation/src/ui/chat/model/activity-summary.ts)、[轮次渲染](../packages/conversation/src/ui/chat/conversation/assistant-turn.tsx) 和 [活动详情](../packages/conversation/src/ui/chat/conversation/activity-group.tsx)。

## 本轮文件变更

运行中，输入框上方显示本轮文件数和新增、删除行数；悬停或聚焦后显示文件列表。结束后，回复下方保留变更卡片，默认列出 3 个文件；“查看变更”打开右侧变更面板，点击文件可直接查看该文件的差异。活动中的编辑和创建条目显示行数，悬停时以红绿区分；新建文件尾部显示蓝点，覆盖已有文件显示“已编辑”。成功且有差异记录的条目可点击或通过 Enter、空格展开，显示文件名、增删统计、行号、语法高亮和复制 Diff 按钮；长内容在 256px 高度内滚动。

记录本会话及所属成员的 `edit`、`write`，包括 codemode 内的嵌套调用。成员保留自己工作目录的记录；使用根目录的成员也按派工时的主会话用户消息 entry ID 合并差异。Host 按写入顺序保存同一文件本轮首次修改前与最后写入后的净差异。快照保存在会话 JSONL 旁的 `<会话文件>.changes/`，删除会话时一并清理。分叉只继承对话内容，旧快照保持在原会话。

单轮变更卡片中的“撤销”恢复本轮首次修改前的内容，新建文件会被删除，不修改 Git 暂存区。运行中的任务不能撤销；文件存在后续修改、路径变化，或本轮两次写入之间被其他操作修改时，拒绝整轮撤销。撤销结果保存在 Host，重新打开会话后仍显示已撤销。撤销用户消息时，也会按同一规则聚合从目标消息起多轮未撤销的文件净变更，供确认时一并回退。

## 输入、插话与队列

每条输入保存自己的 `mode`，包含发送、插话、排队、撤回和失败重试；后续队列项不跟随界面当前的规划开关变化。运行时插话、队列新增与编辑要求使用当前任务模式；旧持久队列的模式若不匹配，暂停并保留原输入，需编辑或移除后继续。空闲会话的插话与后续输入统一经过主发送入口，切换模式前仍检查任务树与后台服务。停止后仅剩暂停标志、没有排队输入或活动子任务时，可以手动切换权限或模式。结构见 [QueuedInput](../packages/contracts/src/plan.ts)，输入实现见 [composer](../packages/conversation/src/ui/chat/composer/)。

正式 API 的投递方式是 `start`、`queue`、`steer`；运行中拒绝 `start`，队列与回执规则见 [HostApi 提交](host-api.md#提交与回执)。网络断线只恢复连接和快照，不自动重发 prompt。Host 重启将未完成提交标记为中断，不重放模型调用。

模型连接失败且自动重试结束后，输入框为空、没有附件或技能引用时，右下角显示“恢复当前任务”；错误行不增加操作。恢复请求等待期间不能重复提交，空输入按 Enter 不恢复。有草稿时仍显示发送，恢复不清空草稿。存在未结束 Goal 时仍使用目标状态条的恢复，普通恢复入口隐藏，Host 也拒绝该操作，避免绕过目标暂停和用量限制。

恢复只接受当前分支最新可重试错误的原生 entry ID，通过内部 `pi:recover` 控制接口继续原会话，不新增用户消息、不重发原始任务。Pi `context_edit` 省略尾部失败助手消息，保留此前成功回复和工具结果；聊天隐藏已省略的错误，原始 JSONL 记录保留用于记账。重新打开会话仍采用省略后的上下文。恢复沿用失败轮次的任务模式和当前访问权限，不自动修改输入框的模式选择；若当前模式与失败轮次不同，必须先手动切回对应模式才能恢复。中断中的文本可能重新生成，执行结果不确定的外部操作仍需先核对。

输入框与已发送用户消息共享 6 类行内实体渲染：Skill、Agent Plugin、MCP、`@文件`、`/swarm` 以及文件选中引用（[输入框编辑器](../packages/conversation/src/ui/chat/composer/composer-editor.tsx)、[用户消息渲染](../packages/conversation/src/ui/chat/conversation/user-message-content.tsx)）。其中 Agent Plugin 提及通过 Pi 自定义条目 `pi-meme.plugin-mentions` 按对应用户消息 `entryId` 独立持久化并参与历史投影与索引，不污染发送给模型的 prompt 文本；乐观发送、刷新恢复、排队/插话与撤销回填全程保持双端一致（[消息投影](../packages/pi-runtime/src/sdk/message-projection.ts)、[插件标签](../packages/conversation/src/ui/chat/composer/editor-plugin-tokens.ts)）。

文件选中多标签引用由 [file-references.ts](../packages/contracts/src/file-references.ts) 定义契约：在文件工作台（代码、Markdown 或 Diff）划词后可将多处选区（单条消息上限 32 条）作为行内标签加入主聊天或侧边聊天输入框，每条引用携带来源工作区 `WorkspaceRef`（隔离跨会话与远程 Host 并支持点击回跳）、相对路径、行号范围或 Markdown 标题锚点及截断后的片段（单条最多 200 行 / 8 KiB）。提交时由 `fileReferencesBlockText` 序列化为固定标题结尾块并附带正文 UTF-16 `offset`：未保存变更（`dirty`）、Diff 选区或不超过 20 行的短选区自动内联片段，较长的已保存代码仅传定位信息供模型按需读取。渲染与撤销回填通过 `parseFileReferencesBlock` 还原为可点击回跳的行内标签，消息复制与摘要使用可读短标签（[文件引用标签](../packages/conversation/src/ui/chat/composer/editor-file-ref-tokens.ts)、[撤销回填](../packages/conversation/src/ui/chat/composer/restore-user-message.ts)）。与网页批注、附件同时存在时，严格按 `正文 → fileReferences → browserAnnotations → chat-attachments` 顺序序列化（[image-attachment.ts](../packages/conversation/src/ui/chat/composer/image-attachment.ts)），并在历史显示、排队编辑和撤销回填时按严格逆序剥离。

实现见 [恢复判定](../packages/pi-runtime/src/sdk/recovery.ts)、[SDK 会话](../packages/pi-runtime/src/sdk/session.ts) 和 [输入框按钮](../packages/conversation/src/ui/chat/composer/composer-toolbar.tsx)。

## 撤销用户消息

点击用户消息的“撤销到此处”会先弹出确认窗口并只读预检（不启动休眠 Worker）：若从该消息起存在未撤销的文件变更，确认窗口会列出多轮合并后的文件增删摘要，并默认勾选“回退文件更改”；若文件已在外部被修改或跨轮记录中断，仍可取消勾选仅撤销对话记录。确认后先暂停活跃 Goal、清空未投递队列并停止当前执行及子任务树；若勾选回退文件，则在文件回退屏障下原子校验并恢复目标文件（文件回退失败时直接报错返回，不破坏会话历史）。随后将原生 JSONL 回退到目标用户消息之前、清理被移除轮次的 `.changes/` 记录，并把原消息正文、附件、网页批注、技能、插件提及与文件选中引用等完整回填到底部输入框，未投递的旧队列移入当前窗口的待恢复列表。撤销首条用户消息后保留空会话身份不被误删。“从这段回复新建会话”仍用于创建独立会话，不属于消息撤销。

点击“停止当前任务”后，未执行队列保留。主输入框调整的模型或思考强度先暂存；清空输入后点击“继续当前任务”，按所选配置继续已有对话，保留历史，不回退原用户消息。有草稿时发送新的消息。需要修改并重发历史输入时，使用消息的“撤销到此处”入口回填至底部输入框后再发送。

实现见 [SDK 会话](../packages/pi-runtime/src/sdk/session.ts)、[多轮文件回退](../packages/pi-runtime/src/turn-change-store.ts)、[撤销确认窗口](../packages/conversation/src/ui/chat/conversation/undo-message-dialog.tsx) 与 [聊天输入状态](../packages/conversation/src/ui/chat/use-chat-session.ts)。

## 上下文窗口

聊天右侧工具目录的“上下文窗口”默认显示主会话。可通过面板顶部的对象选择查看 Swarm 成员实际请求的用量、分类地图、400 格、原文、回复与历史曲线。输入框上下文圆环提供直达入口；旧历史只展示已有的采集记录。采集独立于面板是否展开，窗口容量来自本次模型目录，正文默认仅内存保留；数据含义、临时会话隔离及可选归档见[会话上下文窗口](context-window.md)。

## 草稿与历史搜索

Desktop 和 Web 将文字草稿、已选技能引用、插件提及、文件选中引用（写入时按 32 KiB 片段总预算压缩）和队列模式保存到当前界面的 `localStorage`，按 Host 与正式会话 ID 隔离。刷新页面后恢复；发送请求尚未确认时保留原草稿，成功后清理，等待期间输入的新草稿不被清理。实现见 [composer-drafts.ts](../packages/app-ui/src/session/composer-drafts.ts)。

图片只保留在窗口内，不写入 `localStorage`；存在未保存图片、浏览器禁用存储或空间不足时，离开页面会要求确认。草稿是未加密的浏览器本地数据，不跨设备同步；清理网站数据也会清理草稿。

侧栏搜索可按服务和项目筛选。标题即时匹配，正文输入停顿 250ms 后在所属 Host 检索，只返回命中摘要，不把完整历史传到界面。每次请求最多 100 个会话，每个请求最多并行读取 4 个文件；界面分批请求，结果每次展开 100 条。

正文搜索包含会话文件中保存的用户与助手消息及分支正文，不搜索思考、工具输出和图片。打开结果进入该会话，不自动切换到命中的旧分支。单个 Host 搜索失败时保留其他 Host 的结果并显示错误；关闭搜索或更改查询后不再采用旧响应。入口见 [历史检索](../packages/conversation/src/server/history/session-search.ts) 和 [搜索窗口](../packages/conversation/src/ui/workspace/sidebar/session-search-dialog.tsx)。

## 侧边临时聊天

右侧工具列表提供“侧边聊天”入口。首次打开时，临时聊天绑定当前会话的项目或 Worktree，并继承模型、思考强度、Agent 插件选择和访问权限。它使用独立消息上下文，不支持 Swarm（输入区禁用 `/swarm` 补全与标记，Host 关闭临时会话的 Swarm 工具装配与接口调用并返回「临时会话不支持 Swarm」），之后切换主会话不会改变已绑定的目标；侧边聊天不进入历史、最近会话或搜索。

收起右侧栏、切换工具或切换主会话不会删除侧边聊天，也不会中断后台执行。关闭侧边聊天标签时，Host 停止所属任务并清理临时数据；关闭失败时标签保留，界面允许重试。

客户端在断线宽限期内重连可以恢复临时会话；超过宽限期后 Host 清理该会话。Host 启动时清理上次运行遗留的临时会话目录。

<a name="持续子代理"></a>

## Swarm 蜂群协作

在聊天输入框发送 `/swarm 目标`，Host 为当前会话建立 Swarm，主 Agent 执行提交的目标。也可以在斜杠菜单或手机输入框「＋」菜单选择「发起 Swarm」，填写目标后发送。普通聊天首次委派单项任务时也会为该会话建立 Swarm。桌面可从右侧工具「Swarm」或回复底部的「打开 Swarm UI」入口打开协作面板，手机可从「工作区产出」或回复底部的「打开 Swarm UI」入口打开。

协调者是主会话。每位成员有稳定的 `memberId`，派工后绑定独立的 Pi 会话和 Worker，每次执行用 `runId` 识别。团队成员数量和同时运行人数均无固定上限。

显式 `/swarm` 的协调者先按交付结果创建或复用工作组，通常为 1 至 6 个，再在派工时指定组。组名使用用户语言描述交付物，执行和复核写成组内任务。一次检查横跨两个交付时，复核任务挂在其中一组并引用另一组的结果。用户单独要求审计报告等产物时，可为这份交付另设工作组。紧耦合的交付由一人负责，能独立推进的交付可以并行。追加工作优先复用已经结束上一轮的合适成员。普通单项委派可直接添加一名成员。[协调者指引](../packages/automation/src/agent/subagents/entry.ts)

概览按各任务的状态统计进度。成员生成结束、任务完成和团队结束由各自的状态表达。协调者关闭团队后，可以在同一聊天的新一轮明确派工，沿用原团队并保留任务、帖子和成员历史。[协作契约](../packages/contracts/src/swarm.ts)

普通聊天先提供 `enable_swarm`，调用后从下一次模型请求起展开协作工具，激活本身不会派工。显式 `/swarm`、Ultra、已派发成员和仍有待处理协作任务的会话自动展开。新一轮按当前任务重新选择。停用 Swarm 后普通会话不注册协作入口，Plan 的保存能力独立保留。

[团队摘要](../packages/automation/src/agent/subagents/swarm-status.ts)默认省略任务说明，对长标题、职责、结果等给出预览。`swarm({action:"status",task_id})` 读取单项任务，`full:true` 读取完整团队详情，帖子仍通过消息板分页。

| 模型工具       | 用途                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------ |
| `swarm`        | 管理团队、成员和任务。协调者可以查看状态、查询模型、加人派工、调整分组与模型、停止成员和完成协作 |
| `post_message` | 在团队板发帖。用 `@名称`、工作组或 `@all` 点名，用 `#编号` 引用原帖                              |
| `read_board`   | 按帖子游标、编号或条数读取团队板                                                                 |
| `swarm_wait`   | 等待点名、后续派工或团队停滞提醒，从上次读到的帖号继续                                           |

[Host 协作桥](../packages/host/src/collaboration-bridge.ts) 以已绑定的执行身份校验工具调用。[团队账本](../packages/automation/src/server/subagents/swarm-ledger.ts) 记录每条帖子的稳定号码、作者、引用与发帖当时的收件人。入板、投递和已读各有状态。投递与已读依据成员实际收到的原生输入或工具结果确认，按编号读取可以确认单条帖子，连续已读位置按当前游标之后实际连续读到的帖子推进。

`swarm_wait` 挂起成员的工具请求。若等待中的成员收到后续任务，工具返回 `task_queued` 和新任务 ID。成员先收尾当前任务，Host 再以独立的 `runId` 派发后续任务。若协调者和团队都在等待或已经停下，还有待处理的任务，Host 向正在无限期等待的协调者返回 `stalled` 和相关任务 ID。同一轮相同的板上活动与任务状态只提醒一次。成员在运行、等待用户输入、启动或清理，或有人设置了等待期限时，Host 继续等待相应事件。协调者空闲时，多条非任务待投递帖子会合并为一次唤醒，并跳过已读、重复及团队已收敛的历史补发；无新增面向用户内容时使用 `[SWARM_SILENT]` 静默确认。[工具实现](../packages/automation/src/agent/subagents/swarm-tools.ts) · [等待与派发](../packages/automation/src/server/subagents/swarm-dispatch.ts)

后台 Swarm 同步轮次在运行时与历史投影中携带 `turnOrigin` 来源标记，与普通用户轮次隔离：不会合并吞并主会话最终交付，静默或纯同步轮次不在主聊天区渲染，也不会刷新会话未读完成时间、任务中断状态、输入框提示或触发记忆学习。主聊天区同时隐去 Swarm 内部工具行与纯 Swarm 成员状态行，也不在输入框上方叠加 Swarm 卡片，仅在涉及 Swarm 的助手回复底部保留「打开 Swarm UI」跳转入口。[来源投影](../packages/pi-runtime/src/sdk/message-projection.ts) · [轮次过滤](../packages/conversation/src/ui/chat/model/swarm-turns.ts)

在「设置 → Agent → Swarm」可配置直属成员的默认模型和原生思考档位。派工时优先采用显式选择。协调者派工时可用 Host 的成员默认值，其余情况沿用派工会话的实际模型和原生档位。成员从 Host 的可用模型目录取模型，继承上级的资源快照与插件租约。任务模式和权限受根会话与上级的有效设置约束（`narrowPermissionPreset`）。Plan 成员沿用 `mode: 'plan'`，在策略层保护写入并禁止创建独立工作副本。

成员可沿用上级的工作目录（`inherit`），或从根会话当前 Git HEAD 建立独立副本。`share` 创建共享 Git 对象与引用的分离 HEAD worktree，`branch` 创建独立本地仓库，不配置默认远程。两种副本都从同一已提交基点检出，并保留当前项目子目录。创建副本需要工作区写权限。停止或自然结束会保留工作目录，移除成员时仍有待交接的文件或 Git 记录则保留副本并报告原因。[工作副本](../packages/automation/src/server/subagents/swarm-workspace.ts)

```mermaid
%%{init: {"theme": "dark"}}%%
sequenceDiagram
  participant C as 协调会话
  participant H as Host
  participant L as 团队账本
  participant M as 成员会话
  C->>H: 分派任务和公开分工
  H->>L: 保存成员、任务和分工帖
  H->>M: 在获准的工作区执行
  M->>H: 发帖并点名接手者
  H->>L: 保存帖子、收件人和投递状态
  H-->>C: 按点名与运行状态安排唤醒
  C->>H: 按帖子号补读并继续处理
```

持久会话的团队账本随根会话保存，原生执行正文由 Pi JSONL 保存。正常关闭 Host 时，空闲或已完成且没有活动子任务的根会话保留原状态。Host 重启后可读取板与任务记录，未完成的运行和派发会留下中断或阻塞状态。临时会话（侧边聊天）不支持 Swarm。旧会话的成员运行、邮件与已保存的计划仍可读取，旧的定向邮件保持原有记录和可见范围。[数据目录与存储](storage.md)

点击「继续当前任务」或「恢复当前任务」时，活跃团队的中断成员和任务摘要进入协调者的模型上下文。协调者先核对当前进度，再用 `swarm` 的 `retry` 动作和 `task_id` 向原成员重派一项任务，可用 `description` 更新说明，也可按需调整负责人或取消任务。成员在明确重派前保持中断状态。[协作派发](../packages/automation/src/server/subagents/swarm-dispatch.ts)

有原负责人的中断任务可从「Swarm → 概览」展开任务所在线程，点击「重试」并确认。重试会为该任务开启一次新运行，并沿用原成员的对话和工作区。也可以点击「复制续派指令」，粘贴到同一会话的聊天中发送。[Swarm 面板](../packages/app-ui/src/panels/swarm-overview.tsx)

从一段回复新建会话时，只复制分叉点已出现且结束的成员运行。复制后的成员有新身份和会话文件，任务路径保留。创建分叉需要等待相关运行与排队任务结束，活动服务仍绑定原会话。

<a name="子代理的界面与交互"></a>

### 查看协作与历史

[Swarm 面板](../packages/app-ui/src/panels/subagents-panel.tsx) 集中呈现 Swarm 状态与操作：右侧工具标签带静态状态标识，面板内按「实时运行中 / 任务已完成·待关闭 / 已结束」展示当前状态，未关闭时提供一键「结束 Swarm」。概览显示团队目标、任务进度、线程和团队成员。展开任务摘要并选择一项，可定位到该任务所在的线程。选中团队成员会筛选任务和线程。进度轴按团队历史展示蜂巢和任务完成数，可拖动分隔线与当前状态对比。打开完整时间线可逐帧查看，或从所选时刻进入关系图回放。[状态摘要](../packages/app-ui/src/panels/swarm-status.ts)

消息板支持组合搜索词、发帖人和发帖时的收件人，可在「筛选」中切换是否跟随最新消息；帖子正文采用共享 Markdown 渲染（兼容 CJK 标点强调）并解析 `#帖号` 跳转与 `@提及`，输入 `#帖号` 后回车可直接定位原帖（[SwarmBoardPost](../packages/app-ui/src/panels/swarm-board-post.tsx)）。成员页将成员按协调者、「活跃」与可折叠的「已停用」（`stopped` / `removed`）分组并按状态优先级排序，顶部「成员」标签计数统计协调者与活跃成员（加旧会话记录）；支持按名称、职责或工作组搜索，点击最近帖子返回消息板，点击有对话入口的成员姓名查看只读运行记录（[SwarmMembers](../packages/app-ui/src/panels/swarm-members.tsx)）。面板展开策略与底部防遮挡布局见 [UI 体验与动效](ui-experience.md)。

关系图中的蜂巢按交付组统计任务。每位成员只显示一次，优先出现在当前运行或待处理任务所属的组。因此跨组复核时，头像可以随任务移动，`@工作组` 仍按发帖时的成员名单投递。没有命名组时，蜂巢按进行中、等待、空闲、已结束展示。提及图显示发帖人到收件人的关系，两张图共用回放位置，可随时返回实时状态。GIF 从已同步历史的零帖位置开始，逐帖回放到末帖，再显示已同步历史结束时的总览。超过 200 条帖子时保留首帖与末帖并均匀抽帧。导出采用所选图型、回放节奏和倍速，提及图也沿用「隐藏非活跃」与「展开 @all」。生成后可预览和下载。

成员详情按持久 `conversationOrigin` 展示成员自己的消息、思考、工具、错误和后续轮次。旧会话依照原生 `parentSession` 和共同 entry IDs 恢复可识别的边界。成员提问进入根快照，回答绑定实际来源和执行代次。

## 规划模式与计划文件

输入 `/plan`、`/计划` 或 `/计划模式` 激活输入区的计划标记。纯命令只切换后续输入的模式，带正文时发送计划任务；关闭标记返回执行模式。权限或模式切换必须等待主任务及子任务树结束，包括等待、排队、暂停待启动与清理任务；存在比目标权限更高的后台服务时先停止服务。检查失败保留原状态，不改变正在运行的轮次。解析规则见 [normalizePlanMessage](../packages/contracts/src/plan.ts)。

规划模式保留内置读取、搜索、协作、提问与保存计划，并与权限预设解耦（进入或退出不再重建沙箱）。`/plan` 在策略层对 `write`、`edit` 及 `manage_service` 的 `start`/`stop` 施加写入保护（强制询问确认且禁用会话/全局授权范围），执行已保存计划时始终暂停等待确认。codemode 可编排可用内置工具，每个嵌套调用仍经过同一权限检查。实现见 [plan-mode.ts](../packages/pi-runtime/src/extensions/plan-mode.ts)。

`/plan` 不改写会话选择的权限预设（`review`/`auto`/`turbo`），退出后直接继续原预设。外部 JS/TS 代码插件仍仅在 `turbo` 下加载，MCP 在全部三档允许装配。OS 沙箱不可用时，`review` 降级为逐条确认，`auto` 禁用并降级为 `review`（`downgradedFrom: 'auto'`）。

命令可以使用私有临时目录，Host 可保存聊天、计划、可视化与必要元数据；这些入口不接受任意输出路径。文件只读不提供网络隔离或秘密文件读取隔离，不保证上传和远端接口无副作用。Swarm 成员继承协调会话的权限上限，按 Plan 的有效权限读取和执行。权限边界见 [权限与沙箱](configuration.md#权限与沙箱)。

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

正文在 `runtime/data/plans/<sessionId>/<id>.md`，当前状态和候选元数据在 `runtime/state/collaboration/plans.json`。`save_plan` 返回「计划已提交」时，Host 已写入候选正文。直接调用在原生工具结果中记录完整方案，`codemode` 内调用在子调用结束时将完整结果写入该分支的嵌套交互条目。两种记录落盘后都触发 Host 确认，发布 `plan_state_changed` 并将卡片定位到发起保存的回复。同一脚本可以继续提交下一版。刷新和重启沿当前原生分支恢复最后一次成功保存的方案，压缩后的模型消息不是恢复依据。旧索引中的孤立文件继续保留，但不展示、不实施。分叉继承分叉点之前的方案内容，并使用新会话自己的文档身份。

```mermaid
%%{init: {"theme": "dark"}}%%
flowchart LR
  A[候选正文及元数据] --> B[原生工具结果落盘]
  B --> C[当前分支计划状态]
  D[撤销历史消息] --> E[投影保留分支]
  E --> C
  C --> F[唯一卡片、侧栏和实施入口]
```

保存后不自动打开侧栏。唯一卡片位于最新保存方案的回复处，只显示节选，提供保存 Markdown、复制全文和侧栏打开。卡片、侧栏和实施读取同一份当前正文。底部“实施此计划？”复用模型与思考强度选项；Host 校验计划归属和内部修订，读取实际保存的正文，不信任客户端提交的计划正文。

撤销历史消息落盘后，恢复撤销点之前最后一份有效方案；此前没有方案则清空，并同时移除目标消息前的隐藏计划上下文。所有窗口接收完整替换状态，清空后的迟到事件不能重新添加旧方案。

实施保留已有草稿，不自动附带未发送内容；沿用执行权限，只读权限需要先选择允许修改的权限。跳过或关闭仅恢复普通输入框，不发送消息、不切换模式，同一内部修订不重复询问；方案更新或回退后可重新确认。调整文字随会话草稿保存，临时隐藏、刷新及提交失败不会丢失。正在调研、切换、撤销或等待交互时不提供实施操作。实现见 [plan-decision.tsx](../packages/app-ui/src/panels/plan-decision.tsx)。

## 对话任务进度

“设置 → 常规 → 会话 → 任务进度”默认开启。Desktop 和 Web 共享当前执行 Host 的设置，每轮开始时取值。关闭后已有清单仍可展开。普通任务和规划任务都可使用 `update_plan`，正式实施方案仍通过 `save_plan` 保存。

模型以 `{ steps: [{ id, title, status, reason? }], taskId? }` 提交完整清单。步骤 ID 唯一，最多一项进行中。状态为 `pending`、`in_progress`、`completed` 或 `blocked`，仅受阻项可带原因。同一轮的调用沿用同一任务。跨轮续做时，首次调用带回原 `taskId`。新任务省略它，使用发起任务的原生用户消息 entry ID。无效更新返回错误，保留上次有效进度。

正常续做时，模型从原生 `update_plan` 调用读取步骤，从成功结果读取 `taskId`。主会话也可以用 `taskProgress.list` 查回当前分支已保存的清单。发生压缩时，如果保留的调用和结果不足以还原当时最后一次成功更新，Worker 会在压缩摘要后补入那份清单。此后工具更新追加在对话末尾，重新打开会话时仍按原压缩点恢复。

成功的原生工具结果保存完整清单。同一 `toolCallId` 在同一用户轮次重放相同清单时复用原回执，参数冲突会报错。对话汇总当前分支每个任务的最新成功结果，在对应轮次显示卡片。任务完成后自动折叠，中断时保留最后成功提交的步骤。刷新、恢复、撤销与分叉使用各自保留的历史。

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

详情显示状态、累计 Token、累计执行时间、最近进展和停止原因。编辑目标保留已用 Token 与执行时间。进入 Plan、停止会话或撤销历史消息时暂停目标；退出 Plan 和新分支均不自动启动目标。Host 重启核对原生会话中的用量后保留暂停状态，需要手动恢复。

```mermaid
flowchart TD
  Input["用户提交目标"] --> Host["Host 保存 runtime/state/goals.json"]
  Host --> Worker["Worker 执行普通任务"]
  Worker --> Settle["agent_settled 与用量核对"]
  Settle --> Gate{"目标活跃且执行空闲"}
  Gate -->|是| Continue["隐藏 continuation"]
  Continue --> Worker
  Gate -->|否| Wait["等待队列、交互或用户控制"]
```

状态为 `active`、`paused`、`blocked`、`usage_limited`、`complete`。用户队列、待答交互、重试和 Swarm 协作唤醒优先于 Goal 续跑。同一真实阻塞连续三轮才进入 `blocked`；连续三轮没有实质执行也会停止并显示原因。

执行持久目标的根 Agent 可按需通过 `get_goal` 刷新状态，并通过 `update_goal` 记录进展或提交完成证据；已有目标快照时不必每轮读取。普通对话、Swarm 成员和非执行状态不提供目标工具，过期目标提示不会进入下一轮模型上下文。完成前需要逐项核对原目标，Host 同时检查子任务、未读结果、交互、工具和用户队列。

目标元数据保存在数据目录的 `runtime/state/goals.json`，图片与执行正文由 Pi JSONL 保存；首轮输入尚未成功写入原生会话时，目标存储暂存输入，恢复后重试首轮，确认原生记录后移除暂存。用量沿用 Pi 的 `totalTokens`，包括缓存、目标所属 Swarm 成员、上下文压缩和有用量的失败调用；按原生记录去重。服务商未提供有效用量时，标记统计不完整；已知用量继续累计。

实现入口是 [目标服务](../packages/automation/src/server/goals/service.ts)、[目标工具](../packages/automation/src/agent/goals/entry.ts) 和 [目标详情](../packages/automation/src/ui/goals/goal-control.tsx)。
