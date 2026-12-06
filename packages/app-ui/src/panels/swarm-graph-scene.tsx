import type { KeyboardEvent } from 'react'
import {
  graphTargetKey,
  type GraphColor,
  type GraphMark,
  type GraphScene,
  type GraphTarget,
} from './swarm-graph-layout'

function graphColor(color: GraphColor | undefined) {
  return color ? `var(--swarm-graph-${color})` : 'none'
}

function GraphShape({ mark }: { mark: GraphMark }) {
  switch (mark.shape) {
    case 'avatar':
      return (
        <image
          href={mark.src}
          x={mark.at.x - mark.size / 2}
          y={mark.at.y - mark.size / 2}
          width={mark.size}
          height={mark.size}
        />
      )
    case 'path':
      return (
        <path
          d={mark.d}
          fill={graphColor(mark.fill)}
          stroke={graphColor(mark.stroke)}
          strokeWidth={mark.width}
          strokeDasharray={mark.dash?.join(' ')}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={mark.opacity}
        />
      )
    case 'dot':
      return (
        <circle
          cx={mark.at.x}
          cy={mark.at.y}
          r={mark.radius}
          fill={graphColor(mark.fill)}
          stroke={graphColor(mark.stroke)}
          strokeWidth={1.6}
        />
      )
    case 'text':
      if (mark.maxWidth !== undefined) {
        return (
          <foreignObject
            x={mark.at.x - mark.maxWidth / 2}
            y={mark.at.y - mark.size}
            width={mark.maxWidth}
            height={mark.size * 1.4}
          >
            <div
              className="truncate text-center"
              style={{ fontSize: mark.size, lineHeight: 1.25, fontWeight: mark.weight, color: graphColor(mark.color) }}
            >
              {mark.text}
            </div>
          </foreignObject>
        )
      }
      return (
        <text
          x={mark.at.x}
          y={mark.at.y}
          fill={graphColor(mark.color)}
          fontSize={mark.size}
          fontWeight={mark.weight}
          textAnchor={mark.align}
          paintOrder={mark.halo ? 'stroke' : undefined}
          stroke={mark.halo ? graphColor(mark.halo) : undefined}
          strokeWidth={mark.halo ? 3 : undefined}
          strokeLinejoin={mark.halo ? 'round' : undefined}
        >
          {mark.text}
        </text>
      )
  }
}

function selectWithKeyboard(event: KeyboardEvent<SVGGElement>, onSelect: () => void) {
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  onSelect()
}

export function SwarmGraphPreview({ scene }: { scene: GraphScene }) {
  if (scene.empty) return <span className="text-xs text-muted-foreground">{scene.empty}</span>
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${scene.width} ${scene.height}`}>
      {scene.items.map((item) => (
        <g key={item.key}>
          {item.label && <title>{item.label}</title>}
          {item.marks.map((mark, index) => (
            <GraphShape key={index} mark={mark} />
          ))}
        </g>
      ))}
    </svg>
  )
}

export function SwarmGraphScene({
  scene,
  title,
  selected,
  onSelect,
}: {
  scene: GraphScene
  title: string
  selected?: GraphTarget
  onSelect: (target: GraphTarget) => void
}) {
  if (scene.empty) return <p className="swarm-graph-empty">{scene.empty}</p>
  const selectedKey = graphTargetKey(selected)
  const selectedItem = selectedKey ? scene.items.find((item) => graphTargetKey(item.target) === selectedKey) : undefined
  const selectedSource = selected?.kind === 'broadcast' ? selected.id : undefined
  return (
    <div className="swarm-graph-viewport" role="region" aria-label={title} tabIndex={0}>
      <svg
        className="swarm-graph-svg"
        role="group"
        aria-label={title}
        viewBox={`0 0 ${scene.width} ${scene.height}`}
        width={scene.width}
        height={scene.height}
        style={{ maxWidth: scene.width, minWidth: scene.width * 0.74 }}
      >
        {scene.items.map((item) => {
          const { target, hit } = item
          const pressed = target && item === selectedItem
          const related =
            selectedItem &&
            (item.endpoints?.includes(selectedItem.key) ||
              selectedItem.endpoints?.includes(item.key) ||
              (selectedSource &&
                (item.key === selectedSource || (item.broadcast && item.endpoints?.[0] === selectedSource))))
          const select = target ? () => onSelect(target) : undefined
          return (
            <g
              key={item.key}
              className={target ? 'swarm-graph-item' : undefined}
              role={target ? 'button' : undefined}
              tabIndex={target ? 0 : undefined}
              aria-label={item.label}
              aria-pressed={pressed}
              aria-hidden={target ? undefined : true}
              data-edge={hit?.edge}
              data-related={related ? 'true' : undefined}
              data-dimmed={selectedItem && hit?.edge && !pressed && !related ? 'true' : undefined}
              onClick={select}
              onKeyDown={select ? (event) => selectWithKeyboard(event, select) : undefined}
            >
              {item.label && <title>{item.label}</title>}
              <g className="swarm-graph-marks" aria-hidden="true" pointerEvents="none">
                {item.marks.map((mark, i) => (
                  <GraphShape key={i} mark={mark} />
                ))}
              </g>
              {hit ? <path className="swarm-graph-hit" d={hit.path} aria-hidden="true" /> : null}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
