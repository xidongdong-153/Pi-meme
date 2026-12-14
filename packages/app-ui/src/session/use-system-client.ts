import { computerOperations, desktopComputer } from '@pi-meme/contracts/computer-use'
import { useEffect, useRef } from 'react'
import type { DesktopBridge } from '@pi-meme/contracts/desktop'
import type { BrowserPlatform } from '@pi-meme/contracts/browser'
import {
  browserAgentOperations,
  browserTaskOperations,
  browserWriteOperations,
  browserWaitDefaultMs,
  normalizeBrowserWaitOptions,
  type BrowserAgentTabSummary,
  type BrowserWaitObservation,
  type BrowserWaitResult,
} from '@pi-meme/contracts/browser-agent'
import { migrateAppearance, resolvedMode, resolveTheme } from '@pi-meme/settings/shared/appearance'
import { clientReadDefinitions, clientReadList, systemMetadataUrl } from '@pi-meme/contracts/system-client-reads'
import type { SystemClientRequest, SystemClientExecutionContext } from '@pi-meme/contracts/system-tools'
import type { Theme, AppearancePatch } from '@pi-meme/contracts/settings'
import type { AppearanceController } from '@pi-meme/settings/ui/appearance-provider'
import {
  readRevision,
  SystemReadError,
  type ReadErrorCode,
  type SystemReadErrorDetails,
} from '@pi-meme/contracts/system-read'
import { visualizationClientOperationDefinitions } from '@pi-meme/contracts/visualize'

const visualizationClientOperations = new Set(
  visualizationClientOperationDefinitions.map((definition) => definition.name),
)

async function callBrowser(
  agent: NonNullable<BrowserPlatform['agent']>,
  owner: string,
  request: SystemClientRequest,
  deadline = request.deadline,
) {
  const result = await agent(
    owner,
    request.operation.slice(8),
    request.args,
    deadline,
    request.executionId,
    request.agentName,
  )
  if (result && typeof result === 'object' && 'type' in result && result.type === 'browser-agent-read-error') {
    const failure = result as {
      type: 'browser-agent-read-error'
      errorCode: ReadErrorCode
      error: string
      errorDetails?: SystemReadErrorDetails
    }
    throw new SystemReadError(failure.errorCode, failure.error, failure.errorDetails)
  }
  return result
}

async function waitForBrowser(
  agent: NonNullable<BrowserPlatform['agent']>,
  owner: string,
  request: SystemClientRequest,
  context: SystemClientExecutionContext,
): Promise<BrowserWaitResult> {
  const startedAt = Date.now()
  const { timeoutMs = browserWaitDefaultMs } = normalizeBrowserWaitOptions(request.args)
  const deadline = Math.min(startedAt + timeoutMs, request.deadline - 1_500)
  const probeDeadline = deadline + 500
  let latest: BrowserWaitObservation | undefined
  for (;;) {
    await context.confirmPending()
    try {
      latest = (await callBrowser(agent, owner, request, probeDeadline)) as BrowserWaitObservation
    } catch (cause) {
      if (!latest || !(cause instanceof SystemReadError) || cause.code !== 'timeout' || Date.now() < deadline)
        throw cause
    }
    context.assertActive()
    const observedAt = Date.now()
    const remaining = deadline - observedAt
    if (latest.matched || remaining <= 0) {
      const { matched, ...observation } = latest
      return {
        ...observation,
        status: matched ? 'matched' : 'timed-out',
        elapsedMs: Math.max(0, observedAt - startedAt),
      }
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(250, remaining)))
  }
}

type BrowserExecution = { owner: string; registrationId: string }

function createBrowserClient(browser: BrowserPlatform) {
  const executions = new Map<string, BrowserExecution>()
  const writesByTab = new Map<string, Promise<unknown>>()
  // 同机所有会话共用协作档案。接管期间不能借其他标签、跳转或同源请求观察登录状态。
  const handoffs = new Map<string, { owner: string; executionId?: string }>()
  let handoffRevision = 0
  const unsubscribe = browser.onEvent((event) => {
    if (event.type === 'agent-handoff') {
      handoffs.set(event.tabId, { owner: event.owner, executionId: event.executionId })
      handoffRevision++
    } else if (event.type === 'agent-handoff-clear') {
      // 新挂载的客户端可能错过了接管事件，同样要作废交还前的请求。
      handoffs.delete(event.tabId)
      handoffRevision++
    }
  })
  const end = (executionId: string, preserveTabs: boolean) => {
    executions.delete(executionId)
    return browser.endAgent?.(executionId, preserveTabs)
  }
  return {
    unsubscribe,
    invalidate(registrationId: string) {
      for (const [id, execution] of executions) {
        if (execution.registrationId === registrationId) void end(id, true)?.catch(() => {})
      }
    },
    async execute(request: SystemClientRequest, context: SystemClientExecutionContext) {
      const { executionId, registrationId, operation } = request
      const owner = JSON.stringify([request.session.hostId, request.session.sessionId])
      const agent = browser.agent
      if (!agent || (browserTaskOperations.has(operation) && (!executionId || !browser.endAgent)))
        throw new SystemReadError('not-supported', '当前客户端或 Host 不支持此网页操作')
      const execution = executionId ? executions.get(executionId) : undefined
      if (execution && (execution.registrationId !== registrationId || execution.owner !== owner))
        throw new SystemReadError('permission-denied', '网页任务不属于当前会话或客户端')
      if (operation === 'browser.end') {
        if (executionId && execution) return end(executionId, request.preserveTabs !== false)
        return
      }
      const run = execution ?? { owner, registrationId }
      if (executionId && !execution) executions.set(executionId, run)
      const revision = handoffRevision
      const assertExecution = () => {
        context.assertActive()
        if (executionId && executions.get(executionId) !== run)
          throw new SystemReadError('cancelled', '本轮浏览任务已结束')
      }
      const assertActive = () => {
        assertExecution()
        if (operation === 'browser.taskStatus') return
        if (operation === 'browser.handOff' && typeof request.args[0] === 'string') {
          const manual = handoffs.get(request.args[0])
          if (manual?.owner === owner && manual.executionId === executionId) return
        }
        // 即使立即交还，也不能让旧队列、轮询或读回恢复。
        if (revision !== handoffRevision)
          throw new SystemReadError('cancelled', '网页控制权已变更，请重新读取页面，勿重放原操作', {
            reason: 'control-changed',
            retry: 'unsafe',
          })
        if (handoffs.size)
          throw new SystemReadError('permission-denied', '协作浏览器正由用户接管，请等待交还', {
            reason: 'user-control',
            retry: 'unsafe',
          })
      }
      const confirmPending = async () => {
        assertActive()
        await context.confirmPending()
        assertActive()
      }
      const call = async () => {
        await confirmPending()
        // handOff 本身会触发接管事件，仅由主进程在同一执行收到人工交还后完成。
        const result = await callBrowser(agent, owner, request).finally(
          operation === 'browser.handOff' ? assertExecution : assertActive,
        )
        if (operation === 'browser.handOff') {
          const response = result as { handedOff?: boolean; resumed?: boolean; tabId?: string } | undefined
          if (response?.handedOff !== true || response.resumed !== true || response.tabId !== request.args[0])
            throw new SystemReadError('cancelled', '未收到当前网页的交还确认，请停止操作')
        }
        return result
      }
      assertActive()
      if (operation === 'browser.waitFor')
        return waitForBrowser(agent, owner, request, { confirmPending, assertActive }).finally(assertActive)
      if (
        !browserWriteOperations.has(operation) ||
        operation === 'browser.handOff' ||
        operation === 'browser.open' ||
        operation === 'browser.finishTask' ||
        operation === 'browser.downloads.saveToWorkspace'
      )
        return call()
      const key = JSON.stringify([owner, request.args[0]])
      const previous = writesByTab.get(key)
      const current = previous ? previous.then(call, call) : call()
      writesByTab.set(key, current)
      try {
        return await current
      } finally {
        if (writesByTab.get(key) === current) writesByTab.delete(key)
      }
    },
  }
}

export function useSystemClient(
  bridge: DesktopBridge,
  browser?: BrowserPlatform,
  hostId?: string,
  appearanceBridge: DesktopBridge = bridge,
  readSnapshot?: (request: SystemClientRequest) => Promise<unknown>,
  readAppearance?: AppearanceController['getSystemSnapshot'],
  handleVisualization?: (request: SystemClientRequest, context: SystemClientExecutionContext) => Promise<unknown>,
) {
  const computer = desktopComputer()
  const environment = { computer, hostId, appearanceBridge, readSnapshot, readAppearance, handleVisualization }
  const latest = useRef(environment)
  latest.current = environment
  const client = useRef<ReturnType<NonNullable<DesktopBridge['registerSystemClient']>>>(undefined)
  const hasComputer = Boolean(computer)
  const hasBrowser = Boolean(browser?.agent)
  const hasBrowserInteraction = hasBrowser && browser?.agentInteraction === true
  const hasBrowserTasks = hasBrowserInteraction && Boolean(browser?.endAgent)
  const hasRead = Boolean(readSnapshot)
  const hasVisualization = Boolean(handleVisualization)
  const supportsProjectApps = Boolean(
    (window as Window & { piPlatform?: { getProjectApps?: unknown } }).piPlatform?.getProjectApps,
  )
  useEffect(() => {
    const remove = (event: Event) => {
      const detail = (event as CustomEvent<{ hostId: string; sessionIds: string[] }>).detail
      if (detail.hostId !== hostId) return
      for (const sessionId of detail.sessionIds) {
        try {
          localStorage.removeItem(`pi-meme:panels:v2:${JSON.stringify([hostId, sessionId])}`)
        } catch {
          /* 存储不可用不阻止资源清理。 */
        }
        if (browser) {
          const owner = JSON.stringify([hostId, sessionId])
          void browser
            .workspace(owner)
            .then(async (workspace) => {
              for (const tab of workspace.tabs) await browser.close(tab.id)
              await browser.saveWorkspace(owner, { tabs: [], annotations: [] })
            })
            .catch((cause) => console.error('删除会话后的网页清理失败', cause))
        }
      }
    }
    window.addEventListener('pi-meme:sessions-deleted', remove)
    return () => window.removeEventListener('pi-meme:sessions-deleted', remove)
  }, [browser, hostId])
  useEffect(() => {
    const browserClient = browser?.agent ? createBrowserClient(browser) : undefined
    const registration = bridge.registerSystemClient?.(
      async (request, context) => {
        const { computer, hostId, appearanceBridge, readSnapshot, handleVisualization } = latest.current
        if (!hostId || request.session.hostId !== hostId) throw new Error('客户端请求的 Host 身份不匹配')
        if (request.operation.startsWith('computer.')) {
          if (!computer || !request.executionId) throw new SystemReadError('not-supported', '当前客户端不支持电脑操控')
          if (request.operation === 'computer.end') return computer.release(request.registrationId, request.executionId)
          await context.confirmPending()
          const reply = await computer.execute(request)
          if (!reply.ok) throw new SystemReadError(reply.code, reply.message, reply.details)
          return reply.result
        }
        if (visualizationClientOperations.has(request.operation)) {
          if (!handleVisualization) throw new SystemReadError('not-supported', '当前客户端不支持可视化运行时 v2')
          return handleVisualization(request, context)
        }
        if (request.operation.startsWith('browser.')) {
          if (!browserClient) throw new SystemReadError('not-supported', '当前客户端不支持 Desktop 网页操作')
          if (request.operation === 'browser.list' || request.operation === 'browser.workspace') {
            const [result, panels] = await Promise.all([
              browserClient.execute(request, context),
              readSnapshot?.({ ...request, operation: 'client.panels', args: [] }) as
                Promise<{ layout?: { active: string } }> | undefined,
            ])
            const activePanelId = panels?.layout?.active
            const selected = (tab: BrowserAgentTabSummary) => activePanelId === `builtin:browser:${tab.id}`
            if (request.operation === 'browser.list' && Array.isArray(result))
              return (result as BrowserAgentTabSummary[]).map((tab) => ({ ...tab, selected: selected(tab) }))
            if (request.operation === 'browser.workspace') {
              const workspace = result as { tabs: BrowserAgentTabSummary[] }
              return {
                ...workspace,
                tabs: workspace.tabs.map((tab) => ({ ...tab, selected: selected(tab) })),
                selectedTabId: workspace.tabs.find(selected)?.id,
              }
            }
            return result
          }
          return browserClient.execute(request, context)
        }
        if (
          request.operation !== 'appearance.get' &&
          request.operation !== 'appearance.save' &&
          request.operation !== 'appearance.effective' &&
          !request.operation.startsWith('themes.')
        ) {
          if (!readSnapshot) throw new Error('客户端界面快照尚不可用')
          return readSnapshot(request)
        }
        const snapshot = await appearanceBridge.getSettings()
        const appearance = migrateAppearance(snapshot.settings, snapshot.themes)
        const revision = snapshot.appearanceRevision
        if (!revision) throw new Error('外观 Host 不支持受控保存，请更新服务')
        if (request.operation === 'appearance.get') return { appearance, revision }
        const themeMetadata = (theme: Theme) => ({
          id: theme.id,
          name: theme.name,
          appearance: theme.appearance,
          colors: theme.colors,
          fonts: theme.fonts,
          fontStyles: theme.fontStyles,
          tokens: theme.tokens,
          background: theme.background
            ? { ...theme.background, url: theme.background.url ? systemMetadataUrl(theme.background.url) : undefined }
            : undefined,
        })
        if (request.operation === 'themes.list')
          return {
            appearanceRevision: revision,
            ...clientReadList(
              snapshot.themes.map(({ id, name, appearance }) => ({ id, name, appearance })),
              request.args[0],
              'themes.list',
            ),
          }
        if (request.operation === 'themes.get') {
          if (typeof request.args[0] !== 'string') throw new Error('主题标识无效')
          const theme = snapshot.themes.find((theme) => theme.id === request.args[0])
          if (!theme) throw new Error('外观 Host 中不存在此主题')
          return { revision, theme: themeMetadata(theme) }
        }
        if (request.operation === 'appearance.effective') {
          const actual = latest.current.readAppearance?.()
          const systemDark = actual?.systemDark ?? window.matchMedia('(prefers-color-scheme: dark)').matches
          const systemReducedMotion =
            actual?.systemMotion ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches
          const effectiveSnapshot = actual?.snapshot ?? snapshot
          const effectiveAppearance = migrateAppearance(effectiveSnapshot.settings, effectiveSnapshot.themes)
          const mode = actual?.previewMode ?? resolvedMode(effectiveAppearance, systemDark)
          return {
            appearanceRevision: revision,
            revision: readRevision([effectiveAppearance, mode, systemReducedMotion]),
            appearance: effectiveAppearance,
            mode,
            systemDark,
            systemReducedMotion,
            pending: actual?.pending ?? 0,
            preview: Boolean(actual?.previewMode),
            reducedMotion:
              effectiveAppearance.reducedMotion === 'system'
                ? systemReducedMotion
                : effectiveAppearance.reducedMotion === 'on',
            theme: themeMetadata(resolveTheme(effectiveAppearance, effectiveSnapshot.themes, mode)),
          }
        }
        if (request.operation !== 'appearance.save') throw new Error('客户端操作不支持')
        if (typeof request.args[1] !== 'string') throw new Error('保存外观必须携带读取时的修订')
        const patch = request.args[0]
        if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('外观修改参数无效')
        const result = await appearanceBridge.saveAppearance({
          expectedRevision: request.args[1],
          operation: { type: 'patch', patch: patch as AppearancePatch },
        })
        if (result.status === 'conflict') throw new Error('外观已变化，请重新读取；本次修改未覆盖最新配置')
        return {
          appearance: migrateAppearance(result.snapshot.settings, result.snapshot.themes),
          revision: result.snapshot.appearanceRevision,
        }
      },
      (registrationId) => {
        browserClient?.invalidate(registrationId)
        void latest.current.computer?.release(registrationId).catch(() => {})
      },
    )
    client.current = registration
    return () => {
      client.current = undefined
      registration?.dispose()
      browserClient?.unsubscribe()
    }
  }, [bridge, browser])
  useEffect(() => {
    const operations = [
      ...(hasComputer ? computerOperations.map((op) => op.name) : []),
      'appearance.get',
      'appearance.save',
      ...(hasVisualization ? [...visualizationClientOperations] : []),
      ...clientReadDefinitions
        .filter((definition) =>
          definition.name === 'client.projectApps.list' && !supportsProjectApps
            ? false
            : definition.name.startsWith('browser.')
              ? hasBrowser
              : definition.name.startsWith('themes.') || definition.name === 'appearance.effective' || hasRead,
        )
        .map((definition) => definition.name),
      ...(hasBrowser
        ? [
            'browser.list',
            ...browserAgentOperations
              .filter(({ name }) => name === 'browser.read' || hasBrowserInteraction)
              .map(({ name }) => name),
            'browser.screenshot',
            'browser.open',
            'browser.navigate',
            'browser.close',
          ]
        : []),
    ]
    client.current?.updateOperations(operations.filter((name) => hasBrowserTasks || !browserTaskOperations.has(name)))
  }, [
    bridge,
    browser,
    hasBrowser,
    hasBrowserInteraction,
    hasBrowserTasks,
    hasComputer,
    hasRead,
    hasVisualization,
    supportsProjectApps,
  ])
}
