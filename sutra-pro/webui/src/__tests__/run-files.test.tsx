/** The Files tab of a run: the list in its groups, and the one file that is open beside it, in the viewer for its kind. Every URL is asserted exactly. */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FilesView } from '../screens/team/files/FilesView'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { T0, call, file, flow, mountRun } from '../test/runKit'
import type { Given, Mounted } from '../test/runKit'
import { NOTHING_SCORED } from '../test/fixtures/teamNeighbours'

const D = 'dept=web-design'
const plain = (body: string) => (): Response => new Response(body, { status: 200, headers: { 'Content-Type': 'text/plain' } })
const gone = (): Response => new Response('', { status: 404 })
const read = (name: string): string => `GET /api/artifact?name=${encodeURIComponent(name)}&${D}`
const item = (path: string, over: object = {}): object => ({ name: path, label: path, form: 'doc', file: path, type: path, ...over })
const listing = (deliverables: object[], records: object[] = []): object => ({ deliverables, records })
const yours = (...files: object[]): object => ({ files, totals: {}, mode: 'whole', limits: {} })
const RECEIPTS = [
  { atom: 'W-1.a1', type: 'test-passed', check: 'the reader finds every row', target: 'tests/test_read.py', pass: true, attempt: 1, by: 'code', actual: '14 passed', evidence: '14 passed in 0.2s' },
  { atom: 'W-2.a1', type: 'test-passed', check: 'the page opens', target: 'tests/test_page.py', pass: false, attempt: 1, by: 'code', actual: '1 failed', evidence: 'AssertionError' },
].map((r) => JSON.stringify(r)).join('\n')

const FLOWS = [flow('W-1', { name: 'Read the file', files: [file('app/read.py'), file('app/page.html')] }), flow('W-2', { name: 'Draw it', files: [file('app/shot.png'), file('app/rows.csv')], reads: ['W-1'] })]

let h: Harness | null = null
const made: Blob[] = [], freed: string[] = []
beforeEach(() => {
  made.length = freed.length = 0
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => (made.push(b), `blob:${made.length}`), revokeObjectURL: (u: string) => freed.push(u) }))
})
afterEach(() => {
  cleanup()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
  vi.unstubAllGlobals()
})

function boot(routes: RouteTable = {}, given: Given = {}): Mounted {
  h = routeFetch({
    [`GET /api/artifacts?${D}`]: listing([item('app/page.html', { form: 'page' })]),
    [`GET /api/artifacts/groups?${D}`]: { schema: 'artifacts-groups/1', main: null, groups: [] },
    [read('receipts.jsonl')]: gone,
    [`GET /api/board?${D}`]: { entries: [] },
    'GET /api/teams/web-design/files': yours(),
    [`GET /api/audit-scores?${D}`]: NOTHING_SCORED,
    [read('app/page.html')]: plain('<h1>Hi</h1>'),
    [read('app/read.py')]: plain('import csv\n\nprint(1)\n'),
    ...routes,
  })
  return mountRun(<FilesView />, { state: { status: 'waiting', outcome: 'Done' }, flows: FLOWS, ...given, view: { tab: 'files', ...given.view } })
}
const list = (): Promise<HTMLElement> => screen.findByRole('navigation', { name: 'Files' })
const names = (nav: HTMLElement): string[] => within(nav).getAllByRole('button').flatMap((b) => b.querySelector('.k-gr')?.textContent ?? [])
const open = async (name: string | RegExp): Promise<void> => void fireEvent.click(within(await list()).getByRole('button', { name }))
const reads = (): string[] => h!.calls().map((c) => `${c.method} ${c.url}`).filter((u) => u.startsWith('GET /api/artifact?') && !u.includes('receipts.jsonl'))

describe('the list', () => {
  it('what the team made with the workflow that wrote it, the papers, what came from you, and the records', async () => {
    boot(
      {
        [`GET /api/artifacts?${D}`]: listing([item('app/page.html')], [item('site/prd.md'), item('audits.json', { label: 'Audits', name: 'Audits' })]),
        'GET /api/teams/web-design/files': yours({ id: 'pf_1', name: 'classes.csv', kind: 'text', size: 9, chars: 9, enabled: true, added_at: '2026-12-01T08:00:00Z', reference_only: false }),
        [`GET /api/board?${D}`]: { entries: [{ id: 'q1', asked_by: 'W-2', to: 'identity', question: 'Which colour?', answer: 'Blue.', answered_by: 'identity', status: 'answered' }] },
        [read('receipts.jsonl')]: plain(RECEIPTS),
      },
      { state: { status: 'waiting', outcome: 'Done', docset_files: [{ kind: 'prd', md: 'site/prd.md', docx: '', label: 'Product requirements' }] } },
    )
    const nav = await list()
    expect(names(nav).join()).toBe(['read.py', 'page.html', 'shot.png', 'rows.csv', 'Product requirements', 'classes.csv', 'Tests', 'Asked in the team', 'Records of the run'].join())
    expect(within(nav).getByRole('button', { name: /read\.py/ })).toHaveTextContent('W1')
    fireEvent.click(within(nav).getByRole('button', { name: /Records of the run/ }))
    expect(within(nav).getByRole('button', { name: /^Audits/ })).toBeInTheDocument()
  })

  it('finds a file by its name or its workflow, and says when none fits', async () => {
    boot({}, { view: { file: 'app/read.py' } })
    const nav = await list()
    const find = within(nav).getByRole('searchbox', { name: 'Find a file' })
    fireEvent.change(find, { target: { value: 'draw it' } })
    expect(names(nav)).toEqual(['shot.png', 'rows.csv'])
    fireEvent.change(find, { target: { value: 'zzz' } })
    expect(within(nav).getByText('No file fits.')).toBeInTheDocument()
  })

  it('no files yet: says so, never a blank page; a failed read says it and is tried again', async () => {
    let no = true
    boot({ [`GET /api/artifacts?${D}`]: () => (no ? errorEnvelope(500, 'internal', 'boom') : new Response(JSON.stringify(listing([])), { headers: { 'Content-Type': 'application/json' } })) }, { flows: [] })
    expect(await screen.findByText('The files could not be read')).toBeInTheDocument()
    no = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('No files yet')).toBeInTheDocument()
  })
})

describe('an open file', () => {
  it('code with its line numbers, who made it, who reads it, and what can be done with it', async () => {
    const page = boot({}, { view: { file: 'app/read.py' } })
    const view = await screen.findByRole('region', { name: 'read.py' })
    expect(await within(view).findByLabelText('Code')).toHaveTextContent('import csv')
    expect(view.querySelector('.fb-gutter')).toHaveTextContent('1 2 3')
    expect(within(view).getByRole('link', { name: 'Download' })).toHaveAttribute('href', `/api/artifact?name=app%2Fread.py&${D}`)
    fireEvent.click(within(view).getByRole('button', { name: 'W1 Read the file' }))
    fireEvent.click(within(view).getByRole('button', { name: '1 workflow' }))
    expect(page.went).toEqual([{ side: 'workflow', of: 'W-1' }, { tab: 'map', at: 'W-1', through: true }])
  })

  it.each([[900, 'words'], [300, 'signs'], [100, 'line']])('in a bar with %i px for the line of who made and who reads the file the words of the buttons go first, then the line gets a row of its own, whole', async (room, fit) => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(room)
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return !this.classList.contains('rf-by') ? 0 : this.parentElement!.dataset.fit === 'words' ? 420 : 200
    })
    boot()
    await open(/read\.py/)
    const bar = within(await screen.findByRole('region', { name: 'read.py' }))
    expect(bar.getByText(/^made by/)).toHaveTextContent('made by W1 Read the file')
    expect(bar.getByText(/read by/)).toHaveTextContent(', read by 1 workflow')
    expect(bar.getByRole('button', { name: 'Open the folder' }).closest('header')!.dataset.fit).toBe(fit)
    vi.restoreAllMocks()
  })
  it('says over what is in it when the Reviewer did not pass the work it belongs to, and nothing when it did', async () => {
    const judged = (path: string, items: number[]): object => ({ path, result: 'NEEDS_REVISION', passed: false, items })
    const point = (item: number, verdict: string): object => ({ item, verdict, passed: verdict === 'PASS' })
    const steps = [{ ref: 'W-1', name: 'Read', items: [point(1, 'PASS'), point(4, 'NEEDS_REVISION'), point(7, 'BLOCKED_BY_EVIDENCE')] }]
    const page = boot({ [`GET /api/audit-scores?${D}`]: { ...NOTHING_SCORED, steps, files: [judged('app/read.py', [1, 4, 7]), judged('app/rows.csv', [1, 7])] }, [read('app/rows.csv')]: plain('a,b\n1,2\n') }, { view: { file: 'app/read.py' } })
    expect(await screen.findByText(/^1 of the 3 things that this file is for is not met\./)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'See what is met' }))
    expect(page.went).toEqual([{ tab: 'result' }])
    await open(/rows\.csv/)
    await screen.findByRole('table')
    expect(screen.queryByText(/not met/)).toBeNull()
  })

  it('says whether the checks of the workflow that made it passed; a press shows its own tests and what was fixed', async () => {
    const rows = [...RECEIPTS.split('\n'), JSON.stringify({ atom: 'W-1.a1', type: 'test-passed', check: 'a row without a date', target: 'tests/test_dates.py', pass: false, attempt: 1, by: 'code', actual: '', evidence: '' }), JSON.stringify({ atom: 'W-1.a1', type: 'test-passed', check: 'a row without a date', target: 'tests/test_dates.py', pass: true, attempt: 2, by: 'code', actual: '', evidence: '' })].join('\n')
    const page = boot({ [read('receipts.jsonl')]: plain(rows) }, { view: { file: 'app/read.py' } })
    const view = await screen.findByRole('region', { name: 'read.py' })
    fireEvent.click(await within(view).findByRole('button', { name: /Its checks passed/ }))
    expect(within(within(view).getByRole('list', { name: 'The tests that ran' })).getAllByRole('listitem').map((r) => r.textContent)).toEqual([expect.stringContaining('the reader finds every row'), expect.stringContaining('a row without a date')])
    const fixed = within(view).getByRole('list', { name: 'What was fixed' })
    expect(fixed).toHaveTextContent('a row without a dateFailed 1 time, then passed')
    fireEvent.click(within(fixed).getByRole('button'))
    expect(page.went).toEqual([{ side: 'workflow', of: 'W-1' }])
    fireEvent.click(within(view).getByRole('button', { name: /Its checks passed/ }))
    expect(await within(view).findByLabelText('Code')).toBeInTheDocument()
  })

  it.each([
    [{ status: 'failed', atoms: 'verify_failed', checks: { passed: 7, run: 9 } }, '2 of 9 checks failed'],
    [{ status: 'running', atoms: '', checks: { passed: 2, run: 2 } }, '2 of 2 checks passed so far'],
  ])('a file whose workflow is not through its checks says that; without a record of them the press opens the workflow', async (over, words) => {
    const page = boot({}, { flows: [flow('W-1', { files: [file('app/read.py')], ...over })], view: { file: 'app/read.py' } })
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(words) }))
    expect(page.went).toEqual([{ side: 'workflow', of: 'W-1' }])
  })

  it('a file whose workflow ran no check says nothing of them', async () => {
    boot({}, { flows: [flow('W-1', { files: [file('app/read.py')], checks: { passed: 0, run: 0 } })], view: { file: 'app/read.py' } })
    await screen.findByLabelText('Code')
    expect(document.querySelector('.rf-proof')).toBeNull()
  })

  it('a page is a sandboxed frame loaded by its address; its code stands beside it, and the frame says when scripts are missing in it', async () => {
    let code = '<h1>Hi</h1><script type="application/ld+json">{}</script>'
    boot({ [read('app/page.html')]: () => plain(code)() }, { view: { file: 'app/page.html' } })
    const frame = (await screen.findByTitle('page.html')) as HTMLIFrameElement
    expect(frame.getAttribute('src')).toBe(`/view?name=app%2Fpage.html&${D}`)
    expect(frame.getAttribute('sandbox')).toBe('')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copy what is in it' })).toBeEnabled())
    expect(screen.queryByText(/without its scripts/)).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Code' }))
    expect(screen.getByLabelText('Code', { selector: 'pre' })).toHaveTextContent('<h1>Hi</h1>')
    expect(document.querySelector('iframe')).toBeNull()
    cleanup()
    h!.restore()
    code = '<script src="app.js"></script>'
    boot({ [read('app/page.html')]: () => plain(code)() }, { view: { file: 'app/page.html' } })
    expect(await screen.findByText('Shown without its scripts. Open it to see it work.')).toBeInTheDocument()
  })

  it('a file that is written again while it is open is read again, and the one before stays until then; the file that opened by itself stays open', async () => {
    let text = 'one = 1'
    const at = (id: string, t: string): Given['flows'] => [flow('W-1', { name: 'Read the file', status: 'running', files: [{ path: 'app/read.py', size: 1, t }] }), flow('W-2', { status: 'running', files: [file('app/two.py')] })].filter((f) => f.id <= id)
    const page = boot({ [read('app/read.py')]: () => plain(text)() }, { flows: at('W-1', 't1'), state: { status: 'running', outcome: '', live: { 'W-1': { since: T0 } } } })
    expect(await screen.findByLabelText('Code')).toHaveTextContent('one = 1')
    text = 'two = 2'
    page.now({ flows: at('W-2', 't2'), state: { status: 'running', outcome: '', live: { 'W-2': { since: T0 } }, call_log: [call(1, 'W-1', '09:20:00', 60)] } })
    expect(screen.getByLabelText('Code')).toHaveTextContent('one = 1')
    await waitFor(() => expect(screen.getByLabelText('Code')).toHaveTextContent('two = 2'))
    expect(screen.getByRole('region', { name: 'read.py' })).toBeInTheDocument()
  })

  it('a picture is an <img> of its own bytes, typed by its name and let go of when it closes', async () => {
    boot({ [read('app/shot.png')]: () => new Response(new Uint8Array([1]), { headers: { 'Content-Type': 'text/plain' } }) }, { view: { file: 'app/shot.png' } })
    expect(await screen.findByRole('img', { name: 'shot.png' })).toHaveAttribute('src', 'blob:1')
    expect(made.map((b) => b.type)).toEqual(['image/png'])
    expect(document.querySelector('iframe')).toBeNull()
    await open(/read\.py/)
    await waitFor(() => expect(freed).toEqual(['blob:1']))
  })

  it('a table shows every cell as text: no formula is run', async () => {
    boot({ [read('app/rows.csv')]: plain('name,cost\nAnn,=1+1\n') }, { view: { file: 'app/rows.csv' } })
    expect(await screen.findByRole('columnheader', { name: 'name' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: '=1+1' })).toBeInTheDocument()
  })

  it('one that cannot be read says so and is tried again; one that has no view here offers the download; one that left the run says that', async () => {
    let no = true
    boot({ [read('app/read.py')]: () => (no ? gone() : plain('ok = 1')()) }, { view: { file: 'app/read.py' } })
    expect(await screen.findByText('This file could not be read')).toBeInTheDocument()
    no = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByLabelText('Code')).toHaveTextContent('ok = 1')
    cleanup()
    h!.restore()
    boot({ [`GET /api/artifacts?${D}`]: listing([item('all.zip')]) }, { view: { file: 'all.zip' } })
    expect(await screen.findByText('This kind of file does not open here')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Download' })).toBeInTheDocument()
    cleanup()
    h!.restore()
    boot({}, { view: { file: 'old.py' } })
    expect(await screen.findByText('This file is not in the run')).toBeInTheDocument()
  })

  it('an address that names a file by its last part alone opens it', async () => {
    boot({}, { view: { file: 'read.py' } })
    expect(await screen.findByRole('region', { name: 'read.py' })).toBeInTheDocument()
  })
})

describe('versions, and what you changed yourself', () => {
  const DOCS = { schema: 'artifacts-groups/1', main: 'prd', groups: [{ id: 'documents', label: 'Documents', rows: [{ id: 'prd', kind: 'document', name: 'PRD', file: 'site/prd-v8.md', doc_file: 'prd.md', maker: '', made_in: [], versions: [], docs: [{ label: 'v7', file: 'site/prd-v7.md', workflow: null }, { label: 'v8', file: 'site/prd-v8.md', workflow: null }] }] }] }

  it('an earlier copy of a document opens by its own name, and Changes compares it with the one before', async () => {
    boot(
      {
        [`GET /api/artifacts?${D}`]: listing([item('prd.md')]),
        [`GET /api/artifacts/groups?${D}`]: DOCS,
        [read('prd.md')]: plain('# Now\n\nBlue.\n'),
        [read('site/prd-v7.md')]: plain('# Now\n\nRed.\n'),
      },
      { flows: [], view: { file: 'prd.md' } },
    )
    expect(await screen.findByText('Blue.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'Changes' }))
    expect(await screen.findByText('1 line added and 1 taken out, against Version 7.')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'What changed' })).toHaveTextContent('- Red.')
    const version = screen.getByRole('combobox', { name: 'Version' })
    expect(within(version).getAllByRole('option').map((o) => o.textContent)).toEqual(['Version 8, now', 'Version 7'])
    fireEvent.change(version, { target: { value: 'site/prd-v7.md' } })
    expect(await screen.findByText('Red.')).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'Changes' })).toBeNull() // nothing older to compare it with
  })

  it('the words of one version never stand under the name of another, also when that one cannot be read', async () => {
    let answer: (r: Response) => void = () => undefined
    boot(
      { [`GET /api/artifacts?${D}`]: listing([item('prd.md')]), [`GET /api/artifacts/groups?${D}`]: DOCS, [read('prd.md')]: plain('Blue.'), [read('site/prd-v7.md')]: () => new Promise<Response>((res) => (answer = res)) },
      { flows: [], view: { file: 'prd.md' } },
    )
    await screen.findByText('Blue.')
    fireEvent.change(screen.getByRole('combobox', { name: 'Version' }), { target: { value: 'site/prd-v7.md' } })
    expect(screen.queryByText('Blue.')).toBeNull()
    await waitFor(() => expect(reads()).toHaveLength(2))
    answer(gone())
    expect(await screen.findByText('This file could not be read')).toBeInTheDocument()
    expect(screen.queryByText('Blue.')).toBeNull()
  })

  it('a file that you changed in the project folder is shown as it is there, and compared with what the team saved', async () => {
    boot(
      { [`GET /api/your-file?${D}&name=app%2Fread.py`]: { text: 'import csv\n\nprint(2)\n' } },
      { state: { status: 'waiting', outcome: 'Done', folder_changed: { folder: '/p', files: ['app/read.py'] } }, view: { file: 'app/read.py' } },
    )
    expect(await screen.findByText(/as you changed it/)).toBeInTheDocument()
    expect(screen.getByLabelText('Code')).toHaveTextContent('print(2)')
    expect(within(await list()).getByRole('button', { name: /read\.py/ })).toHaveTextContent('yours')
    fireEvent.click(screen.getByRole('radio', { name: 'Changes' }))
    expect(await screen.findByText('1 line added and 1 taken out, against what the team saved.')).toBeInTheDocument()
  })
})

describe('a page that you changed yourself', () => {
  it('opens on the changes when the result leads there; the page is the team’s, and its code is yours', async () => {
    boot(
      { [read('app/page.html')]: plain('<h1>Hi</h1>\n'), [`GET /api/your-file?${D}&name=app%2Fpage.html`]: { text: '<h1>Hello</h1>\n' } },
      { state: { status: 'waiting', outcome: 'Done', folder_changed: { folder: '/p', files: ['app/page.html'] } }, view: { file: 'app/page.html', at: 'changes' } },
    )
    expect(await screen.findByText('1 line added and 1 taken out, against what the team saved.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'Page' }))
    expect(screen.getByText('This is the team’s page. Its code is as you changed it.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'Code' }))
    expect(await screen.findByLabelText('Code', { selector: 'pre' })).toHaveTextContent('Hello')
  })
})

describe('about the work', () => {
  it('Tests: each run with what it proved and how it ended; its workflow opens at the right', async () => {
    const page = boot({ [read('receipts.jsonl')]: plain(RECEIPTS) })
    await open(/^Tests/)
    const rows = within(await screen.findByRole('list', { name: 'The tests that ran' })).getAllByRole('listitem')
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining('Passed, tests/test_read.py'), expect.stringContaining('Failed, tests/test_page.py')])
    fireEvent.click(within(rows[1]!).getByRole('button'))
    expect(page.went.at(-1)).toEqual({ side: 'workflow', of: 'W-2' })
  })

  it('Asked in the team: who asked whom, the answer, and where an open one stands', async () => {
    boot({
      [`GET /api/board?${D}`]: {
        entries: [
          { id: 'q1', asked_by: 'W-2', to: 'identity', question: 'Which colour?', answer: 'Blue.', answered_by: 'W-1', status: 'answered' },
          { id: 'q2', asked_by: 'W-1', to: 'user', question: 'May it delete?', answer: '', answered_by: '', status: 'refused' },
        ],
      },
    })
    await open(/^Asked in the team/)
    expect(await screen.findByText('W2 Draw it asked the Chief of Staff')).toBeInTheDocument()
    expect(screen.getByText('Blue. From W1 Read the file.')).toBeInTheDocument()
    expect(screen.getByText('W1 Read the file asked you')).toBeInTheDocument()
    expect(screen.getByText('It was turned down.')).toBeInTheDocument()
  })
})
