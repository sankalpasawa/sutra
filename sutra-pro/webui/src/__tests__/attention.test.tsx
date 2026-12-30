import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { errorEnvelope } from '../test/liveHarness'
import { change, closeAttention, finished, openAttention, question, stopped, where } from '../test/openAttention'

/** Attention as a page: one list of everything that waits, one of them open, and the four states of the page. */

afterEach(closeAttention)

const list = () => screen.findByRole('navigation', { name: 'What is on Attention' })
const lines = (nav: HTMLElement): string[] => within(nav).getAllByRole('button').map((b) => b.textContent ?? '')
const pane = () => screen.getByRole('region', { name: 'The open one' })

describe('the list', () => {
  it('puts what waits first, the newest first, and opens it; the headline counts only what waits for an answer', async () => {
    const h = await openAttention([change(), question()], [stopped(), finished(1)])
    const nav = await list()
    expect(lines(nav).map((l) => l.replace(/\d.*$/, ''))).toEqual([
      expect.stringContaining('Keep working, or take it as it is?'),
      expect.stringContaining('Add a new team, Pulse, to your org?'),
      expect.stringContaining('Something went wrong, and it stopped'),
      expect.stringContaining('Work '),
    ])
    expect(screen.getByRole('heading', { level: 1, name: '2 things need you.' })).toBeInTheDocument()
    expect(within(pane()).getByRole('heading', { name: 'Keep working, or take it as it is?' })).toBeInTheDocument()
    expect(h.calls().filter((c) => c.url === '/api/heads-up')).toHaveLength(1)
  })

  it('the arrows walk through it, and the address names the open one', async () => {
    await openAttention([question(), change()], [stopped()])
    await list()
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(where()).toBe('/attention?open=q60')
    expect(within(pane()).getByRole('heading', { name: 'Add a new team, Pulse, to your org?' })).toBeInTheDocument()
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    fireEvent.keyDown(document.body, { key: 'ArrowDown' }) // the end: it stays
    expect(where()).toBe('/attention?open=ttsk_0a1b2c3d4e5f')
    fireEvent.keyDown(document.body, { key: 'ArrowUp' })
    expect(where()).toBe('/attention?open=q60')
  })

  it('the arrows turn the page of finished work, and a link opens the page that holds its line', async () => {
    const work = Array.from({ length: 11 }, (_, i) => finished(i + 1))
    await openAttention([], work, {}, `/attention?open=ttsk_${'8'.padStart(12, '0')}`)
    const nav = await list()
    const shown = (): string[] => within(nav).getAllByText(/^Work \d+$/).map((e) => e.textContent ?? '')
    const marked = (): string | undefined => within(nav).getAllByRole('button', { pressed: true })[0]?.textContent ?? undefined
    expect(shown()).toHaveLength(8)
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(shown()).toEqual(['Work 9', 'Work 10', 'Work 11'])
    expect(marked()).toContain('Work 9')
    fireEvent.keyDown(document.body, { key: 'ArrowUp' })
    expect(shown()).toHaveLength(8)
    expect(marked()).toContain('Work 8')
    closeAttention()
    document.body.replaceChildren()
    await openAttention([], work, {}, `/attention?open=ttsk_${'10'.padStart(12, '0')}`)
    expect(within(await list()).getByRole('button', { pressed: true })).toHaveTextContent('Work 10')
  })

  it('what was put aside is walked only while its group is open; a link to one of them opens the group', async () => {
    const letBe = (): void => localStorage.setItem('sutra.attention.dismissed', JSON.stringify(['tsk_0a1b2c3d4e5f']))
    letBe()
    await openAttention([question()], [stopped()])
    await list()
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(where()).toBe('/attention?open=q42')
    fireEvent.click(screen.getByRole('button', { name: /Put aside/ }))
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(where()).toBe('/attention?open=ttsk_0a1b2c3d4e5f')
    closeAttention()
    document.body.replaceChildren()
    letBe()
    await openAttention([question()], [stopped()], {}, '/attention?open=ttsk_0a1b2c3d4e5f')
    await list()
    expect(screen.getByRole('button', { name: /Put aside/ })).toHaveAttribute('aria-expanded', 'true')
  })

  it('the arrows stay with a field that has the focus', async () => {
    await openAttention([question(), change()], [])
    await list()
    fireEvent.keyDown(screen.getByRole('textbox', { name: /your own answer/i }), { key: 'ArrowDown' })
    expect(where()).toBe('/attention?open=q42')
  })

  it('finished work is paged by eight; what waits is never paged', async () => {
    await openAttention(
      Array.from({ length: 12 }, (_, i) => question({ message_id: 100 + i, text: `Question number ${i}?`, options: [] })),
      Array.from({ length: 11 }, (_, i) => finished(i + 1)),
    )
    const nav = await list()
    expect(within(nav).getAllByText(/^Question number/)).toHaveLength(12)
    expect(within(nav).getAllByText(/^Work \d+$/).map((e) => e.textContent)).toEqual(Array.from({ length: 8 }, (_, i) => `Work ${i + 1}`))
    const pager = within(nav).getByRole('navigation', { name: /Finished work/ })
    fireEvent.click(within(pager).getByRole('button', { name: /next/i }))
    expect(within(nav).getAllByText(/^Work \d+$/).map((e) => e.textContent)).toEqual(['Work 9', 'Work 10', 'Work 11'])
  })

  it('a line has the project whose run it is about in front of its team, also when the team is in a newer project by now; without one it has the team alone', async () => {
    const [BAKERY, HOTEL, OLD] = ['prj_00000000000a', 'prj_00000000000b', 'prj_00000000000c'], words = { dept_id: 'words', dept_name: 'Words' }
    await openAttention([question({ ...words, project_id: BAKERY }), question({ ...words, message_id: 43 })], [finished(1, { ...words, project_id: OLD }), finished(2)], {
      'GET /api/projects': [{ id: HOTEL, title: 'Hotel site', status: 'running', teams: 3 }, { id: BAKERY, title: 'Bakery site', status: 'running', teams: 3 }, { id: OLD, title: 'Old shop', status: 'done', teams: 3 }],
      'GET /api/departments': [{ id: 'words', name: 'Words', node_status: 'waiting_on_you', project_id: HOTEL }],
      'GET /api/state?dept=words&since=1000000000': () => errorEnvelope(404, 'not_found', 'no run'),
    }, '/attention?open=q42')
    const nav = await list()
    expect(await within(nav).findByText('Bakery site, Words')).toBeInTheDocument()
    expect(within(nav).getByText('Words')).toBeInTheDocument()
    expect(within(nav).getByText('Old shop, Words')).toBeInTheDocument()
    expect(within(nav).getByText('Team 2')).toBeInTheDocument()
    expect(within(screen.getByRole('article')).getByText('Bakery site, Words')).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('Hotel site, Words')
  })

  it('adds the older results to the finished work of the last day, one line for one request', async () => {
    const result = (task: string, title: string) => ({ team: 'team-1', team_name: 'Team 1', task, run: 'r1', status: 'done', ended_at: '2026-11-20T08:00:00Z', title, file_count: 1, parts: [{ type: 'report', label: 'Report', is_program: false, file_count: 1, files: [] }], checks: { workflows: { passed: 1, of: 1 }, asked: null } })
    await openAttention([], [finished(1)], { 'GET /api/results': [result('tsk_000000000001', 'Work 1'), result('tsk_00000000000a', 'An older one')] })
    const nav = await list()
    expect(await within(nav).findByText('An older one')).toBeInTheDocument()
    expect(within(nav).getAllByText('Work 1')).toHaveLength(1)
  })
})

describe('the states of the page', () => {
  it('says that nothing waits, and offers something new', async () => {
    await openAttention([], [])
    expect(await screen.findByRole('heading', { level: 1, name: 'Nothing needs you.' })).toBeInTheDocument()
    expect(screen.getByText('All clear')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Attention' })).getByRole('link', { name: 'New' })).toBeInTheDocument()
  })

  it('says that it could not be read, and reads again on "Try again"', async () => {
    let down = true
    await openAttention(() => (down ? errorEnvelope(500, 'internal', 'needs-you is down') : [question()]), [])
    const again = await screen.findByRole('button', { name: 'Try again' })
    expect(screen.queryByText('All clear')).toBeNull()
    down = false
    fireEvent.click(again)
    expect(await screen.findByRole('heading', { level: 1, name: '1 thing needs you.' })).toBeInTheDocument()
  })

  it('stands without what happened lately when only that cannot be read', async () => {
    await openAttention([question()], () => errorEnvelope(500, 'internal', 'down'))
    expect(await screen.findByRole('heading', { level: 1, name: '1 thing needs you.' })).toBeInTheDocument()
  })

  it('offers notices on the desktop when the browser was not asked yet', async () => {
    class FakeNotification {
      static permission = 'default'
      static requestPermission = vi.fn().mockResolvedValue('granted')
    }
    vi.stubGlobal('Notification', FakeNotification)
    try {
      await openAttention([question()], [])
      fireEvent.click(await screen.findByRole('button', { name: 'Turn on notices' }))
      await waitFor(() => expect(FakeNotification.requestPermission).toHaveBeenCalled())
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
