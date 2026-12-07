import { Button } from '@pi-meme/ui/components/ui/button'
import { cn } from '@pi-meme/ui/lib/utils'
import { AppWindow, Check, Copy, Search } from 'lucide-react'
import * as React from 'react'
import { parseComputerResult, type ComputerBatchStepResult, type ComputerToolInfo } from '../model/tool-details'

const actionLabels: Record<string, string> = {
  apps: '应用列表',
  windows: '窗口列表',
  snapshot: '窗口控件',
  screenshot: '窗口截图',
  verify: '状态校验',
  launch: '打开应用',
  click: '点击控件',
  setValue: '填写控件',
  type: '输入文本',
  press: '发送按键',
  scroll: '滚动窗口',
  drag: '拖拽操作',
  menu: '应用菜单',
  windowFrame: '窗口尺寸',
  batch: '批量操作',
}

const phaseLabels = new Map([
  ['target', '定位目标'],
  ['focus', '窗口聚焦'],
  ['observation', '读取界面'],
  ['action', '执行动作'],
])

const deliveryLabels = new Map([
  ['not_delivered', '动作未送达'],
  ['delivery_uncertain', '动作是否送达待确认'],
  ['delivered_verified', '工具已核对动作结果'],
  ['background', '后台投递'],
  ['foreground', '前台激活'],
])

const effectLabels = new Map([
  ['confirmed', '已确认生效'],
  ['partial', '部分生效'],
  ['unverifiable', '结果待核对'],
  ['suspected_noop', '可能未生效'],
  ['refused', '已拒绝执行'],
])

const routeLabels = new Map([
  ['accessibility', '无障碍'],
  ['synthetic_events', '合成事件'],
  ['global_input', '全局输入'],
  ['system_api', '系统接口'],
  ['dom', 'DOM'],
  ['trusted_input', '可信输入'],
])

const committedLabels = new Map([
  ['committed', '已提交生效'],
  ['not_committed', '未提交'],
  ['unproven', '待核对'],
])

const directionLabels: Record<string, string> = {
  up: '向上',
  down: '向下',
  left: '向左',
  right: '向右',
}

const buttonLabels: Record<string, string> = {
  left: '左键',
  right: '右键',
  middle: '中键',
}

const verifyStatusLabels: Record<string, string> = {
  passed: '校验通过',
  failed: '校验未通过',
  timed_out: '校验超时',
  unknown: '结果未知',
}

function effectBadgeClass(effect: string | undefined) {
  if (effect === 'confirmed') return 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
  if (effect === 'refused') return 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
  return 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
}

type FlatSnapshotNode = {
  key: string
  depth: number
  role: string
  label: string
  value?: string
  refId?: string
  disabled?: boolean
  selected?: boolean
  url?: string
}

type AppListItem = {
  appId?: string
  name?: string
  pid?: number
  running?: boolean
  active?: boolean
  launchPath?: string
}

type WindowListItem = {
  id?: string
  title?: string
  isOnScreen?: boolean
  minimized?: boolean
  bounds?: { x?: number; y?: number; width?: number; height?: number }
}

type SnapshotViewData = {
  nodes: FlatSnapshotNode[]
  treeDiff?: string
  treeMarkdown?: string
  sinceStatus?: string
  truncated?: boolean
  degraded?: boolean
  truncationHint?: string
}

type VerifyPredicateOutcome = {
  passed?: boolean
  detail?: string
  reason?: string
}

type VerifyViewData = {
  status?: string
  stable?: boolean
  elapsedMs?: number
  samples?: number
  predicates: VerifyPredicateOutcome[]
}

type BatchViewData = {
  ok?: boolean
  completed?: number
  total?: number
  steps: ComputerBatchStepResult[]
  observation?: SnapshotViewData
  observationError?: string
  observationTruncated?: boolean
  errorStepIndex?: number
  errorStepTool?: string
}

function readString(record: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const val = record[key]
    if (typeof val === 'string' && val.trim()) return val.trim()
  }
  return undefined
}

function parseElementsArray(elements: unknown[]): FlatSnapshotNode[] {
  const out: FlatSnapshotNode[] = []
  for (let index = 0; index < elements.length; index++) {
    const entry = elements[index]
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const rec = entry as Record<string, unknown>
    const role = readString(rec, 'role') ?? 'element'
    const label = readString(rec, 'label', 'valueDescription') ?? ''
    const value = readString(rec, 'value')
    const refId = readString(rec, 'elementToken')
    const url = readString(rec, 'url')
    const depth = typeof rec.depth === 'number' && Number.isFinite(rec.depth) && rec.depth >= 0 ? rec.depth : 0
    const disabled = rec.enabled === false
    const selected = rec.selected === true
    out.push({
      key: `${index}:${refId ?? index}`,
      depth,
      role,
      label,
      value,
      refId,
      disabled,
      selected,
      url,
    })
  }
  return out
}

function parseSnapshotRecord(rec: Record<string, unknown>): SnapshotViewData | undefined {
  const nodes = Array.isArray(rec.elements) ? parseElementsArray(rec.elements) : []
  const treeDiff = readString(rec, 'treeDiff')
  const treeMarkdown = readString(rec, 'treeMarkdown')
  const sinceStatus = readString(rec, 'sinceStatus')
  const truncated = rec.truncated === true
  const degraded = rec.degraded === true
  const truncationHint = readString(rec, 'truncationHint')

  if (
    Array.isArray(rec.elements) ||
    treeDiff !== undefined ||
    treeMarkdown !== undefined ||
    sinceStatus !== undefined
  ) {
    return {
      nodes,
      treeDiff,
      treeMarkdown,
      sinceStatus,
      truncated,
      degraded,
      truncationHint,
    }
  }
  return undefined
}

function DiffLines({ diff }: { diff: string }) {
  const lines = diff.split('\n')
  return (
    <pre className="max-h-[min(18rem,45dvh)] overflow-auto overscroll-contain py-1.5 font-mono text-[11px] leading-relaxed">
      {lines.map((line, index) => {
        const added = line.startsWith('+')
        const removed = line.startsWith('-')
        return (
          <div
            key={index}
            className={cn(
              'px-3 whitespace-pre-wrap [overflow-wrap:anywhere]',
              added && 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
              removed && 'bg-rose-500/10 text-rose-700 dark:text-rose-300',
            )}
          >
            {line || ' '}
          </div>
        )
      })}
    </pre>
  )
}

export const ComputerToolDetails = React.memo(ComputerToolDetailsContent)

function ComputerToolDetailsContent({
  info,
  result,
  isRunning,
  isPaused,
  isError,
  hasImages = false,
}: {
  info: ComputerToolInfo
  result: unknown
  isRunning: boolean
  isPaused: boolean
  isError: boolean
  hasImages?: boolean
}) {
  const [showRaw, setShowRaw] = React.useState(false)
  const [filter, setFilter] = React.useState('')
  const [copyState, setCopyState] = React.useState<'idle' | 'copied' | 'failed'>('idle')

  const { parsed, rawText, error, effect, route, delivery, retry, hint, summary, committed, target, batch } =
    React.useMemo(() => parseComputerResult(result), [result])

  const formattedRaw = React.useMemo(() => {
    if (!rawText) return ''
    if (typeof parsed === 'object' && parsed !== null) {
      try {
        return JSON.stringify(parsed, null, 2)
      } catch {
        return rawText
      }
    }
    return rawText
  }, [parsed, rawText])

  React.useEffect(() => {
    if (copyState !== 'copied') return
    const timer = setTimeout(setCopyState, 2000, 'idle')
    return () => clearTimeout(timer)
  }, [copyState])

  const appsList = React.useMemo(() => {
    if (info.action !== 'apps' || !Array.isArray(parsed)) return undefined
    return parsed.filter((item): item is AppListItem => Boolean(item && typeof item === 'object'))
  }, [info.action, parsed])

  const windowsList = React.useMemo(() => {
    if (info.action !== 'windows' || !Array.isArray(parsed)) return undefined
    return parsed.filter((item): item is WindowListItem => Boolean(item && typeof item === 'object'))
  }, [info.action, parsed])

  const snapshotData = React.useMemo(() => {
    if (info.action !== 'snapshot') return undefined
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parseSnapshotRecord(parsed as Record<string, unknown>)
    }
    return undefined
  }, [info.action, parsed])

  const verifyData = React.useMemo((): VerifyViewData | undefined => {
    if (info.action !== 'verify' || !parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    const rec = parsed as Record<string, unknown>
    const status = readString(rec, 'status')
    const predicates = Array.isArray(rec.predicates)
      ? rec.predicates.filter((item): item is VerifyPredicateOutcome => Boolean(item && typeof item === 'object'))
      : []
    if (!status && predicates.length === 0) return undefined
    return {
      status,
      stable: typeof rec.stable === 'boolean' ? rec.stable : undefined,
      elapsedMs: typeof rec.elapsedMs === 'number' ? rec.elapsedMs : undefined,
      samples: typeof rec.samples === 'number' ? rec.samples : undefined,
      predicates,
    }
  }, [info.action, parsed])

  const batchData = React.useMemo((): BatchViewData | undefined => {
    if (info.action !== 'batch' || !batch) return undefined
    return {
      ok: batch.ok,
      completed: batch.completed,
      total: batch.total,
      steps: batch.steps,
      observation: batch.observation ? parseSnapshotRecord(batch.observation) : undefined,
      observationError: batch.observationError,
      observationTruncated: batch.observationTruncated,
      errorStepIndex: batch.errorStepIndex,
      errorStepTool: batch.errorStepTool,
    }
  }, [info.action, batch])

  const filteredApps = React.useMemo(() => {
    if (!appsList) return []
    const q = filter.trim().toLowerCase()
    if (!q) return appsList
    return appsList.filter(
      (item) => (item.name?.toLowerCase().includes(q) ?? false) || (item.appId?.toLowerCase().includes(q) ?? false),
    )
  }, [appsList, filter])

  const filteredNodes = React.useMemo(() => {
    if (!snapshotData) return []
    const q = filter.trim().toLowerCase()
    if (!q) return snapshotData.nodes
    return snapshotData.nodes.filter(
      (node) =>
        node.label.toLowerCase().includes(q) ||
        node.role.toLowerCase().includes(q) ||
        (node.value?.toLowerCase().includes(q) ?? false) ||
        (node.refId?.toLowerCase().includes(q) ?? false),
    )
  }, [snapshotData, filter])

  const actionLabel = actionLabels[info.action] ?? info.operation
  const errorCode = error?.nativeCode ?? error?.code
  const phase = phaseLabels.get(error?.phase ?? '')
  const effectLabel = effectLabels.get(effect ?? '')
  const routeLabel = routeLabels.get(route ?? '')
  const deliveryLabel = deliveryLabels.get(delivery ?? '')
  const committedLabel = committedLabels.get(committed ?? '')
  const recovery = error?.recovery ?? (retry === 'unsafe' ? '请先回读界面确认结果' : undefined)
  const hasRaw = Boolean(formattedRaw)

  const batchTotal = batchData?.total ?? info.stepsCount
  let statText = ''
  if (appsList) {
    statText = filter.trim() ? `${filteredApps.length} / ${appsList.length} 个应用` : `${appsList.length} 个应用`
  } else if (windowsList) {
    statText = `${windowsList.length} 个窗口`
  } else if (snapshotData) {
    if (snapshotData.treeDiff) {
      statText = '增量变更'
    } else if (snapshotData.sinceStatus === 'no_change' && snapshotData.nodes.length === 0) {
      statText = '无变化'
    } else if (snapshotData.nodes.length > 0) {
      statText = filter.trim()
        ? `${filteredNodes.length} / ${snapshotData.nodes.length} 个控件`
        : `${snapshotData.nodes.length} 个控件`
    } else if (info.windowId) {
      statText = `窗口 ${info.windowId}`
    }
  } else if (batchData && typeof batchData.completed === 'number' && typeof batchTotal === 'number') {
    statText = `已完成 ${batchData.completed} / ${batchTotal} 步`
  } else if (info.stepsCount) {
    statText = `${info.stepsCount} 步`
  } else if (info.windowId) {
    statText = `窗口 ${info.windowId}`
  }

  const keyParts = React.useMemo(() => {
    const parts: string[] = []
    if (info.modifiers?.length) parts.push(...info.modifiers)
    if (info.key) parts.push(...info.key.split('+').filter(Boolean))
    return parts
  }, [info.key, info.modifiers])

  const hasStructuredParams = Boolean(
    info.ref ||
    info.coordinates ||
    info.menuPath?.length ||
    info.direction ||
    keyParts.length > 0 ||
    info.text !== undefined ||
    info.frame ||
    info.stepsCount ||
    effectLabel ||
    routeLabel ||
    deliveryLabel ||
    committedLabel ||
    summary ||
    hint ||
    recovery,
  )

  return (
    <div className="my-2 min-w-0 overflow-hidden rounded-lg border border-border/70 bg-transparent text-xs text-muted-foreground select-text">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border/50 px-3 py-1.5">
        <span className="rounded bg-muted/60 px-1.5 py-0.5 text-[11px] font-medium text-foreground/85">
          {actionLabel}
        </span>
        {info.app && <span className="min-w-0 truncate font-medium text-foreground/90">{info.app}</span>}
        {info.query && (
          <span className="min-w-0 truncate rounded bg-muted/40 px-1.5 py-0.5 text-[11px] text-muted-foreground">
            “{info.query}”
          </span>
        )}
        {statText && <span className="ml-auto shrink-0 tabular-nums text-[11px]">{statText}</span>}
        <div className={cn('flex items-center gap-0.5', !statText && 'ml-auto')}>
          {hasRaw && !(hasImages && !isError && info.action === 'screenshot') && (
            <Button
              variant="ghost"
              size="xs"
              aria-label={showRaw ? '切换为结构化视图' : '查看原始数据'}
              className="h-6 text-muted-foreground hover:text-foreground"
              onClick={() => setShowRaw((prev) => !prev)}
            >
              {showRaw ? '结构化视图' : '原始数据'}
            </Button>
          )}
          {hasRaw && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={copyState === 'copied' ? '已复制' : '复制原始数据'}
              className="size-6 text-muted-foreground hover:text-foreground"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(formattedRaw)
                  setCopyState('copied')
                } catch {
                  setCopyState('failed')
                }
              }}
            >
              {copyState === 'copied' ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            </Button>
          )}
        </div>
      </div>
      {hasRaw && copyState === 'failed' && (
        <p role="alert" className="border-b border-border/50 px-3 py-2 text-destructive">
          复制原始数据失败，请重试
        </p>
      )}

      {showRaw ? (
        <pre className="max-h-[min(16rem,40dvh)] overflow-auto overscroll-contain p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
          {formattedRaw}
        </pre>
      ) : batchData ? (
        <div className="divide-y divide-border/40">
          {batchData.steps.length > 0 ? (
            <div className="max-h-[min(14rem,35dvh)] divide-y divide-border/40 overflow-auto overscroll-contain">
              {batchData.steps.map((step) => {
                const stepEffectLabel = effectLabels.get(step.effect ?? '')
                return (
                  <div key={`${step.index}-${step.tool}`} className="flex items-center gap-2 px-3 py-1.5">
                    <span className="w-8 shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                      #{step.index + 1}
                    </span>
                    <span className="min-w-0 truncate text-foreground/90">{actionLabels[step.tool] ?? step.tool}</span>
                    {stepEffectLabel && (
                      <span
                        className={cn(
                          'ml-auto shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium',
                          effectBadgeClass(step.effect),
                        )}
                      >
                        {stepEffectLabel}
                      </span>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            batchData.ok !== false &&
            !error &&
            !isError &&
            !batchData.observation &&
            !batchData.observationTruncated &&
            !batchData.observationError && <div className="px-3 py-2.5">已完成 {batchData.completed ?? 0} 步</div>
          )}
          {(batchData.ok === false || error || isError) && (
            <div className="space-y-1 bg-rose-500/5 px-3 py-2.5">
              {(batchData.errorStepIndex !== undefined || batchData.errorStepTool) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-medium text-rose-600 dark:text-rose-400">
                    {batchData.errorStepIndex !== undefined ? `第 ${batchData.errorStepIndex + 1} 步失败` : '执行失败'}
                  </span>
                  {batchData.errorStepTool && (
                    <span className="text-foreground/85">
                      {actionLabels[batchData.errorStepTool] ?? batchData.errorStepTool}
                    </span>
                  )}
                </div>
              )}
              <p className="text-foreground [overflow-wrap:anywhere]">
                {error?.message || (!batchData.steps.length ? rawText : undefined) || '批量操作执行失败'}
              </p>
              {(errorCode || phase || effectLabel || routeLabel) && (
                <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                  {errorCode && <span className="font-mono text-[11px]">{errorCode}</span>}
                  {phase && <span>{phase}</span>}
                  {effectLabel && <span>{effectLabel}</span>}
                  {routeLabel && <span>{routeLabel}</span>}
                </div>
              )}
              {(deliveryLabel || recovery) && (
                <p className="[overflow-wrap:anywhere]">{[deliveryLabel, recovery].filter(Boolean).join('。')}</p>
              )}
            </div>
          )}
          {batchData.observation && (
            <div>
              {(batchData.observation.truncated || batchData.observation.degraded) && (
                <div className="border-b border-border/40 bg-amber-500/5 px-3 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                  {batchData.observation.truncationHint ||
                    (batchData.observation.truncated ? '控件树已截断，可传 query 过滤缩小范围' : '控件树已降级读取')}
                </div>
              )}
              {batchData.observation.treeDiff ? (
                <DiffLines diff={batchData.observation.treeDiff} />
              ) : batchData.observation.sinceStatus === 'no_change' &&
                batchData.observation.nodes.length === 0 &&
                !batchData.observation.treeMarkdown ? (
                <div className="px-3 py-2">操作后界面无变化</div>
              ) : batchData.observation.nodes.length > 0 ? (
                <div className="px-3 py-2 text-foreground/85">
                  操作后观察到 {batchData.observation.nodes.length} 个控件
                </div>
              ) : batchData.observation.treeMarkdown ? (
                <pre className="max-h-[min(12rem,30dvh)] overflow-auto overscroll-contain p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {batchData.observation.treeMarkdown}
                </pre>
              ) : null}
            </div>
          )}
          {batchData.observationTruncated && (
            <div className="bg-amber-500/5 px-3 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
              操作后界面观察因超出输出预算已省略
            </div>
          )}
          {batchData.observationError && (
            <div className="bg-amber-500/5 px-3 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
              操作后观察失败：{batchData.observationError}
            </div>
          )}
        </div>
      ) : error || isError ? (
        <div className="space-y-1 px-3 py-2.5">
          <p className="text-foreground [overflow-wrap:anywhere]">
            {error?.message || rawText || '工具未返回错误详情'}
          </p>
          {(errorCode || phase || effectLabel || routeLabel) && (
            <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
              {errorCode && <span className="font-mono text-[11px]">{errorCode}</span>}
              {phase && <span>{phase}</span>}
              {effectLabel && <span>{effectLabel}</span>}
              {routeLabel && <span>{routeLabel}</span>}
            </div>
          )}
          {(deliveryLabel || recovery) && (
            <p className="[overflow-wrap:anywhere]">{[deliveryLabel, recovery].filter(Boolean).join('。')}</p>
          )}
        </div>
      ) : isRunning && !rawText && !hasImages ? (
        <div className="px-3 py-2.5">{isPaused ? '已暂停，等待继续执行…' : '正在与本机应用交互…'}</div>
      ) : info.action === 'screenshot' && hasImages ? null : appsList ? (
        appsList.length === 0 ? (
          <div className="px-3 py-2.5">未找到本机应用</div>
        ) : (
          <div>
            {appsList.length > 10 && (
              <div className="flex items-center gap-1.5 border-b border-border/40 px-3 py-1.5">
                <Search className="size-3.5 shrink-0 text-muted-foreground/70" />
                <input
                  type="text"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="筛选应用名称或标识…"
                  aria-label="筛选本机应用"
                  className="w-full min-w-0 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
                />
              </div>
            )}
            {filteredApps.length === 0 ? (
              <div className="px-3 py-2.5">没有匹配的应用</div>
            ) : (
              <div className="max-h-[min(16rem,40dvh)] divide-y divide-border/40 overflow-auto overscroll-contain">
                {filteredApps.map((item, index) => (
                  <div
                    key={`${item.appId ?? item.name ?? index}-${item.pid ?? ''}`}
                    className="flex items-center gap-2 px-3 py-2"
                  >
                    <AppWindow className="size-3.5 shrink-0 text-muted-foreground/80" />
                    <span className="min-w-0 truncate text-foreground/90">{item.name || item.appId || '未知应用'}</span>
                    {item.appId && item.appId !== item.name && (
                      <span className="min-w-0 truncate font-mono text-[11px] text-muted-foreground/75">
                        {item.appId}
                      </span>
                    )}
                    <span
                      className={cn(
                        'ml-auto shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium',
                        item.active
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : item.running
                            ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                            : 'bg-muted/60 text-muted-foreground',
                      )}
                    >
                      {item.active ? '当前活跃' : item.running ? '运行中' : '未运行'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      ) : windowsList ? (
        windowsList.length === 0 ? (
          <div className="px-3 py-2.5">未找到可用窗口</div>
        ) : (
          <div className="max-h-[min(14rem,35dvh)] divide-y divide-border/40 overflow-auto overscroll-contain">
            {windowsList.map((win, index) => (
              <div key={win.id ?? index} className="flex items-center gap-2 px-3 py-2">
                <AppWindow className="size-3.5 shrink-0 text-muted-foreground/80" />
                <span className="min-w-0 flex-1 truncate text-foreground/90">{win.title || '无标题窗口'}</span>
                {win.minimized && (
                  <span className="shrink-0 rounded bg-muted/60 px-1 py-0.5 text-[10px] text-muted-foreground">
                    已最小化
                  </span>
                )}
                {win.bounds?.width && win.bounds?.height && (
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground/75">
                    {Math.round(win.bounds.width)}×{Math.round(win.bounds.height)}
                  </span>
                )}
                {win.id && <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{win.id}</span>}
              </div>
            ))}
          </div>
        )
      ) : snapshotData ? (
        <div>
          {(snapshotData.truncated || snapshotData.degraded) && (
            <div className="border-b border-border/40 bg-amber-500/5 px-3 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
              {snapshotData.truncationHint ||
                (snapshotData.truncated ? '控件树已截断，可传 query 过滤缩小范围' : '控件树已降级读取')}
            </div>
          )}
          {snapshotData.treeDiff ? (
            <DiffLines diff={snapshotData.treeDiff} />
          ) : snapshotData.sinceStatus === 'no_change' &&
            snapshotData.nodes.length === 0 &&
            !snapshotData.treeMarkdown ? (
            <div className="px-3 py-2.5">自上次快照以来界面无变化</div>
          ) : snapshotData.nodes.length > 0 ? (
            <>
              {snapshotData.nodes.length > 10 && (
                <div className="flex items-center gap-1.5 border-b border-border/40 px-3 py-1.5">
                  <Search className="size-3.5 shrink-0 text-muted-foreground/70" />
                  <input
                    type="text"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder="筛选控件、文本或引用…"
                    aria-label="筛选界面控件"
                    className="w-full min-w-0 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
                  />
                </div>
              )}
              {filteredNodes.length === 0 ? (
                <div className="px-3 py-2.5">没有匹配的控件</div>
              ) : (
                <div className="max-h-[min(18rem,45dvh)] overflow-auto overscroll-contain py-1 font-mono text-[11px] leading-relaxed">
                  {filteredNodes.map((node) => (
                    <div
                      key={node.key}
                      style={{ paddingLeft: `${10 + Math.min(node.depth, 10) * 14}px` }}
                      className={cn(
                        'flex items-center gap-2 py-0.5 pr-3 hover:bg-muted/30',
                        node.disabled && 'opacity-60',
                      )}
                    >
                      <span className="shrink-0 rounded bg-muted/70 px-1.5 py-px font-sans text-[10px] text-muted-foreground">
                        {node.role}
                      </span>
                      {node.label && (
                        <span className="min-w-0 truncate font-sans text-xs text-foreground/90">{node.label}</span>
                      )}
                      {node.value && (
                        <span className="min-w-0 truncate text-muted-foreground">= {JSON.stringify(node.value)}</span>
                      )}
                      {node.selected && (
                        <span className="shrink-0 rounded bg-emerald-500/15 px-1 py-px font-sans text-[10px] text-emerald-600 dark:text-emerald-400">
                          已选
                        </span>
                      )}
                      {node.disabled && (
                        <span className="shrink-0 rounded bg-muted/60 px-1 py-px font-sans text-[10px] text-muted-foreground">
                          已禁用
                        </span>
                      )}
                      {node.refId && (
                        <span className="ml-auto shrink-0 text-[11px] text-muted-foreground/75">{node.refId}</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : snapshotData.treeMarkdown ? (
            <pre className="max-h-[min(18rem,45dvh)] overflow-auto overscroll-contain p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
              {snapshotData.treeMarkdown}
            </pre>
          ) : (
            <div className="px-3 py-2.5">未读取到界面控件</div>
          )}
        </div>
      ) : verifyData ? (
        <div className="flex flex-col gap-1.5 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {verifyData.status && (
              <span
                className={cn(
                  'rounded px-1.5 py-0.5 text-[11px] font-medium',
                  verifyData.status === 'passed'
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
                )}
              >
                {verifyStatusLabels[verifyData.status] ?? verifyData.status}
              </span>
            )}
            {verifyData.elapsedMs !== undefined && (
              <span className="font-mono text-[11px] tabular-nums">{verifyData.elapsedMs} ms</span>
            )}
            {info.expectCount !== undefined && <span>{info.expectCount} 条断言</span>}
          </div>
          {verifyData.predicates.length > 0 && (
            <div className="space-y-1 pt-0.5">
              {verifyData.predicates.map((predicate, index) => {
                const ok = predicate.passed
                return (
                  <div key={index} className="flex items-start gap-2">
                    <span
                      className={cn(
                        'mt-0.5 shrink-0 rounded px-1 py-px text-[10px] font-medium',
                        ok
                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                          : 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
                      )}
                    >
                      {ok ? '通过' : '未满足'}
                    </span>
                    <span className="min-w-0 text-foreground/85 [overflow-wrap:anywhere]">
                      {predicate.detail || predicate.reason || `断言 #${index + 1}`}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5 px-3 py-2.5">
          {(effectLabel || routeLabel || deliveryLabel || committedLabel) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {effectLabel && (
                <span className={cn('rounded px-1.5 py-0.5 text-[11px] font-medium', effectBadgeClass(effect))}>
                  {effectLabel}
                </span>
              )}
              {routeLabel && (
                <span className="rounded bg-muted/60 px-1.5 py-0.5 text-[11px] text-foreground/80">{routeLabel}</span>
              )}
              {deliveryLabel && <span className="rounded bg-muted/50 px-1.5 py-0.5 text-[11px]">{deliveryLabel}</span>}
              {committedLabel && (
                <span className="rounded bg-muted/50 px-1.5 py-0.5 text-[11px]">{committedLabel}</span>
              )}
            </div>
          )}
          {info.ref && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-14 shrink-0 text-muted-foreground/80">目标控件</span>
              {target && <span className="min-w-0 truncate text-foreground/90">{target}</span>}
              <span className="rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-foreground/90">
                {info.ref}
              </span>
              {info.button && <span>{buttonLabels[info.button] ?? info.button}</span>}
              {info.count && info.count > 1 && <span>{info.count === 2 ? '双击' : `${info.count} 连击`}</span>}
            </div>
          )}
          {info.coordinates && info.action === 'drag' && info.dragTo ? (
            <div className="flex items-center gap-2">
              <span className="w-14 shrink-0 text-muted-foreground/80">拖拽路径</span>
              <span className="font-mono text-[11px] text-foreground/90">
                ({Math.round(info.coordinates.x)}, {Math.round(info.coordinates.y)}) → ({Math.round(info.dragTo.x)},{' '}
                {Math.round(info.dragTo.y)})
              </span>
            </div>
          ) : (
            info.coordinates && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-14 shrink-0 text-muted-foreground/80">目标坐标</span>
                <span className="rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-foreground/90">
                  ({Math.round(info.coordinates.x)}, {Math.round(info.coordinates.y)})
                </span>
                {info.button && <span>{buttonLabels[info.button] ?? info.button}</span>}
                {info.count && info.count > 1 && <span>{info.count === 2 ? '双击' : `${info.count} 连击`}</span>}
              </div>
            )
          )}
          {info.menuPath && info.menuPath.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="w-14 shrink-0 text-muted-foreground/80">菜单路径</span>
              <span className="min-w-0 text-foreground/90 [overflow-wrap:anywhere]">{info.menuPath.join(' › ')}</span>
            </div>
          )}
          {info.direction && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-14 shrink-0 text-muted-foreground/80">滚动方向</span>
              <span className="text-foreground/90">{directionLabels[info.direction] ?? info.direction}</span>
              {info.amount !== undefined && (
                <span>
                  {info.amount} {info.scrollBy === 'page' ? '页' : '行'}
                </span>
              )}
            </div>
          )}
          {keyParts.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="w-14 shrink-0 text-muted-foreground/80">按键组合</span>
              <div className="flex flex-wrap items-center gap-1">
                {keyParts.map((part, idx) => (
                  <React.Fragment key={`${part}-${idx}`}>
                    {idx > 0 && <span className="text-muted-foreground/60">+</span>}
                    <kbd className="rounded border border-border/80 bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] text-foreground/90">
                      {part}
                    </kbd>
                  </React.Fragment>
                ))}
              </div>
            </div>
          )}
          {info.text !== undefined && (
            <div className="flex items-start gap-2">
              <span className="w-14 shrink-0 pt-0.5 text-muted-foreground/80">输入内容</span>
              <pre className="max-h-28 min-w-0 flex-1 overflow-auto rounded bg-muted/40 px-2 py-1 font-mono text-[11px] text-foreground/90 whitespace-pre-wrap [overflow-wrap:anywhere]">
                {info.text}
              </pre>
            </div>
          )}
          {info.frame && (
            <div className="flex items-center gap-2">
              <span className="w-14 shrink-0 text-muted-foreground/80">窗口区域</span>
              <span className="font-mono text-[11px] text-foreground/90">
                ({Math.round(info.frame.x)}, {Math.round(info.frame.y)}) · {Math.round(info.frame.width)}×
                {Math.round(info.frame.height)}
              </span>
            </div>
          )}
          {info.stepsCount !== undefined && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-14 shrink-0 text-muted-foreground/80">批量步骤</span>
              <span className="text-foreground/90">共 {info.stepsCount} 步</span>
              {info.stepTools?.map((tool, index) => (
                <span key={`${tool}-${index}`} className="rounded bg-muted/50 px-1.5 py-0.5 text-[11px]">
                  {actionLabels[tool] ?? tool}
                </span>
              ))}
            </div>
          )}
          {summary && <p className="text-foreground/85 [overflow-wrap:anywhere]">{summary}</p>}
          {(hint || recovery) && (
            <p className="[overflow-wrap:anywhere]">
              {hint && recovery && hint !== recovery ? `${hint}。${recovery}` : (hint ?? recovery)}
            </p>
          )}
          {!hasStructuredParams && rawText && (
            <pre className="max-h-[min(12rem,30dvh)] overflow-auto font-mono text-[11px] whitespace-pre-wrap [overflow-wrap:anywhere]">
              {formattedRaw}
            </pre>
          )}
        </div>
      )}
    </div>
  )
}
