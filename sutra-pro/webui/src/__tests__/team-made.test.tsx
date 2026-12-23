import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'
import { TeamScreen } from '../screens/TeamScreen'

const DEPT = { id: 'web-design', name: 'sutra-pulse' }
const STATE = 'GET /api/state?dept=web-design&since=0'
const ARTS = 'GET /api/artifacts?dept=web-design'
const EMPTY_ARTS = { deliverables: [], records: [] }

const part = (o: Record<string, unknown>) => ({ sec: 's', name: 'Part', doc: 'site', kind: 'writer', person: 'mira', st: 'next', fixing: false, fixes: 0, workflows: ['W-1'], ...o })
const withParts = (parts: unknown[], over: Record<string, unknown> = {}) => ({
  ...fixture,
  studio: { schema: 'studio/1', parts, stream: [], qsec: null, done: parts.filter((p) => (p as { st: string }).st === 'done').length, total: parts.length },
  ...over,
})
const THREE = [
  part({ sec: 'hero', name: 'Hero copy', person: 'mira', st: 'doing', workflows: ['W-1'] }),
  part({ sec: 'menu', name: 'Menu', person: 'dev', st: 'done', workflows: ['W-2'] }),
  part({ sec: 'contact', name: 'Contact form', person: 'dev', st: 'ask', workflows: ['W-3'] }),
]

let h: Harness | null = null
afterEach(() => {
  cleanup()
  h?.restore()
  h = null
})

const mount = () =>
  render(
    <MemoryRouter initialEntries={['/team/web-design']}>
      <Routes>
        <Route path="/team/:deptId" element={<TeamScreen />} />
      </Routes>
    </MemoryRouter>,
  )
const urls = (): string[] => h!.calls().map((c) => `${c.method} ${c.url}`)
const main = (): HTMLElement => screen.getByRole('tabpanel')

describe('"How it was made": the parts', () => {
  it('draws a card per part with the teammate on it: doing, done and waiting on an answer', async () => {
    h = routeFetch({ 'GET /api/departments/web-design': DEPT, [STATE]: withParts(THREE), [ARTS]: EMPTY_ARTS })
    mount()
    await screen.findByRole('heading', { level: 1 })
    // the part cards only: the tab's other buttons (the Templates disclosure, D805) are not parts
    const cards = Array.from(main().querySelectorAll<HTMLElement>('button.team-part'))
    expect(cards.map((c) => c.className.replace('team-part ', '').replace(/ .*/, ''))).toEqual(['doing', 'done', 'ask'])
    expect(within(main()).getByText('Mira is writing this')).toBeInTheDocument()
    expect(within(main()).getByTitle('Dev finished this')).toBeInTheDocument()
    expect(within(main()).getByText('Parked on your answer')).toBeInTheDocument()
    // numbered 01, 02, 03 in plan order
    expect(cards.map((c) => c.querySelector('.team-part-n')?.textContent)).toEqual(['01', '02', '03'])
    // the plan rail lists the same parts and counts the done ones
    expect(screen.getByText('1/3')).toBeInTheDocument()
    expect(screen.queryByText('Reading what you asked for')).not.toBeInTheDocument()
  })

  it('a running plan with no parts yet shows the placeholder cards', async () => {
    h = routeFetch({ 'GET /api/departments/web-design': DEPT, [STATE]: fixture, [ARTS]: EMPTY_ARTS })
    const { container } = mount()
    await screen.findByText('Reading what you asked for')
    expect(container.querySelectorAll('.team-skeleton .team-part')).toHaveLength(3)
  })

  it('past the first step the placeholder says planning', async () => {
    h = routeFetch({ 'GET /api/departments/web-design': DEPT, [STATE]: { ...fixture, step: 3 }, [ARTS]: EMPTY_ARTS })
    mount()
    expect(await screen.findByText('Splitting the work into parts')).toBeInTheDocument()
    expect(screen.getByText('Asha is planning this')).toBeInTheDocument()
  })

  it('an idle team that has spoken but has no parts shows NO placeholders, only "No parts yet."', async () => {
    h = routeFetch({ 'GET /api/departments/web-design': DEPT, [STATE]: { ...fixture, status: 'waiting' }, [ARTS]: EMPTY_ARTS })
    const { container } = mount()
    await screen.findByRole('heading', { level: 1 })
    expect(container.querySelectorAll('.team-skeleton')).toHaveLength(0)
    expect(within(main()).getByText('No parts yet.')).toBeInTheDocument()
  })

  it('a question waiting on the owner shows the placeholder that waits on the answer', async () => {
    const waiting = { ...fixture, status: 'waiting', paused: { kind: 'fact', msg: '6', questions: [{ question: 'Which colours?', options: [] }] } }
    h = routeFetch({ 'GET /api/departments/web-design': DEPT, [STATE]: waiting, [ARTS]: EMPTY_ARTS })
    mount()
    expect(await screen.findByText('The plan comes right after your answer')).toBeInTheDocument()
  })

  it('a ready run: "What you got" links the files by /file/<md>?dept=', async () => {
    const ready = withParts([part({ sec: 'a', name: 'Problem', st: 'done', doc: 'prd' })], {
      status: 'waiting',
      outcome: 'Done',
      docset: ['prd'],
      docset_files: [{ md: 'prd.md', label: 'Product requirements', kind: 'prd' }],
    })
    h = routeFetch({ 'GET /api/departments/web-design': DEPT, [STATE]: ready, [ARTS]: EMPTY_ARTS })
    mount()
    const link = await screen.findByRole('link', { name: 'The Product requirements (markdown)' })
    expect(link).toHaveAttribute('href', '/file/prd.md?dept=web-design')
    expect(screen.getByRole('heading', { name: 'What you got' })).toBeInTheDocument()
    expect(screen.getByText('Your website is ready')).toBeInTheDocument()
  })
})

describe('the team log: "Worked for 12m"', () => {
  const stream = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ id: 100 + i, t: `09:${String(i * 2).padStart(2, '0')}`, who: i % 2 ? 'dev' : 'mira', text: `finished step ${i + 1}.` }))

  it('lists the newest step first, six at a time, and opens the earlier ones on request', async () => {
    const state = withParts([], { status: 'waiting', outcome: 'Done', studio: { schema: 'studio/1', parts: [], stream: stream(9), qsec: null, done: 0, total: 0 } })
    h = routeFetch({ 'GET /api/departments/web-design': DEPT, [STATE]: state, [ARTS]: EMPTY_ARTS })
    mount()
    expect(await screen.findByText('Worked for 16m')).toBeInTheDocument()
    expect(screen.getByText('· 9 steps')).toBeInTheDocument()
    const log = screen.getByRole('region', { name: 'What the team did' })
    const rows = () => within(log).getAllByRole('listitem').map((li) => li.querySelector('.team-talk-text')?.textContent?.replace(/\s+/g, ' ').trim())
    expect(rows()).toHaveLength(6)
    expect(rows()[0]).toMatch(/^Mira finished step 9\./)
    expect(rows()[5]).toMatch(/^Dev finished step 4 → Mira/)
    // the earlier steps are a closed disclosure, not a grow-in-place button
    expect(screen.queryByRole('button', { name: /^Show / })).toBeNull()
    const earlier = screen.getByRole('button', { name: '3 earlier steps' })
    expect(earlier).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(earlier)
    expect(earlier).toHaveAttribute('aria-expanded', 'true')
    expect(rows()).toHaveLength(9)
    expect(rows()[8]).toMatch(/^Mira finished step 1 → Dev/)
  })
})

describe('opening a part or a thing the team made', () => {
  it('a part opens its record: GET /api/record?dept=&sec=', async () => {
    h = routeFetch({
      'GET /api/departments/web-design': DEPT,
      [STATE]: withParts(THREE),
      [ARTS]: EMPTY_ARTS,
      'GET /api/record?dept=web-design&sec=hero': {
        goal: 'Say what the bakery sells.',
        method: 'Mira drafts it.',
        output: [{ text: 'A headline', met: true }],
        check: [{ text: 'Reads well on a phone', met: false }],
        checked: true,
        history: [{ name: 'Hero copy', fix: false, status: 'done' }],
      },
    })
    mount()
    fireEvent.click(await within(await screen.findByRole('tabpanel')).findByRole('button', { name: /Hero copy/ }))
    const drawer = await screen.findByRole('dialog', { name: 'Hero copy' })
    expect(await within(drawer).findByText('Say what the bakery sells.')).toBeInTheDocument()
    expect(within(drawer).getByText('Reads well on a phone')).toBeInTheDocument()
    expect(within(drawer).queryByText('Runs on')).not.toBeInTheDocument()
    expect(urls()).toContain('GET /api/record?dept=web-design&sec=hero')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Hero copy' })).not.toBeInTheDocument()
  })

  it('a part shows what it runs on: model, effort, template, skills and the reason (D558)', async () => {
    h = routeFetch({
      'GET /api/departments/web-design': DEPT,
      [STATE]: withParts(THREE),
      [ARTS]: EMPTY_ARTS,
      'GET /api/record?dept=web-design&sec=hero': {
        goal: 'Say what the bakery sells.',
        how: [{ workflow: 'W-1', model: 'haiku', effort: 'low', template: 'none', skills: [], reason: 'settings are given' }],
        history: [{ name: 'Hero copy', fix: false, status: 'done' }],
      },
    })
    mount()
    fireEvent.click(await within(await screen.findByRole('tabpanel')).findByRole('button', { name: /Hero copy/ }))
    const drawer = await screen.findByRole('dialog', { name: 'Hero copy' })
    expect(await within(drawer).findByText('Runs on')).toBeInTheDocument()
    expect(within(drawer).getByText('haiku · low')).toBeInTheDocument()
    expect(within(drawer).getByText('Template: none')).toBeInTheDocument()
    expect(within(drawer).getByText('Skills: none')).toBeInTheDocument()
    expect(within(drawer).getByText('Settings are given')).toBeInTheDocument()
  })

  it('a part names the skills its builder read: each opens in the Library and says where it stands (D679)', async () => {
    h = routeFetch({
      'GET /api/departments/web-design': DEPT,
      [STATE]: withParts(THREE),
      [ARTS]: EMPTY_ARTS,
      'GET /api/record?dept=web-design&sec=hero': {
        goal: 'Say what the bakery sells.',
        how: [{ workflow: 'W-1', model: 'sonnet', effort: 'high', template: 'none', skills: ['paged-services v2 (provisional)', 'slack-message-format v1 (proven)', 'by hand'], reason: 'r' }],
        history: [{ name: 'Hero copy', fix: false, status: 'done' }],
      },
    })
    mount()
    fireEvent.click(await within(await screen.findByRole('tabpanel')).findByRole('button', { name: /Hero copy/ }))
    const drawer = await screen.findByRole('dialog', { name: 'Hero copy' })
    const line = (await within(drawer).findByRole('link', { name: 'paged-services' })).closest('p') as HTMLElement
    expect(line.textContent).toBe('Skills: paged-services v2, on trial, slack-message-format v1, proven, by hand')
    expect(within(line).getByRole('link', { name: 'paged-services' })).toHaveAttribute('href', '/library?entry=paged-services%402&tab=skills')
    expect(within(line).getByRole('link', { name: 'slack-message-format' })).toHaveAttribute('href', '/library?entry=slack-message-format%401&tab=skills')
    expect(within(line).getAllByRole('link')).toHaveLength(2)
  })

  it('a part the engine has no record of says so (404 no such part)', async () => {
    h = routeFetch({
      'GET /api/departments/web-design': DEPT,
      [STATE]: withParts(THREE),
      [ARTS]: EMPTY_ARTS,
      'GET /api/record?dept=web-design&sec=menu': () => errorEnvelope(404, 'not_found', 'no such part'),
    })
    mount()
    fireEvent.click(await within(await screen.findByRole('tabpanel')).findByRole('button', { name: /Menu/ }))
    expect(await screen.findByText('This part has no record.')).toBeInTheDocument()
  })

  it('a thing the team made opens its record: GET /api/record?dept=&art=', async () => {
    h = routeFetch({
      'GET /api/departments/web-design': DEPT,
      [STATE]: withParts(THREE),
      [ARTS]: {
        deliverables: [{ name: 'site', label: 'Website', form: 'page', file: 'site/v1/index.html', version: 1 }],
        records: [{ name: 'receipts' }, { name: 'audits' }],
      },
      'GET /api/record?dept=web-design&art=site': {
        goal: 'A bakery site.',
        method: [{ sec: 'hero', name: 'Hero copy', person: 'mira', st: 'doing' }],
        output: { file: 'site/v1/index.html', version: 1 },
        check: { parts_done: 1, parts: 3, items_met: 0, items: 0 },
      },
    })
    mount()
    expect(await screen.findByText('version 1 · index.html')).toBeInTheDocument()
    expect(screen.getByText('2 files: screenshots, checks and the team\'s notes')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Website/ }))
    const drawer = await screen.findByRole('dialog', { name: 'Website' })
    expect(await within(drawer).findByText('A bakery site.')).toBeInTheDocument()
    expect(within(drawer).getByText('1 of 3 parts done and checked so far.')).toBeInTheDocument()
    expect(urls()).toContain('GET /api/record?dept=web-design&art=site')
  })
})

describe('what the team made is read when the tab opens and when the run changes, not on every render', () => {
  it('reads /api/artifacts once on open, once more after the run moved, and not for a frame that changed nothing', async () => {
    let reads = 0
    h = routeFetch({
      'GET /api/departments/web-design': DEPT,
      [STATE]: fixture,
      'GET /api/state?dept=web-design&since=6': () => (reads++ === 0 ? { ...fixture, chat: [] } : { ...fixture, chat: [{ id: 7, who: 'identity', text: 'Planning.', t: '09:02:00' }], total: 7 }),
      'GET /api/state?dept=web-design&since=7': { ...fixture, chat: [], total: 7 },
      [ARTS]: EMPTY_ARTS,
    })
    mount()
    await screen.findByRole('heading', { level: 1 })
    expect(urls().filter((u) => u === ARTS)).toHaveLength(1)
    // a frame that changes nothing: the state is read again, the list is not
    await act(async () => {
      h!.emit('task.updated', {})
      await new Promise((r) => setTimeout(r, 450))
    })
    await waitFor(() => expect(urls().filter((u) => u.startsWith('GET /api/state')).length).toBe(2))
    expect(urls().filter((u) => u === ARTS)).toHaveLength(1)
    // a frame after which the run holds one more message: the list is read again
    await act(async () => {
      h!.emit('task.updated', {})
      await new Promise((r) => setTimeout(r, 450))
    })
    await waitFor(() => expect(urls().filter((u) => u === ARTS)).toHaveLength(2))
  })
})

describe('D805: the template a workflow used, in How it was made', () => {
  const RECORD = 'GET /api/record?dept=web-design&sec=hero'
  const openDrawer = async (): Promise<HTMLElement> => {
    mount()
    fireEvent.click(await within(await screen.findByRole('tabpanel')).findByRole('button', { name: /Hero copy/ }))
    const drawer = await screen.findByRole('dialog', { name: 'Hero copy' })
    await within(drawer).findByText('Runs on')
    return drawer
  }
  const how = (over: Record<string, unknown>) => ({ goal: 'g', how: [{ workflow: 'W-1', model: 'haiku', effort: 'low', template: 'none', skills: [], reason: 'r', ...over }], history: [] })
  const LIB = { template: 'Test Pulse · Research R-1', version: 2, kind: 'specialised', action: 'extended', reason: 'adds field sender_count to Test Pulse · Research R-1@1', too_few_facts: { facts: 2, least: 3 } }

  it('a library template is a link to its page, with what the run did with it, in a word, and why', async () => {
    h = routeFetch({ 'GET /api/departments/web-design': DEPT, [STATE]: withParts(THREE), [ARTS]: EMPTY_ARTS, [RECORD]: how({ template: 'Test Pulse · Research R-1 v2', library: LIB }) })
    const drawer = await openDrawer()
    const link = within(drawer).getByRole('link', { name: 'Test Pulse · Research R-1 v2' })
    expect(link).toHaveAttribute('href', `/library?entry=${encodeURIComponent('Test Pulse · Research R-1@2')}&tab=templates`)
    expect((link.closest('p') as HTMLElement).textContent).toBe('Template: Test Pulse · Research R-1 v2 Extended')
    expect(within(drawer).getByText('Extended')).toHaveClass('pill')
    expect(within(drawer).getByText('adds field sender_count to Test Pulse · Research R-1@1')).toBeInTheDocument()
    expect(within(drawer).getByText('The need had 2 facts; a sure match needs 3, so the template was chosen, not matched.')).toBeInTheDocument()
    expect(within(drawer).queryByText(/^Template: Test Pulse · Research R-1 v2$/)).toBeNull()
  })

  it('a workflow\'s own (D628) template shows its files and checks there, and says it is not in the library; its library template is linked apart', async () => {
    h = routeFetch({
      'GET /api/departments/web-design': DEPT,
      [STATE]: withParts(THREE),
      [ARTS]: EMPTY_ARTS,
      [RECORD]: how({
        template: 'W-1 template v1',
        library: { ...LIB, action: 'reused', reason: 'no new fields or rules: nothing added', too_few_facts: null },
        workflow_template: { label: 'W-1 template v1', workflow: 'W-1', version: 1, files: [{ path: 'digest.py', format: 'python', fields: ['main', 'read_mail'], checks: ['It defines main and read_mail.'] }] },
      }),
    })
    const drawer = await openDrawer()
    expect(within(drawer).getByText('Template: W-1 template v1, this workflow’s own template (kept with the run, not in the library)')).toBeInTheDocument()
    const file = within(drawer).getByText('digest.py').closest('li') as HTMLElement
    expect(file.textContent).toBe('digest.py (python) · names main, read_mail: It defines main and read_mail.')
    const lib = within(drawer).getByRole('link', { name: 'Test Pulse · Research R-1 v2' }).closest('p') as HTMLElement
    expect(lib.textContent).toBe('Library template: Test Pulse · Research R-1 v2 Reused')
    expect(within(drawer).getByText('no new fields or rules: nothing added')).toBeInTheDocument()
  })

  it('the Templates block asks nothing until it is opened, then lists each workflow\'s decision with a link, the action in a word and why', async () => {
    h = routeFetch({
      'GET /api/departments/web-design': DEPT,
      [STATE]: withParts(THREE),
      [ARTS]: EMPTY_ARTS,
      'GET /api/run-templates?dept=web-design': {
        library_on: true,
        decisions: [
          { workflow: 'W-1', template: 'Test Pulse · Research R-1', version: 3, action: 'reused', section: 'Work', reason: 'no new fields or rules: nothing added', too_few_facts: { facts: 1, least: 3 } },
          { workflow: 'W-2', template: 'Test Menu', version: 1, action: 'created', section: 'Menu', reason: '' },
        ],
      },
    })
    mount()
    const toggle = await within(await screen.findByRole('tabpanel')).findByRole('button', { name: /^Templates/ })
    expect(urls()).not.toContain('GET /api/run-templates?dept=web-design')
    fireEvent.click(toggle)
    const first = (await screen.findByRole('link', { name: 'Test Pulse · Research R-1 v3' })).closest('li') as HTMLElement
    expect(first).toHaveTextContent('W-1 Reused Test Pulse · Research R-1 v3 · Work')
    expect(first).toHaveTextContent('no new fields or rules: nothing added')
    expect(first).toHaveTextContent('The need had 1 fact; a sure match needs 3, so the template was chosen, not matched.')
    expect(within(first).getByText('Reused')).toHaveClass('pill')
    expect(screen.getByRole('link', { name: 'Test Menu v1' })).toHaveAttribute('href', `/library?entry=${encodeURIComponent('Test Menu@1')}&tab=templates`)
    expect(urls().filter((u) => u.startsWith('GET /api/run-templates'))).toEqual(['GET /api/run-templates?dept=web-design'])
  })

  it('D819: each decision says who chose the template, the pick code refused and the fact words that let its fields through', async () => {
    h = routeFetch({
      'GET /api/departments/web-design': DEPT,
      [STATE]: withParts(THREE),
      [ARTS]: EMPTY_ARTS,
      'GET /api/run-templates?dept=web-design': {
        library_on: true,
        decisions: [
          { workflow: 'W-1', template: 'Test Leaf menu', version: 1, action: 'reused', section: 'Section', reason: 'Adaptation chose Test Leaf menu@1: the same menu', chosen_by: 'adaptation',
            pick_rejected: [{ template: 'Other@1', why: 'Other@1 was made for Test Other, not Test Leaf' }], shape_fit: [{ field: 'items', by: 'fact word', words: ['items'] }] },
          { workflow: 'W-2', template: 'Test Leaf visit', version: 1, action: 'created', section: 'Section', reason: '', chosen_by: 'code' },
        ],
      },
    })
    mount()
    fireEvent.click(await within(await screen.findByRole('tabpanel')).findByRole('button', { name: /^Templates/ }))
    const first = (await screen.findByRole('link', { name: 'Test Leaf menu v1' })).closest('li') as HTMLElement
    expect(first).toHaveTextContent('Chosen by Adaptation')
    expect(first).toHaveTextContent('Refused: Other@1 was made for Test Other, not Test Leaf')
    expect(first).toHaveTextContent('Fits: items (the facts say items)')
    const second = screen.getByRole('link', { name: 'Test Leaf visit v1' }).closest('li') as HTMLElement
    expect(second).toHaveTextContent('Made new by code: the Library had no template of this business for this part')
  })

  it('a run without the template library says so', async () => {
    h = routeFetch({ 'GET /api/departments/web-design': DEPT, [STATE]: withParts(THREE), [ARTS]: EMPTY_ARTS, 'GET /api/run-templates?dept=web-design': { library_on: false, decisions: [] } })
    mount()
    fireEvent.click(await within(await screen.findByRole('tabpanel')).findByRole('button', { name: /^Templates/ }))
    expect(await screen.findByText('Template library was off for this run.')).toBeInTheDocument()
  })

  it('a failed read of the run\'s templates says so and Retry asks again', async () => {
    let fail = true
    h = routeFetch({
      'GET /api/departments/web-design': DEPT,
      [STATE]: withParts(THREE),
      [ARTS]: EMPTY_ARTS,
      'GET /api/run-templates?dept=web-design': () => (fail ? errorEnvelope(500, 'internal', 'boom') : { library_on: false, decisions: [] }),
    })
    mount()
    fireEvent.click(await within(await screen.findByRole('tabpanel')).findByRole('button', { name: /^Templates/ }))
    expect(await screen.findByText('The run’s templates could not be read.')).toBeInTheDocument()
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Template library was off for this run.')).toBeInTheDocument()
  })
})
