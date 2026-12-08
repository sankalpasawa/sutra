import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchTeamAgents } from '../../api/chat'
import type { TeamAgent } from '../../api/chat'
import { useAgentCounters } from '../../hooks/useAgentCounters'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { AgentRecord } from '../../screens/project/AgentRecord'
import { FUNCTION_COPY, colorOfAgent, isFunctionKey } from '../../screens/project/agentCopy'
import { agentFacts, counterFacts } from '../../screens/project/agentFacts'
import { Avatar } from '../ui/Avatar'
import { Icon } from '../ui/Icon'
import { Pagination } from '../ui/Pagination'
import { AgentFacts } from './AgentFacts'
import '../../styles/team-chat.css'

/** How often the list is read again while it is on screen: a live marker that never changed would be a stale one. */
export const AGENTS_REFRESH_MS = 10_000

/** Steps to a page. The five functions are never paged: there are always at most five. */
export const STEPS_PAGE = 12

type Read = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; agents: TeamAgent[] }

/** The state words the card shows: what the engine says, with its own underscores taken out. */
const stateWords = (a: TeamAgent): string => (a.live ? 'Running' : a.state ? a.state.replace(/_/g, ' ') : 'Idle')

/** The line under an agent's name: a function's one-line role (the product's own words), a builder's step title. */
const subOf = (a: TeamAgent): string => (a.kind === 'function' && isFunctionKey(a.agent) ? FUNCTION_COPY[a.agent].role : a.title && a.title !== a.label ? a.title : '')

/** "Agent view" as a PAGE (D579), the width of the team page: every agent of a team for one run as a card each, the five functions first and then the steps
 *  (12 to a page). A card is the agent's letter badge, name, what it is for, its state (the live one marked), a function's sentence for what it does, the
 *  facts the run holds for it (a function's counts, D578; a step's calls, spend and last time) and "See everything it did", which opens that agent's record:
 *  what it is for, what it did newest first, and its Claude session. Rows are `GET /api/teams/<dept>/agents[?run=]`, never sample data. */
export function TeamAgents({ deptId, runId, onClose }: { deptId: string; runId?: string; onClose?: () => void }): ReactElement {
  const [read, setRead] = useState<Read>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  const [open, setOpen] = useState<TeamAgent | null>(null)
  const reload = useCallback(() => setTick((t) => t + 1), [])
  const stepsHeading = useRef<HTMLHeadingElement>(null)

  const agents = read.status === 'ready' ? read.agents : []
  const functions = agents.filter((a) => a.kind === 'function')
  const counters = useAgentCounters(deptId, runId, functions.length > 0)
  const steps = agents.filter((a) => a.kind !== 'function')
  const pager = usePagedList({ total: read.status === 'ready' ? steps.length : null, defaultSize: STEPS_PAGE })

  useEffect(() => {
    let alive = true
    fetchTeamAgents(deptId, runId)
      .then((got) => alive && setRead({ status: 'ready', agents: Array.isArray(got) ? got : [] }))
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

  const card = (a: TeamAgent, facts: Array<[string, string]>, about: string): ReactElement => (
    <li key={`${a.kind}:${a.agent}:${a.session_id}`} className="team-ag-card" data-agent={a.agent} data-kind={a.kind} data-live={a.live ? '1' : '0'}>
      <div className="team-ag-top">
        <Avatar initials={(a.label.charAt(0) || '?').toUpperCase()} color={colorOfAgent(a.agent)} size={28} />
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
      </div>
      {about && <p className="team-ag-about">{about}</p>}
      <AgentFacts facts={facts} className="team-ag-facts" />
      <button type="button" className="team-ag-see" onClick={() => setOpen(a)}>
        See everything it did
      </button>
    </li>
  )

  return (
    <section className="team-ag" aria-label="The team's agents">
      <div className="team-ag-head">
        <div className="team-ag-titles">
          <h2>Agent view</h2>
          <p className="team-ag-lede">Every agent of this team for this run, and what each did.</p>
        </div>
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
      ) : agents.length === 0 ? (
        <p className="team-side-state">This team has no agents yet.</p>
      ) : (
        <div className="team-ag-body">
          {functions.length > 0 && (
            <section className="team-ag-group" aria-labelledby="team-ag-fn">
              <h3 id="team-ag-fn" className="team-ag-kicker">
                The five agents
              </h3>
              <ul className="team-ag-cards">
                {functions.map((a) => card(a, counterFacts(a.agent, counters), isFunctionKey(a.agent) ? FUNCTION_COPY[a.agent].about : ''))}
              </ul>
            </section>
          )}
          {steps.length > 0 && (
            <section className="team-ag-group" aria-labelledby="team-ag-steps">
              <h3 id="team-ag-steps" className="team-ag-kicker" ref={stepsHeading} tabIndex={-1}>
                Steps
              </h3>
              <ul className="team-ag-cards">{pageSlice(steps, pager).map((a) => card(a, agentFacts(a), ''))}</ul>
              <Pagination list={pager} label="Steps" headingRef={stepsHeading} />
            </section>
          )}
        </div>
      )}
      {open && <AgentRecord agent={open} dept={deptId} run={runId ?? open.run_id ?? ''} onClose={() => setOpen(null)} />}
    </section>
  )
}
