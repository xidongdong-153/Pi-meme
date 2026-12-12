---
description: '会话上下文窗口的入口、请求采集、分项估算、正文保留与只读接口'
status: implemented
paths:
  - packages/context-window/src/
  - packages/contracts/src/context-window.ts
  - packages/pi-runtime/src/sdk/context-observer.ts
  - packages/app-ui/src/panels/context-window-tool.tsx
---

# 会话上下文窗口

在聊天右侧工具目录中打开“上下文窗口”，或点击输入框上下文圆环浮层中的“查看上下文窗口”。主会话或其 Swarm 成员已有真实主请求摘要，且聊天已有正式记录时，工具目录显示入口。有摘要但正文未留存时仍可查看摘要。面板绑定明确的 `SessionRef`，不使用另一个窗口的当前选择。旧 Host 未声明 `context-window` capability 时隐藏该入口。

面板顶部的“查看对象”默认选择主会话。有成员运行时，可按名称和状态选择 Swarm 成员。用量、分类、正文、回复和历史曲线一起切换到该对象的最新可解析请求。旧成员运行需要有实际采集记录才能显示用量。输入框圆环只显示主会话用量，新会话尚未产生上下文用量时不渲染。

入口与输入框共用 `list({ limit: 1 })` 的摘要状态，订阅建立后补读，按 `context-window/resync` 事件和前台刷新更新。首次未知和查询失败不冒充空记录；同目标短暂失败保留最后确认值。已有标签不会因摘要归零或断线被关闭，确认能力撤销时才清理实例。

上下文圆环在压缩成功后主动刷新，按当前分支保留的系统提示、工具和消息估算占用，并以 `~` 标记；不会继续展示压缩前请求的占用和分类。请求快照与会话统计携带原生压缩条目 ID，压缩后第一条真实主请求到来时即可恢复请求占用与分类，无需等待回复完成。失败或取消压缩不改变该标记；重新打开会话后仍按当前分支判断。面板中的历史继续保留真实请求，不把压缩后的估算写成新的请求。

卡片沿用 Magpie 的布局、七分类、非线性地图、400 格窗口、分类筛选、默认八行内容和请求历史曲线。点击地图、图例或内容行查看正文，点击历史曲线固定旧请求，“返回实时”恢复最近一次可解析的主请求；最新请求中断或无法解析时保留此前真实卡片和历史，并说明当前显示的是最近可用快照。正文按需读取，支持 Reply、分页、复制和内联位图；切换会话或隐藏面板会关闭正文窗口。卡片按自身宽度使用 420/520 断点，并同时支持系统和应用的减少动态效果设置。

## 数据含义

[长工具输出](sessions.md#提示与工具按需加载)在聊天中保留原文，上下文窗口显示发给模型的首尾片段和后续续读内容。比较一次任务的用量时，选取同一用户输入到首次最终回复之间的全部主请求。分别汇总输入、缓存读取和输出，包含续读与按需加载工具增加的请求。计费还取决于模型对各项的单价。

系统提示、工具、技能、记忆、文件、工具结果、对话的分类与 token 估算移植自 Magpie。ASCII/CJK、工具定义、图片、read/MCP 与原生协议的处理保留其规则。它不是对 Pi 标签或 codemode 的另一次语义分类。

- **生成中的估算**优先使用当前分支上同一模型最近一次有效计量（含当时的输出），只估算此后新增的消息。首个请求、压缩或上下文编辑后的首个请求、找不到匹配计量的请求，以及钩子返回新 payload 的请求，都按实际发送的内容估算。圆环以虚线表示估算。估算达到模型窗口时显示“估算达上限”，点击可查看具体 token 数。插件原地修改请求或前后两次改写方式不同时，历史计量与本次输入之间仍可能有较大偏差。
- **已计数**表示服务商已返回本次输入用量，等于 `input + cacheRead + cacheWrite`。圆环以实线显示这一占比。还有余量但四舍五入会得到 `100%` 时，显示 `>99%`。
- **分类与细项**按请求内容估算，再按当前显示的总量等比例校准。`prompt.tokens` 是当前总量，`prompt.counted` 标记是否已取得本次服务商计量。新快照在校准时用 `prompt.payloadTokens` 保留按请求内容估算的原始值。
- **容量**：使用本次请求模型目录声明的窗口，不表示远端路由最终选中模型的真实容量。目录缺失时显示未知，不使用固定容量补齐历史。
- **缓存**按本次输入展示。「未从缓存读取」等于总输入减去 `cacheRead`，包含需要重新计算的历史。全部输入来自缓存时显示 `100%`，部分命中经取整达到 100% 时显示 `>99%`。当前 SDK 将缺失的缓存计数归一化为零，因此面板将零保留为未知，正的 `cacheRead` 才能确认命中。
- **历史**：仅展示启用本实现后采到的真实请求，不从旧 JSONL 重建或伪造快照。请求数表示运行时逻辑请求，不承诺等于服务商内部每一次重试。

列表默认只含所选对象的主请求。摘要、缓存预热、输入提示和未知来源通过 `includeAuxiliary` 显式查询。主请求使用当前原生会话、原始 payload hook、默认 stream 函数和 Context 身份联合判定；已确认主 Context 的复用归为预热。虚拟模型递归保留同一个私有调用标记，避免双重采集。

## 采集与存储

观察器装饰同一个 ModelRuntime 的 `stream` / `streamSimple`，保留原认证与 SDK stream 函数身份。先执行原 payload hook，再记录 `replacement === undefined ? payload : replacement`，并原样返回原 hook 的结果。不会提前读取 `result()` 或启动第二个流消费者；取消和原错误继续返回原调用者。

含 getter、Proxy、可执行 `toJSON` 或非普通 JSON 对象的自定义 payload 标为不可读，避免观察器额外执行其序列化副作用。逻辑 payload 不等于最终网络字节：SDK 的 WebSocket delta、远程 Magpie 的后续重写以及上游重试可能继续改变线上请求。只保存白名单路由模型标识，不保存认证头、环境变量或完整响应头。正文里原本由用户或模型输入的内容仍会原样包含在快照中。

Worker 通过专用桥发送快照，Node Host 是唯一写入者。正文不进入聊天消息、Pi JSONL、普通会话快照或控制事件日志；控制事件只携带请求 ID 和修订。观察错误不阻断模型执行。

| 内容              | 保留方式                                                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 请求摘要          | `runtime/state/modules/%40pi-meme%2Fcontext-window/<session-hash>/<request-hash>.json`，保留 30 日，总量清理上限 200 MiB |
| 请求与 Reply 正文 | 默认仅 Host 内存，全 Host 最近访问最多 10 个请求、合计 64 MiB；单份请求或 Reply 最多 32 MiB                              |
| 可选正文归档      | 设置 → 通用 → 会话 → “归档上下文正文”，默认关闭；开启后在同一目录保存 gzip，清理上限 1 GiB、30 日                        |
| 临时会话          | 仅对应临时运行目录的摘要和内存正文，不写永久 gzip；关闭、会话删除和启动扫尾沿用临时会话清理                              |

容量和日期清理在启动、定期更新及归档写入后执行。正文过期或被逐出后，摘要仍可展示；正文入口明确返回不可用。已保存的归档不因关闭开关立即删除，之后不再新增归档。完整正文与回复可能包含私人信息，开关只控制归档，不改变原会话保存方式。

Reply 超额时保留开头并标明截断，密封思考不解密。图片只允许限额内的 PNG/JPEG/GIF/WebP 内联 data URL，不访问远程 URL、SVG 或任意路径。Host 重启后内存正文不可恢复；未结束请求显示为中断。

Worker 最多四条并发采集通道、128 个排队请求，活动与排队正文合计最多 64 MiB；单份分类摘要另限 256 KiB，超限明确标为不可解析。同请求按 payload → terminal 保序；过载先丢正文，队列全部占满时可丢观测事件，均不等待存储后才继续模型。该限制意味着极端过载时历史可能缺项。

## 只读接口

能力契约见 [context-window.ts](../packages/contracts/src/context-window.ts)，所有调用都先校验 Host、会话存在性、临时会话归属及关闭状态。`ContextWindowTarget` 包含根会话的 `hostId`、`sessionId` 和可选的成员运行 `agentId`。各对象的请求单独编号，分页和正文读取使用同一个目标。省略 `agentId` 时读取主会话，列表另附有主请求快照的 `subagents`（ID 和名称）。旧 Host 的列表缺省此字段，界面沿用主会话视图。Agent 读取自己的临时执行根时使用 Host 绑定的执行身份；显式读取其他临时会话仍校验原归属，客户端不能传入该执行身份。Desktop、Web 和远程转发使用同一 HostApi 与现有 HTTP/WebSocket 通路。

| 方法                  | 参数（省略共同的第一个 `ContextWindowTarget`）                        | 返回                                                                     |
| --------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `contextWindow.list`  | `{cursor?,limit?,includeAuxiliary?}`                                  | 摘要列表；每页最多 100 条，默认仅主请求                                  |
| `contextWindow.get`   | `requestId`                                                           | 单个摘要与正文可用状态                                                   |
| `contextWindow.item`  | `{requestId,payloadRevision?,kind,itemId?,offset?,limit?}`            | 最多 100 个项目及 piece 元数据，无正文或图片数据                         |
| `contextWindow.reply` | `requestId`                                                           | Reply piece 元数据及截断标记                                             |
| `contextWindow.piece` | `{requestId,payloadRevision?,kind,itemId?,pieceIndex,offset?,limit?}` | 最多 20000 个 UTF-16 字符，序列化文本另限 48 KiB，按实际返回偏移继续读取 |
| `contextWindow.image` | `{requestId,payloadRevision?,kind,itemId?,pieceIndex}`                | 受限内联位图                                                             |

`kind` 使用七分类；读取回复时 `piece/image` 可传 `reply`。项目 ID 是稳定编码的分类、tag、名称组合，不使用行号。摘要的 `revision` 随更新递增，`payloadRevision` 表示正文版本；分页可携带后者，版本改变时明确拒绝继续读取，避免拼接不同版本。界面在 payload 改变时关闭旧正文窗口。极小文本分页仍保留完整代理对，偏移以返回的 `nextOffset` 为准。`memory/archive/off/missing/cut/unread/too-large/pending` 表示可用位置或失败状态，不把不可用内容替换为空正文冒充成功。

Agent 通过 [Host 内置工具](host-system-tools.md) 的同名 `contextWindow.*` 只读操作访问，`args` 为 `[query-or-requestId, ContextWindowTarget?]`。默认只读摘要，正文和图像必须显式调用对应方法；Plan 不因此获得写权限。

代码、样式、布局算法及模型图标衍生自 [Magpie](https://github.com/yetone/magpie)，保留 MIT 声明，见 [第三方许可](../THIRD_PARTY_NOTICES.md)。
