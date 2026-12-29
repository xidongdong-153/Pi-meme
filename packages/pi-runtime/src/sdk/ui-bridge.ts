import { randomUUID } from 'node:crypto'
import type { ExtensionUIContext, ExtensionUIDialogOptions } from '@earendil-works/pi-coding-agent'
import type { PiPermissionApprovalRequest, PiPermissionApprovalResponse } from '@pi-meme/contracts/permission-approval'
import type { PiExtensionDialogRequest, PiExtensionEvent, PiExtensionUIResponse } from '@pi-meme/contracts/pi'
import type { InteractionMode } from '@pi-meme/contracts/plan'
import { validateUserInputQuestions, type UserInputQuestion, type UserInputResult } from '@pi-meme/contracts/user-input'
import { createHeadlessUiContext, type HeadlessUiBridge } from '@pi-meme/plugins/pi/tui-filter'
import { ExtensionDialogs } from '../extension-dialogs'

export const defaultPermissionApprovalTimeoutMs = 300_000
export const unattendedApprovalErrorCode = 'UNATTENDED_APPROVAL_REQUIRED'

export type ExtensionUiBridgeOptions = {
  getDefaultSignal?: () => AbortSignal | undefined
  getInteractionMode?: () => InteractionMode
  defaultApprovalTimeoutMs?: number
}

type PendingEntry = {
  finish: (response: PiExtensionUIResponse) => void
  cancel: () => void
  cleanup: () => void
}

/**
 * 会话级扩展 UI 桥，等价于 pi 的 RPC 模式实现：
 * 弹窗方法挂起等待宿主响应，其余可桥接方法发事件。
 * 所有终端 TUI 能力统一经 @pi-meme/plugins/pi/tui-filter 过滤：
 * - 阻塞/接管型终端调用（custom、onTerminalInput、setEditorComponent、addAutocompleteProvider）立即抛出 UnsupportedTuiCapabilityError。
 * - 装饰型终端注册（header/footer/working/toolsExpanded/函数型 setWidget）no-op 并按能力告警一次。
 */
export class ExtensionUiBridge {
  private readonly dialogs = new ExtensionDialogs((id) => this.timeout(id))
  /** 挂起的弹窗：id 到完成/取消回调及监听清理。 */
  private readonly pending = new Map<string, PendingEntry>()
  private readonly getDefaultSignal?: () => AbortSignal | undefined
  private readonly getInteractionMode?: () => InteractionMode
  private readonly defaultApprovalTimeoutMs: number

  readonly bridge: HeadlessUiBridge
  readonly ui: ExtensionUIContext

  constructor(
    private readonly emit: (event: PiExtensionEvent) => void,
    options: ExtensionUiBridgeOptions = {},
  ) {
    this.getDefaultSignal = options.getDefaultSignal
    this.getInteractionMode = options.getInteractionMode
    this.defaultApprovalTimeoutMs = options.defaultApprovalTimeoutMs ?? defaultPermissionApprovalTimeoutMs
    this.bridge = {
      select: (title, options, opts) =>
        this.dialog('select', { title, options }, undefined, this.dialogValue(undefined), opts),
      confirm: (title, message, opts) =>
        this.dialog(
          'confirm',
          { title, message },
          false,
          (response) =>
            'cancelled' in response && response.cancelled
              ? false
              : 'confirmed' in response
                ? response.confirmed
                : false,
          opts,
        ),
      input: (title, placeholder, opts) =>
        this.dialog('input', { title, placeholder }, undefined, this.dialogValue(undefined), opts),
      editor: (title, prefill) => this.dialog('editor', { title, prefill }, undefined, this.dialogValue(undefined)),
      notify: (message, type) => {
        if (message.startsWith('MCP servers need attention:')) {
          message = message.replace('Run /mcp to fix.', '请前往设置 → Agent → MCP 处理。')
        }
        this.emit({ type: 'extension_ui_request', id: randomUUID(), method: 'notify', message, notifyType: type })
      },
      setStatus: (key, text) => {
        this.emit({
          type: 'extension_ui_request',
          id: randomUUID(),
          method: 'setStatus',
          statusKey: key,
          statusText: text,
        })
      },
      setTitle: (title) => {
        this.emit({ type: 'extension_ui_request', id: randomUUID(), method: 'setTitle', title })
      },
      setEditorText: (text) => this.setEditorText(text),
      pasteToEditor: (text) => this.setEditorText(text),
      setWidget: (key, content, options) => {
        this.emit({
          type: 'extension_ui_request',
          id: randomUUID(),
          method: 'setWidget',
          widgetKey: key,
          widgetLines: content,
          widgetPlacement: options?.placement,
        })
      },
    }

    this.ui = createHeadlessUiContext(this.bridge, (diag) => {
      this.emit({
        type: 'extension_ui_request',
        id: randomUUID(),
        method: 'notify',
        notifyType: diag.level === 'error' ? 'error' : diag.level === 'warning' ? 'warning' : 'info',
        message: diag.message,
      })
    })
  }

  private isUnattended() {
    return this.getInteractionMode?.() === 'unattended'
  }

  private emitUnattendedWarning(label: string) {
    this.emit({
      type: 'extension_ui_request',
      id: randomUUID(),
      method: 'notify',
      notifyType: 'warning',
      message: `${unattendedApprovalErrorCode}: 无人值守任务禁止挂起等待人工${label}`,
    })
  }

  private dialog<T>(
    method: PiExtensionDialogRequest['method'],
    request: Record<string, unknown>,
    fallback: T,
    parse: (response: PiExtensionUIResponse) => T,
    options?: ExtensionUIDialogOptions & { id?: string },
  ): Promise<T> {
    if (this.isUnattended()) {
      const label =
        method === 'permission_approval'
          ? `审批（${typeof request.title === 'string' ? request.title : method}）`
          : method === 'confirm'
            ? `确认（${typeof request.title === 'string' ? request.title : method}）`
            : method === 'questions'
              ? '输入'
              : `交互（${method}）`
      this.emitUnattendedWarning(label)
      return Promise.resolve(fallback)
    }
    const callerSignal = options?.signal
    const defaultSignal = this.getDefaultSignal?.()
    if (callerSignal?.aborted || defaultSignal?.aborted) return Promise.resolve(fallback)
    const id = options?.id ?? randomUUID()
    const timeout = options?.timeout ?? (method === 'permission_approval' ? this.defaultApprovalTimeoutMs : undefined)
    return new Promise<T>((resolve) => {
      let settled = false
      const abortController = new AbortController()
      const signals = [callerSignal, defaultSignal].filter((item): item is AbortSignal => Boolean(item))
      const onSignal = () => abortController.abort()
      const cleanup = () => {
        for (const signal of signals) signal.removeEventListener('abort', onSignal)
      }
      const onAbort = () => {
        if (settled) return
        settled = true
        cleanup()
        this.pending.delete(id)
        this.dialogs.remove(id)
        this.emit({ type: 'extension_ui_closed', id, reason: 'cancelled' })
        resolve(fallback)
      }
      const finish = (response: PiExtensionUIResponse) => {
        if (settled) return
        settled = true
        cleanup()
        abortController.signal.removeEventListener('abort', onAbort)
        this.pending.delete(id)
        this.dialogs.remove(id)
        resolve(parse(response))
      }
      this.pending.set(id, { finish, cancel: onAbort, cleanup })
      for (const signal of signals) signal.addEventListener('abort', onSignal, { once: true })
      abortController.signal.addEventListener('abort', onAbort, { once: true })
      const message = {
        type: 'extension_ui_request',
        id,
        method,
        ...request,
        timeout,
      } as PiExtensionDialogRequest
      this.dialogs.add(message)
      this.emit(message)
    })
  }

  requestConfirm(
    title: string,
    message: string,
    options?: { id?: string; signal?: AbortSignal; timeout?: number },
  ): Promise<boolean> {
    return this.dialog(
      'confirm',
      { title, message },
      false,
      (response) =>
        'cancelled' in response && response.cancelled ? false : 'confirmed' in response ? response.confirmed : false,
      options,
    )
  }

  requestPermissionApproval(
    request: Omit<PiPermissionApprovalRequest, 'type' | 'id' | 'method' | 'timeout'>,
    options?: { id?: string; signal?: AbortSignal; timeout?: number },
  ): Promise<PiPermissionApprovalResponse> {
    const denied: PiPermissionApprovalResponse = {
      permissionDecision: 'deny',
      instruction: `${unattendedApprovalErrorCode}: 无人值守任务禁止挂起等待人工审批，请勿重试该需审批操作。`,
    }
    if (this.isUnattended()) {
      this.emitUnattendedWarning(`审批（${request.title}）`)
      return Promise.resolve(denied)
    }
    return this.dialog(
      'permission_approval',
      request,
      { cancelled: true },
      (response) =>
        'cancelled' in response && response.cancelled
          ? { cancelled: true }
          : 'permissionDecision' in response
            ? response
            : { cancelled: true },
      options,
    )
  }

  requestUserInput(questions: UserInputQuestion[], signal?: AbortSignal): Promise<UserInputResult> {
    validateUserInputQuestions(questions)
    if (this.isUnattended()) {
      this.emitUnattendedWarning('输入')
      return Promise.reject(new Error(`${unattendedApprovalErrorCode}: 无人值守任务禁止挂起等待人工输入`))
    }
    return this.dialog(
      'questions',
      { questions },
      { answers: [], cancelled: true },
      (response) =>
        'answers' in response ? { answers: response.answers, cancelled: false } : { answers: [], cancelled: true },
      { signal },
    )
  }

  cancelDialog(id: string) {
    this.pending.get(id)?.cancel()
  }

  /** 宿主对弹窗的响应；无效或已结束时抛错。 */
  respond(id: string, response: PiExtensionUIResponse) {
    const message = this.dialogs.response(id, response)
    const entry = this.pending.get(id)
    if (!entry) throw new Error('扩展交互已取消或超时')
    entry.finish(message)
  }

  private timeout(id: string) {
    const entry = this.pending.get(id)
    if (!entry) return
    this.emit({ type: 'extension_ui_timeout', id })
    entry.finish({ cancelled: true })
  }

  /** 会话结束时清理所有挂起弹窗。 */
  clear() {
    const entries = [...this.pending.values()]
    this.pending.clear()
    this.dialogs.clear()
    for (const entry of entries) entry.finish({ cancelled: true })
  }

  private dialogValue(fallback: string | undefined) {
    return (response: PiExtensionUIResponse) =>
      'cancelled' in response && response.cancelled ? fallback : 'value' in response ? response.value : fallback
  }

  private setEditorText = (text: string) => {
    this.emit({ type: 'extension_ui_request', id: randomUUID(), method: 'set_editor_text', text })
  }
}
