/** Raw chat by its address: `team`, `run` and `fn` (what the links of other pages name), the words looked for, the page of the list and the open call.
 *  Every request is an EXACT method + URL; one that the table does not know fails the test. */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Link } from 'react-router-dom'
import { rawRoute } from '../lib/routes'
import { errorEnvelope } from '../test/liveHarness'
import { ENTRY, WEB, asked, callRow, calls, callsPage, callsUrl, closeRaw, fullCall, heads, openRaw, pane, where } from '../test/openRaw'

afterEach(closeRaw)
const menu = (name: string): HTMLElement => screen.getByRole('combobox', { name })

describe('the links of other pages', () => {
  it('a team, a run and an agent: the first list that is read is theirs', async () => {
    const h = await openRaw({ ...WEB, [callsUrl('&fn=audit')]: callsPage([callRow(2, { fn: 'audit' })], { total: 2, matched: 1, fns: [{ fn: 'audit', calls: 1 }] }) }, rawRoute({ team: 'web', run: 'r1', fn: 'audit' }))
    await waitFor(() => expect(heads()).toEqual(['Answer 2']))
    expect(asked(h, '/api/calls')).toEqual([callsUrl('&fn=audit')])
    expect(menu('Project')).toHaveValue('web')
    expect(menu('Run')).toHaveValue('r1')
    expect(menu('Who')).toHaveValue('audit')
    expect(h.unmatched()).toEqual([])
  })

  it('without a run: the newest run of the team, and the menu says which that is', async () => {
    const h = await openRaw({ ...WEB, [callsUrl('', { run: '' })]: callsPage([callRow(1)]), 'GET /api/call?dept=web&id=1': fullCall(1) }, '/raw?team=web')
    await waitFor(() => expect(menu('Run')).toHaveValue('r1'))
    expect(asked(h, '/api/calls')).toEqual([callsUrl('', { run: '' })])
    expect(h.unmatched()).toEqual([])
  })

  const TWO = { ...WEB, 'GET /api/departments': [{ id: 'old', name: 'Old' }, { id: 'web', name: 'Web' }] }
  it('without anything: the team that worked last', async () => {
    const standing = [{ id: 'old', runs: 1, last_at: '2026-04-01T09:00:00Z' }, { id: 'web', runs: 1, last_at: '2026-05-01T09:00:00Z' }]
    await openRaw({ ...TWO, 'GET /api/chart/standing': standing, [callsUrl('', { run: '' })]: callsPage([callRow(1)]), 'GET /api/call?dept=web&id=1': fullCall(1) }, '/raw')
    await waitFor(() => expect(heads()).toEqual(['Answer 1']))
    expect(menu('Project')).toHaveValue('web')
    expect(within(menu('Project')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Web', 'Old'])
  })

  it('and when nobody can say which that is, the first one', async () => {
    await openRaw({ ...TWO, 'GET /api/chart/standing': () => errorEnvelope(500, 'boom', 'no'), 'GET /api/runlist?dept=old': { live: '', runs: [] }, 'GET /api/calls?dept=old&offset=0&limit=50&order=new': callsPage([], { run: '' }) }, '/raw')
    expect(await screen.findByText('This project has not run.')).toBeInTheDocument()
    expect(menu('Project')).toHaveValue('old')
  })

  it('a link that is followed while the page is open leads there', async () => {
    const table = { ...WEB, 'GET /api/departments': [{ id: 'web', name: 'Web' }, { id: 'ops', name: 'Ops' }], 'GET /api/chart/standing': [], 'GET /api/runlist?dept=ops': { live: '', runs: [{ id: 'r9', title: 'Older', status: 'done', when: '' }] }, 'GET /api/calls?dept=ops&run=r9&offset=0&limit=50&order=new': callsPage([callRow(9)], { run: 'r9' }), 'GET /api/call?dept=ops&run=r9&id=9': fullCall(9) }
    const h = await openRaw(table, ENTRY, <Link to="/raw?team=ops&run=r9">go to ops</Link>)
    await waitFor(() => expect(heads()).toHaveLength(2))
    fireEvent.click(screen.getByText('go to ops'))
    await waitFor(() => expect(heads()).toEqual(['Answer 9']))
    expect(menu('Project')).toHaveValue('ops')
    expect(h.unmatched()).toEqual([])
  })

  it('a team that is not here any more is not answered with the calls of another one', async () => {
    await openRaw({ ...WEB, 'GET /api/runlist?dept=gone': { live: '', runs: [] }, 'GET /api/calls?dept=gone&offset=0&limit=50&order=new': callsPage([]) }, '/raw?team=gone')
    expect(await screen.findByRole('heading', { name: 'This project is not here any more' })).toBeInTheDocument()
  })
})

describe('the menus and the search', () => {
  it('another run drops the workflow, which belongs to the old one, and keeps a job', async () => {
    const table = {
      ...WEB,
      'GET /api/runlist?dept=web': { live: '', runs: [{ id: 'r1', title: 'Launch', status: 'running', when: '' }, { id: 'r2', title: 'Older', status: 'done', when: '' }] },
      [callsUrl('&fn=W-1')]: callsPage([callRow(1, { fn: 'W-1' })], { fns: [{ fn: 'W-1', calls: 1 }] }),
      'GET /api/map?dept=web&run=r1': { schema: 'map/1', run: 'r1', nodes: [], edges: [], workflows: [{ id: 'W-1', name: 'Opening hours', status: 'done' }], groups: [] },
      'GET /api/state?dept=web&since=1000000000&run=r1': { status: 'saved' },
      [callsUrl('', { run: 'r2' })]: callsPage([callRow(7)], { run: 'r2' }),
      'GET /api/call?dept=web&run=r2&id=7': fullCall(7),
      [callsUrl('&fn=identity', { run: 'r2' })]: callsPage([callRow(7)], { run: 'r2' }),
      [callsUrl('&fn=identity')]: callsPage([callRow(1)]),
    }
    const h = await openRaw(table, `${ENTRY}&fn=W-1`)
    await waitFor(() => expect(within(menu('Who')).getByRole('option', { name: 'Builder, W1 Opening hours (1)' })).toBeInTheDocument())
    expect(within(menu('Run')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Now, Launch', 'Older'])
    fireEvent.change(menu('Run'), { target: { value: 'r2' } })
    await waitFor(() => expect(heads()).toEqual(['Answer 7']))
    expect(where()).toBe('/raw?team=web&run=r2')
    fireEvent.change(menu('Who'), { target: { value: 'identity' } })
    await waitFor(() => expect(where()).toBe('/raw?team=web&run=r2&fn=identity'))
    fireEvent.change(menu('Run'), { target: { value: 'r1' } })
    await waitFor(() => expect(where()).toBe('/raw?team=web&run=r1&fn=identity'))
    expect(h.unmatched()).toEqual([])
  })

  it('the words are looked for by the server, once after a pause, and stand in the address', async () => {
    const h = await openRaw({ ...WEB, [callsUrl('&q=menu')]: callsPage([callRow(1)], { total: 2, matched: 1 }) }, ENTRY)
    const box = await screen.findByRole('searchbox', { name: 'Find a word in all 2 calls' })
    for (const value of ['m', 'me', ' menu ']) fireEvent.change(box, { target: { value } })
    expect(asked(h, '/api/calls')).toEqual([callsUrl()])
    await waitFor(() => expect(heads()).toEqual(['Answer 1']))
    expect(asked(h, '/api/calls')).toEqual([callsUrl(), callsUrl('&q=menu')])
    expect(where()).toBe('/raw?team=web&run=r1&q=menu')
  })

  it('no call with those words: it says so and leads back to all of them', async () => {
    await openRaw({ ...WEB, [callsUrl('&q=zebra')]: callsPage([], { total: 2, matched: 0 }) }, `${ENTRY}&q=zebra`)
    expect(await screen.findByRole('heading', { name: 'No call with “zebra”' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show all calls' }))
    await waitFor(() => expect(heads()).toHaveLength(2))
    expect(where()).toBe('/raw?team=web&run=r1')
  })
})

describe('the pages of the list', () => {
  const rows = (from: number, n: number): Record<string, unknown>[] => Array.from({ length: n }, (_, i) => callRow(from - i))
  const LONG = {
    ...WEB,
    [callsUrl()]: callsPage(rows(130, 50), { total: 200, matched: 130 }),
    [callsUrl('', { offset: 50 })]: callsPage(rows(80, 50), { total: 200, matched: 130 }),
    'GET /api/call?dept=web&run=r1&id=130': fullCall(130),
    'GET /api/call?dept=web&run=r1&id=80': fullCall(80),
    'GET /api/call?dept=web&run=r1&id=128': fullCall(128),
  }

  it('the next page takes the place of the first, and the pager counts what was found, not every call', async () => {
    const h = await openRaw(LONG, ENTRY)
    await waitFor(() => expect(heads()).toHaveLength(50))
    const pages = screen.getByRole('navigation', { name: 'Call pages' })
    expect(pages).toHaveTextContent('1 to 50 of 130')
    fireEvent.click(within(pages).getByRole('button', { name: 'The next page' }))
    await waitFor(() => expect(heads()[0]).toBe('Answer 80'))
    expect(heads()).toHaveLength(50)
    expect(asked(h, '/api/calls')).toEqual([callsUrl(), callsUrl('', { offset: 50 })])
    expect(where()).toBe('/raw?team=web&run=r1&page=2')
  })

  it('a call that was opened stays open when the page is turned, and a filter lets go of it', async () => {
    await openRaw({ ...LONG, [callsUrl('&fn=identity')]: callsPage(rows(130, 2)) }, ENTRY)
    fireEvent.click(await within(await screen.findByRole('navigation', { name: 'The calls' })).findByTitle('Answer 128'))
    await within(pane()).findByRole('heading', { name: 'Answer 128' })
    expect(where()).toBe('/raw?team=web&run=r1&call=128')
    fireEvent.click(screen.getByRole('button', { name: 'The next page' }))
    await waitFor(() => expect(heads()[0]).toBe('Answer 80'))
    expect(within(pane()).getByRole('heading', { name: 'Answer 128' })).toBeInTheDocument()
    fireEvent.change(menu('Who'), { target: { value: 'identity' } })
    await waitFor(() => expect(where()).toBe('/raw?team=web&run=r1&fn=identity'))
  })
})

it('the newest call opens by itself and stays open while newer ones come in', async () => {
  let list = callsPage([callRow(1)], { live: true })
  await openRaw({ ...WEB, [callsUrl()]: () => list, 'GET /api/agent-live?dept=web&run=r1': { at: 1, agents: {} } }, ENTRY)
  await screen.findByRole('heading', { name: 'Answer 1' })
  list = callsPage([callRow(2), callRow(1)], { live: false })
  await waitFor(() => expect(heads()).toEqual(['Answer 2', 'Answer 1']), { timeout: 4000 })
  await act(async () => undefined)
  expect(within(pane()).getByRole('heading', { name: 'Answer 1' })).toBeInTheDocument()
  expect(within(calls()).getByTitle('Answer 1')).toHaveAttribute('aria-pressed', 'true')
}, 10_000)
