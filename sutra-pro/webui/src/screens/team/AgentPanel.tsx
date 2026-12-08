import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { isPersonKey } from '../../api/teamRun'
import type { PersonKey, TeamState } from '../../api/teamRun'
import { AgentFacts } from '../../components/session/AgentFacts'
import { AgentSession } from '../../components/session/AgentSession'
import { Icon } from '../../components/ui/Icon'
import { useAgentCounters } from '../../hooks/useAgentCounters'
import { isFunctionKey } from '../project/agentCopy'
import { counterFacts } from '../project/agentFacts'
import { TeamAvatar } from './TeamAvatar'
import { FUNCTION_PERSON, PERSONAS } from './persona'
import type { CrewLine } from './crew'
import '../../styles/team-chat.css'

/** The three agents that work backstage: no face, a plain name and what they do (the Agent Org card's words). */
const BACKSTAGE: Record<string, { name: string; does: string }> = {
  adaptation: { name: 'Planner', does: 'Plans the work' },
  priority: { name: 'Budget lead', does: 'Picks what comes first' },
  coordination: { name: 'Scheduler', does: 'Hands out the work' },
}

/** The agent a person is: Asha is the Identity agent, Nora the Audit agent. */
const PERSON_FUNCTION: Partial<Record<PersonKey, string>> = { asha: 'identity', nora: 'audit' }

export interface AgentTarget {
  /** The person whose face and words head the panel, when the agent is one of the five. */
  person: PersonKey | null
  /** Backstage agent or step: the plain name to show. */
  name: string
  does: string
  /** The agent references to open (`AgentSession agent=`): one for Asha and Nora; for a maker every workflow of their parts. */
  refs: string[]
}

/** Pure: what `?agent=<x>` (or a click on a person) opens. `x` is a person (asha..nora), an engine function (identity..audit) or a
 *  step ref (W-3). A maker's agents are the workflows of the parts they build, in plan order, never invented. */
export function resolveAgent(param: string, state: TeamState): AgentTarget {
  if (isPersonKey(param)) {
    const p = PERSONAS[param]
    const fn = PERSON_FUNCTION[param]
    const refs = fn ? [fn] : [...new Set(state.parts.filter((x) => x.person === param).flatMap((x) => x.workflows))]
    return { person: param, name: p.name, does: p.does, refs }
  }
  const person = FUNCTION_PERSON[param] ?? state.parts.find((x) => x.workflows.includes(param))?.person ?? null
  if (person && FUNCTION_PERSON[param]) {
    const p = PERSONAS[person]
    return { person, name: p.name, does: p.does, refs: [param] }
  }
  const back = BACKSTAGE[param]
  if (back) return { person: null, name: back.name, does: back.does, refs: [param] }
  if (person) {
    const p = PERSONAS[person]
    return { person, name: `${p.name}'s step ${param}`, does: p.does, refs: [param] }
  }
  return { person: null, name: param, does: '', refs: [param] }
}

/** The right-hand panel for one agent (shot 11): who it is, what it does, what it is doing now, the run's counts for it (a function's: charter items,
 *  workflows planned, items sent back; only the ones the run's files hold, D578), then its Claude session (the conversation and the raw events) drawn by
 *  the one `AgentSession`. Asha also has a way to message her: it opens her chat. */
export function AgentPanel({
  deptId,
  runId,
  param,
  state,
  line,
  onMessage,
  onClose,
}: {
  deptId: string
  runId?: string
  /** `?agent=` as the page holds it. */
  param: string
  state: TeamState
  /** The person's line of the crew rail ("Now:"), when the agent is one of the five. */
  line: CrewLine | null
  onMessage: () => void
  onClose: () => void
}): ReactElement {
  const target = resolveAgent(param, state)
  const [pick, setPick] = useState(0)
  // another agent opened: start from its first session
  useEffect(() => setPick(0), [param])
  const ref = target.refs[Math.min(pick, target.refs.length - 1)]
  const counters = useAgentCounters(deptId, runId, ref !== undefined && isFunctionKey(ref))

  return (
    <div className="team-ap" data-agent={param}>
      <header className="team-ap-head">
        {target.person ? <TeamAvatar who={target.person} size={36} /> : <span aria-hidden="true" />}
        <div className="team-ap-who">
          <h2 className="team-ap-name trunc">
            {target.name}
            {target.person && <small> · {PERSONAS[target.person].role}</small>}
          </h2>
          {target.does && <p className="team-ap-does clamp-2">{target.does}</p>}
          {line && line.line !== '' && (
            <p className="team-ap-now trunc">
              <b>Now:</b> {line.line}
            </p>
          )}
          {ref !== undefined && <AgentFacts facts={counterFacts(ref, counters)} className="team-ap-facts" />}
        </div>
        <div className="team-ap-tools">
          {target.person === 'asha' && (
            <button type="button" className="btn ctl ctl-sm" onClick={onMessage}>
              <Icon name="send" size={14} />
              <span className="lbl">Message Asha</span>
            </button>
          )}
          <button type="button" className="iconbtn" aria-label="Close this panel" onClick={onClose}>
            <Icon name="close" size={16} />
          </button>
        </div>
        {target.refs.length > 1 && (
          <div className="team-ap-refs" role="group" aria-label={`${target.name}'s tasks`}>
            {target.refs.map((r, i) => (
              <button key={r} type="button" className="team-ap-ref" aria-pressed={i === pick} onClick={() => setPick(i)}>
                {r}
              </button>
            ))}
          </div>
        )}
      </header>
      <div className="team-ap-body">
        {ref ? (
          <AgentSession deptId={deptId} agent={ref} runId={runId} variant="panel" />
        ) : (
          <p className="team-side-state">{`${target.name} has not started yet.`}</p>
        )}
      </div>
    </div>
  )
}
