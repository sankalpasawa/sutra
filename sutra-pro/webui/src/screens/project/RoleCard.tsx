import type { ReactElement } from 'react'
import type { TeamAgent } from '../../api/chat'
import { FUNCTION_COPY, isFunctionKey } from './agentCopy'
import { agentFacts } from './agentFacts'

/** The sentence every agent chip says on hover and focus. */
export const SEE_ALL = 'Click to see everything it did'

/** What an agent is for, in one sentence: a function's is the product's own words for it; a builder's is the step it works on (its row's
 *  title, which is the step's own). '' when the row says nothing more than its name. */
export function aboutOf(a: TeamAgent): string {
  if (a.kind === 'function' && isFunctionKey(a.agent)) return FUNCTION_COPY[a.agent].about
  return a.title && a.title !== a.label ? a.title : ''
}

/** The role of an agent in a word: a function's one-line role, else "Step". */
export function roleOf(a: TeamAgent): string {
  return a.kind === 'function' && isFunctionKey(a.agent) ? FUNCTION_COPY[a.agent].role : a.kind === 'step' ? 'Step' : 'Function'
}

function modelLine(a: TeamAgent): string {
  const eff = a.effective ?? {}
  return [eff.provider, eff.model, eff.effort].filter(Boolean).join(' · ') || 'Model not recorded'
}

/** The card an agent tag shows on hover and focus: name, role, what it is for, the facts the rows hold (calls, spend, the last time), the model,
 *  and the line that says the tag opens everything it did. */
export function RoleCard({ agent, id }: { agent: TeamAgent; id: string }): ReactElement {
  const about = aboutOf(agent)
  const facts = agentFacts(agent)
  return (
    <div className="sa-card" role="tooltip" id={id}>
      <b className="sa-card-name">{agent.label}</b>
      <span className="sa-card-line">{roleOf(agent)}</span>
      {about && <span className="sa-card-about">{about}</span>}
      <span className="sa-card-line">{modelLine(agent)}</span>
      {facts.length > 0 && (
        <dl className="sa-card-facts">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <span className="sa-card-go">{SEE_ALL}</span>
    </div>
  )
}
