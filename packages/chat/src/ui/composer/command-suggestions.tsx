import { Box, Network } from 'lucide-react'
import { useId } from 'react'
import { builtinCommandIcons } from '@pi-meme/assets/builtin'
import { Badge } from '@pi-meme/ui/components/ui/badge'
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
          ? '完全权限的普通任务可用'
          : item.action === 'settings'
            ? server?.check?.state === 'needs-auth'
              ? '去设置认证'
              : '去设置处理'
            : server?.description
        : undefined) ??
      plugin?.description ??
      (resource ? (command?.shortDescription ?? command?.description) : command?.description)
    const sourceLabel =
      item.kind === 'skill' && command
        ? command.builtin
          ? '内置'
          : { user: '本地文件', project: '项目', temporary: '临时' }[command.sourceInfo.scope]
        : item.kind === 'command' && command
          ? { builtin: '内置', extension: '扩展', prompt: '提示词', skill: '技能' }[command.source]
          : undefined
    const pluginUnavailable = Boolean(plugin && pluginDisabledReason)
    const serviceUnavailable = item.kind === 'mcp' && item.action === 'unavailable'
    const disabled = pluginUnavailable || serviceUnavailable
    const skillPath = item.kind === 'skill' ? command?.sourceInfo.path : undefined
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
          'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm text-foreground transition-colors cursor-pointer select-none',
          index === suggestionIndex ? 'bg-secondary font-medium' : 'hover:bg-secondary/60',
          disabled && 'opacity-50 cursor-not-allowed hover:bg-transparent',
        )}
      >
        <div className="flex flex-1 items-center gap-2 min-w-0">
          <span className="flex size-6 shrink-0 items-center justify-center">
            {commandIcon ? (
              <img
                src={commandIcon}
                alt=""
                width={24}
                height={24}
                draggable={false}
                className="size-6 object-contain"
              />
            ) : server ? (
              <Network className="size-4 text-muted-foreground" />
            ) : plugin?.iconUrl ? (
              <img src={plugin.iconUrl} alt="" className="size-4 object-contain" />
            ) : resource ? (
              <Box className="size-4 text-muted-foreground" />
            ) : null}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-baseline gap-2">
              <span className={cn('min-w-0 font-medium [overflow-wrap:anywhere]', resource && 'max-w-[45%]')}>
                {queryMatchLength > 0 ? (
                  <>
                    <span className="text-sky-400">{title.slice(0, queryMatchLength)}</span>
                    {title.slice(queryMatchLength)}
                  </>
                ) : (
                  title
                )}
              </span>
              <span
                className={cn(
                  'min-w-0 flex-1 text-muted-foreground',
                  serviceUnavailable ? '[overflow-wrap:anywhere]' : 'truncate',
                )}
              >
                {description}
              </span>
            </div>
            {skillPath && (
              <span className="mt-0.5 block text-xs text-muted-foreground [overflow-wrap:anywhere]">{skillPath}</span>
            )}
          </div>
        </div>
        {sourceLabel && (
          <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[0.625rem] font-medium text-muted-foreground">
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
        'absolute left-0 right-0 z-30 overflow-y-auto overscroll-contain rounded-2xl border border-border/80 bg-popover p-1.5 shadow-xl',
        placement === 'bottom' ? 'top-full mt-2' : 'bottom-full mb-2',
      )}
      id="composer-suggestions"
      role="listbox"
      style={{ scrollbarWidth: 'thin', maxHeight: maxHeight ?? 'min(22rem,50vh)' }}
      aria-label={skillCompletion ? '技能选择' : '命令、技能、插件与 MCP 服务选择'}
    >
      {skillCompletion ? (
        skills.length ? (
          skills
        ) : (
          <div role="status" className="px-3 py-2 text-xs text-muted-foreground">
            没有匹配的技能
          </div>
        )
      ) : (
        <>
          {commands.length > 0 && (
            <div role="group" aria-label="命令">
              <div className="px-3 pb-1 pt-2 text-xs text-muted-foreground">命令</div>
              {commands}
            </div>
          )}
          <div role="group" aria-label="技能">
            <div className="px-3 pt-2 pb-1 text-xs text-muted-foreground">技能</div>
            {skills.length ? (
              skills
            ) : (
              <div role="status" className="px-3 py-2 text-xs text-muted-foreground">
                没有匹配的技能
              </div>
            )}
          </div>
          {(services.length > 0 || mcpStatus) && (
            <div role="group" aria-label="MCP 服务">
              <div className="px-3 pt-2 pb-1 text-xs text-muted-foreground">MCP 服务</div>
              {services}
              {mcpStatus && (
                <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
                  {mcpStatus}
                </p>
              )}
            </div>
          )}
          <div role="group" aria-label="插件">
            <div className="px-3 pt-2 pb-1 text-xs text-muted-foreground">插件</div>
            {plugins.length > 0 && pluginDisabledReason && (
              <p id={pluginReasonId} className="px-3 pb-1 text-xs text-muted-foreground">
                {pluginDisabledReason}
              </p>
            )}
            {plugins.length ? (
              plugins
            ) : (
              <div role="status" className="px-3 py-2 text-xs text-muted-foreground">
                {agentPlugins?.loading ? '正在读取插件…' : '没有匹配的 Agent 插件'}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
