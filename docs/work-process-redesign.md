---
description: '工作过程与工具调用记录的 Schema 扩展及前端展示改造设计（草案）'
status: draft
paths:
  - packages/pi-runtime/src/extensions/permission-guard.ts
  - packages/pi-runtime/src/extensions/tool-output.ts
  - packages/pi-runtime/src/extensions/skill-usage.ts
  - packages/pi-runtime/src/permissions/execution-grant.ts
  - packages/pi-runtime/src/sdk/agent-guidance.ts
  - packages/conversation/src/agent/interaction/entry.ts
  - packages/conversation/src/agent/interaction/task-progress.ts
  - packages/contracts/src/permissions.ts
  - packages/conversation/src/ui/chat/model/tool-details.ts
  - packages/conversation/src/ui/chat/model/activity-summary.ts
  - packages/conversation/src/ui/chat/model/thinking-labels.ts
  - packages/conversation/src/ui/chat/conversation/activity-group.tsx
  - packages/conversation/src/ui/chat/conversation/activity-duration.tsx
  - packages/conversation/src/ui/chat/conversation/tool-activity-row.tsx
  - packages/conversation/src/ui/chat/conversation/tool-execution-details.tsx
  - packages/conversation/src/ui/chat/conversation/thinking-activity-row.tsx
  - packages/conversation/src/ui/chat/conversation/task-progress-card.tsx
  - packages/conversation/src/ui/chat/conversation/assistant-turn.tsx
---

# 工作过程与工具调用记录改造设计（草案）

> [!NOTE]
> 本文为只读排查后的设计草案，尚未修改任何业务代码或工具定义。文中将**已知事实**（来自当前源码）、**拟议方案**与**待确认决策项**分开记录。

## 1. 背景与问题概述

在长工具流场景下，当前「工作过程」展开态存在较明显的视觉负担与信息割裂，具体表现为 5 类现象：

1. **原始 Shell 命令直接铺满标题行**：大量条目以 `已运行 cd /Users/... && ...` 开头，核心意图被冗长的目录切换和管道语法淹没。
2. **多条重复且不可展开的裸「已读取文件」**：连续出现多条完全相同的「已读取文件」行，既无法区分目标对象，又没有展开箭头 `>`。
3. **已完成态仍穿插随机趣味思考文案**：历史列表中高频出现「正在向宇宙借点灵感...」「正在酝酿一个大胆的想法...」等文案，甚至连续重复，打断扫读。
4. **行内元信息参差不齐且 `0.0s` 噪点过多**：耗时与展开箭头 `>` 紧跟在变长文案末尾，右侧形成锯齿；大量瞬时命令显示 `0.0s`，增加无信息量的字符干扰。
5. **长工具流缺乏分层与聚合**：单轮 15–30 条调用按时间平铺，缺少高层阶段提示或体量汇总，难以快速把握整体进度。

## 2. 现状与根因排查（基于源码的已知事实）

逐项对照仓库源码，定位到以下 5 处直接根因：

### 2.1 命令工具缺少摘要字段，标题行直接截取命令首行

- **工具层**：[permission-guard.ts](../packages/pi-runtime/src/extensions/permission-guard.ts) 在覆写 `bash` / `powershell` 工具时，直接复用 Pi SDK 默认的 `createBashToolDefinition` / `createPowerShellToolDefinition` 定义，参数 schema 仅包含 `{ command, timeout }`，没有摘要字段。
- **渲染层**：[tool-details.ts](../packages/conversation/src/ui/chat/model/tool-details.ts) 的 `describeTool` 直接取 `rawCmd` 第一行（`rawCmd.split('\n', 1)[0]?.trim()`）拼接为 `已运行 ${firstLine}`，未剥离前导 `cd <path> &&` 等冗余前缀。

### 2.2 裸「已读取文件」且无展开箭头，由两个根因叠加导致

- **根因 A（宽泛兜底误归类）**：[tool-details.ts](../packages/conversation/src/ui/chat/model/tool-details.ts) 使用 `name.includes('read')` 作为文件读取兜底分支，但未单独识别项目内置的 `read_tool_output`（定义于 [tool-output.ts](../packages/pi-runtime/src/extensions/tool-output.ts)，参数为 `ref` / `offset` / `limit`）、`read_skill`（定义于 [skill-usage.ts](../packages/pi-runtime/src/extensions/skill-usage.ts)，参数为 `name`）和 `read_visualization`。这些工具不带 `path` 参数，`readPathVal` 为空，因而全部退化为「已读取文件」。
- **根因 B（读取类屏蔽了详情区）**：[tool-activity-row.tsx](../packages/conversation/src/ui/chat/conversation/tool-activity-row.tsx) 的 `describeToolDetails` 对 `meta.kind === 'read'` 显式屏蔽了 `hasToolDetails`（仅在 `!isError` 且非 `filePatch` 时依赖 `showFullPath`，而 `showFullPath` 要求 `meta.fullPath` 非空）。一旦 `fullPath` 为空，不仅看不到参数或输出，连展开箭头 `>` 都会消失；即便是真正的 `read` 工具，展开后也仅显示路径，缺少读取范围（`offset` / `limit`）或摘要。

### 2.3 已完成态的思考行继续使用随机趣味文案

- [thinking-activity-row.tsx](../packages/conversation/src/ui/chat/conversation/thinking-activity-row.tsx) 无论 `isRunning` 为真或假，都无条件调用 `getThinkingLabel(labelKey)`。
- [thinking-labels.ts](../packages/conversation/src/ui/chat/model/thinking-labels.ts) 通过 `Math.random()` 从 `PLAYFUL_THINKING_LABELS` 中抽取文案，并仅按 `seedKey`（`item.id`）缓存在内存 `Map` 中，因此不同思考块可能抽到重复文案，历史回看时仍会穿插大量趣味文案。

### 2.4 行内对齐锯齿与 `0.0s` 噪点

- [tool-activity-row.tsx](../packages/conversation/src/ui/chat/conversation/tool-activity-row.tsx) 与 [thinking-activity-row.tsx](../packages/conversation/src/ui/chat/conversation/thinking-activity-row.tsx) 的触发容器都使用了 `w-fit max-w-full`，导致耗时与展开箭头 `>` 随主文案长度左右跳动。
- [activity-duration.tsx](../packages/conversation/src/ui/chat/conversation/activity-duration.tsx) 的 `formatActivityDuration` 对所有非负 `durationMs` 一律渲染，`< 50ms` 四舍五入后显示为 `0.0s`，没有最小显示阈值。

### 2.5 长工具流缺少分层与聚合

- 项目已内置 `update_plan` 工具（[task-progress.ts](../packages/conversation/src/agent/interaction/task-progress.ts)）和 `TaskProgressCard`（[task-progress-card.tsx](../packages/conversation/src/ui/chat/conversation/task-progress-card.tsx)），在 [assistant-turn.tsx](../packages/conversation/src/ui/chat/conversation/assistant-turn.tsx) 中过滤掉成功的 `update_plan` 调用行并单独渲染进度卡片；但在未启用任务进度或普通探索/查询轮次中不会出现。
- [activity-group.tsx](../packages/conversation/src/ui/chat/conversation/activity-group.tsx) 在活动组展开后按时序扁平渲染所有 `thinking` 与 `tool` 条目；[activity-summary.ts](../packages/conversation/src/ui/chat/model/activity-summary.ts) 的已完成组摘要仅列出动作种类（如「已运行命令并读取文件」），不反映调用体量。

## 3. 设计原则（对照 Antigravity 与项目约束）

1. **命令摘要与原始命令分离**：收起态只展示「状态前缀 + 简短摘要」，完整 Shell 命令与输出保留在展开态。
2. **文件操作与特殊读取语义清晰**：收起态直接表达动作与对象（如文件名、技能名、工具输出引用），不笼统显示「已读取文件」。
3. **运行态与完成态分层**：运行中可保留 Pi meme 的趣味思考文案与扫光反馈；已完成的历史步骤列表收敛为克制、可快速扫读的表达。
4. **元信息紧跟内容且低噪化**：按 Antigravity 风格，文件增删行数（常显低饱和绿/红，悬停提亮）、权限盾牌、耗时与展开箭头 `>` 紧跟主文案末尾，保持紧凑阅读动线；耗时与箭头弱化颜色，并过滤无信息量的 `0.0s`。
5. **向后兼容与零破坏**：所有改进同时兼容旧 JSONL 会话记录（无 `toolSummary` 字段、无数据迁移），不削弱权限审批 digest 校验与沙箱隔离。

## 4. 详细改造方案

方案按影响面拆分为 **A. 工具 Schema / Prompt 改动（影响新产生的会话记录）** 与 **B. 纯前端渲染调整（同时改善历史会话与新会话）**。

### A. 工具 Schema / Prompt 改动

#### A1. 命令类工具增加可选参数 `toolSummary`

- **涉及文件**：[permission-guard.ts](../packages/pi-runtime/src/extensions/permission-guard.ts)
- **拟议改动**：
  - 在覆写 `bash` / `powershell` 注册时，扩展 `parameters` schema，新增可选字段 `toolSummary`：
    - 类型：`Type.Optional(Type.String({ ... }))`
    - 参数说明要求：简短的动宾或名词短语概括命令目的（如「检查 Git 状态」「查看临时目录」「查询会话日志」），不加末尾句号，不重复「运行/执行」前缀。
  - 保持 `toolSummary` 为**可选**，确保不支持或漏填的模型调用仍可正常执行。
  - **执行与权限校验边界**：`execute` 入口先使用原始 `params`（含 `toolSummary`，若模型传入）调用 `grants.consume(id, params)`，保证与 `tool_call` 阶段计算的 `computeInputDigest` 完全一致（见 [execution-grant.ts](../packages/pi-runtime/src/permissions/execution-grant.ts)）；通过校验后再提取 `{ command, timeout }` 传给底层 SDK 工具执行，避免把 UI 摘要字段泄漏给底层执行参数。

#### A2. 新增轻量阶段工具 `update_focus`

- **注册位置**：
  - 在 `packages/conversation/src/agent/interaction/` 下新增扩展（拟命名为 `work-focus.ts`），并在 [entry.ts](../packages/conversation/src/agent/interaction/entry.ts) 中与 `taskProgressExtension` 并列挂载。
  - 在 [permissions.ts](../packages/contracts/src/permissions.ts) 的 `builtinAgentToolRequirements` 中登记 `update_focus: 'review'`。
- **工具契约**：
  - 名称：`update_focus`
  - 注解：`annotations: { readOnlyHint: true, openWorldHint: false }`（纯展示元信息、无外部副作用，所有权限预设下自动放行，不触发审批弹窗）。
  - 参数：`{ focus: Type.String({ minLength: 1, maxLength: 80 }) }`，说明要求简短的动宾或进行时短语概括当前高层阶段目标（如「排查工具渲染链路」「验证权限签名校验」），不带末尾句号。
  - 使用约束：仅在 3+ 次工具调用的多步任务或明显阶段切换时使用，与该阶段首个工具**并行调用**以避免额外轮次延迟；简单 1–2 次查询不调用。
  - 回执：返回极简确认（如 `OK`）并在 `details` 中记录规范化后的 `{ focus }`，控制上下文 token 开销。
- **与 `update_plan` 的职责分工**：`update_plan` 负责跨步骤的进度清单卡片（`TaskProgressCard`），`update_focus` 负责单轮工具流的高层状态标题与展开态阶段分组锚点，二者互补不冲突。

#### A3.（可选）在系统引导中补充 `toolSummary` 与 `update_focus` 规范提示

- **涉及文件**：[agent-guidance.ts](../packages/pi-runtime/src/sdk/agent-guidance.ts)
- **拟议改动**：若仅靠工具参数 description 即可获得稳定摘要与阶段切换质量，可不额外增加系统提示词长度；若后续观察到模型频繁漏填、填写过长或过度调用 `update_focus`，再于 `sections.app_runtime` 中补充一句简短引导。

### B. 纯前端渲染调整

#### B1. 命令摘要优先展示 + 旧命令清洗兜底

- **涉及文件**：
  - [tool-details.ts](../packages/conversation/src/ui/chat/model/tool-details.ts)
  - [activity-summary.ts](../packages/conversation/src/ui/chat/model/activity-summary.ts)
  - [tool-execution-details.tsx](../packages/conversation/src/ui/chat/conversation/tool-execution-details.tsx)（保持展示原始命令与输出，按需确认无需结构变更）
- **拟议改动**：
  - **命令与脚本 `toolSummary` 直出（去双动词）**：`bash` / `powershell` / `codemode` / `browser_run` 优先读取 `args?.toolSummary`；参数 schema 中 `toolSummary` 置于 `command` / `code` 之前，便于保留属性顺序的模型先吐出短摘要（`codemode` 同时移除会与 JSON schema 冲突的 `constrainedSampling`）。
  - 对 `toolSummary` 做规范化清洗：去除首尾空白、折叠多余换行/空格、去掉末尾中英文句号（含全角 `．`），仅剥离冗余 `正在`/`已` 前缀（不再剥离 `运行`/`执行`，避免把「运行测试」「执行迁移」削词）。有有效 `toolSummary` 时直接展示该短语（不再叠加 `运行 `）；无 `toolSummary` 时保留 `运行 <cleaned>` / `运行命令` 兜底。
  - 行内采用简洁稳态动作表达，去掉冗余「已」「了」前缀且不切换「正在 xxx…」进行时文案（如 `检查 Git 状态`、`读取 permission-guard.ts #L1–80`、`编辑 foo.ts`、`创建 bar.ts`）；外层收起态仅在无 `focus` 时使用 `runningActivityLabel`（带 `toolSummary` 时直接拼接 `正在${summary}…`）。
  - **参数流延迟显示**：参数仍在流式生成（`argsStreaming: true`）且未进入执行时，隐藏 `update_focus` 切换；命令类仅在 `toolSummary` 清洗非空且 `command` 已开始出现时提前显示，`codemode` / `browser_run` 仅在 `toolSummary` 清洗非空且 `code` 已开始出现时提前显示，否则等待参数流结束或进入执行后再呈现（避免先闪长命令/默认占位再抖动）。
  - **历史记录 / 漏填兜底**：当不存在有效 `toolSummary` 时，对原始命令首行执行轻量清洗：
    - 反复剥离前导 `cd <path> &&` 或 `cd <path>;`（保留后续真实命令）；
    - 折叠连续空白；
    - 合理截断，优先保留核心命令名与关键参数，同时把完整原始命令留给展开态的 `ToolExecutionDetails`。

#### B2. 补齐文件类与特殊 `read_*` 工具的对象信息及展开能力

- **涉及文件**：
  - [tool-details.ts](../packages/conversation/src/ui/chat/model/tool-details.ts)
  - [tool-activity-row.tsx](../packages/conversation/src/ui/chat/conversation/tool-activity-row.tsx)
- **拟议改动**：
  - 在 `name.includes('read')` 兜底分支之前，显式识别内置特殊读取工具：
    - `read_skill`：`读取技能 ${args.name}`（无 `name` 时回退为 `读取技能`）；
    - `read_tool_output`：`续读工具结果`（若存在 `offset` / `limit` 或短 `ref` 可作为轻量辅助信息展示）；
    - `read_visualization`：`读取可视化`（若参数含标识信息可附带简短对象名）。
  - **全量内置工具映射与术语统一**：在模糊匹配（`search`/`read`/`write`/`edit`）之前显式覆盖 32 个内置工具（含 `tool_search`、`find`、`ls`、`codemode`、`browser_run`、`enable_browser`、`manage_service`、`save_visualization`、`save_plan`、`update_plan`、`get_goal`、`update_goal` 与完整 `browser.*`/系统操作标签），协作工具（`spawn_agent`、`send_message`、`followup_task`、`interrupt_agent`、`enable_swarm`、`swarm`、`post_message`、`read_board`、`swarm_wait`）同样收敛为稳态标签并使用 ` · 失败` / ` · 已暂停` / ` · 已中断` 后缀；全仓文案统一术语为「图片」「续读工具结果」「Swarm」。
  - 对 `read` / `edit` / `write` 文件类工具，标题继续展示文件名（或当存在歧义/短路径更清晰时展示短相对路径），如 `读取 router.go`；若 `read` 带有 `offset` / `limit`，标题附带 `#L1–80` 形式的行范围。
  - 调整 `tool-activity-row.tsx` 中 `describeToolDetails` 对 `meta.kind === 'read'` 的一刀切屏蔽：
    - 对 `read_tool_output`、`read_skill`、`read_visualization` 等非纯路径读取工具允许展开查看参数/回执详情；
    - 对标准 `read` 工具，在展开态保留完整路径显示，并视实际需要提供参数范围或内容摘要，避免空 `fullPath` 时出现无箭头的「死行」。

#### B3. 收敛已完成态的思考文案

- **涉及文件**：[thinking-activity-row.tsx](../packages/conversation/src/ui/chat/conversation/thinking-activity-row.tsx)
- **拟议改动**：
  - 运行态（`isRunning` 为真，或流式生成中）继续调用 `getThinkingLabel(labelKey)`，保留 Pi meme 趣味文案与脉冲/扫光视觉反馈。
  - 已完成态（`!isRunning`）统一收敛为克制的 **「思考过程」**，不再随机抽签；点击仍可展开完整思考过程，无障碍标签保持「思考过程」。
  - 若 `item.durationMs` 有效且达到展示阈值，可在右侧弱化显示耗时（复用 `ActivityDuration` 阈值规则）。

#### B4. 紧跟内容末尾的元信息、常显改动 `+/-`、弱化与隐藏 `0.0s`

- **涉及文件**：
  - [tool-activity-row.tsx](../packages/conversation/src/ui/chat/conversation/tool-activity-row.tsx)
  - [thinking-activity-row.tsx](../packages/conversation/src/ui/chat/conversation/thinking-activity-row.tsx)
  - [activity-duration.tsx](../packages/conversation/src/ui/chat/conversation/activity-duration.tsx)
  - [activity-group.tsx](../packages/conversation/src/ui/chat/conversation/activity-group.tsx)
- **拟议改动**：
  - 按 Antigravity 参考截图：工具行、思考行与活动组外层触发器保持 `w-fit max-w-full min-w-0 items-center gap-2`（保留 `actions` 插槽），移除 `ml-auto` 右侧推齐分组，让改动 `+/-`、可选「新建」、权限盾牌、耗时与展开箭头 `>` 紧跟主文案末尾，保持紧凑。
  - 文件增删行数（`+N −M`）改为常显低饱和绿/红（`text-[var(--color-success)]/85` 与 `text-destructive/85`），悬停/聚焦提亮至满色。
  - 耗时与展开箭头使用更克制的层级（如 `text-xs text-muted-foreground/60`），悬停/聚焦时展开箭头提亮至前景色，避免抢占主文案视线。
  - `ActivityDuration` 在非运行态（`!isRunning`）下，当 `elapsedMs < 100`（会四舍五入为 `0.0s` 或处于 `0.0s`–`0.1s` 边缘的极短瞬时操作；默认建议阈值 `< 100ms`，或更严格地对显示结果为 `0.0s` 的情况直接返回 `null`）时隐藏；运行中仍正常实时计时。

#### B5. `update_focus` 阶段渲染与旧会话计数兜底

- **涉及文件**：
  - [activity-summary.ts](../packages/conversation/src/ui/chat/model/activity-summary.ts)
  - [activity-group.tsx](../packages/conversation/src/ui/chat/conversation/activity-group.tsx)
  - [assistant-turn.tsx](../packages/conversation/src/ui/chat/conversation/assistant-turn.tsx)
- **拟议改动**：
  - 成功的 `update_focus` 调用不作为普通工具行展示（与 `update_plan` 一致，仅失败时按错误行暴露），而是作为**阶段锚点**：
    - **运行中收起态**：`summarizeActivities` 优先展示最近一条 `update_focus` 的 `focus` 作为高层动态标题（辅以运行态扫光），替代频繁跳动的底层工具摘要。
    - **展开态分组与单阶段折叠**：`activity-group.tsx` 按 `update_focus` 将活动列表切分为阶段分组，连续重复的相同 `focus` 自动合并/去重；无 `focus` 的前置条目直接平铺渲染，带 `focus` 的阶段支持单阶段折叠（`FocusPhaseSection`），标题采用极简行内紧跟风格，仅保留阶段描述与末尾常显弱化展开箭头 `>`（不附加 `· N 项` 或 `· 失败` 状态文字），展开区轻缩进配细左边线呈现 `工作过程 → 阶段 → 工具/思考行` 三层结构。默认展收策略：含失败项的阶段、整组仅 1 个阶段、运行中最后一个活跃阶段默认展开；其余多阶段已完成且无错误的阶段默认收起，手动切换后保留用户选择。
    - **旧会话 / 未调用兜底**：无 `update_focus` 的旧 JSONL 记录或短轮次无缝回退到带体量计数的组摘要（如「已运行 12 条命令并读取 3 个文件」）与原有列表结构，保持 100% 向后兼容。

## 5. 长过程信息聚合方案（已定案：方案 2）

针对截图里「数十条零碎操作平铺」的问题，对比两套方案后已确认采用**方案 2**：

| 维度             | 方案 1：纯前端计数摘要与视觉降噪（保留作兜底）                                                                                                                                                      | 方案 2：仿 Antigravity 新增 `update_focus` 阶段工具（已定案）                                                                                                                                                                                                      |
| :--------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 改动位置         | [activity-group.tsx](../packages/conversation/src/ui/chat/conversation/activity-group.tsx)、[activity-summary.ts](../packages/conversation/src/ui/chat/model/activity-summary.ts)                   | 新增代理端工具（参考 [task-progress.ts](../packages/conversation/src/agent/interaction/task-progress.ts)，在 [entry.ts](../packages/conversation/src/agent/interaction/entry.ts) 挂载）、[permissions.ts](../packages/contracts/src/permissions.ts) 与前端分组渲染 |
| 核心做法         | 1. 活动组收起态摘要补充体量计数（如「已运行 12 条命令并读取 3 个文件」）；<br>2. 可选对连续同类已完成只读项（如连续多次 `read` / `read_tool_output`）做微折叠，或降低已完成「已思考」行的视觉权重。 | 注册轻量 `update_focus({ focus })` 工具；UI 不将其作为普通工具行展示，而是作为后续工具调用的阶段小标题/分组锚点。                                                                                                                                                  |
| 历史会话收益     | **立即可见**，无需数据迁移                                                                                                                                                                          | 仅对未来新产生的会话生效（旧会话由方案 1 计数摘要兜底）                                                                                                                                                                                                            |
| Token / 延迟成本 | **零额外开销**                                                                                                                                                                                      | 增加少量 tool-call 与回执 token（通过与首个工具并行调用、极简 `OK` 回执控制开销）                                                                                                                                                                                  |
| 复杂度与风险     | 低，改动集中                                                                                                                                                                                        | 中，涉及模型工具集与权限清单登记（纯只读无副作用，无需独立持久化状态）                                                                                                                                                                                             |

**定案说明**：已确认采用**方案 2（`update_focus` 阶段工具 + 前端分组渲染）**，同时保留方案 1 的带体量计数摘要，作为无 `update_focus` 的旧 JSONL 会话及短轮次的平滑降级兜底。

## 6. 兼容性、权限与风险边界

1. **历史 JSONL 会话兼容**：
   - `toolSummary` 为可选字段，不修改持久化消息结构，不做历史文件迁移。
   - 旧记录缺少 `toolSummary` 时自动走前导 `cd` 剥离与截断兜底，展开态仍完整保留原始命令、参数与输出。
2. **权限审批与执行票据一致性**：
   - [execution-grant.ts](../packages/pi-runtime/src/permissions/execution-grant.ts) 通过 `computeInputDigest(input)` 绑定 `tool_call` 与实际 `execute` 的参数。
   - 在 `permission-guard.ts` 中，必须先以原始 `params`（含 `toolSummary`）调用 `grants.consume(id, params)`，再剔除 `toolSummary` 传给底层 SDK；避免摘要字段触发「工具调用参数在权限审批后被修改」误拒。
   - 权限审批卡片若展示命令摘要，仍须确保用户能核对原始完整命令，不能用模型自填的 `toolSummary` 替代风险审查对象。
   - 新增的 `update_focus` 须在 [permissions.ts](../packages/contracts/src/permissions.ts) 的 `builtinAgentToolRequirements` 中登记为 `'review'`，并声明 `annotations: { readOnlyHint: true, openWorldHint: false }`。它仅返回极简确认与展示元信息，无文件、网络或进程副作用，不触发审批弹窗，也不应影响现有策略边界。
3. **压缩与状态持久化**：
   - `update_focus` 不维护独立持久化状态，也不在会话压缩时额外注入隐藏上下文；阶段锚点随消息流自然投影，压缩后若前置锚点已不在当前窗口，前端平滑降级到计数摘要兜底。
4. **API 与命名约定**：
   - 不在自有契约、字段名或工具参数中新增 `v1` / `v2` / `apiVersion` 等版本标记。
5. **可访问性与交互保持**：
   - 调整触发行样式后，保留 `role`、`aria-label`、`aria-expanded`、`aria-controls`、`Enter` / `Space` 键盘操作、悬停聚焦态及行内 `actions` 插槽。

## 7. 实施清单与拟验证路径

### 实施清单

- **一次完整落地范围**：`A1` + `A2（update_focus）` + `B1`–`B5`（旧会话计数摘要作为 `B5` 内置兜底）。
- **按需微调**：`A3`（仅在观察到模型漏填、摘要过长或过度调用 `update_focus` 时于系统引导中补简短提示）。

### 拟验证路径与反例（待实施后由独立验收人执行，当前未验证）

1. **历史会话兼容（旧数据路径）**：打开包含大量旧 `bash`、`read_tool_output`、`read_skill` 与历史思考块的既有会话，展开「工作过程」，核对：
   - 无 `toolSummary` 的旧命令已去掉前导 `cd <cwd> &&`，展开后仍显示完整原始命令与输出；
   - `read_tool_output` / `read_skill` / `read_visualization` 不再误标为「已读取文件」，且有合理的对象说明或可展开详情；
   - 已完成态思考行统一显示「思考过程」，点击可展开完整思考文本；
   - 按 Antigravity 风格：改动 `+/-`（常显低饱和绿/红、悬停提亮）、耗时与 `>` 紧跟内容末尾并保持紧凑，耗时与箭头弱化，`0.0s` 不再刷屏；
   - 不含 `update_focus` 的旧会话平滑回退到带体量计数的组摘要与原有列表结构。
2. **新会话路径（带 `toolSummary` 与 `update_focus`）**：发起会触发多阶段、多步工具调用的真实请求，核对：
   - 新产生的 `bash` 调用收起态直出清洗后的 `<toolSummary>`（仅剥离 `正在/已` 与句号，不再叠加 `运行 ` 或切换「正在 xxx…」），原始命令兜底仍保留 `运行 `；展开态展示原始命令与输出；在需要人工审批的权限模式下确认 `grants.consume` 校验正常放行，不因 `toolSummary` 误报参数篡改；
   - `codemode` 与 `browser_run` 参数流式生成中且尚未收到 `toolSummary` 与 `code` 时同样暂不提前渲染，参数就绪后直出 `<toolSummary>`；
   - 参数流式生成中且尚未收到 `toolSummary` 与 `command` 时，命令行暂不提前渲染，避免先闪长命令再抖动；`update_focus` 参数流式生成中也暂不切换阶段标题；
   - 收起态实时显示最近一条 `update_focus` 的 `focus`，展开态按 `focus` 清晰分组，且成功的 `update_focus` 调用本身不作为杂乱工具行重复出现、也不触发审批弹窗。
3. **反例构造**：
   - 模型传入带句号或 `正在/已` 前缀的 `toolSummary`（如 `已检查目录。`）时，收起态输出 `检查目录`；传入 `运行测试` 时保留完整动词不被削成 `测试`；
   - 模型传入空字符串或漏填 `toolSummary` 时，回退到命令清洗兜底，不出现空白标题；
   - 模型连续调用两次相同 `focus` 时，展开态自动合并/去重，不出现重复的空阶段标题；
   - 模型传入超长、带句号或纯空白 `focus` 时，被 schema 拒绝或经规范化清洗截断，不破坏标题行布局；
   - 多行 heredoc 命令（如 `cd /path && ego-browser nodejs <<'EOF'`）在兜底模式下不把整段脚本铺到标题行；
   - 耗时超过 `0.1s` 的命令仍正常紧跟内容末尾弱化显示耗时，运行态实时计时正常跳动。

## 8. 待确认决策项

- 第 5 项「长过程信息聚合」已确认采用 **方案 2（`update_focus` 阶段工具 + 前端分组渲染，旧会话保留方案 1 计数摘要兜底）**。
- 待确认：是否按当前定稿范围（`A1` + `A2` + `B1`–`B5`）开始实施？
