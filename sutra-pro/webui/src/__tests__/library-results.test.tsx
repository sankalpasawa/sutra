import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { findResults, kindsOf, mapResults } from '../api/results'
import { resultRows, wireResult } from '../test/fixtures/library'
import { jsonResponse, errorEnvelope } from '../test/liveHarness'
import { mountLibrary, teardownLibrary, where } from '../test/libraryKit'

/** The shelf of results: what every project made, and one result beside it with its files, its checks and what another agent reads. */
afterEach(teardownLibrary)

const ALL = 'GET /api/results'
const PROGRAM = { type: 'csv-tidy', label: 'Program', is_program: true, file_count: 2, files: [{ path: 'program/main.py', bytes: 20 }, { path: 'program/test_main.py', bytes: 30 }] }
const names = (): string[] => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('button')[0].textContent ?? '')
const open = async (row: object, over: object = {}): Promise<{ panel: HTMLElement; net: Awaited<ReturnType<typeof mountLibrary>>['net'] }> => {
  const { net } = await mountLibrary('/library?tab=artifacts&entry=j2-run1', { [ALL]: [row], ...over })
  return { panel: await screen.findByRole('complementary', { name: 'Result' }), net }
}

describe('the shelf', () => {
  it('lists every project together, so no team has to be picked first', async () => {
    await mountLibrary('/library?tab=artifacts', { [ALL]: [wireResult(1), wireResult(2, { team: 'web-design', team_name: 'Web design', ended_at: '2020-05-02T10:00:00Z' })] })
    await screen.findByText('Result 1')
    expect(screen.getByText('2 results from 2 projects since 2 May 2020. Each one keeps the files, the checks and the way it was made.')).toBeInTheDocument()
    const row = screen.getByRole('button', { name: 'Result 1' }).closest('[role="row"]')
    for (const words of ['Web', 'Report', '2 files', '4 of 5']) expect(row).toHaveTextContent(words)
  })

  it('an address with a team chooses that project, and the choice is in the address', async () => {
    await mountLibrary('/library?tab=artifacts&team=web-design', { [ALL]: [wireResult(1), wireResult(2, { team: 'web-design', team_name: 'Web design' })] })
    await screen.findByText('Result 2')
    expect(names()).toEqual(['Result 2'])
    fireEvent.change(screen.getByRole('combobox', { name: 'Project' }), { target: { value: '' } })
    await waitFor(() => expect(names()).toEqual(['Result 1', 'Result 2']))
    expect(where()).toBe('/library?tab=artifacts')
  })

  it('finds by title, project, kind and file name without another read, ten on a page', async () => {
    const { net } = await mountLibrary('/library?tab=artifacts', { [ALL]: resultRows(1, 24) })
    await screen.findByText('Result 1')
    expect(names()).toHaveLength(10)
    fireEvent.click(screen.getByRole('button', { name: 'The next page' }))
    await waitFor(() => expect(names()[0]).toBe('Result 11'))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a result' }), { target: { value: 'REPORT-23' } })
    await waitFor(() => expect(names()).toEqual(['Result 23']))
    expect(net.calls().filter((c) => c.url === '/api/results')).toHaveLength(1)
  })

  it('a run that stopped is not called finished', async () => {
    await mountLibrary('/library?tab=artifacts', { [ALL]: [wireResult(1, { status: 'stopped', checks: {} })] })
    await screen.findByText('Result 1')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Everything the teams made.')
    const row = screen.getByText('Result 1').closest('[role="row"]')
    expect(within(row as HTMLElement).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Result 1stopped', 'Web', 'Report', '2 files', 'not recorded', '30 Nov'])
  })

  it('two results of one name and one day are told apart by the clock', async () => {
    const at = (h: number): Record<string, unknown> => ({ title: 'The same', ended_at: new Date(2020, 4, 2, h, 30).toISOString() })
    await mountLibrary('/library?tab=artifacts', { [ALL]: [wireResult(1, at(9)), wireResult(2, at(15)), wireResult(3, { ended_at: new Date(2020, 4, 2, 11).toISOString() })] })
    await screen.findByText('Result 3')
    expect(screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[5]!.textContent)).toEqual(['2 May 2020, 09:30', '2 May 2020, 15:30', '2 May 2020'])
  })

  it('points nobody looked at are not checked, never missing', async () => {
    const asked = (passed: number, of: number, unchecked: number): Record<string, unknown> => ({ checks: { workflows: null, asked: of ? { passed, of } : null, unchecked } })
    await mountLibrary('/library?tab=artifacts', { [ALL]: [wireResult(1, asked(0, 0, 42)), wireResult(2, asked(40, 40, 2))] })
    await screen.findByText('Result 1')
    const checks = (name: string): string | null | undefined => screen.getByRole('button', { name }).closest('[role="row"]')?.children[4]?.textContent
    expect([checks('Result 1'), checks('Result 2')]).toEqual(['not checked', '40 of 40'])
    fireEvent.click(screen.getByRole('button', { name: 'Result 1' }))
    const panel = await screen.findByRole('complementary', { name: 'Result' })
    expect(panel).toHaveTextContent('You asked fornot checked')
    fireEvent.click(screen.getByRole('button', { name: 'Result 2' }))
    await waitFor(() => expect(screen.getByRole('complementary', { name: 'Result' })).toHaveTextContent('You asked for40 of 40 are there, 2 not checked'))
  })

  it('says when there is nothing, when nothing matches, and when it could not be read', async () => {
    const first = await mountLibrary('/library?tab=artifacts')
    expect(await screen.findByText('Nothing is finished yet')).toBeInTheDocument()
    first.unmount()
    teardownLibrary()
    const second = await mountLibrary('/library?tab=artifacts&q=zzz', { [ALL]: resultRows(1, 1) })
    expect(await screen.findByText('No result matches “zzz”')).toBeInTheDocument()
    second.unmount()
    teardownLibrary()
    await mountLibrary('/library?tab=artifacts', { [ALL]: () => errorEnvelope(500, 'internal', 'x') })
    expect(await screen.findByText('The results could not be read')).toBeInTheDocument()
  })
})

describe('one result', () => {
  it('says what it is, what was checked, and opens the run and each file', async () => {
    const { panel } = await open(wireResult(1))
    expect(panel).toHaveTextContent('Report, 2 files. Web finished it 30 Nov')
    expect(panel).toHaveTextContent('3 of 3 built')
    expect(panel).toHaveTextContent('4 of 5 are there')
    expect(within(panel).getByRole('link', { name: 'Open it' })).toHaveAttribute('href', '/team/web?run=j2-run1&tab=result')
    expect(within(panel).getByRole('link', { name: 'report-1.md' })).toHaveAttribute('href', '/team/web?file=out%2Freport-1.md&run=j2-run1&tab=files')
    expect(within(panel).queryByRole('button', { name: 'Pass on' })).toBeNull()
  })

  it('reads the data for other agents only when it is opened', async () => {
    const read = 'GET /api/artifact?name=out%2Fnumbers-1.json&run=j2-run1&dept=web'
    const { panel, net } = await open(wireResult(1), { [read]: () => new Response('{"total": 1694}') })
    expect(net.calls().some((c) => c.url.startsWith('/api/artifact'))).toBe(false)
    fireEvent.click(within(panel).getByRole('button', { name: /What another agent reads/ }))
    expect(await within(panel).findByText(/1694/)).toBeInTheDocument()
  })

  it('a file is opened in its own app or shown in its folder, and a refusal is said in the server’s words', async () => {
    const { panel, net } = await open(wireResult(1), { 'POST /api/artifact/open?dept=web': () => jsonResponse({ ok: false, error: 'That kind of file is not opened from here.' }, 409), 'POST /api/artifact/folder?dept=web': { ok: true } })
    const menu = async (item: string): Promise<void> => {
      fireEvent.click(within(panel).getByRole('button', { name: 'More for report-1.md' }))
      fireEvent.click(await screen.findByRole('menuitem', { name: item }))
    }
    await menu('Open in its own app')
    expect(await screen.findByText('That kind of file is not opened from here.')).toBeInTheDocument()
    expect(net.calls().at(-1)).toMatchObject({ method: 'POST', body: { name: 'out/report-1.md', run: 'j2-run1' } })
    await menu('Show it in its folder')
    await waitFor(() => expect(net.calls().at(-1)).toMatchObject({ method: 'POST', url: '/api/artifact/folder?dept=web', body: { name: 'out/report-1.md', run: 'j2-run1' } }))
  })

  it('a program says how it is started and how its tests went, only as recorded, and can be passed on', async () => {
    const facts = 'GET /api/artifact/program?run=j2-run1&type=csv-tidy&dept=web'
    const { panel } = await open(wireResult(1, { parts: [PROGRAM] }), { [facts]: { program: { entry: ['main.py'], command: ['python', 'main.py'], real_run: { status: 'passed', time: '2026-11-28T10:00:00Z' }, tests: [{ file: 'test_main.py', pass: true, evidence: '7 passed' }] } } })
    expect(await within(panel).findByText('python main.py')).toBeInTheDocument()
    expect(panel).toHaveTextContent('1 of 1 passed')
    expect(panel).toHaveTextContent('went well.')
    expect(within(panel).getByRole('button', { name: 'Pass on' })).toBeInTheDocument()
  })

  it('a program that never did real work says so', async () => {
    const facts = 'GET /api/artifact/program?run=j2-run1&type=csv-tidy&dept=web'
    const { panel } = await open(wireResult(1, { parts: [PROGRAM] }), { [facts]: { program: { entry: ['main.py'], command: ['python', 'main.py'], real_run: null, tests: [] } } })
    expect(await within(panel).findByText('This program has not been run for real yet.')).toBeInTheDocument()
  })

  it('a program with nothing recorded, or whose record cannot be read, invents nothing', async () => {
    const facts = 'GET /api/artifact/program?run=j2-run1&type=csv-tidy&dept=web'
    const { panel, net } = await open(wireResult(1, { parts: [PROGRAM] }), { [facts]: () => errorEnvelope(500, 'internal', 'down') })
    await waitFor(() => expect(net.calls().some((c) => c.url.startsWith('/api/artifact/program'))).toBe(true))
    expect(within(panel).getByRole('link', { name: 'main.py' })).toBeInTheDocument()
    expect(within(panel).queryByText('How to start it')).toBeNull()
    expect(within(panel).queryByText('Its tests')).toBeNull()
  })

  it('an address with a result that is gone says so', async () => {
    await mountLibrary('/library?tab=artifacts&entry=j2-gone', { [ALL]: resultRows(1, 1) })
    expect(await screen.findByText('This result is not here')).toBeInTheDocument()
  })
})

describe('the mapping', () => {
  it('drops a row without a project, a run or anything made; a count that was not recorded is none, never zero', () => {
    expect(mapResults([{ run: 'r' }, wireResult(1, { parts: [] }), 'x', null])).toEqual([])
    expect(mapResults({})).toEqual([])
    const [r] = mapResults([wireResult(1, { checks: { workflows: { passed: 9, of: 3 }, asked: { passed: 0, of: 0 } }, title: '' })])
    expect(r).toMatchObject({ workflows: { passed: 3, of: 3 }, asked: null, title: 'A result', finished: true })
  })

  it('a part that is named by its file is called by its kind', () => {
    const part = (label: string): object => ({ ...PROGRAM, label })
    expect(kindsOf(mapResults([wireResult(1, { parts: [part('plan.md'), part('numbers.csv'), part('Report 2.0 of today')] })])[0])).toEqual(['Text', 'Table', 'Report 2.0 of today'])
  })

  it('every word typed must be somewhere, and a kind and a project narrow it', () => {
    const all = mapResults([wireResult(1), wireResult(2, { team: 'b', team_name: 'Bakery', parts: [PROGRAM, PROGRAM] })])
    expect(kindsOf(all[1])).toEqual(['Program'])
    const found = (f: Parameters<typeof findResults>[1]): string[] => findResults(all, f).map((r) => r.title)
    expect(found({})).toEqual(['Result 1', 'Result 2'])
    expect(found({ q: 'bakery main.py' })).toEqual(['Result 2'])
    expect(found({ q: 'bakery report' })).toEqual([])
    expect(found({ kind: 'Report' })).toEqual(['Result 1'])
    expect(found({ team: 'b', kind: 'Report' })).toEqual([])
  })
})
