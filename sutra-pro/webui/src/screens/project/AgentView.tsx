import type { ReactElement } from 'react'
import type { AtomState, ProjectDetail } from '../../api/types'
import { Icon } from '../../components/ui/Icon'
import { Pill } from '../../components/ui/Pill'
import { Avatar } from '../../components/ui/Avatar'

function AtomBadge({ state }: { state: AtomState }): ReactElement {
  if (state === 'done') return <Pill tone="done">Done</Pill>
  if (state === 'working') return <Pill tone="working">Working</Pill>
  return <Pill tone="neutral">To do</Pill>
}

/** The work — the plan as numbered atoms grouped by phase, plus Asha's question
 *  banner when there's a decision waiting (deck screen 03). "Answer" opens the chat
 *  column, where the decision card is. */
export function AgentView({ detail, onAnswer }: { detail: ProjectDetail; onAnswer?: () => void }): ReactElement {
  const decision = detail.asha?.decision
  return (
    <div className="work">
      {decision && (
        <div className="work-banner">
          <Avatar initials="A" color="var(--accent)" size={22} />
          <div className="wb-text">
            <b>Asha has a question for you.</b> The team waits on your answer.
          </div>
          <button type="button" className="btn primary chev-right" onClick={onAnswer}>
            Answer
            <Icon name="chevron" size={14} />
          </button>
        </div>
      )}
      <div className="work-scroll">
        {detail.work.length === 0 && (
          <p className="work-empty">The team is planning the work — its steps appear here once the plan is made.</p>
        )}
        {detail.work.map((phase, i) => (
          <div key={i} className="work-phase">
            <div className="wp-label">{phase.label}</div>
            <div className="wp-grid">
              {phase.atoms.map((a) => (
                <div key={a.n} className={`atom ${a.state}`}>
                  <div className="atom-top">
                    <span className="atom-n">{a.n}</span>
                    <AtomBadge state={a.state} />
                  </div>
                  <div className="atom-title">{a.title}</div>
                  <div className="atom-worker">
                    <span className="worker-dot" />
                    {a.worker}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
