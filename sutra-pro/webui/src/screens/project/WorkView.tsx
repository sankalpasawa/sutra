import { useState } from 'react'
import type { ReactElement } from 'react'
import type { AuditRow, ProjectSnapshot } from '../../api/project'
import { AgentViewPanel } from './AgentViewPanel'
import { FunctionStrip } from './FunctionStrip'
import { WaitingCards } from './WaitingCards'
import { SpendPanel } from './SpendPanel'
import { StepGraph } from './StepGraph'
import { StepList } from './StepList'

/** "The work" — the live orchestration (project_view.js): what waits for you, the five agents of the team, the step graph,
 *  each step's detail, and what the project has used. Everything a step needs answered is a real
 *  control; a project still being planned shows an honest "planning" line. Picking a step in the
 *  flow opens the Agent view on that step, the same panel an agent card's "See everything it did"
 *  opens (AgentStrip). */
export function WorkView({
  projectId,
  snapshot,
  audit = [],
  reload,
}: {
  projectId: string
  snapshot: ProjectSnapshot
  /** the project's audit rows (what Audit sent back, what the reviewer said); the agent strip and the step list read them */
  audit?: readonly AuditRow[]
  reload: () => void
}): ReactElement {
  const steps = (snapshot.nodes ?? []).filter((n) => n.role !== 'planner')
  const [seeing, setSeeing] = useState<string | null>(null)
  return (
    <div className="pw-work">
      <WaitingCards projectId={projectId} snapshot={snapshot} reload={reload} />
      <FunctionStrip snapshot={snapshot} audit={audit} />
      <SpendPanel snapshot={snapshot} />
      {steps.length === 0 ? (
        <p className="pw-empty">The team is planning the work — its steps appear here once the plan is made.</p>
      ) : (
        <>
          <StepGraph snapshot={snapshot} onSelectStep={setSeeing} />
          <StepList snapshot={snapshot} audit={audit} reload={reload} />
        </>
      )}
      {seeing !== null && <AgentViewPanel snapshot={snapshot} initialStepId={seeing} onClose={() => setSeeing(null)} />}
    </div>
  )
}
