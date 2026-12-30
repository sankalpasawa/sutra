/** Run reports: every run, and the report of one. The pages only read: every request is a GET, and nothing is made up when a read fails. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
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
    await says('Your runs waited 1 h 6 min for you.')
    expect(titles()).toEqual(['finished: A page for the bakery', 'finished: The first page for the bakery', 'stopped: A guide for new people', 'waits for you: The rules of the house', 'finished: Letters to suppliers', 'broke off: A list of machines'])
    expect(cells('Runs, the newest first', /A guide for new people/).slice(3)).toEqual(['15 min', '$15.00', '5 of 7', 'the budget'])
    expect(cells('What came up again', /waited for your answer/)).toEqual(['Work waited for your answer', '2 runs', '1 h 6 min', 'Choose what it may decide'])
    expect(unmatched()).toEqual([])
    expect(calls().every((c) => c.method === 'GET')).toBe(true)
  })

  it('leaves out a number that the record does not hold, and never shows it as 0', async () => {
    open(PAGE)
    await says(/^Your runs/)
    expect(cells('Runs, the newest first', /A list of machines/).slice(3)).toEqual(['', '', '', 'it broke off'])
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
    fireEvent.click(within(runs()).getByRole('button', { name: /A page for the bakery/ }))
    await waitFor(() => expect(path).toBe(`${PAGE}?run=${NOW}`))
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
    expect(screen.getByText('To the Chief of Staff: The page is right. The form needs a line that says what happens next.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open the run' }).getAttribute('href')).toMatch(/^\/team\/web-design\?run=j2-20261204-100000/)
    expect(calls().every((c) => c.method === 'GET')).toBe(true)
  })

  it('opens what was found, with a text for the makers only where the fault may be theirs, and Escape gives the focus back', async () => {
    report()
    await says(/^It took/)
    const fault = screen.getByRole('button', { name: 'The last check found something that is not right' })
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
    expect(screen.getByText('There is nobody it is sent to.')).toBeInTheDocument()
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
  })

  it('counts what each agent read, wrote and cost', async () => {
    report('agents')
    await says(/^\d agents made 10 calls\.$/)
    expect(cells('Agents', /Reviewer/)).toEqual(['Reviewer', 'Opus', '1', '90k', '3k', '$0.60', '3 min', ''].map((x) => expect.stringContaining(x)))
    fireEvent.click(screen.getByRole('button', { name: 'Reviewer' }))
    expect(within(await screen.findByRole('complementary', { name: 'Reviewer' })).getByRole('link', { name: 'Read it' }).getAttribute('href')).toContain('audit')
  })

  it('compares with the run of the same project before it, the differences first', async () => {
    report('compare')
    await says('It cost $0.35 more and took as long.')
    const lines = within(screen.getByRole('table', { name: 'Two runs side by side' })).getAllByRole('row').slice(1).map((r) => r.textContent)
    expect(lines[0]).toBe('Cost$5.00$4.65$0.35 more')
    expect(lines[lines.length - 1]).toMatch(/the same$/)
    pick('Compare with', 'middle')
    await waitFor(() => expect(path).toContain('with=middle'))
    expect(await screen.findByText(/Half of your runs took or cost more than the middle/)).toBeInTheDocument()
  })

  it('lists the whole record, finds in it, and says what it does not hold', async () => {
    report('record')
    await says(/^\d+ records\. 1 thing could not be read or checked\.$/)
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
    expect(screen.getByText('timing.json is not in the run folder.')).toBeInTheDocument()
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
