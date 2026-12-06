import type { ReactElement } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Disclosure } from '../components/ui/Disclosure'
import { Pagination } from '../components/ui/Pagination'
import { pageSlice, usePagedList } from '../hooks/usePagedList'
import { routeOfRef } from '../lib/routes'
import { NeedsCard, elapsedLabel } from '../components/attention/NeedsCard'
import type { Answer } from '../components/attention/NeedsCard'
import { useNeedsAnswers } from '../hooks/useNeedsAnswers'
import { useAttention } from '../hooks/useAttention'
import { useLimits } from '../hooks/useSettings'
import { needsYouLimitLine } from '../api/settings'
import { useNotifications } from '../hooks/useNotifications'
import { fetchNotifyPrefs } from '../api/notify'
import type { NotifyPrefs } from '../hooks/useNotifications'
import { retryTask } from '../api/attention'
import type { HeadsUpRow } from '../api/attention'
import { saveAsRecipe } from '../api/recipes'
import { canContinue, newRun, startFromRun } from '../api/startFrom'
import '../styles/attention-cards.css'
import '../styles/start-home.css'

const DISMISS_KEY = 'sutra.attention.dismissed'
/** Finished rows on one page of "Finished lately" (D537 pager; the old "+N more" is gone). */
const FINISHED_PAGE = 10

function readDismissed(): Set<string> {
  try {
    const raw = localStorage.getItem(DISMISS_KEY)
    const ids = raw ? (JSON.parse(raw) as unknown) : []
    return new Set(Array.isArray(ids) ? ids.map(String) : [])
  } catch {
    return new Set()
  }
}
function writeDismissed(ids: Set<string>): void {
  try {
    localStorage.setItem(DISMISS_KEY, JSON.stringify([...ids]))
  } catch {
    /* no store: the dismissal lives for this session only */
  }
}

/** Attention — the owner's front door. What waits is answered IN PLACE; what happened to the teams
 *  shows in a Heads up lane and a Just finished list; the tab title and desktop notices (quiet hours
 *  and an hourly cap obeyed) keep the owner aware while the app is in the background. */
export function AttentionScreen(): ReactElement {
  const { state, reload, elapsedMs } = useAttention()
  const limits = useLimits()
  const limitLine = needsYouLimitLine(limits.state.status === 'ready' ? limits.state.data : null)
  const navigate = useNavigate()
  const [dismissed, setDismissed] = useState<Set<string>>(readDismissed)
  const [prefs, setPrefs] = useState<NotifyPrefs>({ quiet: null, nudges: null })
  const { cardProps, openProject, answers, run } = useNeedsAnswers(reload)

  const dismiss = useCallback((taskId: string): void => {
    setDismissed((prev) => {
      const next = new Set(prev)
      next.add(taskId)
      writeDismissed(next)
      return next
    })
  }, [])

  /** "Open its chat" (heads_up_view.js chatButton): the team's page, where its chat lives. */
  const openChat = useCallback(
    (row: HeadsUpRow): void => {
      navigate(routeOfRef({ projectId: row.projectId, deptId: row.deptId }))
    },
    [navigate],
  )

  const needs = state.status === 'ready' ? state.data.needs : []
  const heads = state.status === 'ready' ? state.data.heads : []

  const problems = useMemo(
    () => heads.filter((h) => h.kind === 'problem' && !dismissed.has(h.taskId)),
    [heads, dismissed],
  )
  const quiet = useMemo(() => heads.filter((h) => h.kind === 'quiet'), [heads])
  const finished = useMemo(() => heads.filter((h) => h.kind === 'finished'), [heads])

  const waitingCount = needs.length + problems.length

  // Read the owner's quiet hours + hourly cap once; unknown stays {null, null}.
  useEffect(() => {
    let alive = true
    fetchNotifyPrefs()
      .then((p) => alive && setPrefs(p))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  // Tab-title count + desktop notices. onOpen brings the owner to the thing that pinged them.
  const notify = useNotifications(needs, heads, dismissed, prefs, (ref) => {
    if (ref.kind === 'finished' || ref.kind === 'problem') {
      const row = heads.find((h) => h.taskId === ref.taskId)
      if (row?.projectId) navigate(routeOfRef({ projectId: row.projectId, deptId: row.deptId }))
    }
  })

  return (
    <div className="att">
      <div className="topbar att-top">
        <div>
          <h1 className="bric">Attention</h1>
          <div className="sub">
            Everything waiting on you — questions and approvals you answer right here, and what the teams have been up to.
            Agents keep working; they pause here only when they need you.
          </div>
        </div>
        {state.status === 'ready' && waitingCount > 0 && <div className="att-count">{waitingCount} waiting</div>}
      </div>

      {notify.shouldOffer && (
        <div className="att-notify-offer" role="region" aria-label="Desktop notices">
          <span>
            Get a desktop notice when a team needs you, even while Sutra Pro is in the background.
          </span>
          <span className="att-notify-acts">
            <button type="button" className="atc-btn atc-btn-solid" onClick={notify.enable}>
              Turn on notices
            </button>
            <button type="button" className="atc-btn atc-ghost" onClick={notify.decline}>
              No thanks
            </button>
          </span>
        </div>
      )}

      <div className="att-scroll">
        {state.status === 'loading' ? (
          <div className="att-loading" aria-busy="true" aria-label="Loading what needs you">
            <div className="att-skel" />
            <div className="att-skel" />
            <div className="att-skel" />
          </div>
        ) : state.status === 'error' ? (
          <div className="att-empty" role="alert">
            <div className="att-empty-badge att-badge-bad">Could not load</div>
            <h2 className="bric">Attention is not available right now</h2>
            <p>{state.message}</p>
            <button type="button" className="atc-btn atc-btn-solid" onClick={reload}>
              Try again
            </button>
          </div>
        ) : needs.length === 0 && problems.length === 0 && quiet.length === 0 && finished.length === 0 ? (
          <div className="att-empty">
            <div className="att-empty-badge">All clear</div>
            <h2 className="bric">Nothing needs you right now</h2>
            <p>
              When a team has a question or an approval, it appears here to answer in place. What the teams finish shows
              up too, so you always know where things stand.
            </p>
          </div>
        ) : (
          <>
            {limitLine && (
              <div className="needs-you-limit" role="status">
                {limitLine}
              </div>
            )}
            <section className="atc-sec" aria-labelledby="att-needs-h">
              <div className="atc-sechd">
                <h2 className="atc-sech" id="att-needs-h">
                  Needs you
                </h2>
                {needs.length > 0 && <span className="atc-secn">{needs.length}</span>}
              </div>
              {needs.length === 0 ? (
                <p className="atc-calm">
                  <span className="atc-ok" aria-hidden="true" /> Nothing is waiting on your answer.
                </p>
              ) : (
                <div className="atc-cards">
                  {needs.map((item) => (
                    <NeedsCard key={item.messageId} item={item} elapsedMs={elapsedMs} {...cardProps(item)} />
                  ))}
                </div>
              )}
            </section>

            {(problems.length > 0 || quiet.length > 0) && (
              <section className="atc-sec" aria-labelledby="att-heads-h">
                <div className="atc-sechd">
                  <h2 className="atc-sech" id="att-heads-h">
                    Heads up
                  </h2>
                  {problems.length > 0 && <span className="atc-secn">{problems.length}</span>}
                </div>
                <div className="atc-cards">
                  {problems.map((row) => (
                    <HeadsUpCard
                      key={row.taskId}
                      row={row}
                      elapsedMs={elapsedMs}
                      answer={answers[`t${row.taskId}`]}
                      onRetry={() => run(`t${row.taskId}`, () => retryTask(row.taskId))}
                      onDismiss={() => dismiss(row.taskId)}
                      onOpen={() => openProject(row.projectId)}
                      onOpenChat={() => openChat(row)}
                    />
                  ))}
                  {quiet.map((row) => (
                    <QuietRow key={row.taskId} row={row} elapsedMs={elapsedMs} onOpen={() => openProject(row.projectId)} onOpenChat={() => openChat(row)} />
                  ))}
                </div>
              </section>
            )}

            {finished.length > 0 && <FinishedLately rows={finished} elapsedMs={elapsedMs} onOpen={openProject} />}
          </>
        )}
      </div>
    </div>
  )
}

/* ------------------------------ heads-up ---------------------------------- */

function HeadsUpCard({
  row,
  elapsedMs,
  answer,
  onRetry,
  onDismiss,
  onOpen,
  onOpenChat,
}: {
  row: HeadsUpRow
  elapsedMs: number
  answer?: Answer
  onRetry: () => void
  onDismiss: () => void
  onOpen: () => void
  onOpenChat: () => void
}): ReactElement {
  const busy = answer?.status === 'pending'
  const done = answer?.status === 'done'
  const since = elapsedLabel(row.sinceS, elapsedMs)
  return (
    <article className={`atc-card atc-prob atc-tone-${row.tone}`} data-task={row.taskId}>
      <header className="atc-head">
        <span className="atc-who">
          <b>{row.deptName || 'A team'}</b>
        </span>
        {since && <span className="atc-waited">{since} ago</span>}
      </header>
      <p className="atc-q">{row.text || 'This work stopped.'}</p>
      {row.outcome && <p className="atc-outcome">{row.outcome}</p>}
      {answer?.status === 'failed' && (
        <p className="atc-note atc-note-bad" role="alert">
          {answer.error}
        </p>
      )}
      {done ? (
        <p className="atc-note atc-note-ok">Started again. It is back with the team.</p>
      ) : (
        <div className="atc-opts">
          {row.retry && (
            <button type="button" className="atc-btn atc-btn-solid" disabled={busy} onClick={onRetry}>
              {busy ? 'Starting…' : 'Try again'}
            </button>
          )}
          <button type="button" className="atc-btn" onClick={onOpenChat}>
            Open its chat
          </button>
          {row.projectId && (
            <button type="button" className="atc-btn" onClick={onOpen}>
              Open project
            </button>
          )}
          <button type="button" className="atc-btn atc-ghost" onClick={onDismiss}>
            Got it
          </button>
        </div>
      )}
    </article>
  )
}

function QuietRow({ row, elapsedMs, onOpen, onOpenChat }: { row: HeadsUpRow; elapsedMs: number; onOpen: () => void; onOpenChat: () => void }): ReactElement {
  const since = elapsedLabel(row.sinceS, elapsedMs)
  return (
    <article className="atc-card atc-quiet atc-tone-warn" data-task={row.taskId}>
      <header className="atc-head">
        <span className="atc-who">
          <b>{row.deptName || 'A team'}</b>
        </span>
        {since && <span className="atc-waited">quiet {since}</span>}
      </header>
      <p className="atc-q">{row.text || 'This team has gone quiet.'}</p>
      <div className="atc-opts">
        <button type="button" className="atc-btn" onClick={onOpenChat}>
          Open its chat
        </button>
        {row.projectId && (
          <button type="button" className="atc-btn" onClick={onOpen}>
            Open project
          </button>
        )}
      </div>
    </article>
  )
}

/* ------------------------------ finished ---------------------------------- */

/** "Finished lately (N)": closed until opened, then a numbered pager of 10 rows a page. Closed rows are not
 *  mounted. Needs-you and problem cards are never paged (they wait on the owner). */
function FinishedLately({
  rows,
  elapsedMs,
  onOpen,
}: {
  rows: HeadsUpRow[]
  elapsedMs: number
  onOpen: (projectId: string | null) => void
}): ReactElement {
  const paged = usePagedList({ total: rows.length, defaultSize: FINISHED_PAGE, mode: 'state' })
  return (
    <section className="atc-sec">
      <Disclosure title={`Finished lately (${rows.length})`}>
        <ul className="atc-fins" tabIndex={-1} data-paged-heading>
          {pageSlice(rows, paged).map((row) => (
            <FinishedRow key={row.taskId} row={row} elapsedMs={elapsedMs} onOpen={() => onOpen(row.projectId)} />
          ))}
        </ul>
        <Pagination list={paged} label="Finished runs" />
      </Disclosure>
    </section>
  )
}

/** A finished run: open it, or continue it — "Start from this" keeps the plan and files and takes a
 *  change request, "+ New run" starts the same team fresh. Both WIRE a run (quota), reached only by
 *  the owner's click; tests stub fetch. */
function FinishedRow({ row, elapsedMs, onOpen }: { row: HeadsUpRow; elapsedMs: number; onOpen: () => void }): ReactElement {
  const since = elapsedLabel(row.sinceS, elapsedMs)
  const openable = Boolean(row.projectId)
  const [mode, setMode] = useState<'from' | 'new' | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const canContinueRun = canContinue(row.status) && Boolean(row.deptId)
  const navigate = useNavigate()

  async function recipe(): Promise<void> {
    if (!row.projectId || busy) return
    setBusy(true)
    setNote('')
    try {
      // hand the real draft to Recipes, which opens its editor prefilled — a draft the
      // owner cannot keep is the same as no draft (the audit's dead-control finding)
      const draft = await saveAsRecipe(row.projectId)
      navigate('/recipes', { state: { recipeDraft: draft, recipeDraftFrom: row.title || 'this run' } })
    } catch (err) {
      setNote(err instanceof Error && err.message ? err.message : 'That did not work. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function go(): Promise<void> {
    const words = text.trim()
    if ((mode === 'from' && !words) || busy || !row.deptId) return
    setBusy(true)
    setNote('')
    try {
      if (mode === 'from') await startFromRun(row.deptId, row.taskId, words)
      else await newRun(row.deptId, words || 'Start a fresh run.')
      setNote('Started. It is back with the team.')
      setMode(null)
      setText('')
    } catch (err) {
      setNote(err instanceof Error && err.message ? err.message : 'That did not work. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className={`atc-fin atc-tone-${row.tone}`}>
      <div className="atc-finrow">
        <span className="atc-fdot" aria-hidden="true" />
        <span className="atc-fmain">
          <span className="atc-fname">{row.deptName || 'A team'}</span>
          {row.title && <span className="atc-fsub">{row.title}</span>}
        </span>
        <span className="atc-fwhen">{since ? `Done · ${since} ago` : 'Done'}</span>
        <span className="atc-fins-acts">
          {canContinueRun && (
            <>
              <button type="button" className="atc-btn atc-btn-sm" onClick={() => setMode(mode === 'from' ? null : 'from')}>
                Start from this
              </button>
              <button type="button" className="atc-btn atc-btn-sm" onClick={() => setMode(mode === 'new' ? null : 'new')}>
                + New run
              </button>
            </>
          )}
          {openable && (
            <button type="button" className="atc-btn atc-btn-sm" disabled={busy} onClick={() => void recipe()}>
              Save as recipe
            </button>
          )}
          {openable && (
            <button type="button" className="atc-btn atc-btn-sm" onClick={onOpen}>
              Open
            </button>
          )}
        </span>
      </div>
      {mode && (
        <div className="atc-startfrom">
          <textarea
            rows={2}
            value={text}
            disabled={busy}
            aria-label={mode === 'from' ? 'What should change?' : 'What should the new run do?'}
            placeholder={mode === 'from' ? 'What should change? The team keeps the plan and files of this run.' : 'What should the new run do? (optional)'}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="atc-startfrom-acts">
            <button type="button" className="atc-btn atc-btn-solid atc-btn-sm" disabled={busy || (mode === 'from' && !text.trim())} onClick={() => void go()}>
              {busy ? 'Starting…' : 'Start'}
            </button>
            <button type="button" className="atc-btn atc-ghost atc-btn-sm" disabled={busy} onClick={() => setMode(null)}>
              Cancel
            </button>
          </div>
          {note && <p className="atc-note atc-note-busy" role="status">{note}</p>}
        </div>
      )}
      {!mode && note && (
        <p className="atc-note atc-note-busy atc-fin-note" role="status">
          {note}
        </p>
      )}
    </li>
  )
}
