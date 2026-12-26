---
description: 'Host v3 数据目录、配置与运行态边界、Desktop 换根、备份与缓存清理'
status: implemented
paths:
  - 'packages/contracts/src/storage-paths.ts'
  - 'packages/host/src/data-root.ts'
  - 'packages/host/src/storage/**'
  - 'packages/pi-runtime/src/runtime-paths.ts'
  - 'apps/desktop/src/main/storage/**'
  - 'apps/server/src/dev.ts'
  - 'apps/mcp/src/local-client-config.ts'
  - 'packages/host/src/session-cleanup.ts'
  - 'packages/host/src/ssh-connections.ts'
  - 'packages/automation/src/server/memory/store.ts'
---

# 数据目录与存储维护

数据属于执行任务的 Host，不属于浏览器。要找正在使用的目录，请看“设置 → 常规 → 存储”，不要仅根据本机的用户名或默认路径猜测。每个数据根同一时刻只有一个 Host 可以写入；Desktop 和 Server 可以[复用同一 Host](getting-started.md#desktop-与-server-共享-host)。

| 使用方                    | 默认目录          | 如何指定其他目录                                                                                                        |
| ------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 安装版 Desktop、独立 Host | `~/.pi/meme/`     | `PI_MEME_HOME`。Desktop 未设此变量时，优先使用本机已保存的自定义目录。                                                  |
| 源码开发                  | `~/.pi/meme-dev/` | 统一入口 `pnpm start` 用 `PI_MEME_DEV_HOME`，不继承正式环境的 `PI_MEME_HOME`。                                          |
| 独立 MCP 客户端           | `~/.pi/meme-mcp/` | `PI_MEME_MCP_HOME`。此目录存客户端连接资料，**不是** Host 的 `mcp.json`。见 [MCP 客户端](../apps/mcp/README.md)。       |
| 原生 Pi CLI               | `~/.pi/agent/`    | 由原生 Pi 管理。Pi meme 不在此写入配置、凭据或历史，只按[技能来源规则](skills-and-extensions.md#七种技能来源)读取技能。 |

**v3 不升级旧布局。** 新版不扫描、不导入也不清除 `~/.pi-meme/` 或 `~/.pi-meme-dev/`；旧数据不会出现在新 Host，旧的数据目录变量也不再生效。若显式指定旧布局、未知清单或未初始化的非空目录，Host 会停止，并保留原文件。不要复制旧根到新位置、伪造清单或把 `~/.pi/agent` 当作新根。请先离线备份，选择新的空目录启动，再在设置中重新配置。仅有可复用的普通技能时，可以直接从支持的技能目录只读发现，或在技能页导入单个技能。安装步骤见[升级](getting-started.md#升级)。

## 布局概览与版本

下表路径都相对于当前 Host 根，不要求首次启动就存在所有业务文件。路径由 [storage-paths.ts](../packages/contracts/src/storage-paths.ts) 统一定义；[Pi 运行路径](../packages/pi-runtime/src/runtime-paths.ts)直接以这个根作为 SDK `agentDir`，不再套一层配置目录。

| 位置                                                               | 内容与维护方式                                                                                                                                                        |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `settings.json`                                                    | Pi SDK 全局设置，例如默认模型、思考强度、压缩与重试。项目 `.pi/settings.json` 是只读覆盖，不存 Pi meme 外观或记忆偏好。                                               |
| `app.json`                                                         | 应用长期偏好，包括外观、默认权限、默认插件和 `memory`。高频侧栏状态不在此文件中。                                                                                     |
| `models.json`、`mcp.json`、`image-generation.json`                 | 可读的服务地址、模型或连接声明。设置页不把真实凭据写回这些文件；凭据绑定与手改规则见[配置与安全](configuration.md)。                                                  |
| `profile.json`、`avatar.*`、`ssh-connections.json`                 | 用户资料、头像和入口 Host 的 SSH 登记；身份文件仅保存路径，不复制私钥。                                                                                               |
| `AGENTS.md`、`AGENTS.override.md`、`SYSTEM.md`、`APPEND_SYSTEM.md` | Host 指令；项目和全局文件的优先级见[指令、资源与主题](configuration.md#指令资源与主题)。                                                                              |
| `skills/`、`prompts/`、`subagents/`、`themes/`                     | 用户技能、提示模板、子 Agent 资源和主题。`skills/` 是“我的”技能的安装位置，不是执行快照。                                                                             |
| `sessions/<cwd-hash>/`                                             | 正式会话的 Pi JSONL。哈希来自工作目录规范路径的 SHA-256，不是项目显示名。                                                                                             |
| `plugins/packages/`、`plugins/data/`                               | 安装的 App 插件包、插件私有数据。卸载默认保留私有数据。                                                                                                               |
| `workspaces/standalone/`、`workspaces/worktrees/`                  | 无外部项目的会话、受管协作副本和应用创建的 Git 工作树。外部项目源码仍在原目录。                                                                                       |
| `runtime/storage.json`、`runtime/host-id`、`runtime/host.lock`     | v3 清单、稳定 Host 身份和唯一写入锁。不要手动改清单或删锁。                                                                                                           |
| `runtime/auth/`、`runtime/tmp/`                                    | `auth.json`、`auth.key`、登录设备标识，以及配置发布的私有暂存目录。不要上传、复制单个密钥或手改凭据库。                                                               |
| `runtime/state/`                                                   | `ui-state.json`（侧栏与固定路径）、项目、权限、目标、资源策略、插件记录、MCP 授权和请求日志。`control/` 是快照与追加日志；`modules/` 是内置模块的业务状态，不是缓存。 |
| `runtime/state/workspaces/<cwd-hash>/`                             | 本 Host 保存的项目覆盖：例如 `resources.json` 和 `mcp-overrides.json`。不会写回项目目录。                                                                             |
| `runtime/data/`                                                    | 永久附件 `attachments/`、计划正文 `plans/`、侧边临时聊天 `temporary-sessions/`。只有后一项随临时聊天清理。                                                            |
| `runtime/builtin-skills/`、`runtime/snapshots/`                    | 应用管理的内置技能和按内容修订生成的只读执行副本，不在这里编辑技能。                                                                                                  |
| `runtime/cache/`、`runtime/logs/`                                  | 可重建的列表、历史及远程摘要缓存；MCP 运行日志在 `runtime/logs/mcp.log`。                                                                                             |

Host [先只读识别布局](../packages/host/src/storage/manifest.ts)，再[加锁并初始化](../packages/host/src/data-root.ts)。新根的清单是 `{"format":"pi-meme","version":3}`。业务模块和 Worker 启动前，Host 会创建 `runtime/` 及其 `auth/`、`tmp/`、`state/`、`cache/`、`logs/` 五个私有子目录；在 POSIX 上权限为 `0700`。Host 保存根配置时，先在 [`runtime/tmp/` 暂存并同步](../packages/pi-runtime/src/config-file.ts)，再原子替换正式文件。锁已被占用时不启动第二个写入者。数据根不能与原生 Pi 的 `~/.pi/agent` 相同、互相包含或通过真实路径重叠；Linux/WSL 上不把它放到 Windows 驱动器挂载中。

## Desktop 自定义目录

**“更改目录”只搬运当前可用的 v3 数据，不升级旧布局。** 在“设置 → 常规 → 存储”选择空文件夹，核对来源、目标、复制大小和可用空间，再点“迁移并重启”。需先处理草稿、未保存文件、任务和终端。显式指定 `PI_MEME_HOME`、Desktop 仅复用其他入口的 Host，或连接远程 Host 时，不提供这项维护操作；Web 不调用本机文件选择器。

1. Desktop 正常停止自己拥有的 Host，离线取得源和目标两把锁，逐文件复制并校验。遇到冲突、校验失败或空间不足不切换。技能软链接按链接复制，不沿链接搬走外部源文件；外部项目也不移动。
2. 在目标副本中更新已知的会话位置、受管 cwd 哈希、侧栏和固定路径、权限、MCP 授权分区、资源记录及 Git worktree 登记。保留 Host、项目和会话身份；不对根 `settings.json`、历史正文、凭据或未知插件私有数据做全局字符串替换。插件自己保存的绝对路径仍由插件处理。
3. 校验完成后才发布 Desktop 的新目录定位。源目录保留为含凭据的备份，`runtime/state/relocated.json` 标记它不再是活动目录；目标的 `runtime/state/storage-job.json` 保存任务和阶段。未提交的目标不能启动普通 Host。

定位文件 `storage-location.json` 在固定的 Electron `userData` 内，不在 Host 根，不随换根搬迁。开发版默认使用独立 `appData/pi-meme-dev`。中断时通过 Desktop 恢复同一任务，不清空目标或手改标记；自定义磁盘不可用时不会静默退回空目录。旧 worktree 副本不作活动工作树。以后改用独立 Server，须显式将 `PI_MEME_HOME` 指向**新根**；Server 不读取 Desktop 定位文件。实现见 [Desktop 存储控制器](../apps/desktop/src/main/storage/controller.ts)、[复制与校验](../packages/host/src/storage/migrate.ts)和[路径重定位](../packages/host/src/storage/relocate.ts)。

## 缓存清理白名单与保护边界

在本机 Desktop “设置 → 常规 → 缓存”刷新占用，确认“清理缓存”后重启执行。[统计与删除使用同一白名单](../packages/host/src/storage/cache.ts)：

- Host：`runtime/cache/sessions.json`、`runtime/cache/remote-services.json`（含对应 `.tmp`）、`runtime/cache/session-history/`、`runtime/cache/ssh-host-packages/`。
- Electron `userData`：存在的 `Cache`、`Code Cache`、`GPUCache`、`DawnCache`、`ShaderCache`、`GrShaderCache`、`GraphiteDawnCache`。

占用无法统计时显示错误，不按零计；缓存含符号链接或特殊文件时中止，不沿链接删除。会话原件、附件、计划、凭据、工作区、插件数据和整个 `runtime/state/` 均不在清单内。清理历史索引后首次打开会话会重建，远程摘要在重连后重建。

Host 启动时另有[临时文件清理](../packages/host/src/storage/cleanup-temporary-files.ts)。只处理可确认归属的原子写残留，不扫描项目、插件私有数据或任意 `*.tmp`。有正式目标的恢复候选在正式文件缺失或损坏时保留；换根维护期间不执行常规扫尾。

## 会话及模块数据

正式会话的[删除流程](../packages/host/src/session-cleanup.ts)先在 `runtime/state/maintenance/` 写意向，确认物理 JSONL 已删除后才清关联权限、目标和协作记录；不能仅按文件名猜测会话身份。无项目工作目录只在没有引用且物理为空时安全回收。临时聊天的 JSONL 与附件在 `runtime/data/temporary-sessions/<id>/`，关闭或超时后删除，不进永久历史或控制快照。

计划正文在 `runtime/data/plans/`，候选及分支状态在 `runtime/state/collaboration/plans.json`，当前正文以所选 Pi 分支上的成功 `save_plan` 记录为依据。其他模块按各自生命周期维护：[上下文窗口](context-window.md)、[定时任务](schedules.md)、[会话与协作](sessions.md)。

### 记忆状态与后台用量

记忆主开关、自动学习开关与提炼模型在根 `app.json` 的 `memory`。条目、任务、配置指纹、来源水位及用量 outbox 在 `runtime/state/modules/%40pi-meme%2Fmemory/memory-state.json`；后台用量日志为 `runtime/state/usage/background-usage.jsonl`。这些不是缓存；清空记忆不会抹去已发生的费用。见[记忆](memory.md)。

### 内置浏览器数据

内置浏览器（`@pi-meme/browser`）的全局配置列表（`profiles`）、`activeProfileId`、设置、按 `profileId` 分桶的 `profileData`（权限、历史含访问频次与站点图标、曾搜词、下载记录与书签；旧版扁平 `state.json` 读取时自动无损迁入 `default`）与按聊天分片的工作区及批注截图存于 `runtime/state/modules/%40pi-meme%2Fbrowser/`，随 Host 数据目录迁移一并保留。Chromium 登录态、Cookie、网站存储与缓存位于 Electron `userData` 下的多配置分区（默认 `persist:pi-meme-browser-v1`，自定义配置 `persist:pi-meme-browser-profile-<id>`）；Desktop 自维护加密密码库独立存放于 Electron `userData/browser-vault/<profileId>.enc`（目录 `0o700`、文件 `0o600`，由 `electron.safeStorage` 加密，不进入 Host 数据目录，随自定义配置删除一并移除），均属于当前 Desktop。见[内置浏览器](browser.md#实现与存储)。

### SSH 连接资料与摘要

入口 Host 的 `ssh-connections.json` 保存连接 ID、目标、可选端口和身份文件路径、启用状态及已确认的 Host 身份；凭据库中的 `ssh-host:<连接ID>` 保存远端令牌，SSH 私钥不复制。`runtime/cache/remote-services.json` 仅保存远端项目与会话摘要；清缓存不移除连接或凭据。

远端 SSH 运行描述仍在 `~/.local/state/pi-meme/ssh-host/`，不保存令牌，不是远端数据根。探测和部署条件见 [SSH 自动连接](remote.md#通过-ssh-自动连接)，登记格式见 [ssh-connections.ts](../packages/host/src/ssh-connections.ts)。
