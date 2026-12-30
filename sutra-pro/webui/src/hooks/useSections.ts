import { useSyncExternalStore } from 'react'
import {
  addSection,
  archiveTeam,
  assignTeam,
  cleanSectionName,
  emptySectionsDoc,
  fetchSectionsDoc,
  foldSection,
  isArchivedOnItsOwn,
  isArchivedTeam,
  putSectionBack,
  putTeamBack,
  removeSection,
  renameSection,
  saveSectionsDoc,
  sectionNameProblem,
  sectionOfTeam,
  sectionsSaveProblem,
  setSectionArchived,
  unarchiveTeam,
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
  /** The last move, archive or deleted section, which one Undo takes back; null when there is none. It goes after UNDO_MS, when the next of these is
   *  done, or when its own save fails. What was done beside it (a fold, a new name) stays, and so does the Undo. */
  undo: UndoNote | null
}

export interface UndoNote {
  /** What was done, in words ("Moved Growth to Clients."). */
  label: string
}

/** How long the Undo toast stays (the owner's decision: 10 seconds). */
export const UNDO_MS = 10_000

export type SectionOutcome = { ok: true; id: string } | { ok: false; problem: string }

export interface SectionsStoreDeps {
  read: () => Promise<SectionsDoc>
  write: (doc: SectionsDoc) => Promise<SectionsDoc>
}

export interface SectionsStore {
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => SectionsSnapshot
  /** Shows the new section at once and saves the whole document; resolves with its id, or why nothing was made. */
  add: (name: string) => Promise<SectionOutcome>
  rename: (id: string, name: string) => SectionOutcome
  /** Take a section away; its projects stand in no section. */
  remove: (id: string, label?: string) => SectionOutcome
  toggle: (id: string) => SectionOutcome
  /** File a project (team id) under a section, or null for "All projects"; it leaves every other section. Shows at once
   *  and saves the whole document, like every other change. A project filed where it already is does nothing. */
  move: (teamId: string, sectionId: string | null, label?: string) => SectionOutcome
  /** Archive a project (into the Archived group) or take it out again (back to All projects). `label` is what the Undo toast says. */
  archiveTeam: (teamId: string, label?: string) => SectionOutcome
  unarchiveTeam: (teamId: string, label?: string) => SectionOutcome
  /** Archive a section with its projects, or take it out of the Archived group. */
  archiveSection: (id: string, label?: string) => SectionOutcome
  unarchiveSection: (id: string, label?: string) => SectionOutcome
  /** Takes back that one change, and nothing that was done since. Does nothing when there is nothing to undo. */
  undo: () => void
  dismissUndo: () => void
  reload: () => Promise<void>
  /** Says why something was not done (the same place a refused save is shown). */
  report: (problem: string) => void
  dismiss: () => void
  /** Resolves once every save (and read) asked for so far has its answer. */
  settled: () => Promise<void>
}

export const SECTIONS_NOT_READ = 'Your sections could not be read, so nothing was saved. Try again.'
const GONE = 'That section is not there any more.'

type Change = (doc: SectionsDoc) => SectionsDoc

/** The sections document of the page: a change shows at once, and is then made to the document as the server has it at that moment (another window of
 *  the app may have changed it since), which goes back WHOLE to PUT /api/sections, one save at a time, in order. The newest answer is what stays on
 *  screen: the document as the server kept it, or after a refusal the document the server still has. Nothing is shown before the first read answers,
 *  and a failed read draws no section (never a sample one). */
export function createSectionsStore(deps: SectionsStoreDeps): SectionsStore {
  const fresh = (): SectionsSnapshot => ({ status: 'loading', doc: emptySectionsDoc(), saving: false, error: '', undo: null })

  let state = fresh()
  let undoStep: { back: Change; of: string } | null = null // what the Undo note takes back, and the project or section it is about
  let undoTimer: ReturnType<typeof setTimeout> | null = null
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

  function clearUndo(): void {
    if (undoTimer) clearTimeout(undoTimer)
    undoTimer = null
    undoStep = null
    if (state.undo) set({ undo: null })
  }

  /** `note` set: this change can be undone, and the note says so for UNDO_MS. */
  function commit(change: Change, note?: { label: string; back: Change; of: string }): void {
    const before = state.doc
    changes += 1
    set({ doc: change(before), error: '' })
    if (note) {
      clearUndo()
      undoStep = note
      undoTimer = setTimeout(clearUndo, UNDO_MS)
      set({ undo: { label: note.label } })
    }
    const g = gen
    pending += 1
    if (pending === 1) set({ saving: true })
    queue = queue.then(async () => {
      try {
        const kept = await deps.write(change(await deps.read()))
        if (g === gen && pending === 1) set({ doc: kept, error: '' })
      } catch (err) {
        if (g !== gen) return
        if (note && undoStep === note) clearUndo()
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
    const made = addSection(state.doc, name)
    if (!made.ok) return refuse(made.problem)
    commit((doc) => putSectionBack(doc, made.section.id, made.doc))
    return { ok: true, id: made.section.id }
  }

  function rename(id: string, name: string): SectionOutcome {
    const current = state.doc.sections.find((s) => s.id === id)
    if (!current) return refuse(GONE)
    if (cleanSectionName(name) === current.name) return { ok: true, id }
    const problem = sectionNameProblem(cleanSectionName(name))
    if (problem) return refuse(problem)
    commit((doc) => {
      const out = renameSection(doc, id, name)
      return out.ok ? out.doc : doc
    })
    return { ok: true, id }
  }

  function remove(id: string, label?: string): SectionOutcome {
    if (!state.doc.sections.some((s) => s.id === id)) return refuse(GONE)
    const before = state.doc
    commit((doc) => removeSection(doc, id), label ? { label, of: id, back: (doc) => putSectionBack(doc, id, before) } : undefined)
    return { ok: true, id }
  }

  function toggle(id: string): SectionOutcome {
    const current = state.doc.sections.find((s) => s.id === id)
    if (!current) return refuse(GONE)
    commit((doc) => foldSection(doc, id, !current.collapsed))
    return { ok: true, id }
  }

  /** One project goes somewhere else. Without a label (it was deleted, or it is new) a note about the same project is over. */
  function place(teamId: string, change: Change, label?: string): SectionOutcome {
    const before = state.doc
    if (!label && undoStep?.of === teamId) clearUndo()
    commit(change, label ? { label, of: teamId, back: (doc) => putTeamBack(doc, teamId, before) } : undefined)
    return { ok: true, id: teamId }
  }

  function move(teamId: string, sectionId: string | null, label?: string): SectionOutcome {
    if (!teamId) return { ok: false, problem: GONE }
    if (sectionId !== null && !state.doc.sections.some((s) => s.id === sectionId && !s.archived)) return refuse(GONE)
    // a project already filed there does nothing; one in the Archived group is filed nowhere, so moving it out is a change
    if (sectionOfTeam(state.doc, teamId) === sectionId && !isArchivedTeam(state.doc, teamId)) return { ok: true, id: teamId }
    return place(teamId, (doc) => assignTeam(doc, teamId, sectionId), label)
  }

  function archiveOne(teamId: string, label?: string): SectionOutcome {
    if (!teamId) return { ok: false, problem: GONE }
    if (isArchivedTeam(state.doc, teamId)) return { ok: true, id: teamId }
    return place(teamId, (doc) => archiveTeam(doc, teamId), label)
  }

  function unarchiveOne(teamId: string, label?: string): SectionOutcome {
    if (!teamId) return { ok: false, problem: GONE }
    if (!isArchivedOnItsOwn(state.doc, teamId)) return { ok: true, id: teamId }
    return place(teamId, (doc) => unarchiveTeam(doc, teamId), label)
  }

  function flagSection(id: string, archived: boolean, label?: string): SectionOutcome {
    const current = state.doc.sections.find((s) => s.id === id)
    if (!current) return refuse(GONE)
    if (current.archived === archived) return { ok: true, id }
    commit((doc) => setSectionArchived(doc, id, archived), label ? { label, of: id, back: (doc) => setSectionArchived(doc, id, !archived) } : undefined)
    return { ok: true, id }
  }

  function undo(): void {
    const step = undoStep
    clearUndo()
    if (step) commit(step.back)
  }

  async function reload(): Promise<void> {
    set(state.status === 'error' ? { status: 'loading', error: '' } : { error: '' })
    await read()
  }

  // read again when the owner comes back to this window: another one may have changed them
  const onVisible = (): void => {
    if (document.visibilityState === 'visible' && pending === 0) void read()
  }

  function reset(): void {
    if (undoTimer) clearTimeout(undoTimer)
    undoTimer = null
    undoStep = null
    gen += 1
    changes = 0
    pending = 0
    reading = null
    queue = Promise.resolve()
    state = fresh()
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener)
    if (listeners.size === 1) {
      if (state.status !== 'ready') void read()
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', onVisible)
        window.addEventListener('focus', onVisible)
      }
    }
    return () => {
      if (!listeners.delete(listener) || listeners.size > 0) return
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisible)
        window.removeEventListener('focus', onVisible)
      }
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
    archiveTeam: archiveOne,
    unarchiveTeam: unarchiveOne,
    archiveSection: (id, label) => flagSection(id, true, label),
    unarchiveSection: (id, label) => flagSection(id, false, label),
    undo,
    dismissUndo: clearUndo,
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

/** The one sections document of the page: the sidebar edits it, the Start screen's scope menu reads it. */
export const sectionsStore: SectionsStore = createSectionsStore({
  read: fetchSectionsDoc,
  write: saveSectionsDoc,
})

/** The whole sections state (status, document, saving, the last problem). Act on it through `sectionsStore`. */
export function useSectionsStore(): SectionsSnapshot {
  return useSyncExternalStore(sectionsStore.subscribe, sectionsStore.getSnapshot, sectionsStore.getSnapshot)
}
