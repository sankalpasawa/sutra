import type { ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { TEAM_NEIGHBOURS } from '../test/fixtures/teamNeighbours'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'
import { COUNTS } from '../test/stripKit'
import { TeamScreen } from '../screens/TeamScreen'

// The two heavy neighbours are replaced IN THIS TEST ONLY: they record what the team page hands them.
vi.mock('../components/session/AgentSession', () => ({
  AgentSession: (p: { deptId?: string; agent?: string; variant?: string; runId?: string }) => (
    <div data-testid="agent-session" data-dept={p.deptId ?? ''} data-agent={p.agent ?? ''} data-variant={p.variant ?? ''} data-run={p.runId ?? ''} />
  ),
}))
vi.mock('../components/chat/LiveChat', () => ({
  LiveChat: (p: { sid?: string; variant?: string; who?: string; deptId?: string; children?: ReactNode }) => (
    <div data-testid="live-chat" data-sid={p.sid ?? ''} data-variant={p.variant ?? ''} data-who={p.who ?? ''} data-dept={p.deptId ?? ''}>
      {p.children}
    </div>
  ),
}))

const SID = 'cs_27a6fc733411'
const TASK = 'tsk_0123456789ab'
const DEPT = { id: 'web-design', name: 'sutra-pulse', purpose: '', node_status: 'running', session_id: SID, live_task_id: TASK }
const DEPT_URL = 'GET /api/departments/web-design'
const STATE = 'GET /api/state?dept=web-design&since=0'
const ARTS = 'GET /api/artifacts?dept=web-design'
const EMPTY_ARTS = { deliverables: [], records: [] }
const READS = { ...TEAM_NEIGHBOURS, [DEPT_URL]: DEPT, [STATE]: fixture, [ARTS]: EMPTY_ARTS }
// the run's counts (D578): the panel of a function reads them, the panel of anyone else does not
const COUNTERS = 'GET /api/agent-counters?dept=web-design'
const SETTINGS = 'POST /api/settings?dept=web-design'
const RESET = 'POST /api/reset?dept=web-design'
const STOP = `POST /api/tasks/${TASK}/stop`

let h: Harness | null = null
const confirm = vi.fn<(message?: string) => boolean>()
beforeEach(() => {
  document.documentElement.removeAttribute('data-avatars')
})
afterEach(() => {
  cleanup()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
  vi.unstubAllGlobals()
  confirm.mockReset()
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
      </Routes>
    </MemoryRouter>,
  )
}
const posts = () => h!.calls().filter((c) => c.method === 'POST')
const heading = () => screen.findByRole('heading', { level: 1, name: 'Take the decisions for me' })

describe('Decide for me', () => {
  it('a click sends POST /api/settings?dept=web-design {"decide_for_me":false} with the token, and the engine answer wins', async () => {
    let sent: { token: string | null; body: string } | null = null
    h = routeFetch({
      ...READS,
      // the engine says the switch is STILL on: its word beats the click
      [SETTINGS]: (init) => {
        sent = { token: new Headers(init.headers).get('X-Sutra-Token'), body: String(init.body) }
        return { ok: true, decide_for_me: true }
      },
    })
    mount()
    await heading()
    const sw = screen.getByRole('switch', { name: 'Decide for me' })
    expect(sw).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(sw)
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()).toEqual([{ method: 'POST', url: '/api/settings?dept=web-design', body: { decide_for_me: false } }])
    expect(sent!.body).toBe('{"decide_for_me":false}')
    expect(sent!.token).toBeTruthy()
    await waitFor(() => expect(screen.getByText('Decide for me is on: the team answers its own questions.')).toBeInTheDocument())
    expect(sw).toHaveAttribute('aria-checked', 'true')
  })

  it('the engine says off: the switch is off', async () => {
    h = routeFetch({ ...READS, [SETTINGS]: { ok: true, decide_for_me: false } })
    mount()
    await heading()
    const sw = screen.getByRole('switch', { name: 'Decide for me' })
    fireEvent.click(sw)
    await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'false'))
    expect(screen.getByText('Decide for me is off: questions come to you.')).toBeInTheDocument()
  })

  it('a refused change puts the switch back and says why', async () => {
    h = routeFetch({ ...READS, [SETTINGS]: () => errorEnvelope(500, 'boom', 'boom') })
    mount()
    await heading()
    const sw = screen.getByRole('switch', { name: 'Decide for me' })
    fireEvent.click(sw)
    expect(await screen.findByText('The setting did not change. Try again.')).toBeInTheDocument()
    expect(sw).toHaveAttribute('aria-checked', 'true')
  })
})

describe('Continue from where it stopped (D699)', () => {
  const STOPPED = { ...DEPT, node_status: 'idle', live_task_id: null, last_status: 'stopped', last_task_id: TASK }
  const CONTINUE = `POST /api/tasks/${TASK}/continue`
  const button = () => screen.queryByRole('button', { name: 'Continue from where it stopped' })

  it('a stopped run shows it; a click posts POST /api/tasks/<task>/continue {} and says so', async () => {
    h = routeFetch({ ...READS, [DEPT_URL]: STOPPED, [STATE]: { ...fixture, status: 'waiting' }, [CONTINUE]: { id: 'tsk_0123456789ac' } })
    mount()
    await heading()
    fireEvent.click(await screen.findByRole('button', { name: 'Continue from where it stopped' }))
    await waitFor(() => expect(posts()).toEqual([{ method: 'POST', url: `/api/tasks/${TASK}/continue`, body: {} }]))
    expect(await screen.findByText('Continuing from where it stopped.')).toBeInTheDocument()
  })

  it('a running team, or one whose last run finished well, shows none', async () => {
    h = routeFetch(READS)
    mount()
    await heading()
    expect(button()).toBeNull()
    cleanup()
    h.restore()
    h = routeFetch({ ...READS, [DEPT_URL]: { ...STOPPED, last_status: 'done' }, [STATE]: { ...fixture, status: 'waiting' } })
    mount()
    await heading()
    expect(button()).toBeNull()
  })
})

describe('the "..." menu', () => {
  const open = async () => {
    await heading()
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    return screen.findByRole('menu', { name: 'More actions' })
  }

  it('Stop posts POST /api/tasks/tsk_0123456789ab/stop {} while the run is running', async () => {
    h = routeFetch({ ...READS, [STOP]: { id: TASK } })
    mount()
    const menu = await open()
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Stop' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()).toEqual([{ method: 'POST', url: `/api/tasks/${TASK}/stop`, body: {} }])
    expect(await screen.findByText('Stopping. The team will stop in a moment.')).toBeInTheDocument()
  })

  it('has no Stop when the live task is not a task id (a run id is not one)', async () => {
    h = routeFetch({ ...READS, [DEPT_URL]: { ...DEPT, live_task_id: 'j2-20261201-090000-0001' } })
    mount()
    const menu = await open()
    expect(within(menu).queryByRole('menuitem', { name: 'Stop' })).not.toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: 'Start over' })).toBeInTheDocument()
    expect(posts()).toEqual([])
  })

  it('has no Stop when the run is not running', async () => {
    h = routeFetch({ ...READS, [STATE]: { ...fixture, status: 'waiting' } })
    mount()
    const menu = await open()
    expect(within(menu).queryByRole('menuitem', { name: 'Stop' })).not.toBeInTheDocument()
  })

  it('Start over asks first; "no" sends nothing, "yes" sends POST /api/reset?dept=web-design', async () => {
    h = routeFetch({ ...READS, [RESET]: { ok: true } })
    vi.stubGlobal('confirm', confirm)
    confirm.mockReturnValue(false)
    mount()
    let menu = await open()
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Start over' }))
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(posts()).toEqual([])

    confirm.mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    menu = await screen.findByRole('menu', { name: 'More actions' })
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Start over' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()).toEqual([{ method: 'POST', url: '/api/reset?dept=web-design' }])
  })

  it('Start over refused with 409 says "A run is going on."', async () => {
    h = routeFetch({ ...READS, [RESET]: () => errorEnvelope(409, 'busy', 'busy') })
    vi.stubGlobal('confirm', confirm)
    confirm.mockReturnValue(true)
    mount()
    const menu = await open()
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Start over' }))
    expect(await screen.findByText('A run is going on.')).toBeInTheDocument()
  })
})

describe('the right-hand panel', () => {
  it('a click on Asha opens her Claude session: AgentSession for web-design, agent identity, panel density', async () => {
    h = routeFetch({ ...READS, [COUNTERS]: COUNTS })
    mount()
    await heading()
    expect(screen.queryByTestId('agent-session')).not.toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('region', { name: 'Your team' })).getByRole('button', { name: /^Asha/ }))
    const s = await screen.findByTestId('agent-session')
    expect(s).toHaveAttribute('data-dept', 'web-design')
    expect(s).toHaveAttribute('data-agent', 'identity')
    expect(s).toHaveAttribute('data-variant', 'panel')
    expect(where()).toBe('/team/web-design?agent=asha')
    expect(screen.getByText('Talks to you, writes down what you want and keeps the team on track')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Message Asha' })).toBeInTheDocument()
  })

  it('Asha’s panel shows what Identity did in this run, counted from the run’s files: charter items, questions to you, conflicts decided', async () => {
    h = routeFetch({ ...READS, [COUNTERS]: COUNTS })
    mount()
    await heading()
    fireEvent.click(within(screen.getByRole('region', { name: 'Your team' })).getByRole('button', { name: /^Asha/ }))
    const facts = await waitFor(() => {
      const el = document.querySelector('.team-ap-facts')
      expect(el).not.toBeNull()
      return el as HTMLElement
    })
    expect(Array.from(facts.querySelectorAll('.agf-row')).map((r) => r.textContent)).toEqual(['Charter items12', 'Questions to you1', 'Conflicts decided0'])
    expect(h.calls().filter((c) => c.url.startsWith('/api/agent-counters'))).toEqual([{ method: 'GET', url: '/api/agent-counters?dept=web-design' }])
  })

  it('draws no count the run’s files do not hold, and no facts at all when none is held', async () => {
    h = routeFetch({
      ...READS,
      [COUNTERS]: { ...COUNTS, identity: { charter_items: 12, questions: null, conflicts_decided: null } },
    })
    mount()
    await heading()
    fireEvent.click(within(screen.getByRole('region', { name: 'Your team' })).getByRole('button', { name: /^Asha/ }))
    await waitFor(() => expect(document.querySelector('.team-ap-facts')).not.toBeNull())
    expect(Array.from(document.querySelectorAll('.team-ap-facts .agf-row')).map((r) => r.textContent)).toEqual(['Charter items12'])
    cleanup()
    h.restore()
    h = routeFetch({ ...READS, [COUNTERS]: { identity: {}, adaptation: {}, audit: {} } })
    mount()
    await heading()
    fireEvent.click(within(screen.getByRole('region', { name: 'Your team' })).getByRole('button', { name: /^Asha/ }))
    await screen.findByTestId('agent-session')
    await waitFor(() => expect(h!.calls().some((c) => c.url === '/api/agent-counters?dept=web-design')).toBe(true))
    expect(document.querySelector('.team-ap-facts')).toBeNull()
  })

  it('a person who has no part yet says so and mounts no session', async () => {
    h = routeFetch(READS)
    mount()
    await heading()
    fireEvent.click(within(screen.getByRole('region', { name: 'Your team' })).getByRole('button', { name: /^Mira/ }))
    expect(await screen.findByText('Mira has not started yet.')).toBeInTheDocument()
    expect(screen.queryByTestId('agent-session')).not.toBeInTheDocument()
  })

  it('a maker opens the workflow of their part', async () => {
    const part = { sec: 's1', name: 'Hero copy', person: 'mira', st: 'doing', doc: '', kind: 'writer', workflows: ['W-3'], fixes: [], fixing: false }
    h = routeFetch({ ...READS, [STATE]: { ...fixture, studio: { ...fixture.studio, parts: [part], total: 1, done: 0 } } })
    mount()
    await heading()
    fireEvent.click(within(screen.getByRole('region', { name: 'Your team' })).getByRole('button', { name: /^Mira/ }))
    const s = await screen.findByTestId('agent-session')
    expect(s).toHaveAttribute('data-agent', 'W-3')
    expect(s).toHaveAttribute('data-dept', 'web-design')
    // a step has no counts: the page asks for none (an unmatched URL would fail this test)
    expect(h.calls().some((c) => c.url.startsWith('/api/agent-counters'))).toBe(false)
  })

  it('?agent=adaptation opens that agent when the page loads, and the close button clears it', async () => {
    h = routeFetch({ ...READS, [COUNTERS]: COUNTS })
    mount('/team/web-design?agent=adaptation')
    const s = await screen.findByTestId('agent-session')
    expect(s).toHaveAttribute('data-agent', 'adaptation')
    expect(s).toHaveAttribute('data-dept', 'web-design')
    expect(screen.getByRole('heading', { name: 'Planner' })).toBeInTheDocument()
    await waitFor(() => expect(Array.from(document.querySelectorAll('.team-ap-facts .agf-row')).map((r) => r.textContent)).toEqual(['Workflows planned11', 'Fixes proposed2', 'Assumptions3']))
    fireEvent.click(screen.getByRole('button', { name: 'Close this panel' }))
    expect(screen.queryByTestId('agent-session')).not.toBeInTheDocument()
    expect(where()).toBe('/team/web-design')
  })

  it('?chat=1 opens Asha\'s chat on the team\'s own session (DepartmentOut.session_id)', async () => {
    h = routeFetch({ ...READS, 'GET /api/needs-you': [] })
    mount('/team/web-design?chat=1')
    const c = await screen.findByTestId('live-chat')
    expect(c).toHaveAttribute('data-sid', SID)
    expect(c).toHaveAttribute('data-variant', 'team')
    expect(c).toHaveAttribute('data-who', 'Asha')
    expect(c).toHaveAttribute('data-dept', 'web-design')
  })

  it('"Chat with Asha" and "Message Asha" open the chat and write ?chat=1', async () => {
    h = routeFetch({ ...READS, 'GET /api/needs-you': [], [COUNTERS]: COUNTS })
    mount()
    await heading()
    fireEvent.click(screen.getByRole('button', { name: 'Chat with Asha' }))
    expect(await screen.findByTestId('live-chat')).toHaveAttribute('data-sid', SID)
    expect(where()).toBe('/team/web-design?chat=1')
    fireEvent.click(screen.getByRole('button', { name: 'Chat with Asha' }))
    expect(screen.queryByTestId('live-chat')).not.toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('region', { name: 'Your team' })).getByRole('button', { name: /^Asha/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Message Asha' }))
    expect(await screen.findByTestId('live-chat')).toBeInTheDocument()
    expect(where()).toBe('/team/web-design?chat=1')
  })

  it('a team with no chat session says so instead of opening a chat on nothing', async () => {
    h = routeFetch({ ...READS, [DEPT_URL]: { ...DEPT, session_id: null } })
    mount('/team/web-design?chat=1')
    expect(await screen.findByText(/Asha has no chat with this team yet/)).toBeInTheDocument()
    expect(screen.queryByTestId('live-chat')).not.toBeInTheDocument()
  })
})

describe('Asha\'s questions at the end of her chat', () => {
  const ROW = (over: object) => ({
    message_id: 41,
    session_id: 'cs_ask000000001',
    kind: 'question',
    dept_id: 'web-design',
    dept_name: 'sutra-pulse',
    text: 'Which colour should the site lean on?',
    options: ['Blue', 'Green'],
    asked_at: '2026-12-01T09:00:00Z',
    waiting_s: 120,
    stale: false,
    ...over,
  })

  it('shows only this team\'s question; an option answers with POST /api/chats/<sid>/messages {text:"Option 2"}', async () => {
    h = routeFetch({
      ...READS,
      'GET /api/needs-you': [ROW({}), ROW({ message_id: 42, session_id: 'cs_other0000001', dept_id: 'other-team', text: 'Not yours' })],
      'POST /api/chats/cs_ask000000001/messages': { id: 1 },
    })
    mount('/team/web-design?chat=1')
    const chat = await screen.findByTestId('live-chat')
    expect(await within(chat).findByText('Which colour should the site lean on?')).toBeInTheDocument()
    expect(screen.queryByText('Not yours')).not.toBeInTheDocument()
    fireEvent.click(within(chat).getByRole('button', { name: 'Green' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()).toEqual([{ method: 'POST', url: '/api/chats/cs_ask000000001/messages', body: { text: 'Option 2' } }])
    expect(await within(chat).findByText('Answer sent. The team is picking it up.')).toBeInTheDocument()
  })

  it('the owner\'s own words go to the same chat', async () => {
    h = routeFetch({
      ...READS,
      'GET /api/needs-you': [ROW({ options: [] })],
      'POST /api/chats/cs_ask000000001/messages': { id: 2 },
    })
    mount('/team/web-design?chat=1')
    const chat = await screen.findByTestId('live-chat')
    fireEvent.change(await within(chat).findByLabelText('Your answer'), { target: { value: 'Warm yellow' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()).toEqual([{ method: 'POST', url: '/api/chats/cs_ask000000001/messages', body: { text: 'Warm yellow' } }])
  })
})
