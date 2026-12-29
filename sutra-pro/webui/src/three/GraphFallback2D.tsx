import { useMemo } from 'react'
import type { ReactElement } from 'react'
import type { GraphData } from '../api/types'
import { layout3D, project2D } from './layout'

/** The static 2D projection of the graph, shown when the viewer prefers reduced
 *  motion (no WebGL, no rotation). Same layout as the 3D view, flattened. */
export function GraphFallback2D({
  data,
  selectedId,
  onSelect,
  size = 300,
}: {
  data: GraphData
  selectedId?: string
  onSelect?: (id: string) => void
  size?: number
}): ReactElement {
  const p2 = useMemo(() => project2D(layout3D(data), size), [data, size])
  return (
    <svg viewBox={`0 0 ${size} ${size}`} width="100%" height="100%" className="g2d" role="img" aria-label="Graph">
      {data.edges.map((e, i) => {
        const a = p2[e.source]
        const b = p2[e.target]
        if (!a || !b) return null
        return <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="var(--border2)" strokeWidth={1.2} />
      })}
      {data.nodes.map((node) => {
        const c = p2[node.id]
        if (!c) return null
        const sel = node.id === selectedId
        return (
          <g
            key={node.id}
            transform={`translate(${c[0]},${c[1]})`}
            className="g2d-node"
            onClick={() => onSelect?.(node.id)}
            style={{ cursor: onSelect ? 'pointer' : 'default' }}
          >
            <circle r={sel ? 10 : 7} fill={node.color} />
            <text y={sel ? 25 : 21} textAnchor="middle" className="g2d-label">
              {node.label}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
