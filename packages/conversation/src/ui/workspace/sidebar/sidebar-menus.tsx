import { createContext, useContext, useId, useRef, useState, type ReactNode } from 'react'
import {
  Copy,
  FolderOpen,
  Info,
  MessageSquareDot,
  MoreVertical,
  Pencil,
  Pin,
  PinOff,
  SquarePen,
  Trash2,
} from 'lucide-react'
import type { DesktopBridge, ProjectApp, WorkspaceDeletionResult } from '@pi-meme/contracts/desktop'
import type { PiProjectGroup, PiSessionSummary } from '@pi-meme/contracts/sessions'
import * as Context from '@pi-meme/ui/components/ui/context-menu'
import * as Dropdown from '@pi-meme/ui/components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pi-meme/ui/components/ui/dialog'
import { Button } from '@pi-meme/ui/components/ui/button'
import { SessionNameInput } from '@pi-meme/ui/components/session-name-input'
import { cn } from '@pi-meme/ui/lib/utils'
import { formatSessionTitle } from './session-title'

import type { SidebarSource } from './sidebar-source'
import { SessionDetails } from './session-details'
import { ProjectDetails } from './project-details'

export type MenuTarget =
  | { kind: 'project'; project: PiProjectGroup }
  | {
      kind: 'session'
      session: PiSessionSummary
      source?: SidebarSource
      projectName?: string
      projectCwd?: string
      onMarkUnread?: () => void
    }
export type SidebarMenuBridge = Pick<
  DesktopBridge,
  | 'getProjectApps'
  | 'openProject'
  | 'renameProject'
  | 'previewProjectDeletion'
  | 'removeProject'
  | 'renameSession'
  | 'suggestSessionName'
  | 'deleteSession'
>

type MenuState = {
  pinnedPaths: string[]
  disabledReason?: string
  apps: ProjectApp[]
  canOpenProject: boolean
  appsLoading: boolean
  appsError: string
  loadApps: () => void
  onNewSession: (cwd: string) => void
  onTogglePin: (path: string) => void
  onMarkUnread?: (sessionPath: string) => void
  details: (target: MenuTarget) => void
  rename: (target: MenuTarget) => void
  remove: (target: MenuTarget) => void
  open: (app: ProjectApp['id'], cwd: string) => void
  copy: (cwd: string) => void
  /** 由菜单项打开重命名/删除对话框时置位，用来阻止菜单把焦点抢回触发按钮。 */
  dialogOpening: { current: boolean }
  dialogTrigger: { current: HTMLElement | null }
}
const Menus = createContext<MenuState | null>(null)
export function useSidebarMenus() {
  const value = useContext(Menus)
  if (!value) throw new Error('侧栏菜单缺少操作上下文')
  return value
}

export function SidebarMenus({
  children,
  bridge,
  pinnedPaths,
  onNewSession,
  onTogglePin,
  onMarkUnread,
  onChanged,
  onDeleted,
  canOpenProject,
  disabledReason,
  remoteProjectDetails,
}: {
  canOpenProject: boolean
  disabledReason?: string
  remoteProjectDetails?: ReactNode
  children: ReactNode
  bridge: SidebarMenuBridge
  pinnedPaths: string[]
  onNewSession: (cwd: string) => void
  onTogglePin: (path: string) => void
  onMarkUnread?: (sessionPath: string) => void
  onChanged: () => Promise<void>
  onDeleted: (result: WorkspaceDeletionResult) => Promise<void>
}) {
  const renameFormId = useId()
  const [apps, setApps] = useState<ProjectApp[]>([])
  const [appsLoading, setAppsLoading] = useState(false)
  const [appsError, setAppsError] = useState('')
  const appsLock = useRef(false)
  const [action, setAction] = useState<{ kind: 'rename' | 'delete' | 'details'; target: MenuTarget } | null>(null)
  const [name, setName] = useState('')
  const [preview, setPreview] = useState<{ paths: string[]; warnings: string[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const dialogOpening = useRef(false)
  const dialogTrigger = useRef<HTMLElement | null>(null)
  const prepare = (kind: 'rename' | 'delete', target: MenuTarget) => {
    if (disabledReason) {
      setNotice(disabledReason)
      return
    }
    dialogOpening.current = true
    setError('')
    setPreview(null)
    setName(target.kind === 'project' ? target.project.name : formatSessionTitle(target.session))
    setAction({ kind, target })
    if (kind === 'delete' && target.kind === 'project') {
      setBusy(true)
      lock.current = true
      void bridge
        .previewProjectDeletion(target.project.cwd)
        .then(setPreview)
        .catch((cause) => setError(String(cause)))
        .finally(() => {
          lock.current = false
          setBusy(false)
        })
    }
  }
  const report = (work: Promise<unknown>) => {
    setNotice('')
    void work.catch((cause) => setNotice(String(cause)))
  }
  const submit = async () => {
    if (!action || action.kind === 'details' || lock.current) return
    if (disabledReason) {
      setError(disabledReason)
      return
    }
    lock.current = true
    setBusy(true)
    setError('')
    const target = action.target
    try {
      if (action.kind === 'rename') {
        const next = name.replace(/[\r\n]+/g, ' ').trim()
        if (!next) throw new Error('名称不能为空')
        if (target.kind === 'project') await bridge.renameProject(target.project.cwd, next)
        else await bridge.renameSession(target.session.path, next)
        await onChanged()
      } else {
        const result =
          target.kind === 'project'
            ? await bridge.removeProject(target.project.cwd, preview!.paths)
            : await bridge.deleteSession(target.session.path)
        await onDeleted(result)
        if (result.warnings?.length) setNotice(result.warnings.join('\n'))
        if (result.errors.length)
          throw new Error(`已删除 ${result.deletedPaths.length} 个会话。${result.errors.join('\n')}`)
      }
      setAction(null)
    } catch (cause) {
      setError(String(cause))
      if (action.kind === 'delete' && target.kind === 'project') {
        setPreview(null)
        try {
          setPreview(await bridge.previewProjectDeletion(target.project.cwd))
        } catch (refreshCause) {
          setError(`${String(cause)}\n${String(refreshCause)}`)
        }
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  const value: MenuState = {
    pinnedPaths,
    disabledReason,
    dialogOpening,
    dialogTrigger,
    apps,
    canOpenProject,
    appsLoading,
    appsError,
    onNewSession,
    onTogglePin,
    onMarkUnread,
    loadApps: async () => {
      if (!canOpenProject || appsLock.current) return
      appsLock.current = true
      setAppsLoading(true)
      setAppsError('')
      try {
        setApps(await bridge.getProjectApps())
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause)
        const prefix = '无法识别本机应用：'
        setAppsError(message.includes(prefix) ? message.slice(message.indexOf(prefix)) : `${prefix}${message}`)
        setApps((previous) =>
          previous.some((app) => app.id === 'finder')
            ? previous
            : [{ id: 'finder', name: '系统文件管理器' }, ...previous],
        )
      } finally {
        appsLock.current = false
        setAppsLoading(false)
      }
    },
    details: (target) => {
      dialogOpening.current = true
      setPreview(null)
      setError('')
      setAction({ kind: 'details', target })
    },
    rename: (target) => prepare('rename', target),
    remove: (target) => prepare('delete', target),
    open: (app, cwd) => report(bridge.openProject(app, cwd)),
    copy: (cwd) => report(navigator.clipboard.writeText(cwd)),
  }
  const isDetails = action?.kind === 'details'
  const isRename = action?.kind === 'rename'
  const project = action?.target.kind === 'project' ? action.target.project : undefined
  return (
    <Menus.Provider value={value}>
      {children}
      {notice && (
        <div
          role="alert"
          className="fixed bottom-4 left-4 z-50 max-w-sm rounded-lg border border-border bg-card px-3 py-2 text-chrome-xs text-destructive whitespace-pre-wrap break-all"
        >
          {notice}
        </div>
      )}
      <Dialog
        open={Boolean(action)}
        onOpenChange={(open) => {
          if (!open && !lock.current) setAction(null)
        }}
      >
        <DialogContent
          size={isDetails ? 'lg' : isRename ? 'default' : 'confirm'}
          className={isDetails ? 'w-[calc(100vw-2rem)] overflow-y-auto' : undefined}
          onCloseAutoFocus={(event) => {
            const trigger = dialogTrigger.current
            dialogTrigger.current = null
            if (trigger?.isConnected) {
              event.preventDefault()
              trigger.focus()
            }
          }}
          onOpenAutoFocus={(event) => {
            if (isDetails && event.target instanceof HTMLElement) {
              event.preventDefault()
              event.target.focus({ preventScroll: true })
            } else if (isRename) {
              event.preventDefault()
              input.current?.focus()
              input.current?.select()
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {isDetails
                ? project
                  ? '项目详情'
                  : '会话详情'
                : isRename
                  ? project
                    ? '编辑项目名称'
                    : '重命名会话'
                  : project
                    ? '移除项目并删除全部会话'
                    : '永久删除会话'}
            </DialogTitle>
            <DialogDescription className="break-words [overflow-wrap:anywhere]">
              {isDetails
                ? action.target.kind === 'project'
                  ? action.target.project.name
                  : formatSessionTitle(action.target.session, { full: true })
                : isRename
                  ? project
                    ? '仅修改显示名称，磁盘目录不变。'
                    : '修改此会话的显示名称。'
                  : project
                    ? `将停止所属会话中正在运行或暂停的任务及活动服务，永久删除 ${preview?.paths.length ?? '…'} 个会话，并移除项目。项目目录、代码和附件文件保留。此操作无法撤销。`
                    : '将停止此会话中正在运行或暂停的任务及活动服务，并永久删除会话及其全部消息分支。此操作无法撤销。'}
            </DialogDescription>
          </DialogHeader>
          {project && !isDetails && (
            <p className="rounded-lg border border-border/60 bg-secondary/40 px-3 py-2 font-mono text-chrome-xs text-muted-foreground break-all">
              {project.cwd}
            </p>
          )}
          {isDetails ? (
            action.target.kind === 'project' ? (
              (remoteProjectDetails ?? <ProjectDetails project={action.target.project} />)
            ) : (
              <SessionDetails
                session={action.target.session}
                source={action.target.source}
                projectName={action.target.projectName}
              />
            )
          ) : isRename ? (
            <form
              id={renameFormId}
              onSubmit={(event) => {
                event.preventDefault()
                void submit()
              }}
            >
              <SessionNameInput
                key={action.target.kind === 'session' ? action.target.session.path : action.target.project.cwd}
                ref={input}
                aria-label="名称"
                value={name}
                disabled={busy}
                suggestion={
                  action.target.kind === 'session'
                    ? { path: action.target.session.path, load: bridge.suggestSessionName }
                    : undefined
                }
                onNameChange={setName}
              />
            </form>
          ) : (
            action?.target.kind === 'session' && (
              <p className="rounded-lg border border-border/60 bg-secondary/40 px-3 py-2 text-chrome-base font-medium text-foreground break-words [overflow-wrap:anywhere]">
                {formatSessionTitle(action.target.session)}
              </p>
            )
          )}
          {preview?.warnings.map((warning) => (
            <p key={warning} className="text-chrome-xs text-muted-foreground break-all">
              {warning}
            </p>
          ))}
          {error && (
            <p role="alert" className="text-chrome-sm text-destructive whitespace-pre-wrap break-all">
              {error}
            </p>
          )}
          <DialogFooter className="pt-1">
            <Button variant="outline" className="px-3.5 text-chrome-sm" disabled={busy} onClick={() => setAction(null)}>
              {isDetails ? '关闭' : '取消'}
            </Button>
            {!isDetails && (
              <Button
                variant={isRename ? 'default' : 'destructive'}
                className="px-3.5 text-chrome-sm"
                disabled={busy || (isRename ? !name.trim() : Boolean(project && !preview))}
                onClick={() => void submit()}
              >
                {busy ? '处理中…' : isRename ? '保存' : '永久删除'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Menus.Provider>
  )
}

function MenuItems({ target, kind }: { target: MenuTarget; kind: 'context' | 'dropdown' }) {
  const menus = useSidebarMenus()
  const Item = kind === 'context' ? Context.ContextMenuItem : Dropdown.DropdownMenuItem
  const Separator = kind === 'context' ? Context.ContextMenuSeparator : Dropdown.DropdownMenuSeparator
  const Sub = kind === 'context' ? Context.ContextMenuSub : Dropdown.DropdownMenuSub
  const SubTrigger = kind === 'context' ? Context.ContextMenuSubTrigger : Dropdown.DropdownMenuSubTrigger
  const SubContent = kind === 'context' ? Context.ContextMenuSubContent : Dropdown.DropdownMenuSubContent
  const itemClassName = 'rounded-xl'
  const subContentClassName = 'min-w-44 rounded-2xl p-1'

  if (target.kind === 'session') {
    const { session } = target
    const sessionPinned = menus.pinnedPaths.includes(session.path)
    const sessionProjectCwd =
      target.projectCwd ??
      (session.workspaceKind === 'standalone' ? undefined : (session.sourceProjectCwd ?? session.cwd) || undefined)
    const projectPinned = Boolean(sessionProjectCwd && menus.pinnedPaths.includes(sessionProjectCwd))
    const handleMarkUnread =
      target.onMarkUnread ?? (menus.onMarkUnread ? () => menus.onMarkUnread?.(session.path) : undefined)
    const showMarkUnread = Boolean(handleMarkUnread && !session.unread)
    const fullTitle = formatSessionTitle(session, { full: true })

    return (
      <>
        {menus.disabledReason && (
          <p className="max-w-64 px-2 py-2 text-chrome-xs text-muted-foreground">{menus.disabledReason}</p>
        )}
        <Item className={itemClassName} disabled={Boolean(menus.disabledReason)} onSelect={() => menus.rename(target)}>
          <Pencil />
          重命名
        </Item>
        <Item
          className={itemClassName}
          disabled={Boolean(menus.disabledReason)}
          onSelect={() => menus.onTogglePin(session.path)}
        >
          {sessionPinned ? <PinOff /> : <Pin />}
          {sessionPinned ? '取消置顶此会话' : '置顶此会话'}
        </Item>
        {sessionProjectCwd && (
          <Item
            className={itemClassName}
            disabled={Boolean(menus.disabledReason)}
            onSelect={() => menus.onTogglePin(sessionProjectCwd)}
          >
            {projectPinned ? <PinOff /> : <Pin />}
            {projectPinned ? '取消置顶项目' : '置顶项目'}
          </Item>
        )}
        {showMarkUnread && (
          <Item
            className={itemClassName}
            disabled={Boolean(menus.disabledReason)}
            onSelect={() => handleMarkUnread?.()}
          >
            <MessageSquareDot />
            标记为未读
          </Item>
        )}
        <Item className={itemClassName} onSelect={() => menus.details(target)}>
          <Info />
          会话详情
        </Item>
        <Separator />
        <Sub>
          <SubTrigger className={cn(itemClassName, 'data-[state=open]:bg-secondary')}>
            <Copy />
            复制
          </SubTrigger>
          <SubContent className={subContentClassName}>
            <Item className={itemClassName} onSelect={() => menus.copy(fullTitle)}>
              复制标题
            </Item>
            {sessionProjectCwd && (
              <Item className={itemClassName} onSelect={() => menus.copy(sessionProjectCwd)}>
                复制项目路径
              </Item>
            )}
            <Item className={itemClassName} onSelect={() => menus.copy(session.path)}>
              复制会话路径
            </Item>
            <Item className={itemClassName} onSelect={() => menus.copy(session.id)}>
              复制会话 ID
            </Item>
          </SubContent>
        </Sub>
        <Separator />
        <Item
          disabled={Boolean(menus.disabledReason)}
          className={cn(itemClassName, 'text-destructive data-[highlighted]:text-destructive')}
          onSelect={() => menus.remove(target)}
        >
          <Trash2 />
          永久删除
        </Item>
      </>
    )
  }

  const path = target.project.cwd
  const pinned = menus.pinnedPaths.includes(path)
  return (
    <>
      {menus.disabledReason && (
        <p className="max-w-64 px-2 py-2 text-chrome-xs text-muted-foreground">{menus.disabledReason}</p>
      )}
      <Item
        className={itemClassName}
        disabled={Boolean(menus.disabledReason)}
        onSelect={() => menus.onNewSession(target.project.cwd)}
      >
        <SquarePen />
        新建会话
      </Item>
      <Item className={itemClassName} onSelect={() => menus.details(target)}>
        <Info />
        项目详情
      </Item>
      <Item className={itemClassName} disabled={Boolean(menus.disabledReason)} onSelect={() => menus.onTogglePin(path)}>
        {pinned ? <PinOff /> : <Pin />}
        {pinned ? '取消置顶' : '置顶'}
      </Item>
      <Item className={itemClassName} disabled={Boolean(menus.disabledReason)} onSelect={() => menus.rename(target)}>
        <Pencil />
        编辑名称
      </Item>
      {menus.canOpenProject && (
        <Sub>
          <SubTrigger className={cn(itemClassName, 'data-[state=open]:bg-secondary')}>
            <FolderOpen />
            在…打开
          </SubTrigger>
          <SubContent className={subContentClassName}>
            {menus.appsLoading && !menus.apps.length && (
              <Item className={itemClassName} disabled>
                正在识别应用…
              </Item>
            )}
            {menus.appsError && (
              <div role="alert" className="px-2 py-2 text-chrome-xs text-destructive break-words">
                {menus.appsError}
              </div>
            )}
            {menus.apps.map((app) => (
              <Item key={app.id} className={itemClassName} onSelect={() => menus.open(app.id, target.project.cwd)}>
                {app.name}
              </Item>
            ))}
          </SubContent>
        </Sub>
      )}
      <Item className={itemClassName} onSelect={() => menus.copy(target.project.cwd)}>
        <Copy />
        复制项目路径
      </Item>
      <Separator />
      <Item
        disabled={Boolean(menus.disabledReason)}
        className={cn(itemClassName, 'text-destructive data-[highlighted]:text-destructive')}
        onSelect={() => menus.remove(target)}
      >
        <Trash2 />
        移除项目并删除全部会话
      </Item>
    </>
  )
}

export function SidebarRowMenu({
  target,
  onOpenChange,
  children,
}: {
  target: MenuTarget
  onOpenChange?: (open: boolean) => void
  children: ReactNode
}) {
  const menus = useSidebarMenus()
  const row = useRef<HTMLDivElement>(null)
  return (
    <Context.ContextMenu
      onOpenChange={(open) => {
        onOpenChange?.(open)
        if (open)
          menus.dialogTrigger.current =
            row.current?.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]') ??
            row.current?.querySelector<HTMLButtonElement>('button') ??
            null
        if (open && target.kind === 'project') menus.loadApps()
      }}
    >
      <Context.ContextMenuTrigger ref={row} asChild>
        {children}
      </Context.ContextMenuTrigger>
      <Context.ContextMenuContent
        className="min-w-48 rounded-2xl p-1"
        onCloseAutoFocus={(event) => {
          if (menus.dialogOpening.current) {
            menus.dialogOpening.current = false
            event.preventDefault()
          }
        }}
      >
        <MenuItems target={target} kind="context" />
      </Context.ContextMenuContent>
    </Context.ContextMenu>
  )
}
export function SidebarMoreMenu({
  target,
  className,
  iconClassName = 'size-[13px]',
  onOpenChange,
}: {
  target: MenuTarget
  className?: string
  iconClassName?: string
  onOpenChange?: (open: boolean) => void
}) {
  const menus = useSidebarMenus()
  const trigger = useRef<HTMLButtonElement>(null)
  const name = target.kind === 'project' ? target.project.name : formatSessionTitle(target.session)
  return (
    <Dropdown.DropdownMenu
      onOpenChange={(open) => {
        onOpenChange?.(open)
        if (open) menus.dialogTrigger.current = trigger.current
        if (open && target.kind === 'project') menus.loadApps()
      }}
    >
      <Dropdown.DropdownMenuTrigger asChild>
        <button
          ref={trigger}
          type="button"
          aria-label={`更多操作：${name}`}
          data-sidebar-drag-ignore
          draggable={false}
          onClick={(event) => event.stopPropagation()}
          className={cn(
            'inline-flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary/80 hover:text-foreground data-[state=open]:bg-secondary data-[state=open]:text-foreground cursor-pointer transition-[opacity,color,background-color] duration-150 ease-out motion-reduce:transition-none opacity-0 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 data-[state=open]:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
            className,
          )}
        >
          <MoreVertical className={iconClassName} />
        </button>
      </Dropdown.DropdownMenuTrigger>
      <Dropdown.DropdownMenuContent
        align="start"
        sideOffset={6}
        className="min-w-48 rounded-2xl p-1"
        onCloseAutoFocus={(event) => {
          if (menus.dialogOpening.current) {
            menus.dialogOpening.current = false
            event.preventDefault()
          }
        }}
      >
        <MenuItems target={target} kind="dropdown" />
      </Dropdown.DropdownMenuContent>
    </Dropdown.DropdownMenu>
  )
}
