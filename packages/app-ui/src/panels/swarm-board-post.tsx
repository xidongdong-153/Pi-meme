import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Bot, Ellipsis, Quote, UserRound } from 'lucide-react'
import type { SwarmDelivery, SwarmMember, SwarmMention, SwarmPost } from '@pi-meme/contracts/swarm'
import { AgentAvatar } from '@pi-meme/ui/components/agent-avatar'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@pi-meme/ui/components/ui/collapsible'
import { cn } from '@pi-meme/ui/lib/utils'
import { SwarmTextButton } from './swarm-controls'
import { authorLabels } from './swarm-graph-data'

const clockOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const
const clockFormat = new Intl.DateTimeFormat('zh-CN', clockOptions)
const dateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', ...clockOptions })
const fullDateFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  ...clockOptions,
})
const postTokens = /((?<!`)`[^`\r\n]+`(?!`)|(?<![\w#])#\d+\b)/gu
const previewLines = 5
const deliveryLabels: Record<SwarmDelivery['state'], string> = {
  pending: '待投递',
  delivered: '已送达',
  history_only: '已留档',
  failed: '投递失败',
  blocked: '投递受阻',
}

export function swarmPostAuthorName(post: SwarmPost, members: ReadonlyMap<string, SwarmMember>) {
  return post.author.kind === 'member'
    ? (members.get(post.author.memberId)?.name ?? post.author.memberId)
    : authorLabels[post.author.kind]
}

function visiblePostTime(date: Date) {
  const today = new Date()
  if (date.toDateString() === today.toDateString()) return clockFormat.format(date)
  return (date.getFullYear() === today.getFullYear() ? dateFormat : fullDateFormat).format(date)
}

function PostReference({
  seq,
  postBySeq,
  members,
  onOpenPost,
}: {
  seq: number
  postBySeq: ReadonlyMap<number, SwarmPost>
  members: ReadonlyMap<string, SwarmMember>
  onOpenPost: (seq: number) => void
}) {
  const original = postBySeq.get(seq)
  if (!original) return <>#{seq}</>
  return (
    <SwarmTextButton
      className="inline rounded-sm bg-primary/10 px-1 align-baseline font-mono text-[inherit] whitespace-nowrap"
      title={`跳转到 #${seq}（${swarmPostAuthorName(original, members)}）`}
      onClick={() => onOpenPost(seq)}
    >
      #{seq}
    </SwarmTextButton>
  )
}

function PostText({
  post,
  postBySeq,
  members,
  onOpenPost,
}: Pick<SwarmBoardPostProps, 'post' | 'postBySeq' | 'members' | 'onOpenPost'>) {
  const [expanded, setExpanded] = useState(false)
  const [clipped, setClipped] = useState(false)
  const content = useRef<HTMLParagraphElement>(null)
  const parts = useMemo(() => post.text.split(postTokens), [post.text])
  const collapsed = clipped && !expanded
  useLayoutEffect(() => {
    const text = content.current
    if (!text) return
    const measure = () => {
      if (text.clientWidth) {
        const lineHeight = Number.parseFloat(getComputedStyle(text).lineHeight)
        setClipped(text.scrollHeight > previewLines * lineHeight + 1)
      }
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(text)
    return () => observer.disconnect()
  }, [parts])

  return (
    <div className="min-w-0 text-[13px] leading-[1.6]">
      <div
        data-collapsed={collapsed || undefined}
        className={cn('swarm-post-preview', !expanded && 'overflow-clip')}
        style={expanded ? undefined : { maxBlockSize: `${previewLines}lh` }}
        onClick={(event) => {
          if (
            collapsed &&
            event.target instanceof Element &&
            !event.target.closest('button') &&
            window.getSelection()?.isCollapsed !== false
          ) {
            setExpanded(true)
          }
        }}
        onFocusCapture={(event) => {
          if (
            collapsed &&
            event.target.getBoundingClientRect().bottom > event.currentTarget.getBoundingClientRect().bottom
          ) {
            setExpanded(true)
          }
        }}
      >
        <p ref={content} className="whitespace-pre-wrap text-foreground/90 select-text [overflow-wrap:anywhere]">
          {parts.map((part, index) => {
            if (index % 2 === 0) return part
            if (part.startsWith('`')) {
              return (
                <code key={index} className="swarm-post-code">
                  {part.slice(1, -1)}
                </code>
              )
            }
            const seq = Number(part.slice(1))
            return post.references.includes(seq) ? (
              <PostReference key={index} seq={seq} postBySeq={postBySeq} members={members} onOpenPost={onOpenPost} />
            ) : (
              part
            )
          })}
        </p>
      </div>
      {clipped && (
        <SwarmTextButton
          className="mt-1 text-muted-foreground hover:text-foreground"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? '收起' : '展开更多'}
        </SwarmTextButton>
      )}
    </div>
  )
}

type SwarmBoardPostProps = {
  post: SwarmPost
  members: ReadonlyMap<string, SwarmMember>
  postBySeq: ReadonlyMap<number, SwarmPost>
  deliveries?: readonly SwarmDelivery[]
  thread?: string
  focused: boolean
  canQuote: boolean
  mentionName: (mention: SwarmMention) => string
  onOpenMember: (memberId: string) => void
  onOpenPost: (seq: number) => void
  onQuote: (post: SwarmPost) => void
}

export const SwarmBoardPost = memo(
  ({
    post,
    members,
    postBySeq,
    deliveries,
    thread,
    focused,
    canQuote,
    mentionName,
    onOpenMember,
    onOpenPost,
    onQuote,
  }: SwarmBoardPostProps) => {
    const member = post.author.kind === 'member' ? members.get(post.author.memberId) : undefined
    const name = swarmPostAuthorName(post, members)
    const sender = post.author.kind === 'member' ? `@${name}` : name
    const date = new Date(post.createdAt)
    const AuthorIcon = post.author.kind === 'user' ? UserRound : Bot
    const hasDetails = Boolean(thread || post.references.length || deliveries?.length || canQuote)

    return (
      <Collapsible asChild>
        <article
          aria-label={`帖子 #${post.seq}，${name}`}
          tabIndex={-1}
          data-post-seq={post.seq}
          className={cn(
            'swarm-board-post grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2.5 rounded-lg px-1.5 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
            focused ? 'bg-primary/10' : 'hover:bg-secondary/45',
          )}
        >
          {member ? (
            <AgentAvatar seed={member.memberId} name={name} avatar={member.avatar} className="swarm-avatar size-8" />
          ) : (
            <span aria-hidden="true" className="swarm-avatar grid size-8 place-items-center text-muted-foreground">
              <AuthorIcon className="size-4" />
            </span>
          )}
          <div className="min-w-0">
            <header className="mb-0.5 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
              {member ? (
                <SwarmTextButton
                  className="min-w-0 text-[13px] font-semibold text-foreground hover:text-primary"
                  onClick={() => onOpenMember(member.memberId)}
                >
                  <span className="truncate">{sender}</span>
                </SwarmTextButton>
              ) : (
                <span className="text-[13px] font-semibold [overflow-wrap:anywhere]">{sender}</span>
              )}
              {post.mentions.length > 0 && (
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-1 text-xs text-muted-foreground">
                  <ArrowRight aria-hidden="true" className="size-3 self-center" />
                  {post.mentions.map((mention) => {
                    const label = `@${mentionName(mention)}`
                    if (mention.kind === 'member' && members.has(mention.memberId)) {
                      return (
                        <SwarmTextButton
                          key={mention.memberId}
                          className="text-muted-foreground [overflow-wrap:anywhere] hover:text-primary"
                          onClick={() => onOpenMember(mention.memberId)}
                        >
                          {label}
                        </SwarmTextButton>
                      )
                    }
                    const key =
                      mention.kind === 'all' ? 'all' : mention.kind === 'group' ? mention.groupId : mention.memberId
                    return (
                      <span key={`${mention.kind}:${key}`} className="[overflow-wrap:anywhere]">
                        {label}
                      </span>
                    )
                  })}
                </span>
              )}
              <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-mono text-[11px] text-muted-foreground tabular-nums">
                <SwarmTextButton
                  className="font-mono text-[11px] text-muted-foreground hover:text-foreground"
                  onClick={() => onOpenPost(post.seq)}
                >
                  #{post.seq}
                </SwarmTextButton>
                <span aria-hidden="true">·</span>
                <time dateTime={post.createdAt} title={fullDateFormat.format(date)}>
                  {visiblePostTime(date)}
                </time>
                {hasDetails ? (
                  <CollapsibleTrigger asChild>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      className="swarm-post-details size-5 text-muted-foreground [&_svg]:size-3.5"
                      aria-label={`帖子 #${post.seq} 详情`}
                      title="帖子详情"
                    >
                      <Ellipsis aria-hidden="true" />
                    </Button>
                  </CollapsibleTrigger>
                ) : (
                  <span aria-hidden="true" className="size-5" />
                )}
              </span>
            </header>
            <PostText post={post} postBySeq={postBySeq} members={members} onOpenPost={onOpenPost} />
            {hasDetails && (
              <CollapsibleContent className="mt-2 space-y-1.5 border-t border-border/60 pt-2 text-xs text-muted-foreground">
                {thread && <p className="[overflow-wrap:anywhere]">任务主题 · {thread}</p>}
                {post.references.length > 0 && (
                  <div className="flex flex-wrap items-baseline gap-1.5">
                    <span>引用的帖子</span>
                    {post.references.map((seq) => (
                      <PostReference
                        key={seq}
                        seq={seq}
                        postBySeq={postBySeq}
                        members={members}
                        onOpenPost={onOpenPost}
                      />
                    ))}
                  </div>
                )}
                {deliveries && deliveries.length > 0 && (
                  <div className="space-y-1">
                    <p>
                      已送达 {deliveries.filter((delivery) => delivery.state === 'delivered').length}/
                      {deliveries.length}
                      {' · '}已读 {deliveries.filter((delivery) => delivery.readAt).length}
                    </p>
                    <ul className="space-y-0.5">
                      {deliveries.map((delivery) => (
                        <li key={delivery.deliveryId} className="[overflow-wrap:anywhere]">
                          {members.get(delivery.memberId)?.name ?? delivery.memberId} ·{' '}
                          {delivery.readAt ? '已读' : deliveryLabels[delivery.state]}
                          {delivery.error ? ` · ${delivery.error}` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {canQuote && (
                  <SwarmTextButton aria-label={`引用帖子 #${post.seq}`} onClick={() => onQuote(post)}>
                    <Quote aria-hidden="true" /> 引用
                  </SwarmTextButton>
                )}
              </CollapsibleContent>
            )}
          </div>
        </article>
      </Collapsible>
    )
  },
)
