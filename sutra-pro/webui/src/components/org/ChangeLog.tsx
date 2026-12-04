/** ChangeLog — the org chart's change log, newest first (ports chart_marks.logHtml). Each row reads
 *  "Change 12 · Added the Web team · 09:12 · for 'Coffee shop landing page'" and the status word when
 *  the change was not applied; clicking a row selects that change (the graph then marks what it did)
 *  and the selected row shows its reason. */
import type { ReactElement } from 'react'
import { changeLogRows, type ChartChangeOut } from '../../api/graph'

export function ChangeLog({
  changes,
  selectedSeq,
  onSelect,
}: {
  changes: ChartChangeOut[]
  /** null → follow the newest change. */
  selectedSeq: number | null
  onSelect: (seq: number) => void
}): ReactElement {
  const rows = changeLogRows(changes)
  const newest = rows.length ? rows[0].seq : null
  const active = selectedSeq ?? newest
  return (
    <div className="oclog" role="group" aria-label="Changes to the org chart">
      <h4 className="oclog-head">Change log</h4>
      {rows.length === 0 ? (
        <p className="oc-none">No changes yet.</p>
      ) : (
        rows.map((r) => {
          const on = r.seq === active
          return (
            <div
              key={r.seq}
              className={`chgrow dec-${r.decision || 'reuse'} st-${r.status || 'unknown'}${on ? ' sel' : ''}`}
              role="button"
              tabIndex={0}
              aria-pressed={on}
              onClick={() => onSelect(r.seq)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelect(r.seq)
                }
              }}
            >
              <span className="chg-line">
                <span className="chg-seq">Change {r.seq}</span>
                {r.summary && <span className="chg-sum"> · {r.summary}</span>}
                {r.clock && (
                  <time dateTime={r.at} title={r.at}>
                    {' '}
                    · {r.clock}
                  </time>
                )}
                {r.taskTitle && <span className="chg-task"> · for “{r.taskTitle}”</span>}
                {r.statusNote && <span className="chgstatus"> · {r.statusNote}</span>}
              </span>
              {on && r.reason && <div className="chgreason">{r.reason}</div>}
            </div>
          )
        })
      )}
    </div>
  )
}
