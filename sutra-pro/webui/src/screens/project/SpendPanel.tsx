import type { ReactElement } from 'react'
import type { ProjectSnapshot } from '../../api/project'
import { credits } from './projectText'

/** What the project has used (project_view.js `spendHtml`): credits of a budget, about how many
 *  dollars at list price (an estimate, planning included), and a note when the credits run out.
 *  Nothing before a single call is made. */
export function SpendPanel({ snapshot }: { snapshot: ProjectSnapshot }): ReactElement | null {
  const p = snapshot.project
  const calls = snapshot.spend?.calls
  if (!Number.isFinite(calls)) return null
  const c = calls as number
  const budget = Number.isFinite(p.budget_credits) && (p.budget_credits as number) > 0 ? (p.budget_credits as number) : null
  const usd = Number.isFinite(snapshot.spend?.usd) ? (snapshot.spend!.usd as number) : null
  const unpriced = Number.isFinite(snapshot.spend?.unpriced) && (snapshot.spend!.unpriced as number) > 0 ? (snapshot.spend!.unpriced as number) : 0
  const limit = Number.isFinite(p.budget_usd) && (p.budget_usd as number) > 0 ? (p.budget_usd as number) : null

  return (
    <section className="pw-spend-sec" aria-labelledby="pw-spend-h">
      <h2 id="pw-spend-h">What it has used</h2>
      <p className="pw-spend">
        <b>{credits(c)}</b>
        {budget ? ` of ${credits(budget)}` : ''}
        {usd !== null ? `; about $${usd.toFixed(2)}${limit !== null ? ` of $${limit.toFixed(2)}` : ''}` : ''}
      </p>
      {usd !== null && (
        <p className="pw-note">
          The dollars are an estimate at list price. They include the planning of the project
          {unpriced ? `; ${unpriced === 1 ? '1 call has' : unpriced + ' calls have'} no price, so it may be a little more` : ''}.
        </p>
      )}
      {budget && c >= budget && <p className="pw-note">It has used all of its credits.</p>}
    </section>
  )
}
