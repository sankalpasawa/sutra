/** The Vault as its owner uses it: the real screen over exact URLs (any other request is a failure; the Vault has no write but "Open the folder").
 *  jsdom draws no WebGL, so the canvas is left out, or fails as it would on a computer without it. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { VaultScreen } from '../screens/VaultScreen'
import { REPORT_DOC, REPORT_LINKS, REPORT_PATH, TREE, bigTree, enc } from '../test/fixtures/vault'
import { errorEnvelope, jsonResponse, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'

const canvas = vi.hoisted(() => ({ fails: false }))
vi.mock('../three/nest/NestCanvas', () => ({
  default: () => {
    if (canvas.fails) throw new Error('no WebGL here')
    return null
  },
}))
vi.mock('../lib/theme', async (real) => ({ ...(await real<typeof import('../lib/theme')>()), useMotion: () => 'none' }))

const OTHER = 'departments/web/runs/r2/other.md', PLAN = 'departments/web/runs/r1/plan.md'
const doc = (path: string, title: string, content: string, over: object = {}): RouteTable => ({
  [`GET /api/vault/doc?path=${enc(path)}`]: { ...REPORT_DOC, path, title, content, ...over },
  [`GET /api/vault/links?path=${enc(path)}`]: { path, title, outgoing: [], backlinks: [] },
})
const READS: RouteTable = {
  'GET /api/vault/tree': TREE,
  'GET /api/chart/standing': [],
  ...doc(REPORT_PATH, REPORT_DOC.title, REPORT_DOC.content),
  [`GET /api/vault/links?path=${enc(REPORT_PATH)}`]: REPORT_LINKS,
  ...doc(OTHER, 'Other note', '# Other note\n\nThe **bread** rises.\n\n## First\n\nText\n\n## Second\n\nText'),
}
const hit = (path: string, title: string, snippet: string, name = 'Web'): object => ({ path, title, label: title, kind: 'artifact', snippet, filing: { department: { ref: 'web', name }, run: { id: 'r1', title: 'Build it' }, agent: null } })
const search = (q: string, documents: object[], total = documents.length, offset = 0): RouteTable => ({ [`GET /api/vault/search?q=${enc(q)}&offset=${offset}&limit=20`]: { documents, counts: { documents: total } } })

function Where(): JSX.Element {
  const l = useLocation()
  return <output data-testid="where">{l.pathname + l.search}</output>
}
const address = (): URLSearchParams => new URLSearchParams((screen.getByTestId('where').textContent ?? '').split('?')[1])

let h: Harness
function mount(at = '/vault', over: RouteTable = {}): void {
  h = routeFetch({ ...READS, ...over })
  render(
    <MemoryRouter initialEntries={[at]}>
      <VaultScreen />
      <Where />
    </MemoryRouter>,
  )
}
const button = (name: string | RegExp, inside?: HTMLElement): HTMLElement => (inside ? within(inside) : screen).getByRole('button', { name })
const line = (name: string | RegExp): HTMLElement => screen.getByRole('treeitem', { name })
const lines = (): string[] => screen.getAllByRole('treeitem').map((e) => e.querySelector('.k-gr')?.textContent ?? '')
const box = (): HTMLElement => screen.getByRole('searchbox', { name: 'Find in every note' })
const note = (name: string): Promise<HTMLElement> => screen.findByRole('heading', { level: 1, name })

beforeEach(() => {
  canvas.fails = false
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1190)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(760)
})
afterEach(() => {
  cleanup()
  h.restore()
  vi.restoreAllMocks()
  expect(h.unmatched()).toEqual([])
})

describe('the tree', () => {
  it('is closed at first, with the count of every project; a press opens one level and no more', async () => {
    mount()
    await screen.findByRole('tree', { name: 'Every note' })
    expect(lines()).toEqual(['Web', 'Ops', 'About you', 'Library', 'Chats'])
    expect(line(/^Web/)).toHaveAttribute('aria-expanded', 'false')
    expect(line(/^Web/)).toHaveTextContent('4')
    fireEvent.click(line(/^Web/))
    expect(line(/^Web/)).toHaveAttribute('aria-expanded', 'true')
    expect(screen.queryByRole('treeitem', { name: 'The plan' })).toBeNull()
    fireEvent.click(button('Close all of them'))
    expect(lines()).toHaveLength(5)
  })
  it('an address opens the lines above its note; what the owner closes then stays closed', async () => {
    mount(`/vault?note=${enc(REPORT_PATH)}`)
    await note('Run report')
    await waitFor(() => expect(line('Run report')).toHaveAttribute('aria-current', 'true'))
    fireEvent.click(line(/^Web/))
    expect(screen.queryByRole('treeitem', { name: 'Run report' })).toBeNull()
  })
  it('the arrow keys walk it', async () => {
    mount()
    await screen.findByRole('tree')
    line(/^Web/).focus()
    fireEvent.keyDown(line(/^Web/), { key: 'ArrowRight' })
    expect(line(/^Web/)).toHaveAttribute('aria-expanded', 'true')
    fireEvent.keyDown(line(/^Web/), { key: 'End' })
    expect(line(/^Chats/)).toHaveFocus()
    fireEvent.keyDown(line(/^Chats/), { key: 'Home' })
    expect(line(/^Web/)).toHaveFocus()
  })
  it('a long shelf comes 50 at a time, and the open note is always among them', async () => {
    mount('/vault', { 'GET /api/vault/tree': bigTree(130) })
    await screen.findByRole('tree')
    fireEvent.click(line(/^Web/))
    expect(screen.getAllByRole('treeitem', { name: /^Doc/ })).toHaveLength(50)
    fireEvent.click(line(/Show 50 more/))
    expect(screen.getAllByRole('treeitem', { name: /^Doc/ })).toHaveLength(100)
    fireEvent.click(line(/Show 30 more/))
    expect(screen.queryByRole('treeitem', { name: /Show/ })).toBeNull()
    cleanup()
    h.restore()
    const far = 'departments/web/runs/r1/doc-120.md'
    const seen: Element[] = [], was = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element): void { seen.push(this) }
    mount(`/vault?note=${enc(far)}`, { 'GET /api/vault/tree': bigTree(130), ...doc(far, 'Doc 120', 'x') })
    expect(await screen.findByRole('treeitem', { name: 'Doc 120' })).toHaveAttribute('aria-current', 'true')
    expect(seen).toContain(line('Doc 120')) // it comes into view, however far down it stands
    Element.prototype.scrollIntoView = was
  })
  it('notes that are no longer on the disk are one line, count nowhere, and cannot be opened', async () => {
    const lost = (path: string, title: string): object => ({ path, title, missing: true })
    const tree = { ...TREE, departments: [{ ref: 'web', name: 'Web', runs: [{ id: 'r1', title: 'One', docs: [lost('gone.md', 'Gone away'), { path: OTHER, title: 'Other note' }, lost('gone2.md', 'Gone too')] }] }], unfiled: [], library: {}, notes: [], transcripts: [] }
    mount('/vault', { 'GET /api/vault/tree': tree })
    await screen.findByRole('tree')
    expect(screen.getByText(/^1 plan, report or rule\. Open one/)).toBeInTheDocument()
    fireEvent.click(line(/^Web/))
    expect(lines()).toEqual(['Web', 'Other note', '2 are no longer on the disk'])
    fireEvent.click(line('2 are no longer on the disk'))
    expect(line('Gone away')).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(line('Gone away'))
    expect(address().get('note')).toBeNull()
  })
})

describe('a note', () => {
  it('stands whole: its name once, who wrote it and where, a table as a table, and what it is linked with', async () => {
    mount(`/vault?note=${enc(REPORT_PATH)}`)
    await note('Run report')
    const article = screen.getByRole('article')
    expect(within(article).getAllByRole('heading')).toHaveLength(1)
    expect(within(article).getByRole('link', { name: 'Web Design' })).toHaveAttribute('href', '/team/web?run=r1')
    expect(within(article).getByRole('table')).toHaveTextContent('identity40')
    expect(document.body).not.toHaveTextContent('[object Object]')
    const side = screen.getByRole('complementary', { name: 'What it is linked with' })
    expect(await within(side).findByText('“see the report”')).toBeInTheDocument()
    expect(within(side).getByRole('link', { name: 'See them all' })).toHaveAttribute('href', `/vault?note=${enc(REPORT_PATH)}&view=links`)
    fireEvent.click(button(/^Other note/, side))
    await note('Other note')
    expect(address().get('note')).toBe(OTHER)
  })
  it('its headings lead to their place in it', async () => {
    mount(`/vault?note=${enc(OTHER)}`)
    await note('Other note')
    const nav = await screen.findByRole('navigation', { name: 'In this note' })
    fireEvent.click(button('Second', nav))
    expect(screen.getByRole('heading', { name: 'Second' })).toHaveFocus()
  })
  it('a link in its text is followed; one that means nothing says so, and one to a project is no note', async () => {
    const resolve = (name: string): string => `GET /api/vault/resolve?ref=${enc(name)}&source=${enc(REPORT_PATH)}`
    mount(`/vault?note=${enc(REPORT_PATH)}`, {
      ...doc(REPORT_PATH, 'Report', 'See [[Other note]], [[Nowhere]] and [[Web|the team]].'),
      [resolve('Other note')]: { target: { type: 'doc', path: OTHER } },
      [resolve('Nowhere')]: () => errorEnvelope(404, 'not_found', 'none'),
      [resolve('Web')]: { target: { type: 'department', ref: 'web' } },
    })
    const article = (await note('Report')).closest('article')!
    fireEvent.click(button('Nowhere', article))
    expect(await screen.findByText('No note is called “Nowhere”.')).toBeInTheDocument()
    fireEvent.click(button('the team', article))
    expect(await screen.findByText('“Web” is not a note.')).toBeInTheDocument()
    fireEvent.click(button('Other note', article))
    await note('Other note')
    expect(screen.queryByText(/is not a note/)).toBeNull()
  })
  it('one that could not be opened says so, and is read again', async () => {
    let down = true
    mount(`/vault?note=${enc(OTHER)}`, { [`GET /api/vault/doc?path=${enc(OTHER)}`]: () => (down ? errorEnvelope(500, 'internal', 'down') : REPORT_DOC) })
    expect(await screen.findByText('This note could not be opened')).toBeInTheDocument()
    down = false
    fireEvent.click(button('Try again'))
    await waitFor(() => expect(screen.queryByText('This note could not be opened')).toBeNull())
  })
  it('one that is not there any more says that, and offers no second try', async () => {
    mount(`/vault?note=${enc(OTHER)}`, { [`GET /api/vault/doc?path=${enc(OTHER)}`]: () => errorEnvelope(404, 'not_found', 'gone') })
    expect(await screen.findByText('This note is not here any more')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })
  it('names the workflow that wrote it, and its file on hover', async () => {
    const wrote = { frontmatter: { ...REPORT_DOC.frontmatter, agent: 'W-2' } }
    mount(`/vault?note=${enc(PLAN)}`, { ...doc(PLAN, 'Bread plan', 'Flour', wrote), 'GET /api/map?dept=web&run=r1': { schema: 'map/1', nodes: [], groups: [], workflows: [{ id: 'W-2', name: 'Bake the bread' }] } })
    expect(await screen.findByText(/^Written by the builder of W2 Bake the bread/)).toBeInTheDocument()
    expect(await note('Bread plan')).toHaveAttribute('title', 'The file: plan.md')
  })
  it('your own notes are changed in Settings; a note of a run can be shown in its folder', async () => {
    mount('/vault?note=notes%2Fmine.md', doc('notes/mine.md', 'My own note', 'I like bread.', { kind: 'note', filing: {} }))
    await note('My own note')
    expect(screen.getByRole('link', { name: 'Change it' })).toHaveAttribute('href', '/settings?group=notes')
    expect(screen.queryByRole('button', { name: 'Open the folder' })).toBeNull()
    cleanup()
    h.restore()
    mount(`/vault?note=${enc(PLAN)}`, { ...doc(PLAN, 'The plan', 'x', { kind: 'artifact' }), 'POST /api/artifact/folder?dept=web': () => jsonResponse({ ok: false, error: 'The file is not there any more.' }, 409) })
    await note('The plan')
    fireEvent.click(button('Open the folder'))
    await waitFor(() => expect(h.calls().some((c) => c.method === 'POST')).toBe(true))
    expect(h.calls().find((c) => c.method === 'POST')).toMatchObject({ url: '/api/artifact/folder?dept=web', body: { name: 'plan.md', run: 'r1' } })
    expect(await screen.findByText('The file is not there any more.')).toBeInTheDocument()
  })
})

describe('the search', () => {
  it('shows the line that has the words, marked, with the project; Escape brings the tree back', async () => {
    mount('/vault', search('bread', [hit(OTHER, 'Other note', 'The bread rises'), hit(PLAN, 'Bread plan', '')]))
    await screen.findByRole('tree')
    fireEvent.change(box(), { target: { value: 'bread' } })
    expect(await screen.findByText('2 notes in 1 project')).toBeInTheDocument()
    const row = button(/^Other note/)
    expect(row).toHaveTextContent('Other noteThe bread risesWeb')
    expect(within(row).getByText('bread', { selector: 'mark' })).toBeInTheDocument()
    fireEvent.click(row)
    const read = (await note('Other note')).closest('article')!
    expect(within(read).getByText('bread', { selector: 'mark' })).toBeInTheDocument()
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(await screen.findByRole('tree')).toBeInTheDocument()
    expect(address().get('q')).toBeNull()
  })
  it('asks when the hand rests, and a late answer never replaces a newer one', async () => {
    let late: (v: object) => void = () => {}
    mount('/vault', { ...search('br', []), 'GET /api/vault/search?q=br&offset=0&limit=20': () => new Promise<object>((r) => (late = r)), ...search('bread', [hit(OTHER, 'Other note', 'The bread')]) })
    await screen.findByRole('tree')
    fireEvent.change(box(), { target: { value: 'b' } })
    fireEvent.change(box(), { target: { value: 'br' } })
    await waitFor(() => expect(h.calls().filter((c) => c.url.includes('/search'))).toHaveLength(1))
    fireEvent.change(box(), { target: { value: 'bread' } })
    await screen.findByText('1 note in 1 project')
    late({ documents: [hit(PLAN, 'Late one', '')], counts: { documents: 1 } })
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText('Late one')).toBeNull()
  })
  it('more come page by page; nothing found and a failure each say so', async () => {
    const page = (from: number): object[] => Array.from({ length: 20 }, (_, i) => hit(`n/${from + i}.md`, `Hit ${from + i}`, ''))
    let down = true
    mount('/vault?q=a%20b', { ...search('a b', page(0), 25), ...search('a b', page(20).slice(0, 5), 25, 20), ...search('zz', []), 'GET /api/vault/search?q=qq&offset=0&limit=20': () => (down ? errorEnvelope(500, 'internal', 'down') : { documents: [], counts: { documents: 0 } }) })
    fireEvent.click(await screen.findByRole('button', { name: 'Show more, 5 left' }))
    expect(await screen.findByRole('button', { name: /^Hit 24/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Show more/ })).toBeNull()
    fireEvent.change(box(), { target: { value: 'zz' } })
    expect(await screen.findByText('No note says “zz”.')).toBeInTheDocument()
    fireEvent.change(box(), { target: { value: 'qq' } })
    expect(await screen.findByText('The search did not work')).toBeInTheDocument()
    down = false
    fireEvent.click(button('Try again'))
    expect(await screen.findByText('No note says “qq”.')).toBeInTheDocument()
  })
  it('takes no more than the server does', async () => {
    mount()
    await screen.findByRole('tree')
    expect(box()).toHaveAttribute('maxlength', '300')
  })
})

describe('all notes as one picture', () => {
  const node = (id: string, type = 'note'): object => ({ id, label: id, type })
  const GRAPH = { 'GET /api/vault/graph?scope=global': { scope: 'global', nodes: [node(REPORT_PATH), node(PLAN), node(OTHER), node('run:web/r1', 'run')], edges: [{ source: PLAN, target: REPORT_PATH }, { source: REPORT_PATH, target: 'run:web/r1' }] } }
  const cards = (name: string): HTMLElement => screen.getByRole('region', { name })
  it('names what is drawn, what nobody links to, and the note that is picked', async () => {
    mount(`/vault?view=links&note=${enc(REPORT_PATH)}`, GRAPH)
    expect(await screen.findByRole('group', { name: /^5 notes in 2 circles, and 1 link/ })).toBeInTheDocument()
    expect(cards('The note you picked')).toHaveTextContent('Web. Linked with 1 note, and 1 points to it.')
    fireEvent.click(button(/^Ops note/, cards('Notes without a link')))
    expect(address().get('note')).toBe('departments/ops/runs/o1/ops.md')
    expect(cards('The note you picked')).toHaveTextContent('Ops. Linked with no other note.')
    fireEvent.click(button(/^Other note/, cards('Notes without a link')))
    fireEvent.click(button('Read it'))
    await note('Other note')
    expect(address().get('view')).toBeNull()
  })
  /** jsdom has no fingers: an event with the fields that the picture reads. */
  const pointer = (type: string, x: number, y: number, { buttons = 1, pointerId = 1, pointerType = 'mouse' }: { buttons?: number; pointerId?: number; pointerType?: string } = {}): void => {
    const e = Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons }), { pointerId, pointerType })
    fireEvent(screen.getByRole('group', { name: /^5 notes/ }), e)
  }
  const at = (name: string): number[] => (button(name).style.transform.match(/-?[\d.]+/g) ?? []).slice(0, 2).map(Number)
  const settled = (): Promise<void> => act(async () => void (await new Promise((r) => setTimeout(r, 40))))
  async function picture(): Promise<void> {
    mount('/vault?view=links', GRAPH)
    await screen.findByRole('group', { name: /^5 notes/ })
    await settled()
  }
  it('two fingers make it larger and smaller, and the second one moves nothing by itself', async () => {
    await picture()
    const one = { pointerId: 1, pointerType: 'touch' }, two = { pointerId: 2, pointerType: 'touch' }
    const apart = (): number => Math.hypot(at('Web')[0]! - at('Ops')[0]!, at('Web')[1]! - at('Ops')[1]!), before = apart(), place = at('Web')
    expect(before).toBeGreaterThan(0)
    pointer('pointerdown', 300, 250, one)
    pointer('pointerdown', 500, 250, two)
    pointer('pointermove', 500, 250, two)
    await settled()
    expect(at('Web')).toEqual(place)
    pointer('pointermove', 260, 250, one)
    pointer('pointermove', 540, 250, two)
    await settled()
    const after = apart()
    expect(after / before).toBeGreaterThan(1.25)
    pointer('pointerup', 540, 250, two)
    pointer('pointermove', 360, 250, one)
    pointer('pointerup', 360, 250, one)
    await settled()
    expect(apart()).toBe(after)
  })
  it('a pull moves it, and one whose button was let go outside has ended', async () => {
    await picture()
    const place = at('Web')
    pointer('pointerdown', 300, 250)
    pointer('pointermove', 340, 270)
    await settled()
    expect(at('Web')).toEqual([place[0]! + 40, place[1]! + 20])
    pointer('pointermove', 400, 330, { buttons: 0 })
    pointer('pointermove', 420, 350, { buttons: 0 })
    await settled()
    expect(at('Web')).toEqual([place[0]! + 40, place[1]! + 20])
  })
  it('the find box and the filter say which notes are meant', async () => {
    const [web, ...rest] = TREE.departments
    const more = { ...web!.runs[0]!, id: 'r9', docs: [{ path: 'departments/web/runs/r9/code.md', title: 'A code file', kind: 'file' }] }
    mount('/vault?view=links', { ...GRAPH, 'GET /api/vault/tree': { ...TREE, departments: [{ ...web!, runs: [...web!.runs, more] }, ...rest] } })
    await screen.findByRole('group', { name: /^6 notes/ })
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a note' }), { target: { value: 'plan' } })
    expect(cards('Notes found')).toHaveTextContent('1 note found')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a note' }), { target: { value: 'nothing like it' } })
    expect(cards('Notes found')).toHaveTextContent('No note is called that')
    fireEvent.click(button('Clear the search'))
    expect(screen.getByRole('searchbox', { name: 'Find a note' })).toHaveValue('')
    expect(screen.queryByRole('region', { name: 'Notes found' })).toBeNull()
    fireEvent.change(screen.getByRole('combobox', { name: 'Kind of note' }), { target: { value: 'file' } })
    expect(cards('Notes found')).toHaveTextContent('1 note found')
    expect(cards('Notes found')).toHaveTextContent('A code file')
  })
  it('a computer that cannot draw it gets every note in a list by project, and the find box still works', async () => {
    canvas.fails = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mount('/vault?view=links', GRAPH)
    const web = await screen.findByRole('region', { name: 'Web' })
    expect(screen.getByText('Every note, by the project it was written in.')).toBeInTheDocument()
    expect(screen.queryByText(/A dot is a note/)).toBeNull()
    expect(within(web).getAllByRole('button')).toHaveLength(4)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a note' }), { target: { value: 'ops' } })
    expect(screen.queryByRole('region', { name: 'Web' })).toBeNull()
    fireEvent.click(button('Ops note', cards('Ops')))
    expect(address().get('note')).toBe('departments/ops/runs/o1/ops.md')
  })
  it('a long list can be read to its end', async () => {
    canvas.fails = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const docs = Array.from({ length: 70 }, (_, i) => ({ path: `departments/web/runs/r1/n${i}.md`, title: `Note ${i}` }))
    mount('/vault?view=links', { ...GRAPH, 'GET /api/vault/tree': { departments: [{ ref: 'web', name: 'Web', runs: [{ id: 'r1', title: 'One', docs }] }] } })
    const web = await screen.findByRole('region', { name: 'Web' })
    expect(within(web).queryByRole('button', { name: 'Note 69' })).toBeNull()
    fireEvent.click(button('Show 10 more, 10 left', web))
    expect(button('Note 69', web)).toBeInTheDocument()
  })
  it('with so many notes that the server groups them, nothing is said about links', async () => {
    mount(`/vault?view=links&note=${enc(REPORT_PATH)}`, { 'GET /api/vault/graph?scope=global': { scope: 'global', clustered: true, nodes: [], edges: [] } })
    expect(await screen.findByRole('group', { name: '5 notes in 2 circles' })).toBeInTheDocument()
    expect(screen.getByText(/There are too many of them to draw the links/)).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/no link|no other note|without a link/i)
  })
  it('links that could not be read say so', async () => {
    mount('/vault?view=links', { 'GET /api/vault/graph?scope=global': () => errorEnvelope(500, 'internal', 'down') })
    expect(await screen.findByText('The links could not be read')).toBeInTheDocument()
  })
})

describe('before there is anything, and when nothing answers', () => {
  it('an empty Vault says what will come', async () => {
    mount('/vault', { 'GET /api/vault/tree': {} })
    expect(await screen.findByText('Nothing is written down yet')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'See how they connect' })).toBeNull()
  })
  it('a Vault that could not be read says so, and is read again', async () => {
    let down = true
    mount('/vault', { 'GET /api/vault/tree': () => (down ? errorEnvelope(500, 'internal', 'down') : TREE) })
    expect(await screen.findByText('The Vault could not be read')).toBeInTheDocument()
    down = false
    fireEvent.click(button('Try again'))
    expect(await screen.findByRole('tree')).toBeInTheDocument()
  })
  it('without the projects of the teams each team stands for itself', async () => {
    mount('/vault', { 'GET /api/chart/standing': () => errorEnvelope(404, 'not_found', 'an older server') })
    await screen.findByRole('tree')
    expect(lines().slice(0, 2)).toEqual(['Web', 'Ops'])
  })
})
