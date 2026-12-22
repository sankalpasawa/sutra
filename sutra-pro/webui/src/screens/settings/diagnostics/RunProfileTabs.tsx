import type { ReactElement, ReactNode } from 'react'
import { fetchRunDiagnostic } from '../../../api/diagnostics'
import type { ModelCall, RunCard, RunDiagnostic } from '../../../api/diagnostics'
import { Fold, LoadLine, Table, cap, fmtDate, fmtDur, fmtM, fmtN, fmtTime, fmtUsd, useLoad } from './parts'

/** The profiling tabs of one run's summary: Time profile, Tokens & calls, Agents & parallelism, Compare runs, Optimisation. Visual first
 *  (big numbers and bars), tables in "Show details" folds. Charts are plain React boxes; every number is read from the run record, and a
 *  value it did not record reads "—". */

type Go = (tab: string) => void
const S = ['var(--dg-s1)', 'var(--dg-s2)', 'var(--dg-s3)', 'var(--dg-s4)', 'var(--dg-s5)', 'var(--dg-s6)']
/** Agents and builders get colours of their own: builders (W-*) blue, agents from the rest, a failed call red. */
const BUILDER = 'var(--dg-s1)'
const AG = ['var(--dg-s3)', 'var(--dg-s2)', 'var(--dg-s4)', 'var(--muted-2)']
const ms = (iso: string | null | undefined): number => (iso ? Date.parse(iso) : NaN)
const pct = (v: number | null | undefined, t: number | null | undefined): number | null => (v != null && t ? Math.round((v / t) * 100) : null)
const isBuilder = (fn: string | null): boolean => !!fn && /^W-\d+[a-z]?$/.test(fn)
const agentOf = (c: ModelCall): string => c.fn ?? 'not recorded'
const sum = (xs: (number | null | undefined)[]): number | null => {
  const v = xs.filter((x): x is number => x != null)
  return v.length ? v.reduce((a, b) => a + b, 0) : null
}

/* ------------------------------------------------------------------ building blocks */
function Head({ title, sub }: { title: ReactNode; sub?: ReactNode }): ReactElement {
  return (
    <section className="dg-pv-head">
      <h2>{title}</h2>
      {sub && <p>{sub}</p>}
    </section>
  )
}
function Panel({ title, sub, children, className }: { title: ReactNode; sub?: ReactNode; children: ReactNode; className?: string }): ReactElement {
  return (
    <section className={`dg-pv-panel${className ? ' ' + className : ''}`}>
      <h3>{title}</h3>
      {sub && <p className="dg-pv-sub">{sub}</p>}
      {children}
    </section>
  )
}
function Tile({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'ok' | 'warn' | 'bad' }): ReactElement {
  return (
    <article className={`dg-pv-tile${tone ? ' t-' + tone : ''}`}>
      <small>{label}</small>
      <b>{value}</b>
      {sub && <em>{sub}</em>}
    </article>
  )
}
type BarRow = {
  label: string
  sub?: string
  segs: [number, string, string?][]
  text: ReactNode
  onClick?: () => void
}
function Bars({ rows, empty = 'Nothing recorded.' }: { rows: BarRow[]; empty?: string }): ReactElement {
  const max = Math.max(1e-9, ...rows.map((r) => r.segs.reduce((a, s) => a + s[0], 0)))
  if (!rows.length) return <p className="dg-small dg-muted">{empty}</p>
  return (
    <div className="dg-pv-bars">
      {rows.map((r, i) => (
        <div className="dg-pv-bar" key={i}>
          <span className="dg-pv-bl">
            <b title={r.label}>{r.label}</b>
            {r.sub && <small title={r.sub}>{r.sub}</small>}
          </span>
          <span className="dg-pv-bt">
            {r.segs.map(([v, color, tip], j) => (
              <i key={j} title={tip} style={{ width: `${(v / max) * 100}%`, background: color }} />
            ))}
          </span>
          <span className="dg-pv-bv">{r.text}</span>
        </div>
      ))}
    </div>
  )
}
function Donut({ segs, centre, sub, fmt }: { segs: [string, number, string][]; centre: string; sub: string; fmt: (v: number) => string }): ReactElement {
  const total = segs.reduce((a, s) => a + s[1], 0)
  let at = 0
  const stops = total
    ? segs.map(([, v, c]) => {
        const from = (at / total) * 360
        at += v
        return `${c} ${from}deg ${(at / total) * 360}deg`
      })
    : ['var(--surface-2) 0deg 360deg']
  return (
    <div className="dg-pv-donut">
      <div className="dg-pv-ring" style={{ background: `conic-gradient(${stops.join(', ')})` }} role="img" aria-label={`${centre} ${sub}`}>
        <span>
          <b>{centre}</b>
          <small>{sub}</small>
        </span>
      </div>
      <ul>
        {segs.map(([l, v, c]) => (
          <li key={l}>
            <i style={{ background: c }} />
            <span>{l}</span>
            <b>
              {fmt(v)} <small className="dg-muted">{pct(v, total) ?? 0}%</small>
            </b>
          </li>
        ))}
      </ul>
    </div>
  )
}
function Key({ items }: { items: [string, string][] }): ReactElement {
  return (
    <div className="dg-pv-key">
      {items.map(([c, l]) => (
        <span key={l}>
          <i style={{ background: c }} />
          {l}
        </span>
      ))}
    </div>
  )
}
function More({ summary, children }: { summary: string; children: () => ReactNode }): ReactElement {
  return (
    <Fold className="dg-pv-more" summary={summary}>
      {() => <div>{children()}</div>}
    </Fold>
  )
}
/** Lanes of time intervals over one window [t0, t1] (ms). */
function Lanes({
  rows,
  t0,
  t1,
}: {
  rows: {
    label: string
    title?: string
    bars: { s: number; e: number; color: string; tip: string }[]
  }[]
  t0: number
  t1: number
}): ReactElement {
  const span = Math.max(1, t1 - t0)
  const x = (m: number) => Math.min(100, Math.max(0, ((m - t0) / span) * 100))
  return (
    <div className="dg-pv-lanes">
      <div className="dg-pv-axis">
        <span>{fmtTime(new Date(t0).toISOString())}</span>
        <span>{fmtTime(new Date(t0 + span / 2).toISOString())}</span>
        <span>{fmtTime(new Date(t1).toISOString())}</span>
      </div>
      {rows.map((r) => (
        <div className="dg-pv-lane" key={r.label}>
          <span title={r.title ?? r.label}>{r.label}</span>
          <span className="dg-pv-track">
            {r.bars.map((b, i) => (
              <i
                key={i}
                title={b.tip}
                style={{
                  left: `${x(b.s)}%`,
                  width: `${Math.max(0.3, x(b.e) - x(b.s))}%`,
                  background: b.color,
                }}
              />
            ))}
          </span>
        </div>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ shared derived data */
function callIntervals(d: RunDiagnostic) {
  return d.model_calls
    .filter((c) => c.at && c.seconds != null)
    .map((c) => ({ c, e: ms(c.at), s: ms(c.at) - (c.seconds ?? 0) * 1000 }))
    .filter((x) => Number.isFinite(x.s))
}
function maxConcurrent(iv: { s: number; e: number }[]): number {
  const pts = iv
    .flatMap((x) => [
      [x.s, 1],
      [x.e, -1],
    ])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
  let n = 0
  let best = 0
  for (const [, k] of pts) {
    n += k
    best = Math.max(best, n)
  }
  return best
}
function union(iv: { s: number; e: number }[]): number {
  const xs = [...iv].sort((a, b) => a.s - b.s)
  let total = 0
  let cs = -Infinity
  let ce = -Infinity
  for (const x of xs) {
    if (x.s > ce) {
      if (ce > cs) total += ce - cs
      cs = x.s
      ce = x.e
    } else ce = Math.max(ce, x.e)
  }
  if (ce > cs) total += ce - cs
  return total / 1000
}
function runWindow(d: RunDiagnostic): [number, number] {
  const iv = callIntervals(d)
  const wt = Object.values(d.workflow_times)
  const starts = [ms(d.run.started), ...iv.map((x) => x.s), ...wt.map((w) => ms(w.registered))].filter(Number.isFinite)
  const ends = [ms(d.run.ended), ...iv.map((x) => x.e), ...wt.map((w) => ms(w.end))].filter(Number.isFinite)
  return [Math.min(...starts), Math.max(...ends)]
}

/* ------------------------------------------------------------------ Time profile */
export function TimeTab({ d }: { d: RunDiagnostic }): ReactElement {
  const t = d.totals
  const wall = t.wall_seconds
  const segs: [string, number, string][] = d.stages.filter((s) => (s.seconds ?? 0) > 0).map((s, i) => [s.label, s.seconds ?? 0, S[i % S.length]])
  const model = segs.reduce((a, s) => a + s[1], 0)
  if (wall != null && wall > model) segs.push(['Outside model calls', wall - model, 'var(--line-2)'])
  segs.sort((a, b) => b[1] - a[1])
  const top = segs[0]
  const wfs = d.workflows.map((w) => ({ w, t: d.workflow_times[w.id] })).filter((x) => x.t)
  const started = wfs.filter((x) => x.t.start)
  const longest = [...started].sort((a, b) => (b.t.duration_s ?? 0) - (a.t.duration_s ?? 0))[0]
  const firstStart = Math.min(...started.map((x) => ms(x.t.start)))
  const lastEnd = Math.max(...started.map((x) => ms(x.t.end)).filter(Number.isFinite))
  const span = Number.isFinite(firstStart) && Number.isFinite(lastEnd) && lastEnd > firstStart ? (lastEnd - firstStart) / 1000 : null
  const slow = [...started]
    .sort((a, b) => (b.t.duration_s ?? 0) + (b.t.wait_before_start_s ?? 0) - ((a.t.duration_s ?? 0) + (a.t.wait_before_start_s ?? 0)))
    .slice(0, 8)
  const [t0, t1] = runWindow(d)
  return (
    <>
      <Head
        title={
          <>
            This run took <span className="dg-pv-hl">{fmtDur(wall)}</span>
          </>
        }
        sub={
          <>
            {fmtTime(d.run.started)} → {fmtTime(d.run.ended)}
            {top && wall ? (
              <>
                {' '}
                · most of it went to <b>{top[0].toLowerCase()}</b> (
                {pct(
                  top[1],
                  segs.reduce((a, s) => a + s[1], 0),
                )}
                %)
              </>
            ) : null}
          </>
        }
      />
      <div className="dg-pv-tiles six">
        <Tile label="Work span" sub="first start → last finish" value={fmtDur(span)} />
        <Tile label="Builders' AI time" value={fmtDur(sum(started.map((x) => x.t.model_seconds)))} tone="ok" />
        <Tile label="Waiting to start" value={fmtDur(sum(started.map((x) => x.t.wait_before_start_s)))} tone="warn" sub="waits overlap" />
        <Tile label="Longest item" value={longest ? fmtDur(longest.t.duration_s) : '—'} sub={longest ? `${longest.w.id} · ${longest.w.name}` : undefined} />
        <Tile label="Checks" value={fmtDur(t.checks_seconds)} />
        <Tile label="Waiting for you" value={fmtDur(t.requester_wait_seconds)} />
      </div>
      <div className="dg-pv-two">
        <Panel
          title="Where the time went"
          sub={model > (wall ?? Infinity) ? 'Model calls overlapped (builders in parallel), so the parts add up to more than the run time.' : undefined}
        >
          <Donut segs={segs} centre={fmtDur(wall)} sub="total" fmt={fmtDur} />
        </Panel>
        <Panel title="Slowest work items · waiting vs working">
          <Bars
            rows={slow.map((x) => ({
              label: x.w.id,
              sub: x.w.name,
              segs: [
                [x.t.wait_before_start_s ?? 0, 'var(--dg-s4)', `Waiting ${fmtDur(x.t.wait_before_start_s)}`],
                [x.t.duration_s ?? 0, 'var(--dg-s1)', `Working ${fmtDur(x.t.duration_s)}`],
              ],
              text: (
                <>
                  {fmtDur(x.t.duration_s)} <small>+{fmtDur(x.t.wait_before_start_s)} waiting</small>
                </>
              ),
            }))}
            empty="No work item started."
          />
          <Key
            items={[
              ['var(--dg-s4)', 'Waiting before it started'],
              ['var(--dg-s1)', 'Running (start → first finished state)'],
            ]}
          />
        </Panel>
      </div>
      {Number.isFinite(t0) && Number.isFinite(t1) && wfs.length > 0 && (
        <Panel title="Timeline" sub="Hover a bar for its times.">
          <Lanes
            t0={t0}
            t1={t1}
            rows={[...wfs]
              .sort((a, b) => (ms(a.t.start) || 9e15) - (ms(b.t.start) || 9e15))
              .map((x) => ({
                label: x.w.id,
                title: x.w.name,
                bars: [
                  ...(x.t.registered && x.t.start
                    ? [
                        {
                          s: ms(x.t.registered),
                          e: ms(x.t.start),
                          color: 'var(--dg-s4)',
                          tip: `${x.w.id} waiting ${fmtDur(x.t.wait_before_start_s)}`,
                        },
                      ]
                    : []),
                  ...(x.t.start
                    ? [
                        {
                          s: ms(x.t.start),
                          e: Number.isFinite(ms(x.t.end)) ? ms(x.t.end) : t1,
                          color: 'var(--dg-s1)',
                          tip: `${x.w.id} · ${x.w.name}\n${fmtTime(x.t.start)} → ${fmtTime(x.t.end)}`,
                        },
                      ]
                    : x.t.registered
                      ? [
                          {
                            s: ms(x.t.registered),
                            e: t1,
                            color: 'var(--red-bg)',
                            tip: `${x.w.id} never started (${x.w.status ?? 'not recorded'})`,
                          },
                        ]
                      : []),
                ],
              }))}
          />
          <Key
            items={[
              ['var(--dg-s4)', 'Waiting'],
              ['var(--dg-s1)', 'Running'],
              ['var(--red-bg)', 'Never started'],
            ]}
          />
        </Panel>
      )}
      {d.timing.by_step.length > 0 && (
        <Panel title="Time by run step (timing record)">
          <Bars
            rows={[...d.timing.by_step]
              .sort((a, b) => (b.seconds ?? 0) - (a.seconds ?? 0))
              .slice(0, 12)
              .map((s) => ({
                label: s.name ?? '—',
                sub: `${s.calls ?? 0} call(s)`,
                segs: [[s.seconds ?? 0, 'var(--dg-s1)']],
                text: fmtDur(s.seconds ?? null),
              }))}
          />
        </Panel>
      )}
      <More summary="Show details: every work item, how time is measured">
        {() => (
          <>
            <Table
              wide
              head={
                <tr>
                  <th>Work item</th>
                  <th>Status</th>
                  <th className="n">Registered</th>
                  <th className="n">Start</th>
                  <th className="n">End</th>
                  <th className="n">Running</th>
                  <th className="n">AI time</th>
                  <th className="n">Waited</th>
                  <th className="n">Tokens</th>
                  <th className="n">Cost</th>
                </tr>
              }
            >
              {wfs.map(({ w, t: x }) => (
                <tr key={w.id}>
                  <td>
                    <b>{w.id}</b> <span className="dg-small dg-muted">{w.name}</span>
                  </td>
                  <td>{w.status ?? '—'}</td>
                  <td className="n">{fmtTime(x.registered)}</td>
                  <td className="n">{x.start ? fmtTime(x.start) : 'did not start'}</td>
                  <td className="n">{fmtTime(x.end)}</td>
                  <td className="n">{fmtDur(x.duration_s)}</td>
                  <td className="n">{fmtDur(x.model_seconds)}</td>
                  <td className="n">{fmtDur(x.wait_before_start_s)}</td>
                  <td className="n">{fmtM(w.tokens_in != null || w.tokens_out != null ? (w.tokens_in ?? 0) + (w.tokens_out ?? 0) : null)}</td>
                  <td className="n">{fmtUsd(w.usd)}</td>
                </tr>
              ))}
            </Table>
            <ul className="dg-small dg-muted">
              <li>Start is a work item’s first “running” step event, end its first finished state after that (done, filed, fault, left open).</li>
              <li>Waiting is from the first step event that names it to its start: it includes waiting for earlier work and waiting in line.</li>
              <li>AI time adds the seconds of its finished model calls.</li>
            </ul>
          </>
        )}
      </More>
    </>
  )
}

/* ------------------------------------------------------------------ Tokens & calls */
type Group = {
  key: string
  calls: number
  tin: number | null
  tout: number | null
  usd: number | null
}
function groupBy(calls: ModelCall[], key: (c: ModelCall) => string): Group[] {
  const by = new Map<string, Group>()
  for (const c of calls) {
    const k = key(c)
    const g = by.get(k) ?? {
      key: k,
      calls: 0,
      tin: null,
      tout: null,
      usd: null,
    }
    g.calls += 1
    if (c.ok) {
      if (c.tokens_in != null) g.tin = (g.tin ?? 0) + c.tokens_in
      if (c.tokens_out != null) g.tout = (g.tout ?? 0) + c.tokens_out
      if (c.usd != null) g.usd = (g.usd ?? 0) + c.usd
    }
    by.set(k, g)
  }
  return [...by.values()]
}
const tot = (g: Group) => (g.tin ?? 0) + (g.tout ?? 0)
function topN(groups: Group[], f: (g: Group) => number, n: number): Group[] {
  const s = [...groups].sort((a, b) => f(b) - f(a))
  const head = s.slice(0, n)
  const rest = s.slice(n)
  if (rest.length)
    head.push({
      key: `${rest.length} others`,
      calls: rest.reduce((a, g) => a + g.calls, 0),
      tin: sum(rest.map((g) => g.tin)),
      tout: sum(rest.map((g) => g.tout)),
      usd: sum(rest.map((g) => g.usd)),
    })
  return head
}

export function TokensTab({ d }: { d: RunDiagnostic }): ReactElement {
  const t = d.totals
  const total = t.tokens_in != null || t.tokens_out != null ? (t.tokens_in ?? 0) + (t.tokens_out ?? 0) : null
  const agents = groupBy(d.model_calls, agentOf)
  const byWf = groupBy(
    d.model_calls.filter((c) => isBuilder(c.fn)),
    agentOf,
  )
  const big = [...d.model_calls]
    .filter((c) => c.ok)
    .sort((a, b) => (b.tokens_in ?? 0) + (b.tokens_out ?? 0) - ((a.tokens_in ?? 0) + (a.tokens_out ?? 0)))
    .slice(0, 6)
  const color = (k: string, i: number) => (k.endsWith('others') ? 'var(--line-2)' : isBuilder(k) ? BUILDER : AG[i % AG.length])
  return (
    <>
      <Head
        title={
          <>
            <span className="dg-pv-hl">{fmtM(total)}</span> tokens · <span className="dg-pv-hl">{fmtUsd(t.usd)}</span>
          </>
        }
        sub={`${d.model_calls.length} AI calls (${t.calls_incomplete} did not finish) · ${pct(t.tokens_in, total) ?? '—'}% of the tokens were text read, ${pct(t.tokens_out, total) ?? '—'}% text written`}
      />
      <div className="dg-pv-tiles four">
        <Tile
          label="Read (input)"
          value={fmtM(t.tokens_in)}
          sub={
            <span className="dg-pv-meter">
              <i
                style={{
                  width: `${pct(t.tokens_in, total) ?? 0}%`,
                  background: 'var(--dg-s1)',
                }}
              />
            </span>
          }
        />
        <Tile
          label="Written (output)"
          value={fmtM(t.tokens_out)}
          sub={
            <span className="dg-pv-meter">
              <i
                style={{
                  width: `${pct(t.tokens_out, total) ?? 0}%`,
                  background: 'var(--dg-s2)',
                }}
              />
            </span>
          }
        />
        <Tile label="AI calls" value={d.model_calls.length} sub={`${t.calls_incomplete} did not finish`} tone={t.calls_incomplete ? 'warn' : undefined} />
        <Tile
          label="Recorded cost"
          value={fmtUsd(t.usd)}
          sub={d.budget.usd_limit != null ? `${pct(t.usd, d.budget.usd_limit) ?? '—'}% of ${fmtUsd(d.budget.usd_limit)} cap` : undefined}
        />
      </div>
      <div className="dg-pv-two">
        <Panel title="Who used the tokens">
          <Bars
            rows={topN(agents, tot, 7).map((g, i) => ({
              label: g.key,
              segs: [[tot(g), color(g.key, i)]],
              text: (
                <>
                  {fmtM(tot(g))} <small>{pct(tot(g), total) ?? 0}%</small>
                </>
              ),
            }))}
          />
        </Panel>
        <Panel title="Who cost the most">
          <Bars
            rows={topN(agents, (g) => g.usd ?? 0, 7).map((g, i) => ({
              label: g.key,
              segs: [[g.usd ?? 0, color(g.key, i)]],
              text: (
                <>
                  {fmtUsd(g.usd)} <small>{pct(g.usd, t.usd) ?? 0}%</small>
                </>
              ),
            }))}
          />
        </Panel>
      </div>
      <div className="dg-pv-two">
        <Panel title="Cost by AI model">
          <Donut
            segs={d.models.filter((m) => (m.usd ?? 0) > 0).map((m, i) => [m.model, m.usd ?? 0, S[i % S.length]])}
            centre={fmtUsd(t.usd)}
            sub="recorded"
            fmt={(v) => fmtUsd(v)}
          />
        </Panel>
        <Panel title="Biggest single calls">
          <Bars
            rows={big.map((c, i) => ({
              label: agentOf(c),
              sub: `call ${c.n} · ${c.model ?? 'model not recorded'}`,
              segs: [[(c.tokens_in ?? 0) + (c.tokens_out ?? 0), color(agentOf(c), i)]],
              text: fmtM((c.tokens_in ?? 0) + (c.tokens_out ?? 0)),
            }))}
          />
        </Panel>
      </div>
      <More summary="Show details: by agent, by work item, and every call">
        {() => (
          <>
            {[
              ['Agent', agents],
              ['Work item', byWf],
            ].map(([label, groups]) => (
              <Table
                key={label as string}
                head={
                  <tr>
                    <th>{label as string}</th>
                    <th className="n">Calls</th>
                    <th className="n">Input</th>
                    <th className="n">Output</th>
                    <th className="n">Total</th>
                    <th className="n">Cost</th>
                  </tr>
                }
              >
                {(groups as Group[]).map((g) => (
                  <tr key={g.key}>
                    <td>
                      <b>{g.key}</b>
                    </td>
                    <td className="n">{g.calls}</td>
                    <td className="n">{fmtN(g.tin)}</td>
                    <td className="n">{fmtN(g.tout)}</td>
                    <td className="n">{fmtN(tot(g))}</td>
                    <td className="n">{fmtUsd(g.usd)}</td>
                  </tr>
                ))}
              </Table>
            ))}
            <Table
              wide
              head={
                <tr>
                  <th>#</th>
                  <th>Agent</th>
                  <th>Model</th>
                  <th className="n">End</th>
                  <th className="n">Seconds</th>
                  <th className="n">Input</th>
                  <th className="n">Output</th>
                  <th className="n">Cost</th>
                  <th>Status</th>
                </tr>
              }
            >
              {d.model_calls.map((c) => (
                <tr key={c.n}>
                  <td className="dg-mono">{c.n}</td>
                  <td>
                    <b>{agentOf(c)}</b> <span className="dg-small dg-muted">{c.purpose ?? ''}</span>
                  </td>
                  <td className="dg-mono">{c.model ?? '—'}</td>
                  <td className="n">{fmtTime(c.at)}</td>
                  <td className="n">{c.seconds == null ? '—' : c.seconds.toFixed(1)}</td>
                  <td className="n">{fmtN(c.tokens_in)}</td>
                  <td className="n">{fmtN(c.tokens_out)}</td>
                  <td className="n">{fmtUsd(c.usd, 4)}</td>
                  <td>{c.ok ? 'Finished' : 'Did not finish'}</td>
                </tr>
              ))}
            </Table>
            <p className="dg-small dg-muted">Cache-read and cache-write tokens are not in the run’s usage events, so they are not shown (not zero).</p>
          </>
        )}
      </More>
    </>
  )
}

/* ------------------------------------------------------------------ Agents & parallelism */
export function AgentsTab({ d }: { d: RunDiagnostic }): ReactElement {
  const iv = callIntervals(d)
  const builders = iv.filter((x) => isBuilder(x.c.fn))
  const peak = maxConcurrent(builders)
  const byAgent = new Map<string, typeof iv>()
  for (const x of iv) byAgent.set(agentOf(x.c), [...(byAgent.get(agentOf(x.c)) ?? []), x])
  const agents = [...byAgent.entries()].map(([k, xs]) => ({
    key: k,
    xs,
    calls: xs.length,
    first: Math.min(...xs.map((x) => x.s)),
    last: Math.max(...xs.map((x) => x.e)),
    active: union(xs),
    usd: sum(xs.map((x) => (x.c.ok ? x.c.usd : null))),
  }))
  agents.sort((a, b) => a.first - b.first)
  const [t0, t1] = runWindow(d)
  const links = Object.entries(d.links)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
  const stuck = d.workflows.filter((w) => ['held', 'blocked', 'registered', 'failed'].includes(w.status ?? ''))
  const colorOf = (k: string): string => (isBuilder(k) ? BUILDER : 'var(--dg-s3)')
  return (
    <>
      <Head
        title={
          peak <= 1 ? (
            <>
              Builders ran <span className="dg-pv-hl">one at a time</span>
            </>
          ) : (
            <>
              Up to <span className="dg-pv-hl">{peak}</span> builders ran together
            </>
          )
        }
        sub={`${agents.length} agents made model calls. This shows when each worked and when work waited, not whether an agent was needed.`}
      />
      <div className="dg-pv-tiles four">
        <Tile label="Most builders at once" value={builders.length ? peak : '—'} />
        <Tile label="Agents with model calls" value={agents.length} />
        <Tile label="Work items held or not run" value={stuck.length} tone={stuck.length ? 'warn' : undefined} />
        <Tile label="Hand-offs recorded" value={Object.values(d.links).reduce((a, b) => a + b, 0) || '—'} />
      </div>
      {Number.isFinite(t0) && Number.isFinite(t1) && agents.length > 0 && (
        <Panel title="Who was working when" sub="Each bar is one model call, from its start to its end.">
          <Lanes
            t0={t0}
            t1={t1}
            rows={agents.map((a) => ({
              label: a.key,
              bars: a.xs.map((x) => ({
                s: x.s,
                e: x.e,
                color: x.c.ok ? colorOf(a.key) : 'var(--red)',
                tip: `${a.key} · call ${x.c.n} · ${fmtDur(x.c.seconds)}${x.c.ok ? '' : ' · did not finish'}`,
              })),
            }))}
          />
          <Key
            items={[
              ['var(--dg-s3)', 'Agents'],
              [BUILDER, 'Builders (W-*)'],
              ['var(--red)', 'Call did not finish'],
            ]}
          />
        </Panel>
      )}
      <div className="dg-pv-two">
        <Panel title="Most frequent hand-offs">
          {links.length ? (
            <div className="dg-pv-flows">
              {links.map(([k, n]) => {
                const [f, to] = k.split('->')
                return (
                  <div className="dg-pv-flow" key={k}>
                    <span>{f === 'W' ? 'Builders' : cap(f)}</span>
                    <i>→</i>
                    <span>{to === 'W' ? 'Builders' : cap(to)}</span>
                    <b>×{n}</b>
                  </div>
                )
              })}
            </div>
          ) : (
            <p className="dg-small dg-muted">No hand-off counts are recorded.</p>
          )}
        </Panel>
        <Panel title="Stuck work">
          {stuck.length ? (
            stuck.map((w) => (
              <div className="dg-pv-stuck" key={w.id}>
                <b>{w.id}</b>
                <span>{w.name}</span>
                <small>
                  {w.status}
                  {w.dependencies.length ? ` · needs ${w.dependencies.join(', ')}` : ''}
                </small>
              </div>
            ))
          ) : (
            <p className="dg-small dg-muted">Nothing stuck.</p>
          )}
        </Panel>
      </div>
      <More summary="Show details: every agent">
        {() => (
          <Table
            head={
              <tr>
                <th>Agent</th>
                <th className="n">Calls</th>
                <th className="n">First</th>
                <th className="n">Last</th>
                <th className="n">Active</th>
                <th className="n">Cost</th>
              </tr>
            }
          >
            {agents.map((a) => (
              <tr key={a.key}>
                <td>
                  <b>{a.key}</b>
                </td>
                <td className="n">{a.calls}</td>
                <td className="n">{fmtTime(new Date(a.first).toISOString())}</td>
                <td className="n">{fmtTime(new Date(a.last).toISOString())}</td>
                <td className="n">{fmtDur(a.active)}</td>
                <td className="n">{fmtUsd(a.usd)}</td>
              </tr>
            ))}
          </Table>
        )}
      </More>
    </>
  )
}

/* ------------------------------------------------------------------ Compare runs */
type Row = {
  label: string
  a: number | null
  b: number | null
  fmt: (v: number | null) => string
  lowerIsBetter: boolean
}
function metricsOf(d: RunDiagnostic): Omit<Row, 'b'>[] {
  const t = d.totals
  const tokens = t.tokens_in != null || t.tokens_out != null ? (t.tokens_in ?? 0) + (t.tokens_out ?? 0) : null
  return [
    { label: 'Time', a: t.wall_seconds, fmt: fmtDur, lowerIsBetter: true },
    { label: 'Tokens', a: tokens, fmt: fmtM, lowerIsBetter: true },
    { label: 'Cost', a: t.usd, fmt: (v) => fmtUsd(v), lowerIsBetter: true },
    {
      label: 'AI calls',
      a: d.model_calls.length,
      fmt: fmtN,
      lowerIsBetter: true,
    },
    {
      label: 'Calls that did not finish',
      a: t.calls_incomplete,
      fmt: fmtN,
      lowerIsBetter: true,
    },
    {
      label: 'Work items done',
      a: d.workflows.filter((w) => w.status === 'done').length,
      fmt: fmtN,
      lowerIsBetter: false,
    },
    {
      label: 'Retries',
      a: sum(d.workflows.map((w) => w.retries)),
      fmt: fmtN,
      lowerIsBetter: true,
    },
    {
      label: 'Open issues',
      a: d.findings.filter((f) => f.status === 'Needs attention').length,
      fmt: fmtN,
      lowerIsBetter: true,
    },
  ]
}

export function CompareTab({
  d,
  runs,
  other,
  setOther,
}: {
  d: RunDiagnostic
  runs: RunCard[]
  other: string | null
  setOther: (id: string) => void
}): ReactElement {
  const choices = runs.filter((r) => r.task_id !== d.run.task_id)
  const otherId =
    other && choices.some((r) => r.task_id === other) ? other : ((choices.find((r) => r.team_id === d.run.team_id) ?? choices[0])?.task_id ?? null)
  const loaded = useLoad(otherId, fetchRunDiagnostic)
  const label = (r: RunCard) => `${r.team} · ${fmtDate(r.started_at ?? r.created_at)} · ${r.run_id ?? r.task_id}`
  const picker = (
    <span className="dg-pv-sel">
      After{' '}
      <select value={otherId ?? ''} onChange={(e) => setOther(e.target.value)} aria-label="Run to compare with">
        {choices.map((r) => (
          <option key={r.task_id} value={r.task_id}>
            {label(r)}
          </option>
        ))}
      </select>
    </span>
  )
  if (!otherId)
    return (
      <Head title="Did a change make Sutra faster or cheaper?" sub="Only one run is recorded on this computer, so there is nothing to compare it with yet." />
    )
  const b = loaded.state.status === 'ready' ? loaded.state.data : null
  const rowsA = metricsOf(d)
  const rowsB = b ? metricsOf(b) : []
  const rows: Row[] = rowsA.map((r, i) => ({ ...r, b: rowsB[i]?.a ?? null }))
  return (
    <>
      <Head
        title="Before and after"
        sub={
          <>
            <span className="dg-pv-sel">Before: this run ({d.run.run_id ?? d.run.task_id})</span> {picker}
          </>
        }
      />
      <LoadLine state={loaded.state} what="the run to compare" onRetry={loaded.reload} />
      {b && (
        <>
          {b.run.team_id !== d.run.team_id && (
            <div className="dg-pv-banner">
              <b>Different project.</b> Differences may come from the work asked, not from a change to Sutra.
            </div>
          )}
          <div className="dg-pv-tiles four">
            {rows.slice(0, 4).map((r) => {
              const diff = r.a != null && r.b != null ? r.b - r.a : null
              const better = diff == null || diff === 0 ? undefined : diff < 0 === r.lowerIsBetter ? 'ok' : 'bad'
              return (
                <Tile
                  key={r.label}
                  label={r.label}
                  value={diff == null ? '—' : `${diff > 0 ? '+' : diff < 0 ? '−' : ''}${r.fmt(Math.abs(diff))}`}
                  sub={pct(diff, r.a) != null ? `${(pct(diff, r.a) ?? 0) > 0 ? '+' : ''}${pct(diff, r.a)}%` : 'not comparable'}
                  tone={better}
                />
              )
            })}
          </div>
          <Panel title="Side by side">
            <div className="dg-pv-pairs">
              {rows.map((r) => {
                const max = Math.max(r.a ?? 0, r.b ?? 0) || 1
                return (
                  <div className="dg-pv-pair" key={r.label}>
                    <span className="dg-pv-bl">
                      <b>{r.label}</b>
                    </span>
                    <span className="dg-pv-pb">
                      <span>
                        <i
                          style={{
                            width: `${((r.a ?? 0) / max) * 100}%`,
                            background: 'var(--muted-2)',
                          }}
                        />
                        <em>{r.a == null ? 'no data' : r.fmt(r.a)}</em>
                      </span>
                      <span>
                        <i
                          style={{
                            width: `${((r.b ?? 0) / max) * 100}%`,
                            background: 'var(--dg-s1)',
                          }}
                        />
                        <em>{r.b == null ? 'no data' : r.fmt(r.b)}</em>
                      </span>
                    </span>
                    <span className="dg-small">
                      {r.a != null && r.b != null ? (r.b === r.a ? 'same' : r.b < r.a === r.lowerIsBetter ? 'better' : 'worse') : '—'}
                    </span>
                  </div>
                )
              })}
            </div>
            <Key
              items={[
                ['var(--muted-2)', 'Before (this run)'],
                ['var(--dg-s1)', 'After (the chosen run)'],
              ]}
            />
          </Panel>
        </>
      )}
    </>
  )
}

/* ------------------------------------------------------------------ Optimisation */
type Insight = {
  id: string
  kind: string
  issue: string
  confirmed: boolean
  time?: number | null
  tokens?: number | null
  cost?: number | null
  evidence: string[]
  tryThis: string
}

function insights(d: RunDiagnostic): Insight[] {
  const out: Insight[] = []
  const calls = d.model_calls
  const retried = d.workflows.filter((w) => (w.retries ?? 0) > 0)
  if (retried.length) {
    const extra = retried.flatMap((w) => calls.filter((c) => c.fn === w.id || c.step === w.id).slice(1))
    out.push({
      id: 'retries',
      kind: 'Repeated attempts',
      issue: `${retried.length} work item(s) needed more than one try.`,
      confirmed: true,
      time: sum(extra.map((c) => c.seconds)),
      tokens: sum(extra.map((c) => (c.tokens_in ?? 0) + (c.tokens_out ?? 0))),
      cost: sum(extra.map((c) => c.usd)),
      evidence: retried.map((w) => `${w.id} ${w.name}: ${w.retries} retr${w.retries === 1 ? 'y' : 'ies'}, ${w.calls} call(s)`),
      tryThis: 'Make the work item’s checks and instructions clearer so the first attempt passes; look at what the failed attempt’s check said.',
    })
  }
  const bad = calls.filter((c) => !c.ok)
  if (bad.length)
    out.push({
      id: 'incomplete',
      kind: 'Calls that did not finish',
      issue: `${bad.length} AI call(s) stopped before finishing.`,
      confirmed: true,
      time: sum(bad.map((c) => c.seconds)),
      evidence: bad.slice(0, 10).map((c) => `call ${c.n} · ${agentOf(c)} · ${c.model ?? 'model not recorded'}${c.detail ? ' · ' + c.detail : ''}`),
      tryThis: 'Check the provider limits and time-outs for these calls; a smaller request or a backup model can avoid the lost time.',
    })
  const off = d.workflows.filter((w) => w.off_plan_models.length)
  if (off.length) {
    const offCalls = off.flatMap((w) =>
      calls.filter((c) => (c.fn === w.id || c.step === w.id) && c.model && w.off_plan_models.some((f) => (c.model ?? '').toLowerCase().includes(f))),
    )
    out.push({
      id: 'off-plan',
      kind: 'Work on a different model than planned',
      issue: `${off.length} work item(s) ran on a model they did not plan.`,
      confirmed: true,
      cost: sum(offCalls.map((c) => c.usd)),
      tokens: sum(offCalls.map((c) => (c.tokens_in ?? 0) + (c.tokens_out ?? 0))),
      evidence: off.map((w) => `${w.id}: planned ${w.planned_model}, used ${w.models_used.join(', ')}`),
      tryThis: 'Check whether the planned model was unavailable (a backup) or the plan picked a model too small for the job.',
    })
  }
  const heavy = calls.filter((c) => (c.tokens_in ?? 0) > 150000)
  if (heavy.length)
    out.push({
      id: 'context',
      kind: 'Very large inputs',
      issue: `${heavy.length} call(s) read more than 150k tokens each.`,
      confirmed: false,
      tokens: sum(heavy.map((c) => c.tokens_in)),
      cost: sum(heavy.map((c) => c.usd)),
      evidence: heavy.slice(0, 10).map((c) => `call ${c.n} · ${agentOf(c)}: ${fmtN(c.tokens_in)} tokens read`),
      tryThis: 'Send less context to these steps (only the files and history they need); large inputs cost time and money on every call.',
    })
  const waits = Object.entries(d.workflow_times).filter(([, w]) => (w.wait_before_start_s ?? 0) > 300)
  const peak = maxConcurrent(callIntervals(d).filter((x) => isBuilder(x.c.fn)))
  if (waits.length)
    out.push({
      id: 'waits',
      kind: 'Work waiting to start',
      issue: `${waits.length} work item(s) waited more than 5 minutes before starting${peak <= 1 ? ', while builders ran one at a time' : ''}.`,
      confirmed: false,
      time: sum(waits.map(([, w]) => w.wait_before_start_s)),
      evidence: waits.slice(0, 10).map(([id, w]) => `${id} waited ${fmtDur(w.wait_before_start_s)}`),
      tryThis:
        peak <= 1
          ? 'Allow more than one builder at a time when work items do not depend on each other.'
          : 'Check the dependencies: work that waits may be blocked by an earlier item.',
    })
  const stuck = d.workflows.filter((w) => ['held', 'blocked'].includes(w.status ?? ''))
  if (stuck.length)
    out.push({
      id: 'blocked',
      kind: 'Planned work that never ran',
      issue: `${stuck.length} work item(s) were held or blocked.`,
      confirmed: true,
      evidence: stuck.map((w) => `${w.id} ${w.name}${w.dependencies.length ? ' · needs ' + w.dependencies.join(', ') : ''}`),
      tryThis: 'Make sure every dependency is itself in the accepted plan; a missing one holds everything after it.',
    })
  if ((d.totals.requester_wait_seconds ?? 0) > 60)
    out.push({
      id: 'requester',
      kind: 'Waiting for your answer',
      issue: `The run waited ${fmtDur(d.totals.requester_wait_seconds)} for you.`,
      confirmed: true,
      time: d.totals.requester_wait_seconds,
      evidence: ['timing.json requester_wait_seconds'],
      tryThis: 'Give the facts the run asks for in the first request (project notes help) so it does not have to stop and ask.',
    })
  return out
}

export function OptimiseTab({ d, go }: { d: RunDiagnostic; go: Go }): ReactElement {
  const list = insights(d)
  const conf = list.filter((i) => i.confirmed).length
  const t = d.totals
  const started = d.workflows.map((w) => ({ w, t: d.workflow_times[w.id] })).filter((x) => x.t?.start)
  const slowest = [...started].sort((a, b) => (b.t.duration_s ?? 0) - (a.t.duration_s ?? 0))[0]
  const agents = groupBy(d.model_calls, agentOf)
  const topTok = [...agents].sort((a, b) => tot(b) - tot(a))[0]
  const topCost = [...agents].sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0))[0]
  const peak = maxConcurrent(callIntervals(d).filter((x) => isBuilder(x.c.fn)))
  const total = t.tokens_in != null || t.tokens_out != null ? (t.tokens_in ?? 0) + (t.tokens_out ?? 0) : null
  const glance: [string, string, string][] = [
    ['Run time', fmtDur(t.wall_seconds), 'time'],
    ['Slowest work item', slowest ? `${slowest.w.id} · ${fmtDur(slowest.t.duration_s)}` : '—', 'time'],
    ['Most tokens', topTok ? `${topTok.key} · ${pct(tot(topTok), total) ?? 0}%` : '—', 'tokens'],
    ['Costliest agent', topCost ? `${topCost.key} · ${fmtUsd(topCost.usd)}` : '—', 'tokens'],
    ['Running in parallel?', peak <= 1 ? 'No · one at a time' : `Yes · up to ${peak}`, 'agents'],
    ['Calls that did not finish', String(t.calls_incomplete), 'tokens'],
    ['Open issues', String(d.findings.filter((f) => f.status === 'Needs attention').length), 'issues'],
    ['Compared with another run', 'Pick one', 'compare'],
  ]
  const withCost = list.filter((i) => i.cost != null).sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0))
  return (
    <>
      <Head
        title={
          <>
            <span className="dg-pv-hl">{list.length}</span> ways to make runs faster or cheaper
          </>
        }
        sub={`${conf} confirmed by the record · ${list.length - conf} worth checking`}
      />
      <div className="dg-pv-glance">
        {glance.map(([l, v, k]) => (
          <button type="button" className="dg-pv-gl" key={l} onClick={() => go(k)}>
            <small>{l}</small>
            <b>{v}</b>
          </button>
        ))}
      </div>
      {withCost.length > 0 && (
        <Panel title="Money involved per finding" sub="The recorded cost of the calls each finding is about.">
          <Bars
            rows={withCost.map((i) => ({
              label: i.kind,
              segs: [[i.cost ?? 0, i.confirmed ? 'var(--red)' : 'var(--amber)']],
              text: fmtUsd(i.cost),
            }))}
          />
          <Key
            items={[
              ['var(--red)', 'Confirmed'],
              ['var(--amber)', 'Worth checking'],
            ]}
          />
        </Panel>
      )}
      <div className="dg-pv-finds">
        {list.length === 0 && <p className="dg-small dg-muted">The record shows no retries, unfinished calls, waits or off-plan models to improve.</p>}
        {list.map((i) => (
          <details className={`dg-pv-find${i.confirmed ? ' conf' : ''}`} key={i.id}>
            <summary>
              <span>
                <b>{i.kind}</b>
                <small>{i.issue}</small>
              </span>
              <span className="dg-pv-fimp">
                {i.time != null && <em>⏱ {fmtDur(i.time)}</em>}
                {i.tokens != null && <em>◆ {fmtM(i.tokens)}</em>}
                {i.cost != null && <em>$ {i.cost.toFixed(2)}</em>}
              </span>
              <span className={`dg-badge dg-sb-${i.confirmed ? 'bad' : 'warn'}`}>{i.confirmed ? 'Confirmed' : 'Check'}</span>
            </summary>
            <div className="dg-pv-fbody">
              <div>
                <h4>Evidence</h4>
                <ul>
                  {i.evidence.map((e, k) => (
                    <li key={k}>{e}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h4>Try this</h4>
                <p>{i.tryThis}</p>
              </div>
            </div>
          </details>
        ))}
      </div>
    </>
  )
}
