/** The Start composer's scope chip and the heading's project pick, in the SERVED app (LIVE) with
 *  fetch stubbed — no server is reached and no model quota is ever spent (nothing here sends a
 *  brief).
 *
 *  Two writes are proved, each by its exact method, path and body:
 *    PUT /api/sections   {version, sections}  api/sections.py:35-37  — where the project lives
 *    PUT /api/teams/last {dept}               api/teams.py:64-66     — the project last picked
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'
import { sectionsStore } from '../hooks/useSections'

interface Call {
  method: string
  url: string
  body: unknown
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const CLIENTS = { id: 'sec_cl0001', name: 'Clients', teams: [] as string[], collapsed: false, archived: false }
const INTERNAL = { id: 'sec_in0002', name: 'Internal', teams: [] as string[], collapsed: false, archived: false }

let calls: Call[] = []
/** The sections document the stubbed server keeps: a PUT replaces it, and the answer is what it kept. */
let kept: { version: number; sections: Array<{ id: string; name: string; teams: string[]; collapsed: boolean; archived: boolean }>; archived_teams: string[] }

beforeEach(() => {
  calls = []
  kept = { version: 2, sections: [{ ...CLIENTS }, { ...INTERNAL }], archived_teams: [] }
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    const body = init.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ method, url, body })
    if (url === '/api/sections') {
      if (method === 'PUT') kept = body as typeof kept
      return Promise.resolve(json(200, kept))
    }
    if (url === '/api/departments' && method === 'GET')
      return Promise.resolve(json(200, [{ id: 'landing', name: 'Landing page', node_status: 'idle' }]))
    if (url.startsWith('/api/engine/settings')) return Promise.resolve(json(200, { output_types: [] }))
    if (url === '/api/teams/last') return Promise.resolve(json(200, { dept: method === 'PUT' ? (body as { dept: string }).dept : '' }))
    return Promise.resolve(json(200, {}))
  })
})

afterEach(async () => {
  await sectionsStore.settled()
  vi.unstubAllGlobals()
})

const sectionsPuts = (): Call[] => calls.filter((c) => c.method === 'PUT' && c.url === '/api/sections')
const lastPuts = (): Call[] => calls.filter((c) => c.method === 'PUT' && c.url === '/api/teams/last')

const scopeChip = (): HTMLElement => screen.getByRole('button', { name: /^(All projects|Clients|Internal)/ })

/** Open the scope menu and choose one of its rows. */
function chooseScope(name: string): void {
  fireEvent.click(scopeChip())
  const menu = screen.getByRole('menu', { name: /where this project lives/i })
  fireEvent.click(within(menu).getByRole('menuitemradio', { name }))
}

/** Pick "Landing page" on the heading (the project picker's own menu). */
async function pickLanding(): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: /pick a project/i }))
  const menu = screen.getByRole('menu', { name: /where this goes/i })
  fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'Landing page' }))
}

function show(): void {
  render(
    <MemoryRouter>
      <StartScreen />
    </MemoryRouter>,
  )
}

/* ---------------- (a) the scope chip files the project, for real ---------------- */

describe('StartScreen — the scope chip files the picked project (PUT /api/sections)', () => {
  it('writes the whole document with the picked project under the chosen section', async () => {
    show()
    await pickLanding()
    // the chip starts on "All projects": the project is in no section yet
    await screen.findByRole('button', { name: /^All projects/ })
    // and the rows are the owner's own sections, once GET /api/sections has answered
    fireEvent.click(scopeChip())
    await screen.findByRole('menuitemradio', { name: 'Clients' })
    fireEvent.click(scopeChip()) // shut it again; chooseScope opens it itself

    chooseScope('Clients')

    await waitFor(() => expect(sectionsPuts()).toHaveLength(1))
    expect(sectionsPuts()[0].body).toEqual({
      version: 2,
      sections: [
        { id: 'sec_cl0001', name: 'Clients', teams: ['landing'], collapsed: false, archived: false },
        { id: 'sec_in0002', name: 'Internal', teams: [], collapsed: false, archived: false },
      ],
      archived_teams: [],
    })
    // the chip reads the section the server kept the project in
    expect(await screen.findByRole('button', { name: /^Clients/ })).toBeInTheDocument()
  })

  it('moves it between sections, and "All projects" takes it out of every one', async () => {
    show()
    await pickLanding()
    await screen.findByRole('button', { name: /^All projects/ })

    chooseScope('Clients')
    await waitFor(() => expect(sectionsPuts()).toHaveLength(1))
    chooseScope('Internal')
    await waitFor(() => expect(sectionsPuts()).toHaveLength(2))
    expect(sectionsPuts()[1].body).toEqual({
      version: 2,
      sections: [
        { id: 'sec_cl0001', name: 'Clients', teams: [], collapsed: false, archived: false },
        { id: 'sec_in0002', name: 'Internal', teams: ['landing'], collapsed: false, archived: false },
      ],
      archived_teams: [],
    })

    chooseScope('All projects')
    await waitFor(() => expect(sectionsPuts()).toHaveLength(3))
    expect(sectionsPuts()[2].body).toEqual({
      version: 2,
      sections: [
        { id: 'sec_cl0001', name: 'Clients', teams: [], collapsed: false, archived: false },
        { id: 'sec_in0002', name: 'Internal', teams: [], collapsed: false, archived: false },
      ],
      archived_teams: [],
    })
    expect(await screen.findByRole('button', { name: /^All projects/ })).toBeInTheDocument()
  })

  it('holds a section chosen before any project is picked, and writes it on the one picked next', async () => {
    show()
    // the sections have to be read before the menu can offer one
    fireEvent.click(await screen.findByRole('button', { name: /^All projects/ }))
    await screen.findByRole('menuitemradio', { name: 'Clients' })
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Clients' }))

    // nothing is written yet: there is no project to file
    expect(sectionsPuts()).toEqual([])
    expect(screen.getByRole('button', { name: /^Clients/ })).toBeInTheDocument()

    await pickLanding()

    await waitFor(() => expect(sectionsPuts()).toHaveLength(1))
    expect(sectionsPuts()[0].body).toEqual({
      version: 2,
      sections: [
        { id: 'sec_cl0001', name: 'Clients', teams: ['landing'], collapsed: false, archived: false },
        { id: 'sec_in0002', name: 'Internal', teams: [], collapsed: false, archived: false },
      ],
      archived_teams: [],
    })
  })
})

/* ---------------- (b) the heading remembers the project it picked ---------------- */

describe('StartScreen — the heading remembers the project it picked (PUT /api/teams/last)', () => {
  it('puts the picked project on /api/teams/last', async () => {
    show()
    await pickLanding()
    await waitFor(() => expect(lastPuts()).toHaveLength(1))
    expect(lastPuts()[0]).toMatchObject({ method: 'PUT', url: '/api/teams/last', body: { dept: 'landing' } })
  })

  it('clears it when "No project" takes the pick away', async () => {
    show()
    await pickLanding()
    await waitFor(() => expect(lastPuts()).toHaveLength(1))

    fireEvent.click(screen.getByRole('button', { name: /Landing page/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'No project, let Sutra plan it' }))

    await waitFor(() => expect(lastPuts()).toHaveLength(2))
    expect(lastPuts()[1].body).toEqual({ dept: '' })
  })
})
