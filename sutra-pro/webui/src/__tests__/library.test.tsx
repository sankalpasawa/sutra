import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { libraryPage, resultRows, sharedOn, wireTemplateDetail } from '../test/fixtures/library'
import { errorEnvelope } from '../test/liveHarness'
import { back, listed, mountLibrary, teardownLibrary, trail, where } from '../test/libraryKit'

/** The frame of the Library: three shelves that live in the address, how much is on each, and the library that everyone who uses Sutra shares. */
afterEach(teardownLibrary)

const tab = (name: RegExp): HTMLElement => screen.getByRole('tab', { name })
const shared = 'GET /api/shared-library?dept=web'

describe('the shelves', () => {
  it('are three, Templates first, and each says how much is on it', async () => {
    await mountLibrary('/library', { 'GET /api/results': resultRows(1, 4) })
    await screen.findByText('Template 1')
    await waitFor(() => expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Templates3', 'Skills2', 'Results4']))
    expect(tab(/Templates/)).toHaveAttribute('aria-selected', 'true')
  })

  it('the number of a shelf is the number of its list, for every shelf', async () => {
    await mountLibrary('/library?tab=artifacts', { 'GET /api/results': resultRows(1, 4) })
    await screen.findByText('Result 1')
    expect(screen.getAllByRole('row')).toHaveLength(1 + 4)
    expect(tab(/Results/)).toHaveTextContent('Results4')
    fireEvent.click(tab(/Skills/))
    await screen.findByRole('button', { name: /Read a list 1/ })
    expect(screen.getAllByRole('row')).toHaveLength(1 + 2)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('The builders have 2 skills.')
  })

  it('a change of shelf is a step of its own: Back returns to the one you left, and nothing of its filter goes along', async () => {
    await mountLibrary('/library?tab=templates&q=prd', { 'GET /api/vault/library?kind=template&q=prd&offset=0&limit=10': libraryPage('template', [], 0, 0, 10) })
    await screen.findByText('No template matches “prd”')
    fireEvent.click(tab(/Skills/))
    await screen.findByRole('button', { name: /Read a list 1/ })
    expect(where()).toBe('/library?tab=skills')
    act(() => back())
    await screen.findByText('No template matches “prd”')
    expect(trail()).toEqual(['POP /library?tab=templates&q=prd', 'PUSH /library?tab=skills', 'POP /library?tab=templates&q=prd'])
  })

  it('the arrow keys walk through them', async () => {
    await mountLibrary('/library')
    await screen.findByText('Template 1')
    act(() => tab(/Templates/).focus())
    fireEvent.keyDown(tab(/Templates/), { key: 'ArrowRight' })
    await waitFor(() => expect(tab(/Skills/)).toHaveAttribute('aria-selected', 'true'))
  })

  it('an address of a shelf that does not exist is Templates and says so; the older name of the results still opens them', async () => {
    const { unmount } = await mountLibrary('/library?tab=rules')
    await screen.findByText('Template 1')
    await waitFor(() => expect(where()).toBe('/library?tab=templates'))
    unmount()
    teardownLibrary()
    await mountLibrary('/library?tab=catalog&team=web', { 'GET /api/results': resultRows(1, 1) })
    await screen.findByText('Result 1')
    expect(where()).toBe('/library?tab=artifacts&team=web')
    expect(trail().at(-1)).toMatch(/^REPLACE/)
  })
})

describe('what stands beside a shelf', () => {
  it('Escape closes it and gives the focus back to its row', async () => {
    await mountLibrary('/library', { 'GET /api/vault/template?entry=Template%202%401': wireTemplateDetail({ name: 'Template 2' }) })
    fireEvent.click(await screen.findByRole('button', { name: 'Template 2' }))
    const panel = await screen.findByRole('complementary', { name: 'Template' })
    await within(panel).findByText('Code checks')
    fireEvent.keyDown(panel, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Template' })).toBeNull())
    expect(screen.getByRole('button', { name: 'Template 2' })).toHaveFocus()
    expect(where()).toBe('/library?tab=templates')
  })
})

describe('the shared library', () => {
  it('"Get the newest" looks and says what was taken, what was not and why, and what you passed on', async () => {
    const answer = sharedOn({
      after_run: true,
      items: [
        { kind: 'template', key: 'a', name: 'Letter', version: 2, author: 'mina', state: 'taken' },
        { kind: 'program', key: 'b', name: 'csv tidy', state: 'refused', why: 'A link was found.' },
      ],
      sent: [{ run: 'j2-1', at: '2026-12-24T16:05:00', ok: true, pr: 'https://github.com/example/library/pull/9', branch: 'b', note: '', refusal: '', sent: [{ kind: 'template', name: 'A' }], skipped: [] }],
    })
    const { net } = await mountLibrary('/library', { [shared]: sharedOn(), 'POST /api/shared-library/sync?dept=web': answer })
    fireEvent.click(await screen.findByRole('button', { name: 'Get the newest' }))
    const panel = await screen.findByRole('complementary', { name: 'The shared library' })
    expect(await within(panel).findByText('csv tidy')).toBeInTheDocument()
    expect(within(panel).getByText(/version 2, from mina/)).toBeInTheDocument()
    expect(within(panel).getByText(/A link was found\./)).toBeInTheDocument()
    expect(within(panel).getByRole('link', { name: /Follow it on GitHub/ })).toHaveAttribute('href', 'https://github.com/example/library/pull/9')
    expect(net.calls().filter((c) => c.method === 'POST').map((c) => c.url)).toEqual(['/api/shared-library/sync?dept=web'])
    fireEvent.keyDown(panel, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull())
  })

  it('only a plain GitHub address becomes a link', async () => {
    const run = { run: 'j2-1', at: '2026-12-24T16:05:00', ok: true, pr: 'https://github.com.evil.example/x', branch: 'share/x', note: '', refusal: '', sent: [], skipped: [] }
    const answer = sharedOn({ after_run: true, sent: [run] })
    await mountLibrary('/library', { [shared]: answer, 'POST /api/shared-library/sync?dept=web': answer })
    fireEvent.click(await screen.findByRole('button', { name: 'Get the newest' }))
    const panel = await screen.findByRole('complementary', { name: 'The shared library' })
    expect(await within(panel).findByText(/branch share\/x/)).toBeInTheDocument()
    expect(within(panel).queryByRole('link')).toBeNull()
  })

  it('looks by itself once when the last look is old, and not when none is set up', async () => {
    const old = sharedOn({ last_synced: '2020-01-01T10:00:00', last_ok: '2020-01-01T10:00:00' })
    const first = await mountLibrary('/library', { [shared]: old, 'POST /api/shared-library/sync?dept=web': old })
    await waitFor(() => expect(first.net.calls().filter((c) => c.method === 'POST')).toHaveLength(1))
    first.unmount()
    teardownLibrary()
    const { net } = await mountLibrary('/library')
    await screen.findByText('Template 1')
    await waitFor(() => expect(net.calls().some((c) => c.url === '/api/shared-library?dept=web')).toBe(true))
    expect(screen.queryByRole('button', { name: 'Get the newest' })).toBeNull()
    expect(net.calls().every((c) => c.method === 'GET')).toBe(true)
  })
})

it('a shelf that cannot be read says so and is read again by the same address', async () => {
  let up = false
  const { net } = await mountLibrary('/library', { 'GET /api/vault/library?kind=template&offset=0&limit=10': () => (up ? libraryPage('template', [], 0, 0, 10, { base: 0, starter: 0, all: 0 }) : errorEnvelope(500, 'internal', 'x')) })
  await screen.findByText('The templates could not be read')
  up = true
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('There are no templates yet.')).toBeInTheDocument()
  expect(listed(net, 'template')).toEqual(['offset=0&limit=10', 'offset=0&limit=10'])
})
