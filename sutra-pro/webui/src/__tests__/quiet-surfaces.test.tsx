import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyQuiet } from '../api/orgTeams'
import type { TeamRow } from '../api/orgTeams'
import { mapStory } from '../api/agentStory'
import { QUIET_REFRESH_MS, useTeamQuiet } from '../hooks/useTeamQuiet'
import { functionCards } from '../screens/project/agentFacts'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { FIVE, fnRow, QUIET_STATE } from '../test/stripKit'

/* D621: every surface that said "Being made" or "running" from the stored graph state says Waiting when the engine says nothing is active (`quiet.seconds` of
 * GET /api/state?dept=, the one verdict D611 gave the project header and the step cards): the sidebar mark, the project menu on Start and the five function cards. The verdict is read ONCE for a team however many surfaces ask (no request per surface, no
 * request per row) and nothing here decides it: no word list, no threshold of our own. */

const TWO_H = 2 * 3600 + 3 * 60
const STATE_URL = (dept: string): string => `GET /api/state?dept=${dept}&since=1000000000`
const QUIET = { ...QUIET_STATE, status: 'running', quiet: { seconds: TWO_H } }
const ACTIVE = { ...QUIET_STATE, status: 'running' }

const dept = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id, name, purpose: '', node_status: 'idle', live_task_id: null, last_status: null, session_id: null, functions: [], ...over,
})
const PULSE = dept('pulse', 'Pulse', {
  node_status: 'running',
  live_task_id: 'tsk_000000000001',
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
  const row = (over: Partial<TeamRow> = {}): TeamRow => ({ id: 'pulse', name: 'Pulse', tone: 'making', word: 'Being made', sessionId: null, purpose: '', ...over })

  it('a team being made whose run is quiet waits', () => {
    expect(applyQuiet([row()], { pulse: 90 })[0]).toMatchObject({ word: 'Waiting' })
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

describe('the sidebar mark and the project menu on Start', () => {
  const reads = (state: object) => ({
    'GET /api/departments': [PULSE, OPS],
    'GET /api/needs-you': [],
    'GET /api/sections': { version: 2, sections: [], archived_teams: [] },
    'GET /api/projects': [],
    [STATE_URL('pulse')]: state,
  })
  async function mount(state: object): Promise<void> {
    net = routeFetch(reads(state))
    const { Sidebar } = await import('../components/shell/Sidebar')
    const { ProjectPick } = await import('../screens/start/ProjectPick')
    const { useTeamList } = await import('../hooks/useTeamList')
    const Pick = () => <ProjectPick teams={useTeamList().teams} pick="" onPick={() => {}} onName={() => {}} />
    render(
      <MemoryRouter>
        <Sidebar />
        <Pick />
      </MemoryRouter>,
    )
    await screen.findByText('Ops', { selector: '.projrow .label' })
  }
  const link = (name: string): HTMLElement => screen.getByText(name, { selector: '.projrow .label' }).closest('a') as HTMLElement
  const mark = (box: HTMLElement): string | null => box.querySelector('svg[data-state]')!.getAttribute('data-state')

  it('a team being made whose run is quiet waits, in both, from one request; a team at rest is not asked about', async () => {
    await mount(QUIET)
    await waitFor(() => expect(link('Pulse')).toHaveAttribute('title', 'Pulse: Waiting'))
    expect(mark(link('Pulse'))).not.toBe('live')
    expect(link('Ops')).toHaveAttribute('title', 'Ops: Not started yet')
    fireEvent.click(screen.getByRole('button', { name: 'New project' }))
    expect(within(screen.getByRole('menu')).getByRole('menuitemradio', { name: 'Waiting Pulse' })).toBeInTheDocument()
    expect(stateCalls()).toEqual(['/api/state?dept=pulse&since=1000000000'])
  })

  it('the same team with something active keeps "Being made" and the mark of work', async () => {
    await mount(ACTIVE)
    await waitFor(() => expect(stateCalls()).toHaveLength(1))
    expect(link('Pulse')).toHaveAttribute('title', 'Pulse: Being made')
    expect(mark(link('Pulse'))).toBe('live')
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

describe('the chat of a team', () => {
  it('says Waiting under the name while the run is live and nothing is active', async () => {
    const { chatStatus } = await import('../screens/team/side/chatStatus')
    const fixture = (await import('../test/fixtures/teamState.web-design.json')).default
    const { mapTeamState } = await import('../api/teamRun')
    const running = mapTeamState({ ...fixture, status: 'running', step: 6 })
    const quiet = mapTeamState({ ...fixture, status: 'running', step: 6, quiet: { seconds: 30 } })
    expect(chatStatus(running, []).words).not.toBe('Waiting')
    expect(chatStatus(quiet, []).words).toBe('Waiting')
  })
})
