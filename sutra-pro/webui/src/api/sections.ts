/** The owner's sidebar sections: named groups of projects ("Clients", "Internal") that the server keeps whole, so they
 *  survive a restart and a new port (sutra_app/orchestrator/sections.py; routes in sutra_app/orchestrator/api/sections.py).
 *
 *    GET /api/sections  -> {version, sections}              read, no token; the empty default when nothing was saved
 *    PUT /api/sections  {version, sections} -> as kept      write, X-Sutra-Token; replaces the WHOLE document, or answers
 *                                                           422 `validation` naming each refusal (sections.py:110-115)
 *
 *  The document (sections.py:8-14): {"version": 1, "sections": [{"id": "sec_ab12cd", "name": "Clients",
 *  "teams": ["web-development"], "collapsed": false}]}. A team is a department id (engine/spec.py:36), in at most one
 *  section; a team in none shows under "All projects". The helpers here never change the document they are given. */
import { ApiError, api } from './client'
import type { Section } from './types'

export const SECTIONS_PATH = '/api/sections'
/** sections.py:36-40: the document's version, at most 30 sections, a name of 1 to 40 characters, ids like sec_ab12cd. */
export const SECTIONS_VERSION = 1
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
}

export interface SectionsDoc {
  version: typeof SECTIONS_VERSION
  sections: SectionEntry[]
}

export const emptySectionsDoc = (): SectionsDoc => ({ version: SECTIONS_VERSION, sections: [] })

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

const copySection = (s: SectionEntry): SectionEntry => ({ id: s.id, name: s.name, teams: [...s.teams], collapsed: s.collapsed })

/** Exactly the fields the server takes: it refuses any other (sections.py:60-61, 77-78). */
const copyDoc = (doc: SectionsDoc): SectionsDoc => ({ version: SECTIONS_VERSION, sections: doc.sections.map(copySection) })

/** Pure: the body of GET or PUT /api/sections -> a well-formed document. Every field the server keeps is kept as it came,
 *  the teams and the folded state too, so the next PUT of the whole document never drops them; an entry that is not a
 *  section (no id) is left out, and anything else reads as the empty default, as the old sidebar does (sections_store.js). */
export function mapSectionsDoc(raw: unknown): SectionsDoc {
  const list = isObj(raw) && Array.isArray(raw.sections) ? raw.sections : []
  return {
    version: SECTIONS_VERSION,
    sections: list
      .filter(isObj)
      .filter((s) => typeof s.id === 'string' && s.id !== '')
      .map((s) => ({
        id: String(s.id),
        name: typeof s.name === 'string' ? s.name : '',
        teams: Array.isArray(s.teams) ? s.teams.filter((t): t is string => typeof t === 'string') : [],
        collapsed: s.collapsed === true,
      })),
  }
}

/** Pure: the {id, name} list the rest of the app reads (the Start screen's scope menu). */
export const toSections = (doc: SectionsDoc): Section[] => doc.sections.map(({ id, name }) => ({ id, name }))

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

/** Pure: a new document with a section named `name` at the end (a fresh id, no teams, FOLDED SHUT: every group starts closed, D536), as the old sidebar's add(). */
export function addSection(
  doc: SectionsDoc,
  name: string,
  random?: (n: number) => string,
): { ok: true; doc: SectionsDoc; section: SectionEntry } | { ok: false; problem: string } {
  const clean = cleanSectionName(name)
  const problem = sectionNameProblem(clean)
  if (problem) return { ok: false, problem }
  if (doc.sections.length >= MAX_SECTIONS) return { ok: false, problem: TOO_MANY_SECTIONS }
  const section: SectionEntry = { id: newSectionId(doc.sections.map((s) => s.id), random), name: clean, teams: [], collapsed: true }
  return { ok: true, doc: { version: SECTIONS_VERSION, sections: [...doc.sections.map(copySection), section] }, section }
}

/** Pure: a new document with that section renamed (the same name rules). */
export function renameSection(doc: SectionsDoc, id: string, name: string): SectionChange {
  const clean = cleanSectionName(name)
  const problem = sectionNameProblem(clean)
  if (problem) return { ok: false, problem }
  if (!doc.sections.some((s) => s.id === id)) return { ok: false, problem: 'That section is not there any more.' }
  return { ok: true, doc: { version: SECTIONS_VERSION, sections: doc.sections.map((s) => (s.id === id ? { ...copySection(s), name: clean } : copySection(s))) } }
}

/** Pure: a new document without that section; its teams go back to All projects. */
export function removeSection(doc: SectionsDoc, id: string): SectionsDoc {
  return { version: SECTIONS_VERSION, sections: doc.sections.filter((s) => s.id !== id).map(copySection) }
}

/** Pure: a new document with that section folded the other way. */
export function toggleSection(doc: SectionsDoc, id: string): SectionsDoc {
  return { version: SECTIONS_VERSION, sections: doc.sections.map((s) => (s.id === id ? { ...copySection(s), collapsed: !s.collapsed } : copySection(s))) }
}

/** Pure: a new document with `teamId` in `sectionId` and out of every other section, or in none when `sectionId` is null
 *  (back to "All projects"), as the old rail's assign() does (sections_store.js:824-832). An unknown section id changes
 *  nothing (the document comes back unchanged), and an empty team id is a no-op. A team sits in at most one section. */
export function assignTeam(doc: SectionsDoc, teamId: string, sectionId: string | null): SectionsDoc {
  if (!teamId) return copyDoc(doc)
  if (sectionId !== null && !doc.sections.some((s) => s.id === sectionId)) return copyDoc(doc)
  return {
    version: SECTIONS_VERSION,
    sections: doc.sections.map((s) => {
      const without = s.teams.filter((t) => t !== teamId)
      const teams = s.id === sectionId ? [...without, teamId] : without
      return { id: s.id, name: s.name, teams, collapsed: s.collapsed }
    }),
  }
}

/** Which section a team is filed under now, or null for "All projects" (the first section that lists it). */
export function sectionOfTeam(doc: SectionsDoc, teamId: string): string | null {
  for (const s of doc.sections) if (s.teams.includes(teamId)) return s.id
  return null
}

/* ---------------- grouping and the find box ---------------- */

export interface SectionGroup<P> {
  section: SectionEntry
  projects: P[]
}
export interface GroupedProjects<P> {
  sections: SectionGroup<P>[]
  /** Every project in no section: "All projects". */
  rest: P[]
}

/** Pure: the old sidebar's group() (sections_store.js): each section in order with the sidebar's projects its `teams`
 *  holds, in the sidebar's own order (a project sits in the first section that lists it), then every other project. A
 *  team the sidebar does not show is left out of the groups and stays in the document. */
export function groupProjects<P extends { id: string }>(doc: SectionsDoc, projects: P[]): GroupedProjects<P> {
  const first = new Map<string, P>()
  for (const p of projects) if (p.id && !first.has(p.id)) first.set(p.id, p)
  const shown = projects.filter((p) => first.get(p.id) === p)
  const placed = new Set<string>()
  const sections = doc.sections.map((section) => {
    const mine = new Set(section.teams.filter((t) => !placed.has(t)))
    mine.forEach((t) => placed.add(t))
    return { section, projects: shown.filter((p) => mine.has(p.id)) }
  })
  return { sections, rest: shown.filter((p) => !placed.has(p.id)) }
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
  const sections = grouped.sections.flatMap((g) => {
    if (nameMatches(g.section.name, words)) return [g]
    const projects = g.projects.filter((p) => nameMatches(p.name, words))
    return projects.length ? [{ section: g.section, projects }] : []
  })
  return { sections, rest: grouped.rest.filter((p) => nameMatches(p.name, words)) }
}

/* ---------------- the two routes ---------------- */

/** GET /api/sections (read: no token). The empty default when nothing was saved or the file is damaged (sections.py:124-139). */
export async function fetchSectionsDoc(): Promise<SectionsDoc> {
  return mapSectionsDoc(await api.get<unknown>(SECTIONS_PATH))
}

/** PUT /api/sections (write: api.put attaches X-Sutra-Token) with the WHOLE document, as the old sidebar sends it
 *  (sections_store.js save()). Answers the document as the server kept it (sections.py:141-145). */
export async function saveSectionsDoc(doc: SectionsDoc): Promise<SectionsDoc> {
  return mapSectionsDoc(await api.put<unknown>(SECTIONS_PATH, copyDoc(doc)))
}

/** A failed save, in words: a 422 is the server refusing the document (sections.py:110-115); anything else did not arrive. */
export function sectionsSaveProblem(err: unknown): string {
  if (err instanceof ApiError && err.status === 422) return 'Sutra Pro refused that change to your sections.'
  return 'Your sections could not be saved. Try again.'
}
