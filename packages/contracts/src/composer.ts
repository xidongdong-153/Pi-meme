import type { ProjectRef, SessionRef } from './app-host'

export type ComposerRef = {
  id: string
  epoch: number
  target:
    | { kind: 'project-draft'; draftKey: string; project?: ProjectRef; hostId?: string }
    | { kind: 'standalone-draft'; draftKey: string; hostId?: string }
  session?: SessionRef
  context: { kind: 'draft' } | { kind: 'edit-queue'; inputId: string }
}

export type ComposerInline =
  | { kind: 'text'; text: string }
  | { kind: 'skill'; id: string; revision: string; name: string }
  | { kind: 'agent-plugin'; id: string; name: string }

export type ComposerSelection = { anchor: number; focus: number; revision: number }

export type ComposerAttachmentView = {
  id: string
  name: string
  kind: 'file' | 'image'
  status: 'uploading' | 'ready'
  progress?: number
  mimeType?: string
  ownerPluginId?: string
}

export type ComposerIntent = 'message' | 'edit-queue' | 'start-goal'

export type PreparedComposerInput = {
  document: readonly ComposerInline[]
  attachmentIds: readonly string[]
}

export type ComposerView = {
  ref: ComposerRef
  revision: number
  document: readonly ComposerInline[]
  selection: ComposerSelection | null
  selectionRevision: number
  capabilities: readonly ('read' | 'write' | 'attachments' | 'submit')[]
  blockedReasons: Readonly<Record<string, string>>
  attachments: readonly ComposerAttachmentView[]
  composing: boolean
  editable: boolean
  canSubmit: boolean
  disabledReason?: string
  submissionState: 'idle' | 'preparing' | 'blocked' | 'dispatching'
}

export type ComposerEditResult =
  { status: 'applied'; revision: number } | { status: 'rejected'; code: string; reason: string }

export type ComposerSubmitResult =
  | { status: 'submitted'; clientRequestId: string }
  | { status: 'cancelled'; reason: string }
  | { status: 'blocked'; code: string; reason: string }

export type ComposerStep =
  | { kind: 'replace'; from: number; to: number; content: readonly ComposerInline[] }
  | { kind: 'remove-attachment'; id: string }
  | { kind: 'reorder-attachments'; ids: readonly string[] }
