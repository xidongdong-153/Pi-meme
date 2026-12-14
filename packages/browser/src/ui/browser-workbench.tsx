import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react'
import { BookMarked, Bot, Check, ChevronDown, Link2, Pencil, Plus, Settings2, Share2, Star, X } from 'lucide-react'
import type {
  BrowserAnnotation,
  BrowserBookmark,
  BrowserEvent,
  BrowserPlatform,
  BrowserTab,
} from '@pi-meme/contracts/browser'
import {
  profileNameLimit,
  type BrowserProfile,
  type BrowserProfileChange,
  type BrowserProfiles,
} from '@pi-meme/contracts/browser-profiles'
import { Button } from '@pi-meme/ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pi-meme/ui/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pi-meme/ui/components/ui/dropdown-menu'
import { FormField } from '@pi-meme/ui/components/ui/form-field'
import { Input } from '@pi-meme/ui/components/ui/input'
import { cn } from '@pi-meme/ui/lib/utils'
import { profilePlatform } from '../shared/profile-platform'
import { bookmarkUrl } from './bookmark-import'
import { BrowserPanel } from './browser-panel'
import { BrowserSettings } from './browser-settings'
import { usePersonalBrowser } from './use-personal-browser'
import { WorkbenchBookmarks, type BookmarkView } from './workbench-bookmarks'
import { WorkbenchHome } from './workbench-home'
import { WorkbenchTabs } from './workbench-tabs'

type WorkbenchShortcut = Extract<BrowserEvent, { type: 'workbench-shortcut' }>

type BrowserWorkbenchProps = {
  platform: BrowserPlatform
  onSendLink?: (url: string) => void
  onSharePage?: (url: string) => void
  incoming?: { url: string; id: string }
  onReceived: (id: string) => void
}

const noAnnotations: BrowserAnnotation[] = []
const noBookmarks: BrowserBookmark[] = []

type SettingsSection = 'general' | 'history' | 'downloads' | 'clear'

function ProfileMenu({
  platform,
  active,
  profiles,
  onChange,
}: {
  active: BrowserProfile
  profiles: BrowserProfile[]
  onChange: (profiles: BrowserProfiles) => void
} & Pick<BrowserWorkbenchProps, 'platform'>) {
  const [editing, setEditing] = useState<'create' | 'rename'>()
  const [name, setName] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const edit = (type: 'create' | 'rename') => {
    setName(type === 'rename' ? active.name : '')
    setError('')
    setEditing(type)
  }
  const change = async (action: BrowserProfileChange) => {
    setError('')
    setPending(true)
    try {
      onChange(await platform.profiles(action))
      setEditing(undefined)
    } catch (cause) {
      setError(String(cause))
    } finally {
      setPending(false)
    }
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            disabled={pending}
            variant="ghost"
            size="sm"
            title={`切换档案 · ${active.name}`}
            aria-label={`切换档案 ${active.name}`}
            className="no-drag max-w-[min(24vw,10rem)] shrink-0 gap-1.5 px-1.5"
          >
            <span className="grid size-[22px] shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
              {Array.from(active.name)[0]}
            </span>
            <span className="truncate">{active.name}</span>
            <ChevronDown className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <div className="px-2.5 py-1.5 text-[11px] text-muted-foreground">个人档案</div>
          {profiles.map((profile) => (
            <DropdownMenuItem
              key={profile.id}
              title={profile.name}
              onSelect={() => {
                if (profile.id !== active.id) void change({ type: 'select', id: profile.id })
              }}
            >
              <span className="min-w-0 flex-1 truncate">{profile.name}</span>
              {profile.id === active.id ? <Check className="text-primary" /> : null}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => edit('create')}>
            <Plus />
            新建档案
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => edit('rename')}>
            <Pencil />
            重命名当前档案
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog
        open={!!editing || !!error}
        onOpenChange={(open) => {
          if (!open && !pending) {
            setEditing(undefined)
            setError('')
          }
        }}
      >
        <DialogContent className="max-w-sm" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>
              {editing === 'create' ? '新建档案' : editing === 'rename' ? '重命名档案' : '无法切换档案'}
            </DialogTitle>
            {editing === 'create' ? (
              <DialogDescription className="text-xs">
                每个档案独立保存登录状态、书签、标签页和历史记录。
              </DialogDescription>
            ) : null}
          </DialogHeader>
          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}
          {editing ? (
            <form
              className="space-y-5"
              onSubmit={(event) => {
                event.preventDefault()
                const value = name.trim()
                if (!value || pending) return
                void change(
                  editing === 'create'
                    ? { type: 'create', name: value }
                    : { type: 'rename', id: active.id, name: value },
                )
              }}
            >
              <FormField label="档案名称">
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={profileNameLimit}
                  autoComplete="off"
                  onFocus={(event) => event.currentTarget.select()}
                />
              </FormField>
              <DialogFooter>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pending}
                  onClick={() => {
                    setEditing(undefined)
                    setError('')
                  }}
                >
                  取消
                </Button>
                <Button size="sm" type="submit" disabled={!name.trim() || pending}>
                  {editing === 'create' ? '创建档案' : '保存'}
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  )
}

function PageActions({
  tab,
  bookmark,
  onEdit,
  onSendLink,
  onSharePage,
}: Pick<BrowserWorkbenchProps, 'onSendLink' | 'onSharePage'> & {
  tab: BrowserTab
  bookmark?: BrowserBookmark
  onEdit: (item: BrowserBookmark) => void
}) {
  const url = bookmarkUrl(tab.url)
  const label = bookmark ? '编辑书签' : '添加书签'
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={!url}
        title={label}
        aria-label={label}
        aria-pressed={!!bookmark}
        onClick={() => {
          if (url) onEdit(bookmark ?? { title: tab.title, url })
        }}
      >
        <Star className={cn(bookmark && 'fill-primary text-primary')} />
      </Button>
      {onSendLink || onSharePage ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" disabled={!url} title="分享到聊天" aria-label="分享到聊天">
              <Share2 />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            <div className="space-y-1 px-2.5 py-2">
              <p className="line-clamp-3 text-xs font-medium [overflow-wrap:anywhere]" title={tab.url}>
                {tab.url}
              </p>
              <p className="text-[11px] text-muted-foreground">只复制网址，不共享个人档案的登录状态。</p>
            </div>
            <DropdownMenuSeparator />
            {onSendLink ? (
              <DropdownMenuItem onSelect={() => onSendLink(tab.url)}>
                <Link2 />
                发送网址到聊天草稿
              </DropdownMenuItem>
            ) : null}
            {onSharePage ? (
              <DropdownMenuItem onSelect={() => onSharePage(tab.url)}>
                <Bot />
                在协作档案打开并交给 Agent
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </>
  )
}

function PersonalWorkspace({
  platform: root,
  active,
  profileMenu,
  incoming,
  onReceived,
  onSendLink,
  onSharePage,
}: BrowserWorkbenchProps & {
  active: BrowserProfile
  profileMenu: ReactNode
}) {
  const platform = useMemo(() => profilePlatform(root, active.id), [root, active.id])
  const browser = usePersonalBrowser(platform, active.id)
  const { workspace, snapshot, open, select } = browser
  const [settings, setSettings] = useState<SettingsSection>()
  const [bookmarksView, setBookmarksView] = useState<BookmarkView>()
  const homeInput = useRef<HTMLInputElement>(null)
  const received = useRef<string | undefined>(undefined)
  const selected = workspace?.tabs.find((tab) => tab.id === workspace.selectedTabId)
  const bookmarks = workspace?.bookmarks ?? noBookmarks
  const closed = workspace?.recentlyClosed ?? noBookmarks
  const ready = !!workspace && !!snapshot
  useEffect(() => {
    if (!ready || !incoming || received.current === incoming.id) return
    received.current = incoming.id
    open(incoming.url)
    onReceived(incoming.id)
  }, [ready, incoming, open, onReceived])

  const onSelect = (id: string) => {
    if (!id && !selected) homeInput.current?.focus()
    else select(id)
  }
  const performShortcut = (action: WorkbenchShortcut['action']) => {
    if (
      !ready ||
      settings ||
      bookmarksView ||
      document.querySelector(
        '[role="dialog"][data-state="open"], [role="alertdialog"], [role="menu"][data-state="open"]',
      )
    )
      return
    if (action === 'new-tab') onSelect('')
    else if (action === 'restore-tab' && closed.length) open(closed[0].url, true)
    else if (action === 'bookmark' && selected && bookmarkUrl(selected.url)) {
      setBookmarksView({
        type: 'edit',
        item: bookmarks.find((entry) => entry.url === selected.url) ?? { title: selected.title, url: selected.url },
      })
    }
  }
  const onShortcut = useEffectEvent((event: WorkbenchShortcut) => {
    if (selected && event.owner === selected.owner && event.tabId === selected.id) performShortcut(event.action)
  })
  useEffect(
    () =>
      platform.onEvent((event) => {
        if (event.type === 'workbench-shortcut') onShortcut(event)
      }),
    [platform],
  )

  const openFromDialog = (url: string) => {
    open(url)
    setSettings(undefined)
    setBookmarksView(undefined)
  }
  const onHistory = () => setSettings('history')
  const message = browser.loadError || browser.saveError || browser.error
  return (
    <section
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col"
      aria-label="个人浏览器工作台"
      aria-busy={!ready && !browser.loadError}
      onKeyDown={(event) => {
        if (
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          event.altKey ||
          !(event.metaKey || event.ctrlKey) ||
          settings ||
          bookmarksView
        )
          return
        const key = event.key.toLowerCase()
        if (key === 't') {
          event.preventDefault()
          performShortcut(event.shiftKey ? 'restore-tab' : 'new-tab')
        } else if (key === 'l' && !selected) {
          event.preventDefault()
          homeInput.current?.focus()
          homeInput.current?.select()
        } else if (key === 'd' && !event.shiftKey) {
          event.preventDefault()
          performShortcut('bookmark')
        }
      }}
    >
      <header className="workspace-topbar window-drag relative z-30 flex h-11 shrink-0 select-none items-center gap-1.5 border-b border-border/60 bg-secondary/30 px-2">
        {profileMenu}
        <span className="mx-0.5 h-4 w-px shrink-0 bg-border" />
        {ready ? (
          <WorkbenchTabs
            tabs={workspace.tabs}
            selectedId={selected?.id ?? ''}
            closed={closed}
            onSelect={onSelect}
            onClose={browser.close}
            onPin={browser.togglePin}
            onRestore={(url) => open(url, true)}
            onHistory={onHistory}
            onClearClosed={() => browser.clearClosed()}
          >
            <Button
              variant="ghost"
              size="icon"
              title="管理书签"
              aria-label="管理书签"
              onClick={() => setBookmarksView({ type: 'library' })}
            >
              <BookMarked />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              title="档案设置"
              aria-label="档案设置"
              onClick={() => setSettings('general')}
            >
              <Settings2 />
            </Button>
          </WorkbenchTabs>
        ) : null}
      </header>
      {message ? (
        <div
          className="flex shrink-0 items-center gap-3 border-b border-destructive/20 bg-destructive/5 px-3 py-1.5 text-xs text-destructive"
          role="alert"
        >
          <span className="min-w-0 flex-1 break-words">{message}</span>
          {browser.loadError || browser.saveError ? (
            <Button size="xs" variant="outline" onClick={browser.loadError ? browser.reload : browser.retrySave}>
              重试
            </Button>
          ) : (
            <Button size="icon-sm" variant="ghost" aria-label="关闭提示" onClick={() => browser.setError('')}>
              <X />
            </Button>
          )}
        </div>
      ) : null}
      {!ready ? (
        browser.loadError ? null : (
          <p className="ui-loading-delayed m-auto text-xs text-muted-foreground" role="status">
            正在恢复工作台…
          </p>
        )
      ) : selected ? (
        <BrowserPanel
          personal
          key={selected.id}
          platform={platform}
          tab={selected}
          openTabs={workspace.tabs}
          bookmarks={bookmarks}
          viewMode="unified"
          annotations={noAnnotations}
          onSwitchTab={select}
          onSettings={(section = 'general') => setSettings(section)}
          toolbarActions={
            <PageActions
              tab={selected}
              bookmark={bookmarks.find((entry) => entry.url === selected.url)}
              onEdit={(item) => setBookmarksView({ type: 'edit', item })}
              onSendLink={onSendLink}
              onSharePage={onSharePage}
            />
          }
        />
      ) : (
        <WorkbenchHome
          platform={platform}
          snapshot={snapshot}
          workspace={workspace}
          input={homeInput}
          onOpen={open}
          onSelect={select}
          onBookmarks={setBookmarksView}
          onHistory={onHistory}
          onError={browser.setError}
        />
      )}
      {bookmarksView ? (
        <WorkbenchBookmarks
          initial={bookmarksView}
          profileName={active.name}
          bookmarks={bookmarks}
          onChange={browser.setBookmarks}
          onOpen={openFromDialog}
          onClose={() => setBookmarksView(undefined)}
        />
      ) : null}
      {settings ? (
        <Dialog
          open
          onOpenChange={(visible) => {
            if (!visible) setSettings(undefined)
          }}
        >
          <DialogContent
            className="flex h-[min(80vh,46rem)] w-[min(94vw,48rem)] max-w-none flex-col"
            aria-describedby={undefined}
          >
            <DialogHeader>
              <DialogTitle className="truncate">档案设置 · {active.name}</DialogTitle>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
              <BrowserSettings
                personal
                platform={platform}
                initialSection={settings === 'clear' ? 'general' : settings}
                openClear={settings === 'clear'}
                onOpen={openFromDialog}
                onClearHistory={browser.clearClosed}
              />
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </section>
  )
}

export function BrowserWorkbench(props: BrowserWorkbenchProps) {
  const { platform } = props
  const [profiles, setProfiles] = useState<BrowserProfiles>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let cancelled = false
    void platform
      .profiles()
      .then((value) => {
        if (!cancelled) setProfiles(value)
      })
      .catch((cause) => {
        if (!cancelled) setError(String(cause))
      })
    return () => {
      cancelled = true
    }
  }, [platform, attempt])
  const active = profiles?.profiles.find((profile) => profile.id === profiles.activeId)
  if (!profiles || !active) {
    return (
      <section aria-busy={!error} className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
        <header className="window-drag h-11 shrink-0 border-b border-border/60" />
        {error || profiles ? (
          <div role="alert" className="m-auto space-y-3 text-center text-xs">
            <p>{error || '找不到当前浏览器档案。'}</p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setError('')
                setAttempt((value) => value + 1)
              }}
            >
              重试
            </Button>
          </div>
        ) : (
          <p role="status" className="ui-loading-delayed m-auto text-xs text-muted-foreground">
            正在读取档案…
          </p>
        )}
      </section>
    )
  }
  return (
    <PersonalWorkspace
      key={active.id}
      {...props}
      active={active}
      profileMenu={
        <ProfileMenu platform={platform} active={active} profiles={profiles.profiles} onChange={setProfiles} />
      }
    />
  )
}
