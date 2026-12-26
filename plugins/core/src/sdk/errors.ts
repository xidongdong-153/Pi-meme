export type TuiCapabilityPhase = 'load' | 'runtime'

/** 插件调用了当前 Headless 运行环境不支持的终端 TUI 能力时抛出的错误。 */
export class UnsupportedTuiCapabilityError extends Error {
  readonly capability: string
  readonly phase: TuiCapabilityPhase
  readonly pluginId?: string

  constructor(capability: string, phase: TuiCapabilityPhase, pluginId?: string, message?: string) {
    const scope = pluginId ? `插件 "${pluginId}" ` : '插件 '
    const reason = message ?? `${scope}在 ${phase} 阶段调用了不支持的终端 TUI 能力：${capability}`
    super(reason)
    this.name = 'UnsupportedTuiCapabilityError'
    this.capability = capability
    this.phase = phase
    this.pluginId = pluginId
  }
}
