/** The Vault: what the teams wrote down, read only (GET /api/vault/*, SUTRA_VAULT_V1; the wire is in sutra_app/orchestrator/vault/tree.py,
 *  links.py and service.py). A note is named by its path in the app's own folder. */
import { api } from './client'

const enc = encodeURIComponent
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const time = (v: unknown): number | null => (typeof v === 'number' && v > 0 ? v : null)
type Raw = Record<string, unknown>
const isRaw = (v: unknown): v is Raw => v !== null && typeof v === 'object' && !Array.isArray(v)
const rows = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter(isRaw) : [])
const list = (v: unknown, key: string): Raw[] => rows(isRaw(v) ? v[key] : undefined)

export type NoteKind = 'artifact' | 'file' | 'template' | 'skill' | 'note' | 'transcript'

const spaced = (name: string): string => {
  const words = name.replace(/[-_]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
const stemOf = (path: string): string => path.replace(/^.*\//, '').replace(/\.md$/i, '')
/** What a note is called. Its own first heading; for the papers that the engine writes itself, and for a note that has only a file name, plain words. */
export function noteName(said: unknown, path: string, typeLabel?: unknown): string {
  const name = text(said)
  if (/^J2 run report\b/.test(name)) return 'Run report'
  if (/^Realization plan\b/.test(name)) return 'What was planned'
  if (/[\s.]/.test(name) || /^\p{Lu}\p{Ll}+$/u.test(name)) return name
  return text(typeLabel) || spaced(name || stemOf(path))
}

export interface Note {
  path: string
  name: string
  kind: NoteKind
  /** When it was last written, in seconds. */
  at: number | null
  /** The run lists it and the disk lacks it: it cannot be opened. */
  gone: boolean
}
function noteOf(r: Raw, kind?: NoteKind): Note | null {
  const path = text(r.path)
  if (!path) return null
  return { path, name: noteName(r.label ?? r.title ?? r.name, path, r.type_label), kind: kind ?? ((text(r.kind) || 'artifact') as NoteKind), at: time(r.mtime), gone: r.missing === true }
}
const notesOf = (v: unknown, kind?: NoteKind): Note[] => rows(v).flatMap((r) => noteOf(r, kind) ?? [])

export interface VaultRun {
  id: string
  title: string
  at: number | null
  notes: Note[]
}
export interface VaultTeam {
  id: string
  name: string
  runs: VaultRun[]
  /** What it wrote outside a run. */
  loose: Note[]
}
export interface Shelves {
  teams: VaultTeam[]
  templates: Note[]
  skills: Note[]
  about: Note[]
  chats: VaultRun[]
  /** More notes than the server lists: only the newest are here. */
  cut: boolean
}

/** GET /api/vault/tree: every note, where it was written. */
export async function fetchVaultTree(): Promise<Shelves> {
  const raw = await api.get<unknown>('/api/vault/tree')
  const r: Raw = isRaw(raw) ? raw : {}, library: Raw = isRaw(r.library) ? r.library : {}
  const run = (x: Raw, id: string, kind?: NoteKind): VaultRun => ({ id, title: text(x.title), at: time(x.mtime), notes: notesOf(x.docs, kind) })
  const loose = new Map<string, Note[]>()
  for (const x of rows(r.unfiled)) {
    const n = noteOf(x), team = text(x.department)
    if (n) loose.set(team, [...(loose.get(team) ?? []), n])
  }
  return {
    teams: rows(r.departments).map((d) => {
      const id = text(d.ref)
      return { id, name: text(d.name) || id, runs: rows(d.runs).map((x) => run(x, text(x.id))), loose: loose.get(id) ?? [] }
    }),
    templates: notesOf(library.templates, 'template'),
    skills: notesOf(library.skills, 'skill'),
    about: notesOf(r.notes, 'note'),
    chats: rows(r.transcripts).map((x) => run(x, text(x.run), 'transcript')),
    cut: r.truncated === true,
  }
}

export interface NoteText {
  path: string
  name: string
  kind: NoteKind
  text: string
  /** It is longer than the server sends. */
  cut: boolean
  at: number | null
  /** Who wrote it, when the run recorded one: a function's key or a workflow's id. */
  by: string
  team: { id: string; name: string } | null
  run: { id: string; title: string } | null
}
/** The parts of a filing are objects; a plain name is read too, and nothing else is ever turned into words. */
function filed(v: unknown, id: string, name: string): { id: string; name: string } | null {
  if (!isRaw(v)) return text(v) ? { id: '', name: text(v) } : null
  return text(v[name]) || text(v[id]) ? { id: text(v[id]), name: text(v[name]) || text(v[id]) } : null
}
/** GET /api/vault/doc?path=: one note, whole. */
export async function fetchNote(path: string): Promise<NoteText> {
  const d = await api.get<Raw>(`/api/vault/doc?path=${enc(path)}`), fm: Raw = isRaw(d.frontmatter) ? d.frontmatter : {}, filing: Raw = isRaw(d.filing) ? d.filing : {}
  const run = filed(filing.run, 'id', 'title'), by = filed(filing.agent, 'name', 'name'), self = text(d.path) || path
  return {
    path: self,
    name: noteName(fm.label ?? d.title, self, fm.type_label),
    kind: (text(d.kind) || 'artifact') as NoteKind,
    text: typeof d.content === 'string' ? d.content : '',
    cut: d.truncated === true,
    at: time(fm.mtime),
    by: text(fm.agent) || (by?.name ?? ''),
    team: filed(filing.department, 'ref', 'name'),
    run: run && { id: run.id, title: run.name },
  }
}

export interface NoteLink {
  path: string
  name: string
  /** The words around the link in the other note, '' when it is no link in a text. */
  quote: string
}
export interface NoteLinks {
  to: NoteLink[]
  from: NoteLink[]
}
/** GET /api/vault/links?path=: the notes this one points to, and those that point here; each once. */
export async function fetchLinks(path: string): Promise<NoteLinks> {
  const d = await api.get<unknown>(`/api/vault/links?path=${enc(path)}`)
  const once = (all: NoteLink[]): NoteLink[] => all.filter((l, i) => l.path !== '' && l.path !== path && all.findIndex((o) => o.path === l.path) === i)
  return {
    to: once(list(d, 'outgoing').filter((e) => e.type === 'note' && e.resolved === true).map((e) => ({ path: text(e.target), name: noteName(e.title, text(e.target)), quote: '' }))),
    from: once(list(d, 'backlinks').map((b) => ({ path: text(b.source), name: noteName(b.title, text(b.source)), quote: text(b.quote) }))),
  }
}

/** GET /api/vault/graph?scope=global: every link, from the note that has it to the one it names, once. The runs and builders that the server draws between them are no notes.
 *  null when there are so many notes that the server says only how the teams are linked. */
export async function fetchAllLinks(): Promise<Array<readonly [string, string]> | null> {
  const d = await api.get<unknown>('/api/vault/graph?scope=global')
  if (isRaw(d) && d.clustered === true) return null
  const notes = new Set(list(d, 'nodes').filter((n) => n.type === 'note').map((n) => text(n.id))), seen = new Set<string>()
  return list(d, 'edges').flatMap((e) => {
    const a = text(e.source), b = text(e.target), key = `${a}|${b}`
    if (a === b || !notes.has(a) || !notes.has(b) || seen.has(key)) return []
    seen.add(key)
    return [[a, b] as const]
  })
}

/** GET /api/vault/resolve?ref=&source=: the note that a `[[name]]` means, or null when it names a project or a run. A name that means nothing fails. */
export async function resolveLink(name: string, from: string): Promise<string | null> {
  const r = await api.get<unknown>(`/api/vault/resolve?ref=${enc(name)}${from ? `&source=${enc(from)}` : ''}`)
  const target = isRaw(r) && isRaw(r.target) ? r.target : {}
  return target.type === 'doc' ? text(target.path) || null : null
}

/** One note that has the words. */
export interface VaultHit {
  id: string
  title: string
  /** The project it was written in, '' for none. */
  where: string
  /** The line that has the words; '' when they are in its name. */
  snippet: string
  kind: string
  /** When it was last written, in seconds; null when it is not known. */
  at: number | null
}
export interface VaultSearchPage {
  /** How many notes have the words, not only those of this page. */
  total: number
  hits: VaultHit[]
}
/** The server refuses a longer text. */
export const SEARCH_MAX = 300
/** GET /api/vault/search?q=&offset=&limit=: one page of the notes with these words, those that are called so first. */
export async function fetchVaultSearch(q: string, offset: number, limit: number): Promise<VaultSearchPage> {
  const d = await api.get<unknown>(`/api/vault/search?q=${enc(q.slice(0, SEARCH_MAX))}&offset=${offset}&limit=${limit}`)
  const counts = isRaw(d) && isRaw(d.counts) ? d.counts : {}
  const hits = list(d, 'documents').flatMap((r): VaultHit[] => {
    const id = text(r.path), filing: Raw = isRaw(r.filing) ? r.filing : {}, snippet = text(r.snippet)
    if (!id) return []
    return [{ id, title: noteName(r.label ?? r.title, id, r.type_label), where: filed(filing.department, 'ref', 'name')?.name ?? '', snippet: snippet === text(r.title) ? '' : snippet, kind: text(r.kind), at: typeof r.mtime === 'number' ? r.mtime : null }]
  })
  return { total: typeof counts.documents === 'number' ? counts.documents : offset + hits.length, hits }
}
