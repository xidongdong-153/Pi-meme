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
    fontSize: 28px
    fontWeight: 600
    lineHeight: 1.25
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
    typography: '{typography.sans}'
    rounded: '{rounded.md}'
    height: 36px
    padding: '8px 16px'
  button-secondary:
    backgroundColor: '{colors.slate-elevated}'
    textColor: '{colors.mist-ink}'
    typography: '{typography.sans}'
    rounded: '{rounded.md}'
    height: 36px
    padding: '8px 16px'
  button-ghost:
    backgroundColor: transparent
    textColor: '{colors.muted-slate}'
    typography: '{typography.sans}'
    rounded: '{rounded.md}'
    height: 28px
    padding: '0 8px'
  button-destructive:
    backgroundColor: '{colors.rose-error}'
    textColor: '{colors.obsidian-canvas}'
    typography: '{typography.sans}'
    rounded: '{rounded.md}'
    height: 36px
    padding: '8px 16px'
  composer-shell:
    backgroundColor: '{colors.ink-surface}'
    textColor: '{colors.mist-ink}'
    typography: '{typography.chat-body}'
    rounded: '{rounded.shell}'
  badge-default:
    backgroundColor: '{colors.teal-accent}'
    textColor: '{colors.obsidian-canvas}'
    typography: '{typography.small}'
    rounded: '{rounded.pill}'
    padding: '2px 10px'
  popover-surface:
    backgroundColor: '{colors.ink-surface}'
    textColor: '{colors.mist-ink}'
    typography: '{typography.sans}'
    rounded: '{rounded.popover}'
    padding: 16px
    width: 288px
  tab-item:
    backgroundColor: transparent
    textColor: '{colors.muted-slate}'
    typography: '{typography.small}'
    rounded: '{rounded.md}'
    padding: '0 10px'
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

- **默认字体族**（`packages/ui/src/tokens.css` 与 `packages/config/src/shared/settings/themes.ts`）：
  - UI / 正文（`--font-ui`、`--font-sans`、`--font-content`）：`-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif`（由操作系统回退 CJK 字形）。
  - 等宽 / 代码（`--font-code`、`--font-mono`）：`ui-monospace, SFMono-Regular, Menlo, monospace`。用户可在外观设置中自行选择已安装字体（`packages/config/src/ui/settings/browser-fonts.ts` 收录了 `JetBrains Mono` 等浏览器候选名）。
  - 根渲染设置：`font-synthesis: none`、`-webkit-font-smoothing: antialiased`。`fontStyles` 按 `ui` / `content` / `code` 三个角色映射到 `weight: 400 | 700` 与 `style: normal | italic`。
- **动态缩放与 `.chat-surface` 阶梯**（`packages/config/src/ui/settings/theme/apply.ts`、`packages/app-ui/src/global.css`）：
  - 默认 `uiSize: 14`（允许整数 `12–20`），运行时设 `root.style.fontSize = (16 * uiSize) / 14 + 'px'` 并写入 `--text-ui`。
  - 默认 `codeSize: 13`（允许整数 `10–24`），`.chat-surface` 内代码收敛为 `max(11.5px, calc(var(--code-size) - 1px))`。
  - 桌面聊天区 `.chat-surface` 与 `.composer-dock` 使用 `--chat-body-size: max(12px, calc(var(--text-ui) - 1px))`（14px UI 下正文为 `13px`）、`--text-xs: max(11px, 0.75rem)`、`--conversation-line-height: 1.62`、`--conversation-block-gap: 0.85em`。
- **Markdown 排版**：
  - 对话区（`packages/conversation/src/ui/chat/content/markdown.css`）：h1 `1.45em / 650 / -0.02em / 1.3`，h2 `1.22em / 620 / -0.015em / 1.35`，h3 `1.08em / 600 / -0.01em / 1.4`，h4 `1em / 600 / 1.45`，h5–h6 `0.92em / 550 / 1.45`；段落开启 `hanging-punctuation: first allow-end last`。
  - 文件预览（`packages/workbench-tools/src/ui/file-directory/files.css`）：`max-width: 72ch`、`line-height: 1.75`；h1 `1.65em`、h2 `1.35em`、h3 `1.15em`。
  - Swarm 消息板（`packages/app-ui/src/panels/swarm-panel.css`）：`13px / 1.6`、`--conversation-block-gap: 0.45em`、h1 `1.18em`。
  - CJK 强调修复：`packages/conversation/src/ui/chat/content/markdown-cjk.ts` 使用私有区哨兵 `\uE000` 修正 CommonMark 在中文紧邻标点时 `**` / `*` / `~` 侧翼失效，并将单软换行转为 `<br>`。
- **数字与移动端输入**：编辑器行号、查找计数、上传进度、文件引用行号、上下文窗口指标与分页计数统一使用 `font-variant-numeric: tabular-nums`。独立 Web 移动端 `[data-mobile-web]` 下设置页与文件工作台输入控件强制 `font-size: 16px` 防止 iOS 自动缩放。

## Layout

- **桌面端三栏与完整视图**：
  - 顶栏 `PageHeader`（`packages/app-ui/src/layout/page-header.tsx`）：固定 `h-10`（`40px`），整体标记 `.window-drag`，交互按钮标记 `.no-drag`。macOS 原生窗口预留 **`w-[74px]`** 交通灯留白；右侧栏开关槽 `--right-toggle-slot: 60px`（完整视图 `44px`）。
  - 左侧栏（`packages/app-ui/src/layout/workspace-sidebar.tsx`、`packages/app-ui/src/layout/use-sidebar-layout.ts`）：宽度范围 `200–420px`（默认 `256px`），窗口可用空间不足 `320px` 时自动收起并转为浮层，不挤压正文。
  - 右侧栏（`packages/app-ui/src/layout/workspace-panels.tsx`、`packages/app-ui/src/layout/panel-layout.ts`）：宽度范围 `280–1200px`（默认 `480px`）。已打开工具通过保留机制维持实例与 DOM，隐藏视图不抢焦点。
  - 栏宽拖拽柄 `ResizeHandle`（`packages/app-ui/src/layout/resize-handle.tsx`）：支持指针阻尼拖拽（收起阈值 `56px`，越界阻尼 `0.62` / `0.34`）及键盘 `ArrowLeft` / `ArrowRight` / `Home` / `End`（步进 `16px`）。
  - 阅读列宽：聊天 `.chat-content-column` 为 `min(48rem, calc(100cqw - clamp(2rem, 8cqw, 6rem)))`；Swarm `.swarm-column` 为 `max-width: 54rem`；文件预览正文为 `max-width: 72ch`。
- **间距密度缩放**：`--space-1..6` 为 `4 / 8 / 12 / 16 / 24 / 32px` 乘 `--theme-space-scale`（默认 `1`，范围 `0.5–2`）。`packages/app-ui/src/global.css` 重写了 Tailwind `p-*` / `m-*` / `gap-*` / `space-*` 工具类以乘上密度比例；**密度仅缩放留白，不改变图标尺寸、控件高度与侧栏宽度**。Swarm 列表的悬浮按钮安全底部留白 `.swarm-board-list-padded`（`4.25rem`）显式不受紧凑密度压缩。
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

- **基础原语（`packages/ui/src/components/ui/`）**：
  - `button.tsx`：6 变体（`default` / `destructive` / `outline` / `secondary` / `ghost` / `link`），6 尺寸（`default h-9` / `xs h-7` / `sm h-8` / `lg h-10` / `icon size-8` / `icon-sm size-7`），按压 `active:scale-[0.98]`。
  - `input.tsx` / `textarea.tsx`：`h-9`（`textarea` `min-h-[60px] resize-none`），`rounded-lg border-border bg-background`，聚焦 `ring-2 ring-ring/20`，校验失败切 `destructive`。
  - `card.tsx`：`rounded-xl border-border bg-card shadow-sm`，`p-4`。
  - `badge.tsx`：`rounded-full px-2.5 py-0.5 text-xs font-semibold`（含 `success` / `warning` 变体）。
  - `popover.tsx`：`rounded-2xl border-border/80 bg-popover p-4 shadow-xl`，`sideOffset=8`，`duration-150`。所有 Popover 显式指定展开方向，关闭动画结束前保留虚拟锚点。
  - `dialog.tsx`：`rounded-xl border-border bg-card p-6 shadow-xl`，`max-w-lg max-h-[calc(100vh-4rem)]`，`duration-200`，内置嵌套弹窗焦点恢复。
  - `dropdown-menu.tsx` / `context-menu.tsx`：`min-w-48 rounded-xl border-border bg-popover p-1 shadow-xl`，菜单项 `rounded-md px-2.5 py-2 text-xs`。
  - `select.tsx`：`h-9 rounded-lg`，弹层 `rounded-xl shadow-xl`。
  - `switch.tsx`：`h-6 w-11 rounded-full`，白色圆形拇指 `size-5`。
  - `slider.tsx`：透明原生 `<input type="range">` 承载键盘/无障碍/命中，视觉层渲染 `8px` 凹槽、`primary` 渐变填充与 `16px` 滑块（Swarm 时间线收紧为 `4px / 12px`）。
  - `scroll-area.tsx`、`separator.tsx`、`collapsible.tsx`（`CollapsibleSection` 支持 `panel` / `inline`，含 `onInvalidCapture` 自动展开校验错误项）、`form-field.tsx`。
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
- **Do** 复用 `cubic-bezier(0.22, 1, 0.36, 1)`、`opacity` 与 `transform`，并同步验证 `data-reduced-motion` 与浅/深双主题。

### Don't:

- **Don't** 在平级菜单切换时使用左右滑动暗示前进/后退，或在父子层同时叠加入场动画。
- **Don't** 为重播动画给整个业务树或输入框更换 `key` 导致重新挂载。
- **Don't** 对整页使用 `transition: all`、模糊或大幅缩放，也不要添加弹跳、连环错峰入场或无意义的循环装饰动画。
- **Don't** 在快速响应时闪出转圈（首次无数据的等待图标应走 `160ms` 延迟），或用失败态留下永久骨架屏。
- **Don't** 在主输入框与 Swarm 输入框聚焦态上使用刺眼的 `--ring` 硬边框。
- **Don't** 在主题 JSON 或插件资源中放行任意 CSS、外部 URL 或脚本。
- **Don't** 将桌面缩窄窗口误切到移动端精简模式，或在密度缩放中压缩图标、控件高度、侧栏宽度与 Swarm 安全底部留白。

## Where it lives

本文件仅维护视觉设计系统与 Token 契约；产品事实见 [PRODUCT.md](PRODUCT.md)，交互状态与动效接入规范见 [docs/ui-experience.md](docs/ui-experience.md)，移动端细节见 [docs/mobile-web.md](docs/mobile-web.md)，外观配置与主题导入见 [docs/configuration.md](docs/configuration.md)，包边界与开发约定见 [docs/development.md](docs/development.md)。页面级设计简报位于 `.impeccable/surfaces/`。

### 规范源码入口

- Token 与全局样式：`packages/ui/src/tokens.css`、`packages/ui/src/brand-mark.css`、`packages/app-ui/src/global.css`
- 主题与外观配置：`packages/config/src/shared/settings/themes.ts`、`packages/config/src/shared/settings/appearance.ts`、`packages/config/src/ui/settings/theme/apply.ts`、`packages/config/src/ui/settings/browser-fonts.ts`、`packages/contracts/src/settings.ts`、`packages/ui/src/lib/syntax-themes.ts`
- 外观与动效 Hook：`packages/ui/src/lib/use-app-appearance.ts`、`packages/ui/src/lib/use-reduced-motion.ts`、`packages/ui/src/lib/use-reorderable-tabs.ts`、`packages/ui/src/lib/use-reorderable-list.ts`、`packages/app-ui/src/layout/use-navigation-motion.ts`、`packages/app-ui/src/layout/use-scrollbar-visibility.ts`、`packages/app-ui/src/layout/pane-motion.ts`
- UI 原语与品牌组件：`packages/ui/src/components/ui/button.tsx`、`packages/ui/src/components/ui/input.tsx`、`packages/ui/src/components/ui/textarea.tsx`、`packages/ui/src/components/ui/card.tsx`、`packages/ui/src/components/ui/badge.tsx`、`packages/ui/src/components/ui/popover.tsx`、`packages/ui/src/components/ui/dialog.tsx`、`packages/ui/src/components/ui/dropdown-menu.tsx`、`packages/ui/src/components/ui/context-menu.tsx`、`packages/ui/src/components/ui/select.tsx`、`packages/ui/src/components/ui/switch.tsx`、`packages/ui/src/components/ui/slider.tsx`、`packages/ui/src/components/ui/scroll-area.tsx`、`packages/ui/src/components/ui/separator.tsx`、`packages/ui/src/components/ui/collapsible.tsx`、`packages/ui/src/components/ui/form-field.tsx`、`packages/ui/src/components/brand-mark.tsx`、`packages/ui/src/components/fade-content.tsx`、`packages/ui/src/components/crossfade-text.tsx`、`packages/ui/src/components/reveal-content.tsx`、`packages/ui/src/components/bento-skeleton.tsx`、`packages/ui/src/components/agent-avatar.tsx`、`packages/ui/src/components/skill-origin-badge.tsx`
- 壳层、设置与移动端：`packages/app-ui/src/app.tsx`、`packages/app-ui/src/layout/page-header.tsx`、`packages/app-ui/src/layout/workspace-sidebar.tsx`、`packages/app-ui/src/layout/workspace-panels.tsx`、`packages/app-ui/src/layout/workspace-content.tsx`、`packages/app-ui/src/layout/use-sidebar-layout.ts`、`packages/app-ui/src/layout/use-mobile-web.ts`、`packages/app-ui/src/layout/resize-handle.tsx`、`packages/app-ui/src/layout/mobile-chat-shell.tsx`、`packages/app-ui/src/settings/settings-page.tsx`、`packages/app-ui/src/settings/settings-page.css`
- 对话、输入框与图像：`packages/conversation/src/ui/chat/composer/composer.css`、`packages/conversation/src/ui/chat/composer/composer-attachments.tsx`、`packages/conversation/src/ui/chat/composer/attachment-display.ts`、`packages/conversation/src/ui/chat/composer/composer-snowfall.tsx`、`packages/conversation/src/ui/chat/content/markdown.css`、`packages/conversation/src/ui/chat/content/markdown-cjk.ts`、`packages/conversation/src/ui/chat/content/message-image.tsx`、`packages/conversation/src/ui/chat/content/attachment-preview.tsx`、`packages/conversation/src/ui/interaction/user-input-panel.css`
- 工作台与 Swarm：`packages/workbench-tools/src/ui/file-directory/files.css`、`packages/workbench-tools/src/ui/file-directory/file-tab-bar.tsx`、`packages/workbench-tools/src/ui/file-directory/file-selection-menu.tsx`、`packages/workbench-tools/src/ui/file-directory/file-find-bar.tsx`、`packages/app-ui/src/panels/swarm-panel.css`、`packages/app-ui/src/panels/swarm-graphs.css`、`packages/app-ui/src/panels/swarm-members.tsx`、`packages/config/src/ui/models/model-picker-popover.css`、`packages/config/src/ui/context-window/context-window.css`

### 已知代码偏差（待后续修复）

以下问题为编写本规范时实查到的存量代码差异，尚未改动业务代码：

1. **遗留 `transition-all`（3 处）**：`packages/app-ui/src/shortcuts/shortcut-settings.tsx`（L238）、`packages/conversation/src/ui/chat/composer/composer-toolbar.tsx`（L213）、`packages/conversation/src/ui/chat/conversation/chat-message.tsx`（L125）。
2. **`.dark` / Tailwind `dark:` 变体与 `data-appearance` 漂移**：应用只写入 `:root[data-appearance='dark'|'light']`，不挂 `.dark` class 且未在样式中声明 `@custom-variant dark`；但 `packages/workbench-tools/src/ui/file-directory/files.css`（L1136-1141）使用 `.dark` 覆写 `--file-find-*`，`packages/ui/src/components/ui/badge.tsx`（L15-16）、`packages/ui/src/components/bento-skeleton.tsx`（L24）与 `packages/app-ui/src/settings/plugin-page.tsx`（L379）等处使用 Tailwind `dark:` 变体。
3. **局部交互例外**：`packages/conversation/src/ui/chat/composer/composer-snowfall.tsx` 尚未联动 `data-reduced-motion`（仅按开关与可见性启停）；`packages/conversation/src/ui/interaction/user-input-panel.css`（L188-191）输入框聚焦仍使用 `--ring` 而非柔和 `--composer-focus-*`。
4. **静态回退差值**：`packages/ui/src/tokens.css`（L63）静态回退 `--text-ui: 13px`，而 `packages/config/src/shared/settings/appearance.ts`（L22）默认 `uiSize: 14` 会在运行时覆盖为 `14px`。
