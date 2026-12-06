import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchActivity, type LogMark, type LogRow } from '../../api/agentStory'
import { ClampText } from '../../components/ui/ClampText'
import { Pagination } from '../../components/ui/Pagination'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import './agent-record.css'

/** Rows of the log to a page. */
export const LOG_PAGE = 12

export const MARK_GLYPH: Record<LogMark, string> = { check: '✓', question: '?', cross: '✗', retry: '↻', dot: '·' }
export const MARK_LABEL: Record<LogMark, string> = { check: 'Done', question: 'Asked', cross: 'Fell short', retry: 'Tried again', dot: 'Noted' }

type Read = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; rows: LogRow[] }

/** "09:00:05" reads "09:00"; any other time text is shown as the engine wrote it. */
export const shortTime = (t: string): string => (/^\d{1,2}:\d{2}:\d{2}$/.test(t) ? t.slice(0, t.lastIndexOf(':')) : t)

/** "What it did, newest first": the rows of `GET /api/activity?dept=&run=&who=`, 12 to a page with the shared pager. Each row has the time,
 *  a mark (a check, a question, a cross, a retry), what it did and, under it, why, both in the row's own words. */
export function AgentLog({ dept, run, who }: { dept: string; run: string; who: string }): ReactElement {
  const [read, setRead] = useState<Read>({ status: 'loading' })
  const heading = useRef<HTMLHeadingElement>(null)
  const rows = read.status === 'ready' ? read.rows : []
  const pager = usePagedList({ total: read.status === 'ready' ? rows.length : null, defaultSize: LOG_PAGE })

  useEffect(() => {
    let alive = true
    setRead({ status: 'loading' })
    fetchActivity(dept, run, who).then(
      (got) => alive && setRead({ status: 'ready', rows: got }),
      (e: unknown) => alive && setRead({ status: 'error', message: e instanceof Error && e.message ? e.message : 'What it did could not be read.' }),
    )
    return () => {
      alive = false
    }
  }, [dept, run, who])

  return (
    <section className="ar-log" aria-labelledby={`ar-log-${who}`}>
      <h3 id={`ar-log-${who}`} className="ar-kicker" ref={heading} tabIndex={-1}>
        What it did, newest first
      </h3>
      {read.status === 'loading' ? (
        <p className="ar-note" role="status">
          Reading what it did…
        </p>
      ) : read.status === 'error' ? (
        <p className="ar-note" role="alert">
          {read.message}
        </p>
      ) : rows.length === 0 ? (
        <p className="ar-note">This run recorded nothing for it yet.</p>
      ) : (
        <>
          <ol className="ar-rows">
            {pageSlice(rows, pager).map((r) => (
              <li key={r.id} className="ar-row" data-mark={r.mark}>
                <span className="ar-time">{shortTime(r.t)}</span>
                <span className="ar-mark" role="img" aria-label={MARK_LABEL[r.mark]}>
                  {MARK_GLYPH[r.mark]}
                </span>
                <span className="ar-text">
                  <ClampText text={r.what} lines={3} className="ar-what" />
                  {r.why && <ClampText text={r.why} lines={2} className="ar-why" />}
                </span>
              </li>
            ))}
          </ol>
          <Pagination list={pager} label="What it did" headingRef={heading} />
        </>
      )}
    </section>
  )
}
