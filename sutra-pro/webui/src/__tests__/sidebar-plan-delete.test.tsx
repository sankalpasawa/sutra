/** Delete a multi-team plan from its "..." menu (D630).
 *
 *    DELETE /api/projects/{prj_id} -> {"hidden": true}   (needs the X-Sutra-Token; 409 while the plan has not ended)
 *
 *  Hidden, as a project is: the question says what is kept. No run is started and no model is called: every answer is a stub. */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { Sidebar } from '../components/shell/Sidebar'
import { sectionsStore } from '../hooks/useSections'

const DONE = { id: 'prj_0123456789ab', title: 'Landing', status: 'done', paused: false, created_at: '2026-12-01T09:00:00Z' }
const RUNNING = { id: 'prj_ba9876543210', title: 'Digest', status: 'running', paused: false, created_at: '2026-12-02T09:00:00Z' }
const WAITING = { id: 'prj_aaaabbbbcccc', title: 'Checkout', status: 'awaiting_approval', paused: false, created_at: '2026-12-03T09:00:00Z' }

const QUESTION =
  'Delete Landing? It leaves the sidebar. Its steps, history and files stay on disk, it stays listed in Work, and the projects that worked on it stay.'

interface Call {
  path: string
  method: string
  token: string | null
}

function serve(del?: { status: number; body: unknown }) {
  const server = { plans: [WAITING, RUNNING, DONE], calls: [] as Call[] }
  const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      server.calls.push({ path, method, token: new Headers(init.headers).get('X-Sutra-Token') })
      if (path === '/api/departments' || path === '/api/needs-you') return reply(200, [])
      if (path === '/api/projects' && method === 'GET') return reply(200, server.plans)
      if (path === '/api/sections') return reply(200, { version: 1, sections: [] })
      const plan = /^\/api\/projects\/([^/]+)$/.exec(path)
      if (plan && method === 'DELETE') {
        if (del) return reply(del.status, del.body)
        server.plans = server.plans.filter((p) => p.id !== plan[1])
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

async function renderPlans(entry = '/'): Promise<void> {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="*" element={<Sidebar />} />
      </Routes>
      <LocationProbe />
    </MemoryRouter>,
  )
  const head = await screen.findByRole('button', { name: 'Multi-team plans' })
  if (head.getAttribute('aria-expanded') === 'false') fireEvent.click(head)
  await screen.findByText('Landing')
}

function openMenu(name: string): HTMLElement {
  fireEvent.click(screen.getByRole('button', { name: `More for plan ${name}` }))
  return screen.getByRole('menu', { name: `${name} plan options` })
}

const pick = (name: string, item: RegExp | string): void => {
  fireEvent.click(within(openMenu(name)).getByRole('menuitem', { name: item }))
}
const writes = (calls: Call[]): Call[] => calls.filter((c) => c.method !== 'GET')
const link = (name: string): HTMLElement | null => screen.queryByRole('link', { name: new RegExp(name) })

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(async () => {
  await act(() => sectionsStore.settled())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('delete (hide) a multi-team plan from its "..." menu', () => {
  it('asks what is kept, DELETEs /api/projects/{id} with the token, and the row leaves the list', async () => {
    const server = serve()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    await renderPlans()

    pick('Landing', /Delete/)

    expect(confirm).toHaveBeenCalledWith(QUESTION)
    await waitFor(() => expect(link('Landing')).not.toBeInTheDocument())
    expect(writes(server.calls).map((c) => [c.method, c.path])).toEqual([['DELETE', `/api/projects/${DONE.id}`]])
    expect(writes(server.calls)[0].token).toBeTruthy()
    expect(link('Digest')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('the owner saying no sends nothing', async () => {
    const server = serve()
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    await renderPlans()

    pick('Landing', /Delete/)

    expect(writes(server.calls)).toEqual([])
    expect(link('Landing')).toBeInTheDocument()
  })

  it('deleting the plan whose page is open leaves that page; deleting another keeps it', async () => {
    serve()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await renderPlans(`/project/${DONE.id}`)

    pick('Checkout', /Delete/)
    await waitFor(() => expect(link('Checkout')).not.toBeInTheDocument())
    expect(screen.getByTestId('loc').textContent).toBe(`/project/${DONE.id}`)

    pick('Landing', /Delete/)
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/'))
  })

  it('a running plan cannot be deleted: Delete is disabled and says why', async () => {
    const server = serve()
    await renderPlans()
    const del = within(openMenu('Digest')).getByRole('menuitem', { name: /Delete/ })
    expect(del).toBeDisabled()
    expect(del).toHaveTextContent('Working. Stop it first.')
    expect(writes(server.calls)).toEqual([])
  })

  it("a refused delete shows the server's own sentence and keeps the plan", async () => {
    serve({ status: 409, body: { error: { code: 'busy', message: 'Checkout is not finished. Stop it first, then delete it.' } } })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await renderPlans()

    pick('Checkout', /Delete/)

    expect(await screen.findByRole('alert')).toHaveTextContent('Checkout is not finished. Stop it first, then delete it.')
    expect(link('Checkout')).toBeInTheDocument()
  })

  it('an answer that does not confirm the hide keeps the plan and says so', async () => {
    serve({ status: 200, body: {} })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await renderPlans()

    pick('Landing', /Delete/)

    expect(await screen.findByRole('alert')).toHaveTextContent('That plan could not be deleted.')
    expect(link('Landing')).toBeInTheDocument()
  })

  it('Open goes to the plan page', async () => {
    serve()
    await renderPlans()
    pick('Landing', 'Open')
    expect(screen.getByTestId('loc').textContent).toBe(`/project/${DONE.id}`)
  })
})
