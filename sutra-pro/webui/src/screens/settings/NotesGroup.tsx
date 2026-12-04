import { useState } from 'react'
import type { ReactElement } from 'react'
import { ApiError } from '../../api/client'
import {
  NOTE_GROUPS,
  NOTE_REFUSED,
  addNote,
  editNote,
  failureWords,
  fetchNotes,
  forgetNote,
  localDay,
  noteDateWords,
  noteProblem,
} from '../../api/settings'
import type { Note, NoteForm, NoteGroup, NotesData } from '../../api/settings'
import { useNotes, useWriter } from '../../hooks/useSettings'
import { Group, LoadState, WriteLine } from './parts'

const EMPTY_DRAFT: NoteForm = { group: 'work', text: '', expires: '' }

/** Notes: things that stay true, written once (GET/POST /api/notes, PUT/DELETE /api/notes/{id}). A note binds as soon as it
 *  is written; one that has expired is shown, never dropped, until it is forgotten. */
export function NotesGroup(): ReactElement {
  const res = useNotes()
  const w = useWriter()
  const data = res.state.status === 'ready' ? res.state.data : null
  const [editing, setEditing] = useState(0)
  const [edit, setEdit] = useState({ text: '', expires: '' })
  const [confirm, setConfirm] = useState(0)
  const [draft, setDraft] = useState<NoteForm>(EMPTY_DRAFT)

  /** A write, then the list read again (expired flags and order are the server's). */
  const write = (op: () => Promise<void>, said: string, target: string, after: () => void): void => {
    void w.run(
      async (): Promise<NotesData | null> => {
        await op()
        return fetchNotes().catch(() => null)
      },
      (fresh) => {
        if (fresh) res.replace(fresh)
        else void res.reload()
        after()
        return said
      },
      (err) => {
        if (err instanceof ApiError && err.status === 404) void res.reload() // the note is gone already: show the list as it is
        return failureWords(err, 'That note could not be kept. Try again.', NOTE_REFUSED)
      },
      target,
    )
  }

  const add = (): void => {
    if (!data) return
    const problem = noteProblem(data, draft, localDay())
    if (problem) {
      w.say('error', problem, 'add')
      return
    }
    const form = draft
    write(() => addNote(form), 'Added. It binds from now on.', 'add', () => setDraft({ ...EMPTY_DRAFT, group: form.group }))
  }
  const startEdit = (n: Note): void => {
    setEditing(n.id)
    setEdit({ text: n.text, expires: n.expires ?? '' })
    setConfirm(0)
  }
  const saveEdit = (n: Note): void => {
    if (!data) return
    const problem = noteProblem(data, { group: n.group, ...edit }, localDay(), n.id)
    if (problem) {
      w.say('error', problem, `n${n.id}`)
      return
    }
    const form = edit
    write(() => editNote(n.id, form), 'Saved.', `n${n.id}`, () => setEditing(0))
  }
  const forget = (n: Note): void => {
    write(() => forgetNote(n.id), 'Forgotten.', '', () => setConfirm(0))
  }

  const noteRow = (n: Note): ReactElement => {
    if (editing === n.id) {
      return (
        <li className="sg-note editing" key={n.id}>
          <input
            className="sg-input sg-grow"
            type="text"
            aria-label="The note"
            maxLength={data?.maxChars}
            value={edit.text}
            onChange={(e) => setEdit({ ...edit, text: e.target.value })}
          />
          <input
            className="sg-input"
            type="date"
            aria-label="Stops applying on (optional)"
            value={edit.expires}
            onChange={(e) => setEdit({ ...edit, expires: e.target.value })}
          />
          <button type="button" className="btn primary sg-btn" disabled={w.busy} onClick={() => saveEdit(n)}>
            Save
          </button>
          <button type="button" className="btn ghost sg-btn" onClick={() => setEditing(0)}>
            Cancel
          </button>
          <WriteLine note={w.note} target={`n${n.id}`} />
        </li>
      )
    }
    const when = noteDateWords(n)
    return (
      <li className={`sg-note ${n.expired ? 'expired' : ''}`} key={n.id}>
        <span className="sg-note-text">{n.text}</span>
        {when && <small className="sg-note-when">{when}</small>}
        <span className="sg-note-acts">
          <button type="button" className="sg-link" onClick={() => startEdit(n)}>
            Edit
          </button>
          {confirm === n.id ? (
            <>
              <span className="sg-hint">Forget it?</span>
              <button type="button" className="sg-link sg-danger" disabled={w.busy} onClick={() => forget(n)}>
                Yes, forget
              </button>
              <button type="button" className="sg-link" onClick={() => setConfirm(0)}>
                No
              </button>
            </>
          ) : (
            <button type="button" className="sg-link" onClick={() => setConfirm(n.id)}>
              Forget
            </button>
          )}
        </span>
      </li>
    )
  }

  return (
    <Group
      id="notes"
      title="Notes"
      lede="Things that stay true. Write one once and it binds at once: Sutra Pro passes the ones that matter to a team in the brief it writes, and the direct chats see them. Nothing is guessed. Never type a key or a password here."
    >
      <LoadState state={res.state} what="your notes" onRetry={() => void res.reload()} />
      {data && (
        <>
          {data.groups.map(({ id, label }) => {
            const mine = data.notes.filter((n) => n.group === id)
            return (
              <div className="sg-notegrp" key={id}>
                <h3 className="sg-sub">
                  {label}{' '}
                  <small className="sg-count">
                    {mine.length} of {data.perGroup}
                  </small>
                </h3>
                {mine.length ? <ul className="sg-notes">{mine.map(noteRow)}</ul> : <p className="set-empty sg-tight">Nothing here yet.</p>}
              </div>
            )
          })}
          <WriteLine note={w.note} />

          <h3 className="sg-sub">New note</h3>
          <div className="sg-row">
            <select
              className="sg-select"
              aria-label="What kind of note"
              value={draft.group}
              onChange={(e) => setDraft({ ...draft, group: e.target.value as NoteGroup })}
            >
              {NOTE_GROUPS.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            <input
              className="sg-input sg-grow"
              type="text"
              aria-label="The note"
              maxLength={data.maxChars}
              placeholder="For example: My brand voice is plain, with no jargon"
              value={draft.text}
              onChange={(e) => setDraft({ ...draft, text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  add()
                }
              }}
            />
            <input
              className="sg-input"
              type="date"
              aria-label="Stops applying on (optional)"
              value={draft.expires}
              onChange={(e) => setDraft({ ...draft, expires: e.target.value })}
            />
            <button type="button" className="btn primary sg-btn" disabled={w.busy} onClick={add}>
              Add
            </button>
          </div>
          <p className="sg-hint">The date is optional: after it, the note stops applying and shows as expired.</p>
          <WriteLine note={w.note} target="add" />
        </>
      )}
    </Group>
  )
}
