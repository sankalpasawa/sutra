import type { ReactElement } from 'react'
import { useState } from 'react'
import { ClampText } from '../ui/ClampText'
import { Icon } from '../ui/Icon'
import { Pill } from '../ui/Pill'
import {
  NAME_CHARS,
  cardOptions,
  namedAdd,
  questionBody,
  raiseAnswer,
  raiseFromText,
  raiseStopped,
  waitedWords,
} from '../../api/attention'
import type { NamedProjectExtras, NeedsYouItem } from '../../api/attention'
import { checkFiles } from '../../api/newProject'
import type { Access } from '../../api/newProject'
import { AddFilesButton, FileChips, FolderPick } from '../ui/ProjectSourcePick'
import { fmtUsd, parseBudget } from '../../api/engineSettings'
import '../../styles/attention-cards.css'
import '../../styles/attention-answer-extras.css'
// the "Name it…" box asks for a folder and files with the New project screen's own controls, so it
// asks for their sheet too (.npf-*, .np-folder, .file-chip)
import '../../styles/new-project.css'
import '../../styles/attention-source.css'

/* The one needs-you card. Attention (screens/AttentionScreen.tsx) and the Start page's questions tray
 * (screens/start/QuestionsTray.tsx) both draw it, so a question is answered the same way on both: the
 * card shows the question, its options or a text box, the "Name it…" box of an approval that starts a
 * project and the dollar raise of a budget question. The answers themselves are sent by the caller
 * (hooks/useNeedsAnswers.ts). */

/** Per-card answer progress — pending while the POST is in flight, then done or
 *  failed (RULE 7: these POSTs resume a run, so they are only ever reached by a
 *  real click in the served app; tests drive them with a stubbed fetch). */
export type AnswerStatus = 'pending' | 'done' | 'failed'
export interface Answer {
  status: AnswerStatus
  error?: string
  /** D427/D451: the project a "Name it…" yes made when one of its files could not be added. The
   *  project stands, so the card still offers to open it (create_project.js:222-226). */
  projectId?: string
}


export const errorWords = (err: unknown): string =>
  err instanceof Error && err.message ? err.message : 'That did not go through'

/** A waited/since label advanced by the elapsed time since the last read (heads_up_view.js
 *  waitedSeconds): null stays ''. */
export const elapsedLabel = (base: number | null, elapsedMs: number): string =>
  base == null ? '' : waitedWords(base + Math.floor(elapsedMs / 1000))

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

export function NeedsCard({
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
      <small className="bchipapi">Added to the current limit · API price, estimated</small>
      {bad && (
        <p className="atc-note atc-note-bad" role="alert">
          Dollars from $1 to $10,000
        </p>
      )}
    </div>
  )
}
