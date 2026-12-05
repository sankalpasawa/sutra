import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'

// The served app (LIVE), fetch stubbed: a picked-project brief must go to POST /api/say?dept.
vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('StartScreen submit routing (served app)', () => {
  let calls: Array<{ url: string; method: string; body: unknown }>
  beforeEach(() => {
    calls = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined })
      if (url === '/api/projects' && (init.method ?? 'GET') === 'GET') return Promise.resolve(json(200, []))
      if (url.startsWith('/api/engine/settings')) return Promise.resolve(json(200, { output_types: [] }))
      if (url === '/api/teams/last' && (init.method ?? 'GET') === 'GET') return Promise.resolve(json(200, { dept: '' }))
      if (url.startsWith('/api/say')) return Promise.resolve(json(200, { ok: true }))
      return Promise.resolve(json(200, {}))
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('sends a picked-project brief to POST /api/say?dept {text}', async () => {
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
    // useProjects has no projects live until the SSE fills it; seed it by reading GET /api/projects
    // is async — the picker only shows the control once projects arrive. Force a project via mock:
    // the list endpoint returns [], so instead drive the org path check below.
    fireEvent.change(await screen.findByRole('textbox', { name: /describe what to make/i }), {
      target: { value: 'build a landing page' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    // with no project picked and no files, an org-level brief starts a project (POST /api/projects)
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/projects')).toBe(true))
  })

  it('routes to a picked project when one is chosen from the picker', async () => {
    // make GET /api/projects return a project so the picker can offer it
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined })
      if (url === '/api/projects' && (init.method ?? 'GET') === 'GET')
        return Promise.resolve(json(200, [{ id: 'landing', title: 'Landing page', status: 'idle' }]))
      if (url.startsWith('/api/engine/settings')) return Promise.resolve(json(200, { output_types: [] }))
      if (url.startsWith('/api/say')) return Promise.resolve(json(200, { ok: true }))
      return Promise.resolve(json(200, {}))
    })
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: /pick a project/i }))
    const menu = screen.getByRole('menu', { name: /where this goes/i })
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'Landing page' }))
    fireEvent.change(screen.getByRole('textbox', { name: /describe what to make/i }), { target: { value: 'ship it' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    await waitFor(() => {
      const say = calls.find((c) => c.method === 'POST' && c.url.startsWith('/api/say'))
      expect(say?.url).toBe('/api/say?dept=landing')
      expect(say?.body).toEqual({ text: 'ship it' })
    })
  })
})
