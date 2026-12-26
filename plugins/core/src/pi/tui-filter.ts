import type {
  ExtensionContext,
  ExtensionUIContext,
  ExtensionUIDialogOptions,
  ExtensionWidgetOptions,
  Theme,
} from '@earendil-works/pi-coding-agent'
import type { PluginDiagnostic } from '../sdk/capability'
import { UnsupportedTuiCapabilityError } from '../sdk/errors'

export type HeadlessPolicy = {
  strictHeadless?: boolean
  pluginId?: string
}

/** 可选的 Headless UI 桥接回调：仅透传与宿主解耦的基础交互能力。 */
export type HeadlessUiBridge = {
  select?: (title: string, options: string[], opts?: ExtensionUIDialogOptions) => Promise<string | undefined>
  confirm?: (title: string, message: string, opts?: ExtensionUIDialogOptions) => Promise<boolean>
  input?: (title: string, placeholder?: string, opts?: ExtensionUIDialogOptions) => Promise<string | undefined>
  editor?: (title: string, prefill?: string) => Promise<string | undefined>
  notify?: (message: string, type?: 'info' | 'warning' | 'error') => void
  setStatus?: (key: string, text: string | undefined) => void
  setTitle?: (title: string) => void
  setEditorText?: (text: string) => void
  pasteToEditor?: (text: string) => void
  setWidget?: (key: string, content: string[] | undefined, options?: ExtensionWidgetOptions) => void
}

/** 纯文本无 ANSI 主题桩，避免扩展向正文或日志输出终端转义序列。 */
export function createPlainTheme(): Theme {
  return {
    appearance: 'dark',
    colors: {},
    style: (text: string) => text,
    fg: (_color: string, text: string) => text,
    bg: (_color: string, text: string) => text,
    bold: (text: string) => text,
    italic: (text: string) => text,
    underline: (text: string) => text,
    inverse: (text: string) => text,
    strikethrough: (text: string) => text,
    getFgAnsi: () => '',
    getBgAnsi: () => '',
    getColorMode: () => 'ansi',
    getThinkingBorderColor: () => (text: string) => text,
    getBashModeBorderColor: () => (text: string) => text,
  } as unknown as Theme
}

/** 从现有 Pi ExtensionUIContext 提取可桥接的 Headless 交互子集。 */
export function bridgeFromExtensionUi(ui: ExtensionUIContext): HeadlessUiBridge {
  return {
    select: (title, options, opts) => ui.select(title, options, opts),
    confirm: (title, message, opts) => ui.confirm(title, message, opts),
    input: (title, placeholder, opts) => ui.input(title, placeholder, opts),
    editor: (title, prefill) => ui.editor(title, prefill),
    notify: (message, type) => ui.notify(message, type),
    setStatus: (key, text) => ui.setStatus(key, text),
    setTitle: (title) => ui.setTitle(title),
    setEditorText: (text) => ui.setEditorText(text),
    pasteToEditor: (text) => ui.pasteToEditor(text),
    setWidget: (key, content, options) => ui.setWidget(key, content, options),
  }
}

/**
 * 构建经过 Headless TUI 策略过滤的 ExtensionUIContext：
 * - 桥接子集透传至 bridge（未提供时返回安全默认值 / no-op）。
 * - 交互/接管型终端 API（custom、onTerminalInput、setEditorComponent、addAutocompleteProvider）立即抛出 UnsupportedTuiCapabilityError。
 * - 终端装饰型 API（header/footer/working/toolsExpanded/函数型 setWidget）no-op 并按方法名仅告警一次。
 * - 只读查询与主题返回稳定桩值。
 */
export function createHeadlessUiContext(
  bridge?: HeadlessUiBridge,
  onDiagnostic?: (diag: PluginDiagnostic) => void,
  options?: HeadlessPolicy,
): ExtensionUIContext {
  const warned = new Set<string>()
  const pluginId = options?.pluginId
  const plainTheme = createPlainTheme()

  const warnOnce = (capability: string, message: string) => {
    if (warned.has(capability)) {
      return
    }
    warned.add(capability)
    onDiagnostic?.({
      level: 'warning',
      code: 'tui-chrome-ignored',
      capability,
      message,
    })
  }

  const failFast = (capability: string): never => {
    throw new UnsupportedTuiCapabilityError(capability, 'runtime', pluginId)
  }

  return {
    select: (title, items, opts) => (bridge?.select ? bridge.select(title, items, opts) : Promise.resolve(undefined)),
    confirm: (title, message, opts) =>
      bridge?.confirm ? bridge.confirm(title, message, opts) : Promise.resolve(false),
    input: (title, placeholder, opts) =>
      bridge?.input ? bridge.input(title, placeholder, opts) : Promise.resolve(undefined),
    editor: (title, prefill) => (bridge?.editor ? bridge.editor(title, prefill) : Promise.resolve(undefined)),
    notify: (message, type) => {
      bridge?.notify?.(message, type)
    },
    setStatus: (key, text) => {
      bridge?.setStatus?.(key, text)
    },
    setTitle: (title) => {
      bridge?.setTitle?.(title)
    },
    setEditorText: (text) => {
      bridge?.setEditorText?.(text)
    },
    pasteToEditor: (text) => {
      bridge?.pasteToEditor?.(text)
    },
    setWidget: (key, content, opts) => {
      if (typeof content === 'function') {
        warnOnce('ctx.ui.setWidget(factory)', 'Headless 环境已忽略函数组件形式的 ctx.ui.setWidget 调用')
        return
      }
      bridge?.setWidget?.(key, content, opts)
    },
    custom: (() => failFast('ctx.ui.custom')) as ExtensionUIContext['custom'],
    onTerminalInput: () => failFast('ctx.ui.onTerminalInput'),
    setEditorComponent: () => failFast('ctx.ui.setEditorComponent'),
    addAutocompleteProvider: () => failFast('ctx.ui.addAutocompleteProvider'),
    setFooter: () => warnOnce('ctx.ui.setFooter', 'Headless 环境已忽略 ctx.ui.setFooter 调用'),
    setHeader: () => warnOnce('ctx.ui.setHeader', 'Headless 环境已忽略 ctx.ui.setHeader 调用'),
    setWorkingMessage: () => warnOnce('ctx.ui.setWorkingMessage', 'Headless 环境已忽略 ctx.ui.setWorkingMessage 调用'),
    setWorkingVisible: () => warnOnce('ctx.ui.setWorkingVisible', 'Headless 环境已忽略 ctx.ui.setWorkingVisible 调用'),
    setWorkingIndicator: () =>
      warnOnce('ctx.ui.setWorkingIndicator', 'Headless 环境已忽略 ctx.ui.setWorkingIndicator 调用'),
    setHiddenThinkingLabel: () =>
      warnOnce('ctx.ui.setHiddenThinkingLabel', 'Headless 环境已忽略 ctx.ui.setHiddenThinkingLabel 调用'),
    setToolsExpanded: () => warnOnce('ctx.ui.setToolsExpanded', 'Headless 环境已忽略 ctx.ui.setToolsExpanded 调用'),
    getEditorText: () => '',
    getEditorComponent: () => undefined,
    getAllThemes: () => [],
    getTheme: () => undefined,
    getToolsExpanded: () => false,
    theme: plainTheme,
    setTheme: () => ({ success: false, error: '当前运行环境不支持切换终端主题' }),
  }
}

/** 用 Headless 过滤器包装 ExtensionContext 的 ui 字段，保留原上下文的原型与属性。 */
export function wrapHeadlessContext<T extends ExtensionContext>(
  ctx: T,
  bridge?: HeadlessUiBridge,
  onDiagnostic?: (diag: PluginDiagnostic) => void,
  options?: HeadlessPolicy,
): T {
  const effectiveBridge = bridge ?? bridgeFromExtensionUi(ctx.ui)
  const ui = createHeadlessUiContext(effectiveBridge, onDiagnostic, options)
  return new Proxy(ctx, {
    get(target, prop, receiver) {
      if (prop === 'ui') {
        return ui
      }
      const value = Reflect.get(target, prop, receiver)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}
