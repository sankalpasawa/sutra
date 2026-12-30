/** What the owner does to a run from its page: Decide for me, Stop, Go on, Start over, and a new name. Each is one write with an exact body, sent only
 *  after the click that asks for it, and a refusal is said in plain words where the click was. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { setDecideForMe } from '../api/teamActions'
import { DecideSwitch } from '../screens/team/side/DecideSwitch'
import { RenameProject } from '../screens/team/side/RenameProject'
import { StartOver } from '../screens/team/side/StartOver'
import { StopRun } from '../screens/team/side/StopRun'
import { useGoOn } from '../screens/team/run/useGoOn'
import { emptyBox } from '../lib/keptRequest'
import { inBox } from '../test/startKit'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { SANDBOX_MAC } from '../test/fixtures/sandbox'
import { T0, TASK, TEAM, flow, live, mountRun, said } from '../test/runKit'

let h: Harness | null = null
const net = (routes: RouteTable = {}): void => {
  h = routeFetch(routes)
}
afterEach(() => {
  cleanup()
  emptyBox(TEAM)
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
})
const writes = () => h!.calls().filter((c) => c.method !== 'GET')
const DEPT = { id: TEAM, name: 'sutra-pulse', live_task_id: TASK }
/** A model can answer and programs have a safe room to run in: nothing stands in the way of new work. */
const OPEN_GATES = { 'GET /api/connectors/setup': { ready: true, providers: {} }, 'GET /api/engine/sandbox': SANDBOX_MAC, 'GET /api/departments/web-design': { ...DEPT, live_task_id: null, last_status: 'stopped' } } as unknown as RouteTable

describe('Decide for me', () => {
  const SETTINGS = 'POST /api/settings?dept=web-design'
  const sw = (): HTMLElement => screen.getByRole('switch', { name: 'Decide for me' })

  it('a click sends {"decide_for_me":false} with the token, and the engine answer wins over the click', async () => {
    let sent: { token: string | null; body: string } | null = null
    net({
      [SETTINGS]: (init) => {
        sent = { token: new Headers(init.headers).get('X-Sutra-Token'), body: String(init.body) }
        return { ok: true, decide_for_me: true } // it says that the switch is still on
      },
    })
    render(<DecideSwitch value disabled={false} save={(on) => setDecideForMe(TEAM, on)} />)
    expect(sw()).toBeChecked()
    fireEvent.click(sw())
    expect(sw()).not.toBeChecked() // the click shows at once
    await waitFor(() => expect(sw()).toBeChecked())
    expect(writes()).toEqual([{ method: 'POST', url: '/api/settings?dept=web-design', body: { decide_for_me: false } }])
    expect(sent!.body).toBe('{"decide_for_me":false}')
    expect(sent!.token).toBeTruthy()
  })

  it('the engine says off: the switch is off', async () => {
    net({ [SETTINGS]: { ok: true, decide_for_me: false } })
    render(<DecideSwitch value disabled={false} save={(on) => setDecideForMe(TEAM, on)} />)
    fireEvent.click(sw())
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(sw()).not.toBeChecked()
  })

  it('a refused change puts the switch back and says why', async () => {
    net({ [SETTINGS]: () => errorEnvelope(500, 'boom', 'boom') })
    render(<DecideSwitch value disabled={false} save={(on) => setDecideForMe(TEAM, on)} />)
    fireEvent.click(sw())
    expect(await screen.findByText('The setting did not change. Try again.')).toBeInTheDocument()
    expect(sw()).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByText('The setting did not change. Try again.')).toBeNull()
  })
})

describe('Stop', () => {
  const STOP = `POST /api/tasks/${TASK}/stop`
  const working = { flows: [flow('W-1'), flow('W-2', { status: 'running', atoms: '' }), flow('W-3', { status: 'running', atoms: '' })], state: { live: live({ 'W-2': T0, 'W-3': T0 }) } }
  const open = async (): Promise<HTMLElement> => {
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    return screen.findByRole('dialog', { name: 'Stop the work?' })
  }

  it('asks first, says what stays, and then stops the task that is live at that moment', async () => {
    const other = 'tsk_0123456789ff'
    net({ 'GET /api/departments/web-design': { ...DEPT, live_task_id: other }, [`POST /api/tasks/${other}/stop`]: { id: other } })
    const page = mountRun(<StopRun />, working)
    const dialog = await open()
    expect(dialog).toHaveTextContent('The 2 builders stop where they are. The 1 workflow that is built stays. You can go on from here at any time.')
    expect(writes()).toEqual([])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(writes()).toEqual([{ method: 'POST', url: `/api/tasks/${other}/stop`, body: {} }]))
    expect(await screen.findByRole('button', { name: 'Stopping…' })).toBeDisabled()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(page.reload).toHaveBeenCalled()
  })

  it('before there is a plan it says that the plan is made again, and what goes along', async () => {
    net()
    const asks = { ...said(2, 'identity', 'Who is it for?', '14:00:05'), pause: true, asks: 'info' }, early = { flows: [], state: { live: {} } }
    mountRun(<StopRun />, { ...early, chat: [said(1, 'user', 'A price list', '14:00:00', false), asks, said(3, 'user', 'Walk-in customers', '14:01:00', false)] })
    expect(await open()).toHaveTextContent('The team stops where it is. The plan is not finished. When you go on, it is made again, from your request and your answers.')
    cleanup()
    mountRun(<StopRun />, { ...early, chat: [said(1, 'user', 'A price list', '14:00:00', false)] })
    expect(await open()).toHaveTextContent('it is made again, from your request.')
    cleanup()
    mountRun(<StopRun />, { ...early, chat: [said(1, 'user', 'A price list', '14:00:00', false), { ...asks, asks: 'limit' }, said(3, 'user', 'yes', '14:01:00', false)] })
    expect(await open()).toHaveTextContent('it is made again, from your request.')
  })

  it('"Let it go on" and Escape send nothing, and the focus goes back to the button', async () => {
    net()
    mountRun(<StopRun />, working)
    screen.getByRole('button', { name: 'Stop' }).focus()
    fireEvent.click(within(await open()).getByRole('button', { name: 'Let it go on' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.keyDown(await open(), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: 'Stop' })).toHaveFocus()
    expect(h!.calls()).toEqual([])
  })

  it('a live task that is no task id is never put in an address: it says that nothing is left to stop', async () => {
    net({ 'GET /api/departments/web-design': { ...DEPT, live_task_id: 'j2-20261201-090000-0001' } })
    mountRun(<StopRun />, working)
    const dialog = await open()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('There is no work to stop any more.')
    expect(writes()).toEqual([])
  })

  it('a run that ended meanwhile says so in the question', async () => {
    net({ 'GET /api/departments/web-design': DEPT, [STOP]: () => errorEnvelope(409, 'ended', 'ended') })
    mountRun(<StopRun />, working)
    const dialog = await open()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('That run has already ended.')
  })

  it('a request that waits for its turn is taken back: the newest task is stopped, and the words say that nothing has begun', async () => {
    const LINE = { live_task_id: null, last_status: 'queued', last_task_id: TASK }
    net({ 'GET /api/departments/web-design': { ...DEPT, ...LINE }, [STOP]: { id: TASK } })
    mountRun(<StopRun />, { state: { status: 'waiting' }, dept: LINE })
    const dialog = await open()
    expect(dialog).toHaveTextContent('The team has not begun. Your request stays in the chat.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(writes()).toEqual([{ method: 'POST', url: `/api/tasks/${TASK}/stop`, body: {} }]))
  })

  it('says what stays when builders work, also while the row of the team still says that it starts', async () => {
    net()
    mountRun(<StopRun />, { ...working, dept: { last_status: 'starting' } })
    expect(await open()).toHaveTextContent('The 2 builders stop where they are. The 1 workflow that is built stays. You can go on from here at any time.')
  })

  it('is there only while the run of now is at work', () => {
    net()
    const page = mountRun(<StopRun />, { state: { status: 'waiting' } })
    expect(screen.queryByRole('button')).toBeNull()
    page.now({ state: {}, archived: true })
    expect(screen.queryByRole('button')).toBeNull()
    page.now({ archived: false })
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
    page.now({ run: 'j2-20261101-100000-aaaa' })
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('Go on from where it stopped (D699)', () => {
  const STOPPED = { live_task_id: null, last_status: 'stopped', last_task_id: TASK }
  function GoOn(): JSX.Element {
    const on = useGoOn()
    return (
      <>
        {on.can && <button onClick={on.start}>Go on</button>}
        {on.refused && <p role="alert">{on.refused}</p>}
        {on.gate}
      </>
    )
  }

  it('a stopped run can go on: a click posts to its own task, and the page keeps its last state until it works again', async () => {
    net({ ...OPEN_GATES, [`POST /api/tasks/${TASK}/continue`]: { id: 'tsk_0123456789ac' } })
    const page = mountRun(<GoOn />, { state: { status: 'waiting' }, dept: STOPPED })
    fireEvent.click(screen.getByRole('button', { name: 'Go on' }))
    await waitFor(() => expect(writes()).toEqual([{ method: 'POST', url: `/api/tasks/${TASK}/continue`, body: {} }]))
    await waitFor(() => expect(page.expect).toHaveBeenCalledTimes(1))
  })

  it('a refusal is said in words', async () => {
    net({ ...OPEN_GATES, [`POST /api/tasks/${TASK}/continue`]: () => errorEnvelope(409, 'no', 'no') })
    const page = mountRun(<GoOn />, { state: { status: 'waiting' }, dept: STOPPED })
    fireEvent.click(screen.getByRole('button', { name: 'Go on' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('That run cannot be continued: it did not stop, or it is part of a plan.')
    expect(page.expect).not.toHaveBeenCalled()
  })

  it('a step of a project of several teams cannot: the server refuses it', () => {
    net()
    mountRun(<GoOn />, { state: { status: 'waiting' }, dept: { ...STOPPED, project_id: 'prj_0123456789ab' } })
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('a team at work, one whose last run finished well, and a saved run cannot', () => {
    net()
    const page = mountRun(<GoOn />, {})
    expect(screen.queryByRole('button')).toBeNull()
    page.now({ state: { status: 'waiting' }, dept: { ...STOPPED, last_status: 'done' } })
    expect(screen.queryByRole('button')).toBeNull()
    page.now({ dept: STOPPED, run: 'j2-20261101-100000-aaaa' })
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('Start over', () => {
  const RESET = 'POST /api/reset?dept=web-design'
  const SAY = 'POST /api/say?dept=web-design'
  const run = { state: { status: 'waiting', usd: { used: 3, limit: 12 } }, chat: [said(1, 'user', 'Build a page'), said(2, 'identity', 'I will.')] }
  const LINES = 'GET /api/chats/cs_27a6fc733411/messages?after=0&limit=200'
  const chatOf = (attachments: object[] = []): object => ({ messages: [{ id: 1, role: 'user', text: 'Build a page', attachments }, { id: 2, role: 'agent', text: 'I will.' }], next_after: 2 })
  const net = (routes: RouteTable = {}): void => {
    h = routeFetch({ [LINES]: chatOf(), ...routes })
  }
  const open = (closed: () => void = () => undefined) => {
    const page = mountRun(<StartOver onClose={closed} />, run)
    return { page, dialog: screen.getByRole('dialog', { name: 'Start over?' }) }
  }

  it('says what becomes of the work, holds the request, and sends nothing until it is confirmed', () => {
    net()
    const { dialog } = open()
    expect(dialog).toHaveTextContent('What is built now moves to the earlier runs.')
    expect(within(dialog).getByLabelText('Your request')).toHaveValue('Build a page')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(writes()).toEqual([])
  })

  it('clears the run, then sends the request as it stands in the box, with the money of the run before', async () => {
    net({ ...OPEN_GATES, [RESET]: { ok: true }, [SAY]: { ok: true } })
    let closed = 0
    const { page, dialog } = open(() => (closed += 1))
    fireEvent.change(within(dialog).getByLabelText('Your request'), { target: { value: 'Build two pages' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start over' }))
    await waitFor(() => expect(closed).toBe(1))
    expect(writes()).toEqual([
      { method: 'POST', url: '/api/reset?dept=web-design' },
      { method: 'POST', url: '/api/say?dept=web-design', body: { text: 'Build two pages', start: true, usd_budget: 12 } },
    ])
    expect(page.expect).toHaveBeenCalled()
    expect(page.reload).toHaveBeenCalled()
    expect(inBox(TEAM).text).toBe('')
  })

  it('a request that is too long clears nothing', async () => {
    net({ ...OPEN_GATES })
    const { dialog } = open()
    fireEvent.change(within(dialog).getByLabelText('Your request'), { target: { value: 'x'.repeat(100001) } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start over' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Your request has 100,001 letters. 100,000 fit.')
    expect(writes()).toEqual([])
  })

  it('the files of the request go with it again, without the one you took out; one that is gone is named', async () => {
    net({ ...OPEN_GATES, [LINES]: chatOf([{ id: 'a', name: 'plan.md', kept: true }, { id: 'b', name: 'prices.csv', kept: true }, { id: 'c', name: 'old.pdf', kept: false }]), [RESET]: { ok: true }, [SAY]: { ok: true } })
    const { dialog } = open()
    expect(within(await within(dialog).findByRole('list', { name: 'Files that go with it' })).getAllByRole('listitem').map((n) => n.textContent)).toEqual(['plan.md', 'prices.csv'])
    expect(dialog).toHaveTextContent('old.pdf came with it too, but is not kept any more and does not go along.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove prices.csv' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start over' }))
    await waitFor(() => expect(writes()).toHaveLength(2))
    expect(writes()[1]!.body).toEqual({ text: 'Build a page', start: true, files: [{ id: 'a', name: 'plan.md' }], usd_budget: 12 })
  })

  it('files that cannot be read are no secret: it says that the words go alone, and reads them again', async () => {
    let n = 0
    net({ [LINES]: () => (n++ ? new Response(JSON.stringify(chatOf([{ id: 'a', name: 'plan.md' }])), { headers: { 'Content-Type': 'application/json' } }) : errorEnvelope(500, 'boom', 'boom')) })
    const { dialog } = open()
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('The files that came with it could not be read. Without them the team begins with the words alone.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }))
    expect(await within(dialog).findByText('plan.md')).toBeInTheDocument()
  })

  it('ends a run that waits for your answer before it clears it', async () => {
    net({ ...OPEN_GATES, 'GET /api/departments/web-design': { ...DEPT, last_status: 'waiting_user', last_task_id: TASK }, [`POST /api/tasks/${TASK}/stop`]: { id: TASK }, [RESET]: { ok: true }, [SAY]: { ok: true } })
    const { dialog } = open()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start over' }))
    await waitFor(() => expect(writes().map((c) => c.url)).toEqual([`/api/tasks/${TASK}/stop`, '/api/reset?dept=web-design', '/api/say?dept=web-design']))
  })

  it.each([[7.123456, 7.12], [0.004, 1]])('a budget of %s goes along as %s: whole cents, and at least the least that the server takes', async (limit, sent) => {
    net({ ...OPEN_GATES, [RESET]: { ok: true }, [SAY]: { ok: true } })
    mountRun(<StartOver onClose={() => undefined} />, { chat: [said(1, 'user', 'Build a page')], state: { status: 'waiting', outcome: 'Done', usd: { limit, used: 0 } } })
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }))
    await waitFor(() => expect(writes()).toHaveLength(2))
    expect(writes()[1]!.body).toMatchObject({ usd_budget: sent })
  })

  it('refused because a run is going on: it says so, and the request is not sent', async () => {
    net({ ...OPEN_GATES, [RESET]: () => errorEnvelope(409, 'busy', 'busy') })
    const { dialog } = open()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start over' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('A run is going on.')
    expect(writes()).toHaveLength(1)
  })

  it('a request that is refused says why and where the run before is; the next press only sends it again, and closed, the empty page holds it', async () => {
    net({ ...OPEN_GATES, [RESET]: { ok: true }, [SAY]: () => errorEnvelope(422, 'bad_budget', 'The budget is not a number') })
    let closed = 0
    const { page, dialog } = open(() => (closed += 1))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start over' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Your request was not sent. The budget is not a number. The run before is kept under “Earlier versions and runs”.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send it again' }))
    await waitFor(() => expect(writes()).toHaveLength(3))
    expect(writes().map((w) => w.url)).toEqual(['/api/reset?dept=web-design', '/api/say?dept=web-design', '/api/say?dept=web-design'])
    await within(dialog).findByRole('alert')
    expect(closed).toBe(0)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(closed).toBe(1)
    expect(inBox(TEAM).text).toBe('Build a page')
    expect(page.expect).not.toHaveBeenCalled()
    expect(page.reload).toHaveBeenCalled()
  })

  it('an empty request starts nothing', () => {
    net()
    const { dialog } = open()
    fireEvent.change(within(dialog).getByLabelText('Your request'), { target: { value: '  ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start over' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Write what the team should do.')
    expect(writes()).toEqual([])
  })
})

describe('Rename, in the place of the name', () => {
  const PUT = 'PATCH /api/teams/web-design'
  const LIST = { 'GET /api/departments': [], 'GET /api/needs-you': [] }
  const open = (routes: RouteTable = {}) => {
    net({ ...LIST, ...routes })
    const done: number[] = []
    const page = mountRun(<RenameProject onDone={() => done.push(1)} />)
    return { done, page, box: screen.getByRole('textbox', { name: 'Name of the project' }) as HTMLInputElement }
  }

  it('opens with the name marked; Enter keeps the new one, and leaving the box afterwards does not send it twice', async () => {
    const { box, done, page } = open({ [PUT]: { id: TEAM, name: 'Pulse two' } })
    expect(box).toHaveFocus()
    expect(box.value.slice(box.selectionStart ?? 0, box.selectionEnd ?? 0)).toBe('sutra-pulse')
    fireEvent.change(box, { target: { value: '  Pulse   two ' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => expect(done).toHaveLength(1))
    fireEvent.blur(box)
    await act(async () => undefined)
    expect(writes()).toEqual([{ method: 'PATCH', url: '/api/teams/web-design', body: { name: 'Pulse two' } }])
    expect(page.reload).toHaveBeenCalled()
    expect(done).toHaveLength(1)
  })

  it('Escape gives the old name back and sends nothing; so does a name that did not change', () => {
    const { box, done } = open()
    fireEvent.change(box, { target: { value: 'Something else' } })
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(done).toHaveLength(1)
    fireEvent.blur(box)
    expect(writes()).toEqual([])
    cleanup()
    h!.restore()
    const again = open()
    fireEvent.keyDown(again.box, { key: 'Enter' })
    expect(again.done).toHaveLength(1)
    expect(writes()).toEqual([])
  })

  it('a refused name stays in the box with the reason, which the box points at', async () => {
    const { box, done } = open({ [PUT]: () => errorEnvelope(409, 'name_taken', 'taken') })
    fireEvent.change(box, { target: { value: 'Taken' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    const why = await screen.findByRole('alert')
    expect(why.textContent).not.toBe('')
    expect(box).toHaveValue('Taken')
    expect(box).toBeInvalid()
    expect(box).toHaveAttribute('aria-describedby', why.id)
    expect(done).toEqual([])
    // a press somewhere else lets it go: the old name comes back, nothing is sent again, and the focus is not pulled back
    box.blur()
    await waitFor(() => expect(done).toHaveLength(1))
    expect(writes()).toHaveLength(1)
    expect(box).not.toHaveFocus()
  })
})
