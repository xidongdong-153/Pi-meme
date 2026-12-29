import type { PiRuntime } from '@pi-meme/pi-runtime/runtime'
import { getInstalledFonts } from './fonts'
import { parseTheme } from '../../shared/settings/themes'
import { text } from '@pi-meme/contracts/ipc'
import { defaultPermissionPreset, isHostPermissionPreferences } from '@pi-meme/contracts/permissions'
import type { SettingsStore } from './store'
import type { DesktopSettings, SubagentCatalogSnapshot } from '@pi-meme/contracts/settings'
import { parseSaveInstruction, type InstructionsStore } from './instructions'

export type SettingsHandlerContext = {
  pi: PiRuntime
  instructions?: InstructionsStore
  openPath?: (directory: string) => Promise<string>
  onGeneralChanged?: () => void
  settings: SettingsStore
  chooseImport?: () => Promise<string | null>
  chooseExport?: (name: string) => Promise<string | null>
  getSubagents?: () => Promise<SubagentCatalogSnapshot>
  configureOptionalExtensions?: (settings: DesktopSettings) => Promise<SubagentCatalogSnapshot>
}

export function createSettingsHandlers({
  pi,
  instructions,
  openPath,
  settings,
  chooseImport,
  chooseExport,
  configureOptionalExtensions,
  onGeneralChanged,
}: SettingsHandlerContext) {
  return {
    'settings:instructions': () => {
      if (!instructions) throw new Error('当前服务未配置指令目录')
      return instructions.snapshot(pi.cwd)
    },
    'settings:save-instruction': (value: unknown) =>
      pi.idle(async () => {
        if (!instructions) throw new Error('当前服务未配置指令目录')
        const input = parseSaveInstruction(value)
        const cwd = pi.cwd
        const restore = await pi.captureRestoreState()
        await instructions.save(input)
        let reloadError: string | undefined
        try {
          await pi.reconnectModels(restore)
        } catch (cause) {
          reloadError = `指令已保存，重载失败：${String(cause)}。请点击重新加载。`
        }
        return { snapshot: await instructions.snapshot(cwd), reloadError }
      }, true),
    'settings:toggle-pin': (value: unknown) => {
      text(value)
      return settings.togglePin(value)
    },
    'settings:appearance': (value: unknown) => settings.saveAppearance(value),
    'settings:appearance-migrate': (value: unknown) => settings.importLegacyAppearance(value),
    'settings:reload': () => settings.load(),
    'settings:subagent-defaults': (value: unknown) => settings.saveSubagentDefaults(value),
    'settings:editor': async (value: unknown) => {
      const snapshot = await settings.saveEditorSettings(value)
      onGeneralChanged?.()
      return snapshot
    },
    'settings:sidebar': (value: unknown) => settings.saveSidebarPreferences(value),
    'settings:fonts': () => getInstalledFonts(),
    'settings:import-theme': async () => {
      const filename = await chooseImport?.()
      return filename ? settings.importTheme(filename) : null
    },
    'settings:export-theme': async (value: unknown) => {
      const theme = parseTheme(value)
      const filename = await chooseExport?.(theme.id)
      if (filename) await settings.exportTheme(filename, theme)
    },
    'settings:get': () => settings.snapshot(),
    'settings:save-user-profile': (value: unknown) => {
      const input = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
      return settings.saveUserProfile({
        name: typeof input.name === 'string' ? input.name : undefined,
        username: typeof input.username === 'string' ? input.username : undefined,
        email: typeof input.email === 'string' ? input.email : undefined,
        avatarData: typeof input.avatarData === 'string' ? input.avatarData : undefined,
        avatarText: typeof input.avatarText === 'string' ? input.avatarText : undefined,
      })
    },
    'settings:get-user-profile': () => settings.getUserProfile(),
    'settings:save': (value: unknown) =>
      pi.idle(async () => {
        const previous = settings.snapshot().settings
        const requestedPermissions =
          value && typeof value === 'object' ? (value as { permissions?: unknown }).permissions : undefined
        if (requestedPermissions !== undefined) {
          if (!isHostPermissionPreferences(requestedPermissions)) throw new Error('Agent 权限偏好无效')
          pi.validateDefaultAccessMode(requestedPermissions.localPreset)
        }
        const snapshot = await settings.save(value)
        onGeneralChanged?.()
        const previousLocal = previous.permissions?.localPreset ?? defaultPermissionPreset
        const nextLocal = snapshot.settings.permissions?.localPreset ?? defaultPermissionPreset
        const previousMax = previous.permissions?.maxPreset
        const nextMax = snapshot.settings.permissions?.maxPreset
        if (previousMax !== nextMax) pi.configureMaxPreset?.(nextMax)
        if (previousLocal !== nextLocal) await pi.configureDefaultAccessMode(nextLocal)
        const optionalExtensionsChanged =
          previous.subagentsEnabled !== snapshot.settings.subagentsEnabled ||
          JSON.stringify(previous.enabledSubagents ?? []) !== JSON.stringify(snapshot.settings.enabledSubagents ?? [])
        if (optionalExtensionsChanged) await configureOptionalExtensions?.(snapshot.settings)
        const changed =
          previous.codemodeEnabled !== snapshot.settings.codemodeEnabled ||
          previous.mcpEnabled !== snapshot.settings.mcpEnabled ||
          optionalExtensionsChanged
        if (changed || pi.connection().status === 'disconnected' || pi.connection().error) {
          pi.configureCapabilities({
            codemodeEnabled: Boolean(snapshot.settings.codemodeEnabled),
            mcpEnabled: Boolean(snapshot.settings.mcpEnabled),
          })
          try {
            await pi.reconnectModels()
          } catch (cause) {
            throw new Error(`配置已保存，Pi 重连失败：${String(cause)}`)
          }
        }
        return snapshot
      }, true),
    'settings:theme': (id: unknown, expectedRevision: unknown) => {
      text(id)
      return settings.selectTheme(id, expectedRevision)
    },
    'settings:reload-themes': () => settings.reloadThemes(),
    'settings:open-themes': async () => {
      const error = await (openPath?.(settings.themesDirectory) ??
        Promise.reject(new Error('当前客户端不能打开服务目录')))
      if (error) throw new Error(`无法打开主题目录：${error}`)
    },
  }
}
