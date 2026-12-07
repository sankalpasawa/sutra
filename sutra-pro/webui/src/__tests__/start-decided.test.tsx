/** "Decided for you" on Start (S02-DECIDED): a closed Disclosure over the answers Decide for me gave (GET /api/decided?limit=20), newest first, each with
 *  "Keep it" (the row leaves the list, remembered in this browser) and "Change" (opens that project). Pure reads from an exact table; "Keep it" writes
 *  nothing to the server. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'
import { decidedWords } from '../screens/start/DecidedList'
import { decidedFeed } from '../api/decided'
import { KEPT_DECISIONS_KEY } from '../lib/startPrefs'
import { installMemoryStorage } from '../test/memoryStorage'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { startReads } from '../test/startKit'

const PLAN = 'prj_0123456789ab'
const row = (seq: number, over: Record<string, unknown> = {}) => ({
  seq,
  at: '2026-12-05T10:12:00Z',
  project_id: PLAN,
  node_id: 'nod_000000000001',
  action: 'gate.decided',
  decision: 'allow',
  reason: 'decided_by rule:decide_for_me: tier: Read-only access, for this project only',
  project_title: 'Cafe website',
  ...over,
})
const FEED = {
  total: 2,
  rows: [
    row(37, { decision: 'deny', reason: 'decided_by rule:decide_for_me: scope_violation: set aside', project_title: 'Hiring report' }),
    row(42),
  ],
}
const URL = 'GET /api/decided?limit=20'

const where = { current: '' }
function Where(): null {
  const loc = useLocation()
  where.current = loc.pathname
  return null
}

let net: Harness
let storage: ReturnType<typeof installMemoryStorage>
beforeEach(() => {
  storage = installMemoryStorage()
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(() => {
  const stray = net?.unmatched() ?? []
  net?.restore()
  storage.restore()
  expect(stray).toEqual([])
})

const start = () =>
  render(
    <MemoryRouter>
      <StartScreen />
      <Where />
    </MemoryRouter>,
  )
async function mount(feed: unknown = FEED) {
  net = routeFetch(startReads({ [URL]: feed as object }))
  const view = start()
  await screen.findByRole('textbox', { name: /describe what to make/i })
  return view
}
const header = (n: number): Promise<HTMLElement> => screen.findByRole('button', { name: decidedWords(n) })
const items = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('.stq-dec'))

describe('decidedFeed (pure)', () => {
  // mutation: drop the `.sort` in decidedFeed -> rows come out in the order the server sent them (oldest first here) and this goes red
  it('lists newest first, with the project and the rule\'s own words', () => {
    const got = decidedFeed({ total: 2, rows: [row(37, { project_title: 'Hiring report' }), row(42)] })
    expect(got.rows.map((r) => [r.seq, r.decision, r.projectId, r.projectTitle, r.why])).toEqual([
      [42, 'yes', PLAN, 'Cafe website', 'Read-only access, for this project only'],
      [37, 'yes', PLAN, 'Hiring report', 'Read-only access, for this project only'],
    ])
  })

  // mutation: drop the `decidedList` filter (list every row) -> the owner's own answers show as Sutra's and this goes red
  it("keeps only the rule table's answers, never the owner's own, and an unreadable body is an empty feed", () => {
    const got = decidedFeed({ total: 3, rows: [row(1, { reason: 'decided_by owner: allow_once' }), row(2, { action: 'grant.issued' }), row(3)] })
    expect(got.rows.map((r) => r.seq)).toEqual([3])
    expect(decidedFeed({})).toEqual({ total: 0, rows: [] })
    expect(decidedFeed(null)).toEqual({ total: 0, rows: [] })
    expect(decidedFeed({ rows: 'x' })).toEqual({ total: 0, rows: [] })
  })

  it('keeps the total the server counted when it is more than the rows sent', () => {
    expect(decidedFeed({ total: 31, rows: [row(5)] }).total).toBe(31)
    expect(decidedFeed({ total: 0, rows: [row(5)] }).total).toBe(1)
  })
})

describe('decidedWords (pure)', () => {
  it('says one thing and many things', () => {
    expect(decidedWords(1)).toBe('Sutra decided 1 thing for you')
    expect(decidedWords(4)).toBe('Sutra decided 4 things for you')
  })
})

describe('the decided-for-you list on Start', () => {
  // mutation: make DecidedList's Disclosure open at first -> the rows are in the page before a click and this goes red
  it('starts closed with how many Sutra decided, and opens to each answer and its project', async () => {
    await mount()
    const h = await header(2)
    expect(h).toHaveAttribute('aria-expanded', 'false')
    expect(items()).toHaveLength(0)
    fireEvent.click(h)
    expect(items().map((li) => li.textContent)).toEqual([
      'Said yes Read-only access, for this project onlyCafe websiteKeep itChange',
      'Said no set asideHiring reportKeep itChange',
    ])
    expect(net.calls().filter((c) => c.method !== 'GET')).toEqual([])
  })

  // mutation: link Change to the team route (teamRoute) instead of projectRoute -> the address is wrong and this goes red
  it('"Change" opens the project that was asked, in the app', async () => {
    await mount()
    fireEvent.click(await header(2))
    const change = within(items()[0]).getByRole('link', { name: 'Change' })
    expect(change.getAttribute('href')).toBe(`/project/${PLAN}`)
    fireEvent.click(change)
    await waitFor(() => expect(where.current).toBe(`/project/${PLAN}`))
  })

  it('offers no Change for a row whose project is not a plan', async () => {
    await mount({ total: 1, rows: [row(9, { project_id: 'web-design' })] })
    fireEvent.click(await header(1))
    expect(within(items()[0]).queryByRole('link', { name: 'Change' })).toBeNull()
    expect(within(items()[0]).getByRole('button', { name: 'Keep it' })).toBeInTheDocument()
  })

  // mutation: make `keep` skip writeIds -> the row is back on the next visit and this goes red
  it('"Keep it" takes the row off the list, remembers it in this browser and writes nothing to the server', async () => {
    const view = await mount()
    fireEvent.click(await header(2))
    fireEvent.click(within(items()[0]).getByRole('button', { name: 'Keep it' }))
    await header(1)
    expect(items()).toHaveLength(1)
    expect(JSON.parse(storage.store.getItem(KEPT_DECISIONS_KEY) ?? '[]')).toEqual(['42'])
    expect(net.calls().filter((c) => c.method !== 'GET')).toEqual([])
    view.unmount()
    start()
    await header(1)
    fireEvent.click(screen.getByRole('button', { name: decidedWords(1) }))
    fireEvent.click(within(items()[0]).getByRole('button', { name: 'Keep it' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Decided for you' })).toBeNull()) // the last one kept: nothing is drawn
  })

  it('draws nothing when nothing was decided', async () => {
    await mount({ total: 0, rows: [] })
    expect(screen.queryByRole('region', { name: 'Decided for you' })).toBeNull()
  })

  it('draws nothing when the read fails', async () => {
    net = routeFetch(startReads({ [URL]: () => errorEnvelope(404, 'not_found', 'No such route') }))
    start()
    await screen.findByRole('textbox', { name: /describe what to make/i })
    await waitFor(() => expect(net.calls().filter((c) => c.url === '/api/decided?limit=20')).toHaveLength(1))
    expect(screen.queryByRole('region', { name: 'Decided for you' })).toBeNull()
  })

  // mutation: count only the rows shown (`shown.length`) in the header -> the server's own total is lost and this goes red
  it("says how many Sutra decided in all when the list shows only the newest", async () => {
    await mount({ total: 25, rows: [row(42)] })
    await header(25)
  })
})
