import { useId, useState } from 'react'
import { ChevronDown, CornerDownRight, Ellipsis, ListEnd, Pencil, Play, Trash2 } from 'lucide-react'
import type { ComposerProps } from './composer'
import type { MessageConfiguration, TaskMode } from '@pi-meme/contracts/plan'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@pi-meme/ui/components/ui/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@pi-meme/ui/components/ui/dropdown-menu'

export function ComposerQueues({
  queues,
  paused,
  running,
  mode,
  activeConfiguration,
  disabled,
  onResume,
  onSteerQueueInput,
  onDeleteQueueInput,
  onEditQueueInput,
}: Pick<
  ComposerProps,
  | 'queues'
  | 'paused'
  | 'running'
  | 'disabled'
  | 'onResume'
  | 'onSteerQueueInput'
  | 'onDeleteQueueInput'
  | 'onEditQueueInput'
> & { mode: TaskMode; activeConfiguration?: MessageConfiguration }) {
  const [menuId, setMenuId] = useState<string | null>(null)
  const guideDescriptionId = useId()
  const inputs = [...queues.steering, ...queues.followUp].map((input) => {
    const differentMode = input.mode !== mode
    const differentConfiguration = Boolean(
      running &&
      input.configuration &&
      activeConfiguration &&
      ((input.configuration.model &&
        (input.configuration.model.provider !== activeConfiguration.model?.provider ||
          input.configuration.model.id !== activeConfiguration.model?.id)) ||
        (input.configuration.thinkingLevel !== undefined &&
          input.configuration.thinkingLevel !== activeConfiguration.thinkingLevel) ||
        (input.configuration.serviceTier !== undefined &&
          input.configuration.serviceTier !== (activeConfiguration.serviceTier ?? 'inherit'))),
    )
    const guideReason = input.deliveryUncertain
      ? '尚未确认消息是否送达，暂时无法引导。'
      : differentMode
        ? '消息模式与当前任务不同，无法引导。请先编辑或移除此消息。'
        : differentConfiguration
          ? '模型、思考强度或速度与当前任务不同，此消息将单独执行。'
          : undefined
    return { input, guideReason, guideDisabled: disabled || input.editing || Boolean(guideReason) }
  })
  if (!inputs.length) return null
  const showGuideDescription = inputs.some(({ input, guideDisabled }) => !input.submitted && !guideDisabled)
  const actionClass =
    'inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-full px-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-40'
  return (
    <div
      aria-label="待处理任务队列"
      style={{ backgroundColor: 'color-mix(in srgb, var(--background), var(--foreground) 10%)' }}
      className="relative mx-3 -mb-2 rounded-t-2xl border border-b-0 border-border/80 pb-2 text-xs"
    >
      {paused && (
        <div className="flex min-h-9 min-w-0 items-center justify-end border-b border-border/70 px-3 text-muted-foreground">
          <button type="button" aria-label="继续队列" className={actionClass} disabled={disabled} onClick={onResume}>
            <Play className="size-3 fill-current" />
            继续队列
          </button>
        </div>
      )}
      {inputs.map(({ input, guideReason, guideDisabled }) => {
        const reasonId = `${guideDescriptionId}-${input.id}`
        return (
          <Collapsible key={input.id} data-queue-id={input.id} className="px-3">
            <div className="flex min-h-9 min-w-0 items-center gap-2">
              <ListEnd aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
              {input.text ? (
                <CollapsibleTrigger className="group flex min-h-7 min-w-0 flex-1 cursor-pointer items-center gap-1 rounded-sm text-left hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
                  <span className="min-w-0 truncate">
                    {input.editing ? '正在编辑：' : ''}
                    {input.text}
                  </span>
                  <ChevronDown
                    aria-hidden="true"
                    className="size-3 shrink-0 text-muted-foreground group-data-[state=open]:rotate-180"
                  />
                </CollapsibleTrigger>
              ) : (
                <span className="min-w-0 flex-1 truncate">
                  {input.editing ? '正在编辑：' : ''}
                  {input.skills?.length ? '技能消息' : '图片消息'}
                </span>
              )}
              {input.images?.slice(0, 1).map((image, index) => (
                <img
                  key={index}
                  src={`data:${image.mimeType};base64,${image.data}`}
                  alt="排队图片"
                  className="size-6 shrink-0 rounded object-cover"
                />
              ))}
              {(input.images?.length ?? 0) > 1 && (
                <span className="shrink-0 text-muted-foreground">+{input.images!.length - 1}</span>
              )}
              {input.submitted ? (
                <span className="shrink-0 text-muted-foreground">已引导，等待当前工具结束</span>
              ) : (
                <>
                  <button
                    type="button"
                    aria-describedby={guideReason ? reasonId : showGuideDescription ? guideDescriptionId : undefined}
                    disabled={guideDisabled}
                    className={actionClass}
                    onClick={() => onSteerQueueInput?.(input.id)}
                  >
                    <CornerDownRight className="size-3.5" aria-hidden="true" />
                    引导
                  </button>
                  <button
                    type="button"
                    aria-label="删除排队消息"
                    disabled={disabled || input.editing}
                    className={actionClass}
                    onClick={() => onDeleteQueueInput?.(input.id)}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                  <DropdownMenu open={menuId === input.id} onOpenChange={(open) => setMenuId(open ? input.id : null)}>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label="排队消息更多操作"
                        disabled={disabled || input.editing}
                        className={actionClass}
                      >
                        <Ellipsis className="size-3.5" />
                      </button>
                    </DropdownMenuTrigger>
                    {menuId === input.id && (
                      <DropdownMenuContent
                        align="end"
                        side="bottom"
                        className="rounded-2xl"
                        style={{ backgroundColor: 'color-mix(in srgb, var(--background), var(--foreground) 10%)' }}
                      >
                        <DropdownMenuItem onSelect={() => onEditQueueInput?.(input.id)}>
                          <Pencil />
                          编辑消息
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    )}
                  </DropdownMenu>
                </>
              )}
            </div>
            {input.text && (
              <CollapsibleContent className="pb-2 pl-5">
                <div
                  role="region"
                  tabIndex={0}
                  aria-label="排队消息全文"
                  className="max-h-32 overflow-y-auto overscroll-contain whitespace-pre-wrap [overflow-wrap:anywhere]"
                >
                  {input.text}
                </div>
              </CollapsibleContent>
            )}
            {!input.submitted && guideReason && (
              <p id={reasonId} className="pb-2 pl-5 text-muted-foreground [overflow-wrap:anywhere]">
                {guideReason}
              </p>
            )}
          </Collapsible>
        )
      })}
      {showGuideDescription && (
        <p id={guideDescriptionId} className="px-3 pb-1 text-muted-foreground">
          {running ? '引导会将此消息提交给当前任务。其他消息继续排队。' : '引导会将此消息移到队列最前面。'}
          {paused && '引导后会继续队列。'}
        </p>
      )}
    </div>
  )
}
