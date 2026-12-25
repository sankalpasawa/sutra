import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { DEPARTMENTS, SHARED_STATUS, wireArtifact } from '../test/fixtures/library'
import { back, mountLibrary, teardownLibrary, trail, where } from '../test/libraryKit'

/** The Catalog tab: the team's finished work, 12 to a page and searchable, all on the one list already read. */

afterEach(() => {
  vi.useRealTimers()
  teardownLibrary()
})

const many = (n: number): Record<string, unknown>[] => Array.from({ length: n }, (_, i) => wireArtifact(i + 1))
const table = (artifacts: unknown[], dept = 'web') => ({
  'GET /api/departments': DEPARTMENTS,
  'GET /api/needs-you': [],
  [`GET /api/shared-library?dept=${dept}`]: SHARED_STATUS,
  [`GET /api/catalog?dept=${dept}`]: { schema: 'library/1', artifacts },
})
const rail = (): HTMLElement => screen.getByRole('complementary', { name: 'Finished work' })
const titles = (): (string | null | undefined)[] => [...rail().querySelectorAll('.cat-card-title')].map((e) => e.textContent)
const count = (): string | null => screen.getByText(/ of \d+$/).textContent

async function typeSearch(text: string): Promise<void> {
  vi.useFakeTimers()
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search artifacts' }), { target: { value: text } })
  act(() => {
    vi.advanceTimersByTime(300)
  })
  vi.useRealTimers()
}

describe('Catalog paging', () => {
  it('30 artifacts: page 1 shows 12 "1–12 of 30", page 2 the next 12, page 3 the last 6', async () => {
    const { net } = await mountLibrary('/library?tab=artifacts&team=web', table(many(30)))
    await screen.findByText('Artifact 1')
    expect(titles()).toHaveLength(12)
    expect(titles()[0]).toBe('Artifact 1')
    expect(titles()[11]).toBe('Artifact 12')
    expect(count()).toBe('1–12 of 30')
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    expect(titles()[0]).toBe('Artifact 13')
    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }))
    expect(titles()).toHaveLength(6)
    expect(titles()[5]).toBe('Artifact 30')
    expect(count()).toBe('25–30 of 30')
    // the deep link asked its team and nothing else
    expect(net.calls().map((c) => c.url).sort()).toEqual(['/api/catalog?dept=web', '/api/departments', '/api/needs-you', '/api/shared-library?dept=web'])
  })

  it('the page is in the address: a click pushes ?page=, Back walks the pages, and a deep link opens that page', async () => {
    await mountLibrary('/library?tab=artifacts&team=web', table(many(30)))
    await screen.findByText('Artifact 1')
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    expect(where()).toBe('/library?tab=artifacts&team=web&page=2')
    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }))
    expect(where()).toBe('/library?tab=artifacts&team=web&page=3')
    expect(trail()).toEqual(['POP /library?tab=artifacts&team=web', 'PUSH /library?tab=artifacts&team=web&page=2', 'PUSH /library?tab=artifacts&team=web&page=3'])
    act(() => back())
    await waitFor(() => expect(count()).toBe('13–24 of 30'))
    expect(titles()[0]).toBe('Artifact 13')
    act(() => back())
    await waitFor(() => expect(count()).toBe('1–12 of 30'))
    expect(where()).toBe('/library?tab=artifacts&team=web')
  })

  it('a deep link to page 3 shows it at once, and keeps it while the catalog is loading (no clamp against an empty list)', async () => {
    await mountLibrary('/library?tab=artifacts&team=web&page=3', table(many(30)))
    await screen.findByText('Artifact 25')
    expect(count()).toBe('25–30 of 30')
    expect(trail()).toEqual(['POP /library?tab=artifacts&team=web&page=3']) // nothing was replaced on the way
  })

  it('a page past the end is replaced (not pushed) by the last page', async () => {
    await mountLibrary('/library?tab=artifacts&team=web&page=9', table(many(30)))
    await screen.findByText('Artifact 25')
    await waitFor(() => expect(where()).toBe('/library?tab=artifacts&team=web&page=3'))
    expect(trail()).toEqual(['POP /library?tab=artifacts&team=web&page=9', 'REPLACE /library?tab=artifacts&team=web&page=3'])
  })

  it('12 or fewer artifacts show no pager', async () => {
    await mountLibrary('/library?tab=artifacts&team=web', table(many(12)))
    await screen.findByText('Artifact 12')
    expect(screen.queryByRole('navigation', { name: 'Finished work pages' })).toBeNull()
    expect(screen.queryByText(/ of \d+$/)).toBeNull()
  })

  it('the search filters label, business, type, run, date and status, case-insensitively, with no further request', async () => {
    const arts = [
      ...many(20).slice(6),
      wireArtifact(101, { label: 'Has FINDME in the label' }),
      wireArtifact(102, { business: 'Biz findme' }),
      wireArtifact(103, { type: 'findme-type', id: 'j2-run103/findme-type' }),
      wireArtifact(104, { run: 'j2-findme' }),
      wireArtifact(105, { date: '2026-findme' }),
      wireArtifact(106, { status: 'findme-status' }),
    ]
    const { net } = await mountLibrary('/library?tab=artifacts&team=web', table(arts))
    await screen.findByText('Artifact 7')
    const before = net.calls().length
    await typeSearch('findme')
    await waitFor(() => expect(where()).toBe('/library?tab=artifacts&team=web&q=findme'))
    await waitFor(() => expect(titles()).toHaveLength(6))
    expect(titles()).toEqual(['Has FINDME in the label', 'Artifact 102', 'Artifact 103', 'Artifact 104', 'Artifact 105', 'Artifact 106'])
    expect(net.calls()).toHaveLength(before)
    expect(screen.queryByText(/ of \d+$/)).toBeNull()
  })

  it('a search returns to page 1 of the matches', async () => {
    await mountLibrary('/library?tab=artifacts&team=web', table(many(30)))
    await screen.findByText('Artifact 1')
    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }))
    expect(count()).toBe('25–30 of 30')
    await typeSearch('artifact')
    await waitFor(() => expect(count()).toBe('1–12 of 30'))
    expect(titles()[0]).toBe('Artifact 1')
  })

  it('says exactly when no finished work matches', async () => {
    await mountLibrary('/library?tab=artifacts&team=web&q=zzz', table(many(3)))
    expect(await screen.findByText('No finished work matches “zzz”.')).toBeInTheDocument()
  })

  it('opening one on page 2 keeps its detail pane while paging', async () => {
    await mountLibrary('/library?tab=artifacts&team=web', table(many(30)))
    await screen.findByText('Artifact 1')
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    fireEvent.click(within(rail()).getByRole('button', { name: /Artifact 15/ }))
    const pane = screen.getByRole('region', { name: 'Artifact' })
    expect(within(pane).getByRole('heading', { name: 'Artifact 15' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }))
    expect(titles()[0]).toBe('Artifact 25')
    expect(within(screen.getByRole('region', { name: 'Artifact' })).getByRole('heading', { name: 'Artifact 15' })).toBeInTheDocument()
  })

  it('the team in the address picks the catalog: another team asks its own URL', async () => {
    const { net } = await mountLibrary('/library?tab=artifacts&team=web-design', table(many(2), 'web-design'))
    await screen.findByText('Artifact 2')
    expect(net.calls().map((c) => c.url)).toContain('/api/catalog?dept=web-design')
    expect(net.calls().map((c) => c.url)).not.toContain('/api/catalog?dept=web')
  })

  it('with no team in the address the first team is used', async () => {
    const { net } = await mountLibrary('/library?tab=artifacts', table(many(2)))
    await screen.findByText('Artifact 2')
    expect(net.calls().map((c) => c.url)).toContain('/api/catalog?dept=web')
  })

  it('says nothing is finished yet, with the exact copy', async () => {
    await mountLibrary('/library?tab=artifacts&team=web', table([]))
    expect(await screen.findByText('Nothing finished yet. Whole artifacts a run produces appear here.')).toBeInTheDocument()
  })
})
