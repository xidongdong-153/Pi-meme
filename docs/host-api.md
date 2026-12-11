---
description: 'HostApi 的稳定目标、HTTP 控制、幂等提交、回执、事件补读和 Node 客户端'
status: implemented
paths:
  - 'packages/contracts/src/app-host.ts'
  - 'packages/contracts/src/swarm.ts'
  - 'packages/contracts/src/model-config.ts'
  - 'packages/models/src/server/model-service.ts'
  - 'packages/contracts/src/image-generation.ts'
  - 'packages/contracts/src/image-library.ts'
  - 'packages/contracts/src/git-review.ts'
  - 'packages/contracts/src/git-availability.ts'
  - 'packages/contracts/src/turn-changes.ts'
  - 'packages/host/src/transport-app.ts'
  - 'packages/host/src/image-uploads.ts'
  - 'packages/client/src/host-client.ts'
  - 'packages/contracts/src/goal.ts'
  - 'packages/contracts/src/plugin-ui-data.ts'
  - 'packages/contracts/src/plugin-ui-message.ts'
  - 'packages/host/src/app-control.ts'
  - 'packages/host/src/control-store.ts'
  - 'packages/goals/src/server/service.ts'
  - 'packages/host/src/workspace-files.ts'
  - 'packages/host/src/terminal-service.ts'
  - 'packages/contracts/src/service-activity.ts'
  - 'packages/activities/src/server/service.ts'
  - 'packages/client/src/app-host-client.ts'
  - 'packages/client/src/node-host-client.ts'
---

# HostApi

本文描述已实现的正式接口。公共类型在 [app-host.ts](../packages/contracts/src/app-host.ts)，实现位于 [app-control.ts](../packages/host/src/app-control.ts)。Server/UI 插件通过 `context.host` 调用，不取得内部 Store、SessionPool 或 Worker。

## 稳定目标与接口组

`ProjectRef = { hostId, projectId }`，`SessionRef = { hostId, sessionId }`，`WorkspaceRef` 接受二者之一。Host 身份在 `runtime/host-id`，项目、会话与操作记录持久化于 `runtime/state/control/`（快照与追加日志）。完整布局见[数据目录与存储](storage.md)。

操作指定目标，不读取或改变客户端的界面选择。会话创建立即持久化身份，首次生成 Pi JSONL 后补充文件绑定；内部 `sessionKey` 不作为公开持久 ID。

读取已有会话时使用现有运行态或保存历史，不调用会话恢复、同步目录或 Worker 初始化。无运行时的会话摘要保留冷态；读历史的前台索引仅在内存建立，不持久化索引或执行资源快照。Agent 当前临时执行会话按 Host 绑定的 reader 授权，其他窗口临时会话仍拒绝。`attention`、队列、交互和协作只读不确认、不消费。目录与会话绑定的刷新属于 Host 启动或已有生命周期，不由读取入口补写。

| 接口组                     | 已实现操作                                                                                                                                                                                                                                                  |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `capabilities()`           | Host 身份、功能及可选文件操作能力                                                                                                                                                                                                                           |
| `models`                   | `list`，查询当前 Host 可用模型，仅读取                                                                                                                                                                                                                      |
| `imageLibrary`             | `list`、`get`、`read`、`import`、`rename`、`remove`；二进制传输客户端另提供可选 `upload`                                                                                                                                                                    |
| `imageGeneration`          | `getConfig`、`saveModel`、`deleteModel`、`setDefault`、`test`，图片模型配置与显式生图测试                                                                                                                                                                   |
| `plugins`                  | `getDefaultAgentPlugins`、`setDefaultAgentPlugins`                                                                                                                                                                                                          |
| `projects`                 | `list`、`get`、`register`、`create`、`rename`、`setPinned`、`deletePreview`、`delete`                                                                                                                                                                       |
| `sessions`                 | `create`、`list`、`get`、`rename`、`setPinned`、`delete`、`attention`、`markRead`、`snapshot`、`history`、`messages`、`message`、`configure`、`submit`、`stop`、`stopTask`、`continueTask`、`pause`、`resume`、`receipt`、`submissions`、`cancelSubmission` |
| `files`                    | `list`、`read`、`preview`、`search`、`write`                                                                                                                                                                                                                |
| `terminal`                 | `open`、`attach`、`input`、`resize`、`close`                                                                                                                                                                                                                |
| `git`                      | `availability`（可选）、`environment`、`snapshot`、`diff`、`review`、`reviewFile`、`reviewOptions`、`turnChangeSummaries`、`turnFile` 只读；`undoTurn` 写入                                                                                                 |
| `interaction`              | `respond`，按根会话或子任务来源回答                                                                                                                                                                                                                         |
| [`swarm`](#swarm-蜂群协作) | `get`、`read`、`create`、`post`、`manage`、`memberHistory`                                                                                                                                                                                                  |
| `agents`                   | `list`、`get`、`stop`                                                                                                                                                                                                                                       |
| `goals`                    | `get`、`start`、`edit`、`pause`、`resume`、`clear`                                                                                                                                                                                                          |
| `schedules`                | `list`、`get`、`create`、`update`、`pause`、`resume`、`delete`、`runNow`、`stopRun`、`runs`、`markRead`、`resetSession`                                                                                                                                     |
| `activities`               | `list`、`logs`、`stop`，查看和停止 Agent 启动的项目服务                                                                                                                                                                                                     |
| `plans`                    | `list`，读取已保存计划                                                                                                                                                                                                                                      |
| `events`                   | `read`、`subscribe`                                                                                                                                                                                                                                         |

`sessions.history` 使用 `offset/limit`，默认 100 条、最大 500 条，返回 `totalMessages/nextOffset`。`sessions.configure` 可修改空闲会话的配置。`accessMode` 和 `mode` 可以一起调整。如果还要改变模型、思考档位、速度或 `agentPlugins`，请另行提交这些变更。携带未变化的字段不受此限制。权限切换还会检查等待、排队中的子任务和更高权限后台服务，失败保留原选择。[HostApi 契约](../packages/contracts/src/app-host.ts) · [思考强度与 Ultra](sessions.md#思考强度与-ultra)

当 `sessions.snapshot` 的 `connection` 带 `taskMode` 和 `accessRevision` 时，调用方可在 `sessions.submit` 附带已读到的 `accessRevision`。Host 对当前运行时修订进行核对，旧值会在接纳前被拒绝。带修订的普通消息沿用 Host 当前的任务模式。显式的 `/plan` 和方案操作仍可以提出模式变更。旧调用方可以省略该字段。

`capabilities().features` 包含 `goals` 时，可以按 `SessionRef` 调用目标接口。`goals.start(ref, { objective, images?, skills?, sourceMessageTimestamp? }, options)` 返回 `{ goal, receipt }`；指定来源时间戳时由 Host 核对当前分支并引用原消息，正文与图片以原生记录为准。已有目标的编辑、暂停、恢复、清除需要 `goalId` 和 `revision`，旧修订会被拒绝。`edit` 只接受新正文且要求执行已停止，保留累计用量和耗时；创建和恢复均以普通模式执行，进入 Plan 会先暂停活跃目标。

目标类型见 [goal.ts](../packages/contracts/src/goal.ts)。`sessions.snapshot` 返回 `goal` 和 `goalsSupported`；`goal_updated`、`goal_cleared` 沿现有事件补读通道发送。提交回执只表示对应提交是否结束，目标是否结束以 `goal.status` 为准。目标持久化、重启恢复和 UI 操作见 [会话与协作](sessions.md#持久目标-goal)。

## 项目与会话管理

连接现有 Host 时，先检查 `capabilities().features` 中的 `project-management` 和 `session-management`。它们分别表示支持项目创建、命名、置顶、预览删除，以及会话命名、置顶、删除。所有写入带 `MutationOptions`，通过 HTTP 调用时幂等键放在请求顶层。`AppProject` 和 `AppSession` 的 `pinned` 返回当前 Host 的置顶状态。

| 操作                                          | 参数与行为                                                                                           |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `projects.create(input, options)`             | `input = { cwd, name? }`；将 Host 上已有的绝对目录登记为项目，与 `register` 相同，不创建磁盘目录     |
| `projects.rename(ref, name, options)`         | 修改项目名称，返回项目                                                                               |
| `projects.setPinned(ref, pinned, options)`    | 显式传 `true` 置顶、`false` 取消，返回项目                                                           |
| `projects.deletePreview(ref)`                 | 返回 `{ revision, sessionCount, warnings }`，供调用方展示删除范围                                    |
| `projects.delete(ref, { revision }, options)` | 删除项目记录及所属会话，保留项目工作目录；预览后会话清单变化时拒绝删除                               |
| `sessions.create(input, options)`             | `input = { project?, name?, configuration? }`；传 `project` 创建项目内新聊天，传 `{}` 创建独立新聊天 |
| `sessions.rename(ref, name, options)`         | 修改会话名称，返回会话                                                                               |
| `sessions.setPinned(ref, pinned, options)`    | 显式设置会话置顶状态，返回会话                                                                       |
| `sessions.delete(ref, options)`               | 复用会话删除流程，清理关联运行、产物引用、终端及客户端引用                                           |

删除返回 `WorkspaceDeletionResult`；调用方须检查 `errors` 和 `warnings`，部分清理失败不能当作全部完成。重试同一请求使用原幂等键；修复问题后重新发起操作需使用新键，项目删除须重新读取预览修订。项目工作目录里的用户文件不随项目删除。

项目与会话名称为 1～500 字符的单行非空文本，保存时去除首尾空白。临时会话的命名、置顶和删除仍由所属客户端管理，不通过新增管理接口操作。

新聊天创建返回稳定 `SessionRef`，不会切换任何客户端的界面选择，也不会自动发送消息或调用模型。机器人保存该 Ref 后，使用 `sessions.submit` 发送消息、`sessions.receipt` 读取执行结果，或订阅事件。编辑会话配置沿用 `sessions.configure`；正文读取沿用 `messages/message/history`，此轮管理接口不提供任意改写历史消息的操作。

```ts
const features = (await host.capabilities()).features
if (!features.includes('project-management') || !features.includes('session-management')) {
  throw new Error('当前 Host 不支持项目与会话管理，请升级 Host')
}
const project = await host.projects.create(
  { cwd: '/absolute/path/on/host', name: '机器人工作区' },
  { idempotencyKey: 'bot-project-42' },
)
const chat = await host.sessions.create({ project, name: '新的任务' }, { idempotencyKey: 'bot-chat-42' })
await host.sessions.setPinned(chat, true, { idempotencyKey: 'bot-pin-42' })
// 独立聊天：host.sessions.create({}, { idempotencyKey: 'bot-standalone-42' })
```

Agent 通过 `system_read/system_write` 调用同一业务 API，写操作仍要求普通任务与完全权限。工具目录、参数顺序及执行中自删限制见 [Host 内置工具](host-system-tools.md#项目与会话管理)。

Agent 的扩展读取目录通过显式业务适配提供会话树、历史分片、配置投影、资源包文件、输入框与客户端状态；不会把任意 RPC 或内部对象暴露为 HostApi。完整映射见 [Agent 读取覆盖](agent-read-coverage.md)。HTTP HostApi 仍按本页的具体接口签名调用，其 `capabilities()` 与 Agent 的分页操作目录不是同一个协议。注册客户端在 HTTP control 与 RPC 中携带 `connectionId`，Host 校验当前连接；Agent 客户端读取进一步固定注册与文档代次，不读取当前界面选择来重定向任务。

## 会话查看状态

`capabilities().features` 包含 `session-attention` 时，`sessions.attention(ref)` 返回该正式会话的 Host 共享查看状态，包括 `revision`、`completionToken`、`completionSource`、`inputRequestIds`、`unread` 和 `inputUnread`。读取不会标记已读。`sessions.markRead(ref, { completionToken?, inputRequestIds? }, options)` 只确认明确提交的内容，写操作携带幂等键；参数中的 token 必须匹配当前回复版本，过期时要求重新读取。交互仅确认仍属于该会话的请求 ID，不回答或取消交互。

查看记录独立于客户端和会话 JSONL，Host 持久化成功后通过内置 `sessions-changed` 广播刷新列表。`revision` 是持久查看记录的修订，不是正文修订；调用方不能将旧响应的标志拼接到新回复 token 上。正文快照的 `sessionAttention` 仅在返回消息包含对应完成版本时携带完成 token。迁移与前台查看条件见[会话与协作](sessions.md#会话与-worker-生命周期)。

## 模型目录

`capabilities().features` 包含 `models` 时，`models.list()` 返回当前 Host 可用模型的白名单投影，不依赖当前界面选择或执行会话。每项包含 `provider/id/name`，以及可选的 API 协议、思考能力和档位、上下文、输出上限、输入类型；不返回 Base URL、请求头、API Key、凭据或文件路径。类型见 [model-config.ts](../packages/contracts/src/model-config.ts)。

模型目录由 Host 启动、模型配置变更与显式重连捕获。`models.list()` 只读取已有模型快照，不为了查询初始化 SDK 模型运行时、恢复会话或验证凭据。

第三方注入的模型归入普通自定义提供商，沿用提交的提供商 ID 和上游模型 ID。配置读写复用已有的认证 RPC，具体参数见[第三方注入自定义提供商](configuration.md#第三方注入自定义提供商)。`HostApi.models` 只提供查询，接入已有 Host 时先查询 capabilities，缺少 `models` 能力时不要调用该组。

```ts
const capabilities = await client.capabilities()
if (capabilities.features.includes('models') && client.models) {
  const models = await client.models.list()
  // 用返回的 provider 与原始 id 配置显式目标会话。
  console.log(models.map(({ provider, id }) => ({ provider, id })))
}
```

## 图片模型配置

`capabilities().features` 包含 `image-generation` 时，`imageGeneration` 提供当前 Host 的图片模型配置。类型见 [image-generation.ts](../packages/contracts/src/image-generation.ts)。`getConfig` 返回修订、默认配置 ID、模型列表、实际 `baseUrl` 和 `hasApiKey`；绑定失效时可有 `credentialError`，不返回 API Key。`saveModel` 可重填 `apiKey`，或传 `clearApiKey: true` 清除，不可同时提供两者。`saveModel`、`deleteModel`、`setDefault` 携带读取时的 `revision`，不使用 `MutationOptions`，过期修订被拒绝。

`test(id)` 明确指定配置并实际生成一张测试图，可能产生费用，不自动重试。返回原生图片与 Host 附件路径；它不修改默认模型，也不验证编辑能力。设置调用不进入控制操作回执或日志，凭据单独保存。Agent 生图和编辑使用绑定执行会话的 Worker 桥接，不通过此设置接口执行。

## 消息查找与分页

SDK 3 的消息数据通过 HostApi 提供。公共类型见 [plugin-ui-data.ts](../packages/contracts/src/plugin-ui-data.ts)，可见内容转换见 [plugin-ui-message.ts](../packages/contracts/src/plugin-ui-message.ts)。

- `sessions.messages(ref, { offset?, limit?, cursor? })`：读取当前原生分支的公共消息投影，默认 100、最大 500 条。返回 `messages/totalMessages/nextOffset/nextCursor/branchRevision/leafId`。
- `sessions.message(ref, { entryId })`：按原生条目 ID 查单条消息。调用 UI SDK 时使用 `MessageRef = { session: ref, entryId }`。
- `messages` 每项包含角色、状态、内容 revision、来源插件与 generation、工具或自定义类型，以及可见 `text`、JSON `data` 和图片元数据。不返回隐藏 thinking、技能展开全文、原始 Pi 对象或图片 base64。
- 持久 ref 只对应原生 `message/custom_message`；流式内容和压缩、分支摘要等合成内容不伪造可操作 ref。assistant 聚合回复保留多个真实 refs，不分配虚构聚合 ID。
- cursor 绑定 session、由 leaf 与消息 sourceEntry 计算的 branch revision，以及下一页 offset；分支或 context edit 改变后返回 `stale-cursor`，调用方应重新读取，不能拼接不同分支。

旧 `sessions.history` 的 offset 接口继续用于既有历史功能。这里改善公共数据契约与 UI 的按需读取，不承诺 JSONL 随机 IO；Host 仍可能读取原生文件并构建分支投影。插件消息动作不提供通用历史修改、删除或工具重跑接口。

## Git 查看与轮次撤销

`capabilities().features` 中的 `git` 表示支持 Git 接口组，其中包含读取和写入；可选 `availability(ref)` 另以 `git-availability` 协商。内置界面的分支切换由 `git-branch-switch-in-place` 协商：`git:switch-branch` 和 `git:create-branch` 返回更新后的 `GitEnvironment`，保留客户端选择与当前会话；未声明此能力的 Host 需要先更新，客户端不会调用旧的会话切换流程。参数与返回类型见 [Git 环境](../packages/contracts/src/desktop.ts)、[Git review](../packages/contracts/src/git-review.ts)、[可用性摘要](../packages/contracts/src/git-availability.ts) 和[轮次变更](../packages/contracts/src/turn-changes.ts)。

- `environment(root)`、`snapshot(root)`、`diff(root, {path,staged?,kind?})` 读取显式 `WorkspaceRef` 的仓库环境、工作区状态和文件差异。
- `review(root, {scope,ref?})` 与 `reviewFile(root, {query,path})` 读取指定范围的变更列表和文件内容。`scope` 为 `uncommitted`、`unstaged`、`staged`、`commit` 或 `branch`；`reviewOptions(root, {search?,offset?})` 提供本地分支和提交候选，不 fetch。
- `turnChangeSummaries(session, entryIds)` 与 `turnFile(session, entryId, path)` 读取保存的轮次快照，`entryId` 为原生用户消息 ID，摘要一次最多 200 个 ID。非 Git 目录也可有轮次记录；已撤销轮次仍可读取历史差异。
- `undoTurn(session, entryId, options)` 使用幂等键恢复该轮记录的文件。Host 拒绝只读会话，工作区修改权限只允许工作目录内路径；还需会话、子任务和相关后台服务满足空闲检查。文件冲突会拒绝撤销，成功不改 Git 暂存区。记录范围与冲突条件见[本轮文件变更](sessions.md#本轮文件变更)。

这些是已认证管理客户端的正式接口；Agent 的 `system_write` 另有普通任务和完全权限要求，不能用该工具门槛替代 `git.undoTurn` 自身的权限规则。内置读取映射见 [Agent 读取覆盖](agent-read-coverage.md)。

## HTTP 与认证

认证、HTTPS 和来源检查见 [Remote](remote.md#认证与连接恢复)。正式控制入口是 `POST /api/control`，内置界面的 `/api/rpc` 继续保留；事件订阅使用 WebSocket `/api/control/events`。改造前的 Host 不接受当前无版本字段的控制请求，连接它们需要先升级 Host；接入方通过 `capabilities().features` 检查具体能力。

以下请求使用示例身份，实际调用前先从 Host 取得目标 Ref：

```json
{
  "hostId": "example-host",
  "clientId": "example-app",
  "method": "sessions.submit",
  "args": [
    { "hostId": "example-host", "sessionId": "example-session" },
    { "delivery": "start", "text": "检查项目状态" }
  ],
  "idempotencyKey": "external-message-42"
}
```

`clientId` 为非空字符串，最多 128 字符；传入 `hostId` 时必须匹配连接目标。业务响应为 `{ hostId, result? , error?: { code, message } }`，控制接口的业务失败也可返回 HTTP 200，调用方必须检查 `error`。`events.subscribe` 不通过该 HTTP method 调用。

## 幂等操作

除上述图片配置与测试接口外，写操作携带 `MutationOptions = { idempotencyKey }`；HTTP 请求将键放在顶层。键长度为 1–128 字符，按 `clientId + idempotencyKey` 去重：

- 相同键和相同方法、参数返回已保存结果；并发调用等待同一次操作。
- 同键不同内容返回 `idempotency-conflict`，缺失或无效键返回 `invalid-key`。
- 已失败或中断的操作不重新执行；中断提交可读取已有回执。

[ControlStore](../packages/host/src/control-store.ts) 保存请求摘要、操作结果、回执与关键事件，不把终端输入正文存入控制日志。客户端遇到网络不确定时用相同键查询或重试，不为同一外部事件生成新键。该保证不等于工具副作用恰好执行一次。

```mermaid
sequenceDiagram
  participant C as App 客户端
  participant H as Host
  participant L as runtime/state/control/
  participant P as Pi Worker
  C->>H: submit：SessionRef、输入、幂等键
  H->>L: 保存操作与提交回执
  H-->>C: operationId 与 submissionId
  H->>P: 调度目标会话
  P-->>H: 执行事件
  H->>L: 保存关键状态
  H-->>C: 状态事件与实时输出
  C->>H: 断线后按游标补读
  H-->>C: 关键事件或 resync
```

### 内置界面的 RPC 回执

`POST /api/rpc` 使用 `(clientId, requestId)` 标识一次写入。重试时保留原来的方法、目标会话和参数。远端服务登记、SSH 启停、重试及移除也使用这一登记表。需要本机授权的操作在查找回执前检查来源。[传输入口](../packages/host/src/transport-app.ts)

并发重试等待同一操作。Host 保留最近 512 个已完成写请求的回执，执行中的请求一直保留到结算。同 ID 改变输入会返回 `request-conflict`。缓存淘汰或 Host 重启后，持久日志仍能识别已接纳的请求；相同输入返回 `request-expired`，调用方应读回业务状态。Node 客户端的 `rpc` 接受可选 `requestId` 和 `signal`。取消本地等待后，已接纳写入仍使用原 ID 结算。[请求登记表](../packages/host/src/request-registry.ts) · [Node 客户端](../packages/client/src/node-host-client.ts)

## 提交与回执

`SubmissionInput` 包含 `delivery`、非空 `text`，以及可选 `images`、`skills`、`mode`。模式为 `default` 或 `plan`，每次提交独立保存。显式引用技能时，按正文中 `U+FFFC` 标记的顺序在 `skills` 中传入对应的 `id`、`revision` 和 `name`。[技能引用契约](../packages/contracts/src/skills.ts)

| delivery | 调度规则                                         |
| -------- | ------------------------------------------------ |
| `start`  | 会话空闲时启动；运行中拒绝                       |
| `queue`  | 运行时入队，空闲后调度；空闲且未暂停时可直接启动 |
| `steer`  | 向正在运行的任务投递；空闲时拒绝                 |

回执状态包含 `accepted`、`queued`、`running`、`completed`、`failed`、`cancelled`、`interrupted`。`operationId` 用于 `sessions.receipt`，`submissionId` 标识一次提交；运行关联建立后提供 `runId`，steer 与当前运行关联。

`cancelSubmission` 只撤销排队提交，已投递任务需停止会话；`sessions.stop` 中断当前运行并撤销未投递队列。`pause/resume` 控制会话暂停与后续调度。

`sessions.stopTask` 中断当前任务并保留未投递队列。之后的 `start` 输入独立执行，`continueTask` 只继续当前任务；两者都不释放旧队列。调用 `sessions.resume` 后才继续投递这些排队提交。

Host 退出或重启将未完成提交记为 `interrupted`，不重放任务。`outcomeUncertain` 表示关闭前已经开始投递；未投递队列为 false。收到受理回执不能视为任务成功，需读取回执或订阅状态事件。

## 快照与事件恢复

`sessions.snapshot(ref)` 返回 `controlCursor`。订阅参数为 `EventSubscription`，支持 `projectId/sessionId/terminalId/after`，通过 WebSocket 查询参数 `subscription` 传入 JSON；`clientId` 单独传入。

游标是 `{ journalEpoch, seq }`，关键事件还有 `eventId`、Host/项目/会话、时间与运行关联。[ControlStore](../packages/host/src/control-store.ts) 保留最近 4096 条关键事件；过期、跨 epoch 或超前游标要求重读快照：`events.read` 返回 `resyncRequired`，WebSocket 发出 `resync`。

客户端从快照游标订阅，缓冲读取期间的事件并处理重复投影。token 和终端输出使用 `stream: live`，不写入控制日志、不推进补读游标；聊天正文以 Pi JSONL 为准，终端用 `terminal.attach` 读取当前输出快照。事件日志不能恢复全部 token 或超出终端缓冲的输出。

## 文件与终端

文件操作使用显式目标的工作目录内相对路径；`preview` 额外接受该工作目录内的绝对路径，以及当前 Host 附件目录内的图片绝对路径，用于显示 Agent 截图和上传图片。工作目录的配置路径与解析后的真实路径均可使用，符号链接目标仍须留在对应允许目录内。[workspace-files.ts](../packages/host/src/workspace-files.ts) 校验目标、路径与真实符号链接目标，拒绝越界：

- `preview` 分类返回文本、图片或不支持原因；附件预览只读取数据目录 `runtime/data/attachments/` 内的图片，拒绝符号链接根目录与越界链接，不允许读取附件文本或修改附件。`search` 按文件名搜索并返回分页游标。
- `write` 只保存现有 UTF-8 文本文件，携带读取时的 `revision` 和幂等键，外部修改后拒绝覆盖。
- 文本读取/保存上限为 1 MiB，图片上限 8 MiB；保存保留 BOM、LF/CRLF 与文件权限。
- `capabilities().fileOperations` 用于协商 `preview/search/write`，旧 Host 未提供该字段时文件面板保持只读。

终端由 [terminal-service.ts](../packages/host/src/terminal-service.ts) 使用 `node-pty`，界面使用 xterm.js。每个 Host 最多 16 个活动终端，单终端保留 256 KiB 输出，单次输入最多 64 KiB。能力不可用时 `capabilities().features` 不包含 `terminal`。

隐藏面板、关闭右侧标签和切换会话保留 PTY；显式关闭终端实例或 Host 退出才关闭进程。重新附着读取输出序号与缓冲，重启不恢复 PTY 进程。

## Agent 项目服务

`capabilities().features` 包含 `activities` 时，可按正式 `SessionRef` 管理所属根会话的受管服务，包括子 Agent 启动的服务：

- `activities.list(ref)` 返回 `activities`、列表 `revision` 和 `cursor`。服务包含名称、命令、目录、来源、状态和启动/结束信息；进程存活不代表应用健康。
- `activities.logs(ref, serviceId)` 返回有界日志尾部 `output`、`sequence` 和 `truncated`，不创建终端。
- `activities.stop(ref, serviceId, options)` 使用幂等键停止指定服务，返回服务状态。目标不匹配会被拒绝；已经结束的服务返回当前结果，不执行其他命令。

启动仅由可信 Agent 请求桥处理，用户停止不走 `sessions.submit` 或模型续跑。服务不随 UI、Worker 或 Agent 单轮结束而终止，Host 正常退出统一清理。

状态变化使用 `type: activity` 的最小失效通知，包含服务标识和修订，可沿事件游标补读；收到后重新读取列表。日志通知走 `stream: live`，只携带服务标识和日志序号，不写入控制日志；查看日志的客户端再读取日志尾部。重连或 `resync` 后重新读取列表，不能仅凭旧服务标识认定 Host 重启后的进程仍存在。

活动运行态和日志不跨 Host 重启恢复，不支持按任意 PID 或端口接管进程。契约见 [service-activity.ts](../packages/contracts/src/service-activity.ts)，生命周期见 [会话与协作](sessions.md#当前活动项目服务)。

## Node 客户端

Node 客户端可在本机回环根地址省略 `token`，使用 Host 的本机自动登录。要求令牌的 Host 仍须提供有效令牌。调用应用自行提供 WebSocket 实现，以下示例使用 `ws` 和客户端环境变量 `PI_HOST_URL/PI_HOST_TOKEN`。[createNodeHostClient](../packages/client/src/node-host-client.ts)

```ts
import WebSocket from 'ws'
import { createNodeHostClient } from '@pi-meme/client/node-host-client'

const url = process.env.PI_HOST_URL
const token = process.env.PI_HOST_TOKEN
if (!url || !token) throw new Error('请设置 PI_HOST_URL 和 PI_HOST_TOKEN')

const host = await createNodeHostClient({
  url,
  token,
  clientId: 'example-app',
  webSocket: (address, headers) => new WebSocket(address, { headers }),
})
try {
  const project = (await host.projects.list())[0]
  if (!project) throw new Error('请先登记项目')
  const session = await host.sessions.create({ project }, { idempotencyKey: 'create-task-42' })
  const receipt = await host.sessions.submit(
    session,
    { delivery: 'start', text: '检查项目状态' },
    { idempotencyKey: 'external-message-42' },
  )
  const current = await host.sessions.receipt(receipt.operationId)
  console.log(current.status)
} finally {
  host.dispose()
}
```

客户端处理 Cookie 登录、401 续期、事件重连和序号去重，拒绝 Host 身份变化。远程地址要求无账号信息的 HTTPS，本机回环允许 HTTP。示例只查询当前回执，不等待执行完成；同一业务操作重试时保留幂等键。

定时任务通过 `capabilities().features` 中的 `schedules` 协商能力，使用 `{ hostId, taskId }` 定位。写操作沿用幂等键，变化通过 `schedule` 控制事件推送；运行执行复用显式会话接口。规则、恢复和接口参数见 [定时任务](schedules.md)。

## Swarm 蜂群协作

`capabilities().features` 包含 `swarm` 时，`HostApi.swarm` 可用。所有方法都绑定请求中的根会话 `SessionRef`，团队及成员 ID 必须属于该根。调用端可通过 `sessions.submit(ref, { delivery: 'start', text: '/swarm 目标' }, options)` 发起协作。需要提交附件、显式模式或权限修订时，沿用提交接口的字段和回执。

| `swarm` 方法                                                         | 用途                                                                                   |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `get(ref, teamId?)`                                                  | 读取当前团队或指定团队的快照。快照含成员、组、线程、任务、帖子、投递记录及团队事件游标 |
| `read(ref, {teamId,afterSeq?,limit?})`                               | 按团队事件游标补读。按返回事件的最后一个 `seq` 继续分页，直到 `hasMore` 为 `false`     |
| `memberHistory(ref, teamId, memberId)`                               | 读取指定成员的原生运行记录                                                             |
| `create(ref, {goal,title?}, options)`                                | 按会话启动目标并返回团队快照，目标执行与 `/swarm` 正常提交使用同一 Host 流程           |
| `post(ref, teamId, {text,mentions?,references?,threadId?}, options)` | 按已认证的用户身份发帖。Host 解析同队收件人和引用，返回含稳定帖号的帖子                |
| `manage(ref, teamId, input, options)`                                | 按 `action` 管理成员、模型、工作组、任务或团队状态，并返回团队快照                     |

`manage` 的 `group` 动作以 `name` 创建交付组，以 `groupId` 定位已有组并可选传 `name` 改名。模型工具 `swarm` 接受用于 Hive 展示的 `title`，映射到 Host 的 `name`，并兼容既有工具调用中的 `name`。`memberIds` 与 `taskIds` 分别指定本次移入组的在列执行成员和任务，可一起提交。协调者始终单列。成员归组影响后续的组提及。任务归组可以在运行中进行，保留负责人、运行和已有投递。省略名单或传空数组会保留现有归属。组、成员和任务 ID 由 Host 在同一事务中校验，任一无效引用会使整次操作失败。[分组工具契约](../packages/contracts/src/swarm.ts)

Host 声明 `swarm-task-retry` 时，`manage` 的 `{ action: 'retry', taskId, description? }` 重派活跃团队中仍绑定原负责人的中断任务。成功后在当前轮次登记新派发，沿用任务、负责人及已有的成员会话和工作区。提供 `description` 可以同时更新派工说明。根会话已停止或失败时，需要先继续或恢复根会话。[Swarm 契约](../packages/contracts/src/swarm.ts)

写操作通过 `options.idempotencyKey` 去重。同一业务启动选择一种入口。`type: 'swarm'` 控制事件依照 `sessionId` 过滤，`value` 含 `teamId` 和 `latestSeq`。客户端据此读取快照、补齐事件或恢复断线后的面板。`latestSeq` 追踪团队状态变化，消息引用使用 `SwarmPost.seq` 的公开帖号；两者与 Host 控制事件游标各自独立。[Swarm 契约](../packages/contracts/src/swarm.ts) · [用户入口](sessions.md#swarm-蜂群协作)

## 会话上下文窗口

`capabilities().features` 包含 `context-window` 时提供可选的 `contextWindow`。`list/get` 读取真实请求摘要，`item/reply` 返回正文索引元数据，`piece/image` 显式读取分页文本或受限内联位图。首个参数使用主会话的 `SessionRef`，可附 `agentId` 查看指定 Swarm 成员。主会话的 `list` 响应以兼容字段 `subagents` 返回具有快照的成员。所有读取复用根会话的临时会话授权及删除校验。`context-window` 控制事件只携带请求 ID 和修订，客户端重新读取摘要，不在事件中传输正文。读取、缓存未知值、容量来源和归档限制见[会话上下文窗口](context-window.md)，契约见[context-window.ts](../packages/contracts/src/context-window.ts)。

## 图像库

`capabilities().features` 包含 `image-library` 时提供 `imageLibrary`；`image-library-upload` 表示支持上传来源、联合条目协议与来源筛选。类型见 [image-library.ts](../packages/contracts/src/image-library.ts)，用户入口见[配置与安全](configuration.md#资料空间)，保存位置见[数据目录与存储](storage.md)。

生成条目为 `origin: 'generated'`，保留 PNG、提示词、模型、生成/编辑方式和来源会话，可带项目及 `sourceStatus: 'detached'`。上传条目为 `origin: 'uploaded'`，支持 PNG、JPEG、WebP，不携带生成提示词、模型或来源会话。两者共享 ID、Host、名称、时间、尺寸和真实 `mimeType`。

| 操作                            | 参数与行为                                                                                                           |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `list(input?)`                  | `input = {origin?,projectId?,query?,cursor?,limit?}`；返回 `items/projects/scan/nextCursor`，默认 40 项、最多 100 项 |
| `get(id)`                       | 读取未移除条目的元数据，不读取图片正文                                                                               |
| `read(id)`                      | 返回 `{dataUrl,size}`，保留真实 MIME；原图须位于该 Host 附件目录、无符号链接且最多 8 MiB，不依赖来源会话仍存在       |
| `import({path,name?}, options)` | 将该 Host 附件目录内已有的真实图片登记为上传素材，不复制文件；不接受任意工作区路径、URL 或客户端本机路径             |
| `upload(input)`                 | 可选的客户端二进制传输，返回上传条目；参数见下文，不走 JSON RPC                                                      |
| `rename(id, name, options)`     | 保存 1～120 字符的单行展示名                                                                                         |
| `remove(id, options)`           | 持久保存移除标记，保留原始附件与聊天；不进入回收站                                                                   |

`origin` 可为 `all`、`generated`、`uploaded`，**省略时只返回生成图**，保留旧客户端语义。来源筛选先于分页；`projectId: 'standalone'` 只匹配无项目的生成图，其他项目 ID 也只匹配生成条目，上传素材不属于项目。`query` 匹配名称及生成图的提示词。改变来源、项目或查询时重新开始分页。`import/rename/remove` 使用 `MutationOptions` 幂等键。

### 二进制上传与兼容

浏览器客户端在支持 `image-library-upload` 且存在 `imageLibrary.upload` 时调用 `upload({name,data,idempotencyKey,signal?,onProgress?})`，`data` 为 `Blob`，进度回调接收 `(loaded,total)` 字节数。Node 客户端与直接 Server HostApi 不自动注入上传传输；调用方可实现下列已认证 HTTP 请求：

```http
POST /api/images/upload?hostId=example-host&clientId=example-client&name=example.jpg&idempotencyKey=upload-42
Content-Type: application/octet-stream

<原始图片字节>
```

查询参数通过 URL 编码传递；`hostId` 必须匹配接收 Host，`clientId` 和 `idempotencyKey` 为 1～128 字符，幂等键不接受控制字符。请求沿用 Host 的认证与来源检查，不是 multipart、base64 或 JSON。图片须为非空 PNG、JPEG 或 WebP，原始字节最多 8 MiB；Host 按实际内容校验 MIME 与尺寸，不信任扩展名。成功返回 `{hostId,result: ImageLibraryItem}`。同一客户端重试同一上传保留原键；同键不同图片内容或名称会被拒绝。实现见 [HTTP 路由](../packages/host/src/transport-app.ts)、[上传入库](../packages/host/src/image-uploads.ts) 和[客户端传输](../packages/client/src/host-client.ts)。

缺少 `image-library` 时不调用该组；仅有 `image-library`、缺少 `image-library-upload` 时只使用旧生成图库，不发送 `origin`、`get/import/upload` 等新增协议。旧条目可能没有 `origin/mimeType`，兼容读取按生成 PNG 处理；上传页须提示升级，不把不支持当成空图库。Agent 导入另走 [Host 内置工具](host-system-tools.md#图像素材)的权限校验。

收录、重命名、移除和历史补录结束发送 `image-library` 实时事件。客户端收到事件或重连后重新读取列表；事件不包含图片数据。
