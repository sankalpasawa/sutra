import { useId, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import type { TeamAgent } from '../../api/chat'
import type { TaskOut } from '../../api/sessionFeed'
import { Avatar } from '../../components/ui/Avatar'
import { useRunAgents } from '../../hooks/useRunAgents'
import { colorOfAgent } from './agentCopy'
import { RoleCard } from './RoleCard'
import './agent-view.css'

export { SEE_ALL } from './RoleCard'

const colorOf = (a: TeamAgent): string => colorOfAgent(a.agent)

const stateWord = (state: string): string => (state ? state.charAt(0).toUpperCase() + state.slice(1).replace(/_/g, ' ') : '')

/** The run a step's agents belong to: what a story, a library list or a file list of that step is asked by. */
export interface StepRun {
  task: TaskOut
  dept: string
  run: string
  agents: TeamAgent[]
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
      {hot && <RoleCard agent={agent} id={cardId} />}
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
  children,
}: {
  taskId?: string | null
  /** changes when the step moves (its state): the agents are read again */
  stamp?: string
  onPick: (agent: TeamAgent) => void
  /** the session id of the agent the host is showing */
  selectedSession?: string
  /** drawn under the chips once the run is read: the step's story, its library and its files */
  children?: (run: StepRun) => ReactNode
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
    <>
      <ul className="sa-chips" aria-label="The agents of this run">
        {read.agents.map((a) => (
          <Chip key={a.session_id} agent={a} selected={selectedSession === a.session_id} onPick={onPick} />
        ))}
      </ul>
      {children?.({ task: read.task, dept: read.task.dept_id, run: read.run, agents: read.agents })}
    </>
  )
}
