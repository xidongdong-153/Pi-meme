import type { PermissionPreset } from '@pi-meme/contracts/permissions'
import type { AgentAvatarScene, AgentMailboxMessage, AgentRunRef, AgentSummary } from '@pi-meme/contracts/collaboration'
import type { CollaborationContinuationMeta } from '@pi-meme/contracts/pi'
import type { TaskMode } from '@pi-meme/contracts/plan'
import type { SwarmWorkspaceMode } from '@pi-meme/contracts/swarm'

export type SwarmWorkspace = { mode: SwarmWorkspaceMode; cwd: string }
export type SwarmRunPolicy = Pick<AgentSummary, 'mode' | 'accessMode' | 'model' | 'thinkingLevel'>
export type SwarmScope = {
  rootTaskId: string
  epoch: number
  mode: TaskMode
  accessMode: PermissionPreset
  accessRevision?: number
}

export type SwarmExecutionRequest = {
  run: AgentRunRef
  agentId: string
  parentAgentId?: string
  name: string
  avatar?: AgentAvatarScene
  message: string
  scope: SwarmScope
  policy: SwarmRunPolicy
  workspace: SwarmWorkspace
  fork: boolean
  messages: AgentMailboxMessage[]
  continuation: boolean
  continuationMeta?: CollaborationContinuationMeta
  delegation: AgentRunRef[]
  assertCurrent: () => void
}
