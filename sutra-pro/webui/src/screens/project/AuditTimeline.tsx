import type { ReactElement } from 'react'
import { decidedList, type AuditRow, type ProjectRow } from '../../api/project'
import { ACTION_WORDS, clean, clock, reasonWords, toolWords, word } from './projectText'

/** What Sutra answered for the owner while Decide for me was on (project_view.js `decidedHtml`). */
function Decided({ audit }: { audit: AuditRow[] }): ReactElement | null {
  const rows = decidedList(audit)
  if (rows.length === 0) return null
  return (
    <section className="pw-decided-sec" aria-labelledby="pw-decided-h">
      <h2 id="pw-decided-h">Sutra decided for you</h2>
      <ul className="pw-timeline">
        {rows.map((r) => (
          <li key={r.seq}>
            <b>{r.decision === 'no' ? 'Said no' : 'Said yes'}</b> {r.why}
            {clock(r.at) && <span className="pw-note"> {clock(r.at)}</span>}
          </li>
        ))}
      </ul>
      <p className="pw-note">
        Sutra never raises credits, never allows a change to your computer’s settings and never answers a question about
        your computer for you.
      </p>
    </section>
  )
}

/** "What happened" (project_view.js `auditHtml`): every audit row in plain words, newest first,
 *  tool-use lines carrying the time the step ended. A tool use of no kind says nothing the owner
 *  can use, so it is left out. */
export function AuditTimeline({
  audit,
  project,
}: {
  audit: AuditRow[]
  project: ProjectRow
}): ReactElement {
  const list = (audit ?? []).filter((r) => r && typeof r === 'object')
  const shown = list.filter((r) => !(r.action === 'tool.used' && /^other,/.test(clean(r.reason))))
  const hasTools = list.some((r) => r.action === 'tool.used' && !/^other,/.test(clean(r.reason)))

  return (
    <>
      <Decided audit={audit} />
      <section className="pw-audit-sec" aria-labelledby="pw-audit-h">
        <h2 id="pw-audit-h">What happened</h2>
        {list.length === 0 ? (
          <p className="pw-empty">Nothing yet.</p>
        ) : (
          <>
            {hasTools && (
              <p className="pw-note">
                What a step used is written down when the step ends, so those lines carry the time it ended.
              </p>
            )}
            <ol className="pw-timeline">
              {shown
                .slice()
                .reverse()
                .map((r) => {
                  const label = r.action === 'tool.used' ? toolWords(r.reason) : word(ACTION_WORDS, r.action, 'Something happened')
                  const detail = reasonWords(r, project)
                  return (
                    <li key={r.seq}>
                      <span className="pw-note">{clock(r.at)}</span> <b>{label}</b>
                      {detail && <span> {detail}</span>}
                    </li>
                  )
                })}
            </ol>
          </>
        )}
      </section>
    </>
  )
}
