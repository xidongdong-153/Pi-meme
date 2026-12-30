import { useCallback, useDeferredValue, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, AtSign, Check, ListFilter, Quote, Send, SquarePen, X } from 'lucide-react'
import type { MutationOptions } from '@pi-meme/contracts/app-host'
import type {
  SwarmActor,
  SwarmDelivery,
  SwarmMember,
  SwarmMention,
  SwarmPost,
  SwarmPostInput,
  SwarmSnapshot,
} from '@pi-meme/contracts/swarm'
import { THINKING_LEVEL_LABELS } from '@pi-meme/config/ui/models/thinking-config'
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
import { SwarmBoardPost, swarmPostAuthorName } from './swarm-board-post'
import { SwarmSearch, SwarmSelect } from './swarm-controls'
import { useSwarmMutation } from './swarm-data'
import { memberGraphStatus, taskGraphStatus } from './swarm-graph-data'

const postSearch = /^#(\d+)$/
const postPageSize = 200
type BoardFilters = { query: string; author: string; recipient: string; hiddenAuthors: ReadonlySet<string> }
type BoardWindow = { seq: number; revision?: number; filters: BoardFilters; query: string }
type BoardAuthor = { key: string; name: string; count: number; member?: SwarmMember }
const emptyFilters: BoardFilters = { query: '', author: '', recipient: '', hiddenAuthors: new Set() }

function authorKey(actor: SwarmActor) {
  return actor.kind === 'member' ? `member:${actor.memberId}` : actor.kind
}

function matchesRecipient(post: SwarmPost, recipient: string) {
  switch (recipient) {
    case '':
      return true
    case 'none':
      return post.mentions.length === 0
    case 'all':
      return post.mentions.some((mention) => mention.kind === 'all')
    default:
      return post.recipientMemberIds.includes(recipient.slice('member:'.length))
  }
}

function activityLabel(author: BoardAuthor) {
  const { name, count, member } = author
  const model = member?.model
  return [
    name,
    member && (member.role === 'coordinator' ? '协调者' : '成员'),
    model && `${model.provider}/${model.name || model.id}`,
    member?.thinkingLevel && THINKING_LEVEL_LABELS[member.thinkingLevel],
    member && memberGraphStatus[member.status].label,
    `${count} 条消息`,
  ]
    .filter(Boolean)
    .join(' · ')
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
  const filterId = useId()
  const composerId = useId()
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [filters, setFilters] = useState({ ...emptyFilters, revision: postRequest?.revision })
  const [isComposerOpen, setComposerOpen] = useState(false)
  const [text, setText] = useState('')
  const [mentions, setMentions] = useState<string[]>([])
  const [threadId, setThreadId] = useState('')
  const [quotedPost, setQuotedPost] = useState<SwarmPost>()
  const [sentSeq, setSentSeq] = useState<number>()
  const scroll = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const composerTrigger = useRef<HTMLButtonElement>(null)
  const [following, setFollowing] = useState(true)
  const [atLatest, setAtLatest] = useState(true)
  const atLatestRef = useRef(true)
  const [resolvedJump, setResolvedJump] = useState<number>()
  const [boardWindow, setBoardWindow] = useState<BoardWindow>()
  const prependAnchor = useRef<{ seq: number; top: number }>(undefined)
  const mutation = useSwarmMutation()
  const disabled = Boolean(disabledReason || mutation.busy)
  const hasDraft = Boolean(text || mentions.length || quotedPost || threadId)
  const canOpenComposer = !disabledReason || hasDraft
  const composerVisible = isComposerOpen && canOpenComposer
  const activeFilters = filters.revision === postRequest?.revision ? filters : emptyFilters
  const { query: selectedQuery, author: authorFilter, recipient: recipientFilter, hiddenAuthors } = activeFilters
  const filterCount = Number(Boolean(authorFilter)) + Number(Boolean(recipientFilter)) + hiddenAuthors.size
  const updateFilters = (changes: Partial<BoardFilters>) =>
    setFilters({ ...activeFilters, ...changes, revision: postRequest?.revision })
  const deferredQuery = useDeferredValue(selectedQuery)
  const query = activeFilters === emptyFilters ? '' : deferredQuery.trim().toLocaleLowerCase()
  const sequenceQuery = Number(postSearch.exec(query)?.[1])
  const memberById = useMemo(
    () => new Map(snapshot.members.map((member) => [member.memberId, member])),
    [snapshot.members],
  )
  const groupById = useMemo(() => new Map(snapshot.groups.map((group) => [group.groupId, group])), [snapshot.groups])
  const mentionName = useCallback(
    (target: string) =>
      target === 'all' ? 'all' : (memberById.get(target)?.name ?? groupById.get(target)?.name ?? target),
    [memberById, groupById],
  )
  const postMentionName = useCallback(
    (mention: SwarmMention) =>
      mentionName(mention.kind === 'all' ? 'all' : mention.kind === 'member' ? mention.memberId : mention.groupId),
    [mentionName],
  )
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
  const members = useMemo(
    () => snapshot.members.toSorted((a, b) => a.role.localeCompare(b.role) || a.name.localeCompare(b.name)),
    [snapshot.members],
  )
  const postBySeq = useMemo(() => new Map(snapshot.posts.map((post) => [post.seq, post])), [snapshot.posts])
  const authors = useMemo(() => {
    const byKey = new Map<string, BoardAuthor>()
    for (const member of members) {
      const key = `member:${member.memberId}`
      byKey.set(key, { key, name: member.name, count: 0, member })
    }
    for (const post of snapshot.posts) {
      const key = authorKey(post.author)
      const author = byKey.get(key)
      if (author) {
        author.count += 1
      } else {
        byKey.set(key, { key, name: swarmPostAuthorName(post, memberById), count: 1 })
      }
    }
    return [...byKey.values()]
  }, [members, memberById, snapshot.posts])
  const posts = useMemo(
    () =>
      snapshot.posts.filter((post) => {
        const key = authorKey(post.author)
        if (
          hiddenAuthors.has(key) ||
          (authorFilter && key !== authorFilter) ||
          !matchesRecipient(post, recipientFilter)
        )
          return false
        if (!query || sequenceQuery === post.seq) return true
        const name = swarmPostAuthorName(post, memberById)
        const author = post.author.kind === 'member' ? `@${name}` : name
        return (
          author.toLocaleLowerCase().includes(query) ||
          post.text.toLocaleLowerCase().includes(query) ||
          post.mentions.some((mention) => `@${postMentionName(mention)}`.toLocaleLowerCase().includes(query))
        )
      }),
    [snapshot.posts, memberById, postMentionName, authorFilter, recipientFilter, hiddenAuthors, sequenceQuery, query],
  )
  const revision = postRequest?.revision
  const pendingJump = postRequest && resolvedJump !== revision ? postRequest : undefined
  const targetIndex = pendingJump ? posts.findIndex((post) => post.seq === pendingJump.seq) : -1
  const recentStart = Math.max(0, posts.length - postPageSize)
  const rememberedStart =
    boardWindow?.revision === revision && boardWindow?.filters === activeFilters && boardWindow.query === query
      ? posts.findIndex((post) => post.seq === boardWindow.seq)
      : -1
  // 外部引用可以定位到还没有展开的较早窗口，窗口增量仍按整页计算。
  const targetStart =
    targetIndex < 0
      ? recentStart
      : Math.max(0, posts.length - Math.ceil((posts.length - targetIndex) / postPageSize) * postPageSize)
  const start = Math.min(rememberedStart === -1 ? recentStart : rememberedStart, targetStart)
  const firstPost = posts[start]
  const canJump = postRequest ? postBySeq.has(postRequest.seq) : false
  const rememberWindow = useCallback(
    (seq: number) => setBoardWindow({ seq, revision, filters: activeFilters, query }),
    [revision, activeFilters, query],
  )
  const updateLatest = useCallback((list: HTMLDivElement) => {
    const latest = list.scrollHeight - list.scrollTop - list.clientHeight <= 24
    atLatestRef.current = latest
    setAtLatest(latest)
    return latest
  }, [])

  useLayoutEffect(() => {
    const list = scroll.current
    if (!visible || !list) {
      return
    }
    if (pendingJump && firstPost) {
      const node = list.querySelector<HTMLElement>(`[data-post-seq="${pendingJump.seq}"]`)
      if (node) {
        setResolvedJump(pendingJump.revision)
        rememberWindow(firstPost.seq)
        node.focus({ preventScroll: true })
        list.scrollTop += node.getBoundingClientRect().top - list.getBoundingClientRect().top - 8
        updateLatest(list)
        return
      }
    }
    const anchor = prependAnchor.current
    if (anchor) {
      prependAnchor.current = undefined
      const node = list.querySelector<HTMLElement>(`[data-post-seq="${anchor.seq}"]`)
      if (node) {
        list.scrollTop += node.getBoundingClientRect().top - anchor.top
        node.focus({ preventScroll: true })
        updateLatest(list)
        return
      }
    }
    if (following && atLatestRef.current) {
      list.scrollTop = list.scrollHeight
    }
    updateLatest(list)
  }, [visible, pendingJump, posts, firstPost, following, filtersOpen, composerVisible, rememberWindow, updateLatest])

  function showEarlier() {
    const list = scroll.current
    if (!list || !firstPost) return
    const node = list.querySelector<HTMLElement>(`[data-post-seq="${firstPost.seq}"]`)
    if (node) prependAnchor.current = { seq: firstPost.seq, top: node.getBoundingClientRect().top }
    rememberWindow(posts[Math.max(0, start - postPageSize)].seq)
  }

  function goLatest() {
    const list = scroll.current
    if (!list) return
    list.scrollTop = list.scrollHeight
    updateLatest(list)
  }

  const openComposer = useCallback((post?: SwarmPost) => {
    if (post) {
      setQuotedPost(post)
      setThreadId(post.threadId ?? '')
    }
    setComposerOpen(true)
    requestAnimationFrame(() => composer.current?.focus({ preventScroll: true }))
  }, [])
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
        className="swarm-column flex shrink-0 flex-wrap items-center gap-2 py-2"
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
          className="flex-1"
          value={selectedQuery}
          placeholder="搜索"
          onChange={(query) => updateFilters({ query })}
        />
        <Button
          size="icon"
          variant={filtersOpen || filterCount ? 'secondary' : 'ghost'}
          className="relative shrink-0 text-muted-foreground"
          aria-label={filterCount ? `筛选（已选 ${filterCount} 项）` : '筛选'}
          title="筛选"
          aria-expanded={filtersOpen}
          aria-controls={filterId}
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          <ListFilter aria-hidden="true" />
          {filterCount > 0 && (
            <span aria-hidden="true" className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-primary" />
          )}
        </Button>
        <div
          id={filterId}
          hidden={!filtersOpen}
          className={filtersOpen ? 'flex w-full min-w-0 flex-col gap-2' : 'hidden'}
        >
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <SwarmSelect
              compact
              className="w-auto min-w-24 max-w-36 flex-1 border-transparent bg-transparent hover:bg-secondary/60"
              label="按发送者筛选"
              value={authorFilter}
              options={[
                { value: '', label: '任意发送者' },
                ...authors.map((author) => ({ value: author.key, label: `来自 ${author.name}` })),
              ]}
              onValueChange={(author) => updateFilters({ author })}
            />
            <SwarmSelect
              compact
              className="w-auto min-w-24 max-w-36 flex-1 border-transparent bg-transparent hover:bg-secondary/60"
              label="按接收者筛选"
              value={recipientFilter}
              options={[
                { value: '', label: '任意接收者' },
                { value: 'none', label: '未提及任何人' },
                { value: 'all', label: '发送给 @all' },
                ...members.map((member) => ({ value: `member:${member.memberId}`, label: `发给 ${member.name}` })),
              ]}
              onValueChange={(recipient) => updateFilters({ recipient })}
            />
            {filterCount > 0 && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => updateFilters({ ...emptyFilters, query: selectedQuery })}
              >
                清除筛选
              </Button>
            )}
            <label className="ml-auto inline-flex min-h-8 cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <Switch
                label="跟随最新消息"
                checked={following}
                onChange={(next) => {
                  if (next) goLatest()
                  else if (firstPost) rememberWindow(firstPost.seq)
                  setFollowing(next)
                }}
              />
              跟随
            </label>
          </div>
          {authors.length > 0 && (
            <div
              role="group"
              aria-label="显示或隐藏各成员的消息"
              className="swarm-board-author-filters flex gap-1 overflow-x-auto px-1 py-1"
            >
              {authors.map((author) => {
                const shown = !hiddenAuthors.has(author.key)
                return (
                  <Button
                    key={author.key}
                    size="xs"
                    variant="ghost"
                    className={cn(
                      'shrink-0 gap-1 rounded-full border border-border px-2',
                      shown ? 'bg-secondary/70 text-foreground' : 'text-muted-foreground',
                    )}
                    aria-pressed={shown}
                    title={`${activityLabel(author)} · ${shown ? '点击隐藏该成员的消息' : '点击显示该成员的消息'}`}
                    onClick={() => {
                      const next = new Set(hiddenAuthors)
                      if (shown) next.add(author.key)
                      else next.delete(author.key)
                      updateFilters({ hiddenAuthors: next })
                    }}
                  >
                    {author.name} <span className="text-muted-foreground tabular-nums">{author.count}</span>
                  </Button>
                )
              })}
            </div>
          )}
        </div>
      </form>
      {postRequest && !canJump && (
        <p role="status" className="border-b border-border px-3 py-2 text-muted-foreground">
          找不到帖子 #{postRequest.seq}
        </p>
      )}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scroll}
          role="region"
          aria-label="Swarm 消息列表"
          tabIndex={-1}
          className="min-h-0 flex-1 overflow-auto overscroll-contain"
          onScroll={(event) => {
            if (!visible) return
            const latest = updateLatest(event.currentTarget)
            if (!latest && rememberedStart < 0 && firstPost) rememberWindow(firstPost.seq)
          }}
        >
          {firstPost ? (
            <div
              className={cn(
                'swarm-column',
                (!atLatest || (canOpenComposer && !composerVisible)) && 'swarm-board-list-padded',
              )}
            >
              {start > 0 && (
                <div className="flex justify-center pb-2">
                  <Button size="sm" variant="secondary" onClick={showEarlier}>
                    显示更早的 {Math.min(start, postPageSize)} 条（还有 {start} 条）
                  </Button>
                </div>
              )}
              <ol aria-label="Swarm 帖子" className="flex flex-col gap-1">
                {posts.slice(start).map((post) => (
                  <li key={post.postId}>
                    <SwarmBoardPost
                      post={post}
                      members={memberById}
                      groups={groupById}
                      postBySeq={postBySeq}
                      deliveries={deliveriesByPost.get(post.postId)}
                      thread={post.threadId ? threadById.get(post.threadId)?.title : undefined}
                      focused={post.seq === postRequest?.seq}
                      canQuote={!disabled}
                      mentionName={postMentionName}
                      onOpenMember={onOpenMember}
                      onOpenPost={onOpenPost}
                      onQuote={openComposer}
                    />
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            <p role="status" className="swarm-column py-4 text-muted-foreground">
              {query || filterCount ? '没有匹配的帖子。' : '还没有帖子。'}
            </p>
          )}
        </div>
        <div className="swarm-column pointer-events-none absolute inset-x-0 bottom-2 flex justify-end gap-2">
          {!atLatest && firstPost && (
            <Button
              size="sm"
              variant="secondary"
              className="pointer-events-auto rounded-full border border-border bg-secondary/95 shadow-sm backdrop-blur-xs"
              aria-label="跳到最新消息"
              onClick={() => {
                goLatest()
                scroll.current?.focus({ preventScroll: true })
              }}
            >
              <ArrowDown aria-hidden="true" /> 最新
            </Button>
          )}
          {canOpenComposer && !composerVisible && (
            <Button
              ref={composerTrigger}
              size="sm"
              variant="outline"
              className="pointer-events-auto rounded-full bg-card/95 shadow-sm backdrop-blur-xs"
              aria-controls={composerId}
              aria-expanded={false}
              onClick={() => openComposer()}
            >
              <SquarePen aria-hidden="true" /> {hasDraft ? '继续编辑' : '写消息'}
            </Button>
          )}
        </div>
      </div>
      <form
        id={composerId}
        aria-label="发布 Swarm 消息"
        aria-busy={mutation.busy}
        hidden={!composerVisible}
        className="swarm-column shrink-0 py-2"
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
        <div className="swarm-card swarm-composer-card flex flex-col gap-2 rounded-xl p-2">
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
          <div className="relative">
            <Textarea
              ref={composer}
              value={text}
              rows={2}
              maxLength={32000}
              aria-label="消息正文"
              className="min-h-10 resize-none border-0 bg-transparent py-1 ui-clear-end-close pl-2 text-[length:var(--text-chrome-sm)] leading-relaxed shadow-none focus-visible:ring-0"
              placeholder="写一条团队消息…"
              disabled={disabled}
              onChange={(event) => setText(event.target.value)}
            />
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              className="absolute top-0 right-0 text-muted-foreground"
              aria-label="收起消息编辑框"
              title="收起消息编辑框"
              onClick={() => {
                setComposerOpen(false)
                requestAnimationFrame(() => composerTrigger.current?.focus({ preventScroll: true }))
              }}
            >
              <X aria-hidden="true" />
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="xs" variant="ghost" aria-label="点名成员或工作组" disabled={disabled}>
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
                      <p aria-hidden="true" className="px-2 py-1 text-xs font-medium text-muted-foreground">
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
            <Button type="submit" className="ml-auto min-w-16" size="xs" disabled={disabled || !text.trim()}>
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
