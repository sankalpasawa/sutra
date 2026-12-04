import '../styles/logs.css'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Icon } from '../components/ui/Icon'
import { pageTransition } from '../motion/transitions'
import { useAtomLog, useDiagnostics, useHealth } from '../hooks/useLogs'
import type { DiagnosticsState, Health } from '../hooks/useLogs'
import {
  ATOM_LOG_STATUSES,
  CHECK_ABOUT,
  DIAGNOSTICS_FILES,
  DIAGNOSTICS_NEVER,
  LOG_WINDOW,
  MAX_TRIES,
  NO_CHECK,
  NO_FILTERS,
  STATE_MEANING,
  STATE_WORDS,
  bytesText,
  checkOptions,
  checkTitle,
  checkTone,
  checkWord,
  durationText,
  exitWords,
  filterLog,
  hasFilters,
  healthHeadline,
  nodeIds,
  pageLog,
  sortChecks,
  splitTicks,
  stateTone,
  stateWord,
  whenText,
} from '../api/logs'
import type { AtomLogEntry, DoctorCheck, DoctorReport, EngineSettingsSource, LogFilters, OpsInfo, Tone } from '../api/logs'

type Tab = 'log' | 'health' | 'diagnostics'

const TABS: { key: Tab; label: string }[] = [
  { key: 'log', label: 'Atom log' },
  { key: 'health', label: 'Health' },
  { key: 'diagnostics', label: 'Diagnostics' },
]

const asTab = (v: string | null): Tab => (v === 'health' || v === 'diagnostics' ? v : 'log')
const count = (n: number): string => n.toLocaleString()

/** Logs & diagnostics — the Atom log (every atom that ended, newest first), the doctor's
 *  health checks with their fixes, the app's facts, and the diagnostics zip for a bug report.
 *  Reads GET /api/atoms/log, /api/ops/doctor, /api/ops/info and /api/ops/diagnostics; in the
 *  served app it never shows sample data. The open tab lives in `?tab=` so it survives a reload. */
export function LogsScreen(): ReactElement {
  const [params, setParams] = useSearchParams()
  const tab = asTab(params.get('tab'))
  const health = useHealth()
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({})
  const headline = healthHeadline(health.doctor, { checking: health.checking, error: health.doctorError })

  const pick = (t: Tab, focus = false): void => {
    setParams(t === 'log' ? {} : { tab: t }, { replace: true })
    if (focus) tabRefs.current[t]?.focus()
  }

  const onTabKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const i = TABS.findIndex((t) => t.key === tab)
    const to =
      e.key === 'ArrowRight'
        ? (i + 1) % TABS.length
        : e.key === 'ArrowLeft'
          ? (i + TABS.length - 1) % TABS.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? TABS.length - 1
              : -1
    if (to < 0) return
    e.preventDefault()
    pick(TABS[to].key, true)
  }

  return (
    <div className="logs">
      <div className="topbar logs-top">
        <div>
          <h1 className="bric">Logs &amp; diagnostics</h1>
          <div className="sub">
            Every piece of work your agents finished, failed or gave up on, and how Sutra Pro is doing on this
            computer.
          </div>
        </div>
        <button
          type="button"
          className="logs-chip"
          data-tone={headline.tone}
          onClick={() => pick('health', true)}
          aria-label={`Health: ${headline.text}. Show the health checks`}
        >
          <span className="logs-dot" aria-hidden="true" />
          {headline.text}
        </button>
      </div>

      <div className="tabs logs-tabs" role="tablist" aria-label="Logs and diagnostics" onKeyDown={onTabKey}>
        {TABS.map((t) => (
          <button
            key={t.key}
            ref={(el) => {
              tabRefs.current[t.key] = el
            }}
            type="button"
            role="tab"
            id={`logs-tab-${t.key}`}
            aria-controls={`logs-panel-${t.key}`}
            aria-selected={tab === t.key}
            tabIndex={tab === t.key ? 0 : -1}
            className={`tab${tab === t.key ? ' active' : ''}`}
            onClick={() => pick(t.key)}
          >
            {t.label}
            {tab === t.key && (
              <motion.span layoutId="logs-tab-underline" className="tab-underline" transition={pageTransition} />
            )}
          </button>
        ))}
      </div>

      <div className="logs-scroll">
        <section role="tabpanel" id="logs-panel-log" aria-labelledby="logs-tab-log" hidden={tab !== 'log'}>
          <AtomLogPanel />
        </section>
        <section role="tabpanel" id="logs-panel-health" aria-labelledby="logs-tab-health" hidden={tab !== 'health'}>
          <HealthPanel health={health} />
        </section>
        <section
          role="tabpanel"
          id="logs-panel-diagnostics"
          aria-labelledby="logs-tab-diagnostics"
          hidden={tab !== 'diagnostics'}
        >
          <DiagnosticsPanel />
        </section>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- shared bits

function TonePill({ tone, children }: { tone: Tone; children: ReactNode }): ReactElement {
  return (
    <span className="pill logs-pill" data-tone={tone}>
      {children}
    </span>
  )
}

function StatePill({ status }: { status: string }): ReactElement {
  return <TonePill tone={stateTone(status)}>{stateWord(status)}</TonePill>
}

function Skeleton({ rows, label }: { rows: number; label: string }): ReactElement {
  return (
    <div className="logs-skel-list" role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div className="logs-skel" key={i} />
      ))}
    </div>
  )
}

/** A list with `value` in it, so a select can always show what is chosen. */
const withValue = (list: string[], value: string): string[] => (value && !list.includes(value) ? [...list, value].sort() : list)

// ---------------------------------------------------------------- the Atom log

function AtomLogPanel(): ReactElement {
  const [nodeId, setNodeId] = useState('')
  const log = useAtomLog(nodeId)
  const [filters, setFilters] = useState<LogFilters>(NO_FILTERS)
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<number | null>(null)
  const [knownNodes, setKnownNodes] = useState<string[]>([])

  // the node menu keeps every node seen in the whole log, also while one of them is chosen
  useEffect(() => {
    if (nodeId || log.rows.length === 0) return
    setKnownNodes((prev) => {
      const next = [...new Set([...prev, ...nodeIds(log.rows)])].sort()
      return next.length === prev.length ? prev : next
    })
  }, [nodeId, log.rows])

  const shown = useMemo(() => filterLog(log.rows, filters), [log.rows, filters])
  const paged = useMemo(() => pageLog(shown, page), [shown, page])
  const checks = useMemo(() => withValue(checkOptions(log.rows), filters.check), [log.rows, filters.check])
  const nodes = withValue(knownNodes, nodeId)
  const filtered = hasFilters(filters) || nodeId !== ''

  const setFilter = (patch: Partial<LogFilters>): void => {
    setFilters((f) => ({ ...f, ...patch }))
    setPage(0)
    setOpen(null)
  }
  const chooseNode = (id: string): void => {
    setNodeId(id)
    setPage(0)
    setOpen(null)
  }
  const clearAll = (): void => {
    setFilters(NO_FILTERS)
    chooseNode('')
  }
  const turn = (to: number): void => {
    setPage(to)
    setOpen(null)
  }
  const toggle = (seq: number): void => setOpen((o) => (o === seq ? null : seq))

  return (
    <div className="logs-panel">
      <div className="logs-filters" role="group" aria-label="Filter the Atom log">
        <label className="logs-field">
          <span>Node</span>
          <select value={nodeId} onChange={(e) => chooseNode(e.target.value)}>
            <option value="">All nodes</option>
            {nodes.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="logs-field">
          <span>State</span>
          <select value={filters.state} onChange={(e) => setFilter({ state: e.target.value })}>
            <option value="">Any state</option>
            {ATOM_LOG_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATE_WORDS[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="logs-field">
          <span>Check</span>
          <select value={filters.check} onChange={(e) => setFilter({ check: e.target.value })}>
            <option value="">Any check</option>
            {checks.map((c) => (
              <option key={c} value={c}>
                {c === NO_CHECK ? 'No check ran' : c}
              </option>
            ))}
          </select>
        </label>
        <label className="logs-field">
          <span>From</span>
          <input
            type="date"
            value={filters.from}
            max={filters.to || undefined}
            onChange={(e) => setFilter({ from: e.target.value })}
          />
        </label>
        <label className="logs-field">
          <span>To</span>
          <input
            type="date"
            value={filters.to}
            min={filters.from || undefined}
            onChange={(e) => setFilter({ to: e.target.value })}
          />
        </label>
        {filtered && (
          <button type="button" className="btn ghost logs-clear" onClick={clearAll}>
            Clear filters
          </button>
        )}
      </div>

      <details className="logs-legend">
        <summary>What the states mean</summary>
        <dl>
          {ATOM_LOG_STATUSES.map((s) => (
            <div key={s}>
              <dt>
                <StatePill status={s} />
              </dt>
              <dd>{STATE_MEANING[s]}</dd>
            </div>
          ))}
        </dl>
      </details>

      {log.status === 'ready' && log.error && (
        <div className="logs-alert" role="alert">
          <span>{log.error}</span>
          <button type="button" className="btn ghost" onClick={log.reload}>
            Reload the log
          </button>
        </div>
      )}

      {log.status === 'loading' ? (
        <Skeleton rows={6} label="Loading the Atom log" />
      ) : log.status === 'error' ? (
        <div className="logs-state" role="alert">
          <h2 className="bric">The Atom log could not load</h2>
          <p>{log.error}</p>
          <button type="button" className="btn" onClick={log.reload}>
            Try again
          </button>
        </div>
      ) : log.rows.length === 0 ? (
        nodeId ? (
          <div className="logs-state">
            <p>
              Node <code>{nodeId}</code> has no rows in the Atom log.
            </p>
            <button type="button" className="btn ghost" onClick={() => chooseNode('')}>
              Show all nodes
            </button>
          </div>
        ) : (
          <div className="logs-state">
            <h2 className="bric">Nothing in the Atom log yet</h2>
            <p>
              Each piece of work an agent takes on is an atom. When an atom ends, it gets a row here: closed when its
              check passed, or verify failed, abandoned or refused, with the reason.
            </p>
          </div>
        )
      ) : shown.length === 0 ? (
        <div className="logs-state">
          <p>No row matches these filters.</p>
          <button type="button" className="btn ghost" onClick={clearAll}>
            Clear filters
          </button>
        </div>
      ) : (
        <>
          <div className="logs-table-wrap">
            <table className="logs-table">
              <caption className="sr-only">Atom log, newest first</caption>
              <thead>
                <tr>
                  <th scope="col" className="logs-c-seq">
                    #
                  </th>
                  <th scope="col">When</th>
                  <th scope="col">State</th>
                  <th scope="col" className="logs-c-goal">
                    Goal
                  </th>
                  <th scope="col">Node</th>
                  <th scope="col">Check</th>
                  <th scope="col" className="r">
                    Tries
                  </th>
                  <th scope="col">Model</th>
                </tr>
              </thead>
              <tbody>
                {paged.rows.map((r) => {
                  const isOpen = open === r.seq
                  return (
                    <Fragment key={r.seq}>
                      <tr className={`logs-row${isOpen ? ' open' : ''}`} data-seq={r.seq} onClick={() => toggle(r.seq)}>
                        <td className="logs-c-seq">
                          <button
                            type="button"
                            className="logs-expand"
                            aria-expanded={isOpen}
                            aria-controls={`logs-row-${r.seq}`}
                            aria-label={`${isOpen ? 'Hide' : 'Show'} the details of row ${r.seq}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              toggle(r.seq)
                            }}
                          >
                            <Icon name="chevron" size={13} />
                            <span>{r.seq}</span>
                          </button>
                        </td>
                        <td className="logs-when" title={r.ts ? `${r.ts.replace('T', ' ').replace(/Z$/, '')} UTC` : undefined}>
                          {whenText(r.at)}
                        </td>
                        <td>
                          <StatePill status={r.status} />
                        </td>
                        <td className="logs-c-goal">
                          <span className="logs-goal">{r.goal || '—'}</span>
                        </td>
                        <td className="logs-mono">{r.nodeId}</td>
                        <td>
                          {r.check ? (
                            <span className="logs-checkcell">
                              <span className="logs-mono">{r.check}</span>
                              {r.exitCode !== null && (
                                <span className="logs-exit" data-tone={r.exitCode === 0 ? 'ok' : 'fail'}>
                                  {r.exitCode === 0 ? 'passed' : 'failed'}
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="logs-dim">none</span>
                          )}
                        </td>
                        <td className="r">{r.attempt ?? '—'}</td>
                        <td>{r.model ?? <span className="logs-dim">—</span>}</td>
                      </tr>
                      {isOpen && (
                        <tr className="logs-detail-row" id={`logs-row-${r.seq}`}>
                          <td colSpan={8}>
                            <RowDetail row={r} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="logs-pager">
            <span className="logs-count" aria-live="polite">
              Rows {count(paged.first)}–{count(paged.last)} of {count(paged.count)}
              {hasFilters(filters) ? ' that match' : ''}, newest first
            </span>
            <div className="logs-pager-btns">
              <button type="button" className="btn ghost" disabled={paged.page <= 0} onClick={() => turn(paged.page - 1)}>
                Newer
              </button>
              <span className="logs-pageno">
                Page {paged.page + 1} of {paged.pages}
              </span>
              <button
                type="button"
                className="btn ghost"
                disabled={paged.page >= paged.pages - 1}
                onClick={() => turn(paged.page + 1)}
              >
                Older
              </button>
            </div>
          </div>
        </>
      )}

      {log.status === 'ready' && log.rows.length > 0 && (log.canLoadOlder || log.dropped > 0) && (
        <div className="logs-loaded">
          {log.dropped > 0 ? (
            <span>
              The newest {count(log.rows.length)} rows of this node are loaded; {count(log.dropped)} older ones are not.
            </span>
          ) : (
            <span>
              {count(log.rows.length)}
              {log.total !== null ? ` of ${count(log.total)}` : ''} rows of the log are loaded. Filters look at the
              loaded rows.
            </span>
          )}
          {log.canLoadOlder && (
            <button type="button" className="btn" onClick={log.loadOlder} disabled={log.loadingOlder}>
              {log.loadingOlder ? 'Loading older rows…' : `Load ${count(LOG_WINDOW)} older rows`}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function RowDetail({ row }: { row: AtomLogEntry }): ReactElement {
  const words = exitWords(row.exitCode)
  const model = [row.model, row.effort ? `effort ${row.effort}` : null].filter(Boolean).join(' · ')
  const facts: [string, ReactNode][] = [
    ['Goal', row.goal || null],
    ['Check', row.check ? `${row.check}${words ? ` — ${words}` : ''}` : 'No check ran'],
    ['Tries', row.attempt !== null ? `${row.attempt} of ${MAX_TRIES}` : null],
    ['Model', model || null],
    [
      'Touches',
      row.touches.length ? (
        <ul className="logs-touches">
          {row.touches.map((t) => (
            <li key={t}>
              <code>{t}</code>
            </li>
          ))}
        </ul>
      ) : null,
    ],
    ['Relevance', row.relevance ? `${row.relevance}${row.relevanceSource ? ` (${row.relevanceSource})` : ''}` : null],
    ['Atom', row.atomId ? <code>{row.atomId}</code> : null],
    ['Node', row.nodeId ? <code>{row.nodeId}</code> : null],
    ['Team', row.departmentId ? <code>{row.departmentId}</code> : null],
    ['Session', row.sessionId ? <code>{row.sessionId}</code> : null],
    [
      'Logged',
      row.at !== null
        ? `${new Date(row.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' })}${row.ts ? ` (${row.ts})` : ''}`
        : row.ts || null,
    ],
  ]
  return (
    <div className="logs-detail">
      {row.reason && (
        <div className="logs-reason" data-tone={stateTone(row.status)}>
          <b>Reason</b>
          <span>{row.reason}</span>
        </div>
      )}
      <dl className="logs-kv">
        {facts
          .filter(([, v]) => v !== null)
          .map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
      </dl>
    </div>
  )
}

// ---------------------------------------------------------------- health

function checkedWhen(d: DoctorReport): string {
  const at = d.checkedAt ? Date.parse(d.checkedAt) : Number.NaN
  if (Number.isFinite(at)) return `Checked ${whenText(at)}`
  return d.cached && d.ageS !== null ? `Checked ${durationText(d.ageS)} ago` : 'Checked just now'
}

function HealthPanel({ health }: { health: Health }): ReactElement {
  const { doctor, info } = health
  const headline = healthHeadline(doctor, { checking: health.checking, error: health.doctorError })
  const checks = useMemo(() => (doctor ? sortChecks(doctor.checks) : []), [doctor])

  return (
    <div className="logs-panel">
      <section className="logs-section" aria-labelledby="logs-h-checks">
        <div className="logs-sechd">
          <h2 className="logs-h2" id="logs-h-checks">
            Health checks
          </h2>
          <span className="logs-desc">This computer, the data folder and the setup. No check calls a model.</span>
        </div>

        <div className="logs-summary" data-tone={headline.tone}>
          <span className="logs-dot" aria-hidden="true" />
          <div className="logs-summary-text" role="status" aria-live="polite">
            <b>{headline.text}</b>
            {doctor && <span>{checkedWhen(doctor)}</span>}
          </div>
          <button type="button" className="btn" onClick={health.recheck} disabled={health.checking}>
            {health.checking ? 'Checking…' : 'Check again'}
          </button>
        </div>

        {health.doctorError && (
          <div className="logs-alert" role="alert">
            <span>{health.doctorError}</span>
          </div>
        )}
        {!doctor && health.checking && <Skeleton rows={4} label="Running the health checks" />}
        {doctor && checks.length === 0 && <div className="logs-state">The doctor answered with no checks.</div>}
        {checks.length > 0 && (
          <ul className="logs-checks">
            {checks.map((c, i) => (
              <CheckItem key={c.id || i} check={c} />
            ))}
          </ul>
        )}
      </section>

      <section className="logs-section" aria-labelledby="logs-h-facts">
        <div className="logs-sechd">
          <h2 className="logs-h2" id="logs-h-facts">
            This app on this computer
          </h2>
        </div>
        {health.infoError && (
          <div className="logs-alert" role="alert">
            <span>{health.infoError}</span>
          </div>
        )}
        {info ? <Facts info={info} /> : !health.infoError && <Skeleton rows={2} label="Loading the app facts" />}
      </section>
    </div>
  )
}

function CheckItem({ check }: { check: DoctorCheck }): ReactElement {
  const tone = checkTone(check.status)
  const about = CHECK_ABOUT[check.id]
  const fix = (check.status === 'warn' || check.status === 'fail') && check.fix.trim() ? check.fix : ''
  return (
    <li className="logs-check" data-tone={tone} data-check={check.id}>
      <TonePill tone={tone}>{checkWord(check.status)}</TonePill>
      <div className="logs-check-body">
        <div className="logs-check-title">{checkTitle(check)}</div>
        {about && <div className="logs-check-about">{about}</div>}
        {check.detail && <div className="logs-check-detail">{check.detail}</div>}
        {fix && (
          <div className="logs-fix">
            <b>How to fix</b>
            <span>
              {splitTicks(fix).map((p, i) =>
                p.code ? <code key={i}>{p.text}</code> : <Fragment key={i}>{p.text}</Fragment>,
              )}
            </span>
          </div>
        )}
      </div>
    </li>
  )
}

function EngineSource({ es }: { es: EngineSettingsSource }): ReactElement {
  return (
    <span className="logs-stack">
      <span>{es.source ?? 'unknown'}</span>
      {es.fields.length > 0 && <span className="logs-dim">fields set: {es.fields.join(', ')}</span>}
      {es.env.length > 0 && <span className="logs-dim">variables: {es.env.join(', ')}</span>}
      {es.problem && <span className="logs-bad">engine.json could not be read: {es.problem}</span>}
    </span>
  )
}

function Facts({ info }: { info: OpsInfo }): ReactElement {
  const schema =
    info.schema === null
      ? null
      : `${info.schema}${info.schemaExpected !== null && info.schemaExpected !== info.schema ? ` (this build expects ${info.schemaExpected})` : ''}`
  const rows: [string, ReactNode][] = [
    ['Version', info.version],
    ['Database schema', schema],
    ['Running for', info.uptimeS !== null ? durationText(info.uptimeS) : null],
    ['Live tasks', info.liveTasks !== null ? count(info.liveTasks) : null],
    ['Connector', info.connector],
    ['Network', info.offline === null ? null : info.offline ? 'Offline' : 'Online'],
    ['Port', info.port !== null ? String(info.port) : null],
    ['Data folder', info.dataDir ? <code>{info.dataDir}</code> : null],
    ['Database size', info.dbBytes !== null ? bytesText(info.dbBytes) : null],
    ['Free disk space', info.freeBytes !== null ? bytesText(info.freeBytes) : null],
    ['Server log', info.logPath ? <code>{info.logPath}</code> : null],
    ['Atom log', info.atomLog ? `${count(info.atomLog.rows)} rows` : null],
    ['Usage ledger', info.usageRows !== null ? `${count(info.usageRows)} rows` : null],
    ['Engine settings from', info.engineSettings ? <EngineSource es={info.engineSettings} /> : null],
    ['Python', info.python],
    ['Platform', info.platform],
  ]
  const shown = rows.filter(([, v]) => v !== null && v !== '')
  if (shown.length === 0) return <div className="logs-state">The app sent no facts.</div>
  return (
    <dl className="logs-facts">
      {shown.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

// ---------------------------------------------------------------- diagnostics

function DownloadStatus({ state }: { state: DiagnosticsState }): ReactElement | null {
  if (state.status === 'saved') return <span>Your download of {state.fileName} has started.</span>
  if (state.status === 'error')
    return <span className="logs-bad">The diagnostics could not be prepared: {state.message.replace(/\.+$/, '')}.</span>
  if (state.status === 'preview')
    return <span>This preview runs without the Sutra Pro server, so there is no diagnostics file to download.</span>
  if (state.status === 'preparing') return <span>Sutra Pro is putting the files together…</span>
  return null
}

function DiagnosticsPanel(): ReactElement {
  const { state, download } = useDiagnostics()
  const never = DIAGNOSTICS_NEVER.charAt(0).toUpperCase() + DIAGNOSTICS_NEVER.slice(1)
  return (
    <div className="logs-panel">
      <section className="logs-section logs-diag" aria-labelledby="logs-h-diag">
        <div className="logs-sechd">
          <h2 className="logs-h2" id="logs-h-diag">
            Diagnostics file
          </h2>
        </div>
        <p className="logs-lead">
          A zip file to attach to a bug report. Sutra Pro makes it on this computer when you ask for it, and it stays
          here until you choose to send it to someone.
        </p>

        <h3 className="logs-h3">What is in it</h3>
        <ul className="logs-files">
          {DIAGNOSTICS_FILES.map((f) => (
            <li key={f.name}>
              <code>{f.name}</code>
              <span>{f.what}</span>
            </li>
          ))}
        </ul>

        <h3 className="logs-h3">What is never in it</h3>
        <p className="logs-never">
          {never}. Every file goes through the app&apos;s redactor, and the log lines also through a pass that removes
          keys and tokens.
        </p>

        <div className="logs-dl">
          <button type="button" className="btn primary" onClick={download} disabled={state.status === 'preparing'}>
            <Icon name="file" size={16} />
            {state.status === 'preparing' ? 'Preparing the zip…' : 'Download diagnostics'}
          </button>
          <div className="logs-dl-status" role="status" aria-live="polite">
            <DownloadStatus state={state} />
          </div>
        </div>
      </section>
    </div>
  )
}
