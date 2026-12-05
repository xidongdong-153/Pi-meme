import { memo, useCallback, useDeferredValue, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, AtSign, Check, ListFilter, Quote, Send, X } from 'lucide-react'
import type { MutationOptions } from '@pi-meme/contracts/app-host'
import type { SwarmDelivery, SwarmPost, SwarmPostInput, SwarmSnapshot } from '@pi-meme/contracts/swarm'
import { AgentAvatar } from '@pi-meme/ui/components/agent-avatar'
import { ErrorLine } from '@pi-meme/ui/components/error-line'
import { Button } from '@pi-meme/ui/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pi-meme/ui/components/ui/dropdown-menu'
import { Switch } from '@pi-meme/ui/components/ui/switch'
import { Textarea } from '@pi-meme/ui/components/ui/textarea'
import { cn } from '@pi-meme/ui/lib/utils'
import { SwarmInlineDetails, SwarmSearch, SwarmSelect, SwarmTextButton } from './swarm-controls'
import { useSwarmMutation } from './swarm-data'
import { taskGraphStatus } from './swarm-graph-data'

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})
const postToken = /((?<![\w#])#\d+\b)/gu
const postSearch = /^#(\d+)$/
const deliveryLabels: Record<SwarmDelivery['state'], string> = {
  pending: '待投递',
  delivered: '已送达',
  history_only: '已留档',
  failed: '投递失败',
  blocked: '投递受阻',
}

const emptyFilters = { query: '', author: '', recipient: '' }

const PostText = memo(
  ({
    post,
    postSeqs,
    onOpenPost,
  }: {
    post: SwarmPost
    postSeqs: ReadonlySet<number>
    onOpenPost: (seq: number) => void
  }) => {
    const [expanded, setExpanded] = useState(false)
    const excerpt = post.text.slice(0, 420).split('\n', 6).join('\n')
    const preview = /^\d/.test(post.text.charAt(excerpt.length)) ? excerpt.replace(/#\d*$/, '') : excerpt
    const clipped = preview.length < post.text.length
    return (
      <div>
        <p className="whitespace-pre-wrap text-[13px] leading-relaxed select-text [overflow-wrap:anywhere]">
          {(expanded ? post.text : preview).split(postToken).map((chunk, index) => {
            const seq = Number(postSearch.exec(chunk)?.[1])
            return post.references.includes(seq) && postSeqs.has(seq) ? (
              <SwarmTextButton
                key={`${index}:${seq}`}
                className="inline align-baseline font-mono text-[13px]"
                onClick={() => onOpenPost(seq)}
              >
                {chunk}
              </SwarmTextButton>
            ) : (
              chunk
            )
          })}
          {clipped && !expanded && '…'}
        </p>
        {clipped && (
          <Button
            size="xs"
            variant="link"
            className="px-0"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? '收起正文' : '展开全文'}
          </Button>
        )}
      </div>
    )
  },
)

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
  const filterId = useId()
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [filters, setFilters] = useState({ ...emptyFilters, revision: postRequest?.revision })
  const [text, setText] = useState('')
  const [mentions, setMentions] = useState<string[]>([])
  const [threadId, setThreadId] = useState('')
  const [quotedPost, setQuotedPost] = useState<SwarmPost>()
  const [sentSeq, setSentSeq] = useState<number>()
  const scroll = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const [following, setFollowing] = useState(true)
  const resolvedJump = useRef<number>(undefined)
  const mutation = useSwarmMutation()
  const disabled = Boolean(disabledReason || mutation.busy)
  const activeFilters = filters.revision === postRequest?.revision ? filters : emptyFilters
  const { query: selectedQuery, author: authorFilter, recipient: recipientFilter } = activeFilters
  const filterCount = Number(Boolean(authorFilter)) + Number(Boolean(recipientFilter))
  const updateFilters = (changes: Partial<typeof emptyFilters>) =>
    setFilters({ ...activeFilters, ...changes, revision: postRequest?.revision })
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
  const threadOptions = useMemo(() => {
    const tasksByThread = new Map<string, typeof snapshot.tasks>()
    for (const task of snapshot.tasks) {
      const tasks = tasksByThread.get(task.threadId)
      if (tasks) tasks.push(task)
      else tasksByThread.set(task.threadId, [task])
    }
    return [
      { value: '', label: '团队消息' },
      ...snapshot.threads.map((thread) => {
        const tasks = tasksByThread.get(thread.threadId)
        const task = tasks?.length === 1 ? tasks[0] : undefined
        const owner = task?.memberId && memberById.get(task.memberId)
        const group = groupById.get(thread.groupId ?? '')
        return {
          value: thread.threadId,
          label: thread.title,
          detail: [
            group?.name,
            owner && `@${owner.name}`,
            task ? taskGraphStatus[task.status].label : tasks && `${tasks.length} 项任务`,
          ]
            .filter(Boolean)
            .join(' · '),
        }
      }),
    ]
  }, [snapshot.tasks, snapshot.threads, memberById, groupById])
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
  const authorFor = useCallback(
    (post: SwarmPost) => {
      if (post.author.kind === 'member') {
        const member = memberById.get(post.author.memberId)
        return { key: `member:${post.author.memberId}`, name: member?.name ?? post.author.memberId, member }
      }
      return { key: post.author.kind, name: post.author.kind === 'user' ? '用户' : '系统', member: undefined }
    },
    [memberById],
  )
  const authors = useMemo(
    () =>
      new Map(
        snapshot.posts.map((post) => {
          const author = authorFor(post)
          return [author.key, author.name] as const
        }),
      ),
    [snapshot.posts, authorFor],
  )
  const posts = useMemo(
    () =>
      snapshot.posts.filter((post) => {
        const author = authorFor(post)
        if (authorFilter && author.key !== authorFilter) {
          return false
        }
        if (recipientFilter && !post.recipientMemberIds.includes(recipientFilter)) {
          return false
        }
        if (sequenceQuery) {
          return post.seq === Number(sequenceQuery)
        }
        return !query || `${author.name}\n${post.text}`.toLocaleLowerCase().includes(query)
      }),
    [snapshot.posts, authorFor, authorFilter, recipientFilter, sequenceQuery, query],
  )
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
        setFollowing(false)
        node.focus({ preventScroll: true })
        list.scrollTop += node.getBoundingClientRect().top - list.getBoundingClientRect().top - 8
        return
      }
    }
    if (following) {
      list.scrollTop = list.scrollHeight
    }
  }, [visible, postRequest, targetVisible, lastSeq, following, query, authorFilter, recipientFilter])

  const mentionName = (target: string) =>
    target === 'all' ? 'all' : (memberById.get(target)?.name ?? groupById.get(target)?.name ?? target)
  const mentionItem = (target: string, name: string) => (
    <DropdownMenuItem
      key={target}
      disabled={disabled || mentions.includes(target)}
      onSelect={() => setMentions((current) => (current.includes(target) ? current : [...current, target]))}
    >
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{name}</span>
      {mentions.includes(target) && <Check aria-hidden="true" className="text-primary" />}
    </DropdownMenuItem>
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs">
      <form
        role="search"
        className="swarm-column flex shrink-0 flex-wrap items-center gap-2 py-3"
        onSubmit={(event) => {
          event.preventDefault()
          const seq = Number(postSearch.exec(selectedQuery.trim())?.[1])
          if (Number.isSafeInteger(seq) && seq > 0) {
            onOpenPost(seq)
          }
        }}
      >
        <SwarmSearch
          label="搜索帖子或跳转帖号"
          className="min-w-32 flex-1"
          value={selectedQuery}
          placeholder="搜索消息，或输入 #帖号回车"
          onChange={(query) => updateFilters({ query })}
        />
        <Button
          size="sm"
          variant={filtersOpen || filterCount ? 'secondary' : 'ghost'}
          aria-expanded={filtersOpen}
          aria-controls={filterId}
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          <ListFilter /> 筛选{filterCount > 0 && <span className="tabular-nums">{filterCount}</span>}
        </Button>
        <div
          id={filterId}
          hidden={!filtersOpen}
          className={filtersOpen ? 'flex w-full flex-wrap items-center gap-2' : 'hidden'}
        >
          <SwarmSelect
            compact
            className="w-auto min-w-24 flex-1"
            label="按发帖人筛选"
            value={authorFilter}
            options={[
              { value: '', label: '全部发帖人' },
              ...Array.from(authors, ([value, label]) => ({ value, label })),
            ]}
            onValueChange={(author) => updateFilters({ author })}
          />
          <SwarmSelect
            compact
            className="w-auto min-w-24 flex-1"
            label="按收件人筛选"
            value={recipientFilter}
            options={[
              { value: '', label: '全部收件人' },
              ...snapshot.members.map((member) => ({ value: member.memberId, label: member.name })),
            ]}
            onValueChange={(recipient) => updateFilters({ recipient })}
          />
          <label className="inline-flex min-h-8 cursor-pointer items-center gap-2 text-xs text-muted-foreground">
            跟随
            <Switch label="跟随最新消息" checked={following} onChange={setFollowing} />
          </label>
          {filterCount > 0 && (
            <Button size="xs" variant="ghost" onClick={() => updateFilters({ author: '', recipient: '' })}>
              清除筛选
            </Button>
          )}
        </div>
      </form>
      {postRequest && !canJump && (
        <p role="status" className="border-b border-border px-3 py-2 text-muted-foreground">
          找不到帖子 #{postRequest.seq}
        </p>
      )}
      <div
        ref={scroll}
        className="min-h-0 flex-1 overflow-auto overscroll-contain"
        onScroll={(event) => {
          const list = event.currentTarget
          if (visible && following && list.scrollHeight - list.scrollTop - list.clientHeight > 40) {
            setFollowing(false)
          }
        }}
      >
        {posted ? (
          <ol aria-label="Swarm 帖子" className="swarm-column divide-y divide-border/60">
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
                      'space-y-2 rounded-md px-2 py-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                      focused && 'bg-primary/8',
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      {author.member ? (
                        <SwarmTextButton
                          className="min-w-0 gap-1.5 text-foreground hover:text-primary"
                          onClick={() => onOpenMember(author.member!.memberId)}
                        >
                          <AgentAvatar
                            seed={author.member.memberId}
                            name={author.name}
                            avatar={author.member.avatar}
                            className="size-4 shrink-0"
                          />
                          <span className="truncate">@{author.name}</span>
                        </SwarmTextButton>
                      ) : (
                        <span className="font-medium">{author.name}</span>
                      )}
                      {post.mentions.length > 0 && (
                        <>
                          <ArrowRight aria-hidden="true" className="size-3 shrink-0 text-muted-foreground" />
                          <div className="contents text-xs text-primary">
                            {post.mentions.map((mention) => {
                              if (mention.kind === 'member') {
                                return (
                                  <SwarmTextButton
                                    key={`member:${mention.memberId}`}
                                    className="[overflow-wrap:anywhere]"
                                    onClick={() => onOpenMember(mention.memberId)}
                                  >
                                    @{mentionName(mention.memberId)}
                                  </SwarmTextButton>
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
                        </>
                      )}
                      <div className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                        <SwarmTextButton
                          className="shrink-0 font-mono text-[11px] text-muted-foreground hover:text-foreground"
                          onClick={() => onOpenPost(post.seq)}
                        >
                          #{post.seq}
                        </SwarmTextButton>
                        <span aria-hidden="true">·</span>
                        <time dateTime={post.createdAt}>{dateFormat.format(new Date(post.createdAt))}</time>
                      </div>
                    </div>
                    {thread && (
                      <div className="truncate text-[11px] text-muted-foreground" title={thread.title}>
                        {thread.title}
                      </div>
                    )}
                    <PostText post={post} postSeqs={postSeqs} onOpenPost={onOpenPost} />
                    {post.references.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                        <span>引用</span>
                        {post.references.map((seq) => (
                          <SwarmTextButton key={seq} className="font-mono" onClick={() => onOpenPost(seq)}>
                            #{seq}
                          </SwarmTextButton>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap items-start gap-x-3 gap-y-1 text-muted-foreground">
                      {deliveries.length > 0 && (
                        <SwarmInlineDetails
                          title={`已送达 ${deliveredCount}/${deliveries.length}${readCount ? ` · 已读 ${readCount}` : ''}`}
                        >
                          <ul className="space-y-1">
                            {deliveries.map((delivery) => (
                              <li key={delivery.deliveryId} className="[overflow-wrap:anywhere]">
                                {memberById.get(delivery.memberId)?.name ?? delivery.memberId} ·{' '}
                                {delivery.readAt ? '已读' : deliveryLabels[delivery.state]}
                                {delivery.error ? ` · ${delivery.error}` : ''}
                              </li>
                            ))}
                          </ul>
                        </SwarmInlineDetails>
                      )}
                      {!disabledReason && (
                        <Button
                          variant="ghost"
                          size="xs"
                          disabled={mutation.busy}
                          aria-label={`引用帖子 #${post.seq}`}
                          className="ml-auto h-6 gap-1 px-1.5 text-muted-foreground [&_svg]:size-3"
                          onClick={() => {
                            setQuotedPost(post)
                            setThreadId(post.threadId ?? '')
                            composer.current?.focus()
                          }}
                        >
                          <Quote aria-hidden="true" className="size-3" /> 引用
                        </Button>
                      )}
                    </div>
                  </article>
                </li>
              )
            })}
          </ol>
        ) : (
          <p role="status" className="swarm-column py-5 text-muted-foreground">
            {query || authorFilter || recipientFilter ? '没有匹配的帖子。' : '还没有帖子。'}
          </p>
        )}
      </div>
      <form
        aria-label="发布 Swarm 消息"
        aria-busy={mutation.busy}
        className="swarm-column shrink-0 py-2.5"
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
        <div className="swarm-card space-y-1.5 p-2 focus-within:border-ring/50">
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
            className="min-h-12 resize-none border-0 bg-transparent px-1.5 py-1 text-[13px] leading-relaxed shadow-none focus-visible:ring-0"
            placeholder="写一条团队消息…"
            disabled={disabled}
            onChange={(event) => setText(event.target.value)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost" aria-label="点名成员或工作组" disabled={disabled}>
                  <AtSign /> 点名
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="top"
                align="start"
                sideOffset={6}
                collisionPadding={8}
                className="max-w-[min(20rem,calc(100vw-1rem))]"
              >
                {mentionItem('all', '全体成员')}
                {snapshot.members
                  .filter((member) => member.status !== 'removed')
                  .map((member) => mentionItem(member.memberId, member.name))}
                {snapshot.groups.length > 0 && (
                  <>
                    <DropdownMenuSeparator />
                    <div role="group" aria-label="工作组">
                      <p aria-hidden="true" className="px-2.5 py-1.5 text-xs font-medium text-muted-foreground">
                        工作组
                      </p>
                      {snapshot.groups.map((group) => mentionItem(group.groupId, group.name))}
                    </div>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            {snapshot.threads.length > 0 && (
              <SwarmSelect
                compact
                label="关联任务主题"
                disabled={disabled}
                className="w-auto max-w-36"
                value={threadId}
                options={threadOptions}
                onValueChange={setThreadId}
              />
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
        </div>
      </form>
    </div>
  )
}
