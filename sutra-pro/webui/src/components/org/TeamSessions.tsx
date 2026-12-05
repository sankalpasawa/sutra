/** TeamSessions — "See the team's sessions" from the Agent Org node card: the team's agents (GET /api/teams/{dept}/agents), each one a
 *  Claude session; picking one opens it in the shared AgentSessionPanel (conversation and raw). Read-only: nothing here starts a run
 *  or sends a message. Esc closes the list; closing a session returns to the list. */
import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement } from 'react'
import { fetchTeamAgents, type TeamAgent } from '../../api/chat'
import { AgentSessionPanel } from '../session/AgentSessionPanel'
import { Icon } from '../ui/Icon'

type Load = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; agents: TeamAgent[] }

export function TeamSessions({ deptId, name, onClose }: { deptId: string; name: string; onClose: () => void }): ReactElement {
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [agent, setAgent] = useState<TeamAgent | null>(null)
  const dialogRef = useRef<HTMLElement>(null)

  useEffect(() => {
    let alive = true
    setLoad({ status: 'loading' })
    fetchTeamAgents(deptId)
      .then((agents) => alive && setLoad({ status: 'ready', agents }))
      .catch((err: unknown) => alive && setLoad({ status: 'error', error: err instanceof Error ? err.message : 'Sutra Pro could not be reached.' }))
    return () => {
      alive = false
    }
  }, [deptId])

  useEffect(() => {
    if (!agent) dialogRef.current?.focus()
  }, [agent])

  if (agent) return <AgentSessionPanel agent={agent} deptId={deptId} onClose={() => setAgent(null)} />

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
    }
  }
  return (
    <div className="tsp-overlay" onMouseDown={onClose}>
      <aside className="tsp-dialog" role="dialog" aria-modal="true" aria-label={`${name} sessions`} tabIndex={-1} ref={dialogRef} onKeyDown={onKeyDown} onMouseDown={(e) => e.stopPropagation()}>
        <div className="tsp-head">
          <h2 className="tsp-title trunc" title={name}>{`${name}: sessions`}</h2>
          <button type="button" className="occlose" onClick={onClose} aria-label="Close">
            <Icon name="close" size={16} />
          </button>
        </div>
        {load.status === 'loading' && <p className="tsp-note">Loading the team's sessions…</p>}
        {load.status === 'error' && (
          <p className="tsp-note" role="alert">
            {`Could not load the sessions: ${load.error}`}
          </p>
        )}
        {load.status === 'ready' && load.agents.length === 0 && <p className="tsp-note">This team has no agent sessions yet.</p>}
        {load.status === 'ready' && load.agents.length > 0 && (
          <ul className="tsp-list" aria-label="Sessions">
            {load.agents.map((a) => (
              <li key={a.session_id}>
                <button type="button" className="tsp-row" onClick={() => setAgent(a)}>
                  <span className="tsp-label trunc">{a.label || a.agent}</span>
                  <span className="tsp-state">{a.live ? `${a.state} · live` : a.state}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  )
}
