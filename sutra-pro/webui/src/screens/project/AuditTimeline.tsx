import { useMemo, type ReactElement } from 'react'
import { decidedList, type AuditRow, type ProjectRow } from '../../api/project'
import { Pagination } from '../../components/ui/Pagination'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { ACTION_WORDS, clean, clock, reasonWords, toolWords, word } from './projectText'

/** The rows of "Sutra decided for you" on one page. */
export const DECIDED_PER_PAGE = 12

/** What Sutra answered for the owner while Decide for me was on (project_view.js `decidedHtml`), a page at a time ("1–12 of 30"). */
function Decided({ audit }: { audit: AuditRow[] }): ReactElement | null {
  const rows = useMemo(() => decidedList(audit), [audit])
  const pager = usePagedList({ total: rows.length, defaultSize: DECIDED_PER_PAGE, mode: 'state' })
  if (rows.length === 0) return null
  return (
    <section className="pw-decided-sec" aria-labelledby="pw-decided-h">
      <h2 id="pw-decided-h" tabIndex={-1} data-paged-heading>
        Sutra decided for you
      </h2>
      <ul className="pw-timeline">
        {pageSlice(rows, pager).map((r) => (
          <li key={r.seq}>
            <b>{r.decision === 'no' ? 'Said no' : 'Said yes'}</b> {r.why}
            {clock(r.at) && <span className="pw-note"> {clock(r.at)}</span>}
          </li>
        ))}
      </ul>
      <Pagination list={pager} label="Decisions" />
      <p className="pw-note">
        Sutra never raises credits, never allows a change to your computer’s settings and never answers a question about
        your computer for you.
      </p>
    </section>
  )
}

/** The rows of "What happened" on one page, and the page sizes the owner may pick. */
export const AUDIT_PER_PAGE = 25
export const AUDIT_PAGE_SIZES = [25, 50, 100] as const

/** "What happened" (project_view.js `auditHtml`): every audit row in plain words, newest first
 *  (the hook reads all of them, not the first 500), a page at a time, tool-use lines carrying the
 *  time the step ended. A tool use of no kind says nothing the owner can use, so it is left out. */
export function AuditTimeline({
  audit,
  project,
}: {
  audit: AuditRow[]
  project: ProjectRow
}): ReactElement {
  const { list, newestFirst, hasTools } = useMemo(() => {
    const all = (audit ?? []).filter((r) => r && typeof r === 'object')
    const kept = all.filter((r) => !(r.action === 'tool.used' && /^other,/.test(clean(r.reason))))
    return {
      list: all,
      newestFirst: kept.reverse(),
      hasTools: all.some((r) => r.action === 'tool.used' && !/^other,/.test(clean(r.reason))),
    }
  }, [audit])
  const pager = usePagedList({ total: newestFirst.length, defaultSize: AUDIT_PER_PAGE, sizes: AUDIT_PAGE_SIZES, mode: 'state' })

  return (
    <>
      <Decided audit={audit} />
      <section className="pw-audit-sec" aria-labelledby="pw-audit-h">
        <h2 id="pw-audit-h" tabIndex={-1} data-paged-heading>
          What happened
        </h2>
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
              {pageSlice(newestFirst, pager).map((r) => {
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
            <Pagination list={pager} label="What happened" />
          </>
        )}
      </section>
    </>
  )
}
