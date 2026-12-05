/** D423 — the Budget chip on the Start composer: what ONE run may spend, in dollars (API price).
 *
 *  The old Home drew the chip beside Go and sent the owner's pick with that one request
 *  (home.js mountChip:1001-1010, sendFront:1014-1043, sendToProject:275-279). Both destinations of
 *  the composer take it:
 *
 *    picked project  POST /api/say?dept=<dept> {text, usd_budget}
 *                    checked in sutra_app/engine/views.py:959-972, applied as this delivery's
 *                    J2_USD_BUDGET (engine/api/commands.py:101-113)
 *    the org chat     POST /api/chats/cs_org/messages {text, usd_budget}
 *                    ChatPost.usd_budget models.py:574-579, route agent.py:86-88 (a budget goes
 *                    with a NEW request in the org chat only)
 *
 *  Nothing is sent for the default, so an ordinary request's body is unchanged and the team's own
 *  budget applies. The default itself is read from GET /api/engine/settings effective.usd_budget.
 *
 *  Every send here is driven with a stubbed fetch (RULE 3/7): nothing reaches a live server.
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'
import { usdBudgetBody } from '../api/runBudget'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('usdBudgetBody', () => {
  it('leaves the key out for the default, so the team’s own budget applies', () => {
    expect(usdBudgetBody(null)).toEqual({})
    expect(Object.keys(usdBudgetBody(null))).toEqual([])
  })
  it('carries a chosen amount', () => {
    expect(usdBudgetBody(25)).toEqual({ usd_budget: 25 })
    expect(usdBudgetBody(12.5)).toEqual({ usd_budget: 12.5 })
  })
})

describe('the Budget chip on the Start composer (served app)', () => {
  let calls: Array<{ method: string; url: string; body: unknown }> = []

  function stub(projects: unknown[]): void {
    calls = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      calls.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : undefined })
      if (url === '/api/departments' && method === 'GET') return Promise.resolve(json(200, projects))
      // the chip's default: every team's effective dollar budget
      if (url.startsWith('/api/engine/settings')) return Promise.resolve(json(200, { output_types: [], effective: { usd_budget: 20 } }))
      if (url === '/api/teams/last' && method === 'GET') return Promise.resolve(json(200, { dept: '' }))
      return Promise.resolve(json(200, {}))
    })
  }
  afterEach(() => vi.unstubAllGlobals())

  const renderScreen = (): void => {
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
  }
  const posts = () => calls.filter((c) => c.method === 'POST')

  /** Open the chip and type a custom amount, as the owner does. */
  async function chooseUsd(amount: string): Promise<void> {
    fireEvent.click(await screen.findByRole('button', { name: /budget, default, API price/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Another amount, in dollars' }), { target: { value: amount } })
  }

  it('is mounted beside Start, showing the default it read from the engine', async () => {
    stub([])
    renderScreen()
    expect(await screen.findByRole('button', { name: '$20 budget, default, API price' })).toBeInTheDocument()
  })

  it('puts the owner’s dollars on the org-chat request (and nothing else changes)', async () => {
    stub([])
    renderScreen()
    await chooseUsd('25')
    fireEvent.change(screen.getByRole('textbox', { name: /describe what to make/i }), {
      target: { value: 'build a landing page' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))

    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0]).toEqual({
      method: 'POST',
      url: '/api/chats/cs_org/messages',
      body: { text: 'build a landing page', usd_budget: 25 },
    })
  })

  it('puts them on a picked project’s request', async () => {
    stub([{ id: 'landing', name: 'Landing page', node_status: 'idle' }])
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: /pick a project/i }))
    const menu = screen.getByRole('menu', { name: /where this goes/i })
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'Landing page' }))

    fireEvent.click(await screen.findByRole('button', { name: /budget, team default, API price/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Another amount, in dollars' }), { target: { value: '40' } })

    fireEvent.change(screen.getByRole('textbox', { name: /describe what to make/i }), { target: { value: 'ship it' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))

    await waitFor(() => expect(posts().some((c) => c.url.startsWith('/api/say'))).toBe(true))
    const say = posts().find((c) => c.url.startsWith('/api/say'))
    expect(say?.url).toBe('/api/say?dept=landing')
    expect(say?.body).toEqual({ text: 'ship it', usd_budget: 40 })
  })

  it('sends no budget at all when the owner leaves the default alone', async () => {
    stub([{ id: 'landing', name: 'Landing page', node_status: 'idle' }])
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: /pick a project/i }))
    const menu = screen.getByRole('menu', { name: /where this goes/i })
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'Landing page' }))
    fireEvent.change(screen.getByRole('textbox', { name: /describe what to make/i }), { target: { value: 'ship it' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))

    await waitFor(() => expect(posts().some((c) => c.url.startsWith('/api/say'))).toBe(true))
    expect(posts().find((c) => c.url.startsWith('/api/say'))?.body).toEqual({ text: 'ship it' })
  })

  it('picking the default back drops the amount again', async () => {
    stub([])
    renderScreen()
    await chooseUsd('25')
    // the middle preset IS the default, so choosing it sends nothing
    fireEvent.click(screen.getByRole('button', { name: /^\$20/ }))
    fireEvent.change(screen.getByRole('textbox', { name: /describe what to make/i }), { target: { value: 'go' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))

    await waitFor(() => expect(posts()).toHaveLength(1))
    // no dollars chosen and no files: the plain project start, with no budget key anywhere
    expect(posts()[0].url).toBe('/api/projects')
    expect(posts()[0].body).toEqual(expect.objectContaining({ text: 'go' }))
    expect(posts()[0].body).not.toHaveProperty('usd_budget')
  })
})
