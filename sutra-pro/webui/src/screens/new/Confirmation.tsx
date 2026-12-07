import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { ClampText } from '../../components/ui/ClampText'
import { ACCESS_WORDS, fetchRunPromises, runPromiseLines } from '../../api/newProject'
import type { RunPromises } from '../../api/newProject'
import type { NewProjectResult } from '../../hooks/useNewProject'
import { withStop } from './words'

/** The settings of the made project, read once the first request has gone: undefined while they load, null when they could not be read.
 *  Nothing is drawn for either: a promise is only ever one the settings state. */
function useRunPromises(teamId: string, wanted: boolean): RunPromises | null | undefined {
  const [got, setGot] = useState<RunPromises | null | undefined>(undefined)
  useEffect(() => {
    if (!wanted || !teamId) return
    let on = true
    fetchRunPromises(teamId)
      .then((p) => on && setGot(p))
      .catch(() => on && setGot(null))
    return () => {
      on = false
    }
  }, [teamId, wanted])
  return got
}

/** The made project (deck 07/08/09 after Create): the name, where it lives and the files it took, the request echoed back as written,
 *  what happens to it, and then what Sutra will and will not do on its own for THIS project, read from that project's settings.
 *
 *  It never says "nothing runs until you say yes": a planned real run goes without approval (D452), so the promise is the real one,
 *  built by `runPromiseLines` from GET /api/engine/settings?dept=<project>. A project made with no first request has no plan coming
 *  and says none. */
export function Confirmation({
  result,
  sending,
  onSend,
  onOpen,
  onOrg,
  onNew,
}: {
  result: NewProjectResult
  sending: boolean
  onSend: () => void
  onOpen: (projectId: string) => void
  onOrg: () => void
  onNew: () => void
}): ReactElement {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [])
  const promises = useRunPromises(result.id, result.start === 'sent')
  const lines = promises ? runPromiseLines(promises, result.usd) : []

  let said = ''
  if (result.start === 'sent') {
    said =
      `Got it. A plan for ${result.name} is being drafted. ` +
      (result.turn === 'queued' ? 'It is queued behind another request. ' : '') +
      (result.projectId ? 'The project is in the sidebar.' : 'The project shows in the sidebar when its plan is made.')
  } else if (result.start === 'held') {
    said = 'Your first request has not been sent, because some files could not be added.'
  } else if (result.start === 'failed') {
    said = `Your first request could not be sent: ${withStop(result.startError)}`
  }

  return (
    <div className="np npf">
      <section className="npf-done" aria-labelledby="npf-done-h">
        <span className="npf-badge">Project made</span>
        <h1 id="npf-done-h" ref={heading} tabIndex={-1} className="bric">
          {result.name}
        </h1>
        <dl className="npf-facts">
          <div>
            <dt>Folder</dt>
            <dd>
              <code>{result.folder}</code>
            </dd>
          </div>
          <div>
            <dt>Access</dt>
            <dd>{ACCESS_WORDS[result.access]}</dd>
          </div>
          {(result.added > 0 || result.failed.length > 0) && (
            <div>
              <dt>Files</dt>
              <dd>{result.added === 1 ? '1 added' : `${result.added} added`}</dd>
            </div>
          )}
        </dl>
        {result.failed.length > 0 && (
          <div className="npf-err" role="alert">
            <p>These files could not be added:</p>
            <ul>
              {result.failed.map((line, i) => (
                <li key={`${line}-${i}`}>{line}</li>
              ))}
            </ul>
          </div>
        )}
        {result.brief && (
          <figure className="npf-echo">
            <figcaption>Your request</figcaption>
            <blockquote>
              <ClampText text={result.brief} lines={5}>
                {result.brief}
              </ClampText>
            </blockquote>
          </figure>
        )}
        {said && (
          <p className="npf-said" role={result.start === 'failed' ? 'alert' : 'status'}>
            {said}
          </p>
        )}
        {lines.length > 0 && (
          <ul className="npf-promises" aria-label={`What Sutra does on its own for ${result.name}`}>
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        <div className="npf-acts">
          {/* The project was made, so the owner can always open it — whatever became of the files or
              of the first request (the old box offered "Open the project" after a failed upload too,
              create_project.js:215-221). Its own page exists once a request has made a plan (D334);
              until then, and for a project made with no first request, that is its team in Agent Org. */}
          <button type="button" className="btn primary" onClick={() => (result.projectId ? onOpen(result.projectId) : onOrg())}>
            Open the project
          </button>
          {(result.start === 'held' || result.start === 'failed') && (
            <button type="button" className="btn" disabled={sending} onClick={onSend}>
              {sending ? 'Sending…' : result.start === 'held' ? 'Send it anyway' : 'Try again'}
            </button>
          )}
          {result.projectId && (
            <button type="button" className="btn" onClick={onOrg}>
              See it in Agent Org
            </button>
          )}
          <button type="button" className="btn ghost" onClick={onNew}>
            New project
          </button>
        </div>
      </section>
    </div>
  )
}
