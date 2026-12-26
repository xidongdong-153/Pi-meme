import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react'
import { ChevronDown } from 'lucide-react'
import {
  contextPartKinds,
  type ContextPartKind,
  type ContextPromptItem,
  type ContextRequest,
  type ContextWindowApi,
  type ContextWindowTarget,
} from '@pi-meme/contracts/context-window'
import {
  cellsOf,
  fmtK,
  formatTokenCount,
  headroom,
  health,
  itemName,
  partNames,
  tilesOf,
  type ContextTile,
} from './layout'
import { Dialog, DialogContent, DialogTitle } from '@pi-meme/ui/components/ui/dialog'
import { RevealContent } from '@pi-meme/ui/components/reveal-content'
import { describeCapacityUsage, formatPercent } from '@pi-meme/ui/lib/utils'
import { ModelIcon } from './model-icon'
import './context-window.css'

const ContextTextDialog = lazy(() => import('./context-text-dialog'))
export type ContextWindowPanelProps = {
  api: ContextWindowApi
  session: ContextWindowTarget
  visible: boolean
  reducedMotion?: boolean
  sessionName?: string
  onChange?: (listener: () => void) => () => void
}
type TextPick = { request: ContextRequest; kind: ContextPartKind; item?: ContextPromptItem }
type Focus = {
  kind: ContextPartKind | 'free'
  itemId?: string
  chart?: { mode: 'map'; key: string } | { mode: 'grid'; index: number }
}
type Point = { id: string; tokens: number; sequence: number; counted: boolean }
const requestTimeFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'medium' })
function LookIcon({ mode }: { mode: 'map' | 'grid' }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      {mode === 'map' ? (
        <>
          <rect x="1.5" y="2" width="5.5" height="12" rx="1.6" />
          <rect x="8.5" y="2" width="6" height="6.5" rx="1.6" />
          <rect x="8.5" y="10" width="6" height="4" rx="1.4" />
        </>
      ) : (
        [2, 6.5, 11].flatMap((y) =>
          [2, 6.5, 11].map((x) => <rect key={`${x}:${y}`} x={x} y={y} width="3" height="3" rx=".8" />),
        )
      )}
    </svg>
  )
}
function readPreference(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function savePreference(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* Memory state remains available. */
  }
}
function useMeasure(ref: RefObject<HTMLDivElement | null>, initial: { width: number; height: number }) {
  const [size, setSize] = useState(initial)
  useEffect(() => {
    if (!ref.current) return
    let frame = 0
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (!rect?.width || !rect.height) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() =>
        setSize((previous) =>
          previous.width === rect.width && previous.height === rect.height
            ? previous
            : { width: rect.width, height: rect.height },
        ),
      )
    })
    observer.observe(ref.current)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [ref])
  return size
}
function Count({ value, quiet, format = fmtK }: { value: number; quiet: boolean; format?: (value: number) => string }) {
  const node = useRef<HTMLSpanElement>(null)
  const previous = useRef(value)
  useEffect(() => {
    const element = node.current
    if (!element) return
    let frame = 0
    const from = previous.current
    previous.current = value
    if (quiet || from === value) {
      element.textContent = format(value)
      return
    }
    const start = performance.now()
    const step = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - start) / 620))
      const number = from + (value - from) * (1 - (1 - k) ** 4)
      element.textContent = format(number)
      if (k < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [value, quiet, format])
  return <span ref={node}>{format(value)}</span>
}
function Label({ item, kind }: { item: ContextPromptItem; kind: ContextPartKind }) {
  const name = itemName(item)
  const at = kind === 'files' || kind === 'memory' ? name.lastIndexOf('/') : -1
  return (
    <span className="ctx-name">
      <b>{at >= 0 ? name.slice(at + 1) : name}</b>
      {at >= 0 ? <small>{name.slice(0, at + 1)}</small> : null}
    </span>
  )
}
function tileLabels(tile: ContextTile, windowSize: number, counted: boolean) {
  const kind = tile.kind || 'free'
  if (kind === 'free' && !windowSize) {
    return { shortTitle: '窗口大小未知', sub: '', reading: '模型的窗口大小未知' }
  }
  const title =
    kind === 'free'
      ? counted
        ? '剩余空间'
        : '预计剩余空间'
      : tile.it
        ? itemName(tile.it) +
          ((tile.it.n ?? 0) > 1 && !['turns', 'more'].includes(tile.it.tag ?? '') ? ` ×${tile.it.n}` : '')
        : tile.key === kind
          ? partNames[kind]
          : `另外 ${tile.its.length} 项`
  const dirs = new Set(tile.its.map((item) => item.name.slice(0, item.name.lastIndexOf('/') + 1)))
  const dir = [...dirs][0]
  const groupedDirectory = !tile.it && kind === 'files' && tile.key !== kind && dirs.size === 1 && !!dir
  const shortTitle = groupedDirectory
    ? dir.slice(dir.lastIndexOf('/', dir.length - 2) + 1)
    : tile.it && ['files', 'memory'].includes(kind)
      ? title.slice(title.lastIndexOf('/') + 1) || title
      : title
  const breakdown = groupedDirectory
    ? `${tile.its.length} 个文件`
    : kind === 'free'
      ? formatPercent(tile.tokens / windowSize)
      : tile.it
        ? partNames[kind]
        : ''
  const suffix = breakdown ? ` · ${breakdown}` : ''
  return {
    shortTitle,
    sub: `${fmtK(tile.tokens)}${suffix}`,
    reading: `${groupedDirectory ? dir : title} · ${kind === 'free' ? '' : '估算 '}${formatTokenCount(tile.tokens)} Token${suffix}`,
  }
}

function Spark({
  series,
  at,
  window,
  onPoint,
}: {
  series: Point[]
  at: string
  window: number
  onPoint: (id: string) => void
}) {
  const W = 240
  const H = 34
  const pad = 3
  const peak = Math.max(...series.map((p) => p.tokens), 1)
  const top = window && peak > window * 0.6 ? Math.max(window, peak) : peak * 1.2
  const x = (i: number) => (series.length < 2 ? W / 2 : pad + (i / (series.length - 1)) * (W - pad * 2))
  const y = (n: number) => H - pad - (n / top) * (H - pad * 2)
  const pts = series.map((p, i) => `${x(i).toFixed(1)},${y(p.tokens).toFixed(1)}`)
  const selected = series.findIndex((p) => p.id === at)
  return (
    <span className="ctx-spark">
      <svg viewBox="0 0 240 34" preserveAspectRatio="none" aria-label="本会话的请求上下文变化">
        {window > 0 && window <= top ? <line x1="0" x2={W} y1={y(window)} y2={y(window)} className="win" /> : null}
        {series.length > 1 ? (
          <>
            <path
              d={`M${pts[0]} L${pts.slice(1).join(' L')} L${x(series.length - 1)},${H} L${x(0)},${H} Z`}
              className="area"
            />
            <polyline points={pts.join(' ')} className="line" />
          </>
        ) : null}
        {series.map((point, i) => {
          const left = i === 0 ? 0 : (x(i - 1) + x(i)) / 2
          const right = i === series.length - 1 ? W : (x(i) + x(i + 1)) / 2
          return (
            <rect
              key={point.id}
              x={left}
              y={0}
              width={right - left}
              height={H}
              className={`hit${point.id === at ? ' on' : ''}`}
              tabIndex={0}
              role="button"
              aria-label={`请求 ${point.sequence}，${point.counted ? '' : '估算 '}${formatTokenCount(point.tokens)} Token`}
              aria-pressed={point.id === at}
              onClick={() => onPoint(point.id)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onPoint(point.id)
                }
              }}
            />
          )
        })}
      </svg>
      {selected >= 0 ? (
        <span
          className="at"
          style={{ left: `${(x(selected) / W) * 100}%`, top: `${(y(series[selected].tokens) / H) * 100}%` }}
        />
      ) : null}
    </span>
  )
}
const Card = memo(
  ({
    request,
    series,
    sessionName,
    quiet,
    onOpen,
    onPoint,
    pinned,
    onLive,
  }: {
    request: ContextRequest
    series: Point[]
    sessionName?: string
    quiet: boolean
    onOpen: (pick: TextPick) => void
    onPoint: (id: string) => void
    pinned: boolean
    onLive: () => void
  }) => {
    const p = request.prompt!
    const { capacity, fill, estimateAtLimit, label: usageLabel } = describeCapacityUsage(p.tokens, p.window, !p.counted)
    const windowSize = capacity ?? 0
    const [tone, healthName] = health(fill ?? 0)
    const [fold, setFold] = useState(() => readPreference('pi-meme:context:fold') === '1')
    const [look, setLook] = useState(() => (readPreference('pi-meme:context:look') === 'grid' ? 'grid' : 'map'))
    const [tab, setTab] = useState<ContextPartKind | 'all'>('all')
    const [more, setMore] = useState(false)
    const [focus, setFocus] = useState<Focus>()
    const [gridAt, setGridAt] = useState(0)
    const card = useRef<HTMLDivElement>(null)
    const map = useRef<HTMLDivElement>(null)
    const grid = useRef<HTMLDivElement>(null)
    const cardSize = useMeasure(card, { width: 480, height: 500 })
    const mapSize = useMeasure(map, { width: 440, height: 220 })
    const cells = useMemo(() => cellsOf(p, windowSize), [p, windowSize])
    const tiles = useMemo(
      () =>
        tilesOf(p, windowSize, mapSize.width, mapSize.height).map((tile) => ({
          ...tile,
          ...tileLabels(tile, windowSize, p.counted),
        })),
      [p, windowSize, mapSize.width, mapSize.height],
    )
    const cellReadings = useMemo(() => {
      const partTokens = new Map(p.parts.map((part) => [part.kind, part.tokens]))
      const free = !windowSize
        ? '模型的窗口大小未知'
        : estimateAtLimit
          ? '剩余空间待计量'
          : `${p.counted ? '剩余空间' : '预计剩余空间'} · ${formatTokenCount(Math.max(0, windowSize - p.tokens))} Token`
      return cells.map((cell) => {
        if (!cell) return free
        const name = cell.item ? `${partNames[cell.kind]} · ${itemName(cell.item)}` : partNames[cell.kind]
        const tokens = cell.item?.tokens ?? partTokens.get(cell.kind) ?? 0
        return `${name} · 估算 ${formatTokenCount(tokens)} Token`
      })
    }, [cells, p.parts, p.tokens, p.counted, windowSize, estimateAtLimit])
    const chartFocus = focus?.chart
    const chartReading =
      chartFocus?.mode === 'map'
        ? tiles.find((tile) => tile.key === chartFocus.key)?.reading
        : chartFocus?.mode === 'grid'
          ? cellReadings[chartFocus.index]
          : undefined
    const rows = useMemo(
      () =>
        p.parts
          .flatMap((part) => part.items.map((item) => ({ kind: part.kind, item })))
          .filter(
            (row) => tab === 'all' || !p.parts.some((part) => part.kind === tab && part.tokens > 0) || row.kind === tab,
          )
          .sort((a, b) => b.item.tokens - a.item.tokens),
      [p, tab],
    )
    const activeTab = tab !== 'all' && !p.parts.some((part) => part.kind === tab && part.tokens > 0) ? 'all' : tab
    const availableParts = contextPartKinds.filter((kind) =>
      p.parts.some((part) => part.kind === kind && part.tokens > 0),
    )
    const clear = () => setFocus(undefined)
    const open = (kind: ContextPartKind, item?: ContextPromptItem) => {
      clear()
      onOpen({ request, kind, item })
    }
    const isOn = (kind: ContextPartKind | '', items: ContextPromptItem[]) =>
      !!focus && focus.kind === kind && (!focus.itemId || items.some((item) => item.id === focus.itemId))
    const tagName = (tag?: string) => (tag && !['turn', 'turns', 'more', 'compacted'].includes(tag) ? tag : '')
    const cacheRef = useRef<{ session: string; read: number; total: number } | undefined>(undefined)
    const cacheSession = request.nativeSessionId
    const cache =
      request.cacheKnowledge === 'known' && request.prompt?.counted && request.usage
        ? {
            read: request.usage.cacheRead,
            total: request.usage.input + request.usage.cacheRead + request.usage.cacheWrite,
          }
        : undefined
    useEffect(() => {
      if (cache && cache.total > 0) cacheRef.current = { session: cacheSession, ...cache }
    }, [cache?.read, cache?.total, cacheSession])
    const shownCache =
      cache && cache.total > 0
        ? cache
        : !request.done && cacheRef.current?.session === cacheSession
          ? cacheRef.current
          : undefined
    const cacheSeen = !!shownCache || cacheRef.current?.session === cacheSession
    const remaining = Math.max(0, windowSize - p.tokens)
    const turns = windowSize && !estimateAtLimit ? headroom(series, remaining) : null
    const roomLabel =
      turns !== null && turns > 0
        ? turns >= 999
          ? '余量充足'
          : `约还能容纳 ${turns} 个请求`
        : `${p.counted ? '剩余' : '预计剩余'} ${fmtK(remaining)}`
    const state = p.counted ? 'counted' : request.done ? 'est' : 'live'
    const requestTime = new Date(request.time)
    const serviceTier = request.serviceTier
    return (
      <div
        ref={card}
        className={`ctx-card${fold ? ' shut' : ''}${cardSize.width <= 520 ? ' max520' : ''}${cardSize.width <= 420 ? ' max420' : ''}`}
      >
        <div className="ctx-head">
          <button
            className="ctx-fold"
            aria-expanded={!fold}
            onClick={() => {
              setFold(!fold)
              savePreference('pi-meme:context:fold', !fold ? '1' : '0')
              clear()
            }}
          >
            <span className="tw">
              <ChevronDown size={10} />
            </span>
            <span className="ctx-title">上下文窗口</span>
          </button>
          <span className="ctx-short">
            {windowSize ? `${usageLabel} · ` : p.counted ? '' : '估算 '}
            {formatTokenCount(p.tokens)}
            {windowSize ? ` / ${formatTokenCount(windowSize)}` : ''}
          </span>
          <span className="ctx-stack">
            {contextPartKinds.map((kind) => (
              <i
                key={kind}
                className={`k-${kind}`}
                style={{
                  width: `${((p.parts.find((part) => part.kind === kind)?.tokens ?? 0) / Math.max(windowSize, p.tokens, 1)) * 100}%`,
                }}
              />
            ))}
          </span>
          <span className="grow" />
          <span className="ctx-end">
            <span className="ctx-route">
              <span className="ctx-who">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path
                    fillRule="evenodd"
                    clipRule="evenodd"
                    d="M1 1h16.5v11H12v5.5H6.5V23H1V1zm5.5 5.5V12H12V6.5H6.5z"
                  />
                  <path d="M17.5 12H23v11h-5.5V12z" />
                </svg>
                <span className="ctx-who-n">Pi meme</span>
              </span>
              <span className="ctx-sep">›</span>
              <span className="ctx-what">
                <ModelIcon model={request.servedModel ?? request.model} />
                <code className="ctx-model">{request.servedModel ?? request.model}</code>
              </span>
            </span>
            <span className={`ctx-state ${state}`}>
              <i />
              <span className="ctx-state-w">
                {[
                  ['live', '实时估算'],
                  ['counted', '已计数'],
                  ['est', '估算'],
                ].map(([key, text]) => (
                  <span key={key} className={state === key ? 'on' : ''} aria-hidden={state !== key}>
                    {text}
                  </span>
                ))}
              </span>
            </span>
          </span>
        </div>
        <RevealContent ready={!fold} className="ctx-body">
          <div className="ctx-top">
            <div className="ctx-stat">
              <div className="ctx-k">
                {p.counted ? '已用上下文' : '上下文用量估算'}
                {windowSize && !estimateAtLimit ? <span className={`ctx-health ${tone}`}>{healthName}</span> : null}
              </div>
              <div className="ctx-big">
                <b>
                  <Count key={`${request.id}:${p.counted}`} value={p.tokens} quiet={quiet} format={formatTokenCount} />
                </b>
                <span>{windowSize ? `/ ${formatTokenCount(windowSize)} Token` : 'Token'}</span>
              </div>
              <div className="ctx-sub">
                {!windowSize
                  ? '模型的窗口大小未知'
                  : estimateAtLimit
                    ? usageLabel
                    : `${p.counted ? '已用 ' : ''}${usageLabel} · ${roomLabel}`}
              </div>
            </div>
            {cacheSeen || request.done ? (
              <div className={`ctx-stat ctx-cache${shownCache && !cache ? ' was' : !shownCache ? ' none' : ''}`}>
                <div className="ctx-k">提示词缓存</div>
                <div className="ctx-big">
                  <b>{shownCache ? formatPercent(shownCache.read / shownCache.total) : '—'}</b>
                  <span>命中</span>
                </div>
                <div className="ctx-bar">
                  <i style={{ width: `${shownCache ? (shownCache.read / shownCache.total) * 100 : 0}%` }} />
                </div>
                <div className="ctx-sub">
                  {cache
                    ? `${fmtK(cache.read)} 来自缓存 · ${fmtK(cache.total - cache.read)} 未从缓存读取`
                    : shownCache
                      ? '上一个请求的 · 本次请求进行中'
                      : request.done
                        ? '供应商未报告'
                        : '供应商回答后可见'}
                </div>
              </div>
            ) : null}
          </div>
          <div className="ctx-viz" data-look={look}>
            <div
              ref={map}
              className="ctx-map"
              data-f={focus ? (focus.itemId ? 'tile' : focus.kind) : undefined}
              role="group"
              aria-label="上下文地图"
            >
              {tiles.map((tile, tileIndex) => {
                const readTile = () =>
                  setFocus({ kind: tile.kind || 'free', itemId: tile.it?.id, chart: { mode: 'map', key: tile.key } })
                const style: CSSProperties = {
                  animationDelay: quiet ? '0ms' : `${40 + Math.min(tileIndex, 16) * 32}ms`,
                  left: `calc(${(tile.x / mapSize.width) * 100}% + 1.5px)`,
                  top: `calc(${(tile.y / mapSize.height) * 100}% + 1.5px)`,
                  width: `max(0px, calc(${(tile.w / mapSize.width) * 100}% - 3px))`,
                  height: `max(0px, calc(${(tile.h / mapSize.height) * 100}% - 3px))`,
                }
                return (
                  <button
                    key={tile.key}
                    className={`ctx-tile ${tile.free ? 'free' : `k-${tile.kind}`}${tile.w < 54 || tile.h < 30 ? ' bare' : tile.h < 46 ? ' low' : ''}${isOn(tile.kind, tile.its) ? ' on' : ''}`}
                    style={style}
                    aria-label={tile.reading}
                    onFocus={readTile}
                    onBlur={clear}
                    onClick={() => {
                      if (tile.kind) open(tile.kind, tile.it)
                      else readTile()
                    }}
                  >
                    <b className="n">{tile.shortTitle}</b>
                    <span className="v">{tile.sub}</span>
                  </button>
                )
              })}
            </div>
            <div
              ref={grid}
              className="ctx-waffle"
              data-f={focus ? (focus.itemId ? 'item' : focus.kind) : undefined}
              role="group"
              aria-label="上下文窗口，400 个方格"
            >
              {cells.map((cell, index) => (
                <button
                  key={index}
                  className={`${cell ? `k-${cell.kind}` : 'free'}${cell && isOn(cell.kind, cell.item ? [cell.item] : []) ? ' on' : ''}`}
                  tabIndex={index === gridAt ? 0 : -1}
                  style={{ '--d': `${Math.round(index * 1.4)}ms` } as CSSProperties}
                  aria-label={cellReadings[index]}
                  onKeyDown={(event) => {
                    const columns = cardSize.width <= 520 ? 25 : 50
                    const change: Record<string, number> = {
                      ArrowRight: 1,
                      ArrowLeft: -1,
                      ArrowUp: -columns,
                      ArrowDown: columns,
                    }
                    if (change[event.key] !== undefined) {
                      event.preventDefault()
                      const next = Math.max(0, Math.min(399, index + change[event.key]))
                      setGridAt(next)
                      ;(grid.current?.children[next] as HTMLElement | undefined)?.focus()
                    }
                  }}
                  onFocus={() => {
                    setGridAt(index)
                    setFocus({ kind: cell?.kind ?? 'free', itemId: cell?.item?.id, chart: { mode: 'grid', index } })
                  }}
                  onBlur={clear}
                  onClick={() => {
                    if (cell) open(cell.kind, cell.item)
                    else setFocus({ kind: 'free', chart: { mode: 'grid', index } })
                  }}
                />
              ))}
            </div>
            {chartReading ? <p className="ctx-reading">{chartReading}</p> : null}
          </div>
          <div className="ctx-legend">
            {availableParts.map((kind) => (
              <button
                key={kind}
                className="ctx-leg ctx-click"
                onClick={() => open(kind)}
                onPointerEnter={() => setFocus({ kind })}
                onPointerLeave={clear}
                onFocus={() => setFocus({ kind })}
                onBlur={clear}
              >
                <i className={`dot k-${kind}`} />
                <span className="n">{partNames[kind]}</span>
                <span className="v">
                  <Count value={p.parts.find((part) => part.kind === kind)?.tokens ?? 0} quiet={quiet} />
                </span>
              </button>
            ))}
            {windowSize > p.tokens ? (
              <span className="ctx-leg" onPointerEnter={() => setFocus({ kind: 'free' })} onPointerLeave={clear}>
                <i className="dot free" />
                <span className="n">{p.counted ? '剩余空间' : '预计剩余空间'}</span>
                <span className="v">{formatTokenCount(windowSize - p.tokens)}</span>
              </span>
            ) : null}
            <span className="ctx-look" role="group" aria-label="上下文显示方式">
              {(['map', 'grid'] as const).map((mode) => (
                <button
                  key={mode}
                  className={`ctx-look-b${look === mode ? ' on' : ''}`}
                  aria-label={mode === 'map' ? '上下文地图' : '方格'}
                  aria-pressed={look === mode}
                  onClick={() => {
                    setLook(mode)
                    savePreference('pi-meme:context:look', mode)
                    clear()
                  }}
                >
                  <LookIcon mode={mode} />
                </button>
              ))}
            </span>
          </div>
          <div className="ctx-contents">
            <div className="ctx-contents-head">
              <span className="ctx-k">分项估算</span>
              <span className="grow" />
              <div className="segs" role="group" aria-label="内容分类">
                {(['all', ...availableParts] as const).map((kind) => (
                  <button
                    key={kind}
                    className={`opt${activeTab === kind ? ' on' : ''}`}
                    aria-pressed={activeTab === kind}
                    onClick={() => {
                      setTab(kind)
                      setMore(false)
                      clear()
                    }}
                  >
                    {kind === 'all' ? '全部' : partNames[kind]}
                  </button>
                ))}
              </div>
            </div>
            <div className="ctx-rows">
              {rows.slice(0, more ? rows.length : 8).map(({ item, kind }) => (
                <button
                  key={`${kind}:${item.id}`}
                  className="ctx-row"
                  onClick={() => open(kind, item)}
                  onPointerEnter={() => setFocus({ kind, itemId: item.id })}
                  onPointerLeave={clear}
                  onFocus={() => setFocus({ kind, itemId: item.id })}
                  onBlur={clear}
                >
                  <i className={`dot k-${kind}`} />
                  <Label {...{ item, kind }} />
                  {(item.n ?? 0) > 1 && !['turns', 'more'].includes(item.tag ?? '') ? (
                    <span className="ctx-x">×{item.n}</span>
                  ) : null}
                  {tagName(item.tag) ? <code className="ctx-tag">{tagName(item.tag)}</code> : null}
                  <span className="ctx-mini">
                    <i
                      className={`k-${kind}`}
                      style={{
                        width: `${Math.max(2, (item.tokens / Math.max(1, ...rows.map((row) => row.item.tokens))) * 100)}%`,
                      }}
                    />
                  </span>
                  <span className="ctx-v">{fmtK(item.tokens)}</span>
                </button>
              ))}
              {!rows.length ? <div className="ctx-empty">没有内容</div> : null}
              {rows.length > 8 ? (
                <button className="text ctx-more" onClick={() => setMore(!more)}>
                  {more ? '收起' : `显示全部 ${rows.length} 项`}
                </button>
              ) : null}
            </div>
          </div>
          <div className="ctx-foot">
            <details className="ctx-request-details">
              <summary>
                请求 #{request.sequence}
                {!Number.isNaN(requestTime.getTime()) ? (
                  <>
                    {' '}
                    · <time dateTime={request.time}>{requestTimeFormat.format(requestTime)}</time>
                  </>
                ) : null}
              </summary>
              <dl>
                <dt>会话</dt>
                <dd>{sessionName ?? request.nativeSessionId}</dd>
                <dt>请求 ID</dt>
                <dd>
                  <code>{request.id}</code>
                </dd>
                <dt>模型</dt>
                <dd>
                  <code>{request.servedModel ?? request.model}</code>
                </dd>
                <dt>计量方式</dt>
                <dd>
                  {p.counted
                    ? '总量以服务商计量为准，分项根据请求内容估算后按总量缩放。'
                    : p.payloadTokens !== undefined
                      ? '根据当前分支上次服务商计量和新增消息估算。'
                      : '根据本次发送的请求内容估算。'}
                  {!p.counted && request.done ? '服务商未报告本次输入用量。' : null}
                </dd>
                {serviceTier ? (
                  <>
                    <dt>请求速度</dt>
                    <dd>
                      选择 {({ inherit: '跟随默认', standard: '标准', fast: 'Fast' } as const)[serviceTier.selected]}
                      {' · 请求 '}
                      {serviceTier.sent === 'omitted' ? '省略 service_tier' : serviceTier.sent}
                      {' · 服务端返回 '}
                      {serviceTier.reported ?? '未报告'}
                      {request.api === 'openai-codex-responses' &&
                      ['auto', 'default'].includes(serviceTier.reported ?? '')
                        ? '（订阅端未确认实际档位）'
                        : ''}
                    </dd>
                  </>
                ) : null}
              </dl>
            </details>
            {p.held ? <span className="ctx-note">更早的轮次保存在服务商那里</span> : null}
            {p.turns ? <span className="ctx-note">{p.turns} 轮</span> : null}
          </div>
          {series.length > 1 ? (
            <div className="ctx-session">
              <span className="ctx-k">本会话</span>
              <Spark {...{ series, at: request.id, window: windowSize, onPoint }} />
              <span className="ctx-sub">{series.length} 个请求</span>
            </div>
          ) : null}
          {pinned ? (
            <button className="text ctx-follow" onClick={onLive}>
              返回实时
            </button>
          ) : null}
          {request.error ? (
            <p className="ctx-request-error" role="status">
              {request.error}
            </p>
          ) : null}
        </RevealContent>
      </div>
    )
  },
)
function SessionPanel({
  api,
  session,
  visible,
  reducedMotion = false,
  sessionName,
  onChange,
}: ContextWindowPanelProps) {
  const [requests, setRequests] = useState<ContextRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [pinned, setPinned] = useState<string>()
  const [detail, setDetail] = useState<ContextRequest>()
  const [pick, setPick] = useState<TextPick>()
  const [refresh, setRefresh] = useState(0)
  const [systemReduce, setSystemReduce] = useState(
    () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setSystemReduce(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  useEffect(() => {
    if (!visible) setPick(undefined)
  }, [visible])
  useEffect(() => {
    if (!pick) return
    const latest = requests.find((request) => request.id === pick.request.id)
    if (
      latest &&
      (latest.payloadRevision ?? Math.floor(latest.revision / 1_000_000)) !==
        (pick.request.payloadRevision ?? Math.floor(pick.request.revision / 1_000_000))
    )
      setPick(undefined)
  }, [pick, requests])
  useEffect(() => {
    if (!visible) return
    let current = true
    let busy = false
    let again = false
    const load = async () => {
      if (!current || document.hidden) return
      if (busy) {
        again = true
        return
      }
      busy = true
      try {
        const first = await api.list(session, { limit: 100 })
        if (!current) return
        const second = first.nextCursor ? await api.list(session, { cursor: first.nextCursor, limit: 60 }) : undefined
        if (!current) return
        const next = [
          ...new Map([...first.requests, ...(second?.requests ?? [])].map((request) => [request.id, request])).values(),
        ]
          .sort((a, b) => b.sequence - a.sequence)
          .slice(0, 160)
        setRequests((previous) =>
          previous.length === next.length &&
          previous.every((item, index) => item.id === next[index].id && item.revision === next[index].revision)
            ? previous
            : next,
        )
        setError('')
      } catch (cause) {
        if (current) setError(String(cause))
      } finally {
        busy = false
        if (current) {
          setLoading(false)
          if (again) {
            again = false
            void load()
          }
        }
      }
    }
    void load()
    const timer = setInterval(() => void load(), 1500)
    const off = onChange?.(() => void load())
    const resume = () => {
      if (!document.hidden) void load()
    }
    document.addEventListener('visibilitychange', resume)
    return () => {
      current = false
      clearInterval(timer)
      off?.()
      document.removeEventListener('visibilitychange', resume)
    }
  }, [api, session, visible, onChange, refresh])
  useEffect(() => {
    if (!pinned || !visible) return
    let current = true
    void api
      .get(session, pinned)
      .then((value) => {
        if (current) {
          setDetail(value)
          setError('')
        }
      })
      .catch((cause) => {
        if (current) setError(String(cause))
      })
    return () => {
      current = false
    }
  }, [api, session, pinned, visible, refresh])
  const selected = pinned
    ? (requests.find((request) => request.id === pinned) ?? (detail?.id === pinned ? detail : undefined))
    : (requests.find((request) => request.prompt) ?? requests[0])
  const unavailableLatest = !pinned && requests[0] && requests[0].id !== selected?.id ? requests[0] : undefined
  const series = useMemo(
    () =>
      [...requests]
        .reverse()
        .filter((request) => request.prompt)
        .slice(-160)
        .map((request) => ({
          id: request.id,
          tokens: request.prompt!.tokens,
          sequence: request.sequence,
          counted: request.prompt!.counted,
        })),
    [requests],
  )
  const open = useCallback((value: TextPick) => setPick(value), [])
  const point = useCallback((id: string) => {
    setPinned(id)
    setPick(undefined)
  }, [])
  const live = useCallback(() => {
    setPinned(undefined)
    setDetail(undefined)
  }, [])
  return (
    <div
      className="magpie-context context-window-panel"
      data-reduced-motion={reducedMotion || systemReduce || undefined}
      data-hidden={!visible || undefined}
    >
      {error ? (
        <div className="ctx-panel-error" role="alert">
          {error}
          <button className="text" onClick={() => setRefresh(refresh + 1)}>
            重试
          </button>
        </div>
      ) : null}
      {unavailableLatest ? (
        <p className="ctx-panel-error" role="status">
          {unavailableLatest.phase === 'aborted'
            ? '最近请求已中断'
            : (unavailableLatest.error ?? '最近请求无法解析上下文')}
          ；显示最近可用快照。
        </p>
      ) : null}
      {selected?.prompt ? (
        <Card
          request={selected}
          {...{
            series,
            sessionName,
            onOpen: open,
            onPoint: point,
            pinned: !!pinned,
            onLive: live,
            quiet: reducedMotion || systemReduce || !visible,
          }}
        />
      ) : (
        <div className="ctx-card ctx-panel-state" aria-busy={loading}>
          <div className="ctx-title">上下文窗口</div>
          <p role="status">
            {loading
              ? '正在读取…'
              : selected
                ? (selected.error ??
                  (selected.bodyState === 'too-large'
                    ? '此请求超出正文保留上限，无法解析上下文。'
                    : '此请求暂不支持解析上下文。'))
                : pinned
                  ? '此请求的上下文不可用。'
                  : session.agentId
                    ? '此 Swarm 成员尚无上下文快照。'
                    : '此会话尚无上下文快照。'}
          </p>
          {pinned ? (
            <button className="text" onClick={live}>
              返回实时
            </button>
          ) : null}
        </div>
      )}
      {visible && pick ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setPick(undefined)
          }}
        >
          <DialogContent
            aria-describedby={undefined}
            className="magpie-context ctx-dialog"
            data-reduced-motion={reducedMotion || systemReduce || undefined}
          >
            <Suspense
              fallback={
                <>
                  <div className="ehead">
                    <DialogTitle>{partNames[pick.kind]}</DialogTitle>
                  </div>
                  <div className="ctx-view-scroll">
                    <p role="status" className="ctx-view-wait">
                      正在读取…
                    </p>
                  </div>
                  <div className="bar">
                    <span className="grow" />
                    <button className="text primary" onClick={() => setPick(undefined)}>
                      关闭
                    </button>
                  </div>
                </>
              }
            >
              <ContextTextDialog
                key={`${pick.request.id}:${pick.kind}:${pick.item?.id ?? ''}`}
                api={api}
                session={session}
                request={pick.request}
                kind={pick.kind}
                pick={pick.item}
                reducedMotion={reducedMotion || systemReduce}
                onClose={() => setPick(undefined)}
              />
            </Suspense>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  )
}
export const ContextWindowPanel = memo(
  (props: ContextWindowPanelProps) => {
    const session = useMemo(
      () => ({ hostId: props.session.hostId, sessionId: props.session.sessionId, agentId: props.session.agentId }),
      [props.session.hostId, props.session.sessionId, props.session.agentId],
    )
    return (
      <SessionPanel
        key={JSON.stringify([session.hostId, session.sessionId, session.agentId])}
        {...props}
        session={session}
      />
    )
  },
  (previous, next) =>
    previous.api === next.api &&
    previous.session.hostId === next.session.hostId &&
    previous.session.sessionId === next.session.sessionId &&
    previous.session.agentId === next.session.agentId &&
    previous.visible === next.visible &&
    previous.reducedMotion === next.reducedMotion &&
    previous.sessionName === next.sessionName &&
    previous.onChange === next.onChange,
)
