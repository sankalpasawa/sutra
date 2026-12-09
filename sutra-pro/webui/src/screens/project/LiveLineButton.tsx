import { useEffect, useId, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { Avatar } from '../../components/ui/Avatar'
import { Icon } from '../../components/ui/Icon'
import { Pagination } from '../../components/ui/Pagination'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import type { DecisionRow } from './decisions'
import type { LiveLine } from './liveLine'
import './live-line.css'

/** The moments one page of the feed lists. */
export const DECISIONS_PER_PAGE = 12

/** What the feed holds: its rows, a read that is on its way, a read that failed, or no project to read (a team no plan has run in). */
export type DecisionsFeed =
  | { status: 'ready'; rows: DecisionRow[] }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'none' }

function Feed({ feed }: { feed: DecisionsFeed }): ReactElement {
  const rows = feed.status === 'ready' ? feed.rows : []
  const pager = usePagedList({ total: feed.status === 'ready' ? rows.length : null, defaultSize: DECISIONS_PER_PAGE, mode: 'state' })
  if (feed.status === 'loading') return <p className="ll-note">Reading what changed…</p>
  if (feed.status === 'error') return <p className="ll-note bad" role="alert">{feed.message}</p>
  if (feed.status === 'none') return <p className="ll-note">No plan has run in this project yet, so nothing has changed it.</p>
  if (rows.length === 0) return <p className="ll-note">Nothing has changed the project yet.</p>
  return (
    <>
      <ol className="ll-list">
        {pageSlice(rows, pager).map((r) => (
          <li key={r.seq} className="ll-row">
            <span className="ll-time">{r.time}</span>
            <Avatar initials={r.letter} color="var(--accent)" size={22} />
            <span className="ll-text">
              <b className="trunc">{r.who}</b>
              <span> · {r.text}</span>
            </span>
          </li>
        ))}
      </ol>
      <Pagination list={pager} label="Decisions" />
    </>
  )
}

/** The header's live line, which is also the control that opens "Decisions so far": a popover that lists only the moments that
 *  changed the project (decisions.ts), a page of 12 at a time. Closed until clicked; Escape or a click away closes it. `onOpen` runs
 *  each time it opens (the team page reads its feed then). */
export function LiveLineButton({ line, feed, onOpen }: { line: LiveLine; feed: DecisionsFeed; onOpen?: () => void }): ReactElement {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const id = useId()

  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent): void => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])

  return (
    <div className="ll" ref={root} onKeyDown={(e) => e.key === 'Escape' && open && (e.stopPropagation(), setOpen(false))}>
      <button
        type="button"
        className={`ll-btn ll-${line.kind}`}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        title="Decisions so far"
        onClick={() => {
          if (!open) onOpen?.()
          setOpen((o) => !o)
        }}
      >
        <i className="ll-dot" aria-hidden="true" />
        <span className="ll-line clamp-2" role="status">
          {line.text}
        </span>
        <Icon name="chevron" size={14} />
      </button>
      {open && (
        <section id={id} className="ll-pop" aria-label="Decisions so far">
          <h2 className="ll-title">Decisions so far</h2>
          <p className="ll-sub">Only the moments that change your project</p>
          <Feed feed={feed} />
        </section>
      )}
    </div>
  )
}
