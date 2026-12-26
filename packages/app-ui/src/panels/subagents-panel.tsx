import { memo, useCallback, useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { ArrowLeft, Ellipsis, Hexagon, Plus } from 'lucide-react'
import type { HostApi, MutationOptions, SessionRef } from '@pi-meme/contracts/app-host'
import type { AgentSummary } from '@pi-meme/contracts/collaboration'
import type { DesktopBridge, Snapshot } from '@pi-meme/contracts/desktop'
import type { SwarmApi, SwarmManageInput, SwarmMember, SwarmPostInput, SwarmSnapshot } from '@pi-meme/contracts/swarm'
import { Conversation } from '@pi-meme/conversation/ui/chat/conversation/conversation'
import { useMessageImageLoader } from '@pi-meme/conversation/ui/chat/content/message-image'
import { THINKING_LEVEL_LABELS } from '@pi-meme/config/ui/models/thinking-config'
import { AgentAvatar } from '@pi-meme/ui/components/agent-avatar'
import { ErrorLine } from '@pi-meme/ui/components/error-line'
import { Badge } from '@pi-meme/ui/components/ui/badge'
import { Button } from '@pi-meme/ui/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@pi-meme/ui/components/ui/dropdown-menu'
import { formatAgentName } from '@pi-meme/ui/lib/agent-name'
import { cn } from '@pi-meme/ui/lib/utils'
import { AgentConversationStore } from './agent-conversation-store'
import type { SwarmPostRequest } from './swarm-board'
import { SwarmBoard } from './swarm-board'
import { useSwarmConnection, useSwarmFeed, useSwarmHistory, type SwarmFeed } from './swarm-data'
import { SwarmGraphs, type SwarmReplayRequest } from './swarm-graphs'
import type { SwarmManagementRequest, SwarmRetryRequest } from './swarm-management'
import { SwarmManagement } from './swarm-management'
import type { SwarmMemberRequest } from './swarm-members'
import { isRetiredMemberStatus, memberStatuses, SwarmMembers } from './swarm-members'
import { SwarmOverview } from './swarm-overview'
import { SwarmProgress } from './swarm-progress'
import { createReplayTimeline } from './swarm-replay'
import { summarizeSwarmStatus, swarmSyncLabel } from './swarm-status'
import './swarm-panel.css'

const tabs = [
  { id: 'overview', label: '概览' },
  { id: 'board', label: '消息板' },
  { id: 'members', label: '成员' },
  { id: 'graphs', label: '关系图' },
] as const
type Tab = (typeof tabs)[number]['id']

export type SwarmOpenRequest = { agentId: string; revision: number }

type FileScope = { files: HostApi['files']; fileSession?: SessionRef }
export type SwarmPanelProps = FileScope & {
  bridge: DesktopBridge
  sessionKey?: string
  swarm?: HostApi['swarm']
  feed?: SwarmFeed
  taskRetrySupported?: boolean
  capabilityPending?: boolean
  events?: HostApi['events']
  models?: HostApi['models']
  gitAvailability?: HostApi['git']['availability']
  visible?: boolean
  connected?: boolean
  onStartSwarm?: () => void
  openRequest?: SwarmOpenRequest
}

type ConversationTarget = { agentId: string; memberId?: string; returnTo?: 'graphs' }

type ReadOnlyConversationProps = FileScope & {
  bridge: DesktopBridge
  agentId: string
  member?: Pick<SwarmMember, 'memberId' | 'name' | 'avatar'>
  read?: () => Promise<Snapshot>
  rootCwd?: string | null
  backToGraph?: boolean
  onBack: () => void
  onOpenAgent: (agentId: string) => void
}

function noop() {}

export function agentStatusLabel(agent: AgentSummary) {
  return agent.isPaused ? '已暂停' : memberStatuses[agent.status]
}

const ReadOnlyConversation = memo(
  ({
    bridge,
    agentId,
    member,
    read,
    rootCwd,
    backToGraph,
    onBack,
    onOpenAgent,
    files,
    fileSession,
  }: ReadOnlyConversationProps) => {
    const [store] = useState(() => new AgentConversationStore(bridge, agentId, read))
    const view = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
    const openRelatedAgent = useCallback(
      (id: string) => {
        const { agent, chat } = store.getSnapshot()
        if (
          chat.agents?.some(
            (candidate) =>
              candidate.agentId === id && candidate.parentAgentId && candidate.rootSessionKey === agent?.rootSessionKey,
          )
        ) {
          onOpenAgent(id)
        }
      },
      [store, onOpenAgent],
    )
    const [copyError, setCopyError] = useState('')
    useEffect(() => {
      void store.start()
      return () => store.close()
    }, [store])
    // undefined 表示旧会话，null 表示尚无可核对的 Swarm 根目录。
    const sharedFileSession =
      rootCwd === undefined || (rootCwd && rootCwd === view.agent?.cwd) ? fileSession : undefined
    const loadImage = useMessageImageLoader(files, sharedFileSession)
    const displayName = member ? `@${member.name}` : view.agent ? formatAgentName(view.agent.name) : '成员对话'
    const status = view.agent ? agentStatusLabel(view.agent) : undefined
    const model = view.agent?.model?.name || view.agent?.model?.id
    const thinking = view.agent?.thinkingLevel ? THINKING_LEVEL_LABELS[view.agent.thinkingLevel] : undefined
    return (
      <div className="swarm-member-conversation flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="swarm-member-conversation-top shrink-0">
          <header className="swarm-column pt-3">
            <div className="flex min-w-0 items-center gap-2.5 border-b border-border/70 pb-2.5">
              <Button
                size="icon-sm"
                variant="ghost"
                className="shrink-0 text-muted-foreground"
                onClick={onBack}
                aria-label={backToGraph ? '返回关系图' : '返回 Swarm 成员'}
                title={backToGraph ? '返回关系图' : '返回成员列表'}
              >
                <ArrowLeft aria-hidden="true" />
              </Button>
              <AgentAvatar
                seed={member?.memberId ?? agentId}
                name={member?.name ?? view.agent?.name}
                avatar={member ? member.avatar : view.agent?.avatar}
                className="swarm-avatar size-8"
              />
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-[13px] font-semibold" title={displayName}>
                  {displayName}
                </h3>
                {(status || model) && (
                  <p className="flex flex-wrap items-baseline gap-x-1.5 text-xs text-muted-foreground">
                    {status && (
                      <span role="status" className={view.agent?.status === 'failed' ? 'text-destructive' : undefined}>
                        {status}
                      </span>
                    )}
                    {status && model && <span aria-hidden="true">·</span>}
                    {model && (
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        {model}
                        {thinking ? ` · ${thinking}` : ''}
                      </span>
                    )}
                  </p>
                )}
              </div>
              <Badge
                variant="outline"
                className="shrink-0 bg-secondary/70 px-2 text-[11px] font-medium text-muted-foreground"
              >
                只读
              </Badge>
            </div>
          </header>
          {view.loading && (
            <p role="status" className="swarm-column ui-loading-delayed pt-2 text-xs text-muted-foreground">
              正在读取对话…
            </p>
          )}
          {(view.error || copyError) && (
            <ErrorLine
              message={view.error || copyError}
              className="swarm-column pt-2"
              actions={
                view.error ? (
                  <Button size="xs" variant="ghost" onClick={() => void store.refresh()}>
                    重试
                  </Button>
                ) : undefined
              }
            />
          )}
        </div>
        <Conversation
          chat={view.chat}
          agent={view.agent}
          sessionKey={view.agent?.sessionKey}
          cwd={view.agent?.cwd}
          fileSession={sharedFileSession}
          loadImage={loadImage}
          readOnly
          agentOnly
          canUndoMessages={false}
          onUndoMessage={noop}
          onForkReply={noop}
          onCopyError={setCopyError}
          onOpenAgent={openRelatedAgent}
        />
      </div>
    )
  },
)

function useLegacyRoster(bridge: DesktopBridge, sessionKey: string | undefined, visible: boolean, connected: boolean) {
  const [view, setView] = useState<{ agents: AgentSummary[]; error: string; loaded: boolean }>({
    agents: [],
    error: '',
    loaded: false,
  })
  useEffect(() => {
    if (!sessionKey || !visible || !connected) {
      return
    }
    let active = true
    let hasEvent = false
    const update = (agents: AgentSummary[]) =>
      setView({
        agents: agents.filter((agent) => agent.parentAgentId && agent.rootSessionKey === sessionKey),
        error: '',
        loaded: true,
      })
    const off = bridge.onEvent((record) => {
      if (
        active &&
        record.event.type === 'agents_update' &&
        (record.sessionKey === sessionKey || record.event.agents.some((agent) => agent.rootSessionKey === sessionKey))
      ) {
        hasEvent = true
        update(record.event.agents)
      }
    })
    void bridge.getAgents(sessionKey).then(
      (agents) => {
        if (active && !hasEvent) {
          update(agents)
        }
      },
      (cause) => {
        if (active && !hasEvent) {
          setView((current) => ({ ...current, error: String(cause), loaded: true }))
        }
      },
    )
    return () => {
      active = false
      off()
    }
  }, [bridge, sessionKey, visible, connected])
  return { ...view, loaded: !sessionKey || view.loaded }
}

function RuntimeMemberList({
  title,
  agents,
  error,
  onOpen,
}: {
  title: string
  agents: AgentSummary[]
  error: string
  onOpen: (id: string) => void
}) {
  if (!agents.length && !error) {
    return null
  }
  return (
    <section aria-label={title} className="space-y-2">
      <h3 className="font-medium text-muted-foreground">
        {title} · {agents.length}
      </h3>
      {error && <ErrorLine message={error} />}
      {agents.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {agents
            .toSorted((a, b) => a.taskPath.localeCompare(b.taskPath))
            .map((agent) => (
              <li key={agent.agentId}>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-auto w-full min-w-0 items-start px-2.5 py-2.5 text-left font-normal whitespace-normal"
                  onClick={() => onOpen(agent.agentId)}
                >
                  <AgentAvatar
                    seed={agent.agentId}
                    name={agent.name}
                    avatar={agent.avatar}
                    className="size-6 shrink-0"
                  />
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="block font-medium [overflow-wrap:anywhere]">{formatAgentName(agent.name)}</span>
                    {agent.model && (
                      <span className="block text-muted-foreground [overflow-wrap:anywhere]">
                        {agent.model.name || agent.model.id}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-muted-foreground">{agentStatusLabel(agent)}</span>
                </Button>
              </li>
            ))}
        </ul>
      )}
    </section>
  )
}

function SwarmTeamViews({
  id,
  tab,
  api,
  session,
  snapshot,
  connected,
  visible,
  disabledReason,
  allTasksDone,
  onOpenMember,
  onOpenMembers,
  onOpenConversation,
  onOpenPost,
  onManage,
  onRetryTask,
  onSelectGraphs,
  onStartSwarm,
  onCloseSwarm,
}: {
  id: string
  tab: Tab
  api: SwarmApi
  session: SessionRef
  snapshot: SwarmSnapshot
  connected: boolean
  visible: boolean
  disabledReason?: string
  allTasksDone: boolean
  onOpenMember: (memberId: string) => void
  onOpenMembers: () => void
  onOpenConversation: (memberId: string) => boolean
  onOpenPost: (seq: number) => void
  onManage: (request: SwarmManagementRequest) => void
  onRetryTask?: (request: SwarmRetryRequest) => void
  onSelectGraphs: () => void
  onStartSwarm?: () => void
  onCloseSwarm?: () => void
}) {
  const [replayRequest, setReplayRequest] = useState<SwarmReplayRequest>()
  const history = useSwarmHistory({
    api,
    session,
    teamId: snapshot.team.teamId,
    latestSeq: snapshot.latestSeq,
    enabled: visible && connected && (tab === 'overview' || tab === 'graphs'),
  })
  const timeline = useMemo(
    () => createReplayTimeline(snapshot.team.teamId, history.history),
    [snapshot.team.teamId, history.history],
  )
  const historyError = history.error && (
    <ErrorLine
      message={history.error}
      actions={
        <Button size="xs" variant="ghost" disabled={!connected} onClick={history.retry}>
          重试
        </Button>
      }
    />
  )
  return (
    <>
      <SwarmTabContent id={id} tab="overview" active={tab === 'overview'}>
        <SwarmOverview
          snapshot={snapshot}
          disabledReason={disabledReason}
          allTasksDone={allTasksDone}
          onOpenMember={onOpenMember}
          onOpenMembers={onOpenMembers}
          onOpenPost={onOpenPost}
          onAddMember={() => onManage({ kind: 'add' })}
          onAddGroup={() => onManage({ kind: 'group' })}
          onAddTask={() => onManage({ kind: 'task' })}
          onEditTask={(task) => onManage({ kind: 'task', task })}
          onRetryTask={onRetryTask}
          onStartSwarm={connected && snapshot.team.status === 'closed' ? onStartSwarm : undefined}
          onCloseSwarm={onCloseSwarm}
        >
          <SwarmProgress
            snapshot={snapshot}
            timeline={timeline}
            loading={history.loading}
            visible={visible && tab === 'overview'}
            onOpenReplay={(seq) => {
              setReplayRequest({ seq })
              onSelectGraphs()
            }}
          />
          {historyError}
        </SwarmOverview>
      </SwarmTabContent>
      <SwarmTabContent id={id} tab="graphs" active={tab === 'graphs'}>
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
          <div className="swarm-column space-y-2 py-4">
            {historyError}
            <SwarmGraphs
              snapshot={snapshot}
              timeline={timeline}
              replayRequest={replayRequest}
              historyLoading={history.loading}
              connected={connected}
              visible={visible && tab === 'graphs'}
              onOpenPost={onOpenPost}
              onOpenMember={onOpenMember}
              onOpenConversation={onOpenConversation}
            />
          </div>
        </div>
      </SwarmTabContent>
    </>
  )
}

function SwarmTabContent({
  id,
  tab,
  active,
  children,
}: {
  id: string
  tab: Tab
  active: boolean
  children: ReactNode
}) {
  const [visited, setVisited] = useState(active)
  if (active && !visited) setVisited(true)
  return (
    <div
      role="tabpanel"
      id={`${id}-panel-${tab}`}
      aria-labelledby={`${id}-tab-${tab}`}
      hidden={!active}
      className={active ? 'ui-content-enter flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}
    >
      {visited && children}
    </div>
  )
}

function SwarmContent({
  bridge,
  sessionKey,
  openRequest,
  files,
  fileSession,
  swarm,
  feed: externalFeed,
  taskRetrySupported,
  capabilityPending = false,
  events,
  models,
  gitAvailability,
  connected: hostConnected,
  visible = true,
  onStartSwarm,
}: SwarmPanelProps) {
  const id = useId()
  const connection = useSwarmConnection(bridge)
  const connected = hostConnected ?? (connection?.status !== 'connecting' && connection?.status !== 'disconnected')
  const localFeed = useSwarmFeed({
    api: externalFeed ? undefined : swarm,
    events: externalFeed ? undefined : events,
    session: externalFeed ? undefined : fileSession,
    connected,
    visible,
  })
  const feed = externalFeed ?? localFeed
  const snapshot = swarm && fileSession ? feed.snapshot : undefined
  const statusSummary = useMemo(() => summarizeSwarmStatus(snapshot), [snapshot])
  const teamId = snapshot?.team.teamId
  const historyConfirmed = !capabilityPending && (!swarm || (feed.resolved && !feed.error))
  const loadingNotice = capabilityPending
    ? '正在确认 Swarm 能力…'
    : swarm && (fileSession || sessionKey) && !feed.resolved && !feed.error
      ? fileSession
        ? '正在读取 Swarm…'
        : '正在等待会话就绪…'
      : undefined
  const emptyNotice = !connected
    ? connection?.status === 'connecting' || capabilityPending
      ? '正在连接 Host…'
      : '连接已断开。'
    : loadingNotice
  const legacy = useLegacyRoster(bridge, sessionKey, visible, connected)
  const [tab, setTab] = useState<Tab>(() => (openRequest ? 'members' : 'overview'))
  const [lastOpen, setLastOpen] = useState(openRequest?.revision)
  const [conversation, setConversation] = useState<ConversationTarget | undefined>(() =>
    openRequest ? { agentId: openRequest.agentId } : undefined,
  )
  const [postRequest, setPostRequest] = useState<SwarmPostRequest>()
  const [memberRequest, setMemberRequest] = useState<SwarmMemberRequest>()
  const [management, setManagement] = useState<SwarmManagementRequest>()
  const [feedback, setFeedback] = useState('')
  if (openRequest && lastOpen !== openRequest.revision) {
    setLastOpen(openRequest.revision)
    setTab('members')
    setConversation({ agentId: openRequest.agentId })
  }

  const openPost = (seq: number) => {
    setPostRequest((current) => ({ seq, revision: (current?.revision ?? 0) + 1 }))
    setTab('board')
  }
  const openMember = (memberId: string) => {
    setConversation(undefined)
    setMemberRequest((current) => ({ memberId, revision: (current?.revision ?? 0) + 1 }))
    setTab('members')
  }
  const openMembers = () => {
    setConversation(undefined)
    setTab('members')
    window.requestAnimationFrame(() => document.getElementById(`${id}-tab-members`)?.focus({ preventScroll: true }))
  }
  const openAgent = useCallback((agentId: string) => {
    setConversation((current) => ({ agentId, returnTo: current?.returnTo }))
    setTab('members')
  }, [])
  const openConversation = (member: SwarmMember, returnTo?: 'graphs') => {
    if (!member.agentId || !member.cwd || member.role === 'coordinator') return false
    setConversation({ agentId: member.agentId, memberId: member.memberId, returnTo })
    setTab('members')
    if (returnTo) window.requestAnimationFrame(() => document.getElementById(`${id}-tab-members`)?.focus())
    return true
  }

  const member = snapshot?.members.find(
    (entry) => entry.memberId === conversation?.memberId || (entry.agentId && entry.agentId === conversation?.agentId),
  )
  const memberId = member?.memberId
  const rootCwd = snapshot
    ? (snapshot.members.find((entry) => entry.memberId === snapshot.team.coordinatorMemberId)?.cwd ?? null)
    : historyConfirmed
      ? undefined
      : null
  const readMember = useCallback(() => {
    if (swarm && fileSession && teamId && memberId) {
      return swarm.memberHistory(fileSession, teamId, memberId)
    }
    throw new Error('成员对话暂不可读取。')
  }, [swarm, fileSession, teamId, memberId])
  const legacyAgents = useMemo(() => {
    const enrolled = new Set(snapshot?.members.map((entry) => entry.agentId))
    return legacy.agents.filter((agent) => !enrolled.has(agent.agentId))
  }, [legacy.agents, snapshot?.members])
  const rosterTitle = snapshot ? '其他成员对话' : historyConfirmed ? '历史成员' : '成员'
  const legacyList = (
    <RuntimeMemberList title={rosterTitle} agents={legacyAgents} error={legacy.error} onOpen={openAgent} />
  )
  const disabledReason = !connected
    ? '连接已断开。'
    : snapshot?.team.status === 'closed'
      ? '该 Swarm 已结束。'
      : undefined
  const hasPermissions =
    connection?.sessionKey === sessionKey &&
    (connection?.accessMode === 'workspace-write' || connection?.accessMode === 'full-access') &&
    connection.taskMode !== 'plan' &&
    !connection.accessChanging
  const workspaceCheck = useMemo(
    () =>
      hasPermissions && connection?.sessionFile && fileSession && gitAvailability
        ? async () => {
            const result = await gitAvailability(fileSession)
            return result.workspace.status === 'ready' && Boolean(result.workspace.root)
          }
        : undefined,
    [hasPermissions, connection?.sessionFile, fileSession, gitAvailability],
  )
  const workspaceUnavailableReason =
    connection?.taskMode === 'plan' || connection?.accessMode === 'read-only'
      ? '当前会话为只读权限。'
      : !connection?.sessionFile
        ? '保存会话后可创建独立工作副本。'
        : '当前 Host 无法检查 Git 工作区。'

  const post = async (input: SwarmPostInput, options: MutationOptions) => {
    if (!swarm || !fileSession || !teamId) {
      throw new Error('Swarm 尚未就绪。')
    }
    const published = await swarm.post(fileSession, teamId, input, options)
    feed.acceptPost(teamId, published)
    feed.refresh()
    return published
  }
  const manage = async (input: SwarmManageInput, options: MutationOptions) => {
    if (!swarm || !fileSession || !teamId) {
      throw new Error('Swarm 尚未就绪。')
    }
    setFeedback('')
    const updated = await swarm.manage(fileSession, teamId, input, options)
    feed.accept(updated)
    feed.refresh()
    if (input.action === 'retry') return updated
    if (input.action === 'add') {
      const member = updated.members.find((entry) => entry.name === input.name && entry.status !== 'removed')
      const interrupted =
        member && updated.tasks.some((task) => task.memberId === member.memberId && task.status === 'interrupted')
      setTab(interrupted ? 'overview' : 'members')
      setConversation(undefined)
      setFeedback(
        interrupted
          ? `已添加 ${input.name}，任务已中断。展开任务主题可查看原因和续派指令。`
          : '已添加成员，运行状态见成员列表。',
      )
    } else if (input.action === 'task') {
      setTab('overview')
      setFeedback(input.memberId ? '已登记任务分派。' : '已保存任务。')
    } else {
      setFeedback('已更新 Swarm。')
    }
    return updated
  }

  const syncLabel = swarmSyncLabel(connected, feed.error, snapshot)
  if (!snapshot && !(historyConfirmed && legacyAgents.length > 0) && !emptyNotice && !feed.error) {
    return (
      <section aria-label="Swarm" className="swarm-panel flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 py-10 text-center">
          <svg viewBox="0 0 36 32" fill="none" aria-hidden="true" className="mb-3.5 size-9 text-muted-foreground/45">
            <line x1="18" y1="9" x2="9" y2="23" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.5 2.5" />
            <line x1="18" y1="9" x2="27" y2="23" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.5 2.5" />
            <line x1="11" y1="25" x2="25" y2="25" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.5 2.5" />
            <circle cx="18" cy="6" r="3" stroke="currentColor" strokeWidth="1.5" fill="var(--background)" />
            <circle cx="8" cy="25" r="3" stroke="currentColor" strokeWidth="1.5" fill="var(--background)" />
            <circle cx="28" cy="25" r="3" stroke="currentColor" strokeWidth="1.5" fill="var(--background)" />
          </svg>
          <h3 className="text-sm font-semibold text-foreground">当前对话暂无蜂群</h3>
          <p className="mt-2 max-w-xs text-xs leading-relaxed text-muted-foreground">
            当前对话发起的 Swarm 会自动显示在这里，包含协作看板、成员与 @ 提及关系图。使用{' '}
            {onStartSwarm ? (
              <button
                type="button"
                onClick={onStartSwarm}
                className="inline-flex cursor-pointer items-center rounded border border-border/80 bg-secondary/80 px-1.5 py-0.5 font-mono text-[11px] text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                /swarm
              </button>
            ) : (
              <code className="inline-flex items-center rounded border border-border/80 bg-secondary/80 px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                /swarm
              </code>
            )}{' '}
            开始。
          </p>
          <p role="status" className="mt-4 inline-flex items-center gap-1.5 text-[11px] text-muted-foreground/70">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-muted-foreground/50" />
            {connected ? '正在监听蜂群动态' : '离线，恢复连接后自动同步'}
          </p>
        </div>
      </section>
    )
  }
  return (
    <section aria-label="Swarm" className="swarm-panel flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="shrink-0 border-b border-border bg-secondary/25">
        <div className="swarm-column">
          {snapshot && (
            <div className="flex min-w-0 items-center gap-2 pt-3 pb-1">
              <h2 className="min-w-0 flex-1 truncate text-sm font-semibold" title={snapshot.team.title || '蜜蜂模式'}>
                {snapshot.team.title || '蜜蜂模式'}
              </h2>
              <span
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-secondary/70 px-2 py-0.5 text-[11px] text-muted-foreground"
                role="status"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'size-1.5 rounded-full',
                    syncLabel === '实时运行中'
                      ? 'bg-primary'
                      : syncLabel === '任务已完成·待关闭'
                        ? 'bg-warning'
                        : 'bg-muted-foreground',
                  )}
                />
                {syncLabel}
              </span>
              {!disabledReason && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="icon-sm" variant="ghost" aria-label="管理 Swarm">
                      <Ellipsis />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setManagement({ kind: 'title' })}>更改名称</DropdownMenuItem>
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive"
                      onSelect={() => setManagement({ kind: 'close' })}
                    >
                      结束 Swarm
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          )}
          <div role="tablist" aria-label="Swarm 视图" className="swarm-tabs flex min-w-0 items-center">
            {tabs.map(({ id: key, label }, index) => {
              const selected = tab === key
              const count =
                key === 'board'
                  ? (snapshot?.posts.length ?? 0)
                  : key === 'members'
                    ? (snapshot?.members.filter(
                        (member) => member.role === 'coordinator' || !isRetiredMemberStatus(member.status),
                      ).length ?? 0) + legacyAgents.length
                    : 0
              return (
                <Button
                  size="sm"
                  variant="ghost"
                  key={key}
                  id={`${id}-tab-${key}`}
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`${id}-panel-${key}`}
                  tabIndex={selected ? 0 : -1}
                  className={cn(
                    'relative min-h-10 min-w-0 gap-1 rounded-none px-0 text-[13px] hover:bg-transparent focus-visible:ring-inset',
                    selected
                      ? 'font-semibold text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                  onClick={() => setTab(key)}
                  onKeyDown={(event) => {
                    const count = tabs.length
                    const next =
                      event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? count - 1
                          : event.key === 'ArrowLeft'
                            ? (index + count - 1) % count
                            : event.key === 'ArrowRight'
                              ? (index + 1) % count
                              : undefined
                    if (next !== undefined) {
                      event.preventDefault()
                      setTab(tabs[next].id)
                      document.getElementById(`${id}-tab-${tabs[next].id}`)?.focus()
                    }
                  }}
                >
                  <span>{label}</span>
                  {count > 0 && (
                    <span className="rounded-full bg-secondary px-1 text-[10px] font-medium text-muted-foreground tabular-nums">
                      {count}
                    </span>
                  )}
                </Button>
              )
            })}
          </div>
        </div>
      </header>
      {feed.error && (
        <ErrorLine
          className="m-2 shrink-0"
          message={feed.error}
          actions={
            <Button size="xs" variant="ghost" disabled={!connected} onClick={feed.refresh}>
              重试
            </Button>
          }
        />
      )}
      {feedback && (
        <p role="status" className="border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
          {feedback}
        </p>
      )}
      {snapshot && swarm && fileSession ? (
        <SwarmTeamViews
          key={teamId}
          id={id}
          tab={tab}
          api={swarm}
          session={fileSession}
          snapshot={snapshot}
          connected={connected}
          visible={visible}
          disabledReason={disabledReason}
          allTasksDone={statusSummary.allTasksDone}
          onOpenMember={openMember}
          onOpenMembers={openMembers}
          onOpenConversation={(memberId) => {
            const member = snapshot.members.find((entry) => entry.memberId === memberId)
            return member ? openConversation(member, 'graphs') : false
          }}
          onOpenPost={openPost}
          onManage={setManagement}
          onRetryTask={taskRetrySupported ? setManagement : undefined}
          onSelectGraphs={() => {
            setTab('graphs')
            document.getElementById(`${id}-tab-graphs`)?.focus()
          }}
          onStartSwarm={onStartSwarm}
          onCloseSwarm={!disabledReason ? () => setManagement({ kind: 'close' }) : undefined}
        />
      ) : (
        <>
          <SwarmTabContent id={id} tab="overview" active={tab === 'overview'}>
            <div
              className="min-h-0 flex-1 space-y-2 overflow-auto px-3 py-4 text-xs"
              aria-busy={connected && Boolean(loadingNotice)}
            >
              {emptyNotice ? (
                <p role="status" className={cn('text-muted-foreground', connected && 'ui-loading-delayed')}>
                  {emptyNotice}
                </p>
              ) : (
                !feed.error && (
                  <>
                    <h3 className="flex items-center gap-2 text-sm font-medium">
                      <Hexagon aria-hidden="true" className="size-4" />
                      {historyConfirmed && legacyAgents.length ? '历史记录' : '尚未发起 Swarm'}
                    </h3>
                    {historyConfirmed && legacyAgents.length > 0 && (
                      <p className="text-muted-foreground">成员标签可查看已有的对话。</p>
                    )}
                    {onStartSwarm && (
                      <Button size="sm" variant="outline" onClick={onStartSwarm}>
                        <Plus /> 发起 Swarm
                      </Button>
                    )}
                  </>
                )
              )}
            </div>
          </SwarmTabContent>
          <SwarmTabContent id={id} tab="graphs" active={tab === 'graphs'}>
            <p role="status" className="swarm-column pt-4 text-xs text-muted-foreground">
              {emptyNotice ?? (feed.error ? '关系图暂不可用。' : '暂无可回放的 Swarm 记录。')}
            </p>
          </SwarmTabContent>
        </>
      )}
      <SwarmTabContent id={id} tab="board" active={tab === 'board'}>
        {snapshot ? (
          <SwarmBoard
            key={teamId}
            snapshot={snapshot}
            visible={visible && tab === 'board'}
            postRequest={postRequest}
            disabledReason={disabledReason}
            onOpenPost={openPost}
            onOpenMember={openMember}
            onPost={post}
          />
        ) : (
          <p role="status" className="p-3 text-xs text-muted-foreground">
            {emptyNotice ??
              (feed.error
                ? '消息板暂不可用。'
                : historyConfirmed && legacyAgents.length
                  ? '此会话可查看历史成员对话。'
                  : '发起 Swarm 后可发布消息。')}
          </p>
        )}
      </SwarmTabContent>
      <SwarmTabContent id={id} tab="members" active={tab === 'members'}>
        <div hidden={Boolean(conversation)} className={conversation ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}>
          {snapshot ? (
            <SwarmMembers
              key={teamId}
              snapshot={snapshot}
              visible={visible && tab === 'members' && !conversation}
              memberRequest={memberRequest}
              disabledReason={disabledReason}
              history={legacyList}
              onOpenPost={openPost}
              onOpenConversation={openConversation}
              onAdd={() => setManagement({ kind: 'add' })}
              onAction={(kind, entry) =>
                setManagement(kind === 'assign' ? { kind: 'task', memberId: entry.memberId } : { kind, member: entry })
              }
            />
          ) : (
            <div className="min-h-0 flex-1 overflow-auto p-3 text-xs">
              {legacyAgents.length || legacy.error ? (
                legacyList
              ) : (
                <p role="status" className="text-muted-foreground">
                  {emptyNotice ?? (feed.error ? '成员列表暂不可用。' : !legacy.loaded ? '正在读取成员…' : '暂无成员。')}
                </p>
              )}
            </div>
          )}
        </div>
        {conversation && tab === 'members' && visible && (
          <ReadOnlyConversation
            key={`${conversation.agentId}:${memberId ?? 'history'}`}
            bridge={bridge}
            files={files}
            fileSession={fileSession}
            rootCwd={rootCwd}
            agentId={conversation.agentId}
            member={member}
            read={memberId && teamId ? readMember : undefined}
            backToGraph={conversation.returnTo === 'graphs'}
            onOpenAgent={openAgent}
            onBack={() => {
              setConversation(undefined)
              if (conversation.returnTo === 'graphs') {
                setTab('graphs')
                window.requestAnimationFrame(() => document.getElementById(`${id}-tab-graphs`)?.focus())
              }
            }}
          />
        )}
      </SwarmTabContent>
      {management && snapshot && (
        <SwarmManagement
          request={management}
          snapshot={snapshot}
          models={models}
          workspaceCheck={workspaceCheck}
          workspaceUnavailableReason={workspaceUnavailableReason}
          disabledReason={
            disabledReason ??
            (management.kind === 'retry' && !taskRetrySupported ? '当前 Host 不支持任务重试。' : undefined)
          }
          visible={visible}
          onClose={() => setManagement(undefined)}
          onManage={manage}
        />
      )}
    </section>
  )
}

export const SwarmPanel = memo((props: SwarmPanelProps) => {
  const { hostId, sessionId } = props.fileSession ?? {}
  const session = useMemo(() => (hostId && sessionId ? { hostId, sessionId } : undefined), [hostId, sessionId])
  return <SwarmContent key={JSON.stringify([hostId, sessionId ?? props.sessionKey])} {...props} fileSession={session} />
})

export const SubagentsPanel = SwarmPanel
