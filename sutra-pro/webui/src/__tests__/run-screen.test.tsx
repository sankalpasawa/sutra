/** The page of a run as a whole: which views it has, what its address says, the one thing to do, and every way in which there is nothing to show. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TeamScreen } from '../screens/TeamScreen'
import fixture from '../test/fixtures/teamState.web-design.json'
import { TEAM_NEIGHBOURS } from '../test/fixtures/teamNeighbours'
import { bootServed, errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'

vi.mock('../three/nest/NestCanvas', () => ({ default: () => null }))

const DEPT = { id: 'web-design', name: 'sutra-pulse', purpose: '', node_status: 'running' }
const STATE = 'GET /api/state?dept=web-design&since=0'
const IDLE = { ...fixture, status: 'idle', step: 0, chat: [], total: 0, run_id: '' }
const DONE = { ...fixture, status: 'waiting', step: 8, outcome: 'Done', page: 'website' }

let h: Harness | null = null
let unboot: (() => void) | null = null
let where = ''
let go: (to: string) => void
afterEach(() => {
  cleanup()
  h?.restore()
  h = null
  unboot?.()
  unboot = null
})
function Where(): null {
  const l = useLocation()
  where = l.pathname + l.search
  go = useNavigate()
  return null
}
function mount(path: string, routes: RouteTable): void {
  h = routeFetch(routes)
  render(
    <MemoryRouter initialEntries={[path]}>
      <Where />
      <Routes>
        <Route path="/team/:deptId" element={<TeamScreen />} />
        <Route path="*" element={<p>another page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}
const served = (state: unknown): RouteTable => ({
  ...TEAM_NEIGHBOURS, 'GET /api/departments/web-design': DEPT, [STATE]: state as object, 'GET /api/state?dept=web-design&since=6': { ...(state as object), chat: [] },
  'GET /api/artifacts?dept=web-design': { deliverables: [], records: [] }, 'GET /api/map?dept=web-design': { schema: 'map/1', workflows: [], nodes: [], edges: [], groups: [] },
})
const tabs = async (): Promise<HTMLElement[]> => within(await screen.findByRole('tablist', { name: 'What the middle shows' })).getAllByRole('tab')

describe('the views of a run', () => {
  it('a run at work has Map, Plan and Files, and Page when it builds one; an unknown ?tab= falls back, and a press writes the address', async () => {
    mount('/team/web-design?tab=plan', served({ ...fixture, status: 'running', page: 'website' }))
    expect((await tabs()).map((t) => t.textContent)).toEqual(['Map', 'Page', 'Plan', 'Files'])
    expect(await screen.findByRole('heading', { level: 1 })).not.toBeEmptyDOMElement()
    fireEvent.click(screen.getByRole('tab', { name: 'Page' }))
    expect(where).toBe('/team/web-design?tab=page')
    expect(await screen.findByText('No page yet')).toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Page' }), { key: 'ArrowRight' })
    expect(where).toBe('/team/web-design?tab=plan')
    expect(screen.getByRole('tab', { name: 'Plan' })).toHaveFocus()
  })

  it('a run that is ready opens on its result, and has no Page beside it', async () => {
    mount('/team/web-design?tab=nope', served(DONE))
    expect((await tabs()).map((t) => t.textContent)).toEqual(['Result', 'Map', 'Plan', 'Files'])
    expect(screen.getByRole('tab', { name: 'Result' })).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByText('This run made no files')).toBeInTheDocument()
  })

  it('addresses of the page as it was before still lead to the same thing', async () => {
    mount('/team/web-design?tab=how', served({ ...fixture, status: 'running' }))
    await tabs()
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Plan')
  })
})

describe('how long the team worked, and what it cost', () => {
  const REFS = 'GET /api/departments/web-design/runs', RUN = fixture.run_id
  const cost = { usd: { used: 4.4, limit: 20 } }
  it('is what the server counts, asked again when the run begins to wait, and nothing while nobody knows', async () => {
    let worked: number | null = 27 * 60 + 5
    mount('/team/web-design', { ...served({ ...fixture, ...cost, status: 'running' }), [REFS]: () => new Response(JSON.stringify([{ run_id: 'j2-another', worked_s: 9 }, { run_id: RUN, worked_s: worked }])) })
    expect(await screen.findByText('27 min')).toBeInTheDocument()
    expect(screen.getByTitle('How long the team worked, without the times it waited for you')).toHaveTextContent('27 min')
    expect(screen.getByTitle('What the model calls cost, and what they may cost')).toHaveTextContent('$4.40 of $20')
    cleanup()
    h!.restore()
    worked = null
    mount('/team/web-design', { ...served({ ...fixture, ...cost, status: 'running' }), [REFS]: () => new Response(JSON.stringify([{ run_id: RUN, worked_s: worked }])) })
    expect(await screen.findByText(/\$4\.40/)).toBeInTheDocument()
    await waitFor(() => expect(h!.calls().some((c) => c.url === '/api/departments/web-design/runs')).toBe(true))
    expect(screen.queryByTitle(/^How long the team worked/)).toBeNull()
  })
  it('of a run that goes on from an earlier one both are its own, and say so', async () => {
    const chat = [{ id: 1, who: 'system', t: '09:00:01', text: 'Continuing run j2-20261130-080000-aaaa, which stopped before it finished' }, ...fixture.chat.slice(1)]
    mount('/team/web-design', { ...served({ ...fixture, ...cost, chat, status: 'running' }), [REFS]: [{ run_id: RUN, worked_s: 420 }] })
    expect(await screen.findByTitle('How long the team worked since it went on, without the times it waited for you')).toHaveTextContent('7 min')
    expect(screen.getByTitle('What the model calls cost since it went on, and what they may cost')).toBeInTheDocument()
  })
})

describe('what opens at the right', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1024)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(593)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  })
  afterEach(() => vi.restoreAllMocks())
  const flow = (id: string, over: object = {}): object => ({ id, name: `Part ${id}`, status: 'done', atoms: 'closed', checks: { passed: 2, run: 2 }, reads: [], files: [], given: [], ...over })
  const MAP = {
    schema: 'map/1', nodes: [], edges: [], groups: [{ id: 'in:W-2', name: 'Booking', workflow: 'W-2', holds: ['W-2', 'W-2.1'] }],
    workflows: [flow('W-1'), flow('W-2'), flow('W-2.1', { status: 'running', atoms: 'verify_failed', checks: { passed: 1, run: 2 } })],
  }
  const WORK = { ...served({ ...fixture, status: 'running', step: 6, live: { 'W-2.1': { call: 1, since: 0, step: 6, tool: '', tools: 1 } } }), 'GET /api/map?dept=web-design': MAP }

  it('a workflow: on the map the circles come to the one that it lies in', async () => {
    mount('/team/web-design', WORK)
    fireEvent.click(await screen.findByRole('button', { name: 'What went wrong' }))
    expect(where).toBe('/team/web-design?tab=map&at=in%3AW-2&side=workflow&of=W-2.1')
    expect(await screen.findByRole('complementary', { name: 'W2.1 Part W-2.1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Step out to sutra-pulse' })).toBeInTheDocument()
  })

  it('on the plan only the column changes', async () => {
    mount('/team/web-design?tab=plan', WORK)
    fireEvent.click(await screen.findByRole('button', { name: /W1 Part W-1$/ }))
    expect(where).toBe('/team/web-design?tab=plan&side=workflow&of=W-1')
  })
})

describe('from one run to another', () => {
  it('the page starts with nothing of the run before, and says so when the new one cannot be read', async () => {
    const map = (name: string): object => ({ schema: 'map/1', nodes: [], edges: [], groups: [], workflows: [{ id: 'W-1', name, status: 'done', atoms: 'closed', checks: { passed: 2, run: 2 }, reads: [], files: [], given: [] }] })
    let answer = (_: Response): void => undefined
    mount('/team/web-design?tab=plan', {
      ...served(DONE), 'GET /api/map?dept=web-design': map('Of now'),
      'GET /api/state?dept=web-design&since=0&run=j2-1': { ...DONE, status: 'saved', saved: 'j2-1', run_id: 'j2-1' }, 'GET /api/artifacts?dept=web-design&run=j2-1': { deliverables: [], records: [] },
      'GET /api/map?dept=web-design&run=j2-1': () => new Promise<Response>((done) => (answer = done)),
    })
    expect(await screen.findByRole('button', { name: /W1 Of now$/ })).toBeInTheDocument()
    act(() => go('/team/web-design?tab=plan&run=j2-1'))
    expect(await screen.findByRole('link', { name: /Back to now/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /W1 Of now$/ })).toBeNull()
    await act(async () => answer(errorEnvelope(500, 'internal', 'boom')))
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /W1 Of now$/ })).toBeNull()
  })
})

describe('nothing ran yet', () => {
  it.each([
    ['a run with no word in it', IDLE],
    ['a project that the engine has no run of', () => errorEnvelope(404, 'not_found', 'no such run')],
  ])('%s: the box asks what it should do first, and the views are off', async (_, state) => {
    mount('/team/web-design', served(state))
    expect(await screen.findByRole('heading', { name: 'What should sutra-pulse do first?' })).toBeInTheDocument()
    for (const t of await tabs()) expect(t).toHaveAttribute('aria-disabled', 'true')
  })

  it('a deleted project says so, and has no box to write in', async () => {
    unboot = bootServed({ archived: true, note: 'This project was deleted.' })
    mount('/team/web-design', served(IDLE))
    expect(await screen.findByText('This project was deleted.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})

describe('a project that is not there', () => {
  it('says so, leads to all projects, and reads no run', async () => {
    mount('/team/ghost', { 'GET /api/departments/ghost': () => errorEnvelope(404, 'not_found', 'No such team') })
    expect(await screen.findByText('There is no project called ghost')).toBeInTheDocument()
    expect(h!.calls().map((c) => c.url)).toEqual(['/api/departments/ghost'])
    fireEvent.click(screen.getByRole('link', { name: 'See all projects' }))
    expect(where).toBe('/work')
  })
  it('an id that cannot be a team is not asked for', async () => {
    mount('/team/prj_0123456789ab', {})
    expect(await screen.findByText('There is no project called prj_0123456789ab')).toBeInTheDocument()
    expect(h!.calls()).toEqual([])
  })
  it('one that cannot be read says so and is tried again', async () => {
    let no = true
    mount('/team/web-design', { ...served(IDLE), 'GET /api/departments/web-design': () => (no ? errorEnvelope(500, 'internal', 'boom') : new Response(JSON.stringify(DEPT), { headers: { 'Content-Type': 'application/json' } })) })
    const again = await screen.findByRole('button', { name: 'Try again' })
    no = false
    fireEvent.click(again)
    expect(await screen.findByRole('heading', { name: 'What should sutra-pulse do first?' })).toBeInTheDocument()
  })
  it('an unknown earlier run says so and leads back', async () => {
    mount('/team/web-design?run=j2-9', { ...served(IDLE), 'GET /api/state?dept=web-design&since=0&run=j2-9': () => errorEnvelope(404, 'not_found', 'no such run') })
    expect(await screen.findByText('That saved run could not be found')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Back to sutra-pulse' }))
    await waitFor(() => expect(where).toBe('/team/web-design'))
  })
})
