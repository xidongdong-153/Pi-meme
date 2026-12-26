export type PluginDiagnosticRecord = {
  level: 'warning' | 'error'
  code: string
  message: string
  capability?: string
}

export type PluginResourcesSummary = {
  themes: string[]
  skills: string[]
  assets: string[]
}

export type PluginSummary = {
  id: string
  name: string
  version: string
  description?: string
  enabled: boolean
  installPath: string
  installedAt: string
  hasEntry: boolean
  tools: string[]
  commands: string[]
  resources: PluginResourcesSummary
  diagnostics: PluginDiagnosticRecord[]
  error?: string
}

export type PluginInstallRequest = {
  sourcePath: string
}

export type PluginSetEnabledRequest = {
  id: string
  enabled: boolean
}

export type PluginUninstallRequest = {
  id: string
}

export type EnabledPluginRef = {
  id: string
  rootDir: string
  strictHeadless?: boolean
}

export function pluginErrorCode(cause: unknown): { code: string; message: string } {
  const message = cause instanceof Error ? cause.message : String(cause)
  const match = message.match(/^(?:Error: )?([a-z]+(?:-[a-z]+)+): /)
  if (match) return { code: match[1], message: message.replace(/^Error: /, '') }
  if (cause instanceof Error && cause.name === 'AbortError') return { code: 'cancelled', message: '插件操作已取消' }
  if (cause instanceof Error && cause.name === 'TimeoutError') return { code: 'timeout', message: '插件操作超时' }
  return { code: 'operation-failed', message }
}
