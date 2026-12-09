import { useState } from 'react'
import type { ReactElement } from 'react'
import { nodeName, type ProjectNode, type ProjectSnapshot } from '../../api/project'
import { Avatar, AGENT_COLOR } from '../../components/ui/Avatar'
import { Pill } from '../../components/ui/Pill'
import type { PillTone } from '../../components/ui/Pill'
import { AgentViewPanel } from './AgentViewPanel'
import { WAITING_WORD } from '../team/phase'
import { ACTIVE, STATE_WORDS, clean, sentence, stopWords, usedWords, word } from './projectText'
import { stepQuiet } from './quiet'
import type { QuietByTeam } from './quiet'
import { useQuiet } from './useProjectQuiet'
import './agent-strip.css'

/* The row of agent cards the old project page carried (project_view.js `stepsHtml` +
 * `usedHtml`), built from the live snapshot the page already loads — GET /api/projects/{id}
 * (sutra_app/orchestrator/api/projects.py:171), whose nodes carry role / state / title and the
 * usage projects.py `_with_usage` (:924) puts on them. Nothing here is invented: a project with
 * no step yet shows no card. */

const TONE: Record<string, PillTone> = {
  planned: 'neutral',
  awaiting_approval: 'waiting',
  awaiting_system: 'waiting',
  ready: 'neutral',
  queued: 'neutral',
  leased: 'working',
  running: 'working',
  handing_off: 'working',
  done: 'done',
  failed: 'waiting',
  cancelled: 'waiting',
  expired: 'waiting',
}

/** The card's hue: the reviewer keeps its own, the workers cycle the function colors. */
const WORKER_COLORS = [
  AGENT_COLOR.coordination,
  AGENT_COLOR.priority,
  AGENT_COLOR.adaptation,
  AGENT_COLOR.identity,
]
const colorOf = (node: ProjectNode, i: number): string =>
  node.role === 'reviewer' ? AGENT_COLOR.audit : WORKER_COLORS[i % WORKER_COLORS.length]

/** One agent's shape on the strip: who it is, what state it is in, what it is doing, what it used. */
export interface AgentCard {
  id: string
  /** who — project_store.js `nodeName` */
  name: string
  color: string
  /** the wire state itself (NODE_STATES), for the card's own styling hook */
  raw: string
  /** its state in the owner's words, or "Waiting for your answer" while its engine asked one */
  state: string
  tone: PillTone
  /** what it is doing: the files it may change, else the step it starts after */
  doing: string
  /** "Used: 6 calls, 3.4 minutes, about $0.82" — "" before it made a call */
  used: string
  /** "(try 2)" and up — an attempt the owner should see */
  attempt: number
  /** why it did not finish, in the owner's words */
  why: string
  /** under way on paper, but its team has had nothing active (D611): the card says Waiting, not Working */
  still: boolean
}

/** The strip's cards, straight off the snapshot: the planner is plumbing, so it is not an agent. */
export function agentCards(snapshot: ProjectSnapshot, quiet: QuietByTeam = {}): AgentCard[] {
  const nodes = (snapshot.nodes ?? []).filter((n) => n.role !== 'planner')
  const byId = new Map(nodes.map((n) => [n.id, n] as [string, ProjectNode]))
  const asking = new Set((snapshot.questions ?? []).map((q) => q.node_id))
  return nodes.map((n, i) => {
    const files = (n.scope ?? []).map(clean).filter(Boolean)
    const after = (n.depends_on ?? []).map((id) => byId.get(id)).filter(Boolean).map((x) => nodeName(x))
    const fail = clean(n.failure_reason)
    const still = !asking.has(n.id) && stepQuiet(snapshot, n, quiet) !== null       // D611: under way on paper, but its team has nothing active
    return {
      id: n.id,
      name: nodeName(n),
      color: colorOf(n, i),
      raw: clean(n.state),
      state: asking.has(n.id) ? 'Waiting for your answer' : still ? WAITING_WORD : word(STATE_WORDS, n.state, 'Working'),
      tone: asking.has(n.id) || still ? 'waiting' : (TONE[n.state] ?? 'neutral'),
      doing: files.length ? `May change: ${files.join(', ')}` : after.length ? `Starts after: ${after.join(', ')}` : '',
      used: usedWords(n),
      attempt: Number.isFinite(n.attempt) ? (n.attempt as number) : 1,
      why: fail ? sentence(stopWords(fail, snapshot.project)) : '',
      still,
    }
  })
}

/** The agent strip above the file tree: one card per agent of THIS project, with its real state
 *  and its real usage. Nothing while the plan has no step yet — never an invented agent. */
export function AgentStrip({ snapshot }: { snapshot: ProjectSnapshot }): ReactElement | null {
  const cards = agentCards(snapshot, useQuiet())
  const [seeing, setSeeing] = useState<string | null>(null)
  if (cards.length === 0) return null
  return (
    <div className="agent-strip" role="group" aria-label="The agents on this project">
      {cards.map((c) => (
        <div
          key={c.id}
          className={`agent-card${ACTIVE.indexOf(c.raw) >= 0 && !c.still ? ' working' : ''}`}
          data-node={c.id}
          data-state={c.raw}
        >
          <div className="ac-head">
            <Avatar initials={c.name.charAt(0).toUpperCase()} color={c.color} size={20} />
            <span className="ac-name">{c.name}</span>
            <Pill tone={c.tone}>{c.state}</Pill>
          </div>
          {c.attempt > 1 && <div className="ac-blurb">(try {c.attempt})</div>}
          {c.doing && <div className="ac-blurb">{c.doing}</div>}
          {c.why && <div className="ac-why">{c.why}</div>}
          <div className="ac-use">{c.used || 'Nothing used yet'}</div>
          <button type="button" className="ac-see" onClick={() => setSeeing(c.id)}>
            See everything it did
          </button>
        </div>
      ))}
      {seeing !== null && <AgentViewPanel snapshot={snapshot} initialStepId={seeing} onClose={() => setSeeing(null)} />}
    </div>
  )
}
