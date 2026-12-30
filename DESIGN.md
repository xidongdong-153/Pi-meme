---
name: Pi meme
description: 沉墨哑光与温润纸感双极、面向长时间本地编码会话的克制桌面与 Web 设计系统
colors:
  obsidian-canvas: '#08080a'
  ink-surface: '#15151b'
  slate-elevated: '#23242b'
  mist-ink: '#d4d7dc'
  muted-slate: '#858b94'
  graphite-border: '#2a2b33'
  teal-accent: '#52a896'
  moss-success: '#5fa87f'
  rose-error: '#d4727a'
  amber-warning: '#d4ae62'
  sky-resource: '#38bdf8'
  dark-hairline: 'rgba(212, 215, 220, 0.08)'
  light-paper-canvas: '#faf9f5'
  light-warm-surface: '#f2f0e9'
  light-sand-elevated: '#e8e6dc'
  light-forest-ink: '#1d201e'
  light-sage-muted: '#535a55'
  light-stone-border: '#dcdad0'
  light-pine-accent: '#1b6a58'
  light-emerald-success: '#23734d'
  light-crimson-error: '#b9313d'
  light-ochre-warning: '#8c641e'
  light-cerulean-resource: '#0284c7'
  light-hairline: 'rgba(29, 32, 30, 0.09)'
typography:
  sans:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
  mono:
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace'
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.5
  chat-body:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.62
  small:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.4
  heading:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 1.3
  chrome-page:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 1.3
  chrome-title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif"
    fontSize: 14.5px
    fontWeight: 600
    lineHeight: 1.35
  chrome-base:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.45
  chrome-sm:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.45
  chrome-xs:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 1.35
  markdown-h1:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif"
    fontSize: 1.45em
    fontWeight: 650
    lineHeight: 1.3
rounded:
  xs: 2px
  sm: 4px
  md: 6px
  small: 7px
  default: 8px
  large: 12px
  shell: 14px
  popover: 16px
  pill: 9999px
spacing:
  space-1: 4px
  space-2: 8px
  space-3: 12px
  space-4: 16px
  space-5: 24px
  space-6: 32px
  topbar-desktop: 40px
  topbar-mobile: 52px
  sidebar-default: 256px
  right-panel-default: 480px
components:
  button-primary:
    backgroundColor: '{colors.teal-accent}'
    textColor: '{colors.obsidian-canvas}'
    typography: '{typography.chrome-base}'
    rounded: '{rounded.md}'
    height: 32px
    padding: '6px 12px'
    description: '桌面默认目标尺寸 h-8（32px）；sm 为 28px，xs 为 24px；移动端 [data-mobile-web] 保持 >= 36px 触控热区'
  button-secondary:
    backgroundColor: '{colors.slate-elevated}'
    textColor: '{colors.mist-ink}'
    typography: '{typography.chrome-base}'
    rounded: '{rounded.md}'
    height: 32px
    padding: '6px 12px'
  button-ghost:
    backgroundColor: transparent
    textColor: '{colors.muted-slate}'
    typography: '{typography.chrome-base}'
    rounded: '{rounded.md}'
    height: 32px
    padding: '6px 12px'
    description: '桌面默认目标尺寸 h-8（32px）；紧凑工具按钮显式使用 sm（h-7 / 28px）或 xs（h-6 / 24px）；移动端保持 >= 36px 触控热区'
  button-destructive:
    backgroundColor: '{colors.rose-error}'
    textColor: '{colors.obsidian-canvas}'
    typography: '{typography.chrome-base}'
    rounded: '{rounded.md}'
    height: 32px
    padding: '6px 12px'
  composer-shell:
    backgroundColor: '{colors.ink-surface}'
    textColor: '{colors.mist-ink}'
    typography: '{typography.chat-body}'
    rounded: '{rounded.shell}'
  badge-default:
    backgroundColor: '{colors.teal-accent}'
    textColor: '{colors.obsidian-canvas}'
    typography: '{typography.chrome-xs}'
    rounded: '{rounded.pill}'
    padding: '2px 8px'
  dialog-confirm:
    backgroundColor: '{colors.ink-surface}'
    textColor: '{colors.mist-ink}'
    typography: '{typography.chrome-sm}'
    rounded: '{rounded.large}'
    padding: 20px
    width: 400px
    description: '确认型小弹窗（删除会话、移除项目、撤回消息等）：max-w-[400px] p-5 gap-3，标题使用 L3（14.5px），说明使用 L1（12px），目标对象使用 L2（13px）'
  dialog-form:
    backgroundColor: '{colors.ink-surface}'
    textColor: '{colors.mist-ink}'
    typography: '{typography.chrome-sm}'
    rounded: '{rounded.large}'
    padding: 20px
    width: 480px
    description: '表单与详情弹窗：max-w-md（448px）至 max-w-lg（512px），p-5，复用 L3 标题、L1 标签与 h-8 控件'
  popover-surface:
    backgroundColor: '{colors.ink-surface}'
    textColor: '{colors.mist-ink}'
    typography: '{typography.chrome-sm}'
    rounded: '{rounded.popover}'
    padding: 16px
    width: 288px
    description: '标准信息/表单 Popover 内边距 12–16px；菜单型 Popover（Dropdown/Context/Select）收敛为 p-1（4px）'
  tab-item:
    backgroundColor: transparent
    textColor: '{colors.muted-slate}'
    typography: '{typography.chrome-sm}'
    rounded: '{rounded.md}'
    padding: '0 8px'
---

## Overview

**Creative North Star: "沉墨哑光与温润纸感（Matte Ink & Warm Paper）"**

Pi meme 的界面面向长时间沉浸在聊天、项目与工具面板中的本地开发者。视觉基调保持哑光、扁平、低噪、高可读——用清晰的表面层级、细线分割、稳定的字阶和克制的青绿强调色表达结构，把“俏皮感”留给品牌图标与可选限定装饰，而不打扰高频编码与长对话阅读。

产品定位、平台与边界见 [PRODUCT.md](PRODUCT.md)；运行时的导航切换、状态保留、拖拽重排与交互检查清单见 [docs/ui-experience.md](docs/ui-experience.md)；`< 768px` 独立 Web 移动端规范见 [docs/mobile-web.md](docs/mobile-web.md)。

**Key Characteristics:**

- **双极哑光表面**：默认暗色回退为沉墨 `#08080a` → `#15151b` → `#23242b`；浅色为温润暖纸 `#faf9f5` → `#f2f0e9` → `#e8e6dc`。
- **低饱和青绿强调**：暗色 `#52a896`、浅色 `#1b6a58`，克制用于主操作、选中态、未读光点、链接与磁吸拖放指示。
- **字阶随设置等比缩放**：界面字号 `uiSize`（默认 `14px`，范围 `12–20`）与代码字号 `codeSize`（默认 `13px`，范围 `10–24`）独立调节；`.chat-surface` 正文默认比界面字号收敛 `1px`。
- **细线分层而非重阴影**：暗色 `.content-frame` 边框透明，浅色启用 `1px` `--surface-hairline`；侧栏默认不透明无模糊。
- **克制且响应快的动效**：统一 `cubic-bezier(0.22, 1, 0.36, 1)`，优先 `opacity` 与 `transform`，完整接入双层 `reduced-motion` 守卫。

### 统一视觉思想（Desktop Craft Principles）

本节定义全仓各表面（侧栏、对话区、弹窗与浮层、一级功能页、设置弹框、右侧工作台）共同遵循的目标设计原则。尚未落地的存量代码差异见文末 [已知代码偏差与待收敛项](#已知代码偏差与待收敛项)。

1. **内容为主、容器退后**：分组容器与元数据主动退让（字号降一档、常规字重 `400`、柔和次要灰），把高对比度与主字阶留给用户真正扫读与点击的内容实体（典型例子：侧栏会话名 > 项目名 = 相对时间）。
2. **窄而稳的 5 档桌面字阶**：桌面端全部控件、菜单、弹窗与页面标题收敛在 `11px–18px` 窄区间内，杜绝 `24–28px` 网页巨型标题和 `18px` 压迫式弹窗标题。
3. **亮度、对齐与留白优先于粗体和边框**：全屏大面积保持 `400` 常规字重，仅标题与主 CTA 使用 `500–600`；通过三阶亮度（主前景 / 柔灰 / 弱灰）与清晰缩进建立层次，避免无意义的卡片嵌套边框。
4. **小字配足留白与收敛列宽**：小字号不等于挤压。通过充裕的单行高度、清晰的分组呼吸距和居中收敛的内容列宽（一级功能页约 `max-w-3xl` / `768px`），在桌面宽屏上留出通透画布。
5. **图文同重（Icon–Text Optical Parity）**：同行图标与文字保持一致的视觉重量、比例与亮度阶梯（约 `1.0x–1.1x` 字身比例、收敛描边重量、同步 hover/选中态亮度），避免图标比字大或线比字粗导致头重脚轻。

## Colors

运行时通过 `applyTheme` / `applyAppearance` 在 `:root` 写入 `data-appearance`（`dark` | `light`）、`data-theme-id`、`data-code-theme`、`data-reduced-motion`、`data-translucent-sidebar`、`data-snowfall`、`data-theme-background` 与 `colorScheme`。CSS 变量回退值位于 `packages/ui/src/tokens.css`，Tailwind v4 `@theme` 映射位于 `packages/app-ui/src/global.css`。

Frontmatter 中的 `colors` 采用扁平命名列出默认暗色（`obsidian-canvas` 等）与默认浅色（`light-*`）两套字面量 Token，以便 Impeccable 检测器直接与源码核对；实际明暗极性通过 `:root[data-appearance='light']` 切换同一组语义 CSS 变量（`--background`、`--foreground`、`--card`、`--popover`、`--primary`、`--secondary`、`--muted`、`--destructive`、`--warning`、`--border`、`--input`、`--ring`）。

### 六套内置 UI 主题

源码：`packages/config/src/shared/settings/themes.ts`。

| ID / 名称          | 外观  | background | surface   | elevated  | text      | muted     | border    | accent    | accentText | success   | error     |
| ------------------ | ----- | ---------- | --------- | --------- | --------- | --------- | --------- | --------- | ---------- | --------- | --------- |
| `dark`（默认深色） | dark  | `#08080a`  | `#15151b` | `#23242b` | `#d4d7dc` | `#858b94` | `#2a2b33` | `#52a896` | `#08080a`  | `#5fa87f` | `#d4727a` |
| `light`（浅色）    | light | `#faf9f5`  | `#f2f0e9` | `#e8e6dc` | `#1d201e` | `#535a55` | `#dcdad0` | `#1b6a58` | `#faf9f5`  | `#23734d` | `#b9313d` |
| `catppuccin-latte` | light | `#e6e9ef`  | `#eff1f5` | `#ccd0da` | `#4c4f69` | `#5c5f77` | `#bcc0cc` | `#1e66f5` | `#dce0e8`  | `#40a02b` | `#d20f39` |
| `catppuccin-mocha` | dark  | `#181825`  | `#1e1e2e` | `#313244` | `#cdd6f4` | `#a6adc8` | `#45475a` | `#89b4fa` | `#11111b`  | `#a6e3a1` | `#f38ba8` |
| `everforest-light` | light | `#fdf6e3`  | `#f4f0d9` | `#efebd4` | `#5c6a72` | `#939f91` | `#e0dcc7` | `#8da101` | `#ffffff`  | `#8da101` | `#f85552` |
| `everforest-dark`  | dark  | `#232a2e`  | `#2d353b` | `#343f44` | `#d3c6aa` | `#859289` | `#475258` | `#a7c080` | `#232a2e`  | `#a7c080` | `#e67e80` |

### 语义与派生规则

- **The Semantic Polarity Rule.** `--warning`（dark `#d4ae62` / light `#8c641e`）、`--destructive-foreground`（dark `#08080a` / light `#faf9f5`）、`--surface-hairline`（dark `rgba(212, 215, 220, 0.08)` / light `rgba(29, 32, 30, 0.09)`）与 `--chat-token-resource`（dark `#38bdf8` / light `#0284c7`）在 `:root` 与 `:root[data-appearance='light']` 各自声明；用户消息气泡（`--conversation-user-background`）、输入框（`--composer-background*`）与滚动条（`--scrollbar-thumb*`）均用 `color-mix(in srgb, var(--background), var(--foreground) ...)` 动态合成，确保任意主题色板自动适配。
- **The Contrast & Luminance Rule.** `appearance.contrast` 为 `0–100` 整数（默认 `50`）；偏离 `50` 时按 `amount = (|contrast - 50| / 50) * 0.2` 将 `surface`、`elevated`、`border`、`muted` 向 `text`（`> 50`）或 `background`（`< 50`）线性混合。用户覆写 `colors.accent` 时按亮度公式 `0.299R + 0.587G + 0.114B > 150` 自动推导 `accentText`（`#181818` 或 `#ffffff`）。实现见 `packages/config/src/shared/settings/appearance.ts`。
- **The Declarative Theme Boundary Rule.** 外部插件与用户主题只接受结构化 JSON 与包内静态图片（`.png` / `.jpg` / `.jpeg` / `.webp` / `.avif`），拒绝外部 URL、任意 CSS 与脚本执行。两层校验各自分工：主题文件（`packages/config/src/shared/settings/themes.ts` 的 `parseTheme`）允许完整 10 色 `ThemeColors`、`fonts`、`fontStyles`、`tokens`（`spacing: 0.5–2`、`radius: 0–24`、`surfaceOpacity: 0.4–1`）与 `background`（`image` / `area` / `fit` / `position` / `opacity: 0–1` / `overlay` / `blur: 0–32`）；用户外观覆盖（`packages/config/src/shared/settings/appearance.ts` 的 `validateAppearance`）进一步将 `shared` / `light` / `dark` 覆盖白名单收紧为 `colors`（仅 `background` / `text` / `accent` 六位 HEX）、`fonts`、`fontStyles`、`tokens` 与 `background`（仅 `opacity` / `blur`）。
- **代码语法与局部色板**：10 套 Shiki 代码主题定义于 `packages/contracts/src/settings.ts` 与 `packages/ui/src/lib/syntax-themes.ts`——暗色 6 套（`catppuccin-mocha` 默认、`everforest-dark`、`one-dark-pro`、`tokyo-night`、`dracula`、`github-dark-default`），浅色 4 套（`catppuccin-latte` 默认、`everforest-light`、`one-light`、`github-light-default`）。4 套浅色主题经 `lightColorMaps` 校准，在 `#faf9f5` / `#eff1f5` / `#e6e9ef` 上均实测 WCAG AA ≥ 4.7:1；跨明暗混搭时注入独立代码表面底色与前景。
- **域内语义色**：
  - Markdown Alerts（`packages/conversation/src/ui/chat/content/markdown.css`）：暗色 note `#58a6ff`、tip `#3fb950`、important `#a371f7`、warning `#d29922`、caution `#f85149`；`packages/workbench-tools/src/ui/file-directory/files.css` 为浅色校准 `#0969da` / `#1a7f37` / `#8250df` / `#9a6700` / `#cf222e`。
  - 模型选择器（`packages/config/src/ui/models/model-picker-popover.css`）：常规档 dark `#5b9bff` / light `#2563eb`；`ultra` 档 dark `#c49aff` / light `#7c3aed` 配紫蓝渐变条。
  - 附件类型徽章（`packages/conversation/src/ui/chat/composer/composer.css`）：12 类白字大写徽章（sheet `#227a44`、doc `#2563eb`、pdf `#c53030`、slide `#c2410c`、archive `#53657c`、image `#7c3aed`、audio `#0e7490`、video `#6d28d9`、code `#4f46e5`、data `#0f766e`、text `#475569`、generic `#52525b`）；超 8 MiB 图片告警 dark `#f59e0b` / light `#92400e`（徽章底 `#b45309`）。
  - 文本选区：`::selection` 使用 `color-mix(in srgb, var(--primary) 20%, transparent)`；输入光标 `caret-color: var(--primary)`。

## Typography

桌面端通过 **三条互不打架的字阶线** 保持全局比例一致：**桌面控件线（Chrome）**、**阅读正文线（Content）** 与 **代码线（Code）**。

### 三条字阶线与 5 档桌面控件字阶（目标契约）

**桌面控件线（Chrome）**：覆盖侧栏、顶栏、菜单、弹窗、Popover、表单控件、按钮、一级功能页与右侧工作台标题/列表。所有 Token 声明在 `:root` 并使用 `clamp(...)` 上限阻尼，确保在调节 `uiSize`（`12–20`）时保持桌面精致比例且**免疫 Radix Portal 逃逸**（`uiSize = 14` 为默认值）。

| 档位             | Token                 | 默认值（`uiSize=14`） | 阻尼公式                                            | 字重 / 行高                 | 亮度层级                             | 适用场景                                                                                                                |
| ---------------- | --------------------- | --------------------- | --------------------------------------------------- | --------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| **L4 页面标题**  | `--text-chrome-page`  | `18px`                | `clamp(16px, calc(var(--text-ui) + 4px), 20px)`     | `600` / `1.3`               | `foreground`                         | 一级页面顶标题（定时任务、插件、资料空间）、设置大标题                                                                  |
| **L3 弹框/区块** | `--text-chrome-title` | `14.5px`              | `clamp(13.5px, calc(var(--text-ui) + 0.5px), 17px)` | `600` / `1.35`              | `foreground`                         | `DialogTitle`（确认/表单/详情弹窗）、空态标题（如“暂无定时任务”）、`SettingsGroup` 标题、卡片主标题                     |
| **L2 主体交互**  | `--text-chrome-base`  | `13px`                | `clamp(12px, calc(var(--text-ui) - 1px), 16px)`     | `400`（激活 `500`）/ `1.45` | `foreground`                         | 侧栏会话名、侧栏主导航、输入框、提示条主文、表单输入值、确认弹窗目标对象、`SettingsRow` 主标题、主要按钮                |
| **L1 容器/副文** | `--text-chrome-sm`    | `12px`                | `clamp(11px, calc(var(--text-ui) - 2px), 14.5px)`   | `400` / `1.45`              | `muted-foreground` / `foreground/75` | 侧栏项目名 & 相对时间、`DialogDescription`、卡片副说明、菜单项（Dropdown/Context/Select）、紧凑按钮、空态说明、表单标签 |
| **L0 分组微标**  | `--text-chrome-xs`    | `11px`                | `clamp(10.5px, calc(var(--text-ui) - 3px), 13px)`   | `500` / `1.35`              | `muted-foreground/80`                | 侧栏分组头（已固定/项目/最近）、设置目录分组头、`再显示 N 项`、Badge 徽章、快捷键键帽、次级角标                         |

> **短语义工具类约定**：后续样式收敛时应在 `packages/app-ui/src/global.css` 的 `@theme` 中暴露 `text-chrome-page`、`text-chrome-title`、`text-chrome-base`、`text-chrome-sm`、`text-chrome-xs`，替代冗长的 `text-[length:var(--text-chrome-*)]`。

**阅读正文线（Content）**：桌面聊天区 `.chat-surface` 与 `.composer-dock` 使用 `--chat-body-size: max(12px, calc(var(--text-ui) - 1px))`（默认 `14px` UI 下正文为 `13px`，与 `L2` 自然齐平）、`--conversation-line-height: 1.62`、`--conversation-block-gap: 0.85em`，允许随 `uiSize` 正常缩放以保障长文阅读舒适度。

**代码线（Code）**：全局代码 `--code-size` 默认 `13px`（允许整数 `10–24`）；`.chat-surface` 内代码收敛为 `max(11.5px, calc(var(--code-size) - 1px))`。

### Portal 免疫与 `rem` 治理契约

- 运行时 `applyAppearance`（`packages/config/src/ui/settings/theme/apply.ts`）将 `root.style.fontSize` 设为 `(16 * uiSize) / 14 + 'px'` 并写入 `--text-ui`。`packages/app-ui/src/global.css` 仅在 `.chat-surface` / `.composer-dock` 作用域内覆写了 `--text-sm` 与 `--text-xs`。
- 所有 Radix Portal 浮层（Dialog、Popover、DropdownMenu、ContextMenu、Select）均挂载在 `document.body` 下，脱离了 `.chat-surface`，直接吃到未阻尼的全局 `rem`（例如 `uiSize=16` 时 `text-lg` 会线性膨胀到 `~20.6px`）。
- **硬规则**：
  - 全部 `packages/ui/src/components/ui/` 基础原语与 Portal 浮层必须消费 Chrome 字阶（`--text-chrome-*`），不得依赖未阻尼的全局 `text-lg` / `text-sm` / `text-xs`。
  - 业务层禁止在常规桌面 UI 中裸写 `text-[11px]`–`text-[15px]`，也不得在 `DialogTitle` 上使用 `text-lg` / `text-xl`。仅微尺寸徽章（如 `8.5px` 附件扩展名徽章、`0.625rem` 来源微标）保留豁免。

### 字体族、Markdown 与数字排版

- **默认字体族**（`packages/ui/src/tokens.css` 与 `packages/config/src/shared/settings/themes.ts`）：
  - UI / 正文（`--font-ui`、`--font-sans`、`--font-content`）：`-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif`（由操作系统回退 CJK 字形）。
  - 等宽 / 代码（`--font-code`、`--font-mono`）：`ui-monospace, SFMono-Regular, Menlo, monospace`。用户可在外观设置中自行选择已安装字体（`packages/config/src/ui/settings/browser-fonts.ts` 收录了 `JetBrains Mono` 等浏览器候选名）。
  - 根渲染设置：`font-synthesis: none`、`-webkit-font-smoothing: antialiased`。`fontStyles` 按 `ui` / `content` / `code` 三个角色映射到 `weight: 400 | 700` 与 `style: normal | italic`。
- **Markdown 排版**：
  - 对话区（`packages/conversation/src/ui/chat/content/markdown.css`）：h1 `1.45em / 650 / -0.02em / 1.3`，h2 `1.22em / 620 / -0.015em / 1.35`，h3 `1.08em / 600 / -0.01em / 1.4`，h4 `1em / 600 / 1.45`，h5–h6 `0.92em / 550 / 1.45`；段落开启 `hanging-punctuation: first allow-end last`。
  - 文件预览（`packages/workbench-tools/src/ui/file-directory/files.css`）：`max-width: 72ch`、`line-height: 1.75`；h1 `1.65em`、h2 `1.35em`、h3 `1.15em`。
  - Swarm 消息板（`packages/app-ui/src/panels/swarm-panel.css`）：`13px / 1.6`、`--conversation-block-gap: 0.45em`、h1 `1.18em`。
  - CJK 强调修复：`packages/conversation/src/ui/chat/content/markdown-cjk.ts` 使用私有区哨兵 `\uE000` 修正 CommonMark 在中文紧邻标点时 `**` / `*` / `~` 侧翼失效，并将单软换行转为 `<br>`。
- **数字与移动端输入**：编辑器行号、查找计数、上传进度、文件引用行号、侧栏相对时间、上下文窗口指标与分页计数统一使用 `font-variant-numeric: tabular-nums`。独立 Web 移动端 `[data-mobile-web]` 下设置页与文件工作台输入控件强制 `font-size: 16px` 防止 iOS 自动缩放。

## Layout

- **桌面端三栏与完整视图**：
  - 顶栏 `PageHeader`（`packages/app-ui/src/layout/page-header.tsx`）：固定 `h-10`（`40px`），整体标记 `.window-drag`，交互按钮标记 `.no-drag`。macOS 原生窗口预留 **`w-[74px]`** 交通灯留白；右侧栏开关槽 `--right-toggle-slot: 60px`（完整视图 `44px`）。
  - 左侧栏（`packages/app-ui/src/layout/workspace-sidebar.tsx`、`packages/app-ui/src/layout/use-sidebar-layout.ts`）：宽度范围 `200–420px`（默认 `256px`），窗口可用空间不足 `320px` 时自动收起并转为浮层，不挤压正文。
  - 右侧栏（`packages/app-ui/src/layout/workspace-panels.tsx`、`packages/app-ui/src/layout/panel-layout.ts`）：宽度范围 `280–1200px`（默认 `480px`）。已打开工具通过保留机制维持实例与 DOM，隐藏视图不抢焦点。
  - 栏宽拖拽柄 `ResizeHandle`（`packages/app-ui/src/layout/resize-handle.tsx`）：支持指针阻尼拖拽（收起阈值 `56px`，越界阻尼 `0.62` / `0.34`）及键盘 `ArrowLeft` / `ArrowRight` / `Home` / `End`（步进 `16px`）。
  - 阅读列宽：聊天 `.chat-content-column` 为 `min(48rem, calc(100cqw - clamp(2rem, 8cqw, 6rem)))`；Swarm `.swarm-column` 为 `max-width: 54rem`；文件预览正文为 `max-width: 72ch`。
- **间距密度缩放与缩放分界契约**：`--space-1..6` 为 `4 / 8 / 12 / 16 / 24 / 32px` 乘 `--theme-space-scale`（默认 `1`，范围 `0.5–2`）。`packages/app-ui/src/global.css` 重写了 Tailwind `p-*` / `m-*` / `gap-*` / `space-*` 工具类以乘上密度比例。
  - **跟随 `--theme-space-scale`**：全部常规布局留白（TSX 使用整数档 `1/2/3/4/6/8`，手写 CSS 统一接入 `var(--space-1..6)`）。与 `p-1` 容器对齐的负外边距须联动缩放（如 `SelectSeparator` 使用 `.ui-bleed-x-1`）。
  - **严禁跟随缩放**：结构几何尺寸（顶栏 `40/52px`、侧栏 `256px`、右栏 `480px`、图标、按钮/菜单行最小高度与 `min-h-8` 锁高）、**绝对定位避让与安全区**（优先 Flex 布局，或使用置于 `p-*/px-*` 之后的 `.ui-clear-end-*` 固定避让类与 `env(safe-area-inset-*)`，以及 `.swarm-board-list-padded`）、**会话末尾与底部输入坞的阅读缓冲带**（`--conversation-composer-gap`）、排版 `em` 块距与 `1–2px` 描边线。
- **4px 基准间距阶梯（由外到内递减）**：

| 档位                 | CSS Token   | 1x 基准 | TW 整数档 | 语义映射                                                                                                                  |
| -------------------- | ----------- | ------- | --------- | ------------------------------------------------------------------------------------------------------------------------- |
| **L5 微耦合**        | `--space-1` | `4px`   | `1`       | 图标↔文字（紧凑/标准）、徽章↔文字、密集列表项间、紧凑控件纵边距、卡片内主副文案（叠加 half-leading 后光学 ≈ `8–9px`）     |
| **L4 组内强关联**    | `--space-2` | `8px`   | `2`       | 标题↔说明、标签↔控件、`SettingsGroup` 标题↔卡片、按钮组相邻按钮、侧栏主导航图标↔文字、桌面 `.content-frame` 外槽          |
| **L3 紧凑容器/行**   | `--space-3` | `12px`  | `3`       | `SettingsRow` 纵边距/内部间距（`py-3`/`gap-3`）、紧凑面板卡片内边距、高密度工具栏/面板头水平边距（`px-3`）、侧栏外内边距  |
| **L2 卡片/常规组间** | `--space-4` | `16px`  | `4`       | 卡片↔卡片、标准 `Card`/`Popover`/右侧面板内容区边距（`p-4`）、不同表单字段组间、**移动端页边距（`px-4`）**                |
| **L1 页边距/大分区** | `--space-5` | `24px`  | `6`       | **桌面标准页边距**（一级页面/设置主区/标准 `DialogContent` `p-6`）、大分组间距（如设置页 `SettingsGroup` 间 `space-y-6`） |
| **L0 宏观隔离**      | `--space-6` | `32px`  | `8`       | 宽屏页面上下首尾留白、欢迎态/空态大区块断开、桌面对话跨轮次上限                                                           |

- **硬规则**：禁用 Tailwind 分数档（`0.5/1.5/2.5/3.5` = `2/6/10/14px`）与裸值（`5/7/10/14/18px`）用于常规布局；阶梯外 4px 倍数（`20px`/`5`、`28px`/`7`）按所属层级归并至 `16`/`24`/`32`；严格遵守 `页/弹框外边距 ≥ 大分区 ≥ 卡片间/常规组间 ≥ 卡片内边距 ≥ 组内 > 微元素`，同级容器须锁同一档位。
- **特殊间距与不可压缩边界清单（7 类，不作机械替换）**：
  1. **微尺寸只读徽章与药丸（高 `≤ 20px`）**：`Badge`、`skill-origin-badge`、附件扩展名徽章、行内 `@` 引用药丸允许 `py-0.5`（`2px`）垂直光学补偿，水平收敛至 `px-2`/`px-1`（`8/4px`）。
  2. **几何/物理必然微距**：`Switch` `p-0.5`（`h-6` 包 `size-5` 拇指）、`ScrollArea` `p-[1px]`、`Slider` 半径 `8px`、`1–2px` 分割线/描边/拖拽指示线。
  3. **行内光学基线对齐**：活动行等 `mt-[0.16em]`。
  4. **数据密集图表与移动端触控热区**：热力图/柱状图格子 `gap-[1px]`/`gap-[2px]`；移动端触控热区（`≥ 36px` 按钮、`≥ 44px` 列表行）用 `min-h` 保障，不靠 `py-3.5` 拼凑。
  5. **会话末尾↔输入坞阅读缓冲带（脱离 `L0 = 32px` 上限与密度缩放）**：主聊天与侧聊（含配对输入框的 `Conversation`，不含只读 `agentOnly` 子 Agent 记录）的滚动容器底部使用固定 `px` 的 `--conversation-composer-gap`（桌面 `72px`、`[data-mobile-web]` `48px`），配合 `composer-dock` 顶部缝隙 `pt-1`，使阅读终点与输入锚点解耦；内容短于视口时由 `flex-1` 余高自然吸收，内容溢出后无论完成态或展开进行中均稳定落回同一底垫。
  6. **绝对定位避让槽与浮层安全底垫（脱离 `--theme-space-scale`）**：`.ui-clear-end-close`（`32px`）、`.ui-clear-end-indicator`（`28px`）、`.ui-clear-end-tab`（`40px`）、`.ui-clear-end-fullscreen`（`56px`）、`.swarm-board-list-padded` 及移动端 `env(safe-area-inset-*)` 均使用固定值，禁止被密度缩放压缩导致文字与绝对定位按钮重叠。
  7. **桌面呼吸留白与侧栏层级几何（目标契约，不随密度缩放压扁）**：一级功能页顶部起始留白 `28–32px`，空态上方留白 `40px`（`mt-10`）且说明限宽 `max-w-md`；侧栏分组标题上方留白 `16–20px`、与首项距 `4–6px`，会话相对项目名左缩进 `16–20px`，侧栏会话行高 `min-h-[30px]`、主导航行高 `min-h-8`，桌面标准控件固定 `h-8`（`32px`）。
- **亲密性量化准则与 5 类界面配比**：核心不等式 **`组内间距 ≤ 组间间距 / 2`**（跨 1–2 档，严禁 `组内 ≥ 组间` 或 `> 0.75 × 组间`）。组标题须满足 `上距 ≥ 2 × 下距`（如 `16px / 4–8px`）。

| 界面类型                             | 外边距                                                               | 大分区                                      | 组间/卡片间              | 卡片/项内边距                        | 标题↔说明 / 标签↔控件                           | 图标↔文字             |
| ------------------------------------ | -------------------------------------------------------------------- | ------------------------------------------- | ------------------------ | ------------------------------------ | ----------------------------------------------- | --------------------- |
| **一级功能页**（定时/插件/资料）     | 居中 `max-w-3xl`（表格上限 `max-w-4xl`）；顶留白 `28–32`             | `24–32`                                     | `12–16`                  | 提示条 `16/12`；卡 `16`              | 标题↔副文 `4`；空态上距 `40`                    | `8` / 紧凑 `4`        |
| **设置页**（桌面 / 移动）            | 桌 `24` / 移 `16`                                                    | `24`                                        | `16`                     | 卡 `16`；`SettingsRow` `16/12`       | 组头↔卡 `8`；标签↔控件 `8`；行内标题↔副说明 `4` | 导航 `8` / 行内 `4`   |
| **聊天页**（对话 + 输入）            | 桌 `.chat-content-column`（最小 `16`）/ 移 `16`                      | `24`（跨轮次）；底垫 `72` / 移 `48`（豁免） | `16`（过程→回复 / 块间） | 气泡 `8/16`；输入卡 `12`（紧凑 `8`） | `8`（卡片头↔正文）；过程内部 `4–8`              | `4`                   |
| **侧栏列表**（左栏/设置目录/文件树） | `8`（目录 `12`）                                                     | `16–20`（分组上距）                         | `0–2`（靠行高留白）      | 行 `px-2`；会话缩进 `16–20`          | 组头↔首项 `4–6`                                 | 导航 `8` / 项目 `6–8` |
| **弹窗 & Popover**                   | 确认 `20`（`max-w-[400px]`）；表单 `20`；Popover `12–16`（菜单 `4`） | `12–16`（确认 `gap-3`）                     | `12–16`                  | 子卡 `12`；菜单项 `px-2 py-1`        | `Dialog` 头 `6–8`                               | `4–8`                 |

### 当前字号体系下的五大界面布局分配指导

1. **左侧栏（Sidebar）** — _内容为主、容器退后_
   - **一级导航**（新聊天 / 定时任务 / 插件 / 设置）：`L2 (13px)`、`font-normal`、`foreground/90`（激活 `foreground` + `font-medium`），图标 `size-3.5`（`14px`），行高 `min-h-8`（`32px`），图标↔文字 `8px`。
   - **分组标题**（已固定 / 项目 / 最近）：`L0 (11px)`、`font-medium`、`muted-foreground/80`，上方留白 `16–20px`、下距 `4–6px`；右侧操作图标（如 `⋮`、`筛选`）为 `12px`（`size-3`、`strokeWidth 1.5–1.6`），同色阶低对比度。
   - **项目行（容器退后）**：文件夹图标 `12–13px`（`size-3` / `size-[13px]`、`strokeWidth 1.5–1.6`）+ 项目名 **`L1 (12px)`** + **`font-normal`**（禁止 `font-semibold` 压过会话）+ `muted-foreground`（hover 或当前项目时图标与文字同步提亮）；右侧 `+` / `⋮` 图标同为 `12–13px`、同描边阶梯。
   - **会话行（主角突出）**：会话名 **`L2 (13px)`**、`font-normal`、`foreground`（非当前项可 `foreground/90`），相对项目名左缩进 `16–20px`，单行高度 `min-h-[30px]`，行间 `0–2px` 靠行高留白。
   - **右侧相对时间（`6d`）与辅助元信息**：**`L1 (12px)`**、`tabular-nums`、`muted-foreground/75`，与项目名同属元数据层，字号与灰度保持一致。
   - **展开更多（`再显示 N 项`）**：`L1 (12px)` 或 `L0 (11px)`、`muted-foreground`，与会话名左对齐。

2. **聊天区与输入坞（Chat Workspace & Composer）**
   - 阅读列与输入坞共用 `.chat-content-column`（最大 `48rem`），桌面正文 `13px / 1.62`（跟随 `uiSize`）。
   - 新会话桌面端使用 `.composer-workspace-shell` 一体化圆角外框（`14px`）；工具栏触发器、模型/权限/命令/文件补全菜单统一使用 `L1/L2`（`12–13px`）、控件高 `h-7`/`h-8`；附件卡片保持单行 `h-8`。

3. **弹窗与浮层（Dialogs, Popovers & Menus）** — _完整契约见 [overlays-dialogs.md](.impeccable/surfaces/overlays-dialogs.md)_
   - **确认型小弹窗**（删除会话、移除项目、撤回消息、删除定时任务、清理存储等）：宽 `max-w-[400px]`、内边距 `p-5`（`20px`）、区块间距 `gap-3`（`12px`）；`DialogTitle` 使用 **`L3 (14.5px / 600)`**、`DialogDescription` 使用 **`L1 (12px / muted-foreground / leading-relaxed)`**；被操作目标对象（会话名/路径）用独立浅底块或清晰单行 **`L2 (13px / foreground)`** 展示；底部按钮统一 **`h-8`（`32px`）**、`px-3.5`、`L1–L2 (12–12.5px)`，不再使用 `h-9` 网页大按钮。
   - **表单与配置弹窗**（新建任务、SSH、项目配置等）：宽 `max-w-md`（`448px`）至 `max-w-lg`（`512px`）、`p-5`、`L3` 标题 + `L1` 字段标签 + `h-8` 输入/选择控件 + `h-8` 底部按钮。
   - **详情与快捷搜索弹窗**（会话/项目详情、会话搜索、文件快开）：宽 `max-w-md` 至 `max-w-xl`，只读键值行统一 `L1` 标签配 `L2` 值（`tabular-nums` 用于时间/计数/ID）。
   - **Popover 与菜单**（Dropdown / ContextMenu / Select / 工具 Popover）：菜单类 `p-1`、行 `min-h-7` + `L1 (12px)` + 图标 `12–13px`（`size-3` / `size-[13px]`、`strokeWidth 1.5–1.6`）；信息/表单型 Popover `p-3`–`p-4`、标题 `L2 (13px / 500)`、正文与说明 `L1 (12px)`。

4. **一级功能页与设置弹框（Schedules / Plugins / Assets / Settings）**
   - **一级功能页**：内容列宽居中收敛在 `max-w-3xl`（`768px`；宽列表/表格页上限 `max-w-4xl`），顶部预留 `28–32px` 呼吸留白，不贴顶、不铺满整屏。页头左 **`L4 (18px / 600)`**、右 `h-8` + `L1 (12px)` 操作按钮；提示条与引导卡 `px-4 py-3`（卡片 `p-4`）、主文案 `L2 (13px)` + 副说明 `L1 (12px)`；空态轻量化（上距 `mt-10`、`L3 14.5px / 500` 标题 + `L1 12px` 限宽 `max-w-md` 说明，不堆大图标）。
   - **设置弹框**：左目录分组头 `L0 (11px)` + 导航项 `L2 (13px)`；右主区页头 `L4 (18px)` + `L1 (12px)` 说明、`SettingsGroup` 标题 `L3 (14.5px)`、`SettingsRow` 主标题 `L2 (13px)` + 副说明 `L1 (12px)`，表单控件桌面默认 `h-8`。

5. **右侧工作台面板与移动端隔离（Workbench Panels & Mobile Web）**
   - **右侧工作台面板**：面板头 `h-10 px-3`、`L1` 标题与 Tab（`12px`），列表主项 `L2 (13px)`、元信息/次要操作 `L1 (12px)`、微标 `L0 (11px)`；侧边临时聊天沿用 `.chat-surface.composer-dock` 与主聊同宽约束。
   - **独立 Web 移动端（`[data-mobile-web]`）**：全宽 `px-4`、可见输入控件强制 `font-size: 16px` 防 iOS 自动缩放、按钮 `>= 36px`、列表行 `>= 44px`；桌面 `h-8` 紧凑高度绝不得覆写移动端触控热区。

- **真实视觉间距「单一责任人（Single-Owner）」法则**：
  - 边界实算 = `父单侧 padding + 子同侧 margin + 透明内壳 padding`；兄弟实算 = `前项下 margin/padding + 父 gap/space-y + 后项上 margin/padding + Half-Leading`。
  - **外边距唯一责任人**：视图滚动容器独占四周 `padding`，子页面/子面板根节点一律 `p-0 m-0`，禁止外壳与子页重复叠加 `space-y-*` 或 `p-*`。
  - **兄弟间距唯一责任人**：同级块只由父级 `flex/grid + gap-*`（次选 `space-y-*`）声明，子项禁止自带外围 `mt-*`/`mb-*`/`py-*`。
  - **复合卡片不双壳**：单壳 `Card (p-4 flex flex-col gap-4)` + 子区 `p-0`，或分割线满宽 `Card (p-0 divide-y)` + 子行 `px-4 py-3`；`CardContent`/`CardFooter` 仅在紧邻 `data-slot="card-header"`（及 `card-content`）时消去 `pt-0`，独立渲染保持 `p-4`。
  - **Half-Leading 光学留白**：`14px/1.5` 上下各带 `3.5px`、`13px/1.62` 各 `~4px`、`12px/1.4` 各 `2.4px`。大标题须用 `leading-tight`（`1.25`）；单行高密度卡片内主副文案用 `gap-1`（`4px`）即可得 `~8–9px` 真实光学距。
- **独立 Web 移动端隔离**：`packages/app-ui/src/layout/use-mobile-web.ts` 仅在 `!nativeWindow && (max-width: 767px)` 时挂载 `[data-mobile-web]`；Electron Desktop 缩窄窗口绝不进入移动端布局。移动端顶栏 `min-h-[52px]` 并适配 `env(safe-area-inset-top)`，聊天列铺满并留 `16px` 内边距；具体交互边界见 [docs/mobile-web.md](docs/mobile-web.md)。
- **滚动条**：全局 `5px` 极细药丸滑块（无轨道与箭头），默认隐藏，指针移入 `150ms` 淡入，移出停留 `1000ms` 后 `240ms` 淡出（`packages/app-ui/src/layout/use-scrollbar-visibility.ts`）。

## Elevation & Depth

- **The Matte Layering Rule.** 深度主要靠底色阶梯（`background` → `surface` → `elevated`）与极细分割线（`--surface-hairline`）表达，而非厚重投影。暗色下 `.content-frame` 边框透明，浅色下启用 `1px var(--surface-hairline)`。
- **The Soft Composer Focus Rule.** 主聊天输入框、新会话一体化外框（`.composer-workspace-shell`）、侧边聊天与 Swarm 发帖框聚焦时统一使用柔和语义 Token：`--composer-background-focus`、`--composer-focus-border`（等同 `--border`）、`--composer-focus-shadow` 与 `--composer-shell-focus-shadow`（极微内高光 + 浅色 2px 微影），不再施加刺眼的 `--ring` 边框。拖拽文件悬停保留 `0 0 0 2px color-mix(in srgb, var(--primary) 40%, transparent)` 提示。
- **浮层与毛玻璃边界**：
  - 侧栏默认不透明无模糊（`.appearance-sidebar` `backdrop-filter: none; border-right: none !important`）；仅当用户开启 `translucentSidebar`（`data-translucent-sidebar="true"`）时启用 `opacity * 65%` + `backdrop-filter: blur(16px)`。
  - 遮罩与悬浮工具条克制使用模糊：Dialog 遮罩 `bg-black/60 backdrop-blur-xs`、设置弹框遮罩 `bg-black/45 backdrop-blur-[3px]`、移动抽屉/Sheet `bg-black/50 backdrop-blur-[1px]`、浮动查找栏 `bg-popover/95 backdrop-blur-sm`、移动顶栏 `bg-background/92 backdrop-blur-xs`。
- **投影阶梯**：基础控件 `shadow-xs` / `shadow-sm`；Popover / Dropdown / ContextMenu / Select / Dialog `shadow-xl`；设置弹框 `shadow-2xl`；拖拽中的 Tab 或侧栏列表项使用 `0 6px 18px rgba(0, 0, 0, 0.34)`（浅色 `0.14`）配合 `1px` primary/border 混合描边。
- **主题背景层**：当配置 `background` 时，`.theme-app` / `.theme-workspace` / `.appearance-sidebar` 通过 `isolation: isolate` 与 `::before` 伪元素叠加包内壁纸、`overlay` 遮色、`opacity`（`0–1`）和 `blur`（`0–32px`）。

## Shapes

- **圆角比例**：基准 `--radius: 0.5rem`（`8px`，主题可调 `0–24px`，`--theme-radius-scale = radius / 8`）；衍生 `--radius-small`（`0.875x`，`7px`）、`--radius-large`（`1.5x`，`12px`）以及 Tailwind `xs` `0.25x` → `4xl` `4x`。
- **固定形态签名**：
  - 桌面主内容框 `.content-frame`：`rounded-xl`；设置弹框（宽屏）：`rounded-2xl`（窄屏全屏无圆角）。
  - 桌面新会话一体化输入外框 `.composer-workspace-shell`：`14px`。
  - 附件卡片与缩略图：`h-8`（`32px`）单行高度、`rounded-[7px]`；12 类彩色扩展名徽章 `17px` 高、`rounded-[4px]`、`8.5px / 700` 全大写白字。
  - 文件引用药丸 `.composer-file-ref-pill`：`rounded-[6px]`、`12.5px / 500`，底色与描边由 `--chat-token-resource` 按 `11%` / `24%` 混合。
  - 移动用户气泡：`rounded-[20px]`、右上 `6px`；Badge、Switch、Slider、发送钮与移动设置控件：`9999px` 药丸/圆形。
- **品牌图标与头像**：
  - `.brand-mark`（`packages/ui/src/brand-mark.css`、`packages/ui/src/components/brand-mark.tsx`）随 `[data-appearance='light']` 切换 `packages/ui/src/assets/files/brand/pi-dev-dark-128x128.png` 与 `packages/ui/src/assets/files/brand/pi-dev-light-128x128.png`（默认 `24px`；启动与欢迎态 `56px`；切换加载 `36px`）。
  - `AgentAvatar`（`packages/ui/src/components/agent-avatar.tsx`）提供 20 个预设职责场景，未匹配时按 FNV-1a 回退至前 8 张。
- **纯圆角图像缩略图**：正文图片、图像链接与用户/助手附件图片只渲染纯圆角图像（`rounded-xl border border-border/75`），分 4 档尺寸（`default`、`gallery`、`attachment`、`attachment-compact`），不加外层卡片底色、文件名文字或“查看图像”折叠；仅 Agent Loop 工作过程图片保留 `ImageDisclosure` 折叠入口（`packages/conversation/src/ui/chat/content/message-image.tsx`、`packages/conversation/src/ui/chat/content/attachment-preview.tsx`）。

## Components

所有基础交互优先复用 `@pi-meme/ui` 原语，图标统一遵循文件图标用 `FileIcon`（`packages/ui/src/components/file-icon.tsx`）、其余用 `lucide-react`。

### 图文同重契约（Icon-Text Optical Parity）

桌面端常规字重为 `400`，若同行图标继续沿用 `size-4`（`16px`）或 `lucide-react` 默认 `strokeWidth={2}`，会导致图标视觉高度和笔画重量明显压过同行文字，产生“头重脚轻”的割裂感。全仓图标必须按同行字阶联动：

| 同行字阶                          | 图标目标尺寸                          | `lucide-react` 描边 (`strokeWidth`) | 典型场景                                      |
| --------------------------------- | ------------------------------------- | ----------------------------------- | --------------------------------------------- |
| **L0 (11px)** 分组头 / 微标       | `12px`（`size-3`）                    | `1.5–1.6`                           | 侧栏分组头右侧操作图标（`⋮`、筛选）、徽章内标 |
| **L1 (12px)** 项目 / 菜单 / 紧凑  | `12–13px`（`size-3` / `size-[13px]`） | `1.5–1.6`                           | 项目行文件夹与右侧 `⋮`/`+`、菜单项、紧凑按钮  |
| **L2 (13px)** 主导航 / 常规 / 项  | `14px`（`size-3.5`）                  | `1.75`                              | 一级导航、常规 `h-8` 按钮、列表主项           |
| **L3 / L4 (14.5–18px)** 标题/大钮 | `15–16px`（`size-4`）                 | `1.75`                              | 弹窗标题图标、页面级标题或 `lg` 大操作钮      |

- **亮度与交互态同步**：图标默认继承同行文字颜色（或至多再退 `10%` 亮度）；hover、选中、聚焦与禁用态必须随同行文字同步变化。
- **首尾辅助图标同阶**：同一行左侧引导图标（如文件夹图标）与右侧辅助操作图标（如 `⋮`、`+`、筛选）保持相同的尺寸与描边阶梯，不在同一行混用一大一小两套图标。

- **基础原语（`packages/ui/src/components/ui/`）**：
  以下列出目标桌面紧凑契约（`h-8` + Chrome 5 档字阶）；与当前源码尚存差距的项见 [已知代码偏差与待收敛项](#已知代码偏差与待收敛项)。
  - `button.tsx`：6 变体（`default` / `destructive` / `outline` / `secondary` / `ghost` / `link`），目标桌面尺寸 `default h-8`（`px-3 text-chrome-base`，配 `size-3.5` 图标）/ `sm h-7`（`px-2.5 text-chrome-sm`，配 `size-3` 图标）/ `xs h-6`（`px-2 text-chrome-xs`，配 `size-3` 图标）/ `lg h-9`（配 `size-4` 图标）/ `icon size-7–8` / `icon-sm size-6–7`，不再全局写死 `[&_svg]:size-4`，按压 `active:scale-[0.98]`；移动端保持 `>= 36px` 热区。
  - `input.tsx` / `textarea.tsx`：目标桌面 `input` `h-8` + `L2 (13px)`（`textarea` `min-h-[60px] resize-none` + `L2`），`rounded-lg border-border bg-background`，聚焦 `ring-2 ring-ring/20`，校验失败切 `destructive`；移动端强制 `16px`。
  - `card.tsx`：外框 `Card` 无内置内边距（`rounded-xl border-border bg-card shadow-sm`）；内边距 `p-4` 由 `CardHeader`（`gap-2 p-4`）、`CardContent` 与 `CardFooter` 各自承担，后两者通过 `data-slot` 相邻选择器仅在紧跟 `CardHeader`（或 `CardContent`）时 `pt-0`，独立渲染不塌陷。`CardTitle` 对齐 `L3`/`L2`，`CardDescription` 对齐 `L1`。
  - `badge.tsx`：`rounded-full px-2 py-0.5 text-chrome-xs font-semibold`（含 `success` / `warning` 变体；垂直 `2px` 属微尺寸徽章光学豁免）。
  - `popover.tsx`：`rounded-xl`/`rounded-2xl border-border/80 bg-popover shadow-lg/xl`，内容型 `p-3–p-4`、菜单型 `p-1`，`sideOffset=6–8`，`duration-150`。所有 Popover 显式指定展开方向，关闭动画结束前保留虚拟锚点。
  - `dialog.tsx`：`rounded-xl border-border bg-card shadow-xl`，目标默认 `p-5 gap-3 max-h-[calc(100vh-4rem)]`（确认型 `max-w-[400px]`、表单/详情型 `max-w-md`–`max-w-lg`），`duration-200`，内置嵌套弹窗焦点恢复；`DialogHeader` 用 `gap-1.5–2` 与固定 `.ui-clear-end-close` 避让右上角关闭钮，`DialogTitle` 目标 `L3 (14.5px / 600)`、`DialogDescription` 目标 `L1 (12px)`，`DialogFooter` 用 `gap-2` 配 `h-8` 按钮。
  - `dropdown-menu.tsx` / `context-menu.tsx`：`min-w-48 rounded-xl border-border bg-popover p-1 shadow-xl`，菜单项 `min-h-7 rounded-lg px-2 py-1 text-chrome-sm`（`DropdownMenuRadioItem` 用固定 `.ui-clear-end-indicator` 与 `right-2` 指示器），图标 `12–13px`（`size-3` / `size-[13px]`、`strokeWidth 1.5–1.6`）。
  - `select.tsx`：目标触发器 `h-8 rounded-lg text-chrome-base`，弹层 `rounded-xl p-1 shadow-xl`，`SelectLabel` `px-2 py-1 text-chrome-xs`、`SelectGroup` 相邻顶距 `mt-2`，`SelectItem` 用 Flex 尾置勾选槽与 `min-h-7 px-2 py-1 text-chrome-sm`（与 `SelectLabel` 左缘对齐），`SelectSeparator` 用 `.ui-bleed-x-1` 随 `p-1` 等比贴合边缘。
  - `switch.tsx`：`h-6 w-11 rounded-full`，白色圆形拇指 `size-5`。
  - `slider.tsx`：透明原生 `<input type="range">` 承载键盘/无障碍/命中，视觉层渲染 `8px` 凹槽、`primary` 渐变填充与 `16px` 滑块（Swarm 时间线收紧为 `4px / 12px`）。
  - `scroll-area.tsx`、`separator.tsx`、`collapsible.tsx`（`CollapsibleSection` 支持 `panel` / `inline`，含 `onInvalidCapture` 自动展开校验错误项，标题 `L2` / 说明 `L1`）、`form-field.tsx`（标签 `L1`、间距 `gap-1.5–2`）。
- **动效与状态组件（`packages/ui/src/components/`）**：
  - `fade-content.tsx`（`.ui-content-enter`，`180ms` `opacity 0.65 → 1`，不平移）
  - `crossfade-text.tsx`（`180ms` 同格交叉淡入，`reserve` 预留宽度）
  - `reveal-content.tsx`（`240ms` `grid-rows-[0fr] → [1fr]` 常驻容器展开，隐藏态设 `inert` + `aria-hidden`）
  - `bento-skeleton.tsx`（`rounded-2xl` + `2.2s` 扫光）
  - `skill-origin-badge.tsx`（`text-[0.625rem]` outline 徽章 + 软链接图标）
- **核心业务复合件**：
  - 壳层与导航：`PageHeader`、`WorkspaceSidebar`、`WorkspacePanels`、`WorkspaceContent`、`MobileChatShell`。
  - 输入区：`composer.css` + `composer-attachments.tsx` + `attachment-display.ts`；可选默认关闭的 `composer-snowfall.tsx`（30fps Canvas 顶边积雪 + 25s 冰霜渐显，标记 `pointer-events-none aria-hidden="true"`）。
  - 设置弹框：`packages/app-ui/src/settings/settings-page.tsx`（`660px` 容器查询切双栏，`clamp(45rem,84vw,68rem)` × `clamp(32rem,84dvh,52rem)`）。
  - 工作台与 Swarm：`file-tab-bar.tsx`、`file-selection-menu.tsx`（Portal 至 `document.body`）、`file-find-bar.tsx`（自适应防抖 `40ms / 140ms`）、`swarm-members.tsx`、`swarm-panel.css`、`swarm-graphs.css`。

### 动效节奏与无障碍基线

- 统一缓动：`cubic-bezier(0.22, 1, 0.36, 1)`。完整时长表与切换规则见 [docs/ui-experience.md](docs/ui-experience.md)。
- 关键数值：导航悬停 `120ms`、选中底色 `160ms`、内容淡入/文本交叉淡入 `180ms`、拖拽 FLIP `200ms`（落位 `190ms`、detent `160ms`、sheen `260–280ms`）、异步展开 `240ms`、加载延迟 `.ui-loading-delayed`（延迟 `160ms` + `120ms` 淡入）、左右栏开合 `280ms`、会话就绪 `200ms`（最多上移 `6px`）、新会话品牌图标微倾 `280ms`。
- 双层减少动态效果：`packages/ui/src/lib/use-reduced-motion.ts` 同时监听 `:root[data-reduced-motion]` 与 `prefers-reduced-motion: reduce`；`packages/ui/src/tokens.css` 全局守卫在开启时静默所有动画、过渡与平滑滚动，拖拽重排降级为插入指示线。
- 隐藏/退场区域设置 `inert` 与 `aria-hidden`；等待区设 `aria-busy`、状态提示用 `role="status"`；拖拽排序提供 `aria-live="polite"` 与键盘重排。

## Do's and Don'ts

### Do:

- **Do** 在点击后立即更新选中态或等待反馈，数据就绪后立即展示，不为动画增加固定等待。
- **Do** 通过保留实例和 DOM 维护草稿、输入、滚动位置与工具面板状态，必要时监听目标变化重播局部动效。
- **Do** 对主聊天、新会话外框、侧聊与 Swarm 输入框统一使用柔和的 `--composer-focus-*` 语义 Token。
- **Do** 为所有 Popover 显式指定展开方向，并在关闭动画结束前保留虚拟 Anchor；为图标按钮提供明确 `aria-label`。
- **Do** 在正文图片、图像链接与用户/助手附件中只渲染纯圆角缩略图，仅对 Agent 过程图保留折叠入口。
- **Do** 将独立 Web 移动端样式严格收口在 `[data-mobile-web]` 与 `!nativeWindow` 下，防止影响 Electron 桌面端。
- **Do** 在桌面端遵循「内容为主、容器退后」：侧栏保持会话名（`L2 13px / foreground`）> 项目名（`L1 12px / regular / muted`）= 右侧相对时间（`L1 12px / tabular-nums / muted`）。
- **Do** 为所有 Portal 浮层与基础原语消费带上限阻尼的 `--text-chrome-*` 字阶；确认弹窗保持紧凑宽度（`max-w-[400px]`）与 `L3/L1/L2` 字阶及 `h-8` 底部按钮。
- **Do** 在桌面端遵循「图文同重」：图标尺寸按同行字阶联动（`L0 → 12px`、`L1 → 12–13px`、`L2 → 14px`、`L3/L4 → 15–16px`），描边收敛至 `strokeWidth 1.5–1.75`，并与同行文字保持颜色与 hover/选中态同步。
- **Do** 将一级功能页内容居中收束至 `max-w-3xl`（宽表上限 `max-w-4xl`），顶部预留 `28–32px` 呼吸留白，靠留白和亮度分层而非粗体边框。
- **Do** 复用 `cubic-bezier(0.22, 1, 0.36, 1)`、`opacity` 与 `transform`，并同步验证 `data-reduced-motion` 与浅/深双主题。

### Don't:

- **Don't** 在侧栏给项目名加 `font-semibold` 或高对比前景压过会话列表，或在确认弹窗中使用 `text-lg` 标题与 `h-9` 网页大按钮。
- **Don't** 在 `12–13px` 按钮、菜单项或列表行内沿用通用 `[&_svg]:size-4`（`16px`），或放任图标视觉高度超出同行字身、描边过粗抢戏造成头重脚轻。
- **Don't** 在常规桌面 UI 中裸写 `text-[11px]`–`text-[15px]`，或依赖挂载于 `body` 下未阻尼的全局 `rem` 缩放。
- **Don't** 把一级功能页（定时任务、插件、资料空间）的提示条与卡片横向拉满整块宽屏，或在空态堆砌巨型图标。
- **Don't** 在平级菜单切换时使用左右滑动暗示前进/后退，或在父子层同时叠加入场动画。
- **Don't** 为重播动画给整个业务树或输入框更换 `key` 导致重新挂载。
- **Don't** 对整页使用 `transition: all`、模糊或大幅缩放，也不要添加弹跳、连环错峰入场或无意义的循环装饰动画。
- **Don't** 在快速响应时闪出转圈（首次无数据的等待图标应走 `160ms` 延迟），或用失败态留下永久骨架屏。
- **Don't** 在主输入框与 Swarm 输入框聚焦态上使用刺眼的 `--ring` 硬边框。
- **Don't** 在主题 JSON 或插件资源中放行任意 CSS、外部 URL 或脚本。
- **Don't** 将桌面缩窄窗口误切到移动端精简模式，或在密度缩放中压缩图标、控件高度、侧栏宽度与 Swarm 安全底部留白。

## Where it lives

本文件仅维护视觉设计系统与 Token 契约；产品事实见 [PRODUCT.md](PRODUCT.md)，交互状态与动效接入规范见 [docs/ui-experience.md](docs/ui-experience.md)，移动端细节见 [docs/mobile-web.md](docs/mobile-web.md)，外观配置与主题导入见 [docs/configuration.md](docs/configuration.md)，包边界与开发约定见 [docs/development.md](docs/development.md)。页面级设计简报位于 `.impeccable/surfaces/`（含 [chat-workspace.md](.impeccable/surfaces/chat-workspace.md)、[overlays-dialogs.md](.impeccable/surfaces/overlays-dialogs.md)、[settings-dialog.md](.impeccable/surfaces/settings-dialog.md)、[workbench-panels.md](.impeccable/surfaces/workbench-panels.md)、[mobile-web.md](.impeccable/surfaces/mobile-web.md)）。

### 规范源码入口

- Token 与全局样式：`packages/ui/src/tokens.css`、`packages/ui/src/brand-mark.css`、`packages/app-ui/src/global.css`
- 主题与外观配置：`packages/config/src/shared/settings/themes.ts`、`packages/config/src/shared/settings/appearance.ts`、`packages/config/src/ui/settings/theme/apply.ts`、`packages/config/src/ui/settings/browser-fonts.ts`、`packages/contracts/src/settings.ts`、`packages/ui/src/lib/syntax-themes.ts`
- 外观与动效 Hook：`packages/ui/src/lib/use-app-appearance.ts`、`packages/ui/src/lib/use-reduced-motion.ts`、`packages/ui/src/lib/use-reorderable-tabs.ts`、`packages/ui/src/lib/use-reorderable-list.ts`、`packages/app-ui/src/layout/use-navigation-motion.ts`、`packages/app-ui/src/layout/use-scrollbar-visibility.ts`、`packages/app-ui/src/layout/pane-motion.ts`
- UI 原语与品牌组件：`packages/ui/src/components/ui/button.tsx`、`packages/ui/src/components/ui/input.tsx`、`packages/ui/src/components/ui/textarea.tsx`、`packages/ui/src/components/ui/card.tsx`、`packages/ui/src/components/ui/badge.tsx`、`packages/ui/src/components/ui/popover.tsx`、`packages/ui/src/components/ui/dialog.tsx`、`packages/ui/src/components/ui/dropdown-menu.tsx`、`packages/ui/src/components/ui/context-menu.tsx`、`packages/ui/src/components/ui/select.tsx`、`packages/ui/src/components/ui/switch.tsx`、`packages/ui/src/components/ui/slider.tsx`、`packages/ui/src/components/ui/scroll-area.tsx`、`packages/ui/src/components/ui/separator.tsx`、`packages/ui/src/components/ui/collapsible.tsx`、`packages/ui/src/components/ui/form-field.tsx`、`packages/ui/src/components/brand-mark.tsx`、`packages/ui/src/components/fade-content.tsx`、`packages/ui/src/components/crossfade-text.tsx`、`packages/ui/src/components/reveal-content.tsx`、`packages/ui/src/components/bento-skeleton.tsx`、`packages/ui/src/components/agent-avatar.tsx`、`packages/ui/src/components/skill-origin-badge.tsx`
- 壳层、设置与移动端：`packages/app-ui/src/app.tsx`、`packages/app-ui/src/layout/page-header.tsx`、`packages/app-ui/src/layout/workspace-sidebar.tsx`、`packages/app-ui/src/layout/workspace-panels.tsx`、`packages/app-ui/src/layout/workspace-content.tsx`、`packages/app-ui/src/layout/use-sidebar-layout.ts`、`packages/app-ui/src/layout/use-mobile-web.ts`、`packages/app-ui/src/layout/resize-handle.tsx`、`packages/app-ui/src/layout/mobile-chat-shell.tsx`、`packages/app-ui/src/settings/settings-page.tsx`、`packages/app-ui/src/settings/settings-page.css`
- 对话、输入框与图像：`packages/conversation/src/ui/chat/composer/composer.css`、`packages/conversation/src/ui/chat/composer/composer-attachments.tsx`、`packages/conversation/src/ui/chat/composer/attachment-display.ts`、`packages/conversation/src/ui/chat/composer/composer-snowfall.tsx`、`packages/conversation/src/ui/chat/content/markdown.css`、`packages/conversation/src/ui/chat/content/markdown-cjk.ts`、`packages/conversation/src/ui/chat/content/message-image.tsx`、`packages/conversation/src/ui/chat/content/attachment-preview.tsx`、`packages/conversation/src/ui/interaction/user-input-panel.css`
- 工作台与 Swarm：`packages/workbench-tools/src/ui/file-directory/files.css`、`packages/workbench-tools/src/ui/file-directory/file-tab-bar.tsx`、`packages/workbench-tools/src/ui/file-directory/file-selection-menu.tsx`、`packages/workbench-tools/src/ui/file-directory/file-find-bar.tsx`、`packages/app-ui/src/panels/swarm-panel.css`、`packages/app-ui/src/panels/swarm-graphs.css`、`packages/app-ui/src/panels/swarm-members.tsx`、`packages/config/src/ui/models/model-picker-popover.css`、`packages/config/src/ui/context-window/context-window.css`

### 已知代码偏差与待收敛项

以下问题为核对源码后记录的存量偏差与本轮新规范待落地项，本轮仅修订设计文档，尚未改动业务代码：

#### 存量偏差（待顺带修复）

1. **`.dark` / Tailwind `dark:` 变体与 `data-appearance` 漂移**：应用只写入 `:root[data-appearance='dark'|'light']`，不挂 `.dark` class 且未声明 `@custom-variant dark`；但 `packages/workbench-tools/src/ui/file-directory/files.css`（L1132）使用 `.dark` 覆写变量，`packages/ui/src/components/ui/badge.tsx`（L15-16）、`packages/ui/src/components/bento-skeleton.tsx`（L24）与 `packages/app-ui/src/settings/plugin-page.tsx`（L379、L703）使用 Tailwind `dark:` 变体。
2. **雪花装饰动效未联动减少动态效果**：`packages/conversation/src/ui/chat/composer/composer-snowfall.tsx` 尚未接入 `data-reduced-motion`（仅按开关与可见性启停）。

#### 新字阶与布局契约待收敛清单

1. **Token 与 `@theme` 补齐**：`packages/ui/src/tokens.css` 与 `packages/app-ui/src/global.css` 需补齐 `--text-chrome-page` / `--text-chrome-title`，将 `--text-chrome-base` 默认对齐 `13px`，并暴露短语义工具类（`text-chrome-*`）。
2. **`packages/ui/src/components/ui/` 原语收口**：`dialog.tsx`（当前默认 `text-lg` / `text-sm` / `p-6` / `max-w-lg`）、`button.tsx`（当前默认 `h-9 text-sm` 且写死 `[&_svg]:size-4`）、`input.tsx` / `textarea.tsx`（当前 `h-9 text-sm`）、`select.tsx` 触发器（当前 `h-9 text-sm`）、`dropdown-menu.tsx` / `context-menu.tsx`（当前图标 `size-3.5`）、`popover.tsx`、`card.tsx`、`form-field.tsx`、`collapsible.tsx` 需按本规范收敛到 Chrome 5 档字阶、图文同重图标阶梯（含 `lucide-react` `strokeWidth 1.5–1.75`）与桌面 `h-8` 控件高度。
3. **侧栏层级反转与图文同重收敛**：`packages/conversation/src/ui/workspace/sidebar/project-item.tsx`（当前 `font-semibold text-foreground/90`、图标 `size-3.5`）需去掉加粗、降为 `L1 (12px)` 柔灰，并将文件夹与右侧操作图标收敛为 `12–13px`（同步 hover）；分组头右侧图标收敛为 `12px`；`packages/conversation/src/ui/workspace/sidebar/session-item.tsx` 需升为 `L2 (13px)` 主前景色 + 左缩进 + `min-h-[30px]`，右侧相对时间对齐 `L1 (12px)`。
4. **全仓业务表面收敛**：44 个使用 `DialogContent` 的文件（含 `packages/conversation/src/ui/workspace/sidebar/sidebar-menus.tsx` 的「永久删除会话」等确认弹窗与 `packages/app-ui/src/layout/confirm-dialog.tsx`）、22 个 `PopoverContent`、一级功能页（如 `packages/automation/src/ui/schedules/schedules-page.tsx`、`packages/app-ui/src/settings/plugin-page.tsx`、设置弹框）以及全仓 408 处裸写 `text-[...]` 待分批盘点收敛。
