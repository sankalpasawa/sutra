/** Settings, Notes about you: GET/POST /api/notes, PUT/DELETE /api/notes/{id}, sutra_app/orchestrator/api/rules_notes.py. */
import { api } from './client'
import { clean, isObj, num } from './settings'

const NOTES_PATH = '/api/notes'

export type NoteGroup = 'about-you' | 'work' | 'preferences'
export const NOTE_GROUPS: Array<[NoteGroup, string]> = [
  ['about-you', 'About you'],
  ['work', 'Your work'],
  ['preferences', 'How you like things done'],
]
const isNoteGroup = (v: unknown): v is NoteGroup => NOTE_GROUPS.some(([g]) => g === v)

export interface Note {
  id: number
  group: NoteGroup
  text: string
  expires: string | null
  expired: boolean
}
export interface NotesData {
  notes: Note[]
  /** the server's group labels, in its order. */
  groups: Array<{ id: NoteGroup; label: string }>
  perGroup: number
  maxChars: number
}

/** `NotesOut` (orchestrator/notes.py:73): {notes: NoteOut[], groups: [{id, label}], per_group, max_chars}. */
export interface LiveNotes {
  notes?: Array<{ id?: number; group?: string; text?: string; expires?: string | null; expired?: boolean }>
  groups?: Array<{ id?: string; label?: string }>
  per_group?: number
  max_chars?: number
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const isDay = (v: string): boolean => DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v)

export function mapNotes(raw: LiveNotes): NotesData {
  const groups = (Array.isArray(raw.groups) ? raw.groups : [])
    .filter((g) => isObj(g) && isNoteGroup(g.id))
    .map((g) => ({ id: g.id as NoteGroup, label: clean(g.label) || (NOTE_GROUPS.find(([id]) => id === g.id)?.[1] ?? '') }))
  return {
    notes: (Array.isArray(raw.notes) ? raw.notes : [])
      .filter((n) => isObj(n) && Number.isInteger(n.id) && (n.id as number) > 0 && isNoteGroup(n.group) && clean(n.text))
      .map((n) => {
        const expires = clean(n.expires)
        return { id: n.id as number, group: n.group as NoteGroup, text: clean(n.text), expires: DATE.test(expires) ? expires : null, expired: n.expired === true }
      }),
    groups: groups.length ? groups : NOTE_GROUPS.map(([id, label]) => ({ id, label })),
    perGroup: num(raw.per_group) ?? 10,
    maxChars: num(raw.max_chars) ?? 300,
  }
}

export interface NoteForm {
  group: NoteGroup
  text: string
  /** YYYY-MM-DD, or '' for an undated note. */
  expires: string
}

/** Pure: the server's refusals that can be known before sending (OwnerNotes._check and add, notes.py:146,163): an empty
 *  or too long line, a bad or past date, a full group. '' when the note may be sent. A key in the text is the server's
 *  to find. `editing` is the id of the note being changed (it does not count against its own group). */
export function noteProblem(data: NotesData, form: NoteForm, today: string, editing = 0): string {
  const line = clean(form.text)
  if (!line) return 'Write the note first.'
  if (line.length > data.maxChars) return `That line is ${line.length} characters long; the most is ${data.maxChars}. Make it shorter.`
  const date = clean(form.expires)
  if (date && !isDay(date)) return 'Write the date as year-month-day, for example 2027-01-31.'
  if (date && date < today) return 'That date has already passed, so the note would not bind. Pick a later date.'
  if (!editing && data.notes.filter((n) => n.group === form.group).length >= data.perGroup) {
    const label = NOTE_GROUPS.find(([g]) => g === form.group)?.[1] ?? form.group
    return `“${label}” already holds ${data.perGroup} notes. Forget one first (a note that has expired counts until you forget it).`
  }
  return ''
}

export const NOTE_REFUSED: Partial<Record<number, string>> = {
  422: 'That note could not be kept. A note never holds a key, a token or a password, and it may not repeat one you already have.',
  404: 'That note is gone already. The list is read again.',
}

export const fetchNotes = async (): Promise<NotesData> => mapNotes(await api.get<LiveNotes>(NOTES_PATH))

/** POST {group, text, expires}: it binds at once. */
export async function addNote(form: NoteForm): Promise<void> {
  await api.post(NOTES_PATH, { group: form.group, text: clean(form.text), expires: clean(form.expires) || null })
}

/** PUT {text, expires}: the text and the date as they stand; an empty date makes the note undated. */
export async function editNote(id: number, form: Pick<NoteForm, 'text' | 'expires'>): Promise<void> {
  await api.put(`${NOTES_PATH}/${id}`, { text: clean(form.text), expires: clean(form.expires) || null })
}

/** DELETE: the note is forgotten (the server keeps a short history of what was forgotten). */
export async function forgetNote(id: number): Promise<void> {
  await api.del(`${NOTES_PATH}/${id}`)
}
