import type { ReactElement } from 'react'
import type { TeamAgent } from '../../api/chat'
import { AgentSessionPanel } from '../../components/session/AgentSessionPanel'
import { AgentLog } from './AgentLog'
import { aboutOf, roleOf } from './RoleCard'
import './agent-record.css'

/** The panel an agent tag or card opens: the Claude session as ever (conversation and raw), and beside it what the agent is for and what it did,
 *  newest first. `run` is the run the log is read from (the session itself is read by its id). */
export function AgentRecord({
  agent,
  dept,
  run,
  onClose,
}: {
  agent: TeamAgent
  dept: string
  /** the run the agent belongs to; '' when the row names none (the log is then not asked for) */
  run: string
  onClose: () => void
}): ReactElement {
  const about = aboutOf(agent)
  return (
    <AgentSessionPanel
      agent={agent}
      deptId={dept}
      runId={run || undefined}
      onClose={onClose}
      aside={
        <div className="ar-aside">
          <p className="ar-role">{roleOf(agent)}</p>
          {about && <p className="ar-about">{about}</p>}
          {run ? <AgentLog dept={dept} run={run} who={agent.agent} /> : <p className="ar-note">This agent has no run yet, so nothing is logged.</p>}
        </div>
      }
    />
  )
}
