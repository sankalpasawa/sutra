import { describe, expect, it } from 'vitest'
import { assignTeam, sectionOfTeam } from '../api/sections'
import type { SectionsDoc } from '../api/sections'
import { createSectionsStore } from '../hooks/useSections'

/** The owner's sections with one project filed under "Clients" (sections.py:8-14). */
const DOC: SectionsDoc = {
  version: 1,
  sections: [
    { id: 'sec_ab12cd', name: 'Clients', teams: ['web-development'], collapsed: false },
    { id: 'sec_ef34gh', name: 'Internal', teams: [], collapsed: true },
  ],
}
const clone = (d: SectionsDoc): SectionsDoc => JSON.parse(JSON.stringify(d)) as SectionsDoc

describe('assignTeam (pure)', () => {
  it('files a team in a section and takes it out of every other, keeping folds and names', () => {
    const next = assignTeam(DOC, 'web-development', 'sec_ef34gh')
    expect(next.sections[0].teams).toEqual([]) // left Clients
    expect(next.sections[1].teams).toEqual(['web-development']) // joined Internal
    expect(next.sections[1].collapsed).toBe(true)
    expect(DOC.sections[0].teams).toEqual(['web-development']) // the input is never changed
  })

  it('files a team under no section (back to All projects) when the section is null', () => {
    const next = assignTeam(DOC, 'web-development', null)
    expect(next.sections.every((s) => !s.teams.includes('web-development'))).toBe(true)
  })

  it('a team already there, or an unknown section, or an empty id, changes nothing', () => {
    expect(assignTeam(DOC, 'web-development', 'sec_ab12cd')).toEqual(DOC)
    expect(assignTeam(DOC, 'web-development', 'sec_nope')).toEqual(DOC)
    expect(assignTeam(DOC, '', 'sec_ab12cd')).toEqual(DOC)
  })
})

describe('sectionOfTeam', () => {
  it('is the section a team is filed under, or null for All projects', () => {
    expect(sectionOfTeam(DOC, 'web-development')).toBe('sec_ab12cd')
    expect(sectionOfTeam(DOC, 'prd')).toBeNull()
  })
})

describe('the store move()', () => {
  it('moves a project at once and, in the served app, PUTs the whole document', async () => {
    const writes: SectionsDoc[] = []
    const store = createSectionsStore({
      live: true,
      mock: { version: 1, sections: [] },
      read: async () => clone(DOC),
      write: async (doc) => {
        writes.push(clone(doc))
        return clone(doc)
      },
    })
    const stop = store.subscribe(() => {})
    await store.settled()

    expect(store.move('web-development', 'sec_ef34gh')).toEqual({ ok: true, id: 'web-development' })
    // shown at once
    expect(store.getSnapshot().doc.sections[1].teams).toEqual(['web-development'])
    await store.settled()
    expect(writes).toHaveLength(1)
    expect(writes[0].sections[0].teams).toEqual([])
    expect(writes[0].sections[1].teams).toEqual(['web-development'])

    // moving where it already is does nothing (no extra PUT)
    expect(store.move('web-development', 'sec_ef34gh')).toEqual({ ok: true, id: 'web-development' })
    await store.settled()
    expect(writes).toHaveLength(1)

    // an unknown section is refused
    expect(store.move('web-development', 'sec_nope').ok).toBe(false)
    stop()
  })

  it('in vite dev / tests moves without any request', async () => {
    const store = createSectionsStore({
      live: false,
      mock: clone(DOC),
      read: async () => {
        throw new Error('should not read')
      },
      write: async () => {
        throw new Error('should not write')
      },
    })
    expect(store.move('web-development', null).ok).toBe(true)
    expect(store.getSnapshot().doc.sections.every((s) => !s.teams.includes('web-development'))).toBe(true)
  })
})
