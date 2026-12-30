import '../../styles/settings-notes.css'
import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { addNote, editNote, forgetNote, NOTE_REFUSED, noteProblem } from '../../api/notes'
import { failureWords, localDay } from '../../api/settings'
import type { Note, NoteForm, NoteGroup, NotesData } from '../../api/notes'
import { Button, IconButton } from '../../components/ui/Button'
import { Tag } from '../../components/ui/controls'
import { Toast } from '../../components/ui/Toast'
import { useNotes, useWriter } from '../../hooks/useSettings'
import { headOf, Part, problemOf, Ready, Said } from './pieces'
import { SettingsFrame } from './SettingsFrame'
import { tellIndex } from './useIndexCounts'

/** How long a note that was taken away can be brought back. Until then it is only hidden here, and the server still has it. */
export const UNDO_MS = 10_000

const EXAMPLE: Record<NoteGroup, string> = { 'about-you': 'Who you are, in one line', work: 'Something that is true for a while', preferences: 'How you like it done' }
const NAME: Record<NoteGroup, string> = { 'about-you': 'About you', work: 'Your work', preferences: 'How you like it done' }
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** Pure: "2027-06-21" as "21 June", with the year when it is another one. */
export function dayWords(iso: string, today: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return `${d} ${MONTHS[(m ?? 1) - 1]}${iso.slice(0, 4) === today.slice(0, 4) ? '' : ` ${y}`}`
}

function headline(d: NotesData, hidden: number | null): { h1: string; sub: string } {
  const n = d.notes.filter((x) => !x.expired && x.id !== hidden).length
  if (n === 0) return { h1: 'No team knows anything about you yet.', sub: 'What you write here, every new run reads. Never write a key or a password here.' }
  return { h1: 'What every team knows about you.', sub: `Each new run reads ${n === 1 ? 'this note' : `these ${n} notes`}. Never write a key or a password here.` }
}

/** The line a note is written in, new or changed: its words, for some a last day, and what is wrong with it. */
function NoteLine({ data, group, note, onSave, onClose }: { data: NotesData; group: NoteGroup; note?: Note; onSave: (form: NoteForm) => Promise<string | null>; onClose?: () => void }): ReactElement {
  const [text, setText] = useState(note?.text ?? '')
  const [expires, setExpires] = useState(note?.expires ?? '')
  const [dated, setDated] = useState(Boolean(note?.expires))
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const today = localDay()
  const what = note ? 'Change this note' : `New note: ${NAME[group]}`
  const save = async (): Promise<void> => {
    const form = { group, text, expires: dated ? expires : '' }
    const wrong = noteProblem(data, form, today, note?.id ?? 0)
    if (wrong) return setProblem(wrong)
    setBusy(true)
    const refused = await onSave(form)
    setBusy(false)
    if (refused) return setProblem(refused)
    setProblem('')
    if (note) return
    setText('')
    setExpires('')
    setDated(false)
  }
  return (
    <form
      className="nt-write"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !onClose) return
        e.stopPropagation()
        onClose()
      }}
    >
      <div className="st-line">
        <input className="k-in" type="text" autoComplete="off" autoFocus={note !== undefined} aria-label={what} aria-invalid={problem ? true : undefined} maxLength={data.maxChars + 50} placeholder={EXAMPLE[group]} value={text} onChange={(e) => (setText(e.target.value), setProblem(''))} />
        {dated ? (
          <input className="k-in nt-date" type="date" aria-label="It holds until" min={today} value={expires} onChange={(e) => (setExpires(e.target.value), setProblem(''))} />
        ) : (
          group === 'work' && (
            <Button icon="calendar" title="It holds until a day, and is not read after it" onClick={() => setDated(true)}>
              Until…
            </Button>
          )
        )}
        {onClose && (
          <Button look="ghost" onClick={onClose}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={busy || text.trim() === ''}>
          {note ? 'Save' : 'Add'}
        </Button>
      </div>
      {problem && (
        <p className="k-t13 k-bad" role="alert">
          {problem}
        </p>
      )}
    </form>
  )
}

/** Settings, Notes about you: what every new run reads, in three groups. A note that is taken away can be brought back for ten seconds. */
export function NotesPage(): ReactElement {
  const res = useNotes()
  const w = useWriter()
  const [editing, setEditing] = useState<number | null>(null)
  const [hidden, setHidden] = useState<Note | null>(null)
  const pending = useRef<{ note: Note; timer: ReturnType<typeof setTimeout> } | null>(null)
  const { state, reload } = res

  useEffect(() => {
    if (state.status === 'ready') tellIndex({ notes: state.data.notes.length })
  }, [state])

  /** The time to think again is over: now the server forgets it. */
  const forget = (note: Note): void => {
    pending.current = null
    void w
      .run(
        () => forgetNote(note.id),
        () => '',
        (err) => failureWords(err, 'The note could not be taken away. It is still there.', NOTE_REFUSED),
      )
      .then(reload)
      .then(() => setHidden((h) => (h?.id === note.id ? null : h)))
  }
  const finish = useRef(forget)
  finish.current = forget
  // leaving the page does not bring a note back that you took away
  useEffect(
    () => () => {
      if (!pending.current) return
      clearTimeout(pending.current.timer)
      finish.current(pending.current.note)
    },
    [],
  )
  const take = (note: Note): void => {
    if (pending.current) {
      clearTimeout(pending.current.timer)
      forget(pending.current.note)
    }
    setHidden(note)
    pending.current = { note, timer: setTimeout(() => finish.current(note), UNDO_MS) }
  }
  const undo = (): void => {
    if (pending.current) clearTimeout(pending.current.timer)
    pending.current = null
    setHidden(null)
  }
  const store = async (op: () => Promise<void>, said: string): Promise<string | null> => {
    let refused: string | null = null
    await w.run(
      op,
      () => said,
      (err) => (refused = failureWords(err, 'The note could not be saved. Try again.', NOTE_REFUSED)),
      'line',
    )
    if (refused === null) {
      await reload()
      setEditing(null)
    }
    return refused
  }
  const today = localDay()
  const failed = problemOf(w.note)

  return (
    <SettingsFrame on="Notes about you" {...headOf(state, 'Your notes could not be read.', (d) => headline(d, hidden?.id ?? null))}>
      {failed && (
        <p className="k-t14 k-bad" role="alert">
          {failed}
        </p>
      )}
      <Ready state={state} what="your notes" onRetry={() => void reload()}>
        {(d) => (
          <>
            {d.groups.map((g) => {
              const all = d.notes.filter((n) => n.group === g.id)
              const notes = all.filter((n) => n.id !== hidden?.id)
              return (
                <Part key={g.id} title={NAME[g.id]} end={<span className="k-num k-t12 k-m">{`${notes.length} of ${d.perGroup}`}</span>}>
                  <div>
                    {notes.map((n) =>
                      editing === n.id ? (
                        <NoteLine key={n.id} data={d} group={g.id} note={n} onClose={() => setEditing(null)} onSave={(f) => store(() => editNote(n.id, f), 'Saved. The next run reads it like this.')} />
                      ) : (
                        <div key={n.id} className="nt-note" role="group" aria-label={n.text}>
                          <span className={`k-t14 k-gr${n.expired ? ' k-m' : ''}`}>
                            {n.text} {n.expires && <Tag title={n.expired ? 'No run reads it any more. Change its day, or take it away.' : undefined}>{n.expired ? `held until ${dayWords(n.expires, today)}, not read any more` : `until ${dayWords(n.expires, today)}`}</Tag>}
                          </span>
                          <IconButton small icon="pen" size={13} label="Change this note" onClick={() => setEditing(n.id)} />
                          <IconButton small icon="x" size={13} label="Take this note away" onClick={() => take(n)} />
                        </div>
                      ),
                    )}
                    {all.length < d.perGroup ? (
                      <NoteLine data={d} group={g.id} onSave={(f) => store(() => addNote(f), 'Added. The next run reads it.')} />
                    ) : (
                      <p className="k-t13 k-m nt-full">It holds no more. Take one away to add another.</p>
                    )}
                  </div>
                </Part>
              )
            })}
          </>
        )}
      </Ready>
      {hidden ? (
        <Toast text="The note is taken away.">
          <Button look="ghost" onClick={undo}>
            Undo
          </Button>
        </Toast>
      ) : (
        <Said note={w.note} />
      )}
    </SettingsFrame>
  )
}
