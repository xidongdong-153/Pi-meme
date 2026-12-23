export type GraphColor = 'ink' | 'muted' | 'line' | 'paper' | 'panel' | 'warning' | 'accent' | 'success' | 'danger'

export type HiveActivity = 'working' | 'waiting' | 'idle' | 'ended'

export type GraphTarget =
  | { kind: 'member'; id: string }
  | { kind: 'task'; id: string }
  | { kind: 'group'; id: string | null }
  | { kind: 'activity'; id: HiveActivity }
  | { kind: 'edge'; id: string }
  | { kind: 'author'; id: 'user' | 'system' }
  | { kind: 'broadcast'; id: string }

type Point = { x: number; y: number }

type PathMark = {
  shape: 'path'
  d: string
  fill?: GraphColor
  stroke?: GraphColor
  width?: number
  dash?: number[]
  opacity?: number
}

type DotMark = {
  shape: 'dot'
  at: Point
  radius: number
  fill: GraphColor
  stroke?: GraphColor
}

type TextMark = {
  shape: 'text'
  at: Point
  text: string
  color: GraphColor
  size: number
  weight?: number
  align?: 'start' | 'middle' | 'end'
  maxWidth?: number
  halo?: GraphColor
}

type AvatarMark = { shape: 'avatar'; at: Point; src: string; size: number }

export type GraphMark = PathMark | DotMark | TextMark | AvatarMark

type GraphDetailTarget = { target: GraphTarget; label: string }

export type GraphItem = {
  key: string
  marks: GraphMark[]
  target?: GraphTarget
  label?: string
  hit?: { path: string; edge?: boolean }
  endpoints?: readonly [string, string]
  broadcast?: boolean
}

export type GraphScene = {
  width: number
  height: number
  items: GraphItem[]
  overflow?: GraphDetailTarget[]
  empty?: string
}

export type HiveCell = {
  target: Extract<GraphTarget, { kind: 'member' }>
  name: string
  duty?: string
  status: string
  tone: GraphColor
  avatar: string
  recent?: boolean
}

export type HiveGroup = {
  target: Extract<GraphTarget, { kind: 'group' | 'activity' }>
  name: string
  cells: HiveCell[]
  tasks: GraphDetailTarget[]
  done: number
  total: number
}

export type HiveLink = { from: string; to: string; kind: 'message' | 'waiting' }

export type MentionNode = {
  id: string
  target: Extract<GraphTarget, { kind: 'member' | 'author' }>
  name: string
  duty?: string
  status?: string
  tone: GraphColor
  avatar?: string
  coordinator?: boolean
  active?: boolean
  recent?: boolean
  unaddressed?: boolean
  broadcasts?: number
}

export type MentionLink = {
  id: string
  from: string
  to: string
  count: number
  broadcast: boolean
  recent?: boolean
}

const hexAngles = Array.from({ length: 6 }, (_, i) => (i * Math.PI) / 3)

function xy({ x, y }: Point) {
  return `${x.toFixed(1)} ${y.toFixed(1)}`
}

function hexagon(at: Point, radius: number) {
  return `M${hexAngles.map((angle) => xy({ x: at.x + Math.cos(angle) * radius, y: at.y + Math.sin(angle) * radius })).join('L')}Z`
}

function box(x: number, y: number, w: number, h: number, radius: number) {
  return `M${x + radius} ${y} H${x + w - radius} Q${x + w} ${y} ${x + w} ${y + radius} V${y + h - radius} Q${x + w} ${y + h} ${x + w - radius} ${y + h} H${x + radius} Q${x} ${y + h} ${x} ${y + h - radius} V${y + radius} Q${x} ${y} ${x + radius} ${y} Z`
}

function label(
  at: Point,
  text: string,
  size: number,
  color: GraphColor = 'ink',
  align: TextMark['align'] = 'middle',
  weight = 500,
): TextMark {
  return { shape: 'text', at, text, color, size, align, weight }
}

function hiveCellLabel(cell: HiveCell) {
  return [`@${cell.name}`, cell.duty, cell.status].filter(Boolean).join(' · ')
}

function hiveCell(cell: HiveCell, at: Point, width: number): GraphItem {
  const { x, y } = at
  const outline = box(x - width / 2, y - 23, width, 45, 9)
  const marks: GraphMark[] = []
  if (cell.recent) {
    marks.push({ shape: 'path', d: outline, fill: 'accent', opacity: 0.17 })
  }
  marks.push(
    { shape: 'avatar', at: { x, y: y - 6 }, src: cell.avatar, size: 30 },
    { shape: 'dot', at: { x: x + 14, y: y - 18 }, radius: 3.3, fill: cell.tone, stroke: 'panel' },
    { ...label({ x, y: y + 16 }, cell.name, 10, 'muted'), maxWidth: width - 2 },
  )
  return {
    key: `member:${cell.target.id}`,
    marks,
    hit: { path: outline },
    label: hiveCellLabel(cell),
    target: cell.target,
  }
}

const hiveRadius = 100
const cellsPerGroup = 6

function hiveTile(outline: string, complete: boolean, coordinator = false): GraphMark[] {
  const marks: GraphMark[] = [{ shape: 'path', d: outline, fill: 'panel' }]
  if (complete) marks.push({ shape: 'path', d: outline, fill: 'success', opacity: 0.1 })
  marks.push({
    shape: 'path',
    d: outline,
    stroke: complete ? 'success' : coordinator ? 'accent' : 'line',
    width: complete || coordinator ? 1.7 : 1.2,
  })
  return marks
}

function hiveCoordinator(cell: HiveCell, at: Point, done: number, total: number): GraphItem {
  const { x, y } = at
  const outline = hexagon(at, hiveRadius)
  const marks = hiveTile(outline, total > 0 && done === total, true)
  if (cell.recent) {
    marks.push({ shape: 'path', d: box(x - 33, y - 48, 66, 66, 16), fill: 'accent', opacity: 0.17 })
  }
  marks.push(
    { shape: 'avatar', at: { x, y: y - 15 }, src: cell.avatar, size: 56 },
    { shape: 'dot', at: { x: x + 26, y: y - 36 }, radius: 4, fill: cell.tone, stroke: 'panel' },
    label({ x, y: y + 36 }, '协调者', 14, 'ink', 'middle', 650),
    label({ x, y: y + 53 }, `${done}/${total} 项完成`, 11, 'muted'),
  )
  return {
    key: `member:${cell.target.id}`,
    marks,
    hit: { path: outline },
    label: `协调者 · ${hiveCellLabel(cell)} · 已完成 ${done}/${total} 项任务`,
    target: cell.target,
  }
}

type HivePort = { at: Point; inset: number }

function placeHiveGroup(
  group: HiveGroup,
  at: Point,
  tiles: GraphItem[],
  members: GraphItem[],
  ports: Map<string, HivePort>,
  overflow: GraphDetailTarget[],
) {
  const { x, y } = at
  const edge = hexagon(at, hiveRadius)
  const progress = `${group.done}/${group.total}`
  const cells = group.cells.slice(0, group.cells.length > cellsPerGroup ? cellsPerGroup - 1 : cellsPerGroup)
  const remaining = group.cells.slice(cells.length)
  const displayed = cells.length + Number(remaining.length > 0)
  const marks: GraphMark[] = [
    ...hiveTile(edge, group.total > 0 && group.done === group.total),
    { ...label({ x, y: y - 62 }, group.name, 13, 'ink', 'middle', 650), maxWidth: 124 },
    label({ x, y: y - 44 }, progress, 11, 'muted'),
  ]
  tiles.push({
    key: `${group.target.kind}:${JSON.stringify(group.target.id)}`,
    marks,
    target: group.target,
    hit: { path: edge },
    label: `${group.target.kind === 'activity' ? '成员状态' : '工作组'} ${group.name}，已完成 ${progress} 项任务${remaining.length ? `，另有 ${remaining.length} 位成员` : ''}`,
  })
  for (let index = 0; index < displayed; index++) {
    const row = Math.floor(index / 3)
    const columns = Math.min(3, displayed - row * 3)
    const center = { x: x + ((index % 3) - (columns - 1) / 2) * 48, y: y + (displayed > 3 ? -12 + row * 46 : 12) }
    const cell = cells[index]
    if (cell) {
      members.push(hiveCell(cell, center, columns === 1 ? 100 : 46))
      ports.set(cell.target.id, { at: { x: center.x, y: center.y - 6 }, inset: 18 })
    } else {
      marks.push(
        { shape: 'path', d: box(center.x - 19, center.y - 11, 38, 24, 9), stroke: 'line' },
        label({ x: center.x, y: center.y + 5 }, `+${remaining.length}`, 11, 'muted'),
      )
    }
  }
  for (const cell of remaining) {
    overflow.push({ target: cell.target, label: hiveCellLabel(cell) })
  }
  overflow.push(...group.tasks)
}

const hiveDirections = [
  { q: -1, r: 0 },
  { q: 0, r: -1 },
  { q: 1, r: -1 },
  { q: 1, r: 0 },
  { q: 0, r: 1 },
  { q: -1, r: 1 },
]

function hiveCenters(count: number) {
  const centers: Point[] = [{ x: 0, y: 0 }]
  const step = hiveRadius + 5
  for (let ring = 1; centers.length < count; ring++) {
    for (const side of [0, 2, 5, 3, 1, 4]) {
      const start = hiveDirections[side]
      const end = hiveDirections[(side + 1) % hiveDirections.length]
      for (let offset = 0; offset < ring && centers.length < count; offset++) {
        const q = start.q * (ring - offset) + end.q * offset
        const r = start.r * (ring - offset) + end.r * offset
        centers.push({ x: 1.5 * step * q, y: Math.sqrt(3) * step * (r + q / 2) })
      }
    }
  }
  return centers
}

export function layoutHive(coordinator: HiveCell | undefined, groups: HiveGroup[], links: HiveLink[]): GraphScene {
  const count = groups.length + Number(Boolean(coordinator))
  if (!count) return { width: 420, height: 170, items: [], empty: '此时还没有成员或任务' }

  const centers = hiveCenters(count)
  const paddingX = hiveRadius + 12
  const paddingY = (hiveRadius * Math.sqrt(3)) / 2 + 12
  const minX = Math.min(...centers.map(({ x }) => x)) - paddingX
  const minY = Math.min(...centers.map(({ y }) => y)) - paddingY
  const at = (index: number) => ({ x: centers[index].x - minX, y: centers[index].y - minY })
  const tiles: GraphItem[] = []
  const members: GraphItem[] = []
  const overflow: GraphDetailTarget[] = []
  const ports = new Map<string, HivePort>()
  if (coordinator) {
    const done = groups.reduce((sum, group) => sum + group.done, 0)
    const total = groups.reduce((sum, group) => sum + group.total, 0)
    const center = at(0)
    tiles.push(hiveCoordinator(coordinator, center, done, total))
    ports.set(coordinator.target.id, { at: { x: center.x, y: center.y - 15 }, inset: 31 })
  }
  groups.forEach((group, index) =>
    placeHiveGroup(group, at(index + Number(Boolean(coordinator))), tiles, members, ports, overflow),
  )
  const connections = links.flatMap((link) => {
    const from = ports.get(link.from)
    const to = ports.get(link.to)
    return from && to && from !== to ? [hiveConnection(link, from, to)] : []
  })
  return {
    width: Math.max(...centers.map(({ x }) => x)) + paddingX - minX,
    height: Math.max(...centers.map(({ y }) => y)) + paddingY - minY,
    items: [...tiles, ...connections, ...members],
    overflow,
  }
}

function toward(from: Point, to: Point, distance: number) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.hypot(dx, dy) || 1
  return { x: from.x + (dx * distance) / length, y: from.y + (dy * distance) / length }
}

function curveControl(from: Point, to: Point, bend: number) {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1
  return {
    x: (from.x + to.x) / 2 - ((to.y - from.y) * bend) / length,
    y: (from.y + to.y) / 2 + ((to.x - from.x) * bend) / length,
  }
}

function arrowhead(end: Point, incoming: Point, color: GraphColor, size: number, opacity = 1): PathMark {
  const base = toward(end, incoming, size)
  const spreadX = (end.y - base.y) * 0.47
  const spreadY = (base.x - end.x) * 0.47
  return {
    shape: 'path',
    d: `M${xy(end)} L${xy({ x: base.x + spreadX, y: base.y + spreadY })} L${xy({ x: base.x - spreadX, y: base.y - spreadY })} Z`,
    fill: color,
    opacity,
  }
}

function hiveConnection(link: HiveLink, from: HivePort, to: HivePort): GraphItem {
  const length = Math.hypot(to.at.x - from.at.x, to.at.y - from.at.y)
  const control = curveControl(from.at, to.at, Math.min(27, length * 0.16))
  const start = toward(from.at, control, from.inset)
  const end = toward(to.at, control, to.inset)
  const waiting = link.kind === 'waiting'
  const color = waiting ? 'warning' : 'accent'
  return {
    key: JSON.stringify([link.kind, link.from, link.to]),
    marks: [
      {
        shape: 'path',
        d: `M${xy(start)} Q${xy(control)} ${xy(end)}`,
        stroke: color,
        width: 1.35,
        dash: waiting ? [4, 3] : undefined,
        opacity: waiting ? 0.87 : 0.75,
      },
      waiting ? arrowhead(end, control, color, 6) : { shape: 'dot', at: end, radius: 2.4, fill: color },
    ],
  }
}

const nodeWidth = 112
const nodeHeight = 28

function mentionPort(from: Point, to: Point) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.hypot(dx, dy) || 1
  const x = Math.abs(dx) / length
  const y = Math.abs(dy) / length
  const radius = nodeHeight / 2 + 1.5
  const straight = (nodeWidth - nodeHeight) / 2
  const distance =
    x * radius <= y * straight ? radius / y : straight * x + Math.sqrt(Math.max(0, radius ** 2 - (straight * y) ** 2))
  return toward(from, to, distance)
}

function arrowLink(link: MentionLink, from: Point, to: Point, names: ReadonlyMap<string, string>): GraphItem {
  const thickness = Math.min(3.4, 0.95 + Math.log2(link.count) * 0.53)
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  const bend = link.broadcast ? Math.min(66, length * 0.28) : Math.min(42, length * 0.14)
  const control = length ? curveControl(from, to, bend) : { x: from.x, y: from.y + 54 }
  const start = length ? mentionPort(from, control) : { x: from.x + 24, y: from.y + nodeHeight / 2 }
  const end = length ? mentionPort(to, control) : { x: to.x - 24, y: to.y + nodeHeight / 2 + 1 }
  const incoming = length ? control : { x: to.x - 41, y: to.y + 56 }
  const d = length
    ? `M${xy(start)} Q${xy(control)} ${xy(end)}`
    : `M${xy(start)} C${from.x + 43} ${from.y + 55} ${xy(incoming)} ${xy(end)}`
  const color = link.recent ? 'accent' : 'muted'
  const opacity = link.recent ? 1 : link.broadcast ? 0.54 : 0.68
  const marks: GraphMark[] = [
    { shape: 'path', d, stroke: color, width: thickness, dash: link.broadcast ? [4, 3] : undefined, opacity },
    arrowhead(end, incoming, color, 5.5 + thickness, opacity),
  ]
  if (link.count > 1) {
    const at = length
      ? { x: (start.x + 2 * control.x + end.x) / 4, y: (start.y + 2 * control.y + end.y) / 4 + 3 }
      : { x: control.x, y: control.y - 6 }
    marks.push({ ...label(at, String(link.count), 10, link.recent ? 'accent' : 'muted'), halo: 'paper' })
  }
  return {
    key: `edge:${link.id}`,
    target: { kind: 'edge', id: link.id },
    label: `${names.get(link.from)} → ${names.get(link.to)}，${link.count} 条${link.broadcast ? ' @all 广播' : '提及'}`,
    hit: { path: d, edge: true },
    endpoints: [link.from, link.to],
    broadcast: link.broadcast,
    marks,
  }
}

function mentionNode(node: MentionNode, { x, y }: Point): GraphItem {
  const outline = box(x - nodeWidth / 2, y - nodeHeight / 2, nodeWidth, nodeHeight, nodeHeight / 2)
  const marks: GraphMark[] = []
  if (node.unaddressed) {
    marks.push({
      shape: 'path',
      d: box(x - nodeWidth / 2 - 3, y - nodeHeight / 2 - 3, nodeWidth + 6, nodeHeight + 6, nodeHeight / 2 + 3),
      stroke: 'line',
      dash: [2, 3],
      opacity: 0.85,
    })
  }
  marks.push(
    {
      shape: 'path',
      d: outline,
      fill: 'panel',
      stroke: node.recent || node.coordinator ? 'accent' : 'line',
      width: 1.2,
    },
    {
      ...label({ x: x + (node.avatar ? 11 : 0), y: y + 4 }, node.name, 11.5),
      maxWidth: node.avatar ? nodeWidth - 38 : nodeWidth - 15,
    },
  )
  if (node.avatar) {
    marks.push(
      { shape: 'avatar', at: { x: x - nodeWidth / 2 + 16, y }, src: node.avatar, size: 21 },
      {
        shape: 'dot',
        at: { x: x - nodeWidth / 2 + 25, y: y - 8 },
        radius: 2.7,
        fill: node.active ? node.tone : 'panel',
        stroke: node.active ? 'panel' : node.tone,
      },
    )
  }
  const name = node.target.kind === 'member' ? `@${node.name}` : node.name
  return {
    key: node.id,
    target: node.target,
    label: [name, node.coordinator && '协调者', node.duty, node.status, node.unaddressed && '有未提及他人的发帖']
      .filter(Boolean)
      .join(' · '),
    hit: { path: outline },
    marks,
  }
}

function broadcastBadge(node: MentionNode, { x, y }: Point, count: number): GraphItem {
  const text = `@all ${count}`
  const width = 17 + text.length * 4.5
  const left = x + nodeWidth / 2 - width + 4
  const top = y - nodeHeight / 2 - 9
  const outline = box(left, top, width, 15, 7.5)
  return {
    key: `broadcast:${node.id}`,
    target: { kind: 'broadcast', id: node.id },
    label: `${node.name} 的 @all 广播，${count} 条`,
    hit: { path: outline },
    marks: [
      { shape: 'path', d: outline, fill: 'panel', stroke: 'line' },
      label({ x: left + width / 2, y: top + 10.5 }, text, 9, 'muted'),
    ],
  }
}

export function layoutMentions(nodes: MentionNode[], links: MentionLink[]): GraphScene {
  if (!nodes.length) return { width: 420, height: 170, items: [], empty: '此时没有可显示的提及关系' }
  const rx = nodes.length < 3 ? 54 : Math.max(115, nodes.length * 18)
  const ry = nodes.length < 3 ? 49 : Math.max(76, nodes.length * 12)
  const width = rx * 2 + nodeWidth + 28
  const height = (nodes.length === 1 ? 52 : ry * 2) + 71
  const middle = { x: width / 2, y: height / 2 }
  const placed = nodes.map((node, i) => {
    const angle = (i * 2 * Math.PI) / nodes.length - Math.PI / 2
    const at = nodes.length === 1 ? middle : { x: middle.x + rx * Math.cos(angle), y: middle.y + ry * Math.sin(angle) }
    return { node, at }
  })
  const positions = new Map(placed.map(({ node, at }) => [node.id, at]))
  const names = new Map(nodes.map((node) => [node.id, node.name]))
  const arrows = links
    .toSorted((a, b) => Number(Boolean(a.recent)) - Number(Boolean(b.recent)))
    .flatMap((link) => {
      const from = positions.get(link.from)
      const to = positions.get(link.to)
      return from && to ? [arrowLink(link, from, to, names)] : []
    })
  const badges = placed.flatMap(({ node, at }) => (node.broadcasts ? [broadcastBadge(node, at, node.broadcasts)] : []))
  return { width, height, items: [...arrows, ...placed.map(({ node, at }) => mentionNode(node, at)), ...badges] }
}

export function graphTargetKey(target: GraphTarget | undefined) {
  return target && JSON.stringify(target)
}
