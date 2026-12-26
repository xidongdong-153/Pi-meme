---
description: '项目文档总索引，按使用部署、开发验证和实现接口定位文档与源码'
status: implemented
paths: []
---

# 项目文档

pi-meme 的 Desktop 和 Web 共用 Node Host。应用入口在 `apps/`，基础包与内置能力在 `packages/`，独立分发的 App 插件源码在 `plugins/`。

下列主题说明当前实现与操作方式；源码核对、文档结构诊断和格式检查不代表功能、构建产物或发布已经验收。

| 分类       | 文档                                        | 内容范围                                            |
| ---------- | ------------------------------------------- | --------------------------------------------------- |
| 使用与部署 | [快速开始](getting-started.md)              | 下载、安装、升级、源码启动与各平台环境              |
| 使用与部署 | [配置与安全](configuration.md)              | 模型、MCP、外观、指令、凭据、快捷键与权限边界       |
| 使用与部署 | [文件工作台](files.md)                      | 多 Tab 编辑、代码高亮、安全预览、文件监听与划词引用 |
| 使用与部署 | [内置浏览器](browser.md)                    | 右侧网页标签、多配置、书签密码、批注与 Agent 操控   |
| 使用与部署 | [记忆](memory.md)                           | 启停、项目与通用条目、来源、自动学习与用量          |
| 使用与部署 | [定时任务](schedules.md)                    | 时间安排、执行位置、会话模式与运行记录              |
| 使用与部署 | [可视化](visualize.md)                      | 图表、交互讲解、模拟、UI 预览、状态与导出           |
| 使用与部署 | [会话上下文窗口](context-window.md)         | 实际请求、分类地图、正文、历史与归档                |
| 使用与部署 | [数据目录与存储](storage.md)                | v3 布局、旧目录边界、换根与缓存清理                 |
| 使用与部署 | [Remote](remote.md)                         | HTTPS 部署、SSH 连接、认证与断线排错                |
| 使用与部署 | [MCP App](../apps/mcp/README.md)            | 本机常驻 MCP、快速启动、客户端连接与工具权限        |
| 开发与发布 | [开发指南](development.md)                  | 修改位置、护栏与反证、UI 原语、资源与 Git 规范      |
| 开发与发布 | [产品真相 (PRODUCT.md)](../PRODUCT.md)      | Impeccable 产品定位、平台范围、约束、原则与证据边界 |
| 开发与发布 | [设计系统 (DESIGN.md)](../DESIGN.md)        | Impeccable 视觉 Token、色板、字阶、组件与 Do/Don't  |
| 开发与发布 | [UI 体验与动效](ui-experience.md)           | 切换、等待反馈、动效参数与接入规则                  |
| 开发与发布 | [移动端 Web](mobile-web.md)                 | 独立 Web 移动端触发边界、精简对话布局与维护约束     |
| 开发与发布 | [验证与测试基础设施](testing.md)            | 静态检查、真实路径、换手验收、历史测试入口与 CI     |
| 开发与发布 | [版本发布](releasing.md)                    | 平台包构建、产物校验与 GitHub 自动发布              |
| 实现与接口 | [架构](architecture.md)                     | 进程、Host 复用、组合根、内置模块与包边界           |
| 实现与接口 | [会话与协作](sessions.md)                   | Worker、消息、队列、Ultra、Swarm、Plan 与 Goal      |
| 实现与接口 | [Host 内置工具](host-system-tools.md)       | Agent 能力目录、读写权限、客户端路由与接入规范      |
| 实现与接口 | [Agent 读取覆盖](agent-read-coverage.md)    | 内置业务、设置入口、纯读取与验收边界                |
| 实现与接口 | [HostApi](host-api.md)                      | 稳定目标、幂等提交、回执、事件与 Node 客户端        |
| 实现与接口 | [App 插件开发](plugins.md)                  | `definePlugin`、原生 Pi Headless 扩展与声明式资源   |
| 实现与接口 | [技能与 App 资源](skills-and-extensions.md) | 技能来源、导入与替换、软链接、调用策略与快照        |

[护栏与反证](development.md#护栏与反证)列出规则、执行机制、命令和诊断。独立验收按需查阅[项目技能](../.agents/skills/pi-meme-real-paths/SKILL.md)，[从对话调用](testing.md#真实路径与验收结论)。

维护时优先更新所属主题，其他页面链接引用；安装步骤放在快速开始，检查规则放在验证与测试基础设施，分发流程放在版本发布，数据路径和维护放在存储。

文档中的源码链接相对于仓库，元数据 `paths` 用于按源码检索，目录范围使用尾斜杠或 `/**`。长期协作规则以 [AGENTS.md](../AGENTS.md) 为准。

个人笔记、Agent 接力日志、一次性迁移清单与验收流水不纳入项目文档；实际运行报告保存在 `out/tests/` 等任务产物目录，不提交。
