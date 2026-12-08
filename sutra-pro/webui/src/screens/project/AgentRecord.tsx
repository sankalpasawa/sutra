import type { ReactElement } from 'react'
import type { TeamAgent } from '../../api/chat'
import { AgentFacts } from '../../components/session/AgentFacts'
import { AgentSessionPanel } from '../../components/session/AgentSessionPanel'
import { useAgentCounters } from '../../hooks/useAgentCounters'
import { AgentLog } from './AgentLog'
import { isFunctionKey } from './agentCopy'
import { counterFacts } from './agentFacts'
import { aboutOf, roleOf } from './RoleCard'
import './agent-record.css'

/** The panel an agent tag or card opens: the Claude session as ever (conversation and raw), and beside it what the agent is for, the run's counts for it
 *  (a function's: charter items, workflows planned, items sent back; only the ones the run's files hold, D578) and what it did, newest first. `run` is the
 *  run the log and the counts are read from (the session itself is read by its id). */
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
  const counters = useAgentCounters(dept, run || undefined, isFunctionKey(agent.agent) && run !== '')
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
          <AgentFacts facts={counterFacts(agent.agent, counters)} className="ar-facts" />
          {run ? <AgentLog dept={dept} run={run} who={agent.agent} /> : <p className="ar-note">This agent has no run yet, so nothing is logged.</p>}
        </div>
      }
    />
  )
}
