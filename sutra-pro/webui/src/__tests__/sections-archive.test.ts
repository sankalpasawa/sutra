/** The sections document, version 2: `archived` on a section and `archived_teams` (sutra_app/orchestrator/sections.py). The pure
 *  helpers, the wire body, and the store's Undo (the document from before, back with ONE PUT, for ten seconds). */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  archiveTeam,
  assignTeam,
  filterGrouped,
  groupProjects,
  isArchivedOnItsOwn,
  isArchivedTeam,
  mapSectionsDoc,
  setSectionArchived,
  toSections,
  unarchiveTeam,
  wireDoc,
} from '../api/sections'
import type { SectionsDoc } from '../api/sections'
import { UNDO_MS, createSectionsStore } from '../hooks/useSections'

const sec = (id: string, name: string, teams: string[], archived = false) => ({ id, name, teams, collapsed: false, archived })
const DOC: SectionsDoc = {
  version: 2,
  sections: [sec('sec_aaaaaa', 'Clients', ['a', 'b']), sec('sec_bbbbbb', 'Old', ['c'], true)],
  archivedTeams: ['d'],
}
const clone = (d: SectionsDoc): SectionsDoc => JSON.parse(JSON.stringify(d)) as SectionsDoc
const projects = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, name: `Project ${id}` }))

describe('reading the document', () => {
  it('reads the archived flags and the archived teams the server keeps', () => {
    const doc = mapSectionsDoc({ version: 2, sections: [{ id: 'sec_aaaaaa', name: 'X', teams: [], collapsed: true, archived: true }], archived_teams: ['d', 7] })
    expect(doc).toEqual({ version: 2, sections: [{ id: 'sec_aaaaaa', name: 'X', teams: [], collapsed: true, archived: true }], archivedTeams: ['d'] })
  })

  it('reads a version 1 document (no archived anything) as version 2 with nothing archived', () => {
    const doc = mapSectionsDoc({ version: 1, sections: [{ id: 'sec_aaaaaa', name: 'X', teams: ['a'], collapsed: false }] })
    expect(doc).toEqual({ version: 2, sections: [{ id: 'sec_aaaaaa', name: 'X', teams: ['a'], collapsed: false, archived: false }], archivedTeams: [] })
  })

  it('writes exactly the fields the server takes: archived_teams on the wire, never archivedTeams', () => {
    const body = wireDoc(DOC)
    expect(Object.keys(body).sort()).toEqual(['archived_teams', 'sections', 'version'])
    expect(body).toEqual({ version: 2, sections: DOC.sections, archived_teams: ['d'] })
  })

  it('offers the Start screen the sections that are not archived', () => {
    expect(toSections(DOC)).toEqual([{ id: 'sec_aaaaaa', name: 'Clients' }])
  })
})

describe('archiving (pure)', () => {
  it('archiveTeam takes a project out of its section into archived_teams; the input is not changed', () => {
    const before = clone(DOC)
    const next = archiveTeam(DOC, 'a')
    expect(next.sections[0].teams).toEqual(['b'])
    expect(next.archivedTeams).toEqual(['d', 'a'])
    expect(DOC).toEqual(before)
  })

  it('archiving one that is archived already leaves it where it is once', () => {
    expect(archiveTeam(DOC, 'd').archivedTeams).toEqual(['d'])
  })

  it('unarchiveTeam (and any move) takes it out of the Archived group: it is in one place only', () => {
    expect(unarchiveTeam(DOC, 'd').archivedTeams).toEqual([])
    expect(assignTeam(DOC, 'd', 'sec_aaaaaa').archivedTeams).toEqual([])
    expect(assignTeam(DOC, 'd', 'sec_aaaaaa').sections[0].teams).toEqual(['a', 'b', 'd'])
  })

  it('setSectionArchived flags one section and nothing else', () => {
    const next = setSectionArchived(DOC, 'sec_aaaaaa', true)
    expect(next.sections.map((s) => s.archived)).toEqual([true, true])
    expect(next.sections[0].teams).toEqual(['a', 'b']) // its projects stay in it
    expect(setSectionArchived(DOC, 'sec_gone00', true)).toEqual(DOC)
  })

  it('knows which projects are archived: on their own, or inside an archived section', () => {
    expect(isArchivedOnItsOwn(DOC, 'd')).toBe(true)
    expect(isArchivedOnItsOwn(DOC, 'c')).toBe(false)
    expect(isArchivedTeam(DOC, 'c')).toBe(true)
    expect(isArchivedTeam(DOC, 'a')).toBe(false)
    expect(isArchivedTeam(DOC, 'e')).toBe(false)
  })
})

describe('grouping with archived things', () => {
  it('splits the sidebar into sections, All projects, and the Archived group (its own projects and its archived sections)', () => {
    const g = groupProjects(DOC, projects)
    expect(g.sections.map((s) => [s.section.name, s.projects.map((p) => p.id)])).toEqual([['Clients', ['a', 'b']]])
    expect(g.archivedSections.map((s) => [s.section.name, s.projects.map((p) => p.id)])).toEqual([['Old', ['c']]])
    expect(g.archivedProjects.map((p) => p.id)).toEqual(['d'])
    expect(g.rest.map((p) => p.id)).toEqual(['e'])
  })

  it('a project is drawn once even if the document lists it twice', () => {
    const odd: SectionsDoc = { ...clone(DOC), archivedTeams: ['a', 'c'] }
    const g = groupProjects(odd, projects)
    const all = [...g.sections.flatMap((s) => s.projects), ...g.archivedSections.flatMap((s) => s.projects), ...g.archivedProjects, ...g.rest].map((p) => p.id)
    expect(all.sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('the find box looks in the Archived group too', () => {
    const found = filterGrouped(groupProjects(DOC, projects), ['project', 'd'])
    expect(found.archivedProjects.map((p) => p.id)).toEqual(['d'])
    expect(found.sections).toEqual([])
    expect(found.rest).toEqual([])
    const byName = filterGrouped(groupProjects(DOC, projects), ['old'])
    expect(byName.archivedSections.map((s) => s.section.name)).toEqual(['Old']) // a section found by its name keeps its projects
  })
})

describe('the store: Undo', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  function liveStore() {
    const writes: SectionsDoc[] = []
    let server = clone(DOC)
    const store = createSectionsStore({
      read: async () => clone(server),
      write: async (doc) => {
        writes.push(clone(doc))
        server = clone(doc)
        return clone(doc)
      },
    })
    const stop = store.subscribe(() => {})
    return { store, writes, stop, server: () => server }
  }

  it('a move with a label offers Undo; Undo is ONE PUT of the document from before, and the note goes', async () => {
    const { store, writes, stop } = liveStore()
    await store.settled()
    store.move('a', null, 'Moved a to All projects.')
    expect(store.getSnapshot().undo).toEqual({ label: 'Moved a to All projects.' })
    await store.settled()
    store.undo()
    await store.settled()
    expect(writes).toHaveLength(2)
    expect(writes[1]).toEqual(DOC)
    expect(store.getSnapshot().undo).toBeNull()
    store.undo() // nothing left to undo: no third PUT
    await store.settled()
    expect(writes).toHaveLength(2)
    stop()
  })

  it('a move without a label offers nothing', async () => {
    const { store, stop } = liveStore()
    await store.settled()
    store.move('a', null)
    expect(store.getSnapshot().undo).toBeNull()
    stop()
  })

  it('the note stays for ten seconds, not a moment less', async () => {
    const { store, stop } = liveStore()
    await store.settled()
    vi.useFakeTimers()
    store.archiveTeam('a', 'Archived a.')
    vi.advanceTimersByTime(UNDO_MS - 1)
    expect(store.getSnapshot().undo).toEqual({ label: 'Archived a.' })
    vi.advanceTimersByTime(1)
    expect(store.getSnapshot().undo).toBeNull()
    expect(UNDO_MS).toBe(10_000)
    stop()
  })

  it('the next archive takes the old note away; a fold does not, and Undo leaves the fold as it is', async () => {
    const { store, writes, stop } = liveStore()
    await store.settled()
    store.archiveTeam('a', 'Archived a.')
    store.archiveTeam('b', 'Archived b.')
    expect(store.getSnapshot().undo).toEqual({ label: 'Archived b.' })
    store.toggle('sec_aaaaaa')
    expect(store.getSnapshot().undo).toEqual({ label: 'Archived b.' })
    store.undo()
    await store.settled()
    const [clients] = writes.at(-1)!.sections
    expect(clients.collapsed).toBe(true)
    expect(clients.teams).toEqual(['b']) // where it was; a was archived before it, and stays there
    expect(writes.at(-1)!.archivedTeams).toEqual(['d', 'a'])
    stop()
  })

  it('a deleted section can be taken back: its name, its place and its projects, but not one that was filed elsewhere since', async () => {
    const { store, writes, stop } = liveStore()
    await store.settled()
    store.remove('sec_aaaaaa', 'Clients is deleted.')
    expect(store.getSnapshot().doc.sections.map((s) => s.name)).toEqual(['Old'])
    store.undo()
    await store.settled()
    expect(writes.at(-1)).toEqual(DOC)

    store.remove('sec_aaaaaa', 'Clients is deleted.')
    store.archiveTeam('b')
    store.undo()
    await store.settled()
    expect(writes.at(-1)!.sections[0]).toMatchObject({ name: 'Clients', teams: ['a'] })
    expect(writes.at(-1)!.archivedTeams).toEqual(['d', 'b'])
    stop()
  })

  it('a project that was deleted has nothing to take back any more', async () => {
    const { store, stop } = liveStore()
    await store.settled()
    store.archiveTeam('a', 'Archived a.')
    store.move('a', null) // what the sidebar does once it is deleted
    expect(store.getSnapshot().undo).toBeNull()
    stop()
  })

  it('archives and unarchives a section, and does nothing when it is already so', async () => {
    const { store, writes, stop } = liveStore()
    await store.settled()
    expect(store.archiveSection('sec_aaaaaa', 'Archived Clients.').ok).toBe(true)
    await store.settled()
    expect(writes.at(-1)?.sections[0].archived).toBe(true)
    const n = writes.length
    store.archiveSection('sec_aaaaaa')
    await store.settled()
    expect(writes).toHaveLength(n)
    expect(store.unarchiveSection('sec_gone00').ok).toBe(false)
    stop()
  })

  it('a project in an archived section can be moved out of it (the move is a change, not "already there")', async () => {
    const { store, writes, stop } = liveStore()
    await store.settled()
    store.move('c', null, 'c is back.')
    await store.settled()
    expect(writes.at(-1)?.sections[1].teams).toEqual([])
    stop()
  })
})
