import { useState, type ReactNode } from 'react'
import {
  ChartNoAxesCombined,
  Globe,
  Info,
  Image,
  Keyboard,
  Brain,
  Palette,
  Search,
  Server,
  Settings,
  Shield,
  Sparkles,
  User,
  Users,
  X,
} from 'lucide-react'
import { Input } from '@pi-meme/ui/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@pi-meme/ui/components/ui/select'
import { Dialog, DialogContent, DialogTitle } from '@pi-meme/ui/components/ui/dialog'
import { cn } from '@pi-meme/ui/lib/utils'

export const SETTINGS_GROUPS = [
  {
    label: '个人',
    sections: [
      {
        id: 'general',
        label: '常规',
        icon: Settings,
        description: '设置任务进度、输入预测、上下文用量显示、应用存储目录和缓存清理，从本地 Pi 迁移配置。',
      },
      {
        id: 'shortcuts',
        label: '快捷键',
        icon: Keyboard,
        description: '查看和修改当前客户端的键盘快捷键。',
      },
      {
        id: 'account',
        label: '个人资料',
        icon: User,
        description: '查看并管理个人账户信息与显示偏好。',
      },
      { id: 'appearance', label: '外观', icon: Palette, description: '调整完整视图、主题、字号和界面效果。' },
      { id: 'profile', label: '用量', icon: ChartNoAxesCombined, description: '查看 Token 用量与活动记录。' },
    ],
  },
  {
    label: 'Agent',
    sections: [
      { id: 'models', label: '模型', icon: Sparkles, description: '连接服务商并选择默认模型。' },
      { id: 'image-generation', label: '图片生成', icon: Image, description: '配置生成和编辑图片使用的服务与模型。' },
      {
        id: 'permissions',
        label: '权限',
        icon: Shield,
        description: '控制智能体无需请求批准即可访问和运行的内容。',
      },
      { id: 'subagents', label: 'Swarm', icon: Users, description: '设置 Swarm 成员默认使用的模型和思考强度。' },
      { id: 'memory', label: '记忆', icon: Brain, description: '启停记忆与自动学习，管理项目和通用记忆。' },
    ],
  },
  {
    label: '系统',
    sections: [
      {
        id: 'browser',
        label: '浏览器',
        icon: Globe,
        description: '管理此电脑的内置浏览器、网页批注、下载和网站权限。',
      },
      { id: 'host', label: '远程', icon: Server, description: '管理 HTTPS 和 SSH 远程连接，查看状态或暂停 SSH 通道。' },
      { id: 'about', label: '关于', icon: Info, description: '查看 Pi meme 和 Pi 运行时版本，检查应用更新。' },
    ],
  },
] as const

type Section = (typeof SETTINGS_GROUPS)[number]['sections'][number]
export type SettingsSection = Section['id']
const sections = SETTINGS_GROUPS.flatMap<Section>((group) => group.sections)

const MOBILE_HIDDEN_SECTIONS: ReadonlySet<SettingsSection> = new Set(['shortcuts'])

export function isMobileSettingsSectionAvailable(sectionId: SettingsSection, showBrowser = false): boolean {
  if (MOBILE_HIDDEN_SECTIONS.has(sectionId)) return false
  if (sectionId === 'browser' && !showBrowser) return false
  return true
}

export function resolveMobileSettingsSection(sectionId: SettingsSection, showBrowser = false): SettingsSection {
  return isMobileSettingsSectionAvailable(sectionId, showBrowser) ? sectionId : 'general'
}

export function getSettingsSection(sectionId: SettingsSection): Section {
  return sections.find((entry) => entry.id === sectionId) ?? sections[0]!
}

type SettingsNavigationProps = {
  sectionId: SettingsSection
  saving: boolean
  onNavigate: (section: SettingsSection) => void
}

export function SettingsDirectory({
  sectionId,
  saving,
  onNavigate,
  mobile = false,
  showBrowser = false,
  className,
}: SettingsNavigationProps & {
  mobile?: boolean
  showBrowser?: boolean
  className?: string
}) {
  const [query, setQuery] = useState('')
  const search = query.trim().toLowerCase()
  const visibleGroups = SETTINGS_GROUPS.map((group) => ({
    ...group,
    sections: group.sections.filter((entry) => {
      if (mobile && !isMobileSettingsSectionAvailable(entry.id, showBrowser)) return false
      return `${entry.label} ${entry.description} ${entry.id}`.toLowerCase().includes(search)
    }),
  })).filter((group) => group.sections.length > 0)

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col', className)}>
      <div className={cn('shrink-0', mobile ? 'px-3 pt-1 pb-2' : 'px-3 py-2')}>
        <div
          className={cn(
            'flex items-center gap-2 rounded-full border border-foreground/15 bg-transparent transition-colors focus-within:border-foreground/35',
            mobile ? 'h-9' : 'h-8',
            mobile && query ? 'pl-3 pr-1' : 'px-3',
          )}
        >
          <Search aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.65} />
          <Input
            aria-label="搜索设置"
            placeholder="搜索设置"
            autoFocus={false}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className={cn(
              'h-full min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 shadow-none focus-visible:ring-0',
              mobile ? 'text-base' : 'text-chrome-base',
            )}
          />
          {mobile && query && (
            <button
              type="button"
              aria-label="清空设置搜索"
              onClick={() => setQuery('')}
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground active:bg-secondary active:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      </div>
      <nav
        aria-label="设置分类"
        className={cn(
          'flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]',
          mobile ? 'px-3 pt-1 pb-[max(1rem,env(safe-area-inset-bottom))]' : 'px-3 pt-1 pb-4',
        )}
      >
        {visibleGroups.map((group) => (
          <section key={group.label} aria-label={group.label}>
            <h3 className={cn('mb-1 text-chrome-xs font-medium text-muted-foreground/80', mobile ? 'px-3' : 'px-2')}>
              {group.label}
            </h3>
            <div className="flex flex-col gap-0">
              {group.sections.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-current={sectionId === id ? 'page' : undefined}
                  aria-controls="settings-content"
                  disabled={saving}
                  onClick={() => onNavigate(id)}
                  className={cn(
                    'settings-nav-item flex w-full items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-50',
                    mobile ? 'min-h-11 rounded-xl px-3 py-2 text-[14px]' : 'h-8 rounded-lg px-2 text-chrome-base',
                    sectionId === id
                      ? 'bg-foreground/9 font-medium text-foreground'
                      : 'font-normal text-foreground/80 hover:bg-foreground/5 hover:text-foreground active:bg-foreground/8',
                  )}
                >
                  <Icon aria-hidden="true" className="settings-nav-icon size-3.5 shrink-0" strokeWidth={1.65} />
                  <span className="truncate">{label}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
        {visibleGroups.length === 0 && (
          <p role="status" className="px-3 text-xs text-muted-foreground">
            没有匹配的设置
          </p>
        )}
      </nav>
    </div>
  )
}

function SettingsNavigation({ sectionId, saving, onNavigate }: SettingsNavigationProps) {
  return (
    <aside className="flex min-h-0 shrink-0 flex-col border-b border-border/70 bg-secondary/45 pt-[env(safe-area-inset-top)] sm:pt-0 @min-[660px]/settings:w-[clamp(11.5rem,22cqw,14.5rem)] @min-[660px]/settings:border-r @min-[660px]/settings:border-b-0">
      <div className="flex shrink-0 items-center gap-4 px-4 py-3 ui-clear-end-fullscreen @min-[660px]/settings:block @min-[660px]/settings:px-3 @min-[660px]/settings:pt-4 @min-[660px]/settings:pb-1">
        <DialogTitle className="shrink-0 whitespace-nowrap text-chrome-title font-semibold @min-[660px]/settings:px-2">
          设置
        </DialogTitle>
        <div className="min-w-0 flex-1 @min-[660px]/settings:hidden">
          <Select value={sectionId} onValueChange={(value) => onNavigate(value as SettingsSection)} disabled={saving}>
            <SelectTrigger aria-label="设置分类" className="h-8 bg-transparent text-xs shadow-none">
              <SelectValue />
            </SelectTrigger>
            <SelectContent side="bottom" align="start">
              {SETTINGS_GROUPS.map((group) => (
                <SelectGroup key={group.label}>
                  <SelectLabel>{group.label}</SelectLabel>
                  {group.sections.map(({ id, label }) => (
                    <SelectItem key={id} value={id} className="text-xs">
                      {label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="hidden min-h-0 flex-1 flex-col @min-[660px]/settings:flex">
        <SettingsDirectory sectionId={sectionId} saving={saving} onNavigate={onNavigate} />
      </div>
    </aside>
  )
}

function SettingsPanel({
  sectionId,
  renderContent,
}: {
  sectionId: SettingsSection
  renderContent: (section: SettingsSection) => ReactNode
}) {
  const section = getSettingsSection(sectionId)
  return (
    <section
      id="settings-content"
      aria-labelledby="settings-section-title"
      tabIndex={-1}
      className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] outline-none [scrollbar-gutter:stable] @min-[660px]/settings:p-6"
    >
      <div className="mx-auto flex max-w-[44rem] flex-col gap-6">
        <div className="space-y-1">
          <h2 id="settings-section-title" className="ui-clear-end-tab text-chrome-page font-semibold tracking-tight">
            {section.label}
          </h2>
          <p className="text-chrome-sm text-muted-foreground">{section.description}</p>
        </div>
        <div className="flex min-w-0 flex-col gap-6 text-chrome-sm">{renderContent(sectionId)}</div>
      </div>
    </section>
  )
}

export function SettingsDialog({
  open,
  sectionId,
  saving,
  onNavigate,
  onDismiss,
  onReturnFocus,
  renderContent,
}: SettingsNavigationProps & {
  open: boolean
  onDismiss: () => void
  onReturnFocus: () => void
  renderContent: (section: SettingsSection) => ReactNode
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onDismiss()
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        overlayClassName="bg-black/45 backdrop-blur-[3px]"
        className="no-drag @container/settings block h-dvh max-h-none w-dvw max-w-none gap-0 rounded-none border-0 bg-popover p-0 text-popover-foreground shadow-2xl sm:h-[min(calc(100dvh-2rem),clamp(32rem,84dvh,52rem))] sm:w-[min(calc(100vw-2rem),clamp(45rem,84vw,68rem))] sm:rounded-2xl sm:border sm:border-border/70"
        closeButtonProps={{
          'aria-label': '关闭设置',
          disabled: saving,
          className:
            'right-3 top-[max(0.75rem,env(safe-area-inset-top))] grid size-8 place-items-center rounded-full text-muted-foreground opacity-100 hover:bg-foreground/5 hover:text-foreground disabled:opacity-40 sm:right-3 sm:top-3',
        }}
        onEscapeKeyDown={(event) => {
          if (
            event.isComposing ||
            (event.target instanceof Element && event.target.closest('[data-shortcut-recording]'))
          )
            event.preventDefault()
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          onReturnFocus()
        }}
      >
        <div className="flex size-full min-h-0 min-w-0 flex-col @min-[660px]/settings:flex-row">
          <SettingsNavigation sectionId={sectionId} saving={saving} onNavigate={onNavigate} />
          <SettingsPanel key={sectionId} sectionId={sectionId} renderContent={renderContent} />
        </div>
      </DialogContent>
    </Dialog>
  )
}
