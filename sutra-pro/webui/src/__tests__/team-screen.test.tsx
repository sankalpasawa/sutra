import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { TEAM_NEIGHBOURS } from '../test/fixtures/teamNeighbours'
import { bootServed, errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'
import { TeamScreen } from '../screens/TeamScreen'

const DEPT = { id: 'web-design', name: 'sutra-pulse', purpose: '', node_status: 'running' }
const STATE = 'GET /api/state?dept=web-design&since=0'
const ARTS = 'GET /api/artifacts?dept=web-design'
const EMPTY_ARTS = { deliverables: [], records: [] }
const IDLE = { ...fixture, status: 'idle', step: 0, chat: [], total: 0, run_id: '' }

let h: Harness | null = null
let unboot: (() => void) | null = null
beforeEach(() => {
  document.documentElement.removeAttribute('data-avatars')
})
afterEach(() => {
  cleanup()
  h?.restore()
  h = null
  unboot?.()
  unboot = null
})

function Where(): null {
  const l = useLocation()
  ;(globalThis as { __where?: string }).__where = l.pathname + l.search
  return null
}
const where = (): string => (globalThis as { __where?: string }).__where ?? ''

function mount(path = '/team/web-design') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Where />
      <Routes>
        <Route path="/team/:deptId" element={<TeamScreen />} />
        <Route path="/agent-org" element={<p>the agent org</p>} />
      </Routes>
    </MemoryRouter>,
  )
}
const urls = (): string[] => h!.calls().map((c) => `${c.method} ${c.url}`)

describe('the team page, for the captured payload', () => {
  it('shows the title, the status, the progress, the five people and the empty plan, in the app (no request outside the table)', async () => {
    h = routeFetch({ ...TEAM_NEIGHBOURS, 'GET /api/departments/web-design': DEPT, [STATE]: fixture, [ARTS]: EMPTY_ARTS })
    mount()
    expect(await screen.findByRole('heading', { level: 1, name: 'Take the decisions for me' })).toBeInTheDocument()
    expect(screen.getByText('Reading your request')).toBeInTheDocument()
    expect(screen.getByText('20% of the way')).toBeInTheDocument()
    const names = within(screen.getByRole('region', { name: 'Your team' })).getAllByRole('listitem').map((li) => li.getAttribute('data-who'))
    expect(names).toEqual(['asha', 'mira', 'kabir', 'dev', 'nora'])
    for (const who of ['Asha', 'Mira', 'Kabir', 'Dev', 'Nora']) expect(screen.getAllByText(who).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Waiting for their turn')).toHaveLength(5)
    expect(screen.getByText('The plan appears here as the team writes it.')).toBeInTheDocument()
    expect(screen.getByText('Reading what you asked for')).toBeInTheDocument()
    expect(screen.getByText('Asha is reading this')).toBeInTheDocument()
    // the listing and the run's groups (the tab strip) are read a tick after the page draws, so wait for them; an extra URL still fails (exact list, and nothing unmatched)
    // the shared team list (the header dot, the crumb) reads /api/departments and /api/needs-you; the page reads the team's open items
    // itself (the status sentence, Asha's line), and the header's attention bell reads the shared count (useNeedsYouCount), so
    // /api/needs-you is read three times; the crumb reads the sections; How it was made reads the run's workflow graph (D626)
    await waitFor(() =>
      expect(urls().sort()).toEqual(
          [ARTS, 'GET /api/artifacts/groups?dept=web-design', 'GET /api/artifact?name=graph.json&dept=web-design', 'GET /api/departments', 'GET /api/departments/web-design', 'GET /api/needs-you', 'GET /api/needs-you', 'GET /api/needs-you', 'GET /api/sections', STATE].sort(),
      ),
    )
    expect(h.unmatched()).toEqual([])
    expect(where()).toBe('/team/web-design')
  })

  it('the tab lives in the URL: an unknown ?tab= falls back to How it was made, and choosing it writes ?tab=how', async () => {
    h = routeFetch({ ...TEAM_NEIGHBOURS, 'GET /api/departments/web-design': DEPT, [STATE]: fixture, [ARTS]: EMPTY_ARTS })
    mount('/team/web-design?tab=nope')
    const tab = await screen.findByRole('tab', { name: /How it was made/ })
    expect(tab).toHaveAttribute('aria-selected', 'true')
    expect(where()).toBe('/team/web-design?tab=nope')
    fireEvent.click(tab)
    expect(where()).toBe('/team/web-design?tab=how')
  })

  it('opens "How the team works" in a dialog', async () => {
    h = routeFetch({ ...TEAM_NEIGHBOURS, 'GET /api/departments/web-design': DEPT, [STATE]: fixture, [ARTS]: EMPTY_ARTS })
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'How the team works' }))
    expect(screen.getByText('You talk to Asha, your Client Lead. The others do the work and never message you directly.')).toBeInTheDocument()
  })

  it('draws illustrated faces as pictures and classic ones as drawn faces, by <html data-avatars>', async () => {
    h = routeFetch({ ...TEAM_NEIGHBOURS, 'GET /api/departments/web-design': DEPT, [STATE]: fixture, [ARTS]: EMPTY_ARTS })
    const { container } = mount()
    await screen.findByRole('heading', { level: 1 })
    expect(container.querySelectorAll('.team-crew .tav-face')).toHaveLength(5)
    expect(container.querySelectorAll('.team-crew img.tav-pic')).toHaveLength(0)
    document.documentElement.dataset.avatars = 'illustrated'
    await waitFor(() => expect(container.querySelectorAll('.team-crew img.tav-pic')).toHaveLength(5))
    expect(container.querySelectorAll('.team-crew .tav-face')).toHaveLength(0)
  })
})

describe('a team with nothing running', () => {
  it('status idle and no chat: "Nothing is running here" and a box that posts POST /api/say?dept=', async () => {
    h = routeFetch({
      'GET /api/departments/web-design': DEPT,
      [STATE]: IDLE,
      'POST /api/say?dept=web-design': { ok: true },
    })
    mount()
    expect(await screen.findByText('Nothing is running here. Tell Asha what to make.')).toBeInTheDocument()
    expect(screen.queryByText('Reading what you asked for')).not.toBeInTheDocument()
    const send = screen.getByRole('button', { name: /Send to Asha/ })
    expect(send).toBeDisabled()
    fireEvent.change(screen.getByLabelText('What should Asha make?'), { target: { value: 'A website for my bakery' } })
    fireEvent.click(send)
    await waitFor(() => expect(h!.calls().some((c) => c.method === 'POST')).toBe(true))
    expect(h.calls().filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', url: '/api/say?dept=web-design', body: { text: 'A website for my bakery' } }])
  })

  it('a team the engine has no run of (404 no such run) shows the same landing', async () => {
    h = routeFetch({ 'GET /api/departments/web-design': DEPT, [STATE]: () => errorEnvelope(404, 'not_found', 'no such run') })
    mount()
    expect(await screen.findByText('Nothing is running here. Tell Asha what to make.')).toBeInTheDocument()
  })

  it('says why a send was refused (409: working)', async () => {
    h = routeFetch({
      'GET /api/departments/web-design': DEPT,
      [STATE]: IDLE,
      'POST /api/say?dept=web-design': () => errorEnvelope(409, 'busy', 'busy'),
    })
    mount()
    fireEvent.change(await screen.findByLabelText('What should Asha make?'), { target: { value: 'Hello' } })
    fireEvent.click(screen.getByRole('button', { name: /Send to Asha/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('sutra-pulse is working. Wait for it or stop it.')
  })

  it('an archived team: the banner shows and the box is off', async () => {
    unboot = bootServed({ archived: true, note: 'This project was deleted.' })
    h = routeFetch({ 'GET /api/departments/web-design': DEPT, [STATE]: IDLE })
    mount()
    expect(await screen.findByText('This project was deleted.')).toBeInTheDocument()
    expect(screen.getByLabelText('What should Asha make?')).toBeDisabled()
  })
})

describe('a team that is not there', () => {
  it('an unknown team (404 from /api/departments/<id>) says so and links to the Agent Org, with no redirect and no run read', async () => {
    h = routeFetch({ 'GET /api/departments/ghost': () => errorEnvelope(404, 'not_found', 'No such team') })
    mount('/team/ghost')
    expect(await screen.findByRole('heading', { name: 'No team called ghost' })).toBeInTheDocument()
    expect(where()).toBe('/team/ghost')
    fireEvent.click(screen.getByRole('link', { name: 'See all teams' }))
    expect(where()).toBe('/agent-org')
    expect(urls()).toEqual(['GET /api/departments/ghost'])
  })

  it('an id that cannot be a team (a plan id) is not asked for at all', async () => {
    h = routeFetch({})
    mount('/team/prj_0123456789ab')
    expect(await screen.findByRole('heading', { name: 'No team called prj_0123456789ab' })).toBeInTheDocument()
    expect(urls()).toEqual([])
  })

  it('an unknown saved run says so', async () => {
    h = routeFetch({
      'GET /api/departments/web-design': DEPT,
      'GET /api/state?dept=web-design&since=0&run=j2-9': () => errorEnvelope(404, 'not_found', 'no such run'),
    })
    mount('/team/web-design?run=j2-9')
    expect(await screen.findByRole('heading', { name: 'That saved run could not be found' })).toBeInTheDocument()
  })
})
