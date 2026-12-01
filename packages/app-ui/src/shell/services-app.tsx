import type { BrowserPlatform } from '@pi-meme/contracts/browser'
import type { PlatformAdapter } from '@pi-meme/contracts/host'
import { TooltipProvider } from '@pi-meme/ui/components/ui/tooltip'
import { AppearanceProvider } from '@pi-meme/settings/ui/appearance-provider'
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import type { SelectWorkspace } from '@pi-meme/contracts/sessions'
import { buildSidebarModel, sidebarManualOrders } from '@pi-meme/workspace/ui/sidebar/sidebar-model'
import { SessionSearchDialog } from '@pi-meme/workspace/ui/sidebar/session-search-dialog'
import { useSidebarManualOrders, useSidebarPreferences } from '@pi-meme/workspace/ui/sidebar/use-sidebar-preferences'
import { App } from '../app'
import { ErrorNotice } from '../layout/error-notice'
import { useSidebarLayout } from '../layout/use-sidebar-layout'
import { useWorkspaceView } from '../layout/use-workspace-view'
import { MultiServiceSidebar } from './multi-service-sidebar'
import { RemoteSettings } from './remote-settings'
import { serviceLabel, servicePaused, type ServiceController, type ServiceRegistry } from './service-ui'

function ServiceApp({
  client,
  ...props
}: Omit<ComponentProps<typeof App>, 'call'> & {
  client: ReturnType<ServiceRegistry['get']>
}) {
  const call = useCallback(<T,>(method: string, args?: unknown[]) => client.rpc<T>(method, args), [client])
  return <App {...props} call={call} />
}

export function ServicesApp({
  registry,
  browser,
  workspaceViewStorage,
  nativeWindow,
  onBootComplete,
}: {
  browser?: BrowserPlatform
  workspaceViewStorage?: PlatformAdapter['workspaceView']
  registry: ServiceRegistry
  nativeWindow: boolean
  onBootComplete?: () => void
}) {
  const [services, setServices] = useState(() => registry.list())
  const [activeId, setActiveId] = useState(registry.localServiceId)
  const sidebarLayout = useSidebarLayout()
  const workspaceView = useWorkspaceView(workspaceViewStorage)
  const [, setRevision] = useState(0)
  const [searchOpen, setSearchOpen] = useState(false)
  const {
    preferences,
    loaded: preferencesLoaded,
    error: preferenceError,
    save: savePreferences,
  } = useSidebarPreferences(registry.local.bridge)
  const openSearch = useCallback(() => setSearchOpen(true), [])
  const searchHistory = useCallback(
    (serviceId: string, query: string, paths: string[]) => {
      const service = registry.list().find((entry) => entry.id === serviceId)
      if (service && !service.local && service.clientStatus !== 'connected')
        return Promise.reject(new Error('远程未连接，仅能搜索已有标题摘要，正文搜索需恢复连接'))
      return registry.get(serviceId).bridge.searchSessions(query, paths)
    },
    [registry],
  )
  const controllers = useRef(new Map<string, ServiceController>())
  const navigation = useRef(0)
  const activeRef = useRef(activeId)
  activeRef.current = activeId
  const captureController = useCallback((id: string, controller: ServiceController) => {
    const previous = controllers.current.get(id)
    controllers.current.set(id, controller)
    if (
      previous?.sessions !== controller.sessions ||
      previous?.connection !== controller.connection ||
      previous?.switchingToPath !== controller.switchingToPath
    )
      setRevision((value) => value + 1)
  }, [])
  useEffect(() => registry.subscribe(() => setServices(registry.list())), [registry])
  useEffect(() => {
    void registry
      .initialize()
      .catch((cause: unknown) => controllers.current.get(registry.localServiceId)?.setError(String(cause)))
  }, [registry])
  const activate = (
    id: string,
    work: (controller: ServiceController, isCurrent: () => boolean) => Promise<boolean>,
  ): Promise<boolean> => {
    const source = controllers.current.get(activeRef.current)
    const service = registry.list().find((entry) => entry.id === id)
    if (service && servicePaused(service)) {
      source?.setError('连接已暂停，请先在远程设置中恢复连接')
      return Promise.resolve(false)
    }
    const controller = controllers.current.get(id)
    if (!controller) {
      source?.setError('会话界面尚未就绪，请稍后重试')
      return Promise.resolve(false)
    }
    const disabledReason = source?.navigationDisabledReason ?? controller.navigationDisabledReason
    if (disabledReason) {
      source?.setError(disabledReason)
      return Promise.resolve(false)
    }
    const transaction = ++navigation.current
    return (async () => {
      if (source?.editing) {
        await source.cancelEdit()
        source.setError('')
      }
      if (transaction !== navigation.current) return false
      return source?.beforeDeactivate?.() ?? true
    })()
      .then((allowed) => {
        const target = controllers.current.get(id)
        return allowed && transaction === navigation.current && target
          ? work(target, () => transaction === navigation.current)
          : false
      })
      .then((changed) => {
        if (!changed || transaction !== navigation.current) return false
        setActiveId(id)
        return true
      })
      .catch((cause: unknown) => {
        if (transaction === navigation.current) source?.setError(String(cause))
        return false
      })
  }
  async function changeLocation(id: string, input: SelectWorkspace) {
    const sourceId = activeRef.current
    const source = controllers.current.get(sourceId)
    const target = controllers.current.get(id)
    if (!source || !target || source.workspaceDisabledReason) return false
    const service = registry.list().find((entry) => entry.id === id)
    if (service && servicePaused(service)) {
      source.setError('连接已暂停，请先恢复连接')
      return false
    }
    const transaction = ++navigation.current
    if (!(await (source.beforeDeactivate?.() ?? true)) || transaction !== navigation.current) return false
    const sourceKey = source.connection.sessionKey
    const draft = source.captureDraft()
    if (id !== sourceId && draft.composer.attachments.some((attachment) => attachment.type === 'file')) {
      source.setError('请先发送或移除附件，再切换设备')
      return false
    }
    const changed = await target.selectLocation(input, id === sourceId ? undefined : draft)
    if (!changed || transaction !== navigation.current) return false
    if (id !== sourceId) {
      const latestSource = controllers.current.get(sourceId)
      const current = latestSource?.captureDraft()
      if (
        latestSource &&
        latestSource.connection.sessionKey === sourceKey &&
        current &&
        current.mode === draft.mode &&
        current.composer.draft === draft.composer.draft &&
        current.composer.attachments === draft.composer.attachments &&
        current.composer.selectedSkills === draft.composer.selectedSkills &&
        current.composer.mcpMentions === draft.composer.mcpMentions &&
        current.composer.pluginMentions === draft.composer.pluginMentions
      )
        latestSource.clearDraft()
    }
    setActiveId(id)
    return true
  }
  async function remove(id: string) {
    const service = registry.list().find((entry) => entry.id === id)
    if (service?.transport === 'ssh') controllers.current.get(id)?.assertRemoveAllowed?.()
    navigation.current++
    if (service?.transport === 'ssh') await registry.ssh.remove(id)
    else await registry.remove(id)
    controllers.current.delete(id)
    if (activeRef.current === id) setActiveId(registry.localServiceId)
  }
  const model = buildSidebarModel(
    services.map((service) => ({
      serviceId: service.id,
      snapshot: controllers.current.get(service.id)?.sessions ??
        service.sessions ?? {
          pinnedPaths: [],
          recents: [],
          projects: service.projects.map((project) => ({
            ...project,
            sessionCount: 0,
            lastModified: project.lastSelectedAt,
            sessions: [],
          })),
        },
    })),
    preferences,
  )
  useSidebarManualOrders(model, preferences, preferencesLoaded, savePreferences)
  const sidebar = (
    <MultiServiceSidebar
      services={services}
      registry={registry}
      controllers={controllers.current}
      activeId={activeId}
      model={model}
      preferences={preferences}
      preferencesLoaded={preferencesLoaded}
      preferenceError={preferenceError}
      sessionsLoading={Boolean(
        services.length &&
        services.every((service) => !controllers.current.get(service.id)?.sessions && !service.sessions) &&
        services.some(
          (service) => service.clientStatus === 'connecting' || controllers.current.get(service.id)?.sessionsLoading,
        ),
      )}
      onPreferencesChange={(patch) =>
        void savePreferences(
          patch.sortMode === 'manual' ? { ...patch, orders: sidebarManualOrders(model, preferences.orders) } : patch,
        )
      }
      onSearch={openSearch}
      onActivate={activate}
      onSettings={() => controllers.current.get(activeId)?.openSettings()}
    />
  )
  const imageSources = useMemo(
    () =>
      services.map((service) => ({
        id: service.id,
        label: serviceLabel(service),
        connected: service.clientStatus === 'connected' && !servicePaused(service),
        host: registry.get(service.id).host,
      })),
    [services, registry],
  )
  const pinnedKeys = services.flatMap((service) =>
    (controllers.current.get(service.id)?.sessions?.pinnedPaths ?? service.sessions?.pinnedPaths ?? []).map(
      (path) => `${service.id}:${path}`,
    ),
  )
  const remoteSettings = <RemoteSettings services={services} registry={registry} onRemove={remove} />
  if (!workspaceView.ready) return null
  return (
    <AppearanceProvider bridge={registry.local.bridge}>
      {workspaceView.error && (
        <ErrorNotice
          message={workspaceView.error}
          onDismiss={workspaceView.dismissError}
          onOpenSettings={() => controllers.current.get(activeId)?.openSettings()}
        />
      )}
      {services.map((service) => {
        const client = registry.get(service.id)
        return (
          <ServiceApp
            key={service.id}
            sidebarLayout={sidebarLayout}
            workspaceView={workspaceView}
            client={client}
            bridge={client.bridge}
            desktopUpdates={registry.local.bridge.desktopUpdates}
            host={client.host}
            plugins={client.plugins}
            hostId={service.hostId}
            hostAddress={service.address}
            hostLocal={service.local}
            browser={browser}
            nativeWindow={nativeWindow}
            localPlatform={service.local && client.nativePlatformAvailable}
            onHostConnection={() => {}}
            onBootComplete={onBootComplete}
            serviceUI={{
              serviceId: service.id,
              active: service.id === activeId,
              services,
              clientReads: { ssh: registry.ssh },
              imageSources,
              onImageSession: async (id, ref) => {
                const session = await registry.get(id).host.sessions.get(ref)
                if (!session.sessionFile) throw new Error('来源会话已不可用')
                const changed = await activate(id, async (controller) => {
                  if (!(await controller.switchSession(session.sessionFile!))) return false
                  controller.openChat?.()
                  return true
                })
                if (!changed) throw new Error('未能打开来源会话，请检查连接或未保存的更改')
              },
              onCreateImage: async (id, item, originIsCurrent = () => true) => {
                const service = registry.list().find((entry) => entry.id === id)
                if (!service || service.clientStatus !== 'connected' || servicePaused(service))
                  throw new Error('图片所属服务未连接，请恢复连接后重试')
                const sourceId = activeRef.current
                let failure: unknown
                const changed = await activate(id, async (controller, isCurrent) => {
                  if (id !== sourceId && !(await (controller.beforeDeactivate?.() ?? true))) return false
                  const owns = () => isCurrent() && originIsCurrent()
                  if (!owns()) return false
                  try {
                    return await controller.prepareImageDraft(item, owns)
                  } catch (cause) {
                    failure = cause
                    throw cause
                  }
                })
                if (!changed)
                  throw failure instanceof Error
                    ? failure
                    : new Error('未能准备图像创作，请检查连接或未保存的更改后重试')
              },
              sidebar,
              sidebarModel: model,
              pinnedKeys,
              onSwitchServiceSession: (id, sessionPath) =>
                activate(id, (controller) => controller.switchSession(sessionPath)),
              onNewServiceSessionInProject: (id, targetCwd) =>
                activate(id, async (controller) => {
                  const ok = await controller.newSessionInProject(targetCwd)
                  if (ok) controller.openChat?.()
                  return ok
                }),
              onToggleServicePin: async (id, path) => {
                const controller = controllers.current.get(id)
                if (controller) await controller.togglePin(path)
                else await registry.get(id).bridge.togglePin(path)
              },
              onRenameServiceSession: async (id, sessionPath, name) => {
                await registry.get(id).bridge.renameSession(sessionPath, name)
                await controllers.current.get(id)?.refreshMenu()
              },
              onDeleteServiceSession: async (id, sessionPath) => {
                const result = await registry.get(id).bridge.deleteSession(sessionPath)
                await controllers.current.get(id)?.applyMenuDeletion(result)
              },
              onRenameServiceProject: async (id, targetCwd, name) => {
                await registry.get(id).bridge.renameProject(targetCwd, name)
                await controllers.current.get(id)?.refreshMenu()
              },
              remoteSettings,
              onController: captureController,
              onLocation: changeLocation,
              onNavigate: (work) => activate(service.id, work),
              onSearch: openSearch,
              onSchedules: (id) =>
                activate(id, async (controller) => {
                  controller.openSchedules()
                  return true
                }),
              beforeRestart: () => {
                for (const controller of controllers.current.values()) controller.assertRestartAllowed()
              },
            }}
          />
        )
      })}
      <TooltipProvider delayDuration={200}>
        <SessionSearchDialog
          searchHistory={searchHistory}
          open={searchOpen}
          onOpenChange={setSearchOpen}
          entries={model.sessions}
          serviceLabels={Object.fromEntries(
            services
              .filter((service) => !service.local)
              .map((service) => [
                service.id,
                `远程 · ${serviceLabel(service)} · ${service.transport === 'ssh' ? 'SSH' : 'HTTPS'}`,
              ]),
          )}
          onSelect={(entry) => activate(entry.serviceId, (controller) => controller.switchSession(entry.session.path))}
        />
      </TooltipProvider>
    </AppearanceProvider>
  )
}
