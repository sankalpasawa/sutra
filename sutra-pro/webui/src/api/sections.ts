/** The owner's sidebar sections: named groups of projects ("Clients", "Internal") that the server keeps whole, so they
 *  survive a restart and a new port (sutra_app/orchestrator/sections.py; routes in sutra_app/orchestrator/api/sections.py).
 *
 *    GET /api/sections  -> {version, sections, archived_teams}   read, no token; the empty default when nothing was saved
 *    PUT /api/sections  {version, sections, archived_teams} -> as kept
 *                                                           write, X-Sutra-Token; replaces the WHOLE document, or answers
 *                                                           422 `validation` naming each refusal (sections.py clean_doc)
 *
 *  The document (sections.py:8-16): {"version": 2, "sections": [{"id": "sec_ab12cd", "name": "Clients",
 *  "teams": ["web-development"], "collapsed": false, "archived": false}], "archived_teams": ["old-site"]}. A team is a
 *  department id (engine/spec.py:36), in ONE place: a section, the Archived group (`archived_teams`), or neither, which shows
 *  it under "All projects". An archived section sits in the Archived group with its teams. Version 1 (before archiving) is
 *  still read: nothing is archived. The helpers here never change the document they are given. */
import { ApiError, api } from './client'
import type { Section } from './types'

export const SECTIONS_PATH = '/api/sections'
/** sections.py:36-40: the document's version, at most 30 sections, a name of 1 to 40 characters, ids like sec_ab12cd. */
export const SECTIONS_VERSION = 2
export const MAX_SECTIONS = 30
export const SECTION_NAME_CHARS = 40
export const SECTION_ID_RE = /^sec_[a-z0-9]{4,16}$/
/** sections.py:43: the control characters a name loses before it is trimmed. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g

export interface SectionEntry {
  id: string
  name: string
  /** The team (department) ids filed in this section (engine/spec.py:36 `^[a-z][a-z0-9-]{1,39}$`). */
  teams: string[]
  /** Folded shut in the sidebar. */
  collapsed: boolean
  /** Filed away in the Archived group, with its teams (the section's menu: Archive section). */
  archived: boolean
}

export interface SectionsDoc {
  version: typeof SECTIONS_VERSION
  sections: SectionEntry[]
  /** The teams archived one by one (the project menu: Archive); `archived_teams` on the wire. In no section. */
  archivedTeams: string[]
}

export const emptySectionsDoc = (): SectionsDoc => ({ version: SECTIONS_VERSION, sections: [], archivedTeams: [] })

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

const copySection = (s: SectionEntry): SectionEntry => ({ id: s.id, name: s.name, teams: [...s.teams], collapsed: s.collapsed, archived: s.archived })

/** A document built from `sections` and the archived teams (the document's version is always the current one). */
const build = (sections: SectionEntry[], archivedTeams: string[]): SectionsDoc => ({ version: SECTIONS_VERSION, sections, archivedTeams })

const copyDoc = (doc: SectionsDoc): SectionsDoc => build(doc.sections.map(copySection), [...doc.archivedTeams])

/** The body of PUT /api/sections: exactly the fields the server takes, it refuses any other (sections.py clean_doc). */
export const wireDoc = (doc: SectionsDoc): { version: number; sections: SectionEntry[]; archived_teams: string[] } => ({
  version: SECTIONS_VERSION,
  sections: doc.sections.map(copySection),
  archived_teams: [...doc.archivedTeams],
})

/** Pure: the body of GET or PUT /api/sections -> a well-formed document. Every field the server keeps is kept as it came,
 *  the teams and the folded state too, so the next PUT of the whole document never drops them; an entry that is not a
 *  section (no id) is left out, and anything else reads as the empty default, as the old sidebar does (sections_store.js). */
export function mapSectionsDoc(raw: unknown): SectionsDoc {
  const list = isObj(raw) && Array.isArray(raw.sections) ? raw.sections : []
  const shelved = isObj(raw) && Array.isArray(raw.archived_teams) ? raw.archived_teams : []
  return build(
    list
      .filter(isObj)
      .filter((s) => typeof s.id === 'string' && s.id !== '')
      .map((s) => ({
        id: String(s.id),
        name: typeof s.name === 'string' ? s.name : '',
        teams: Array.isArray(s.teams) ? s.teams.filter((t): t is string => typeof t === 'string') : [],
        collapsed: s.collapsed === true,
        archived: s.archived === true,
      })),
    shelved.filter((t): t is string => typeof t === 'string'),
  )
}

/** Pure: the {id, name} list the rest of the app reads (the Start screen's scope menu). */
export const toSections = (doc: SectionsDoc): Section[] => doc.sections.filter((s) => !s.archived).map(({ id, name }) => ({ id, name }))

/** A name as the server keeps it (sections.py:51-53): control characters dropped, then trimmed. A non-string is "". */
export function cleanSectionName(value: unknown): string {
  return typeof value === 'string' ? value.replace(CONTROL, '').trim() : ''
}

/** Why a cleaned name would be refused, in words, or '' (sections.py:86-90). Counted like Python's len(): code points. */
export function sectionNameProblem(name: string): string {
  if (name === '') return 'A section needs a name.'
  if ([...name].length > SECTION_NAME_CHARS) return `A section name can be at most ${SECTION_NAME_CHARS} characters.`
  return ''
}

export const TOO_MANY_SECTIONS = `You can have at most ${MAX_SECTIONS} sections.`

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

function randomChars(n: number): string {
  const bytes = new Uint8Array(n)
  if (typeof globalThis.crypto?.getRandomValues === 'function') globalThis.crypto.getRandomValues(bytes)
  else for (let i = 0; i < n; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('')
}

/** A fresh id the server takes (SECTION_ID_RE: `sec_` and six letters or digits) that no section has yet. */
export function newSectionId(taken: Iterable<string>, random: (n: number) => string = randomChars): string {
  const used = new Set(taken)
  for (let i = 0; i < 64; i += 1) {
    const id = `sec_${random(6)}`
    if (SECTION_ID_RE.test(id) && !used.has(id)) return id
  }
  return `sec_${randomChars(16)}`
}

export type SectionChange = { ok: true; doc: SectionsDoc } | { ok: false; problem: string }

/** Pure: a new document with a section named `name` at the end (a fresh id, no teams, open: the next thing the owner does is fill it). */
export function addSection(
  doc: SectionsDoc,
  name: string,
  random?: (n: number) => string,
): { ok: true; doc: SectionsDoc; section: SectionEntry } | { ok: false; problem: string } {
  const clean = cleanSectionName(name)
  const problem = sectionNameProblem(clean)
  if (problem) return { ok: false, problem }
  if (doc.sections.length >= MAX_SECTIONS) return { ok: false, problem: TOO_MANY_SECTIONS }
  const section: SectionEntry = { id: newSectionId(doc.sections.map((s) => s.id), random), name: clean, teams: [], collapsed: false, archived: false }
  const copy = copyDoc(doc)
  return { ok: true, doc: build([...copy.sections, section], copy.archivedTeams), section }
}

/** Pure: a new document with that section renamed (the same name rules). */
export function renameSection(doc: SectionsDoc, id: string, name: string): SectionChange {
  const clean = cleanSectionName(name)
  const problem = sectionNameProblem(clean)
  if (problem) return { ok: false, problem }
  if (!doc.sections.some((s) => s.id === id)) return { ok: false, problem: 'That section is not there any more.' }
  const copy = copyDoc(doc)
  return { ok: true, doc: build(copy.sections.map((s) => (s.id === id ? { ...s, name: clean } : s)), copy.archivedTeams) }
}

/** Pure: a new document without that section; its teams go back to All projects. */
export function removeSection(doc: SectionsDoc, id: string): SectionsDoc {
  const copy = copyDoc(doc)
  return build(copy.sections.filter((s) => s.id !== id), copy.archivedTeams)
}

/** Pure: a new document with that section folded, or open. */
export function foldSection(doc: SectionsDoc, id: string, collapsed: boolean): SectionsDoc {
  const copy = copyDoc(doc)
  return build(copy.sections.map((s) => (s.id === id ? { ...s, collapsed } : s)), copy.archivedTeams)
}

/** Pure: a new document with `teamId` in `sectionId` and out of every other section AND out of the Archived group, or in
 *  none when `sectionId` is null (back to "All projects"), as the old rail's assign() does (sections_store.js:824-832). An
 *  unknown section id changes nothing (the document comes back unchanged), and an empty team id is a no-op. A team sits in
 *  one place only. */
export function assignTeam(doc: SectionsDoc, teamId: string, sectionId: string | null): SectionsDoc {
  if (!teamId) return copyDoc(doc)
  if (sectionId !== null && !doc.sections.some((s) => s.id === sectionId)) return copyDoc(doc)
  return build(
    doc.sections.map((s) => {
      const without = s.teams.filter((t) => t !== teamId)
      return { ...copySection(s), teams: s.id === sectionId ? [...without, teamId] : without }
    }),
    doc.archivedTeams.filter((t) => t !== teamId),
  )
}

/** Pure: the team stands where it stood in `before`: in the same section at the same place, in the Archived group, or in none. What else was changed
 *  since then stays (the Undo of a move or an archive). */
export function putTeamBack(doc: SectionsDoc, teamId: string, before: SectionsDoc): SectionsDoc {
  const out = assignTeam(doc, teamId, null)
  const back = (now: string[], was: string[]): void => void (was.includes(teamId) && now.splice(was.indexOf(teamId), 0, teamId))
  out.sections.forEach((s) => back(s.teams, before.sections.find((b) => b.id === s.id)?.teams ?? []))
  back(out.archivedTeams, before.archivedTeams)
  return out
}

/** Pure: a section that was taken away is there again, at its place, with the teams it had that were not filed elsewhere since. */
export function putSectionBack(doc: SectionsDoc, id: string, before: SectionsDoc): SectionsDoc {
  const at = before.sections.findIndex((s) => s.id === id)
  if (at < 0 || doc.sections.some((s) => s.id === id)) return copyDoc(doc)
  const section = copySection(before.sections[at])
  const out = copyDoc(doc)
  out.sections.splice(at, 0, { ...section, teams: section.teams.filter((t) => sectionOfTeam(doc, t) === null && !isArchivedOnItsOwn(doc, t)) })
  return out
}

/** Which section a team is filed under now, or null for "All projects" or the Archived group (the first section that lists it). */
export function sectionOfTeam(doc: SectionsDoc, teamId: string): string | null {
  for (const s of doc.sections) if (s.teams.includes(teamId)) return s.id
  return null
}

/** The team was archived on its own (project menu: Archive); a team in an archived SECTION is not (see `isArchivedTeam`). */
export const isArchivedOnItsOwn = (doc: SectionsDoc, teamId: string): boolean => doc.archivedTeams.includes(teamId)

/** The team is in the Archived group: archived on its own, or filed in an archived section. */
export function isArchivedTeam(doc: SectionsDoc, teamId: string): boolean {
  return isArchivedOnItsOwn(doc, teamId) || doc.sections.some((s) => s.archived && s.teams.includes(teamId))
}

/** Pure: the team moves into the Archived group: out of its section, into `archivedTeams`. Archived already: unchanged. */
export function archiveTeam(doc: SectionsDoc, teamId: string): SectionsDoc {
  if (!teamId) return copyDoc(doc)
  return build(
    doc.sections.map((s) => ({ ...copySection(s), teams: s.teams.filter((t) => t !== teamId) })),
    [...doc.archivedTeams.filter((t) => t !== teamId), teamId],
  )
}

/** Pure: the team leaves the Archived group and is back under "All projects". */
export function unarchiveTeam(doc: SectionsDoc, teamId: string): SectionsDoc {
  return assignTeam(doc, teamId, null)
}

/** Pure: that section moves into the Archived group with its teams (or out of it again). An unknown id changes nothing. */
export function setSectionArchived(doc: SectionsDoc, id: string, archived: boolean): SectionsDoc {
  const copy = copyDoc(doc)
  return build(copy.sections.map((s) => (s.id === id ? { ...s, archived } : s)), copy.archivedTeams)
}

/* ---------------- grouping and the find box ---------------- */

export interface SectionGroup<P> {
  section: SectionEntry
  projects: P[]
}
export interface GroupedProjects<P> {
  /** The sections that are not archived, in order. */
  sections: SectionGroup<P>[]
  /** Every project in no section and not archived: "All projects". */
  rest: P[]
  /** The Archived group: the archived sections (each with its projects) ... */
  archivedSections: SectionGroup<P>[]
  /** ... and the projects archived on their own. */
  archivedProjects: P[]
}

/** Pure: the old sidebar's group() (sections_store.js): each section in order with the sidebar's projects its `teams`
 *  holds, in the sidebar's own order (a project sits in the first section that lists it), then every other project,
 *  newest first (D724: a new project was the last of 55 rows, past the group's ROW_CAP, so the owner could not find it). A
 *  team the sidebar does not show is left out of the groups and stays in the document. */
export function groupProjects<P extends { id: string }>(doc: SectionsDoc, projects: P[]): GroupedProjects<P> {
  const first = new Map<string, P>()
  for (const p of projects) if (p.id && !first.has(p.id)) first.set(p.id, p)
  const shown = projects.filter((p) => first.get(p.id) === p)
  const placed = new Set<string>()
  const groups = doc.sections.map((section) => {
    const mine = new Set(section.teams.filter((t) => !placed.has(t)))
    mine.forEach((t) => placed.add(t))
    return { section, projects: shown.filter((p) => mine.has(p.id)) }
  })
  const own = new Set(doc.archivedTeams.filter((t) => !placed.has(t)))
  own.forEach((t) => placed.add(t))
  return {
    sections: groups.filter((g) => !g.section.archived),
    archivedSections: groups.filter((g) => g.section.archived),
    archivedProjects: shown.filter((p) => own.has(p.id)),
    rest: shown.filter((p) => !placed.has(p.id)).reverse(),      // D724: newest first (the server lists them in the order they were made)
  }
}

const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** The words of a find query, cleaned as the old search box cleans it (team_find.js:25, 34: control characters and runs of
 *  space are one space, at most 200 characters), then compared without case or accents ("cafe" finds "Café"). */
export function findWords(query: string): string[] {
  const clean = query.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)
  return fold(clean).split(' ').filter(Boolean)
}

/** Every word is somewhere in the name. */
export function nameMatches(name: string, words: string[]): boolean {
  const hay = fold(name)
  return words.every((w) => hay.includes(w))
}

/** Pure: what the find box leaves. A section whose name matches keeps all its projects; any other keeps only the projects
 *  whose names match, and is left out when none does. No words: the groups as they are. */
export function filterGrouped<P extends { name: string }>(grouped: GroupedProjects<P>, words: string[]): GroupedProjects<P> {
  if (words.length === 0) return grouped
  const keep = (groups: SectionGroup<P>[]): SectionGroup<P>[] =>
    groups.flatMap((g) => {
      if (nameMatches(g.section.name, words)) return [g]
      const projects = g.projects.filter((p) => nameMatches(p.name, words))
      return projects.length ? [{ section: g.section, projects }] : []
    })
  return {
    sections: keep(grouped.sections),
    archivedSections: keep(grouped.archivedSections),
    archivedProjects: grouped.archivedProjects.filter((p) => nameMatches(p.name, words)),
    rest: grouped.rest.filter((p) => nameMatches(p.name, words)),
  }
}

/* ---------------- the two routes ---------------- */

/** GET /api/sections (read: no token). The empty default when nothing was saved or the file is damaged (sections.py:124-139). */
export async function fetchSectionsDoc(): Promise<SectionsDoc> {
  return mapSectionsDoc(await api.get<unknown>(SECTIONS_PATH))
}

/** PUT /api/sections (write: api.put attaches X-Sutra-Token) with the WHOLE document, as the old sidebar sends it
 *  (sections_store.js save()). Answers the document as the server kept it (sections.py:141-145). */
export async function saveSectionsDoc(doc: SectionsDoc): Promise<SectionsDoc> {
  return mapSectionsDoc(await api.put<unknown>(SECTIONS_PATH, wireDoc(doc)))
}

/** A failed save, in words: a 422 is the server refusing the document (sections.py:110-115); anything else did not arrive. */
export function sectionsSaveProblem(err: unknown): string {
  if (err instanceof ApiError && err.status === 422) return 'Sutra Pro refused that change to your sections.'
  return 'Your sections could not be saved. Try again.'
}
