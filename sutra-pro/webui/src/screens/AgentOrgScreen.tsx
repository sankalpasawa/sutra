import { lazy, Suspense, useState } from 'react'
import type { ReactElement } from 'react'
import { GraphView } from '../three/GraphView'
import { agentOrgGraph } from '../data/mock'

const SolarSystem = lazy(() => import('../three/SolarSystem'))

/** Agent Org — a 3D node graph of Asha + the five function agents + their
 *  workers, with a Map (solar-system) alternative. 3D earns its place here. */
export function AgentOrgScreen(): ReactElement {
  const [view, setView] = useState<'org' | 'map'>('org')
  return (
    <div className="orgscreen">
      <div className="topbar org-top">
        <div>
          <h1 className="bric">Agent Org</h1>
          <div className="sub">
            {view === 'org'
              ? 'Asha and the five agents, and the workers behind each run. Drag to orbit, scroll to zoom.'
              : 'Your projects orbiting Sutra — color is status. Drag to orbit, scroll to zoom.'}
          </div>
        </div>
        <div className="seg" role="group" aria-label="View">
          <button type="button" className={view === 'org' ? 'on' : ''} onClick={() => setView('org')} aria-pressed={view === 'org'}>
            Org graph
          </button>
          <button type="button" className={view === 'map' ? 'on' : ''} onClick={() => setView('map')} aria-pressed={view === 'map'}>
            Map
          </button>
        </div>
      </div>
      <div className="org-stage">
        {view === 'org' ? (
          <GraphView data={agentOrgGraph} fallbackSize={560} />
        ) : (
          <Suspense fallback={<div className="graph-loading">Loading map…</div>}>
            <SolarSystem />
          </Suspense>
        )}
      </div>
    </div>
  )
}
