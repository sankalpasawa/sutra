import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement } from 'react'
import type { TeamAgent } from '../../api/chat'
import { nodeName, type ProjectSnapshot } from '../../api/project'
import { AgentSession } from '../../components/session/AgentSession'
import { Icon } from '../../components/ui/Icon'
import { STATE_WORDS, word } from './projectText'
import { StepAgents } from './StepAgents'
import './agent-view.css'

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** "Agent view": every message and call of the plan, step by step. The left column lists the plan's steps (the planner is plumbing,
 *  so it is not one); picking a step reads its agents; picking an agent shows its Claude session beside them, as conversation or
 *  raw. Nothing is read until a step is picked. Esc closes it, Tab stays inside, and focus goes back to what opened it. */
export function AgentViewPanel({
  snapshot,
  initialStepId,
  onClose,
}: {
  snapshot: ProjectSnapshot
  /** a step to open on (the agent card's "See everything it did") */
  initialStepId?: string
  onClose: () => void
}): ReactElement {
  const panelRef = useRef<HTMLElement>(null)
  const steps = (snapshot.nodes ?? []).filter((n) => n.role !== 'planner')
  const [stepId, setStepId] = useState<string | null>(initialStepId && steps.some((n) => n.id === initialStepId) ? initialStepId : null)
  const [agent, setAgent] = useState<TeamAgent | null>(null)
  const step = steps.find((n) => n.id === stepId) ?? null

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

  return (
    <div className="as-overlay" onMouseDown={onClose}>
      <aside
        className="av-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Agent view"
        tabIndex={-1}
        ref={panelRef}
        onKeyDown={onKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <nav className="av-steps" aria-label="The steps of this plan">
          <div className="av-head">
            <div className="av-titles">
              <h2 className="av-title">Agent view</h2>
              <span className="av-sub">Every message and call</span>
            </div>
            <button type="button" className="iconbtn" aria-label="Close the agent view" onClick={onClose}>
              <Icon name="close" size={16} />
            </button>
          </div>
          {steps.length === 0 ? (
            <p className="sa-note">The plan has no step yet.</p>
          ) : (
            <ul className="av-list">
              {steps.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    className={`av-step${n.id === stepId ? ' selected' : ''}`}
                    aria-pressed={n.id === stepId}
                    onClick={() => {
                      setStepId(n.id)
                      setAgent(null)
                    }}
                  >
                    <span className="av-step-name" title={nodeName(n)}>
                      {nodeName(n)}
                    </span>
                    <span className="av-step-state">{word(STATE_WORDS, n.state, '')}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </nav>
        <div className="av-main">
          {step === null ? (
            <p className="sa-note av-hint">Pick a step to see its agents.</p>
          ) : (
            <>
              <div className="av-agents">
                <h3 className="av-step-title" title={nodeName(step)}>
                  {nodeName(step)}
                </h3>
                <StepAgents key={step.id} taskId={step.task_id} stamp={step.state} onPick={setAgent} selectedSession={agent?.session_id} />
              </div>
              <div className="av-session">
                {agent === null ? (
                  <p className="sa-note av-hint">Pick an agent to see everything it did.</p>
                ) : (
                  <AgentSession key={agent.session_id} sessionId={agent.session_id} variant="panel" />
                )}
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  )
}
