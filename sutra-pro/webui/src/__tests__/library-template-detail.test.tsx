import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { mapTemplateDetail } from '../api/templateDetail'
import { shareRefOf, usesWords } from '../screens/library/TemplatePanel'
import { sharedOn, wireTemplateDetail } from '../test/fixtures/library'
import { errorEnvelope } from '../test/liveHarness'
import { mountLibrary, teardownLibrary, where } from '../test/libraryKit'

/** One template beside the list: when to take it, what must be in it, what code checks, why a workflow got it, who used it, and passing it on. */
afterEach(teardownLibrary)

const NAME = 'Test Pulse · Research R-1'
const READ = `GET /api/vault/template?entry=${encodeURIComponent(NAME)}`
const at = `/library?tab=templates&entry=${encodeURIComponent(NAME)}`
type Over = Record<string, unknown>
const use = (over: Over = {}): Over => ({ run: 'j2-u', team: 'web', date: '2026-12-01T10:05:00', workflow: 'W-3.2', workflow_name: 'Read the mail', action: 'reused', reason: 'it fits', version: 3, outputs: [], checks: 'passed', ...over })
const open = async (over: Over = {}, table: Record<string, never> | object = {}) => {
  const { net } = await mountLibrary(at, { [READ]: wireTemplateDetail(over), ...(table as object) })
  const panel = await screen.findByRole('complementary', { name: 'Template' })
  await within(panel).findByText('Code checks')
  return { net, panel }
}
const part = (panel: HTMLElement, name: string): HTMLElement => within(panel).getByRole('heading', { name }).closest('section') as HTMLElement

describe('what it is', () => {
  it('says when to take it, how it went, what it builds on, and which run of which project made it', async () => {
    const { panel } = await open({ use_when: 'When mail is read.' })
    expect(panel).toHaveTextContent('When mail is read. Used by 1 workflow, and it passed.')
    expect(within(panel).getByRole('link', { name: 'Goal/1 · Work' })).toHaveAttribute('href', expect.stringContaining('entry=GOAL+generic+template'))
    expect(within(panel).getByRole('link', { name: 'W6 of Web' })).toHaveAttribute('href', '/team/web?run=j2-20261213-090000-made&tab=plan')
  })

  it('one that came with Sutra names no maker and cannot be passed on', async () => {
    const { panel } = await open({ origin: 'base', maker: null })
    expect(panel).toHaveTextContent('It came with Sutra.')
    expect(within(panel).queryByRole('button', { name: 'Pass on' })).toBeNull()
  })

  it('names every field with what it holds in plain words, and every check', async () => {
    const { panel } = await open()
    const fields = within(part(panel, 'What must be in it')).getAllByRole('listitem').map((x) => x.textContent)
    expect(fields[2]).toBe('kind one of note, bill, may be left outwhat it is')
    expect(within(part(panel, 'Code checks')).getAllByRole('listitem').map((x) => x.textContent)).toEqual(['the output says what it is for', 'rows are given'])
  })

  it('an earlier version opens in its place', async () => {
    const { panel } = await open({}, { [`${READ}%402&family=library%2Fgoal%2Fwork%2Ftest-pulse-r1`]: wireTemplateDetail({ version: 2 }) })
    fireEvent.change(within(panel).getByRole('combobox', { name: 'Version' }), { target: { value: '2' } })
    await waitFor(() => expect(where()).toContain('%402'))
    await waitFor(() => expect(within(screen.getByRole('complementary', { name: 'Template' })).getByRole('combobox', { name: 'Version' })).toHaveValue('2'))
  })
})

describe('why and by whom', () => {
  it('says the recorded reason, who chose it, what was refused, and links what it made', async () => {
    const { panel } = await open({ uses: [use({ chosen_by: 'adaptation', pick_rejected: [{ template: 'Old one', why: 'it only reads' }], outputs: [{ name: 'digest.py', exists: true }, { name: 'gone.md', exists: false }] })] })
    const why = part(panel, 'Why Read the mail got it')
    for (const words of ['it fits', 'The Planner chose it.', 'Old one was refused: it only reads.', 'gone.md (no longer there)']) expect(why).toHaveTextContent(words)
    expect(within(why).getByRole('link', { name: 'digest.py' })).toHaveAttribute('href', '/team/web?file=digest.py&run=j2-u&tab=files')
  })

  it('another use shows its own reason; a run that is no longer here is named, not linked', async () => {
    const { panel } = await open({ uses: [use(), use({ run: 'j2-v', team: null, workflow_name: 'Write the letter', reason: 'same fields', checks: 'failed' })], uses_total: 2, summary: { fields: 3, rules: 2, uses: 2, runs: 2, last_used: '2026-12-01' } })
    expect(panel).toHaveTextContent('Used by 2 workflows, and 1 of the 2 that ended passed.')
    const uses = part(panel, 'Used last by')
    expect(within(uses).getByRole('link', { name: /Read the mail/ })).toHaveAttribute('href', '/team/web?of=W-3.2&run=j2-u&side=workflow&tab=map')
    expect(within(uses).queryByRole('link', { name: /Write the letter/ })).toBeNull()
    expect(within(uses).getByRole('img', { name: 'failed its checks' })).toBeInTheDocument()
    fireEvent.click(within(uses).getByRole('button', { name: 'Why Write the letter got it' }))
    expect(part(panel, 'Why Write the letter got it')).toHaveTextContent('same fields')
  })

  it('shows a few uses, then all of them', async () => {
    const { panel } = await open({ uses: Array.from({ length: 9 }, (_, i) => use({ run: `r${i}`, workflow_name: `Part ${i}` })), uses_total: 9 })
    expect(within(part(panel, 'Used last by')).getAllByRole('listitem')).toHaveLength(6)
    fireEvent.click(within(panel).getByRole('button', { name: 'Show all 9' }))
    expect(within(part(panel, 'Used last by')).getAllByRole('listitem')).toHaveLength(9)
  })

  it('counts the uses that ended, never the run that made it, and says so when there is none', () => {
    const words = (uses: Over[], n: number): string => usesWords(mapTemplateDetail(wireTemplateDetail({ uses, uses_total: n, summary: { uses: n } })))
    expect(words([], 0)).toBe('No workflow has used it yet.')
    expect(words([use({ checks: 'not finished' })], 1)).toBe('Used by 1 workflow.')
    expect(words([use(), use()], 2)).toBe('Used by 2 workflows, and all of them passed.')
    expect(words([use(), use()], 5)).toBe('Used by 5 workflows, and both that ended passed.')
  })
})

describe('passing it on', () => {
  const CHECK = { ok: true, kind: 'template', name: NAME, version: 3, digest: 'd1', already: null, files: [{ path: 'templates/goal/work/x/v3.json', bytes: 2100 }], left_out: [], findings: [], refusal: '' }
  const check = 'POST /api/shared-library/share/check?dept=web'
  const send = 'POST /api/shared-library/share?dept=web'
  const press = async (panel: HTMLElement): Promise<HTMLElement> => {
    fireEvent.click(within(panel).getByRole('button', { name: 'Pass on' }))
    return screen.findByRole('dialog', { name: `Pass on “${NAME}”` })
  }

  it('first checks here and shows what would be sent; only your press sends exactly that, and you get the link', async () => {
    const { net, panel } = await open({}, { 'GET /api/shared-library?dept=web': sharedOn(), [check]: CHECK, [send]: { ...CHECK, branch: 'share/x', pr: 'https://github.com/example/library/pull/7', note: '' } })
    const box = await press(panel)
    fireEvent.click(await within(box).findByRole('button', { name: 'See what is sent' }))
    expect(within(box).getByRole('list', { name: 'What is sent' })).toHaveTextContent('templates/goal/work/x/v3.json')
    const posts = () => net.calls().filter((c) => c.method === 'POST')
    expect(posts()).toEqual([{ method: 'POST', url: '/api/shared-library/share/check?dept=web', body: { kind: 'template', artifact: 'goal', section: 'work', slug: 'test-pulse-r1', version: 3 } }])
    fireEvent.click(within(box).getByRole('button', { name: 'Pass it on' }))
    expect(await within(box).findByRole('link', { name: 'https://github.com/example/library/pull/7' })).toBeInTheDocument()
    expect(posts()[1].body).toMatchObject({ digest: 'd1' })
  })

  it('what the check found stops it: each finding by its place, and no way to send', async () => {
    const { panel } = await open({}, { [check]: { ...CHECK, ok: false, refusal: 'Take these out first.', findings: [{ file: 'v3.json', line: 4, words: 'An email address was found.' }] } })
    const box = await press(panel)
    expect(await within(box).findByText('An email address was found.')).toBeInTheDocument()
    expect(within(box).getByText('v3.json, line 4')).toBeInTheDocument()
    expect(within(box).queryByRole('button', { name: 'Pass it on' })).toBeNull()
  })

  it('a check that fails says that nothing was sent', async () => {
    const { net, panel } = await open({}, { [check]: () => errorEnvelope(500, 'internal', 'x') })
    const box = await press(panel)
    expect(await within(box).findByRole('alert')).toHaveTextContent('Nothing was sent.')
    expect(net.calls().filter((c) => c.url.includes('/share?'))).toEqual([])
  })

  it('names the template by the parts of its family, and only one that was made here', () => {
    const ref = (over: Over) => shareRefOf(mapTemplateDetail(wireTemplateDetail(over)))
    expect(ref({})).toEqual({ kind: 'template', artifact: 'goal', section: 'work', slug: 'test-pulse-r1', version: 3 })
    expect(ref({ origin: 'starter' })).toBeNull()
    expect(ref({ family: 'somewhere/else' })).toBeNull()
  })
})

it('a failed read says so and is read again', async () => {
  let up = false
  await mountLibrary(at, { [READ]: () => (up ? wireTemplateDetail() : errorEnvelope(500, 'internal', 'x')) })
  await screen.findByText('This template could not be read')
  up = true
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('Code checks')).toBeInTheDocument()
})

it('the mapping drops a malformed use, keeps a sane version, and an unknown action or check reads "not recorded"', () => {
  const d = mapTemplateDetail({ name: 'x', version: 2, uses: [{ run: '' }, { run: 'j2-1', action: 'eaten', checks: 'maybe', outputs: [{ name: '' }, { name: 'a', exists: 'yes' }] }] })
  expect(d.uses).toHaveLength(1)
  expect([d.uses[0].action, d.uses[0].checks, d.uses[0].outputs]).toEqual(['not recorded', 'not recorded', [{ name: 'a', exists: false }]])
  expect([d.latest, d.usesTotal, d.builtOn, d.maker]).toEqual([2, 2, null, null])
})
