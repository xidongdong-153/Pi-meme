import type { ReactNode } from 'react'
import type { HostApi, ProjectRef, SessionRef } from '@pi-meme/contracts/app-host'

export type UiTarget = {
  hostId: string
  project?: ProjectRef
  session?: SessionRef
}

export type UiPanelRequirement =
  | 'history'
  | 'historyTree'
  | 'contextRequests'
  | 'visualizations'
  | 'activities'
  | 'changes'
  | 'agents'
  | 'plans'
  | 'sources'

export type UiPanelOpenIntent = 'launcher' | 'manual' | 'message' | 'restore'

export type UiContributionProps = {
  host: HostApi
  target: UiTarget
  visible?: boolean
  panelOpenIntent?: UiPanelOpenIntent
  panelOpenRevision?: number
}

export type UiPanel = {
  id: string
  title: string
  icon?: ReactNode
  location: 'right'
  scope: 'app' | 'project' | 'session'
  launcher?: 'auto' | 'hidden'
  requirements?: readonly UiPanelRequirement[]
  render: (props: UiContributionProps) => ReactNode
}
