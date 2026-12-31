import type { AgentToolResult } from '@earendil-works/pi-agent-core'
import type { InlineExtension, ToolDefinition } from '@earendil-works/pi-coding-agent'
import { isBuiltinAgentToolAllowed, type PermissionPreset } from '@pi-meme/contracts/permissions'
import type { BrowserClientCapability } from '@pi-meme/contracts/browser-agent'
import type { TaskMode } from '@pi-meme/contracts/plan'
import { SystemReadError, systemReadTextByteLimit } from '@pi-meme/contracts/system-read'
import type { SystemToolRequest } from '@pi-meme/contracts/system-tools'
import {
  CodemodeSandbox,
  getCodemodeWorkerSpecifier,
  getQuickJSWasmPath,
  loadQuickJSWasm,
  type CodemodeOutputItem,
} from '@pi-meme/pi-runtime/extensions/codemode'

export const browserRunToolName = 'browser_run'

const browserRunMemoryLimitBytes = 128 * 1024 * 1024
const browserRunDefaultTimeoutMs = 90_000
const browserRunMaxTimeoutMs = 180_000
const browserRunMaxOps = 40
const browserRunMaxCodeChars = 100_000
const browserRunMaxImages = 4
const browserRunMaxImageBytes = 8 * 1024 * 1024
const validImageMimePattern = /^image\/(?:png|jpeg|gif|webp)$/
const base64Pattern = /^[A-Za-z0-9+/]*={0,2}$/
const dataUrlImagePattern = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=]+)$/

const readOnlyBrowserOperations = new Set([
  'browser.list',
  'browser.read',
  'browser.query',
  'browser.extract',
  'browser.waitFor',
  'browser.console.list',
  'browser.network.list',
  'browser.screenshot',
  'browser.workspace',
  'browser.annotations.list',
  'browser.annotations.get',
  'browser.annotations.image',
  'browser.settings.get',
  'browser.history.list',
  'browser.downloads.list',
  'browser.downloads.get',
  'browser.permissions.list',
  'browser.data.status',
])

const browserRunPrelude = `(function () {
  const __call = globalThis.__browserOp;
  const __tabUrls = new Map();
  const __freezeOpenedTabs = (raw) =>
    Array.isArray(raw)
      ? Object.freeze(
          raw
            .filter((item) => item && typeof item.tabId === 'string')
            .map((item) => Object.freeze({ tabId: item.tabId, url: typeof item.url === 'string' ? item.url : '' })),
        )
      : Object.freeze([]);
  const __createPage = (tabId, initial) => {
    if (typeof tabId !== 'string' || !tabId.trim()) throw new TypeError('tabId must be a non-empty string');
    const state = {
      tabId,
      documentId: initial && typeof initial.documentId === 'number' ? initial.documentId : undefined,
      url:
        initial && typeof initial.url === 'string'
          ? initial.url
          : __tabUrls.has(tabId)
            ? __tabUrls.get(tabId)
            : '',
      openedTabs: __freezeOpenedTabs(initial && initial.openedTabs),
    };
    const track = (res) => {
      if (!res || typeof res !== 'object') return res;
      if (typeof res.documentId === 'number') state.documentId = res.documentId;
      if (typeof res.url === 'string') {
        state.url = res.url;
        __tabUrls.set(state.tabId, res.url);
      } else if (res.tab && typeof res.tab.url === 'string') {
        state.url = res.tab.url;
        __tabUrls.set(state.tabId, res.tab.url);
      }
      if (Array.isArray(res.openedTabs)) {
        state.openedTabs = __freezeOpenedTabs(res.openedTabs);
        for (const tab of state.openedTabs) __tabUrls.set(tab.tabId, tab.url);
      }
      return res;
    };
    const ensureDoc = async () => {
      if (typeof state.documentId === 'number') return state.documentId;
      const snap = await page.snapshot();
      if (typeof state.documentId !== 'number') {
        throw new Error('Could not resolve documentId for tab ' + state.tabId);
      }
      return state.documentId;
    };
    const page = {
      get tabId() {
        return state.tabId;
      },
      get documentId() {
        return state.documentId;
      },
      get url() {
        return state.url;
      },
      get openedTabs() {
        return state.openedTabs;
      },
      async snapshot(opts) {
        const merged =
          opts && typeof opts === 'object'
            ? { format: 'tree', scope: 'viewport', ...opts }
            : { format: 'tree', scope: 'viewport' };
        return track(await __call('browser.read', [state.tabId, merged]));
      },
      async article(opts) {
        const merged = opts && typeof opts === 'object' ? { ...opts, mode: 'article' } : { mode: 'article' };
        return track(await __call('browser.read', [state.tabId, merged]));
      },
      async query(target, opts) {
        const args = opts === undefined ? [state.tabId, target] : [state.tabId, target, opts];
        return track(await __call('browser.query', args));
      },
      async extract(spec) {
        return track(await __call('browser.extract', [state.tabId, spec]));
      },
      async screenshot(opts) {
        const args = opts === undefined ? [state.tabId] : [state.tabId, opts];
        return await __call('browser.screenshot', args);
      },
      async console(query) {
        const args = query === undefined ? [state.tabId] : [state.tabId, query];
        return await __call('browser.console.list', args);
      },
      async network(query) {
        const args = query === undefined ? [state.tabId] : [state.tabId, query];
        return await __call('browser.network.list', args);
      },
      async click(target, opts) {
        const docId = await ensureDoc();
        const args = opts === undefined ? [state.tabId, docId, target] : [state.tabId, docId, target, opts];
        return track(await __call('browser.click', args));
      },
      async dblclick(target, opts) {
        const docId = await ensureDoc();
        const args = opts === undefined ? [state.tabId, docId, target] : [state.tabId, docId, target, opts];
        return track(await __call('browser.dblclick', args));
      },
      async hover(target, opts) {
        const docId = await ensureDoc();
        const args = opts === undefined ? [state.tabId, docId, target] : [state.tabId, docId, target, opts];
        return track(await __call('browser.hover', args));
      },
      async drag(from, to) {
        const docId = await ensureDoc();
        return track(await __call('browser.drag', [state.tabId, docId, from, to]));
      },
      async fill(target, text, opts) {
        const docId = await ensureDoc();
        const args = opts === undefined ? [state.tabId, docId, target, text] : [state.tabId, docId, target, text, opts];
        return track(await __call('browser.input', args));
      },
      async paste(target, textOrPayload, opts) {
        const docId = await ensureDoc();
        const payload = typeof textOrPayload === 'string' ? { text: textOrPayload } : textOrPayload;
        const args =
          opts === undefined
            ? [state.tabId, docId, target ?? null, payload]
            : [state.tabId, docId, target ?? null, payload, opts];
        return track(await __call('browser.paste', args));
      },
      async press(key, opts) {
        const docId = await ensureDoc();
        let target = null;
        let rest;
        if (opts && typeof opts === 'object') {
          const { target: nextTarget, ...others } = opts;
          target = nextTarget ?? null;
          if (Object.keys(others).length > 0) rest = others;
        }
        const args = rest === undefined ? [state.tabId, docId, target, key] : [state.tabId, docId, target, key, rest];
        return track(await __call('browser.press', args));
      },
      async select(target, selection, opts) {
        const docId = await ensureDoc();
        const args =
          opts === undefined
            ? [state.tabId, docId, target, selection]
            : [state.tabId, docId, target, selection, opts];
        return track(await __call('browser.select', args));
      },
      async scroll(input) {
        const docId = await ensureDoc();
        return track(await __call('browser.scroll', [state.tabId, docId, input]));
      },
      async scrollIntoView(target, opts) {
        const docId = await ensureDoc();
        const args = opts === undefined ? [state.tabId, docId, target] : [state.tabId, docId, target, opts];
        return track(await __call('browser.scrollIntoView', args));
      },
      async closeOverlay(overlayId, opts) {
        const docId = await ensureDoc();
        const args = opts === undefined ? [state.tabId, docId, overlayId] : [state.tabId, docId, overlayId, opts];
        return track(await __call('browser.closeOverlay', args));
      },
      async dialog(action, promptText) {
        const args = promptText === undefined ? [state.tabId, action] : [state.tabId, action, promptText];
        return track(await __call('browser.dialog', args));
      },
      async upload(target, paths) {
        const docId = await ensureDoc();
        return track(await __call('browser.upload', [state.tabId, docId, target, paths]));
      },
      async goto(url, opts) {
        const args = opts === undefined ? [state.tabId, url] : [state.tabId, url, opts];
        return track(await __call('browser.navigate', args));
      },
      async back(opts) {
        const args = opts === undefined ? [state.tabId] : [state.tabId, opts];
        return track(await __call('browser.back', args));
      },
      async forward(opts) {
        const args = opts === undefined ? [state.tabId] : [state.tabId, opts];
        return track(await __call('browser.forward', args));
      },
      async reload(opts) {
        const args = opts === undefined ? [state.tabId] : [state.tabId, opts];
        return track(await __call('browser.reload', args));
      },
      async waitFor(condition, timeoutMs) {
        const spec =
          timeoutMs === undefined
            ? condition
            : condition && typeof condition === 'object' && 'condition' in condition
              ? { ...condition, timeoutMs }
              : { condition, timeoutMs };
        return track(await __call('browser.waitFor', [state.tabId, spec]));
      },
      async waitForURL(pattern, timeoutMs, match) {
        const spec = { kind: 'url', url: pattern };
        if (match !== undefined) spec.match = match;
        if (timeoutMs !== undefined) spec.timeoutMs = timeoutMs;
        return track(await __call('browser.waitFor', [state.tabId, spec]));
      },
      async waitForSelector(target, stateName, timeoutMs) {
        const spec = { kind: 'selector', target, state: stateName === undefined ? 'visible' : stateName };
        if (timeoutMs !== undefined) spec.timeoutMs = timeoutMs;
        return track(await __call('browser.waitFor', [state.tabId, spec]));
      },
      async evaluate(expression, arg) {
        const docId = await ensureDoc();
        const args = arg === undefined ? [state.tabId, docId, expression] : [state.tabId, docId, expression, arg];
        return track(await __call('browser.evaluate', args));
      },
      async fetch(url, opts) {
        const docId = await ensureDoc();
        const args = opts === undefined ? [state.tabId, docId, url] : [state.tabId, docId, url, opts];
        return await __call('browser.fetch', args);
      },
      async handOff(reason, actionHint, resumeHint) {
        const payload = { reason };
        if (actionHint !== undefined) payload.actionHint = actionHint;
        if (resumeHint !== undefined) payload.resumeHint = resumeHint;
        return await __call('browser.handOff', [state.tabId, payload]);
      },
    };
    return Object.freeze(page);
  };
  return Object.freeze({
    async list() {
      const list = await __call('browser.list', []);
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item && typeof item.tabId === 'string' && typeof item.url === 'string') {
            __tabUrls.set(item.tabId, item.url);
          }
        }
      }
      return list;
    },
    async open(url, opts) {
      const args = opts === undefined ? [url] : [url, opts];
      const receipt = await __call('browser.open', args);
      if (!receipt || typeof receipt.tabId !== 'string') {
        throw new Error('browser.open did not return a tabId');
      }
      if (typeof receipt.url === 'string') __tabUrls.set(receipt.tabId, receipt.url);
      return __createPage(receipt.tabId, receipt);
    },
    async use(tabId) {
      if (typeof tabId !== 'string' || !tabId.trim()) throw new TypeError('tabId must be a non-empty string');
      return __createPage(tabId);
    },
    async cleanup(opts) {
      if (opts && typeof opts === 'object') {
        const keepTabIds = Array.isArray(opts.keep)
          ? opts.keep
          : Array.isArray(opts.keepTabIds)
            ? opts.keepTabIds
            : undefined;
        return await __call('browser.cleanup', keepTabIds ? [{ keepTabIds }] : []);
      }
      return await __call('browser.cleanup', []);
    },
  });
})()`

const wrappedPrefix = `const browser = ${browserRunPrelude};\nreturn await (async () => {\n`
const userCodeLineOffset = wrappedPrefix.split('\n').length - 1

function adjustScriptStack(stack: string | undefined): string | undefined {
  if (!stack) return undefined
  return stack.replace(/codemode\.js:(\d+)(:\d+)?/g, (_match, rawLine: string, col?: string) => {
    const line = Number(rawLine)
    const adjusted = line > userCodeLineOffset ? line - userCodeLineOffset : line
    return `browser_run.js:${adjusted}${col ?? ''}`
  })
}

function normalizeImageResult(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value
  const record = value as {
    type?: string
    data?: string
    mimeType?: string
    dataUrl?: string
    meta?: unknown
  }
  const match = typeof record.dataUrl === 'string' ? dataUrlImagePattern.exec(record.dataUrl) : null
  const mimeType = match?.[1] ?? record.mimeType
  const data = match?.[2] ?? (record.type === 'image' ? record.data : undefined)
  if (!data || !mimeType || !validImageMimePattern.test(mimeType)) {
    if (record.type === 'image' || (typeof record.dataUrl === 'string' && record.dataUrl.startsWith('data:image/'))) {
      return {
        kind: 'unsupported',
        reason: 'image-format',
        mimeType:
          mimeType ??
          (typeof record.dataUrl === 'string' ? record.dataUrl.slice(5, record.dataUrl.indexOf(';')) : undefined),
      }
    }
    return value
  }
  if (!base64Pattern.test(data) || Buffer.byteLength(data, 'base64') > browserRunMaxImageBytes) {
    throw new Error('截图无效或超过 8 MiB 限制')
  }
  const meta = record.meta && typeof record.meta === 'object' ? record.meta : undefined
  return meta ? { type: 'image', data, mimeType, meta } : { type: 'image', data, mimeType }
}

function sliceUtf8Head(text: string, maxBytes: number): string {
  if (maxBytes <= 0 || !text) return ''
  let bytes = 0
  let index = 0
  while (index < text.length) {
    const codePoint = text.codePointAt(index)!
    const step = codePoint > 0xffff ? 2 : 1
    const charBytes = Buffer.byteLength(text.slice(index, index + step), 'utf8')
    if (bytes + charBytes > maxBytes) break
    bytes += charBytes
    index += step
  }
  return text.slice(0, index)
}

function sliceUtf8Tail(text: string, maxBytes: number): string {
  if (maxBytes <= 0 || !text) return ''
  let bytes = 0
  let index = text.length
  while (index > 0) {
    const prev = index - 1
    const code = text.charCodeAt(prev)
    const start = code >= 0xdc00 && code <= 0xdfff && prev > 0 ? prev - 1 : prev
    const charBytes = Buffer.byteLength(text.slice(start, index), 'utf8')
    if (bytes + charBytes > maxBytes) break
    bytes += charBytes
    index = start
  }
  return text.slice(index)
}

function formatBoundedText(body: string, footer: string): { text: string; truncated: boolean } {
  const footerBytes = Buffer.byteLength(footer, 'utf8')
  const separator = body ? '\n\n' : ''
  const full = `${body}${separator}${footer}`
  if (Buffer.byteLength(full, 'utf8') <= systemReadTextByteLimit) {
    return { text: full, truncated: false }
  }
  const availableForBody = systemReadTextByteLimit - footerBytes - 2
  if (availableForBody <= 128) {
    return { text: sliceUtf8Head(footer, systemReadTextByteLimit), truncated: true }
  }
  const markerTemplate = (omitted: number) => `\n... [truncated: true, omitted ${omitted} bytes] ...\n`
  const markerReserve = Buffer.byteLength(markerTemplate(Buffer.byteLength(body, 'utf8')), 'utf8')
  const keepBudget = Math.max(0, availableForBody - markerReserve)
  const headBudget = Math.floor(keepBudget * 0.65)
  const tailBudget = Math.max(0, keepBudget - headBudget)
  const head = sliceUtf8Head(body, headBudget)
  const tail = sliceUtf8Tail(body, tailBudget)
  const omitted = Math.max(
    0,
    Buffer.byteLength(body, 'utf8') - Buffer.byteLength(head, 'utf8') - Buffer.byteLength(tail, 'utf8'),
  )
  return {
    text: `${head}${markerTemplate(omitted)}${tail}\n\n${footer}`,
    truncated: true,
  }
}

function collectOutputs(items: CodemodeOutputItem[]): {
  texts: string[]
  images: Array<{ type: 'image'; data: string; mimeType: string }>
  droppedImages: number
} {
  const texts: string[] = []
  const images: Array<{ type: 'image'; data: string; mimeType: string }> = []
  let droppedImages = 0
  for (const item of items) {
    if (item.type === 'text') {
      texts.push(item.text)
      continue
    }
    if (
      images.length >= browserRunMaxImages ||
      !validImageMimePattern.test(item.mimeType) ||
      !base64Pattern.test(item.data) ||
      Buffer.byteLength(item.data, 'base64') > browserRunMaxImageBytes
    ) {
      droppedImages += 1
      continue
    }
    images.push({ type: 'image', data: item.data, mimeType: item.mimeType })
  }
  return { texts, images, droppedImages }
}

type TerminationState =
  | { kind: 'handed-off'; info: unknown }
  | { kind: 'user-takeover'; message: string }
  | { kind: 'user-abort'; message: string }
  | { kind: 'op-limit' }
  | undefined

export function createBrowserRunTool(options: {
  request: (input: SystemToolRequest, signal?: AbortSignal) => Promise<unknown>
  capability: () => BrowserClientCapability
  taskMode: () => TaskMode
  accessMode: () => PermissionPreset
}): InlineExtension {
  let running = false
  return {
    name: 'pi-meme-browser-run',
    factory: (pi) => {
      pi.registerTool({
        name: browserRunToolName,
        label: '运行浏览器脚本',
        description:
          'Run an async JavaScript workflow against the built-in Desktop browser in an isolated QuickJS-WASM sandbox (browser/page API, text(), image(), exit(), return). Requires an interactive Desktop browser client (asks for approval under review/auto, runs directly under turbo); call enable_browser({topic:"script"}) for full API docs. Limits: 128 MiB memory, 90s default timeout (max 180s), 40 browser ops, max 1 running script per session.',
        exposure: 'model-only',
        defaultActive: false,
        parameters: {
          type: 'object',
          properties: {
            toolSummary: {
              type: 'string',
              description:
                '简短动宾短语概括浏览器操作目的（如「检索脚手架仓库」「填写登录表单」），不加句号、不加「正在/已」前缀。',
            },
            code: {
              type: 'string',
              description: 'Async JavaScript body using browser/page globals, text(), image(), exit(), and return.',
            },
            timeoutMs: {
              type: 'integer',
              minimum: 1000,
              maximum: browserRunMaxTimeoutMs,
              description: 'Optional execution timeout in ms (default 90000, max 180000).',
            },
          },
          required: ['code'],
          additionalProperties: false,
        } as ToolDefinition['parameters'],
        execute: async (callId, parameters, signal) => {
          if (!isBuiltinAgentToolAllowed(browserRunToolName, options.accessMode())) {
            throw new Error('当前权限不允许执行 browser_run')
          }
          if (options.capability() !== 'interactive') {
            throw new Error('browser_run 需要支持交互的内置浏览器客户端')
          }
          const input = parameters as { code?: unknown; timeoutMs?: unknown }
          if (typeof input.code !== 'string' || !input.code.trim()) {
            throw new Error('browser_run 的 code 必须为非空字符串')
          }
          if (input.code.length > browserRunMaxCodeChars) {
            throw new Error(`browser_run 的 code 超过 ${browserRunMaxCodeChars} 字符限制`)
          }
          const timeoutMs =
            typeof input.timeoutMs === 'number' && Number.isFinite(input.timeoutMs)
              ? Math.min(browserRunMaxTimeoutMs, Math.max(1000, Math.floor(input.timeoutMs)))
              : browserRunDefaultTimeoutMs
          if (running) {
            throw new Error('当前会话已有 browser_run 脚本正在执行，请等待完成或取消后重试')
          }

          running = true
          const startedAt = Date.now()
          const scriptAbort = new AbortController()
          const onOuterAbort = () => {
            if (!scriptAbort.signal.aborted) {
              scriptAbort.abort(signal?.reason instanceof Error ? signal.reason : new Error('Execution aborted'))
            }
          }
          if (signal?.aborted) onOuterAbort()
          else signal?.addEventListener('abort', onOuterAbort, { once: true })

          let opCount = 0
          let latestWorkspaceSummary: unknown
          let termination: TerminationState
          const sandbox = new CodemodeSandbox({
            wasm: loadQuickJSWasm(getQuickJSWasmPath()),
            workerUrl: getCodemodeWorkerSpecifier(),
            memoryLimitBytes: browserRunMemoryLimitBytes,
            timeoutMs,
            globals: [
              {
                name: '__browserOp',
                spread: true,
                execute: async (rawArgs) => {
                  const argsList = Array.isArray(rawArgs) ? rawArgs : []
                  const operation = argsList[0]
                  const opArgs = argsList[1] === undefined ? [] : argsList[1]
                  if (typeof operation !== 'string' || !operation.startsWith('browser.')) {
                    throw new Error(`browser_run 仅允许调用 browser.* 操作，收到：${String(operation)}`)
                  }
                  if (!Array.isArray(opArgs)) {
                    throw new TypeError(`${operation} 的参数必须为数组`)
                  }
                  if (scriptAbort.signal.aborted) {
                    throw new Error('浏览器脚本已中止')
                  }
                  if (opCount >= browserRunMaxOps) {
                    termination = { kind: 'op-limit' }
                    scriptAbort.abort(new Error(`已超过单脚本最大浏览器操作次数限制（${browserRunMaxOps} 次）`))
                    throw new Error(`已超过单脚本最大浏览器操作次数限制（${browserRunMaxOps} 次）`)
                  }
                  opCount += 1
                  const write = !readOnlyBrowserOperations.has(operation)
                  let result: unknown
                  try {
                    result = await options.request(
                      { operation, args: opArgs, write, callId: `${callId}:op${opCount}` },
                      scriptAbort.signal,
                    )
                  } catch (cause) {
                    if (cause instanceof SystemReadError && cause.code === 'cancelled') {
                      const reason = cause.details?.reason
                      if (reason === 'user-takeover') {
                        termination = { kind: 'user-takeover', message: cause.message }
                        scriptAbort.abort(new Error(cause.message))
                        throw cause
                      }
                      if (reason === 'user-abort' || reason === 'user-aborted') {
                        termination = { kind: 'user-abort', message: cause.message }
                        scriptAbort.abort(new Error(cause.message))
                        throw cause
                      }
                    }
                    throw cause
                  }
                  if (result && typeof result === 'object' && 'workspaceSummary' in result) {
                    const summary = (result as { workspaceSummary?: unknown }).workspaceSummary
                    if (Array.isArray(summary)) latestWorkspaceSummary = summary
                  }
                  if (operation === 'browser.handOff') {
                    // 在结果返回 QuickJS VM 之前立即强杀 Worker，封死脚本 try/catch 继续发起动作的可能。
                    termination = { kind: 'handed-off', info: result }
                    scriptAbort.abort(new Error('已调用 page.handOff()，脚本已中止'))
                    return result
                  }
                  if (operation === 'browser.screenshot') {
                    return normalizeImageResult(result)
                  }
                  return result
                },
              },
            ],
          })

          try {
            const wrappedCode = `${wrappedPrefix}${input.code}\n})();`
            const outcome = await sandbox.execute(wrappedCode, { signal: scriptAbort.signal, timeoutMs })
            const durationMs = Date.now() - startedAt
            const { texts, images, droppedImages } = collectOutputs(outcome.output)
            const bodyParts = [...texts]
            if (outcome.ok && outcome.value !== undefined) {
              try {
                bodyParts.push(JSON.stringify(outcome.value))
              } catch {
                bodyParts.push(String(outcome.value))
              }
            }
            const status = termination
              ? termination.kind
              : outcome.ok
                ? 'ok'
                : outcome.error.kind === 'timeout'
                  ? 'timeout'
                  : outcome.error.kind === 'aborted'
                    ? 'aborted'
                    : 'error'
            const isError = status !== 'ok' && status !== 'handed-off'
            const summary: Record<string, unknown> = {
              status,
              ops: opCount,
              maxOps: browserRunMaxOps,
              durationMs,
            }
            if (droppedImages > 0) summary.droppedImages = droppedImages
            if (termination?.kind === 'handed-off') summary.handoff = termination.info
            if (termination?.kind === 'user-takeover' || termination?.kind === 'user-abort') {
              summary.error = { code: 'cancelled', reason: termination.kind, message: termination.message }
            } else if (termination?.kind === 'op-limit') {
              summary.error = {
                code: 'op-limit',
                message: `已超过单脚本最大浏览器操作次数限制（${browserRunMaxOps} 次）`,
              }
            } else if (!outcome.ok) {
              summary.error = {
                kind: outcome.error.kind,
                name: outcome.error.name,
                message: outcome.error.message,
                stack: adjustScriptStack(outcome.error.stack),
              }
            }
            if (latestWorkspaceSummary !== undefined) summary.workspaceSummary = latestWorkspaceSummary
            const footer = JSON.stringify(summary)
            const bounded = formatBoundedText(bodyParts.join('\n'), footer)
            const content: AgentToolResult['content'] = [...images, { type: 'text', text: bounded.text }]
            return {
              content,
              details: {
                status,
                ops: opCount,
                durationMs,
                truncated: bounded.truncated,
                imageCount: images.length,
                droppedImages,
              },
              ...(isError ? { isError: true } : {}),
            }
          } finally {
            signal?.removeEventListener('abort', onOuterAbort)
            await sandbox.close().catch(() => undefined)
            running = false
          }
        },
      })
    },
  }
}
