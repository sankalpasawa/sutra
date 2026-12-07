import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'
import { errorEnvelope, routeFetch, type Harness, type RouteTable } from '../test/liveHarness'
import { startReads } from '../test/startKit'

/** S02-LAST: the project last picked on the Start heading is the one selected when Start opens. It is saved on every change
 *  (PUT /api/teams/last) and now read back (GET /api/teams/last), then checked against the current team list: a stale id is ignored,
 *  never an error, and an owner's own pick made first is never overwritten. Reading it back writes nothing. */

const TEAMS = [
  { id: 'landing', name: 'Landing page', node_status: 'idle' },
  { id: 'hiring', name: 'Hiring report', node_status: 'idle' },
]
const calls = (net: Harness): string[] => net.calls().map((c) => `${c.method} ${c.url}`)
const heading = (): string => document.querySelector('.start-heading')?.textContent ?? ''

let net: Harness
afterEach(() => {
  const stray = net.unmatched()
  net.restore()
  expect(stray).toEqual([])
})

async function open(over: RouteTable): Promise<void> {
  // a picked project makes the output pick and the budget chip read that team's own settings (GET only)
  const settings = startReads()['GET /api/engine/settings']
  net = routeFetch(
    startReads({
      'GET /api/departments': TEAMS,
      'GET /api/engine/settings?dept=landing': settings,
      'GET /api/engine/settings?dept=hiring': settings,
      ...over,
    }),
  )
  render(
    <MemoryRouter>
      <StartScreen />
    </MemoryRouter>,
  )
  await screen.findByRole('option', { name: 'Website' })
}

describe('Start opens on the project last picked', () => {
  it('selects it: the heading names it and the composer speaks to it, with no write', async () => {
    await open({ 'GET /api/teams/last': { dept: 'hiring' } })
    await waitFor(() => expect(heading()).toBe('What should we make in Hiring report?'))
    expect(screen.getByRole('textbox', { name: /describe what to make/i })).toHaveAttribute('placeholder', 'Say what this project should do next…')
    expect(calls(net).filter((c) => c.includes('/api/teams/last'))).toEqual(['GET /api/teams/last']) // read once, nothing saved by reading
  })

  it.each([
    ['a project that is gone', { dept: 'deleted-long-ago' }],
    ['none picked', { dept: '' }],
    ['an answer with no dept', {}],
  ])('stays plain for %s', async (_what, answer) => {
    await open({ 'GET /api/teams/last': answer })
    await waitFor(() => expect(calls(net)).toContain('GET /api/teams/last'))
    await screen.findByRole('button', { name: /pick a project/i }) // the team list is in
    expect(heading()).toBe('What should we make next?')
    expect(screen.getByRole('textbox', { name: /describe what to make/i })).toHaveAttribute('placeholder', expect.stringMatching(/^Describe what you want/))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(calls(net).filter((c) => c.startsWith('PUT'))).toEqual([])
  })

  it('stays plain, with no error shown, when the read fails', async () => {
    await open({ 'GET /api/teams/last': () => errorEnvelope(500, 'internal', 'down') })
    await waitFor(() => expect(calls(net)).toContain('GET /api/teams/last'))
    await screen.findByRole('button', { name: /pick a project/i })
    await Promise.resolve()
    expect(heading()).toBe('What should we make next?')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('does not take back a pick the owner made before the answer came', async () => {
    let release: (v: object) => void = () => {}
    await open({
      'GET /api/teams/last': () => new Promise<object>((resolve) => (release = resolve)),
      'PUT /api/teams/last': ({ body }) => JSON.parse(String(body)) as object,
    })
    fireEvent.click(await screen.findByRole('button', { name: /pick a project/i }))
    fireEvent.click(within(screen.getByRole('menu', { name: /where this goes/i })).getByRole('menuitemradio', { name: 'Landing page' }))
    await waitFor(() => expect(heading()).toBe('What should we make in Landing page?'))

    release({ dept: 'hiring' })
    await waitFor(() => expect(calls(net).filter((c) => c.startsWith('PUT'))).toEqual(['PUT /api/teams/last']))
    await Promise.resolve()
    expect(heading()).toBe('What should we make in Landing page?')
    expect(net.calls().filter((c) => c.method === 'PUT')).toEqual([{ method: 'PUT', url: '/api/teams/last', body: { dept: 'landing' } }])
  })

  it('waits for the team list: an answer that lands first is applied once the list is in', async () => {
    const settings = startReads()['GET /api/engine/settings']
    let release: (v: object) => void = () => {}
    net = routeFetch(
      startReads({
        'GET /api/departments': () => new Promise<object>((resolve) => (release = resolve)),
        'GET /api/teams/last': { dept: 'hiring' },
        'GET /api/engine/settings?dept=hiring': settings,
      }),
    )
    vi.resetModules() // a fresh team list: the one shared store keeps the last test's teams for the life of the module
    const { StartScreen: Fresh } = await import('../screens/StartScreen')
    render(
      <MemoryRouter>
        <Fresh />
      </MemoryRouter>,
    )
    await waitFor(() => expect(calls(net)).toContain('GET /api/teams/last'))
    await act(async () => {}) // the answer is in; the teams are not
    expect(heading()).toBe('What should we make next?')

    await act(async () => release(TEAMS))
    await waitFor(() => expect(heading()).toBe('What should we make in Hiring report?'))
  })
})
