import { thinkingLevels } from '@pi-meme/contracts/pi'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import {
  defaultMemoryPreferences,
  parseMemoryPreferences,
  type MemoryPreferencesAccess,
} from '@pi-meme/contracts/memory'
import { writeAtomicFile, writeConfigFile } from '@pi-meme/pi-runtime/config-file'
import { AsyncLocalStorage } from 'node:async_hooks'
import path from 'node:path'
import { isHostPermissionPreferences, normalizePermissionPreset } from '@pi-meme/contracts/permissions'
import { projectAppIds } from '@pi-meme/contracts/desktop'
import type {
  AppearanceMigration,
  AppearanceMigrationResult,
  AppearanceOperation,
  AppearanceSaveResult,
  AppearanceSettings,
  AppPreferences,
  DesktopSettings,
  DesktopUiState,
  SettingsSnapshot,
  SubagentDefaults,
  Theme,
} from '@pi-meme/contracts/settings'
import { defaultAppearance, migrateAppearance, validateAppearance } from '../../shared/settings/appearance'
import {
  applyAppearanceOperation,
  canonicalAppearance,
  changedAppearancePaths,
  validateAppearanceUpdate,
} from '../../shared/settings/appearance-update'
import { builtinThemes, parseTheme } from '../../shared/settings/themes'
import {
  defaultSidebarPreferences,
  parseSidebarPreferencesPatch,
  validateSidebarPreferences,
} from '../../shared/settings/sidebar'
import { SettingsDocument } from './settings-document'
import { UserProfileStore } from './user-profile-store'
import { storageLayoutRelativePaths } from '@pi-meme/contracts/storage-paths'

function normalizeEnabledSubagents(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    value.length > 16 ||
    value.some((entry) => typeof entry !== 'string' || entry.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry))
  )
    throw new Error('子 Agent 启用列表无效')
  return [...new Set(value as string[])].sort()
}

function parseSubagentDefaults(value: unknown, partial = false): Partial<SubagentDefaults> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Swarm 成员的默认设置无效')
  const input = value as Record<string, unknown>
  if (Object.keys(input).some((key) => key !== 'model' && key !== 'thinkingLevel'))
    throw new Error('Swarm 成员的默认设置包含未知字段')
  const result: Partial<SubagentDefaults> = {}
  if ('model' in input) {
    const model = input.model as Record<string, unknown> | null
    if (
      model !== null &&
      (!model ||
        typeof model !== 'object' ||
        Array.isArray(model) ||
        Object.keys(model).some((key) => key !== 'provider' && key !== 'id') ||
        typeof model.provider !== 'string' ||
        !model.provider.trim() ||
        typeof model.id !== 'string' ||
        !model.id.trim())
    )
      throw new Error('Swarm 成员的默认模型无效')
    result.model =
      model === null ? null : { provider: (model.provider as string).trim(), id: (model.id as string).trim() }
  } else if (!partial) result.model = null
  if ('thinkingLevel' in input) {
    if (input.thinkingLevel !== null && !thinkingLevels.includes(input.thinkingLevel as never))
      throw new Error('Swarm 成员的默认思考强度无效')
    result.thinkingLevel = input.thinkingLevel as SubagentDefaults['thinkingLevel']
  } else if (!partial) result.thinkingLevel = null
  return result
}

function initialAppPreferences(): AppPreferences {
  return {
    themeId: 'dark',
    codemodeEnabled: true,
    mcpEnabled: true,
    subagentsEnabled: true,
    enabledSubagents: [],
    showComposerHint: true,
    taskProgressEnabled: true,
    showContextUsage: true,
    contextWindowArchive: false,
    appearance: defaultAppearance(),
    appearanceStorage: { version: 1, legacyImport: 'eligible' },
    memory: { ...defaultMemoryPreferences },
  }
}

function emptyUiState(): DesktopUiState {
  return { sidebar: defaultSidebarPreferences(), pinnedPaths: [] }
}

function parseUiState(value: unknown): DesktopUiState {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => key !== 'sidebar' && key !== 'pinnedPaths')
  )
    throw new Error('界面状态格式无效')
  const { sidebar, pinnedPaths } = { ...emptyUiState(), ...value }
  validateSidebarPreferences(sidebar)
  if (!Array.isArray(pinnedPaths) || pinnedPaths.some((entry) => typeof entry !== 'string'))
    throw new Error('置顶路径列表无效')
  return { sidebar, pinnedPaths: [...new Set(pinnedPaths)] }
}

export class SettingsStore {
  private app = initialAppPreferences()
  private ui = emptyUiState()
  get settings(): DesktopSettings {
    return { ...this.app, ...this.ui }
  }
  private writes: Promise<unknown> = Promise.resolve()
  private themes = [...builtinThemes]
  private errors: string[] = []
  private loaded = false
  private memoryReload?: () => Promise<void>
  private migrationApplied = false
  private appearanceObserver?: (revision: string) => void
  private composerHintObserver?: (enabled: boolean) => Promise<void>
  private readonly writeContext = new AsyncLocalStorage<{
    clientId: string
    requestId: string
    source?: 'ui' | 'agent'
    hostId?: string
  }>()
  readonly themesDirectory: string
  private pluginThemes: Theme[] = []
  private readonly appFile: SettingsDocument
  private readonly uiFile: SettingsDocument
  private readonly profile: UserProfileStore

  constructor(dataRoot: string) {
    const root = path.resolve(dataRoot)
    this.themesDirectory = path.join(root, storageLayoutRelativePaths.themesDirectory)
    this.appFile = new SettingsDocument(root, storageLayoutRelativePaths.appConfigFile, '应用配置', writeConfigFile)
    this.uiFile = new SettingsDocument(root, storageLayoutRelativePaths.uiStateFile, '界面状态', (file, raw, check) =>
      writeAtomicFile(file, raw, path.dirname(file), check),
    )
    this.profile = new UserProfileStore(root)
  }

  getUserProfile() {
    return this.profile.read()
  }
  saveUserProfile(profile: Parameters<UserProfileStore['save']>[0]) {
    return this.enqueue(() => this.profile.save(profile))
  }

  readonly memoryPreferences: MemoryPreferencesAccess = {
    read: () => (this.appFile.hasSnapshot ? structuredClone(this.app.memory ?? defaultMemoryPreferences) : undefined),
    update: (expected, next) =>
      this.enqueue(async () => {
        if (JSON.stringify(parseMemoryPreferences(expected)) !== JSON.stringify(this.memoryPreferences.read()))
          throw new Error('记忆配置已被修改，请重新读取')
        await this.saveApp({ ...this.app, memory: parseMemoryPreferences(next) })
      }),
    onReload: (listener) => {
      this.memoryReload = listener
      return () => {
        if (this.memoryReload === listener) this.memoryReload = undefined
      }
    },
  }

  setAppearanceObserver(listener: (revision: string) => void) {
    this.appearanceObserver = listener
  }

  setComposerHintObserver(listener: (enabled: boolean) => Promise<void>) {
    this.composerHintObserver = listener
  }

  withWriteContext<T>(
    context: { clientId: string; requestId: string; source?: 'ui' | 'agent'; hostId?: string },
    work: () => Promise<T>,
  ): Promise<T> {
    return this.writeContext.run(context, work)
  }

  load() {
    return this.enqueue(() => this.loadNow()).then(async (snapshot) => {
      await this.memoryReload?.()
      return snapshot
    })
  }

  private fingerprint(value: string | Uint8Array) {
    return createHash('sha256').update(value).digest('hex')
  }

  private async loadNow() {
    const hintEnabled = this.app.showComposerHint !== false
    await mkdir(this.themesDirectory, { recursive: true })
    const app = await this.appFile.load((value) => {
      if (value && typeof value === 'object' && 'memory' in value) {
        const memory = value.memory
        if (memory && typeof memory === 'object' && 'dailyTokenBudget' in memory) delete memory.dailyTokenBudget
      }
      if (value && typeof value === 'object' && 'permissions' in value) {
        const permissions = (value as Record<string, unknown>).permissions
        if (permissions && typeof permissions === 'object' && !Array.isArray(permissions)) {
          const record = permissions as Record<string, unknown>
          for (const key of ['localPreset', 'remotePreset', 'maxPreset'] as const) {
            if (record[key] !== undefined) {
              const normalized = normalizePermissionPreset(record[key])
              if (normalized) record[key] = normalized
            }
          }
        }
      }
      return this.parseAppPreferences(value)
    }, initialAppPreferences)
    const ui = await this.uiFile.load(parseUiState, emptyUiState)
    if (app) this.app = app
    if (ui) this.ui = ui
    this.loaded = true
    await this.reloadThemes()
    if (hintEnabled !== (this.app.showComposerHint !== false))
      await this.composerHintObserver?.(this.app.showComposerHint !== false)
    return this.snapshot()
  }

  private parseAppPreferences(value: unknown): AppPreferences {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('应用配置必须是对象')
    const input = value as Partial<AppPreferences>
    const defaults = initialAppPreferences()
    for (const key of Object.keys(input)) {
      if (
        !Object.hasOwn(defaults, key) &&
        !['subagentDefaults', 'defaultAgentPlugins', 'preferredProjectApp', 'permissions'].includes(key)
      )
        throw new Error(`app.json 含有未知的用户偏好：${key}`)
    }
    const next: AppPreferences = {
      ...defaults,
      ...input,
      memory: parseMemoryPreferences(input.memory === undefined ? defaultMemoryPreferences : input.memory),
      appearanceStorage: input.appearanceStorage ?? { version: 1, legacyImport: 'complete' },
    }
    this.validateSettings(next)
    next.enabledSubagents = normalizeEnabledSubagents(next.enabledSubagents ?? [])
    next.codemodeEnabled = Boolean(next.codemodeEnabled || next.mcpEnabled)
    if (next.defaultAgentPlugins) next.defaultAgentPlugins = [...new Set(next.defaultAgentPlugins)]
    if (!input.appearance && input.themeId !== undefined)
      next.appearance = migrateAppearance({ ...next, appearance: undefined }, this.themes)
    else if (next.appearance)
      next.appearance = {
        ...defaultAppearance(),
        ...next.appearance,
        lightCodeTheme: next.appearance.lightCodeTheme ?? 'catppuccin-latte',
        darkCodeTheme: next.appearance.darkCodeTheme ?? 'catppuccin-mocha',
        snowfall: next.appearance.snowfall ?? false,
      }
    return next
  }

  private validateSettings(settings: AppPreferences) {
    if (
      typeof settings.themeId !== 'string' ||
      (settings.preferredProjectApp !== undefined && !projectAppIds.includes(settings.preferredProjectApp))
    )
      throw new Error('主题 ID 无效')
    if (
      settings.defaultAgentPlugins !== undefined &&
      (!Array.isArray(settings.defaultAgentPlugins) ||
        settings.defaultAgentPlugins.some((id) => typeof id !== 'string' || !id.trim()))
    )
      throw new Error('默认 Agent 插件列表无效')
    for (const key of ['codemodeEnabled', 'mcpEnabled', 'subagentsEnabled', 'taskProgressEnabled'] as const) {
      if (settings[key] !== undefined && typeof settings[key] !== 'boolean') throw new Error('工具执行开关必须是布尔值')
    }
    for (const key of ['showComposerHint', 'showContextUsage'] as const) {
      if (settings[key] !== undefined && typeof settings[key] !== 'boolean')
        throw new Error('编辑器显示开关必须是布尔值')
    }
    if (settings.contextWindowArchive !== undefined && typeof settings.contextWindowArchive !== 'boolean')
      throw new Error('上下文正文归档开关必须是布尔值')
    if (settings.subagentDefaults !== undefined) parseSubagentDefaults(settings.subagentDefaults)
    if (settings.enabledSubagents !== undefined) normalizeEnabledSubagents(settings.enabledSubagents)
    if (settings.appearance !== undefined) validateAppearance(settings.appearance)
    if (
      settings.appearanceStorage !== undefined &&
      (!settings.appearanceStorage ||
        typeof settings.appearanceStorage !== 'object' ||
        Array.isArray(settings.appearanceStorage) ||
        settings.appearanceStorage.version !== 1 ||
        !['eligible', 'complete'].includes(settings.appearanceStorage.legacyImport) ||
        Object.keys(settings.appearanceStorage).some((key) => key !== 'version' && key !== 'legacyImport'))
    )
      throw new Error('外观存储版本标记无效')
    if (settings.permissions !== undefined && !isHostPermissionPreferences(settings.permissions))
      throw new Error('Agent 权限偏好配置无效')
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.writes.then(work)
    this.writes = next.catch(() => {})
    return next
  }

  save(value: unknown) {
    return this.enqueue(() => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('应用设置必须是对象')
      const input = value as Partial<AppPreferences>
      if (
        Object.keys(input).some((key) =>
          [
            'memory',
            'sidebar',
            'pinnedPaths',
            'subagentDefaults',
            'appearance',
            'appearanceStorage',
            'themeId',
          ].includes(key),
        )
      )
        throw new Error('请使用记忆、侧栏、Swarm 默认设置或外观的专用保存接口')
      return this.saveApp({ ...this.app, ...input })
    })
  }

  saveSubagentDefaults(value: unknown) {
    return this.enqueue(async () => {
      const patch = parseSubagentDefaults(value, true)
      const defaults: SubagentDefaults = {
        model: null,
        thinkingLevel: null,
        ...this.settings.subagentDefaults,
        ...patch,
      }
      await this.saveApp({ ...this.app, subagentDefaults: defaults })
      return structuredClone(defaults)
    })
  }

  saveEditorSettings(value: unknown) {
    return this.enqueue(() => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('编辑器显示设置无效')
      for (const [key, entry] of Object.entries(value)) {
        if (
          key !== 'showComposerHint' &&
          key !== 'showContextUsage' &&
          key !== 'contextWindowArchive' &&
          key !== 'taskProgressEnabled'
        )
          throw new Error('编辑器显示设置包含未知字段')
        if (typeof entry !== 'boolean')
          throw new Error(
            key === 'contextWindowArchive' ? '上下文正文归档开关必须是布尔值' : '编辑器显示开关必须是布尔值',
          )
      }
      return this.saveApp({ ...this.app, ...value })
    })
  }

  saveSidebarPreferences(value: unknown) {
    return this.enqueue(async () => {
      const patch = parseSidebarPreferencesPatch(value)
      const current = this.settings.sidebar ?? defaultSidebarPreferences()
      const sidebar = {
        ...current,
        ...patch,
        collapsed: { ...current.collapsed, ...patch.collapsed },
        orders: { ...current.orders, ...patch.orders },
      }
      await this.saveUi({ ...this.ui, sidebar })
      return structuredClone(sidebar)
    })
  }

  private auditAppearance(
    operation: string,
    outcome: 'committed' | 'conflict' | 'rejected',
    before: AppearanceSettings,
    after = before,
  ) {
    try {
      console.info(
        JSON.stringify({
          event: 'appearance-write',
          time: new Date().toISOString(),
          source: this.writeContext.getStore() ? 'client-rpc' : 'host-internal',
          ...this.writeContext.getStore(),
          operation,
          outcome,
          beforeRevision: this.fingerprint(canonicalAppearance(before)),
          afterRevision: this.fingerprint(canonicalAppearance(after)),
          changedPaths: changedAppearancePaths(before, after),
        }),
      )
    } catch (cause) {
      console.error(`外观写入诊断不可用：${String(cause)}`)
    }
  }

  private async commitAppearance(appearance: AppearanceSettings, operation: string) {
    const before = this.settings.appearance!
    const changed = canonicalAppearance(before) !== canonicalAppearance(appearance)
    if (changed || this.settings.appearanceStorage?.legacyImport !== 'complete') {
      const themeId = appearance.mode === 'light' ? appearance.lightThemeId : appearance.darkThemeId
      await this.saveApp({
        ...this.app,
        appearance,
        themeId,
        appearanceStorage: { version: 1, legacyImport: 'complete' },
      })
    }
    const snapshot = this.snapshot()
    this.auditAppearance(operation, 'committed', before, appearance)
    if (changed) {
      try {
        this.appearanceObserver?.(snapshot.appearanceRevision)
      } catch (cause) {
        console.error(`外观已保存，事件发送失败：${String(cause)}`)
      }
    }
    return snapshot
  }

  saveAppearance(value: unknown): Promise<AppearanceSaveResult> {
    return this.enqueue(async () => {
      const before = this.settings.appearance ?? defaultAppearance()
      try {
        validateAppearanceUpdate(value)
        await this.appFile.assertWritable()
        if (value.expectedRevision !== this.snapshot().appearanceRevision) {
          this.auditAppearance(value.operation.type, 'conflict', before)
          return { status: 'conflict', snapshot: this.snapshot() }
        }
        const next = applyAppearanceOperation(before, value.operation, this.themes)
        return { status: 'saved', snapshot: await this.commitAppearance(next, value.operation.type) }
      } catch (cause) {
        this.auditAppearance('update', 'rejected', before)
        throw cause
      }
    })
  }

  importLegacyAppearance(value: unknown): Promise<AppearanceMigrationResult> {
    return this.enqueue(async () => {
      await this.appFile.assertWritable()
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('旧外观迁移参数无效')
      const input = value as AppearanceMigration
      if (Object.keys(input).some((key) => key !== 'appearance' && key !== 'expectedRevision'))
        throw new Error('旧外观迁移包含未知字段')
      if (typeof input.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(input.expectedRevision))
        throw new Error('旧外观迁移必须携带有效修订')
      if (this.settings.appearanceStorage?.legacyImport !== 'eligible')
        return { status: this.migrationApplied ? 'already-migrated' : 'host-authoritative', snapshot: this.snapshot() }
      if (input.expectedRevision !== this.snapshot().appearanceRevision)
        return { status: 'conflict', snapshot: this.snapshot() }
      validateAppearance(input.appearance)
      const normalized = {
        ...defaultAppearance(),
        ...structuredClone(input.appearance),
        lightCodeTheme: input.appearance.lightCodeTheme ?? 'catppuccin-latte',
        darkCodeTheme: input.appearance.darkCodeTheme ?? 'catppuccin-mocha',
        snowfall: input.appearance.snowfall ?? false,
      }
      const snapshot = await this.commitAppearance(normalized, 'legacy-migration')
      this.migrationApplied = true
      return { status: 'applied', snapshot }
    })
  }

  selectTheme(id: string, expectedRevision: unknown): Promise<AppearanceSaveResult> {
    const operation: AppearanceOperation = { type: 'select-theme', themeId: id }
    return this.saveAppearance({ expectedRevision, operation })
  }

  async importTheme(filename: string) {
    let theme: Theme
    try {
      theme = parseTheme(JSON.parse(await readFile(filename, 'utf8')))
    } catch (cause) {
      throw new Error(`无法导入主题：${String(cause)}`)
    }
    if (theme.background) throw new Error('背景图片必须随 App 插件分发，请安装 .pim 主题插件')
    if (this.themes.some((entry) => entry.id === theme.id)) throw new Error('主题 ID 已存在，请修改 JSON 中的 id')
    await writeFile(path.join(this.themesDirectory, `${theme.id}.json`), `${JSON.stringify(theme, null, 2)}\n`, {
      flag: 'wx',
    })
    return this.reloadThemes()
  }

  async exportTheme(filename: string, value: unknown) {
    const theme = parseTheme(value)
    await writeFile(filename, `${JSON.stringify(theme, null, 2)}\n`, 'utf8')
  }

  private async saveApp(value: AppPreferences) {
    const hintEnabled = this.app.showComposerHint !== false
    const next = this.parseAppPreferences(value)
    await this.appFile.save(next)
    this.app = next
    if (hintEnabled !== (next.showComposerHint !== false))
      await this.composerHintObserver?.(next.showComposerHint !== false)
    return this.snapshot()
  }

  private async saveUi(value: DesktopUiState) {
    const next = parseUiState(value)
    await this.uiFile.save(next)
    this.ui = next
    return this.snapshot()
  }

  removePins(paths: string[]) {
    const removed = new Set(paths)
    return this.enqueue(() =>
      this.saveUi({
        ...this.ui,
        pinnedPaths: (this.settings.pinnedPaths ?? []).filter((item) => !removed.has(item)),
      }),
    )
  }

  private readonly pinAliases = new Map<string, Set<string>>()

  registerPinAliases(paths: string[]) {
    const group = new Set(paths.filter(Boolean))
    for (const target of group) this.pinAliases.set(target, group)
  }

  setPinned(targetPath: string, pinned: boolean, aliases: string[] = [], mirrors: string[] = []): Promise<string[]> {
    if (typeof targetPath !== 'string' || !targetPath || typeof pinned !== 'boolean')
      return Promise.reject(new Error('置顶参数无效'))
    this.registerPinAliases([targetPath, ...aliases, ...mirrors])
    return this.enqueue(async () => {
      const current = new Set(this.settings.pinnedPaths ?? [])
      for (const alias of aliases) current.delete(alias)
      for (const target of [targetPath, ...mirrors]) {
        if (pinned) current.add(target)
        else current.delete(target)
      }
      const pinnedPaths = [...current]
      await this.saveUi({ ...this.ui, pinnedPaths })
      return pinnedPaths
    })
  }

  togglePin(targetPath: string): Promise<string[]> {
    return this.enqueue(async () => {
      const current = new Set(this.settings.pinnedPaths ?? [])
      const group = this.pinAliases.get(targetPath) ?? new Set([targetPath])
      const pinned = [...group].some((target) => current.has(target))
      for (const target of group) {
        if (pinned) current.delete(target)
        else current.add(target)
      }
      const pinnedPaths = Array.from(current)
      await this.saveUi({ ...this.ui, pinnedPaths })
      return pinnedPaths
    })
  }

  async reloadThemes(clearErrors = true) {
    if (clearErrors) this.errors = []
    const themes: Theme[] = [...builtinThemes, ...this.pluginThemes]
    for (const filename of (await readdir(this.themesDirectory)).sort()) {
      if (!filename.endsWith('.json')) continue
      try {
        const theme = parseTheme(JSON.parse(await readFile(path.join(this.themesDirectory, filename), 'utf8')))
        if (theme.background) throw new Error('背景图片必须随 App 插件分发')
        if (themes.some((entry) => entry.id === theme.id)) throw new Error(`主题 id 重复：${theme.id}`)
        themes.push(theme)
      } catch (error) {
        this.errors.push(`${filename}：${String(error)}`)
      }
    }
    for (const mode of ['light', 'dark'] as const) {
      const id = this.settings.appearance?.[`${mode}ThemeId`]
      if (id && !themes.some((theme) => theme.id === id && theme.appearance === mode))
        this.errors.push(`主题 ${id} 暂不可用，正在使用内置主题；已保留原选择与字体`)
    }
    this.themes = themes
    return this.snapshot()
  }

  setPluginThemes(themes: Theme[]) {
    return this.enqueue(async () => {
      this.pluginThemes = structuredClone(themes)
      return this.reloadThemes()
    })
  }

  snapshot(): SettingsSnapshot {
    return {
      settings: structuredClone(this.settings),
      appearanceRevision: this.fingerprint(canonicalAppearance(this.settings.appearance ?? defaultAppearance())),
      writeState: this.appFile.error
        ? { status: 'blocked', error: this.appFile.error }
        : { status: this.loaded ? 'ready' : 'blocked', ...(!this.loaded ? { error: '应用设置尚未读取' } : {}) },
      legacyAppearanceImport: this.settings.appearanceStorage?.legacyImport ?? 'complete',
      themes: [...this.themes],
      themesDirectory: this.themesDirectory,
      errors: [this.appFile.error, this.uiFile.error, ...this.errors].filter((entry): entry is string =>
        Boolean(entry),
      ),
    }
  }
}
