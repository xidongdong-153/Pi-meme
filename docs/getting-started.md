---
description: '下载并安装 Desktop 或 Host 独立包，以及从源码启动 Desktop、Web 和 Server'
status: implemented
paths:
  - 'package.json'
  - 'pnpm-workspace.yaml'
  - 'apps/desktop/package.json'
  - 'apps/desktop/forge.config.ts'
  - 'apps/desktop/src/main/local-host.ts'
  - 'apps/desktop/src/main/user-login-path.ts'
  - 'packages/agent-capabilities/src/ui/permissions/permission-preset-selector.tsx'
  - 'scripts/package-host.mts'
  - 'apps/server/README.md'
  - 'apps/server/Dockerfile'
  - 'apps/server/docker/compose.yaml'
  - 'apps/server/docker/pi-meme-seccomp.json'
  - 'apps/server/package.json'
  - 'apps/server/src/dev.ts'
  - 'apps/server/src/main.ts'
  - 'packages/host/src/transport-auth.ts'
  - 'apps/web/src/**'
  - 'apps/web/vite.config.ts'
---

# 快速开始

## 下载使用

从 [GitHub Releases](https://github.com/xidongdong-153/Pi-meme/releases) 选择版本，下载对应附件与同一版本的 `SHA256SUMS`。下文 `<版本>` 替换为下载文件中的版本号，不含 Tag 的 `v` 前缀。GitHub 自动生成的 Source code 是源码归档，不是安装包。

Desktop 和独立 Host 归档面向 macOS 15 arm64、Ubuntu 24.04 x64 和 Windows x64，不提供 Intel Mac、Windows arm64 包。Docker 镜像支持原生 Linux AMD64 和 ARM64。Desktop 已包含本机 Host，使用桌面应用只需下载对应系统的 Desktop ZIP。独立 Host 已包含 Web、Node.js 24.14.0、Worker、技能和生产依赖；启动下载版无需另外安装 Node.js、pnpm 或 Pi CLI。

### 安装 Windows Desktop

安装 Git for Windows，保留 Git。下载 `pi-meme-desktop-<版本>-windows-x64.zip` 与同一版本的 `SHA256SUMS`，在 PowerShell 中计算校验值：

```powershell
Get-FileHash -Algorithm SHA256 "pi-meme-desktop-<版本>-windows-x64.zip"
```

与 `SHA256SUMS` 中对应值一致后，解压整个 ZIP，运行目录内的 `Pi meme.exe`。保留同目录的 DLL、`resources` 和其他文件，不单独移动 EXE。Windows 使用未签名的 ZIP 分发，从「设置 → 关于」检查新版后按上述步骤安装。

应用数据默认位于 `%USERPROFILE%\.pi\meme`。升级前先退出 Desktop 并备份。旧布局不会自动导入，详见[升级](#升级)。

Windows 本机 Host 的 `review`/`auto` 沙箱和受限插件使用原生 PSEC 沙箱，无需管理员账户。需要已更新的 Windows 11 24H2（26100.9278）、25H2（26200.9278）或更新版本；应用启动时探测实际系统能力，不支持时 `review` 降级为逐条确认、`auto` 禁用并可降级为 `review`，不会自动改为完全权限（`turbo`）。项目中的外部硬链接和应用数据目录等限制见 [Windows 隔离](configuration.md#windows-隔离)。命令与 Agent 项目服务默认使用 PowerShell 7，缺失时使用 Windows PowerShell 5.1。项目打开菜单识别已安装编辑器，外观设置读取 Windows 系统字体。

Windows 入口 Host 支持应用内 SSH 管理，需要 Windows 原生 OpenSSH 客户端。缺失时先安装 Windows 可选功能“OpenSSH 客户端”，重启应用；配置和密钥要求见 [Remote](remote.md#ssh-配置和非交互限制)。已运行的远程 Host 也可通过 HTTPS 连接。

### 安装 macOS Desktop

1. 从同一个版本的发布页下载 Desktop ZIP 和 `SHA256SUMS`。
2. 在下载目录打开终端，执行下方命令，将输出的 SHA256 与 `SHA256SUMS` 中同名文件的值逐字比较。

   ```bash
   shasum -a 256 "pi-meme-desktop-<版本>-macos-arm64.zip"
   ```

3. 校验一致后解压 ZIP。升级时先退出旧 Desktop；若独立 Host 正在使用同一数据目录，也先停止它，避免新版复用旧 Host。数据备份见[升级](#升级)。
4. 在 Finder 中将 `Pi meme.app` 拖到“应用程序”（`/Applications`），再从该目录双击打开。
5. 如遇系统启动提示，先完成下节的首次打开确认。看到主界面后，在设置中配置模型服务商和模型，选择项目开始聊天。首次运行会创建独立的 v3 数据目录；旧布局不会自动导入。

安装版 Desktop 优先使用本机 `3185` 端口；默认端口被其他程序、不兼容 Host 或其他数据目录的 Host 占用时，自动让系统分配空闲端口，界面跟随实际地址连接，无需设置环境变量。已有同目录的兼容 Host 时仍直接复用。显式设置 `PI_MEME_PORT` 时按指定端口连接，冲突时报告错误。

### macOS 首次打开

默认发布配置使用 ad-hoc 签名，尚未做 Developer ID 签名和 Apple 公证，macOS 的 Gatekeeper 可能阻止首次启动。这个阶段应用还未进入聊天界面，调整模型或 Agent 的“完全权限”不能解决启动拦截。

| 看到的提示或现象                               | 处理方式                                                                                                                                                             |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| “从互联网下载，是否打开”                       | 确认应用来自上述发布页且 SHA256 一致后，选择“打开”。这是首次运行下载应用的系统确认。                                                                                 |
| 无法验证开发者、Apple 无法检查是否包含恶意软件 | 先尝试从 `/Applications` 打开一次，再进入“系统设置 → 隐私与安全性”，在“安全性”区域找到 pi-meme 的阻止信息，选择“仍要打开”，按系统提示确认；可能需要密码或 Touch ID。 |
| Dock 图标跳动，但没有主窗口                    | 可能有首次打开确认等待处理。先查看系统弹窗及“隐私与安全性”中的 pi-meme 提示，完成确认后等待主界面；不要反复启动多个实例。                                            |
| 没有“仍要打开”入口                             | 核对刚尝试打开的是否为 `/Applications/Pi meme.app`。受管理的 Mac 可能限制该入口，需要联系设备管理员。仍无法打开时按下方格式反馈。                                    |
| SHA256 不一致，或提示应用已损坏                | 停止打开，重新从同一发布页下载并校验；再次校验一致后仍异常时，保留原始提示并反馈。                                                                                   |
| 提示检测到恶意软件或应用会损坏电脑             | 停止打开，保留系统提示并反馈。不要按普通首次打开确认处理。                                                                                                           |

Gatekeeper 确认只处理应用启动，不授予项目目录访问权限。正式签名和公证尚未接入，正常的互联网下载确认与“未验证开发者”拦截也要分别判断。系统提示说明见 [Apple：安全地打开 Mac 上的 App](https://support.apple.com/zh-cn/102445)。

### 首次打开与目录授权的区别

| 名称与位置                                                 | 控制什么                           | 使用时怎么处理                                                                                          |
| ---------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Gatekeeper 首次打开确认；系统弹窗或“隐私与安全性 → 安全性” | 应用能否启动                       | 只在已确认下载来源和校验值后，处理对应 pi-meme 的启动提示。                                             |
| “隐私与安全性 → 文件与文件夹”                              | 桌面、文稿、下载等受保护目录的访问 | 当前任务确实需要该位置时再允许。误点“不允许”后，可在这里查看并调整 pi-meme 对应目录的开关，再重试任务。 |
| “隐私与安全性 → 完全磁盘访问权限”                          | 更广泛的受保护文件访问             | 普通项目操作无需预先开启；仅在具体访问需求和错误说明明确需要时，由用户决定是否授予。                    |
| App 内“完全权限”                                           | Agent 在当前 Host 上的执行范围     | 允许 Agent 执行更广范围的任务，文件访问仍受 Host 所在操作系统授权限制，不会自动打开上面的系统权限。     |

首次验证可选择 `~/Code/项目名` 等普通项目目录。项目位于桌面、文稿或下载目录时，首次访问可能出现必要授权；拒绝后该位置可能读取失败，可按需调整授权或另选项目目录。

任务不涉及照片、媒体库等内容时，遇到这些无关授权可以先选择“不允许”，让 Agent 说明访问的具体路径和原因。不要为定位一个命令而同意遍历整个用户目录。开发版可能沿用终端的系统授权，不能据此判断 Finder 启动的安装版已有相同权限。

目录权限由实际执行任务的 Host 所在系统控制；远程 Host 的文件访问不会因为本机 App 选择“完全权限”而自动获得授权。详见[配置与安全](configuration.md#权限与沙箱)和 [Apple 文件访问说明](https://support.apple.com/zh-cn/guide/security/secddd1d86a6/web)。

### 检查项目命令

macOS Desktop 新建本机 Host 前会恢复用户登录 Shell 的 PATH；会话命令、MCP 和项目终端继承该环境。它帮助定位已安装的工具，不会自动安装 pnpm、Python 等项目依赖。以 pnpm 为例，可以让 Agent 在项目目录执行：

```bash
command -v pnpm
pnpm --version
```

只检查当前任务需要的工具，不用先手动 `export PATH`。命令不存在时，先核对安装情况、`command -v` 和明确的安装位置，不要通过 `find /` 或遍历整个用户目录寻找工具。

如果工具在系统终端可用、App 内却找不到，先完全退出 Desktop 并停止同数据目录的旧独立 Host，再从 Finder 启动应用。连接已运行 Host 时不会改写它的环境，独立 Server 和远程 Host 也使用各自的启动环境。详细规则见[macOS Desktop 命令环境](configuration.md#macos-desktop-命令环境)。

仍无法安装或执行时，在 [GitHub Issues](https://github.com/xidongdong-153/Pi-meme/issues) 提供：应用版本、macOS 版本与芯片、下载附件名、SHA256 校验结果、失败步骤、完整提示，以及任务涉及的目录类型。路径中的个人信息可隐藏，不上传数据目录、`runtime/auth/`、令牌或模型凭据。

### 安装独立 Host

Linux x64 先完成[环境准备](#linux-与-wsl-环境)，再在下载目录执行：

```bash
sha256sum "pi-meme-host-<版本>-linux-x64.tar.gz"
```

与 `SHA256SUMS` 中对应值一致后：

```bash
tar -xzf "pi-meme-host-<版本>-linux-x64.tar.gz"
./pi-meme-host/bin/pi-meme-host
```

macOS arm64 需要 Git 和 bash，改用 macOS 包：

```bash
shasum -a 256 "pi-meme-host-<版本>-macos-arm64.tar.gz"
```

校验一致后：

```bash
tar -xzf "pi-meme-host-<版本>-macos-arm64.tar.gz"
./pi-meme-host/bin/pi-meme-host
```

若 macOS 阻止包内可执行文件，只在确认来源与校验值后，对这个解压目录执行 `xattr -dr com.apple.quarantine ./pi-meme-host`，不要扩大到其他目录。

浏览器打开 `http://127.0.0.1:3185`，本机自动登录。Ctrl+C 或 SIGTERM 停止 Host。默认只监听 loopback；远程部署见 [Remote](remote.md)。Linux 的 bubblewrap 必须通过实际探测，不能通过切换完全权限来代替安装或系统策略排查。外部 MCP、Python 等仍需要各自的运行依赖。Host 包内不附 npm、pnpm，也不自动注册系统服务。已有 SSH 可登录且可运行 Python 3 的远程机器可以从“设置 → 系统 → 远程”直接添加。应用优先连接使用 `~/.pi/meme` 且兼容的已有 Host，只有明确未发现时才自动安装并启动，无需先手工部署；探测范围与安装前提见 [SSH 自动连接](remote.md#通过-ssh-自动连接)。

### 本地 Docker 部署

在发布页选择 Docker Engine 的原生架构，Apple Silicon 和 ARM 服务器下载 `arm64`，Intel 或 AMD 服务器下载 `amd64`。下载 `pi-meme-host-<版本>-docker-linux-<架构>.tar.gz` 和同版本的 `SHA256SUMS`，核对镜像的 SHA256。在下载目录用 Bash 执行下列命令，将 `<版本>` 替换为实际版本号。

```bash
version='<版本>'
engine_arch=$(docker info --format '{{.Architecture}}')
case "$engine_arch" in
  aarch64|arm64) arch=arm64 ;;
  x86_64|amd64) arch=amd64 ;;
  *) echo "Docker Engine 架构不受支持：$engine_arch"; exit 1 ;;
esac
export PI_MEME_IMAGE="pi-meme-host:$version"
docker load -i "pi-meme-host-${version}-docker-linux-${arch}.tar.gz"
```

将同版本的 [Compose 配置和 seccomp 策略](../apps/server/docker)放在同一个部署目录。下面的命令将它们保存到当前目录。

```bash
config_url="https://raw.githubusercontent.com/xidongdong-153/Pi-meme/v${version}/apps/server/docker"
for file in compose.yaml pi-meme-seccomp.json LICENSE-moby.txt; do
  curl -fsSLo "$file" "$config_url/$file" || exit 1
done
```

首次启动前，用镜像内的 OpenSSL 生成本机 HTTPS 证书。证书和私钥保存在 `pi-meme-tls` 卷里，有效期 30 天。导出公钥证书，供本机核对或信任。

```bash
docker run --rm -v pi-meme-tls:/run/pi-meme/tls \
  --entrypoint openssl "$PI_MEME_IMAGE" req -x509 -newkey rsa:2048 -nodes -days 30 \
  -subj /CN=localhost -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1' \
  -addext 'basicConstraints=critical,CA:FALSE' -addext 'extendedKeyUsage=serverAuth' \
  -keyout /run/pi-meme/tls/host.key -out /run/pi-meme/tls/host.crt
docker run --rm -v pi-meme-tls:/run/pi-meme/tls:ro \
  --entrypoint /bin/cat "$PI_MEME_IMAGE" /run/pi-meme/tls/host.crt > pi-meme-local.crt
```

用密码管理器生成访问令牌，在提示时粘贴。Compose 将服务绑定到宿主机的回环地址，Host 身份、凭据和会话保存在 `pi-meme-data`，项目保存在 `pi-meme-projects`。

```bash
read -rsp 'Pi meme 访问令牌: ' PI_MEME_TOKEN
export PI_MEME_TOKEN
docker compose up -d
unset PI_MEME_TOKEN
curl --retry 5 --retry-all-errors --retry-delay 1 --cacert pi-meme-local.crt \
  https://localhost:13185/ -o /dev/null -w '%{http_code}\n'
```

收到 HTTP `200` 后，浏览器打开 `https://localhost:13185`，核对证书并输入令牌，项目目录选 `/workspace`。从 Desktop 登记 HTTPS 远程连接时，发起请求的本机 Node Host 也需信任这张证书。可在启动该 Host 前将 `NODE_EXTRA_CA_CERTS` 指向 `pi-meme-local.crt` 的绝对路径。

容器以 UID 1000 运行，根文件系统只读，所有外层 Linux capabilities 均已移除。Compose 针对该容器解除 Docker 的默认系统路径遮罩，让 bubblewrap 能挂载私有 `/proc`，同时以空只读挂载遮蔽 `/sys`。外层 seccomp 保留 Moby 默认策略并增加 bubblewrap 所需规则。Host 启动时探测实际沙箱能力，`review` 沙箱隔离与 `auto` 档位取决于该探测结果（沙箱不可用时 `review` 降级为逐条确认、`auto` 禁用或降级为 `review`）。见 [Linux 与 WSL 隔离](configuration.md#linux-与-wsl-隔离)。

### 升级

从 **0.1.9** 起，打开「设置 → 关于」即可检查最新稳定版，也可以点「检查更新」重新获取。发现新版时会显示中文更新说明、适配当前平台的下载链接、包大小和 SHA-256。0.1.8 及更早版本请先从 [GitHub Releases](https://github.com/xidongdong-153/Pi-meme/releases) 手动升级一次。

Desktop 自带的 Host 随桌面包升级。复用独立 Host 或连接远程 Host 时，分别查看本机 Desktop 和当前服务。Web 显示所连服务的信息。Docker 请选择对应架构的镜像归档，按[本地 Docker 部署](#本地-docker-部署)加载镜像、切换 `PI_MEME_IMAGE` 并重建容器。由 SSH 或系统服务管理的 Host 请在部署机器上完成升级。

**v3 是破坏性更新。** 先退出 Desktop 或停止管理旧 Host 的服务，离线备份整个旧目录，再替换应用或 Host 包。新版默认从新目录启动，不复制旧配置、凭据或会话，也不改动旧数据。不要改名旧目录冒充 v3；显式指向旧布局会被拒绝。请在新 Host 的设置页重新配置服务商和 MCP。

已有 v3 数据使用同一目录即可；Desktop 的“更改目录”只搬运当前 v3 数据，不是从旧版本导入。独立部署可用 `PI_MEME_HOME` 指定新的空目录或现有 v3 根。Docker 若使用旧数据卷，请保留它，另挂空卷再启动。详见[数据目录与存储](storage.md)和[共享 Host](#desktop-与-server-共享-host)。不要覆盖或上传备份中的凭据。

## 源码开发

以下源码命令在仓库根目录执行。Node.js 最低版本为 22.19.0，推荐使用 24.14.0；pnpm 固定为 10.29.1。版本和脚本见 [package.json](../package.json)。Pi SDK 与内置模块随应用构建，无需安装本机 Pi CLI。

```bash
node --version
pnpm --version
pnpm install --frozen-lockfile
```

Linux/WSL2 先完成下节环境准备，再按[本机 Web 开发](#本机-web-开发)启动；Desktop 的打包目标为 macOS arm64 和 Windows x64。

### Linux 与 WSL 环境

Linux/WSL2 运行 Host/Web，不运行 Electron。独立归档面向 Ubuntu 24.04 x64；不提供 Linux ARM64 独立归档、Alpine/musl 或 WSL1 包。Docker 镜像支持原生 AMD64 和 ARM64。Windows 原生桌面版见[安装 Windows Desktop](#安装-windows-desktop)。仓库、解压目录、数据和项目放在 Linux 文件系统，例如 `~/Code/pi-meme`；不复用 Windows/macOS 的 Node 或 `node_modules`。Windows 编辑器通过 WSL 连接编辑，参见[微软文件系统说明](https://learn.microsoft.com/en-us/windows/wsl/filesystems)。

Ubuntu 安装依赖：

```bash
sudo apt-get update
sudo apt-get install -y git bash bubblewrap
```

源码开发另需 Linux 的 Node.js 与 pnpm，版本见本节开头；独立下载包已包含 Node。安装依赖后重启 Host，使其重新探测沙箱。Ubuntu 的 AppArmor 或内核策略仍可能阻止 namespace，具体边界与排错见[Linux 与 WSL 隔离](configuration.md#linux-与-wsl-隔离)。

Windows 浏览器经 localhost 访问 WSL 的开发界面 `http://127.0.0.1:3181` 或正式 Host `http://127.0.0.1:3185`。平台差异仅影响 Host：模型、Git、MCP 与会话留在 Linux；字体列表不枚举 Windows 字体。连接失败见 [Remote 排错](remote.md#排错与验证)。

### macOS 与 Windows Desktop 开发

Windows 11 x64 源码开发还需要 Rust MSVC 工具链、Visual C++ Build Tools 和 Windows SDK。`pnpm start` 先编译 [Windows 原生程序](../packages/pi-runtime/native/Cargo.toml)，再启动 Desktop；下载版已包含该程序，不需要安装构建工具。原生构建失败会停止启动，不改用其他进程清理方式。

```bash
pnpm start
```

命令启动 Electron Forge、Vite 和 Desktop。浏览器可同时打开 [开发界面](http://127.0.0.1:3181)，与 Desktop 共用默认 `127.0.0.1:3180` 的 Host，不需要再执行 `pnpm start:web` 或 `pnpm start:server`。已有兼容 Host 时直接复用，没有才启动本机子进程；两端均通过本机同源检查自动登录。开发版默认数据目录是 `~/.pi/meme-dev`，Electron 缓存和单实例锁使用 `appData/pi-meme-dev`（macOS 为 `~/Library/Application Support/pi-meme-dev`）。构建 App 继续使用 `3185` 和 `~/.pi/meme`，两者可同时运行。开发版需单独配置模型，不自动复制正式数据。根入口 `pnpm start` 不再继承 `PI_MEME_PORT`、`PI_MEME_HOME` 和 `PI_MEME_HOST_URL`，避免从正式 App 的 Agent 终端启动时连接旧 Host；自定义开发环境请改用 `PI_MEME_DEV_PORT`、`PI_MEME_DEV_HOME` 和 `PI_MEME_DEV_HOST_URL`（后者仅用于 Web 代理，Desktop Renderer 跟随本机端口）。这些开发变量会映射为子进程的对应运行变量。不要将开发端口和目录设置成正式环境。启动接线见 [main.ts](../apps/desktop/src/main/main.ts)、[local-host.ts](../apps/desktop/src/main/local-host.ts) 与 [host-process.ts](../apps/desktop/src/main/host-process.ts)。

打开“设置 → Agent → 模型”，连接服务商并选择默认模型和思考强度，再新建项目或会话。未配置模型时仍可查看设置、资源和历史。应用不读取本机 Pi CLI 的模型凭据，配置位置见 [配置与安全](configuration.md)。

### 本机 Web 开发

Linux/WSL 在一个终端执行，无需额外设置环境变量：

```bash
pnpm start
```

根入口 [start.mts](../scripts/start.mts) 按系统分流：Linux/WSL 同时运行 Host 和 Web，macOS、Windows 使用上节的 Desktop 入口，同时提供 Host 和 Web。Ctrl+C 停止本次启动的进程；任一启动命令失败时停止其余进程。Server 复用已有 Host 后会成功退出，Web 继续运行；已有 Host 仍由原启动方管理。

需要分开启动，或在 macOS 只运行 Host + Web 时，在两个终端分别执行：

```bash
# 终端一
pnpm start:server
```

```bash
# 终端二
pnpm start:web
```

打开 [Web 开发界面](http://127.0.0.1:3181)。Vite 默认将 `/api` 的 HTTP 和 WebSocket 请求代理给 `127.0.0.1:3180`；Web 代码支持热更新，Host 源码修改后需重启 `pnpm start`，分开启动时只重启 `pnpm start:server`。3181 被占用时直接报错，不自动换端口。代理目标可用 `PI_MEME_HOST_URL` 修改，见 [Vite 配置](../apps/web/vite.config.ts)。

`pnpm start:server` 从 [dev.ts](../apps/server/src/dev.ts) 启动，默认监听 `127.0.0.1:3180`，数据目录为 `~/.pi/meme-dev`，与正式环境的 `3185` 和 `~/.pi/meme` 分开。该入口和 Vite 开发服务器都会使用 `NODE_ENV=development`，即使终端继承了 `NODE_ENV=production`。开发环境需单独配置模型凭据，不自动复制正式数据。

分开运行 `pnpm start:server`、`pnpm start:web` 时，仍支持显式设置 `PI_MEME_PORT`、`PI_MEME_HOME` 或 `PI_MEME_HOST_URL`；在 App 的 Agent 终端中分开启动前，应清除继承的正式环境变量。统一入口 `pnpm start` 则只接受上述 `PI_MEME_DEV_*` 开发覆盖变量，不再接受运行变量覆盖。不要把开发端口、目录或代理地址覆盖成正式环境。登录 Cookie 按 Host 身份区分，避免同一 `127.0.0.1` 下不同端口的登录互相覆盖。这里隔离的是应用数据和登录状态，不隔离项目源码或指向同一来源的技能；两套环境修改同一个文件时仍会相互影响。

需要查看构建后的页面时执行：

```bash
pnpm build:web
pnpm start:server
```

打开 [开发 Host](http://127.0.0.1:3180)，从 `apps/web/dist` 提供页面，本机来源自动登录。这里仍启动开发 Host；正式源码部署使用下文的[源码构建的 Server](#源码构建的-server)。

## Desktop 与 Server 共享 Host

Desktop 和 Server 使用相同端口、相同真实数据目录时，只创建一个 Host。创建方负责停机。Desktop 复用独立 Server 时，Server 继续管理本机任务，存储维护也由 Server 的管理方负责。Server 入口发现已有 Host 后打印复用结果并成功退出。

macOS 上用 **⌘Q** 或应用菜单的**退出**结束 Desktop。红色按钮和 **⌘W** 只关闭窗口。Windows 关闭最后一个窗口时也会退出。空闲时应用直接退出。如果有会话会被打断，弹窗会显示数量。选**取消**或按 **Esc** 可以继续聊天，选**停止并退出**会结束这些会话的本轮执行和子任务。已保存的聊天记录可在下次打开时查看。

Desktop 自定义目录保存在本机定位文件，Server 不读取它。先在 Desktop 查看数据目录，再以相同 `PI_MEME_HOME` 启动 Server。安装版 Desktop 的默认端口冲突时自动分配空闲端口；开发入口、Server 和显式指定端口的 Desktop 仍报告冲突。设置新的令牌、TLS 或 Web 根目录属于创建配置，不能应用到已运行的 Host。

`pnpm start:server` 默认与 Desktop 开发版共用 `3180` 和 `~/.pi/meme-dev`，独立 Web 的代理也默认连接 `3180`，无需额外设置。构建后的 `node apps/server/dist/main.js` 和 Host 独立包默认使用 `3185` 和 `~/.pi/meme`，与构建 App 一致。

运行另一套独立 Host，目录和端口都要区分：

```bash
PI_MEME_HOME=/absolute/path/pi-meme-other-data PI_MEME_PORT=31417 pnpm start:server
```

独立 Web 的 `PI_MEME_HOST_URL` 优先于 `PI_MEME_PORT`；未设置地址时使用本机端口。Forge Renderer 始终跟随 Desktop 的本机端口。已由 `pnpm start` 占用 3181 时，直接打开该页面，不再启动第二个 Vite。

管理方退出后其他客户端断线，不会自动创建替代 Host；可重新启动管理方或在 Desktop 显式重试。同一数据目录的 Host 已在其他端口运行时，需先退出原管理方再启动新入口；自动换端口不会绕过数据目录锁。数据锁、权限与路径规则见 [配置与安全](configuration.md)。

## 源码构建的 Server

```bash
pnpm build:web
pnpm build:server
node apps/server/dist/main.js
```

打开 [本机 Host](http://127.0.0.1:3185)。构建入口默认使用 `3185` 和 `~/.pi/meme`，不使用开发入口的默认值；显式设置 `PI_MEME_PORT` 或 `PI_MEME_HOME` 时仍以环境变量为准。

Server 构建包含 `main.js`、供 SSH 自动准备使用的 `ssh-bootstrap.js`、静态会话 Worker 和内置技能；仍依赖本机安装的 `node_modules`，不是独立单文件。构建定义见 [vite.config.mts](../apps/server/vite.config.mts)。它不同于 `pnpm package:host` 生成的独立目录包，打包与验收见[版本发布](releasing.md)。远程监听和 HTTPS 参数见 [Remote](remote.md)。

## 聊天操作

| 操作                               | 行为                                                                |
| ---------------------------------- | ------------------------------------------------------------------- |
| Enter / Shift+Enter                | 发送 / 换行；中文输入法组合期间不发送                               |
| 粘贴或拖入图片                     | 接受 PNG、JPEG、WebP、GIF；能否发给模型取决于模型能力               |
| 输入 `@`                           | 搜索项目文件或目录；方向键选择，Enter 插入，Tab 进入目录，Esc 关闭  |
| 输入 `$`                           | 显式选择技能；“用于当前聊天”只填入选择，不自动发送                  |
| 输入 `/plan`、`/计划`、`/计划模式` | 切换规划模式；纯命令不调用模型，带正文时发送计划任务                |
| 输入 `/swarm`                      | 填写目标后发送，打开当前会话的 Swarm 协作。手机可从输入框「＋」选择 |
| 右侧栏「＋」                       | 打开文件、终端、变更、Swarm、计划或插件面板                         |

输入与补全实现在 [composer](../packages/conversation/src/ui/chat/composer/)。插话、排队、Swarm 和计划的操作及限制见 [会话与协作](sessions.md)。技能修订与调用策略见 [技能与资源](skills-and-extensions.md)。
