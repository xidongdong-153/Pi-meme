import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Bot, Check, Copy, Ellipsis, Quote, UserRound } from 'lucide-react'
import type { SwarmDelivery, SwarmGroup, SwarmMember, SwarmMention, SwarmPost } from '@pi-meme/contracts/swarm'
import { MarkdownContent } from '@pi-meme/conversation/ui/chat/content/markdown-content'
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
const inlineSwarmTokens = /(?<![\w#])#(\d+)\b|(?<![\w.%+@-])@(?:\{([^{}\r\n]+)\}|([\p{L}\p{N}_-]+))/gu
const previewLines = 6
const fallbackLineHeight = 20.8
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
      className="swarm-post-ref inline rounded-sm bg-primary/10 px-1 align-baseline font-mono text-[length:inherit] leading-[inherit] whitespace-nowrap"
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
  groups,
  onOpenMember,
  onOpenPost,
}: Pick<SwarmBoardPostProps, 'post' | 'postBySeq' | 'members' | 'groups' | 'onOpenMember' | 'onOpenPost'>) {
  const [expanded, setExpanded] = useState(false)
  const [clipped, setClipped] = useState(false)
  const content = useRef<HTMLDivElement>(null)
  const collapsed = clipped && !expanded

  const referenceSet = useMemo(() => new Set(post.references), [post.references])
  const memberByName = useMemo(() => {
    const map = new Map<string, SwarmMember>()
    for (const member of members.values()) {
      map.set(member.memberId.toLocaleLowerCase(), member)
      map.set(member.name.toLocaleLowerCase(), member)
    }
    return map
  }, [members])
  const groupNames = useMemo(() => {
    const names = new Set<string>()
    if (!groups) return names
    for (const group of groups.values()) {
      names.add(group.groupId.toLocaleLowerCase())
      names.add(group.name.toLocaleLowerCase())
    }
    return names
  }, [groups])

  const renderText = useCallback(
    (text: string): ReactNode => {
      if (!text.includes('#') && !text.includes('@')) return text
      const nodes: ReactNode[] = []
      let lastIndex = 0
      let matched = false

      for (const match of text.matchAll(inlineSwarmTokens)) {
        const index = match.index ?? 0
        const raw = match[0]
        let replacement: ReactNode | undefined

        if (match[1] !== undefined) {
          const seq = Number(match[1])
          if (referenceSet.has(seq)) {
            replacement = (
              <PostReference
                key={`ref-${index}`}
                seq={seq}
                postBySeq={postBySeq}
                members={members}
                onOpenPost={onOpenPost}
              />
            )
          }
        } else {
          const target = (match[2] ?? match[3] ?? '').trim().toLocaleLowerCase()
          if (target === 'all' || groupNames.has(target)) {
            replacement = (
              <span key={`mention-${index}`} className="swarm-post-mention">
                {raw}
              </span>
            )
          } else {
            const targetMember = memberByName.get(target)
            if (targetMember) {
              replacement = (
                <SwarmTextButton
                  key={`mention-${index}`}
                  className="swarm-post-mention inline align-baseline text-[length:inherit] leading-[inherit]"
                  title={`查看成员 ${targetMember.name}`}
                  onClick={() => onOpenMember(targetMember.memberId)}
                >
                  {raw}
                </SwarmTextButton>
              )
            }
          }
        }

        if (replacement !== undefined) {
          matched = true
          if (index > lastIndex) {
            nodes.push(text.slice(lastIndex, index))
          }
          nodes.push(replacement)
          lastIndex = index + raw.length
        }
      }

      if (!matched) return text
      if (lastIndex < text.length) {
        nodes.push(text.slice(lastIndex))
      }
      return nodes
    },
    [referenceSet, postBySeq, members, onOpenPost, groupNames, memberByName, onOpenMember],
  )

  useLayoutEffect(() => {
    const body = content.current
    if (!body) return
    const measure = () => {
      if (body.clientWidth) {
        const computed = Number.parseFloat(getComputedStyle(body).lineHeight)
        const lineHeight = Number.isFinite(computed) && computed > 0 ? computed : fallbackLineHeight
        setClipped(body.scrollHeight > previewLines * lineHeight + 2)
      }
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(body)
    return () => observer.disconnect()
  }, [post.text])

  return (
    <div className="min-w-0 text-chrome-base leading-[1.6]">
      <div
        data-collapsed={collapsed || undefined}
        className={cn('swarm-post-preview', !expanded && 'overflow-clip')}
        style={expanded ? undefined : { maxBlockSize: `${previewLines}lh` }}
        onClick={(event) => {
          if (
            collapsed &&
            event.target instanceof Element &&
            !event.target.closest('button, a, summary, input') &&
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
        <div ref={content} className="min-w-0 select-text">
          <MarkdownContent className="swarm-post-markdown" singleLineBreaks renderText={renderText}>
            {post.text}
          </MarkdownContent>
        </div>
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
  groups?: ReadonlyMap<string, SwarmGroup>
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
    groups,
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
    const [copied, setCopied] = useState(false)
    const copyTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

    useEffect(() => () => clearTimeout(copyTimer.current), [])

    const copyPost = useCallback(async () => {
      try {
        await navigator.clipboard.writeText(post.text)
        setCopied(true)
        clearTimeout(copyTimer.current)
        copyTimer.current = setTimeout(setCopied, 1800, false)
      } catch {
        setCopied(false)
      }
    }, [post.text])

    return (
      <Collapsible asChild>
        <article
          aria-label={`帖子 #${post.seq}，${name}`}
          tabIndex={-1}
          data-post-seq={post.seq}
          className={cn(
            'swarm-board-post grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 rounded-lg px-2 py-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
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
            <header className="mb-1 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
              {member ? (
                <SwarmTextButton
                  className="min-w-0 text-chrome-base font-semibold text-foreground hover:text-primary"
                  onClick={() => onOpenMember(member.memberId)}
                >
                  <span className="truncate">{sender}</span>
                </SwarmTextButton>
              ) : (
                <span className="text-chrome-base font-semibold [overflow-wrap:anywhere]">{sender}</span>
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
              <span className="ml-auto inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-mono text-chrome-xs text-muted-foreground tabular-nums">
                <SwarmTextButton
                  className="font-mono text-chrome-xs text-muted-foreground hover:text-foreground"
                  onClick={() => onOpenPost(post.seq)}
                >
                  #{post.seq}
                </SwarmTextButton>
                <span aria-hidden="true">·</span>
                <time dateTime={post.createdAt} title={fullDateFormat.format(date)}>
                  {visiblePostTime(date)}
                </time>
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
              </span>
            </header>
            <PostText
              post={post}
              postBySeq={postBySeq}
              members={members}
              groups={groups}
              onOpenMember={onOpenMember}
              onOpenPost={onOpenPost}
            />
            <CollapsibleContent className="mt-2 flex flex-col gap-1 border-t border-border/60 pt-2 text-xs text-muted-foreground">
              {thread && <p className="[overflow-wrap:anywhere]">任务主题 · {thread}</p>}
              {post.references.length > 0 && (
                <div className="flex flex-wrap items-baseline gap-1">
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
                <div className="flex flex-col gap-1">
                  <p>
                    已送达 {deliveries.filter((delivery) => delivery.state === 'delivered').length}/{deliveries.length}
                    {' · '}已读 {deliveries.filter((delivery) => delivery.readAt).length}
                  </p>
                  <ul className="flex flex-col gap-1">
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
              <div className="flex flex-wrap items-center gap-3">
                <SwarmTextButton aria-label={`复制帖子 #${post.seq}`} onClick={() => void copyPost()}>
                  {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {copied ? '已复制' : '复制'}
                </SwarmTextButton>
                {canQuote && (
                  <SwarmTextButton aria-label={`引用帖子 #${post.seq}`} onClick={() => onQuote(post)}>
                    <Quote aria-hidden="true" /> 引用
                  </SwarmTextButton>
                )}
              </div>
            </CollapsibleContent>
          </div>
        </article>
      </Collapsible>
    )
  },
)
