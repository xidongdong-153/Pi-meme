---
description: '平台包构建、Host 独立分发、产物验收和 GitHub 自动发布步骤'
status: implemented
paths:
  - '.github/workflows/release.yml'
  - 'pnpm-workspace.yaml'
  - 'pnpm-lock.yaml'
  - 'scripts/package-host.mts'
  - 'scripts/release.mts'
  - 'docs/release-notes.md'
  - 'scripts/release-licenses.mts'
  - 'scripts/release-workspace.mts'
  - 'apps/desktop/forge.config.ts'
  - 'apps/desktop/package.json'
  - 'apps/server/package.json'
  - 'apps/server/Dockerfile'
  - 'apps/server/docker/compose.yaml'
  - 'apps/server/docker/pi-meme-seccomp.json'
  - 'apps/server/README.md'
---

# 版本发布

本文说明当前发布配置与待执行的人工验收路径，不表示本轮已运行远程 workflow 或完成任何平台、发行包与首次打开验收。用户安装步骤见[快速开始](getting-started.md#下载使用)。

## 平台与附件

版本取 Desktop 与 Server 的 `package.json`，Tag 为 `v<版本>`。从 0.1.9 起，每次发布包含八个附件。带预发布后缀的版本在 GitHub 标记为 Pre-release，稳定更新入口继续指向正式版。

| 附件                                            | 用途与验收基线                               |
| ----------------------------------------------- | -------------------------------------------- |
| `pi-meme-desktop-<版本>-macos-arm64.zip`        | macOS 15 arm64 Desktop，包含本机 Host        |
| `pi-meme-desktop-<版本>-windows-x64.zip`        | Windows x64 Desktop，包含本机 Host           |
| `pi-meme-host-<版本>-macos-arm64.tar.gz`        | macOS 15 arm64 独立 Host 与 Web              |
| `pi-meme-host-<版本>-linux-x64.tar.gz`          | Ubuntu 24.04 x64 独立 Host 与 Web            |
| `pi-meme-host-<版本>-docker-linux-amd64.tar.gz` | Docker Engine 原生 AMD64                     |
| `pi-meme-host-<版本>-docker-linux-arm64.tar.gz` | Docker Engine 原生 ARM64，包括 Apple Silicon |
| `SHA256SUMS`                                    | 六个产品包与更新清单的 SHA-256               |
| `latest.json`                                   | 本版说明与六个产品包的下载信息               |

Web 随 Host 提供，不单独发布。当前不提供 Intel Mac、Linux ARM64 独立归档、Alpine/musl、Windows arm64、Windows 独立 Host、MSI/Setup、DMG、Homebrew 或 npm 分发，系统服务由用户配置。从 0.1.9 起，用户可在「设置 → 关于」检查稳定版，下载并校验安装包后按部署方式[手动升级](getting-started.md#升级)。其他 macOS 版本与 Linux 发行版未作为产物验收基线。Windows 发布构建使用 `windows-2025` runner；构建和文件校验通过不表示 Windows 桌面功能已完成人工验收。

macOS Desktop 默认使用 ad-hoc 签名，可通过 `PI_DESKTOP_SIGNING_IDENTITY` 指定证书，见 [Forge 配置](../apps/desktop/forge.config.ts)；当前未配置公证。`codesign --verify` 检查签名完整性，不代表 Gatekeeper 会接受网络下载的应用。不要把 `spctl` 拒绝未公证应用当作已实现公证，也不要让用户关闭系统 Gatekeeper。Windows 包未配置代码签名。

## 版本与产物来源

[Desktop package.json](../apps/desktop/package.json) 和 [Server package.json](../apps/server/package.json) 的 `version` 必须相同，Tag 必须为 `v<version>`。内部私有包不随应用统一改版。[本版亮点](release-notes.md) 的首行写 `# v<版本>`，空行后用中文纯文本写本版变化，段落间可空行。下次发版时替换整份内容，各版说明随 Git Tag 和 Release 保存。发布脚本会检查说明的版本与正文。版本检查入口：

```bash
node --import tsx scripts/release.mts check
```

[release.mts](../scripts/release.mts) 为产物记录版本、当前 Git commit、平台和架构。Host 另记录 Node 版本，Desktop 记录 Electron 版本。GitHub 构建始终 checkout 触发事件的 commit，汇总时逐个核对 archive 内的元数据，不只检查文件名。版本不一致、遗漏平台、额外文件或无效产物都会失败。

Node.js 固定 `24.14.0`，pnpm 固定 `10.29.1`。安装使用 `--frozen-lockfile`；构建不跨平台复用 `node_modules` 或原生构建结果。Desktop 与 macOS Host 使用独立 job，防止 Electron ABI 污染 Node 的 PTY。

## Host 独立包

在对应的 macOS ARM64、Linux x64 或 Linux ARM64 原生机器上，从仓库根目录执行打包命令。

```bash
pnpm install --frozen-lockfile --registry=https://registry.npmjs.org
pnpm package:host
```

脚本先在日常源码工作区构建 Web 和 Server，再复制到临时发布工作区；排除 `node_modules`、Electron 产物、缓存和环境文件，只在暂存配置启用 `injectWorkspacePackages`，不改包清单或锁文件。日常安装继续使用源码软链接，避免把 TS 源文件放入 `node_modules` 后破坏开发入口、Vite 配置和源码热更新。

脚本逐项比较暂存锁文件与源码锁文件的外部依赖版本、下载校验值与依赖图，任何变化都会中止。随后直接执行非 legacy 的 `pnpm deploy --prod --frozen-lockfile`。固定的 pnpm 10.29.1 会读取原锁文件，将工作区 `link:` 引用和各包的生产依赖转换为部署用的本地 `file:` 快照，再按生成的单项目锁文件冻结安装；外部依赖沿用原锁定记录，不经过 registry 版本或 peer 上下文重解析。暂存区不运行 `pnpm install --lockfile-only --no-frozen-lockfile`，避免重新选择已有版本或改变外部依赖图；不修改仓库的锁文件或 `node_modules`。实现见 [release-workspace.mts](../scripts/release-workspace.mts) 和 [package-host.mts](../scripts/package-host.mts)。

```mermaid
%%{init: {"theme": "dark"}}%%
flowchart LR
  Source["源码工作区与冻结锁文件"] --> Build["构建 Web 与 Server"]
  Build --> Stage["临时工作区保留原锁文件"]
  Stage --> Verify["核对外部版本、校验值与依赖图"]
  Verify --> Deploy["非 legacy 转换工作区引用并冻结部署"]
  Deploy --> Host["Host 独立包"]
```

部署沿用仓库既有的 hoisted 布局，以适配 SSR 外部导入和 Pi SDK 动态查找；发布安装与部署仅通过命令参数或 workflow 环境指定 `https://registry.npmjs.org`，不改全局 registry。不使用会重新解析依赖的 legacy 部署，也不直接复用为 Electron 定制的 `copy-pi-runtime.mjs`。

部署后复用 [prepare-node-pty.mjs](../scripts/prepare-node-pty.mjs)，为 macOS 的 PTY `spawn-helper` 恢复执行权限，再生成最终归档。

Node 运行时从 `https://nodejs.org/dist/v24.14.0/` 下载，按同一官方版本的 `SHASUMS256.txt` 核对后解压，只携带 `bin/node` 与官方 `LICENSE`。打包脚本拒绝非目标平台或错误 Node 版本，拒绝失效、绝对或越界软链接，不回退为让用户在线安装依赖。

```text
pi-meme-host/
├── bin/pi-meme-host
├── runtime/
│   ├── bin/node
│   └── LICENSE
├── apps/
│   ├── server/
│   │   ├── package.json
│   │   ├── dist/
│   │   └── node_modules/
│   └── web/dist/
├── release.json
├── README.md
├── LICENSE
├── THIRD_PARTY_NOTICES.md
└── THIRD_PARTY_LICENSES.txt
```

启动脚本按自身位置定位目录，不依赖调用者工作目录；将包内 Node 加入子进程 PATH，再用 `exec` 启动 Server，保留 SIGINT/SIGTERM。默认数据目录与安装目录分离。普通 Server 远程监听继续使用环境变量与 TLS；SSH 自动部署使用包内 `ssh-bootstrap.js`，固定数据根、随机 loopback 端口和令牌认证，不需要用户手工启动。打包脚本见 [package-host.mts](../scripts/package-host.mts)，包内使用说明见 [Host README](../apps/server/README.md)。

Linux x64 与 ARM64 job 分别在 `ubuntu-24.04` 和 `ubuntu-24.04-arm` 上运行 `pnpm package:host`，将同架构的归档放入 [Ubuntu 24.04 镜像](../apps/server/Dockerfile)。构建输入中的 Node 架构、版本和 commit 与镜像目标匹配后，工作流用 `docker image save` 和 gzip 导出各自的附件。Linux ARM64 Host 归档用于构建镜像。两种架构的镜像标签均为 `pi-meme-host:<版本>`，部署时选择 Docker Engine 的原生架构。启动时使用同版本仓库的 [Compose 配置](../apps/server/docker/compose.yaml)和 [seccomp 策略](../apps/server/docker/pi-meme-seccomp.json)。加载与启动命令见[本地 Docker 部署](getting-started.md#本地-docker-部署)。

## 本机产物验收

以下是发布构建与文件校验命令，不是普通代码任务的默认检查。保留的测试框架见[测试](testing.md)。功能流程需使用隔离的临时数据人工验收，不读取真实模型凭据或会话。

### Host

以 macOS 包为例，Linux 将文件名换为 `linux-x64`。从仓库根目录运行，解压位置必须在仓库外，示例还保留路径中的空格：

```bash
pnpm package:host
bundle_dir=$(mktemp -d "${TMPDIR:-/tmp}/pi-meme Host.XXXXXX")
release_version=$(node -p "require('./apps/server/package.json').version")
tar -xzf "out/release/pi-meme-host-${release_version}-macos-arm64.tar.gz" -C "$bundle_dir"
```

解压后人工核对版本、commit、平台、包内 Node、许可与软链接。运行时使用临时 HOME，PATH 不带开发环境的 Node，不传 NODE_PATH/NODE_OPTIONS。

人工验收检查静态页面与脚本、未认证请求拒绝、原生 PTY、Worker、JSONL、插件、MCP、codemode、Swarm、计划、默认 `review`（请求审查）与 `auto`/`turbo` 权限及重启恢复，以及 SIGTERM 正常退出。Linux 必须真实通过 bubblewrap 探测，不能以跳过或完全权限绕过。

### Desktop

在 macOS arm64、Node.js 24.14.0 下验收：

```bash
pnpm package --arch arm64
pnpm make --skip-package --arch arm64
node --import tsx scripts/release.mts desktop
```

打包后 Make 使用 `--skip-package`，把已有应用压缩成 ZIP。[release.mts](../scripts/release.mts) 将 ZIP 复制到 `out/release/` 后解压到临时目录，再检查 commit、版本、固定 bundle ID、许可文件与完整签名。

Forge 在 `packageAfterExtract` 从本次解压的 Electron 发行包取原始 `LICENSE`，另存为 `Contents/Resources/ELECTRON_LICENSE`，并携带完整的 `LICENSES.chromium.html`，不依赖本机已经存在 `node_modules/electron/dist`。这样只压缩 `.app` 时也不会遗漏发行根目录中的许可。

构建成功仍需检查真实 `.app` 和 ZIP，不能只看 Forge 退出码。正式应用关闭 RunAsNode 和 Node 调试 Fuse，运行时人工验收需直接启动应用可执行文件。不要通过重新打包、重签名或修改 Fuse 来修补待上传的已验收应用。应用 bundle ID 固定为 `io.github.xidongdong153.pi-meme`。

Windows x64 在原生 Windows、Node.js 24.14.0 下构建，还需要 Rust MSVC、Visual C++ Build Tools 和 Windows SDK，不能复用 macOS/Linux 的依赖或跨平台打包：

```powershell
pnpm package --arch x64
pnpm make --skip-package --arch x64
node --import tsx scripts/release.mts desktop
```

应用位于 `apps/desktop/out/Pi meme-win32-x64/`，最终 ZIP 位于 `out/release/pi-meme-desktop-<版本>-windows-x64.zip`，使用现有 [Forge ZIP maker](https://www.electronforge.io/config/makers/zip)。Forge 从本次 Electron 发行包复制许可到 `resources/`；发布脚本解压最终 ZIP，检查版本、commit、平台、架构、许可、`app.asar`、[x64 PE 可执行文件](https://learn.microsoft.com/en-us/windows/win32/debug/pe-format)及固定 Node 运行时。Windows 运行时使用[官方归档](https://nodejs.org/dist/v24.14.0/) `node-v24.14.0-win-x64.zip`，按官方 SHASUMS256 清单校验后复制 `node.exe`，不以 Electron RunAsNode 代替。

Forge 在 Windows 构建前编译 `packages/pi-runtime/native`，复制原生程序到 `resources/runtime/bin/pi-meme-windows.exe`，依赖许可写入 `resources/runtime/WINDOWS_NATIVE_LICENSES.txt`；发布校验同时检查原生程序的 x64 PE 头。

Windows x64 已接入本机受限权限、受限插件和 Agent 受管服务。受限执行依赖已更新的 Windows 11 原生 PSEC 能力，具体系统要求见[Windows 安装说明](getting-started.md#安装-windows-desktop)，权限与路径边界以[Windows 隔离](configuration.md#windows-隔离)为准；原生程序存在或构建成功不能代替能力探测与运行验收。

发布前需在真实 Windows 机器、隔离数据目录和临时项目中人工检查：

- 完成首次打开、文件选择、Git、PowerShell、终端、编辑器打开、系统字体与 SSH 连接；核对完全权限会话的基本操作。
- 分别运行 `review`（请求审查）与 `auto`（自动）会话，检查允许的读写、项目外写入控制、共享硬链接及应用数据目录保护；在不具备所需 PSEC 能力的系统上核对 `review` 降级逐条确认、`auto` 禁用或降级为 `review`（`downgradedFrom: 'auto'`），且不自动放宽为 `turbo`（完全权限）。
- 以明确授权的受限插件检查工作区读写、原始网络与派生进程拒绝，以及取消、关闭和撤权后的进程清理。`review`/`auto` 会话不加载外部 JS/TS 代码插件，使用 `turbo`（完全权限）会话检查插件时，仍需核对其自身边界。
- 通过 Agent 启动 PowerShell 项目服务，查看日志并停止；检查取消和超时后的进程树清理。需要本机监听端口的开发服务使用完全权限，受限模式按上述 Windows 网络边界拒绝入站和本机服务访问。

### 汇总

准备好同一 commit 的四个平台包和两个 Docker 镜像包后，执行汇总命令。

```bash
node --import tsx scripts/release.mts checksums
```

脚本检查 `out/release/` 的六个产物，核对平台包元数据及 Docker 归档中的标签、系统、架构、版本和 commit。校验通过后，每个产物的字节数和 SHA-256 写入 `latest.json`。`SHA256SUMS` 复用这六个哈希，并记录 `latest.json` 的哈希，供发布 job 在上传前校验。重跑汇总命令会重新生成两个清单。`out/release-notes.md` 和清单中的 `notes` 共用[本版亮点](release-notes.md)正文。Release 正文还包含安装、校验和升级说明。

`latest.json` 顶层包含 `version`、`tag`、`channel`、`notes` 和 `assets`。正式版 `channel` 为 `stable`，预发布为 `preview`。每个资产记录 `kind`（`desktop`、`host`、`docker`）、`platform`（`darwin`、`win32`、`linux`）、`arch`（`x64`、`arm64`）、`name`、`url`、`size`（字节）与 `sha256`。Docker AMD64 的归档名沿用 `amd64`，清单中的 `arch` 使用 `x64`。所有资产 URL 均指向官方仓库的具体 Tag。打开关于页时使用一小时内的成功检查结果，「检查更新」可立即刷新。开发构建默认关闭联网检查，联调时可给开发 Host 或 Desktop 设置 `PI_MEME_UPDATE_FEED`，指向返回同一清单格式的 HTTP(S) 地址。发行包始终使用官方稳定更新源。

## GitHub workflow

[release.yml](../.github/workflows/release.yml) 有两个入口。`main` 分支推送不自动运行 Actions，发布由版本 Tag 单独触发。

- `workflow_dispatch`：执行静态检查、构建与最终包校验，仅上传 Actions artifacts，不创建 Release。
- 推送 `v*` Tag：执行同样的检查，先创建或更新同一 Tag、同一 commit 的草稿，附件上传并核对完整后自动公开。带 `beta` 等预发布后缀的版本保留 Pre-release 标记，无后缀版本发布为正式版。

```mermaid
%%{init: {"theme": "dark"}}%%
flowchart TD
  Trigger["手动触发或版本 Tag"] --> Check["版本与静态检查"]
  Check --> Desktop["macOS 15 arm64 Desktop"]
  Check --> MacHost["macOS 15 arm64 Host"]
  Check --> LinuxHost["Ubuntu 24.04 x64 Host"]
  Check --> Windows["Windows x64 Desktop"]
  Desktop --> Assemble["核对发布产物与 SHA256"]
  MacHost --> Assemble
  LinuxHost --> Assemble
  LinuxHost --> DockerX64["Linux AMD64 Docker 镜像"]
  Check --> LinuxArm["Ubuntu 24.04 ARM64 Host"]
  LinuxArm --> DockerArm["Linux ARM64 Docker 镜像"]
  DockerX64 --> Assemble
  DockerArm --> Assemble
  Windows --> Assemble
  Assemble --> Artifacts["Actions 完整附件"]
  Artifacts -->|"仅版本 Tag"| Draft["GitHub Draft Release"]
  Draft --> Public["附件核对通过后自动公开，保留预发布标记"]
```

发布 workflow 不运行源码测试、Web E2E 或产物运行测试，不安装 Chromium，也不准备测试沙箱。[Linux 检查](../.github/workflows/linux.yml)与[手动完整测试](../.github/workflows/full-tests.yml)保留测试入口，当前没有可执行用例；功能验收需另行人工执行。

只有发布 job 有 `contents: write`，使用 GitHub 自带 `GITHUB_TOKEN`，不需要个人 PAT 或 Apple 凭据。其他 job 只读；发布 job 不执行依赖安装或构建脚本。平台 job 缓存 pnpm 下载存储，不缓存原生构建结果。Linux 的版本检查 job 执行 `pnpm check`，复用类型检查增量缓存。Host 直接运行 `pnpm package:host`；Desktop 先运行 `pnpm package --arch <目标架构>`，再用 `pnpm make --skip-package --arch <目标架构>` 生成 ZIP，macOS 为 `arm64`，Windows 为 `x64`，随后复核对应平台的最终包。所有检查仍基于本次 checkout；发布构建成功不表示功能测试通过。

汇总的 `release-complete` artifact 包含八个附件和 Release Notes，保留七天。只有所有平台成功才会进入汇总与发布。并发按 ref 排队；重跑可覆盖 Actions artifacts，但公开 Release 附件不可覆盖。

草稿正文中的 `pi-meme-release-commit` 标记绑定本次 commit。重跑若发现草稿没有匹配标记、Release 已公开、Tag 被移动或附件列表异常，流程失败，不删除或覆盖已公开内容。上传中断可能留下不完整草稿，不能手动公开它；先排除失败原因并重新运行。已有草稿多出的附件需要维护者核对后手动处理。八个附件名称核对通过后，流程公开草稿。正式版设为 GitHub Latest，预发布显式设置 `--latest=false`。成功公开的版本不需要重新运行 workflow。

## 发布步骤

1. 将 `apps/desktop/package.json` 与 `apps/server/package.json` 的 `version` 改为相同的新版本，在[本版亮点](release-notes.md)更新版本标题和正文。
2. 按[Git 提交规范](development.md#git-提交规范)提交本次代码与版本号，确保工作区干净。单独的版本号提交使用 `chore(release): 发布 <版本>`；包含功能或修复的提交按实际改动选择类型。Agent 执行提交与推送前仍需展示改动并获得明确确认，提交确认同时展示拟用提交信息。
3. 在仓库根目录执行：

   ```bash
   pnpm release
   ```

   脚本读取已提交的版本，校验工作区、当前分支和 Tag；创建指向 HEAD 的 `v<版本>` Tag，并用 `git push --atomic` 一起推送当前分支与该 Tag 到 `origin`。不会自动改版、提交、强推或推送其他 Tag，也不在本机构建或跑测试。

4. 等待 GitHub Actions 的“构建发布包”完成。平台包和镜像构建、汇总及附件核对成功后，版本自动公开到 Releases，无需再点击 Publish release。`beta` 等预发布版本保留 Pre-release 标记。

工作区存在未提交或未跟踪文件、两个版本不一致、处于 detached HEAD、远端 Tag 已存在，或本地同名 Tag 指向其他 commit 时，脚本中止。远端分支拒绝快进或不支持原子推送时，分支和 Tag 都不会更新；排除原因后可在同一 HEAD 重试，脚本会复用指向该 HEAD 的本地 Tag。远端 Tag 已存在时需查看对应 Actions，不能靠再次推送触发构建。构建失败后若需修改代码，使用新版本和新 Tag，不移动已公开 Tag。

应用内检查使用[稳定版更新清单](https://github.com/xidongdong-153/Pi-meme/releases/latest/download/latest.json)。用户也可以从 [Releases 页面](https://github.com/xidongdong-153/Pi-meme/releases)选择具体版本，下载地址固定到 `/releases/download/v<版本>/<附件名>`。

## 许可与升级

自有代码见根 [LICENSE](../LICENSE)，第三方约束见 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。发布时从实际安装目录收集第三方声明与许可文件，生成 `THIRD_PARTY_LICENSES.txt`；Electron、Node 及依赖包的原有许可仍随运行时保留。React Bits 衍生组件和 GSAP 不应被误标为应用的 MIT 许可。

Host 与 Desktop 手动升级；v3 默认使用 `~/.pi/meme`，不导入或清除旧数据目录。备份可能包含访问令牌和模型凭据，不上传为附件、测试报告或 Issue。数据格式变化后的降级不作保证，详见[升级](getting-started.md#升级)。
