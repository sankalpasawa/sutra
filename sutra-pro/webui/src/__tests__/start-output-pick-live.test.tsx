/** "What should we make?" must reach the engine — the pick was local state before, so the Start
 *  screen's default (no project picked) changed nothing at all.
 *
 *  Every test here fails if the wiring goes back to local state:
 *    - a choice made with no project picked is PINNED against the team the owner picks next
 *      (POST /api/output?dept {type} — sutra_app/engine/api/commands.py ROUTES :39, set_output :155);
 *    - the select shows the engine's stored output, not the optimistic guess;
 *    - a 409 (the run has started, commands.py:157) locks the select and shows what the run is
 *      really making, re-read from GET /api/engine/settings?dept (settings.py:180);
 *    - the composer's send waits while the pin is in flight, so POST /api/say?dept can never
 *      overtake the POST /api/output that is meant to shape its run.
 *  No endpoint is reached: fetch is stubbed, and nothing here starts a run (RULE 4).
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { OutputPick } from '../components/OutputPick'
import { StartScreen } from '../screens/StartScreen'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const TYPES = [
  { name: 'website', label: 'Website', form: 'site', pin: true },
  { name: 'report', label: 'Report', form: 'doc', pin: true },
  { name: 'slides', label: 'Slides', form: 'deck', pin: true },
]

interface Call {
  method: string
  url: string
  body: unknown
}

function Harness({ dept, onPending }: { dept: string; onPending?: (busy: boolean) => void }): React.ReactElement {
  const [value, setValue] = useState('auto')
  const [picked, setPicked] = useState<string | null>(null) // D517: what the parent holds for the brief
  return <OutputPick dept={dept} value={value} onChange={setValue} onPending={onPending} picked={picked} onPick={setPicked} />
}

const sel = (): HTMLSelectElement => screen.getByRole('combobox') as HTMLSelectElement

describe('OutputPick — the pick reaches the engine', () => {
  let calls: Call[]
  /** what the team's next run makes right now; the stub answers GET /api/engine/settings?dept with it. */
  let teamOutput: string
  /** what POST /api/output answers (200 with the stored type, or a status to refuse with). */
  let pin: () => Promise<Response>

  beforeEach(() => {
    calls = []
    teamOutput = 'auto'
    pin = () => Promise.resolve(json(200, { ok: true, output: 'website' }))
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      calls.push({ method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined })
      if (url.startsWith('/api/output')) return pin()
      if (url === '/api/engine/settings') return Promise.resolve(json(200, { output_types: TYPES, effective: { output: 'auto' } }))
      if (url.startsWith('/api/engine/settings?dept='))
        return Promise.resolve(json(200, { output_types: TYPES, next_run: { output: teamOutput } }))
      return Promise.resolve(json(500, { error: { code: 'internal', message: `unexpected ${url}` } }))
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  const posts = (): Call[] => calls.filter((c) => c.method === 'POST')

  it('holds a choice made with no project picked, then pins it on the team picked next', async () => {
    const { rerender } = render(<Harness dept="" />)
    await waitFor(() => expect(screen.getByRole('option', { name: 'Website' })).toBeInTheDocument())
    // the org-level read is the un-scoped one: there is no team to scope it to yet
    expect(calls[0]).toMatchObject({ method: 'GET', url: '/api/engine/settings' })

    fireEvent.change(sel(), { target: { value: 'website' } })
    expect(sel().value).toBe('website')
    expect(posts()).toHaveLength(0) // nothing stores a per-run output without a team
    // D517: the note says what the brief will carry, and that a project picked first stores it there instead
    expect(screen.getByRole('status').textContent).toBe(
      'Sent with this request: every step makes a Website. Pick a project first and it is stored on the project you pick instead.',
    )

    // the owner picks a project: the held choice is stored against that team, before any brief
    rerender(<Harness dept="web" />)
    await waitFor(() => {
      const post = posts()[0]
      expect(post?.url).toBe('/api/output?dept=web')
      expect(post?.body).toEqual({ type: 'website' })
    })
    expect(sel().value).toBe('website')
  })

  it('does not re-pin what the team already makes', async () => {
    teamOutput = 'website'
    const { rerender } = render(<Harness dept="" />)
    await waitFor(() => expect(screen.getByRole('option', { name: 'Website' })).toBeInTheDocument())
    fireEvent.change(sel(), { target: { value: 'website' } })
    rerender(<Harness dept="web" />)
    await waitFor(() => expect(calls.some((c) => c.url.startsWith('/api/engine/settings?dept=web'))).toBe(true))
    expect(posts()).toHaveLength(0)
    expect(sel().value).toBe('website')
  })

  it('shows the output the engine stored, not the one the owner clicked', async () => {
    // an unknown or re-mapped type pins something else (commands.py _output_type): the engine's echo wins
    pin = () => Promise.resolve(json(200, { ok: true, output: 'report' }))
    render(<Harness dept="web" />)
    await waitFor(() => expect(screen.getByRole('option', { name: 'Slides' })).toBeInTheDocument())
    fireEvent.change(sel(), { target: { value: 'slides' } })
    await waitFor(() => expect(sel().value).toBe('report'))
    expect(posts()[0]).toMatchObject({ url: '/api/output?dept=web', body: { type: 'slides' } })
  })

  it('locks on a 409 and shows what the started run is really making', async () => {
    render(<Harness dept="web" />)
    await waitFor(() => expect(screen.getByRole('option', { name: 'Report' })).toBeInTheDocument())
    expect(sel().value).toBe('auto')
    // the team starts a run between the read and the click: set_output refuses with 409
    pin = () => {
      teamOutput = 'report'
      return Promise.resolve(json(409, { ok: false, output: 'report' }))
    }
    fireEvent.change(sel(), { target: { value: 'website' } })

    expect(await screen.findByText(/choose before the first message/i)).toBeInTheDocument()
    await waitFor(() => expect(sel().value).toBe('report')) // re-read, not the old local value ('auto')
    expect(sel()).toBeDisabled()
  })

  it('reports the pin as pending while it is in flight', async () => {
    let release: (r: Response) => void = () => {}
    pin = () => new Promise<Response>((resolve) => (release = resolve))
    const seen: boolean[] = []
    render(<Harness dept="web" onPending={(b) => seen.push(b)} />)
    await waitFor(() => expect(screen.getByRole('option', { name: 'Website' })).toBeInTheDocument())

    fireEvent.change(sel(), { target: { value: 'website' } })
    await waitFor(() => expect(seen).toEqual([true]))
    release(json(200, { ok: true, output: 'website' }))
    await waitFor(() => expect(seen).toEqual([true, false]))
  })
})

describe('StartScreen — the brief never overtakes the pick', () => {
  let calls: Call[]
  let release: (r: Response) => void

  beforeEach(() => {
    calls = []
    release = () => {}
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      calls.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : undefined })
      if (url.startsWith('/api/output')) return new Promise<Response>((resolve) => (release = resolve))
      if (url === '/api/engine/settings') return Promise.resolve(json(200, { output_types: TYPES, effective: { output: 'auto' } }))
      if (url.startsWith('/api/engine/settings?dept=')) return Promise.resolve(json(200, { output_types: TYPES, next_run: { output: 'auto' } }))
      if (url === '/api/departments' && method === 'GET')
        return Promise.resolve(json(200, [{ id: 'landing', name: 'Landing page', node_status: 'idle' }]))
      if (url.startsWith('/api/say')) return Promise.resolve(json(200, { ok: true }))
      return Promise.resolve(json(200, {}))
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('holds Start while POST /api/output is in flight, then sends after it', async () => {
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: /pick a project/i }))
    fireEvent.click(within(screen.getByRole('menu', { name: /where this goes/i })).getByRole('menuitemradio', { name: 'Landing page' }))

    const pick = await screen.findByRole('combobox', { name: /what should we make/i })
    await waitFor(() => expect(within(pick).getByRole('option', { name: 'Website' })).toBeInTheDocument())
    fireEvent.change(pick, { target: { value: 'website' } })

    fireEvent.change(screen.getByRole('textbox', { name: /describe what to make/i }), { target: { value: 'ship it' } })
    const start = screen.getByRole('button', { name: 'Start' })
    await waitFor(() => expect(start).toBeDisabled()) // the pin is in flight

    release(json(200, { ok: true, output: 'website' }))
    await waitFor(() => expect(start).not.toBeDisabled())
    fireEvent.click(start)

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.startsWith('/api/say'))).toBe(true))
    const order = calls.filter((c) => c.method === 'POST').map((c) => c.url)
    expect(order[0]).toBe('/api/output?dept=landing')
    expect(order.indexOf('/api/say?dept=landing')).toBeGreaterThan(0)
  })
})
