import { useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { RotateCcw, Search } from 'lucide-react'
import { Button } from '@pi-meme/ui/components/ui/button'
import { SettingsCard, SettingsGroup, SettingsRow } from '@pi-meme/ui/components/settings'
import { Input } from '@pi-meme/ui/components/ui/input'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@pi-meme/ui/components/ui/dialog'
import {
  defaultKeybinding,
  formatKeybindingDisplay,
  isAllowedKeybinding,
  isReservedKeybinding,
  keybindingFromEvent,
  resolveKeybinding,
  SHORTCUT_DEFINITIONS,
  type ShortcutDefinition,
  type ShortcutId,
} from '@pi-meme/contracts/keyboard-shortcuts'
import { cn } from '@pi-meme/ui/lib/utils'
import { useShortcuts } from './shortcut-provider'
import { ShortcutKeycap } from './shortcut-keycap'
import { SHORTCUT_GROUPS, SHORTCUT_META_MAP } from './constants'

export function ShortcutSettings() {
  const { preferences, platform, environment, saving, save, error: globalError } = useShortcuts()
  const [query, setQuery] = useState('')
  const [recordingId, setRecordingId] = useState<ShortcutId | null>(null)
  const [rowError, setRowError] = useState<{ id: ShortcutId; message: string } | null>(null)
  const overrides = preferences.overrides ?? {}
  const resetAllDisabled = Object.keys(overrides).length === 0 || saving

  const search = query.trim().toLowerCase()

  const filteredGroups = useMemo(() => {
    return SHORTCUT_GROUPS.map((group) => {
      const items = group.items.filter((item) => {
        const meta = SHORTCUT_META_MAP[item.id]
        const bound = resolveKeybinding(item, overrides, environment)
        const display = bound ? formatKeybindingDisplay(bound, platform) : '未绑定'
        const raw = bound ?? ''
        const text = `${meta.title} ${meta.scope} ${group.label} ${raw} ${display}`.toLowerCase()
        return text.includes(search)
      })
      return { ...group, items }
    }).filter((group) => group.items.length > 0)
  }, [overrides, environment, platform, search])

  const storeBinding = async (
    shortcut: ShortcutDefinition,
    newBinding: string | null,
    mode: 'bind' | 'unbind' | 'reset' = 'bind',
  ) => {
    const next = { ...overrides }
    if (mode === 'reset') {
      delete next[shortcut.id]
    } else if (mode === 'unbind') {
      next[shortcut.id] = null
    } else if (!newBinding || newBinding === defaultKeybinding(shortcut, environment)) {
      delete next[shortcut.id]
    } else {
      next[shortcut.id] = newBinding
    }

    // Conflict check
    const resolvedTarget = resolveKeybinding(shortcut, next, environment)
    if (resolvedTarget !== null) {
      const conflict = SHORTCUT_DEFINITIONS.find(
        (candidate) =>
          candidate.id !== shortcut.id && resolveKeybinding(candidate, next, environment) === resolvedTarget,
      )
      if (conflict) {
        setRowError({
          id: shortcut.id,
          message: `已用于：${SHORTCUT_META_MAP[conflict.id]?.title || conflict.id}`,
        })
        return
      }
    }

    setRowError(null)
    try {
      await save(next)
      setRecordingId(null)
    } catch (cause) {
      setRowError({
        id: shortcut.id,
        message: cause instanceof Error ? cause.message : String(cause),
      })
    }
  }

  const handleRecordKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, shortcut: ShortcutDefinition) => {
    event.preventDefault()
    event.stopPropagation()

    if (event.key === 'Escape') {
      setRecordingId(null)
      setRowError(null)
      return
    }

    if (['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) {
      return
    }

    const nextBinding = keybindingFromEvent(event.nativeEvent, platform)
    if (!nextBinding || !isAllowedKeybinding(nextBinding)) {
      setRowError({ id: shortcut.id, message: '快捷键必须包含修饰键与非修饰键' })
      return
    }

    if (isReservedKeybinding(nextBinding, platform, environment)) {
      setRowError({ id: shortcut.id, message: '该快捷键为系统或浏览器保留，请更换' })
      return
    }

    void storeBinding(shortcut, nextBinding, 'bind')
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-muted-foreground">
            快捷键仅用于
            {environment === 'desktop' ? '当前应用' : '当前浏览器'}。
          </p>
        </div>
        <Dialog>
          <DialogTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-disabled={resetAllDisabled}
              tabIndex={resetAllDisabled ? -1 : undefined}
              onClick={(event) => {
                if (resetAllDisabled) event.preventDefault()
              }}
              className="gap-1 text-xs h-8 aria-disabled:pointer-events-none aria-disabled:opacity-50"
            >
              <RotateCcw className="size-3.5" />
              恢复全部默认
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogTitle>恢复全部默认快捷键？</DialogTitle>
            <DialogDescription>离开自定义设置后，所有快捷键将还原为系统推荐的默认值。</DialogDescription>
            <div className="flex justify-end gap-2 mt-2">
              <DialogClose asChild>
                <Button variant="outline">取消</Button>
              </DialogClose>
              <DialogClose asChild>
                <Button
                  onClick={() => {
                    setRecordingId(null)
                    setRowError(null)
                    void save({})
                  }}
                >
                  确认恢复默认
                </Button>
              </DialogClose>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {globalError && (
        <p role="alert" className="text-xs text-destructive">
          {globalError}
        </p>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
        <Input
          aria-label="搜索快捷键设置"
          placeholder="搜索快捷键"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-9 rounded-lg border border-border/80 bg-secondary/50 pl-9 pr-3 text-xs focus-visible:bg-secondary/80"
        />
      </div>

      <div className="flex flex-col gap-6">
        {filteredGroups.length === 0 && (
          <p role="status" className="py-8 text-center text-xs text-muted-foreground">
            没有匹配的快捷键
          </p>
        )}

        {filteredGroups.map((group) => (
          <SettingsGroup key={group.id} title={group.label}>
            <SettingsCard>
              {group.items.map((shortcut) => {
                const meta = SHORTCUT_META_MAP[shortcut.id]
                const bound = resolveKeybinding(shortcut, overrides, environment)
                const isCustomized = Object.hasOwn(overrides, shortcut.id)
                const unbindDisabled = (isCustomized && overrides[shortcut.id] === null) || saving
                const resetDisabled = !isCustomized || saving
                const isRecording = recordingId === shortcut.id
                const error = rowError?.id === shortcut.id ? rowError.message : null

                return (
                  <SettingsRow key={shortcut.id}>
                    <div className="min-w-0 flex-1 basis-24 pr-2">
                      <div className="font-medium text-foreground">{meta.title}</div>
                      <div className="mt-1 text-chrome-xs text-muted-foreground/75">{meta.scope}</div>
                      {error && (
                        <div role="alert" className="text-chrome-xs text-destructive mt-1">
                          {error}
                        </div>
                      )}
                    </div>

                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-shortcut-recording={isRecording ? 'true' : undefined}
                        aria-label={`修改快捷键：${meta.title}`}
                        disabled={saving}
                        onClick={() => {
                          setRowError(null)
                          setRecordingId(shortcut.id)
                        }}
                        onBlur={() => {
                          if (recordingId === shortcut.id) setRecordingId(null)
                        }}
                        onKeyDown={isRecording ? (e) => handleRecordKeyDown(e, shortcut) : undefined}
                        className={cn(
                          'inline-flex min-w-[90px] h-7 items-center justify-center rounded-lg border px-2 transition-[color,background-color,border-color,box-shadow] outline-none cursor-pointer select-none focus-visible:ring-2 focus-visible:ring-ring',
                          isRecording
                            ? 'border-primary bg-primary/10 text-primary ring-2 ring-primary/20 animate-pulse'
                            : 'border-border/80 bg-secondary/60 hover:bg-secondary hover:border-border text-foreground',
                        )}
                      >
                        {isRecording ? (
                          <span className="text-chrome-xs font-medium">请按下快捷键</span>
                        ) : (
                          <ShortcutKeycap binding={bound} platform={platform} />
                        )}
                      </button>

                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        aria-label={`取消绑定：${meta.title}`}
                        aria-disabled={unbindDisabled}
                        tabIndex={unbindDisabled ? -1 : undefined}
                        onClick={() => {
                          if (!unbindDisabled) void storeBinding(shortcut, null, 'unbind')
                        }}
                        className="text-muted-foreground aria-disabled:pointer-events-none aria-disabled:opacity-50"
                      >
                        取消绑定
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        aria-label={`恢复默认：${meta.title}`}
                        aria-disabled={resetDisabled}
                        tabIndex={resetDisabled ? -1 : undefined}
                        onClick={() => {
                          if (!resetDisabled) void storeBinding(shortcut, null, 'reset')
                        }}
                        className="text-muted-foreground aria-disabled:pointer-events-none aria-disabled:opacity-50"
                      >
                        恢复默认
                      </Button>
                    </div>
                  </SettingsRow>
                )
              })}
            </SettingsCard>
          </SettingsGroup>
        ))}
      </div>
    </div>
  )
}
