import { useState } from 'react'
import type { ReactElement } from 'react'
import type { TeamAgent } from '../../api/chat'
import type { AuditRow, ProjectSnapshot } from '../../api/project'
import { deptOf } from '../../api/project'
import { AgentFacts } from '../../components/session/AgentFacts'
import { Avatar } from '../../components/ui/Avatar'
import { Disclosure } from '../../components/ui/Disclosure'
import { AgentRecord } from './AgentRecord'
import { colorOfAgent } from './agentCopy'
import { functionCards, reworkNote, reworkOf } from './agentFacts'
import { useFunctionStrip } from './useFunctionStrip'
import './function-strip.css'

/** The five agents of the team as a strip of cards, always on The work: letter badge, name, one line for what it is for, a state pill (Done, Working,
 *  Waiting, Needs you, Sent back), the run's counts for it (Identity's charter items, Adaptation's workflows planned, Audit's items sent back: only the ones
 *  the run's files hold, D578), what it said last, and "About" (closed: the sentence for what it is for). Thin arrows join the cards in the order the work
 *  moves. Under them, ONLY when the project's audit rows record a send-back, one line says which step Audit sent back and where it stands. "See everything it
 *  did" opens the agent's record. */
export function FunctionStrip({ snapshot, audit }: { snapshot: ProjectSnapshot; audit: readonly AuditRow[] }): ReactElement | null {
  const dept = deptOf(snapshot)
  const { read, retry } = useFunctionStrip(dept)
  const [seeing, setSeeing] = useState<TeamAgent | null>(null)
  if (!dept) return null

  if (read.status === 'loading') {
    return (
      <p className="fs-note" role="status">
        Finding the agents…
      </p>
    )
  }
  if (read.status === 'error') {
    return (
      <div className="fs-note" role="alert">
        <p>{read.message}</p>
        <button type="button" className="btn ghost" onClick={retry}>
          Try again
        </button>
      </div>
    )
  }
  const rework = reworkOf(snapshot, audit)
  const cards = functionCards(read.agents, read.story, rework, read.counters)
  const runOf = (a: TeamAgent): string => read.story?.run || a.run_id || ''

  return (
    <section className="fs" aria-labelledby="fs-h">
      <h2 id="fs-h" className="fs-kicker">
        The five agents
      </h2>
      <ol className="fs-cards">
        {cards.map((c) => (
          <li key={c.key} className="fs-card" data-agent={c.key} data-state={c.state}>
            <div className="fs-head">
              <Avatar initials={c.name.charAt(0)} color={colorOfAgent(c.key)} size={24} />
              <b className="fs-name">{c.name}</b>
              <span className={`fs-pill fs-pill-${c.state}`}>{c.word}</span>
            </div>
            <p className="fs-role">{c.role}</p>
            <AgentFacts facts={c.facts} className="fs-facts" />
            {c.line && <p className={`fs-line${c.state === 'working' ? ' live' : ''}`}>{c.line}</p>}
            <Disclosure level="row" title="About" className="fs-about">
              <p className="fs-about-text">{c.about}</p>
            </Disclosure>
            {c.agent && (
              <button type="button" className="fs-see" onClick={() => setSeeing(c.agent)}>
                See everything it did
              </button>
            )}
          </li>
        ))}
      </ol>
      {rework && (
        <p className="fs-rework" role="status">
          {reworkNote(rework)}
        </p>
      )}
      {seeing && <AgentRecord agent={seeing} dept={dept} run={runOf(seeing)} onClose={() => setSeeing(null)} />}
    </section>
  )
}
