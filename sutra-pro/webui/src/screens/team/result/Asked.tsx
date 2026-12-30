import type { ReactElement, ReactNode } from 'react'
import type { TeamState } from '../../../api/teamRun'
import { Button } from '../../../components/ui/Button'
import { Mark } from '../../../components/ui/Mark'
import type { State } from '../../../components/ui/Mark'
import { Title } from '../../../components/ui/lists'
import { useRun } from '../RunContext'
import { sentence } from '../side/words'

export interface Promised {
  text: string
  /** done: it is met; ask: it is not; off: nobody has judged it. */
  state: State
  /** What the Reviewer saw. */
  note: string
}

/** Everything that you asked for and how it came out, by the newest judgement of the Reviewer. */
export const promisesOf = (s: Pick<TeamState, 'wanted' | 'verdicts'>): Promised[] =>
  s.verdicts.length ? s.verdicts.map((v) => ({ text: v.text, state: v.met ? 'done' : 'ask', note: v.note })) : s.wanted.map((text) => ({ text, state: 'off', note: '' }))

const SAYS: Partial<Record<State, string>> = { done: 'met', ask: 'not met', off: 'not judged' }

/** The column beside a result: what can be done with it, what you asked for, and what is still open. */
export function Beside({ acts, onChecked, children }: { acts: ReactNode; onChecked: () => void; children?: ReactNode }): ReactElement {
  const { state, run, archived, ask } = useRun()
  const all = promisesOf(state), open = all.filter((p) => p.state === 'ask'), unjudged = all.filter((p) => p.state === 'off').length
  return (
    <aside className="rr-side" aria-label="About the result">
      <div className="rr-acts">{acts}</div>
      {all.length > 0 && (
        <section className="k-cd rr-card">
          <Title>You asked for</Title>
          <ul>
            {all.map((p, i) => (
              <li key={i}>
                <Mark state={p.state} size={16} label={SAYS[p.state]} />
                <span>{p.text}</span>
              </li>
            ))}
          </ul>
          <button type="button" className="k-lk blue rr-how" onClick={onChecked}>
            How it was checked
          </button>
        </section>
      )}
      {unjudged > 0 && <p className="k-t13 k-m">{unjudged === all.length ? 'Nobody has judged these yet.' : 'A grey sign means that nobody judged it.'}</p>}
      {open.length > 0 && (
        <section className="k-cd ask rr-card">
          <h2 className="k-row k-b5">
            <Mark state="ask" size={16} />
            Still open
          </h2>
          {open.map((p, i) => (
            <div key={i}>
              <p className="k-b5">{p.text}</p>
              {p.note && <p>{sentence(p.note)}</p>}
            </div>
          ))}
          {!run && !archived && (
            <Button small onClick={() => ask(`About what is still open (${open.map((p) => p.text).join('; ')}): `)}>
              Say what to do
            </Button>
          )}
        </section>
      )}
      {children}
    </aside>
  )
}
