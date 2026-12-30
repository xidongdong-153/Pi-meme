---
version: 1
slug: "overlays-dialogs"
primary_target: "packages/ui/src/components/ui/dialog.tsx"
related_targets:
  ["packages/ui/src/components/ui/popover.tsx", "packages/ui/src/components/ui/dropdown-menu.tsx", "packages/ui/src/components/ui/context-menu.tsx", "packages/ui/src/components/ui/select.tsx"]
---

## Scope

`Operate` 模式：覆盖全仓经 Radix Portal 挂载至 `document.body` 的模态弹窗（确认型小弹窗、表单配置弹窗、详情与搜索弹窗）及轻量浮层（Popover、DropdownMenu、ContextMenu、Select）。独立设置大弹框见 [settings-dialog.md](settings-dialog.md)，移动端全页化抽屉与 Sheet 见 [mobile-web.md](mobile-web.md)。

## Direction & Layout Contract

- **免疫 Portal 逃逸的统一字阶**：所有浮层挂载在 `body` 下，脱离 `.chat-surface` 作用域，必须统一消费带 `clamp(...)` 上限阻尼的 Chrome 字阶（详见 [DESIGN.md](../../DESIGN.md#typography)），禁止依赖未阻尼的全局 `text-lg` / `text-sm` / `text-xs` 或裸写 `11–15px` 字号。
- **四类浮层尺寸与字阶契约**（桌面端目标规格，详见 [DESIGN.md](../../DESIGN.md#layout)）：
  - **确认型小弹窗**（删除会话、移除项目、撤回消息、删除定时任务、清理存储等）：宽度 `max-w-[400px]`、内边距 `p-5`（`20px`）、区块间距 `gap-3`（`12px`）；`DialogTitle` 使用 `L3 (14.5px / 600)`、`DialogDescription` 使用 `L1 (12px / muted-foreground / leading-relaxed)`；目标对象（如会话名或路径）用独立浅底块或清晰单行 `L2 (13px / foreground)` 呈现；底部按钮统一 `h-8`（`32px`）、`px-3.5`、`L1–L2 (12–12.5px)`。
  - **表单与配置弹窗**（新建任务、SSH、项目配置等）：宽度 `max-w-md`（`448px`）至 `max-w-lg`（`512px`）、内边距 `p-5`；沿用 `L3` 标题、`L1` 字段标签与桌面 `h-8` 输入/选择/按钮控件。
  - **详情与快捷搜索弹窗**（会话/项目详情、会话搜索、文件快开）：宽度 `max-w-md` 至 `max-w-xl`；只读键值行统一 `L1` 标签配 `L2` 值，数字/时间/ID 使用 `tabular-nums`。
  - **Popover 与菜单**（Dropdown / ContextMenu / Select / 工具 Popover）：菜单类 `p-1`、行 `min-h-7` + `L1 (12px)` + 图标 `12–13px`（`size-3` / `size-[13px]`、`strokeWidth 1.5–1.6`，与文字同步亮度及 hover 态，详见 [DESIGN.md 图文同重契约](../../DESIGN.md#图文同重契约icon-text-optical-parity)）；信息与表单型 Popover 内边距 `12–16px`、标题 `L2 (13px / 500)`、正文与说明 `L1 (12px)`。
- **避让槽与分隔线**：`DialogHeader` 使用固定 `.ui-clear-end-close`（`32px`）避让右上角关闭按钮；`DropdownMenuRadioItem` 使用固定 `.ui-clear-end-indicator`（`28px`）；`SelectSeparator` 使用 `.ui-bleed-x-1` 随 `p-1` 贴边，均不因密度缩放造成重叠或错位。

## States & Guardrails

- **危险操作可见性**：删除/移除类确认弹窗必须清晰呈现操作对象名称（必要时附路径或影响范围计数）与不可逆后果，按钮文案直接表明动作（如「永久删除」），禁用态与请求失败保留错误信息且不自动关闭弹窗。
- **焦点管理与嵌套恢复**：`DialogContent` 内置嵌套弹窗关闭后的焦点恢复；打开时合理聚焦安全控件（避免误按回车直接触发不可逆删除）；Popover 必须显式指定展开方向，并在关闭动画结束前保留虚拟锚点。
- **键盘与无障碍**：图标关闭按钮保留 `sr-only` / `aria-label`；错误提示使用 `role="alert"`、异步读取提示使用 `role="status"` 与 `aria-busy`；减少动态效果开启时关闭弹窗缩放与淡入动画。
- **现状说明**：当前 `dialog.tsx`、`button.tsx`、`input.tsx`、`select.tsx` 触发器与部分业务弹窗尚未完成上述紧凑字阶与高度收敛，具体清单见 [DESIGN.md 已知代码偏差与待收敛项](../../DESIGN.md#已知代码偏差与待收敛项)。

## Source Authorities

- **产品与设计契约**：[PRODUCT.md](../../PRODUCT.md)、[DESIGN.md](../../DESIGN.md)
- **交互与动效细则**：[docs/ui-experience.md](../../docs/ui-experience.md)
- **相关源码**：`packages/ui/src/components/ui/dialog.tsx`、`packages/ui/src/components/ui/button.tsx`、`packages/ui/src/components/ui/popover.tsx`、`packages/ui/src/components/ui/dropdown-menu.tsx`、`packages/ui/src/components/ui/context-menu.tsx`、`packages/ui/src/components/ui/select.tsx`、`packages/app-ui/src/layout/confirm-dialog.tsx`、`packages/conversation/src/ui/workspace/sidebar/sidebar-menus.tsx`
