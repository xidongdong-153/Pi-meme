# Headless 环境与 TUI 排除边界

外部插件不再提供浏览器 React UI 入口、外部面板、中央业务页、导航项、消息动作槽或输入框 `beforeSend` 钩子。所有代码插件均运行在 Headless 适配层（[tui-filter.ts](../../../../plugins/core/src/pi/tui-filter.ts)、[adapter.ts](../../../../plugins/core/src/pi/adapter.ts)）下。

## 交互/接管型终端 API（立即报错 fail-fast）

调用以下 API 会立即抛出 `UnsupportedTuiCapabilityError`（阶段 `runtime`）：

- `ctx.ui.custom`
- `ctx.ui.onTerminalInput`
- `ctx.ui.setEditorComponent`
- `ctx.ui.addAutocompleteProvider`

## 被动终端注册方法（默认告警并忽略）

在原生 Pi 扩展加载阶段调用以下方法：

- `pi.registerShortcut`
- `pi.registerMessageRenderer`
- `pi.registerEntryRenderer`
- `pi.registerToolRenderer`
- `pi.registerMarkdownTransformer`

行为取决于 `package.json#piMeme.strictHeadless`：

- `false`（默认）：no-op，记录 `warning` 诊断 `tui-registration-ignored`。
- `true`：立即抛出 `UnsupportedTuiCapabilityError`（阶段 `load`）。

## 装饰型终端 UI API（no-op 并按方法名告警一次）

- `ctx.ui.setFooter`
- `ctx.ui.setHeader`
- `ctx.ui.setWorkingMessage`
- `ctx.ui.setWorkingVisible`
- `ctx.ui.setWorkingIndicator`
- `ctx.ui.setHiddenThinkingLabel`
- `ctx.ui.setToolsExpanded`
- `ctx.ui.setWidget(key, factoryFn)`（函数组件形式）

以上调用记录 `warning` 诊断 `tui-chrome-ignored`（同方法名仅告警一次）。

## 可桥接与只读桩

- 若宿主提供 `HeadlessUiBridge`，以下方法可透传：`select`、`confirm`、`input`、`editor`、`notify`、`setStatus`、`setTitle`、`setEditorText`、`pasteToEditor` 以及字符串数组形式的 `setWidget`。未提供时返回安全默认值或 no-op。
- `ctx.ui.theme` 返回无 ANSI 纯文本桩；`getEditorText` 返回 `''`；`getEditorComponent`/`getTheme` 返回 `undefined`；`getAllThemes` 返回 `[]`；`getToolsExpanded` 返回 `false`；`setTheme` 返回 `{ success: false, error: '当前运行环境不支持切换终端主题' }`。
- 工具定义上的 `renderShell`、`renderCall`、`renderResult` 会被自动剥离，记录 `info` 诊断 `tool-renderers-stripped`。
