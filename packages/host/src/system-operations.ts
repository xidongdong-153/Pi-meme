import {
  browserAgentOperations,
  browserNavigateInputSchema,
  browserOpenInputSchema,
  browserScreenshotInputSchema,
  browserScreenshotParameters,
  browserWaitInputSchemaForArgs,
  normalizeBrowserWaitOptions,
} from '@pi-meme/contracts/browser-agent'
import { computerOperations } from '@pi-meme/contracts/computer-use'
import type { HostApi, ProjectRef, SessionRef, WorkspaceRef, MutationOptions } from '@pi-meme/contracts/app-host'
import {
  systemCapabilitiesParameters,
  systemCapabilityFields,
  systemDescribeLimit,
  systemToolResultSchema,
  type SystemOperation,
  type SystemToolRequest,
  type SystemOperationAvailability,
} from '@pi-meme/contracts/system-tools'
import type { SwarmBoardInput, SwarmManageInput, SwarmPostInput, SwarmWorkerInvocation } from '@pi-meme/contracts/swarm'
import {
  readInteger,
  readPage,
  readRecord,
  readString,
  SystemReadError,
  systemReadPageLimit,
  systemReadTextByteLimit,
  validateReadArguments,
} from '@pi-meme/contracts/system-read'
import { systemClientReadDefinitions } from '@pi-meme/contracts/system-client-reads'
import {
  visualizationClientOperationDefinitions,
  validateVisualizationRef,
  validateVisualizationState,
} from '@pi-meme/contracts/visualize'
import { systemSessionReadDefinitions } from './session-read-operations'
import { systemSettingsReadDefinitions } from './system-settings-reads'
import { systemResourceReadDefinitions } from './system-resource-reads'
import { projectAuditOperation } from './project-audit'
import type { SystemReadResults } from './system-read-results'
import { systemReadInputSchema } from './system-read-schemas'
import type { TerminalService } from './terminal-service'

const capabilitiesDescribeExamples = [
  '["browser.waitFor",{"format":"summary"}]',
  '[["browser.batch","browser.click","browser.hover"],{"format":"summary"}]',
  '["browser.batch",{"format":"schema"}]',
]

type CapabilityDescriptionFormat = 'summary' | 'schema'

const browserWaitUsage = {
  forms: {
    standalone: '[tabId,{kind,...,timeoutMs?}]',
    actionOptions: '{waitFor:{kind,...,timeoutMs?},readAfter?}',
    batchStep: '{op:"waitFor",condition,timeoutMs?}',
    wrapped: '{condition,timeoutMs?} 也可用于独立等待和操作选项',
  },
  examples: {
    standalone: ['tab-1', { kind: 'text', text: '文稿详情', state: 'visible', timeoutMs: 5000 }],
    action: {
      operation: 'browser.click',
      args: [
        'tab-1',
        123,
        { role: 'link', name: '文稿' },
        {
          waitFor: { kind: 'selector', target: { css: 'main article' }, state: 'attached', timeoutMs: 5000 },
          readAfter: { format: 'tree' },
        },
      ],
    },
    batchStep: { op: 'waitFor', condition: { kind: 'text', text: '文稿详情', state: 'visible' }, timeoutMs: 5000 },
  },
  urlMatch: {
    path: '默认比较 origin（协议、主机和端口）及路径，忽略查询参数和片段。',
    exact: '比较完整 URL，包括查询参数和片段。',
  },
  conditions: [
    '{kind:"url",url,match?:"path"|"exact"}',
    '{kind:"selector",target,state:"visible"|"hidden"|"inViewport"|"attached"|"detached",documentId?}',
    '{kind:"element",role,name,state:"visible"|"hidden"|"inViewport",documentId?}',
    '{kind:"text",text,state:"visible"|"hidden"|"inViewport",documentId?}',
    '{kind:"ready"}',
    '{kind:"loadState",state:"domcontentloaded"|"load"}',
    '{kind:"domStable",quietMs?}',
    '{kind:"networkIdle",idleMs?}',
    '{kind:"download",since?}',
  ],
  guidance: [
    '等待新页面的目标时，可省略 documentId 并使用 CSS、角色或文字。',
    'visible 允许首屏外已渲染的目标，inViewport 检查目标是否进入视口，attached 检查 DOM 是否挂载。ready 观察主文档加载。',
    'readAfter 默认短暂等待页面稳定，可传 {settle:false} 略过。异步结果优先等待明确的元素、文字或网址。',
    '查看独立等待的 status 或操作回执的 wait.status。matched 表示条件已满足。操作内等待超时后先阅读当前页面，再判断下一步。',
  ],
}

const browserBatchUsage = {
  wait: browserWaitUsage,
  steps: [
    '{op:"click",target,options?}',
    '{op:"hover"|"dblclick",target}',
    '{op:"drag",from,to}',
    '{op:"input",target,text,mode?}',
    '{op:"paste",target?,text,html?}',
    '{op:"press",target?,key}',
    '{op:"select",target,selection}',
    '{op:"scroll",delta?,deltaX?,deltaY?,target?,to?}',
    '{op:"scrollIntoView",target,options?}',
    '{op:"closeOverlay",overlayId,options?}',
    browserWaitUsage.forms.batchStep,
    '{op:"navigate",url}',
    '{op:"back"|"forward"|"reload"}',
    '{op:"dialog",action:"accept"|"dismiss",promptText?}',
  ],
  execution: [
    '页面意外切换后，可用匹配成功的 waitFor 或导航步骤确认新文档，再继续点击、输入和滚动。click.options.waitFor 匹配成功也能确认新文档。',
    '等待超时和步骤报错默认停止。stopOnError:false 允许跳过可继续的失败，后续步骤仍检查文档。等待中断或用户接管会停止。遇到待处理的原生弹窗，下一步需要是 dialog。',
    'readAfter 可在最后返回当前页快照。results 含逐步结果，未继续时查看 stoppedReason。',
  ],
}

const computerSnapshotUsage = {
  forms: {
    byWindowId: '[app,windowId]',
    withOptions:
      '[app,{windowId?,query?,since?,includeScreenshot?,maxElements?,maxDepth?,maxImageDimension?,timeoutMs?,treeFormat?}]',
  },
  options: {
    query: '不区分大小写的子串过滤（支持 a|b），大窗口优先使用以减少控件数量',
    since: '传 "latest" 或上次 snapshot_id，仅返回增删改（+ / ~ / -）或 no_change',
    treeFormat: '"markdown"（默认，最省 token）| "elements" | "both"（体积约翻倍）',
    includeScreenshot: '设为 true 时同时返回窗口截图与结构化快照 meta',
    limits: 'maxElements: 1..2000，maxDepth: 1..64，maxImageDimension: 0..4096，timeoutMs: 100..30000',
  },
  coordinates: {
    windowBounds: '桌面逻辑坐标（screen points，与 computer.windows.bounds / computer.windowFrame 一致）',
    elementFrame: 'elements[].frame 为无障碍原始框（滚动区可能超出视口或为文档坐标）',
    screenshotPixels: 'click / drag / scroll 像素坐标必须使用最近一次窗口截图像素（window-screenshot-pixels）',
  },
  tokenLifecycle:
    '同一窗口重新 snapshot 会作废该窗口旧 element_token；computer.screenshot 与 computer.verify 不会作废已有 element_token。',
  examples: [
    ['Finder', { query: '下载', maxElements: 80 }],
    ['Finder', { windowId: '123', since: 'latest', includeScreenshot: true }],
  ],
  guidance: [
    'computer.* 同一时刻仅允许串行单次调用，禁止并发发出。',
    '读取返回的 element_token（如 s0000002a:11）用于 computer.click / computer.setValue。',
    'truncated:true 时请加 query 或调小 maxElements / maxDepth 后重读。',
  ],
}

const computerVerifyUsage = {
  forms: {
    standalone: '[app,windowId,expect,{timeoutMs?,stableSamples?,includeScreenshot?}?]',
  },
  predicates: {
    window: '{titleContains?,titleEquals?,focused?,minimized?,visible?}',
    element: '{role?,labelContains?,labelEquals?,valueContains?,valueEquals?,enabled?,selected?,exists?}',
  },
  bounds: {
    expect: '1..8 条断言（逻辑与），每条需包含 window 或 element',
    native:
      '原生 fast-path（仅 element role/labelContains/valueEquals/enabled/selected/exists:true 或空 window）上限 timeoutMs: 0..10000（默认 5000）、stableSamples: 1..5（默认 2）',
    extended:
      '扩展断言（titleContains/titleEquals/focused/minimized/visible/labelEquals/valueContains/exists:false）上限 timeoutMs: 0..30000、stableSamples: 1..10',
  },
  examples: [
    [
      'TextEdit',
      '123',
      [{ window: { visible: true, titleContains: '未命名' } }],
      { timeoutMs: 5000, stableSamples: 2 },
    ],
    [
      'TextEdit',
      '123',
      [{ element: { role: 'button', labelContains: '保存', enabled: true } }],
      { includeScreenshot: true },
    ],
  ],
  guidance: [
    'role 匹配不区分大小写且兼容可选 AX 前缀（如 textArea 与 AXTextArea 等价），建议优先取 snapshot 中的实际 role。',
    '扩展轮询走独立只读会话，不会作废主会话的 element_token 或 since:"latest" 基线。',
    'status 返回 passed / failed / unknown / timed_out；传 includeScreenshot:true 可同时返回截图与校验结果 meta。',
    '操作返回 delivery_uncertain 或 retry:unsafe 时，优先用 verify 或 snapshot 回读确认状态。',
  ],
}

const computerBatchUsage = {
  forms: {
    standalone: '[app,windowId,steps,{observe?}?]',
  },
  steps: [
    '{tool:"click",args:{ref,button?,count?:1..3,delivery?}}',
    '{tool:"click",args:{x,y,captureId?,button?,count?:1..3,delivery?}}',
    '{tool:"setValue",args:{ref,text}}',
    '{tool:"type",args:{text}}',
    '{tool:"press",args:{key,modifiers?,focus?}}',
    '{tool:"scroll",args:{direction:"up"|"down"|"left"|"right",x?,y?,amount?:1..50,by?:"line"|"page",delivery?}}',
    '{tool:"drag",args:{from:{x,y},to:{x,y},button?,durationMs?:1..10000,steps?:1..200,modifiers?}}',
    '{tool:"menu",args:{path:string[],delivery?}}',
    '{tool:"windowFrame",args:{x,y,width,height}}',
  ],
  examples: [
    [
      'TextEdit',
      '123',
      [
        { tool: 'click', args: { ref: 's0000002a:11' } },
        { tool: 'setValue', args: { ref: 's0000002a:14', text: 'Hello' } },
        { tool: 'press', args: { key: 'Return' } },
      ],
      { observe: true },
    ],
  ],
  execution: [
    '必须通过 system_write 调用，且与其它 computer.* 操作严格串行（同一时刻仅允许一次调用）。',
    '若步骤中含 click/scroll/drag 的像素坐标，需使用最近一次窗口截图像素坐标（window-screenshot-pixels）；windowFrame 使用桌面逻辑坐标。',
    '按顺序执行（最多 20 步），遇错即停并返回 completed/total、已完成 steps 与失败 error.stepIndex/tool/code/details。',
    '默认在全部步骤成功后采集 since:"latest" 增量快照（observation）；若后置快照超出预算，会返回 observationTruncated:true 与 truncationHint。',
  ],
}

const operationUsage = new Map<string, object>([
  ['browser.waitFor', browserWaitUsage],
  ['browser.batch', browserBatchUsage],
  ['computer.snapshot', computerSnapshotUsage],
  ['computer.verify', computerVerifyUsage],
  ['computer.batch', computerBatchUsage],
])

function capabilityGuidance(definitions: readonly Pick<SystemOperation, 'name' | 'domain' | 'group'>[]) {
  const domain = definitions[0]?.domain
  if (!domain || !definitions.every((entry) => entry.domain === domain)) return
  let guidance: string[]
  if (domain === 'browser' && definitions.some((entry) => entry.group === 'page')) {
    guidance = [
      '仅能访问当前会话的协作网页。首次写入网页时自动创建本轮任务，browser.taskStatus 查看状态和临时标签。browser.open 在后台打开，需要展示时用 browser.activate。',
      '遇登录、验证码、2FA 或权限确认，先提示用户，再用 browser.handOff 等待交还。人工接管时本机整个协作档案暂停浏览器工具，仍可查本轮状态或等待原页交还。全部交还后重新读取，勿重放旧动作。',
      '正常结束默认保留最后的结果页。要保留多个临时页，用 browser.finishTask 指定 keepTabIds。停止或结束后本轮不得重新接管。',
      '用 browser.list 定位 tabId。browser.read 交互时传 {format:"tree"}，阅读文章传 {mode:"article",maxChars:6000}，保持选项用 cursor 续读。',
      '用当前文档的 elementId、{role}、{css} 或 {text} 定位，歧义时加 within。非交互节点用 browser.query 传 {interactiveOnly:false}，批量提取用 browser.extract。',
      '遇遮挡先看 error.details.blocker，用 browser.scrollIntoView 居中目标，或用 browser.closeOverlay 关闭 overlays 中的指定弹层并核对状态。',
      'readAfter 默认短暂等待页面稳定。异步结果用 waitFor 等待，换页后须确认新文档，等待条件和批处理步骤见速查。',
    ]
  } else if (domain === 'computer') {
    guidance = [
      '先用 computer.apps 和 computer.windows 定位应用与窗口 ID。优先用 computer.snapshot 的 element_token 点击或设值。可对 snapshot 或 verify 传 includeScreenshot:true。',
      computerSnapshotUsage.tokenLifecycle,
      'windowFrame 使用 windows.bounds 的桌面逻辑坐标。click、drag、scroll 的像素坐标取自最近一次窗口截图的 meta.width × meta.height。窗口缩放后重拍，勿直接套用 elements[].frame。',
      '应用菜单优先用 computer.menu，多个已知步骤用 computer.batch。默认 background，仅在 background_unavailable 且任务允许激活窗口时显式传 delivery:"foreground"。',
      'effect:"unverifiable" 仅表示已投递。遇 delivery_uncertain、retry:unsafe 或关键写入时，根据 hint 和 nextCall 用 snapshot({since:"latest"})、verify 或 screenshot 核实，勿盲目重放。',
    ]
  } else return
  const names = definitions.filter(({ name }) => operationUsage.has(name)).map(({ name }) => name)
  if (names.length) guidance.push(`用 capabilities.describe 的 {format:"summary"} 速查 ${names.join('、')}。`)
  return guidance
}

export type SystemOperationContext = {
  api: HostApi
  session: SessionRef
  terminal: TerminalService
  canWrite: boolean
  identity: string
  swarm?: (request: SwarmWorkerInvocation) => Promise<unknown>
  results: SystemReadResults
  clientAvailable: (operation: string) => boolean
  clientUnavailableReason?: () => 'not-supported' | 'disconnected'
  client: (operation: string, args: unknown[]) => Promise<unknown>
  read: (operation: string, args: unknown[]) => Promise<unknown>
  write: (operation: string, args: unknown[]) => Promise<unknown>
  browserFiles?: {
    prepareUpload: (paths: string[]) => Promise<Array<{ name: string; dataBase64: string; size: number }>>
    saveDownload: (relativePath: string, dataBase64: string) => Promise<{ savedPath: string; size: number }>
  }
}

/** 内置能力只在此显式登记；不接受 Agent 提供的 RPC 名称或对象路径。 */
export function createSystemOperations(context: SystemOperationContext) {
  const operations = new Map<
    string,
    { definition: SystemOperation; run: (args: unknown[], mutation: MutationOptions) => unknown }
  >()
  const register = (
    name: string,
    description: string,
    parameters: string,
    write: boolean,
    scope: SystemOperation['scope'],
    run: (args: unknown[], mutation: MutationOptions) => unknown,
    examples?: string[],
  ) => {
    if (operations.has(name)) throw new Error(`重复的内置操作：${name}`)
    operations.set(name, {
      definition: {
        name,
        description,
        parameters,
        write,
        scope,
        domain: name.split('.')[0],
        ...(examples ? { examples } : {}),
        ...(!write ? { inputSchema: systemReadInputSchema(name) } : {}),
      },
      run,
    })
  }
  const { api } = context
  const session: SessionRef = { hostId: context.session.hostId, sessionId: context.session.sessionId }
  const target = (value: unknown) => {
    if (value === undefined || value === null) return session
    if (
      typeof value !== 'object' ||
      !('hostId' in value) ||
      value.hostId !== session.hostId ||
      !('sessionId' in value) ||
      typeof value.sessionId !== 'string'
    )
      throw new SystemReadError('invalid-input', '会话目标无效')
    return value as SessionRef
  }
  const projectTarget = (value: unknown): ProjectRef => {
    if (
      !value ||
      typeof value !== 'object' ||
      !('hostId' in value) ||
      value.hostId !== session.hostId ||
      !('projectId' in value) ||
      typeof value.projectId !== 'string' ||
      !value.projectId
    )
      throw new SystemReadError('invalid-input', '项目目标无效，请从 projects.list 获取 ProjectRef')
    return { hostId: value.hostId, projectId: value.projectId }
  }
  const workspaceTarget = (value: unknown): WorkspaceRef =>
    value && typeof value === 'object' && 'projectId' in value ? projectTarget(value) : target(value)
  const explicitSessionTarget = (value: unknown): SessionRef => {
    if (value === undefined || value === null) throw new Error('此操作必须显式提供 SessionRef')
    return target(value)
  }
  const terminalRef = (id: unknown) => {
    if (typeof id !== 'string' || !context.terminal.entries().some((entry) => entry.terminalId === id))
      throw new Error('终端不存在')
    return { hostId: session.hostId, terminalId: id }
  }
  register(
    'terminal.list',
    '分页列出有权读取的终端元数据，不包含输出',
    '[{cursor?,offset?,limit?,revision?}?]',
    false,
    'host',
    (args) => context.read('terminal.list', args),
  )
  register(
    'terminal.read',
    '读取终端当前屏幕和保留的滚动输出，返回纯文本、输出序号和退出状态',
    '[terminalId]',
    false,
    'host',
    (args) => context.read('terminal.read', args),
  )
  register(
    'terminal.open',
    '在指定会话目录创建终端，缺省使用当前会话',
    '[{command?,cols?,rows?}, SessionRef?]',
    true,
    'session',
    ([input, ref], mutation) =>
      api.terminal.open(target(ref), (input ?? {}) as Parameters<HostApi['terminal']['open']>[1], mutation),
  )
  register(
    'terminal.input',
    '向终端写入文本；执行命令时包含换行',
    '[terminalId, text]',
    true,
    'host',
    ([id, text], mutation) => api.terminal.input(terminalRef(id), text as string, mutation),
  )
  register('terminal.resize', '调整终端尺寸', '[terminalId, {cols,rows}]', true, 'host', ([id, size], mutation) =>
    api.terminal.resize(terminalRef(id), size as { cols: number; rows: number }, mutation),
  )
  register('terminal.close', '关闭终端进程', '[terminalId]', true, 'host', ([id], mutation) =>
    api.terminal.close(terminalRef(id), mutation),
  )
  register('projects.list', '列出当前 Host 的项目及置顶状态', '[]', false, 'host', () => api.projects.list())
  register('projects.get', '读取指定项目', '[ProjectRef]', false, 'host', ([ref]) =>
    api.projects.get(projectTarget(ref)),
  )
  register(
    'projects.create',
    '将 Host 上已有的绝对目录登记为项目，可指定名称',
    '[{cwd,name?}]',
    true,
    'host',
    ([input], mutation) => api.projects.create(input as Parameters<HostApi['projects']['create']>[0], mutation),
  )
  register('projects.rename', '修改指定项目的名称', '[ProjectRef,name]', true, 'host', ([ref, name], mutation) =>
    api.projects.rename(projectTarget(ref), name as string, mutation),
  )
  register(
    'projects.setPinned',
    '设置指定项目的置顶状态，true 置顶、false 取消',
    '[ProjectRef,pinned]',
    true,
    'host',
    ([ref, pinned], mutation) => api.projects.setPinned(projectTarget(ref), pinned as boolean, mutation),
  )
  register(
    'projects.deletePreview',
    '读取项目删除范围、警告及清单修订；删除会清理项目所属会话，保留项目工作目录',
    '[ProjectRef]',
    false,
    'host',
    ([ref]) => api.projects.deletePreview(projectTarget(ref)),
  )
  register(
    'projects.delete',
    '按预览修订删除项目及所属会话，保留项目工作目录；不能删除当前执行所属项目',
    '[ProjectRef,{revision}]',
    true,
    'host',
    async ([ref, input], mutation) => {
      const project = projectTarget(ref)
      const current = await api.sessions.get(session)
      if (current.project?.projectId === project.projectId) throw new Error('不能在执行中删除当前会话所属项目')
      return api.projects.delete(project, input as { revision: string }, mutation)
    },
  )
  register('models.list', '列出已加载的可用模型目录，不初始化模型运行时', '[]', false, 'host', () => {
    if (!api.models) throw new SystemReadError('not-supported', '当前 Host 不支持模型目录')
    return api.models.list()
  })
  if (api.memory) {
    for (const [name, description, parameters] of [
      ['status', '读取当前 Host 记忆配置、条目总数及当前项目的学习任务', '[]'],
      ['list', '列出当前项目与通用记忆摘要，关闭记忆时不返回正文', '[{query?,cursor?,limit?:1..20}?]'],
      ['search', '搜索当前项目与通用记忆，返回摘要及来源', '[{query,cursor?,limit?:1..20}]'],
      ['get', '读取当前项目或通用记忆全文及来源', '[memoryId]'],
    ]) {
      register(`memory.${name}`, description, parameters, false, 'session', (args) =>
        context.read(`memory.${name}`, args),
      )
    }
    for (const [name, description, parameters] of [
      [
        'remember',
        '响应用户明确的记住请求，手动保存并保护记忆；默认当前项目',
        '[{title,content,scope?:{kind:"global"}}]',
      ],
      ['update', '响应用户明确的纠正请求，修改指定记忆并保护用户内容', '[memoryId,{title,content,scope?},revision]'],
      ['forget', '响应用户明确的忘记请求，删除条目并排除关联旧来源', '[memoryId,revision]'],
    ]) {
      register(`memory.${name}`, description, parameters, true, 'session', (args) =>
        context.write(`memory.${name}`, args),
      )
    }
  }
  register('sessions.list', '列出当前 Host 会话', '[{project?: ProjectRef}?]', false, 'host', ([input]) =>
    api.sessions.list(input as Parameters<HostApi['sessions']['list']>[0]),
  )
  register(
    'sessions.create',
    '创建新聊天；指定 project 创建项目会话，省略则创建独立聊天；返回稳定 SessionRef，不切换界面',
    '[{project?:ProjectRef,name?,configuration?:{model?,thinkingLevel?,serviceTier?:inherit|standard|fast,accessMode?,mode?,agentPlugins?}}]',
    true,
    'host',
    ([input], mutation) => api.sessions.create(input as Parameters<HostApi['sessions']['create']>[0], mutation),
  )
  register('sessions.rename', '修改会话名称', '[name,SessionRef?]', true, 'session', ([name, ref], mutation) =>
    api.sessions.rename(target(ref), name as string, mutation),
  )
  register(
    'sessions.setPinned',
    '设置会话置顶状态，true 置顶、false 取消',
    '[pinned,SessionRef?]',
    true,
    'session',
    ([pinned, ref], mutation) => api.sessions.setPinned(target(ref), pinned as boolean, mutation),
  )
  register(
    'sessions.configure',
    '编辑空闲会话的模型、思考等级、速度、权限、任务模式或插件；权限变更与其他配置分开提交',
    '[{model?,thinkingLevel?,serviceTier?:inherit|standard|fast,accessMode?,mode?,agentPlugins?},SessionRef]',
    true,
    'session',
    ([input, ref], mutation) =>
      api.sessions.configure(
        explicitSessionTarget(ref),
        input as Parameters<HostApi['sessions']['configure']>[1],
        mutation,
      ),
  )
  register(
    'sessions.delete',
    '删除指定会话及关联状态；不能删除当前执行会话',
    '[SessionRef]',
    true,
    'session',
    ([ref], mutation) => {
      const selected = explicitSessionTarget(ref)
      if (selected.sessionId === session.sessionId) throw new Error('不能在执行中删除当前会话')
      return api.sessions.delete(selected, mutation)
    },
  )
  register('sessions.get', '读取会话身份、配置、置顶与运行状态', '[SessionRef?]', false, 'session', ([ref]) =>
    api.sessions.get(target(ref)),
  )
  register('sessions.attention', '读取 Host 共享的会话查看状态', '[SessionRef?]', false, 'session', ([ref]) =>
    api.sessions.attention(target(ref)),
  )
  register(
    'sessions.markRead',
    '确认明确回复版本或交互请求已查看；不回答交互',
    '[{completionToken?,inputRequestIds?}, SessionRef?]',
    true,
    'session',
    ([observed, ref], mutation) =>
      api.sessions.markRead(target(ref), observed as Parameters<HostApi['sessions']['markRead']>[1], mutation),
  )
  register('sessions.markUnread', '将会话标记为未读', '[SessionRef?]', true, 'session', ([ref], mutation) =>
    api.sessions.markUnread(target(ref), mutation),
  )
  register(
    'sessions.messages',
    '分页读取会话可见消息',
    '[{offset?,limit?,cursor?}?, SessionRef?]',
    false,
    'session',
    ([input, ref]) => api.sessions.messages(target(ref), input as Parameters<HostApi['sessions']['messages']>[1]),
  )
  if (api.contextWindow) {
    for (const name of ['list', 'get', 'item', 'reply', 'piece', 'image'] as const) {
      const parameters = {
        list: '[{cursor?,limit?:1..100,includeAuxiliary?}?,{hostId,sessionId,agentId?}?]',
        get: '[requestId,{hostId,sessionId,agentId?}?]',
        item: '[{requestId,payloadRevision?,kind,itemId?,offset?,limit?:1..100},{hostId,sessionId,agentId?}?]',
        reply: '[requestId,{hostId,sessionId,agentId?}?]',
        piece:
          '[{requestId,payloadRevision?,kind,itemId?,pieceIndex,offset?,limit?:1..20000},{hostId,sessionId,agentId?}?]',
        image: '[{requestId,payloadRevision?,kind,itemId?,pieceIndex},{hostId,sessionId,agentId?}?]',
      }
      register(
        `contextWindow.${name}`,
        name === 'list' || name === 'get'
          ? '读取指定主会话、Swarm 成员或历史成员的请求摘要，默认仅列主请求'
          : name === 'piece'
            ? '显式分页读取上下文正文，每页最多20000字符且JSON文本不超过48KiB'
            : name === 'image'
              ? '显式读取上下文内联位图，不访问远程URL或文件路径'
              : '读取上下文项目或回复的元数据；正文需显式调用contextWindow.piece',
        parameters[name],
        false,
        'session',
        async ([input, ref]) => {
          const result = await (api.contextWindow![name] as (ref: SessionRef, query?: unknown) => unknown)(
            target(ref),
            input,
          )
          if (
            name === 'image' &&
            result &&
            typeof result === 'object' &&
            'src' in result &&
            typeof result.src === 'string'
          ) {
            const image = /^data:(image\/(?:png|jpe?g|gif|webp));base64,/.exec(result.src)
            if (image)
              return {
                type: 'image',
                mimeType: image[1] === 'image/jpg' ? 'image/jpeg' : image[1],
                data: result.src.slice(image[0].length),
              }
          }
          return result
        },
      )
    }
  }
  for (const name of ['list', 'get', 'runs'] as const) {
    const descriptions = { list: '列出定时任务', get: '读取定时任务', runs: '读取定时任务运行记录' }
    register(
      `schedules.${name}`,
      descriptions[name],
      name === 'list' ? '[]' : name === 'get' ? '[{hostId,taskId}]' : '[{hostId,taskId},{offset?,limit?}?]',
      false,
      'host',
      (args) => (api.schedules[name] as (...args: unknown[]) => unknown)(...args),
    )
  }
  for (const name of [
    'create',
    'update',
    'pause',
    'resume',
    'delete',
    'runNow',
    'stopRun',
    'markRead',
    'resetSession',
  ] as const) {
    const parameters =
      name === 'create'
        ? '[ScheduledTaskInput：{name,prompt,rule,configuration,...}]；先 schedules.get 参考已有任务，或 schedules.schema 读取结构'
        : name === 'update'
          ? '[{hostId,taskId}, ScheduledTaskInput]'
          : name === 'markRead'
            ? '[{hostId,taskId},runId]'
            : '[{hostId,taskId}]'
    register(`schedules.${name}`, `定时任务操作：${name}`, parameters, true, 'host', (args, mutation) =>
      (api.schedules[name] as (...args: unknown[]) => unknown)(...args, mutation),
    )
  }
  register('schedules.schema', '读取定时任务创建参数说明', '[]', false, 'host', () =>
    context.read('schedules.schema', []),
  )
  if (api.imageLibrary) {
    register(
      'images.list',
      '查询生成或上传的图像素材',
      '[{origin?:all|generated|uploaded,projectId?,query?,cursor?,limit?}?]，默认仅生成图',
      false,
      'host',
      ([query]) => api.imageLibrary!.list(query as Parameters<NonNullable<HostApi['imageLibrary']>['list']>[0]),
    )
    register('images.get', '读取图像素材信息', '[id]', false, 'host', ([id]) => api.imageLibrary!.get(id as string))
    register('images.read', '读取原始 MIME 的 PNG、JPEG 或 WebP 图像', '[id]', false, 'host', ([id]) =>
      api.imageLibrary!.read(id as string),
    )
    register(
      'images.import',
      '收录当前 Host 附件目录内已有图片',
      '[{path,name?}]，路径必须位于当前 Host 的 runtime/data/attachments 内',
      true,
      'host',
      ([input], mutation) =>
        api.imageLibrary!.import(input as Parameters<NonNullable<HostApi['imageLibrary']>['import']>[0], mutation),
    )
    register('images.rename', '重命名素材', '[id,name]', true, 'host', ([id, name], mutation) =>
      api.imageLibrary!.rename(id as string, name as string, mutation),
    )
    register('images.remove', '从素材库移除，不删除原始文件', '[id]', true, 'host', ([id], mutation) =>
      api.imageLibrary!.remove(id as string, mutation),
    )
  }
  for (const name of ['list', 'read'] as const)
    register(
      `visualizations.${name}`,
      '查询当前会话可访问的可视化版本；创建或更新使用 save_visualization',
      name === 'list' ? '[SessionRef?]' : '[{id,revision},SessionRef?]',
      false,
      'session',
      ([input, ref]) =>
        name === 'list'
          ? api.visualizations?.list(target(input))
          : api.visualizations?.get(target(ref), input as { id: string; revision: number }),
    )
  register('files.list', '列出会话目录内的文件', '[relativePath?,SessionRef?]', false, 'session', ([name, ref]) =>
    api.files.list(workspaceTarget(ref), name as string | undefined),
  )
  register('files.read', '读取会话目录内的文本文件', '[relativePath,SessionRef?]', false, 'session', ([name, ref]) =>
    api.files.read(workspaceTarget(ref), name as string),
  )
  register(
    'files.preview',
    '读取文件预览和修订；修改前先读取修订',
    '[relativePath,SessionRef?]',
    false,
    'session',
    ([name, ref]) => api.files.preview(workspaceTarget(ref), name as string),
  )
  register('files.search', '搜索会话目录文件', '[{query,cursor?},SessionRef?]', false, 'session', ([input, ref]) =>
    api.files.search(workspaceTarget(ref), input as { query: string; cursor?: string }),
  )
  register(
    'files.write',
    '按修订写入会话目录文件',
    '[{relativePath,content,revision},SessionRef?]',
    true,
    'session',
    ([input, ref], mutation) =>
      api.files.write(target(ref), input as Parameters<HostApi['files']['write']>[1], mutation),
  )
  register('plans.list', '读取会话计划文档', '[SessionRef?]', false, 'session', ([ref]) => api.plans.list(target(ref)))
  register('git.diff', '读取指定文件差异', '[{path,staged?,kind?},SessionRef?]', false, 'session', ([input, ref]) =>
    api.git.diff(workspaceTarget(ref), input as Parameters<HostApi['git']['diff']>[1]),
  )
  register('plugins.defaults', '读取默认 Agent 插件选择', '[]', false, 'host', () =>
    api.plugins.getDefaultAgentPlugins(),
  )
  register(
    'plugins.setDefaults',
    '修改默认 Agent 插件选择；安装和权限仍由插件管理校验',
    '[pluginIds]',
    true,
    'host',
    ([ids], mutation) => api.plugins.setDefaultAgentPlugins(ids as string[], mutation),
  )
  register('git.snapshot', '读取会话仓库状态', '[SessionRef?]', false, 'session', ([ref]) =>
    api.git.snapshot(workspaceTarget(ref)),
  )
  if (api.git.availability)
    register(
      'git.availability',
      '轻量读取当前会话工作区与当前分支轮次是否有可查看变更，不含文件正文或差异',
      '[SessionRef?]',
      false,
      'session',
      ([ref]) => api.git.availability!(target(ref)),
    )
  register('activities.list', '列出会话启动的后台服务', '[SessionRef?]', false, 'session', ([ref]) =>
    api.activities.list(target(ref)),
  )
  register('activities.logs', '读取后台服务输出', '[serviceId,SessionRef?]', false, 'session', ([id, ref]) =>
    api.activities.logs(target(ref), id as string),
  )
  register('activities.stop', '停止后台服务', '[serviceId,SessionRef?]', true, 'session', ([id, ref], mutation) =>
    api.activities.stop(target(ref), id as string, mutation),
  )
  register('agents.list', '兼容读取会话成员与历史执行记录', '[SessionRef?]', false, 'session', ([ref]) =>
    api.agents.list(target(ref)),
  )
  const invokeSwarm = context.swarm
  if (invokeSwarm) {
    register(
      'swarm.status',
      '读取当前执行所属的 Swarm 团队',
      '[teamId?]',
      false,
      'session',
      async ([teamId]) =>
        (await invokeSwarm({ method: 'swarm', params: { action: 'status', teamId: teamId as string | undefined } })) ??
        null,
    )
    register(
      'swarm.readBoard',
      '分页读取当前 Swarm 团队的公开消息，afterSeq 和 seqs 使用帖号',
      '[{afterSeq?,seqs?,limit?}?]',
      false,
      'session',
      ([input]) => invokeSwarm({ method: 'read_board', params: (input ?? {}) as SwarmBoardInput }),
    )
    register(
      'swarm.create',
      '为当前执行的根会话创建 Swarm 团队',
      '[{goal,title?}]',
      true,
      'session',
      ([input], mutation) => {
        const { goal, title } = readRecord(input, ['goal', 'title'])
        return invokeSwarm({
          method: 'swarm',
          toolCallId: mutation.idempotencyKey,
          params: {
            action: 'create',
            goal: readString(goal, 'Swarm 目标', 32768),
            title: title === undefined ? undefined : readString(title, 'Swarm 名称', 128),
          },
        })
      },
    )
    register(
      'swarm.post',
      '由当前成员向团队公开发帖，可点名同队成员并引用已有帖号',
      '[{text,mentions?,references?,threadId?}]',
      true,
      'session',
      ([input], mutation) =>
        invokeSwarm({ method: 'post_message', toolCallId: mutation.idempotencyKey, params: input as SwarmPostInput }),
    )
    register(
      'swarm.manage',
      '管理当前团队的成员、任务、分组和生命周期。group 按 name 建组，按 groupId 调整已有组，通过 memberIds 和 taskIds 分别归入普通成员和任务。retry 按 taskId 向原负责人重派一项已中断的任务，可用 description 更新派工说明。',
      '[SwarmManageInput]',
      true,
      'session',
      ([input], mutation) => {
        const action = (input as { action?: string } | undefined)?.action
        if (
          !action ||
          !['title', 'add', 'model', 'stop', 'remove', 'group', 'task', 'retry', 'finishTask', 'close'].includes(action)
        )
          throw new SystemReadError('invalid-input', 'Swarm 管理动作无效')
        if (action === 'retry') {
          const { taskId, description } = readRecord(input, ['action', 'taskId', 'description'], 'Swarm 重试参数')
          readString(taskId, '任务 ID', 128)
          if (description !== undefined) readString(description, '任务描述', 32_000)
        }
        return invokeSwarm({ method: 'swarm', toolCallId: mutation.idempotencyKey, params: input as SwarmManageInput })
      },
      [
        '[{"action":"group","name":"工作台搜索","memberIds":["<memberId>"]}]',
        '[{"action":"group","groupId":"<groupId>","taskIds":["<taskId>"]}]',
        '[{"action":"retry","taskId":"<taskId>","description":"核对已完成的内容并继续剩余工作"}]',
      ],
    )
  }
  register('goals.get', '读取会话目标', '[SessionRef?]', false, 'session', ([ref]) => api.goals.get(target(ref)))
  for (const [name, description, parameters] of [
    ['profile.get', '读取个人资料摘要和修订，头像通过 profile.avatar 单独读取', '[]'],
    ['profile.avatar', '读取 Host 个人头像图片', '[]'],
    ['usage.get', '读取 Host 用量统计', '[]'],
    ['mcp.get', '读取 MCP 配置状态，不包含环境变量、请求头和凭据', '[]'],
    ['instructions.get', '读取指令来源、正文和修订', '[]'],
    ['resources.list', '读取技能和指令资源目录', '[]'],
    ['commands.list', '读取当前会话可用指令', '[]'],
  ])
    register(name, description, parameters, false, 'host', (args) => context.read(name, args))
  for (const [name, description, parameters] of [
    ['profile.save', '修改 Host 个人资料', '[{name?,username?,email?,avatarText?,avatarData?},revision]'],
    ['mcp.save', '保存 MCP 配置，后续执行使用新配置', '[{name,previousName?,config,revision}]'],
    ['mcp.delete', '删除 MCP 配置', '[{name,revision}]'],
    [
      'instructions.save',
      '保存可编辑的 Host 指令，后续执行使用新版本',
      '[{kind:"agents"|"system"|"append-system",content:string|null,revision}]',
    ],
  ])
    register(name, description, parameters, true, 'host', (args) => context.write(name, args))
  for (const [name, description, parameters, write] of [
    ['appearance.get', '读取发起客户端的外观与修订', '[]', false],
    [
      'appearance.save',
      '修改发起客户端的外观',
      '[patch,revision]；patch 支持 mode:"light"|"dark"|"system"、uiSize、codeSize、reducedMotion',
      true,
    ],
  ] as const)
    register(name, description, parameters, write, 'client', (args) => context.client(name, args))
  for (const spec of [
    {
      name: 'browser.list',
      description:
        '列出当前会话的 Desktop 网页和文档进度。selected 表示会话选中的网页标签，visible 表示网页当前在面板中显示。保留 active 字段。',
      parameters: '[]',
      write: false,
      inputSchema: systemReadInputSchema('browser.list'),
      examples: ['[]'],
    },
    {
      name: 'browser.screenshot',
      description:
        '输出 1:1 CSS 像素 PNG。默认截取视口或目标的可见部分。fullPage 截取整页并暂时隐藏视口固定控件，target 与 fullElement 截取完整元素矩形。长截图返回文档坐标。',
      parameters: browserScreenshotParameters,
      write: false,
      inputSchema: browserScreenshotInputSchema,
      examples: [
        '["tab-1"]',
        '["tab-1",{"fullPage":true}]',
        '["tab-1",{"target":{"css":"article"},"fullElement":true}]',
      ],
    },
    {
      name: 'browser.open',
      description: '在协作档案后台打开任务临时页，返回文档进度。可用 waitFor 确认目标内容，再用 readAfter 读取',
      parameters: '[url,{waitUntil?,timeoutMs?,waitFor?,readAfter?}?]',
      write: true,
      inputSchema: browserOpenInputSchema,
      examples: ['["https://example.com"]', '["https://example.com",{"readAfter":{"format":"tree"}}]'],
    },
    {
      name: 'browser.navigate',
      description: '导航已有网页并返回文档进度，可用 waitFor 确认目标内容，再用 readAfter 读取',
      parameters: '[tabId,url,{waitUntil?,timeoutMs?,waitFor?,readAfter?}?]',
      write: true,
      inputSchema: browserNavigateInputSchema,
      examples: ['["tab-1","https://example.com"]', '["tab-1","https://example.com",{"readAfter":true}]'],
    },
    {
      name: 'browser.close',
      description: '关闭所属会话的网页',
      parameters: '[tabId]',
      write: true,
      inputSchema: {
        type: 'array',
        prefixItems: [{ type: 'string', minLength: 1, maxLength: 256 }],
        minItems: 1,
        maxItems: 1,
      },
      examples: ['["tab-1"]'],
    },
  ]) {
    operations.set(spec.name, {
      definition: {
        name: spec.name,
        description: spec.description,
        parameters: spec.parameters,
        write: spec.write,
        scope: 'client',
        domain: 'browser',
        group: 'page',
        examples: spec.examples,
        inputSchema: spec.inputSchema,
      },
      run: (args) => {
        if (spec.write) {
          validateReadArguments(spec.inputSchema, args, {
            operation: spec.name,
            parameters: spec.parameters,
            examples: spec.examples,
          })
        }
        return context.client(spec.name, args)
      },
    })
  }
  register('host.capabilities', '读取执行 Host 的实际业务能力与 API 版本', '[]', false, 'host', () =>
    api.capabilities(),
  )
  register('sessions.receipt', '读取指定提交回执，不代表目标已经完成', '[operationId]', false, 'session', ([id]) =>
    api.sessions.receipt(readString(id, '提交操作标识', 256)),
  )
  register(
    'sessions.submissions',
    '分页读取会话提交回执，与原生输入队列分开',
    '[{cursor?,offset?,limit?,revision?}?,SessionRef?]',
    false,
    'session',
    async ([input, ref]) => {
      const selected = target(ref)
      const query = readRecord(input, ['cursor', 'offset', 'limit', 'revision'])
      return readPage(await api.sessions.submissions(selected), query, JSON.stringify(selected))
    },
  )
  register('events.read', '读取有权访问的有界事件与补读游标，不创建订阅', '[query?]', false, 'host', (args) =>
    context.read('events.read', args),
  )
  register('git.environment', '读取工作区本地 Git 分支与环境，不 fetch', '[WorkspaceRef?]', false, 'session', ([ref]) =>
    api.git.environment(workspaceTarget(ref)),
  )
  for (const name of ['review', 'reviewFile', 'reviewOptions'] as const)
    register(
      `git.${name}`,
      name === 'review'
        ? '读取指定 Git 范围的变更文件'
        : name === 'reviewFile'
          ? '读取 Git 文件前后内容及 patch'
          : '读取可查看的分支与提交选项',
      name === 'review'
        ? '[{scope,ref?},WorkspaceRef?]'
        : name === 'reviewFile'
          ? '[{query:{scope,ref?},path},WorkspaceRef?]'
          : '[{search?,offset?},WorkspaceRef?]',
      false,
      'session',
      ([input, ref]) => (api.git[name] as (ref: WorkspaceRef, input: unknown) => unknown)(workspaceTarget(ref), input),
    )
  register(
    'files.listPage',
    '分页枚举项目或会话目录，支持超过 10000 项的目录',
    '[{relativePath?,cursor?,offset?,limit?,revision?}?,WorkspaceRef?]',
    false,
    'session',
    (args) => context.read('files.listPage', args),
  )
  register(
    'files.readPiece',
    '按文件修订流式分片读取工作区 UTF-8 文本，offset/nextOffset 为 UTF-8 字节偏移，不限于 1 MiB 预览',
    '[{relativePath,offset?,limit?,revision?},WorkspaceRef?]',
    false,
    'session',
    (args) => context.read('files.readPiece', args),
  )
  register(
    'memory.sources',
    '分页读取当前项目或通用记忆的全部保留来源',
    '[memoryId,{cursor?,limit?,revision?}?]',
    false,
    'session',
    (args) => context.read('memory.sources', args),
  )
  for (const definition of [
    ...systemSessionReadDefinitions,
    ...systemSettingsReadDefinitions,
    ...systemResourceReadDefinitions,
    projectAuditOperation,
    ...systemClientReadDefinitions,
  ]) {
    const existing = operations.get(definition.name)
    if (existing?.definition.write || definition.write) throw new Error(`读取目录包含写操作：${definition.name}`)
    operations.set(definition.name, {
      definition: { domain: definition.name.split('.')[0], ...definition },
      run: (args) =>
        definition.scope === 'client' ? context.client(definition.name, args) : context.read(definition.name, args),
    })
  }
  for (const definition of browserAgentOperations) {
    operations.set(definition.name, {
      definition,
      run: async (args) => {
        if (definition.write) {
          validateReadArguments(definition.inputSchema, args, {
            operation: definition.name,
            parameters: definition.parameters,
            examples: definition.examples,
          })
          if (!context.clientAvailable(definition.name))
            throw new SystemReadError(
              context.clientUnavailableReason?.() ?? 'disconnected',
              '发起客户端不支持此网页操作或已断开',
            )
        }
        if (definition.name === 'browser.waitFor') {
          const [tabId] = args
          const { condition, timeoutMs } = normalizeBrowserWaitOptions(args)
          // Keep the client request compatible with Desktop versions that accept the original wait tuple.
          return context.client(
            definition.name,
            timeoutMs === undefined ? [tabId, condition] : [tabId, condition, { timeoutMs }],
          )
        }
        if (definition.name === 'browser.upload') {
          if (!context.browserFiles) throw new SystemReadError('not-supported', '当前服务不支持从工作区读取上传文件')
          const [tabId, docId, target, paths] = args as [string, number, unknown, string[]]
          const prepared = await context.browserFiles.prepareUpload(paths)
          return context.client(definition.name, [tabId, docId, target, prepared])
        }
        if (definition.name === 'browser.downloads.saveToWorkspace') {
          if (!context.browserFiles) throw new SystemReadError('not-supported', '当前服务不支持保存下载到工作区')
          const [downloadId, relativePath] = args as [string, string]
          const downloaded = (await context.client(definition.name, [downloadId])) as {
            name: string
            size: number
            dataBase64: string
          }
          if (
            !downloaded ||
            typeof downloaded.name !== 'string' ||
            typeof downloaded.dataBase64 !== 'string' ||
            typeof downloaded.size !== 'number'
          )
            throw new SystemReadError('internal-error', '客户端返回的下载数据无效')
          const saved = await context.browserFiles.saveDownload(relativePath, downloaded.dataBase64)
          return { savedPath: saved.savedPath, name: downloaded.name, size: saved.size }
        }
        return context.client(definition.name, args)
      },
    })
  }
  for (const definition of computerOperations) {
    operations.set(definition.name, {
      definition,
      run: (args) => {
        if (!context.canWrite) throw new SystemReadError('permission-denied', '电脑操控需要普通任务和完全权限')
        validateReadArguments(definition.inputSchema, args, {
          operation: definition.name,
          parameters: definition.parameters,
          examples: definition.examples,
        })
        return context.client(definition.name, args)
      },
    })
  }
  const visualizations = api.visualizations
  if (visualizations) {
    for (const definition of visualizationClientOperationDefinitions) {
      operations.set(definition.name, {
        definition,
        run: async (args) => {
          // 写操作不经过 invokeRead，同样必须严格校验元组、未知字段和格式枚举。
          validateReadArguments(definition.inputSchema, args, {
            operation: definition.name,
            parameters: definition.parameters,
            examples: definition.examples,
          })
          const reference = args[0]
          try {
            validateVisualizationRef(reference)
          } catch {
            throw new SystemReadError('invalid-input', '可视化引用无效')
          }
          // 先复用 Host 的执行会话、临时会话归属和当前分支权限，再定向委托发起客户端。
          const document = await visualizations.get(session, reference)
          const result = await context.client(definition.name, args)
          if (definition.name === 'visualizations.previewState') {
            try {
              const value = readRecord(result, ['reference', 'state', 'source'], '可视化状态结果')
              validateVisualizationRef(value.reference)
              validateVisualizationState(value.state, document)
              if (
                value.reference.id !== reference.id ||
                value.reference.revision !== reference.revision ||
                !['live', 'saved', 'initial'].includes(value.source as string)
              )
                throw new Error('可视化状态来源或引用无效')
              return { reference, state: value.state, source: value.source }
            } catch {
              throw new SystemReadError('internal-error', '客户端返回的可视化状态无效')
            }
          }
          const format = (args[1] as { format: 'png' | 'html' }).format
          try {
            const value = readRecord(result, ['status', 'fileName', 'mimeType'], '可视化导出结果')
            if (
              value.status !== 'download-started' ||
              typeof value.fileName !== 'string' ||
              !value.fileName.trim() ||
              value.fileName.length > 255 ||
              /[\\/\p{Cc}]/u.test(value.fileName) ||
              value.mimeType !== (format === 'png' ? 'image/png' : 'text/html')
            )
              throw new Error('可视化下载元数据无效')
            return { status: 'download-started', fileName: value.fileName, mimeType: value.mimeType }
          } catch {
            throw new SystemReadError('internal-error', '客户端返回的可视化下载元数据无效')
          }
        },
      })
    }
  }
  const availability = (definition: SystemOperation): SystemOperationAvailability => {
    const allowed = context.canWrite || (!definition.write && definition.domain !== 'computer')
    if (definition.scope === 'client' && !context.clientAvailable(definition.name))
      return { available: false, allowed, reason: context.clientUnavailableReason?.() ?? 'disconnected' }
    const supported = definition.name.startsWith('contextWindow.')
      ? Boolean(api.contextWindow)
      : definition.name.startsWith('visualizations.')
        ? Boolean(api.visualizations)
        : definition.name.startsWith('images.')
          ? Boolean(api.imageLibrary)
          : definition.name.startsWith('memory.')
            ? Boolean(api.memory)
            : definition.name === 'models.list'
              ? Boolean(api.models)
              : true
    return supported
      ? { available: true, allowed, ...(!allowed ? { reason: 'permission-denied' as const } : {}) }
      : { available: false, allowed, reason: 'not-supported' }
  }
  const invokeRead = async (name: string, args: unknown[]): Promise<unknown> => {
    const entry = operations.get(name)
    if (!entry || entry.definition.write)
      throw new SystemReadError('not-supported', '读取操作不存在，请先查询 capabilities')
    const state = availability(entry.definition)
    if (!state.available) throw new SystemReadError(state.reason ?? 'not-supported', '此读取能力在当前上下文不可用')
    try {
      const schema = name === 'browser.waitFor' ? browserWaitInputSchemaForArgs(args) : entry.definition.inputSchema
      validateReadArguments(schema, args, {
        operation: name,
        parameters: entry.definition.parameters,
        examples: entry.definition.examples,
      })
    } catch (cause) {
      if (name === 'capabilities')
        throw new SystemReadError(
          'invalid-input',
          'capabilities 接受一个查询对象，例如 args: [{"domain":"browser","group":"page"}]。翻页时保留原筛选，将 nextCursor 原样传到同一个对象的 cursor 字段。',
        )
      throw cause
    }
    return entry.run(args, { idempotencyKey: '' })
  }
  register(
    'results.read',
    '分片续读超出工具预算的完整 JSON 结果；每次重新校验原目标权限',
    '[{id,revision,offset?,limit?}]',
    false,
    'session',
    ([input]) => context.results.read(context.identity, input, invokeRead),
  )
  const describeOperation = (name: string, format: CapabilityDescriptionFormat) => {
    const entry = operations.get(name)
    if (!entry) throw new SystemReadError('not-supported', `操作 ${name} 不存在，请先查询 capabilities`)
    const { inputSchema, outputSchema, ...definition } = entry.definition
    const usage = operationUsage.get(name)
    return {
      ...definition,
      ...(format === 'summary'
        ? { ...(usage ? { usage } : {}) }
        : {
            inputSchema: inputSchema ?? { type: 'array', maxItems: 8, description: definition.parameters },
            outputSchema: outputSchema ?? {
              description: '保留原业务公共投影。超长结果使用 results.read 返回的 JSON 分片。',
              ...systemToolResultSchema,
            },
          }),
      ...availability(entry.definition),
      limits: { textBytes: systemReadTextByteLimit, maxPageSize: systemReadPageLimit, ...entry.definition.limits },
      continuation: {
        operation: 'results.read',
        parameters: '[{id,revision,offset?,limit?}]',
        retentionSeconds: 300,
      },
    }
  }
  register(
    'capabilities.describe',
    `按完整操作名或最多 ${systemDescribeLimit} 个名称查询能力详情。summary 返回调用速查，默认 schema 返回完整输入与输出定义。`,
    '[operationName | operationNames, {format:"summary"|"schema"}?]',
    false,
    'host',
    ([targetName, options]) => {
      const format = (options as { format: CapabilityDescriptionFormat } | undefined)?.format ?? 'schema'
      if (Array.isArray(targetName)) {
        return {
          operations: targetName.map((item) => describeOperation(readString(item, '操作名称', 128), format)),
        }
      }
      return describeOperation(readString(targetName, '操作名称', 128), format)
    },
    capabilitiesDescribeExamples,
  )
  register(
    'capabilities',
    '按域、分组、范围、读写或关键词筛选操作与可用原因。网页交互和电脑目录首页附用法指引。翻页将 nextCursor 传给 cursor 并保留原筛选。',
    systemCapabilitiesParameters,
    false,
    'host',
    ([input]) => {
      const query = readRecord(input, systemCapabilityFields)
      if (query.write !== undefined && typeof query.write !== 'boolean')
        throw new SystemReadError('invalid-input', 'write 筛选必须是布尔值')
      if (query.scope !== undefined && !['host', 'session', 'client'].includes(query.scope as string))
        throw new SystemReadError('invalid-input', 'scope 筛选无效')
      const domain = query.domain === undefined ? undefined : readString(query.domain, '能力域', 128)
      const group = query.group === undefined ? undefined : readString(query.group, '能力分组', 128)
      const search = query.query === undefined ? '' : readString(query.query, '能力搜索词', 500).toLocaleLowerCase()
      const groupRank = (value?: string) => (value === 'page' ? 0 : value === 'profile' ? 2 : 1)
      const definitions = [...operations.values()]
        .map(({ definition }) => ({
          name: definition.name,
          description: definition.description,
          parameters: definition.parameters,
          write: definition.write,
          scope: definition.scope,
          domain: definition.domain,
          ...(definition.group ? { group: definition.group } : {}),
          ...availability(definition),
        }))
        .filter(
          (definition) =>
            (!domain || definition.domain === domain) &&
            (!group || definition.group === group) &&
            (!query.scope || definition.scope === query.scope) &&
            (query.write === undefined || definition.write === query.write) &&
            (!search || `${definition.name} ${definition.description}`.toLocaleLowerCase().includes(search)),
        )
        .sort((a, b) =>
          a.domain === 'browser' && b.domain === 'browser' ? groupRank(a.group) - groupRank(b.group) : 0,
        )
      const page = readPage(
        definitions,
        { ...query, limit: readInteger(query.limit, 50, systemReadPageLimit, 1) },
        JSON.stringify([session, domain, group, query.scope, query.write, search]),
      )
      const guidance = query.cursor || query.offset ? undefined : capabilityGuidance(definitions)
      return {
        session,
        ...(guidance ? { guidance } : {}),
        operations: page.items,
        total: page.total,
        revision: page.revision,
        nextCursor: page.nextCursor,
        observedAt: page.observedAt,
      }
    },
  )
  return {
    async execute(request: SystemToolRequest) {
      if (
        !request ||
        typeof request.operation !== 'string' ||
        request.operation.length > 128 ||
        !Array.isArray(request.args) ||
        request.args.length > 8 ||
        typeof request.callId !== 'string' ||
        request.callId.length > 256
      )
        throw new SystemReadError('invalid-input', '工作台操作参数无效')
      const operation = operations.get(request.operation)
      if (!operation) throw new SystemReadError('not-supported', '操作不存在，请先查询 capabilities')
      if (operation.definition.write !== request.write)
        throw new SystemReadError(
          'invalid-input',
          `请通过 ${operation.definition.write ? 'system_write' : 'system_read'} 调用 ${operation.definition.name}`,
        )
      if (request.write) {
        if (!context.canWrite) throw new SystemReadError('permission-denied', '工作台写操作需要普通模式和完全权限')
        return operation.run(request.args, { idempotencyKey: request.callId })
      }
      if (Buffer.byteLength(JSON.stringify(request.args)) > 64 * 1024)
        throw new SystemReadError('invalid-input', '读取参数超过 64 KiB，请缩小查询')
      try {
        const result = await invokeRead(request.operation, request.args)
        return context.results.capture(context.identity, request.operation, request.args, result)
      } catch (cause) {
        if (cause instanceof SystemReadError) throw cause
        const code = cause && typeof cause === 'object' && 'code' in cause ? String(cause.code) : ''
        if (code === 'stale-cursor') throw new SystemReadError('stale-cursor', '数据或游标已变化，请重新读取')
        if (code === 'ENOENT') throw new SystemReadError('not-found', '目标不存在或已删除')
        if (code === 'EACCES' || code === 'EPERM') throw new SystemReadError('permission-denied', '没有读取目标的权限')
        throw new SystemReadError('internal-error', '读取失败；请核对目标、权限和参数，或查询对应域的诊断状态')
      }
    },
  }
}
