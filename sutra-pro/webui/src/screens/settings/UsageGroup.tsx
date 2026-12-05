import type { ReactElement } from 'react'
import type { Usage } from '../../api/types'
import { Group } from './parts'

function money(usd: number | null | undefined): string {
  if (usd == null) return '—'
  return `$${usd.toFixed(2)}`
}
function num(n: number | null | undefined): string {
  return n == null ? '—' : n.toLocaleString()
}

/** Usage & cost: four tiles (calls, spent, tokens in, tokens out) and the newest calls of the ledger, newest first, from
 *  GET /api/usage?newest=true (api/live.ts fetchUsage, which leaves the offline demo's rows out). The tiles count every call, so
 *  once there are more calls than rows the group says "Showing the newest N of TOTAL". `usage` is null while it loads or when the read
 *  failed (`failed` says which): a failed read is said, never filled in. */
export function UsageGroup({ usage, failed }: { usage: Usage | null; failed: boolean }): ReactElement {
  return (
    <Group id="usage" title="Usage & cost">
      <div className="set-tiles">
        <div className="set-tile">
          <div className="set-tile-n">{num(usage?.totals.calls)}</div>
          <div className="set-tile-l">calls</div>
        </div>
        <div className="set-tile">
          <div className="set-tile-n">{money(usage?.totals.usd)}</div>
          <div className="set-tile-l">spent</div>
        </div>
        <div className="set-tile">
          <div className="set-tile-n">{num(usage?.totals.tokensIn)}</div>
          <div className="set-tile-l">tokens in</div>
        </div>
        <div className="set-tile">
          <div className="set-tile-n">{num(usage?.totals.tokensOut)}</div>
          <div className="set-tile-l">tokens out</div>
        </div>
      </div>
      {failed ? (
        <div className="set-empty" role="alert">
          Usage could not be read right now.
        </div>
      ) : usage && usage.rows.length > 0 ? (
        <>
          <table className="set-table">
            <thead>
              <tr>
                <th>Provider</th>
                <th>Model</th>
                <th className="r">Cost</th>
                <th className="r">Tokens</th>
                <th className="r">Time</th>
              </tr>
            </thead>
            <tbody>
              {usage.rows.map((r, i) => (
                <tr key={i}>
                  <td>{r.provider ?? '—'}</td>
                  <td className="set-mono">{r.model ?? '—'}</td>
                  <td className="r">{money(r.usd)}</td>
                  <td className="r">{num((r.tokensIn ?? 0) + (r.tokensOut ?? 0))}</td>
                  <td className="r">{r.seconds != null ? `${r.seconds.toFixed(1)}s` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {usage.totals.calls > usage.rows.length && (
            <div className="set-empty sg-tight">
              Showing the newest {usage.rows.length.toLocaleString()} of {usage.totals.calls.toLocaleString()} calls.
            </div>
          )}
        </>
      ) : usage ? (
        <div className="set-empty">No calls yet. Usage appears here once your agents start working.</div>
      ) : (
        <div className="set-empty" role="status">
          Reading usage…
        </div>
      )}
    </Group>
  )
}
