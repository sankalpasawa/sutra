import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { fetchRunTemplates } from '../../api/agentStory'
import type { RunTemplates as Read } from '../../api/agentStory'
import { Disclosure } from '../../components/ui/Disclosure'
import { libraryRoute } from '../../lib/routes'
import { ActionChip, chosenWords, fitWords, tooFewWords } from '../library/ActionChip'
import { libraryEntry } from '../library/libraryParams'

type Load = { status: 'loading' } | { status: 'ready'; read: Read } | { status: 'failed' }

/** "Templates" in How it was made (D805): each workflow's template decision, the template (a link to its page), what the run did with it and why.
 *  Closed until opened, like the Files tab's records: the page asks nothing more until the person looks (`GET /api/run-templates` then). */
export function RunTemplates({ dept, run, live }: { dept: string; run: string | undefined; live: boolean }): ReactElement {
  return (
    <section className="team-section" aria-label="Templates">
      <Disclosure title="Templates" meta="the template each workflow used, and why">
        <RunTemplatesBody dept={dept} run={run} live={live} />
      </Disclosure>
    </section>
  )
}

/** The block's body: read when it mounts (the disclosure opened) and again when the run stops being live; a run that never had the library on says so. */
function RunTemplatesBody({ dept, run, live }: { dept: string; run: string | undefined; live: boolean }): ReactElement {
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let alive = true
    fetchRunTemplates(dept, run).then(
      (read) => alive && setLoad({ status: 'ready', read }),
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
          Reading the run’s templates…
        </p>
      )}
      {load.status === 'failed' && (
        <div className="team-none" role="alert">
          <p>The run’s templates could not be read.</p>
          <button type="button" className="btn" onClick={() => setAttempt((a) => a + 1)}>
            Retry
          </button>
        </div>
      )}
      {load.status === 'ready' && !load.read.libraryOn && <p className="team-none">Template library was off for this run.</p>}
      {load.status === 'ready' && load.read.libraryOn && load.read.uses.length === 0 && (
        <p className="team-none">{live ? 'No workflow has chosen a template yet.' : 'The library was on, but no workflow asked it for a template.'}</p>
      )}
      {load.status === 'ready' && load.read.uses.length > 0 && (
        <ul className="team-rec-list team-tpl-list">
          {load.read.uses.map((u, i) => (
            <li key={`${u.workflow}-${u.section}-${i}`}>
              <span>
                <b className="team-mono">{u.workflow || 'A workflow'}</b>{' '}
                <ActionChip action={u.action} />{' '}
                <Link to={libraryRoute({ tab: 'templates', entry: libraryEntry(u.template, u.version) })} title="Open the template's page in the Library">
                  {`${u.template}${u.version ? ` v${u.version}` : ''}`}
                </Link>
                {u.section && <span className="team-why">{` · ${u.section}`}</span>}
                {u.reason && <span className="team-why team-why-line">{u.reason}</span>}
                {u.tooFewFacts && <span className="team-why team-why-line">{tooFewWords(u.tooFewFacts)}</span>}
                {u.chosenBy && <span className="team-why team-why-line">{chosenWords(u.chosenBy)}</span>}
                {u.pickRejected.map((why, k) => (
                  <span key={`r${k}`} className="team-why team-why-line">{`Refused: ${why}`}</span>
                ))}
                {u.shapeFit.length > 0 && <span className="team-why team-why-line">{fitWords(u.shapeFit)}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
