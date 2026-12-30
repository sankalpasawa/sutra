/** The card beside the circles when a run has something to say that no part of it can: a workflow that is being fixed, and a run that a sign-out stopped. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MapView } from '../screens/team/map/MapView'
import { SANDBOX_MAC } from '../test/fixtures/sandbox'
import { errorEnvelope, jsonResponse, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { T0, TASK, TEAM, call, flow, live, mountRun } from '../test/runKit'
import type { Given, Mounted } from '../test/runKit'
import { ROOM } from '../test/startKit'

vi.mock('../three/nest/NestCanvas', () => ({ default: () => null }))
vi.mock('../lib/theme', async (real) => ({ ...(await real<typeof import('../lib/theme')>()), useMotion: () => 'none' }))

let h: Harness | null = null
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1024)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(593)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
  cleanup()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
  vi.restoreAllMocks()
})
const open = async (given: Given, routes: RouteTable = {}): Promise<Mounted> => {
  h = routeFetch(routes)
  const page = mountRun(<MapView />, given)
  await act(async () => void (await Promise.resolve()))
  return page
}
const card = (name: string): HTMLElement => screen.getByRole('region', { name })
const rows = (el: HTMLElement): string[] => within(el).getAllByRole('listitem').map((x) => x.textContent!)

describe('a workflow whose checks failed, while a builder fixes it', () => {
  const FLOW = `GET /api/workflow?dept=${TEAM}&id=W-2`
  const letter = (passed: number, run: number) => flow('W-2', { name: 'Letter', status: 'running', atoms: 'verify_failed', checks: { passed, run } })
  const fixing = (passed: number, run: number): Given => ({ flows: [flow('W-1', { name: 'Rules' }), letter(passed, run)], state: { status: 'running', step: 6, live: live({ 'W-2': T0 + 600 }) } })
  const wrong = (n: number): object => ({ id: 'W-2', checks: [{ text: 'It opens', met: true }, ...Array.from({ length: n }, (_, i) => ({ text: `Fault ${i + 1}`, met: false }))] })

  it('its card names up to four of the faults and counts the rest; "What went wrong" opens the workflow', async () => {
    const page = await open(fixing(3, 9), { [FLOW]: wrong(6) })
    const it = card('W2 Letter')
    await within(it).findByText('Fault 1')
    expect(it).toHaveTextContent('Builder 1 is fixing it.')
    expect(rows(it)).toEqual(['Fault 1', 'Fault 2', 'Fault 3', 'Fault 4', 'and 2 more', '3 other checks passed'])
    fireEvent.click(within(it).getByRole('button', { name: 'What went wrong' }))
    expect(page.went).toEqual([{ side: 'workflow', of: 'W-2' }])
  })

  it('a new try with as many faults as the one before shows its own', async () => {
    let faults = 1
    const page = await open(fixing(3, 4), { [FLOW]: () => jsonResponse({ id: 'W-2', checks: [{ text: `Fault of try ${faults}`, met: false }] }) })
    await screen.findByText('Fault of try 1')
    faults = 2
    page.now({ state: { status: 'running', step: 6, live: live({ 'W-2': T0 + 900 }), call_log: [call(1, 'W-2', '09:12:00', 60)] } })
    expect(await screen.findByText('Fault of try 2')).toBeInTheDocument()
  })

  it.each([
    ['the record does not name them', () => errorEnvelope(404, 'not_found', 'none')],
    ['they cannot be read', () => errorEnvelope(500, 'internal', 'boom')],
  ])('%s: the card says how many failed', async (_, answer) => {
    await open(fixing(0, 1), { [FLOW]: answer })
    await waitFor(() => expect(h!.calls()).toHaveLength(1))
    expect(rows(card('W2 Letter'))).toEqual(['1 check failed'])
  })

  it('once nobody works on it, or it is mended, the card of the whole run stands there again', async () => {
    const page = await open(fixing(3, 5), { [FLOW]: wrong(2) })
    expect(card('W2 Letter')).toBeInTheDocument()
    page.now({ state: { status: 'running', step: 6, live: {} } })
    expect(screen.queryByRole('region', { name: 'W2 Letter' })).toBeNull()
    expect(screen.getByRole('region', { name: /part by part/ })).toHaveTextContent('2 checks failed')
    page.now({ ...fixing(5, 5), flows: [flow('W-1', { name: 'Rules' }), { ...letter(5, 5), atoms: '' }] })
    expect(screen.queryByRole('region', { name: 'W2 Letter' })).toBeNull()
  })
})

describe('a run that a sign-out stopped', () => {
  const SETUP = 'GET /api/connectors/setup?refresh=true'
  const claude = (signed_in: boolean): object => ({ ready: signed_in, providers: { claude: { label: 'Claude Code', installed: true, signed_in } } })
  const stopped: Given = { flows: [flow('W-1', { name: 'Rules' })], state: { status: 'waiting', error: 'Claude is not signed in', live: {} }, dept: { last_status: 'stopped', last_task_id: TASK, live_task_id: null } }

  it('says the two steps, one after the other: first the sign-in, and nothing can go on before it', async () => {
    await open(stopped, { [SETUP]: claude(false) })
    const it = card('To go on')
    expect(await within(it).findByRole('link', { name: 'Sign in' })).toHaveAttribute('href', expect.stringContaining('install=claude'))
    expect(it).toHaveTextContent('Two things, one after the other.')
    expect(rows(it)).toEqual(['Sign in to ClaudeSign in', 'Go on from thereContinue'])
    expect(within(it).getByRole('button', { name: 'Continue' })).toBeDisabled()
  })

  it('signed in: the first is done, and Continue lets the same run go on', async () => {
    const page = await open(stopped, { [SETUP]: claude(true), 'GET /api/connectors/setup': claude(true), [ROOM]: SANDBOX_MAC, [`POST /api/tasks/${TASK}/continue`]: { ok: true } })
    const it = card('To go on')
    await within(it).findByText('The first of two things is done.')
    expect(within(it).queryByRole('link', { name: 'Sign in' })).toBeNull()
    expect(within(it).getByRole('img', { name: 'done' })).toBeInTheDocument()
    fireEvent.click(within(it).getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(page.expect).toHaveBeenCalled())
    expect(h!.calls().filter((c) => c.method === 'POST').map((c) => c.url)).toEqual([`/api/tasks/${TASK}/continue`])
  })

  it('an earlier run has no such card: nothing of it goes on', async () => {
    await open({ ...stopped, run: 'j2-20261101-100000-aaaa' })
    expect(screen.queryByRole('region', { name: 'To go on' })).toBeNull()
  })
})

it('the card of a workflow says what it does, not what was missing before it began', async () => {
  await open({ flows: [flow('W-1', { name: 'Letter', purpose: 'There is no letter', covers: ['The letter names the sender'], files: [] })], view: { at: 'W-1' } })
  const it = card('W1 Letter')
  expect(it).toHaveTextContent('The letter names the sender.')
  expect(it).not.toHaveTextContent('There is no letter')
})

it('while the run is read a circle stands there, and says so', async () => {
  await open({ flows: null })
  expect(screen.getByRole('status', { name: 'Loading the map…' })).toBeInTheDocument()
})
