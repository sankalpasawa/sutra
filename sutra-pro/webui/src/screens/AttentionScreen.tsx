import type { ReactElement } from 'react'
import { useCallback, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../components/ui/Icon'
import { Pill } from '../components/ui/Pill'
import { useAttention } from '../hooks/useAttention'
import {
  answerQuestion,
  decideCard,
  decideSession,
  optionText,
  questionBody,
  retryTask,
  waitedWords,
} from '../api/attention'
import type { HeadsUpRow, NeedsYouItem } from '../api/attention'
import '../styles/attention-cards.css'

/** Per-card answer progress — pending while the POST is in flight, then done or
 *  failed (RULE 7: these POSTs resume a run, so they are only ever reached by a
 *  real click in the served app; tests drive them with a stubbed fetch). */
type AnswerStatus = 'pending' | 'done' | 'failed'
interface Answer {
  status: AnswerStatus
  error?: string
}

const DISMISS_KEY = 'sutra.attention.dismissed'

/** Heads-up problems the owner pressed "Got it" on — a per-viewer convenience kept
 *  in localStorage (wrapped; a blocked / private store just means nothing is hidden). */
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

const errorWords = (err: unknown): string =>
  err instanceof Error && err.message ? err.message : 'That did not go through'

/** Attention — the owner's front door. What waits for them is answered IN PLACE
 *  (a team question's options, an approval's choices), and what happened to the
 *  teams lately shows in a Heads up lane and a Just finished list. Agents keep
 *  working; they surface here only when they need the owner. */
export function AttentionScreen(): ReactElement {
  const { state, reload } = useAttention()
  const navigate = useNavigate()
  const [answers, setAnswers] = useState<Record<string, Answer>>({})
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const [dismissed, setDismissed] = useState<Set<string>>(readDismissed)

  const run = useCallback(
    async (key: string, fn: () => Promise<void>): Promise<void> => {
      setAnswers((a) => ({ ...a, [key]: { status: 'pending' } }))
      try {
        await fn()
        setAnswers((a) => ({ ...a, [key]: { status: 'done' } }))
        reload()
      } catch (err) {
        setAnswers((a) => ({ ...a, [key]: { status: 'failed', error: errorWords(err) } }))
      }
    },
    [reload],
  )

  const dismiss = useCallback((taskId: string): void => {
    setDismissed((prev) => {
      const next = new Set(prev)
      next.add(taskId)
      writeDismissed(next)
      return next
    })
  }, [])

  const openProject = useCallback(
    (projectId: string | null): void => {
      if (projectId) navigate(`/project/${projectId}`)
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
        {state.status === 'ready' && waitingCount > 0 && (
          <div className="att-count">{waitingCount} waiting</div>
        )}
      </div>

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
                    <NeedsCard
                      key={item.messageId}
                      item={item}
                      answer={answers[`m${item.messageId}`]}
                      draft={drafts[item.messageId] ?? ''}
                      onDraft={(v) => setDrafts((d) => ({ ...d, [item.messageId]: v }))}
                      onOption={(i) => run(`m${item.messageId}`, () => answerQuestion(item.sessionId, optionText(i)))}
                      onSend={(text) => run(`m${item.messageId}`, () => answerQuestion(item.sessionId, text))}
                      onDecide={(label) => run(`m${item.messageId}`, () => decideCard(decideSession(item), item.messageId, label))}
                    />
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
                      answer={answers[`t${row.taskId}`]}
                      onRetry={() => run(`t${row.taskId}`, () => retryTask(row.taskId))}
                      onDismiss={() => dismiss(row.taskId)}
                      onOpen={() => openProject(row.projectId)}
                    />
                  ))}
                  {quiet.map((row) => (
                    <QuietRow key={row.taskId} row={row} onOpen={() => openProject(row.projectId)} />
                  ))}
                </div>
              </section>
            )}

            {finished.length > 0 && (
              <section className="atc-sec" aria-labelledby="att-done-h">
                <div className="atc-sechd">
                  <h2 className="atc-sech" id="att-done-h">
                    Just finished
                  </h2>
                </div>
                <ul className="atc-fins">
                  {finished.map((row) => (
                    <FinishedRow key={row.taskId} row={row} onOpen={() => openProject(row.projectId)} />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/* ------------------------------ needs-you card ---------------------------- */

function AnswerNote({ answer }: { answer?: Answer }): ReactElement | null {
  if (!answer) return null
  if (answer.status === 'pending') return <p className="atc-note atc-note-busy">Sending your answer…</p>
  if (answer.status === 'done') return <p className="atc-note atc-note-ok">Answer sent. The team is picking it up.</p>
  return (
    <p className="atc-note atc-note-bad" role="alert">
      {answer.error ?? 'That did not go through'}
    </p>
  )
}

function NeedsCard({
  item,
  answer,
  draft,
  onDraft,
  onOption,
  onSend,
  onDecide,
}: {
  item: NeedsYouItem
  answer?: Answer
  draft: string
  onDraft: (v: string) => void
  onOption: (index: number) => void
  onSend: (text: string) => void
  onDecide: (label: string) => void
}): ReactElement {
  const busy = answer?.status === 'pending'
  const done = answer?.status === 'done'
  const who = item.deptName || (item.kind === 'question' ? 'A team' : 'Asha')
  const waited = waitedWords(item.waitingS)
  const body = questionBody(item.text)
  const isCard = item.kind === 'approval' || item.kind === 'node_approval'
  const lead = item.kind === 'approval' ? 'needs your OK' : item.kind === 'node_approval' ? 'has a question' : 'needs an answer'

  return (
    <article className={`atc-card atc-${item.kind}`} data-msg={item.messageId}>
      <header className="atc-head">
        <span className="atc-who">
          <b>{who}</b> {lead}
        </span>
        <span className="atc-meta">
          {item.stale && <Pill tone="amber">waiting a while</Pill>}
          {waited && <span className="atc-waited">{waited}</span>}
        </span>
      </header>

      <p className="atc-q">{body || 'Needs your input'}</p>

      <AnswerNote answer={answer} />

      {!done &&
        (isCard || item.options.length > 0 ? (
          <div className="atc-opts">
            {item.options.map((label, i) => (
              <button
                key={`${i}-${label}`}
                type="button"
                className="atc-btn atc-opt"
                disabled={busy}
                onClick={() => (isCard ? onDecide(label) : onOption(i))}
              >
                {label}
              </button>
            ))}
          </div>
        ) : (
          <div className="atc-reply">
            <textarea
              className="atc-box"
              rows={2}
              value={draft}
              disabled={busy}
              aria-label={`Your answer to ${who}`}
              placeholder="Your answer"
              onChange={(e) => onDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  if (draft.trim()) onSend(draft.trim())
                }
              }}
            />
            <button
              type="button"
              className="atc-btn atc-btn-solid atc-send"
              disabled={busy || !draft.trim()}
              onClick={() => onSend(draft.trim())}
            >
              <Icon name="send" size={15} /> Send
            </button>
          </div>
        ))}
    </article>
  )
}

/* ------------------------------ heads-up ---------------------------------- */

function HeadsUpCard({
  row,
  answer,
  onRetry,
  onDismiss,
  onOpen,
}: {
  row: HeadsUpRow
  answer?: Answer
  onRetry: () => void
  onDismiss: () => void
  onOpen: () => void
}): ReactElement {
  const busy = answer?.status === 'pending'
  const done = answer?.status === 'done'
  const since = waitedWords(row.sinceS)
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

function QuietRow({ row, onOpen }: { row: HeadsUpRow; onOpen: () => void }): ReactElement {
  const since = waitedWords(row.sinceS)
  return (
    <article className="atc-card atc-quiet atc-tone-warn" data-task={row.taskId}>
      <header className="atc-head">
        <span className="atc-who">
          <b>{row.deptName || 'A team'}</b>
        </span>
        {since && <span className="atc-waited">quiet {since}</span>}
      </header>
      <p className="atc-q">{row.text || 'This team has gone quiet.'}</p>
      {row.projectId && (
        <div className="atc-opts">
          <button type="button" className="atc-btn" onClick={onOpen}>
            Open project
          </button>
        </div>
      )}
    </article>
  )
}

function FinishedRow({ row, onOpen }: { row: HeadsUpRow; onOpen: () => void }): ReactElement {
  const since = waitedWords(row.sinceS)
  const openable = Boolean(row.projectId)
  return (
    <li className={`atc-fin atc-tone-${row.tone}`}>
      <span className="atc-fdot" aria-hidden="true" />
      <span className="atc-fmain">
        <span className="atc-fname">{row.deptName || 'A team'}</span>
        {row.title && <span className="atc-fsub">{row.title}</span>}
      </span>
      <span className="atc-fwhen">{since ? `Done · ${since} ago` : 'Done'}</span>
      {openable && (
        <button type="button" className="atc-btn atc-btn-sm" onClick={onOpen}>
          Open
        </button>
      )}
    </li>
  )
}
