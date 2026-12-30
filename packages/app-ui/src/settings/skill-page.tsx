import { useCallback, useEffect, useId, useRef, useState } from 'react'
import {
  ArrowLeft,
  BookOpen,
  Check,
  Copy,
  Plus,
  RefreshCw,
  ChevronDown,
  Settings,
  Sparkles,
  Upload,
} from 'lucide-react'
import { systemSkillIcons } from '@pi-meme/ui/assets/builtin'
import type { ResourceCatalog, ResourceItem, ResourceSnapshot } from '@pi-meme/contracts/resources'
import type { BranchSkillUsage } from '@pi-meme/contracts/skills'
import type { PiSlashCommand } from '@pi-meme/contracts/pi'
import type { ResourceClient } from '@pi-meme/client/resource-client'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Input } from '@pi-meme/ui/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@pi-meme/ui/components/ui/dialog'
import { Switch } from '@pi-meme/ui/components/ui/switch'
import { badgeVariants } from '@pi-meme/ui/components/ui/badge'
import { SkillOriginBadge, skillOriginLabels } from '@pi-meme/ui/components/skill-origin-badge'
import { CollapsibleSection } from '@pi-meme/ui/components/ui/collapsible'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@pi-meme/ui/components/ui/select'
import { SettingsCard, settingsControlClassName } from '@pi-meme/ui/components/settings'
import { ResourceSettingsHeader as IntegrationHeader } from './resource-settings-header'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@pi-meme/ui/components/ui/dropdown-menu'
import { cn } from '@pi-meme/ui/lib/utils'
import { CrossfadeText } from '@pi-meme/ui/components/crossfade-text'
import { RevealContent } from '@pi-meme/ui/components/reveal-content'
import { CategoryTabs } from './category-tabs'

function skillAvailable(item: ResourceItem) {
  return item.enabled && !item.loadError && !item.conflict && !item.shadowedBy
}

function SkillBadges({ item, itemsById }: { item: ResourceItem; itemsById: ReadonlyMap<string, ResourceItem> }) {
  const winner = item.shadowedBy && itemsById.get(item.shadowedBy)
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <SkillOriginBadge origin={item.origin} symlink={item.symlink} />
      {item.loadError && <span className="text-chrome-xs text-destructive">无法加载</span>}
      {item.conflict && (
        <span className={cn(badgeVariants({ variant: 'warning' }), 'px-1.5 py-0 text-[10px]')}>同名冲突</span>
      )}
      {item.shadowedBy && (
        <span
          title={winner ? winner.sourcePath : undefined}
          className={cn(badgeVariants({ variant: 'secondary' }), 'px-1.5 py-0 text-[10px]')}
        >
          {winner ? `已被${skillOriginLabels[winner.origin]}覆盖` : '已被覆盖'}
        </span>
      )}
    </span>
  )
}

export function SkillPage({
  client,
  cwd,
  commands,
  skillUsages = [],
  resourceSnapshot,
  onUse,
  onCreate,
  onChanged,
  view = 'settings',
  onSettings,
  searchQuery,
  embedded = false,
}: {
  client: ResourceClient
  cwd?: string
  commands: PiSlashCommand[]
  skillUsages?: BranchSkillUsage[]
  resourceSnapshot?: ResourceSnapshot
  onUse: (command: PiSlashCommand) => void
  onCreate?: () => boolean | Promise<boolean>
  onChanged: () => Promise<void>
  view?: 'settings' | 'catalog'
  onSettings?: () => void
  searchQuery?: string
  embedded?: boolean
}) {
  const listId = useId()
  const [result, setResult] = useState<{ client: ResourceClient; cwd?: string; catalog: ResourceCatalog }>()
  const catalog = result?.client === client && result.cwd === cwd ? result.catalog : undefined
  const [query, setQuery] = useState('')
  const activeQuery = searchQuery ?? query
  const [category, setCategory] = useState<'personal' | 'system'>('personal')
  const [selected, setSelected] = useState<string>()
  const [scope, setScope] = useState<'host' | 'project'>('host')
  const [error, setError] = useState('')
  const [pendingActions, setPendingActions] = useState<ReadonlySet<string>>(() => new Set())
  const inFlight = useRef(new Set<string>())
  const busy = pendingActions.has('dialog')
  const [refreshing, setRefreshing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [installedExpanded, setInstalledExpanded] = useState(false)
  const [removing, setRemoving] = useState<ResourceItem>()
  const [editor, setEditor] = useState<{ item?: ResourceItem; name: string; content: string }>()
  const [dirty, setDirty] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [importPath, setImportPath] = useState('')
  const uploadRef = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  const load = useCallback(
    async (read = () => client.catalog(cwd)) => {
      const serial = ++request.current
      const catalog = await read()
      if (request.current === serial) setResult({ client, cwd, catalog })
    },
    [client, cwd],
  )
  useEffect(() => {
    void load().catch((cause) => setError(`无法读取技能：${String(cause)}`))
    const off = client.onChange(() => void load().catch((cause) => setError(String(cause))))
    return () => {
      request.current++
      off()
    }
  }, [client, load])

  async function refresh() {
    if (refreshing || busy) return false
    setRefreshing(true)
    setError('')
    try {
      await load(() => client.refresh(cwd))
      await onChanged()
      return true
    } catch (cause) {
      setError(String(cause))
      return false
    } finally {
      setRefreshing(false)
    }
  }

  async function action(work: () => Promise<ResourceCatalog>, key = 'dialog') {
    if (inFlight.current.has(key)) return false
    inFlight.current.add(key)
    setPendingActions(new Set(inFlight.current))
    setError('')
    try {
      await load(work)
      await onChanged()
      return true
    } catch (cause) {
      setError(String(cause))
      return false
    } finally {
      inFlight.current.delete(key)
      setPendingActions(new Set(inFlight.current))
    }
  }

  const items = catalog?.items.filter((item) => item.kind === 'skill') ?? []
  const personal = items.filter((item) => item.scope !== 'builtin')
  const system = items.filter((item) => item.scope === 'builtin')
  const itemsById = new Map(items.map((item) => [item.id, item]))
  const current = selected ? itemsById.get(selected) : undefined
  const matchesQuery = (item: ResourceItem) =>
    `${item.name} ${item.displayName ?? ''} ${item.description ?? ''} ${item.owner.name ?? ''} ${skillOriginLabels[item.origin]}`
      .toLowerCase()
      .includes(activeQuery.trim().toLowerCase())
  const filtered = (category === 'system' ? system : personal).filter(matchesQuery)
  const installed = items.filter(matchesQuery)
  const activePolicy = current && (scope === 'host' ? current.hostPolicy : current.projectPolicy)
  const policyEnabled =
    scope === 'host' ? (current?.hostPolicy?.enabled ?? current?.defaultPolicy?.enabled ?? true) : current?.enabled
  const policyInvocation =
    scope === 'host'
      ? (current?.hostPolicy?.invocation ?? current?.defaultPolicy?.invocation ?? 'automatic')
      : current?.invocation
  const command = current && commands.find((entry) => entry.source === 'skill' && entry.resourceId === current.id)
  const currentUsages = skillUsages.filter((usage) => usage.id === current?.id)
  const pinned = current && (resourceSnapshot?.skills ?? []).find((item) => item.id === current.id)
  const pending =
    current &&
    (pinned
      ? pinned.revision !== current.revision || !skillAvailable(current) || pinned.invocation !== current.invocation
      : resourceSnapshot
        ? skillAvailable(current)
        : command && command.resourceRevision !== current.revision)

  async function edit(item?: ResourceItem) {
    setError('')
    if (!item) {
      setEditor({ name: 'my-skill', content: '---\nname: my-skill\ndescription: 描述适用的任务和触发条件。\n---\n\n' })
      setDirty(false)
      return
    }
    try {
      const detail = await client.readSkill(item.id, cwd)
      if (!detail.item.editable || detail.item.revision !== item.revision)
        throw new Error('技能已变化或只读，请刷新后再试')
      setEditor({ item: detail.item, name: item.name, content: detail.content })
      setDirty(false)
    } catch (cause) {
      setError(String(cause))
    }
  }

  function state(item: ResourceItem) {
    if (!item.enabled) return '已停用'
    if (skillUsages.some((usage) => usage.id === item.id && !usage.inherited)) return '已读取'
    if (skillUsages.some((usage) => usage.id === item.id && usage.inherited)) return '继承读取记录'
    return item.invocation === 'manual' ? '仅手动调用' : '已启用'
  }

  function select(item: ResourceItem) {
    setSelected(item.id)
    setScope(item.scope === 'project' ? 'project' : 'host')
  }

  async function create() {
    if (creating) return
    setCreating(true)
    setError('')
    try {
      if (!(await onCreate?.())) setError('无法调用系统技能 Skill Creator，请刷新技能后再试。')
    } catch (cause) {
      setError(`无法创建技能会话：${String(cause)}`)
    } finally {
      setCreating(false)
    }
  }

  const settingsButton = onSettings && (
    <Button className={settingsControlClassName} variant="ghost" size="icon" aria-label="技能设置" onClick={onSettings}>
      <Settings />
    </Button>
  )

  return (
    <section aria-label="技能管理" className="min-w-0 space-y-6" aria-busy={busy}>
      <input
        hidden
        ref={uploadRef}
        type="file"
        accept=".md,.zip"
        aria-label="导入技能文件"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file) return
          void action(async () => {
            if (file.size > 32 * 1024 * 1024) throw new Error('技能文件不能超过 32 MiB')
            if (file.name.endsWith('.zip')) {
              const bytes = new Uint8Array(await file.arrayBuffer())
              const parts: string[] = []
              for (let offset = 0; offset < bytes.length; offset += 32768)
                parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 32768)))
              return client.import({ kind: 'skill', archiveBase64: btoa(parts.join('')) }, cwd)
            }
            return client.import({ kind: 'skill', content: await file.text() }, cwd)
          })
        }}
      />
      {error && (
        <p role="alert" className="break-words text-xs text-destructive">
          {error}
        </p>
      )}
      {catalog?.diagnostics.map((message) => (
        <p key={message} className="break-words text-xs text-destructive">
          {message}
        </p>
      ))}
      {current ? (
        <div className="flex flex-col gap-6">
          <div className="flex items-center justify-between">
            <Button className={settingsControlClassName} variant="ghost" onClick={() => setSelected(undefined)}>
              <ArrowLeft />
              返回技能
            </Button>
            {settingsButton}
          </div>
          <div className="flex min-w-0 items-center gap-3">
            <SkillIcon item={current} compact={view === 'settings'} />
            <div className="min-w-0">
              <h3 className="break-words text-chrome-title font-semibold">{current.displayName ?? current.name}</h3>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-chrome-xs text-muted-foreground">
                <SkillBadges item={current} itemsById={itemsById} />
                {!current.editable && <span>只读</span>}
                {!current.loadError && !current.conflict && !current.shadowedBy && (
                  <CrossfadeText>{state(current)}</CrossfadeText>
                )}
              </div>
            </div>
          </div>
          <p className="whitespace-pre-wrap text-xs leading-relaxed [overflow-wrap:anywhere]">
            {current.description || '未提供说明'}
          </p>
          <SettingsCard>
            <dl className="grid gap-3 px-4 py-3 text-xs">
              {Object.entries({
                ...(current.owner.type === 'app-package' ? { 所属安装包: current.owner.name ?? current.owner.id } : {}),
                版本: current.owner.version ?? current.revision.slice(0, 12),
              }).map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="mt-1 break-all font-mono text-xs">{value}</dd>
                </div>
              ))}
            </dl>
          </SettingsCard>
          <CollapsibleSection title="文件信息" className="bg-card/40 [&>button]:text-xs">
            <dl className="space-y-3 text-xs text-muted-foreground">
              {Object.entries({
                文件位置: current.sourcePath,
                ...(current.symlink?.targetPath ? { 链接目标: current.symlink.targetPath } : {}),
                ...(pinned && pinned.path !== current.sourcePath ? { 当前聊天副本: pinned.path } : {}),
              }).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className="mt-1 break-all font-mono">{value}</dd>
                </div>
              ))}
            </dl>
          </CollapsibleSection>
          <p className="text-xs text-muted-foreground">
            <CrossfadeText>
              {pending
                ? '当前聊天仍使用原版本，任务结束后更新。'
                : command
                  ? '可以在当前聊天中选择此技能。'
                  : '此技能暂不可用于当前聊天。'}
            </CrossfadeText>
          </p>
          {currentUsages.length > 0 && (
            <ul className="space-y-1 text-xs text-muted-foreground">
              {currentUsages.map((usage, index) => (
                <li key={`${usage.toolCallId ?? usage.messageTimestamp}-${index}`}>
                  {usage.inherited ? '来自上级任务' : usage.source === 'explicit' ? '手动选择' : '已读取'} · 版本{' '}
                  {usage.revision.slice(0, 12)}
                </li>
              ))}
            </ul>
          )}
          {current.loadError && (
            <p role="alert" className="break-words text-xs text-destructive">
              {current.loadError}
            </p>
          )}
          {current.diagnostics
            .filter((message) => message !== current.loadError)
            .map((message) => (
              <p key={message} className="break-words text-xs text-muted-foreground">
                {message}
              </p>
            ))}
          <div className="flex flex-wrap items-center gap-2">
            <Select value={scope} onValueChange={(value) => setScope(value as 'host' | 'project')}>
              <SelectTrigger aria-label="技能策略范围" className={cn(settingsControlClassName, 'w-auto min-w-36')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {current.scope !== 'project' && <SelectItem value="host">设备默认设置</SelectItem>}
                {cwd && <SelectItem value="project">仅当前项目</SelectItem>}
              </SelectContent>
            </Select>
            <Button
              className={settingsControlClassName}
              variant="outline"
              disabled={busy || !!current.loadError}
              onClick={() =>
                void action(() => client.setPolicy({ id: current.id, scope, cwd, enabled: !policyEnabled }))
              }
            >
              {policyEnabled ? '停用' : '启用'}
            </Button>
            {activePolicy && (
              <Button
                className={settingsControlClassName}
                variant="ghost"
                disabled={busy}
                onClick={() => void action(() => client.setPolicy({ id: current.id, scope, cwd, reset: true }))}
              >
                {scope === 'project' ? '使用设备默认设置' : '恢复默认设置'}
              </Button>
            )}
            <>
              <Button
                className={settingsControlClassName}
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void action(() =>
                    client.setPolicy({
                      id: current.id,
                      scope,
                      cwd,
                      invocation: policyInvocation === 'manual' ? 'automatic' : 'manual',
                    }),
                  )
                }
              >
                {policyInvocation === 'manual' ? '允许自动调用' : '设为仅手动'}
              </Button>
              <Button
                className={settingsControlClassName}
                disabled={!command || !skillAvailable(current) || busy || pending}
                onClick={() => command && onUse(command)}
              >
                用于当前聊天
              </Button>
              {current.editable && (
                <Button
                  className={settingsControlClassName}
                  variant="outline"
                  disabled={busy}
                  onClick={() => void edit(current)}
                >
                  编辑 SKILL.md
                </Button>
              )}
              <Button
                className={settingsControlClassName}
                variant="outline"
                disabled={busy || !!current.loadError}
                onClick={() =>
                  void action(() =>
                    client.import(
                      {
                        kind: 'skill',
                        from: { id: current.id, revision: current.revision },
                        name: `${current.name.split(':').at(-1)}-copy`,
                      },
                      cwd,
                    ),
                  )
                }
              >
                <Copy />
                复制为我的技能
              </Button>
            </>
            {current.removable && (
              <Button
                className={settingsControlClassName}
                variant="destructive"
                disabled={busy}
                onClick={() => setRemoving(current)}
              >
                卸载
              </Button>
            )}
          </div>
          {current.symlink?.isSymlink && (
            <p className="text-xs text-muted-foreground">请在链接源编辑，或复制为我的技能。</p>
          )}
        </div>
      ) : (
        <>
          <IntegrationHeader
            query={activeQuery}
            onQuery={setQuery}
            hideSearch={searchQuery !== undefined}
            searchLabel="搜索技能"
            title={!embedded && view === 'catalog' ? '技能' : undefined}
            description={!embedded && view === 'catalog' ? '通过技能，为聊天添加专门的工作方法。' : undefined}
            actions={
              <>
                <Button
                  className={settingsControlClassName}
                  variant="ghost"
                  size="icon"
                  aria-label="重新扫描技能"
                  disabled={refreshing || busy}
                  onClick={() => void refresh()}
                >
                  <RefreshCw className={cn(refreshing && 'animate-spin')} />
                </Button>
                {!embedded && settingsButton}
                {view === 'settings' && (
                  <Button
                    className={settingsControlClassName}
                    variant="outline"
                    disabled={busy}
                    onClick={() => setImportOpen(true)}
                  >
                    从设备目录导入
                  </Button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button aria-label="添加技能" disabled={busy || creating} className={settingsControlClassName}>
                      添加
                      <ChevronDown className="size-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent side="bottom" align="end">
                    <DropdownMenuItem onSelect={() => void create()}>
                      <Sparkles />
                      {view === 'catalog' ? '创建技能' : '使用向导创建技能'}
                    </DropdownMenuItem>
                    {view === 'settings' && (
                      <>
                        <DropdownMenuItem onSelect={() => void edit()}>
                          <Plus />
                          新建技能
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => uploadRef.current?.click()}>
                          <Upload />
                          导入技能文件
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            }
          >
            {view === 'catalog' && (
              <section aria-label="已安装技能" className="space-y-3">
                <h2 className="border-b border-border pb-3 text-xs font-medium">
                  已安装{' '}
                  <CrossfadeText className="ml-2 text-muted-foreground">
                    {catalog ? String(installed.length) : '—'}
                  </CrossfadeText>
                </h2>
                <RevealContent ready={Boolean(catalog)}>
                  <div>
                    <SkillCatalogList
                      label="已安装技能列表"
                      items={installed.slice(0, 6)}
                      itemsById={itemsById}
                      onSelect={select}
                    />
                    <div
                      id="installed-skill-more"
                      aria-hidden={!installedExpanded}
                      inert={!installedExpanded}
                      className={cn(
                        'grid transition-[grid-template-rows,opacity] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
                        installedExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
                      )}
                    >
                      <div className="min-h-0 overflow-hidden">
                        <div className="pt-2">
                          <SkillCatalogList
                            label="更多已安装技能"
                            items={installed.slice(6)}
                            itemsById={itemsById}
                            onSelect={select}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                  {installed.length > 6 && (
                    <Button
                      variant="ghost"
                      aria-expanded={installedExpanded}
                      aria-controls="installed-skill-more"
                      onClick={() => setInstalledExpanded((value) => !value)}
                      className={cn(settingsControlClassName, 'text-muted-foreground')}
                    >
                      {installedExpanded
                        ? '收起已安装技能'
                        : `查看 ${installed
                            .slice(6, 8)
                            .map((item) => item.displayName ?? item.name)
                            .join('、')}${installed.length > 8 ? `，另有 ${installed.length - 8} 项` : ''}`}
                      <ChevronDown
                        className={cn(
                          'size-4 transition-transform duration-250 motion-reduce:transition-none',
                          installedExpanded && 'rotate-180',
                        )}
                      />
                    </Button>
                  )}
                  {catalog && !installed.length && (
                    <p role="status" className="py-4 text-xs text-muted-foreground">
                      {query.trim() ? '没有匹配的技能。' : '暂无已安装技能。'}
                    </p>
                  )}
                </RevealContent>
              </section>
            )}
            <CategoryTabs
              label="技能类别"
              compact={view === 'settings'}
              idPrefix={`${listId}-category`}
              value={category}
              onChange={setCategory}
              controls={listId}
              options={[
                { id: 'personal', label: '个人', count: catalog ? personal.length : undefined },
                { id: 'system', label: '系统', count: catalog ? system.length : undefined },
              ]}
            />
          </IntegrationHeader>
          <RevealContent ready={Boolean(catalog)}>
            <div id={listId} role="tabpanel" aria-labelledby={`${listId}-category-${category}`}>
              {filtered.length > 0 &&
                (view === 'catalog' ? (
                  <SkillCatalogList label="技能列表" items={filtered} itemsById={itemsById} onSelect={select} />
                ) : (
                  <ul
                    className="divide-y divide-border/40 overflow-hidden rounded-xl border border-border/70 bg-card/40"
                    aria-label="技能列表"
                  >
                    {filtered.map((item) => {
                      const project = item.scope === 'project'
                      return (
                        <li key={item.id} className="flex min-w-0 items-center gap-3 px-4 py-3 text-xs">
                          <button
                            type="button"
                            aria-label={`查看技能：${item.name}`}
                            onClick={() => {
                              select(item)
                            }}
                            className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <SkillIcon item={item} compact />
                            <span className="min-w-0">
                              <span className="block truncate text-chrome-sm font-medium">
                                {item.displayName ?? item.name}
                              </span>
                              <span className="mt-1 block truncate text-chrome-xs text-muted-foreground">
                                {item.shortDescription ?? item.description ?? '未提供说明'}
                              </span>
                            </span>
                          </button>
                          <SkillBadges item={item} itemsById={itemsById} />
                          <Switch
                            label={`启用技能：${item.displayName ?? item.name}`}
                            checked={
                              project
                                ? (item.projectPolicy?.enabled ?? item.enabled)
                                : (item.hostPolicy?.enabled ?? item.defaultPolicy.enabled ?? true)
                            }
                            disabled={pendingActions.has(item.id) || !!item.loadError}
                            onChange={(enabled) =>
                              void action(
                                () =>
                                  client.setPolicy({ id: item.id, scope: project ? 'project' : 'host', cwd, enabled }),
                                item.id,
                              )
                            }
                          />
                        </li>
                      )
                    })}
                  </ul>
                ))}
              {!filtered.length && (
                <p role="status" className="text-xs text-muted-foreground">
                  <CrossfadeText>
                    {activeQuery.trim()
                      ? '没有匹配的技能。'
                      : category === 'system'
                        ? '没有系统技能。'
                        : '没有个人技能。'}
                  </CrossfadeText>
                </p>
              )}
            </div>
          </RevealContent>
        </>
      )}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent>
          <DialogTitle>导入技能目录</DialogTitle>
          <DialogDescription>
            填写当前连接设备上含 SKILL.md 的技能目录，或独立 Markdown 技能文件的路径。
          </DialogDescription>
          <Input
            className={settingsControlClassName}
            aria-label="技能目录路径"
            value={importPath}
            onChange={(event) => setImportPath(event.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button className={settingsControlClassName} variant="outline" onClick={() => setImportOpen(false)}>
              取消
            </Button>
            <Button
              className={settingsControlClassName}
              disabled={busy || !importPath.trim()}
              onClick={() =>
                void action(async () => {
                  const next = await client.import({ kind: 'skill', path: importPath.trim() }, cwd)
                  setImportOpen(false)
                  setImportPath('')
                  return next
                })
              }
            >
              导入
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(editor)}
        onOpenChange={(open) => {
          if (!open && !dirty) setEditor(undefined)
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogTitle>{editor?.item ? '编辑技能' : '新建技能'}</DialogTitle>
          <DialogDescription>只编辑 SKILL.md。保存后生成新版本，正在进行的任务继续使用原版本。</DialogDescription>
          {!editor?.item && (
            <Input
              className={settingsControlClassName}
              aria-label="技能名称"
              placeholder="my-skill"
              value={editor?.name ?? ''}
              onChange={(event) => {
                setEditor(
                  (value) =>
                    value && {
                      ...value,
                      name: event.target.value,
                      content: value.content.replace(/^name:.*$/m, `name: ${event.target.value}`),
                    },
                )
                setDirty(true)
              }}
            />
          )}
          <textarea
            aria-label="SKILL.md 正文"
            className="min-h-80 w-full rounded-lg border border-border bg-background p-3 font-mono text-xs leading-relaxed"
            value={editor?.content ?? ''}
            onChange={(event) => {
              setEditor((value) => value && { ...value, content: event.target.value })
              setDirty(true)
            }}
          />
          <div className="flex justify-end gap-2">
            <Button
              className={settingsControlClassName}
              variant="outline"
              disabled={busy}
              onClick={() => {
                setEditor(undefined)
                setDirty(false)
              }}
            >
              {dirty ? '丢弃修改' : '取消'}
            </Button>
            <Button
              className={settingsControlClassName}
              disabled={busy || !editor || (!editor.item && !editor.name.trim())}
              onClick={() =>
                editor &&
                void action(async () => {
                  const next = await client.saveSkill(
                    {
                      id: editor.item?.id,
                      revision: editor.item?.revision,
                      name: editor.item ? undefined : editor.name.trim(),
                      content: editor.content,
                    },
                    cwd,
                  )
                  setEditor(undefined)
                  setDirty(false)
                  return next
                })
              }
            >
              保存
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(removing)}
        onOpenChange={(open) => {
          if (!open) setRemoving(undefined)
        }}
      >
        <DialogContent size="confirm">
          <DialogTitle>卸载「{removing?.displayName ?? removing?.name}」？</DialogTitle>
          <DialogDescription>
            {removing?.symlink?.isSymlink
              ? '仅移除软链接，不会删除源目录内容。'
              : '将删除此设备上的技能文件。已有聊天记录和正在使用的版本会保留。'}
          </DialogDescription>
          {removing && (
            <p className="break-all text-chrome-xs text-muted-foreground">技能入口：{removing.sourcePath}</p>
          )}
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
                void action(async () => {
                  const next = await client.remove(removing.id, cwd, {
                    revision: removing.revision,
                    linkOnly: !!removing.symlink?.isSymlink,
                  })
                  setRemoving(undefined)
                  setSelected(undefined)
                  return next
                })
              }
            >
              卸载
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-chrome-xs text-destructive">
              {error}
            </p>
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}

function SkillIcon({ item, compact = false }: { item: ResourceItem; compact?: boolean }) {
  const iconUrl = item.scope === 'builtin' ? systemSkillIcons[item.name] : undefined
  const box = compact ? 'size-8' : 'size-12'
  if (iconUrl)
    return <img aria-hidden alt="" src={iconUrl} className={cn(box, 'shrink-0 object-contain')} draggable={false} />
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full border border-border/70 text-muted-foreground',
        box,
      )}
    >
      <BookOpen className={compact ? 'size-4' : 'size-5'} strokeWidth={1.6} />
    </span>
  )
}

function SkillCatalogList({
  label,
  items,
  itemsById,
  onSelect,
}: {
  label: string
  items: ResourceItem[]
  itemsById: ReadonlyMap<string, ResourceItem>
  onSelect: (item: ResourceItem) => void
}) {
  return (
    <ul aria-label={label} className="grid grid-cols-1 gap-x-6 gap-y-2 xl:grid-cols-2">
      {items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            aria-label={`查看技能：${item.name}`}
            onClick={() => onSelect(item)}
            className="flex w-full min-w-0 items-center gap-3 rounded-2xl p-3 text-left transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <SkillIcon item={item} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 truncate text-chrome-base font-medium">{item.displayName ?? item.name}</span>
                <SkillBadges item={item} itemsById={itemsById} />
              </span>
              <span className="mt-1 block truncate text-chrome-sm text-muted-foreground">
                {item.shortDescription ?? item.description ?? '未提供说明'}
              </span>
            </span>
            {skillAvailable(item) && <Check aria-label="已启用" className="size-4 shrink-0 text-muted-foreground" />}
          </button>
        </li>
      ))}
    </ul>
  )
}
