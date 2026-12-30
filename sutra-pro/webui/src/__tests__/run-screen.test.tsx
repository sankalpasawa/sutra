/** The page of a run as a whole: which views it has, what its address says, the one thing to do, and every way in which there is nothing to show. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TeamScreen } from '../screens/TeamScreen'
import fixture from '../test/fixtures/teamState.web-design.json'
import { SANDBOX_MAC } from '../test/fixtures/sandbox'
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

  it('one that stopped after its work was judged has a Result to read, and still opens on the Map', async () => {
    const audits = [{ cycle: 1, results: [{ criterion: 'It opens', verdict: 'PASS', pass: true, note: '' }, { criterion: 'It sends', verdict: 'NEEDS_REVISION', pass: false, note: 'No mail came' }] }]
    mount('/team/web-design', served({ ...fixture, status: 'waiting', outcome: 'Stopped: budget reached', page: 'website', audits }))
    expect((await tabs()).map((t) => t.textContent)).toEqual(['Map', 'Result', 'Plan', 'Files'])
    expect(screen.getByRole('tab', { name: 'Map' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(screen.getByRole('tab', { name: 'Result' }))
    expect(await screen.findByText('No mail came.')).toBeInTheDocument()
  })

  it('a page in a folder has its tab as soon as it is written', async () => {
    const page = { name: 'shop/index.html', label: 'shop/index.html', form: 'folder', file: 'shop/index.html' }
    mount('/team/web-design', { ...served({ ...fixture, status: 'running', page: '' }), 'GET /api/artifacts?dept=web-design': { deliverables: [page], records: [] } })
    expect(await screen.findByRole('tab', { name: 'Page' })).toBeInTheDocument()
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
    expect(screen.getByText('since it went on')).toBeInTheDocument()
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

describe('a run that has ended', () => {
  const TASK = 'tsk_0123456789ab', SETUP = { ready: false, providers: { claude: { label: 'Claude Code', installed: true, signed_in: false } } }
  const ended = (state: object, last_status: string): RouteTable => ({ ...served({ ...fixture, status: 'waiting', ...state }), 'GET /api/departments/web-design': { ...DEPT, last_status, last_task_id: TASK, live_task_id: null }, 'GET /api/connectors/setup?refresh=true': SETUP, 'GET /api/map?dept=web-design': { schema: 'map/1', nodes: [], edges: [], groups: [], workflows: [{ id: 'W-1', name: 'Part', status: 'done', checks: { passed: 1, run: 1 } }] } })
  const bar = async (): Promise<string[]> => {
    await tabs()
    return ['Go on', 'Open it', 'Continue'].flatMap((name) => screen.queryAllByRole('button', { name }).map((b) => `${name}${b.classList.contains('primary') ? ', blue' : ''}`))
  }

  it('one that you stopped while it asked something waits for nobody: it says that you stopped it, over the chat too, and can go on', async () => {
    mount('/team/web-design', ended({ paused: { kind: 'fact', msg: '7', questions: [{ question: 'Which colours?', options: [] }] }, outcome: 'Paused: the Chief of Staff is waiting' }, 'stopped'))
    expect(await screen.findByRole('heading', { level: 1, name: 'You stopped it.' })).toBeInTheDocument()
    expect(await bar()).toEqual(['Go on, blue'])
    expect(await screen.findByText('The work stopped')).toBeInTheDocument()
    expect(screen.queryByText('Needs you')).toBeNull()
  })

  it('one that you stopped before it had a plan is planned again, from what you asked for and answered, and never shows the page of an empty project on the way', async () => {
    const READY = { ready: true, providers: {} }, IDLE_STATE = { ...IDLE, status: 'idle' }
    let now: object = { ...fixture, status: 'waiting', paused: null, live: {}, outcome: 'Stopped: stopped on request' }, dept: object = { ...DEPT, last_status: 'stopped', last_task_id: TASK, live_task_id: null }
    const read = (): object => now
    mount('/team/web-design', { ...served(read), 'GET /api/state?dept=web-design&since=6': read, 'GET /api/departments/web-design': () => dept, 'GET /api/connectors/setup': READY, 'GET /api/connectors/setup?refresh=true': READY, 'GET /api/engine/sandbox': SANDBOX_MAC as unknown as object, [`POST /api/tasks/${TASK}/continue`]: () => ((now = IDLE_STATE), { id: TASK }) })
    expect(await screen.findByRole('heading', { level: 1, name: 'You stopped it.' })).toBeInTheDocument()
    expect(await screen.findByText(/^The plan was not finished\. It can be made again, from your request( and your answers)?\.$/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Go on' })).toBeNull()
    const seen: string[] = [], look = new MutationObserver(() => seen.push(document.querySelector('h1')?.textContent ?? ''))
    look.observe(document.body, { subtree: true, childList: true, characterData: true })
    fireEvent.click(screen.getByRole('button', { name: 'Plan again' }))
    await waitFor(() => expect(seen).toContain('Your request is with the team.'))
    dept = { ...DEPT, last_status: 'starting', last_task_id: TASK, live_task_id: TASK }
    look.disconnect()
    expect(seen.join()).not.toMatch(/do first|where it stopped/)
  })

  it('one that goes on keeps its plan and what happened on the page, under words that say so, until its new record is there', async () => {
    const READY = { ready: true, providers: {} }, STOPPED = { ...fixture, status: 'waiting', paused: null, live: {}, outcome: 'Stopped: stopped on request' }
    let now: object = STOPPED, dept: object = { ...DEPT, last_status: 'stopped', last_task_id: TASK, live_task_id: null }
    mount('/team/web-design?tab=plan', { ...ended({}, 'stopped'), [STATE]: () => now, 'GET /api/state?dept=web-design&since=6': () => ({ ...now, chat: [] }), 'GET /api/departments/web-design': () => dept, 'GET /api/connectors/setup': READY, 'GET /api/connectors/setup?refresh=true': READY, 'GET /api/engine/sandbox': SANDBOX_MAC as unknown as object,
      [`POST /api/tasks/${TASK}/continue`]: () => ((now = { ...IDLE, run_id: null }), (dept = { ...DEPT, last_status: 'starting', last_task_id: TASK, live_task_id: TASK }), { id: TASK }) })
    expect(await screen.findByRole('button', { name: /W1 Part$/ })).toBeInTheDocument()
    const seen: string[] = [], look = new MutationObserver(() => seen.push(`${document.querySelector('h1')?.textContent} ${screen.queryByRole('button', { name: /W1 Part$/ }) ? 'with' : 'without'} its plan`))
    look.observe(document.body, { subtree: true, childList: true, characterData: true })
    fireEvent.click(screen.getByRole('button', { name: 'Go on' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'It goes on from where it stopped.' })).toBeInTheDocument()
    expect(screen.getByText('The first builder is on its way.')).toBeInTheDocument()
    const reads = (): number => h!.calls().filter((c) => c.url.startsWith('/api/state')).length, had = reads()
    await waitFor(() => expect(reads()).toBeGreaterThan(had + 1), { timeout: 6000 }) // the empty record was read
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('It goes on from where it stopped.')
    now = { ...fixture, status: 'running', step: 6, live: {}, paused: null }
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).not.toHaveTextContent('It goes on from where it stopped.'), { timeout: 4000 })
    look.disconnect()
    expect(seen.filter((s) => /without its plan|Your request is with/.test(s))).toEqual([])
  }, 15_000)

  it.each([
    ['done_with_open_items', '', ['Go on']],
    ['done_with_open_items', '?tab=plan', ['Go on', 'Open it, blue']],
    ['done', '?tab=plan', ['Open it, blue']],
  ])('ended as %s, on "%s": what can be done with it', async (last, tab, buttons) => {
    mount(`/team/web-design${tab}`, ended({ outcome: 'Done with open items: a page' }, last))
    expect(await bar()).toEqual(buttons)
  })

  it('the two steps after a sign-out stand on the map of the whole as a card, and everywhere else as a bar', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1024)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(593)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const flows = ['W-1', 'W-2'].map((id) => ({ id, name: `Part ${id}`, status: 'done', atoms: 'closed', checks: { passed: 1, run: 1 }, reads: [], files: [], given: [] }))
    const routes = { ...ended({ error: 'Claude is not signed in', outcome: 'Stopped: Claude is not signed in' }, 'stopped'), 'GET /api/map?dept=web-design': { schema: 'map/1', nodes: [], edges: [], groups: [], workflows: flows } }
    mount('/team/web-design', routes)
    expect(await screen.findByRole('region', { name: 'To go on' })).toBeInTheDocument()
    expect(document.querySelectorAll('.run-note')).toHaveLength(0)
    for (const at of ['?tab=map&at=W-1', '?tab=map&at=W-1&through=1', '?tab=files']) {
      act(() => go(`/team/web-design${at}`))
      expect(await screen.findByText('To go on')).toBeInTheDocument()
      expect(document.querySelectorAll('.run-note'), at).toHaveLength(1)
      expect(screen.getAllByRole('button', { name: 'Continue' })).toHaveLength(1)
    }
    vi.restoreAllMocks()
  })

  it('the foot of the Map says the same number of files as the Files tab', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1024)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(593)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const wrote = (...files: string[]): object[] => files.map((path) => ({ path, size: 1, t: '' })), row = (file: string): object => ({ name: file, file, form: 'doc' })
    mount('/team/web-design', {
      ...ended({ docset_files: [{ kind: 'prd', md: 'site/prd.md', label: 'Requirements' }] }, 'stopped'),
      'GET /api/map?dept=web-design': { schema: 'map/1', nodes: [], edges: [], groups: [], workflows: [{ id: 'W-1', name: 'Part', status: 'done', checks: { passed: 1, run: 1 }, files: wrote('a.py', 'site/prd.md') }, { id: 'W-2', name: 'Other', status: 'done', checks: { passed: 1, run: 1 }, files: wrote('a.py', 'b.py') }] },
      // the engine lists a file that no workflow names, a file twice on Windows, and a paper among its records
      'GET /api/artifacts?dept=web-design': { deliverables: [row('a.py'), row('extra/c.md'), row('extra\\c.md'), row('site/v1.html')], records: [row('site/prd.md'), row('goal.json')] },
    })
    const foot = await screen.findByRole('button', { name: /3 files/ })
    fireEvent.click(foot)
    const head = await screen.findByText('Made by the team')
    expect(head.parentElement).toHaveTextContent('Made by the team3')
    vi.restoreAllMocks()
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

describe('an answer to the messages that wait', () => {
  const ASKED = { message_id: 41, session_id: 'cs_27a6fc733411', kind: 'question', dept_id: 'web-design', dept_name: 'sutra-pulse', text: 'Send it for real now?\nOption 1: Yes, send them\nOption 2: No, don\'t send', options: ['Yes, send them', "No, don't send"], asked_at: '2026-12-01T09:00:00Z', waiting_s: 5 }
  const waits = { ...fixture, status: 'waiting', outcome: 'Paused', paused: { kind: 'send_approval', msg: 'Send it?', label: '', workflow: 'W-2', questions: [] } }
  const SENDS = JSON.stringify({ type: 'real_data_dry_run', id: 'rr-1', workflow: 'W-2', preview: [{ via: 'Slack', to: 'Ann', count: 1 }] })
  const answer = 'POST /api/chats/cs_27a6fc733411/messages'
  const h1 = (): string => screen.getByRole('heading', { level: 1 }).textContent ?? ''
  const open = async (taken: () => Response): Promise<{ asks: object[] }> => {
    const now = { asks: [ASKED] as object[] }
    mount('/team/web-design', {
      ...served(waits), 'GET /api/departments/web-design': { ...DEPT, session_id: 'cs_27a6fc733411', last_status: 'running', live_task_id: 'tsk_0123456789ab' },
      'GET /api/needs-you': () => now.asks, 'GET /api/artifact?name=receipts.jsonl&dept=web-design': () => new Response(SENDS), [answer]: () => ((now.asks = taken().ok ? [] : now.asks), taken()),
    })
    await waitFor(() => expect(h1()).toBe('1 message is ready to go out.'))
    fireEvent.click(await screen.findByRole('radio', { name: /No, don't send/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Answer' }))
    return now
  }

  it('is in the headline as soon as the team has it, and stays when the record that comes next still asks', async () => {
    await open(() => new Response('{}', { status: 200 }))
    await waitFor(() => expect(h1()).toBe('You said no. Nothing is sent.'))
    const reads = (): number => h!.calls().filter((c) => c.url.startsWith('/api/state')).length, had = reads()
    await waitFor(() => expect(reads()).toBeGreaterThan(had), { timeout: 4000 })
    expect(h1()).toBe('You said no. Nothing is sent.')
    expect(screen.queryByText(/Nothing goes out before you say yes/)).toBeNull()
  })

  it('that was refused changes nothing', async () => {
    await open(() => errorEnvelope(500, 'internal', 'boom'))
    expect(await screen.findAllByRole('alert')).not.toHaveLength(0)
    expect(h1()).toBe('1 message is ready to go out.')
  })
})

describe('a request that was taken', () => {
  const TASK = 'tsk_0123456789ab', none = (): Response => errorEnvelope(404, 'not_found', 'no such run')
  const dept = (last_status: string, more: object = {}): object => ({ ...DEPT, session_id: 'cs_27a6fc733411', last_status, last_task_id: TASK, live_task_id: ['starting', 'running'].includes(last_status) ? TASK : null, ...more })
  const asked = (last_status: string, more: object = {}): RouteTable => ({ ...served(none), 'GET /api/map?dept=web-design': none, 'GET /api/departments/web-design': dept(last_status, more) })
  afterEach(() => vi.useRealTimers())

  it.each([
    ['starting', 'Starting', 'Your request is with the team.'],
    ['running', 'Starting', 'Your request is with the team.'],
    ['queued', 'Waits', 'It waits for its turn.'],
    ['blocked', 'Waits', 'It waits for the work before it.'],
  ])('its task is %s and has written nothing: the page says so, asks for nothing again, and it can be stopped', async (last, word, h1) => {
    mount('/team/web-design', asked(last))
    expect(await screen.findByRole('heading', { level: 1, name: h1 })).toBeInTheDocument()
    expect(screen.getByText(word)).toBeInTheDocument()
    expect(screen.queryByText('Not started')).toBeNull()
    expect(screen.queryByText('What should sutra-pulse do first?')).toBeNull()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeEnabled()
    expect(await screen.findByRole('switch', { name: 'Decide for me' })).toBeInTheDocument() // its chat, which holds the words
    // nobody plans yet, and nothing has happened that a list could show
    expect(screen.queryByText('Plans the work: splits your request into workflows')).toBeNull()
    expect(screen.getByText('What the team does stands here.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'All activity' })).toBeNull()
  })

  it('what holds it back stands under the sentence', async () => {
    const spend = { window: 'calendar_month', limit: 25, spent: 25.4, pct: 1.02, level: 'over' }
    mount('/team/web-design', { ...asked('queued'), 'GET /api/limits': { spend, guard: { on: true, level: 'ok', holding: false, line: '' }, limits: { monthly_usd: 25 } }, 'GET /api/usage/limits': { spend } })
    expect(await screen.findByRole('heading', { level: 1, name: 'It waits: the limit of this month is used up.' })).toBeInTheDocument()
    expect(await screen.findByText('New work waits: $25 of $25 are used this month.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open the limits' })).toHaveAttribute('href', expect.stringContaining('/settings?group=usage'))
  })

  it('it is looked at every two seconds: its turn comes, it begins, and the page goes on with the run', async () => {
    vi.useFakeTimers()
    let now = 'queued', record: () => object = none
    mount('/team/web-design', { ...asked('queued'), 'GET /api/departments/web-design': () => dept(now), [STATE]: () => record() })
    const h1 = (): string => screen.getByRole('heading', { level: 1 }).textContent ?? ''
    await act(() => vi.advanceTimersByTimeAsync(100))
    expect(h1()).toBe('It waits for its turn.')
    now = 'starting'
    await act(() => vi.advanceTimersByTimeAsync(2100))
    expect(h1()).toBe('Your request is with the team.')
    now = 'running'
    record = () => ({ ...fixture, status: 'running', step: 1, live: {}, paused: null })
    await act(() => vi.advanceTimersByTimeAsync(2100))
    expect(h1()).toBe('Reading your request.')
    expect(screen.getByText('Working')).toBeInTheDocument()
  })

  it('a new one over a run that ended leaves that run in sight, without a clock that goes on', async () => {
    const flows = [{ id: 'W-1', name: 'Part', status: 'done', atoms: 'closed', checks: { passed: 1, run: 1 }, reads: [], files: [], given: [] }]
    mount('/team/web-design?tab=plan', { ...served(DONE), 'GET /api/departments/web-design': dept('queued'), 'GET /api/map?dept=web-design': { schema: 'map/1', nodes: [], edges: [], groups: [], workflows: flows } })
    expect(await screen.findByRole('heading', { level: 1, name: 'It waits for its turn.' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /W1 Part$/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Go on' })).toBeNull()
    expect(await screen.findByText('Nothing needs you')).toBeInTheDocument() // the word under the Chief of Staff is of now
    expect(screen.queryByText('The work is done')).toBeNull()
  })

  it('one that broke off before it wrote anything leaves its chat beside the box', async () => {
    mount('/team/web-design', asked('crashed'))
    expect(await screen.findByRole('heading', { name: 'What should sutra-pulse do first?' })).toBeInTheDocument()
    expect(await screen.findByRole('switch', { name: 'Decide for me' })).toBeInTheDocument()
  })
})

describe('a team that works for a project of several teams', () => {
  it('leads to that project, and goes on from there', async () => {
    mount('/team/web-design', {
      ...served({ ...fixture, status: 'waiting', outcome: 'Stopped: stopped on request', paused: null }), 'GET /api/projects': [{ id: 'prj_0123456789ab', title: 'Cafe site', status: 'failed', teams: 3 }],
      'GET /api/departments/web-design': { ...DEPT, last_status: 'stopped', last_task_id: 'tsk_0123456789ab', live_task_id: null, project_id: 'prj_0123456789ab' },
    })
    expect(await screen.findByRole('link', { name: 'Cafe site' })).toHaveAttribute('href', '/project/prj_0123456789ab')
    expect(screen.queryByRole('button', { name: 'Go on' })).toBeNull()
    fireEvent.click(screen.getByRole('link', { name: 'Go on in its project' }))
    expect(where).toBe('/project/prj_0123456789ab')
  })
})

describe('what the page does with its address and its size', () => {
  it('Back leads to the tab that you came from', async () => {
    mount('/team/web-design?tab=plan', served(DONE))
    fireEvent.click((await tabs()).find((t) => t.textContent === 'Files')!)
    expect(where).toBe('/team/web-design?tab=files')
    act(() => go(-1 as unknown as string))
    expect(where).toBe('/team/web-design?tab=plan')
  })

  it('in a small window a run that waits for you leads to its question', async () => {
    const was = window.matchMedia
    window.matchMedia = ((query: string) => ({ matches: !query.includes('1180'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia
    try {
      mount('/team/web-design?tab=plan', served({ ...fixture, status: 'waiting', outcome: 'Paused', paused: { kind: 'fact', msg: '7', questions: [{ question: 'Which colours?', options: [] }] } }))
      fireEvent.click(await screen.findByRole('button', { name: 'Answer' }))
      expect(where).toBe('/team/web-design?tab=plan&side=chat')
      expect(screen.queryByRole('button', { name: 'Answer' })).toBeNull()
    } finally {
      window.matchMedia = was
    }
  })

  it('a screen reader hears that the run asks something or is ready, once, and not every step of a builder', async () => {
    vi.useFakeTimers()
    const at = (live: object, more: object = {}): object => ({ ...fixture, status: 'running', step: 6, paused: null, outcome: '', live, ...more })
    let state = at({ 'W-1': { call: 1, since: 1, step: 6, tool: 'Writing a.ts', tools: 1 } })
    mount('/team/web-design?tab=plan', { ...served(DONE), [STATE]: () => state, 'GET /api/state?dept=web-design&since=6': () => ({ ...state, chat: [] }) })
    await act(() => vi.advanceTimersByTimeAsync(100))
    const heard = (): string => document.querySelector('.run-hl [role="status"]')!.textContent ?? ''
    expect(heard()).toBe('')
    state = at({})
    await act(() => vi.advanceTimersByTimeAsync(2100))
    expect(heard()).toBe('')
    state = at({}, { status: 'waiting', outcome: 'Done' })
    await act(() => vi.advanceTimersByTimeAsync(2100))
    expect(heard()).toBe('sutra-pulse is ready.')
    vi.useRealTimers()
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
