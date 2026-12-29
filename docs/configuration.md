---
description: '模型与 MCP 配置、图片生成、指令、凭据、快捷键和权限边界'
status: implemented
paths:
  - 'packages/host/src/data-root.ts'
  - 'apps/desktop/src/main/user-login-path.ts'
  - 'apps/desktop/src/main/local-host.ts'
  - 'packages/host/src/service.ts'
  - 'packages/host/src/credentials.ts'
  - 'packages/host/src/ssh-connections.ts'
  - 'packages/host/src/ssh-config.ts'
  - 'packages/host/src/ssh-tunnels.ts'
  - 'packages/host/src/connection-credentials.ts'
  - 'packages/contracts/src/ssh-connections.ts'
  - 'packages/host/src/file-credentials.ts'
  - 'packages/pi-runtime/src/runtime-paths.ts'
  - 'packages/pi-runtime/src/sdk/model-runtime.ts'
  - 'packages/pi-runtime/src/sdk/context-files.ts'
  - 'packages/pi-runtime/src/sdk/settings.ts'
  - 'packages/pi-runtime/src/sdk/access-sandbox.ts'
  - 'packages/pi-runtime/src/sdk/linux-sandbox.ts'
  - 'packages/config/src/**'
  - 'packages/contracts/src/settings.ts'
  - 'packages/contracts/src/keyboard-shortcuts.ts'
  - 'packages/app-ui/src/shortcuts/constants.ts'
  - 'packages/ui/src/lib/syntax-themes.ts'
  - 'packages/conversation/src/ui/chat/composer/composer-snowfall.tsx'
  - 'packages/workbench-tools/src/ui/file-directory/files-panel.tsx'
  - 'packages/workbench-tools/src/ui/file-directory/use-file-find.ts'
  - 'packages/workbench-tools/src/ui/file-directory/file-find-bar.tsx'
  - 'packages/contracts/src/memory.ts'
  - 'packages/automation/src/server/memory/state.ts'
  - 'packages/config/src/**'
  - 'packages/agent-capabilities/src/**'
  - 'packages/agent-capabilities/src/**'
  - 'packages/agent-capabilities/src/**'
  - 'packages/pi-runtime/src/sandbox/**'
  - 'packages/pi-runtime/src/sandbox/**'
  - 'packages/pi-runtime/src/sandbox/**'
  - 'packages/pi-runtime/native/**'
  - 'packages/pi-runtime/src/sdk/windows-sandbox.ts'
  - 'packages/host/src/sandbox-platform.ts'
  - 'packages/contracts/src/permissions.ts'
---

# 配置与安全

所有配置和执行数据属于所连接的 Host。连接远程服务后，模型、MCP、技能、插件和会话操作都发生在远程机器；浏览器平台不决定 Agent 沙箱。HTTPS、SSH 参数与具体连接步骤见 [Remote](remote.md)。

## 数据目录

配置写入当前 Host 的数据根。安装版 Desktop、构建后的 Server 和独立包默认 `~/.pi/meme`，统一开发入口默认 `~/.pi/meme-dev`；分别用 `PI_MEME_HOME`、`PI_MEME_DEV_HOME` 指定。v3 不自动导入旧布局或原生 Pi 的配置。独立 MCP 客户端的 `~/.pi/meme-mcp` 也不是 Host 的服务配置目录。

完整文件布局、唯一写入锁、[Desktop 更改目录](storage.md#desktop-自定义目录)与[缓存清理](storage.md#缓存清理白名单与保护边界)统一见[数据目录与存储](storage.md)。Web 和远程页面不提供本机迁移或清理操作。

## 应用设置与模型

根目录的 [app.json](../packages/config/src/server/settings/store.ts) 保存外观、默认权限、`defaultAgentPlugins` 和记忆偏好；侧栏和固定路径单独写入 `runtime/state/ui-state.json`。根 `settings.json` 专供 Pi SDK 使用。项目 `.pi/settings.json` 可读，桌面适配器不向项目写回，见 [sdk/settings.ts](../packages/pi-runtime/src/sdk/settings.ts)。

名称、用户名、邮箱及头像引用保存在 `profile.json`。上传头像可用 PNG、JPEG、WebP、GIF，最多 8 MiB；`avatarFile` 只接受根目录中对应的 `avatar.*` 实体文件，不接受任意路径或链接。见[个人资料存储](../packages/config/src/server/settings/user-profile-store.ts)。

升级至 Pi SDK 1.7.0 后，SDK 读取旧 `showCacheMissNotices` 时，将其作为 `notices.cacheMisses`、`notices.cacheWarming`、`notices.compactionCosts` 和 `notices.reasoningDrops` 的初值。已单独设置的通知沿用各自的值。

“设置 → Agent → 模型”管理根 [models.json](../packages/config/src/server/models/config-store.ts)。服务商和模型两级 `baseUrl`、协议、模型 ID 和参数都能直接查看或手改。设置页保存后，API Key 和 OAuth 凭据仅存在凭据库中；服务商和模型级每个 Header 的值单独写为 `$PI_MEME_SECRET_MODEL_<24位十六进制>`。引用绑定服务商、字段所属层级、Header 名称和目标 origin（协议、主机和端口）。模型级地址须与服务商同源。不要手工构造或在字段间复制引用。协议与字段见 [model-config.ts](../packages/contracts/src/model-config.ts)。

同一页可以登录 Pi 自带目录里的服务商。登录或退出后重连 Pi，模型选择器会刷新可用模型。会话正在运行时凭据仍会保存，重连失败时页面会提示稍后再点“重新连接”。通用登录调用 `ModelRuntime.login`，退出调用 `logout`。OpenAI 等登录用的设备标识写在 `runtime/auth/device-id`。

Azure OpenAI 在内置服务商列表使用「配置 Azure」或「更新配置」。依次填写端点或资源名、部署映射和 API Key。多组映射以英文逗号分隔，例如 `gpt-6.2-sol=my-sol,gpt-6.2-astra=my-astra`。部署名称与目录里的模型 ID 相同时可略过映射。三个值一并写入当前 Host 的凭据存储，供模型请求使用。 [内置服务商登录](../packages/config/src/server/models/builtin-auth.ts)

默认模型和原生思考强度写入数据根的 `settings.json` 的 `defaultProvider`、`defaultModel`、`defaultThinkingLevel`。原生档位为 `off`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`；未设置时 Pi 使用 `medium`。同一文件里的 `modelThinkingLevels` 可按 `provider/modelId` 覆盖该模型的启动强度。新会话优先使用可用的显式默认模型，再按 Pi SDK 的服务商推荐顺序选取可用模型，最后取可用目录的首项。已选定模型的会话沿用自己的配置。对话选择器额外提供的 [Ultra 会话策略](sessions.md#思考强度与-ultra)不属于模型能力或默认原生档位。

自定义提供商的模型使用 OpenAI Responses 或 OpenAI Chat Completions 时，可以在“已选模型”卡片上勾选“支持快速模式”。保存后，在聊天模型面板左上角点击闪电即可开启 Fast。每个模型单独配置，开关与“高级模型参数 → compat JSON”中的 `supportsFastMode` 同步。

获取模型列表时，网关可以用 `service_tiers` 中的 `priority` 或 `additional_speed_tiers` 中的 `fast` 声明支持，已有的模型级设置优先。网关仅返回模型 ID 时，可以手动勾选。官方 OpenAI API 和 Codex 订阅按各自的模型目录识别 Fast。请求档位和会话记忆见 [GPT 速度](sessions.md#gpt-速度)。

自定义模型可以逐项勾选思考强度。未提供档位映射时，配置表单默认全选；保存后使用 Pi 的 `thinkingLevelMap` 声明能力，取消勾选的档位写为 `null`。关闭“支持思考”后，会话只提供 `off`。已有映射保留；高级模型参数可填写每档对应的接口参数值。OpenAI 兼容协议的 `xhigh`、`max` 默认同名映射；自定义 Google 模型缺少映射时，这两档默认使用 `high`。支持原生 `XHIGH` 的模型（如 Gemini 4 Hydrogen 和 Neon）可将 `xhigh` 映射设为 `xhigh`，SDK 会发送 `XHIGH`。接口返回 `reasoning` 和 `thinkingLevelMap` 时，模型发现会保留这些字段；仅返回模型 ID 时不推断上游能力。

原生思考强度选择使用 Pi SDK 返回的模型可用档位；切换模型、恢复会话或设置不支持的强度时，按模型能力调整。未经配置表单保存的旧模型仍遵循 SDK 默认能力：`reasoning: true` 且没有映射时最高为 `high`。全局默认强度保留用户偏好，各会话按所选模型调整。

模型配置的主要限制：

- 手改文件后在模型页重新读取。配置或凭据绑定报错时，原文件不会因读取而被重置；恢复正确声明，或在对应服务商重填、移除相关请求头与 API Key。

- Base URL 必须是完整 HTTP(S) 地址，不包含账号、查询参数或片段。
- 模型 ID 非空，`contextWindow` 和 `maxTokens` 为正整数；输入类型包含 `text`，可包含 `image`。
- 凭据和请求头不能引用本机环境变量或 `!command`；请求头不能含换行。
- 保存携带文件修订，配置已被其他操作修改时要求重新读取，不覆盖新内容。

## 记忆

“设置 → Agent → 记忆”管理所选 Host 的内置记忆，主开关 `enabled` 默认关闭。`autoLearn` 默认开启但受主开关约束；关闭自动学习后仍可使用已有条目。`model: null` 跟随来源会话模型。Host 不限制记忆总量，也不设自动学习的每日 Token 或调用次数上限。

这些偏好存于 `app.json` 的 `memory`。条目、后台任务、配置修订及用量另存于 `runtime/state/modules/%40pi-meme%2Fmemory/memory-state.json`；更新偏好不覆盖运行账本。手工保存会保护条目，自动学习只写当前项目。关闭后仍可管理已有条目，不能撤回已发给模型的上下文。见[记忆](memory.md)。

## 第三方注入自定义提供商

网关、CLI 或 IDE 通过已认证的 Host 连接复用现有模型 RPC：`models:get` 读取配置和修订，`models:save` 保存一个普通自定义提供商，`models:delete` 删除指定提供商。外部注入和界面手动添加使用同一份 `models.json` 与凭据存储，统一显示在“自定义提供商”中。模型 ID 原样发送，不增加前缀或来源标识。

接入方可使用现有 [Node 客户端](host-api.md#node-客户端) 的 `rpc()`，登录、Cookie 和 Host 身份检查由客户端处理。普通配置注入只需读取修订后保存一个提供商：

```ts
import type { ModelConfigResult, ModelConfigSnapshot, SaveModelProvider } from '@pi-meme/contracts/model-config'

const snapshot = await client.rpc<ModelConfigSnapshot>('models:get')
const input: SaveModelProvider = {
  revision: snapshot.revision,
  apiKey: gatewayApiKey,
  provider: {
    id: 'example-gateway',
    name: '模型网关',
    api: 'openai-completions',
    baseUrl: 'https://gateway.example/v1',
    models: [
      { id: 'upstream/chat-model' },
      { id: 'upstream/messages-model', api: 'anthropic-messages', baseUrl: 'https://gateway.example' },
    ],
  },
}
const result = await client.rpc<ModelConfigResult>('models:save', [input])
```

HTTP 接入使用 `POST /api/auth` 登录后返回的 Cookie，向 `POST /api/rpc` 提交 `{ hostId, clientId, requestId, method, args }`；`hostId` 使用登录返回的身份，`requestId` 标识单次操作。认证规则见 [HostApi](host-api.md#http-与认证)。

更新已有提供商时在保存参数中传入 `originalId`，值必须与 `provider.id` 相同；不传该字段时，ID 已存在会拒绝新增。删除参数为 `[providerId, revision]`。`models:get` 参数为空数组。接入方需检查 RPC 的 `error`，修订冲突时重新读取后处理，不能直接覆盖并发变更。`clientId` 用于标识和去重，不是独立授权身份。

模型只要求 `id`。模型级 `api` 与 `baseUrl` 可以覆盖服务商默认值，地址须同 origin；跨 origin 使用不同提供商。`contextWindow`、`maxTokens`、`input`、`reasoning`、`thinkingLevelMap`、`headers`、`compat` 均可省略，不猜测上游能力。可用协议见 [model-config.ts](../packages/contracts/src/model-config.ts)。

保存时 API Key 和请求头的值进入凭据存储。`models:get` 返回可编辑的实际地址；已有 Header 只返回名称和空值，原样回传可在原绑定范围内保留。改用不同 origin 时，要重填或清除旧凭据；同源校验也用于模型发现请求。操作使用现有空闲守卫：运行中拒绝写入，空闲时自动重连并保留已选模型；移除当前模型时沿用原有回退行为。重连失败返回 `reconnectError`，配置已保存，接入方可在空闲后调用 `models:reconnect`。设置页随模型目录更新自动读取配置，仍在原有自定义提供商列表中编辑和删除。

查询可用模型使用 [HostApi.models.list](host-api.md#模型目录)，配置写入复用内置 RPC，不向可信插件的 `context.host` 增加全局模型写方法。

## 图片生成与编辑

“设置 → Agent → 图片生成”管理当前 Host 的图片模型。每条配置填写名称、Base URL、API Key、模型 ID、默认尺寸和默认质量。服务需支持 OpenAI Images 的 `/images/generations` 和 `/images/edits`；仅支持聊天接口的服务不可用。

第一条带凭据的配置自动设为默认，生图与编辑共用默认模型。修改配置后下一次调用生效；删除默认模型后需重新选择。保存不发起生成请求。“生成测试图片”会明确提示可能产生费用，只验证生图能力。

根 `image-generation.json` 保存名称、`baseUrl`、模型、尺寸、质量和默认项。通过设置页保存时仅 API Key 写入凭据库，文件里的 `apiKey` 变为 `$PI_MEME_SECRET_IMG_<24位十六进制>`，绑定图片配置 ID 与目标 origin。换目标或引用无效时不会使用旧 Key；在详情中重填或清除。保存和读取规则见[图片模型配置](../packages/agent-capabilities/src/server/image-generation/config-store.ts)。

配置完成后，所有三档权限的普通任务均可使用内置 `image_gen` 工具（由 `builtinAgentToolRequirements` 登记为 `review`）；参数如下：

| 参数                         | 用途                                                                  |
| ---------------------------- | --------------------------------------------------------------------- |
| `prompt`                     | 必填，生成目标或修改要求                                              |
| `referenced_image_paths`     | 1～5 个执行 Host 的图片路径，相对路径按会话工作目录解析               |
| `num_last_images_to_include` | 当前会话分支最近的 1～5 张图片，与路径参数互斥                        |
| `transparent_background`     | `true` 要求透明背景，`false` 要求不透明背景；编辑省略时尽量保留原背景 |

不提供图片输入时生图，提供图片时编辑；原图不覆盖。输入支持 PNG、JPEG、WebP，合计不超过 50 MiB，输出 PNG 不超过 8 MiB。产物保存为 Host 附件，临时会话沿用临时附件生命周期。聊天中可预览、下载，并继续引用生成结果。

可选参数允许 `null`，按省略处理；两种图片引用不能同时提供有效值。生成结果的 Host 附件绝对路径可直接用于 Markdown 图片展示，无需复制到项目目录。

请求最多等待五分钟。失败不自动重试或切换模型，取消只停止本地等待，外部服务可能继续处理或计费。兼容服务须支持配置的参数，不支持时返回错误，不会自动删除参数后重试。

## MCP 配置与授权

从左侧栏「插件 → MCP 服务」新增全局服务，或查看当前项目合并后的服务。HTTP 支持自动检测 OAuth、请求头凭据和服务商账号，本地进程支持命令、参数、工作目录和环境变量。「保存并检查」连接所选服务，显示检查时间和工具数量。OAuth 在详情页发起，在客户端浏览器授权，回调到达后自动检查连接。远程 Host 收不到回调时，可在同一详情粘贴完整回调地址。重新登录、取消和退出也在详情页操作。

全局服务在 Host 根 `mcp.json` 的 `mcpServers` 中声明。HTTP 的 `url`、Stdio 的 `command`、`args`、`cwd` 和非敏感选项保持可读；设置不把地址或命令替换成“已保存”。设置页保存后，Header、Env 的值和 OAuth `clientSecret` 分别写为 `$PI_MEME_SECRET_MCP_<24位十六进制>`。每个引用绑定服务名、字段和目标：HTTP 按 origin，Stdio 按命令、参数、工作目录；OAuth Client Secret 还区分客户端和授权元数据目标。

Host 按全局 `mcp.json`、项目 `.pi/mcp.json`、`runtime/state/workspaces/<cwd-hash>/mcp-overrides.json` 合并。后两者**不展开 Host 凭据占位符**；对已定义全局服务的项目局部覆盖只允许 `enabled`、`exposure` 和 `toolExposure`。启用不是授权：项目来源（含项目覆盖）总是按配置指纹确认；全局服务在要求授权的模式下，或借用服务商账号时也须确认。授权保存在 `runtime/state/mcp-authorizations.json`：`global` 和 `workspace:<cwd-hash>` 各自记录服务名到指纹的映射。把授权字段写进 `mcp.json` 无效，需授权的配置改动后须重新确认。

MCP 在全部三档权限中均允许装配（`review`/`auto` 默认先询问确认，`turbo` 默认放行；项目来源或需授权的配置仍须按配置指纹确认，与 `/plan` 解耦）。连接目标或凭据字段变动后若提示绑定无效，到全局服务详情重填或移除该字段，再授权、检查；不会把旧凭据发给新目标。`auth.provider` 借用模型账号时，实际连接的 URL 也必须与该账号允许的 origin 相符。日志位于 `runtime/logs/mcp.log`；损坏配置保留原文件并报错。见[配置合并](../packages/agent-capabilities/src/server/mcp/config-loader.ts)、[凭据绑定](../packages/agent-capabilities/src/server/mcp/private-config.ts)和[运行时连接](../packages/agent-capabilities/src/server/mcp/runtime-config.ts)。

## 指令、资源与主题

Host 从数据根读取 `AGENTS.md`（同目录 `AGENTS.override.md` 优先）、`SYSTEM.md`、`APPEND_SYSTEM.md`。当前项目分别读取根目录 AGENTS 文件和 `.pi/SYSTEM.md`、`.pi/APPEND_SYSTEM.md`；指令不向祖先扫描。目标须为允许范围内的普通文件，越界或指向 Host 私有文件的链接不会被采用，正文不再当成文件名读取。

界面从「插件 → 技能与规则」编辑。用户分组对应 AGENTS，系统分组对应 `SYSTEM.md` 与 `APPEND_SYSTEM.md`。Host 和项目 AGENTS 可组合，项目 SYSTEM/APPEND_SYSTEM 存在时使用项目项。管理页只保存 Host 指令，携带读取修订；项目指令只读。具体优先级与写入边界见 [context-files.ts](../packages/pi-runtime/src/sdk/context-files.ts) 和 [instructions.ts](../packages/config/src/server/settings/instructions.ts)。

技能由 Host 从内置、项目 `.pi`、项目 `.agents`、Host 用户、原生 Pi、用户通用 `.agents` 和 App 插件七类来源发现。原生 Pi 和通用资源只读复用，不导入其设置、凭据、包或裸扩展。扫描范围、覆盖与软链接卸载见[七种技能来源](skills-and-extensions.md#七种技能来源)。

外观页的明暗模式、主题、代码高亮配色、分模式覆盖、字体与字形、字号、颜色、对比度、减少动态效果、下雪限定、透明侧栏、布局和背景参数统一保存在外观 Host 的 `app.json`。Desktop 多服务界面使用客户端本地 Host；独立 Web 使用连接入口的 Host。每个窗口只有一个外观状态与保存队列，切换项目、会话、页面或远程服务不更换外观保存目标。

修改立即预览，Host 校验内容修订并原子替换配置后才确认保存。外观写入使用字段补丁或明确的主题选择、分模式转换和恢复默认操作；旧的无修订整份写入被拒绝。缺席字段保持不变，可选覆盖叶子的 `null` 表示删除并恢复继承，必填值不接受 `null`。多客户端修改发生冲突时保留未确认意图，不用旧快照覆盖最新配置；提交后的事件与重新连接只触发读取。切换主题保留当前作用域的显式字体、字形及全局字号，重选同一主题不清覆盖；选择“跟随主题”才删除对应字体及字形覆盖，恢复全部默认仍需确认。

读取设置不执行旧缓存迁移。客户端只向本机外观 Host 发起独立迁移请求，由 Host 校验导入资格与修订；已有外观配置（包括空覆盖或默认值）保持权威。迁移完成、确认已迁移或确认 Host 已有权威配置后才删除旧 key；失败或冲突保留来源，独立 Web 不自动将无 Host 归属的旧缓存写入远端。旧版内存浏览器分区中已经随进程退出消失的字体无法恢复。

`app.json` 与 `runtime/state/ui-state.json` 分别做读取、校验和发布前复核。某份文档损坏时保护原文件，不以默认值覆盖；侧栏和固定路径的写入不需要重写 `app.json`。修复文件后需真正重新读取配置并通过校验，重新加载主题不能解除写保护。运行中发现磁盘内容已被外部修改时拒绝旧内存值覆盖，要求重新读取。暂时缺失的主题仅在运行时使用内置回退，保留所选主题 ID 和字体，不由主题刷新重写用户配置。

Desktop 正常关窗、退出、受控重新加载和存储维护前等待外观保存确认；失败或超时不会自动把未确认修改当作已保存，原有文件、指令和草稿离开守卫继续生效。普通关闭允许明确放弃本次未确认修改，存储维护不能绕过保存。独立 Web 对未确认修改使用浏览器离开提示；浏览器强关、进程崩溃、系统强杀、断电或断线前尚未确认的修改不保证落盘。

用户主题保存在 根 `themes/`，App 主题由插件的 `resources.themes/assets` 分发。主题保持 JSON，背景图来自包内素材，不执行 JavaScript 或任意 CSS；字段和范围见 [结构化主题](plugins.md#结构化主题)。

内置默认深色主题定义在 [themes.ts](../packages/config/src/shared/settings/themes.ts)，当前采用沉墨哑光色板（主画布底色 `#08080a` / 顶栏与左栏壳层 `#15151b` / 浮起控件 `#23242b`，边框 `#2a2b33`，正文 `#d4d7dc`，辅助文字 `#858b94`，强调色 `#52a896`；主题背景未指定 `overlay` 时默认回退为 `#08080a`）。首屏与运行时暗色回退统一维护在 [tokens.css](../packages/ui/src/tokens.css)，同时提供暗色细线 `--surface-hairline` 及按明暗模式区分的输入框底色变量 `--composer-background` / `--composer-background-mobile` 供 [composer.tsx](../packages/conversation/src/ui/chat/composer/composer.tsx) 使用。调整默认深色色板时需同步更新桌面窗口与壳层回退（[main.ts](../apps/desktop/src/main/main.ts)、[create-window.ts](../apps/desktop/src/main/window/create-window.ts)、[recovery-page.ts](../apps/desktop/src/main/window/recovery-page.ts)；内置网页选取浮层回退在 [browser-guest.ts](../apps/desktop/src/preload/browser-guest.ts)，当前仍保留 `#0e0f11` / `#141619` / `#272b30` / `#52a896`）、Web/PWA 主题色（[index.html](../apps/web/index.html)、[site.webmanifest](../apps/web/public/site.webmanifest)）及终端默认 ANSI 暗色表（[terminal-appearance.ts](../packages/workbench-tools/src/ui/terminal/terminal-appearance.ts)）。

代码高亮配色通过 `appearance.lightCodeTheme` 与 `appearance.darkCodeTheme` 分别配置浅色和深色模式下的 Shiki 主题，默认浅色为 WCAG AA 校准版 `catppuccin-latte`（Catppuccin Latte）、深色为 `catppuccin-mocha`（Catppuccin Mocha），运行时由 [apply.ts](../packages/config/src/ui/settings/theme/apply.ts) 写入根节点 `data-code-theme`。外观页提供 10 套内置配色（6 套深色：`catppuccin-mocha`、`everforest-dark`、`one-dark-pro`、`tokyo-night`、`dracula`、`github-dark-default`；4 套浅色：`catppuccin-latte`、`everforest-light`、`one-light`、`github-light-default`），支持跨明暗自由混搭：代码配色与界面同明暗时保持透明底色以兼容主题壁纸，跨明暗混搭时自动注入高可读局部表面底色、前景色与边框变量。定义见 [settings.ts](../packages/contracts/src/settings.ts)、[appearance.ts](../packages/config/src/shared/settings/appearance.ts) 与 [syntax-themes.ts](../packages/ui/src/lib/syntax-themes.ts)。

外观页另提供输入框「下雪限定」开关（`appearance.snowfall`，默认 `false`，运行时同步到 `data-snowfall`）。手动开启后，在桌面主输入框工作区外框与侧聊输入框上方渲染飘雪积雪，并在输入框内部边角呈现冰霜结晶与霜雾（实现见 [composer-snowfall.tsx](../packages/conversation/src/ui/chat/composer/composer-snowfall.tsx) 与 [theme-settings.tsx](../packages/config/src/ui/settings/theme-settings.tsx)）；页面隐藏或输入框移出视口时自动暂停动画循环。该开关为独立外观效果，当前不随「减少动态效果」（`reducedMotion`）自动关闭。

进入外观页后，三个字体选择器共用字体列表，代码字体优先显示等宽字体。Desktop 后台读取本机 Host 的字体：macOS 通过系统自带的 `osascript` 调用 AppKit；Windows 通过随包原生程序调用 DirectWrite，读取字体族名、字重、斜体和等宽属性，映射为现有四种样式。列表由 Host 进程内存缓存，读取失败可重试；安装或移除字体后需重启 Host 更新列表。其他 Desktop 系统保持默认字体选项。实现见 [fonts.ts](../packages/config/src/server/settings/fonts.ts)。

独立 Web 读取浏览器所在设备的字体，不使用远端 Host 的字体目录。常见字体候选先用 canvas 探测浏览器是否可绘制；搜索框也可输入本机字体名称，探测可用后选择或按 Enter 应用。支持 Local Font Access API 的 Chromium 浏览器在 HTTPS 或 localhost 下可点击“读取全部本机字体”请求权限，已授权时进入外观页自动读取；再次点击可重新读取目录。其他浏览器、普通远程 HTTP 或拒绝权限时仍可使用候选列表和名称探测。候选与手动输入的样式允许浏览器合成，完整目录按系统样式名映射四种字形；Web 等宽属性由字符宽度推断。canvas 探测和样式名解析存在浏览器隐私设置、字体别名及语言差异等限制。

两种入口均不读取或传输字体文件。Web 字体目录留在浏览器，只有选中的字体与字形按现有外观保存规则写入外观 Host；目录读取、权限失败或字体暂时不可用不改写已保存的选择，换设备后浏览器可使用 CSS 字体栈回退。实现见 [browser-fonts.ts](../packages/config/src/ui/settings/browser-fonts.ts)、[use-font-catalog.ts](../packages/config/src/ui/settings/use-font-catalog.ts) 与 [theme-settings.tsx](../packages/config/src/ui/settings/theme-settings.tsx)。

## 凭据

[FileCredentialStore](../packages/host/src/file-credentials.ts) 将模型、MCP、生图和远程访问凭据封装在 `runtime/auth/auth.json` 的 AES-256-GCM 密文中，密钥位于同目录的 `auth.key`。例外是供 SSH 探测的本机 `host:token`：它保存在 `auth.json` 顶层，**整个文件均须保密**。在 POSIX 上，凭据目录为 `0700`，这两份文件为 `0600`。备份或恢复 v3 时应离线保留整个目录及访问权限；不要单独分享配置、密钥、备份或包含它们的日志。

手工在全局 JSON 写入字面量密钥会使该文件带有明文，Host 不会仅因读取就重写文件。优先用设置页填写；保存对应配置时会把敏感值收回凭据库。随机占位符不是操作系统环境变量，不支持借用其他服务的槽或执行 `!command` 取值；丢失绑定请重填，不从原生 Pi 或旧 macOS 钥匙串恢复。

Desktop 使用内存 Electron Session，认证 Cookie 不写磁盘；本机 Host 的自动登录同时校验真实连接来源、Host 和 Origin，不向 Renderer 传递长期令牌。HTTPS 和 SSH 的远程令牌留在入口 Host 凭据存储，不返回 Renderer。SSH 令牌使用 `ssh-host:<稳定连接ID>` 键，与 `ssh-connections.json` 中的目标、名称、身份文件路径、启用状态和已确认 `hostId` 分开；身份文件只保存路径引用，不复制私钥。认证与远程代理规则见 [Remote](remote.md)。

[模型运行时](../packages/pi-runtime/src/sdk/model-runtime.ts)使用 SDK 的内存模型存储，不在数据根生成模型 Store，验证后的模型凭据仅用于其绑定目标。内置服务商保留原生登录与 OAuth 刷新，设备标识在 `runtime/auth/`；Pi CLI 的凭据库和本机模型认证环境不作为自动回退。

## SSH 连接配置与信任边界

入口 Host 使用该用户的 OpenSSH、配置、agent 和 `known_hosts`，不保存 SSH 密码或复制私钥。发现候选与实际连接有不同的执行边界，完整限制见 [SSH 配置和非交互限制](remote.md#ssh-配置和非交互限制)。管理请求要求认证及[本机来源](remote.md#本机管理资格)，不是物理在场证明或多租户隔离。

## macOS Desktop 命令环境

Desktop 创建本机 Host 前，通过用户 Shell 的 `-lic` 读取 PATH，兼容 `.zprofile`、`.zshrc` 中的工具初始化。探测异步执行，最多 5 秒，成功与失败都在当前 Desktop 进程内缓存；超时回收探测进程及其后代。只读取 PATH，不导入 Shell 导出的其他变量。

PATH 按登录 Shell、启动时继承值、已存在的常用工具目录依次合并，保留首次出现的目录并删除空项和重复项。常用目录包括 Homebrew、`/usr/local/bin`、`~/.local/bin`、`~/.cargo/bin`、`~/Library/pnpm` 和已声明的 `PNPM_HOME`，不递归扫描版本目录。探测失败会记录一次原因，继续使用继承值和常用目录。

Bash、会话 Worker、MCP 和项目终端继承本机 Host 的 PATH；MCP 显式配置的 `env.PATH` 仍优先。连接已有 Host 时不会重新探测或修改它的环境；独立 Server 和远程 Host 使用各自的启动环境。修改 Shell 配置后，需退出并重新启动拥有该 Host 的入口。

命令返回 `command not found` 时，Agent 的内置提示要求先检查 `command -v`、PATH 和明确的安装位置；无法定位时说明缺失信息，不自动执行 `find /` 或遍历整个用户目录。这是工具定位指导，不是 Shell 命令拦截。

## 权限与沙箱

默认权限为 `review`（**请求审查**），沿用输入框选择器、新会话默认设置和各会话保存的选择。历史持久化值在读取时通过 `normalizePermissionPreset` 无损归一化（`read-only` / `workspace-write` → `review`，`full-access` → `turbo`），对外写接口仍通过 `isPermissionPreset` 严校验。三档枚举、规则校验、内置工具要求与策略契约集中在 [permissions.ts](../packages/contracts/src/permissions.ts)，策略求值与风险分类见 [policy-engine.ts](../packages/pi-runtime/src/permissions/policy-engine.ts) 和 [risk-classifier.ts](../packages/pi-runtime/src/permissions/risk-classifier.ts)。应用不提供 `/permissions` 斜杠命令。

| 预设     | 中文标签 | 文件、命令与能力边界                                                                                                                                                                                                                                       |
| -------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `review` | 请求审查 | 默认档位。在 OS 沙箱中运行工作区操作与常规命令；越界读写、外发或高风险命令、`mcp`、`browser_run`、`system_write` 先询问确认。沙箱不可用时降级为逐条确认（`沙箱不可用 · 逐条确认`）。                                                                       |
| `auto`   | 自动     | 需要可用的 OS 沙箱（不可用时在 UI 禁用，继承的 `auto` 自动降级为 `review` 并记录 `downgradedFrom: 'auto'`）。沙箱内安全可逆命令、非覆盖或跨 `.git` 仓库的受控写入自动放行；高风险、不可逆、敏感、被污点标记、`mcp`、`browser_run`、`system_write` 仍询问。 |
| `turbo`  | 完全权限 | 关闭 OS 沙箱，默认跳过普通确认，可加载已选择的同进程 JS/TS 外部代码插件；仍保留 Layer 2 硬拒、显式 `Deny > Ask > Allow` 规则、浏览器上传单次确认以及 `/plan` 审批暂停。                                                                                    |

P1 OS 沙箱负责文件系统与凭据隔离；出站网络当前由策略层与 `networkRules` 控制（支持 `read_url`、`execute_url`、`download_url`，并隐含 `Deny read_url => Deny download_url`）。`tool_rules` 支持 `exact`、`prefix`、`glob`、`regex` 四种匹配方式。

`/plan` 与权限预设解耦，进入或退出不再重建沙箱；规划态在策略层对 `write`、`edit` 及 `manage_service` 的 `start`/`stop` 施加写入保护（强制询问确认且禁用会话/全局授权范围），执行已保存计划时始终暂停等待确认。用户主动选择 `turbo`（完全权限）时确认一次，恢复已有会话或已保存的默认选择不重复确认。

权限或任务模式改变前，主任务及子任务树必须结束，包括等待、排队、暂停待启动和清理中的任务；存在权限高于目标的后台服务时，需要先停止服务。先检查、释放旧运行时与连接，再提交状态；检查失败保留原选择。设置、RPC、消息、队列和恢复入口使用同一规则。

[Agent 文件工具和 Host 文件接口](../packages/pi-runtime/src/sdk/private-host-files.ts)按实际路径保护 `models.json`、`mcp.json`、`image-generation.json`、`ssh-connections.json` 及凭据、状态、历史、缓存、日志、临时会话和插件私有数据。

受限命令不能读取整个 Host 数据根。[只读开放的资源目录](../packages/pi-runtime/src/sdk/sandbox-paths.ts)是 `skills/`、`prompts/`、`subagents/`、`themes/`、`runtime/builtin-skills/`、`runtime/snapshots/` 和 `runtime/data/attachments/`。技能通过软链接引用外部目录时，Host 把允许的文件放入执行快照，不因此把外部目标目录授权给命令。选中受管工作区时，命令按当前权限访问具体的 standalone 或 worktree 子目录，而非整个 `workspaces/`。

外部 JS/TS 代码插件（`@pi-meme/plugins`）仅在 `turbo`（完全权限）下加载；声明式资源插件在全部三档允许。`turbo` 的命令与代码插件仍具有相应系统账号的访问能力。

三档权限仍受 Host 操作系统的文件授权限制。App 内的“完全权限”不会授予 macOS 的“完全磁盘访问权限”；开发态终端与 Finder 启动的应用也可能具有不同授权。系统提示与处理方法见[首次打开与目录授权的区别](getting-started.md#首次打开与目录授权的区别)。

```mermaid
%%{init: {"theme": "dark"}}%%
flowchart TD
  Task["会话权限、任务模式与父级上限计算有效权限"] --> Access{"是否需要 OS 沙箱"}
  Access -->|是（review/auto）| Probe["探测平台沙箱"]
  Probe -->|通过| Policy["按策略引擎求值（Deny > Ask > Allow）"]
  Probe -->|失败| Fallback{"当前预设"}
  Fallback -->|review| Degraded["降级为逐条确认（沙箱不可用）"]
  Fallback -->|auto| Downgrade["禁用或降级为 review（downgradedFrom: auto）"]
  Access -->|否（turbo）| Policy
  Policy --> Plan{"是否规划模式（/plan）"}
  Plan -->|是| PlanGuard["策略层写保护：write/edit/manage_service 启停强制询问"]
  Plan -->|否| Run["按策略结果允许、询问或硬拒"]
```

根据执行 Host 选择唯一沙箱后端：macOS 使用 Seatbelt / `sandbox-exec`，Linux/WSL2 使用 bubblewrap 与现有 seccomp，Windows 11 x64 使用 PSEC。Host 启动探测实际隔离能力，通过 `restrictedAccessSupported/restrictedAccessReason` 返回结果。OS 沙箱不可用时：`review`（请求审查）可正常启动并降级为逐条确认模式（未加白终端命令需逐条确认在宿主机无沙箱运行）；显式切换 `auto`（自动）直接报错拒绝，继承或恢复的 `auto` 自动降级为 `review` 并携带 `downgradedFrom: 'auto'`。

Windows 11 x64 本机 Host 使用 PSEC 执行沙箱命令、插件和 Agent 受管服务。实际能力探测失败时保留原因，不自动切换完全权限。

路径校验与工具执行见 [access-sandbox.ts](../packages/pi-runtime/src/sdk/access-sandbox.ts)，平台选择见 [sandbox-platform.ts](../packages/host/src/sandbox-platform.ts)。Linux namespace、socket 与 WSL 互操作边界见下节。

内置工具在全部三档均注册（详见 `builtinAgentToolRequirements`）；MCP 在全部三档允许装配（`review`/`auto` 走交互询问，`turbo` 默认放行），外部 JS/TS 代码插件仅在 `turbo` 档位导入与加载（已保存的插件选择保留，切回 `turbo` 后恢复）。codemode 的每个嵌套调用仍检查同一权限策略。子任务继承父级有效权限上限（`narrowPermissionPreset`）和工作区，排队或恢复后实际启动时重新核对父级上限，不能换目录扩大写入范围。文件写入、命令与受管服务统一经过 [AccessSandbox](../packages/pi-runtime/src/sdk/access-sandbox.ts)，工作区按真实路径确定，符号链接不能扩大写入范围。

### Windows 隔离

原生程序通过微软 MXC SDK 1.0.1 调用 PSEC。最低系统更新为 Windows 11 24H2 的 26100.9278、25H2 的 26200.9278，其他版本见[微软支持表](https://github.com/microsoft/mxc/blob/main/docs/backends/process-container/os-version-support.md)。应用要求原生 `base-container`、路径拒绝与目录元数据枚举能力；不使用修改主机 ACL 的降级后端，也不创建专用账户。

只读命令的可写范围只有会话临时目录；工作区写入额外开放真实项目目录。命令可读取项目、Windows、Program Files 和本次可执行文件的运行时目录；Host 凭据、代理和 Node 注入环境变量不传入子进程。命令允许外部网络出站，禁止入站和接入本机服务；需要本机端口的开发服务需显式选择完全权限。

原生启动器首次使用时按内容 SHA-256 复制到 `%LOCALAPPDATA%\Pi meme\windows-native\<hash>\pi-meme-windows.exe`，后续 Worker 继承固定副本。应用或构建产物位于项目内时，仍可使用工作区写入权限；正在执行的原生副本、应用数据和 Pi 配置目录不能包含在可写项目内。

`node_modules/.pnpm` 和已安装依赖包目录设为只读，直接复用 pnpm 的共享文件，不扫描或复制其中每个文件。项目源码和 `node_modules/.vite` 等点号缓存目录仍可写。工作区包的 junction 不改为只读，目标仍按实际路径限制。

其他位置的硬链接逐个核对：仍有名称位于写入白名单外的文件设为只读，所有名称都在白名单内的文件仍可写。命令运行期间保留共享文件和可写祖先目录的保护句柄，禁止通过改名或删除绕过只读规则；逐文件保护时，其他进程正写入共享文件会拒绝启动。命令及后代退出后释放句柄。连到显式受保护路径的硬链接仍拒绝启动。取消、超时、控制方退出和主进程结束均清理整个 Job。

受限插件只读取固定 Node、插件目录、私有 scratch 与获准的工作区；原始网络、命名管道和派生进程被拒绝。Windows 工作区写入需同时授权 `workspace.read`；缺少该授权时拒绝启动，不扩大读取权限。协议使用标准输入输出，日志走 stderr，关闭或撤权等待进程树退出。实现见 [Windows 原生后端](../packages/pi-runtime/native/src/sandbox.rs) 与 [权限接线](../packages/pi-runtime/src/sdk/windows-sandbox.ts)。

### Linux 与 WSL 隔离

内置受限工具通过 `/usr/bin/bwrap` 执行，文件写入另有路径校验。根文件系统只读，`review`/`auto` 的可写沙箱只开放真实工作区和会话临时目录；Host 根默认被遮蔽，再单独开放允许的资源和工作目录。无项目会话的工作区为 `workspaces/standalone/<id>`。根目录、用户主目录、Pi 配置与系统临时目录不能整体授权，符号链接不能扩大写入范围。

每次启动命令或后台服务前，重新扫描可写目录，将链接数大于 1 的普通文件挂为只读，防止通过预先存在的硬链接改写工作区外的同一 inode。Linux 不能枚举一个 inode 的全部名称，因此工作区内部互相硬链接的文件也只读；需要修改时先在沙箱外替换为独立副本。`node_modules/.pnpm` 和已安装依赖目录整体只读，跳过依赖逐文件扫描，`.vite` 等点号缓存目录仍可写。受限插件使用同一规则。seccomp 同时禁止 `link`、`linkat` 和 `io_uring`，不能在运行期间新建可写硬链接别名；需要硬链接的安装操作可能失败，应使用复制方式。此边界不防御沙箱外的可信进程主动向可写目录并发注入或移动共享 inode。

Linux 隔离 user、mount、PID 和 IPC namespace，保留 TCP/UDP 网络与 DNS；seccomp 拒绝 Unix socket，包括 abstract socket。x64 同时处理 i386 ABI，拒绝 x32 与 io_uring 绕过；arm64 拒绝未知兼容 ABI。未知 CPU 架构不能启用受限权限。公共 `/tmp`、`/var/tmp` 和 `/run` 不提供额外可写空间，`TMPDIR` 指向会话临时目录；调用 `setsid` 的后代仍受 PID namespace 清理约束。这不会为 Host 数据目录之外的所有秘密文件或网络流量提供通用隔离。

每次启动从宿主读取当前 DNS 配置，通过独立文件描述符在私有 `/etc` 中提供只读的 `resolv.conf`；其他系统配置保留原文件或符号链接。DNS 不依赖被隐藏的 `/run`、WSL 路径或会话创建时缓存的链接目标。挂载参数通过独立文件描述符传入，避免大量共享文件触发命令行长度限制；命令和服务均等待启动准备结束后完成取消与释放。

WSL 按实际 mountinfo 识别 Windows 驱动器，拒绝用作受限工作区，不把所有 `/mnt` 路径视为 Windows 盘。沙箱隐藏驱动器、`/init`、`/run/WSL` 和 WSLg，清除互操作变量和 Windows PATH，不继承额外文件描述符；复制 exe 到 Linux 工作区也不能通过 Windows 互操作执行。完全权限沿用普通执行方式。

Ubuntu 的 AppArmor 或内核策略可能限制 user namespace。应用不关闭 AppArmor、不修改 sysctl；依赖或探测失败时查看 `restrictedAccessReason`，修复后重启 Host，不自动退回完全权限。安装要求见[Linux 与 WSL 环境](getting-started.md#linux-与-wsl-环境)，源码见 [linux-sandbox.ts](../packages/pi-runtime/src/sdk/linux-sandbox.ts)。

### 外部插件

旧版 SDK 2/3、`trusted`/`restricted` 双路 JS 沙箱、Chord 服务作用域及外部 UI 授权已完整移除。当前外部插件由 [plugins/core](../plugins/core/)（`@pi-meme/plugins`）统一校验并加载为 Headless 能力单元（`definePlugin` / 原生 Pi 扩展）或声明式资源（`themes`/`skills`/`assets`）。

插件的安装、启停、重载和卸载由 Host 管理，结果与诊断通过 [PluginSummary](../packages/contracts/src/plugins.ts) 暴露给设置页。Headless TUI 排除边界（交互/接管型 API fail-fast，被动注册方法默认告警忽略、`strictHeadless: true` 时在加载阶段报错）详见 [插件开发](plugins.md#tui-排除边界)。

## 键盘快捷键

客户端键盘快捷键属于客户端本地偏好，不保存在 Host 数据目录中，也不随远程服务或会话切换。

- **Desktop**：保存在 Electron 用户配置目录下的 `keyboard-shortcuts.json`，由客户端平台接口独立读取与写入。
- **Web**：保存在当前浏览器来源的 `localStorage`（键名 `pi-meme:shortcuts:v1`），同一来源的标签页之间通过 storage 事件同步。
- **配置与手册**：
  - 「设置 → 个人 → 快捷键」管理可自定义的应用级快捷键（定义见 [keyboard-shortcuts.ts](../packages/contracts/src/keyboard-shortcuts.ts) 与 [constants.ts](../packages/app-ui/src/shortcuts/constants.ts)），支持自定义按键、冲突拦截、取消绑定和恢复默认。
  - 应用级快捷键中除“打开设置”（`Mod+Comma`）与“快捷键手册”（`Mod+Slash`）全局可用外，其余仅在当前活动聊天界面生效；弹窗、文件编辑器、终端、插件页面输入区域和输入法组字期间不抢占输入。
- **内置只读／编辑快捷键（不可改绑）**：
  - **聊天输入框**：`Enter` 发送消息（补全展开时优先确认补全）、`Shift+Enter` 换行、`↑ / ↓` 选择补全项、`Tab / Enter` 接受补全或输入预测、`Escape` 关闭补全或取消排队消息编辑（不清空草稿）。
  - **文件面板**：快捷键手册展示的内置项包含 `Mod+S`（保存当前文件修改）与 `Mod+F`（在已打开的文本或 Markdown 标签页呼出文内查找栏，支持大小写、全字、正则与选区查找；焦点位于目录搜索框时全选搜索词，非文本标签页时聚焦目录搜索框，完整视图文件模式下焦点位于页面主体时亦可触发）。
  - **文件工作台作用域快捷键**：焦点位于文件面板内时，还支持 `Mod+P`（不含 Shift，打开快速打开弹窗）、`Alt+←` / `Alt+→`（浏览历史后退／前进），以及文内查找栏打开时的 `Mod+G` / `Shift+Mod+G`（或 `F3` / `Shift+F3` 跳转上下项）与查找选项切换（macOS 为 `Cmd+Alt+C/W/R/L`，其他平台为 `Alt+C/W/R/L`，依次切换大小写、全字、正则与选区查找）；`Escape` 按优先级依次关闭划词菜单、文内查找栏、窄屏目录抽屉，或在完整视图下切回聊天标签（分栏模式下焦点在面板内时收起右侧栏）。面板刻意不绑定 `Mod+W`，避免与浏览器或 Electron 关闭标签／窗口冲突。实现见 [files-panel.tsx](../packages/workbench-tools/src/ui/file-directory/files-panel.tsx)、[use-file-find.ts](../packages/workbench-tools/src/ui/file-directory/use-file-find.ts) 与 [file-find-bar.tsx](../packages/workbench-tools/src/ui/file-directory/file-find-bar.tsx)，完整交互见 [文件工作台](files.md)。

## 内置浏览器

Desktop 在「设置 → 系统 → 浏览器」管理全局浏览器配置（Profile）、书签、链接打开方式、搜索引擎与联想、网址显示、批注截图、网页恢复、下载、网站权限、按站点数据清理，以及仅本机可用的加密密码管理。配置与密码属于当前电脑，不随远端聊天切换，也不绑定项目。Web 弹框仅显示不可用说明并隐藏「密码」子页，移动端隐藏该条目。使用方式、权限、密码防泄漏红线和数据归属见[内置浏览器](browser.md)。
