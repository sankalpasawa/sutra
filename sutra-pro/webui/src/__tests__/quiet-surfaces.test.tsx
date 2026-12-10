import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { quietNodeView } from '../api/node'
import type { NodeView } from '../api/node'
import { boxTeam, quietWire, runningTeams } from '../api/graph'
import { applyQuiet } from '../api/orgTeams'
import type { TeamRow } from '../api/orgTeams'
import { mapStory } from '../api/agentStory'
import { QUIET_REFRESH_MS, useTeamQuiet } from '../hooks/useTeamQuiet'
import { functionCards } from '../screens/project/agentFacts'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { startReads } from '../test/startKit'
import { FIVE, fnRow, QUIET_STATE } from '../test/stripKit'

/* D621: every surface that said "Being made" or "running" from the stored graph state says Waiting when the engine says nothing is active (`quiet.seconds` of
 * GET /api/state?dept=, the one verdict D611 gave the project header and the step cards): the sidebar dot, the Start picker, the Agent Org cards and their function
 * chips, the workflow graph and the node drawer, the five function cards. The verdict is read ONCE for a team however many surfaces ask (no request per surface, no
 * request per row) and nothing here decides it: no word list, no threshold of our own. */

const TWO_H = 2 * 3600 + 3 * 60
const STATE_URL = (dept: string): string => `GET /api/state?dept=${dept}&since=1000000000`
const QUIET = { ...QUIET_STATE, status: 'running', quiet: { seconds: TWO_H } }
const ACTIVE = { ...QUIET_STATE, status: 'running' }

const fnChip = (fn: string, status: string) => ({ id: `pulse.${fn}`, fn, status, chat_session_id: null })
const dept = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id, name, purpose: '', node_status: 'idle', live_task_id: null, last_status: null, session_id: null, functions: [], ...over,
})
const PULSE = dept('pulse', 'Pulse', {
  node_status: 'running',
  live_task_id: 'tsk_000000000001',
  functions: [fnChip('identity', 'running'), fnChip('adaptation', 'waiting'), fnChip('audit', 'filed')],
})
const OPS = dept('ops', 'Ops')

let net: Harness | undefined
afterEach(() => {
  cleanup()
  const missed = net?.unmatched() ?? []
  net?.restore()
  net = undefined
  expect(missed).toEqual([])
})
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
const stateCalls = (): string[] => net!.calls().map((c) => c.url).filter((u) => u.startsWith('/api/state'))

describe('applyQuiet: the one rule for a row', () => {
  const row = (over: Partial<TeamRow> = {}): TeamRow => ({ id: 'pulse', name: 'Pulse', tone: 'making', word: 'Being made', sessionId: null, purpose: '', functions: [], ...over })
  const fn = (status: 'running' | 'waiting' | 'filed', word: string) => ({ fn: 'identity' as const, who: 'Asha', tone: 'making' as const, word, status })

  it('only a function the engine reports running says Waiting (the others keep their word), and its dot stands still', () => {
    const out = applyQuiet([row({ functions: [fn('running', 'Working'), fn('waiting', 'Waiting its turn'), fn('filed', 'Done')] })], { pulse: 90 })[0]
    expect(out.word).toBe('Waiting')
    expect(out.functions.map((f) => [f.word, f.still ?? false])).toEqual([['Waiting', true], ['Waiting its turn', false], ['Done', false]])
  })

  it('a chip is decided by the status the engine sent, never by its words', () => {
    const odd = applyQuiet([row({ functions: [fn('running', 'Humming along')] })], { pulse: 5 })[0]
    expect(odd.functions[0].word).toBe('Waiting')
    const untouched = applyQuiet([row({ functions: [{ fn: 'identity', who: 'Asha', tone: 'making', word: 'Working' }] })], { pulse: 5 })[0]
    expect(untouched.functions[0].word).toBe('Working')
  })

  it('returns the very list it was given when no verdict applies, so every surface still shares one array', () => {
    const rows = [row(), row({ id: 'ops', tone: 'idle', word: 'Not started yet' })]
    expect(applyQuiet(rows, {})).toBe(rows)
    expect(applyQuiet(rows, { pulse: null, ops: 30 })).toBe(rows)
  })

  it('0 seconds is a verdict (a sub-second silent time), not a missing one', () => {
    expect(applyQuiet([row()], { pulse: 0 })[0].word).toBe('Waiting')
  })
})

describe('the sidebar dot, the Agent Org cards and their function chips share ONE read', () => {
  async function mount(state: object): Promise<void> {
    net = routeFetch({
      'GET /api/departments': [PULSE, OPS],
      'GET /api/needs-you': [],
      'GET /api/sections': { version: 2, sections: [], archived_teams: [] },
      'GET /api/projects': [],
      [STATE_URL('pulse')]: state,
    })
    const { Sidebar } = await import('../components/shell/Sidebar')
    const { TeamCards } = await import('../components/org/TeamCards')
    render(
      <MemoryRouter>
        <Sidebar />
        <TeamCards />
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'All projects' }))
    await screen.findByText('Ops', { selector: '.projrow .label' })
  }
  const sidebarDot = (name: string): HTMLElement => screen.getByText(name, { selector: '.projrow .label' }).parentElement!.querySelector('.dot') as HTMLElement
  const card = (id: string): HTMLElement => document.querySelector(`.orgcard[data-dept="${id}"]`) as HTMLElement

  it('a team being made whose run is quiet: Waiting and a still ring in the sidebar and on the card, the running chip too, one request in all', async () => {
    await mount(QUIET)
    await waitFor(() => expect(sidebarDot('Pulse')).toHaveAttribute('aria-label', 'Waiting'))
    expect(sidebarDot('Pulse').className).toBe('dot making still')
    await waitFor(() => expect(card('pulse').querySelector('.orgstate')).toHaveTextContent('Waiting'))
    expect(card('pulse').querySelector('.orgstate .dot')!.className).toContain('still')
    const chips = Array.from(card('pulse').querySelectorAll('.orgagent')).map((c) => [c.textContent, c.querySelector('.dot')!.className])
    expect(chips).toEqual([
      ['Asha, talks to youWaiting', 'dot making small still'],
      ['Planner, plans the workWaiting its turn', 'dot making small'],
      ['Nora, checks the workDone', 'dot done small'],
    ])
    expect(sidebarDot('Ops')).toHaveAttribute('aria-label', 'Not started yet')   // a team at rest is neither asked about nor changed
    expect(stateCalls()).toEqual(['/api/state?dept=pulse&since=1000000000'])     // the sidebar and the cards asked the same question once
  })

  it('the same team with something active keeps "Being made" and its spinning ring', async () => {
    await mount(ACTIVE)
    await waitFor(() => expect(stateCalls()).toHaveLength(1))
    expect(sidebarDot('Pulse')).toHaveAttribute('aria-label', 'Being made')
    expect(sidebarDot('Pulse').className).toBe('dot making')
    expect(card('pulse').querySelector('.orgstate')).toHaveTextContent('Being made')
    expect(card('pulse').querySelector('.orgagent .dot')!.className).toBe('dot making small')
  })
})

describe('the Start picker', () => {
  it('a team being made whose run is quiet has the still ring and says Waiting as its description', async () => {
    net = routeFetch(startReads({ 'GET /api/departments': [PULSE, OPS], [STATE_URL('pulse')]: QUIET, 'GET /api/engine/settings?dept=pulse': { output_types: [], effective: { output: 'auto', usd_budget: 20 }, next_run: { output: 'auto' } } }))
    const { StartScreen } = await import('../screens/StartScreen')
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: /pick a project/i }))
    const menu = await screen.findByRole('menu', { name: /where this goes/i })
    const pulse = within(menu).getByRole('menuitemradio', { name: /pulse/i })
    await waitFor(() => expect(pulse).toHaveAttribute('aria-description', 'Waiting'))
    expect(pulse.querySelector('.dot')!.className).toBe('dot making still')
    expect(within(menu).getByRole('menuitemradio', { name: /ops/i })).toHaveAttribute('aria-description', 'Not started yet')
  })
})

describe('the workflow graph', () => {
  const wire = (over: Array<Record<string, unknown>> = []) => ({
    nodes: [
      { id: 'root', kind: 'root', label: 'Sutra Pro', status: 'idle' },
      { id: 'pulse', kind: 'department', label: 'Pulse', status: 'running', dept_id: 'pulse' },
      { id: 'pulse.identity', kind: 'function', label: 'Identity', status: 'running', dept_id: 'pulse', fn: 'identity' },
      { id: 'pulse.step1', kind: 'step', label: 'Write copy', status: 'running', dept_id: 'pulse' },
      { id: 'web', kind: 'department', label: 'Web', status: 'running', dept_id: 'web' },
      { id: 'ops', kind: 'department', label: 'Ops', status: 'filed', dept_id: 'ops' },
      ...over,
    ],
    edges: [],
  })

  it('names the team of every box, and the teams that have a box running (each once)', () => {
    expect(boxTeam({ id: 'pulse', kind: 'department', dept_id: null })).toBe('pulse')
    expect(boxTeam({ id: 'pulse.identity', kind: 'function', dept_id: 'pulse' })).toBe('pulse')
    expect(boxTeam({ id: 'root', kind: 'root' })).toBe('')
    expect(runningTeams(wire())).toEqual(['pulse', 'web'])                     // ops is filed; the root names none
  })

  it('a running box of a quiet team is waiting, with how long; a team with no verdict, or another state, is as the graph says', () => {
    const out = quietWire(wire(), { pulse: TWO_H, web: null, ops: TWO_H })
    expect((out.nodes ?? []).map((n) => [n.id, n.status])).toEqual([
      ['root', 'idle'], ['pulse', 'waiting'], ['pulse.identity', 'waiting'], ['pulse.step1', 'waiting'], ['web', 'running'], ['ops', 'filed'],
    ])
    expect((out.nodes ?? [])[1].meta).toEqual({ quiet_s: TWO_H })
    const w = wire()
    expect(quietWire(w, {})).toBe(w)                                           // nothing to say: the very object, so the graph does not redraw
    expect(w.nodes[1].status).toBe('running')                                  // the wire itself is never changed
  })

  async function mount(state: object): Promise<void> {
    net = routeFetch({
      'GET /api/graph?level=chart': wire(),
      'GET /api/chart': { version: 1, nodes: [{ id: 'root', kind: 'root', name: 'Sutra Pro', parent_id: null, position: 0 }] },
      'GET /api/chart/notes': { notes: [], total: 0 },
      'GET /api/chart/changes?limit=50&newest=true': [],
      'GET /api/chats': [],
      'GET /api/departments': [dept('pulse', 'Pulse', { node_status: 'running', live_task_id: 'tsk_000000000001' }), dept('web', 'Web', { node_status: 'running', live_task_id: 'tsk_000000000002' })],
      'GET /api/needs-you': [],
      [STATE_URL('pulse')]: state,
      [STATE_URL('web')]: ACTIVE,
    })
    const { AgentOrgScreen } = await import('../screens/AgentOrgScreen')
    render(
      <MemoryRouter initialEntries={['/agent-org?view=workflow']}>
        <AgentOrgScreen />
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'List' }))
  }
  const words = (): Array<[string, string]> =>
    Array.from(document.querySelectorAll('.wgobtn')).map((b): [string, string] => [b.getAttribute('data-id') ?? '', b.querySelector('.wgost')?.textContent ?? ''])

  it('the list of boxes says "waiting" for a quiet team and "running now" for one at work, from one read each', async () => {
    await mount(QUIET)
    await waitFor(() => expect(Object.fromEntries(words())['pulse']).toBe('waiting'))
    expect(Object.fromEntries(words())).toMatchObject({ pulse: 'waiting', web: 'running now', ops: 'filed' })
    expect(stateCalls().sort()).toEqual(['/api/state?dept=pulse&since=1000000000', '/api/state?dept=web&since=1000000000'])
  })

  it('a function box that waits with nobody named says plain "waiting", not "waiting on someone"', async () => {
    const { statusWord } = await import('../three/graphRender')
    expect(statusWord('waiting', 'function', undefined)).toBe('waiting')
    expect(statusWord('waiting', 'function', 'adaptation')).toBe('waiting on Strategist')
  })
})

describe('the node drawer', () => {
  const view = (over: Partial<NodeView> = {}): NodeView => ({ status: 'running', statusWord: 'running now', tone: 'working', deptId: 'pulse', ...over }) as NodeView
  it('says waiting, in the waiting tone, only for a running node of a quiet team', () => {
    expect(quietNodeView(view(), { pulse: 5 })).toMatchObject({ status: 'waiting', statusWord: 'waiting', tone: 'waiting' })
    const v = view()
    expect(quietNodeView(v, { pulse: null })).toBe(v)
    expect(quietNodeView(v, {})).toBe(v)
    const filed = view({ status: 'filed', statusWord: 'filed', tone: 'done' })
    expect(quietNodeView(filed, { pulse: 5 })).toBe(filed)
    const noTeam = view({ deptId: null })
    expect(quietNodeView(noTeam, { pulse: 5 })).toBe(noTeam)
  })
})

describe('the five function cards', () => {
  const live = { rows: [], live: [{ key: 'adaptation', tool: 'Write' }], status: 'running', outcome: '', paused: false, run: 'run_1', quietS: null }
  it('a card at work while the run says nothing is active is Waiting; with something active it is Working', () => {
    expect(functionCards([fnRow('adaptation', { live: true })], live, null)[1].state).toBe('working')
    expect(functionCards([fnRow('adaptation', { live: true })], { ...live, quietS: TWO_H }, null)[1].state).toBe('waiting')
    expect(functionCards(FIVE.map((a) => ({ ...a, live: true })), { ...live, quietS: 0 }, null).map((c) => c.state)).toEqual(['waiting', 'waiting', 'waiting', 'waiting', 'waiting'])
  })
  it('reads the run\'s verdict from the state it already reads', () => {
    expect(mapStory({ status: 'running', quiet: { seconds: 90 } }).quietS).toBe(90)
    expect(mapStory({ status: 'running', quiet: { seconds: 0 } }).quietS).toBe(0)
    expect(mapStory({ status: 'running' }).quietS).toBeNull()
    expect(mapStory({ status: 'running', quiet: { seconds: -1 } }).quietS).toBeNull()
  })
})

describe('useTeamQuiet: one read per team however many surfaces ask', () => {
  function Ask({ teams, going = true, label }: { teams: string[]; going?: boolean; label: string }) {
    const q = useTeamQuiet(teams, going)
    return <output aria-label={label}>{JSON.stringify(q)}</output>
  }
  const text = (label: string): string => screen.getByLabelText(label).textContent ?? ''

  it('two surfaces asking about the same team make one request, and both get the verdict', async () => {
    net = routeFetch({ [STATE_URL('pulse')]: QUIET, [STATE_URL('web')]: ACTIVE })
    render(
      <>
        <Ask label="a" teams={['pulse', 'web']} />
        <Ask label="b" teams={['pulse']} />
      </>,
    )
    await waitFor(() => expect(text('a')).toBe(JSON.stringify({ pulse: TWO_H, web: null })))
    expect(text('b')).toBe(JSON.stringify({ pulse: TWO_H }))
    expect(stateCalls().sort()).toEqual(['/api/state?dept=pulse&since=1000000000', '/api/state?dept=web&since=1000000000'])
  })

  it('reads nothing for an empty list, a team id the server would refuse, or while `going` is false', async () => {
    net = routeFetch({})
    render(
      <>
        <Ask label="a" teams={[]} />
        <Ask label="b" teams={['../etc']} />
        <Ask label="c" teams={['pulse']} going={false} />
      </>,
    )
    await new Promise((r) => setTimeout(r, 20))
    expect(net.calls()).toEqual([])
    expect(['a', 'b', 'c'].map(text)).toEqual(['{}', '{}', '{}'])
  })

  it('a team that cannot be read is not quiet', async () => {
    net = routeFetch({ [STATE_URL('pulse')]: () => new Response('{}', { status: 500 }) })
    render(<Ask label="a" teams={['pulse']} />)
    await waitFor(() => expect(text('a')).toBe(JSON.stringify({ pulse: null })))
  })

  it('reads again every QUIET_REFRESH_MS while a surface asks, not while the tab is hidden, and stops with the last surface', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      let answer: object = QUIET
      net = routeFetch({ [STATE_URL('pulse')]: () => answer })
      const first = render(<Ask label="a" teams={['pulse']} />)
      const second = render(<Ask label="b" teams={['pulse']} />)
      await vi.waitFor(() => expect(text('a')).toBe(JSON.stringify({ pulse: TWO_H })))
      expect(stateCalls()).toHaveLength(1)
      answer = ACTIVE
      await act(() => vi.advanceTimersByTimeAsync(QUIET_REFRESH_MS))
      await vi.waitFor(() => expect(text('a')).toBe(JSON.stringify({ pulse: null })))
      expect(stateCalls()).toHaveLength(2)                                     // two surfaces, one read per round
      Object.defineProperty(document, 'hidden', { configurable: true, value: true })
      await act(() => vi.advanceTimersByTimeAsync(QUIET_REFRESH_MS * 3))
      expect(stateCalls()).toHaveLength(2)                                     // a hidden tab asks nothing
      Object.defineProperty(document, 'hidden', { configurable: true, value: false })
      first.unmount()
      await act(() => vi.advanceTimersByTimeAsync(QUIET_REFRESH_MS))
      expect(stateCalls()).toHaveLength(3)                                     // one surface left: still read
      second.unmount()
      await act(() => vi.advanceTimersByTimeAsync(QUIET_REFRESH_MS * 3))
      expect(stateCalls()).toHaveLength(3)                                     // nobody asks: nothing is read
    } finally {
      Object.defineProperty(document, 'hidden', { configurable: true, value: false })
      vi.useRealTimers()
    }
  })

  it('a verdict nobody asks about any more is gone when it is asked again (never a stale Waiting)', async () => {
    net = routeFetch({ [STATE_URL('pulse')]: QUIET })
    const first = render(<Ask label="a" teams={['pulse']} />)
    await waitFor(() => expect(text('a')).toBe(JSON.stringify({ pulse: TWO_H })))
    first.unmount()
    await new Promise((r) => setTimeout(r, 0))                                  // the verdict is dropped once the last surface has gone
    net.restore()
    let release: () => void = () => {}
    net = routeFetch({ [STATE_URL('pulse')]: () => new Promise<Response>((resolve) => (release = () => resolve(new Response(JSON.stringify(ACTIVE), { headers: { 'Content-Type': 'application/json' } })))) })
    render(<Ask label="b" teams={['pulse']} />)
    expect(text('b')).toBe('{}')                                                // before the new read answers, the old verdict is not shown
    await act(async () => release())
    await waitFor(() => expect(text('b')).toBe(JSON.stringify({ pulse: null })))
  })

  it('a surface whose list changes keeps the verdicts of the teams it still asks about (no blink)', async () => {
    net = routeFetch({ [STATE_URL('pulse')]: QUIET, [STATE_URL('web')]: ACTIVE })
    const view = render(<Ask label="a" teams={['pulse']} />)
    await waitFor(() => expect(text('a')).toBe(JSON.stringify({ pulse: TWO_H })))
    view.rerender(<Ask label="a" teams={['pulse', 'web']} />)
    expect(text('a')).toContain(`"pulse":${TWO_H}`)
    await waitFor(() => expect(text('a')).toBe(JSON.stringify({ pulse: TWO_H, web: null })))
  })
})

describe('the team page chat (Asha)', () => {
  it('says Waiting under her name while the run is live and nothing is active', async () => {
    const { ashaStatus } = await import('../screens/team/chatStatus')
    const fixture = (await import('../test/fixtures/teamState.web-design.json')).default
    const { mapTeamState } = await import('../api/teamRun')
    const running = mapTeamState({ ...fixture, status: 'running', step: 6 })
    const quiet = mapTeamState({ ...fixture, status: 'running', step: 6, quiet: { seconds: 30 } })
    expect(ashaStatus(running, [])).not.toBe('Waiting')
    expect(ashaStatus(quiet, [])).toBe('Waiting')
  })
})
