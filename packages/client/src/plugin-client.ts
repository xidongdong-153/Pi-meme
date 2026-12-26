import type {
  PluginInstallRequest,
  PluginSetEnabledRequest,
  PluginSummary,
  PluginUninstallRequest,
} from '@pi-meme/contracts/plugins'

export type PluginClient = {
  list: () => Promise<{ plugins: PluginSummary[] }>
  install: (request: PluginInstallRequest) => Promise<{ plugin: PluginSummary }>
  uninstall: (request: PluginUninstallRequest) => Promise<{ ok: true }>
  setEnabled: (request: PluginSetEnabledRequest) => Promise<{ plugin: PluginSummary }>
  reload: () => Promise<{ plugins: PluginSummary[] }>
  onChange: (callback: () => void) => () => void
}
