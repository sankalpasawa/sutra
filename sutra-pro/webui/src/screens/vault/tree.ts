import type { Note, Shelves, VaultRun, VaultTeam } from '../../api/vault'
import { clock, day } from '../../lib/when'

/** Which project a team works for, when it is one of several of the same project. */
export type ProjectOf = ReadonlyMap<string, { id: string; name: string } | null>

/** One line of the tree: something that holds others, or a note. */
export interface Branch {
  key: string
  name: string
  /** What it is, on hover, when its name does not say it. */
  about?: string
  /** How many notes it holds. */
  n: number
  /** It holds the notes of its run that are no longer on the disk; its name says how many. */
  gone?: boolean
  kids: Branch[]
  note?: Note
}
/** The notes of one place together: a project, or one of the shelves beside the projects. */
export interface Place {
  id: string
  name: string
  project: boolean
  notes: Note[]
}
export interface VaultMap {
  projects: Branch[]
  /** What belongs to no project: about you, the Library, the chats. */
  others: Branch[]
  places: Place[]
  /** Every note by its path, with the place it stands in and the lines above it in the tree. */
  at: ReadonlyMap<string, { note: Note; place: Place; above: readonly string[] }>
  cut: boolean
}

const leaf = (note: Note): Branch => ({ key: note.path, name: note.name, n: note.gone ? 0 : 1, kids: [], note })
const branch = (key: string, name: string, kids: Branch[], about?: string): Branch => ({ key, name, n: kids.reduce((n, k) => n + k.n, 0), kids, ...(about ? { about } : {}) })
const newest = (b: Branch): number => (b.note ? (b.note.at ?? 0) : Math.max(0, ...b.kids.map(newest)))
const byTime = (a: Branch, b: Branch): number => newest(b) - newest(a)

/** Runs are called by their day; two of one day by their hour as well. */
function runNames(runs: readonly VaultRun[], now: Date): string[] {
  const days = runs.map((r) => day(r.at, now))
  return runs.map((r, i) => {
    const d = days[i] as string
    if (!d) return r.title || r.id
    return d === 'today' || d === 'yesterday' || days.indexOf(d) !== days.lastIndexOf(d) ? `${d}, ${clock(r.at)}` : d
  })
}
/** Two notes of one run may be called the same: then each says its file too. Those that are no longer on the disk are one line, `of` the run or the team. */
function told(notes: readonly Note[], of: string): Branch[] {
  const names = notes.map((n) => n.name)
  const all = notes.map((n, i) => {
    const b = leaf(n)
    return names.indexOf(n.name) === names.lastIndexOf(n.name) ? b : { ...b, name: `${names[i]} (${n.path.replace(/^.*\//, '')})` }
  })
  const gone = all.filter((b) => b.note?.gone)
  if (gone.length === 0) return all
  return [...all.filter((b) => !b.note?.gone), { ...branch(`gone:${of}`, `${gone.length.toLocaleString('en-US')} ${gone.length === 1 ? 'is' : 'are'} no longer on the disk`, gone, 'The run lists them, but their files are gone from the disk'), gone: true }]
}
function teamLines(t: VaultTeam, now: Date): Branch[] {
  const runs = [...t.runs].filter((r) => r.notes.length > 0).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)), names = runNames(runs, now)
  // the only run of a team is no choice, so its notes stand under the team itself
  const lines = runs.length === 1 ? told((runs[0] as VaultRun).notes, `${t.id}/run`) : runs.map((r, i) => branch(`run:${t.id}/${r.id}`, names[i] as string, told(r.notes, `${t.id}/${r.id}`), r.title))
  return [...lines, ...told(t.loose, t.id)]
}

/** Every note in its place. The tree, the search and the picture of the links all read this one map. */
export function vaultMap(shelves: Shelves, projectOf: ProjectOf | null, now: Date = new Date()): VaultMap {
  const several = new Map<string, number>()
  for (const t of shelves.teams) {
    const p = projectOf?.get(t.id)
    if (p) several.set(p.id, (several.get(p.id) ?? 0) + 1)
  }
  const found = new Map<string, Branch>()
  for (const t of shelves.teams) {
    const lines = teamLines(t, now), p = projectOf?.get(t.id)
    if (lines.length === 0) continue
    if (p && (several.get(p.id) ?? 0) > 1) {
      const key = `project:${p.id}`, had = found.get(key)
      found.set(key, branch(key, p.name, [...(had?.kids ?? []), branch(`team:${t.id}`, t.name, lines)]))
    } else found.set(`team:${t.id}`, branch(`team:${t.id}`, t.name, lines))
  }
  const projects = [...found.values()].sort(byTime)
  const library = [branch('templates', 'Templates', shelves.templates.map(leaf)), branch('skills', 'Skills', shelves.skills.map(leaf))].filter((b) => b.kids.length > 0)
  const chats = [...shelves.chats].filter((r) => r.notes.length > 0).sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
  const others = [
    branch('about', 'About you', shelves.about.map(leaf), 'What the teams know about you'),
    branch('library', 'Library', library, 'Templates and skills, as notes'),
    branch('chats', 'Chats', chats.map((r) => branch(`chat:${r.id}`, r.title || r.id, r.notes.map(leaf))), 'What was said, word for word'),
  ].filter((b) => b.kids.length > 0)

  const places: Place[] = [], at = new Map<string, { note: Note; place: Place; above: readonly string[] }>()
  for (const [top, project] of [...projects.map((b) => [b, true] as const), ...others.map((b) => [b, false] as const)]) {
    const place: Place = { id: top.key, name: top.name, project, notes: [] }
    const walk = (b: Branch, above: readonly string[]): void => {
      if (!b.note) return b.kids.forEach((k) => walk(k, [...above, b.key]))
      if (at.has(b.note.path)) return
      at.set(b.note.path, { note: b.note, place, above })
      place.notes.push(b.note)
    }
    walk(top, [])
    places.push(place)
  }
  return { projects, others, places, at, cut: shelves.cut }
}
