import type { ReactElement } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ClampText } from '../components/ui/ClampText'
import { Disclosure } from '../components/ui/Disclosure'
import { Icon } from '../components/ui/Icon'
import { Pagination } from '../components/ui/Pagination'
import { Pill } from '../components/ui/Pill'
import { pageSlice, usePagedList } from '../hooks/usePagedList'
import { routeOfRef } from '../lib/routes'
import { LIVE } from '../api/config'
import { useAttention } from '../hooks/useAttention'
import { useLimits } from '../hooks/useSettings'
import { needsYouLimitLine } from '../api/settings'
import { useNotifications } from '../hooks/useNotifications'
import { fetchNotifyPrefs } from '../api/notify'
import type { NotifyPrefs } from '../hooks/useNotifications'
import {
  NAME_CHARS,
  answerQuestion,
  cardOptions,
  decideCard,
  decideSession,
  filesFailedWords,
  nameAndApprove,
  namedAdd,
  optionText,
  questionBody,
  raiseAnswer,
  raiseFromText,
  raiseStopped,
  retryTask,
  waitedWords,
} from '../api/attention'
import type { HeadsUpRow, NamedProjectExtras, NeedsYouItem } from '../api/attention'
import { checkFiles } from '../api/newProject'
import type { Access } from '../api/newProject'
import { AddFilesButton, FileChips, FolderPick } from '../components/ui/ProjectSourcePick'
import { fmtUsd, parseBudget } from '../api/engineSettings'
import { canContinue, newRun, saveAsRecipe, startFromRun } from '../api/startFrom'
import '../styles/attention-cards.css'
import '../styles/attention-answer-extras.css'
// the "Name it…" box asks for a folder and files with the New project screen's own controls, so it
// asks for their sheet too (.npf-*, .np-folder, .file-chip)
import '../styles/new-project.css'
import '../styles/attention-source.css'
import '../styles/start-home.css'

/** Per-card answer progress — pending while the POST is in flight, then done or
 *  failed (RULE 7: these POSTs resume a run, so they are only ever reached by a
 *  real click in the served app; tests drive them with a stubbed fetch). */
type AnswerStatus = 'pending' | 'done' | 'failed'
interface Answer {
  status: AnswerStatus
  error?: string
  /** D427/D451: the project a "Name it…" yes made when one of its files could not be added. The
   *  project stands, so the card still offers to open it (create_project.js:222-226). */
  projectId?: string
}

const DISMISS_KEY = 'sutra.attention.dismissed'
/** Finished rows on one page of "Finished lately" (D530 pager; the old "+N more" is gone). */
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

const errorWords = (err: unknown): string =>
  err instanceof Error && err.message ? err.message : 'That did not go through'

/** A waited/since label advanced by the elapsed time since the last read (heads_up_view.js
 *  waitedSeconds): null stays ''. */
const elapsedLabel = (base: number | null, elapsedMs: number): string =>
  base == null ? '' : waitedWords(base + Math.floor(elapsedMs / 1000))

/** Attention — the owner's front door. What waits is answered IN PLACE; what happened to the teams
 *  shows in a Heads up lane and a Just finished list; the tab title and desktop notices (quiet hours
 *  and an hourly cap obeyed) keep the owner aware while the app is in the background. */
export function AttentionScreen(): ReactElement {
  const { state, reload, elapsedMs } = useAttention()
  const limits = useLimits()
  const limitLine = needsYouLimitLine(limits.state.status === 'ready' ? limits.state.data : null)
  const navigate = useNavigate()
  const [answers, setAnswers] = useState<Record<string, Answer>>({})
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const [dismissed, setDismissed] = useState<Set<string>>(readDismissed)
  const [prefs, setPrefs] = useState<NotifyPrefs>({ quiet: null, nudges: null })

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

  /** Where a project id opens: a plan id (`prj_…`) is a plan page, any other id is a team (routes.ts). The
   *  same id is offered as both, so the id's own shape decides. */
  const openProject = useCallback(
    (projectId: string | null): void => {
      if (projectId) navigate(routeOfRef({ projectId, deptId: projectId }))
    },
    [navigate],
  )

  /** D427 — "Name it…": the yes, the name, the folder and the files go in one go, and then the new
   *  project's PAGE opens, the way the old box finished (create_project.js:177-181, :221-227). The
   *  feeds are re-read first, so the card that asked is gone when the owner comes back. A file that
   *  could not be added does not undo the project: the card says which, and offers to open it. */
  const nameProject = useCallback(
    (messageId: number, changeId: string, ref: string, name: string, extras: NamedProjectExtras): void => {
      const key = `m${messageId}`
      setAnswers((a) => ({ ...a, [key]: { status: 'pending' } }))
      void (async () => {
        try {
          const made = await nameAndApprove(changeId, ref, name, extras)
          if (made.failed.length > 0) {
            setAnswers((a) => ({
              ...a,
              [key]: { status: 'failed', error: filesFailedWords(made.failed), projectId: made.projectId },
            }))
            reload()
            return
          }
          setAnswers((a) => ({ ...a, [key]: { status: 'done' } }))
          reload()
          if (made.projectId) navigate(routeOfRef({ projectId: made.projectId, deptId: made.projectId }))
        } catch (err) {
          setAnswers((a) => ({ ...a, [key]: { status: 'failed', error: errorWords(err) } }))
        }
      })()
    },
    [navigate, reload],
  )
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

  // Read the owner's quiet hours + hourly cap once (LIVE); unknown stays {null, null}.
  useEffect(() => {
    if (!LIVE) return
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
                    <NeedsCard
                      key={item.messageId}
                      item={item}
                      elapsedMs={elapsedMs}
                      answer={answers[`m${item.messageId}`]}
                      draft={drafts[item.messageId] ?? ''}
                      onDraft={(v) => setDrafts((d) => ({ ...d, [item.messageId]: v }))}
                      onOption={(i) => run(`m${item.messageId}`, () => answerQuestion(item.sessionId, optionText(i)))}
                      onSend={(text) => run(`m${item.messageId}`, () => answerQuestion(item.sessionId, text))}
                      onDecide={(label) => run(`m${item.messageId}`, () => decideCard(decideSession(item), item.messageId, label))}
                      onNamed={(changeId, ref, name, extras) => nameProject(item.messageId, changeId, ref, name, extras)}
                      onOpenProject={openProject}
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
  elapsedMs,
  answer,
  draft,
  onDraft,
  onOption,
  onSend,
  onDecide,
  onNamed,
  onOpenProject,
}: {
  item: NeedsYouItem
  elapsedMs: number
  answer?: Answer
  draft: string
  onDraft: (v: string) => void
  onOption: (index: number) => void
  onSend: (text: string) => void
  onDecide: (label: string) => void
  /** D427: say yes to the change, name the project it starts and give it a folder and files, in one call. */
  onNamed: (changeId: string, ref: string, name: string, extras: NamedProjectExtras) => void
  onOpenProject: (projectId: string | null) => void
}): ReactElement {
  const busy = answer?.status === 'pending'
  const done = answer?.status === 'done'
  const who = item.deptName || (item.kind === 'question' ? 'A team' : 'Asha')
  const waited = elapsedLabel(item.waitingS, elapsedMs)
  const body = questionBody(item.text)
  const isCard = item.kind === 'approval' || item.kind === 'node_approval'
  const lead = item.kind === 'approval' ? 'needs your OK' : item.kind === 'node_approval' ? 'has a question' : 'needs an answer'
  // A card with no options of its own still gets the old front door's default yes/no (front_door.js:168-170).
  const opts = cardOptions(item)
  // D427: an approval that would START a project is named first — its yes button opens the name box.
  const add = namedAdd(item)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState(add?.name ?? '')
  // D427/D451: the same two questions the old Create project box asked beside the name.
  const [folder, setFolder] = useState('')
  const [access, setAccess] = useState<Access | null>(null)
  const [editingFolder, setEditingFolder] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const problems = checkFiles(files)
  const cleanName = name.trim()
  // a picked folder waits for its trust answer, and a typed path for "Use folder" (create_project.js:35-40)
  const canName =
    cleanName !== '' && cleanName.length <= NAME_CHARS && !editingFolder && !(folder.trim() !== '' && !access)
  const createNamed = (): void => {
    if (!add || !canName || busy) return
    onNamed(add.changeId, add.ref, cleanName, {
      folder,
      access,
      files: files.filter((_, i) => !problems[i]),
    })
  }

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

      <ClampText className="atc-q" text={body || 'Needs your input'} />

      <AnswerNote answer={answer} />

      {!done &&
        (opts.length > 0 ? (
          <div className="atc-opts">
            {opts.map((opt, i) =>
              add && i === 0 ? (
                <button
                  key="atc-name-it"
                  type="button"
                  className="atc-btn atc-opt atc-name-open"
                  disabled={busy}
                  aria-expanded={naming}
                  onClick={() => setNaming((o) => !o)}
                >
                  Name it…
                </button>
              ) : (
                <button
                  key={`${i}-${opt.send}`}
                  type="button"
                  className="atc-btn atc-opt"
                  disabled={busy}
                  onClick={() => (isCard ? onDecide(opt.send) : onOption(i))}
                >
                  {opt.label}
                </button>
              ),
            )}
          </div>
        ) : (
          <div className="atc-reply">
            <textarea
              className="atc-box"
              rows={3}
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

      {/* D427 + D451: the project this yes would start is named here, and the name, the owner's
          folder (with what the team may do there) and its files all ride with the real decision
          (POST /api/chart/changes/{id}/decision {approve, names, folder?, access?}, then
          POST /api/teams/{project}/files). The New project screen's own controls, not a copy. */}
      {!done && add && naming && (
        <div className="atc-name npf">
          <label htmlFor={`atc-name-${item.messageId}`}>Project name</label>
          <input
            id={`atc-name-${item.messageId}`}
            className="atc-namebox"
            type="text"
            value={name}
            maxLength={NAME_CHARS}
            autoComplete="off"
            autoFocus
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                createNamed()
              }
            }}
          />

          <FolderPick
            name={cleanName}
            folder={folder}
            access={access}
            editing={editingFolder}
            busy={busy}
            onFolder={(picked, chosen) => {
              setFolder(picked)
              setAccess(chosen)
            }}
            onEditing={setEditingFolder}
          />

          <div className="atc-name-files">
            <AddFilesButton busy={busy} onPick={(picked) => setFiles((prev) => [...prev, ...picked])} />
            <span className="atc-name-hint">
              Files are kept with the project. Every run and chat of it can read them. They stay on this computer.
            </span>
          </div>
          <FileChips
            files={files}
            problems={problems}
            busy={busy}
            onRemove={(i) => setFiles((prev) => prev.filter((_, j) => j !== i))}
          />

          <div className="atc-name-acts">
            <button
              type="button"
              className="atc-btn atc-btn-solid atc-btn-sm"
              disabled={busy || !canName}
              onClick={createNamed}
            >
              {busy ? 'Creating…' : 'Create project'}
            </button>
            <button type="button" className="atc-btn atc-ghost atc-btn-sm" disabled={busy} onClick={() => setNaming(false)}>
              Cancel
            </button>
          </div>
          <p className="atc-name-hint">Sutra suggests this name for the new project. Change it if you like.</p>
        </div>
      )}

      {/* The project was made but a file was not: it stands, so the way into it stays (create_project.js:121). */}
      {answer?.status === 'failed' && answer.projectId && (
        <div className="atc-name-acts">
          <button
            type="button"
            className="atc-btn atc-btn-solid atc-btn-sm"
            onClick={() => onOpenProject(answer.projectId ?? null)}
          >
            Open the project
          </button>
        </div>
      )}

      {/* D423: only a team's own question is ever about money — the engine writes the "[adds $Z]"
          tail on a question's options (j2.py:2658), and the old front door drew the dollar box on
          question cards alone, never on an approval (front_door.js:148-178 vs :194-196). */}
      {!done && item.kind === 'question' && <RaiseBox text={item.text} busy={busy} onSend={onSend} />}
    </article>
  )
}

/** D423 — the dollar raise of a budget question (front_door.js:194-196, budget_chip.js raiseHtml).
 *  The suggested amount is filled in from the question's own "[adds $Z]" tail; the owner may type
 *  their own, and it goes out through the card's REAL answer path as the words code reads back
 *  ("Add $N and keep going", j2.py:108). A bad amount marks the box and sends nothing. Nothing is
 *  drawn for a question that is not about money. */
function RaiseBox({ text, busy, onSend }: { text: string; busy: boolean; onSend: (words: string) => void }): ReactElement | null {
  const suggested = raiseFromText(text)
  const [typed, setTyped] = useState(suggested === null ? '' : fmtUsd(suggested))
  const [bad, setBad] = useState(false)
  if (suggested === null) return null

  const send = (): void => {
    const usd = parseBudget(typed)
    if (usd === null) {
      setBad(true)
      return
    }
    setBad(false)
    onSend(raiseAnswer(usd))
  }

  return (
    <div className="bchipraise atc-raise">
      <input
        className="bchipraisein"
        inputMode="decimal"
        value={typed}
        disabled={busy}
        aria-label="Dollars to add (API price)"
        aria-invalid={bad || undefined}
        onChange={(e) => {
          setTyped(e.target.value)
          setBad(false)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            if (!busy) send()
          }
        }}
      />
      <button type="button" className="atc-btn atc-btn-solid atc-btn-sm" disabled={busy} onClick={send}>
        {raiseStopped(text) ? 'Raise budget' : 'Add and keep going'}
      </button>
      <small className="bchipapi">API price, estimated</small>
      {bad && (
        <p className="atc-note atc-note-bad" role="alert">
          Dollars from $1 to $10,000
        </p>
      )}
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
