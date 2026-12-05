/** The sidebar's two project WRITES in the served app (LIVE on): rename and delete (hide), both
 *  from a project's own "..." menu.
 *
 *  The contract (sutra_app/orchestrator/api/teams.py, mounted under /api/teams):
 *    PATCH  /api/teams/{dept_id}  {name}  -> DepartmentOut   teams.py:68-71   (needs the X-Sutra-Token)
 *    DELETE /api/teams/{dept_id}          -> {"hidden":true} teams.py:73-79   (needs the X-Sutra-Token)
 *  The list itself is GET /api/departments (the shared team list); neither write emits a stream event of its own, so the
 *  sidebar re-reads the list itself afterwards (hooks/useTeamList.ts reload).
 *
 *  No run is started and no model is called: every answer is a stub. */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { Sidebar } from '../components/shell/Sidebar'
import { sectionsStore } from '../hooks/useSections'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

/** GET /api/departments rows (DepartmentOut). These ids are team ids (engine/spec.py DEPT_ID_RE), which is
 *  what /api/teams/{dept_id} takes. */
const dept = (id: string, name: string, node_status: string) => ({ id, name, purpose: '', node_status, live_task_id: null, last_status: null, session_id: null, functions: [] })
const PROJECTS = [dept('cafe-site', 'Cafe site', 'idle'), dept('inbox-digest', 'Inbox digest agent', 'running')]

interface Call {
  path: string
  method: string
  body: unknown
  token: string | null
}

interface Options {
  /** the answer PATCH /api/teams/{id} gives (200 with the renamed team by default) */
  patch?: { status: number; body: unknown }
  /** the answer DELETE /api/teams/{id} gives ({hidden:true} by default) */
  del?: { status: number; body: unknown }
}

function serve(opts: Options = {}) {
  const server = { rows: PROJECTS.map((p) => ({ ...p })), calls: [] as Call[] }
  const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      const body: unknown = init.body ? JSON.parse(String(init.body)) : undefined
      server.calls.push({ path, method, body, token: new Headers(init.headers).get('X-Sutra-Token') })
      if (path === '/api/departments') return reply(200, server.rows)
      if (path === '/api/projects') return reply(200, [])
      if (path === '/api/needs-you') return reply(200, [])
      if (path === '/api/sections' && method === 'GET') return reply(200, { version: 1, sections: [] })
      if (path === '/api/sections' && method === 'PUT') return reply(200, body)
      const team = /^\/api\/teams\/([^/]+)$/.exec(path)
      if (team && method === 'PATCH') {
        if (opts.patch) return reply(opts.patch.status, opts.patch.body)
        const name = (body as { name: string }).name
        const row = server.rows.find((r) => r.id === team[1])
        if (row) row.name = name // the server keeps it, so the re-read shows the new name
        return reply(200, { id: team[1], name, purpose: '', node_status: 'idle', live_task_id: null })
      }
      if (team && method === 'DELETE') {
        if (opts.del) return reply(opts.del.status, opts.del.body)
        server.rows = server.rows.filter((r) => r.id !== team[1]) // hidden: it leaves the list
        return reply(200, { hidden: true })
      }
      return reply(404, { error: { code: 'not_found', message: `no route for ${method} ${path}` } })
    }),
  )
  return server
}

function LocationProbe() {
  return <div data-testid="loc">{useLocation().pathname}</div>
}

function renderSidebar(entry = '/') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="*" element={<Sidebar />} />
      </Routes>
      <LocationProbe />
    </MemoryRouter>,
  )
}

const writes = (calls: Call[]): Call[] => calls.filter((c) => c.path.startsWith('/api/teams/'))
const projectReads = (calls: Call[]): Call[] => calls.filter((c) => c.path === '/api/departments')

/** The rows live in "All projects", which starts closed (and opens by itself for the team whose page is open). */
async function showRows(): Promise<void> {
  const all = await screen.findByRole('button', { name: 'All projects' })
  if (all.getAttribute('aria-expanded') === 'false') fireEvent.click(all)
  await screen.findByText('Cafe site')
}

async function openMenu(name: string): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: `More for ${name}` }))
  return screen.getByRole('menu', { name: `${name} options` })
}

async function rename(from: string, to: string): Promise<void> {
  fireEvent.click(within(await openMenu(from)).getByRole('menuitem', { name: 'Rename' }))
  const box = screen.getByRole('textbox', { name: `New name for ${from}` })
  fireEvent.change(box, { target: { value: to } })
  const form = box.closest('form')
  if (!form) throw new Error('the name box has no form')
  await act(async () => {
    fireEvent.submit(form)
  })
}

beforeEach(() => {
  // framer-motion measures a fold's `height: auto` and puts the scroll back; jsdom has no scrollTo
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(async () => {
  await act(() => sectionsStore.settled())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('rename a project from its "..." menu', () => {
  it('PATCHes /api/teams/{id} with {name} and the token, then re-reads the list and shows the new name', async () => {
    const server = serve()
    renderSidebar()
    await showRows()
    const readsBefore = projectReads(server.calls).length

    await rename('Cafe site', '  Bakery  site  ')

    await waitFor(() => expect(writes(server.calls)).toHaveLength(1))
    const [patch] = writes(server.calls)
    expect(patch.method).toBe('PATCH')
    expect(patch.path).toBe('/api/teams/cafe-site')
    expect(patch.body).toEqual({ name: 'Bakery site' }) // trimmed and collapsed, as the owner typed it
    expect(patch.token).toBeTruthy()

    expect(await screen.findByText('Bakery site')).toBeInTheDocument()
    expect(screen.queryByText('Cafe site')).not.toBeInTheDocument()
    expect(projectReads(server.calls).length).toBeGreaterThan(readsBefore)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it("a refused rename shows the server's own sentence and keeps the old name", async () => {
    const server = serve({ patch: { status: 409, body: { error: { code: 'conflict', message: 'That project is working. Stop it first.' } } } })
    renderSidebar()
    await showRows()

    await rename('Cafe site', 'Bakery site')

    expect(await screen.findByRole('alert')).toHaveTextContent('That project is working. Stop it first.')
    expect(screen.getByText('Cafe site')).toBeInTheDocument()
    expect(writes(server.calls)).toHaveLength(1)
  })

  it('a name the server would refuse is never sent, and the sidebar says why', async () => {
    const server = serve()
    renderSidebar()
    await showRows()

    await rename('Cafe site', 'x'.repeat(81))

    expect(await screen.findByRole('alert')).toHaveTextContent('A project name can be at most 80 characters.')
    expect(writes(server.calls)).toEqual([])
  })

  it('the same name, or an empty one, sends nothing', async () => {
    const server = serve()
    renderSidebar()
    await showRows()

    await rename('Cafe site', 'Cafe site')
    await rename('Cafe site', '   ')

    expect(writes(server.calls)).toEqual([])
    expect(screen.getByText('Cafe site')).toBeInTheDocument()
  })
})

describe('delete (hide) a project from its "..." menu', () => {
  it('asks first, then DELETEs /api/teams/{id} with the token, and the project leaves the sidebar', async () => {
    const server = serve()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderSidebar()
    await showRows()

    fireEvent.click(within(await openMenu('Cafe site')).getByRole('menuitem', { name: /Delete/ }))

    expect(confirm).toHaveBeenCalledWith('Delete Cafe site? It leaves the sidebar. Its runs and files stay on disk.')
    await waitFor(() => expect(writes(server.calls)).toHaveLength(1))
    const [del] = writes(server.calls)
    expect(del.method).toBe('DELETE')
    expect(del.path).toBe('/api/teams/cafe-site')
    expect(del.body).toBeUndefined()
    expect(del.token).toBeTruthy()

    await waitFor(() => expect(screen.queryByText('Cafe site')).not.toBeInTheDocument())
    expect(screen.getByText('Inbox digest agent')).toBeInTheDocument()
  })

  it('the owner saying no sends nothing', async () => {
    const server = serve()
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    renderSidebar()
    await showRows()

    fireEvent.click(within(await openMenu('Cafe site')).getByRole('menuitem', { name: /Delete/ }))

    expect(writes(server.calls)).toEqual([])
    expect(screen.getByText('Cafe site')).toBeInTheDocument()
  })

  it('deleting the project whose page is open leaves that page', async () => {
    serve()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderSidebar('/team/cafe-site')
    await showRows()
    expect(screen.getByTestId('loc').textContent).toBe('/team/cafe-site')

    fireEvent.click(within(await openMenu('Cafe site')).getByRole('menuitem', { name: /Delete/ }))

    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/'))
  })

  it("a refused delete shows the server's own sentence and keeps the project", async () => {
    const server = serve({ del: { status: 409, body: { error: { code: 'conflict', message: 'That project is working. Stop it first, then delete it.' } } } })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderSidebar()
    await showRows()

    fireEvent.click(within(await openMenu('Cafe site')).getByRole('menuitem', { name: /Delete/ }))

    expect(await screen.findByRole('alert')).toHaveTextContent('That project is working. Stop it first, then delete it.')
    expect(screen.getByText('Cafe site')).toBeInTheDocument()
    expect(writes(server.calls)).toHaveLength(1)
  })

  it('an answer that does not confirm the hide keeps the project and says so', async () => {
    serve({ del: { status: 200, body: {} } })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderSidebar()
    await showRows()

    fireEvent.click(within(await openMenu('Cafe site')).getByRole('menuitem', { name: /Delete/ }))

    expect(await screen.findByRole('alert')).toHaveTextContent('That project could not be deleted.')
    expect(screen.getByText('Cafe site')).toBeInTheDocument()
  })

  it('a working project cannot be deleted at all', async () => {
    const server = serve()
    renderSidebar()
    await showRows()
    const menu = await openMenu('Inbox digest agent')
    expect(within(menu).getByRole('menuitem', { name: /Delete/ })).toBeDisabled()
    expect(writes(server.calls)).toEqual([])
  })
})
