import { useMemo, useSyncExternalStore } from 'react'
import type { Section } from '../api/types'
import { LIVE } from '../api/config'
import { mockSections } from '../data/mock'
import {
  SECTIONS_VERSION,
  addSection,
  assignTeam,
  cleanSectionName,
  emptySectionsDoc,
  fetchSectionsDoc,
  removeSection,
  renameSection,
  saveSectionsDoc,
  sectionNameProblem,
  sectionOfTeam,
  sectionsSaveProblem,
  toSections,
  toggleSection,
} from '../api/sections'
import type { SectionsDoc } from '../api/sections'

export type SectionsStatus = 'loading' | 'ready' | 'error'

export interface SectionsSnapshot {
  /** loading: the first read is out; error: it failed, so no section is drawn (never a sample one). */
  status: SectionsStatus
  doc: SectionsDoc
  /** A save is on its way to the server. */
  saving: boolean
  /** The last refusal or failure, in words; '' when there is none. */
  error: string
}

export type SectionOutcome = { ok: true; id: string } | { ok: false; problem: string }

export interface SectionsStoreDeps {
  live: boolean
  /** The document outside the served app (vite dev / tests): there at once, never sent anywhere. */
  mock: SectionsDoc
  read: () => Promise<SectionsDoc>
  write: (doc: SectionsDoc) => Promise<SectionsDoc>
}

export interface SectionsStore {
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => SectionsSnapshot
  /** Shows the new section at once and saves the whole document; resolves with its id, or why nothing was made. */
  add: (name: string) => Promise<SectionOutcome>
  rename: (id: string, name: string) => SectionOutcome
  remove: (id: string) => SectionOutcome
  toggle: (id: string) => SectionOutcome
  /** File a project (team id) under a section, or null for "All projects"; it leaves every other section. Shows at once
   *  and saves the whole document, like every other change. A project filed where it already is does nothing. */
  move: (teamId: string, sectionId: string | null) => SectionOutcome
  reload: () => Promise<void>
  /** Says why something was not done (the same place a refused save is shown). */
  report: (problem: string) => void
  dismiss: () => void
  /** Resolves once every save (and read) asked for so far has its answer. */
  settled: () => Promise<void>
}

export const SECTIONS_NOT_READ = 'Your sections could not be read, so nothing was saved. Try again.'
const GONE = 'That section is not there any more.'

/** The sections document of the page, as the old sidebar keeps it (project_rail.js commit()): a change shows at once, and
 *  the WHOLE document goes to PUT /api/sections, one save at a time, in order. The newest answer is what stays on screen:
 *  the document as the server kept it, or after a refusal the document the server still has. In the served app nothing is
 *  shown before the first read answers; outside it the mock is there synchronously and nothing is sent. */
export function createSectionsStore(deps: SectionsStoreDeps): SectionsStore {
  const fresh = (): SectionsSnapshot =>
    deps.live
      ? { status: 'loading', doc: emptySectionsDoc(), saving: false, error: '' }
      : { status: 'ready', doc: deps.mock, saving: false, error: '' }

  let state = fresh()
  const listeners = new Set<() => void>()
  let gen = 0 // a reset starts a new generation: answers to an older one are dropped
  let changes = 0 // every change made here; a read that began before one is dropped
  let pending = 0 // saves not answered yet
  let queue: Promise<void> = Promise.resolve()
  let reading: Promise<SectionsDoc | null> | null = null

  const set = (patch: Partial<SectionsSnapshot>): void => {
    state = { ...state, ...patch }
    listeners.forEach((listener) => listener())
  }

  const refuse = (problem: string): SectionOutcome => {
    set({ error: problem })
    return { ok: false, problem }
  }

  function read(): Promise<SectionsDoc | null> {
    if (!deps.live) return Promise.resolve(state.doc)
    if (reading) return reading
    const g = gen
    const c = changes
    const run: Promise<SectionsDoc | null> = deps.read().then(
      (doc) => {
        if (g === gen && c === changes && pending === 0) set({ status: 'ready', doc })
        return doc
      },
      () => {
        if (g === gen && state.status !== 'ready') set({ status: 'error' })
        return null
      },
    )
    reading = run
    void run.then(() => {
      if (reading === run) reading = null
    })
    return run
  }

  async function ensureRead(): Promise<boolean> {
    if (state.status !== 'ready') await read()
    return state.status === 'ready'
  }

  function commit(next: SectionsDoc): void {
    const before = state.doc
    changes += 1
    set({ doc: next, error: '' })
    if (!deps.live) return
    const g = gen
    pending += 1
    if (pending === 1) set({ saving: true })
    queue = queue.then(async () => {
      try {
        const kept = await deps.write(next)
        if (g === gen && pending === 1) set({ doc: kept, error: '' })
      } catch (err) {
        if (g !== gen) return
        set({ error: sectionsSaveProblem(err) })
        if (pending === 1) {
          // show what the server still keeps; when even that cannot be read, the document from before this change
          const c = changes
          const now = await deps.read().catch((): SectionsDoc | null => null)
          if (g === gen && c === changes) set({ doc: now ?? before })
        }
      } finally {
        if (g === gen) {
          pending -= 1
          if (pending === 0) set({ saving: false })
        }
      }
    })
  }

  async function add(name: string): Promise<SectionOutcome> {
    const problem = sectionNameProblem(cleanSectionName(name))
    if (problem) return refuse(problem)
    // never a PUT built on a document that was not read: it would replace the owner's sections with this one alone
    if (!(await ensureRead())) return refuse(SECTIONS_NOT_READ)
    const change = addSection(state.doc, name)
    if (!change.ok) return refuse(change.problem)
    commit(change.doc)
    return { ok: true, id: change.section.id }
  }

  function rename(id: string, name: string): SectionOutcome {
    const current = state.doc.sections.find((s) => s.id === id)
    if (!current) return refuse(GONE)
    if (cleanSectionName(name) === current.name) return { ok: true, id }
    const change = renameSection(state.doc, id, name)
    if (!change.ok) return refuse(change.problem)
    commit(change.doc)
    return { ok: true, id }
  }

  function remove(id: string): SectionOutcome {
    if (!state.doc.sections.some((s) => s.id === id)) return refuse(GONE)
    commit(removeSection(state.doc, id))
    return { ok: true, id }
  }

  function toggle(id: string): SectionOutcome {
    if (!state.doc.sections.some((s) => s.id === id)) return refuse(GONE)
    commit(toggleSection(state.doc, id))
    return { ok: true, id }
  }

  function move(teamId: string, sectionId: string | null): SectionOutcome {
    if (!teamId) return { ok: false, problem: GONE }
    if (sectionId !== null && !state.doc.sections.some((s) => s.id === sectionId)) return refuse(GONE)
    if (sectionOfTeam(state.doc, teamId) === sectionId) return { ok: true, id: teamId }
    commit(assignTeam(state.doc, teamId, sectionId))
    return { ok: true, id: teamId }
  }

  async function reload(): Promise<void> {
    if (!deps.live) return
    set(state.status === 'error' ? { status: 'loading', error: '' } : { error: '' })
    await read()
  }

  // the old sidebar reads the sections again when its tab comes back (project_rail.js:464)
  const onVisible = (): void => {
    if (document.visibilityState === 'visible' && pending === 0) void read()
  }

  function reset(): void {
    gen += 1
    changes = 0
    pending = 0
    reading = null
    queue = Promise.resolve()
    state = fresh()
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener)
    if (listeners.size === 1 && deps.live) {
      if (state.status !== 'ready') void read()
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
    }
    return () => {
      if (!listeners.delete(listener) || listeners.size > 0) return
      if (deps.live && typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
      // nobody shows the sections any more: the next reader starts over (unless a save still waits for its answer)
      if (pending === 0) reset()
    }
  }

  return {
    subscribe,
    getSnapshot: () => state,
    add,
    rename,
    remove,
    toggle,
    move,
    reload,
    report: (problem) => {
      set({ error: problem })
    },
    dismiss: () => {
      if (state.error) set({ error: '' })
    },
    settled: async () => {
      await queue
      if (reading) await reading
    },
  }
}

const MOCK_DOC: SectionsDoc = {
  version: SECTIONS_VERSION,
  sections: mockSections.map((s) => ({ id: s.id, name: s.name, teams: [], collapsed: false })),
}

/** The one sections document of the page: the sidebar edits it, the Start screen's scope menu reads it. */
export const sectionsStore: SectionsStore = createSectionsStore({
  live: LIVE,
  mock: MOCK_DOC,
  read: fetchSectionsDoc,
  write: saveSectionsDoc,
})

/** The whole sections state (status, document, saving, the last problem). Act on it through `sectionsStore`. */
export function useSectionsStore(): SectionsSnapshot {
  return useSyncExternalStore(sectionsStore.subscribe, sectionsStore.getSnapshot, sectionsStore.getSnapshot)
}

/** The owner's sidebar sections (GET /api/sections) as {id, name}. Served app: starts empty and fills in — never a
 *  sample section — and follows every change the sidebar makes. Vite dev / tests: the mock, synchronously. */
export function useSections(): Section[] {
  const { doc } = useSectionsStore()
  return useMemo(() => toSections(doc), [doc])
}
