/** The Work page as served: the list, its filters, and the one item that stands open beside it with its ways on. The app talks to the live
 *  harness by EXACT method + URL; a URL it does not know fails the test. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { COUNTED, SIX, SUMMARY, TAGS } from '../test/fixtures/work'
import { closeWork, counted, openWork, titles, where } from '../test/openWork'
import { errorEnvelope } from '../test/liveHarness'
import type { Harness, Json, RouteTable } from '../test/liveHarness'
import recorded from '../test/fixtures/live/reports.json'

afterEach(closeWork)

const six = (): RouteTable => ({ 'GET /api/work?limit=25': SIX, 'GET /api/work/count': COUNTED, 'GET /api/work/tags': TAGS })
const list = (): HTMLElement => screen.getByRole('table', { name: 'Your work' })
const row = (title: string): HTMLElement => {
  const line = within(list()).getByText(title).closest<HTMLElement>('[role="row"]')
  if (!line) throw new Error(`no row for ${title}`)
  return line
}
const panel = (): HTMLElement => screen.getByRole('complementary', { name: 'The open one' })
const states = (): HTMLElement => screen.getByRole('radiogroup', { name: 'Which work' })
const tagMenu = (): HTMLElement => screen.getByRole('combobox', { name: 'Tag' })

/** The recorded report of a run that ended, as the report of each task here. */
const record = recorded['/api/diagnostics/runs/tsk_00000000b001'] as unknown as { run: Record<string, unknown> }
const MENU = 'tsk_3f9a1c2b7d10', WEDDING = 'tsk_8b2e44d0a6c1', DRIVE = 'tsk_c01d5e9f2a33'
/** The same of a run that the closing of the app ended. */
const STOPPED = { ...record, run: { ...record.run, status: 'stopped', stopped_by: 'closed' } } as unknown as Json
const records: RouteTable = Object.fromEntries([MENU, WEDDING, DRIVE].map((id) => [`GET /api/diagnostics/runs/${id}`, record as unknown as Json]))

async function openSix(extra: RouteTable = {}, entry?: string): Promise<Harness> {
  const h = await openWork({ ...six(), ...records, ...extra }, { entry })
  await screen.findByRole('table', { name: 'Your work' })
  return h
}

describe('the list', () => {
  it('holds everything, newest first, with its project, its tags and how it stands', async () => {
    await openSix()
    expect(titles()).toEqual(['Gmail to Slack digest agent', 'Write the menu for my cafe', 'Q3 pricing website', 'Quote for the wedding', 'Onboarding flow spec', 'Tidy the shared drive'])
    expect(within(list()).getByRole('columnheader', { name: 'Tags' })).toBeInTheDocument()
    const menu = within(row('Write the menu for my cafe'))
    expect(menu.getByText('Web')).toBeInTheDocument()
    expect(menu.getByRole('img', { name: 'Done' })).toBeInTheDocument()
    expect(menu.getByText('18 min')).toBeInTheDocument()
    expect(menu.getByText('$1.40')).toBeInTheDocument()
    expect(within(row('Tidy the shared drive')).getByRole('img', { name: 'Did not finish' })).toBeInTheDocument()
    expect(within(row('Onboarding flow spec')).getByText('2 open points')).toBeInTheDocument()
    expect(within(row('Q3 pricing website')).getByText('Several teams')).toBeInTheDocument()
  })

  it('has a column for tags only when something on the page has one', async () => {
    const without = SIX.map((i) => ({ ...i, tags: [] }))
    await openSix({ 'GET /api/work?limit=25': without as unknown as Json, 'GET /api/work/tags': [] })
    const head = within(list()).getAllByRole('columnheader').map((c) => c.textContent)
    expect(head).toEqual(['What you asked for', 'Project', 'Took', 'Cost', 'When'])
    expect(within(row('Write the menu for my cafe')).getAllByRole('cell').map((c) => c.textContent)).toHaveLength(head.length)
  })

  it('says how much there is, and how many of each state', async () => {
    await openSix()
    expect(screen.getByRole('heading', { level: 1, name: /^6 pieces of work since 25 Nov/ })).toBeInTheDocument()
    expect(within(states()).getAllByRole('radio').map((b) => b.closest('label')?.textContent)).toEqual(['All 6', 'At work 1', 'Needs you 2', 'Done 2', 'Stopped 1'])
  })

  it('says when the team of a piece of work is put away', async () => {
    await openSix({ 'GET /api/work?limit=25': [{ ...SIX[1], archived: true }] })
    expect(within(row('Write the menu for my cafe')).getByText('archived')).toBeInTheDocument()
  })

  it('offers no way into a project that was deleted, and nothing that would start work in it', async () => {
    await openSix({ 'GET /api/work?limit=25': [{ ...SIX[5], team: 'Drive (deleted 3 Dec)', deleted: true }] })
    fireEvent.click(row('Tidy the shared drive'))
    expect(await within(panel()).findByText(/^Its project is gone/)).toBeInTheDocument()
    expect(within(panel()).queryByRole('button', { name: /Go on|Start it new|Start from this/ })).toBeNull()
    expect(within(panel()).queryByRole('link', { name: /Open it|Drive/ })).toBeNull()
    expect(within(panel()).getByRole('link', { name: 'Open the report' })).toHaveAttribute('href', expect.stringContaining(DRIVE))
  })
})

describe('the filters', () => {
  it('finds work by its words: the box asks the server, after a pause, and the sentence goes on about all of it', async () => {
    const h = await openSix({ 'GET /api/work?q=MENU+cafe&limit=25': [SIX[1]], 'GET /api/work/count?q=MENU+cafe': counted(1) })
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find in your work' }), { target: { value: 'MENU cafe' } })
    expect(h.calls().some((c) => c.url.includes('q='))).toBe(false)
    await waitFor(() => expect(titles()).toEqual(['Write the menu for my cafe']))
    expect(where()).toBe('/work?q=MENU+cafe')
    expect(within(states()).getByRole('radio', { name: 'All 1' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 1, name: /^6 pieces of work/ })).toBeInTheDocument()
  })

  it('filters by a tag and by a state, both in the address', async () => {
    await openSix({
      'GET /api/work?tag=cafe&limit=25': [SIX[1], SIX[4]],
      'GET /api/work/count?tag=cafe': counted(2),
      'GET /api/work?tag=cafe&state=done&limit=25': [SIX[1]],
      'GET /api/work/count?tag=cafe&state=done': counted(1),
    })
    fireEvent.change(tagMenu(), { target: { value: 'cafe' } })
    await waitFor(() => expect(titles()).toEqual(['Write the menu for my cafe', 'Onboarding flow spec']))
    expect(where()).toBe('/work?tag=cafe')
    fireEvent.click(within(states()).getByRole('radio', { name: /^Done/ }))
    await waitFor(() => expect(titles()).toEqual(['Write the menu for my cafe']))
    expect(where()).toBe('/work?tag=cafe&state=done')
    fireEvent.change(tagMenu(), { target: { value: '' } })
    expect(where()).toBe('/work?state=done')
  })

  it('a tag on a row lists what has that tag, and opens nothing', async () => {
    await openSix({ 'GET /api/work?tag=weekly&limit=25': [SIX[0]], 'GET /api/work/count?tag=weekly': counted(1) })
    fireEvent.click(within(row('Gmail to Slack digest agent')).getByRole('button', { name: 'weekly' }))
    await waitFor(() => expect(titles()).toEqual(['Gmail to Slack digest agent']))
    expect(where()).toBe('/work?tag=weekly')
  })

  it('a tag that its last item lost stays in the menu while it is the filter', async () => {
    await openWork({ ...six(), 'GET /api/work?tag=gone&limit=25': [], 'GET /api/work/count?tag=gone': counted(0) }, { entry: '/work?tag=gone' })
    await screen.findByText('Nothing of this kind')
    expect(tagMenu()).toHaveValue('gone')
  })

  it('when nothing is found it says so and leads back to the whole list', async () => {
    await openWork({ ...six(), 'GET /api/work?q=zzz&limit=25': [], 'GET /api/work/count?q=zzz': counted(0) }, { entry: '/work?q=zzz' })
    expect(await screen.findByRole('heading', { name: 'Nothing with “zzz”' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }))
    await waitFor(() => expect(titles()).toHaveLength(6))
    expect(where()).toBe('/work')
  })
})

describe('one that stands open', () => {
  it('opens beside the list with what was asked, its figures and the ways on, and the address keeps it', async () => {
    await openSix()
    fireEvent.click(within(row('Write the menu for my cafe')).getByRole('button', { name: /Write the menu/ }))
    expect(where()).toBe(`/work?open=task%3A${MENU}`)
    const p = within(panel())
    expect(p.getByText('“A menu for the cafe with six dishes. Prices in euro.”')).toBeInTheDocument()
    expect(await p.findByText('$1.40 of $20')).toBeInTheDocument()
    expect(p.getByText('Opus, Sonnet and Haiku')).toBeInTheDocument()
    expect(p.getByRole('list', { name: 'The steps' })).toHaveTextContent('Understood, 1 question')
    expect(p.getByRole('link', { name: 'Web' })).toHaveAttribute('href', '/team/web')
    expect(p.getByRole('link', { name: 'Time, money and faults' }).getAttribute('href')).toContain(MENU)
    expect(p.getByRole('link', { name: 'Open it' }).getAttribute('href')).toMatch(/^\/team\/web\?/)
    expect(document.querySelector('a[href^="/d/"], a[href^="/p/"]')).toBeNull()
  })

  it('Escape closes it and the keyboard is back on its row', async () => {
    await openSix({}, `/work?open=task%3A${MENU}`)
    fireEvent.keyDown(within(panel()).getByRole('link', { name: 'Web' }), { key: 'Escape' })
    expect(screen.queryByRole('complementary', { name: 'The open one' })).toBeNull()
    expect(where()).toBe('/work')
    expect(within(row('Write the menu for my cafe')).getByRole('button', { name: /Write the menu/ })).toHaveFocus()
  })

  it('one that names no team has nothing to open, and one that is not on this page says so', async () => {
    await openSix({ 'GET /api/work?limit=25': [{ ...SIX[3], dept: undefined }] }, `/work?open=task%3A${WEDDING}`)
    expect(within(panel()).queryByRole('link', { name: 'Open it' })).toBeNull()
    fireEvent.click(within(panel()).getByRole('button', { name: /close/i }))
    closeWork()
    document.body.innerHTML = ''
    await openSix({}, '/work?open=task%3Atsk_000000000000')
    expect(within(panel()).getByText('It is not on this page of the list')).toBeInTheDocument()
  })

  it('a project of several teams opens its plan and says how it went, in the server’s sentences', async () => {
    await openSix({ 'GET /api/projects/prj_ffeeddccbbaa/summary': SUMMARY }, '/work?open=project%3Aprj_ffeeddccbbaa')
    const p = within(panel())
    expect(await p.findByText('It finished, but some steps did not.')).toBeInTheDocument()
    expect(p.getByText('You were asked 2 questions and Sutra Pro answered 1 for you.')).toBeInTheDocument()
    expect(p.getByText('7 credits, about $1.65, 2 tries')).toBeInTheDocument()
    expect(p.getByRole('link', { name: 'Open it' })).toHaveAttribute('href', '/project/prj_ffeeddccbbaa')
  })

  it('a project the server has nothing to say about says that, with no way to ask again', async () => {
    await openSix({ 'GET /api/projects/prj_ffeeddccbbaa/summary': () => errorEnvelope(404, 'not_found', 'no') }, '/work?open=project%3Aprj_ffeeddccbbaa')
    expect(await within(panel()).findByText('There is nothing to say about that project.')).toBeInTheDocument()
  })

  it('work that goes on is stopped only after a yes', async () => {
    const live = { ...SIX[1], status: 'running', status_word: 'Working', ended_at: null }
    const h = await openSix({ 'GET /api/work?limit=25': [live], [`POST /api/tasks/${MENU}/stop`]: {} }, `/work?open=task%3A${MENU}`)
    fireEvent.click(within(panel()).getByRole('button', { name: 'Stop' }))
    const ask = screen.getByRole('dialog', { name: 'Stop this work?' })
    expect(h.calls().some((c) => c.method === 'POST')).toBe(false)
    fireEvent.click(within(ask).getByRole('button', { name: 'Stop it' }))
    await waitFor(() => expect(h.calls().some((c) => c.method === 'POST' && c.url === `/api/tasks/${MENU}/stop`)).toBe(true))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('work that stopped before it had a plan is planned again', async () => {
    await openSix({ [`GET /api/diagnostics/runs/${DRIVE}`]: { ...(STOPPED as object), workflows: [] } as unknown as Json, 'GET /api/connectors/setup': { ready: true, providers: {} } }, `/work?open=task%3A${DRIVE}`)
    expect(await within(panel()).findByRole('button', { name: 'Plan again' })).toBeInTheDocument()
    expect(within(panel()).queryByRole('button', { name: 'Go on' })).toBeNull()
  })

  it('work that stopped says what ended it, goes on, or is started new with its request in a box', async () => {
    const h = await openSix({ [`GET /api/diagnostics/runs/${DRIVE}`]: STOPPED, 'GET /api/connectors/setup': { ready: true, providers: {} }, 'POST /api/tasks': { id: 'tsk_00000000beef', dept_id: 'ops', status: 'running' } }, `/work?open=task%3A${DRIVE}`)
    const p = within(panel())
    expect(await p.findByText('Did not finish: the app was closed.')).toBeInTheDocument()
    expect(p.getByRole('button', { name: 'Go on' })).toBeInTheDocument()
    expect(p.queryByRole('button', { name: 'Start from this' })).toBeNull() // the server refuses it for a run that did not finish
    const again = p.getByRole('button', { name: 'Start it new' })
    fireEvent.click(again)
    expect(again).toHaveAttribute('aria-expanded', 'true')
    const box = p.getByRole('textbox', { name: 'What you want' })
    expect(box).toHaveValue('Tidy the shared drive. Put what is older than a year in one folder.')
    fireEvent.change(box, { target: { value: 'Only the photos' } })
    fireEvent.click(again)
    fireEvent.click(again)
    expect(p.getByRole('textbox', { name: 'What you want' })).toHaveValue('Only the photos')
    fireEvent.click(p.getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(h.calls().filter((c) => c.method === 'POST').map((c) => [c.url, c.body])).toEqual([['/api/tasks', { dept_id: SIX[5].dept, text: 'Only the photos' }]]))
  })

  it.each([['as it was', String(SIX[5].request)], ['too long for the list, which has only its beginning', 'x'.repeat(2000)]])('a request %s goes again with its budget and its files', async (_, request) => {
    const AGAIN = `/api/tasks/${DRIVE}/retry`
    const h = await openSix({ 'GET /api/work?limit=25': [{ ...SIX[5], request }], 'GET /api/connectors/setup': { ready: true, providers: {} }, [`POST ${AGAIN}`]: { id: 'tsk_00000000beef', dept_id: 'ops', status: 'queued' } }, `/work?open=task%3A${DRIVE}`)
    fireEvent.click(within(panel()).getByRole('button', { name: 'Start it new' }))
    expect(panel()).toHaveTextContent('From the first step, with the same budget and files.')
    expect(within(panel()).queryAllByRole('textbox', { name: 'What you want' })).toHaveLength(request.length < 2000 ? 1 : 0)
    fireEvent.click(within(panel()).getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(h.calls().filter((c) => c.method === 'POST').map((c) => c.url)).toEqual([AGAIN]))
    expect(await screen.findByText(/starts it as soon as the work before it is over\./)).toBeInTheDocument()
  })

  it('only work that finished is started from', async () => {
    await openSix({}, `/work?open=task%3A${MENU}`)
    fireEvent.click(within(panel()).getByRole('button', { name: 'Start from this' }))
    expect(within(panel()).getByRole('textbox', { name: 'What should be different' })).toBeInTheDocument()
    expect(within(panel()).queryByRole('button', { name: 'Go on' })).toBeNull()
  })

  const checked = async (points: Json, status: string): Promise<string> => {
    await openSix({ [`GET /api/diagnostics/runs/${MENU}`]: { ...record, run: { ...record.run, status }, done_when: points } as unknown as Json }, `/work?open=task%3A${MENU}`)
    const step = within(await within(panel()).findByRole('list', { name: 'The steps' })).getByText(/^Checked/).closest('li') as HTMLElement
    return `${within(step).getByRole('img').getAttribute('aria-label')}: ${step.querySelector('.k-gr')?.textContent}`
  }
  const WRONG = { id: 'D-1', text: 'a', pass: false, state: 'wrong' }
  const UNSEEN = { id: 'D-2', text: 'b', pass: false, state: 'unchecked' }
  it('the step "Checked" is red only for a point that is not right', async () => {
    expect(await checked([WRONG, UNSEEN], 'done_with_open_items')).toMatch(/^something did not pass: Checked: 1 point not right, 1 point could not be checked/)
  })
  it('a point that could not be checked is not red', async () => {
    expect(await checked([UNSEEN], 'done_with_open_items')).toMatch(/^not everything could be checked: Checked: 1 point could not be checked/)
  })
  it('a check that began in a run that stopped is where it stopped', async () => {
    expect(await checked([], 'stopped')).toMatch(/^stopped here: Checked/)
  })

  it('two of one name and day are told apart by their time, and the panel says when it was asked', async () => {
    const twin = (id: string, at: string): Record<string, unknown> => ({ ...SIX[1], id, created_at: at, started_at: at })
    await openSix({ 'GET /api/work?limit=25': [twin(MENU, '2020-05-03T10:20:00'), twin(WEDDING, '2020-05-03T08:05:00'), SIX[5]] }, '/work')
    expect(within(list()).getByText('10:20')).toBeInTheDocument()
    const early = within(list()).getByText('08:05')
    fireEvent.click(early.closest('[role="row"]')?.querySelector('button') as HTMLElement)
    expect(within(panel()).getByText('3 May 2020, 08:05')).toBeInTheDocument()
  })
})

describe('its tags', () => {
  it('are added as typed, kept at once with the token, and shown as the server keeps them', async () => {
    let wedding: string[] = []
    const h = await openSix(
      {
        'GET /api/work?limit=25': () => SIX.map((r) => (r.id === WEDDING ? { ...r, tags: wedding } : r)),
        'GET /api/work/tags': () => wedding.map((tag) => ({ tag, count: 1 })),
        [`PUT /api/work/task/${WEDDING}/tags`]: (init) => {
          wedding = ['big day', 'wedding']
          expect(new Headers(init.headers).get('X-Sutra-Token')).toBe('test-token')
          return { tags: wedding }
        },
      },
      `/work?open=task%3A${WEDDING}`,
    )
    const box = within(panel()).getByRole('textbox', { name: 'Add a tag' })
    fireEvent.change(box, { target: { value: 'Wedding,  Big   Day' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => expect(within(panel()).getAllByRole('button', { name: /^Take the tag/ }).map((b) => b.getAttribute('aria-label'))).toEqual(['Take the tag big day away', 'Take the tag wedding away']))
    // as typed: the server looks for the shape of a key before it lower-cases
    expect(h.calls().find((c) => c.method === 'PUT')?.body).toEqual({ tags: ['Wedding', 'Big Day'] })
    expect(box).toHaveValue('')
    expect(within(row('Quote for the wedding')).queryByRole('button', { name: 'wedding' })).toBeNull() // beside an open one the list has no column for tags
  })

  it('one in use is added with a press, and one is taken away with a press', async () => {
    const h = await openSix({ [`PUT /api/work/task/${MENU}/tags`]: (init) => ({ tags: (JSON.parse(String(init.body)) as { tags: string[] }).tags }) }, `/work?open=task%3A${MENU}`)
    fireEvent.click(await within(panel()).findByRole('button', { name: 'Add weekly' }))
    await waitFor(() => expect(h.calls().filter((c) => c.method === 'PUT').at(-1)?.body).toEqual({ tags: ['cafe', 'weekly'] }))
    const away = await within(panel()).findByRole('button', { name: 'Take the tag cafe away' })
    await waitFor(() => expect(away).toBeEnabled())
    fireEvent.click(away)
    await waitFor(() => expect(h.calls().filter((c) => c.method === 'PUT').at(-1)?.body).not.toContain('cafe'))
  })

  it('a tag the server would refuse is refused here, in its words, and nothing is sent', async () => {
    const h = await openSix({}, `/work?open=task%3A${WEDDING}`)
    const box = within(panel()).getByRole('textbox', { name: 'Add a tag' })
    fireEvent.change(box, { target: { value: 'bad/tag' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(await within(panel()).findByRole('alert')).toHaveTextContent('A tag is 1 to 30 letters, digits, spaces, dashes or underscores.')
    expect(box).toHaveValue('bad/tag')
    expect(h.calls().some((c) => c.method === 'PUT')).toBe(false)
  })

  it('a refusal of the server is said in plain words, and the typed words stay', async () => {
    await openSix({ [`PUT /api/work/task/${WEDDING}/tags`]: () => errorEnvelope(422, 'invalid', 'no') }, `/work?open=task%3A${WEDDING}`)
    const box = within(panel()).getByRole('textbox', { name: 'Add a tag' })
    fireEvent.change(box, { target: { value: 'wedding' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(await within(panel()).findByRole('alert')).toHaveTextContent('Sutra Pro did not keep those tags.')
    expect(box).toHaveValue('wedding')
  })
})

describe('what the page says before there is a list', () => {
  it('a fresh install: one thing to do, and nothing to search', async () => {
    await openWork({ 'GET /api/work?limit=25': [], 'GET /api/work/count': counted(0), 'GET /api/work/tags': [] })
    expect(await screen.findByRole('heading', { name: 'Nothing yet' })).toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).toBeNull()
    fireEvent.click(screen.getByRole('link', { name: 'Ask for something' }))
    expect(where()).toBe('/')
  })

  it('loading: the shape of the list, and not that there is nothing', async () => {
    await openWork({ ...six(), 'GET /api/work?limit=25': () => new Promise(() => undefined) })
    expect(screen.getByRole('status', { name: 'Loading your work' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Nothing yet' })).toBeNull()
  })

  it('a server without the list says so', async () => {
    const no = (): Response => errorEnvelope(404, 'not_found', 'no')
    await openWork({ 'GET /api/work?limit=25': no, 'GET /api/work/count': no, 'GET /api/work/tags': no })
    expect(await screen.findByRole('heading', { name: 'The work list is switched off' })).toBeInTheDocument()
  })

  it('a fault that the server told of and a server that is gone do not say the same, and what the program said is one press away', async () => {
    await openWork({ ...six(), 'GET /api/work?limit=25': () => errorEnvelope(500, 'internal', 'database is locked') })
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('The database is busy. Your work is safe.')
    expect(alert).not.toHaveTextContent(/did not answer|database is locked/)
    fireEvent.click(within(alert).getByRole('button', { name: 'What happened' }))
    expect(alert).toHaveTextContent('500 internal: database is locked')
  })

  it('a failed read says so, and is tried again', async () => {
    let broken = true
    await openWork({ ...six(), 'GET /api/work?limit=25': () => (broken ? errorEnvelope(500, 'boom', 'it broke') : SIX) })
    expect(await screen.findByRole('alert')).toHaveTextContent('Your work could not be read')
    broken = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(titles()).toHaveLength(6))
  })
})
