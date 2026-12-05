import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Sidebar } from '../components/shell/Sidebar'
import { sectionsStore } from '../hooks/useSections'

// the served app: every read and write goes to the server (stubbed below), never to the mock
vi.mock('../api/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/config')>()), LIVE: true }))

/** GET /api/projects rows (ProjectOut, sutra_app/orchestrator/models.py:787-803): live ids are prj_<12 hex>. */
const PROJECTS = [
  { id: 'prj_0a1b2c3d4e5f', title: 'Inbox digest agent', status: 'running', paused: false, created_at: '2026-12-01T09:00:00Z' },
  { id: 'prj_aa11bb22cc33', title: 'Café website', status: 'awaiting_approval', paused: false, created_at: '2026-11-30T09:00:00Z' },
]
/** GET /api/sections once the owner made two (sections.py:8-14): the teams are department ids. */
const DOC = {
  version: 1,
  sections: [
    { id: 'sec_ab12cd', name: 'Clients', teams: ['web-development', 'prd'], collapsed: false },
    { id: 'sec_ef34gh', name: 'Internal', teams: [], collapsed: true },
  ],
}

interface Call {
  path: string
  method: string
  body: unknown
  token: string | null
}

function serve(opts: { putStatus?: number; failRead?: boolean } = {}) {
  const server = { doc: JSON.parse(JSON.stringify(DOC)) as unknown, failRead: Boolean(opts.failRead), calls: [] as Call[] }
  const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      const body: unknown = init.body ? JSON.parse(String(init.body)) : undefined
      server.calls.push({ path, method, body, token: new Headers(init.headers).get('X-Sutra-Token') })
      if (path === '/api/projects') return reply(200, PROJECTS)
      if (path === '/api/needs-you') return reply(200, [])
      if (path === '/api/sections' && method === 'GET') return server.failRead ? reply(500, {}) : reply(200, server.doc)
      if (path === '/api/sections' && method === 'PUT') {
        if (opts.putStatus) return reply(opts.putStatus, { error: { code: 'validation', message: 'The sections were refused' } })
        server.doc = body
        return reply(200, body)
      }
      return reply(404, {})
    }),
  )
  return server
}

const puts = (calls: Call[]): Call[] => calls.filter((c) => c.method === 'PUT')

function renderSidebar() {
  return render(
    <MemoryRouter>
      <Sidebar />
    </MemoryRouter>,
  )
}

async function addSection(name: string): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: 'New section' }))
  const box = screen.getByRole('textbox', { name: 'Name of the new section' })
  fireEvent.change(box, { target: { value: name } })
  const form = box.closest('form')
  if (!form) throw new Error('the name box has no form')
  // the store reads (when it must) and shows the section a few microtasks later
  await act(async () => {
    fireEvent.submit(form)
  })
}

afterEach(async () => {
  // the last save's answer lands while the sidebar is still on screen
  await act(() => sectionsStore.settled())
  vi.unstubAllGlobals()
})

describe('Sidebar sections (served app)', () => {
  it('draws the sections the server keeps, folded as saved — and never the sample section', async () => {
    serve()
    renderSidebar()
    expect(screen.queryByText('People & HR')).not.toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Clients' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'Internal' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('People & HR')).not.toBeInTheDocument()

    // a live project's id (prj_…) is never one of a section's teams (department ids): both sit under All projects
    const all = screen.getByRole('button', { name: 'All projects' }).closest('.sb-sec') as HTMLElement
    expect(await within(all).findByText('Inbox digest agent')).toBeInTheDocument()
    expect(within(all).getByText('Café website')).toBeInTheDocument()
    expect(screen.getByText('No projects in this section.')).toBeInTheDocument()
  })

  it('names a new section: PUTs the WHOLE document with the token, then shows it', async () => {
    const server = serve()
    renderSidebar()
    await screen.findByRole('button', { name: 'Clients' })
    await addSection('Research')

    expect(await screen.findByRole('button', { name: 'Research' })).toBeInTheDocument()
    await waitFor(() => expect(puts(server.calls)).toHaveLength(1))
    const [put] = puts(server.calls)
    expect(put.path).toBe('/api/sections')
    expect(put.token).toBeTruthy()
    expect(put.body).toEqual({
      version: 1,
      sections: [...DOC.sections, { id: expect.stringMatching(/^sec_[a-z0-9]{6}$/), name: 'Research', teams: [], collapsed: false }],
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('folding a section saves the whole document with it open', async () => {
    const server = serve()
    renderSidebar()
    fireEvent.click(await screen.findByRole('button', { name: 'Internal' }))
    await waitFor(() => expect(puts(server.calls)).toHaveLength(1))
    expect(puts(server.calls)[0].body).toEqual({
      version: 1,
      sections: [DOC.sections[0], { ...DOC.sections[1], collapsed: false }],
    })
    expect(screen.getByRole('button', { name: 'Internal' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('a refused save says so and puts back what the server has', async () => {
    serve({ putStatus: 422 })
    renderSidebar()
    await screen.findByRole('button', { name: 'Clients' })
    await addSection('Research')

    expect(await screen.findByRole('alert')).toHaveTextContent('Sutra Pro refused that change to your sections.')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Research' })).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Clients' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('a failed read shows no section, never saves over it, and Try again reads it', async () => {
    const server = serve({ failRead: true })
    renderSidebar()
    expect(await screen.findByText(/Your sections could not be loaded/)).toBeInTheDocument()
    expect(screen.queryByText('People & HR')).not.toBeInTheDocument()

    await addSection('Research') // reads first: still failing, so nothing is sent
    expect(await screen.findByRole('alert')).toHaveTextContent('Your sections could not be read, so nothing was saved.')
    expect(puts(server.calls)).toEqual([])

    server.failRead = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('button', { name: 'Clients' })).toBeInTheDocument()
    expect(screen.queryByText(/Your sections could not be loaded/)).not.toBeInTheDocument()
    expect(puts(server.calls)).toEqual([])
  })

  it('the find box filters the live projects', async () => {
    serve()
    renderSidebar()
    await screen.findByText('Inbox digest agent')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a project' }), { target: { value: 'cafe' } })
    expect(screen.getByText('Café website')).toBeInTheDocument()
    expect(screen.queryByText('Inbox digest agent')).not.toBeInTheDocument()
  })
})
