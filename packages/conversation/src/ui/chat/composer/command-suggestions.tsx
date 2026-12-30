import { Box, Network } from 'lucide-react'
import { useId } from 'react'
import { builtinCommandIcons } from '@pi-meme/ui/assets/builtin'
import { Badge } from '@pi-meme/ui/components/ui/badge'
import { SkillOriginBadge } from '@pi-meme/ui/components/skill-origin-badge'
import { cn } from '@pi-meme/ui/lib/utils'
import type { ComposerAgentPlugins } from './composer'
import type { CompletionItem } from './use-command-completion'
import { useSuggestionPlacement } from './use-suggestion-placement'

const builtinCommandLabels: Record<string, string> = {
  plan: '计划',
  goal: '目标',
  swarm: 'swarm',
  compact: '压缩',
  name: '命名',
}

export function CommandSuggestions({
  matches,
  skillCompletion,
  commandQuery,
  mcpStatus,
  agentPlugins,
  suggestionIndex,
  onComplete,
}: {
  matches: CompletionItem[]
  mcpStatus?: string
  skillCompletion: boolean
  commandQuery?: string
  agentPlugins?: ComposerAgentPlugins
  suggestionIndex: number
  onComplete: (item: CompletionItem) => void
}) {
  const { ref, placement, maxHeight } = useSuggestionPlacement()
  const pluginReasonId = useId()
  const pluginDisabledReason = agentPlugins?.disabledReason

  function option(item: CompletionItem, index: number) {
    const plugin = item.kind === 'plugin' ? item.plugin : undefined
    const server = item.kind === 'mcp' ? item.service : undefined
    const command = 'command' in item ? item.command : undefined
    const resource = item.kind !== 'command'
    const key = server
      ? `mcp-${server.name}`
      : plugin
        ? `plugin-${plugin.id}`
        : `${command!.source}-${command!.name}-${command!.sourceInfo.path}`
    const commandTitle =
      command?.source === 'builtin' ? (builtinCommandLabels[command.name] ?? `/${command.name}`) : `/${command?.name}`
    const commandIcon = command?.source === 'builtin' ? builtinCommandIcons[command.name] : undefined
    const title =
      server?.name ??
      plugin?.name ??
      (resource ? (command!.displayName ?? command!.name.replace(/^skill:/, '')) : commandTitle)
    const description =
      (item.kind === 'mcp'
        ? item.action === 'unavailable'
          ? '普通任务可用'
          : item.action === 'settings'
            ? server?.check?.state === 'needs-auth'
              ? '去设置认证'
              : '去设置处理'
            : server?.description
        : undefined) ??
      plugin?.description ??
      (resource ? (command?.shortDescription ?? command?.description) : command?.description)
    const sourceLabel =
      item.kind === 'command' && command
        ? { builtin: '内置', extension: '扩展', prompt: '提示词', skill: '技能' }[command.source]
        : undefined
    const pluginUnavailable = Boolean(plugin && pluginDisabledReason)
    const serviceUnavailable = item.kind === 'mcp' && item.action === 'unavailable'
    const disabled = pluginUnavailable || serviceUnavailable
    const queryMatchLength =
      item.kind === 'command' && commandQuery && title.toLowerCase().startsWith(commandQuery.toLowerCase())
        ? commandQuery.length
        : 0
    return (
      <button
        key={key}
        id={`composer-option-${index}`}
        type="button"
        tabIndex={-1}
        role="option"
        aria-selected={index === suggestionIndex}
        aria-disabled={disabled || undefined}
        aria-describedby={pluginUnavailable ? pluginReasonId : undefined}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (!disabled) onComplete(item)
        }}
        className={cn(
          'flex min-h-7 w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[length:var(--text-chrome-sm)] text-foreground transition-colors cursor-pointer select-none',
          index === suggestionIndex ? 'bg-secondary' : 'hover:bg-secondary/60',
          disabled && 'opacity-50 cursor-not-allowed hover:bg-transparent',
        )}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="flex size-4 shrink-0 items-center justify-center">
            {commandIcon ? (
              <img
                src={commandIcon}
                alt=""
                width={16}
                height={16}
                draggable={false}
                className="size-4 object-contain"
              />
            ) : server ? (
              <Network className="size-3.5 text-muted-foreground" />
            ) : plugin?.iconUrl ? (
              <img src={plugin.iconUrl} alt="" className="size-4 object-contain" />
            ) : resource ? (
              <Box className="size-3.5 text-muted-foreground" />
            ) : null}
          </span>
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden whitespace-nowrap">
            <span
              title={title}
              className={cn('min-w-0 shrink-0 truncate whitespace-nowrap', resource && 'max-w-[45%]')}
            >
              {queryMatchLength > 0 ? (
                <>
                  <span className="text-sky-400">{title.slice(0, queryMatchLength)}</span>
                  {title.slice(queryMatchLength)}
                </>
              ) : (
                title
              )}
            </span>
            {description && (
              <span
                title={description}
                className="min-w-0 flex-1 truncate whitespace-nowrap text-[length:var(--text-chrome-xs)] text-muted-foreground"
              >
                {description}
              </span>
            )}
          </div>
        </div>
        {item.kind === 'skill' && command?.origin && (
          <SkillOriginBadge origin={command.origin} symlink={command.symlink} />
        )}
        {sourceLabel && (
          <Badge variant="outline" className="shrink-0 px-1 py-0 text-[10px] font-medium text-muted-foreground">
            {sourceLabel}
          </Badge>
        )}
      </button>
    )
  }

  const commands = matches.flatMap((item, index) => (item.kind === 'command' ? [option(item, index)] : []))
  const skills = matches.flatMap((item, index) => (item.kind === 'skill' ? [option(item, index)] : []))
  const services = matches.flatMap((item, index) => (item.kind === 'mcp' ? [option(item, index)] : []))
  const plugins = matches.flatMap((item, index) => (item.kind === 'plugin' ? [option(item, index)] : []))
  return (
    <div
      ref={ref}
      className={cn(
        'absolute left-0 right-0 z-30 overflow-y-auto overscroll-contain rounded-xl border border-border/80 bg-popover p-1 shadow-lg',
        placement === 'bottom' ? 'top-full mt-2' : 'bottom-full mb-2',
      )}
      id="composer-suggestions"
      role="listbox"
      style={{ maxHeight: maxHeight ? Math.min(maxHeight, 280) : 'min(280px,45vh)' }}
      aria-label={skillCompletion ? '技能选择' : '命令、技能、插件与 MCP 服务选择'}
    >
      {skillCompletion ? (
        skills.length ? (
          skills
        ) : (
          <div role="status" className="px-2 py-1 text-[length:var(--text-chrome-xs)] text-muted-foreground">
            没有匹配的技能
          </div>
        )
      ) : (
        <>
          {commands.length > 0 && (
            <div role="group" aria-label="命令">
              <div className="px-2 py-1 text-[length:var(--text-chrome-xs)] font-medium text-muted-foreground">
                命令
              </div>
              {commands}
            </div>
          )}
          <div role="group" aria-label="技能">
            <div className="px-2 py-1 text-[length:var(--text-chrome-xs)] font-medium text-muted-foreground">技能</div>
            {skills.length ? (
              skills
            ) : (
              <div role="status" className="px-2 py-1 text-[length:var(--text-chrome-xs)] text-muted-foreground">
                没有匹配的技能
              </div>
            )}
          </div>
          {(services.length > 0 || mcpStatus) && (
            <div role="group" aria-label="MCP 服务">
              <div className="px-2 py-1 text-[length:var(--text-chrome-xs)] font-medium text-muted-foreground">
                MCP 服务
              </div>
              {services}
              {mcpStatus && (
                <p
                  role="status"
                  title={mcpStatus}
                  className="truncate whitespace-nowrap px-2 py-1 text-[length:var(--text-chrome-xs)] text-muted-foreground"
                >
                  {mcpStatus}
                </p>
              )}
            </div>
          )}
          <div role="group" aria-label="插件">
            <div className="px-2 py-1 text-[length:var(--text-chrome-xs)] font-medium text-muted-foreground">插件</div>
            {plugins.length > 0 && pluginDisabledReason && (
              <p
                id={pluginReasonId}
                title={pluginDisabledReason}
                className="truncate whitespace-nowrap px-2 py-1 text-[length:var(--text-chrome-xs)] text-muted-foreground"
              >
                {pluginDisabledReason}
              </p>
            )}
            {plugins.length ? (
              plugins
            ) : (
              <div role="status" className="px-2 py-1 text-[length:var(--text-chrome-xs)] text-muted-foreground">
                {agentPlugins?.loading ? '正在读取插件…' : '没有匹配的 Agent 插件'}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
