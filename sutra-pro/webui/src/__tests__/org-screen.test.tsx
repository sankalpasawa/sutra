/** The Agent Org as its owner uses it: the real screen over exact URLs (any other request is a failure). jsdom draws no WebGL, so the canvas is left
 *  out, or fails as it would on a computer without it. Every write goes to the stub. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHANGES, CHART, DEPARTMENTS, chat, companyReads } from '../test/fixtures/org/company'
import { teamRulesFixture } from '../test/fixtures/org/rules'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'

const canvas = vi.hoisted(() => ({ fails: false }))
vi.mock('../three/nest/NestCanvas', () => ({
  default: () => {
    if (canvas.fails) throw new Error('no WebGL here')
    return null
  },
}))
vi.mock('../lib/theme', async (real) => ({ ...(await real<typeof import('../lib/theme')>()), useMotion: () => 'none' }))

/** What the panel of one team reads. */
const teamReads = (id: string, over: RouteTable = {}): RouteTable => ({
  [`GET /api/state?dept=${id}&since=0`]: { status: 'idle' },
  [`GET /api/map?dept=${id}`]: { schema: 'map/1', nodes: [], workflows: [], groups: [] },
  [`GET /api/artifacts?dept=${id}`]: { deliverables: [], documents: [] },
  [`GET /api/departments/${id}/rules`]: teamRulesFixture(id),
  'GET /api/ops/usage?period=all&include_stub=0': { teams: [{ key: id, usd: 41.2 }] },
  ...over,
})

function Where(): JSX.Element {
  const l = useLocation()
  return <output data-testid="where">{l.pathname + l.search}</output>
}
const where = (): string => screen.getByTestId('where').textContent ?? ''

let h: Harness
async function mount(at = '/agent-org', over: RouteTable = {}): Promise<void> {
  h = routeFetch(companyReads(over))
  vi.resetModules()
  const { AgentOrgScreen } = await import('../screens/AgentOrgScreen')
  render(
    <MemoryRouter initialEntries={[at]}>
      <Where />
      <Routes>
        <Route path="/agent-org" element={<AgentOrgScreen />} />
        <Route path="*" element={null} />
      </Routes>
    </MemoryRouter>,
  )
}
const ready = (): Promise<HTMLElement> => screen.findByRole('heading', { level: 1, name: '7 teams: 1 at work, 1 waits for you.' })
const button = (name: string | RegExp, inside?: HTMLElement): HTMLElement => (inside ? within(inside) : screen).getByRole('button', { name })
const panel = (name: string): Promise<HTMLElement> => screen.findByRole('complementary', { name })
const names = (): string[] => screen.getAllByRole('row').slice(1).map((r) => r.querySelector('.org-name')?.textContent ?? r.textContent ?? '')
const writes = (): string[] => h.calls().filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url}`)

beforeEach(() => {
  canvas.fails = false
  localStorage.clear()
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1190)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(760)
})
afterEach(() => {
  cleanup()
  h.restore()
  vi.restoreAllMocks()
  expect(h.unmatched()).toEqual([])
})

describe('the map', () => {
  it('names every team that is not archived beside the circles, in the same groups, with its state', async () => {
    await mount()
    await ready()
    const card = screen.getByRole('region', { name: 'Every team' })
    expect(within(card).getAllByRole('button').map((b) => b.textContent)).toEqual(['Shop2 of 8', 'Lettersneeds you', 'Cardready', 'Signwaits', 'Menuready', 'Datastopped', 'Newnot started'])
    expect(within(card).getByRole('region', { name: 'Front of house' })).toBeInTheDocument()
    expect(await screen.findByRole('group', { name: 'Your company as circles: 7 teams' })).toBeInTheDocument()
  })
  it('a computer that cannot draw the circles gets the same teams as a list, and opens them from it', async () => {
    canvas.fails = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await mount('/agent-org', teamReads('menu'))
    await ready()
    const list = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('.nest-list')
      if (!el) throw new Error('no list yet')
      return el
    })
    fireEvent.click(button(/Menu/, list))
    expect(await panel('Menu')).toBeInTheDocument()
  })
  it('a team opens at the right with its place in the address; Escape closes it and gives the focus back', async () => {
    await mount('/agent-org', teamReads('menu'))
    await ready()
    const row = button(/^Menu/, screen.getByRole('region', { name: 'Every team' }))
    row.focus()
    fireEvent.click(row)
    const side = await panel('Menu')
    expect(where()).toBe('/agent-org?node=menu')
    expect(within(side).getByText('What Menu is for')).toBeInTheDocument()
    expect(within(side).getByRole('link', { name: 'Open it' })).toHaveAttribute('href', '/team/menu')
    expect(within(side).getByRole('link', { name: 'Talk to it' })).toHaveAttribute('href', '/team/menu?side=chat')
    expect(await within(side).findByText('$41.20 in all')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Menu' })).toBeNull())
    expect(where()).toBe('/agent-org')
  })
})

describe('addresses that were handed out before', () => {
  it.each([['?node=menu'], ['?focus=menu'], ['?view=workflow&node=menu'], ['?view=chart&node=menu']])('%s opens the team', async (query) => {
    await mount(`/agent-org${query}`, teamReads('menu'))
    expect(await panel('Menu')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Map' })).toHaveAttribute('aria-selected', 'true')
  })
  it('?change= opens what changed, and marks that change', async () => {
    await mount('/agent-org?view=chart&change=2')
    const row = (await screen.findByText('Change 2')).closest('li')
    expect(row).toHaveAttribute('aria-current', 'true')
  })
  it('a team that is not there opens nothing', async () => {
    await mount('/agent-org?node=nobody')
    await ready()
    expect(screen.queryByRole('complementary')).toBeNull()
  })
  it('a change of view keeps the team that lies open', async () => {
    await mount('/agent-org?node=menu', teamReads('menu'))
    await panel('Menu')
    fireEvent.click(screen.getByRole('tab', { name: 'List' }))
    expect(await screen.findByRole('table', { name: 'Every team' })).toBeInTheDocument()
    expect(await panel('Menu')).toBeInTheDocument()
    expect(where()).toBe('/agent-org?node=menu&view=list')
  })
})

describe('the list', () => {
  it('has the same teams as the circles, and says what each cost this month', async () => {
    await mount('/agent-org?view=list')
    await ready()
    expect(names()).toEqual(['Cafe2', 'Shop', 'Letters', 'Front of house2', 'Sign', 'Card', 'No section3', 'New', 'Data', 'Menu'])
    await waitFor(() => expect(screen.getByRole('row', { name: /Shop/ })).toHaveTextContent('$3.50'))
  })
  it('says once that teams have no purpose, with the way to write one, and leaves their field empty', async () => {
    await mount('/agent-org?view=list', teamReads('new', { 'GET /api/departments': DEPARTMENTS.map((d) => (d.id === 'data' ? { ...d, purpose: '' } : d)) }))
    await ready()
    expect(screen.getAllByText(/no purpose yet/).map((x) => x.textContent)).toEqual(['2 teams have no purpose yet. A team that says what it is for can be found.'])
    expect(within(screen.getByRole('row', { name: /Data/ })).getAllByRole('cell')[1]).toHaveTextContent('')
    fireEvent.click(button('Write one'))
    expect(await within(await panel('New')).findByRole('textbox', { name: 'What the team is for' })).toHaveFocus()
  })
  it('sorts by a column, turns it round, and goes back to the groups', async () => {
    await mount('/agent-org?view=list')
    await ready()
    await waitFor(() => expect(screen.getByRole('row', { name: /Shop/ })).toHaveTextContent('$3.50'))
    const cost = button(/^Cost/)
    fireEvent.click(cost)
    expect(names().slice(0, 2)).toEqual(['Card', 'Shop'])
    expect(cost).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(cost)
    expect(names().slice(-2)).toEqual(['Shop', 'Card'])
    fireEvent.click(cost)
    expect(names()[0]).toBe('Cafe2')
    fireEvent.click(button('State'))
    expect(names().slice(0, 2)).toEqual(['Letters', 'Shop'])
    fireEvent.click(button('Last used'))
    expect(names()).toEqual(['Shop', 'Letters', 'Card', 'Menu', 'Data', 'New', 'Sign'])
  })
  it('shows the teams of one state, and the archived ones', async () => {
    await mount('/agent-org?view=list')
    await ready()
    fireEvent.click(screen.getByRole('radio', { name: 'Stopped 1' }))
    expect(names()).toEqual(['No section1', 'Data'])
    fireEvent.click(screen.getByRole('radio', { name: 'Archived 1' }))
    expect(names()).toEqual(['Archived1', 'Old'])
  })
  it('the cross in the box takes the words away, and every team is back', async () => {
    await mount('/agent-org?view=list')
    await ready()
    const all = names()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'menu' } })
    await waitFor(() => expect(names()).not.toEqual(all))
    fireEvent.click(button('Clear the search'))
    expect(screen.getByRole('searchbox')).toHaveValue('')
    await waitFor(() => expect(names()).toEqual(all))
  })
  it('finds by name at once, and by work and chats when the server has answered', async () => {
    await mount('/agent-org?view=list', {
      'GET /api/find?q=bread': { teams: [{ team_id: 'menu', team_name: 'Menu', node_id: 'menu', kind: 'department', address: 'Menu', matched_on: ['task'], snippet: 'Bake the bread' }], counts: {}, truncated: false, messages: [{ session_id: 'cs_dept_shop', message_id: 3, title: 'Shop chat', snippet: 'more bread', at: '', archived: true }] },
      'GET /api/vault/search?q=bread&offset=0&limit=6': { documents: [], counts: { documents: 0 } },
    })
    await ready()
    const box = screen.getByRole('searchbox', { name: 'Find a team or its work' })
    fireEvent.change(box, { target: { value: 'd' } })
    expect(names()).not.toContain('Menu')
    expect(names()).toContain('Data')
    fireEvent.change(box, { target: { value: 'bread' } })
    expect(await screen.findByRole('row', { name: /Menu/ })).toHaveTextContent('Bake the bread')
    expect(names()).toEqual(['No section1', 'Menu'])
    expect(screen.getByRole('link', { name: /Shop chat/ })).toHaveAttribute('href', '/chat/cs_dept_shop?m=3')
  })
  it('a message that was not read has its dot in the list, on the card and on the circle; a chat that was read has none', async () => {
    localStorage.setItem('sutra:seen:cs_dept_card', '6')
    await mount('/agent-org?view=list', { 'GET /api/chats?own=true': [chat('menu', 4), chat('shop', 0), chat('card', 6)] })
    await ready()
    const dot = (team: RegExp): HTMLElement | null => within(screen.getByRole('row', { name: team })).queryByRole('img', { name: 'has a message you have not read' })
    await waitFor(() => expect(dot(/Menu/)).not.toBeNull())
    expect(dot(/Shop/)).toBeNull()
    expect(dot(/Card/)).toBeNull()
    act(() => h.emit('chat.message', { session_id: 'cs_dept_shop', message: { id: 9, who: 'shop', ask: '' } }))
    await waitFor(() => expect(dot(/Shop/)).not.toBeNull())
    fireEvent.click(screen.getByRole('tab', { name: 'Map' }))
    const card = await screen.findByRole('region', { name: 'Every team' })
    expect(within(card).getAllByRole('img', { name: 'has a message you have not read' })).toHaveLength(2)
    expect(await screen.findByRole('button', { name: 'Menu: ready, a message you have not read' })).toBeInTheDocument()
  })
  it('a team whose step waits for a permission needs you, as on the page of its project', async () => {
    await mount('/agent-org?node=shop', teamReads('shop', { 'GET /api/needs-you': [{ message_id: 5, session_id: 'cs_org', kind: 'node_approval', dept_id: null, approval: { depts: ['shop'] } }] }))
    expect(await screen.findByRole('heading', { level: 1, name: '7 teams: 2 wait for you.' })).toBeInTheDocument()
    expect(within(await panel('Shop')).getByText('It waits for your answer.')).toBeInTheDocument()
  })
  it('a team whose last run left something open never reads "ready"', async () => {
    const left = DEPARTMENTS.map((d) => (d.id === 'menu' ? { ...d, last_status: 'done_with_open_items' } : d))
    await mount('/agent-org?node=menu', teamReads('menu', { 'GET /api/departments': left }))
    expect(await within(await panel('Menu')).findByText('Its last work is done, with something left open.')).toBeInTheDocument()
    fireEvent.click(button('Close', await panel('Menu')))
    expect(await screen.findByRole('button', { name: /^Menu: left open/ })).toBeInTheDocument()
    expect(button(/^Menu/, screen.getByRole('region', { name: 'Every team' }))).toHaveTextContent('Menuleft open')
    fireEvent.click(screen.getByRole('tab', { name: 'List' }))
    const row = await screen.findByRole('row', { name: /Menu/ })
    expect(within(row).getByText('something left open')).toBeInTheDocument()
    expect(row).not.toHaveTextContent('ready')
  })
})

describe('one team', () => {
  it('names its parts, its people and its rules; a rule can be written and taken away', async () => {
    let rules = teamRulesFixture('shop')
    await mount('/agent-org?node=shop', teamReads('shop', {
      'GET /api/departments/shop/rules': () => rules,
      'PUT /api/departments/shop/rules': ({ body }) => (rules = { ...rules, rules: (JSON.parse(String(body)) as typeof rules).rules }),
    }))
    const side = await panel('Shop')
    expect(await within(side).findByText('Its parts: Till, Coins')).toBeInTheDocument()
    for (const who of ['Chief of Staff', 'Planner', 'Budget Manager', 'Orchestrator', 'Reviewer']) expect(button(new RegExp(who), side)).toBeInTheDocument()
    const box = await within(side).findByRole('textbox', { name: 'Add a rule' })
    fireEvent.change(box, { target: { value: 'No raisins' } })
    fireEvent.submit(box.closest('form')!)
    expect(await within(side).findByText('No raisins')).toBeInTheDocument()
    fireEvent.click(button('Take this rule away: No raisins', side))
    await waitFor(() => expect(within(side).queryByText('No raisins')).toBeNull())
  })
  it('a purpose is given in place: one change of the chart', async () => {
    await mount('/agent-org?node=new', teamReads('new', { 'POST /api/chart/changes': {} }))
    const side = await panel('New')
    fireEvent.click(button('Say what it is for', side))
    fireEvent.change(within(side).getByRole('textbox', { name: 'What the team is for' }), { target: { value: 'Paints the door' } })
    fireEvent.click(button('Keep it', side))
    expect(await within(side).findByText('Paints the door', { selector: 'p' })).toBeInTheDocument()
    expect(writes()).toEqual(['POST /api/chart/changes'])
  })
  it('a purpose that could not be kept stays in the box, with the reason', async () => {
    await mount('/agent-org?node=new', teamReads('new', { 'POST /api/chart/changes': () => errorEnvelope(500, 'internal', 'down') }))
    const side = await panel('New')
    fireEvent.click(button('Say what it is for', side))
    const box = within(side).getByRole('textbox', { name: 'What the team is for' })
    fireEvent.change(box, { target: { value: 'Paints the door' } })
    fireEvent.click(button('Keep it', side))
    expect(await within(side).findByRole('alert')).toHaveTextContent('It could not be kept. Try again.')
    expect(box).toHaveValue('Paints the door')
  })
  it('its menu: rename, archive, and the way to its words; Work knows no single team, so it is not offered', async () => {
    let doc: unknown
    await mount('/agent-org?node=menu', teamReads('menu', { 'PUT /api/sections': ({ body }) => (doc = JSON.parse(String(body))) as object }))
    const side = await panel('Menu')
    fireEvent.click(button('More for Menu', side))
    expect(screen.getByRole('menuitem', { name: /Raw chat/ })).toHaveAttribute('href', '/raw?team=menu')
    expect(screen.queryByRole('menuitem', { name: /Its work/ })).toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const box = await within(side).findByRole('textbox', { name: 'Name of the team' })
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(await panel('Menu')).toBeInTheDocument()
    fireEvent.click(button('More for Menu', side))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Change what it is for' }))
    const purpose = await within(side).findByRole('textbox', { name: 'What the team is for' })
    expect(purpose).toHaveValue('What Menu is for')
    fireEvent.keyDown(purpose, { key: 'Escape' })
    fireEvent.click(button('More for Menu', side))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Archive' }))
    await waitFor(() => expect(doc).toMatchObject({ archived_teams: ['old', 'menu'] }))
  })
  it('a name that could not be kept says why under the head of the panel, whole; the X gives the old one back', async () => {
    await mount('/agent-org?node=menu', teamReads('menu', { 'PATCH /api/teams/menu': () => errorEnvelope(500, 'internal', 'down') }))
    const side = await panel('Menu')
    fireEvent.click(button('More for Menu', side))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const box = await within(side).findByRole('textbox', { name: 'Name of the team' })
    fireEvent.change(box, { target: { value: 'Kitchen' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    const why = await within(side).findByRole('alert')
    expect(why).toHaveTextContent('It is still called “Menu”.')
    expect(why.closest('.k-ell')).toBeNull()
    expect(box).toHaveAccessibleDescription(why.textContent!)
    expect(box).toHaveValue('Kitchen')
    const before = writes().length
    fireEvent.blur(box, { relatedTarget: button('Close', side) })
    expect(writes()).toHaveLength(before)
    expect(within(side).queryByRole('alert')).toBeNull()
  })
  it('an archived team says so, can be opened and brought back', async () => {
    let doc: unknown
    await mount('/agent-org?node=old', teamReads('old', { 'PUT /api/sections': ({ body }) => (doc = JSON.parse(String(body))) as object }))
    expect(within(await panel('Old')).getByText('It is in the archive.')).toBeInTheDocument()
    fireEvent.click(button('More for Old'))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Bring back from the archive' }))
    await waitFor(() => expect(doc).toMatchObject({ archived_teams: [] }))
  })
  it('the record of one of its five: what it is for and what it did; Back leads to the team', async () => {
    const node = {
      node: { id: 'menu.audit', kind: 'function', label: 'Audit', status: 'idle', dept_id: 'menu', fn: 'audit', chat_session_id: null, meta: { goal: 'Finds what is wrong', task: 'J2.g checks the site', constraints: ['invent evidence', 'repair the result'] } },
      session: null, usage_total: { calls: 4 }, task: null, archived_chats: [],
      atoms: [{ id: 'r:A-1', schema: 'work-atom/0.3', node_id: 'menu.audit', state: 'closed', goal: 'Checked the card', attempt: 1, ts_open: '2026-05-10T09:00:00Z', body: { produced: [{ name: 'A verdict' }], constraints: [{ text: 'invent evidence' }, { text: 'repair the result' }] } }],
    }
    await mount('/agent-org?node=menu', teamReads('menu', { 'GET /api/graph/nodes/menu.audit': node }))
    fireEvent.click(button(/Reviewer/, await panel('Menu')))
    const record = await panel('Reviewer of Menu')
    expect(where()).toBe('/agent-org?node=menu.audit')
    expect(await within(record).findByText('Finds what is wrong')).toBeInTheDocument()
    // what it must never do stands once, under words that say so, and no work is named that the team has not
    expect(within(record).getByRole('heading', { name: 'What it must never do' })).toBeInTheDocument()
    for (const gone of ['What it keeps to', 'Its work now', 'Kept to', 'Never', /J2/]) expect(within(record).queryByText(gone)).toBeNull()
    for (const line of ['Make up evidence', 'Repair the result', 'Checked the card','A verdict', '4 calls']) expect(within(record).getByText(line)).toBeInTheDocument()
    expect(within(record).getByRole('link', { name: 'Every word of it' })).toHaveAttribute('href', '/raw?fn=audit&team=menu')
    expect(within(record).getByRole('link', { name: 'Open in the run' })).toHaveAttribute('href', '/team/menu?of=audit&side=agent')
    fireEvent.click(button('Back to Menu', record))
    expect(await panel('Menu')).toBeInTheDocument()
  })
  it('a record that is not there, or could not be read, says so', async () => {
    let status = 404
    await mount('/agent-org?node=menu.audit', teamReads('menu', { 'GET /api/graph/nodes/menu.audit': () => errorEnvelope(status, 'x', 'x') }))
    expect(await screen.findByText('It has no record yet')).toBeInTheDocument()
    cleanup()
    h.restore()
    status = 500
    await mount('/agent-org?node=menu.audit', teamReads('menu', { 'GET /api/graph/nodes/menu.audit': () => errorEnvelope(status, 'x', 'x') }))
    expect(await screen.findByText('The record could not be read')).toBeInTheDocument()
    expect(button('Try again')).toBeInTheDocument()
  })
})

describe('what changed', () => {
  const open = async (over: RouteTable = {}): Promise<void> => {
    await mount('/agent-org?view=changes', over)
    await screen.findByRole('heading', { level: 1, name: '1 change waits for your yes.' })
  }
  it('says who did it and names the teams; the older ones come with a press', async () => {
    await open()
    const log = screen.getAllByRole('listitem').map((li) => li.textContent ?? '')
    expect(log.find((t) => t.includes('were added'))).toContain('Card and Sign were addedby the Chief of Staff, for “Open the front”')
    expect(log.find((t) => t.includes('Merge Data into Shop'))).toContain('You said no, so nothing changed.')
    expect(screen.queryByText('Kept the Shop team')).toBeNull()
    expect(screen.queryByText('Change 1')).toBeNull()
    fireEvent.click(button('The 3 before that'))
    expect(screen.getByText('Change 1')).toBeInTheDocument()
  })
  it.each([['Yes, do it', true], ['No, leave it', false]])('a change that waits: %s', async (press, approve) => {
    await open({ 'POST /api/chart/changes/chg-0011/decision': {} })
    const ask = screen.getByRole('region', { name: 'Merge Menu into Shop' })
    expect(await within(ask).findByText('Menu moves into Shop with its 2 runs.')).toBeInTheDocument()
    fireEvent.click(button(press, ask))
    await waitFor(() => expect(writes()).toEqual(['POST /api/chart/changes/chg-0011/decision']))
    expect(h.calls().find((c) => c.method === 'POST')!.body).toEqual({ approve })
  })
  it('a yes that the server would refuse is not offered; a no still is', async () => {
    await open({ 'GET /api/chart/changes/chg-0011/impact': { lines: [], notes: ['The chart changed since you were asked: a yes would be refused'] } })
    const ask = screen.getByRole('region', { name: 'Merge Menu into Shop' })
    expect(await within(ask).findByText(/a yes would be refused/)).toBeInTheDocument()
    expect(button('Yes, do it', ask)).toBeDisabled()
    expect(button('No, leave it', ask)).toBeEnabled()
  })
  it('a project that you made says so once', async () => {
    await open()
    expect(screen.getByText('Moved Letters under Shop').closest('li')).not.toHaveTextContent('The owner made')
  })
  it('what you did yourself is told once: a new name, a deleted project, a purpose', async () => {
    const row = (seq: number, summary: string, reason: string, task_title: string): object => ({ ...CHANGES[4], seq, id: `chg-000${seq}`, actor: 'user', status: 'applied', summary, reason, task_title })
    const named = (seq: number, was: string, now: string): object => row(seq, `Renamed ${was} to ${now}`, `The owner renamed a project to ${now}`, `Rename to ${now}`)
    await mount('/agent-org?view=changes', {
      'GET /api/chart/changes?limit=500&newest=true': [
        named(5, 'Page to sell to friends (old)', 'Page to sell to friends (deleted 30 Dec) 2'),
        named(4, 'Back to Ha', 'The Ha to house'),
        row(3, 'Changed the purpose of Web', 'You said what the team is for.', 'You said what the team is for.'),
        row(2, 'Moved Card under Shop', 'One place for both.', 'One place for both.'),
        { ...row(1, 'Added the Page to sell team', 'The owner made the project Page to sell', 'New project Page to sell'), added: ['page-to-sell'] },
      ],
    })
    await screen.findByText('Page to sell to friends (old)')
    const log = screen.getAllByRole('listitem').filter((li) => li.querySelector('time'))
    expect(log.map((li) => [...li.querySelectorAll('p')].map((x) => x.textContent))).toEqual([
      ['Page to sell to friends (old) was deleted', 'by you'],
      ['Back to Ha is now called The Ha to house', 'by you'],
      ['Web has a new purpose', 'by you'],
      ['Moved Card under Shop', 'by you, for “One place for both.”'],
      ['Page to sell was added', 'by you'],
    ])
  })
  it('the first line of a new company is in plain words', async () => {
    await mount('/agent-org?view=changes', { 'GET /api/chart/changes?limit=500&newest=true': [{ ...CHANGES[4], seq: 1, id: 'chg-0001', actor: 'system', status: 'applied', summary: 'Started the org chart', reason: 'The chart starts with the root' }] })
    const row = (await screen.findByText('Your company began')).closest('li')
    expect(row).not.toHaveTextContent(/chart|root|Sutra Pro/)
  })
  it('of many points that are worth a look the first ones stand open', async () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ kind: 'quiet', nodes: [{ id: 'data', label: 'Data' }], words: `Point ${i}`, say: '' }))
    await open({ 'GET /api/chart/notes': { notes: many, total: 9 } })
    const look = await screen.findByRole('complementary', { name: 'Worth a look' })
    expect(within(look).getAllByRole('listitem')).toHaveLength(6)
    fireEvent.click(button('4 more', look)) // one line is about the team without a purpose
    expect(within(look).getAllByRole('listitem')).toHaveLength(10)
  })
  it('an answer that did not arrive can be given again', async () => {
    await open({ 'POST /api/chart/changes/chg-0011/decision': () => errorEnvelope(500, 'internal', 'down') })
    const ask = screen.getByRole('region', { name: 'Merge Menu into Shop' })
    fireEvent.click(button('Yes, do it', ask))
    expect(await within(ask).findByRole('alert')).toHaveTextContent('Your answer did not arrive. Try again.')
    expect(button('Yes, do it', ask)).toBeEnabled()
  })
  it('what is worth a look leaves out an archived team, and each point has its way on', async () => {
    await open({ 'POST /api/chats/cs_org/messages': { message_id: 1, turn: 'started' } })
    const look = await screen.findByRole('complementary', { name: 'Worth a look' })
    expect(within(look).getAllByRole('listitem')).toHaveLength(3)
    expect(within(look).getByText('80% of the words in their names and purposes are the same.')).toBeInTheDocument()
    fireEvent.click(button('Ask for it', look))
    await waitFor(() => expect(where()).toBe('/chat/cs_org'))
    expect(h.calls().find((c) => c.method === 'POST')!.body).toEqual({ text: 'Join Menu and Card' })
  })
  it('many teams without a purpose are one line there', async () => {
    const notes = ['menu', 'data', 'new', 'gone'].map((id) => ({ kind: 'no_purpose', nodes: [{ id, label: id }], words: `${id} has no purpose written`, say: '' }))
    await open({ 'GET /api/chart/notes': { notes, total: 4 }, 'GET /api/departments': DEPARTMENTS.map((d) => ({ ...d, purpose: '' })) })
    const look = await screen.findByRole('complementary', { name: 'Worth a look' })
    expect(within(look).getAllByRole('listitem').map((l) => l.querySelector('p')!.textContent)).toEqual(['7 teams have no purpose yet'])
  })
  it('words that could not be said keep you here', async () => {
    await open({ 'POST /api/chats/cs_org/messages': () => errorEnvelope(409, 'rules', 'busy') })
    const look = await screen.findByRole('complementary', { name: 'Worth a look' })
    fireEvent.click(button('Ask for it', look))
    expect(await within(look).findByRole('alert')).toHaveTextContent('It could not be said. Try again.')
    expect(where()).toBe('/agent-org?view=changes')
  })
  it('a team without a purpose opens with the box for it', async () => {
    await open(teamReads('new'))
    fireEvent.click(button('Write one', await screen.findByRole('complementary', { name: 'Worth a look' })))
    expect(await within(await panel('New')).findByRole('textbox', { name: 'What the team is for' })).toHaveFocus()
  })
  it('a list that could not be read says so, and is read again', async () => {
    let down = true
    await mount('/agent-org?view=changes', { 'GET /api/chart/changes?limit=500&newest=true': () => (down ? errorEnvelope(500, 'internal', 'down') : []) })
    expect(await screen.findByText('The changes could not be read')).toBeInTheDocument()
    expect(screen.queryByText('Nothing waits for your yes.')).toBeNull() // nobody knows that yet
    down = false
    fireEvent.click(button('Try again'))
    expect(await screen.findByText('Nothing has changed yet.')).toBeInTheDocument()
  })
})

describe('before there is anything, and when nothing answers', () => {
  it('no team yet: one way on, to a new project', async () => {
    await mount('/agent-org', { 'GET /api/departments': [], 'GET /api/chart/standing': [], 'GET /api/chats?own=true': [chat('org', 0)], 'GET /api/chart': { version: 1, nodes: [] } })
    expect(await screen.findByText('A team comes with your first project')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'New project' })).toHaveAttribute('href', '/new')
  })
  it('the teams could not be read: it says so, shows none, and tries again', async () => {
    let down = true
    const all = companyReads()['GET /api/departments'] as object
    await mount('/agent-org', { 'GET /api/departments': () => (down ? errorEnvelope(500, 'internal', 'down') : all) })
    expect(await screen.findByText('Your teams could not be read')).toBeInTheDocument()
    down = false
    fireEvent.click(button('Try again'))
    await ready()
  })
  it('a team whose run has done nothing for a while waits, in the list and in the sentence of its panel', async () => {
    await mount('/agent-org?view=list&node=shop', teamReads('shop', { 'GET /api/state?dept=shop&since=1000000000': { status: 'running', quiet: { seconds: 7200, last_at: null, limit: 1800, stops: false } } }))
    await waitFor(() => expect(screen.getByRole('row', { name: /Shop/ })).toHaveTextContent('waiting'))
    expect(within(await panel('Shop')).getByText('2 of 8 workflows are built. Nothing has moved for a while.')).toBeInTheDocument()
  })
  it('without the runs of the teams the page still names every team', async () => {
    await mount('/agent-org?view=list', { 'GET /api/chart/standing': () => errorEnvelope(404, 'not_found', 'an older server'), 'GET /api/chart': CHART })
    await ready()
    expect(names()).toContain('Card')
  })
})
