import { useState, type ReactNode } from 'react'
import { ArrowUpRight, X } from 'lucide-react'
import type { SwarmPost, SwarmTask } from '@pi-meme/contracts/swarm'
import { Button } from '@pi-meme/ui/components/ui/button'
import { authorLabels, memberGraphStatus, taskGraphStatus, type SwarmGraphModel } from './swarm-graph-data'
import { graphTargetKey, type GraphTarget } from './swarm-graph-layout'
import { replayTime, type SwarmGraphState } from './swarm-replay'

function GraphPostList({ posts, onOpenPost }: { posts: readonly SwarmPost[]; onOpenPost: (seq: number) => void }) {
  const [limit, setLimit] = useState(20)
  return (
    <div className="space-y-1">
      <ul className="max-h-52 overflow-y-auto">
        {posts.slice(0, limit).map((post) => (
          <li key={post.postId}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full min-w-0 justify-start px-1 text-xs"
              onClick={() => onOpenPost(post.seq)}
            >
              <span className="shrink-0 font-mono text-primary">#{post.seq}</span>
              <span className="min-w-0 flex-1 truncate text-left font-normal">{post.text}</span>
              <ArrowUpRight className="shrink-0 text-muted-foreground" aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
      {posts.length > limit ? (
        <Button type="button" size="sm" variant="ghost" onClick={() => setLimit((count) => count + 20)}>
          再显示 {Math.min(20, posts.length - limit)} 条
        </Button>
      ) : null}
    </div>
  )
}

function TaskButtons({ tasks, onSelect }: { tasks: readonly SwarmTask[]; onSelect: (target: GraphTarget) => void }) {
  return tasks.map((task) => (
    <Button
      key={task.taskId}
      type="button"
      variant="outline"
      size="sm"
      className="max-w-full"
      onClick={() => onSelect({ kind: 'task', id: task.taskId })}
    >
      <span className="min-w-0 truncate">{task.title}</span>
      <span className="shrink-0 text-muted-foreground">{taskGraphStatus[task.status].label}</span>
    </Button>
  ))
}

export function SwarmGraphDetails({
  id,
  state,
  model,
  selected,
  onSelect,
  onClear,
  onOpenMember,
  onOpenPost,
}: {
  id: string
  state: SwarmGraphState
  model: SwarmGraphModel
  selected: GraphTarget
  onSelect: (target: GraphTarget) => void
  onClear: () => void
  onOpenMember?: (memberId: string) => void
  onOpenPost: (seq: number) => void
}) {
  let title: string
  let status: string | undefined
  let details: ReactNode
  let posts: SwarmPost[] = []
  switch (selected.kind) {
    case 'member': {
      const member = state.members.find((entry) => entry.memberId === selected.id)
      if (!member) return null
      title = member.name
      status = memberGraphStatus[member.status].label
      if (member.role === 'coordinator') status = `协调者 · ${status}`
      posts = state.posts.filter((post) => post.author.kind === 'member' && post.author.memberId === member.memberId)
      const group =
        model.view === 'hive'
          ? model.groups.find((entry) => entry.members.some((worker) => worker.memberId === member.memberId))
          : undefined
      const tasks = model.view === 'hive' ? state.tasks.filter((task) => task.memberId === member.memberId) : []
      details = (
        <div className="space-y-1">
          {member.duty ? <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{member.duty}</p> : null}
          {member.model ? <p className="text-muted-foreground">{member.model.name || member.model.id}</p> : null}
          {group ? (
            <Button type="button" size="xs" variant="link" className="px-0" onClick={() => onSelect(group.target)}>
              {group.name}
            </Button>
          ) : null}
          {tasks.length > 0 ? (
            <div role="group" aria-label="负责任务" className="flex flex-wrap gap-1">
              <TaskButtons tasks={tasks} onSelect={onSelect} />
            </div>
          ) : null}
          {onOpenMember ? (
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenMember(member.memberId)}>
              查看成员 <ArrowUpRight aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      )
      break
    }
    case 'activity':
    case 'group': {
      if (model.view !== 'hive') return null
      const group = model.groups.find((entry) => entry.target.kind === selected.kind && entry.target.id === selected.id)
      if (!group) return null
      title = group.name
      const done = group.tasks.filter((task) => task.status === 'completed').length
      status = `${group.members.length} 位成员 · ${done}/${group.tasks.length} 项任务完成`
      details = (
        <div className="flex flex-wrap gap-1">
          {group.members.map((member) => (
            <Button
              key={member.memberId}
              type="button"
              variant="outline"
              size="sm"
              className="max-w-full"
              onClick={() => onSelect({ kind: 'member', id: member.memberId })}
            >
              <span className="truncate">{member.name}</span>
            </Button>
          ))}
          <TaskButtons tasks={group.tasks} onSelect={onSelect} />
        </div>
      )
      break
    }
    case 'task': {
      const task = state.tasks.find((entry) => entry.taskId === selected.id)
      if (!task) return null
      title = task.title
      status = taskGraphStatus[task.status].label
      const member = state.members.find((entry) => entry.memberId === task.memberId)
      const selectMember =
        member?.status === 'removed' ? onOpenMember : (id: string) => onSelect({ kind: 'member', id })
      posts = state.posts.filter((post) => post.threadId === task.threadId)
      details = (
        <div className="space-y-2 [overflow-wrap:anywhere]">
          {member && selectMember ? (
            <Button
              type="button"
              variant="link"
              size="xs"
              className="px-0"
              onClick={() => selectMember(member.memberId)}
            >
              负责成员 · @{member.name}
              {member.status === 'removed' && '（已移除）'}
            </Button>
          ) : (
            <p className="text-muted-foreground">
              {task.memberId ? `负责成员 · ${member?.name ?? task.memberId}` : '待分派负责人'}
            </p>
          )}
          {task.description ? <p className="whitespace-pre-wrap">{task.description}</p> : null}
          {task.report ? <p className="whitespace-pre-wrap">{task.report}</p> : null}
          {task.error ? <p className="whitespace-pre-wrap text-destructive">{task.error}</p> : null}
        </div>
      )
      break
    }
    case 'edge': {
      if (model.view !== 'mentions') return null
      const edge = model.edges.find((entry) => entry.id === selected.id)
      if (!edge) return null
      title = `${model.nodes.get(edge.from)?.name} → ${model.nodes.get(edge.to)?.name}`
      status = edge.broadcast ? '通过 @all' : undefined
      posts = edge.posts
      break
    }
    case 'author':
      title = authorLabels[selected.id]
      posts = state.posts.filter((post) => post.author.kind === selected.id)
      break
    case 'broadcast':
      if (model.view !== 'mentions') return null
      title = `${model.nodes.get(selected.id)?.name} 的 @all 广播`
      posts = model.broadcasts.get(selected.id) ?? []
      break
  }
  const latestPost = posts.at(-1)
  return (
    <section id={id} aria-label={title} className="min-w-0 rounded-lg border border-border px-3 py-2 text-xs">
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1 py-2">
          <h3 className="text-sm font-medium [overflow-wrap:anywhere]">{title}</h3>
          {status ? <p className="text-muted-foreground">{status}</p> : null}
        </div>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="关闭图中详情" onClick={onClear}>
          <X aria-hidden="true" />
        </Button>
      </div>
      {details}
      {latestPost ? (
        <div className="flex flex-col gap-1 py-2">
          <p className="text-muted-foreground">
            {posts.length} 条原帖 · 最后发帖 {replayTime(latestPost.createdAt)}
          </p>
          <GraphPostList key={graphTargetKey(selected)} posts={posts} onOpenPost={onOpenPost} />
        </div>
      ) : null}
    </section>
  )
}
