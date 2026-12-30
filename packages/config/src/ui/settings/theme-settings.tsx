import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Download, FolderOpen, RefreshCw, Upload } from 'lucide-react'
import {
  codeThemeOptions,
  type AppearanceOverrides,
  type AppearanceOperation,
  type AppearancePatch,
  type CodeThemeId,
  type FontRole,
  type FontStyle,
  type InstalledFont,
  type SettingsSnapshot,
  type Theme,
} from '@pi-meme/contracts/settings'
import { Switch } from '@pi-meme/ui/components/ui/switch'
import { CrossfadeText } from '@pi-meme/ui/components/crossfade-text'
import { SettingsGroup, settingsControlClassName } from '@pi-meme/ui/components/settings'
import { builtinThemes } from '../../shared/settings/themes'
import { Button } from '@pi-meme/ui/components/ui/button'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
} from '@pi-meme/ui/components/ui/select'
import {
  AppearanceGroup,
  AppearanceRow,
  Choice,
  ColorControl,
  FontControl,
  RangeControl,
  SizeControl,
} from './appearance-controls'
import {
  editingOverrides,
  fontStyles,
  migrateAppearance,
  resolveTheme,
  resolvedMode,
  setOverrides,
} from '../../shared/settings/appearance'
import { diffAppearance } from '../../shared/settings/appearance-update'
import type { AppearanceSaveStatus } from './appearance-save'
import { firstFontFamily } from './browser-fonts'
import { useFontCatalog } from './use-font-catalog'

const accents = [
  { value: '', label: '主题默认' },
  { value: '#3b82f6', label: '蓝' },
  { value: '#8b5cf6', label: '紫' },
  { value: '#22c55e', label: '绿' },
  { value: '#f97316', label: '橙' },
  { value: '#ef4444', label: '红' },
  { value: '#ec4899', label: '粉' },
  { value: 'custom', label: '自定义' },
]
const styleLabels = ['常规', '粗体', '斜体', '粗斜体']
export function ThemeSettings({
  mobile = false,
  snapshot: loadedSnapshot,
  onOperation,
  status = 'idle',
  frozen = false,
  onRetry,
  onAdoptLatest,
  onPreview,
  onFlush,
  onOpenDirectory,
  onReload,
  onImport,
  onExport,
  loadFonts,
}: {
  mobile?: boolean
  snapshot: SettingsSnapshot | null
  onOperation: (operation: AppearanceOperation) => void
  status?: AppearanceSaveStatus
  frozen?: boolean
  onRetry?: () => void
  onAdoptLatest?: () => void
  onPreview: (mode: 'light' | 'dark' | null) => void
  onFlush: () => Promise<void>
  onOpenDirectory: () => void
  onReload: () => void
  onImport: () => void
  onExport: (theme: Theme) => void
  loadFonts: () => Promise<InstalledFont[]>
}) {
  const snapshot = loadedSnapshot ?? {
    settings: { themeId: 'light' },
    themes: builtinThemes,
    themesDirectory: '',
    errors: [],
  }
  const ready =
    loadedSnapshot !== null &&
    loadedSnapshot.writeState?.status !== 'blocked' &&
    Boolean(loadedSnapshot.appearanceRevision)
  const value = migrateAppearance(snapshot.settings, snapshot.themes)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  const [editingState, setEditingState] = useState(() => ({
    mode: resolvedMode(value, systemDark),
    initialized: ready,
  }))
  if (ready && !editingState.initialized) {
    setEditingState({ mode: resolvedMode(value, systemDark), initialized: true })
  }
  const editing = editingState.mode
  function setEditing(mode: 'light' | 'dark') {
    setEditingState({ mode, initialized: true })
  }
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => setSystemDark(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const [customAccent, setCustomAccent] = useState(false)
  const fontCatalog = useFontCatalog(loadFonts)
  const { fonts } = fontCatalog
  const callbacks = useRef({ onPreview, onFlush })
  callbacks.current = { onPreview, onFlush }
  useEffect(
    () => () => {
      callbacks.current.onPreview(null)
      void callbacks.current.onFlush().catch(() => {})
    },
    [],
  )
  useEffect(() => {
    if (ready) callbacks.current.onPreview(value.separate ? editing : null)
  }, [editing, value.separate, ready])
  const mode = value.separate ? editing : resolvedMode(value, systemDark)
  const overrides = editingOverrides(value, mode)
  const theme = resolveTheme(value, snapshot.themes, mode, false)
  const codeThemeKey = mode === 'light' ? 'lightCodeTheme' : 'darkCodeTheme'
  const codeThemeId: CodeThemeId =
    mode === 'light' ? (value.lightCodeTheme ?? 'catppuccin-latte') : (value.darkCodeTheme ?? 'catppuccin-mocha')
  const codeTheme = codeThemeOptions.find((entry) => entry.id === codeThemeId)
  const lightPreview = resolveTheme(value, snapshot.themes, 'light', false)
  const darkPreview = resolveTheme(value, snapshot.themes, 'dark', false)
  const [resetting, setResetting] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  function change(patch: AppearancePatch) {
    onOperation({ type: 'patch', patch })
  }
  function override(patch: Partial<AppearanceOverrides>) {
    onOperation({ type: 'patch', patch: diffAppearance(value, setOverrides(value, mode, { ...overrides, ...patch })) })
  }
  function resetToken(key: keyof NonNullable<AppearanceOverrides['tokens']>) {
    const tokens = { ...overrides.tokens }
    delete tokens[key]
    override({ tokens })
  }
  function resetBackground(key: 'opacity' | 'blur') {
    const background = { ...overrides.background }
    delete background[key]
    override({ background })
  }
  function color(key: 'background' | 'text' | 'accent', next?: string) {
    const colors = { ...overrides.colors }
    if (next) colors[key] = next
    else delete colors[key]
    override({ colors })
  }
  function font(role: FontRole, next?: string) {
    const nextFonts = { ...overrides.fonts }
    const nextStyles = { ...overrides.fontStyles }
    if (next) nextFonts[role] = next
    else delete nextFonts[role]
    if (next && next !== 'inherit') {
      const family = firstFontFamily(next)
      const styles = (fonts.find((entry) => entry.family === family) ?? fontCatalog.probe?.(family))?.styles
      nextStyles[role] = styles && !styles.includes('regular') ? styles[0] : 'regular'
      fontCatalog.remember(family)
    } else delete nextStyles[role]
    override({ fonts: nextFonts, fontStyles: nextStyles })
  }
  function fontControl(role: FontRole, label: string) {
    return (
      <FontControl
        label={label}
        value={overrides.fonts?.[role]}
        fonts={fonts}
        loading={fontCatalog.loading}
        error={fontCatalog.error}
        load={fontCatalog.retry}
        hint={fontCatalog.hint}
        requestAccess={fontCatalog.requestAccess}
        probe={fontCatalog.probe}
        onChange={(next) => font(role, next)}
        inherit={role === 'content'}
        code={role === 'code'}
      />
    )
  }
  function styleControl(role: FontRole, label: string) {
    const family = firstFontFamily(theme.fonts[role])
    const system = family === '-apple-system' || family === 'ui-monospace'
    const available = system
      ? fontStyles
      : ((fonts.find((entry) => entry.family === family) ?? fontCatalog.probe?.(family))?.styles ?? ['regular'])
    const style = theme.fontStyles?.[role] ?? 'regular'
    return (
      <span>
        <Choice
          label={label}
          value={style}
          options={fontStyles.map((entry, index) => ({
            value: entry,
            label: styleLabels[index],
            disabled: !available.includes(entry),
          }))}
          onChange={(next) => override({ fontStyles: { ...overrides.fontStyles, [role]: next as FontStyle } })}
        />
      </span>
    )
  }
  return (
    <div className="flex flex-col gap-6" aria-busy={loadedSnapshot === null && status === 'loading'}>
      <div className="flex min-h-8 flex-wrap items-center gap-2 text-xs">
        <p role="status" className="text-muted-foreground">
          <CrossfadeText
            reserve={[
              '正在准备离开…',
              '正在保存…',
              '已保存',
              '外观有冲突',
              '外观尚未确认',
              '外观暂不可写',
              '正在读取外观设置…',
            ]}
          >
            {frozen
              ? '正在准备离开…'
              : status === 'pending'
                ? '正在保存…'
                : status === 'saved'
                  ? '已保存'
                  : status === 'conflict'
                    ? '外观有冲突'
                    : status === 'failed'
                      ? '外观尚未确认'
                      : ready
                        ? ''
                        : loadedSnapshot
                          ? '外观暂不可写'
                          : '正在读取外观设置…'}
          </CrossfadeText>
        </p>
        {(status === 'failed' || status === 'conflict') && onRetry && (
          <Button size="sm" variant="outline" className={settingsControlClassName} disabled={frozen} onClick={onRetry}>
            {status === 'conflict' ? '重试我的修改' : '重试保存'}
          </Button>
        )}
        {status === 'conflict' && onAdoptLatest && (
          <Button
            size="sm"
            variant="ghost"
            className={settingsControlClassName}
            disabled={frozen}
            onClick={onAdoptLatest}
          >
            采用最新值
          </Button>
        )}
      </div>
      <fieldset disabled={!ready || frozen} className="flex min-w-0 flex-col gap-6">
        <SettingsGroup
          title="视觉风格"
          action={
            value.separate && (
              <div role="group" aria-label="编辑模式" className="flex flex-wrap gap-1">
                {(['light', 'dark'] as const).map((entry) => (
                  <Button
                    key={entry}
                    variant={editing === entry ? 'secondary' : 'ghost'}
                    size="sm"
                    className={settingsControlClassName}
                    aria-pressed={editing === entry}
                    onClick={() => setEditing(entry)}
                  >
                    编辑{entry === 'light' ? '浅色' : '深色'}
                  </Button>
                ))}
              </div>
            )
          }
        >
          <AppearanceGroup>
            <AppearanceRow label={mobile ? '颜色模式' : '模式'}>
              <div
                role="group"
                aria-label="外观模式"
                className={mobile ? 'grid w-full grid-cols-3 gap-2 pt-1' : 'flex max-w-full flex-wrap gap-2'}
              >
                {(['system', 'light', 'dark'] as const).map((entry) => (
                  <Button
                    key={entry}
                    variant="outline"
                    aria-label={`${entry === 'system' ? '系统' : entry === 'light' ? '浅色' : '深色'}模式`}
                    aria-pressed={value.mode === entry}
                    onClick={() => {
                      setEditing(entry === 'system' ? (systemDark ? 'dark' : 'light') : entry)
                      change({ mode: entry })
                    }}
                    className={`h-auto flex-col gap-1 rounded-xl border p-2 shadow-none ${mobile ? 'w-full' : 'rounded-lg'} ${value.mode === entry ? 'border-primary bg-primary/5 ring-1 ring-primary/40' : 'border-border/70'}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`flex overflow-hidden rounded-md border border-border ${mobile ? 'aspect-[16/10] w-full' : 'h-12 w-20'}`}
                      style={{
                        background:
                          entry === 'system'
                            ? `linear-gradient(90deg,${lightPreview.colors.background} 50%,${darkPreview.colors.background} 50%)`
                            : entry === 'light'
                              ? lightPreview.colors.background
                              : darkPreview.colors.background,
                      }}
                    >
                      <span
                        className="w-4 border-r border-border/70"
                        style={{
                          background:
                            entry === 'system'
                              ? lightPreview.colors.surface
                              : entry === 'light'
                                ? lightPreview.colors.surface
                                : darkPreview.colors.surface,
                        }}
                      />
                      <span className="flex flex-1 flex-col gap-1 px-2 py-2">
                        <span
                          className="h-1 w-9 rounded"
                          style={{
                            background: entry === 'light' ? lightPreview.colors.accent : darkPreview.colors.accent,
                          }}
                        />
                        <span className="h-1 w-6 rounded bg-muted-foreground/45" />
                        <span className="h-1 w-8 rounded bg-muted-foreground/45" />
                        <span
                          className="h-1 w-5 self-end rounded"
                          style={{
                            background: entry === 'light' ? lightPreview.colors.accent : darkPreview.colors.accent,
                          }}
                        />
                      </span>
                    </span>
                    <span className="block text-xs">
                      {entry === 'system' ? '跟随系统' : entry === 'light' ? '浅色' : '深色'}
                    </span>
                  </Button>
                ))}
              </div>
            </AppearanceRow>
            <AppearanceRow label="主题" description={mobile ? undefined : '导出颜色、字体和布局。背景图片随插件分发。'}>
              {!mobile && (
                <>
                  <Button variant="ghost" size="icon-sm" aria-label="导入 JSON 主题" onClick={onImport}>
                    <Upload className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="导出主题"
                    onClick={() =>
                      onExport({
                        ...theme,
                        plugin: undefined,
                        background: undefined,
                        id: `custom-${mode}`,
                        name: `自定义${mode === 'light' ? '浅色' : '深色'}`,
                      })
                    }
                  >
                    <Download className="size-4" />
                  </Button>
                </>
              )}
              <Select
                value={theme.id}
                onValueChange={(id) => {
                  const next = snapshot.themes.find((entry) => entry.id === id)
                  if (next) {
                    setCustomAccent(false)
                    onOperation({ type: 'select-theme', themeId: next.id })
                  }
                }}
              >
                <SelectTrigger
                  aria-label="外观主题"
                  className={`${mobile ? 'w-40' : 'w-48'} min-w-0 bg-secondary/60 ${settingsControlClassName}`}
                >
                  <CrossfadeText className="min-w-0" textClassName="truncate">
                    {ready ? theme.name : '正在读取…'}
                  </CrossfadeText>
                </SelectTrigger>
                <SelectContent>
                  {snapshot.themes
                    .filter((entry) => entry.appearance === mode)
                    .map((entry) => (
                      <SelectItem key={entry.id} value={entry.id}>
                        {entry.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </AppearanceRow>
            <AppearanceRow
              label="代码高亮配色"
              description={mode === 'light' ? '用于浅色模式，可自由混搭' : '用于深色模式，可自由混搭'}
            >
              <Select
                value={codeThemeId}
                onValueChange={(id) => {
                  const next = codeThemeOptions.find((entry) => entry.id === id)
                  if (next) change({ [codeThemeKey]: next.id })
                }}
              >
                <SelectTrigger
                  aria-label="代码高亮配色"
                  className={`${mobile ? 'w-40' : 'w-48'} min-w-0 bg-secondary/60 ${settingsControlClassName}`}
                >
                  <CrossfadeText className="min-w-0" textClassName="truncate">
                    {ready ? (codeTheme?.name ?? codeThemeId) : '正在读取…'}
                  </CrossfadeText>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectLabel>深色配色</SelectLabel>
                    {codeThemeOptions
                      .filter((entry) => entry.appearance === 'dark')
                      .map((entry) => (
                        <SelectItem key={entry.id} value={entry.id}>
                          {entry.name}
                        </SelectItem>
                      ))}
                  </SelectGroup>
                  <SelectGroup>
                    <SelectLabel>浅色配色</SelectLabel>
                    {codeThemeOptions
                      .filter((entry) => entry.appearance === 'light')
                      .map((entry) => (
                        <SelectItem key={entry.id} value={entry.id}>
                          {entry.name}
                        </SelectItem>
                      ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </AppearanceRow>
            <AppearanceRow label="强调色">
              <span className="size-4 rounded-full border border-border" style={{ background: theme.colors.accent }} />
              <Choice
                label="强调色"
                value={
                  customAccent
                    ? 'custom'
                    : accents.some((entry) => entry.value === overrides.colors?.accent)
                      ? (overrides.colors?.accent ?? '')
                      : overrides.colors?.accent
                        ? 'custom'
                        : ''
                }
                options={accents}
                onChange={(next) => {
                  setCustomAccent(next === 'custom')
                  if (next !== 'custom') color('accent', next || undefined)
                }}
              />
              {(customAccent ||
                (overrides.colors?.accent && !accents.some((entry) => entry.value === overrides.colors?.accent))) && (
                <ColorControl
                  label="强调色"
                  value={theme.colors.accent}
                  onChange={(next) => color('accent', next)}
                  onReset={() => {
                    color('accent')
                    setCustomAccent(false)
                  }}
                />
              )}
            </AppearanceRow>
            {(!mobile || advancedOpen) && (
              <>
                <AppearanceRow label="背景">
                  <ColorControl
                    label="背景"
                    value={theme.colors.background}
                    onChange={(next) => color('background', next)}
                    onReset={() => color('background')}
                  />
                </AppearanceRow>
                <AppearanceRow label="前景">
                  <ColorControl
                    label="前景"
                    value={theme.colors.text}
                    onChange={(next) => color('text', next)}
                    onReset={() => color('text')}
                  />
                </AppearanceRow>
                {theme.background && (
                  <AppearanceRow label="主题背景图" description="图片来自已安装主题插件">
                    {theme.background.url && (
                      <img src={theme.background.url} alt={theme.name} className="h-16 w-24 rounded object-cover" />
                    )}
                  </AppearanceRow>
                )}
                {theme.background && (
                  <>
                    <AppearanceRow label="背景图透明度">
                      <RangeControl
                        label="背景图透明度"
                        min={0}
                        max={1}
                        step={0.05}
                        value={theme.background.opacity}
                        display={`${Math.round(theme.background.opacity * 100)}%`}
                        onChange={(opacity) => override({ background: { ...overrides.background, opacity } })}
                        customized={overrides.background?.opacity !== undefined}
                        onReset={() => resetBackground('opacity')}
                      />
                    </AppearanceRow>
                    <AppearanceRow label="背景图模糊">
                      <RangeControl
                        label="背景图模糊"
                        min={0}
                        max={32}
                        value={theme.background.blur}
                        display={`${theme.background.blur} px`}
                        onChange={(blur) => override({ background: { ...overrides.background, blur } })}
                        customized={overrides.background?.blur !== undefined}
                        onReset={() => resetBackground('blur')}
                      />
                    </AppearanceRow>
                  </>
                )}
                <AppearanceRow label="间距" description="调整内边距和元素间距，保留图标与控件尺寸">
                  <RangeControl
                    label="主题间距"
                    min={0.5}
                    max={2}
                    step={0.1}
                    value={theme.tokens?.spacing ?? 1}
                    display={`${Math.round((theme.tokens?.spacing ?? 1) * 100)}%`}
                    onChange={(spacing) => override({ tokens: { ...overrides.tokens, spacing } })}
                    customized={overrides.tokens?.spacing !== undefined}
                    onReset={() => resetToken('spacing')}
                  />
                </AppearanceRow>
                <AppearanceRow label="圆角" description="调整卡片、输入框和按钮；圆形控件保持圆形">
                  <RangeControl
                    label="主题圆角"
                    min={0}
                    max={24}
                    value={theme.tokens?.radius ?? 8}
                    display={`${theme.tokens?.radius ?? 8} px`}
                    onChange={(radius) => override({ tokens: { ...overrides.tokens, radius } })}
                    customized={overrides.tokens?.radius !== undefined}
                    onReset={() => resetToken('radius')}
                  />
                </AppearanceRow>
                <AppearanceRow label="面板透明度" description="调整卡片与侧边栏的背景透明度">
                  <RangeControl
                    label="面板透明度"
                    min={0.4}
                    max={1}
                    step={0.05}
                    value={theme.tokens?.surfaceOpacity ?? 1}
                    display={`${Math.round((theme.tokens?.surfaceOpacity ?? 1) * 100)}%`}
                    onChange={(surfaceOpacity) => override({ tokens: { ...overrides.tokens, surfaceOpacity } })}
                    customized={overrides.tokens?.surfaceOpacity !== undefined}
                    onReset={() => resetToken('surfaceOpacity')}
                  />
                </AppearanceRow>
                <AppearanceRow label="字体">{fontControl('ui', '界面字体')}</AppearanceRow>
              </>
            )}
          </AppearanceGroup>
          {!mobile && (
            <div className="flex flex-wrap items-center gap-2">
              <Button className={settingsControlClassName} variant="outline" size="sm" onClick={onOpenDirectory}>
                <FolderOpen className="size-4" />
                打开主题目录
              </Button>
              <Button className={settingsControlClassName} variant="outline" size="sm" onClick={onReload}>
                <RefreshCw className="size-4" />
                重新加载主题
              </Button>
            </div>
          )}
        </SettingsGroup>
        <div className="space-y-6">
          <AppearanceGroup>
            <AppearanceRow label="界面字号" description="调整界面与聊天正文的基础字号">
              <SizeControl
                label="界面字号"
                value={value.uiSize}
                min={12}
                max={20}
                onChange={(uiSize) => change({ uiSize })}
              />
            </AppearanceRow>
            <AppearanceRow label="代码字体大小" description="调整代码、差异视图与扩展编辑器的字号">
              <SizeControl
                label="代码字体大小"
                value={value.codeSize}
                min={10}
                max={24}
                onChange={(codeSize) => change({ codeSize })}
              />
            </AppearanceRow>
          </AppearanceGroup>
          <AppearanceGroup>
            <AppearanceRow label="减少动态效果" description="减少动画效果，或跟随系统设置">
              <div role="group" aria-label="减少动态效果" className="flex gap-1">
                {(['system', 'on', 'off'] as const).map((entry, index) => (
                  <Button
                    className={settingsControlClassName}
                    key={entry}
                    size="sm"
                    variant={value.reducedMotion === entry ? 'secondary' : 'ghost'}
                    aria-pressed={value.reducedMotion === entry}
                    onClick={() => change({ reducedMotion: entry })}
                  >
                    {['系统', '开启', '关闭'][index]}
                  </Button>
                ))}
              </div>
            </AppearanceRow>
            <AppearanceRow label="下雪限定" description="在输入框上方飘落雪花并慢慢积起薄雪">
              <Switch
                label="下雪限定"
                checked={Boolean(value.snowfall)}
                onChange={(next) => change({ snowfall: next })}
              />
            </AppearanceRow>
            {(!mobile || advancedOpen) && (
              <AppearanceRow
                label="分别设置浅色和深色模式"
                description="分别设置主题、颜色、字体和布局；编辑时实时预览"
              >
                <Switch
                  label="分别设置浅色和深色模式"
                  checked={value.separate}
                  onChange={(separate) => {
                    if (separate) setEditing(mode)
                    onOperation({ type: 'separate', mode, separate })
                  }}
                />
              </AppearanceRow>
            )}
          </AppearanceGroup>
          {mobile && (
            <button
              type="button"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((prev) => !prev)}
              className="flex min-h-[44px] w-full items-center justify-between border-y border-[var(--surface-hairline)] py-3 text-sm font-medium text-foreground/85 active:text-foreground"
            >
              <span>高级外观</span>
              {advancedOpen ? (
                <ChevronDown className="size-4 text-muted-foreground" />
              ) : (
                <ChevronRight className="size-4 text-muted-foreground" />
              )}
            </button>
          )}
          {(!mobile || advancedOpen) && (
            <AppearanceGroup>
              <AppearanceRow label="界面字体样式">{styleControl('ui', '界面字体样式')}</AppearanceRow>
              <AppearanceRow label="内容字体">
                {fontControl('content', '内容字体')}
                {styleControl('content', '内容字体样式')}
              </AppearanceRow>
              <AppearanceRow label="代码字体">
                {fontControl('code', '代码字体')}
                {styleControl('code', '代码字体样式')}
              </AppearanceRow>
              {!mobile && (
                <AppearanceRow label="半透明侧边栏">
                  <Switch
                    label="半透明侧边栏"
                    checked={value.translucentSidebar}
                    onChange={(translucentSidebar) => change({ translucentSidebar })}
                  />
                </AppearanceRow>
              )}
              <AppearanceRow label="对比度" description="调整卡片、边框和辅助文字的层次">
                <RangeControl
                  label="对比度"
                  min={0}
                  max={100}
                  value={value.contrast}
                  display={String(value.contrast)}
                  onChange={(contrast) => change({ contrast })}
                  customized={value.contrast !== 50}
                  onReset={() => change({ contrast: 50 })}
                />
              </AppearanceRow>
            </AppearanceGroup>
          )}
        </div>
        {resetting ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-xs">
            <span>恢复全部外观默认值？</span>
            <Button
              className={settingsControlClassName}
              size="sm"
              onClick={() => {
                setResetting(false)
                setCustomAccent(false)
                onOperation({ type: 'reset' })
              }}
            >
              确认恢复
            </Button>
            <Button className={settingsControlClassName} size="sm" variant="ghost" onClick={() => setResetting(false)}>
              取消
            </Button>
          </div>
        ) : (
          <Button className={settingsControlClassName} variant="ghost" size="sm" onClick={() => setResetting(true)}>
            恢复外观默认值
          </Button>
        )}
      </fieldset>
    </div>
  )
}
