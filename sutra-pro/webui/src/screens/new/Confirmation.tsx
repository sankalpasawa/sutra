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
 *  and says none.
 *
 *  "Open the project" never lands on a page that is not this project's. While the first request's plan is being made there is no project
 *  yet, so the button WAITS (a real `disabled`, with the reason beside it, and its words never change so the row does not move); the moment
 *  the hook finds this request's project (GET /api/projects?client_id=) it opens that project's page. When no project is coming (no first
 *  request, one held back or refused) it opens the team's own page at once. It never waits for ever: when the server says the plan could not be
 *  made (the owner's line of that request in the org chat turns `error`) the page says so, in the server's words, and the button opens the team's
 *  page; and when nothing has been heard for PLAN_WAIT_MS it does the same and says it is taking longer than expected. A project that turns up
 *  later still wins. */
export function Confirmation({
  result,
  sending,
  onSend,
  onOpen,
  onTeam,
  onOrg,
  onNew,
}: {
  result: NewProjectResult
  sending: boolean
  onSend: () => void
  /** The project of this request, once its plan is made. */
  onOpen: (projectId: string) => void
  /** The team that was made: its own page. */
  onTeam: () => void
  /** The team's node in Agent Org. */
  onOrg: () => void
  onNew: () => void
}): ReactElement {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [])
  const promises = useRunPromises(result.id, result.start === 'sent')
  const lines = promises ? runPromiseLines(promises, result.usd) : []

  const sent = result.start === 'sent'
  /** The server said the plan of the first request could not be made: no project is coming. */
  const ended = sent && !result.projectId && result.planError !== null
  /** Nothing was heard for PLAN_WAIT_MS: the button stops waiting, and says it opens the team page for now. */
  const late = sent && !result.projectId && !ended && result.overdue
  /** The plan of the first request is being made and no project of it exists yet: there is nothing to open. */
  const waiting = sent && !result.projectId && !ended && !late

  let said = ''
  if (ended) {
    said = result.planError ? `The plan could not be made: ${withStop(result.planError)}` : 'The plan could not be made.'
  } else if (result.start === 'sent') {
    said =
      `Got it. A plan for ${result.name} is being drafted. ` +
      (result.turn === 'queued' ? 'It is queued behind another request. ' : '') +
      (result.projectId ? 'The project is in the sidebar.' : 'The project shows in the sidebar when its plan is made.')
  } else if (result.start === 'held') {
    said = 'Your first request has not been sent, because some files could not be added.'
  } else if (result.start === 'failed') {
    said = `Your first request could not be sent: ${withStop(result.startError)}`
  }

  // Under the buttons, one line that says where "Open the project" goes. It is there in every state of a sent request, so the row and the
  // card do not change height when the project turns up.
  let why = ''
  if (waiting) why = 'Plan is being drafted. This opens the project when it is made.'
  else if (ended) why = 'No project was made, so this opens the team page.'
  else if (late) why = 'Taking longer than expected. This opens the team page for now.'
  else if (sent) why = 'The plan is made. This opens the project.'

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
          <p className="npf-said" role={result.start === 'failed' || ended ? 'alert' : 'status'}>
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
          {/* The project was made, so the owner can always open something of it. Its own page exists once a request has made a plan (D334):
              while that plan is being made the button waits for it (disabled, never a generic page); with no plan coming it opens the
              team, whatever became of the files or of the first request (the old box offered "Open the project" after a failed upload too,
              create_project.js:215-221). */}
          <button
            type="button"
            className="btn primary"
            disabled={waiting}
            aria-describedby={sent ? 'npf-open-why' : undefined}
            onClick={() => (result.projectId ? onOpen(result.projectId) : onTeam())}
          >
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
        {sent && (
          <p id="npf-open-why" className="npf-hint">
            {why}
          </p>
        )}
      </section>
    </div>
  )
}
