import { randomUUID } from 'node:crypto'
import type {
  ExtensionUIContext,
  ExtensionUIDialogOptions,
  RpcExtensionUIRequest,
} from '@earendil-works/pi-coding-agent'
import type { PiExtensionDialogRequest, PiExtensionEvent, PiExtensionUIResponse } from '@pi-meme/contracts/pi'
import { validateUserInputQuestions, type UserInputQuestion, type UserInputResult } from '@pi-meme/contracts/user-input'
import { createHeadlessUiContext, type HeadlessUiBridge } from '@pi-meme/plugins/pi/tui-filter'
import { ExtensionDialogs } from '../extension-dialogs'

/**
 * 会话级扩展 UI 桥，等价于 pi 的 RPC 模式实现：
 * 弹窗方法挂起等待宿主响应，其余可桥接方法发事件。
 * 所有终端 TUI 能力统一经 @pi-meme/plugins/pi/tui-filter 过滤：
 * - 阻塞/接管型终端调用（custom、onTerminalInput、setEditorComponent、addAutocompleteProvider）立即抛出 UnsupportedTuiCapabilityError。
 * - 装饰型终端注册（header/footer/working/toolsExpanded/函数型 setWidget）no-op 并按能力告警一次。
 */
export class ExtensionUiBridge {
  private readonly dialogs = new ExtensionDialogs((id) => this.timeout(id))
  /** 挂起的弹窗：id 到"用宿主响应完成 Promise"的回调。 */
  private readonly pending = new Map<string, (response: PiExtensionUIResponse) => void>()

  readonly bridge: HeadlessUiBridge
  readonly ui: ExtensionUIContext

  constructor(private readonly emit: (event: PiExtensionEvent) => void) {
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

  private dialog<T>(
    method: PiExtensionDialogRequest['method'],
    request: Record<string, unknown>,
    fallback: T,
    parse: (response: PiExtensionUIResponse) => T,
    options?: ExtensionUIDialogOptions,
  ): Promise<T> {
    if (options?.signal?.aborted) return Promise.resolve(fallback)
    const id = randomUUID()
    const signal = options?.signal
    return new Promise<T>((resolve) => {
      const finish = (value: T) => {
        this.pending.delete(id)
        this.dialogs.remove(id)
        resolve(value)
      }
      const onAbort = () => {
        if (!this.pending.has(id)) return
        finish(fallback)
        this.emit({ type: 'extension_ui_closed', id, reason: 'cancelled' })
      }
      this.pending.set(id, (response) => {
        signal?.removeEventListener('abort', onAbort)
        finish(parse(response))
      })
      signal?.addEventListener('abort', onAbort, { once: true })
      const message = {
        type: 'extension_ui_request',
        id,
        method,
        ...request,
        timeout: options?.timeout,
      } as RpcExtensionUIRequest | PiExtensionDialogRequest
      this.dialogs.add(message)
      this.emit(message)
    })
  }

  requestUserInput(questions: UserInputQuestion[], signal?: AbortSignal): Promise<UserInputResult> {
    validateUserInputQuestions(questions)
    return this.dialog(
      'questions',
      { questions },
      { answers: [], cancelled: true },
      (response) =>
        'answers' in response ? { answers: response.answers, cancelled: false } : { answers: [], cancelled: true },
      { signal },
    )
  }

  /** 宿主对弹窗的响应；无效或已结束时抛错。 */
  respond(id: string, response: PiExtensionUIResponse) {
    const message = this.dialogs.response(id, response)
    const finish = this.pending.get(id)
    if (!finish) throw new Error('扩展交互已取消或超时')
    this.pending.delete(id)
    this.dialogs.remove(id)
    finish(message)
  }

  private timeout(id: string) {
    const finish = this.pending.get(id)
    this.pending.delete(id)
    this.emit({ type: 'extension_ui_timeout', id })
    finish?.({ cancelled: true })
  }

  /** 会话结束时清理所有挂起弹窗。 */
  clear() {
    const pending = [...this.pending.keys()]
    this.dialogs.clear()
    for (const id of pending) this.pending.get(id)?.({ cancelled: true })
    this.pending.clear()
  }

  private dialogValue(fallback: string | undefined) {
    return (response: PiExtensionUIResponse) =>
      'cancelled' in response && response.cancelled ? fallback : 'value' in response ? response.value : fallback
  }

  private setEditorText = (text: string) => {
    this.emit({ type: 'extension_ui_request', id: randomUUID(), method: 'set_editor_text', text })
  }
}
