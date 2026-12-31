/** Run reports: every run, and the report of one. The pages only read: every request is a GET, and nothing is made up when a read fails. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import type { RunDiagnostic } from '../api/diagnostics'
import live from '../test/fixtures/live/reports.json'
import none from '../test/fixtures/live-empty/reports.json'
import { settingsRoutes } from '../test/fixtures/settingsRoutes'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { ReportsScreen } from '../screens/ReportsScreen'

const NOW = 'tsk_00000000b002'
const BEFORE = 'tsk_00000000b001'
const LIST = 'GET /api/diagnostics/overview?limit=50'
const ONE = `GET /api/diagnostics/runs/${NOW}`
const REPORTS: RouteTable = Object.fromEntries(Object.entries(live).map(([url, body]) => [`GET ${url}`, body]))
const PAGE = '/settings/diagnostics'

let h: Harness | null = null
let path = ''
function Where(): null {
  const at = useLocation()
  path = at.pathname + at.search
  return null
}
function open(entry: string, over: RouteTable = {}): Harness {
  h = routeFetch(settingsRoutes({ ...REPORTS, ...over }))
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Where />
      <ReportsScreen />
    </MemoryRouter>,
  )
  return h
}
afterEach(() => {
  cleanup()
  h?.restore()
  h = null
})
const h1 = (): string => screen.getByRole('heading', { level: 1 }).textContent ?? ''
const says = (text: string | RegExp): Promise<void> => waitFor(() => (typeof text === 'string' ? expect(h1()).toBe(text) : expect(h1()).toMatch(text)))
const runs = (): HTMLElement => screen.getByRole('table', { name: 'Runs, the newest first' })
/** How each run ended, and its title. */
const titles = (): string[] => within(runs()).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0]!.textContent!.replace(/^(finished|stopped|broke off|waits for you)/, '$1: '))
const cells = (table: string, name: RegExp): Array<string | null> => within(within(screen.getByRole('table', { name: table })).getByRole('row', { name })).getAllByRole('cell').map((c) => c.textContent)
const pick = (label: string, value: string): boolean => fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value } })

describe('every run', () => {
  it('says first what held the runs up, and lists each run with what it took and cost', async () => {
    const { calls, unmatched } = open(PAGE)
    await says('Your runs waited 66 min for you.')
    expect(titles()).toEqual(['finished: A page for the bakery', 'finished: The first page for the bakery', 'stopped: A guide for new people', 'waits for you: The rules of the house', 'finished: Letters to suppliers', 'broke off: A list of machines'])
    expect(cells('Runs, the newest first', /A guide for new people/).slice(3)).toEqual(['15 min', '$15.00', '5 of 7', 'the budget', ''])
    expect(cells('What came up again', /waited for your answer/)).toEqual(['Work waited for your answer', '2 runs', '66 min', 'Choose what it may decide'])
    expect(unmatched()).toEqual([])
    expect(calls().every((c) => c.method === 'GET')).toBe(true)
  })

  it('tells two runs of one name and one day apart by the clock', async () => {
    const list = structuredClone(live['/api/diagnostics/overview?limit=50'])
    const [a, b] = list.projects[0]!.runs
    Object.assign(b!, { title: a!.title, started_at: a!.started_at! - 3600 })
    open(PAGE, { [LIST]: list })
    await says(/^Your runs/)
    const when = within(runs()).getAllByRole('row').filter((r) => r.textContent!.includes('A page for the bakery')).map((r) => within(r).getAllByRole('cell')[2]!.textContent)
    expect(when).toHaveLength(2)
    expect(new Set(when).size).toBe(2)
    for (const w of when) expect(w).toMatch(/\d\d:\d\d/)
  })

  it('leaves out a number that the record does not hold, and never shows it as 0', async () => {
    open(PAGE)
    await says(/^Your runs/)
    expect(cells('Runs, the newest first', /A list of machines/).slice(3)).toEqual(['', '', '', 'it broke off', ''])
  })

  it('finds and filters, and gives every run back', async () => {
    open(PAGE)
    await says(/^Your runs/)
    pick('How it ended', 'bad')
    expect(titles()).toEqual(['broke off: A list of machines'])
    pick('How it ended', '')
    pick('Project', 'web-design')
    expect(titles()).toHaveLength(2)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a run' }), { target: { value: 'machines' } })
    expect(screen.getByText('No run fits')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show every run' }))
    expect(titles()).toHaveLength(6)
    fireEvent.click(screen.getByRole('button', { name: '2 runs' }))
    expect(titles()).toEqual(['waits for you: The rules of the house', 'finished: Letters to suppliers'])
  })

  it('begins with how many finished in full and how many need a look, and each number shows exactly its runs', async () => {
    const list = structuredClone(live['/api/diagnostics/overview?limit=50'])
    Object.assign(list.projects[0]!.runs[0]!, { points: ['Finished, but some parts were left undone.', '3 of 4 pieces of work done (1 not finished).', 'Final review: 1 of 2 checks passed.'] })
    open(PAGE, { [LIST]: list })
    await says(/^Your runs/)
    fireEvent.click(screen.getByRole('button', { name: '2 runs' }))
    fireEvent.click(screen.getByRole('button', { name: 'Show them: finished in full' }))
    expect(titles()).toEqual(['finished: The first page for the bakery', 'finished: Letters to suppliers'])
    fireEvent.click(screen.getByRole('button', { name: 'Show them: need a look' }))
    expect(titles()).toEqual(['finished: A page for the bakery'])
    expect(within(runs()).getByRole('columnheader', { name: 'Most important' })).toBeInTheDocument()
    expect(cells('Runs, the newest first', /A page for the bakery/)[6]).toBe('The last check found something that is not right')
    fireEvent.click(screen.getByRole('button', { name: 'The result and the problems of A page for the bakery' }))
    expect(within(runs()).getByText('3 of 4 workflows were built. The last check passed 1 of 2 points.')).toBeInTheDocument()
    // the one that was put right is no open problem
    expect(within(screen.getByRole('list', { name: 'Open problems of A page for the bakery' })).getAllByRole('listitem').map((x) => x.textContent!.trim())).toEqual(['The last check found something that is not rightImportant'])
    fireEvent.click(screen.getByRole('button', { name: 'The result and the problems of A page for the bakery' }))
    expect(screen.queryByRole('list', { name: 'Open problems of A page for the bakery' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show every run: need a look' }))
    expect(titles()).toHaveLength(6)
    expect(within(runs()).getByRole('columnheader', { name: 'Held up by' })).toBeInTheDocument()
  })

  it('says how each project stands, and shows the runs of one', async () => {
    open(PAGE)
    await says(/^Your runs/)
    fireEvent.click(screen.getByRole('button', { name: /^How each project stands/ }))
    expect(cells('How each project stands', /^Web design/)).toEqual(['Web design', '2', '1', 'Needs attention, 1 run'])
    const good = within(screen.getByRole('table', { name: 'How each project stands' })).getByRole('row', { name: /Looking good/ })
    fireEvent.click(within(good).getByRole('button'))
    expect(titles()).toHaveLength(4)
  })

  it('opens the report of a run, and sets two chosen runs beside each other', async () => {
    open(PAGE)
    await says(/^Your runs/)
    fireEvent.click(screen.getByRole('button', { name: 'Compare two runs' }))
    const go = screen.getByRole('button', { name: 'Compare' })
    expect(go).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: /^Compare The first page for the bakery/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /^Compare A page for the bakery/ }))
    fireEvent.click(go)
    await waitFor(() => expect(path).toBe(`${PAGE}?run=${NOW}&tab=compare&with=${BEFORE}`))
    cleanup()
    h!.restore()
    open(PAGE)
    await says(/^Your runs/)
    fireEvent.click(within(runs()).getByRole('button', { name: /^finished A page for the bakery/ }))
    await waitFor(() => expect(path).toBe(`${PAGE}?run=${NOW}`))
  })

  it('looks further back when there are more runs than it shows', async () => {
    const list = structuredClone(live['/api/diagnostics/overview?limit=50'])
    const runs: Array<{ task_id: string }> = list.projects[0]!.runs
    for (let n = runs.length; n < 50; n++) runs.push({ ...runs[0]!, task_id: `tsk_c${n}` })
    const { calls } = open(PAGE, { [LIST]: list, 'GET /api/diagnostics/overview?limit=200': list })
    fireEvent.click(await screen.findByRole('button', { name: 'Look further back' }))
    await waitFor(() => expect(calls().map((c) => c.url)).toContain('/api/diagnostics/overview?limit=200'))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Look further back' })).toBeNull())
  })

  it('says that there is no run, and that a read failed', async () => {
    open(PAGE, { [LIST]: none['/api/diagnostics/overview?limit=50'] })
    await says('No run has a report yet.')
    cleanup()
    h!.restore()
    let down = true
    open(PAGE, { [LIST]: () => (down ? errorEnvelope(500, 'internal', 'disk unhappy') : live['/api/diagnostics/overview?limit=50']) })
    await says('The reports could not be read.')
    expect(screen.queryByRole('table')).toBeNull()
    down = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await says(/^Your runs/)
  })
})

describe('the report of one run', () => {
  const report = (tab = '', over: RouteTable = {}): Harness => open(`${PAGE}?run=${NOW}${tab && `&tab=${tab}`}`, over)

  it('says how it went, what was sent back, and what to do the next time', async () => {
    const { calls } = report()
    await says('It took 22 minutes and $5.00. One of your points is still open.')
    const steps = within(screen.getByRole('list', { name: 'The steps of the run' })).getAllByRole('listitem').map((x) => x.textContent)
    expect(steps).toHaveLength(5)
    expect(steps[2]).toMatch(/^not all of it.*Built.*3 of 4 workflows$/)
    const well = screen.getByRole('region', { name: 'What went well, and what did not' })
    expect(within(well).getByRole('button', { name: /W3.*Order form was sent back/ })).toBeInTheDocument()
    expect(well).toHaveTextContent('The test “an empty order is refused” did not pass. Builder 1 put it right in 2 min, for $0.35.')
    expect(screen.getByText('The page is right. The form needs a line that says what happens next.')).toBeInTheDocument()
    expect(steps[3]).toMatch(/Checked.*, 1 point is not right$/)
    expect(screen.getByRole('link', { name: 'Open the run' }).getAttribute('href')).toMatch(/^\/team\/web-design\?run=j2-20261204-100000/)
    expect(calls().every((c) => c.method === 'GET')).toBe(true)
  })

  it('says of a fault that it was put right, once: the row of its workflow says it already', async () => {
    const d = structuredClone(live[`/api/diagnostics/runs/${NOW}`]) as unknown as RunDiagnostic
    const right = d.findings.find((f) => f.status === 'Resolved')!
    right.actual = 'W-2 · guess_warning: a name'
    d.findings.push({ ...right, fingerprint: 'a1', rule: 'build_retries', workflow: 'W-3' }, { ...right, fingerprint: 'a2', rule: 'build_retries', workflow: 'W-2, W-3' })
    report('', { [ONE]: d as never })
    await says(/^It took/)
    const rows = within(screen.getByRole('region', { name: 'What went well, and what did not' })).getAllByRole('listitem').map((x) => x.textContent!)
    expect(rows.slice(-2)).toEqual([expect.stringMatching(/fault in the plan right by itself.*In W2\./), expect.stringMatching(/needed more than one try.*W2 and W3\. All of it passed in the end\./)])
    expect(rows.filter((t) => t.includes('more than one try'))).toHaveLength(1)
  })

  it('leads nowhere into a project that is gone', async () => {
    const d = structuredClone(live[`/api/diagnostics/runs/${NOW}`]) as unknown as RunDiagnostic
    d.run.team_gone = true
    report('work', { [ONE]: d as never })
    expect(await screen.findByText('Its project is gone')).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: /Order form/ })[0]!)
    expect(await screen.findByRole('complementary')).toHaveTextContent('Order form')
    expect(screen.queryByRole('link', { name: /Open the run|Open it in the run/ })).toBeNull()
  })

  it('opens what was found, with a text for the makers only where the fault may be theirs, and Escape gives the focus back', async () => {
    report()
    await says(/^It took/)
    const fault = screen.getByRole('button', { name: '1 point of what you asked for is not right' })
    fault.focus()
    fireEvent.click(fault)
    const panel = await screen.findByRole('complementary', { name: 'What was found' })
    expect(panel).toHaveTextContent('F-2: The form sends: no handler')
    expect(panel).toHaveTextContent('Nothing is sent.')
    expect(panel).toHaveTextContent('Finding fingerprint: a1b2c3d4e5f60718')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('complementary', { name: 'What was found' })).toBeNull()
    expect(fault).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'The app put a small fault in the plan right by itself' }))
    expect(await screen.findByRole('complementary', { name: 'What was found' })).not.toHaveTextContent('makers of Sutra')
  })

  it('shows each workflow with its tries, its tests and why it was sent back', async () => {
    report('work')
    await says('4 workflows planned, 3 built.')
    expect(cells('Workflows', /Order form/)).toEqual(['W3 Order form', 'Builder 1', '7 min', '2', '$1.65', '2', '3 of 3'].map((x) => expect.stringContaining(x)))
    expect(cells('Workflows', /Thank-you page/).slice(1)).toEqual(['', '', '', '', '', ''])
    expect(screen.getByText(/did not pass: an order without bread was sent\. Put right in 2 min, for \$0\.35\./)).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'What was planned, and left out' })).toHaveTextContent('Price list')
    expect(screen.getByRole('region', { name: 'Files' })).toHaveTextContent('thanks.html (W4)')
    fireEvent.click(screen.getByRole('button', { name: /Opening hours/ }))
    expect(await screen.findByRole('complementary')).toHaveTextContent('Sonnet, planned was Opus')
    fireEvent.click(screen.getByRole('button', { name: /The last check, point by point/ }))
    expect(screen.getByText('Not right. There is nobody it is sent to.')).toBeInTheDocument()
  })

  it('says of each workflow which model was planned, why one was left out, and how sure the Reviewer was', async () => {
    report('work', changed((d) => {
      Object.assign(d.checks[1]!, { severity: 'high', confidence: 'medium', note: 'index.html sends to nobody.' })
      d.plan.suggested.push({ ...d.plan.suggested[3]!, name: 'Photo page', goal: null, outcome: 'not_proposed' }, { ...d.plan.suggested[3]!, name: 'Map', goal: null, outcome: 'not_registered' })
      Object.assign(d.plan, { review_counts: { late_judge: 2 }, review_notes: [{ agent: 'validator', type: 'refused', detail: 'No test.', cycle: 2 }] })
      d.verification = { passed: 4, could_not_run: 2, escalated: 1 }
      d.workflows[0]!.outputs = ['index.html', 'style.css']
      d.artifacts[0]!.lifecycle = ['Expected', 'Created', 'Delivered']
    }))
    await says('4 workflows planned, 3 built.')
    for (const fold of [/^Planned and used models/, /^The last check, point by point/, /^How the plan was checked/, /^The files that were planned/, /^All 2 files/]) fireEvent.click(screen.getByRole('button', { name: fold }))
    expect(cells('Planned and used models', /Opening hours/)).toEqual(['W2 Opening hours', 'Opus', 'Sonnet'])
    expect(cells('Planned and used models', /Thank-you page/)).toEqual(['W4 Thank-you page', 'Opus', 'none, never begun'])
    const left = within(screen.getByRole('region', { name: 'What was planned, and left out' })).getAllByRole('listitem').map((x) => x.textContent)
    expect(left).toEqual([expect.stringMatching(/^Price listThe check of the plan turned it down/), expect.stringMatching(/^Photo page.*did not put it forward/), expect.stringMatching(/^Map.*no workflow of that name was ever made/)])
    expect(screen.getByText('What you asked for, serious, the Reviewer is fairly sure')).toBeInTheDocument()
    expect(screen.getByText('Of the small steps of the work 2 could not be tested, and 1 was handed on after every try.')).toBeInTheDocument()
    expect(screen.getByText('The app, turned down, round 2')).toBeInTheDocument()
    expect(screen.getByText('2 times')).toBeInTheDocument()
    expect(screen.getByText('2 files: index.html, style.css')).toBeInTheDocument()
    expect(screen.getByText('W1; a result; planned, then made, then delivered')).toBeInTheDocument()
    expect(screen.getAllByText('Named in a failing check')).toHaveLength(1)
  })

  it('says nothing of the files of a run at work, which are listed when it ends', async () => {
    const d = structuredClone(live[`/api/diagnostics/runs/${NOW}`]) as unknown as RunDiagnostic
    Object.assign(d, { artifacts: [], missing_artifacts: [] })
    d.run.status = 'running'
    open(`${PAGE}?run=${NOW}&tab=work`, { [ONE]: d })
    const files = await screen.findByRole('region', { name: 'Files' })
    expect(files).toHaveTextContent('The files are listed when the run ends')
    expect(files).not.toHaveTextContent('Nothing is missing')
  })

  it('leads from a tip to what it was read from, which stands open there', async () => {
    report()
    await says(/^It took/)
    expect(screen.getByText('Run number J2-20261204-100000')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'See the models' }))
    await waitFor(() => expect(path).toBe(`${PAGE}?run=${NOW}&tab=work`))
    expect(await screen.findByRole('table', { name: 'Planned and used models' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Summary' }))
    fireEvent.click(await screen.findByRole('button', { name: 'See the calls that broke off' }))
    expect(await screen.findByRole('radio', { name: /^Faults/ })).toBeChecked()
  })

  it('lists every problem with how serious it is and the rule that found it', async () => {
    report()
    await says(/^It took/)
    const fold = screen.getByRole('button', { name: /^Every problem that was found/ })
    expect(fold).toHaveTextContent('1 open, 1 put right')
    fireEvent.click(fold)
    expect(cells('Every problem that was found', /last check found/)).toEqual(['The last check found something that is not right', 'Important', 'Needs a look', 'review failed checks'])
    fireEvent.click(screen.getByRole('button', { name: /^What you asked for/ }))
    expect(screen.getByText(/With a window, the opening hours/)).toBeInTheDocument()
  })

  it('draws who worked when, and says every bar in words', async () => {
    report('time')
    await says(/./)
    const line = await screen.findByRole('region', { name: 'Who worked when' })
    const lane = (name: string): Array<string | null> => within(within(line).getByRole('list', { name })).getAllByRole('listitem').map((x) => x.textContent)
    expect(lane('Builder 1').join(' ')).toMatch(/W1 Shop window: .*5 min.*W3 Order form: .*5 min.*W3 put right: .*2 min/)
    expect(lane('Builder 2').join(' ')).toMatch(/W2 Opening hours: .*2 min/)
    expect(screen.getByRole('list', { name: 'Cost by part' })).toHaveTextContent(/W3 Order form\s*\$1\.65/)
    expect(screen.getByRole('list', { name: 'Time by kind' })).toHaveTextContent('Waiting for you')
    fireEvent.click(screen.getByRole('button', { name: /^The times of each workflow/ }))
    expect(screen.getByText('W3 Order form took the longest, 7 min 12 s. Before they began, all of them together waited 5 min 30 s. From the first begin to the last end it was 12 min.')).toBeInTheDocument()
    expect(cells('The times of each workflow', /Order form/).slice(3)).toEqual(['7 min 12 s', '250,000', '6,500', '5 min 10 s, for W1'])
    fireEvent.click(screen.getByRole('button', { name: /^A line for each workflow/ }))
    expect(screen.getByRole('list', { name: 'W4 Thank-you page' })).toHaveTextContent('Never begun')
    expect(screen.getByRole('list', { name: 'W3 Order form' })).toHaveTextContent(/Ready, and waited 5 min 10 s.*Built: .*7 min 12 s/)
  })

  it('counts what each agent read, wrote and cost', async () => {
    report('agents')
    await says(/^\d agents made 10 calls\.$/)
    expect(cells('Agents', /Reviewer/)).toEqual(['Reviewer', 'Opus', '1', '90k', '3k', '13%', '$0.60', '12%', '3 min', ''].map((x) => expect.stringContaining(x)))
    fireEvent.click(within(screen.getByRole('table', { name: 'Agents' })).getByRole('button', { name: 'Reviewer' }))
    expect(within(await screen.findByRole('complementary', { name: 'Reviewer' })).getByRole('link', { name: 'Read it' }).getAttribute('href')).toContain('audit')
  })

  it('says of each agent whether it did its job, and opens the agent of a line', async () => {
    report('agents')
    await says(/made 10 calls\.$/)
    const jobs = screen.getByRole('region', { name: 'Did each agent do its job?' })
    expect(jobs).toHaveTextContent('3 yes, 2 no, 1 not fully')
    fireEvent.click(within(jobs).getByRole('button', { name: 'Reviewer' }))
    const panel = await screen.findByRole('complementary', { name: 'Reviewer' })
    expect(panel).toHaveTextContent(/StepsChecking the result.*First call.*Last call.*Of the tokens13%Of the cost12%/)
  })

  it('compares with the run of the same project before it, the differences first', async () => {
    report('compare')
    await says('It cost $0.35 more and took as long.')
    const lines = within(screen.getByRole('table', { name: 'Two runs side by side' })).getAllByRole('row').slice(1).map((r) => r.textContent)
    expect(lines[0]).toBe('Cost$5.00$4.65$0.35 more, 8%worse')
    expect(lines[lines.length - 1]).toMatch(/the same$/)
    pick('Compare with', 'middle')
    await waitFor(() => expect(path).toContain('with=middle'))
    expect(await screen.findByText(/Half of your runs took or cost more than the middle/)).toBeInTheDocument()
  })

  it('turns the record around, from the first record to the last', async () => {
    report('record')
    await says(/^\d+ records\./)
    fireEvent.click(screen.getByRole('button', { name: 'Oldest first' }))
    const first = within(screen.getByRole('table', { name: 'Records, the oldest first' })).getAllByRole('row')[1]!
    expect(first).toHaveTextContent(/^1\d\d:/)
    expect(screen.getByText(/^The oldest first\./)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Newest first' }))
    expect(within(screen.getByRole('table', { name: 'Records, the newest first' })).getAllByRole('row')[1]).toHaveTextContent('The run ended')
    fireEvent.click(screen.getByRole('radio', { name: /^Calls/ }))
    fireEvent.click(within(within(screen.getByRole('table', { name: 'Records, the newest first' })).getAllByRole('row')[1]!).getByRole('button'))
    expect(await screen.findByRole('complementary')).toHaveTextContent('FromClaude')
  })

  it('lists the whole record, finds in it, and says what it does not hold', async () => {
    report('record')
    await says(/^\d+ records\. 1 thing is not in the record\.$/)
    const rows = (): HTMLElement[] => within(screen.getByRole('table', { name: 'Records, the newest first' })).getAllByRole('row').slice(1)
    expect(rows()[0]).toHaveTextContent('The run ended')
    fireEvent.click(screen.getByRole('radio', { name: /^Faults/ }))
    expect(rows().map((r) => r.textContent).join(' ')).toMatch(/did not pass/)
    fireEvent.click(screen.getByRole('radio', { name: /^All/ }))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a record' }), { target: { value: 'empty order is refused' } })
    expect(rows()).toHaveLength(2)
    fireEvent.click(within(rows()[1]!).getByRole('button'))
    expect(await screen.findByRole('complementary')).toHaveTextContent('an order without bread was sent')
    expect(screen.getByRole('region', { name: 'For the makers of Sutra' })).toHaveTextContent('One fault may come from Sutra itself')
    fireEvent.click(screen.getByRole('button', { name: /What the record does not hold/ }))
    expect(screen.getByText('Its file, timing.json, is not in the folder of the run.')).toBeInTheDocument()
  })

  const changed = (change: (d: RunDiagnostic) => void): RouteTable => {
    const d = structuredClone(live[`/api/diagnostics/runs/${NOW}`]) as unknown as RunDiagnostic
    change(d)
    return { [ONE]: d }
  }

  it('says once what an earlier run had done, and leads to that run', async () => {
    report('work', changed((d) => {
      d.run.goes_on_from = { run_id: 'j2-20261201-090000', task_id: BEFORE, started_at: 1796115600, there: 1, built: 2 }
      Object.assign(d.workflows[0]!, { taken_over: true })
    }))
    await says('3 workflows planned, 2 built.')
    expect(screen.getByText(/^It went on from the run of 1 Dec.*: 1 workflow was there already, 2 were built\./)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'The report of that run' }).getAttribute('href')).toBe(`${PAGE}?run=${BEFORE}`)
    const rows = within(screen.getByRole('table', { name: 'Workflows' })).getAllByRole('row')
    expect(rows[rows.length - 1]).toHaveTextContent(/Shop window.*taken over/)
    expect(cells('Workflows', /Shop window/).slice(5)).toEqual(['', ''])
  })

  it('tells a point that is not right from one that could not be checked', async () => {
    const over = changed((d) => {
      d.checks = (['passed', 'unchecked', 'remark', 'wrong'] as const).map((state) => ({ ...d.checks[0]!, check: `Point ${state}`, state, pass: state === 'unchecked' ? null : state !== 'wrong', note: null }))
      d.done_when = [{ item: 1, criterion: 'One', pass: false, state: 'unchecked' }, { item: 2, criterion: 'Two', pass: false, state: 'wrong' }]
    })
    report('', over)
    await says(/^It took/)
    const well = screen.getByRole('region', { name: 'What went well, and what did not' })
    expect(well).toHaveTextContent('1 point of what you asked for is not right')
    expect(well).toHaveTextContent('1 point of what you asked for could not be checked')
    cleanup()
    h!.restore()
    report('work', over)
    const fold = await screen.findByRole('button', { name: /The last check, point by point/ })
    expect(fold).toHaveTextContent('1 not right; 1 could not be checked; 1 passed, with a remark; 1 passed')
    fireEvent.click(fold)
    expect(screen.getAllByText(/^Point /).map((x) => x.textContent)).toEqual(['Point wrong', 'Point unchecked', 'Point remark', 'Point passed'])
  })

  it('shows no fault in the step when the last check only could not check', async () => {
    report('', changed((d) => d.checks.forEach((c) => Object.assign(c, { state: 'unchecked', pass: null }))))
    await says(/^It took/)
    expect(within(screen.getByRole('list', { name: 'The steps of the run' })).getAllByRole('listitem')[3]).toHaveTextContent(/^not everything could be checked/)
  })

  it('shows a run that found everything built as checked, not as stopped before the building', async () => {
    report('', changed((d) => {
      d.run.goes_on_from = { run_id: 'j2-20261201-090000', task_id: null, started_at: 1796115600, there: 4, built: 0 }
      d.workflows.forEach((w) => Object.assign(w, { taken_over: true }))
      d.model_calls = d.model_calls.filter((c) => !/^W-/.test(c.fn ?? ''))
    }))
    await says(/^It took/)
    const steps = within(screen.getByRole('list', { name: 'The steps of the run' })).getAllByRole('listitem').map((x) => x.textContent)
    expect(steps[1]).toMatch(/^donePlanned/)
    expect(steps[2]).toBe('not neededBuiltnothing was built')
    expect(screen.queryByRole('link', { name: 'The report of that run' })).toBeNull()
  })

  it('gives one amount, and says which part of it is set aside', async () => {
    const over = changed((d) => Object.assign(d.totals, { usd: 19.13, set_aside_usd: 4 }))
    report('', over)
    await says(/^It took 22 minutes and \$19\.13\./)
    expect(screen.getByText('96% of $20, $4.00 of it set aside for calls that were cut off')).toBeInTheDocument()
    cleanup()
    h!.restore()
    report('time', over)
    expect(await screen.findByRole('list', { name: 'Cost by part' })).toHaveTextContent(/Set aside for calls that were cut off\s*\$4\.00/)
  })

  it('leads from a finding to the call it is about', async () => {
    report('', changed((d) => (d.findings[0]!.calls = [d.model_calls[0]!.n])))
    await says(/^It took/)
    fireEvent.click(screen.getByRole('button', { name: '1 point of what you asked for is not right' }))
    fireEvent.click(await screen.findByRole('button', { name: 'no. 1' }))
    await waitFor(() => expect(path).toBe(`${PAGE}?run=${NOW}&tab=record`))
    const panel = await screen.findByRole('complementary')
    expect(panel).toHaveTextContent(/Call\s*no\. 1/)
  })

  it('says when the other run is of another project', async () => {
    const theirs = structuredClone(live[`/api/diagnostics/runs/${BEFORE}`])
    Object.assign(theirs.run, { task_id: 'tsk_00000000a003', team_id: 'studio-docs', team: 'Studio docs' })
    open(`${PAGE}?run=${NOW}&tab=compare&with=tsk_00000000a003`, { 'GET /api/diagnostics/runs/tsk_00000000a003': theirs })
    expect(await screen.findByText(/That was asked of another project, Studio docs/)).toBeInTheDocument()
    const lines = within(await screen.findByRole('table', { name: 'Two runs side by side' })).getAllByRole('row').map((r) => r.textContent)
    for (const name of ['Tokens read and written', 'Calls that did not finish', 'Tried again', 'Points still open', 'Problems still open']) expect(lines.some((l) => l!.startsWith(name))).toBe(true)
    // other work is no better and no worse
    expect(lines.filter((l) => /better|worse/.test(l!))).toEqual([])
  })

  it('the record: the text for the makers is read beside it, one or all of them, and all of it is saved as a file', async () => {
    report('record')
    await says(/^\d+ records\./)
    fireEvent.click(screen.getByRole('button', { name: 'Read the text' }))
    expect(await screen.findByRole('complementary', { name: 'What was found' })).toHaveTextContent('A report to the makers of Sutra')
    const saved: string[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download) })
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:1', revokeObjectURL: () => undefined }))
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Save all as a file' }))
      expect(saved).toEqual(['run-report-j2-20261204-100000.json'])
    } finally {
      click.mockRestore()
      vi.unstubAllGlobals()
    }
    cleanup()
    h!.restore()
    report('record', changed((d) => void d.findings.push({ ...d.findings.find((f) => f.github)!, id: 'F-9' } as never)))
    await says(/^\d+ records\./)
    fireEvent.click(screen.getByRole('button', { name: 'Read the texts' }))
    expect(await screen.findByRole('complementary', { name: 'For the makers of Sutra' })).toBeInTheDocument()
  })

  it('is read again from its menu', async () => {
    const { calls } = report('work')
    await says(/^4 workflows/)
    const reads = (): number => calls().filter((c) => c.url === ONE.slice(4)).length
    const before = reads()
    fireEvent.click(screen.getByRole('button', { name: 'Another run, save, what was said' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Bring it up to date' }))
    await waitFor(() => expect(reads()).toBe(before + 1))
  })

  it('goes from view to view by its tabs, and understands the links that were made before them', async () => {
    report()
    await says(/^It took/)
    const tabs = within(screen.getByRole('tablist', { name: 'The report' })).getAllByRole('tab')
    expect(tabs.map((t) => t.textContent)).toEqual(['Summary', 'Work', 'Time and money', 'Agents', 'Compare', 'Full record'])
    fireEvent.click(tabs[1]!)
    await waitFor(() => expect(path).toBe(`${PAGE}?run=${NOW}&tab=work`))
    for (const [old, now] of [['view=summary', 'Summary'], ['view=agent', 'Full record'], ['tab=intelligence', 'Work'], ['tab=cost-time', 'Time and money'], ['tab=tokens', 'Agents'], ['tab=nothing', 'Summary']] as const) {
      cleanup()
      h!.restore()
      open(`${PAGE}?run=${NOW}&${old}`)
      expect((await screen.findByRole('tab', { selected: true })).textContent).toBe(now)
    }
  })

  it('leads from its menu to the other runs of the project, to every run, and to what was said', async () => {
    report('work')
    await says(/^4 workflows/)
    fireEvent.click(screen.getByRole('button', { name: 'Another run, save, what was said' }))
    const menu = within(await screen.findByRole('menu', { name: 'More for this report' }))
    expect(menu.getByRole('menuitem', { name: /^The first page for the bakery/ }).getAttribute('href')).toBe(`${PAGE}?run=${BEFORE}&tab=work`)
    expect(menu.getByRole('menuitem', { name: 'Every run' }).getAttribute('href')).toBe(PAGE)
    expect(menu.getByRole('menuitem', { name: 'What the agents said' }).getAttribute('href')).toContain('/raw?')
    expect(menu.getByRole('menuitem', { name: /^Make it a recipe/ })).toBeEnabled()
  })

  it('says that a report could not be read, and reads it again', async () => {
    let down = true
    report('', { [ONE]: () => (down ? errorEnvelope(404, 'not_found', 'nope') : live[`/api/diagnostics/runs/${NOW}`]) })
    await says('This report could not be read.')
    expect(screen.getByRole('link', { name: 'Every run' }).getAttribute('href')).toBe(PAGE)
    down = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await says(/^It took/)
  })
})
