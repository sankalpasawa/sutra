import { useEffect, useRef } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { motion } from 'framer-motion'
import type { TeamAgent } from '../../api/chat'
import { JOB, faceOf, isJob } from '../../lib/faces'
import { money, tokens } from '../../lib/money'
import { when } from '../../lib/when'
import { useEnter } from '../../motion/transitions'
import { Face } from '../ui/Face'
import { AgentSession } from './AgentSession'
import { agentStateWords, useLiveAgentRow } from './liveAgentRow'
import '../../styles/session.css'

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** A fact of the agent's row, or "-" when the server did not record it (never a made-up figure). */
const orDash = (v: string): string => (v === '' ? '–' : v)

function Fact({ label, value }: { label: string; value: string }): ReactElement {
  return (
    <div className="as-fact">
      <dt>{label}</dt>
      <dd title={value}>{orDash(value)}</dd>
    </div>
  )
}

/** A 640 px dialog for one agent of a team: the facts of its row on the left, its session (conversation or raw) on the right.
 *  Esc closes it, Tab stays inside, and focus goes back to what opened it. `agent` is the row as the opener drew it; given the team
 *  (`deptId`, and `runId` when the row is of a pinned run) the dialog reads the row again every 10 s, so state, calls, tokens, cost
 *  and last activity follow the session next to them, and the header says Failed or Stopped for an agent that ended so. */
export function AgentSessionPanel({
  agent: opened,
  deptId,
  runId,
  aside,
  onClose,
}: {
  agent: TeamAgent
  deptId?: string
  runId?: string
  /** drawn under the facts (what the agent is for and what it did, newest first): the dialog is wider while it is there */
  aside?: ReactNode
  onClose: () => void
}): ReactElement {
  const { agent, unlisted } = useLiveAgentRow(opened, deptId, runId)
  const panelRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const returnTo = document.activeElement as HTMLElement | null
    const first = panelRef.current?.querySelector<HTMLElement>(FOCUSABLE)
    ;(first ?? panelRef.current)?.focus()
    return () => returnTo?.focus?.()
  }, [])

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key !== 'Tab' || !panelRef.current) return
    const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE))
    if (items.length === 0) return
    const firstEl = items[0]
    const lastEl = items[items.length - 1]
    const active = document.activeElement
    if (e.shiftKey && active === firstEl) {
      e.preventDefault()
      lastEl.focus()
    } else if (!e.shiftKey && active === lastEl) {
      e.preventDefault()
      firstEl.focus()
    }
  }

  const name = isJob(agent.agent) ? JOB[agent.agent] : agent.label
  const eff = agent.effective ?? {}
  const model = [eff.provider, eff.model, eff.effort].filter(Boolean).join(' · ')
  const u = agent.usage
  const used = u && (typeof u.tokens_in === 'number' || typeof u.tokens_out === 'number') ? `${tokens(u.tokens_in ?? 0)} in / ${tokens(u.tokens_out ?? 0)} out` : ''
  const cost = u && typeof u.usd === 'number' ? money(u.usd) : ''
  const calls = u && typeof u.calls === 'number' ? String(u.calls) : ''

  return (
    <motion.div {...useEnter()} className="as-overlay" onMouseDown={onClose}>
      <motion.aside
        {...useEnter('right')}
        className={`as-dialog${aside ? ' has-aside' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={`${name}, session`}
        tabIndex={-1}
        ref={panelRef}
        onKeyDown={onKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="as-facts">
          <div className="as-facts-head">
            <Face kind={faceOf(agent.agent) ?? 'builder'} size={28} />
            <h2 className="as-facts-title trunc" title={name}>
              {name}
            </h2>
          </div>
          {unlisted && (
            <p className="as-note" role="status">
              This agent is no longer listed. Its facts are as they were when you opened it.
            </p>
          )}
          <dl className="as-facts-list">
            <Fact label="State" value={agentStateWords(agent.state ?? '')} />
            <Fact label="Model" value={model} />
            <Fact label="Calls" value={calls} />
            <Fact label="Tokens" value={used} />
            <Fact label="Cost" value={cost} />
            <Fact label="Last active" value={when(agent.last_at)} />
          </dl>
          {aside}
        </div>
        <div className="as-dialog-main">
          <AgentSession sessionId={agent.session_id} agentState={agent.state} variant="panel" onClose={onClose} />
        </div>
      </motion.aside>
    </motion.div>
  )
}
