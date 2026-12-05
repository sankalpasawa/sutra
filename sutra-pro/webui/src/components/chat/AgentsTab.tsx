/** AgentsTab.tsx — a team's per-agent and per-function chats: the model chip, what the agent is for,
 *  its usage by purpose, and a run switcher. Selecting an agent opens its chat (onOpen); the chat
 *  itself takes a 'Note to <fn>' through the composer's steer path. Migration of agent_chats.js +
 *  function_chat.js. */
import type { ReactElement } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { fetchTeamAgents } from '../../api/chat'
import type { TeamAgent } from '../../api/chat'
import { LIVE } from '../../api/config'
import { AgentSessionPanel } from '../session/AgentSessionPanel'

const money = (usd: number): string => (usd >= 0.005 ? `$${usd.toFixed(2)}` : usd > 0 ? '<$0.01' : '$0')

export function AgentsTab({ deptId, activeSid, onOpen }: { deptId?: string; activeSid?: string; onOpen: (sid: string) => void }): ReactElement {
  const [runId, setRunId] = useState<string | undefined>(undefined)
  const [agents, setAgents] = useState<TeamAgent[] | null>(null)
  const [error, setError] = useState<string | undefined>(undefined)
  // the agent whose Claude session is open wide (its OWN row, never the chat that is open behind it)
  const [session, setSession] = useState<TeamAgent | null>(null)

  useEffect(() => {
    if (!LIVE || !deptId) {
      setAgents(null)
      return
    }
    let alive = true
    setError(undefined)
    fetchTeamAgents(deptId, runId)
      .then((a) => alive && setAgents(a))
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load the agents.'))
    return () => {
      alive = false
    }
  }, [deptId, runId])

  const runs = useMemo(() => {
    const ids = new Set<string>()
    for (const a of agents ?? []) if (a.run_id) ids.add(a.run_id)
    return Array.from(ids)
  }, [agents])

  if (!LIVE) return <p className="lc-agents-empty">The agents appear when the app is running the team.</p>
  if (error)
    return (
      <p className="lc-agents-empty" role="alert">
        {error}
      </p>
    )
  if (agents === null) return <p className="lc-agents-empty">Loading…</p>
  if (agents.length === 0) return <p className="lc-agents-empty">This team has no agent chats yet.</p>

  return (
    <div className="lc-agents">
      {runs.length > 1 && (
        <label className="lc-agents-run">
          Run
          <select value={runId ?? ''} onChange={(e) => setRunId(e.target.value || undefined)}>
            <option value="">Latest</option>
            {runs.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
      )}
      <ul className="lc-agents-list">
        {agents.map((a) => {
          const purposes = Object.entries(a.usage.by_purpose ?? {})
          return (
            <li key={a.session_id} className="lc-agent-item">
              <button
                type="button"
                className={`lc-agent${a.session_id === activeSid ? ' on' : ''}`}
                onClick={() => onOpen(a.session_id)}
                aria-current={a.session_id === activeSid}
              >
                <div className="lc-agent-top">
                  <span className="lc-agent-name">{a.label || a.agent}</span>
                  {a.live && <span className="lc-agent-live" title="running">live</span>}
                  {a.effective?.provider && <span className="lc-agent-model">{a.effective.model || a.effective.provider}</span>}
                </div>
                {a.title && <div className="lc-agent-title">{a.title}</div>}
                <div className="lc-agent-usage">
                  {a.usage.calls} call{a.usage.calls === 1 ? '' : 's'} · {money(a.usage.usd)}
                  {purposes.length > 0 && <span className="lc-agent-purpose"> · {purposes.map(([k, v]) => `${k} ${v.calls}`).join(', ')}</span>}
                </div>
              </button>
              <button type="button" className="as-btn" aria-label={`Session of ${a.label || a.agent}`} onClick={() => setSession(a)}>
                Session
              </button>
            </li>
          )
        })}
      </ul>
      {session && <AgentSessionPanel agent={session} onClose={() => setSession(null)} />}
    </div>
  )
}
