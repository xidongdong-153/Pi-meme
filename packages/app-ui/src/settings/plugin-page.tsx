import { useId, useState } from 'react'
import { ArrowLeft, ChevronDown, Circle, FolderOpen, PanelRight, Plug, Plus, RefreshCw, Settings } from 'lucide-react'
import { systemPluginIcons } from '@pi-meme/ui/assets/builtin'
import type { PluginClient } from '@pi-meme/client/plugin-client'
import type { PlatformAdapter } from '@pi-meme/contracts/host'
import { pluginErrorCode, type PluginSummary } from '@pi-meme/contracts/plugins'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@pi-meme/ui/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@pi-meme/ui/components/ui/dropdown-menu'
import { Input } from '@pi-meme/ui/components/ui/input'
import { Switch } from '@pi-meme/ui/components/ui/switch'
import { CrossfadeText } from '@pi-meme/ui/components/crossfade-text'
import { SettingsCard, SettingsGroup, settingsControlClassName } from '@pi-meme/ui/components/settings'
import { cn } from '@pi-meme/ui/lib/utils'
import { builtinTools, type BuiltinToolMeta } from './builtin-tools'
import { CategoryTabs } from './category-tabs'
import { ResourceSettingsHeader as IntegrationHeader } from './resource-settings-header'

type CatalogEntry =
  | { kind: 'plugin'; id: string; name: string; description: string; plugin: PluginSummary }
  | { kind: 'builtin'; id: string; name: string; description: string; tool: BuiltinToolMeta }

function platformAdapter() {
  return (window as Window & { piPlatform?: PlatformAdapter }).piPlatform
}

function formatError(cause: unknown): string {
  return pluginErrorCode(cause).message
}

export function PluginPage({
  client,
  plugins,
  onChanged,
  onOpenSystem,
  onCreate,
  view = 'settings',
  selection,
  onSettings,
  searchQuery,
  embedded = false,
}: {
  client: PluginClient
  plugins: PluginSummary[]
  onChanged: () => Promise<void>
  onOpenSystem?: (id: string) => void
  onCreate?: () => boolean | Promise<boolean>
  view?: 'settings' | 'catalog'
  selection?: { id?: string; onChange: (id?: string) => void }
  onSettings?: () => void
  searchQuery?: string
  embedded?: boolean
}) {
  const listId = useId()
  const installInputId = useId()
  const [category, setCategory] = useState<'personal' | 'system'>('personal')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [removing, setRemoving] = useState<PluginSummary>()
  const [installOpen, setInstallOpen] = useState(false)
  const [installPath, setInstallPath] = useState('')
  const [installError, setInstallError] = useState('')
  const activeQuery = searchQuery ?? query
  const normalizedQuery = activeQuery.trim().toLowerCase()

  const personalEntries: CatalogEntry[] = plugins.map((plugin) => ({
    kind: 'plugin',
    id: plugin.id,
    name: plugin.name || plugin.id,
    description: plugin.description || '',
    plugin,
  }))
  const systemEntries: CatalogEntry[] = builtinTools.map((tool) => ({
    kind: 'builtin',
    id: tool.id,
    name: tool.name,
    description: tool.description,
    tool,
  }))
  const catalog = [...personalEntries, ...systemEntries]
  const activeId = selection ? selection.id : selected
  const detail = catalog.find((entry) => entry.id === activeId)
  const filtered = (category === 'system' ? systemEntries : personalEntries).filter((entry) =>
    `${entry.id} ${entry.name} ${entry.description}`.toLowerCase().includes(normalizedQuery),
  )

  const canPickDirectory = Boolean(platformAdapter()?.chooseDirectory)

  function select(id?: string) {
    if (selection) selection.onChange(id)
    else setSelected(id)
  }

  async function create() {
    if (creating) return
    setCreating(true)
    setError('')
    try {
      if (!(await onCreate?.())) setError('无法调用系统技能 Plugin Creator，请刷新插件或技能后再试。')
    } catch (cause) {
      setError(`无法创建插件会话：${formatError(cause)}`)
    } finally {
      setCreating(false)
    }
  }

  async function reloadAll() {
    if (refreshing || busy) return
    setRefreshing(true)
    setError('')
    try {
      await client.reload()
      await onChanged()
    } catch (cause) {
      setError(formatError(cause))
    } finally {
      setRefreshing(false)
    }
  }

  async function runAction(work: () => Promise<unknown>, successText?: string) {
    if (busy) return
    setBusy(true)
    setError('')
    setStatusMessage('')
    try {
      await work()
      await onChanged()
      if (successText) setStatusMessage(successText)
    } catch (cause) {
      setError(formatError(cause))
    } finally {
      setBusy(false)
    }
  }

  async function pickDirectory() {
    const adapter = platformAdapter()
    if (!adapter?.chooseDirectory) return
    setInstallError('')
    try {
      const chosen = await adapter.chooseDirectory()
      if (chosen) setInstallPath(chosen)
    } catch (cause) {
      setInstallError(formatError(cause))
    }
  }

  async function submitInstall() {
    const trimmed = installPath.trim()
    if (!trimmed) {
      setInstallError('请输入插件目录路径或 .pim 安装包路径。')
      return
    }
    if (busy) return
    setBusy(true)
    setInstallError('')
    setError('')
    setStatusMessage('')
    try {
      const { plugin } = await client.install({ sourcePath: trimmed })
      await onChanged()
      setInstallOpen(false)
      setInstallPath('')
      setStatusMessage(`已安装插件：${plugin.name || plugin.id}`)
      setCategory('personal')
      select(plugin.id)
    } catch (cause) {
      setInstallError(formatError(cause))
    } finally {
      setBusy(false)
    }
  }

  const settingsButton = onSettings && (
    <Button className={settingsControlClassName} variant="ghost" size="icon" aria-label="插件设置" onClick={onSettings}>
      <Settings />
    </Button>
  )

  return (
    <section aria-label="插件管理" className="min-w-0 space-y-6" aria-busy={busy}>
      {error && (
        <p role="alert" className="break-words text-xs text-destructive">
          {error}
        </p>
      )}
      {statusMessage && (
        <p role="status" className="text-xs text-muted-foreground">
          {statusMessage}
        </p>
      )}
      {detail ? (
        detail.kind === 'builtin' ? (
          <>
            <div className="flex items-center justify-between">
              <Button className={settingsControlClassName} variant="ghost" onClick={() => select(undefined)}>
                <ArrowLeft />
                返回插件
              </Button>
              {settingsButton}
            </div>
            <div className="flex min-w-0 items-center gap-3">
              <PluginIcon id={detail.id} builtin compact={view === 'settings'} />
              <div className="min-w-0">
                <h3 className="min-w-0 break-words text-chrome-title font-semibold">{detail.name}</h3>
                <p className="mt-1 text-chrome-xs text-muted-foreground">内置工具 · 始终启用</p>
              </div>
            </div>
            <p className="whitespace-pre-wrap text-chrome-sm leading-relaxed [overflow-wrap:anywhere]">
              {detail.description}
            </p>
            <SettingsCard>
              <dl className="px-4 py-3 text-chrome-sm">
                <dt className="font-medium">标识</dt>
                <dd className="mt-1 break-all font-mono text-chrome-xs text-muted-foreground">{detail.id}</dd>
              </dl>
            </SettingsCard>
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">随应用提供，始终启用。可在当前会话右侧栏打开。</p>
              <Button
                className={settingsControlClassName}
                variant="outline"
                disabled={!onOpenSystem}
                onClick={() => onOpenSystem?.(detail.id)}
              >
                <PanelRight />
                在聊天中打开
              </Button>
            </div>
          </>
        ) : (
          <PluginDetail
            plugin={detail.plugin}
            compact={view === 'settings'}
            busy={busy}
            settingsButton={settingsButton}
            onBack={() => select(undefined)}
            onToggleEnabled={(enabled) =>
              void runAction(
                () => client.setEnabled({ id: detail.plugin.id, enabled }),
                enabled ? '插件已启用。' : '插件已停用。',
              )
            }
            onReload={() => void runAction(() => client.reload(), '插件已重新加载。')}
            onUninstall={() => setRemoving(detail.plugin)}
          />
        )
      ) : (
        <>
          <IntegrationHeader
            query={activeQuery}
            onQuery={setQuery}
            hideSearch={searchQuery !== undefined}
            searchLabel="搜索插件"
            title={!embedded && view === 'catalog' ? '插件' : undefined}
            description={!embedded && view === 'catalog' ? '管理已安装的 Pi 插件与资源包。' : undefined}
            actions={
              <>
                <Button
                  className={settingsControlClassName}
                  variant="ghost"
                  size="icon"
                  aria-label="重新加载插件列表"
                  disabled={refreshing || busy}
                  onClick={() => void reloadAll()}
                >
                  <RefreshCw className={cn(refreshing && 'animate-spin')} />
                </Button>
                {!embedded && settingsButton}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button aria-label="添加插件" disabled={busy || creating} className={settingsControlClassName}>
                      添加
                      <ChevronDown className="size-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent side="bottom" align="end">
                    <DropdownMenuItem
                      onSelect={() => {
                        setInstallError('')
                        setInstallOpen(true)
                      }}
                    >
                      <FolderOpen />
                      安装本地插件
                    </DropdownMenuItem>
                    {onCreate && (
                      <DropdownMenuItem onSelect={() => void create()}>
                        <Plus />
                        创建插件
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            }
          >
            {view === 'catalog' ? (
              <h2 className="text-sm font-medium">
                已安装{' '}
                <CrossfadeText className="ml-2 text-muted-foreground">{String(personalEntries.length)}</CrossfadeText>
              </h2>
            ) : (
              <CategoryTabs
                label="插件类别"
                compact
                idPrefix={`${listId}-category`}
                value={category}
                onChange={setCategory}
                controls={listId}
                options={[
                  { id: 'personal', label: '个人', count: personalEntries.length },
                  { id: 'system', label: '系统', count: systemEntries.length },
                ]}
              />
            )}
          </IntegrationHeader>
          <div
            id={listId}
            role={view === 'settings' ? 'tabpanel' : undefined}
            aria-labelledby={view === 'settings' ? `${listId}-category-${category}` : undefined}
          >
            {filtered.length > 0 && (
              <ul
                aria-label="插件列表"
                className={
                  view === 'catalog'
                    ? 'grid grid-cols-1 gap-x-6 gap-y-2 xl:grid-cols-2'
                    : 'divide-y divide-border/40 overflow-hidden rounded-xl border border-border/70 bg-card/40'
                }
              >
                {filtered.map((entry) => {
                  const isBuiltin = entry.kind === 'builtin'
                  const enabled = entry.kind === 'builtin' ? true : entry.plugin.enabled
                  const hasError = entry.kind === 'plugin' && Boolean(entry.plugin.error)
                  const warningCount =
                    entry.kind === 'plugin' ? entry.plugin.diagnostics.filter((d) => d.level === 'warning').length : 0
                  const statusLabel = isBuiltin ? '始终启用' : hasError ? '加载异常' : enabled ? '已启用' : '已停用'
                  return (
                    <li
                      key={entry.id}
                      className={cn(
                        'flex min-w-0 items-center gap-3',
                        view === 'catalog'
                          ? 'rounded-2xl p-3 transition-colors hover:bg-secondary/60'
                          : 'px-4 py-3 text-xs',
                      )}
                    >
                      <button
                        type="button"
                        aria-label={`查看插件：${entry.id}`}
                        onClick={() => {
                          select(entry.id)
                          setStatusMessage('')
                        }}
                        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <PluginIcon id={entry.id} builtin={isBuiltin} compact={view === 'settings'} />
                        <span className="min-w-0">
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              className={cn(
                                'truncate font-medium',
                                view === 'catalog' ? 'text-chrome-base' : 'text-chrome-sm',
                              )}
                            >
                              {entry.name}
                            </span>
                            {entry.kind === 'plugin' && (
                              <span className="shrink-0 font-mono text-chrome-xs text-muted-foreground tabular-nums">
                                {entry.plugin.version}
                              </span>
                            )}
                            {warningCount > 0 && (
                              <span className="shrink-0 text-chrome-xs text-[var(--warning)]">{warningCount} 警告</span>
                            )}
                          </span>
                          <span
                            className={cn(
                              'mt-1 block truncate',
                              hasError ? 'text-destructive' : 'text-muted-foreground',
                              view === 'catalog' ? 'text-chrome-sm' : 'text-chrome-xs',
                            )}
                          >
                            {entry.kind === 'plugin' && entry.plugin.error
                              ? entry.plugin.error
                              : entry.description || '未提供说明'}
                          </span>
                        </span>
                      </button>
                      {isBuiltin && (
                        <span
                          className={cn(
                            'shrink-0 text-xs text-muted-foreground',
                            view === 'settings' && 'hidden sm:inline',
                          )}
                        >
                          始终启用
                        </span>
                      )}
                      {view === 'catalog' ? (
                        !isBuiltin && (
                          <span
                            className={cn('shrink-0 text-xs', hasError ? 'text-destructive' : 'text-muted-foreground')}
                          >
                            <CrossfadeText>{statusLabel}</CrossfadeText>
                          </span>
                        )
                      ) : (
                        <Switch
                          label={`${isBuiltin ? '内置工具' : '启用插件'}：${entry.name}`}
                          checked={enabled}
                          disabled={busy || isBuiltin}
                          onChange={(nextEnabled) => {
                            if (entry.kind === 'plugin') {
                              void runAction(
                                () => client.setEnabled({ id: entry.plugin.id, enabled: nextEnabled }),
                                nextEnabled ? '插件已启用。' : '插件已停用。',
                              )
                            }
                          }}
                        />
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
            {!filtered.length && (
              <p role="status" className="text-xs text-muted-foreground">
                <CrossfadeText>
                  {activeQuery ? '没有匹配的插件。' : category === 'system' ? '没有内置工具。' : '尚未安装插件。'}
                </CrossfadeText>
              </p>
            )}
          </div>
        </>
      )}

      <Dialog
        open={installOpen}
        onOpenChange={(open) => {
          if (!busy) {
            setInstallOpen(open)
            if (!open) setInstallError('')
          }
        }}
      >
        <DialogContent>
          <DialogTitle>安装本地插件</DialogTitle>
          <DialogDescription>输入插件目录路径或 .pim 安装包路径。同名插件将更新为新版本。</DialogDescription>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault()
              void submitInstall()
            }}
          >
            <div className="space-y-2">
              <label htmlFor={installInputId} className="text-xs font-medium">
                插件路径
              </label>
              <div className="flex gap-2">
                <Input
                  id={installInputId}
                  value={installPath}
                  onChange={(event) => {
                    setInstallPath(event.target.value)
                    setInstallError('')
                  }}
                  placeholder="/path/to/plugin 或 plugin.pim"
                  disabled={busy}
                  className="font-mono text-xs"
                />
                {canPickDirectory && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    className={settingsControlClassName}
                    onClick={() => void pickDirectory()}
                  >
                    选择文件夹
                  </Button>
                )}
              </div>
            </div>
            {installError && (
              <p role="alert" className="break-words text-xs text-destructive">
                {installError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                className={settingsControlClassName}
                onClick={() => setInstallOpen(false)}
              >
                取消
              </Button>
              <Button type="submit" disabled={busy || !installPath.trim()} className={settingsControlClassName}>
                {busy ? '安装中…' : '安装'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(removing)}
        onOpenChange={(open) => {
          if (!open && !busy) setRemoving(undefined)
        }}
      >
        <DialogContent size="confirm">
          <DialogTitle>卸载插件？</DialogTitle>
          <DialogDescription>将移除 {removing?.name || removing?.id} 的安装文件；已有会话记录保留。</DialogDescription>
          <div className="flex justify-end gap-2 pt-1">
            <Button
              className={cn(settingsControlClassName, 'px-3.5 text-chrome-sm')}
              variant="outline"
              disabled={busy}
              onClick={() => setRemoving(undefined)}
            >
              取消
            </Button>
            <Button
              className={cn(settingsControlClassName, 'px-3.5 text-chrome-sm')}
              variant="destructive"
              disabled={busy}
              onClick={() =>
                removing &&
                void runAction(async () => {
                  await client.uninstall({ id: removing.id })
                  setRemoving(undefined)
                  select(undefined)
                }, '插件已卸载。')
              }
            >
              卸载
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  )
}

function PluginDetail({
  plugin,
  compact,
  busy,
  settingsButton,
  onBack,
  onToggleEnabled,
  onReload,
  onUninstall,
}: {
  plugin: PluginSummary
  compact: boolean
  busy: boolean
  settingsButton?: React.ReactNode
  onBack: () => void
  onToggleEnabled: (enabled: boolean) => void
  onReload: () => void
  onUninstall: () => void
}) {
  const statusText = plugin.error ? '加载异常' : plugin.enabled ? '已启用' : '已停用'
  const hasResources =
    plugin.resources.themes.length > 0 || plugin.resources.skills.length > 0 || plugin.resources.assets.length > 0
  return (
    <>
      <div className="flex items-center justify-between">
        <Button className={settingsControlClassName} variant="ghost" onClick={onBack}>
          <ArrowLeft />
          返回插件
        </Button>
        {settingsButton}
      </div>
      <div className="flex min-w-0 items-center gap-3">
        <PluginIcon id={plugin.id} compact={compact} />
        <div className="min-w-0">
          <h3 className="min-w-0 break-words text-chrome-title font-semibold">{plugin.name || plugin.id}</h3>
          <p className="mt-1 text-chrome-xs text-muted-foreground">
            <CrossfadeText>{`${plugin.version} · ${statusText}`}</CrossfadeText>
          </p>
        </div>
      </div>
      <p className="whitespace-pre-wrap text-chrome-sm leading-relaxed [overflow-wrap:anywhere]">
        {plugin.description || '未提供说明'}
      </p>
      {plugin.error && (
        <p role="alert" className="whitespace-pre-wrap break-words text-chrome-sm text-destructive">
          {plugin.error}
        </p>
      )}
      <SettingsCard>
        <dl className="divide-y divide-border/40 text-chrome-sm">
          <div className="px-4 py-3">
            <dt className="font-medium">标识</dt>
            <dd className="mt-1 break-all font-mono text-chrome-xs text-muted-foreground">{plugin.id}</dd>
          </div>
          <div className="px-4 py-3">
            <dt className="font-medium">安装路径</dt>
            <dd className="mt-1 break-all font-mono text-chrome-xs text-muted-foreground">{plugin.installPath}</dd>
          </div>
          <div className="px-4 py-3">
            <dt className="font-medium">入口脚本</dt>
            <dd className="mt-1 text-chrome-xs text-muted-foreground">
              {plugin.hasEntry ? '包含 Pi Headless 扩展入口' : '仅包含静态资源'}
            </dd>
          </div>
        </dl>
      </SettingsCard>
      {(plugin.tools.length > 0 || plugin.commands.length > 0) && (
        <SettingsGroup title="扩展能力">
          <SettingsCard>
            <dl className="divide-y divide-border/40 text-chrome-sm">
              {plugin.tools.length > 0 && (
                <div className="px-4 py-3">
                  <dt className="font-medium">工具 ({plugin.tools.length})</dt>
                  <dd className="mt-1 flex flex-wrap gap-1">
                    {plugin.tools.map((tool) => (
                      <span
                        key={tool}
                        className="rounded-md bg-secondary px-2 py-0.5 font-mono text-chrome-xs text-foreground"
                      >
                        {tool}
                      </span>
                    ))}
                  </dd>
                </div>
              )}
              {plugin.commands.length > 0 && (
                <div className="px-4 py-3">
                  <dt className="font-medium">命令 ({plugin.commands.length})</dt>
                  <dd className="mt-1 flex flex-wrap gap-1">
                    {plugin.commands.map((command) => (
                      <span
                        key={command}
                        className="rounded-md bg-secondary px-2 py-0.5 font-mono text-chrome-xs text-foreground"
                      >
                        /{command}
                      </span>
                    ))}
                  </dd>
                </div>
              )}
            </dl>
          </SettingsCard>
        </SettingsGroup>
      )}
      {hasResources && (
        <SettingsGroup title="包含资源">
          <SettingsCard>
            <dl className="divide-y divide-border/40 text-chrome-sm">
              {plugin.resources.themes.length > 0 && (
                <div className="px-4 py-3">
                  <dt className="font-medium">主题 ({plugin.resources.themes.length})</dt>
                  <dd className="mt-1 break-all font-mono text-chrome-xs text-muted-foreground">
                    {plugin.resources.themes.join(', ')}
                  </dd>
                </div>
              )}
              {plugin.resources.skills.length > 0 && (
                <div className="px-4 py-3">
                  <dt className="font-medium">技能 ({plugin.resources.skills.length})</dt>
                  <dd className="mt-1 break-all font-mono text-chrome-xs text-muted-foreground">
                    {plugin.resources.skills.join(', ')}
                  </dd>
                </div>
              )}
              {plugin.resources.assets.length > 0 && (
                <div className="px-4 py-3">
                  <dt className="font-medium">资源文件 ({plugin.resources.assets.length})</dt>
                  <dd className="mt-1 break-all font-mono text-chrome-xs text-muted-foreground">
                    {plugin.resources.assets.join(', ')}
                  </dd>
                </div>
              )}
            </dl>
          </SettingsCard>
        </SettingsGroup>
      )}
      {plugin.diagnostics.length > 0 && (
        <SettingsGroup title="诊断信息">
          <SettingsCard>
            <ul className="divide-y divide-border/40 text-chrome-sm">
              {plugin.diagnostics.map((item, index) => (
                <li key={`${item.code}:${index}`} className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        'font-medium',
                        item.level === 'error' ? 'text-destructive' : 'text-[var(--warning)]',
                      )}
                    >
                      {item.level === 'error' ? '错误' : '警告'}
                    </span>
                    <span className="font-mono text-chrome-xs text-muted-foreground">{item.code}</span>
                    {item.capability && (
                      <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-chrome-xs text-muted-foreground">
                        {item.capability}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 break-words text-chrome-xs text-muted-foreground">{item.message}</p>
                </li>
              ))}
            </ul>
          </SettingsCard>
        </SettingsGroup>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          className={settingsControlClassName}
          variant="outline"
          disabled={busy}
          onClick={() => onToggleEnabled(!plugin.enabled)}
        >
          <CrossfadeText reserve={['停用插件', '启用插件']}>{plugin.enabled ? '停用插件' : '启用插件'}</CrossfadeText>
        </Button>
        <Button className={settingsControlClassName} variant="outline" disabled={busy} onClick={onReload}>
          重新加载
        </Button>
        <Button className={settingsControlClassName} variant="destructive" disabled={busy} onClick={onUninstall}>
          卸载插件
        </Button>
      </div>
    </>
  )
}

export function PluginIcon({
  id,
  builtin = false,
  compact = false,
  className,
}: {
  id: string
  builtin?: boolean
  compact?: boolean
  className?: string
}) {
  const systemIcon = builtin ? systemPluginIcons[id] : undefined
  const box = compact ? 'size-8' : 'size-12'
  if (systemIcon)
    return (
      <img
        aria-hidden
        alt=""
        src={systemIcon}
        className={cn(box, 'shrink-0 object-contain', className)}
        draggable={false}
      />
    )
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-secondary/50 text-muted-foreground',
        box,
        className,
      )}
    >
      <span className={cn('relative', compact ? 'size-4' : 'size-6')} aria-hidden="true">
        <Circle className="size-full" strokeWidth={1.6} />
        <Plug className="absolute inset-[18.75%] size-[62.5%] -rotate-45" strokeWidth={1.6} />
      </span>
    </span>
  )
}
