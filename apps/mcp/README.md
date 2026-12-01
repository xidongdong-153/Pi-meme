# Pi meme 本机 MCP

让本机 MCP 客户端通过一个常驻 HTTP 进程操作 Pi meme 的项目、会话和任务。多个客户端可以共用同一地址。业务数据与执行权限由用户打开的 Pi meme Host 管理。

## 快速运行

打开 Pi meme 桌面版或本机 Host。准备 Node.js ≥ 22.19.0 和 pnpm 10.29.1，在本仓库根目录执行以下命令。已经装过工作区依赖时，可直接执行第二行。

```bash
pnpm --filter @pi-meme/mcp-app... install --frozen-lockfile --ignore-scripts
pnpm start:mcp
```

默认 MCP 地址是 `http://127.0.0.1:4311/mcp`，上游是正式 Host `http://127.0.0.1:3185`，首次使用只开放读取工具。若 Pi meme 通过 `pnpm start` 启动，改用 `pnpm start:mcp --dev` 连接开发 Host。MCP 监听端口已被占用时，可用 `pnpm start:mcp --port 4312` 固定另一个端口。

启动时终端会显示 MCP 地址和一份**含访问令牌的私有客户端配置**路径，默认是 `~/.pi-meme-mcp/127.0.0.1-4311.json`。

1. 支持 `mcpServers` 的客户端可以导入该文件，或把其中的 `pi-meme` 条目合并到自己的私有配置。
2. 在 Pi meme 内接入时，打开「设置 → Agent → MCP → 新增服务」，名称填 `pi-meme`，在「高级 JSON」中粘贴 `mcpServers` 下的 `pi-meme` 对象，保存后点击「检查连接」。手工填写的客户端选择 Streamable HTTP，复制文件里的 `url` 和 `Authorization` 请求头。
3. 调用 `pi_meme_capabilities` 和 `pi_meme_projects_list`。前者返回真实 Host 身份与能力，后者返回当前授权范围的项目。空列表表示连接成功且范围内暂时没有项目。

保留启动终端即可持续使用。客户端退出后，其他客户端仍可连接。需要关掉终端的 macOS/Linux 用户可以在装有 tmux 的机器上用 `tmux new-session -d -s pi-meme-mcp 'pnpm start:mcp'` 启动，用 `tmux attach -t pi-meme-mcp` 查看启动信息。按 Ctrl+C 可单独停止 MCP。同一监听地址和配置目录在重启后复用原令牌。

## 本机连接与权限

| 设置                                     | 用途                                                                                                                         |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `--dev`                                  | 连接源码开发 Host，沿用 `PI_MEME_DEV_HOST_URL` 或 `PI_MEME_DEV_PORT`，默认 `127.0.0.1:3180`                                  |
| `PI_MEME_HOST_URL`                       | 指定实际的本机 Host 根地址，适用于自选端口或桌面版更换了默认端口                                                             |
| `PI_MEME_HOST_TOKEN`                     | 要求令牌的 Host 使用其登录令牌。默认本机自动登录的 Host 可省略                                                               |
| `PI_MEME_HOST_ID`                        | 可选，要求连接指定身份的 Host                                                                                                |
| `PI_MEME_MCP_HOST` / `PI_MEME_MCP_PORT`  | 默认 `127.0.0.1` / `4311`，支持 IPv4、IPv6 回环与 `localhost`。`--port` 优先，`0` 分配临时端口                               |
| `PI_MEME_MCP_HOME`                       | 私有客户端配置目录，默认 `~/.pi-meme-mcp`。每个实际监听地址各有一份                                                          |
| `PI_MEME_MCP_TOKEN`                      | 自行管理 MCP HTTP 令牌时设置，须与 Host 令牌不同，长度 32–512 字符。此模式由客户端自行配置 `Authorization: Bearer <MCP令牌>` |
| `PI_MEME_MCP_ALLOW_WRITE`                | `true` 注册写工具，包含文件保存、会话管理及可调用模型的任务提交。默认 `false`                                                |
| `PI_MEME_MCP_ALLOW_PROJECT_REGISTRATION` | `true` 并已授权写入时可登记本机已有目录。默认 `false`                                                                        |
| `--config` / `PI_MEME_MCP_CONFIG`        | 从 JSON 读取 Host 列表及权限。显式 `tokenEnv` 引用的令牌必须在环境中设置                                                     |

MCP 在回环地址提供 HTTP，上游可使用本机 HTTP 或 HTTPS。Host 和 MCP 各自认证。将自动生成的连接文件保存在当前用户的私有目录中，POSIX 下文件权限为 `0600`。同一地址切换为可写后，持有该地址令牌的客户端也会获得写权限。

可从示例开始配置多个本机 Host 或限制项目范围。配置在启动时读取，布尔开关接受 `true` 和 `false`。[配置示例](config.example.json)

```bash
pnpm start:mcp --config apps/mcp/config.example.json
```

- `hosts[].projectIds` 指定可直接访问的项目。先用 `pi_meme_projects_list` 取得真实 ID。设置范围后默认关闭独立聊天，可用 `allowStandaloneSessions` 调整。
- 各 Host 分别检查 `allowWrites`。`allowProjectRegistration` 需要可写且可访问全部项目。Agent 执行时实际能使用的工具和文件，由目标会话的 `accessMode`、任务模式与平台沙箱决定。
- 多个 Host 时，先用 `pi_meme_hosts` 查看名称，后续调用显式传入 `host`。使用返回的 `ProjectRef`、`SessionRef` 定位目标。
- 浏览器客户端跨本机端口访问时，将其确切的 HTTP(S) origin 加入 `allowedOrigins`。浏览器和命令行客户端均使用 Bearer 令牌。

## 工具与任务

`tools/list` 返回当前 MCP 权限下可见的工具、输入 schema 与读写标注。可用工具组包括项目、会话、模型目录、工作区文件和 Git、定时任务、持续目标、子 Agent、受管服务、计划与交互。每次调用按目标 Host 声明的能力执行。

1. 用 `pi_meme_projects_list` 选定项目。写权限下，调用 `pi_meme_sessions_create` 取得会话引用。创建会话与发送任务是两次独立操作。
2. 创建会话或首条消息前配置 `minimalMode: true` 可开启极简模式。普通会话的 `thinkingLevel` 支持 `ultra`，模型速度用 `serviceTier`（`inherit`、`standard`、`fast`）。模型是否支持速度切换及极简模式的组合条件由 Host 校验。
3. 通过 `pi_meme_sessions_snapshot` 读取会话状态。Host 返回 `connection.accessRevision` 时，可在 `pi_meme_sessions_submit` 中带回该值。权限修订失效后，重新读取快照并确认当前权限。
4. 提交需提供 `text`、`delivery` 和稳定的 `idempotencyKey`。`start` 在空闲时启动，`queue` 入队，`steer` 给运行中的任务插话。显式技能通过 `skills` 传入，按正文中的 `U+FFFC` 标记顺序排列。完全权限普通任务中的显式 MCP 选择通过 `mcp` 传入 `{ name, revision, occurrence? }`，对应正文中的 `@[MCP:name#revision]`。同一标记重复时，`occurrence` 从 0 起计。[HostApi](../../docs/host-api.md) · [极简模式](../../docs/sessions.md#极简模式)
5. 用返回的 `operationId` 查询 `pi_meme_sessions_receipt`，完成后通过 `pi_meme_sessions_messages` 读取可见输出。`accepted`、`queued`、`running` 都是中间状态。`sessions_control` 的 `continue_task` 继续已中断的当前任务，`resume` 恢复队列调度。

写操作使用调用方提供的 1–128 字符幂等键。网络中断后保留原键，先查询结果。去重范围由 `clientId`、Host 名称、项目范围和独立聊天授权共同决定。项目删除先预览并确认 `revision`，会话删除也需显式确认。文件保存需使用读取时返回的 revision。消息分页遇到 `stale-cursor` 时重新读取当前分支。

## 连接恢复与诊断

| 现象                          | 处理                                                                                                            |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 需要区分 MCP 存活与 Host 可用 | `GET /health` 查看 MCP 进程。通过客户端调用 `pi_meme_capabilities` 可同时核对上游登录、Host 身份与能力          |
| `host-unreachable`            | 打开目标 Pi meme，核对启动输出中的 Host 地址，然后重新调用。MCP 可先于 Host 启动，Host 重启后原进程可以再次登录 |
| `host-auth-failed`            | 检查该 Host 的登录模式与 `PI_MEME_HOST_TOKEN` 或 `hosts[].tokenEnv`，更新配置后重启 MCP                         |
| `host-identity-changed`       | 核对地址、Host 数据目录和 `PI_MEME_HOST_ID`，确认目标后重新连接                                                 |
| MCP HTTP 返回 401             | 从本次启动显示的连接文件复制请求头，或核对自管 MCP 令牌                                                         |

HTTP 使用无状态 Streamable HTTP `POST /mcp`。每个客户端独立初始化，工具调用时连接上游。请求体和单次工具结果上限为 2 MiB，文件文本上限为 1 MiB。正在执行的模型任务和提交回执由 Host 管理。

## 构建与 stdio

本机也可在仓库根目录执行 `pnpm build:mcp`，随后用 `pnpm serve:mcp` 启动编译入口。编译产物使用本仓库安装的运行依赖。

stdio 客户端可使用下列配置，将路径改成本机绝对路径。客户端直接运行 Node，标准输出专供协议，进程随该客户端退出。传输方式也可通过 `PI_MEME_MCP_TRANSPORT=http` 或 `stdio` 选择。

```json
{
  "mcpServers": {
    "pi-meme": {
      "command": "node",
      "args": ["/absolute/path/Pi-meme/apps/mcp/dist/main.js", "--transport", "stdio"]
    }
  }
}
```
