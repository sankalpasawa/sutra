import type { ReactElement } from 'react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Disclosure } from '../../components/ui/Disclosure'
import { isPlanId, projectRoute } from '../../lib/routes'
import { KEPT_DECISIONS_KEY, readIds, writeIds } from '../../lib/startPrefs'
import { useDecided } from './useDecided'
import '../../styles/start-tray.css'

/** The words of the header: "Sutra decided 3 things for you". */
export const decidedWords = (n: number): string => `Sutra decided ${n === 1 ? '1 thing' : `${n} things`} for you`

/** "Decided for you" (deck 02): the questions Decide for me answered while the owner was away, across every project, newest first
 *  (GET /api/decided, the same rows the project page lists as "Sutra decided for you"). A closed Disclosure; opened, each row says the answer
 *  and the project, with "Keep it" and "Change".
 *
 *  "Keep it" is the owner's nod: the row leaves this list (remembered in this browser only, nothing is written to the project: the answer already
 *  stands). "Change" opens that project, where its decisions and its questions are, so the owner can answer differently there. Nothing is drawn
 *  while there is nothing to show. */
export function DecidedList(): ReactElement | null {
  const feed = useDecided()
  const [kept, setKept] = useState<string[]>(() => readIds(KEPT_DECISIONS_KEY))
  if (!feed) return null

  const shown = feed.rows.filter((r) => !kept.includes(String(r.seq)))
  const keptHere = feed.rows.length - shown.length
  const n = Math.max(shown.length, feed.total - keptHere)
  if (shown.length === 0) return null

  const keep = (seq: number): void => {
    const next = [...kept, String(seq)]
    setKept(next)
    writeIds(KEPT_DECISIONS_KEY, next)
  }

  return (
    <section className="stq stq-decided" aria-label="Decided for you">
      <Disclosure title={decidedWords(n)}>
        <ul className="stq-list">
          {shown.map((r) => (
            <li key={r.seq} className="stq-dec">
              <div className="stq-dec-text">
                <span className="stq-dec-what">
                  <b>{r.decision === 'no' ? 'Said no' : 'Said yes'}</b> {r.why || 'to a question about the plan'}
                </span>
                {r.projectTitle && <span className="stq-dec-where">{r.projectTitle}</span>}
              </div>
              <div className="stq-dec-acts">
                <button type="button" className="stq-btn" onClick={() => keep(r.seq)}>
                  Keep it
                </button>
                {isPlanId(r.projectId) && (
                  <Link to={projectRoute(r.projectId)} className="stq-btn">
                    Change
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Disclosure>
    </section>
  )
}
