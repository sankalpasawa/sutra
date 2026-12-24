import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchBoard } from '../../api/teamRun'
import type { BoardQuestion } from '../../api/teamRun'
import { Disclosure } from '../../components/ui/Disclosure'
import { plain } from './persona'

type Load = { status: 'loading' } | { status: 'ready'; rows: BoardQuestion[] } | { status: 'failed' }

const NAMES: Record<string, string> = { identity: 'Identity', adaptation: 'Adaptation', priority: 'Priority', coordination: 'Coordination', audit: 'Audit', requester: 'you', user: 'you', you: 'you' }
const named = (id: string): string => NAMES[id.replace(/^@/, '').toLowerCase()] ?? id

/** The mark of a question: answered, turned away (refused, unanswered), or still on its way. */
const mark = (q: BoardQuestion): 'y' | 'n' | 'w' => (q.status === 'answered' ? 'y' : q.status === 'refused' || q.status === 'unanswered' ? 'n' : 'w')
const SIGN = { y: '✓', n: '✗', w: '•' }

/** What came back: the answer and who gave it, else where the question stands. */
export function outcomeWords(q: BoardQuestion): string {
  if (q.answer) return `${plain(q.answer)}${q.answeredBy ? ` (from ${named(q.answeredBy)})` : ''}`
  if (q.status === 'routed to Identity') return 'Passed to Identity, who answers it or asks you.'
  if (q.status === 'refused') return 'Not asked: the question was turned down.'
  if (q.status === 'unanswered') return 'Nobody could answer it.'
  return 'Waiting for an answer.'
}

/** The questions as lines, "Q-1 W-2 → W-1: question", the answer under each (D874): in How it was made and in a part's panel. */
export function QuestionList({ rows }: { rows: BoardQuestion[] }): ReactElement {
  return (
    <ul className="team-rec-list team-tpl-list">
      {rows.map((q) => (
        <li key={q.id}>
          <i className={`team-mark ${mark(q)}`} aria-hidden="true">
            {SIGN[mark(q)]}
          </i>
          <span>
            <b className="team-mono">{`${q.id} ${named(q.askedBy)} → ${named(q.to) || 'nobody'}`}</b>
            {`: ${plain(q.question)}`}
            <span className="team-why team-why-line">{outcomeWords(q)}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** "Questions" in How it was made (D874): what the workflows and functions asked each other. Closed until opened, like Templates: the page
 *  asks nothing more until the person looks (`GET /api/board` then). */
export function RunBoard({ dept, run, live }: { dept: string; run: string | undefined; live: boolean }): ReactElement {
  return (
    <section className="team-section" aria-label="Questions">
      <Disclosure title="Questions" meta="what the team asked each other, and the answers">
        <RunBoardBody dept={dept} run={run} live={live} />
      </Disclosure>
    </section>
  )
}

/** The block's body: read when it mounts (the disclosure opened) and again when the run stops being live. */
function RunBoardBody({ dept, run, live }: { dept: string; run: string | undefined; live: boolean }): ReactElement {
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let alive = true
    fetchBoard(dept, run).then(
      (rows) => alive && setLoad({ status: 'ready', rows }),
      () => alive && setLoad((prev) => (prev.status === 'ready' ? prev : { status: 'failed' })),
    )
    return () => {
      alive = false
    }
  }, [dept, run, live, attempt])

  return (
    <div className="team-tpl">
      {load.status === 'loading' && (
        <p className="team-none" role="status">
          Reading the run’s questions…
        </p>
      )}
      {load.status === 'failed' && (
        <div className="team-none" role="alert">
          <p>The run’s questions could not be read.</p>
          <button type="button" className="btn" onClick={() => setAttempt((a) => a + 1)}>
            Retry
          </button>
        </div>
      )}
      {load.status === 'ready' && load.rows.length === 0 && <p className="team-none">{live ? 'Nobody has asked anything yet.' : 'No questions were recorded in this run.'}</p>}
      {load.status === 'ready' && load.rows.length > 0 && <QuestionList rows={load.rows} />}
    </div>
  )
}
