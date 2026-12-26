---
description: '技能来源、导入编辑、调用策略、Host RPC 和 Worker 不可变资源快照'
status: implemented
paths:
  - 'packages/agent-capabilities/src/**'
  - 'packages/contracts/src/resources.ts'
  - 'packages/contracts/src/skills.ts'
  - 'packages/client/src/resource-client.ts'
  - 'packages/pi-runtime/src/sdk/resource-loader.ts'
  - 'packages/pi-runtime/src/skill-prompt.ts'
  - 'packages/pi-runtime/src/extensions/skill-usage.ts'
  - 'packages/app-ui/src/settings/skill-page.tsx'
  - 'packages/app-ui/src/settings/invoke-skill.ts'
  - 'pi/skills/**'
---

# 技能与 App 资源

技能由 Host 统一扫描与管理，裸 Pi 扩展不在支持范围。配置与凭据见 [配置与安全](configuration.md)，插件开发见 [App 插件](plugins.md)。

设置保留模型配置，插件、技能与规则（含用户与系统指令）及 MCP 服务集中在左侧栏「插件」统一页面中分折叠区块管理。技能列表与插件列表各自支持「个人 / 系统」分类；个人技能来自当前设备、当前项目或已安装插件，系统技能随应用提供。个人插件是用户安装的 App 插件；系统插件是应用自带工具。AI 模型配置位于设置中的模型页。目录查询不需要启动模型；用于当前聊天时，技能必须进入当前会话的有效清单。

「插件」中心下的「技能 → 添加 → 使用向导创建技能」和「插件 → 添加 → 创建插件」分别把系统技能 Skill Creator、Plugin Creator 放入[新聊天草稿](../packages/app-ui/src/settings/invoke-skill.ts)。插件向导还填入「帮我创建一个插件」。向导未进入新会话的命令列表时，页面提示错误。两者都不会自动发送消息。

Desktop 和 Web 都通过 Host RPC 管理资源。连接远程 Host 时，所有导入、保存和策略修改写入远程 Host 数据根；从 Host 目录导入时填写远程路径，上传文件则读取当前电脑上的文件。

页面用“设备”指当前连接的执行服务，不展示连接地址和项目路径。需要查找源文件或运行副本时，在详情中展开“文件信息”。

## 七种技能来源

来源按下表从高到低检查。路径属于**当前连接的 Host**，`<cwd>` 是当前工作目录；默认数据根与自定义位置见[数据目录与存储](storage.md)。

| 设置页标签     | `origin`         | 发现位置                                                                                                                           |
| -------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 内置           | `builtin`        | 数据根 `runtime/builtin-skills/`，随应用安装。                                                                                     |
| 项目 (.pi)     | `project-pi`     | `<cwd>/.pi/skills/`，只查当前目录，不沿 `.pi` 向上找。                                                                             |
| 项目 (.agents) | `project-agents` | `<cwd>/.agents/skills/`，再从近到远查 Git 仓库或 worktree 内的祖先。`ancestorDepth: 0` 是当前目录。                                |
| 我的           | `meme-user`      | 当前 Host 数据根 `skills/`；正式默认 `~/.pi/meme/skills/`。                                                                        |
| Pi 原生        | `pi-agent`       | 设置了不同的 `PI_CODING_AGENT_DIR` 时先查其 `skills/`，再查 `~/.pi/agent/skills/`。忽略与 Pi meme 根或默认原生根重复的自定义来源。 |
| 通用 (.agents) | `user-agents`    | 当前 Host 用户的 `~/.agents/skills/`。                                                                                             |
| 插件           | `app-plugin`     | 已启用 App 插件 manifest 的 `resources.skills` 显式声明，名称带插件 ID 前缀。                                                      |

没有 Git 根时，项目来源只查当前目录。用户主目录和文件系统根即使有 `.git` 也不作为项目边界，`~/.agents/skills/` 只归通用来源。这里复用的是**技能文件**，不是原生 Pi 的配置、凭据、扩展或包；在 `settings.json` 中填写 `skills`、`extensions` 或 `packages` 不会增加扫描来源。其他工具的专属技能目录不会自动加入。见[来源根](../packages/agent-capabilities/src/server/resources/skill-scan-roots.ts)和[技能清单](../packages/agent-capabilities/src/server/resources/skill-catalog.ts)。

| 类型        | 管理内容                            | 执行方式                                                     |
| ----------- | ----------------------------------- | ------------------------------------------------------------ |
| AI 模型配置 | 服务商、模型、协议、地址与凭据      | Host 保存配置与凭据，Worker 调用模型                         |
| 技能        | `SKILL.md` 与脚本、引用、素材目录   | 按描述自动选择，或用户显式调用；正文按需读取                 |
| 外部插件    | `package.json#piMeme` 目录或 `.pim` | `definePlugin` / 原生 Pi Headless 扩展、主题、技能与静态资源 |
| MCP         | 服务配置、授权与连接状态            | 内置 MCP 客户端连接明确授权的服务                            |

模型配置与 MCP 通过各自设置页管理，文件与授权规则见 [配置与安全](configuration.md)。App Server 由 Host 全局管理，不为每个项目另建实例。

资源扫描、冲突与快照由 [ResourceStore](../packages/agent-capabilities/src/server/resources/resource-store.ts) 管理。系统技能源码在 [pi/skills](../pi/skills/)，目前包括 [skill-creator](../pi/skills/skill-creator/)、[plugin-creator](../pi/skills/plugin-creator/) 和 [visualize](../pi/skills/visualize/)。Desktop 与 Server 构建携带这些目录，Host 启动复制到 `runtime/builtin-skills/`，不改用户技能目录；见 [install-builtin-skills.ts](../packages/agent-capabilities/src/server/resources/install-builtin-skills.ts)。缺少 Skill Creator 时 Host 拒绝启动。Plugin Creator 提供 `definePlugin`、原生 Pi Headless 扩展和声明式资源模板，配合轻量 CLI（`pnpm exec tsx plugins/core/src/cli/main.ts validate|pack`）完成校验和 `.pim` 打包。

## 导入与编辑

Web 从「插件 → 技能与规则 → 添加 → 导入技能文件」上传本机的 `.md` 或自包含 `.zip`。从当前 Host 导入时，在[技能设置](../packages/app-ui/src/settings/skill-page.tsx)点「从设备目录导入」，填写技能文件或含 `SKILL.md` 目录的绝对路径。

App 插件必须从插件页安装构建目录或 `.pim`。ZIP 支持普通存储和 Deflate，不支持加密、软链接、分卷或 ZIP64。导入校验目录与相对路径，不安装依赖、执行脚本或构建。单份技能内容合计最多 32 MiB、10000 个文件，扫描深度最多 64 层。见[导入](../packages/agent-capabilities/src/server/resources/skill-import.ts)和[资源文件处理](../packages/agent-capabilities/src/server/resources/resource-files.ts)。

一个技能的可移植形式是：

```text
review/
├── SKILL.md
├── scripts/
└── references/
```

```markdown
---
name: review
description: 检查代码修改，列出可复现的问题和对应位置。
---

读取 references/checks.md，再检查当前修改。运行脚本时，以本技能目录为相对路径起点。
```

用户技能名称使用 1 至 64 位小写字母、数字和连字符，`description` 不能为空。可添加 `display-name` 和 `short-description`，分别用于列表名称和简短说明。有脚本、引用或素材时，导入整个目录或将它打包成 ZIP，单个 `SKILL.md` 不会补齐缺失的文件。

导入保留技能的完整目录和相对引用。从已登记的 Host 路径重新导入时，只能更新可编辑的“我的”实体技能，内容变化时生成新修订。其他来源的同名导入会被拒绝。Web 详情没有整包替换入口，完整更新见 [Host 接口](#host-接口)。

详情中的「编辑 SKILL.md」只修改“我的”实体技能的入口 Markdown，保留辅助文件，不写项目、原生 Pi、用户通用或插件的源文件。保存、替换和复制都校验读取时的 `revision`，修订变化后先重新扫描技能。要改只读来源，用“复制为我的技能”创建独立副本，Host 按来源 `id` 与修订拷贝入口、脚本和引用，而不是把入口文字粘贴成一个孤立文件。App 附带技能、主题和素材随 App 整体卸载。

### 分类目录与软链接

Pi 风格的技能根（“我的”、Pi 原生、项目 `.pi/skills/`）也识别顶层有有效描述的单个 `.md`。`.agents/skills/` 忽略顶层散落的 Markdown，可在子目录中发现单文件技能。例如 `.agents/skills/writing/review/SKILL.md` 会以 `review` 出现，`writing` 只是分类；同一分类下的技能各自计算修订和限额。找到 `SKILL.md` 后，该目录下的 `references/`、`scripts/` 等都归此技能，不再把里面的 Markdown 逐个列为新技能。普通技能跳过隐藏目录、`.git` 和 `node_modules`；仅随应用的 Plugin Creator 及从它受控复制的副本保留指定的随包工具链。

散装来源支持来源根、分类目录、技能目录、顶层单文件、`SKILL.md` 以及脚本或资料的链接。入口是链接时，辅助文件仍按它所在的逻辑目录寻找。**项目链接的实际目标仍须在项目边界内**，所有来源均不可指向 Host 私有路径；内置和插件技能不接收软链接。两条不同路径指向同一份资料时可以同时保留，循环分支停止递归。断链、越界或内容超限会提供诊断，其他技能继续显示；未能加载的技能不进入命令列表。规则见[受控遍历](../packages/agent-capabilities/src/server/resources/skill-walker.ts)。

列表和聊天补全显示来源标签，链接项另有链接图标。若“我的”技能是目录链接或入口链接，它仍为只读：可切换策略、复制为实体，或在详情允许卸载时**仅移除链接，不删除目标**。来源根或分类目录本身是链接时，不能借此移除其下的外部条目。断开的受管链接也可解绑；打开确认框后若链接已变成实体或修订不同，Host 拒绝原确认，需刷新。实体技能的卸载会移除本地内容，确认前请核对对象。见[受管文件边界](../packages/agent-capabilities/src/server/resources/owned-skills.ts)。

## 默认策略与项目覆盖

Host 默认策略控制资源启停；当前项目可以覆盖启用状态和技能调用方式。项目设置写入 `runtime/state/workspaces/<cwd-hash>/resources.json`，不写项目 `.pi` 或 `.agents`；Host 默认策略与导入记录在 `runtime/state/resources.json`。App 的项目策略控制当前项目的资源和 UI 可用性；实际 Agent 选择保存在会话 `configuration.agentPlugins`。新会话默认列表在 Host 的 `app.json`的 `defaultAgentPlugins`，初始为空；修改默认只影响后续会话。运行中拒绝修改会话选择，Host Server 生命周期仍由 App 插件全局启停控制。

技能默认允许自动调用；“仅手动调用”保留显式选择入口，但不把技能加入模型自动选择列表。`disable-model-invocation: true` frontmatter 也可设置手动默认值。技能目录中的 `agents/openai.yaml` 支持 `interface.display_name`、`interface.short_description` 和 `policy.allow_implicit_invocation`；后者为 `false` 时默认仅手动，为 `true` 时不会解除 frontmatter 的手动限制。调用方式优先级为项目显式策略、Host 显式策略、上述技能默认值；YAML 不替代 `SKILL.md`，也不授予执行权限。YAML 解析失败或调用策略无效时显示诊断并默认仅手动；禁用的技能不进入有效快照。

先按入口的物理身份去重，再应用启停：同一份 `SKILL.md` 从多个目录或链接出现时，只保留高优先级的来源，停用它也不会让低优先级别名复活。不同实体同名时，能加载且已启用的高优先级项覆盖低优先级项；停用内置项仍保留其名称。覆盖项显示“已被…覆盖”（`shadowedBy`），不是冲突。

同一个扫描根出现多个**同时启用**的同名实体时，冲突项不能执行；在原列表关掉多余项即可消除冲突。不同 `.agents` 祖先根之间按距离覆盖，不误报冲突。插件技能如 `@local/review-tools:review` 使用独立命名空间。

## 聊天中的技能

自动技能在系统提示中以名称和触发描述列出。模型用 `read_skill({name})` 按确切名称读取当前 Worker 的固定快照，结果带入口路径，脚本和引用相对于入口目录解析。它通过原生 `read` 执行，沿用权限和使用记录。仅手动、禁用或被同名来源覆盖的条目不能由此入口选中。[技能使用记录](../packages/pi-runtime/src/extensions/skill-usage.ts)

输入 `$` 打开技能专用列表；输入 `/` 打开统一列表，顶部保留命令，下方按“技能”“MCP 服务”“插件”分组。两种入口选择技能都插入相同的行内图标与名称。“用于当前聊天”只选择技能并返回输入框，不自动发送。选中项携带 `id`、`revision` 和 `name`；发送时校验当前会话清单，把对应快照中的正文展开成 `<skill>` 内容。资源已删除或修订改变时要求重新选择，不静默替换成同名技能。

`/` 中的插件仅指具有 Agent 入口的 App 插件，不包含纯主题、UI 或 Server 插件；Plugin Creator 仍属于技能。插件选择保存为会话配置，并在本条草稿中以图标与名称显示；删除未发送引用取消选择。发送后清空输入框引用，但会话配置保留，后续消息继续使用插件，不重新显示旧引用。待发送引用 ID 随草稿保存，失败时恢复，不进入消息正文或技能引用数组。运行中不能增删插件，权限限制不变。

在 `/` 列表中按名称搜索 MCP 服务，选中后在光标处插入引用。本条消息会点名该服务，后续消息沿用既有自动发现方式。引用随草稿、排队消息和消息撤销回填保留，发送时核对服务配置和当前任务权限。需要认证时从候选进入对应的 MCP 设置详情，原草稿保留。配置和认证见 [MCP 配置与授权](configuration.md#mcp-配置与授权)。

Host 是技能发现的唯一入口：[SDK 会话服务](../packages/pi-runtime/src/sdk/session-services.ts)将 Host 已选的技能交给 [Pi 资源适配器](../packages/pi-runtime/src/sdk/resource-loader.ts)，不让 SDK 再独立扫描。显式展开见 [skill-prompt.ts](../packages/pi-runtime/src/skill-prompt.ts)；发现不授予文件、网络或插件权限。

```mermaid
flowchart TD
  Catalog["有效技能清单"] --> Automatic["自动调用：名称与描述"]
  Automatic --> Read["按名称读取快照中的 SKILL.md"]
  Catalog --> Manual["手动调用：选择 ID 与修订"]
  Manual --> Check["发送前校验技能修订"]
  Check --> Expand["展开快照中的技能正文"]
  Read --> Task["在原任务权限内执行"]
  Expand --> Task
```

Pi JSONL 记录本轮资源快照 ID、技能修订。显式展开的技能保存 `explicit` 使用记录，成功读取有效 `SKILL.md` 保存 `implicit-read` 记录；部分读取会标记 `partial`。历史或压缩之后仍能查询已使用资源，必要时模型重新读取正文，不把“曾使用”当成“正文一直在上下文中”。

目录、详情、「重新扫描技能」和休眠会话的命令查询都是只读，不创建 `runtime/snapshots/`、不改变策略或资源代次。休眠会话打开 `$` 或 `/` 会重新核对来源修订，因此能看到外部新增、改名或改动的技能。只有创建执行快照时，Host 才把实际启用、无冲突且未被覆盖的技能内容固定到 `runtime/snapshots/<revision>/`。

活跃 Worker 和继承它的 Swarm 成员继续使用原来的资源修订和插件代次，不因浏览设置、补全或外部修改而中途换版本。资源变更在后续新执行中生效。见[资源存储](../packages/agent-capabilities/src/server/resources/resource-store.ts)和[Worker 命令读取](../packages/pi-runtime/src/session-pool.ts)。

## Host 接口

类型见 [resources.ts](../packages/contracts/src/resources.ts)，客户端见 [resource-client.ts](../packages/client/src/resource-client.ts)，处理函数见 [entry.ts](../packages/agent-capabilities/src/server/resources/entry.ts)。以下为内置界面的 `/api/rpc` 方法，不是正式 HostApi 的方法；外部 App 对系统目标的操作使用 [HostApi](host-api.md)。

| 方法                   | 参数                                            | 结果                                          |
| ---------------------- | ----------------------------------------------- | --------------------------------------------- |
| `resources:catalog`    | 可选 `cwd`                                      | `ResourceCatalog`，含所有来源、覆盖标记和诊断 |
| `resources:detail`     | `id`、可选 `cwd`                                | 单个 `ResourceItem`                           |
| `resources:refresh`    | 可选 `cwd`                                      | 重新扫描目录，不因浏览发布新代次              |
| `resources:import`     | `ResourceImportInput`、可选 `cwd`               | 导入后的目录                                  |
| `resources:remove`     | `id`、`cwd` 或 `null`、`{ revision, linkOnly }` | 核对可卸载对象后删除实体或仅解绑链接          |
| `resources:read-skill` | `id`、可选 `cwd`                                | `{ item, content }`                           |
| `resources:save-skill` | `ResourceSkillSaveInput`、可选 `cwd`            | 保存后的目录                                  |
| `resources:set-policy` | `ResourcePolicyInput`                           | 更新策略后的目录                              |

`ResourceImportInput` 必须恰好提供一种来源，支持 Host 绝对路径 `path`、单文件 `content`、ZIP `archiveBase64`、`files` 列表或 `from: { id, revision }`。`from` 从受控来源复制，可用 `name` 指定新名称，不能同时传 `replace`，也不接受客户端自行指定修订文件路径。`kind` 可省略，传入时只接受 `skill`。Host 拒绝导入参数、`from` 或 `replace` 引用及 `files` 各项中的未知字段。App 构建目录与 `.pim` 均走插件安装入口，不由技能导入猜测或转发。

显式更新额外传 `replace: { id, revision }`，仅限可编辑的“我的”实体技能。用 `files + replace` 替换完整目录时，须包含入口及所有辅助文件。每项含包内 `path`、`content` 和可选 `encoding: 'utf8' | 'base64'`。Host 校验名称、入口和修订，保留原安装 ID。校验或发布失败保留原版本，修订过期时重新读取目录。

新建技能传 `name`、`content`；修改现有技能传 `id`、读取时的 `revision`、`content`。策略传 `id`、`scope: 'host' | 'project'` 与可选 `enabled`、`invocation: 'automatic' | 'manual'`，项目策略需要 `cwd`。内置资源身份和文件受保护；内置技能允许 Host/项目启停和自动/手动调用策略。项目策略传 `reset: true` 清除覆盖，恢复 Host 默认。

## App 资源与权限

App 附带技能、主题和素材随插件整体分发；主题格式见[结构化主题](plugins.md#结构化主题)，UI 入口见[插件开发](plugins.md#ui-面板与贡献)。技能在原任务权限内读取和执行，不单独授予文件、网络或插件能力；插件入口的执行矩阵见[插件执行与授权](configuration.md#插件执行与授权)。
