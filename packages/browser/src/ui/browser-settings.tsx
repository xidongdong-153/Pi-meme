import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  File,
  Globe,
  History,
  KeyRound,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
} from 'lucide-react'
import {
  defaultBrowserProfileId,
  type BrowserBookmark,
  type BrowserOriginSummary,
  type BrowserPasswordSummary,
  type BrowserPermission,
  type BrowserPlatform,
  type BrowserProfile,
  type BrowserProfileBucket,
  type BrowserSettings as Preferences,
  type BrowserSnapshot,
} from '@pi-meme/contracts/browser'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Input } from '@pi-meme/ui/components/ui/input'
import { FormField } from '@pi-meme/ui/components/ui/form-field'
import { Switch } from '@pi-meme/ui/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@pi-meme/ui/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pi-meme/ui/components/ui/dialog'
import { CrossfadeText } from '@pi-meme/ui/components/crossfade-text'
import { RevealContent } from '@pi-meme/ui/components/reveal-content'
import {
  SettingsCard,
  SettingsGroup,
  SettingsRow,
  settingsCardClassName,
  settingsControlClassName,
} from '@pi-meme/ui/components/settings'
import { cn } from '@pi-meme/ui/lib/utils'

const permissionNames: Record<string, string> = {
  media: '摄像头与麦克风',
  geolocation: '位置',
  'clipboard-read': '读取剪贴板',
  notifications: '通知',
  fullscreen: '全屏',
}
const permissionValues: Record<BrowserPermission['value'], string> = { ask: '询问', allow: '允许', deny: '禁止' }

const profileColors = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#64748b']
const emptyProfileBucket: BrowserProfileBucket = {
  permissions: [],
  history: [],
  searchQueries: [],
  downloads: [],
  bookmarks: [],
}

export function BrowserSettings({
  platform,
  onOpen,
  initialSection = 'general',
  openClear = false,
}: {
  platform?: BrowserPlatform
  onOpen: (url: string, profileId?: string) => void
  initialSection?: 'general' | 'history' | 'downloads' | 'bookmarks' | 'permissions' | 'passwords'
  openClear?: boolean
}) {
  const hasPasswords = Boolean(platform?.passwordList)
  const [snapshot, setSnapshot] = useState<BrowserSnapshot>()
  const [selectedProfileId, setSelectedProfileId] = useState<string>(defaultBrowserProfileId)
  const [profileInitialized, setProfileInitialized] = useState(false)
  const [bucketState, setBucketState] = useState<{ profileId: string; bucket: BrowserProfileBucket }>()
  const [section, setSection] = useState<
    'general' | 'history' | 'downloads' | 'bookmarks' | 'permissions' | 'passwords'
  >(initialSection === 'passwords' && !hasPasswords ? 'general' : initialSection)
  const [passwordAvailable, setPasswordAvailable] = useState<boolean | null>(null)
  const [passwordEntries, setPasswordEntries] = useState<BrowserPasswordSummary[]>([])
  const [ignoredOrigins, setIgnoredOrigins] = useState<string[]>([])
  const [passwordsLoaded, setPasswordsLoaded] = useState(false)
  const [passwordQuery, setPasswordQuery] = useState('')
  const [revealedPasswords, setRevealedPasswords] = useState<Record<string, string>>({})
  const [revealingId, setRevealingId] = useState<string | null>(null)
  const [copiedPasswordId, setCopiedPasswordId] = useState<string | null>(null)
  const revealTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const passwordContextEpochRef = useRef(0)
  const passwordListEpochRef = useRef(0)
  const [query, setQuery] = useState('')
  const [bookmarkQuery, setBookmarkQuery] = useState('')
  const [bookmarkTitle, setBookmarkTitle] = useState('')
  const [bookmarkUrl, setBookmarkUrl] = useState('')
  const [bookmarkPinned, setBookmarkPinned] = useState(true)
  const [editingBookmark, setEditingBookmark] = useState<BrowserBookmark | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [clearing, setClearing] = useState(openClear)
  const [confirmClearStorage, setConfirmClearStorage] = useState(false)
  const [parts, setParts] = useState<Array<'history' | 'storage' | 'cache' | 'downloads'>>(['cache'])
  const [origins, setOrigins] = useState<BrowserOriginSummary[]>([])
  const [originsLoaded, setOriginsLoaded] = useState(false)
  const [originQuery, setOriginQuery] = useState('')
  const [origin, setOrigin] = useState('')
  const [permission, setPermission] = useState('media')
  const [grant, setGrant] = useState<BrowserPermission['value']>('ask')
  const [profileDialog, setProfileDialog] = useState<{
    mode: 'create' | 'edit'
    id?: string
    name: string
    color: string
  } | null>(null)
  const [deletingProfile, setDeletingProfile] = useState<BrowserProfile | null>(null)

  const clearRevealedPasswords = useCallback(() => {
    passwordContextEpochRef.current += 1
    for (const timer of revealTimersRef.current.values()) clearTimeout(timer)
    revealTimersRef.current.clear()
    clearTimeout(copyTimerRef.current)
    setRevealedPasswords({})
    setRevealingId(null)
    setCopiedPasswordId(null)
  }, [])
  const hideRevealedPassword = useCallback((id: string) => {
    const timer = revealTimersRef.current.get(id)
    if (timer) {
      clearTimeout(timer)
      revealTimersRef.current.delete(id)
    }
    setRevealedPasswords((prev) => {
      if (!(id in prev)) return prev
      const next = { ...prev }
      delete next[id]
      return next
    })
  }, [])
  const scheduleHidePassword = useCallback(
    (id: string) => {
      const existing = revealTimersRef.current.get(id)
      if (existing) clearTimeout(existing)
      revealTimersRef.current.set(
        id,
        setTimeout(() => {
          revealTimersRef.current.delete(id)
          hideRevealedPassword(id)
        }, 15_000),
      )
    },
    [hideRevealedPassword],
  )
  const refreshPasswords = useCallback(
    async (profileId: string) => {
      if (!platform?.passwordList) return
      const requestEpoch = ++passwordListEpochRef.current
      try {
        const [status, list] = await Promise.all([
          platform.passwordStatus ? platform.passwordStatus() : Promise.resolve({ available: true }),
          platform.passwordList(profileId),
        ])
        if (passwordListEpochRef.current !== requestEpoch) return
        setPasswordAvailable(status.available)
        setPasswordEntries(list.entries)
        setIgnoredOrigins(list.ignoredOrigins)
        setPasswordsLoaded(true)
      } catch (cause) {
        if (passwordListEpochRef.current !== requestEpoch) return
        setPasswordsLoaded(true)
        setError(String(cause))
      }
    },
    [platform],
  )
  const refreshProfileData = useCallback(
    async (profileId: string) => {
      if (!platform?.profileData) return
      try {
        const next = await platform.profileData(profileId)
        setBucketState({ profileId: next.profileId, bucket: next })
      } catch (cause) {
        setError(String(cause))
      }
    },
    [platform],
  )
  const refreshOrigins = useCallback(
    async (profileId?: string) => {
      if (!platform?.listOrigins) return
      try {
        const list = await platform.listOrigins(profileId ?? selectedProfileId)
        setOrigins(list)
        setOriginsLoaded(true)
      } catch (cause) {
        setError(String(cause))
      }
    },
    [platform, selectedProfileId],
  )
  useEffect(() => {
    if (!platform) return
    let cancelled = false
    const refresh = () => {
      void platform
        .snapshot()
        .then((value) => {
          if (cancelled) return
          setSnapshot(value)
          if (!profileInitialized) {
            setSelectedProfileId(value.activeProfileId || defaultBrowserProfileId)
            setProfileInitialized(true)
          } else if (!value.profiles.some((item) => item.id === selectedProfileId)) {
            setSelectedProfileId(value.activeProfileId || defaultBrowserProfileId)
          }
        })
        .catch((cause) => {
          if (!cancelled) setError(String(cause))
        })
    }
    refresh()
    const release = platform.onEvent((event) => {
      if (event.type === 'changed') refresh()
    })
    return () => {
      cancelled = true
      release()
    }
  }, [platform, profileInitialized, selectedProfileId])
  useEffect(() => {
    if (!platform || !profileInitialized) return
    let cancelled = false
    if (platform.profileData) {
      void platform
        .profileData(selectedProfileId)
        .then((next) => {
          if (!cancelled) setBucketState({ profileId: next.profileId, bucket: next })
        })
        .catch(() => {})
    }
    if (platform.listOrigins) {
      setOriginsLoaded(false)
      void platform
        .listOrigins(selectedProfileId)
        .then((list) => {
          if (!cancelled) {
            setOrigins(list)
            setOriginsLoaded(true)
          }
        })
        .catch(() => {})
    }
    return () => {
      cancelled = true
    }
  }, [platform, profileInitialized, selectedProfileId, snapshot])
  useEffect(() => {
    return () => {
      clearRevealedPasswords()
    }
  }, [clearRevealedPasswords])
  useEffect(() => {
    if (!hasPasswords && section === 'passwords') setSection('general')
  }, [hasPasswords, section])
  useEffect(() => {
    clearRevealedPasswords()
    if (!hasPasswords || section !== 'passwords' || !profileInitialized) return
    setPasswordsLoaded(false)
    void refreshPasswords(selectedProfileId)
  }, [hasPasswords, section, selectedProfileId, profileInitialized, clearRevealedPasswords, refreshPasswords])
  const handleRevealToggle = async (id: string) => {
    if (id in revealedPasswords) {
      hideRevealedPassword(id)
      return
    }
    if (!platform?.passwordReveal || revealingId) return
    const epoch = passwordContextEpochRef.current
    const profileId = selectedProfileId
    setRevealingId(id)
    setError('')
    try {
      const { password } = await platform.passwordReveal(id, profileId)
      if (passwordContextEpochRef.current !== epoch) return
      setRevealedPasswords((prev) => ({ ...prev, [id]: password }))
      scheduleHidePassword(id)
    } catch (cause) {
      if (passwordContextEpochRef.current === epoch) setError(String(cause))
    } finally {
      if (passwordContextEpochRef.current === epoch) setRevealingId((current) => (current === id ? null : current))
    }
  }
  const handleCopyPassword = async (id: string) => {
    if (!platform?.passwordReveal || revealingId) return
    const epoch = passwordContextEpochRef.current
    const profileId = selectedProfileId
    const cached = revealedPasswords[id]
    setError('')
    try {
      let secret = cached
      if (secret === undefined) {
        setRevealingId(id)
        const result = await platform.passwordReveal(id, profileId)
        if (passwordContextEpochRef.current !== epoch) return
        secret = result.password
      }
      await navigator.clipboard.writeText(secret)
      if (passwordContextEpochRef.current !== epoch) return
      setCopiedPasswordId(id)
      clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => {
        if (passwordContextEpochRef.current === epoch) {
          setCopiedPasswordId((current) => (current === id ? null : current))
        }
      }, 1500)
    } catch (cause) {
      if (passwordContextEpochRef.current === epoch) setError(String(cause))
    } finally {
      if (passwordContextEpochRef.current === epoch) setRevealingId((current) => (current === id ? null : current))
    }
  }
  const handleDeletePassword = async (id: string) => {
    if (!platform?.passwordDelete) return
    hideRevealedPassword(id)
    const profileId = selectedProfileId
    setSaving(true)
    setError('')
    try {
      await platform.passwordDelete(id, profileId)
      await refreshPasswords(profileId)
    } catch (cause) {
      setError(String(cause))
    } finally {
      setSaving(false)
    }
  }
  const handleRemoveIgnoredOrigin = async (ignoredOrigin: string) => {
    if (!platform?.passwordRemoveIgnored) return
    const profileId = selectedProfileId
    setSaving(true)
    setError('')
    try {
      await platform.passwordRemoveIgnored(ignoredOrigin, profileId)
      await refreshPasswords(profileId)
    } catch (cause) {
      setError(String(cause))
    } finally {
      setSaving(false)
    }
  }
  const run = async (action: () => Promise<unknown>, nextProfileId?: string) => {
    setSaving(true)
    setError('')
    try {
      await action()
      if (platform) {
        const latest = await platform.snapshot()
        setSnapshot(latest)
        const resolvedId =
          nextProfileId ??
          (latest.profiles.some((item) => item.id === selectedProfileId)
            ? selectedProfileId
            : latest.activeProfileId || defaultBrowserProfileId)
        if (resolvedId !== selectedProfileId) setSelectedProfileId(resolvedId)
        if (platform.profileData) {
          const bucket = await platform.profileData(resolvedId)
          setBucketState({ profileId: bucket.profileId, bucket })
        }
        if (platform.listOrigins) {
          setOrigins(await platform.listOrigins(resolvedId))
          setOriginsLoaded(true)
        }
      }
    } catch (cause) {
      setError(String(cause))
    } finally {
      setSaving(false)
    }
  }
  if (!platform)
    return (
      <SettingsCard className="px-4 py-3 leading-relaxed text-muted-foreground">
        当前客户端暂不提供内置浏览器。已发送的网页批注仍可在聊天中查看。
      </SettingsCard>
    )
  const settings = snapshot?.settings
  const profiles = snapshot?.profiles ?? []
  const selectedProfile = profiles.find((item) => item.id === selectedProfileId)
  const activeBucket: BrowserProfileBucket =
    bucketState?.profileId === selectedProfileId
      ? bucketState.bucket
      : snapshot?.profileData?.[selectedProfileId]
        ? snapshot.profileData[selectedProfileId]
        : snapshot && snapshot.activeProfileId === selectedProfileId
          ? {
              permissions: snapshot.permissions,
              history: snapshot.history,
              searchQueries: snapshot.searchQueries ?? [],
              downloads: snapshot.downloads,
              bookmarks: snapshot.bookmarks,
            }
          : emptyProfileBucket
  const history = activeBucket.history.filter((item) =>
    `${item.title} ${item.url}`.toLowerCase().includes(query.trim().toLowerCase()),
  )
  const filteredBookmarks = activeBucket.bookmarks.filter((item) =>
    `${item.title} ${item.url}`.toLowerCase().includes(bookmarkQuery.trim().toLowerCase()),
  )
  const filteredOrigins = origins.filter((item) => item.origin.toLowerCase().includes(originQuery.trim().toLowerCase()))
  const filteredPasswords = passwordEntries.filter((item) =>
    `${item.origin} ${item.username}`.toLowerCase().includes(passwordQuery.trim().toLowerCase()),
  )
  const save = (patch: Partial<Preferences>) => void run(() => platform.settings(patch))
  const profilePicker =
    profiles.length > 1 ? (
      <Select
        value={selectedProfileId}
        onValueChange={(value) => {
          setSelectedProfileId(value)
          void refreshProfileData(value)
          void refreshOrigins(value)
        }}
      >
        <SelectTrigger aria-label="选择浏览器配置" className={cn(settingsControlClassName, 'w-44 bg-secondary/60')}>
          <SelectValue>
            <span className="inline-flex min-w-0 items-center gap-1">
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: selectedProfile?.color || '#64748b' }}
              />
              <span className="truncate">{selectedProfile?.name || '默认配置'}</span>
            </span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent side="bottom" align="end">
          {profiles.map((profile) => (
            <SelectItem key={profile.id} value={profile.id} className="text-xs">
              <span className="inline-flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: profile.color || '#64748b' }}
                />
                <span>{profile.name}</span>
                {profile.id === snapshot?.activeProfileId ? (
                  <span className="text-[10px] text-muted-foreground">默认</span>
                ) : null}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    ) : null
  const row = (title: string, description: string, control: React.ReactNode) => (
    <SettingsRow>
      <div className="flex min-w-0 flex-1 basis-52 flex-col gap-1">
        <p className="font-medium">{title}</p>
        <p className="break-words text-[11px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
          <CrossfadeText>{description}</CrossfadeText>
        </p>
      </div>
      <div className="max-w-full shrink-0">{control}</div>
    </SettingsRow>
  )
  const select = <K extends keyof Preferences>(key: K, choices: Array<[Preferences[K], string]>) => (
    <Select
      disabled={saving || !settings}
      value={settings ? String(settings[key]) : undefined}
      onValueChange={(value) => save({ [key]: value })}
    >
      <SelectTrigger
        aria-label={
          (
            {
              links: '网页链接打开位置',
              localLinks: '本地网址打开位置',
              search: '搜索引擎',
              screenshots: '批注截图',
            } as Record<string, string>
          )[key] ?? key
        }
        className={cn(settingsControlClassName, 'w-44 bg-secondary/60')}
      >
        <SelectValue placeholder="读取中…">
          <CrossfadeText>
            {settings ? (choices.find(([value]) => value === settings[key])?.[1] ?? String(settings[key])) : '读取中…'}
          </CrossfadeText>
        </SelectValue>
      </SelectTrigger>
      <SelectContent side="bottom" align="end">
        {choices.map(([value, label]) => (
          <SelectItem key={String(value)} value={String(value)} className="text-xs">
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav className="flex flex-wrap gap-1" aria-label="浏览器设置分类">
          {(
            [
              ['general', '常规'],
              ['bookmarks', '书签'],
              ['history', '历史记录'],
              ['downloads', '下载'],
              ['permissions', '网站权限'],
              ...(hasPasswords ? ([['passwords', '密码']] as const) : []),
            ] as const
          ).map(([id, label]) => (
            <Button
              key={id}
              variant="ghost"
              aria-current={section === id ? 'page' : undefined}
              className={cn(
                settingsControlClassName,
                'px-3 font-normal',
                section === id ? 'bg-secondary font-medium' : 'text-muted-foreground',
              )}
              onClick={() => setSection(id)}
            >
              {label}
            </Button>
          ))}
        </nav>
        {section !== 'general' ? profilePicker : null}
      </div>
      {error ? (
        <p
          role="alert"
          className="break-words rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-xs text-destructive"
        >
          {error}
        </p>
      ) : null}
      {section === 'general' ? (
        <div className="flex flex-col gap-6">
          {platform.profileCreate ? (
            <SettingsGroup title="浏览器配置">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  每个配置拥有独立的登录态、Cookie、历史、书签和权限。切换默认配置仅影响新打开的标签页。
                </p>
                <Button
                  className={settingsControlClassName}
                  variant="outline"
                  size="sm"
                  disabled={saving || !snapshot}
                  onClick={() =>
                    setProfileDialog({
                      mode: 'create',
                      name: '',
                      color: profileColors[profiles.length % profileColors.length]!,
                    })
                  }
                >
                  <Plus aria-hidden="true" />
                  新建配置
                </Button>
              </div>
              <RevealContent ready={Boolean(snapshot)}>
                <SettingsCard>
                  {profiles.map((profile) => {
                    const isDefault = profile.id === defaultBrowserProfileId
                    const isActive = profile.id === snapshot?.activeProfileId
                    return (
                      <SettingsRow key={profile.id} className="flex-nowrap">
                        <span
                          aria-hidden="true"
                          className="size-3 shrink-0 rounded-full border border-border/40"
                          style={{ backgroundColor: profile.color || '#64748b' }}
                        />
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <p className="truncate font-medium">{profile.name}</p>
                            {isActive ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-primary">
                                <Check className="size-2.5" />
                                当前默认
                              </span>
                            ) : null}
                            {isDefault ? (
                              <span className="rounded-full bg-secondary px-1 py-0.5 text-[10px] text-muted-foreground">
                                内置
                              </span>
                            ) : null}
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {isDefault ? '复用默认浏览器登录态' : '独立 Cookie 与本地存储分区'}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {!isActive && platform.profileSelect ? (
                            <Button
                              className={settingsControlClassName}
                              size="sm"
                              variant="outline"
                              disabled={saving}
                              onClick={() => void run(() => platform.profileSelect!(profile.id), profile.id)}
                            >
                              设为默认
                            </Button>
                          ) : null}
                          {platform.profileUpdate ? (
                            <Button
                              className={settingsControlClassName}
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`编辑配置：${profile.name}`}
                              disabled={saving}
                              onClick={() =>
                                setProfileDialog({
                                  mode: 'edit',
                                  id: profile.id,
                                  name: profile.name,
                                  color: profile.color || '#64748b',
                                })
                              }
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                          ) : null}
                          {!isDefault && platform.profileDelete ? (
                            <Button
                              className={settingsControlClassName}
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`删除配置：${profile.name}`}
                              disabled={saving}
                              onClick={() => setDeletingProfile(profile)}
                            >
                              <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                            </Button>
                          ) : null}
                        </div>
                      </SettingsRow>
                    )
                  })}
                </SettingsCard>
              </RevealContent>
            </SettingsGroup>
          ) : null}
          <SettingsGroup title="网页与搜索">
            <SettingsCard>
              {row(
                '网页链接打开位置',
                '聊天中的普通网页链接。',
                select('links', [
                  ['external', '系统浏览器'],
                  ['internal', '内置浏览器'],
                ]),
              )}
              {row(
                '本地网址打开位置',
                'localhost 和回环 IP 指向当前电脑。',
                select('localLinks', [
                  ['internal', '内置浏览器'],
                  ['external', '系统浏览器'],
                ]),
              )}
              {row(
                '搜索引擎',
                '地址栏中的搜索文字使用此引擎。',
                select('search', [
                  ['bing', 'Bing'],
                  ['google', 'Google'],
                  ['duckduckgo', 'DuckDuckGo'],
                ]),
              )}
              {row(
                '地址栏搜索建议',
                '输入搜索词时从当前搜索引擎获取补全建议；本地地址和完整网址不会发送。',
                <div
                  aria-hidden={!snapshot}
                  inert={!snapshot}
                  className={cn(
                    'h-6 w-11 transition-opacity duration-150 motion-reduce:transition-none',
                    snapshot ? 'opacity-100' : 'pointer-events-none opacity-0',
                  )}
                >
                  {settings && (
                    <Switch
                      checked={settings.searchSuggestions !== false}
                      disabled={saving || !snapshot}
                      onChange={(searchSuggestions) => save({ searchSuggestions })}
                      label="地址栏搜索建议"
                    />
                  )}
                </div>,
              )}
              {row(
                '显示完整网址',
                '关闭时隐藏网址路径，编辑地址时仍显示完整网址。',
                <div
                  aria-hidden={!snapshot}
                  inert={!snapshot}
                  className={cn(
                    'h-6 w-11 transition-opacity duration-150 motion-reduce:transition-none',
                    snapshot ? 'opacity-100' : 'pointer-events-none opacity-0',
                  )}
                >
                  {settings && (
                    <Switch
                      checked={settings.fullUrl}
                      disabled={saving || !snapshot}
                      onChange={(fullUrl) => save({ fullUrl })}
                      label="显示完整网址"
                    />
                  )}
                </div>,
              )}
            </SettingsCard>
          </SettingsGroup>
          <SettingsGroup title="网页批注与恢复">
            <SettingsCard>
              {row(
                '批注截图',
                '每条批注可以单独调整截图方式。',
                select('screenshots', [
                  ['element', '元素截图'],
                  ['viewport', '当前视口'],
                  ['none', '不附截图'],
                ]),
              )}
              {row(
                '恢复网页和批注',
                '重新启动后，选中网页时重新加载。',
                <div
                  aria-hidden={!snapshot}
                  inert={!snapshot}
                  className={cn(
                    'h-6 w-11 transition-opacity duration-150 motion-reduce:transition-none',
                    snapshot ? 'opacity-100' : 'pointer-events-none opacity-0',
                  )}
                >
                  {settings && (
                    <Switch
                      checked={settings.restore}
                      disabled={saving || !snapshot}
                      onChange={(restore) => save({ restore })}
                      label="恢复网页和批注"
                    />
                  )}
                </div>,
              )}
            </SettingsCard>
          </SettingsGroup>
          <SettingsGroup title="浏览数据">
            <SettingsCard>
              {row(
                selectedProfile ? `浏览数据（${selectedProfile.name}）` : '浏览数据',
                '分别清理所选配置的历史、网站数据、缓存和下载记录。',
                <div className="flex flex-wrap items-center gap-2">
                  {profilePicker}
                  <Button
                    className={settingsControlClassName}
                    variant="outline"
                    size="sm"
                    disabled={saving || !snapshot}
                    onClick={() => setClearing(true)}
                  >
                    <Trash2 aria-hidden="true" />
                    清理浏览数据
                  </Button>
                </div>,
              )}
            </SettingsCard>
            {platform.listOrigins && platform.clearOrigin ? (
              <div className="flex flex-col gap-3 pt-1">
                <div className="flex flex-col gap-1">
                  <p className="text-xs font-medium text-foreground">
                    按站点清理{selectedProfile ? `（${selectedProfile.name}）` : ''}
                  </p>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    清单来自 Cookie 域、历史记录、网站权限与当前打开标签（不含无 Cookie 的纯本地存储站点）。此操作仅清理
                    Cookie 与本地存储（保留历史记录与网站权限）；清理单子域不会误删父域通配（如 .example.com）Cookie。
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-0 flex-1 basis-48">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground"
                    />
                    <Input
                      aria-label="搜索站点域名或 Origin"
                      placeholder="按域名或 Origin 搜索"
                      value={originQuery}
                      onChange={(event) => setOriginQuery(event.target.value)}
                      className="h-9 rounded-lg border-border/80 bg-secondary/50 pl-9 text-xs shadow-none focus-visible:bg-secondary/80"
                    />
                  </div>
                  <Button
                    className={settingsControlClassName}
                    variant="outline"
                    size="sm"
                    disabled={saving}
                    onClick={() => void refreshOrigins(selectedProfileId)}
                  >
                    <RefreshCw aria-hidden="true" />
                    刷新
                  </Button>
                </div>
                <RevealContent ready={originsLoaded}>
                  {filteredOrigins.length ? (
                    <SettingsCard>
                      {filteredOrigins.map((item) => {
                        const badges = [
                          item.hasCookies ? `Cookie ${item.cookieCount}` : '',
                          item.hasHistory ? '历史' : '',
                          item.hasPermissions ? '权限' : '',
                          item.activeTabCount > 0 ? `活跃标签 ${item.activeTabCount}` : '',
                        ].filter(Boolean)
                        return (
                          <SettingsRow key={item.origin} className="flex-nowrap">
                            <Globe aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                            <div className="flex min-w-0 flex-1 flex-col gap-1">
                              <p className="break-all font-medium">{item.origin}</p>
                              <p className="text-[11px] text-muted-foreground">
                                {badges.length ? badges.join(' · ') : '无已知数据'}
                                {item.hasWildcardParentCookie ? ' · 含父域通配 Cookie（需单独清理父域）' : ''}
                              </p>
                            </div>
                            <Button
                              className={settingsControlClassName}
                              variant="ghost"
                              size="sm"
                              disabled={saving}
                              title="仅清理 Cookie 与本地存储，保留历史记录与网站权限"
                              aria-label={`清理 ${item.origin} 的 Cookie 与本地存储`}
                              onClick={() =>
                                void run(() => platform.clearOrigin!(item.origin, undefined, selectedProfileId))
                              }
                            >
                              清理站点数据
                            </Button>
                          </SettingsRow>
                        )
                      })}
                    </SettingsCard>
                  ) : (
                    <SettingsCard role="status" className="divide-y-0 px-4 py-6 text-center">
                      <p className="text-xs text-muted-foreground">
                        {origins.length ? '没有匹配的站点' : '暂无可清理的站点数据'}
                      </p>
                    </SettingsCard>
                  )}
                </RevealContent>
              </div>
            ) : null}
          </SettingsGroup>
        </div>
      ) : null}
      {section === 'bookmarks' ? (
        <div className="flex flex-col gap-6">
          {platform.bookmarkSave ? (
            <SettingsGroup title={editingBookmark ? '编辑书签' : '添加书签'}>
              <form
                className={cn(settingsCardClassName, 'flex flex-col gap-3 divide-y-0 px-4 py-3')}
                onSubmit={(event) => {
                  event.preventDefault()
                  void run(async () => {
                    await platform.bookmarkSave!(
                      {
                        id: editingBookmark?.id,
                        title: bookmarkTitle.trim() || bookmarkUrl.trim(),
                        url: new URL(bookmarkUrl.trim()).href,
                        pinned: bookmarkPinned,
                      },
                      selectedProfileId,
                    )
                    setBookmarkTitle('')
                    setBookmarkUrl('')
                    setBookmarkPinned(true)
                    setEditingBookmark(null)
                  })
                }}
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FormField label="名称">
                    <Input
                      aria-label="书签名称"
                      className={settingsControlClassName}
                      placeholder="例如：Pi meme 文档"
                      value={bookmarkTitle}
                      onChange={(event) => setBookmarkTitle(event.target.value)}
                    />
                  </FormField>
                  <FormField label="网址">
                    <Input
                      aria-label="书签网址"
                      className={settingsControlClassName}
                      placeholder="https://example.com"
                      required
                      value={bookmarkUrl}
                      onChange={(event) => setBookmarkUrl(event.target.value)}
                    />
                  </FormField>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs">
                    <Switch
                      checked={bookmarkPinned}
                      disabled={saving}
                      onChange={setBookmarkPinned}
                      label="固定到新标签页"
                    />
                    <span>固定到新标签页</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {editingBookmark ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className={settingsControlClassName}
                        onClick={() => {
                          setEditingBookmark(null)
                          setBookmarkTitle('')
                          setBookmarkUrl('')
                          setBookmarkPinned(true)
                        }}
                      >
                        取消编辑
                      </Button>
                    ) : null}
                    <Button className={settingsControlClassName} type="submit" disabled={saving || !snapshot}>
                      {editingBookmark ? '保存修改' : '添加书签'}
                    </Button>
                  </div>
                </div>
              </form>
            </SettingsGroup>
          ) : null}
          <div className="relative min-w-0">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground"
            />
            <Input
              aria-label="搜索书签"
              placeholder="搜索书签"
              value={bookmarkQuery}
              onChange={(event) => setBookmarkQuery(event.target.value)}
              className="h-9 rounded-lg border-border/80 bg-secondary/50 pl-9 text-xs shadow-none focus-visible:bg-secondary/80"
            />
          </div>
          <RevealContent ready={Boolean(snapshot)}>
            {filteredBookmarks.length ? (
              <SettingsCard>
                {filteredBookmarks.map((item) => (
                  <SettingsRow key={item.id} className="flex-nowrap">
                    <Star
                      aria-hidden="true"
                      className={cn(
                        'size-4 shrink-0',
                        item.pinned ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground',
                      )}
                    />
                    <button
                      className="min-w-0 flex-1 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => onOpen(item.url, selectedProfileId)}
                    >
                      <p className="font-medium [overflow-wrap:anywhere]">{item.title || item.url}</p>
                      <p className="mt-1 text-[11px] text-muted-foreground [overflow-wrap:anywhere]">{item.url}</p>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      {platform.bookmarkSave ? (
                        <Button
                          className={settingsControlClassName}
                          size="icon-sm"
                          variant="ghost"
                          aria-label={item.pinned ? '取消固定到新标签页' : '固定到新标签页'}
                          title={item.pinned ? '取消固定' : '固定到新标签页'}
                          disabled={saving}
                          onClick={() =>
                            void run(() => platform.bookmarkSave!({ ...item, pinned: !item.pinned }, selectedProfileId))
                          }
                        >
                          {item.pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
                        </Button>
                      ) : null}
                      {platform.bookmarkSave ? (
                        <Button
                          className={settingsControlClassName}
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`编辑书签：${item.title}`}
                          disabled={saving}
                          onClick={() => {
                            setEditingBookmark(item)
                            setBookmarkTitle(item.title)
                            setBookmarkUrl(item.url)
                            setBookmarkPinned(Boolean(item.pinned))
                          }}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                      ) : null}
                      {platform.bookmarkRemove ? (
                        <Button
                          className={settingsControlClassName}
                          size="sm"
                          variant="ghost"
                          disabled={saving}
                          onClick={() => void run(() => platform.bookmarkRemove!(item.id, selectedProfileId))}
                        >
                          删除
                        </Button>
                      ) : null}
                    </div>
                  </SettingsRow>
                ))}
              </SettingsCard>
            ) : (
              <SettingsCard role="status" className="divide-y-0 px-4 py-8 text-center">
                <Star aria-hidden="true" className="mx-auto mb-2 size-5 text-muted-foreground" />
                <p className="font-medium">{activeBucket.bookmarks.length ? '没有匹配的书签' : '暂无书签'}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {activeBucket.bookmarks.length ? '试试其他名称或网址。' : '点击地址栏星标即可收藏并固定到新标签页。'}
                </p>
              </SettingsCard>
            )}
          </RevealContent>
        </div>
      ) : null}
      {section === 'history' ? (
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-0 flex-1 basis-48">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground"
              />
              <Input
                aria-label="搜索浏览历史"
                placeholder="搜索浏览历史"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="h-9 rounded-lg border-border/80 bg-secondary/50 pl-9 text-xs shadow-none focus-visible:bg-secondary/80"
              />
            </div>
            <Button
              className={settingsControlClassName}
              variant="outline"
              size="sm"
              disabled={saving || !activeBucket.history.length}
              onClick={() => {
                setParts(['history'])
                setClearing(true)
              }}
            >
              <Trash2 aria-hidden="true" />
              清空历史
            </Button>
          </div>
          <RevealContent ready={Boolean(snapshot)}>
            {history.length ? (
              <SettingsCard>
                {history.map((item) => (
                  <SettingsRow key={item.id} className="flex-nowrap">
                    <Globe aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                    <button
                      className="min-w-0 flex-1 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => onOpen(item.url, selectedProfileId)}
                    >
                      <p className="font-medium [overflow-wrap:anywhere]">{item.title || item.url}</p>
                      {item.title && item.title !== item.url && (
                        <p className="mt-1 text-[11px] text-muted-foreground [overflow-wrap:anywhere]">{item.url}</p>
                      )}
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {new Date(item.visitedAt).toLocaleString()}
                      </p>
                    </button>
                    <Button
                      className={settingsControlClassName}
                      size="sm"
                      variant="ghost"
                      disabled={saving || !snapshot}
                      onClick={() => void run(() => platform.history(item.id, selectedProfileId))}
                    >
                      删除
                    </Button>
                  </SettingsRow>
                ))}
              </SettingsCard>
            ) : (
              <SettingsCard role="status" className="divide-y-0 px-4 py-8 text-center">
                <History aria-hidden="true" className="mx-auto mb-2 size-5 text-muted-foreground" />
                <p className="font-medium">{activeBucket.history.length ? '没有匹配的浏览记录' : '暂无浏览记录'}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {activeBucket.history.length ? '试试其他标题或网址。' : '访问过的网页会显示在这里。'}
                </p>
              </SettingsCard>
            )}
          </RevealContent>
        </div>
      ) : null}
      {section === 'downloads' ? (
        <div className="flex flex-col gap-6">
          <SettingsGroup title="下载设置">
            <SettingsCard>
              {row(
                '下载位置',
                settings ? settings.downloadDirectory || '系统下载目录' : '读取中…',
                <Button
                  className={settingsControlClassName}
                  variant="outline"
                  size="sm"
                  disabled={saving || !snapshot}
                  onClick={() =>
                    void run(async () => {
                      const directory = await platform.chooseDownloadDirectory()
                      if (directory) await platform.settings({ downloadDirectory: directory })
                    })
                  }
                >
                  更改
                </Button>,
              )}
              {row(
                '下载前询问保存位置',
                '每次下载显示系统保存对话框。',
                <div
                  aria-hidden={!snapshot}
                  inert={!snapshot}
                  className={cn(
                    'h-6 w-11 transition-opacity duration-150 motion-reduce:transition-none',
                    snapshot ? 'opacity-100' : 'pointer-events-none opacity-0',
                  )}
                >
                  {settings && (
                    <Switch
                      checked={settings.askDownload}
                      disabled={saving || !snapshot}
                      onChange={(askDownload) => save({ askDownload })}
                      label="下载前询问保存位置"
                    />
                  )}
                </div>,
              )}
            </SettingsCard>
          </SettingsGroup>
          <SettingsGroup title="下载记录">
            <RevealContent ready={Boolean(snapshot)}>
              {activeBucket.downloads.length ? (
                <SettingsCard>
                  {activeBucket.downloads.map((item) => (
                    <SettingsRow key={item.id} className="flex-nowrap items-start">
                      <File aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <p className="font-medium [overflow-wrap:anywhere]">{item.name}</p>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          <CrossfadeText>{`${{ progressing: '下载中', completed: '已完成', cancelled: '已取消', interrupted: '已中断' }[item.state]} · ${(item.received / 1024 / 1024).toFixed(1)} / ${(item.total / 1024 / 1024).toFixed(1)} MB`}</CrossfadeText>
                        </p>
                        {item.state === 'progressing' && item.total > 0 ? (
                          <div
                            role="progressbar"
                            aria-label={`${item.name} 下载进度`}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={Math.min(100, Math.round((item.received / item.total) * 100))}
                            className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary"
                          >
                            <div
                              className="h-full rounded-full bg-primary transition-[width]"
                              style={{ width: `${Math.min(100, (item.received / item.total) * 100)}%` }}
                            />
                          </div>
                        ) : null}
                        <div className="mt-2 flex flex-wrap gap-2">
                          {item.state === 'progressing' ? (
                            <Button
                              className={settingsControlClassName}
                              size="sm"
                              variant="outline"
                              onClick={() => void run(() => platform.download(item.id, 'cancel'))}
                            >
                              取消
                            </Button>
                          ) : (
                            <>
                              <Button
                                className={settingsControlClassName}
                                size="sm"
                                variant="ghost"
                                disabled={item.state !== 'completed'}
                                onClick={() => void run(() => platform.download(item.id, 'open'))}
                              >
                                打开
                              </Button>
                              <Button
                                className={settingsControlClassName}
                                size="sm"
                                variant="ghost"
                                disabled={item.state !== 'completed'}
                                onClick={() => void run(() => platform.download(item.id, 'reveal'))}
                              >
                                在 Finder 显示
                              </Button>
                              <Button
                                className={settingsControlClassName}
                                size="sm"
                                variant="ghost"
                                onClick={() => void run(() => platform.download(item.id, 'remove'))}
                              >
                                删除记录
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    </SettingsRow>
                  ))}
                </SettingsCard>
              ) : (
                <SettingsCard role="status" className="divide-y-0 px-4 py-8 text-center">
                  <Download aria-hidden="true" className="mx-auto mb-2 size-5 text-muted-foreground" />
                  <p className="font-medium">暂无下载记录</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">下载的文件和进度会显示在这里。</p>
                </SettingsCard>
              )}
            </RevealContent>
          </SettingsGroup>
        </div>
      ) : null}
      {section === 'permissions' ? (
        <div className="flex flex-col gap-6">
          <SettingsGroup title="添加网站权限">
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              未单独设置的网站默认询问。系统权限仍由 macOS 控制。
            </p>
            <form
              className={cn(settingsCardClassName, 'flex flex-col gap-3 divide-y-0 px-4 py-3')}
              onSubmit={(event) => {
                event.preventDefault()
                void run(async () => {
                  await platform.permission(
                    { origin: new URL(origin).origin, permission, value: grant },
                    selectedProfileId,
                  )
                  setOrigin('')
                })
              }}
            >
              <FormField label="网站地址">
                <Input
                  aria-label="网站地址"
                  className={settingsControlClassName}
                  placeholder="https://example.com"
                  required
                  value={origin}
                  onChange={(event) => setOrigin(event.target.value)}
                />
              </FormField>
              <div className="flex flex-wrap items-end gap-3">
                <FormField label="权限类型" className="flex-1 basis-48">
                  <Select value={permission} onValueChange={setPermission}>
                    <SelectTrigger aria-label="权限类型" className={settingsControlClassName}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent side="bottom">
                      {Object.entries(permissionNames).map(([id, name]) => (
                        <SelectItem key={id} value={id} className="text-xs">
                          {name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
                <FormField label="网站权限" className="flex-1 basis-28">
                  <Select value={grant} onValueChange={(value) => setGrant(value as BrowserPermission['value'])}>
                    <SelectTrigger aria-label="网站权限" className={settingsControlClassName}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent side="bottom">
                      {Object.entries(permissionValues).map(([value, label]) => (
                        <SelectItem key={value} value={value} className="text-xs">
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
                <Button className={settingsControlClassName} type="submit" disabled={saving || !snapshot}>
                  添加
                </Button>
              </div>
            </form>
          </SettingsGroup>
          <SettingsGroup title="已设置的网站">
            <RevealContent ready={Boolean(snapshot)}>
              {activeBucket.permissions.length ? (
                <SettingsCard>
                  {activeBucket.permissions.map((item) => (
                    <SettingsRow key={`${item.origin}:${item.permission}`}>
                      <div className="flex min-w-0 flex-1 basis-48 flex-col gap-1">
                        <p className="break-all font-medium">{item.origin}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {permissionNames[item.permission] || item.permission} · {permissionValues[item.value]}
                        </p>
                      </div>
                      <Button
                        className={settingsControlClassName}
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          void run(() => platform.permission({ ...item, value: 'ask' }, selectedProfileId))
                        }
                      >
                        恢复询问
                      </Button>
                    </SettingsRow>
                  ))}
                </SettingsCard>
              ) : (
                <SettingsCard role="status" className="divide-y-0 px-4 py-8 text-center">
                  <ShieldCheck aria-hidden="true" className="mx-auto mb-2 size-5 text-muted-foreground" />
                  <p className="font-medium">暂无网站权限设置</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">网站请求权限时会先询问。</p>
                </SettingsCard>
              )}
            </RevealContent>
          </SettingsGroup>
        </div>
      ) : null}
      {section === 'passwords' && hasPasswords ? (
        <div className="flex flex-col gap-6">
          {passwordAvailable === false ? (
            <SettingsCard
              role="alert"
              className="flex items-start gap-3 divide-y-0 border-amber-500/30 bg-amber-500/8 px-4 py-3 text-xs text-foreground"
            >
              <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-500" />
              <div className="flex flex-col gap-1">
                <p className="font-medium">系统安全加密存储当前不可用</p>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  已禁用密码保存与加密写入，绝不会降级为明文落盘。请检查系统钥匙串或安全存储服务状态后重试。
                </p>
              </div>
            </SettingsCard>
          ) : null}
          <SettingsGroup title={`已保存的密码${selectedProfile ? `（${selectedProfile.name}）` : ''}`}>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              密码仅使用系统安全存储加密保存在当前浏览器配置中，不写入应用配置目录；查看明文后 15
              秒自动隐藏，不提供批量导出。
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-0 flex-1 basis-48">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground"
                />
                <Input
                  aria-label="搜索已保存密码"
                  placeholder="按站点或用户名搜索"
                  value={passwordQuery}
                  onChange={(event) => setPasswordQuery(event.target.value)}
                  className="h-9 rounded-lg border-border/80 bg-secondary/50 pl-9 text-xs shadow-none focus-visible:bg-secondary/80"
                />
              </div>
              <Button
                className={settingsControlClassName}
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={() => {
                  clearRevealedPasswords()
                  void refreshPasswords(selectedProfileId)
                }}
              >
                <RefreshCw aria-hidden="true" />
                刷新
              </Button>
            </div>
            <RevealContent ready={passwordsLoaded}>
              {filteredPasswords.length ? (
                <SettingsCard>
                  {filteredPasswords.map((item) => {
                    const revealed = revealedPasswords[item.id]
                    const isRevealed = revealed !== undefined
                    const isRevealing = revealingId === item.id
                    const isCopied = copiedPasswordId === item.id
                    return (
                      <SettingsRow key={item.id} className="flex-col items-stretch gap-2 sm:flex-row sm:items-center">
                        <div className="flex min-w-0 flex-1 items-start gap-2">
                          <KeyRound aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                          <div className="flex min-w-0 flex-1 flex-col gap-1">
                            <p className="break-all font-medium">{item.origin}</p>
                            <p className="break-all text-[11px] text-muted-foreground">
                              {item.username || '未设置用户名'} · 更新于 {new Date(item.updatedAt).toLocaleString()}
                            </p>
                            {isRevealed ? (
                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                <code className="select-all break-all rounded-md border border-border/70 bg-secondary/80 px-2 py-0.5 font-mono text-xs text-foreground">
                                  {revealed}
                                </code>
                                <span className="text-[11px] text-muted-foreground">15 秒后自动隐藏</span>
                              </div>
                            ) : null}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-1">
                          {platform.passwordReveal ? (
                            <>
                              <Button
                                className={settingsControlClassName}
                                size="sm"
                                variant="outline"
                                disabled={saving || isRevealing || (!isRevealed && passwordAvailable === false)}
                                onClick={() => void handleRevealToggle(item.id)}
                              >
                                {isRevealed ? (
                                  <>
                                    <EyeOff aria-hidden="true" />
                                    隐藏
                                  </>
                                ) : (
                                  <>
                                    <Eye aria-hidden="true" />
                                    查看密码
                                  </>
                                )}
                              </Button>
                              <Button
                                className={settingsControlClassName}
                                size="sm"
                                variant="ghost"
                                disabled={saving || isRevealing || (!isRevealed && passwordAvailable === false)}
                                onClick={() => void handleCopyPassword(item.id)}
                              >
                                {isCopied ? (
                                  <>
                                    <Check aria-hidden="true" className="text-primary" />
                                    已复制
                                  </>
                                ) : (
                                  <>
                                    <Copy aria-hidden="true" />
                                    复制密码
                                  </>
                                )}
                              </Button>
                            </>
                          ) : null}
                          {platform.passwordDelete ? (
                            <Button
                              className={settingsControlClassName}
                              size="sm"
                              variant="ghost"
                              disabled={saving}
                              onClick={() => void handleDeletePassword(item.id)}
                            >
                              删除
                            </Button>
                          ) : null}
                        </div>
                      </SettingsRow>
                    )
                  })}
                </SettingsCard>
              ) : (
                <SettingsCard role="status" className="divide-y-0 px-4 py-8 text-center">
                  <KeyRound aria-hidden="true" className="mx-auto mb-2 size-5 text-muted-foreground" />
                  <p className="font-medium">{passwordEntries.length ? '没有匹配的已保存密码' : '暂无已保存的密码'}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {passwordEntries.length
                      ? '试试其他站点或用户名。'
                      : '在 HTTPS 或本地地址登录并确认保存后，条目会显示在这里。'}
                  </p>
                </SettingsCard>
              )}
            </RevealContent>
          </SettingsGroup>
          <SettingsGroup title="永不保存密码的站点">
            <RevealContent ready={passwordsLoaded}>
              {ignoredOrigins.length ? (
                <SettingsCard>
                  {ignoredOrigins.map((ignoredOrigin) => (
                    <SettingsRow key={ignoredOrigin} className="flex-nowrap">
                      <Globe aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                      <p className="min-w-0 flex-1 break-all font-medium">{ignoredOrigin}</p>
                      {platform.passwordRemoveIgnored ? (
                        <Button
                          className={settingsControlClassName}
                          size="sm"
                          variant="ghost"
                          disabled={saving}
                          onClick={() => void handleRemoveIgnoredOrigin(ignoredOrigin)}
                        >
                          移除
                        </Button>
                      ) : null}
                    </SettingsRow>
                  ))}
                </SettingsCard>
              ) : (
                <SettingsCard role="status" className="divide-y-0 px-4 py-6 text-center">
                  <p className="text-xs text-muted-foreground">暂无忽略的站点</p>
                </SettingsCard>
              )}
            </RevealContent>
          </SettingsGroup>
        </div>
      ) : null}
      <Dialog open={clearing} onOpenChange={setClearing}>
        <DialogContent className="gap-4">
          <DialogHeader>
            <DialogTitle className="text-sm">
              清理浏览数据{selectedProfile ? `（${selectedProfile.name}）` : ''}
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              清理所选配置的网站数据会退出对应网站登录。下载文件、聊天批注和应用登录信息会保留。
            </DialogDescription>
          </DialogHeader>
          <SettingsCard>
            {(
              [
                ['history', '浏览历史'],
                ['storage', 'Cookie 和网站存储'],
                ['cache', '缓存'],
                ['downloads', '下载记录'],
              ] as const
            ).map(([id, label]) => (
              <SettingsRow key={id} className="flex-nowrap">
                <span>{label}</span>
                <Switch
                  label={label}
                  checked={parts.includes(id)}
                  disabled={saving || !snapshot}
                  onChange={(checked) =>
                    setParts((value) => (checked ? [...value, id] : value.filter((part) => part !== id)))
                  }
                />
              </SettingsRow>
            ))}
          </SettingsCard>
          <DialogFooter>
            <Button
              className={settingsControlClassName}
              variant="outline"
              disabled={saving || !snapshot}
              onClick={() => setClearing(false)}
            >
              取消
            </Button>
            <Button
              className={settingsControlClassName}
              variant="destructive"
              disabled={saving || !parts.length}
              onClick={() => {
                if (parts.includes('storage')) {
                  setConfirmClearStorage(true)
                  return
                }
                void run(async () => {
                  await platform.clear(parts, selectedProfileId)
                  setClearing(false)
                })
              }}
            >
              <CrossfadeText reserve={['正在清理…', '清理所选数据']}>
                {saving ? '正在清理…' : '清理所选数据'}
              </CrossfadeText>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={confirmClearStorage} onOpenChange={setConfirmClearStorage}>
        <DialogContent className="gap-4">
          <DialogHeader>
            <DialogTitle className="text-sm">
              确认清理{selectedProfile ? `「${selectedProfile.name}」的` : '全部'}网站数据？
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              你勾选了「Cookie
              和网站存储」，继续操作将清除所选配置中所有网站的登录状态与本地存储。若只想清理某个网站，请取消后使用「按站点清理」。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              className={settingsControlClassName}
              variant="outline"
              disabled={saving}
              onClick={() => setConfirmClearStorage(false)}
            >
              取消
            </Button>
            <Button
              className={settingsControlClassName}
              variant="destructive"
              disabled={saving}
              onClick={() =>
                void run(async () => {
                  await platform.clear(parts, selectedProfileId)
                  setConfirmClearStorage(false)
                  setClearing(false)
                })
              }
            >
              确认全部清除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(profileDialog)} onOpenChange={(open) => !open && setProfileDialog(null)}>
        <DialogContent className="gap-4">
          <DialogHeader>
            <DialogTitle className="text-sm">
              {profileDialog?.mode === 'edit' ? '编辑浏览器配置' : '新建浏览器配置'}
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              配置用于隔离不同账号的 Cookie、历史记录、书签与网站权限。
            </DialogDescription>
          </DialogHeader>
          {profileDialog ? (
            <form
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault()
                const name = profileDialog.name.trim()
                if (!name) return
                void run(async () => {
                  if (profileDialog.mode === 'create' && platform.profileCreate) {
                    const next = await platform.profileCreate({ name, color: profileDialog.color })
                    const created = next.profiles[next.profiles.length - 1]
                    if (created) setSelectedProfileId(created.id)
                  } else if (profileDialog.mode === 'edit' && profileDialog.id && platform.profileUpdate) {
                    await platform.profileUpdate(profileDialog.id, { name, color: profileDialog.color })
                  }
                  setProfileDialog(null)
                })
              }}
            >
              <FormField label="配置名称">
                <Input
                  autoFocus
                  aria-label="配置名称"
                  placeholder="例如：工作账号、测试环境"
                  required
                  value={profileDialog.name}
                  onChange={(event) =>
                    setProfileDialog((prev) => (prev ? { ...prev, name: event.target.value } : null))
                  }
                  className={settingsControlClassName}
                />
              </FormField>
              <div className="flex flex-col gap-2">
                <p className="text-xs font-medium text-foreground">色标</p>
                <div className="flex flex-wrap gap-2">
                  {profileColors.map((color) => {
                    const selected = profileDialog.color === color
                    return (
                      <button
                        key={color}
                        type="button"
                        aria-label={`选择颜色 ${color}`}
                        aria-pressed={selected}
                        onClick={() => setProfileDialog((prev) => (prev ? { ...prev, color } : null))}
                        className={cn(
                          'flex size-7 items-center justify-center rounded-full border-2 transition-transform',
                          selected ? 'scale-110 border-foreground' : 'border-transparent hover:scale-105',
                        )}
                        style={{ backgroundColor: color }}
                      >
                        {selected ? <Check className="size-3.5 text-white" /> : null}
                      </button>
                    )
                  })}
                </div>
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  className={settingsControlClassName}
                  disabled={saving}
                  onClick={() => setProfileDialog(null)}
                >
                  取消
                </Button>
                <Button
                  type="submit"
                  className={settingsControlClassName}
                  disabled={saving || !profileDialog.name.trim()}
                >
                  {profileDialog.mode === 'edit' ? '保存' : '创建'}
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(deletingProfile)} onOpenChange={(open) => !open && setDeletingProfile(null)}>
        <DialogContent className="gap-4">
          <DialogHeader>
            <DialogTitle className="text-sm">删除配置「{deletingProfile?.name}」？</DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              将关闭该配置所有标签并清空存储（包括 Cookie、历史记录、书签、下载记录与网站权限），此操作不可恢复。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              className={settingsControlClassName}
              disabled={saving}
              onClick={() => setDeletingProfile(null)}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              className={settingsControlClassName}
              disabled={saving || !deletingProfile}
              onClick={() => {
                if (!deletingProfile || !platform.profileDelete) return
                const targetId = deletingProfile.id
                void run(
                  async () => {
                    await platform.profileDelete!(targetId)
                    setDeletingProfile(null)
                  },
                  selectedProfileId === targetId ? defaultBrowserProfileId : selectedProfileId,
                )
              }}
            >
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
