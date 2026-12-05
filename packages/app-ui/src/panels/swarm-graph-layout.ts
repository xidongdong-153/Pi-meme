export type GraphColor = 'ink' | 'muted' | 'line' | 'panel' | 'amber' | 'teal' | 'green' | 'red'

export type GraphTarget =
  | { kind: 'member'; id: string }
  | { kind: 'task'; id: string }
  | { kind: 'group'; id: string | null }
  | { kind: 'edge'; id: string }
  | { kind: 'author'; id: 'user' | 'system' }
  | { kind: 'broadcast' }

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
}

export type GraphMark = PathMark | DotMark | TextMark

export type GraphItem = {
  key: string
  marks: GraphMark[]
  target?: GraphTarget
  label?: string
  hit?: { path: string; edge?: boolean }
}

export type GraphScene = {
  width: number
  height: number
  items: GraphItem[]
  empty?: string
}

export type HiveCell = {
  target: Extract<GraphTarget, { kind: 'member' | 'task' }>
  name: string
  status: string
  tone: GraphColor
  recent?: boolean
  waiting?: boolean
  done?: boolean
}

export type HiveGroup = {
  id: string | null
  name: string
  cells: HiveCell[]
  done: number
  total: number
}

export type MentionNode = {
  id: string | null
  target: Extract<GraphTarget, { kind: 'member' | 'author' | 'broadcast' }>
  name: string
  status?: string
  tone: GraphColor
  recent?: boolean
}

export type MentionLink = {
  id: string
  from: string
  to: string | null
  count: number
  recent?: boolean
}

const hexAngles = Array.from({ length: 6 }, (_, i) => (Math.PI * (60 * i - 30)) / 180)

function xy({ x, y }: Point) {
  return `${x.toFixed(1)} ${y.toFixed(1)}`
}

function hexagon(at: Point, radius: number) {
  return `M${hexAngles.map((angle) => xy({ x: at.x + Math.cos(angle) * radius, y: at.y + Math.sin(angle) * radius })).join('L')}Z`
}

function box(x: number, y: number, w: number, h: number, radius: number) {
  return `M${x + radius} ${y} H${x + w - radius} Q${x + w} ${y} ${x + w} ${y + radius} V${y + h - radius} Q${x + w} ${y + h} ${x + w - radius} ${y + h} H${x + radius} Q${x} ${y + h} ${x} ${y + h - radius} V${y + radius} Q${x} ${y} ${x + radius} ${y} Z`
}

function shorten(text: string, max: number) {
  let width = 0
  let visible = ''
  for (const char of text) {
    width += (char.codePointAt(0) ?? 0) >= 0x2e80 ? 2 : 1
    if (width > max) return `${visible}…`
    visible += char
  }
  return visible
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

function hiveCell(cell: HiveCell, at: Point, coordinator = false): GraphItem {
  const outline = hexagon(at, coordinator ? 31 : 25)
  const color = cell.recent ? 'teal' : coordinator ? 'amber' : cell.tone
  const iconY = at.y - 8
  const marks: GraphMark[] = [
    { shape: 'path', d: outline, fill: 'panel' },
    { shape: 'path', d: outline, fill: color, opacity: coordinator ? 0.17 : 0.1 },
    {
      shape: 'path',
      d: outline,
      stroke: color,
      width: cell.recent ? 2.5 : 1.3,
      dash: cell.waiting ? [3, 3] : undefined,
    },
  ]
  if (coordinator) {
    marks.push({
      shape: 'path',
      d: `M${at.x - 8} ${iconY - 4} l3 4 l5 -6 l5 6 l3 -4 l-2 10 h-12 z`,
      fill: color,
    })
  } else if (cell.done) {
    marks.push({
      shape: 'path',
      d: `M${at.x - 4} ${iconY} l3 3 l5 -6`,
      stroke: color,
      width: 1.7,
    })
  } else if (cell.recent) {
    marks.push({
      shape: 'path',
      d: `M${at.x - 5} ${iconY} l10 -4 l-4 10 l-2 -4 z`,
      stroke: color,
      width: 1.3,
    })
  } else if (cell.waiting) {
    marks.push(
      { shape: 'dot', at: { x: at.x, y: iconY }, radius: 4, fill: 'panel', stroke: color },
      { shape: 'path', d: `M${at.x} ${iconY - 2} v2 h2`, stroke: color, width: 1 },
    )
  } else {
    marks.push({ shape: 'dot', at: { x: at.x, y: iconY }, radius: 2.9, fill: color })
  }
  const name = coordinator && cell.name === 'coordinator' ? '协调者' : shorten(cell.name, coordinator ? 10 : 8)
  marks.push({
    ...label({ x: at.x, y: at.y + 10 }, name, coordinator ? 11 : 10),
    maxWidth: coordinator ? 46 : 36,
  })
  return {
    key: `${cell.target.kind}:${cell.target.id}`,
    marks,
    hit: { path: outline },
    label: `${coordinator ? '协调者' : cell.target.kind === 'member' ? '成员' : '任务'} ${cell.name}，${cell.status}`,
    target: cell.target,
  }
}

const groupWidth = 220
const hiveRowHeight = 48

function hiveGroupHeight(group: HiveGroup) {
  return group.cells.length ? 64 + Math.ceil(group.cells.length / 3) * hiveRowHeight : 54
}

function placeHiveGroup(group: HiveGroup, x: number, y: number): GraphItem[] {
  const height = hiveGroupHeight(group)
  const edge = box(x, y, groupWidth, height, 12)
  const progress = group.total ? `${group.done}/${group.total}` : ''
  const header = box(x, y, groupWidth, 38, 12)
  return [
    {
      key: `group:${JSON.stringify(group.id)}`,
      marks: [
        { shape: 'path', d: edge, fill: 'panel', opacity: 0.48 },
        { shape: 'path', d: edge, stroke: 'line', width: 1 },
        label({ x: x + 13, y: y + 24 }, shorten(group.name, progress ? 18 : 24), 13, 'ink', 'start', 650),
        label({ x: x + groupWidth - 13, y: y + 24 }, progress, 12, 'muted', 'end'),
      ],
      target: { kind: 'group', id: group.id },
      hit: { path: header },
      label: `工作组 ${group.name}${progress ? `，已完成 ${progress}` : ''}`,
    },
    ...group.cells.map((cell, i) => {
      const row = Math.floor(i / 3)
      return hiveCell(cell, { x: x + 36 + (i % 3) * 55 + (row % 2) * 23, y: y + 63 + row * hiveRowHeight })
    }),
  ]
}

export function layoutHive(coordinator: HiveCell | undefined, groups: HiveGroup[]): GraphScene {
  if (groups.length < 2) {
    const group = groups[0]
    const groupX = coordinator ? 100 : 16
    const width = group ? groupX + groupWidth + 16 : 160
    const height = group ? Math.max(96, hiveGroupHeight(group) + 32) : 100
    const at = { x: group ? 45 : width / 2, y: height / 2 }
    const items: GraphItem[] = []
    if (group) {
      if (coordinator) {
        items.push({
          key: 'stem',
          marks: [{ shape: 'path', d: `M${at.x} ${at.y}H${groupX}`, stroke: 'line', width: 2 }],
        })
      }
      items.push(...placeHiveGroup(group, groupX, (height - hiveGroupHeight(group)) / 2))
    }
    if (coordinator) items.push(hiveCell(coordinator, at, true))
    return {
      width,
      height,
      items,
      empty: items.length ? undefined : '此时还没有成员或任务',
    }
  }

  const width = 596
  const sideHeight = [0, 0]
  const slots = groups.map((group, i) => {
    const side = i % 2
    const h = hiveGroupHeight(group)
    const slot = { group, side, y: sideHeight[side], height: h }
    sideHeight[side] += h + 16
    return slot
  })
  const height = Math.max(...sideHeight) + 24
  const hub = { x: width / 2, y: height / 2 }
  const stems: GraphMark[] = []
  const boxes: GraphItem[] = []
  for (const slot of slots) {
    const x = slot.side === 0 ? 20 : width - groupWidth - 20
    const y = (height - sideHeight[slot.side] + 16) / 2 + slot.y
    if (coordinator) {
      const portX = slot.side === 0 ? x + groupWidth : x
      const portY = y + Math.min(slot.height / 2, 72)
      const bendX = (hub.x + portX) / 2
      stems.push({
        shape: 'path',
        d: `M${hub.x} ${hub.y} C${bendX} ${hub.y} ${bendX} ${portY} ${portX} ${portY}`,
        stroke: 'line',
        width: 1.5,
      })
    }
    boxes.push(...placeHiveGroup(slot.group, x, y))
  }
  return {
    width,
    height,
    items: [{ key: 'stems', marks: stems }, ...boxes, ...(coordinator ? [hiveCell(coordinator, hub, true)] : [])],
  }
}

const nodeRadius = 15

function toward(from: Point, to: Point, distance: number) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.hypot(dx, dy) || 1
  return { x: from.x + (dx * distance) / length, y: from.y + (dy * distance) / length }
}

function arrowLink(link: MentionLink, from: Point, to: Point, names: Map<string | null, string>): GraphItem {
  const thickness = Math.min(6, 1.25 + Math.log2(link.count) * 0.9)
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  const bend = Math.min(48, length * 0.18)
  const control = length
    ? {
        x: (from.x + to.x) / 2 - ((to.y - from.y) * bend) / length,
        y: (from.y + to.y) / 2 + ((to.x - from.x) * bend) / length,
      }
    : { x: from.x, y: from.y + 54 }
  const start = length ? toward(from, control, nodeRadius + 2) : { x: from.x + 10, y: from.y + 13 }
  const end = length ? toward(to, control, nodeRadius + 4) : { x: to.x - 12, y: to.y + 13 }
  const incoming = length ? control : { x: to.x - 41, y: to.y + 56 }
  const base = toward(end, incoming, 7 + thickness)
  const tangentLength = Math.hypot(end.x - base.x, end.y - base.y) || 1
  const spreadX = ((end.y - base.y) * (4 + thickness / 2)) / tangentLength
  const spreadY = ((base.x - end.x) * (4 + thickness / 2)) / tangentLength
  const d = length
    ? `M${xy(start)} Q${xy(control)} ${xy(end)}`
    : `M${xy(start)} C${from.x + 43} ${from.y + 55} ${xy(incoming)} ${xy(end)}`
  const color = link.to === null ? 'amber' : 'teal'
  return {
    key: `edge:${link.id}`,
    target: { kind: 'edge', id: link.id },
    label: `${names.get(link.from)} → ${names.get(link.to)}，${link.count} 条原帖`,
    hit: { path: d, edge: true },
    marks: [
      { shape: 'path', d, stroke: color, width: thickness, opacity: link.recent ? 1 : 0.63 },
      {
        shape: 'path',
        d: `M${xy(end)} L${xy({ x: base.x + spreadX, y: base.y + spreadY })} L${xy({ x: base.x - spreadX, y: base.y - spreadY })} Z`,
        fill: color,
        opacity: link.recent ? 1 : 0.8,
      },
    ],
  }
}

function mentionNode(node: MentionNode, at: Point, angle: number | undefined): GraphItem {
  const horizontal = angle === undefined ? 0 : Math.cos(angle)
  const vertical = angle === undefined ? 1 : Math.sin(angle)
  const nameAt = {
    x: at.x + (Math.abs(horizontal) < 0.18 ? 0 : Math.sign(horizontal) * 22),
    y: at.y + (Math.abs(horizontal) < 0.18 ? vertical * 27 : 0) + 4,
  }
  const hit = `M${at.x - nodeRadius} ${at.y} a${nodeRadius} ${nodeRadius} 0 1 1 ${nodeRadius * 2} 0 a${nodeRadius} ${nodeRadius} 0 1 1 ${-nodeRadius * 2} 0`
  const align = Math.abs(horizontal) < 0.18 ? 'middle' : horizontal > 0 ? 'start' : 'end'
  return {
    key: node.id ?? 'broadcast',
    target: node.target,
    label: node.status ? `${node.name}，${node.status}` : node.name,
    hit: { path: hit },
    marks: [
      { shape: 'dot', at, radius: nodeRadius, fill: 'panel', stroke: node.recent ? 'teal' : node.tone },
      label(
        { x: at.x, y: at.y + 4 },
        node.id === null ? '@' : shorten(node.name, 2).replace(/…$/, ''),
        11,
        'ink',
        'middle',
        650,
      ),
      label(nameAt, shorten(node.name, 16), 12, 'ink', align),
    ],
  }
}

export function layoutMentions(nodes: MentionNode[], links: MentionLink[]): GraphScene {
  if (!nodes.length) return { width: 460, height: 160, items: [], empty: '此时没有可显示的提及关系' }
  const rx = Math.max(119, nodes.length * 9)
  const ry = Math.max(81, nodes.length * 7)
  const width = rx * 2 + 256
  const height = ry * 2 + 102
  const middle = { x: width / 2, y: height / 2 }
  const placed = nodes.map((node, i) => {
    const angle = (i * 2 * Math.PI) / nodes.length - (nodes.length === 2 ? 0 : Math.PI / 2)
    const at = nodes.length === 1 ? middle : { x: middle.x + rx * Math.cos(angle), y: middle.y + ry * Math.sin(angle) }
    return { node, angle: nodes.length === 1 ? undefined : angle, at }
  })
  const positions = new Map(placed.map(({ node, at }) => [node.id, at]))
  const names = new Map(nodes.map((node) => [node.id, node.name]))
  const arrows = links.flatMap((link) => {
    const from = positions.get(link.from)
    const to = positions.get(link.to)
    return from && to ? [arrowLink(link, from, to, names)] : []
  })
  return { width, height, items: [...arrows, ...placed.map(({ node, at, angle }) => mentionNode(node, at, angle))] }
}

export function graphTargetKey(target: GraphTarget | undefined) {
  return target && JSON.stringify(target)
}
