/** FIX-WEB-SHELL 4: the agent dialog drew the row it was opened with, for as long as it stayed open, and its header said "Done" for an
 *  agent that had failed or been stopped (a session opened by its id knows nothing of the agent's state). It now reads the row again
 *  (`GET /api/teams/{dept}/agents?run=`, at once and every 10 s) and the header follows the row's state. Served path: no config mock. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import type { TeamAgent } from '../api/chat'
import { bootServed, routeFetch } from '../test/liveHarness'
import type { Harness, Json, RouteTable } from '../test/liveHarness'
import { LIVE_FIXTURES } from '../test/liveFixtures'
import { sessionWire } from '../test/fixtures/chatWire'
import { GOLDEN, GOLDEN_SID, tailUrl } from '../test/sessionKit'

const ROW: TeamAgent = {
  agent: 'writer',
  label: 'Writer',
  kind: 'step',
  title: 'Write the page',
  session_id: GOLDEN_SID,
  node_id: 'n-writer',
  run_id: 'run-1',
  task_id: 't-1',
  state: 'running',
  live: false,
  status: 'active',
  own: null,
  effective: { provider: 'claude', model: 'sonnet', effort: 'high' },
  usage: { calls: 12, usd: 1.234, tokens_in: 12_345, tokens_out: 987, by_purpose: {} },
  last_at: '2026-12-01T10:00:12.000Z',
}
const AGENTS = '/api/teams/pulse/agents?run=run-1'

let h: Harness | null = null
let unboot: (() => void) | null = null

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  h?.restore()
  unboot?.()
  h = null
  unboot = null
  vi.resetModules()
})

/** Show another agent in the dialog that is already open (set by `mount`). */
let showAgent: (agent: TeamAgent) => void = () => {}

async function mount(rows: RouteTable, props: { deptId?: string; agent?: TeamAgent } = { deptId: 'pulse' }): Promise<void> {
  h = routeFetch({ [tailUrl(GOLDEN_SID)]: GOLDEN, ...rows })
  unboot = bootServed()
  vi.resetModules()
  const { AgentSessionPanel } = await import('../components/session/AgentSessionPanel')
  const ui = (agent: TeamAgent): ReactElement => <AgentSessionPanel agent={agent} deptId={props.deptId} onClose={() => {}} />
  const view = render(ui(props.agent ?? ROW))
  showAgent = (agent) => view.rerender(ui(agent))
  await screen.findByText('I will read the page first.')
}

const fact = (label: string): string | null | undefined =>
  Array.from(document.querySelectorAll('.as-fact')).find((f) => f.querySelector('dt')?.textContent === label)?.querySelector('dd')?.textContent
const header = (): HTMLElement => document.querySelector('.agent-session header [data-state]') as HTMLElement

describe('the dialog follows the live agent row', () => {
  it('reads the row at once: a snapshot that said running becomes failed, with the new calls, and the header says Failed', async () => {
    await mount({ [`GET ${AGENTS}`]: [{ ...ROW, state: 'failed', usage: { ...ROW.usage, calls: 31 } }] })
    await waitFor(() => expect(fact('State')).toBe('failed'))
    expect(fact('Calls')).toBe('31')
    expect(header().textContent).toBe('Failed')
    expect(header().getAttribute('data-state')).toBe('failed')
    expect(h!.calls().map((c) => `${c.method} ${c.url}`).sort()).toEqual([`GET ${AGENTS}`, `GET ${tailUrl(GOLDEN_SID).slice(4)}`].sort())
    expect(h!.unmatched()).toEqual([])
  })

  it('a cancelled or expired agent is Stopped, a done one is Done, never Done for all of them', async () => {
    await mount({ [`GET ${AGENTS}`]: [{ ...ROW, state: 'cancelled' }] })
    await waitFor(() => expect(header().textContent).toBe('Stopped'))
    expect(header().getAttribute('data-state')).toBe('stopped')
    cleanup()
    h?.restore()
    unboot?.()
    await mount({ [`GET ${AGENTS}`]: [{ ...ROW, state: 'expired' }] })
    await waitFor(() => expect(header().textContent).toBe('Stopped'))
    cleanup()
    h?.restore()
    unboot?.()
    await mount({ [`GET ${AGENTS}`]: [{ ...ROW, state: 'done' }] })
    await waitFor(() => expect(fact('State')).toBe('done'))
    expect(header().textContent).toBe('Done')
  })

  it('a state is printed in words: handing_off is "handing off", awaiting_approval is "awaiting approval"', async () => {
    await mount({ [`GET ${AGENTS}`]: [{ ...ROW, state: 'awaiting_approval' }] })
    await waitFor(() => expect(fact('State')).toBe('awaiting approval'))
    expect(document.body.textContent).not.toContain('awaiting_approval')
  })

  it('with no team to read, the snapshot is all there is: nothing is asked, and a failed agent opened by id is still Failed', async () => {
    await mount({}, { deptId: undefined, agent: { ...ROW, state: 'failed' } })
    expect(fact('State')).toBe('failed')
    expect(header().textContent).toBe('Failed')
    expect(h!.calls().map((c) => c.url)).toEqual([tailUrl(GOLDEN_SID).slice(4)])
  })

  it('a team whose list holds no row of this session says so, and keeps the facts it was opened with', async () => {
    await mount({ [`GET ${AGENTS}`]: [{ ...ROW, session_id: 'cs_someone_else', label: 'Other' }] })
    expect(await screen.findByText(/This agent is no longer listed/)).toBeInTheDocument()
    expect(fact('State')).toBe('running')
    expect(fact('Calls')).toBe('12')
    expect(h!.unmatched()).toEqual([])
  })

  it('a listed agent has no such note, and an agent that drops out of the list later gets it with its last facts kept', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    let n = 0
    await mount({ [`GET ${AGENTS}`]: () => (++n === 1 ? [{ ...ROW, usage: { ...ROW.usage, calls: 21 } }] : []) })
    await waitFor(() => expect(fact('Calls')).toBe('21'))
    expect(screen.queryByText(/no longer listed/)).toBeNull()
    await act(async () => {
      vi.advanceTimersByTime(10_000)
    })
    expect(await screen.findByText(/This agent is no longer listed/)).toBeInTheDocument()
    expect(fact('Calls')).toBe('21')
  })

  it('another agent opened in the same dialog never shows the last one\'s note while its own row is still being read', async () => {
    await mount({ [`GET ${AGENTS}`]: [], 'GET /api/teams/pulse/agents?run=run-2': () => new Promise<never>(() => {}) })
    expect(await screen.findByText(/This agent is no longer listed/)).toBeInTheDocument()
    act(() => showAgent({ ...ROW, session_id: 'cs_second', label: 'Second', run_id: 'run-2' }))
    await waitFor(() => expect(h!.calls().some((c) => c.url === '/api/teams/pulse/agents?run=run-2')).toBe(true))
    expect(screen.queryByText(/no longer listed/)).toBeNull()
  })

  it('with no team to read there is nothing to be missing from: no note', async () => {
    await mount({}, { deptId: undefined })
    expect(screen.queryByText(/no longer listed/)).toBeNull()
  })

  it('reads again every 10 s: the facts move while the dialog stays open, and a failed read keeps the last row', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    let n = 0
    await mount({
      [`GET ${AGENTS}`]: () => {
        n += 1
        if (n === 1) return [{ ...ROW, usage: { ...ROW.usage, calls: 13 } }]
        if (n === 2) return [{ ...ROW, usage: { ...ROW.usage, calls: 40 }, state: 'handing_off' }]
        throw new Error('the server is busy')
      },
    })
    await waitFor(() => expect(fact('Calls')).toBe('13'))
    await act(async () => {
      vi.advanceTimersByTime(10_000)
    })
    await waitFor(() => expect(fact('Calls')).toBe('40'))
    expect(fact('State')).toBe('handing off')
    await act(async () => {
      vi.advanceTimersByTime(10_000)
    })
    await waitFor(() => expect(n).toBe(3))
    expect(fact('Calls')).toBe('40') // the failed third read changed nothing
    expect(h!.calls().filter((c) => c.url === AGENTS)).toHaveLength(3)
  })

  it('another team agent in the list never replaces the one that is open (the row is found by its session)', async () => {
    await mount({ [`GET ${AGENTS}`]: [{ ...ROW, session_id: 'cs_other', state: 'failed', label: 'Other' }, { ...ROW, usage: { ...ROW.usage, calls: 77 } }] })
    await waitFor(() => expect(fact('Calls')).toBe('77'))
    expect(screen.getByRole('dialog', { name: 'Writer, session' })).toBeTruthy()
    expect(within(screen.getByRole('dialog')).queryByText('Other')).toBeNull()
    expect(header().textContent).toBe('Done')
  })
})

describe('the chat opens the dialog with its own team and run', () => {
  it('a builder picked in the menu of the chat, every word of it, wide: GET /api/teams/pulse/agents?run=run-1 answers with the row of that run', async () => {
    const main = 'cs_00000000000b'
    h = routeFetch({
      [tailUrl(GOLDEN_SID)]: GOLDEN,
      'GET /api/teams/pulse/agents': [ROW],
      [`GET ${AGENTS}`]: [{ ...ROW, state: 'failed' }],
      ...Object.fromEntries([main, GOLDEN_SID].flatMap((id) => [
        [`GET /api/chats/${id}`, sessionWire({ id, title: 'Pulse' })],
        [`GET /api/chats/${id}/messages?after=0&limit=200`, { messages: [], next_after: 0 }],
        [`GET /api/chats/${id}/providers`, LIVE_FIXTURES['/api/chats/cs_org/providers'] as Json],
      ])),
    })
    unboot = bootServed()
    vi.resetModules()
    const { LiveChat } = await import('../components/chat/LiveChat')
    render(<LiveChat sid={main} deptId="pulse" who="Chief of Staff" />)
    fireEvent.click(await screen.findByRole('button', { name: /^Chief of Staff/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'A builder' }))
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Write the page/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Builder.*Write the page/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Every word of it/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Open wide' }))
    const dialog = await screen.findByRole('dialog', { name: 'Writer, session' })
    await waitFor(() => expect((dialog.querySelector('.agent-session header [data-state]') as HTMLElement).textContent).toBe('Failed'))
    expect(new Set(h.calls().map((c) => c.url).filter((u) => u.startsWith('/api/teams/')))).toEqual(new Set(['/api/teams/pulse/agents', AGENTS]))
    expect(h.unmatched()).toEqual([])
  })
})
