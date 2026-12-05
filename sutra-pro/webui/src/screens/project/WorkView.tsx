import { useState } from 'react'
import type { ReactElement } from 'react'
import type { ProjectSnapshot } from '../../api/project'
import { AgentViewPanel } from './AgentViewPanel'
import { WaitingCards } from './WaitingCards'
import { SpendPanel } from './SpendPanel'
import { StepGraph } from './StepGraph'
import { StepList } from './StepList'

/** "The work" — the live orchestration (project_view.js): what waits for you, the step graph,
 *  each step's detail, and what the project has used. Everything a step needs answered is a real
 *  control; a project still being planned shows an honest "planning" line. Picking a step in the
 *  flow opens the Agent view on that step, the same panel an agent card's "See everything it did"
 *  opens (AgentStrip). */
export function WorkView({
  projectId,
  snapshot,
  reload,
}: {
  projectId: string
  snapshot: ProjectSnapshot
  reload: () => void
}): ReactElement {
  const steps = (snapshot.nodes ?? []).filter((n) => n.role !== 'planner')
  const [seeing, setSeeing] = useState<string | null>(null)
  return (
    <div className="pw-work">
      <WaitingCards projectId={projectId} snapshot={snapshot} reload={reload} />
      <SpendPanel snapshot={snapshot} />
      {steps.length === 0 ? (
        <p className="pw-empty">The team is planning the work — its steps appear here once the plan is made.</p>
      ) : (
        <>
          <StepGraph snapshot={snapshot} onSelectStep={setSeeing} />
          <StepList snapshot={snapshot} reload={reload} />
        </>
      )}
      {seeing !== null && <AgentViewPanel snapshot={snapshot} initialStepId={seeing} onClose={() => setSeeing(null)} />}
    </div>
  )
}
