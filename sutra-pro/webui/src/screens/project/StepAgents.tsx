import { useId, useState } from 'react'
import type { ReactElement } from 'react'
import type { TeamAgent } from '../../api/chat'
import { Avatar, AGENT_COLOR } from '../../components/ui/Avatar'
import { fmtCost, fmtCount } from '../../components/session/format'
import { useRunAgents } from '../../hooks/useRunAgents'
import './agent-view.css'

/** The sentence every agent chip says on hover and focus. */
export const SEE_ALL = 'Click to see everything it did'

const COLORS: Record<string, string> = AGENT_COLOR
const colorOf = (a: TeamAgent): string => COLORS[a.agent] ?? AGENT_COLOR.coordination

const stateWord = (state: string): string => (state ? state.charAt(0).toUpperCase() + state.slice(1).replace(/_/g, ' ') : '')

/** What the chip's card says it used: the recorded calls and cost, never an estimate. */
function usedLine(a: TeamAgent): string {
  const u = a.usage
  if (!u || u.calls === 0) return 'No calls yet'
  const calls = `${fmtCount(u.calls)} ${u.calls === 1 ? 'call' : 'calls'}`
  return typeof u.usd === 'number' ? `${calls} · ${fmtCost(u.usd)}` : calls
}

function modelLine(a: TeamAgent): string {
  const eff = a.effective ?? {}
  return [eff.provider, eff.model, eff.effort].filter(Boolean).join(' · ') || 'Model not recorded'
}

function Chip({ agent, selected, onPick }: { agent: TeamAgent; selected: boolean; onPick: (a: TeamAgent) => void }): ReactElement {
  const [hot, setHot] = useState(false)
  const cardId = useId()
  return (
    <li className="sa-item" onMouseEnter={() => setHot(true)} onMouseLeave={() => setHot(false)}>
      <button
        type="button"
        className={`sa-chip${selected ? ' selected' : ''}`}
        aria-describedby={hot ? cardId : undefined}
        aria-pressed={selected}
        onFocus={() => setHot(true)}
        onBlur={() => setHot(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && hot) {
            e.stopPropagation()
            setHot(false)
          }
        }}
        onClick={() => onPick(agent)}
      >
        <Avatar initials={(agent.label.charAt(0) || '?').toUpperCase()} color={colorOf(agent)} size={20} />
        <span className="sa-name" title={agent.label}>
          {agent.label}
        </span>
        <span className="sa-state">{stateWord(agent.state)}</span>
        {agent.live && <span className="sa-live" role="img" aria-label="Running now" />}
      </button>
      {hot && (
        <div className="sa-card" role="tooltip" id={cardId}>
          <b className="sa-card-name">{agent.label}</b>
          <span className="sa-card-line">{agent.kind === 'step' ? 'Step' : 'Function'}</span>
          <span className="sa-card-line">{modelLine(agent)}</span>
          <span className="sa-card-line">{usedLine(agent)}</span>
          <span className="sa-card-go">{SEE_ALL}</span>
        </div>
      )}
    </li>
  )
}

/** The agents of one plan step's run. It reads nothing until it is mounted (a host mounts it when the step is opened):
 *  the step's task, then that run's agents. A step with no task has not started and asks for nothing. */
export function StepAgents({
  taskId,
  stamp,
  onPick,
  selectedSession,
}: {
  taskId?: string | null
  /** changes when the step moves (its state): the agents are read again */
  stamp?: string
  onPick: (agent: TeamAgent) => void
  /** the session id of the agent the host is showing */
  selectedSession?: string
}): ReactElement {
  const { read, retry } = useRunAgents(taskId, stamp)
  if (read.status === 'not-started') return <p className="sa-note">Not started yet.</p>
  if (read.status === 'loading') {
    return (
      <p className="sa-note" role="status">
        Finding the agents...
      </p>
    )
  }
  if (read.status === 'error') {
    return (
      <div className="sa-note" role="alert">
        <p>{read.message}</p>
        <button type="button" className="btn ghost" onClick={retry}>
          Try again
        </button>
      </div>
    )
  }
  if (read.agents.length === 0) return <p className="sa-note">No agent has started on this run yet.</p>
  return (
    <ul className="sa-chips" aria-label="The agents of this run">
      {read.agents.map((a) => (
        <Chip key={a.session_id} agent={a} selected={selectedSession === a.session_id} onPick={onPick} />
      ))}
    </ul>
  )
}
