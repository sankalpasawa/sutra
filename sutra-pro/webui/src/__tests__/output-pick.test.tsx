import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { OutputPick } from '../components/OutputPick'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'

// The one path is the network (fetch stubbed by exact method + URL): the choices ARE what GET /api/engine/settings listed,
// and until it answers there is only "Let the team decide", never a sample of types.

const SETTINGS = {
  output_types: [
    { name: 'website', label: 'Website', pin: true },
    { name: 'report', label: 'Report', pin: true },
  ],
  next_run: { output: 'auto' },
}

function Harness_({ dept }: { dept: string }): React.ReactElement {
  const [value, setValue] = useState('auto')
  return <OutputPick dept={dept} value={value} onChange={setValue} />
}

let net: Harness | undefined
afterEach(() => net?.restore())

describe('OutputPick', () => {
  it('reads the engine settings and lists auto + the pinnable types', async () => {
    net = routeFetch({ 'GET /api/engine/settings?dept=landing': SETTINGS })
    render(<Harness_ dept="landing" />)
    await waitFor(() => expect(screen.getByRole('option', { name: 'Website' })).toBeInTheDocument())
    expect(screen.getByRole('option', { name: 'Let the team decide' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Report' })).toBeInTheDocument()
    expect(net.calls()).toEqual([{ method: 'GET', url: '/api/engine/settings?dept=landing' }])
  })

  it('offers only "Let the team decide" before the read answers, and when it fails: no sample types', async () => {
    net = routeFetch({ 'GET /api/engine/settings': errorEnvelope(500, 'internal', 'down') })
    render(<Harness_ dept="" />)
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Let the team decide'])
    await waitFor(() => expect(net!.calls()).toEqual([{ method: 'GET', url: '/api/engine/settings' }]))
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Let the team decide'])
    expect(screen.queryByRole('option', { name: 'Website' })).toBeNull()
    expect(screen.queryByRole('option', { name: 'Slides' })).toBeNull()
  })

  it('with no project picked it reads the org-level settings, and a pick is held, not posted', async () => {
    net = routeFetch({ 'GET /api/engine/settings': SETTINGS })
    render(<Harness_ dept="" />)
    await waitFor(() => expect(screen.getByRole('option', { name: 'Website' })).toBeInTheDocument())
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'website' } })
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('website')
    expect(net.calls()).toEqual([{ method: 'GET', url: '/api/engine/settings' }])
  })

  it('pins the chosen type for the team (POST /api/output?dept {type})', async () => {
    net = routeFetch({
      'GET /api/engine/settings?dept=landing': SETTINGS,
      'POST /api/output?dept=landing': { output: 'website' },
    })
    render(<Harness_ dept="landing" />)
    await waitFor(() => expect(screen.getByRole('option', { name: 'Website' })).toBeInTheDocument())
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'website' } })
    await waitFor(() => expect(net!.calls().filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', url: '/api/output?dept=landing', body: { type: 'website' } }]))
  })

  it('locks with a message when the run has already started (409)', async () => {
    net = routeFetch({
      'GET /api/engine/settings?dept=landing': SETTINGS,
      'POST /api/output?dept=landing': errorEnvelope(409, 'busy', 'started'),
    })
    render(<Harness_ dept="landing" />)
    await waitFor(() => expect(screen.getByRole('option', { name: 'Report' })).toBeInTheDocument())
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'report' } })
    expect(await screen.findByText(/choose before the first message/i)).toBeInTheDocument()
    expect(screen.getByRole('combobox')).toBeDisabled()
  })
})
