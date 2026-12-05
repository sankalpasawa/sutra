import '../styles/logs.css'
import '../styles/usage.css'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Icon } from '../components/ui/Icon'
import { Pagination } from '../components/ui/Pagination'
import { ProgressBar } from '../components/ui/ProgressBar'
import { pageSlice, usePagedList } from '../hooks/usePagedList'
import type { PagedList } from '../hooks/usePagedList'
import { pageTransition } from '../motion/transitions'
import { useAtomLog, useConnectors, useDiagnostics, useHealth, useUsage } from '../hooks/useLogs'
import type { Connectors, DiagnosticsState, Health, Usage } from '../hooks/useLogs'
import {
  USAGE_PERIODS,
  healthTone,
  healthWord,
  money,
  nextReset,
  pctText,
  providerLabel,
  purposeName,
  quotaTone,
  quotaWord,
  sumTokens,
  tokensText,
  untilText,
  usageLinks,
  usdNote,
} from '../api/logs'
import type { ConnectorProvider, ConnectorsStatus, UsageAtom, UsageProvider, UsageReport, UsageSums } from '../api/logs'
import {
  ATOM_LOG_STATUSES,
  CHECK_ABOUT,
  DIAGNOSTICS_FILES,
  DIAGNOSTICS_NEVER,
  LOG_PAGE_SIZES,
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
  sortChecks,
  splitTicks,
  stateTone,
  stateWord,
  whenText,
} from '../api/logs'
import type { AtomLogEntry, DoctorCheck, DoctorReport, EngineSettingsSource, LogFilters, OpsInfo, Tone } from '../api/logs'

type Tab = 'log' | 'usage' | 'health' | 'diagnostics'

const TABS: { key: Tab; label: string }[] = [
  { key: 'log', label: 'Atom log' },
  { key: 'usage', label: 'Usage & cost' },
  { key: 'health', label: 'Health' },
  { key: 'diagnostics', label: 'Diagnostics' },
]

const asTab = (v: string | null): Tab =>
  v === 'usage' || v === 'health' || v === 'diagnostics' ? v : 'log'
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
        <section role="tabpanel" id="logs-panel-usage" aria-labelledby="logs-tab-usage" hidden={tab !== 'usage'}>
          {tab === 'usage' && <UsagePanel />}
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
  const [open, setOpen] = useState<number | null>(null)
  const [knownNodes, setKnownNodes] = useState<string[]>([])
  // a page past the loaded rows that the pager asked for: the window below is read until the page is covered (or nothing older is left)
  const [want, setWant] = useState<number | null>(null)
  const asked = useRef(false)
  const caption = useRef<HTMLTableCaptionElement>(null)

  // the node menu keeps every node seen in the whole log, also while one of them is chosen
  useEffect(() => {
    if (nodeId || log.rows.length === 0) return
    setKnownNodes((prev) => {
      const next = [...new Set([...prev, ...nodeIds(log.rows)])].sort()
      return next.length === prev.length ? prev : next
    })
  }, [nodeId, log.rows])

  const shown = useMemo(() => filterLog(log.rows, filters), [log.rows, filters])
  const newest = useMemo(() => [...shown].sort((a, b) => b.seq - a.seq), [shown])
  const checks = useMemo(() => withValue(checkOptions(log.rows), filters.check), [log.rows, filters.check])
  const nodes = withValue(knownNodes, nodeId)
  const filtered = hasFilters(filters) || nodeId !== ''

  // The pager counts the whole log when nothing filters it, else the loaded matches (filters look at the loaded rows).
  // Pages past the loaded rows stay pageable while older rows exist: that is what makes Next read the window below.
  const loaded = newest.length
  const known = !filtered && log.canLoadOlder && log.total !== null
  const total = known ? Math.max(log.total as number, loaded) : loaded
  const reach = known ? total : loaded + (log.canLoadOlder ? LOG_PAGE_SIZES[0] : 0)
  const list = usePagedList({
    total: log.status === 'ready' ? reach : null,
    defaultSize: LOG_PAGE_SIZES[0],
    sizes: LOG_PAGE_SIZES,
    mode: 'state',
    resetOn: [filters, nodeId],
  })
  const { page, size, setPage: setListPage, setSize: setListSize } = list
  const rows = pageSlice(newest, list)

  const { loadOlder, canLoadOlder, loadingOlder, error } = log
  useEffect(() => {
    if (want === null || log.status !== 'ready') return
    const end = (): void => {
      asked.current = false
      setWant(null)
    }
    if (loaded > (want - 1) * size) {
      end()
      setListPage(want)
    } else if (!canLoadOlder) {
      end()
      setListPage(Math.max(1, Math.ceil(loaded / size)))
    } else if (loadingOlder) {
      // the window is on its way
    } else if (asked.current && error) {
      end() // the read failed: the rows stay, the error is on screen, the page does not move
    } else {
      asked.current = true
      loadOlder()
    }
  }, [want, loaded, size, log.status, canLoadOlder, loadingOlder, error, loadOlder, setListPage])

  // a page turn, a new page size or a new filter: the row that was open belongs to the old view
  useEffect(() => {
    setOpen(null)
  }, [page, size])

  const view: PagedList = {
    ...list,
    total,
    first: loaded === 0 ? 0 : list.first,
    last: Math.min(list.last, loaded),
    setPage: (to) => {
      if (to === page) return
      if (loaded > (to - 1) * size) {
        setWant(null)
        setListPage(to)
      } else {
        setWant(to)
      }
    },
    setSize: (n) => {
      setWant(null)
      setListSize(n)
    },
  }

  const setFilter = (patch: Partial<LogFilters>): void => {
    setFilters((f) => ({ ...f, ...patch }))
    setWant(null)
    setOpen(null)
  }
  const chooseNode = (id: string): void => {
    setNodeId(id)
    setWant(null)
    setOpen(null)
  }
  const clearAll = (): void => {
    setFilters(NO_FILTERS)
    chooseNode('')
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
              <caption ref={caption} tabIndex={-1} className="sr-only">
                Atom log, newest first
              </caption>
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
                {rows.map((r) => {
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

          <Pagination list={view} label="Atom log rows" busy={loadingOlder || want !== null} headingRef={caption} />
        </>
      )}

      {log.status === 'ready' && log.rows.length > 0 && (log.dropped > 0 || (filtered && log.canLoadOlder)) && (
        <p className="logs-count">
          {log.dropped > 0
            ? `The newest ${count(log.rows.length)} rows of this node are loaded; ${count(log.dropped)} older ones are not.`
            : `Filters look at the ${count(log.rows.length)} loaded rows${log.total !== null ? ` (of ${count(log.total)})` : ''}. Next shows older ones.`}
        </p>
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

// ---------------------------------------------------------------- usage & cost

function sums(r: UsageSums): ReactNode {
  return (
    <>
      <td className="r">{count(r.calls)}</td>
      <td className="r">{r.usd !== null ? money(r.usd) : ''}</td>
      <td className="r">{r.tokensIn !== null ? tokensText(r.tokensIn) : ''}</td>
      <td className="r">{r.tokensOut !== null ? tokensText(r.tokensOut) : ''}</td>
    </>
  )
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }): ReactElement {
  return (
    <div className="usage-tile">
      <span className="usage-tile-label">{label}</span>
      <b className="usage-tile-value">{value}</b>
      {note && <span className="usage-tile-note">{note}</span>}
    </div>
  )
}

function providerOf(report: UsageReport, key: string): UsageProvider | null {
  return report.providers.find((p) => p.key === key) ?? null
}

function Totals({ report }: { report: UsageReport }): ReactElement {
  const claude = providerOf(report, 'claude')
  const codex = providerOf(report, 'codex')
  const codexTokens = codex ? sumTokens(codex.tokensIn, codex.tokensOut) : null
  return (
    <div className="usage-tiles">
      <Tile label="Calls" value={count(report.totals.calls)} note={report.includeStub ? 'stub rows included' : ''} />
      <Tile label="Cost" value={money(report.totals.usd)} note={claude?.notional ? 'notional, subscription' : usdNote(claude)} />
      <Tile label="Tokens in" value={tokensText(report.totals.tokensIn)} />
      <Tile
        label="Codex tokens"
        value={codex ? tokensText(codexTokens) : 'none'}
        note={codex ? 'Codex reports tokens, not dollars' : 'no Codex calls in this period'}
      />
    </div>
  )
}

function DayBars({ report }: { report: UsageReport }): ReactElement {
  const days = report.days
  if (days.length === 0) return <p className="usage-empty">No calls in this period.</p>
  const metric: 'usd' | 'tokens' | 'calls' = days.some((d) => d.usd !== null && d.usd > 0)
    ? 'usd'
    : days.some((d) => d.tokensIn !== null || d.tokensOut !== null)
      ? 'tokens'
      : 'calls'
  const value = (d: (typeof days)[number]): number =>
    metric === 'usd' ? (d.usd ?? 0) : metric === 'tokens' ? (sumTokens(d.tokensIn, d.tokensOut) ?? 0) : d.calls
  const top = Math.max(0, ...days.map(value))
  const label = { usd: 'dollars (Claude’s are notional)', tokens: 'tokens', calls: 'calls' }[metric]
  return (
    <>
      <div className="usage-days" role="list" aria-label={`Per day: ${label}`}>
        {days.map((d) => {
          const v = value(d)
          const width = top > 0 ? Math.max(v > 0 ? 2 : 0, Math.round((v / top) * 100)) : 0
          return (
            <div className="usage-day" role="listitem" key={d.key}>
              <span className="usage-date">{d.key}</span>
              <span className="usage-track">
                <span className="usage-fill" style={{ width: `${width}%` }} />
              </span>
              <span className="usage-dval">
                {metric === 'usd' ? money(d.usd) : metric === 'tokens' ? tokensText(v) : count(v)} · {count(d.calls)} calls
              </span>
            </div>
          )
        })}
      </div>
      <p className="usage-note">Bars show {label} per UTC day.</p>
    </>
  )
}

function UsageTable({
  caption,
  firstHead,
  children,
}: {
  caption: string
  firstHead: string
  children: ReactNode
}): ReactElement {
  return (
    <table className="usage-table">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">{firstHead}</th>
          <th scope="col" className="r">
            Calls
          </th>
          <th scope="col" className="r">
            USD
          </th>
          <th scope="col" className="r">
            Tokens in
          </th>
          <th scope="col" className="r">
            Tokens out
          </th>
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  )
}

/** "Team" and "Node" of a usage row: in-app routes (api/logs.ts usageLinks), never the server's own old-console paths. */
function UsageLinks({ atom }: { atom: UsageAtom }): ReactElement {
  const links = usageLinks(atom)
  return (
    <>
      {links.team && <Link to={links.team}>Team</Link>}
      {links.team && links.node && ' · '}
      {links.node && <Link to={links.node}>Node</Link>}
    </>
  )
}

function UsagePanel(): ReactElement {
  const usage: Usage = useUsage()
  const report = usage.report

  return (
    <div className="logs-panel usage">
      <div className="usage-controls">
        <div className="usage-periods" role="group" aria-label="Period">
          {USAGE_PERIODS.map((p) => (
            <button
              key={p.key}
              type="button"
              className={`usage-period${usage.period === p.key ? ' on' : ''}`}
              aria-pressed={usage.period === p.key}
              onClick={() => usage.setPeriod(p.key)}
            >
              {p.label}
            </button>
          ))}
        </div>
        <label className="usage-stub">
          <input type="checkbox" checked={usage.includeStub} onChange={(e) => usage.setIncludeStub(e.target.checked)} />
          Include stub rows (test runs)
        </label>
      </div>

      {usage.status === 'ready' && usage.error && (
        <div className="logs-alert" role="alert">
          <span>{usage.error}</span>
          <button type="button" className="btn ghost" onClick={usage.reload}>
            Reload
          </button>
        </div>
      )}

      {usage.status === 'loading' ? (
        <Skeleton rows={4} label="Loading usage" />
      ) : usage.status === 'error' ? (
        <div className="logs-state" role="alert">
          <h2 className="bric">Usage could not load</h2>
          <p>{usage.error}</p>
          <button type="button" className="btn" onClick={usage.reload}>
            Try again
          </button>
        </div>
      ) : report && report.totals.calls === 0 && report.providers.length === 0 ? (
        <div className="logs-state">
          <h2 className="bric">No calls in this period</h2>
          <p>When your agents make model calls, their cost and token counts show up here.</p>
          <ConnectorsPanel />
        </div>
      ) : report ? (
        <>
          <Totals report={report} />
          <section className="usage-section">
            <h3 className="usage-h3">Per day</h3>
            <DayBars report={report} />
          </section>

          {report.providers.length > 0 && (
            <section className="usage-section">
              <h3 className="usage-h3">By provider</h3>
              <UsageTable caption="Usage by provider" firstHead="Provider">
                {report.providers.map((p) => (
                  <tr key={p.key}>
                    <th scope="row">
                      {providerLabel(p.key)}
                      {p.notional && <span className="usage-tag">notional</span>}
                    </th>
                    {sums(p)}
                  </tr>
                ))}
              </UsageTable>
            </section>
          )}

          {report.teams.length > 0 && (
            <section className="usage-section">
              <h3 className="usage-h3">By team and function</h3>
              <UsageTable caption="Usage by team and function" firstHead="Team / function">
                {report.teams.map((t) => (
                  <Fragment key={t.key}>
                    <tr className="usage-team">
                      <th scope="row">{t.name}</th>
                      {sums(t)}
                    </tr>
                    {report.functions
                      .filter((f) => f.dept === t.key)
                      .map((f) => (
                        <tr className="usage-fn" key={`${t.key}:${f.fn}`}>
                          <th scope="row">{f.fn}</th>
                          {sums(f)}
                        </tr>
                      ))}
                  </Fragment>
                ))}
              </UsageTable>
            </section>
          )}

          {report.purposes.length > 0 && (
            <section className="usage-section">
              <h3 className="usage-h3">By purpose</h3>
              <UsageTable caption="Usage by purpose" firstHead="Purpose">
                {report.purposes.map((p) => (
                  <tr key={p.key}>
                    <th scope="row" title={purposeName(p.key) !== p.key ? p.key : undefined}>
                      {purposeName(p.key)}
                    </th>
                    {sums(p)}
                  </tr>
                ))}
              </UsageTable>
            </section>
          )}

          {report.atoms.length > 0 && (
            <section className="usage-section">
              <h3 className="usage-h3">Dearest atoms</h3>
              <table className="usage-table usage-atoms">
                <caption>The ten atoms that cost most</caption>
                <thead>
                  <tr>
                    <th scope="col">Atom</th>
                    <th scope="col">Team / function</th>
                    <th scope="col" className="r">
                      Calls
                    </th>
                    <th scope="col" className="r">
                      USD
                    </th>
                    <th scope="col" className="r">
                      Tokens
                    </th>
                    <th scope="col">Open</th>
                  </tr>
                </thead>
                <tbody>
                  {report.atoms.map((a) => (
                    <tr key={a.atomId}>
                      <th scope="row">
                        <code>{a.atomId}</code>
                      </th>
                      <td>{[a.dept, a.fn].filter(Boolean).join(' / ')}</td>
                      <td className="r">{count(a.calls)}</td>
                      <td className="r">{money(a.usd)}</td>
                      <td className="r">{tokensText(sumTokens(a.tokensIn, a.tokensOut))}</td>
                      <td className="usage-links">
                        <UsageLinks atom={a} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <ConnectorsPanel />
        </>
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------- connectors health sub-panel

function QuotaMeter({ provider }: { provider: ConnectorProvider }): ReactElement | null {
  const q = provider.quota
  if (!q) return null
  const windows =
    q.windows.length > 0
      ? q.windows
      : q.window !== null
        ? [{ key: q.window, label: q.window, used: q.used, resetsAt: q.resetsAt }]
        : []
  if (windows.length === 0) return null
  return (
    <div className="conn-windows">
      {windows.map((w) => (
        <div className="conn-window" key={w.key}>
          <div className="conn-window-top">
            <span className="conn-window-label">{w.label}</span>
            <span className="conn-window-used">{w.used !== null ? `${pctText(w.used)} used` : 'no figure'}</span>
          </div>
          <ProgressBar done={w.used !== null ? Math.round(w.used * 100) : 0} total={100} />
          {w.resetsAt !== null && <span className="conn-window-reset">resets {untilText(w.resetsAt)}</span>}
        </div>
      ))}
    </div>
  )
}

function ConnectorRow({ provider }: { provider: ConnectorProvider }): ReactElement {
  const today = provider.today
  return (
    <div className="conn-row" data-tone={healthTone(provider)} data-provider={provider.name}>
      <div className="conn-head">
        <b>{providerLabel(provider.name)}</b>
        <TonePill tone={healthTone(provider)}>{healthWord(provider)}</TonePill>
        {provider.planLabel && <span className="conn-plan">{provider.planLabel}</span>}
      </div>
      <div className="conn-quota" data-tone={quotaTone(provider.quota)}>
        {quotaWord(provider.quota)}
      </div>
      <QuotaMeter provider={provider} />
      <div className="conn-today">
        Today: {count(today.calls)} calls, {tokensText(today.tokens)} tokens
        {today.usd !== null ? `, ${money(today.usd)}` : ''}
      </div>
      {provider.health.reason && <div className="conn-reason">{provider.health.reason}</div>}
    </div>
  )
}

function ConnectorsBody({ data }: { data: ConnectorsStatus }): ReactElement {
  const next = nextReset(data, Date.now())
  if (data.providers.length === 0) return <p className="usage-empty">No connector is configured.</p>
  return (
    <>
      <div className="conn-rows">
        {data.providers.map((p) => (
          <ConnectorRow key={p.name} provider={p} />
        ))}
      </div>
      <p className="conn-next">
        {next ? `Next quota reset: ${untilText(next.at)} (${providerLabel(next.provider)}).` : 'No quota reset is pending.'}
      </p>
    </>
  )
}

function ConnectorsPanel(): ReactElement {
  const conn: Connectors = useConnectors()
  return (
    <section className="usage-section conn">
      <div className="usage-sechd">
        <h3 className="usage-h3">Connectors</h3>
        {conn.status === 'ready' && (
          <button type="button" className="btn ghost conn-refresh" onClick={conn.reload}>
            Refresh
          </button>
        )}
      </div>
      {conn.status === 'ready' && conn.error && (
        <div className="logs-alert" role="alert">
          <span>{conn.error}</span>
        </div>
      )}
      {conn.status === 'loading' ? (
        <Skeleton rows={2} label="Loading the connectors" />
      ) : conn.status === 'error' ? (
        <div className="logs-alert" role="alert">
          <span>{conn.error}</span>
          <button type="button" className="btn ghost" onClick={conn.reload}>
            Try again
          </button>
        </div>
      ) : conn.data ? (
        <ConnectorsBody data={conn.data} />
      ) : null}
    </section>
  )
}
