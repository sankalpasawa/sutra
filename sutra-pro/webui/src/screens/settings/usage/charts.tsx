import type { ReactElement } from 'react'
import { moneyCell, moneyLimit } from '../../../lib/money'
import { scaleOf } from './usageWords'
import type { Column, Share } from './usageWords'

const callsWords = (n: number): string => `${n.toLocaleString('en-US')} ${n === 1 ? 'call' : 'calls'}`
const costWords = (usd: number | null, calls: number): string => (calls === 0 ? 'nothing' : usd === null ? 'no price' : moneyCell(usd))

/** What each day cost, one column a day. The same numbers stand in a list for a screen reader. */
export function Columns({ columns, label }: { columns: ReadonlyArray<Column>; label: string }): ReactElement {
  const lines = scaleOf(Math.max(0, ...columns.map((c) => c.usd ?? 0)))
  const top = lines[lines.length - 1]
  // with many days only every second or third name fits
  const every = Math.ceil(columns.length / 16)
  return (
    <figure className="us-chart" aria-label={label}>
      <div className="us-plot" aria-hidden="true">
        {lines.map((v) => (
          <div key={v} className="us-line" style={{ bottom: `${(100 * v) / top}%` }}>
            <span className="k-num">{v > 0 && v < 0.01 ? moneyCell(v) : moneyLimit(v)}</span>
          </div>
        ))}
        <div className="us-cols">
          {columns.map((c) => (
            <div key={c.key} className="us-col">
              {c.usd !== null && c.usd > 0 && <i style={{ height: `${(100 * c.usd) / top}%` }} />}
              <span className="us-tip">
                <b>{c.name}</b>, {costWords(c.usd, c.calls)}
                {c.calls > 0 && <span className="k-m">{callsWords(c.calls)}</span>}
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="us-names k-num" aria-hidden="true">
        {columns.map((c, i) => (
          <span key={c.key}>{i % every === 0 ? c.label : ''}</span>
        ))}
      </div>
      <ul className="sr-only">
        {columns
          .filter((c) => c.calls > 0)
          .map((c) => (
            <li key={c.key}>
              {c.name}: {costWords(c.usd, c.calls)}, {callsWords(c.calls)}
            </li>
          ))}
      </ul>
    </figure>
  )
}

/** Lying bars: who took how much, the dearest first. */
export function Bars({ rows, label }: { rows: ReadonlyArray<Share>; label: string }): ReactElement {
  const most = Math.max(0, ...rows.map((r) => r.usd ?? 0))
  return (
    <ul className="us-bars" aria-label={label}>
      {rows.map((r) => (
        <li key={r.key} title={r.also ?? callsWords(r.calls)}>
          <span className="k-ell">{r.name}</span>
          <span aria-hidden="true">{most > 0 && r.usd !== null && <i style={{ width: `${(100 * r.usd) / most}%` }} />}</span>
          <span className="k-num k-m">{costWords(r.usd, r.calls)}</span>
        </li>
      ))}
    </ul>
  )
}
