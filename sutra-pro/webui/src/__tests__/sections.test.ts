import {
  MAX_SECTIONS,
  SECTION_ID_RE,
  addSection,
  cleanSectionName,
  fetchSectionsDoc,
  filterGrouped,
  findWords,
  groupProjects,
  mapSectionsDoc,
  newSectionId,
  removeSection,
  renameSection,
  saveSectionsDoc,
  sectionNameProblem,
  sectionsSaveProblem,
  toSections,
  foldSection,
} from '../api/sections'
import type { SectionsDoc } from '../api/sections'
import { ApiError } from '../api/client'
import { SECTIONS_NOT_READ, createSectionsStore } from '../hooks/useSections'

/** What GET /api/sections answers once the owner made sections (sutra_app/orchestrator/sections.py:8-14; the same document
 *  tests/orchestrator/test_sections.py saves). The teams are department ids, as the server keeps them. */
const DOC: SectionsDoc = {
  version: 2,
  sections: [
    { id: 'sec_ab12cd', name: 'Clients', teams: ['web-development', 'prd'], collapsed: false, archived: false },
    { id: 'sec_ef34gh', name: 'Internal', teams: [], collapsed: true, archived: false },
  ],
  archivedTeams: [],
}
const clone = (d: SectionsDoc): SectionsDoc => JSON.parse(JSON.stringify(d)) as SectionsDoc

describe('mapSectionsDoc', () => {
  it('keeps every field the server sent, the teams and the folded state too', () => {
    expect(mapSectionsDoc(clone(DOC))).toEqual(DOC)
  })

  it('reads the empty default from nothing saved, a missing body or an odd one', () => {
    const empty = { version: 2, sections: [], archivedTeams: [] }
    expect(mapSectionsDoc({ version: 2, sections: [], archived_teams: [] })).toEqual(empty)
    expect(mapSectionsDoc(null)).toEqual(empty)
    expect(mapSectionsDoc({ sections: 'no' })).toEqual(empty)
  })

  it('leaves out an entry that is not a section, and anything in teams that is not an id string', () => {
    const doc = mapSectionsDoc({ version: 1, sections: ['x', { name: 'No id' }, { id: 'sec_aaaa', name: 'A', teams: ['web', 7] }] })
    expect(doc.sections).toEqual([{ id: 'sec_aaaa', name: 'A', teams: ['web'], collapsed: false, archived: false }])
  })

  it('gives the rest of the app {id, name} only', () => {
    expect(toSections(DOC)).toEqual([
      { id: 'sec_ab12cd', name: 'Clients' },
      { id: 'sec_ef34gh', name: 'Internal' },
    ])
  })
})

describe('section names', () => {
  it('are cleaned as the server cleans them: control characters dropped, then trimmed', () => {
    expect(cleanSectionName('  Cli\x07ents\n ')).toBe('Clients')
    expect(cleanSectionName(42)).toBe('')
  })

  it('need 1 to 40 characters, counted as the server counts them', () => {
    expect(sectionNameProblem('')).toBe('A section needs a name.')
    expect(sectionNameProblem('x'.repeat(40))).toBe('')
    expect(sectionNameProblem('x'.repeat(41))).toBe('A section name can be at most 40 characters.')
    expect(sectionNameProblem('🙂'.repeat(40))).toBe('') // 40 code points, 80 UTF-16 units
  })
})

describe('addSection', () => {
  it('puts a new section, open, with a fresh id at the end and leaves the others as they were', () => {
    const before = clone(DOC)
    const out = addSection(before, '  Research ')
    if (!out.ok) throw new Error(out.problem)
    expect(out.section).toMatchObject({ name: 'Research', teams: [], collapsed: false })
    expect(out.section.id).toMatch(SECTION_ID_RE)
    expect(out.doc.sections).toEqual([...DOC.sections, out.section])
    expect(before).toEqual(DOC) // the document it was given is not changed
  })

  it('never reuses an id', () => {
    const picks = ['ab12cd', 'zz99zz']
    expect(newSectionId(['sec_ab12cd'], () => picks.shift() ?? 'qqqqqq')).toBe('sec_zz99zz')
  })

  it('refuses an empty name and a full list, as the server would', () => {
    expect(addSection(DOC, ' \x01 ')).toEqual({ ok: false, problem: 'A section needs a name.' })
    const full: SectionsDoc = {
      version: 2,
      sections: Array.from({ length: MAX_SECTIONS }, (_, i) => ({ id: `sec_${String(i).padStart(6, '0')}`, name: `S${i}`, teams: [], collapsed: false, archived: false })),
      archivedTeams: [],
    }
    expect(addSection(full, 'One more')).toEqual({ ok: false, problem: 'You can have at most 30 sections.' })
  })
})

describe('rename, remove, fold', () => {
  it('renames one section and keeps its teams', () => {
    const out = renameSection(DOC, 'sec_ab12cd', ' Customers ')
    expect(out.ok && out.doc.sections[0]).toEqual({ id: 'sec_ab12cd', name: 'Customers', teams: ['web-development', 'prd'], collapsed: false, archived: false })
    expect(renameSection(DOC, 'sec_ab12cd', '   ')).toEqual({ ok: false, problem: 'A section needs a name.' })
    expect(renameSection(DOC, 'sec_gone00', 'X').ok).toBe(false)
  })

  it('removes a section (its teams go back to All projects) and folds one', () => {
    expect(removeSection(DOC, 'sec_ab12cd').sections.map((s) => s.id)).toEqual(['sec_ef34gh'])
    expect(foldSection(DOC, 'sec_ef34gh', false).sections[1].collapsed).toBe(false)
    expect(DOC.sections[1].collapsed).toBe(true)
  })
})

describe('groupProjects', () => {
  const projects = [
    { id: 'web-development', name: 'Bakery website' },
    { id: 'prd', name: 'Menu PRD' },
    { id: 'hiring', name: 'Hiring report' },
    { id: 'prd', name: 'Menu PRD (again)' },
  ]

  it("puts each project under the section whose teams hold it, in the sidebar's order, and the rest under All projects", () => {
    const g = groupProjects(DOC, projects)
    expect(g.sections.map((s) => [s.section.name, s.projects.map((p) => p.name)])).toEqual([
      ['Clients', ['Bakery website', 'Menu PRD']],
      ['Internal', []],
    ])
    expect(g.rest.map((p) => p.name)).toEqual(['Hiring report'])
  })

  it('places a project in the first section that lists it, and ignores teams the sidebar does not show', () => {
    const doc: SectionsDoc = {
      version: 2,
      sections: [
        { id: 'sec_aaaaaa', name: 'A', teams: ['gone', 'prd'], collapsed: false, archived: false },
        { id: 'sec_bbbbbb', name: 'B', teams: ['prd', 'hiring'], collapsed: false, archived: false },
      ],
      archivedTeams: [],
    }
    const g = groupProjects(doc, projects)
    expect(g.sections.map((s) => s.projects.map((p) => p.id))).toEqual([['prd'], ['hiring']])
    expect(g.rest.map((p) => p.id)).toEqual(['web-development'])
  })

  it('shows a live project (prj_ id) under All projects: section teams are department ids', () => {
    const g = groupProjects(DOC, [{ id: 'prj_0123456789ab', name: 'Inbox digest agent' }])
    expect(g.sections.every((s) => s.projects.length === 0)).toBe(true)
    expect(g.rest.map((p) => p.id)).toEqual(['prj_0123456789ab'])
  })
})

describe('the find box', () => {
  const grouped = groupProjects(DOC, [
    { id: 'web-development', name: 'Café website' },
    { id: 'prd', name: 'Menu PRD' },
    { id: 'gmail', name: 'Gmail to Slack digest agent' },
    { id: 'q3', name: 'Q3 pricing website' },
  ])

  it('cleans the query like the old search box and folds case and accents', () => {
    expect(findWords('  Gmail\u0007  DIGEST ')).toEqual(['gmail', 'digest'])
    expect(findWords('x'.repeat(300)).join('')).toHaveLength(200)
    expect(findWords('   ')).toEqual([])
  })

  it('keeps the projects whose names hold every word, and drops a section with no match', () => {
    const f = filterGrouped(grouped, findWords('gmail digest'))
    expect(f.sections).toEqual([])
    expect(f.rest.map((p) => p.name)).toEqual(['Gmail to Slack digest agent'])
    const web = filterGrouped(grouped, findWords('cafe'))
    expect(web.sections.map((s) => [s.section.name, s.projects.map((p) => p.name)])).toEqual([['Clients', ['Café website']]])
    expect(web.rest).toEqual([])
  })

  it('keeps every project of a section whose name matches, and leaves the groups alone with no words', () => {
    const f = filterGrouped(grouped, findWords('client'))
    expect(f.sections.map((s) => s.projects.map((p) => p.name))).toEqual([['Café website', 'Menu PRD']])
    expect(filterGrouped(grouped, [])).toBe(grouped)
    const none = filterGrouped(grouped, findWords('zzz'))
    expect(none.sections.length + none.rest.length).toBe(0)
  })
})

describe('the two routes', () => {
  afterEach(() => vi.unstubAllGlobals())

  function stubFetch(body: unknown, status = 200) {
    const fetchMock = vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  it('reads GET /api/sections', async () => {
    const f = stubFetch(clone(DOC))
    expect(await fetchSectionsDoc()).toEqual(DOC)
    expect(f).toHaveBeenCalledWith('/api/sections', expect.anything())
  })

  it('PUTs the WHOLE document with the token, and answers the document as kept', async () => {
    const f = stubFetch(clone(DOC))
    expect(await saveSectionsDoc(DOC)).toEqual(DOC)
    const [path, init] = f.mock.calls[0] as [string, RequestInit]
    expect(path).toBe('/api/sections')
    expect(init.method).toBe('PUT')
    // the wire spells the archived teams archived_teams, and sends nothing but the fields the server takes
    expect(JSON.parse(String(init.body))).toEqual({ version: 2, sections: DOC.sections, archived_teams: [] })
    expect(new Headers(init.headers).get('X-Sutra-Token')).toBeTruthy()
  })

  it("says a refusal in words: 422 is the server's own", async () => {
    stubFetch({ error: { code: 'validation' } }, 422)
    const err = await saveSectionsDoc(DOC).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(sectionsSaveProblem(err)).toBe('Sutra Pro refused that change to your sections.')
    expect(sectionsSaveProblem(new TypeError('Failed to fetch'))).toBe('Your sections could not be saved. Try again.')
  })
})

describe('createSectionsStore', () => {
  function liveStore(server: { doc: SectionsDoc; failRead?: boolean; failWrite?: boolean; gate?: Promise<void> }) {
    const writes: SectionsDoc[] = []
    const store = createSectionsStore({
      read: async () => {
        if (server.failRead) throw new TypeError('Failed to fetch')
        return clone(server.doc)
      },
      write: async (doc) => {
        writes.push(clone(doc))
        if (server.gate) await server.gate // the server has not answered yet
        if (server.failWrite) throw new ApiError(422, 'PUT /api/sections -> 422')
        server.doc = clone(doc)
        return clone(doc)
      },
    })
    const stop = store.subscribe(() => {})
    return { store, writes, stop }
  }

  it('starts empty and loading (never the sample), then shows what the server keeps', async () => {
    const { store, stop } = liveStore({ doc: clone(DOC) })
    expect(store.getSnapshot().doc.sections).toEqual([])
    expect(store.getSnapshot().status).toBe('loading')
    await store.settled()
    expect(store.getSnapshot()).toMatchObject({ status: 'ready', doc: DOC })
    stop()
  })

  it('shows a new section at once and PUTs the whole document, teams and folds kept', async () => {
    let answer = (): void => {}
    const server = { doc: clone(DOC), gate: new Promise<void>((resolve) => (answer = resolve)) }
    const { store, writes, stop } = liveStore(server)
    await store.settled()
    const out = await store.add('Research')
    if (!out.ok) throw new Error(out.problem)
    // shown before the server answers
    expect(store.getSnapshot().doc.sections.map((s) => s.name)).toEqual(['Clients', 'Internal', 'Research'])
    expect(store.getSnapshot().saving).toBe(true)
    answer()
    await store.settled()
    expect(writes).toHaveLength(1)
    expect(writes[0].sections.slice(0, 2)).toEqual(DOC.sections)
    expect(writes[0].sections[2]).toEqual({ id: out.id, name: 'Research', teams: [], collapsed: false, archived: false })
    expect(store.getSnapshot()).toMatchObject({ saving: false, error: '' })
    stop()
  })

  it('after a refusal says so and shows the document the server still has', async () => {
    const server = { doc: clone(DOC), failWrite: false }
    const { store, stop } = liveStore(server)
    await store.settled()
    server.failWrite = true
    await store.add('Research')
    await store.settled()
    expect(store.getSnapshot().doc).toEqual(DOC)
    expect(store.getSnapshot().error).toBe('Sutra Pro refused that change to your sections.')
    stop()
  })

  it('never saves on top of a document it could not read: that would wipe the owner\'s sections', async () => {
    const server = { doc: clone(DOC), failRead: true }
    const { store, writes, stop } = liveStore(server)
    await store.settled()
    expect(store.getSnapshot().status).toBe('error')
    expect(await store.add('Research')).toEqual({ ok: false, problem: SECTIONS_NOT_READ })
    expect(writes).toEqual([])
    server.failRead = false // it reads again first, then adds to what is there
    const out = await store.add('Research')
    await store.settled()
    expect(out.ok).toBe(true)
    expect(writes[0].sections.map((s) => s.name)).toEqual(['Clients', 'Internal', 'Research'])
    stop()
  })

  it('saves one change at a time, in order, each with everything before it', async () => {
    const { store, writes, stop } = liveStore({ doc: clone(DOC) })
    await store.settled()
    store.toggle('sec_ef34gh')
    store.rename('sec_ab12cd', 'Customers')
    store.remove('sec_ef34gh')
    await store.settled()
    expect(writes.map((w) => w.sections.map((s) => `${s.name}:${s.collapsed}`))).toEqual([
      ['Clients:false', 'Internal:false'],
      ['Customers:false', 'Internal:false'],
      ['Customers:false'],
    ])
    expect(store.getSnapshot().doc.sections.map((s) => s.name)).toEqual(['Customers'])
    stop()
  })

  it('keeps what another window did in the meantime: a change is made to what the server has at that moment', async () => {
    const server = { doc: clone(DOC) }
    const { store, writes, stop } = liveStore(server)
    await store.settled()
    // the other window: a section of its own, and a project in the archive
    server.doc = { ...clone(DOC), sections: [...clone(DOC).sections, { id: 'sec_other1', name: 'Theirs', teams: ['new-one'], collapsed: false, archived: false }], archivedTeams: ['old-site'] }
    store.rename('sec_ab12cd', 'Customers')
    store.archiveTeam('blog')
    await store.add('Research')
    await store.settled()
    expect(store.getSnapshot().doc.sections.map((s) => s.name)).toEqual(['Customers', 'Internal', 'Research', 'Theirs'])
    expect(store.getSnapshot().doc.archivedTeams).toEqual(['old-site', 'blog'])
    expect(writes.at(-1)).toEqual(server.doc)
    stop()
  })

  it('reads them again when the owner comes back to this window', async () => {
    const server = { doc: clone(DOC) }
    const { store, stop } = liveStore(server)
    await store.settled()
    server.doc = { ...clone(DOC), archivedTeams: ['old-site'] }
    window.dispatchEvent(new Event('focus'))
    await store.settled()
    expect(store.getSnapshot().doc.archivedTeams).toEqual(['old-site'])
    stop()
  })

  it('starts over once nobody shows the sections', async () => {
    const { store, stop } = liveStore({ doc: clone(DOC) })
    await store.settled()
    stop()
    expect(store.getSnapshot().status).toBe('loading')
  })
})
