import type { ReadErrorCode, SystemReadErrorDetails } from './system-read'
import type { SystemClientRequest, SystemOperation } from './system-tools'

export const computerDeliveryModes = ['background', 'foreground'] as const
export type ComputerDeliveryMode = (typeof computerDeliveryModes)[number]

export const computerMouseButtons = ['left', 'right', 'middle'] as const
export type ComputerMouseButton = (typeof computerMouseButtons)[number]

export const computerScrollDirections = ['up', 'down', 'left', 'right'] as const
export type ComputerScrollDirection = (typeof computerScrollDirections)[number]

export const computerScrollUnits = ['line', 'page'] as const
export type ComputerScrollUnit = (typeof computerScrollUnits)[number]

export const computerTreeFormats = ['markdown', 'elements', 'both'] as const
export type ComputerTreeFormat = (typeof computerTreeFormats)[number]

export type ComputerSnapshotOptions = {
  windowId?: string
  query?: string
  since?: string
  includeScreenshot?: boolean
  maxElements?: number
  maxDepth?: number
  maxImageDimension?: number
  timeoutMs?: number
  treeFormat?: ComputerTreeFormat
}

export type ComputerClickCoordinates = {
  x: number
  y: number
  windowId: string
  captureId?: string
}

export type ComputerClickTarget = string | ComputerClickCoordinates

export type ComputerClickOptions = {
  windowId?: string
  button?: ComputerMouseButton
  count?: 1 | 2 | 3
  delivery?: ComputerDeliveryMode
}

export type ComputerPoint = {
  x: number
  y: number
}

export type ComputerWindowFrame = {
  x: number
  y: number
  width: number
  height: number
}

export type ComputerVerifyExpectation = {
  window?: {
    titleContains?: string
    titleEquals?: string
    focused?: boolean
    minimized?: boolean
    visible?: boolean
  }
  element?: {
    role?: string
    labelContains?: string
    labelEquals?: string
    valueContains?: string
    valueEquals?: string
    enabled?: boolean
    selected?: boolean
    exists?: boolean
  }
}

export type ComputerBatchStep = {
  tool: string
  args: Record<string, unknown>
}

const text = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength })
function options(properties: Record<string, unknown>, required: string[] = []) {
  return { type: 'object', properties, required, additionalProperties: false }
}

const app = text(180)
const windowId = { type: 'string', minLength: 1, maxLength: 80, pattern: '^[0-9]+$' }
const ref = text(100)
const delivery = { enum: computerDeliveryModes }
const button = { enum: computerMouseButtons }
const finiteNumber = { type: 'number' }
const positiveInt = (max: number) => ({ type: 'integer', minimum: 1, maximum: max })
const nonNegativeInt = (max: number) => ({ type: 'integer', minimum: 0, maximum: max })
const point = options({ x: finiteNumber, y: finiteNumber }, ['x', 'y'])
const modifierList = { type: 'array', items: text(32), minItems: 1, maxItems: 6 }

const snapshotOptionsSchema = options({
  windowId,
  query: text(200),
  since: text(100),
  includeScreenshot: { type: 'boolean' },
  maxElements: positiveInt(2000),
  maxDepth: positiveInt(64),
  maxImageDimension: nonNegativeInt(4096),
  timeoutMs: positiveInt(30_000),
  treeFormat: { enum: computerTreeFormats },
})

const clickTargetSchema = {
  anyOf: [
    ref,
    options(
      {
        x: finiteNumber,
        y: finiteNumber,
        windowId,
        captureId: text(120),
      },
      ['x', 'y', 'windowId'],
    ),
  ],
}

const verifyPredicateSchema = options({
  window: options({
    titleContains: text(200),
    titleEquals: text(200),
    focused: { type: 'boolean' },
    minimized: { type: 'boolean' },
    visible: { type: 'boolean' },
  }),
  element: options({
    role: text(80),
    labelContains: text(200),
    labelEquals: text(200),
    valueContains: text(200),
    valueEquals: text(200),
    enabled: { type: 'boolean' },
    selected: { type: 'boolean' },
    exists: { type: 'boolean' },
  }),
})

const windowFrameSchema = options(
  {
    x: finiteNumber,
    y: finiteNumber,
    width: { type: 'number', minimum: 1 },
    height: { type: 'number', minimum: 1 },
  },
  ['x', 'y', 'width', 'height'],
)

const clickOptionsProps = {
  button,
  count: { type: 'integer', minimum: 1, maximum: 3 },
  delivery,
}
function batchStep(tool: string, args: Record<string, unknown>) {
  return options({ tool: { enum: [tool] }, args }, ['tool', 'args'])
}

const batchStepSchema = {
  oneOf: [
    batchStep('click', {
      oneOf: [
        options({ ref, ...clickOptionsProps }, ['ref']),
        options({ x: finiteNumber, y: finiteNumber, captureId: text(120), ...clickOptionsProps }, ['x', 'y']),
      ],
    }),
    batchStep('setValue', options({ ref, text: { type: 'string', maxLength: 16_000 } }, ['ref', 'text'])),
    batchStep('type', options({ text: { type: 'string', minLength: 1, maxLength: 16_000 } }, ['text'])),
    batchStep('press', options({ key: text(80), modifiers: modifierList, focus: { type: 'boolean' } }, ['key'])),
    batchStep(
      'scroll',
      options(
        {
          direction: { enum: computerScrollDirections },
          x: finiteNumber,
          y: finiteNumber,
          amount: positiveInt(50),
          by: { enum: computerScrollUnits },
          delivery,
        },
        ['direction'],
      ),
    ),
    batchStep(
      'drag',
      options(
        {
          from: point,
          to: point,
          button,
          durationMs: positiveInt(10_000),
          steps: positiveInt(200),
          modifiers: modifierList,
        },
        ['from', 'to'],
      ),
    ),
    batchStep(
      'menu',
      options({ path: { type: 'array', items: text(120), minItems: 1, maxItems: 16 }, delivery }, ['path']),
    ),
    batchStep('windowFrame', windowFrameSchema),
  ],
}

function imageOutputSchema(metaSchema: Record<string, unknown> = { type: 'object' }) {
  return {
    type: 'object',
    required: ['type', 'mimeType', 'data'],
    properties: {
      type: { enum: ['image'] },
      mimeType: { enum: ['image/png', 'image/jpeg', 'image/webp'] },
      data: { type: 'string' },
      meta: metaSchema,
    },
  }
}

const snapshotJsonSchema = {
  type: 'object',
  required: ['app', 'windowId'],
  properties: {
    app,
    windowId,
    snapshot_id: { type: 'string' },
    windowTitle: { type: 'string' },
    treeFormat: { enum: computerTreeFormats },
    since: { type: 'string' },
    sinceStatus: { type: 'string' },
    treeMarkdown: { type: 'string' },
    treeDiff: { type: 'string' },
    elements: { type: 'array' },
    truncated: { type: 'boolean' },
    truncationReason: { type: 'string' },
    truncationHint: { type: 'string' },
    degraded: { type: 'boolean' },
    degradedReason: { type: 'string' },
    elementCount: { type: 'integer' },
    totalElementCount: { type: 'integer' },
    returnedElementCount: { type: 'integer' },
    filteredElementCount: { type: 'integer' },
    elementsComplete: { type: 'boolean' },
    windowBounds: { type: 'object' },
    screenshot: { type: 'object' },
  },
}

const verifyJsonSchema = {
  type: 'object',
  required: ['status', 'stable', 'elapsedMs', 'samples', 'predicates'],
  properties: {
    status: { enum: ['passed', 'failed', 'unknown', 'timed_out'] },
    stable: { type: 'boolean' },
    elapsedMs: { type: 'number' },
    samples: { type: 'integer' },
    predicates: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'integer' },
          status: { enum: ['passed', 'failed', 'unknown'] },
          passed: { type: 'boolean' },
          reason: { type: 'string' },
          detail: { type: 'string' },
        },
      },
    },
  },
}

const outputSchemas: Record<string, Record<string, unknown>> = {
  apps: {
    type: 'array',
    items: {
      type: 'object',
      required: ['appId', 'name', 'running', 'active'],
      properties: {
        appId: app,
        name: { type: 'string' },
        pid: { type: 'integer' },
        running: { type: 'boolean' },
        active: { type: 'boolean' },
        launchPath: { type: 'string' },
      },
    },
  },
  windows: {
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'title'],
      properties: {
        id: windowId,
        title: { type: 'string' },
        isOnScreen: { type: 'boolean' },
        minimized: { type: 'boolean' },
        bounds: { type: 'object' },
      },
    },
  },
  snapshot: {
    description:
      '默认返回结构化快照 JSON；传入 includeScreenshot:true 时返回 { type:"image", mimeType, data, meta }，其中 meta 为该快照对象',
    oneOf: [snapshotJsonSchema, imageOutputSchema(snapshotJsonSchema)],
  },
  screenshot: imageOutputSchema(),
  verify: {
    description:
      '默认返回校验结果 JSON；传入 includeScreenshot:true 时返回 { type:"image", mimeType, data, meta }，其中 meta 为该校验结果对象',
    oneOf: [verifyJsonSchema, imageOutputSchema(verifyJsonSchema)],
  },
}

function operation(
  name: string,
  description: string,
  parameters: string,
  write: boolean,
  fields: object[],
  minItems = fields.length,
  examples?: string[],
): SystemOperation {
  return {
    name: `computer.${name}`,
    description,
    parameters,
    write,
    scope: 'client',
    domain: 'computer',
    ...(examples?.length ? { examples } : {}),
    outputSchema: outputSchemas[name] ?? { type: 'object' },
    inputSchema: { type: 'array', prefixItems: fields, minItems, maxItems: fields.length },
  }
}

export const computerOperations = [
  operation(
    'apps',
    '列出本机已安装或运行中的应用（名称、应用标识、PID 与运行状态），用于定位目标 app',
    '[{runningOnly?}?]',
    false,
    [options({ runningOnly: { type: 'boolean' } })],
    0,
    ['[]', '[{"runningOnly":true}]'],
  ),
  operation(
    'windows',
    '列出指定本机应用的窗口 ID、标题与 bounds（桌面逻辑坐标 screen points）。app 为应用名称或 bundle ID',
    '[app,{onScreenOnly?}?]',
    false,
    [app, options({ onScreenOnly: { type: 'boolean' } })],
    1,
    ['["Finder"]', '["com.apple.TextEdit",{"onScreenOnly":true}]'],
  ),
  operation(
    'snapshot',
    '读取指定应用窗口的无障碍控件树（默认返回紧凑 treeFormat:"markdown"，仅必要时传 "elements" 或 "both"；返回 element_token 与可选增量 diff）。推荐先传 query 缩小范围，复读传 since:"latest"；同一窗口新快照会替换并作废该窗口旧 element_token，elements[].frame 为无障碍原始框（滚动区可能为文档坐标）',
    '[app,windowId?] 或 [app,{windowId?,query?,since?,includeScreenshot?,maxElements?,maxDepth?,maxImageDimension?,timeoutMs?,treeFormat?}]',
    false,
    [app, { anyOf: [windowId, snapshotOptionsSchema] }],
    1,
    [
      '["Finder",{"query":"下载","maxElements":80}]',
      '["Finder",{"windowId":"123","since":"latest","includeScreenshot":true}]',
    ],
  ),
  operation(
    'screenshot',
    '后台截取指定应用单个窗口的画面（不抢前台焦点），返回的 meta.width × meta.height 为 window-screenshot-pixels 坐标系，供 click/drag/scroll 像素坐标使用，不作废已有 element_token；窗口调整尺寸后需重新截图',
    '[app,windowId,{maxImageDimension?}?]',
    false,
    [app, windowId, options({ maxImageDimension: nonNegativeInt(4096) })],
    2,
    ['["Finder","123"]', '["Finder","123",{"maxImageDimension":1440}]'],
  ),
  operation(
    'verify',
    '确定性校验指定窗口或控件的后置条件（1 至 8 条断言，逻辑与；不会作废已有 element_token）。role 不区分大小写且兼容可选 AX 前缀（优先使用 snapshot 返回的角色名）；原生校验支持 timeoutMs<=10000、stableSamples<=5，扩展断言支持 timeoutMs<=30000、stableSamples<=10',
    '[app,windowId,expect,{timeoutMs?,stableSamples?,includeScreenshot?}?]',
    false,
    [
      app,
      windowId,
      { type: 'array', items: verifyPredicateSchema, minItems: 1, maxItems: 8 },
      options({
        timeoutMs: nonNegativeInt(30_000),
        stableSamples: positiveInt(10),
        includeScreenshot: { type: 'boolean' },
      }),
    ],
    3,
    [
      '["TextEdit","123",[{"window":{"visible":true,"titleContains":"未命名"}}],{"timeoutMs":5000,"stableSamples":2}]',
      '["TextEdit","123",[{"element":{"role":"button","labelContains":"保存","enabled":true}}],{"includeScreenshot":true}]',
    ],
  ),
  operation(
    'launch',
    '打开指定的已安装应用，可选激活显示或携带文件/URL 参数',
    '[app,{activate?,urls?}?]',
    true,
    [
      app,
      options({
        activate: { type: 'boolean' },
        urls: { type: 'array', items: text(2048), minItems: 1, maxItems: 16 },
      }),
    ],
    1,
  ),
  operation(
    'click',
    '点击当前快照中的控件引用（element_token）或最近一次窗口截图像素坐标 {x,y,windowId,captureId?}（window-screenshot-pixels，勿直接套用 windowBounds 或 snapshot.elements[].frame）。默认 background 后台投递不抢焦点，仅必要时传 delivery:"foreground"',
    '[app,ref|{x,y,windowId,captureId?},{windowId?,button?,count?,delivery?}?]',
    true,
    [
      app,
      clickTargetSchema,
      options({
        windowId,
        button,
        count: { type: 'integer', minimum: 1, maximum: 3 },
        delivery,
      }),
    ],
    2,
    ['["TextEdit","s0000002a:11"]', '["TextEdit",{"x":120,"y":64,"windowId":"123"},{"button":"left","count":1}]'],
  ),
  operation(
    'setValue',
    '直接设置当前快照中可编辑控件的值（通过无障碍/提交手势写入并报告 committed 状态）',
    '[app,ref,text,{windowId?}?]',
    true,
    [app, ref, { type: 'string', maxLength: 16_000 }, options({ windowId })],
    3,
    ['["TextEdit","s0000002a:14","Hello"]', '["TextEdit","s0000002a:14","",{"windowId":"123"}]'],
  ),
  operation(
    'type',
    '向指定应用的窗口输入文本（适合当前已聚焦输入框或自绘文本区）',
    '[app,windowId,text]',
    true,
    [app, windowId, { type: 'string', minLength: 1, maxLength: 16_000 }],
    3,
  ),
  operation(
    'press',
    '向指定应用的窗口发送单个按键或组合键（如 "Return"、"cmd+,"、"ctrl+s"）',
    '[app,windowId,key,{modifiers?,focus?}?]',
    true,
    [app, windowId, text(80), options({ modifiers: modifierList, focus: { type: 'boolean' } })],
    3,
  ),
  operation(
    'scroll',
    '在指定窗口内滚动（默认 background 后台投递）；可选 {x?,y?} 使用最近一次窗口截图像素坐标（window-screenshot-pixels）',
    '[app,windowId,direction,{x?,y?,amount?,by?,delivery?}?]',
    true,
    [
      app,
      windowId,
      { enum: computerScrollDirections },
      options({
        x: finiteNumber,
        y: finiteNumber,
        amount: positiveInt(50),
        by: { enum: computerScrollUnits },
        delivery,
      }),
    ],
    3,
  ),
  operation(
    'drag',
    '在指定窗口内从起点 {x,y} 拖拽到终点 {x,y}，使用最近一次窗口截图像素坐标（window-screenshot-pixels，对应最近一次 screenshot 或 snapshot(includeScreenshot:true) 的 width × height）；窗口缩放或 resize 后需重拍截图再拖拽',
    '[app,windowId,{x,y},{x,y},{button?,durationMs?,steps?,modifiers?}?]',
    true,
    [
      app,
      windowId,
      point,
      point,
      options({
        button,
        durationMs: positiveInt(10_000),
        steps: positiveInt(200),
        modifiers: modifierList,
      }),
    ],
    4,
  ),
  operation(
    'menu',
    '按层级路径触发指定应用的原生菜单项，例如 ["File", "Save As..."]；后台调用在 Electron/自绘应用上可能静默无效且返回 effect:"unverifiable"，调用后需通过 snapshot(since:"latest")、verify 或 screenshot 核实效果',
    '[app,windowId,path,{delivery?}?]',
    true,
    [app, windowId, { type: 'array', items: text(120), minItems: 1, maxItems: 16 }, options({ delivery })],
    3,
    ['["TextEdit","123",["File","Save..."]]', '["TextEdit","123",["Edit","Select All"],{"delivery":"background"}]'],
  ),
  operation(
    'windowFrame',
    '调整指定窗口在桌面逻辑坐标（screen points，与 windows.bounds 一致）中的位置与宽高',
    '[app,windowId,{x,y,width,height}]',
    true,
    [app, windowId, windowFrameSchema],
    3,
  ),
  operation(
    'batch',
    '通过 system_write 串行调用，在同一应用窗口内按顺序执行多个已知操作并可一次性观察结果，遇错即停以减少多轮往返',
    '[app,windowId,steps,{observe?}?]',
    true,
    [
      app,
      windowId,
      { type: 'array', items: batchStepSchema, minItems: 1, maxItems: 20 },
      options({ observe: { type: 'boolean' } }),
    ],
    3,
    [
      '["TextEdit","123",[{"tool":"click","args":{"ref":"s0000002a:11"}},{"tool":"setValue","args":{"ref":"s0000002a:14","text":"Hello"}},{"tool":"press","args":{"key":"Return"}}],{"observe":true}]',
      '["TextEdit","123",[{"tool":"menu","args":{"path":["File","New"]}},{"tool":"type","args":{"text":"Notes"}}]]',
    ],
  ),
]

export type ComputerState = {
  enabled: boolean
  agentCursor: boolean
  platform: 'darwin' | 'win32'
  accessibility: boolean
  screenRecording: string
}

export type ComputerPermission = 'accessibility' | 'screen'
export type ComputerReply =
  { ok: true; result: unknown } | { ok: false; code: ReadErrorCode; message: string; details?: SystemReadErrorDetails }
export type ComputerPlatform = {
  state: () => Promise<ComputerState>
  enable: (enabled: boolean) => Promise<void>
  setAgentCursor: (enabled: boolean) => Promise<void>
  permission: (kind: ComputerPermission) => Promise<void>
  execute: (request: SystemClientRequest) => Promise<ComputerReply>
  release: (registrationId: string, executionId?: string) => Promise<void>
  onChange: (listener: () => void) => () => void
}

export function desktopComputer(): ComputerPlatform | undefined {
  return (globalThis as { window?: { piPlatform?: { computer?: ComputerPlatform } } }).window?.piPlatform?.computer
}
