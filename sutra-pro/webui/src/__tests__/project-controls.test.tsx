/** What can be done with a project of several teams: hold it, go on, stop all or one, start over, save it as a recipe, and what its menu leads to. Each press is
 *  one write to the exact route; stopping and starting over ask first. */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LAUNCH, PAGES, PID, TEAM, projectSnapshot, teamState, withNodes } from '../test/fixtures/project/wire'
import { SANDBOX_MAC, asJson } from '../test/fixtures/sandbox'
import { errorEnvelope } from '../test/liveHarness'
import type { RouteTable } from '../test/liveHarness'
import { closeProject, openProject, press, where, writes } from '../test/openProject'

vi.mock('../three/nest/NestCanvas', () => ({ default: () => null }))
vi.mock('../lib/theme', async (real) => ({ ...(await real<typeof import('../lib/theme')>()), useMotion: () => 'none' }))

afterEach(() => {
  cleanup()
  closeProject()
  vi.unstubAllGlobals()
})
const P = `/api/projects/${PID}`
const as = (project: Parameters<typeof projectSnapshot>[0]): RouteTable => ({ [`GET ${P}`]: projectSnapshot(project) })
/** Claude is signed in and the sandbox is on: nothing has to be set up before work can start. */
const READY: RouteTable = { 'GET /api/connectors/setup': { ready: true, providers: [] }, 'GET /api/engine/sandbox': asJson(SANDBOX_MAC) }
const button = (name: string | RegExp): Promise<HTMLElement> => screen.findByRole('button', { name })
const dialog = (name: string | RegExp): Promise<HTMLElement> => screen.findByRole('dialog', { name })
async function menu(): Promise<HTMLElement> {
  fireEvent.click(await button(/^More for /))
  return screen.findByRole('menu')
}

describe('hold and go on', () => {
  it('Pause sends one write, and Go on takes it back', async () => {
    let paused = false
    const h = await openProject('', { [`GET ${P}`]: () => projectSnapshot({ paused }), [`POST ${P}/pause`]: (init) => ((paused = !JSON.parse(String(init.body)).resume), projectSnapshot({ paused }).project) })
    fireEvent.click(await button('Pause'))
    fireEvent.click(await button('Go on'))
    await button('Pause')
    expect(writes(h)).toEqual([`POST ${P}/pause {"resume":false}`, `POST ${P}/pause {"resume":true}`])
  })
  it('a project that a changed file holds has no Go on: your answer lets it go on', async () => {
    const card = { approval_id: 'apr_1', node_id: PAGES, kind: 'scope_violation', question: 'Keep the change?', options: ['allow_once', 'deny'], item: '' }
    await openProject('', { [`GET ${P}`]: projectSnapshot({ paused: true }, { cards: [card] }) })
    await button('Stop')
    expect(screen.queryByRole('button', { name: 'Go on' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull()
  })
  it('a refusal is said whole at the foot of the window, until it is closed', async () => {
    await openProject('', { [`POST ${P}/pause`]: () => errorEnvelope(409, 'conflict', 'It ended a moment ago.') })
    fireEvent.click(await button('Pause'))
    const line = await screen.findByRole('alert')
    expect(line).toHaveTextContent('It ended a moment ago.')
    expect(line.parentElement).toBe(document.body)
    fireEvent.click(within(line).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it.each(['stopped', 'failed', 'done_with_open_items'] as const)('%s: Go on lets the unfinished teams go on from where they stopped', async (status) => {
    const h = await openProject('', { [`GET ${P}`]: withNodes(projectSnapshot({ status }), { [PAGES]: { state: 'failed' } }), ...READY, [`POST ${P}/continue`]: projectSnapshot().project })
    fireEvent.click(await button('Go on'))
    await waitFor(() => expect(writes(h)).toEqual([`POST ${P}/continue {}`]))
  })
  const allDone = (open: Array<keyof typeof TEAM>): RouteTable => ({
    [`GET ${P}`]: withNodes(projectSnapshot({ status: 'done_with_open_items' }), { [PAGES]: { state: 'done' }, [LAUNCH]: { state: 'done' } }),
    ...Object.fromEntries(open.map((id) => [`GET /api/state?dept=${id}&since=0`, teamState({ ...TEAM[id], state: { audits: [{ results: [{ criterion: 'It reads well on a phone', pass: false }] }] } })])),
  })
  it('every team finished and one left something open: no Go on that would be refused, but what is open and the way to that team', async () => {
    await openProject('', allDone(['words']))
    expect(await screen.findByRole('link', { name: 'Open Words' })).toHaveAttribute('href', expect.stringContaining('/team/words'))
    expect(screen.getByText(/Words left one thing open: It reads well on a phone\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Go on' })).toBeNull()
  })
  it('two teams left something open: the way leads to the plan, which has both', async () => {
    await openProject('', allDone(['words', 'pages']))
    fireEvent.click(await button('See what is open'))
    expect(where()).toContain('tab=plan')
  })
  it('a project that is done has nothing to hold and nothing to go on with', async () => {
    await openProject('', as({ status: 'done' }))
    await screen.findByRole('heading', { level: 1, name: 'Launch notes site is ready.' })
    for (const name of ['Pause', 'Stop', 'Go on']) expect(screen.queryByRole('button', { name })).toBeNull()
  })
})

describe('stop', () => {
  it('asks first; letting them go on writes nothing, Stop writes once', async () => {
    const h = await openProject('', { [`POST ${P}/stop`]: { stopped: 2 } })
    await screen.findByRole('region', { name: /part by part/ })
    press('Stop')
    const ask = await dialog('Stop all three teams?')
    expect(ask).toHaveTextContent('The 2 builders stop where they are. The 3 workflows that are built stay.')
    fireEvent.click(within(ask).getByRole('button', { name: 'Let them go on' }))
    expect(writes(h)).toEqual([])
    press('Stop')
    fireEvent.click(within(await dialog('Stop all three teams?')).getByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(writes(h)).toEqual([`POST ${P}/stop {}`]))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
  it('opens without the error of the button before it', async () => {
    await openProject('', { [`POST ${P}/pause`]: errorEnvelope(409, 'busy', 'That project has ended') })
    await screen.findByRole('region', { name: /part by part/ })
    press('Pause')
    expect(await screen.findByRole('alert')).toHaveTextContent('That project has ended')
    press('Stop')
    expect(within(await dialog('Stop all three teams?')).queryByRole('alert')).toBeNull()
  })
  it('one team, from the plan: says what then does not begin; one that is done has no such button, one that has not begun has', async () => {
    const h = await openProject('tab=plan', { [`POST /api/nodes/${PAGES}/stop`]: { stopped: true } })
    fireEvent.click(await button('Stop Pages'))
    expect(screen.queryByRole('button', { name: 'Stop Words' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Stop Launch' })).toBeInTheDocument()
    const ask = await dialog('Stop Pages?')
    expect(ask).toHaveTextContent('Launch waits for it and does not begin.')
    fireEvent.click(within(ask).getByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(writes(h)).toEqual([`POST /api/nodes/${PAGES}/stop {}`]))
  })
})

describe('the menu', () => {
  it('leads to what a team knows, and back to this project', async () => {
    await openProject()
    fireEvent.click(within(await menu()).getByRole('menuitem', { name: /What the teams know/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Words' }))
    expect(where()).toBe(`/team/words/knows?project=${PID}`)
  })
  it('while it is at work it can be neither saved as a recipe nor started over, and says why', async () => {
    await openProject()
    const m = await menu()
    expect(within(m).getByRole('menuitem', { name: /Save as a recipe/ })).toHaveAttribute('aria-disabled', 'true')
    expect(within(m).getByRole('menuitem', { name: /Start over/ })).toHaveAttribute('aria-disabled', 'true')
    expect(m).toHaveTextContent('It is at work. Stop it first.')
  })
  it('Save as a recipe makes the draft of this project and opens the recipes, and is the only write', async () => {
    const h = await openProject('', { ...as({ status: 'done' }), [`POST ${P}/save-as-recipe`]: { title: 'Launch notes site', body: {}, draft: true } })
    fireEvent.click(within(await menu()).getByRole('menuitem', { name: /Save as a recipe/ }))
    await waitFor(() => expect(where()).toBe('/recipes'))
    expect(writes(h)).toEqual([`POST ${P}/save-as-recipe {}`])
  })
  it('the report and the folder are those of the team that you choose', async () => {
    const h = await openProject('', { 'GET /api/departments/words/runs': [{ run_id: 'j2-words', task_id: 'tsk_000000000002', status: 'done' }], 'POST /api/artifact/folder?dept=words': { ok: true } })
    fireEvent.click(within(await menu()).getByRole('menuitem', { name: /Open the folder/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Words' }))
    await waitFor(() => expect(writes(h).filter((w) => w.includes('folder') && w.includes('words'))).toHaveLength(1))
    fireEvent.click(within(await menu()).getByRole('menuitem', { name: /Run report/ }))
    expect(screen.queryByRole('menuitem', { name: 'Launch' })).toBeNull()
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Words' }))
    await waitFor(() => expect(where()).toBe('/settings/diagnostics?run=tsk_000000000002'))
  })
  it('the path of a team’s folder is copied', async () => {
    const written = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText: written } }))
    await openProject('', { 'GET /api/teams/words/folder': { path: '/work/words' } })
    fireEvent.click(within(await menu()).getByRole('menuitem', { name: /Copy the path of a folder/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Words' }))
    expect(await screen.findByText('Copied /work/words')).toBeInTheDocument()
    expect(written).toHaveBeenCalledWith('/work/words')
  })
})

describe('start over', () => {
  it('what was left of an old month is no budget of yours: it is not sent, and the window says which budget goes along', async () => {
    const h = await openProject('', { ...as({ status: 'stopped', budget_usd: 12, caps: { usd_from_month: true } }), ...READY, 'POST /api/projects': { ok: true } })
    const ask = await open()
    expect(ask).toHaveTextContent('It has no budget of its own, as before.')
    fireEvent.click(within(ask).getByRole('button', { name: 'Start over' }))
    await dialog('It is being planned')
    expect(h.calls().find((c) => c.method === 'POST')?.body).not.toHaveProperty('usd_budget')
  })
  const over = as({ status: 'stopped' })
  const open = async (): Promise<HTMLElement> => {
    fireEvent.click(within(await menu()).getByRole('menuitem', { name: /Start over/ }))
    return dialog('Start over?')
  }
  it('plans the same request, or the changed one, as a new project with the same budget', async () => {
    const h = await openProject('', { ...over, ...READY, 'POST /api/projects': { ok: true } })
    const ask = await open(), field = within(ask).getByRole('textbox', { name: 'Your request' })
    expect(field).toHaveValue(projectSnapshot().request)
    expect(ask).toHaveTextContent('Your budget of $20 goes with it.')
    fireEvent.change(field, { target: { value: 'Build it again, shorter.' } })
    fireEvent.click(within(ask).getByRole('button', { name: 'Start over' }))
    expect(await dialog('It is being planned')).toBeInTheDocument()
    const sent = h.calls().find((c) => c.method === 'POST')
    expect(sent?.url).toBe('/api/projects')
    expect(sent?.body).toEqual({ client_id: expect.stringMatching(/^[0-9a-f]{24}$/), text: 'Build it again, shorter.', usd_budget: 20, failure_policy: 'stop_branch', decide_for_me: false })
  })
  it('sends the files of the request again, without the one you took out, and names the one that is gone', async () => {
    const kept = (id: string, name: string): { id: string; name: string; kept: boolean } => ({ id, name, kept: true })
    const h = await openProject('', { [`GET ${P}`]: projectSnapshot({ status: 'stopped' }, { request_files: [kept('a', 'plan.md'), kept('b', 'prices.csv'), { id: 'c', name: 'old.pdf', kept: false }] }), ...READY, 'POST /api/projects': { ok: true } })
    const ask = await open()
    expect(within(within(ask).getByRole('list', { name: 'Files that go with it' })).getAllByRole('listitem').map((n) => n.textContent)).toEqual(['plan.md', 'prices.csv'])
    expect(ask).toHaveTextContent('old.pdf came with it too, but is not kept any more and does not go along.')
    fireEvent.click(within(ask).getByRole('button', { name: 'Remove prices.csv' }))
    fireEvent.click(within(ask).getByRole('button', { name: 'Start over' }))
    await dialog('It is being planned')
    expect(h.calls().find((c) => c.method === 'POST')?.body).toMatchObject({ files: [{ id: 'a', name: 'plan.md' }] })
  })
  it('without words nothing is sent, and a second press after a fault sends the same request, not a second one', async () => {
    let n = 0
    const h = await openProject('', { ...over, ...READY, 'POST /api/projects': () => (n++ ? { ok: true } : errorEnvelope(503, 'busy', 'Try again in a moment.')) })
    const ask = await open(), field = within(ask).getByRole('textbox', { name: 'Your request' }), yes = within(ask).getByRole('button', { name: 'Start over' })
    fireEvent.change(field, { target: { value: '  ' } })
    fireEvent.click(yes)
    expect(ask).toHaveTextContent('Write what the teams should do.')
    expect(writes(h)).toEqual([])
    fireEvent.change(field, { target: { value: 'Again' } })
    fireEvent.click(yes)
    expect(await within(ask).findByText('Try again in a moment.')).toBeInTheDocument()
    fireEvent.click(yes)
    await dialog('It is being planned')
    const ids = h.calls().filter((c) => c.method === 'POST').map((c) => (c.body as { client_id: string }).client_id)
    expect(ids).toHaveLength(2)
    expect(ids[0]).toBe(ids[1])
  })
})
