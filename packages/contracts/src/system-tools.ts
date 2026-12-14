import type { SessionRef } from './app-host'
import type { ReadErrorCode, SystemReadErrorDetails } from './system-read'

export const systemCapabilityFields = [
  'domain',
  'group',
  'scope',
  'write',
  'query',
  'cursor',
  'offset',
  'limit',
] as const
export const systemCapabilitiesParameters = `[{${systemCapabilityFields.map((field) => `${field}?`).join(',')}}?]`
export const systemDescribeLimit = 10
export const systemToolResultSchema = {
  oneOf: [
    { type: 'object' },
    { type: 'array' },
    { type: 'string' },
    { type: 'number' },
    { type: 'boolean' },
    { type: 'null' },
  ],
}

export type SystemToolRequest = { operation: string; args: unknown[]; write: boolean; callId: string }
export type SystemOperation = {
  name: string
  description: string
  parameters: string
  write: boolean
  scope: 'host' | 'session' | 'client'
  domain?: string
  group?: string
  examples?: string[]
  inputSchema?: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  limits?: { textBytes?: number; maxPageSize?: number; retained?: string }
}
export type SystemOperationAvailability = {
  available: boolean
  allowed: boolean
  reason?: 'not-supported' | 'not-loaded' | 'disabled' | 'disconnected' | 'permission-denied'
}
export type SystemClientIdentity = {
  connectionId: string
  registrationId: string
  documentGeneration: number
}
export type SystemClientRegistration = SystemClientIdentity & {
  operations: string[]
  /** 仅在注册请求中传递的当前文档重连凭据。 */
  reconnect?: { key: string; sequence: number }
}
export type SystemClientRegistrationPending = { status: 'event-channel-pending' }
/** 只由发起客户端创建，不进入 Host 协议；异步操作执行副作用前再次确认注册仍有效。 */
export type SystemClientExecutionContext = { assertActive: () => void; confirmPending: () => Promise<void> }
export type SystemClientRequest = SystemClientIdentity & {
  id: string
  operation: string
  args: unknown[]
  session: SessionRef
  executionId?: string
  agentName?: string
  preserveTabs?: boolean
  deadline: number
}
export type SystemClientReply = SystemClientIdentity & {
  id: string
  result?: unknown
  error?: string
  errorCode?: ReadErrorCode
  errorDetails?: SystemReadErrorDetails
}
