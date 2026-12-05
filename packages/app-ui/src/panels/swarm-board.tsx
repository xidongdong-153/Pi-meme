import { useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AtSign, Quote, Search, Send, X } from 'lucide-react'
import type { MutationOptions } from '@pi-meme/contracts/app-host'
import type { SwarmDelivery, SwarmPost, SwarmPostInput, SwarmSnapshot } from '@pi-meme/contracts/swarm'
import { AgentAvatar } from '@pi-meme/ui/components/agent-avatar'
import { ErrorLine } from '@pi-meme/ui/components/error-line'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Input } from '@pi-meme/ui/components/ui/input'
import { Textarea } from '@pi-meme/ui/components/ui/textarea'
import { cn } from '@pi-meme/ui/lib/utils'
import { useSwarmMutation } from './swarm-data'

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})
const postToken = /((?<![\w#])#\d+\b)/gu
const postSearch = /^#(\d+)$/
const selectClass =
  'h-8 min-w-0 rounded-md border border-border bg-background px-2 text-xs focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'
const deliveryLabels: Record<SwarmDelivery['state'], string> = {
  pending: '待投递',
  delivered: '已送达',
  history_only: '已留档',
  failed: '投递失败',
  blocked: '投递受阻',
}

export type SwarmPostRequest = { seq: number; revision: number }

type SwarmBoardProps = {
  snapshot: SwarmSnapshot
  visible: boolean
  postRequest?: SwarmPostRequest
  disabledReason?: string
  onOpenPost: (seq: number) => void
  onOpenMember: (memberId: string) => void
  onPost: (input: SwarmPostInput, options: MutationOptions) => Promise<SwarmPost>
}

export function SwarmBoard({
  snapshot,
  visible,
  postRequest,
  disabledReason,
  onOpenPost,
  onOpenMember,
  onPost,
}: SwarmBoardProps) {
  const [filters, setFilters] = useState({ query: '', author: '', revision: postRequest?.revision })
  const [text, setText] = useState('')
  const [mentions, setMentions] = useState<string[]>([])
  const [threadId, setThreadId] = useState('')
  const [quotedPost, setQuotedPost] = useState<SwarmPost>()
  const [sentSeq, setSentSeq] = useState<number>()
  const scroll = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const following = useRef(true)
  const resolvedJump = useRef<number>(undefined)
  const mutation = useSwarmMutation()
  const disabled = Boolean(disabledReason || mutation.busy)
  const selectedQuery = filters.revision === postRequest?.revision ? filters.query : ''
  const authorFilter = filters.revision === postRequest?.revision ? filters.author : ''
  const deferredQuery = useDeferredValue(selectedQuery)
  const query = deferredQuery.trim().toLocaleLowerCase()
  const sequenceQuery = postSearch.exec(query)?.[1]
  const memberById = useMemo(
    () => new Map(snapshot.members.map((member) => [member.memberId, member])),
    [snapshot.members],
  )
  const groupById = useMemo(() => new Map(snapshot.groups.map((group) => [group.groupId, group])), [snapshot.groups])
  const threadById = useMemo(
    () => new Map(snapshot.threads.map((thread) => [thread.threadId, thread])),
    [snapshot.threads],
  )
  const deliveriesByPost = useMemo(() => {
    const byPost = new Map<string, SwarmDelivery[]>()
    for (const entry of snapshot.deliveries) {
      const existing = byPost.get(entry.postId)
      if (existing) {
        existing.push(entry)
      } else {
        byPost.set(entry.postId, [entry])
      }
    }
    return byPost
  }, [snapshot.deliveries])
  const postSeqs = useMemo(() => new Set(snapshot.posts.map((post) => post.seq)), [snapshot.posts])
  const authorFor = (post: SwarmPost) => {
    if (post.author.kind === 'member') {
      const member = memberById.get(post.author.memberId)
      return { key: `member:${post.author.memberId}`, name: member?.name ?? post.author.memberId, member }
    }
    return { key: post.author.kind, name: post.author.kind === 'user' ? '用户' : '系统', member: undefined }
  }
  const authors = new Map(
    snapshot.posts.map((post) => {
      const author = authorFor(post)
      return [author.key, author.name] as const
    }),
  )
  const posts = snapshot.posts.filter((post) => {
    const author = authorFor(post)
    if (authorFilter && author.key !== authorFilter) {
      return false
    }
    if (sequenceQuery) {
      return post.seq === Number(sequenceQuery)
    }
    return !query || `${author.name}\n${post.text}`.toLocaleLowerCase().includes(query)
  })
  const posted = posts.length > 0
  const lastSeq = posts.at(-1)?.seq
  const canJump = postRequest ? postSeqs.has(postRequest.seq) : false
  const targetVisible = postRequest ? posts.some((post) => post.seq === postRequest.seq) : false

  useLayoutEffect(() => {
    const list = scroll.current
    if (!visible || !list) {
      return
    }
    if (postRequest && targetVisible && resolvedJump.current !== postRequest.revision) {
      const node = list.querySelector<HTMLElement>(`[data-post-seq="${postRequest.seq}"]`)
      if (node) {
        resolvedJump.current = postRequest.revision
        following.current = false
        node.focus({ preventScroll: true })
        list.scrollTop += node.getBoundingClientRect().top - list.getBoundingClientRect().top - 8
        return
      }
    }
    if (following.current && !query && !authorFilter) {
      list.scrollTop = list.scrollHeight
    }
  }, [visible, postRequest, targetVisible, lastSeq, query, authorFilter])

  const mentionName = (target: string) =>
    target === 'all' ? 'all' : (memberById.get(target)?.name ?? groupById.get(target)?.name ?? target)
  const allMembers = snapshot.members.filter((member) => member.status !== 'removed')

  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs">
      <form
        role="search"
        className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2"
        onSubmit={(event) => {
          event.preventDefault()
          const seq = Number(postSearch.exec(selectedQuery.trim())?.[1])
          if (Number.isSafeInteger(seq) && seq > 0) {
            onOpenPost(seq)
          }
        }}
      >
        <div className="relative min-w-32 flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label="搜索帖子或跳转帖号"
            className="h-8 pl-7 text-xs"
            type="search"
            value={selectedQuery}
            placeholder="搜索消息，或输入 #帖号回车"
            onChange={(event) =>
              setFilters({ query: event.target.value, author: authorFilter, revision: postRequest?.revision })
            }
          />
        </div>
        <select
          className={cn(selectClass, 'max-w-36')}
          aria-label="按发帖人筛选"
          value={authorFilter}
          onChange={(event) =>
            setFilters({ query: selectedQuery, author: event.target.value, revision: postRequest?.revision })
          }
        >
          <option value="">全部发帖人</option>
          {[...authors].map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </form>
      {postRequest && !canJump && (
        <p role="status" className="border-b border-border px-3 py-2 text-muted-foreground">
          找不到帖子 #{postRequest.seq}
        </p>
      )}
      <div
        ref={scroll}
        className="min-h-0 flex-1 overflow-auto overscroll-contain px-3"
        onScroll={(event) => {
          const list = event.currentTarget
          following.current = list.scrollHeight - list.scrollTop - list.clientHeight < 40
        }}
      >
        {posted ? (
          <ol aria-label="Swarm 帖子" className="divide-y divide-border">
            {posts.map((post) => {
              const author = authorFor(post)
              const deliveries = deliveriesByPost.get(post.postId) ?? []
              const thread = post.threadId ? threadById.get(post.threadId) : undefined
              const focused = post.seq === postRequest?.seq
              const readCount = deliveries.filter((delivery) => delivery.readAt).length
              const deliveredCount = deliveries.filter((delivery) => delivery.state === 'delivered').length
              return (
                <li key={post.postId}>
                  <article
                    aria-label={`帖子 #${post.seq}，${author.name}`}
                    tabIndex={-1}
                    data-post-seq={post.seq}
                    className={cn(
                      'space-y-1.5 rounded-md px-2 py-3 focus-visible:outline-2 focus-visible:outline-ring',
                      focused && 'bg-primary/8',
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <button
                        type="button"
                        className="rounded-sm font-mono text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => onOpenPost(post.seq)}
                      >
                        #{post.seq}
                      </button>
                      {author.member ? (
                        <button
                          type="button"
                          className="inline-flex min-w-0 items-center gap-1.5 rounded-sm font-medium hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={() => onOpenMember(author.member!.memberId)}
                        >
                          <AgentAvatar
                            seed={author.member.memberId}
                            name={author.name}
                            avatar={author.member.avatar}
                            className="size-4 shrink-0"
                          />
                          <span className="truncate">{author.name}</span>
                        </button>
                      ) : (
                        <span className="font-medium">{author.name}</span>
                      )}
                      <time dateTime={post.createdAt} className="ml-auto shrink-0 text-muted-foreground">
                        {dateFormat.format(new Date(post.createdAt))}
                      </time>
                    </div>
                    {thread && <div className="text-muted-foreground [overflow-wrap:anywhere]">{thread.title}</div>}
                    {post.mentions.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 text-primary">
                        {post.mentions.map((mention) => {
                          if (mention.kind === 'member') {
                            return (
                              <button
                                type="button"
                                key={`member:${mention.memberId}`}
                                className="rounded-sm hover:underline focus-visible:ring-2 focus-visible:ring-ring [overflow-wrap:anywhere]"
                                onClick={() => onOpenMember(mention.memberId)}
                              >
                                @{mentionName(mention.memberId)}
                              </button>
                            )
                          }
                          const name = mention.kind === 'all' ? 'all' : mentionName(mention.groupId)
                          return (
                            <span
                              key={mention.kind === 'all' ? 'all' : `group:${mention.groupId}`}
                              className="[overflow-wrap:anywhere]"
                            >
                              @{name}
                            </span>
                          )
                        })}
                      </div>
                    )}
                    <p className="whitespace-pre-wrap leading-relaxed break-words [overflow-wrap:anywhere]">
                      {post.text.split(postToken).map((chunk, index) => {
                        const seq = Number(postSearch.exec(chunk)?.[1])
                        return post.references.includes(seq) && postSeqs.has(seq) ? (
                          <button
                            key={`${index}:${seq}`}
                            type="button"
                            className="rounded-sm font-mono text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => onOpenPost(seq)}
                          >
                            {chunk}
                          </button>
                        ) : (
                          chunk
                        )
                      })}
                    </p>
                    {post.references.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                        <span>引用</span>
                        {post.references.map((seq) => (
                          <button
                            type="button"
                            key={seq}
                            className="rounded-sm font-mono hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => onOpenPost(seq)}
                          >
                            #{seq}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap items-start gap-x-3 gap-y-1 text-muted-foreground">
                      {deliveries.length > 0 && (
                        <details className="min-w-0">
                          <summary className="cursor-pointer rounded-sm [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-ring">
                            已送达 {deliveredCount}/{deliveries.length}
                            {readCount ? ` · 已读 ${readCount}` : ''}
                          </summary>
                          <ul className="mt-1.5 space-y-1">
                            {deliveries.map((delivery) => (
                              <li key={delivery.deliveryId} className="[overflow-wrap:anywhere]">
                                {memberById.get(delivery.memberId)?.name ?? delivery.memberId} ·{' '}
                                {delivery.readAt ? '已读' : deliveryLabels[delivery.state]}
                                {delivery.error ? ` · ${delivery.error}` : ''}
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                      {!disabledReason && (
                        <button
                          type="button"
                          disabled={mutation.busy}
                          aria-label={`引用帖子 #${post.seq}`}
                          className="ml-auto inline-flex items-center gap-1 rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                          onClick={() => {
                            setQuotedPost(post)
                            setThreadId(post.threadId ?? '')
                            composer.current?.focus()
                          }}
                        >
                          <Quote aria-hidden="true" className="size-3" /> 引用
                        </button>
                      )}
                    </div>
                  </article>
                </li>
              )
            })}
          </ol>
        ) : (
          <p className="px-2 py-5 text-muted-foreground">
            {query || authorFilter ? '没有匹配的帖子。' : '还没有帖子。'}
          </p>
        )}
      </div>
      <form
        aria-label="发布 Swarm 消息"
        aria-busy={mutation.busy}
        className="shrink-0 space-y-2 border-t border-border p-3"
        onSubmit={async (event) => {
          event.preventDefault()
          const body = text.trim()
          if (disabled || !body) {
            return
          }
          const input: SwarmPostInput = {
            text: body,
            mentions,
            references: quotedPost ? [quotedPost.seq] : undefined,
            threadId: threadId || undefined,
          }
          const post = await mutation.run(input, (options) => onPost(input, options))
          if (post) {
            setText('')
            setMentions([])
            setQuotedPost(undefined)
            setSentSeq(post.seq)
            onOpenPost(post.seq)
          }
        }}
      >
        {(quotedPost || mentions.length > 0) && (
          <div className="flex flex-wrap gap-1">
            {quotedPost && (
              <Button
                size="xs"
                variant="secondary"
                disabled={disabled}
                type="button"
                onClick={() => setQuotedPost(undefined)}
                aria-label={`取消引用 #${quotedPost.seq}`}
              >
                <Quote /> #{quotedPost.seq} <X />
              </Button>
            )}
            {mentions.map((target) => (
              <Button
                key={target}
                size="xs"
                variant="secondary"
                disabled={disabled}
                type="button"
                onClick={() => setMentions((current) => current.filter((item) => item !== target))}
                aria-label={`取消点名 ${mentionName(target)}`}
              >
                @{mentionName(target)} <X />
              </Button>
            ))}
          </div>
        )}
        <Textarea
          ref={composer}
          value={text}
          rows={2}
          maxLength={32000}
          aria-label="消息正文"
          className="min-h-16 text-xs leading-relaxed"
          placeholder="写一条团队消息…"
          disabled={disabled}
          onChange={(event) => setText(event.target.value)}
        />
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative max-w-full min-w-0">
            <AtSign
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <select
              aria-label="点名成员或工作组"
              value=""
              disabled={disabled}
              className={cn(selectClass, 'max-w-full pl-7')}
              onChange={(event) => {
                const value = event.target.value
                if (value) {
                  setMentions((current) => (current.includes(value) ? current : [...current, value]))
                }
              }}
            >
              <option value="" disabled>
                点名
              </option>
              <option value="all" disabled={mentions.includes('all')}>
                全体成员
              </option>
              {allMembers.map((member) => (
                <option key={member.memberId} value={member.memberId} disabled={mentions.includes(member.memberId)}>
                  {member.name}
                </option>
              ))}
              {snapshot.groups.length > 0 && (
                <optgroup label="工作组">
                  {snapshot.groups.map((group) => (
                    <option key={group.groupId} value={group.groupId} disabled={mentions.includes(group.groupId)}>
                      {group.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
          {snapshot.threads.length > 0 && (
            <select
              aria-label="关联任务主题"
              disabled={disabled}
              className={cn(selectClass, 'max-w-32')}
              value={threadId}
              onChange={(event) => setThreadId(event.target.value)}
            >
              <option value="">团队消息</option>
              {snapshot.threads.map((thread) => (
                <option key={thread.threadId} value={thread.threadId}>
                  {thread.title}
                </option>
              ))}
            </select>
          )}
          <Button type="submit" className="ml-auto" size="sm" disabled={disabled || !text.trim()}>
            <Send /> {mutation.busy ? '发布中…' : '发布'}
          </Button>
        </div>
        {disabledReason && <p className="text-muted-foreground">{disabledReason}</p>}
        {sentSeq && (
          <p role="status" className="sr-only">
            已发布帖子 #{sentSeq}
          </p>
        )}
        {mutation.error && <ErrorLine message={mutation.error} />}
      </form>
    </div>
  )
}
