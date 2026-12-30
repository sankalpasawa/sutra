import type { NoteKind } from '../../api/vault'
import type { NoteSet } from '../../three/notes/noteMap'
import { several } from '../../lib/words'
import type { VaultMap } from '../../lib/vaultMap'

/** What is drawn: the notes of every project. The Library and what is about you come with them once one of their notes is linked with another;
 *  a chat links to nothing. */
export function drawn(map: VaultMap, links: ReadonlyArray<readonly [string, string]>): NoteSet[] {
  const linked = new Set(links.flat())
  return map.places
    .map((p) => ({ id: p.id, name: p.name, notes: p.notes.filter((n) => n.kind !== 'transcript' && !n.gone), project: p.project }))
    .filter((s) => s.notes.length > 0 && (s.project || s.notes.some((n) => linked.has(n.path))))
    .map(({ id, name, notes }) => ({ id, name, notes }))
}

/** The heading over the picture: how many notes, and whether they are linked at all; without the links (null) nothing about them. */
export function wholeWords(map: VaultMap, sets: readonly NoteSet[], links: ReadonlyArray<readonly [string, string]> | null): string {
  const notes = sets.reduce((n, s) => n + s.notes.length, 0), projects = map.places.filter((p) => p.project && sets.some((s) => s.id === p.id)).length
  if (!links) return `${several(notes, 'note')} in ${several(projects, 'project')}.`
  const cross = links.some(([a, b]) => map.at.get(a)?.place !== map.at.get(b)?.place)
  if (links.length === 0) return `${several(notes, 'note')} in ${several(projects, 'project')}, and no link between them yet.`
  return cross ? `${several(notes, 'note')}, linked across ${several(projects, 'project')}.` : `${several(notes, 'note')} in ${several(projects, 'project')}, with ${several(links.length, 'link')} between them.`
}

export interface Filter {
  text: string
  /** '' for every one. */
  place: string
  kind: NoteKind | ''
}
/** The notes that a filter leaves bright, in the order of the picture; null when nothing is filtered. */
export function lit(map: VaultMap, sets: readonly NoteSet[], f: Filter): Array<{ path: string; name: string; where: string }> | null {
  const text = f.text.trim().toLowerCase()
  if (!text && !f.place && !f.kind) return null
  return sets.flatMap((s) =>
    f.place && s.id !== f.place
      ? []
      : s.notes.filter((n) => (!text || n.name.toLowerCase().includes(text)) && (!f.kind || map.at.get(n.path)?.note.kind === f.kind)).map((n) => ({ path: n.path, name: n.name, where: s.name })),
  )
}

/** How many notes a note is linked with, and how many of them point to it. */
export function degree(links: ReadonlyArray<readonly [string, string]>, path: string): { all: number; from: number } {
  const others = new Set<string>()
  let from = 0
  for (const [a, b] of links) {
    if (a !== path && b !== path) continue
    others.add(a === path ? b : a)
    if (b === path) from++
  }
  return { all: others.size, from }
}
