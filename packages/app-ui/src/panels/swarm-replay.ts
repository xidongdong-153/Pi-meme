import type {
  SwarmEvent,
  SwarmGroup,
  SwarmMember,
  SwarmPost,
  SwarmSnapshot,
  SwarmTask,
  SwarmTeam,
  SwarmThread,
} from '@pi-meme/contracts/swarm'

export type SwarmGraphState = {
  team?: SwarmTeam
  members: readonly SwarmMember[]
  groups: readonly SwarmGroup[]
  threads: readonly SwarmThread[]
  tasks: readonly SwarmTask[]
  posts: readonly SwarmPost[]
  highlightedPost?: SwarmPost
}

type GraphEvent = Exclude<SwarmEvent, { type: 'delivery_updated' }>
type ReplayFrame = { event: GraphEvent; postCount: number }
type Projection = {
  team?: SwarmTeam
  members: Map<string, SwarmMember>
  groups: Map<string, SwarmGroup>
  threads: Map<string, SwarmThread>
  tasks: Map<string, SwarmTask>
}

export type ReplayTimeline = {
  frames: ReplayFrame[]
  posts: SwarmPost[]
  postFrameIndexes: number[]
  throughSeq: number
  checkpoints: Projection[]
}

const checkpointInterval = 64
const replayIntervalMs = 640
export const replaySpeeds = [0.5, 1, 2, 4, 8] as const
export type ReplayTiming = { pace: 'uniform' | 'recorded'; speed: number }

export function replayFrameTime(frame?: ReplayFrame) {
  const event = frame?.event
  return event?.type === 'post_added' ? event.post.createdAt : event?.createdAt
}

export function replayDelayMs(
  timing: ReplayTiming,
  currentTime: string | undefined,
  nextTime: string | undefined,
  recordedLimits = { minimum: 60, maximum: 900, gap: 1600 },
) {
  const uniformDelay = replayIntervalMs / timing.speed
  if (timing.pace === 'uniform') return uniformDelay
  const gap = Date.parse(nextTime ?? '') - Date.parse(currentTime ?? '')
  if (!Number.isFinite(gap)) return uniformDelay
  // Compress long silences and leave enough time to render posts with the same timestamp.
  return Math.min(
    recordedLimits.maximum,
    Math.max(recordedLimits.minimum, Math.min(gap, recordedLimits.gap) / timing.speed),
  )
}

function copyProjection(projection?: Projection): Projection {
  return {
    team: projection?.team,
    members: new Map(projection?.members),
    groups: new Map(projection?.groups),
    threads: new Map(projection?.threads),
    tasks: new Map(projection?.tasks),
  }
}

function applyEvent(projection: Projection, event: GraphEvent) {
  switch (event.type) {
    case 'team_updated':
      projection.team = event.team
      break
    case 'member_updated':
      projection.members.set(event.member.memberId, event.member)
      break
    case 'group_updated':
      projection.groups.set(event.group.groupId, event.group)
      break
    case 'thread_updated':
      projection.threads.set(event.thread.threadId, event.thread)
      break
    case 'task_updated':
      projection.tasks.set(event.task.taskId, event.task)
      break
  }
}

export function createReplayTimeline(teamId: string, history?: readonly SwarmEvent[]): ReplayTimeline {
  const frames: ReplayFrame[] = []
  const posts: SwarmPost[] = []
  const postFrameIndexes: number[] = []
  const checkpoints: Projection[] = []
  const projection = copyProjection()
  let throughSeq = 0
  for (const event of history?.toSorted((a, b) => a.seq - b.seq) ?? []) {
    if (event.teamId !== teamId || event.seq <= throughSeq) continue
    // A later event cannot establish what was true inside a missing range.
    if (event.seq !== throughSeq + 1) break
    throughSeq = event.seq
    if (event.type === 'delivery_updated') continue
    if (frames.length % checkpointInterval === 0) checkpoints.push(copyProjection(projection))
    applyEvent(projection, event)
    if (event.type === 'post_added') {
      posts.push(event.post)
      postFrameIndexes.push(frames.length)
    }
    frames.push({ event, postCount: posts.length })
  }
  return { frames, posts, postFrameIndexes, throughSeq, checkpoints }
}

export function projectReplayFrame(timeline: ReplayTimeline, index: number): SwarmGraphState | undefined {
  const frame = timeline.frames[index]
  if (!frame) return undefined
  const checkpoint = Math.floor(index / checkpointInterval)
  const projection = copyProjection(timeline.checkpoints[checkpoint])
  for (let i = checkpoint * checkpointInterval; i <= index; i++) applyEvent(projection, timeline.frames[i].event)
  return {
    team: projection.team,
    members: [...projection.members.values()],
    groups: [...projection.groups.values()],
    threads: [...projection.threads.values()],
    tasks: [...projection.tasks.values()],
    posts: timeline.posts.slice(0, frame.postCount),
    highlightedPost: frame.event.type === 'post_added' ? frame.event.post : undefined,
  }
}

export function liveGraphState(snapshot: SwarmSnapshot): SwarmGraphState {
  return { ...snapshot, highlightedPost: snapshot.posts.at(-1) }
}

const replayClock = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})

export function replayTime(time: string | undefined) {
  const timestamp = Date.parse(time ?? '')
  return Number.isFinite(timestamp) ? replayClock.format(timestamp) : ''
}
