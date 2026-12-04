import type { ReactElement } from 'react'
import type { ProjectSnapshot } from '../../api/project'
import { graphLayouts, type GraphLayout } from './projectGraph'

/** The steps as a flow (project_view.js `graphHtml`): columns by how far each step is from the
 *  start, a line per "comes after", a dashed line per "shares files, so waits". Drawn twice — wide
 *  and tall — so the CSS can show whichever fits without a sideways scroll. */
export function StepGraph({ snapshot }: { snapshot: ProjectSnapshot }): ReactElement | null {
  const asking: Record<string, boolean> = {}
  for (const q of snapshot.questions ?? []) asking[q.node_id] = true
  const layouts = graphLayouts(snapshot.nodes ?? [], snapshot.edges ?? [], asking)
  if (!layouts) return null
  const label = `${layouts.count} ${layouts.count === 1 ? 'step' : 'steps'} and the order they run in`
  const hasConflict = (snapshot.edges ?? []).some((e) => e.kind === 'conflict')

  return (
    <section className="pw-graph-sec" aria-labelledby="pw-graph-h">
      <h2 id="pw-graph-h">The steps</h2>
      <div className="pw-graph">
        <Flow layout={layouts.horizontal} orientation="h" label={label} />
        <Flow layout={layouts.vertical} orientation="v" label={label} />
      </div>
      {hasConflict && (
        <p className="pw-note">A dashed line means two steps use the same files, so one waits for the other.</p>
      )}
    </section>
  )
}

function Flow({
  layout,
  orientation,
  label,
}: {
  layout: GraphLayout
  orientation: 'h' | 'v'
  label: string
}): ReactElement {
  return (
    <svg
      className={`pw-flow pw-flow-${orientation}`}
      {...(orientation === 'v'
        ? { 'aria-hidden': true }
        : { role: 'img', 'aria-label': label })}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      width={layout.width}
      height={layout.height}
    >
      {layout.lines.map((l, i) => (
        <line
          key={i}
          className={l.conflict ? 'pw-edge pw-edge-conflict' : 'pw-edge'}
          x1={l.x1}
          y1={l.y1}
          x2={l.x2}
          y2={l.y2}
        />
      ))}
      {layout.boxes.map((b) => (
        <g key={b.id} className="pw-gnode" data-state={b.state} transform={`translate(${b.x},${b.y})`}>
          <title>{b.name}</title>
          <rect width={150} height={42} rx={8} />
          <text x={10} y={18} className="pw-gn1">
            {b.short}
          </text>
          <text x={10} y={34} className="pw-gn2">
            {b.stateLabel}
          </text>
        </g>
      ))}
    </svg>
  )
}
