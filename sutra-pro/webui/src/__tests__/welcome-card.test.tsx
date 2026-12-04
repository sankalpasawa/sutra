import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { Welcome } from '../screens/start/Welcome'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const FACTS = {
  models: [
    { name: 'claude', state: 'ready', why: '', fix: '' },
    { name: 'codex', state: 'not_ready', why: 'it is not signed in', fix: 'run `claude auth login`' },
  ],
  data: { dir: '~/.sutra-pro', db_bytes: 1048576, free_bytes: 5368709120, backup: 'sutra-pro backup' },
  egress: { scrub: true, api_key_refused: true, only_your_cli: true, auto_update: { on: true, desktop: true } },
  autonomy: { budget: 200, usd_budget: 5, send_mode: 'dry-run', asks: true },
}

describe('Welcome card (served app)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('shows the four facts read from this machine when the owner has not said Got it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, { seen: false, facts: FACTS })))
    render(<Welcome />)
    expect(await screen.findByRole('dialog', { name: /welcome to sutra pro/i })).toBeInTheDocument()
    expect(screen.getByText('Claude')).toBeInTheDocument()
    expect(screen.getByText(/claude auth login/)).toBeInTheDocument()
    expect(screen.getByText('~/.sutra-pro')).toBeInTheDocument()
  })

  it('does not show when the owner has already seen it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, { seen: true, facts: null })))
    const { container } = render(<Welcome />)
    await waitFor(() => expect(container.querySelector('.sw-overlay')).toBeNull())
  })

  it('"Got it" stores the acknowledgement (POST /api/ops/welcome/seen) and closes', async () => {
    const calls: Array<{ url: string; method: string }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init: RequestInit = {}) => {
        calls.push({ url, method: init.method ?? 'GET' })
        if (url === '/api/ops/welcome/seen') return Promise.resolve(json(200, { seen: true }))
        return Promise.resolve(json(200, { seen: false, facts: FACTS }))
      }),
    )
    render(<Welcome />)
    fireEvent.click(await screen.findByRole('button', { name: 'Got it' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.find((c) => c.method === 'POST')?.url).toBe('/api/ops/welcome/seen')
  })
})
