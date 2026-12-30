/** Raw chat by its address: `team`, `run` and `fn` (what the links of other pages name), the words looked for, the page of the list and the open call.
 *  Every request is an EXACT method + URL; one that the table does not know fails the test. */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Link } from 'react-router-dom'
import { rawRoute } from '../lib/routes'
import { errorEnvelope } from '../test/liveHarness'
import { ENTRY, WEB, asked, callRow, calls, callsPage, callsUrl, closeRaw, fullCall, heads, openRaw, pane, unkeptRow, where } from '../test/openRaw'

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
    expect(screen.getByRole('searchbox', { name: 'Find a word in the one call' })).toBeInTheDocument()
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
  it('nor when the server does not know it at all', async () => {
    await openRaw({ ...WEB, 'GET /api/runlist?dept=gone': () => errorEnvelope(404, 'not_found', 'no'), 'GET /api/calls?dept=gone&offset=0&limit=50&order=new': () => errorEnvelope(404, 'not_found', 'no') }, '/raw?team=gone')
    expect(await screen.findByText('Its calls went with it. Choose another one above.')).toBeInTheDocument()
  })
  it('a deleted team whose calls the server still has shows them, and its field says that it was deleted', async () => {
    await openRaw({ ...WEB, 'GET /api/runlist?dept=gone': { live: '', runs: [] }, 'GET /api/calls?dept=gone&offset=0&limit=50&order=new': callsPage([callRow(1)], { project: { name: 'Shop', deleted: true } }), 'GET /api/call?dept=gone&id=1': fullCall(1) }, '/raw?team=gone')
    await waitFor(() => expect(heads()).toEqual(['Answer 1']))
    expect(menu('Project')).toHaveValue('gone')
    expect(within(menu('Project')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Web', 'Shop (deleted)'])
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
    [callsUrl('', { offset: 50 })]: callsPage(rows(80, 50), { total: 200, matched: 130, offset: 50 }),
    'GET /api/call?dept=web&run=r1&id=130': fullCall(130),
    'GET /api/call?dept=web&run=r1&id=80': fullCall(80),
    'GET /api/call?dept=web&run=r1&id=128': fullCall(128),
  }

  it('the next page takes the place of the first, and the pager counts what was found, not every call', async () => {
    const h = await openRaw(LONG, ENTRY)
    await waitFor(() => expect(heads()).toHaveLength(50))
    const pages = screen.getByRole('navigation', { name: 'Call pages' })
    expect(screen.getByText('1 to 50 of 130')).toBeInTheDocument()
    fireEvent.click(within(pages).getByRole('button', { name: 'The next page' }))
    await waitFor(() => expect(heads()[0]).toBe('Answer 80'))
    expect(heads()).toHaveLength(50)
    expect(within(calls()).getByRole('heading', { name: 'The calls' })).toHaveFocus() // the list is read from its top again
    expect(asked(h, '/api/calls')).toEqual([callsUrl(), callsUrl('', { offset: 50 })])
    expect(where()).toBe('/raw?team=web&run=r1&page=2')
  })

  it('the first call of the new page is the open one, marked in the list, also when another one was opened before', async () => {
    await openRaw(LONG, ENTRY)
    fireEvent.click(await within(await screen.findByRole('navigation', { name: 'The calls' })).findByTitle('Answer 128'))
    await within(pane()).findByRole('heading', { name: 'Answer 128' })
    expect(where()).toBe('/raw?team=web&run=r1&call=128')
    fireEvent.click(screen.getByRole('button', { name: 'The next page' }))
    await waitFor(() => expect(heads()[0]).toBe('Answer 80'))
    expect(await within(pane()).findByRole('heading', { name: 'Answer 80' })).toBeInTheDocument()
    expect(within(calls()).getByTitle('Answer 80')).toHaveAttribute('aria-pressed', 'true')
    expect(where()).toBe('/raw?team=web&run=r1&page=2')
  })

  it('a filter lets go of the open call', async () => {
    await openRaw({ ...LONG, [callsUrl('&fn=identity')]: callsPage(rows(130, 2)) }, `${ENTRY}&call=128`)
    await screen.findByRole('heading', { name: 'Answer 128' })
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

describe('the calls whose words were not kept', () => {
  const SOME = { ...WEB, [callsUrl()]: callsPage([callRow(2, { fn: 'audit' }), unkeptRow(1, { ok: false }), callRow(1), unkeptRow(0)], { unkept: 2 }) }

  it('stand in the list with who, when and what they cost, and the page does not say that every word is here', async () => {
    const h = await openRaw(SOME, ENTRY)
    await waitFor(() => expect(heads()).toEqual(['Answer 2', 'It broke off', 'Answer 1', 'Not kept word for word']))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('What the app and the models said to each other.')
    expect(screen.getByText(/2 of them were not kept word for word/)).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Find a word in all 2 calls' })).toBeInTheDocument()
    const line = within(calls()).getByTitle('Not kept word for word')
    expect(line).toHaveTextContent('Chief of Staff')
    expect(line).toHaveTextContent('10:20')
    expect(line).toHaveTextContent('Sonnet 5.6 5k $0.10')
    fireEvent.click(line)
    expect(await within(pane()).findByRole('heading', { name: 'Its words were not kept' })).toBeInTheDocument()
    expect(within(pane()).getByText(/10:20. 5,000 tokens read, 300 written, 40 s/)).toBeInTheDocument()
    expect(line).toHaveAttribute('aria-pressed', 'true')
    expect(where()).toBe(`${ENTRY}&call=u0`)
    expect(asked(h, '/api/call?')).toEqual(['GET /api/call?dept=web&run=r1&id=2'])
  })

  it('an agent of which no call was kept has no whole session to show, also when the address asks for one', async () => {
    const NONE = { ...WEB, [callsUrl()]: callsPage([callRow(2, { fn: 'identity' }), unkeptRow(0, { fn: 'audit' })], { unkept: 1, fns: [{ fn: 'identity', calls: 1, usd: 0.1, unkept: 0 }, { fn: 'audit', calls: 1, usd: 0.2, unkept: 1 }] }) }
    const h = await openRaw(NONE, `${ENTRY}&call=u0&show=session`)
    await waitFor(() => expect(heads()).toHaveLength(2))
    expect(await within(pane()).findByRole('heading', { name: 'Its words were not kept' })).toBeInTheDocument()
    expect(within(pane()).getByRole('radio', { name: 'Whole session' })).toBeDisabled()
    expect(within(pane()).getByRole('radio', { name: 'This call' })).toBeChecked()
    expect(asked(h, '/agents')).toEqual([])
  })

  it('a run whose only call broke off is not a run that asked nothing', async () => {
    await openRaw({ ...WEB, [callsUrl()]: callsPage([unkeptRow(0, { ok: false })], { unkept: 1 }) }, ENTRY)
    expect(await screen.findByText(/This call broke off before its answer was whole/)).toBeInTheDocument()
    expect(screen.queryByText(/before it asked a model anything/)).toBeNull()
    expect(screen.queryByRole('searchbox')).toBeNull()
  })

  it('one that is not on this page of the list says so', async () => {
    await openRaw(SOME, `${ENTRY}&call=u7`)
    expect(await screen.findByRole('heading', { name: 'This call is not in this part of the list' })).toBeInTheDocument()
  })
})

describe('a run that went on from another one', () => {
  const runs = { live: '', runs: [{ id: 'r1', title: 'Launch', status: 'done', when: '2025-05-03T12:00:00' }, { id: 'r0', title: 'Launch', status: 'stopped', when: '2025-05-02T12:00:00' }] }
  it('says where the calls of that one stand', async () => {
    await openRaw({ ...WEB, 'GET /api/runlist?dept=web': runs, [callsUrl()]: callsPage([callRow(9)], { after: 'r0' }), 'GET /api/call?dept=web&run=r1&id=9': fullCall(9) }, ENTRY)
    expect(await screen.findByRole('link', { name: 'Its calls stand there' })).toHaveAttribute('href', '/raw?run=r0&team=web')
    expect(screen.getByText(/It went on from the run of 2 May 2025\./)).toBeInTheDocument()
  })
  it('also when it has no call of its own yet, and without a link when that run is not here', async () => {
    await openRaw({ ...WEB, [callsUrl()]: callsPage([], { after: 'r0' }) }, ENTRY)
    expect(await screen.findByText(/It went on from an earlier run\./)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Its calls stand there' })).toBeNull()
  })
})
