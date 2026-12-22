import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { libraryPage, templateRows, wireTemplate } from '../test/fixtures/library'
import { errorEnvelope } from '../test/liveHarness'
import { back, mountLibrary, teardownLibrary, trail, where } from '../test/libraryKit'

/** The Templates tab: 24 a page from the server, the search and the origin choice in the address, honest origin badges and counts. */

afterEach(() => {
  vi.useRealTimers()
  teardownLibrary()
})

const T = (qs: string) => `GET /api/vault/library?kind=template${qs}`
const cards = () => document.querySelectorAll('.grid-tpl > .card')
// The pager can draw a tick after the cards (its total settles in a later commit), so wait for the text; never read it synchronously.
const countIs = (text: string): Promise<void> => waitFor(() => expect(screen.getByText(/ of \d+$/).textContent).toBe(text))

describe('Templates tab: the request', () => {
  it('asks EXACTLY the first page and never reads the vault tree or a vault note', async () => {
    const { net } = await mountLibrary('/library', { [T('&offset=0&limit=24')]: libraryPage('template', templateRows(1, 24), 90, 0, 24) })
    await screen.findByText('Template 1')
    expect(net.calls()).toEqual([{ method: 'GET', url: '/api/vault/library?kind=template&offset=0&limit=24' }])
    expect(net.calls().some((c) => c.url.startsWith('/api/vault/tree') || c.url.startsWith('/api/vault/doc'))).toBe(false)
    expect(cards()).toHaveLength(24)
    await countIs('1–24 of 90')
  })

  it('typing waits 300 ms, then asks the search URL and puts the text in the address', async () => {
    const { net } = await mountLibrary('/library', {
      [T('&offset=0&limit=24')]: libraryPage('template', templateRows(1, 3), 3, 0, 24),
      [T('&q=prd&offset=0&limit=24')]: libraryPage('template', [wireTemplate(7, { title: 'PRD base' })], 1, 0, 24),
    })
    await screen.findByText('Template 1')
    vi.useFakeTimers()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search templates' }), { target: { value: 'prd' } })
    act(() => {
      vi.advanceTimersByTime(299)
    })
    expect(net.calls()).toHaveLength(1)
    expect(where()).toBe('/library')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    vi.useRealTimers()
    await screen.findByText('PRD base')
    expect(where()).toBe('/library?tab=templates&q=prd')
    expect(net.calls().map((c) => c.url)).toEqual([
      '/api/vault/library?kind=template&offset=0&limit=24',
      '/api/vault/library?kind=template&q=prd&offset=0&limit=24',
    ])
    // the settled word REPLACES the entry: Back must not walk through every word the person typed
    expect(trail()).toEqual(['POP /library', 'REPLACE /library?tab=templates&q=prd'])
  })

  it('a second search word replaces the entry too: one history entry for the whole search', async () => {
    await mountLibrary('/library', {
      [T('&offset=0&limit=24')]: libraryPage('template', templateRows(1, 3), 3, 0, 24),
      [T('&q=prd&offset=0&limit=24')]: libraryPage('template', [wireTemplate(7, { title: 'PRD base' })], 1, 0, 24),
      [T('&q=prds&offset=0&limit=24')]: libraryPage('template', [wireTemplate(8, { title: 'PRDs base' })], 1, 0, 24),
    })
    await screen.findByText('Template 1')
    const box = screen.getByRole('searchbox', { name: 'Search templates' })
    fireEvent.change(box, { target: { value: 'prd' } })
    await screen.findByText('PRD base')
    fireEvent.change(box, { target: { value: 'prds' } })
    await screen.findByText('PRDs base')
    expect(trail()).toEqual(['POP /library', 'REPLACE /library?tab=templates&q=prd', 'REPLACE /library?tab=templates&q=prds'])
  })

  it('"Built-in" asks origin=base,starter and "Made by agents" asks origin=agent, with the counts in the choice', async () => {
    const { net } = await mountLibrary('/library', {
      [T('&offset=0&limit=24')]: libraryPage('template', templateRows(1, 3), 90, 0, 24, { agent: 2 }),
      [T('&origin=base%2Cstarter&offset=0&limit=24')]: libraryPage('template', templateRows(1, 2), 90, 0, 24, { agent: 2 }),
      [T('&origin=agent&offset=0&limit=24')]: libraryPage('template', [wireTemplate(5, { origin: 'agent', made_by: { run: 'j2-2026-1205-abc' }, title: 'Mine' })], 2, 0, 24, { agent: 2 }),
    })
    await screen.findByText('Template 1')
    const group = screen.getByRole('radiogroup', { name: 'Which templates' })
    expect(within(group).getAllByRole('radio').map((r) => r.textContent)).toEqual(['All (92)', 'Built-in (90)', 'Made by agents (2)'])

    fireEvent.click(within(group).getByRole('radio', { name: /^Built-in/ }))
    await waitFor(() => expect(where()).toBe('/library?tab=templates&origin=builtin'))
    await waitFor(() => expect(net.calls().at(-1)?.url).toBe('/api/vault/library?kind=template&origin=base%2Cstarter&offset=0&limit=24'))

    fireEvent.click(within(group).getByRole('radio', { name: /^Made by agents/ }))
    await screen.findByText('Mine')
    expect(where()).toBe('/library?tab=templates&origin=agent')
    expect(net.calls().at(-1)?.url).toBe('/api/vault/library?kind=template&origin=agent&offset=0&limit=24')
  })

  it('page 2 asks offset=24 and reads "25–48 of 90"; the page is in the address; a tab switch drops it', async () => {
    const { net } = await mountLibrary('/library', {
      [T('&offset=0&limit=24')]: libraryPage('template', templateRows(1, 24), 90, 0, 24),
      [T('&offset=24&limit=24')]: libraryPage('template', templateRows(25, 24), 90, 24, 24),
      'GET /api/vault/library?kind=skill&offset=0&limit=12': libraryPage('skill', [], 0, 0, 12),
    })
    await screen.findByText('Template 1')
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    await screen.findByText('Template 25')
    await countIs('25–48 of 90')
    expect(where()).toBe('/library?page=2')
    expect(net.calls().at(-1)).toEqual({ method: 'GET', url: '/api/vault/library?kind=template&offset=24&limit=24' })
    fireEvent.click(screen.getByRole('tab', { name: 'Skills' }))
    await screen.findByText('No skills yet.')
    expect(where()).toBe('/library?tab=skills')
  })

  it('Back from an origin filter returns to the page the person was on: the other filter\'s smaller total never rewrites it', async () => {
    const { net } = await mountLibrary('/library?tab=templates&page=3', {
      [T('&offset=48&limit=24')]: libraryPage('template', templateRows(49, 12), 60, 48, 24),
      [T('&origin=agent&offset=0&limit=24')]: libraryPage('template', [wireTemplate(5, { origin: 'agent', made_by: { run: 'j2-2026-1205-abc' }, title: 'Mine' })], 5, 0, 24, { agent: 5 }),
    })
    await screen.findByText('Template 49')
    await countIs('49–60 of 60')

    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Which templates' })).getByRole('radio', { name: /^Made by agents/ }))
    await screen.findByText('Mine')
    await countIs('1–5 of 5')
    expect(where()).toBe('/library?tab=templates&origin=agent')

    act(() => back())
    await screen.findByText('Template 49')
    await countIs('49–60 of 60')
    expect(where()).toBe('/library?tab=templates&page=3')
    // the whole history: the entry opened, ONE push for the filter, ONE pop back. A clamp against the stale total of 5 would add a REPLACE to page 1.
    expect(trail()).toEqual(['POP /library?tab=templates&page=3', 'PUSH /library?tab=templates&origin=agent', 'POP /library?tab=templates&page=3'])
    expect(net.calls().map((c) => c.url)).toEqual([
      '/api/vault/library?kind=template&offset=48&limit=24',
      '/api/vault/library?kind=template&origin=agent&offset=0&limit=24',
      '/api/vault/library?kind=template&offset=48&limit=24',
    ])
    expect(net.unmatched()).toEqual([])
  })

  it('a deep link to page 3 at 12 a page asks offset=24&limit=12', async () => {
    const { net } = await mountLibrary('/library?tab=templates&page=3&size=12', {
      [T('&offset=24&limit=12')]: libraryPage('template', templateRows(25, 12), 40, 24, 12),
    })
    await screen.findByText('Template 25')
    await countIs('25–36 of 40')
    expect(net.calls()).toEqual([{ method: 'GET', url: '/api/vault/library?kind=template&offset=24&limit=12' }])
  })
})

describe('Templates tab: what a card says', () => {
  it('shows the origin badge of each origin and "Run <id>" only for an agent template', async () => {
    await mountLibrary('/library', {
      [T('&offset=0&limit=24')]: libraryPage(
        'template',
        [
          // the real server sends a seed run's made_by for built-in items too (vault/library.py classify_version): the card must not name it
          wireTemplate(1, { origin: 'base', title: 'PRD generic', template_kind: 'generic', path: 'library/prd/generic.md', made_by: { run: 'j2-20261107-032237-632e' } }),
          wireTemplate(2, { origin: 'starter', title: 'Studio PRD', made_by: { run: 'j2-20261112-150036', workflow: 'W-30' } }),
          wireTemplate(3, { origin: 'agent', title: 'Agent made', made_by: { run: 'j2-20261105-aaaa', workflow: 'build' } }),
        ],
        3,
        0,
        24,
      ),
    })
    await screen.findByText('Agent made')
    const byTitle = (t: string): HTMLElement => screen.getByText(t).closest('.card') as HTMLElement
    expect(within(byTitle('PRD generic')).getByText('Built-in')).toHaveClass('origin-base')
    expect(within(byTitle('Studio PRD')).getByText('Built-in example')).toHaveClass('origin-starter')
    expect(within(byTitle('Agent made')).getByText('Made by an agent')).toHaveClass('origin-agent')
    const run = within(byTitle('Agent made')).getByText('Run j2-20261105-aaaa')
    expect(run).toHaveAttribute('title', 'Run j2-20261105-aaaa · workflow build')
    expect(within(byTitle('PRD generic')).queryByText(/^Run /)).toBeNull()
    expect(within(byTitle('Studio PRD')).queryByText(/^Run /)).toBeNull()
  })

  it('the meta line says "N fields · extends <id>" with the id in monospace, and only the parts the record has (LIB-8)', async () => {
    await mountLibrary('/library', {
      [T('&offset=0&limit=24')]: libraryPage(
        'template',
        [
          wireTemplate(1, { title: 'Both', fields: 14, extends: 'prd/overview@generic/1' }),
          wireTemplate(2, { title: 'Fields only', fields: 1 }),
          wireTemplate(3, { title: 'Parent only', extends: 'prd/goals@generic/1', business: 'Corner Shop' }),
          wireTemplate(4, { title: 'Neither' }),
          wireTemplate(5, { title: 'Zero fields', fields: 0, extends: 'x/y@generic/1' }),
          wireTemplate(6, { title: 'The base', origin: 'base', template_kind: 'generic', fields: 34, path: 'library/prd/generic.md' }),
        ],
        6,
        0,
        24,
      ),
    })
    await screen.findByText('Both')
    const meta = (title: string): HTMLElement => (screen.getByText(title).closest('.card') as HTMLElement).querySelector('.cmeta') as HTMLElement
    expect(meta('Both').textContent).toBe('14 fields · extends prd/overview@generic/1')
    expect(meta('Both').querySelector('code')?.textContent).toBe('prd/overview@generic/1')
    expect(meta('Fields only').textContent).toBe('1 field')
    expect(meta('Fields only').querySelector('code')).toBeNull()
    expect(meta('Parent only').textContent).toBe('extends prd/goals@generic/1 · for Corner Shop')
    expect(meta('Neither').textContent).toBe('Extends the PRD base')
    expect(meta('Zero fields').textContent).toBe('0 fields · extends x/y@generic/1')
    expect(meta('The base').textContent).toBe('34 fields · The base every PRD template extends')
  })

  it('the footer says how often the item was reused, "not reused yet" for none, and "new today" only for an agent item written in the last day (LIB-10)', async () => {
    const now = Math.floor(Date.now() / 1000)
    const made = { run: 'j2-20261205-aaaa' }
    await mountLibrary('/library', {
      [T('&offset=0&limit=24')]: libraryPage(
        'template',
        [
          wireTemplate(1, { title: 'Used six', origin: 'agent', made_by: made, reused: 6, mtime: now - 3 * 86400 }),
          wireTemplate(2, { title: 'Used none', origin: 'agent', made_by: made, reused: 0, mtime: now - 3 * 86400 }),
          wireTemplate(3, { title: 'Brand new', origin: 'agent', made_by: made, reused: 0, mtime: now - 3600 }),
          wireTemplate(4, { title: 'New and used', origin: 'agent', made_by: made, reused: 1, mtime: now - 3600 }),
          wireTemplate(5, { title: 'Day old', origin: 'agent', made_by: made, reused: 0, mtime: now - 86400 - 60 }),
          wireTemplate(6, { title: 'Built in today', origin: 'starter', reused: 11, mtime: now - 60 }),
          wireTemplate(7, { title: 'Built in unused', origin: 'starter', reused: 0, mtime: now - 60 }),
        ],
        7,
        0,
        24,
      ),
    })
    await screen.findByText('Used six')
    const foot = (title: string): string => (screen.getByText(title).closest('.card') as HTMLElement).querySelector('.reuse')?.textContent ?? ''
    // D803: "used N×" counts runs that used any version (an older server's `reused` stands in), never a blank for an unused one
    expect(foot('Used six')).toBe('used 6×')
    expect(foot('Used none')).toBe('not used yet')
    expect(foot('Brand new')).toBe('not used yet · new today')
    expect(foot('New and used')).toBe('used 1× · new today')
    expect(foot('Day old')).toBe('not used yet')
    expect(foot('Built in today')).toBe('used 11×')
    expect(foot('Built in unused')).toBe('not used yet')
    expect((screen.getByText('Used six').closest('.card') as HTMLElement).querySelector('.reuse')).toHaveAttribute('title', '6 runs used it; the run that made a version is not counted')
  })

  it('says how many templates are not shown, from the counts', async () => {
    await mountLibrary('/library', { [T('&offset=0&limit=24')]: libraryPage('template', templateRows(1, 2), 2, 0, 24, { hidden_mock: 26, unverified: 3 }) })
    expect(await screen.findByText('26 templates made by test runs are not shown.')).toBeInTheDocument()
    expect(screen.getByText('3 templates with no recorded maker are not shown.')).toBeInTheDocument()
  })

  it('shows no note when nothing is hidden', async () => {
    await mountLibrary('/library', { [T('&offset=0&limit=24')]: libraryPage('template', templateRows(1, 2), 2, 0, 24, { hidden_mock: 0, unverified: 0 }) })
    await screen.findByText('Template 1')
    expect(screen.queryByText(/are not shown|is not shown/)).toBeNull()
  })

  it('"How the library works" is closed on mount', async () => {
    await mountLibrary('/library', { [T('&offset=0&limit=24')]: libraryPage('template', templateRows(1, 2), 2, 0, 24) })
    await screen.findByText('Template 1')
    const head = screen.getByRole('button', { name: 'How the library works' })
    expect(head).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Reuse')).toBeNull()
    fireEvent.click(head)
    expect(head).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Reuse')).toBeInTheDocument()
  })

  it('the explainer numbers and colours its three steps as the deck, with the deck\'s copy, and ends on "reuse first, create last"', async () => {
    await mountLibrary('/library', { [T('&offset=0&limit=24')]: libraryPage('template', templateRows(1, 2), 2, 0, 24) })
    await screen.findByText('Template 1')
    fireEvent.click(screen.getByRole('button', { name: 'How the library works' }))
    const panel = screen.getByRole('region', { name: 'How the library works' })
    const steps = [...panel.querySelectorAll('ol.lib-how > li')].map((li) => [li.querySelector('.lib-step')?.className, li.querySelector('.lib-step')?.textContent, li.querySelector('.lib-how-text')?.textContent])
    expect(steps).toEqual([
      ['lib-step reuse', '1', 'Reuse A job needs a shape or a rule. If one in the library already fits, the agent takes it as-is.'],
      ['lib-step extend', '2', 'Extend Close but not exact? It copies the nearest one and adds only what\u2019s missing \u2014 the original stays intact.'],
      ['lib-step create', '3', 'Create Nothing fits? It writes a new one from the generic base, checks it, and saves it as v1.'],
    ])
    const tags = [...panel.querySelectorAll('.lib-how-tag')].map((p) => p.textContent)
    expect(tags).toEqual([
      'Templates and skills fill the library the same way \u2014 reuse first, create last.',
      'Built-in templates ship with Sutra. A template an agent made is listed only when the library recorded which run made it.',
    ])
  })
})

describe('Templates tab: empty and failed', () => {
  it('says there are none, with the exact copy', async () => {
    await mountLibrary('/library', { [T('&offset=0&limit=24')]: libraryPage('template', [], 0, 0, 24, { base: 0, starter: 0, hidden_mock: 0 }) })
    expect(await screen.findByText('No templates yet. Built-in templates ship with Sutra; the ones your agents make appear here.')).toBeInTheDocument()
    expect(cards()).toHaveLength(0)
  })

  it('says nothing matches the search, with the exact copy', async () => {
    await mountLibrary('/library?tab=templates&q=zzz', { [T('&q=zzz&offset=0&limit=24')]: libraryPage('template', [], 0, 0, 24) })
    expect(await screen.findByText('No templates match “zzz”. Try a shorter word, or clear the search.')).toBeInTheDocument()
  })

  it('a failed read says so and "Try again" asks the IDENTICAL url again', async () => {
    let answer: 'fail' | 'ok' = 'fail'
    const { net } = await mountLibrary('/library', {
      [T('&offset=0&limit=24')]: () => (answer === 'fail' ? errorEnvelope(500, 'internal', 'boom') : libraryPage('template', templateRows(1, 2), 2, 0, 24)),
    })
    expect(await screen.findByText('The library could not load right now.')).toBeInTheDocument()
    expect(cards()).toHaveLength(0)
    answer = 'ok'
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByText('Template 1')
    const urls = net.calls().map((c) => c.url)
    expect(urls).toEqual(['/api/vault/library?kind=template&offset=0&limit=24', '/api/vault/library?kind=template&offset=0&limit=24'])
  })
})

describe('Templates tab: the card is the shared primitive', () => {
  it('draws each template as a `.card` in the grid, its footer as the `.card-foot` that closes it, and no `.lib-card`', async () => {
    await mountLibrary('/library', { [T('&offset=0&limit=24')]: libraryPage('template', templateRows(1, 3), 3, 0, 24) })
    await screen.findByText('Template 1')
    const drawn = [...cards()]
    expect(drawn).toHaveLength(3)
    for (const card of drawn) {
      expect(card.tagName).toBe('A') // D803: the whole card is the link to the template's page
      expect(card.className).toBe('card')
      expect(card.lastElementChild).toHaveClass('foot-row', 'card-foot')
    }
    expect(document.querySelector('.lib-card')).toBeNull()
  })
})

describe('D803: one card per template, and the card opens its page', () => {
  const grouped = (n: number, over: Record<string, unknown> = {}) =>
    wireTemplate(n, { origin: 'agent', made_by: { run: 'j2-20261213-090000-made', workflow: 'W-6' }, family: `library/goal/work/t-${n}`, ...over })

  it('says how many versions, how often it was used and when, and who made it', async () => {
    await mountLibrary('/library?tab=templates&origin=agent', {
      [T('&origin=agent&offset=0&limit=24')]: libraryPage(
        'template',
        [grouped(1, { title: 'Test Pulse', version: 3, version_count: 3, used_runs: 4, last_used: '2026-12-01', mtime: 1 }), grouped(2, { title: 'Fresh one', version_count: 1, used_runs: 0, mtime: 1 })],
        2,
        0,
        24,
        { agent: 2, all: 2 },
      ),
    })
    const card = (await screen.findByText('Test Pulse')).closest('.card') as HTMLElement
    expect(card.querySelector('.ver')).toHaveTextContent('3 versions')
    expect(card.querySelector('.ver')).toHaveAttribute('title', 'Latest is v3')
    expect(card.querySelector('.reuse')).toHaveTextContent('used 4× · last 2026-12-01')
    expect(within(card).getByText('Run j2-20261213-090000-made')).toBeInTheDocument()
    expect((screen.getByText('Fresh one').closest('.card') as HTMLElement).querySelector('.ver')).toHaveTextContent('1 version')
    expect(card).toHaveAccessibleName('Test Pulse, PRD, Made by an agent, 3 versions, used 4× · last 2026-12-01')
  })

  it('the whole card is a link to the template’s page that keeps the list’s filter; Back returns to the same list', async () => {
    const pulse = grouped(1, { title: 'Test Pulse', version: 3, version_count: 3 })
    await mountLibrary('/library?tab=templates&q=pulse&origin=agent', {
      [T('&origin=agent&q=pulse&offset=0&limit=24')]: libraryPage('template', [pulse], 1, 0, 24),
      'GET /api/vault/template?entry=Test%20Pulse%403&family=library%2Fgoal%2Fwork%2Ft-1': { name: 'Test Pulse', version: 3, latest: 3, versions: [{ version: 3, origin: 'agent' }] },
    })
    const card = (await screen.findByText('Test Pulse')).closest('a.card') as HTMLAnchorElement
    expect(card.getAttribute('href')).toBe('/library?tab=templates&q=pulse&origin=agent&entry=Test+Pulse%403&family=library%2Fgoal%2Fwork%2Ft-1')
    fireEvent.click(card)
    expect(await screen.findByRole('heading', { level: 2, name: 'Test Pulse' })).toBeInTheDocument()
    expect(trail().at(-1)).toBe('PUSH /library?tab=templates&q=pulse&origin=agent&entry=Test+Pulse%403&family=library%2Fgoal%2Fwork%2Ft-1')
    act(() => back())
    await screen.findByText('Test Pulse')
    await waitFor(() => expect(where()).toBe('/library?tab=templates&q=pulse&origin=agent'))
    expect(document.querySelector('.grid-tpl > a.card')).not.toBeNull()
  })

  it('"All" counts templates as the server counts them, not versions summed by origin', async () => {
    await mountLibrary('/library', { [T('&offset=0&limit=24')]: libraryPage('template', templateRows(1, 2), 2, 0, 24, { base: 3, starter: 59, agent: 2, all: 63 }) })
    await screen.findByText('Template 1')
    expect(screen.getByRole('radio', { name: 'All (63)' })).toBeInTheDocument()
  })
})
