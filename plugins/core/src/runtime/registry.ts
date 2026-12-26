import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm } from 'node:fs/promises'
import path from 'node:path'
import type { CapabilityUnit, PluginDiagnostic } from '../sdk/capability'
import type { PluginManifest } from '../sdk/plugin'
import type { HeadlessUiBridge } from '../pi/tui-filter'
import {
  createInstalledState,
  type InstalledPluginRecord,
  readInstalledState,
  writeInstalledState,
} from './installed-state'
import { loadPluginFromDirectory, type LoadedPlugin } from './loader'
import { assertSafePluginPath, listManifestResourceRoots, safeRelativePath } from './manifest'
import { packPlugin, unpackPlugin } from './package'

export type PluginRegistryOptions = {
  pluginsDir: string
  stateFile?: string
  strictHeadless?: boolean
  uiBridge?: HeadlessUiBridge
}

export type RegisteredPluginInfo = {
  id: string
  name: string
  version: string
  description?: string
  installPath: string
  enabled: boolean
  installedAt: string
  manifest: PluginManifest
  loaded: boolean
  diagnostics: PluginDiagnostic[]
  error?: string
}

export type ResolvedPluginResource = {
  pluginId: string
  path: string
  relativePath: string
}

export type ResolvedPluginResources = {
  themes: ResolvedPluginResource[]
  skills: ResolvedPluginResource[]
  assets: ResolvedPluginResource[]
}

function safeInstallDirName(id: string): string {
  return id.replace(/^@/, '').replaceAll('/', '__')
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** 轻量插件注册表：管理安装、卸载、启停、恢复、能力单元与资源路径解析。 */
export class PluginRegistry {
  private readonly pluginsDir: string
  private readonly stateFile: string
  private readonly strictHeadless?: boolean
  private readonly uiBridge?: HeadlessUiBridge
  private readonly records = new Map<string, InstalledPluginRecord>()
  private readonly loaded = new Map<string, LoadedPlugin>()
  private readonly errors = new Map<string, string>()

  constructor(options: PluginRegistryOptions) {
    this.pluginsDir = path.resolve(options.pluginsDir)
    this.stateFile = options.stateFile ? path.resolve(options.stateFile) : path.join(this.pluginsDir, 'installed.json')
    this.strictHeadless = options.strictHeadless
    this.uiBridge = options.uiBridge
  }

  private async persist(): Promise<void> {
    await writeInstalledState(this.stateFile, createInstalledState([...this.records.values()]))
  }

  private toInfo(record: InstalledPluginRecord): RegisteredPluginInfo {
    const loaded = this.loaded.get(record.id)
    const error = this.errors.get(record.id)
    return {
      id: record.id,
      name: record.name,
      version: record.version,
      description: record.description,
      installPath: record.installPath,
      enabled: record.enabled,
      installedAt: record.installedAt,
      manifest: record.manifest,
      loaded: Boolean(loaded),
      diagnostics: loaded ? [...loaded.diagnostics] : [],
      ...(error ? { error } : {}),
    }
  }

  private async loadRecord(record: InstalledPluginRecord): Promise<void> {
    try {
      const plugin = await loadPluginFromDirectory(record.installPath, {
        strictHeadless: this.strictHeadless,
        uiBridge: this.uiBridge,
      })
      this.loaded.set(record.id, plugin)
      this.errors.delete(record.id)
    } catch (error) {
      this.loaded.delete(record.id)
      this.errors.set(record.id, toErrorMessage(error))
    }
  }

  async restore(): Promise<RegisteredPluginInfo[]> {
    this.records.clear()
    this.loaded.clear()
    this.errors.clear()
    const state = await readInstalledState(this.stateFile)
    for (const record of state.records) {
      this.records.set(record.id, record)
      if (record.enabled) {
        await this.loadRecord(record)
      }
    }
    return this.list()
  }

  list(): RegisteredPluginInfo[] {
    return [...this.records.values()].map((record) => this.toInfo(record))
  }

  get(id: string): RegisteredPluginInfo | undefined {
    const record = this.records.get(id)
    return record ? this.toInfo(record) : undefined
  }

  async installFromDirectory(sourceDir: string): Promise<RegisteredPluginInfo> {
    const archive = await packPlugin(sourceDir)
    return this.installFromBuffer(archive)
  }

  async installFromArchive(archivePath: string): Promise<RegisteredPluginInfo> {
    const archive = await readFile(archivePath)
    return this.installFromBuffer(archive)
  }

  private async installFromBuffer(archive: Buffer): Promise<RegisteredPluginInfo> {
    await mkdir(this.pluginsDir, { recursive: true })
    const stagingDir = path.join(this.pluginsDir, `.staging-${randomUUID()}`)
    const backupDir = path.join(this.pluginsDir, `.backup-${randomUUID()}`)
    let movedPrevious = false
    let committed = false
    try {
      const manifest = await unpackPlugin(archive, stagingDir)
      await loadPluginFromDirectory(stagingDir, {
        strictHeadless: this.strictHeadless,
        uiBridge: this.uiBridge,
      })

      const targetDir = path.join(this.pluginsDir, safeInstallDirName(manifest.id))
      const hasPrevious = await rm(backupDir, { recursive: true, force: true }).then(async () => {
        try {
          await rename(targetDir, backupDir)
          return true
        } catch (cause) {
          if ((cause as NodeJS.ErrnoException).code === 'ENOENT') {
            return false
          }
          throw cause
        }
      })
      movedPrevious = hasPrevious

      try {
        await rename(stagingDir, targetDir)
        committed = true
      } catch (cause) {
        if (movedPrevious) {
          await rename(backupDir, targetDir).catch(() => {})
        }
        throw cause
      }

      const existing = this.records.get(manifest.id)
      const record: InstalledPluginRecord = {
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        description: manifest.description,
        installPath: targetDir,
        enabled: existing ? existing.enabled : true,
        manifest,
        installedAt: new Date().toISOString(),
      }
      this.records.set(record.id, record)
      if (record.enabled) {
        const plugin = await loadPluginFromDirectory(targetDir, {
          strictHeadless: this.strictHeadless,
          uiBridge: this.uiBridge,
        })
        this.loaded.set(record.id, plugin)
        this.errors.delete(record.id)
      } else {
        this.loaded.delete(record.id)
        this.errors.delete(record.id)
      }
      await this.persist()
      if (movedPrevious) {
        await rm(backupDir, { recursive: true, force: true })
      }
      return this.toInfo(record)
    } finally {
      if (!committed) {
        await rm(stagingDir, { recursive: true, force: true })
      }
    }
  }

  async uninstall(id: string): Promise<boolean> {
    const record = this.records.get(id)
    if (!record) {
      return false
    }
    this.records.delete(id)
    this.loaded.delete(id)
    this.errors.delete(id)
    await rm(record.installPath, { recursive: true, force: true })
    await this.persist()
    return true
  }

  async setEnabled(id: string, enabled: boolean): Promise<RegisteredPluginInfo> {
    const record = this.records.get(id)
    if (!record) {
      throw new Error(`未找到已安装插件：${id}`)
    }
    const next: InstalledPluginRecord = { ...record, enabled }
    this.records.set(id, next)
    if (enabled) {
      await this.loadRecord(next)
    } else {
      this.loaded.delete(id)
      this.errors.delete(id)
    }
    await this.persist()
    return this.toInfo(next)
  }

  getEnabledUnits(): CapabilityUnit[] {
    const units: CapabilityUnit[] = []
    for (const record of this.records.values()) {
      if (!record.enabled) {
        continue
      }
      const plugin = this.loaded.get(record.id)
      if (plugin?.unit) {
        units.push(plugin.unit)
      }
    }
    return units
  }

  getEnabledResources(): ResolvedPluginResources {
    const themes: ResolvedPluginResource[] = []
    const skills: ResolvedPluginResource[] = []
    const assets: ResolvedPluginResource[] = []
    for (const record of this.records.values()) {
      if (!record.enabled) {
        continue
      }
      const plugin = this.loaded.get(record.id)
      if (!plugin) {
        continue
      }
      for (const rel of plugin.manifest.resources.themes) {
        themes.push({ pluginId: plugin.id, relativePath: rel, path: path.join(plugin.rootDir, rel) })
      }
      for (const rel of plugin.manifest.resources.skills) {
        skills.push({ pluginId: plugin.id, relativePath: rel, path: path.join(plugin.rootDir, rel) })
      }
      for (const rel of plugin.manifest.resources.assets) {
        assets.push({ pluginId: plugin.id, relativePath: rel, path: path.join(plugin.rootDir, rel) })
      }
    }
    return { themes, skills, assets }
  }

  async resolveResourcePath(pluginId: string, relPath: string): Promise<string> {
    const record = this.records.get(pluginId)
    if (!record) {
      throw new Error(`未找到已安装插件：${pluginId}`)
    }
    if (!safeRelativePath(relPath)) {
      throw new Error(`非法资源路径：${relPath}`)
    }
    const allowed = listManifestResourceRoots(record.manifest).some(
      (root) => relPath === root || relPath.startsWith(`${root}/`),
    )
    if (!allowed) {
      throw new Error(`路径不属于插件 "${pluginId}" 声明的资源范围：${relPath}`)
    }
    return assertSafePluginPath(record.installPath, relPath)
  }

  dispose(): void {
    this.loaded.clear()
    this.errors.clear()
  }
}
