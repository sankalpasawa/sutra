import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { OutputPick } from '../components/OutputPick'

// The served app (LIVE), fetch stubbed.
vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const SETTINGS = {
  output_types: [
    { name: 'website', label: 'Website', pin: true },
    { name: 'report', label: 'Report', pin: true },
  ],
  next_run: { output: 'auto' },
}

function Harness({ dept }: { dept: string }): React.ReactElement {
  const [value, setValue] = useState('auto')
  return <OutputPick dept={dept} value={value} onChange={setValue} />
}

describe('OutputPick (served app)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reads the engine settings and lists auto + the pinnable types', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, SETTINGS)))
    render(<Harness dept="landing" />)
    await waitFor(() => expect(screen.getByRole('option', { name: 'Website' })).toBeInTheDocument())
    expect(screen.getByRole('option', { name: 'Let the team decide' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Report' })).toBeInTheDocument()
  })

  it('pins the chosen type for the team (POST /api/output?dept {type})', async () => {
    const calls: Array<{ url: string; method: string; body: unknown }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init: RequestInit = {}) => {
        calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined })
        if (url.startsWith('/api/engine/settings')) return Promise.resolve(json(200, SETTINGS))
        return Promise.resolve(json(200, { output: 'website' }))
      }),
    )
    render(<Harness dept="landing" />)
    await waitFor(() => expect(screen.getByRole('option', { name: 'Website' })).toBeInTheDocument())
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'website' } })
    await waitFor(() => {
      const post = calls.find((c) => c.method === 'POST')
      expect(post?.url).toBe('/api/output?dept=landing')
      expect(post?.body).toEqual({ type: 'website' })
    })
  })

  it('locks with a message when the run has already started (409)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit = {}) => {
        if ((init.method ?? 'GET') === 'POST') return Promise.resolve(json(409, { error: { code: 'busy', message: 'started' } }))
        return Promise.resolve(json(200, SETTINGS))
      }),
    )
    render(<Harness dept="landing" />)
    await waitFor(() => expect(screen.getByRole('option', { name: 'Report' })).toBeInTheDocument())
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'report' } })
    expect(await screen.findByText(/choose before the first message/i)).toBeInTheDocument()
    expect(screen.getByRole('combobox')).toBeDisabled()
  })
})
