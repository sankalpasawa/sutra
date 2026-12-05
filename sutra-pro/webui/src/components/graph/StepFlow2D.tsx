import type { KeyboardEvent, ReactElement } from 'react'
import { BOX, type GraphLayout } from '../../screens/project/projectGraph'

/** The step flow as a flat SVG — the ONE 2D renderer, shown when the viewer prefers reduced motion or
 *  WebGL cannot run (see screens/project/StepGraph.tsx; the Three.js scene is three/StepFlowScene.tsx).
 *  Drawn twice — wide and tall — so the CSS can show whichever fits without a sideways scroll. With an
 *  `onSelectStep`, each step is a button; without one the picture is read-only. */
export function StepFlow2D({
  horizontal,
  vertical,
  label,
  onSelectStep,
}: {
  horizontal: GraphLayout
  vertical: GraphLayout
  label: string
  onSelectStep?: (id: string) => void
}): ReactElement {
  return (
    <div className="pw-graph">
      <Flow layout={horizontal} orientation="h" label={label} onSelectStep={onSelectStep} />
      <Flow layout={vertical} orientation="v" label={label} onSelectStep={onSelectStep} />
    </div>
  )
}

function Flow({
  layout,
  orientation,
  label,
  onSelectStep,
}: {
  layout: GraphLayout
  orientation: 'h' | 'v'
  label: string
  onSelectStep?: (id: string) => void
}): ReactElement {
  // The tall copy is a duplicate for sighted users, so a screen reader skips it — unless its steps are
  // buttons, in which case it must stay reachable.
  const hidden = orientation === 'v' && !onSelectStep
  return (
    <svg
      className={`pw-flow pw-flow-${orientation}`}
      {...(hidden ? { 'aria-hidden': true } : orientation === 'h' ? { role: 'img', 'aria-label': label } : {})}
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
      {layout.boxes.map((b) => {
        const press = onSelectStep
          ? {
              role: 'button',
              tabIndex: 0,
              'aria-label': `${b.name}, ${b.stateLabel}`,
              style: { cursor: 'pointer' },
              onClick: () => onSelectStep(b.id),
              onKeyDown: (e: KeyboardEvent<SVGGElement>) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelectStep(b.id)
                }
              },
            }
          : {}
        return (
          <g key={b.id} className="pw-gnode" data-state={b.state} transform={`translate(${b.x},${b.y})`} {...press}>
            <title>{b.name}</title>
            <rect width={BOX.w} height={BOX.h} rx={8} />
            <text x={10} y={18} className="pw-gn1">
              {b.short}
            </text>
            <text x={10} y={34} className="pw-gn2">
              {b.stateLabel}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
