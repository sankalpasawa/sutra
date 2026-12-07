import { useCallback, useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchTeamAgents } from '../../api/chat'
import type { TeamAgent } from '../../api/chat'
import { AgentRecord } from '../../screens/project/AgentRecord'
import { FUNCTION_COPY, colorOfAgent, isFunctionKey } from '../../screens/project/agentCopy'
import { Avatar } from '../ui/Avatar'
import { Icon } from '../ui/Icon'
import '../../styles/team-chat.css'

/** How often the list is read again while it is on screen: a live marker that never changed would be a stale one. */
export const AGENTS_REFRESH_MS = 10_000

type Read = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; agents: TeamAgent[] }

/** The state words the list shows: what the engine says, with its own underscores taken out. */
const stateWords = (a: TeamAgent): string => (a.live ? 'Running' : a.state ? a.state.replace(/_/g, ' ') : 'Idle')

/** The line under an agent's name: a function's one-line role (the product's own words), a builder's step title. */
const subOf = (a: TeamAgent): string => (a.kind === 'function' && isFunctionKey(a.agent) ? FUNCTION_COPY[a.agent].role : a.title && a.title !== a.label ? a.title : '')

/** Every agent of a team for one run, a card each (the five functions and the steps): its letter badge, what it is for, which one is live, and a
 *  click opens that agent's record: what it is for, what it did newest first, and its Claude session. Rows are `GET /api/teams/<dept>/agents[?run=]`,
 *  never sample data. */
export function TeamAgents({ deptId, runId, onClose }: { deptId: string; runId?: string; onClose?: () => void }): ReactElement {
  const [read, setRead] = useState<Read>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  const [open, setOpen] = useState<TeamAgent | null>(null)
  const reload = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => {
    let alive = true
    fetchTeamAgents(deptId, runId)
      .then((agents) => alive && setRead({ status: 'ready', agents: Array.isArray(agents) ? agents : [] }))
      .catch((err: unknown) => {
        if (!alive) return
        // a failed refresh keeps the last good list
        setRead((prev) => (prev.status === 'ready' ? prev : { status: 'error', message: err instanceof Error && err.message ? err.message : 'The agents could not be read.' }))
      })
    return () => {
      alive = false
    }
  }, [deptId, runId, tick])

  useEffect(() => {
    const t = window.setInterval(() => {
      if (!document.hidden) reload()
    }, AGENTS_REFRESH_MS)
    return () => window.clearInterval(t)
  }, [reload])

  return (
    <section className="team-ag" aria-label="The team's agents">
      <div className="team-ag-head">
        <h2>Agent view</h2>
        {onClose && (
          <button type="button" className="iconbtn" aria-label="Close the agent view" onClick={onClose}>
            <Icon name="close" size={16} />
          </button>
        )}
      </div>
      {read.status === 'loading' ? (
        <p className="team-side-state" role="status">
          Finding the agents…
        </p>
      ) : read.status === 'error' ? (
        <div role="alert">
          <p className="team-side-state">{read.message}</p>
          <button type="button" className="btn" onClick={reload}>
            Try again
          </button>
        </div>
      ) : read.agents.length === 0 ? (
        <p className="team-side-state">This team has no agents yet.</p>
      ) : (
        <ul className="team-ag-list">
          {read.agents.map((a) => (
            <li key={`${a.kind}:${a.agent}:${a.session_id}`}>
              <button type="button" className="team-ag-row" data-live={a.live ? '1' : '0'} onClick={() => setOpen(a)}>
                <Avatar initials={(a.label.charAt(0) || '?').toUpperCase()} color={colorOfAgent(a.agent)} size={22} />
                <span className="team-ag-text">
                  <span className="team-ag-label trunc" title={a.label}>
                    {a.label}
                  </span>
                  {subOf(a) && (
                    <span className="team-ag-sub trunc" title={subOf(a)}>
                      {subOf(a)}
                    </span>
                  )}
                </span>
                <span className="team-ag-state">
                  {a.live && <i className="team-ag-live" aria-hidden="true" />}
                  {stateWords(a)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && <AgentRecord agent={open} dept={deptId} run={runId ?? open.run_id ?? ''} onClose={() => setOpen(null)} />}
    </section>
  )
}
